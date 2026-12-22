import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';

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

type Status = 'opening' | 'live' | 'found' | 'error';

/**
 * Full-screen camera barcode reader. Where there is no camera access, the
 * page offers typing the code instead.
 */
export default function BarcodeScanner({
  onCode,
  onClose,
  onManual,
}: {
  onCode: (code: string) => void;
  onClose: () => void;
  /** When given, the "type it by hand" error action also focuses the code input. */
  onManual?: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const [status, setStatus] = useState<Status>('opening');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Read through a ref: a new `onCode` identity from the parent must not
  // restart the camera (it would close and reopen it on every parent render).
  const onCodeRef = useRef(onCode);
  useEffect(() => {
    onCodeRef.current = onCode;
  });
  const trackRef = useRef<MediaStreamTrack | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    let foundTimer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      trackRef.current = null;
      stream?.getTracks().forEach((t) => t.stop());
    };

    (async () => {
      try {
        const read = await frameReader();
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true });
        }
        // Closed or gone while the camera was opening: let it go at once,
        // or the lens stays on with nothing left to show it.
        if (stopped || !video.current) {
          stop();
          return;
        }
        const track = stream.getVideoTracks()[0];
        trackRef.current = track ?? null;
        if (track) {
          const caps = track.getCapabilities?.() as { torch?: boolean } | undefined;
          if (caps?.torch) setTorchSupported(true);
        }
        video.current.srcObject = stream;
        await video.current.play();
        if (stopped) {
          stop();
          return;
        }
        setStatus('live');
        while (!stopped) {
          const code = await read(video.current);
          if (code) {
            setStatus('found');
            navigator.vibrate?.(60);
            // Let the teal flash show before the parent closes the overlay.
            foundTimer = setTimeout(() => onCodeRef.current(code), 200);
            return;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch {
        if (stopped) return;
        stop();
        setStatus('error');
      }
    })();

    return () => {
      stopped = true;
      clearTimeout(foundTimer);
      stop();
    };
  }, [attempt]);

  // Focus the close button on open, close on Escape, restore focus on close.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function toggleTorch() {
    const track = trackRef.current;
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] } as unknown as MediaTrackConstraints);
      setTorchOn(next);
    } catch {
      // Torch rejected (e.g. the OS switched it off): keep the previous state.
    }
  }

  return (
    <div className="scanner-overlay" role="dialog" aria-modal="true" aria-label="Escáner de códigos de barras">
      <div className="scanner-top">
        <button
          ref={closeBtn}
          type="button"
          className="iconbtn scanner-close"
          aria-label="Cerrar cámara"
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
        <h2>{status === 'error' ? 'No se pudo abrir la cámara' : status === 'found' ? 'Código detectado' : 'Escaneando…'}</h2>
      </div>

      <div className={`scanner-stage${status === 'found' ? ' found' : ''}`}>
        {status !== 'error' && <video ref={video} muted playsInline autoPlay />}
        <div className="scanner-frame" aria-hidden="true">
          <i className="corner tl" />
          <i className="corner tr" />
          <i className="corner bl" />
          <i className="corner br" />
          {status === 'live' && <span className="scan-line" />}
        </div>
        {status === 'opening' && <p className="scanner-loading">Abriendo cámara…</p>}
        {status === 'error' && (
          <p className="scanner-error">
            No se pudo abrir la cámara. Comprueba el permiso o escribe el código a mano.
          </p>
        )}
      </div>

      {status !== 'error' ? (
        <>
          <p className="scanner-hint">Apunta al código de barras y manténlo dentro del marco.</p>
          <div className="scanner-actions">
            {torchSupported && (
              <button type="button" className="ghost" aria-pressed={torchOn} onClick={() => void toggleTorch()}>
                <Icon name="flash" /> {torchOn ? 'Apagar linterna' : 'Linterna'}
              </button>
            )}
            <button type="button" className="ghost" onClick={onClose}>
              Cancelar
            </button>
          </div>
        </>
      ) : (
        <div className="scanner-actions">
          <button type="button" onClick={() => { setStatus('opening'); setTorchOn(false); setAttempt((a) => a + 1); }}>
            Reintentar cámara
          </button>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              onClose();
              onManual?.();
            }}
          >
            Escribir el código a mano
          </button>
        </div>
      )}
    </div>
  );
}
