import { useCallback, useRef, useState, type FormEvent } from 'react';
import { findByBarcode, type Ingredient } from '../api/nutrition';
import BarcodeScanner, { cameraScanSupported } from './BarcodeScanner';
import Icon from './Icon';

/**
 * Barcode typed or read with the camera. The server tries its own foods, then
 * Open Food Facts (and USDA when it has a key), and saves what it finds to the
 * shared food library. onCreate gets the code when nothing was found.
 */
export default function BarcodeLookup({
  onFound,
  onCreate,
  hint,
  foundNote,
}: {
  onFound: (ing: Ingredient) => void;
  onCreate: (code: string) => void;
  hint?: string;
  /** When given, the found food is announced here, under the code, until the next lookup. */
  foundNote?: (ing: Ingredient) => string;
}) {
  const [barcode, setBarcode] = useState('');
  const [scanning, setScanning] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [miss, setMiss] = useState<string | null>(null);
  // The code being looked up, and a lookup that failed (network, server busy).
  const [looking, setLooking] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const lookup = useCallback(
    async (code: string) => {
      const clean = code.trim();
      setScanning(false);
      setMiss(null);
      setFailed(null);
      setNote(null);
      setLooking(clean);
      try {
        const found = await findByBarcode(clean);
        if (found) {
          if (foundNote) setNote(foundNote(found));
          onFound(found);
        }
        else setMiss(clean);
      } catch {
        setFailed(clean);
      } finally {
        setLooking(null);
      }
    },
    [onFound, foundNote],
  );

  function onBarcodeSubmit(e: FormEvent) {
    e.preventDefault();
    if (barcode.trim() && !looking) void lookup(barcode);
  }

  return (
    <section className="card">
      {cameraScanSupported() && (
        <button
          type="button"
          className="scan-btn"
          disabled={!!looking}
          onClick={() => setScanning(true)}
        >
          <Icon name="scan" size={22} /> Escanear con la cámara
        </button>
      )}
      <p className="barcode-alt"><span>o escribe el código</span></p>
      <form onSubmit={onBarcodeSubmit} className="row">
        <label className="grow">
          Código de barras
          <input
            ref={inputRef}
            inputMode="numeric"
            value={barcode}
            onChange={(e) => setBarcode(e.target.value)}
          />
        </label>
        <button type="submit" className="ghost" disabled={!!looking}>
          Buscar
        </button>
      </form>
      {hint && <p className="muted small">{hint}</p>}
      {!cameraScanSupported() && (
        <p className="muted small">Este navegador no puede escanear con la cámara: escribe el código.</p>
      )}
      {scanning && (
        <BarcodeScanner
          onCode={(c) => void lookup(c)}
          onClose={() => setScanning(false)}
          onManual={() => inputRef.current?.focus()}
        />
      )}
      {looking && (
        <p className="muted" role="status">
          Buscando {looking} en nuestros alimentos y en bases de datos públicas…
        </p>
      )}
      {note && (
        <p className="muted" role="status">
          {note}
        </p>
      )}
      {failed && (
        <p className="error" role="alert">
          No se pudo buscar el código {failed}. Revisa la conexión.{' '}
          <button type="button" className="ghost small" onClick={() => void lookup(failed)}>
            Reintentar
          </button>
        </p>
      )}
      {miss && (
        <>
          <p className="error" role="alert">
            No encontramos el código {miss} en nuestros alimentos ni en las bases de datos públicas. Puedes crearlo tú.
          </p>
          <button type="button" className="ghost" onClick={() => onCreate(miss)}>
            + Crear alimento con este código
          </button>
        </>
      )}
    </section>
  );
}
