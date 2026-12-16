import { useEffect, useRef, useState } from 'react';

interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<DetectedBarcode[]>;
}
type BarcodeDetectorCtor = new (opts: { formats: string[] }) => BarcodeDetectorLike;

function detectorCtor(): BarcodeDetectorCtor | undefined {
  return (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
}

/** Reads one video frame; resolves with the code found, or null. */
type FrameReader = (video: HTMLVideoElement) => Promise<string | null>;

/**
 * The browser's BarcodeDetector where it exists (Chrome), otherwise ZXing in
 * JavaScript (the Android app's WebView, Firefox, Safari). ZXing is loaded
 * only when needed.
 */
async function frameReader(): Promise<FrameReader> {
  const Ctor = detectorCtor();
  if (Ctor) {
    const detector = new Ctor({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
    return async (video) => (await detector.detect(video).catch(() => []))[0]?.rawValue ?? null;
  }
  const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
    import('@zxing/browser'),
    import('@zxing/library'),
  ]);
  const hints = new Map<number, unknown>([
    [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E]],
  ]);
  const reader = new BrowserMultiFormatReader(hints);
  const canvas = document.createElement('canvas');
  return async (video) => {
    if (!video.videoWidth) return null;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')?.drawImage(video, 0, 0);
    try {
      return reader.decodeFromCanvas(canvas).getText();
    } catch {
      return null; // nothing in this frame
    }
  };
}

export function cameraScanSupported(): boolean {
  return !!navigator.mediaDevices?.getUserMedia;
}

/**
 * Camera barcode reader. Where there is no camera access, the page offers
 * typing the code instead.
 */
export default function BarcodeScanner({
  onCode,
  onClose,
}: {
  onCode: (code: string) => void;
  onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  // Read through a ref: a new `onCode` identity from the parent must not
  // restart the camera (it would close and reopen it on every parent render).
  const onCodeRef = useRef(onCode);
  useEffect(() => {
    onCodeRef.current = onCode;
  });

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    const stop = () => stream?.getTracks().forEach((t) => t.stop());

    (async () => {
      try {
        const read = await frameReader();
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        // Closed or gone while the camera was opening: let it go at once,
        // or the lens stays on with nothing left to show it.
        if (stopped || !video.current) {
          stop();
          return;
        }
        video.current.srcObject = stream;
        await video.current.play();
        if (stopped) {
          stop();
          return;
        }
        while (!stopped) {
          const code = await read(video.current);
          if (code) {
            onCodeRef.current(code);
            return;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch {
        stop();
        setError('No se pudo abrir la cámara. Escribe el código a mano.');
      }
    })();

    return () => {
      stopped = true;
      stop();
    };
  }, []);

  return (
    <div className="scanner">
      {error ? <p className="error">{error}</p> : <video ref={video} muted playsInline />}
      <button className="ghost" onClick={onClose}>
        Cerrar cámara
      </button>
    </div>
  );
}
