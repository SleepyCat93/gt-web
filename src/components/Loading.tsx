/** Grey placeholder cards while a page loads, so it does not jump; screen readers hear «Cargando…». */
export default function Loading({ cards = 2, text = 'Cargando…' }: { cards?: number; text?: string }) {
  return (
    <div className="skeleton-wrap" aria-busy="true">
      <p className="sr-only">{text}</p>
      {Array.from({ length: cards }, (_, i) => (
        <div key={i} className="card skeleton" aria-hidden="true">
          <span className="sk-line w40" />
          <span className="sk-line w90" />
          <span className="sk-line w70" />
        </div>
      ))}
    </div>
  );
}
