import { useEffect, useId, type ReactNode } from 'react';
import { closeOnBack } from '../lib/backButton';

/**
 * A panel over the page, from the bottom on a phone: closes with ×, a tap
 * outside, Escape, or Android's Back.
 */
export default function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const id = useId();
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', key);
    const off = closeOnBack(onClose);
    return () => {
      document.removeEventListener('keydown', key);
      off();
    };
  }, [onClose]);
  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <section className="card sheet" role="dialog" aria-modal="true" aria-labelledby={id}>
        <header className="sheet-head">
          <h2 id={id}>{title}</h2>
          <button className="ghost small" aria-label="Cerrar" onClick={onClose}>
            ×
          </button>
        </header>
        {children}
      </section>
    </>
  );
}
