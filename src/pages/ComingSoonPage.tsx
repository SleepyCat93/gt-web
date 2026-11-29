export default function ComingSoonPage({ title, note }: { title: string; note: string }) {
  return (
    <section className="card">
      <h1>{title}</h1>
      <p className="muted">Próximamente. {note}</p>
    </section>
  );
}
