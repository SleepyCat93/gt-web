import { loaderSvg } from '../brand/logo';

/**
 * CatTrainer's cat while a screen (or, `small`, a part of one) loads. Shown
 * only when there is nothing kept to show instead, and after a moment, so
 * what loads at once does not flash it.
 */
export default function Loading({ text = 'Cargando…', small = false }: { text?: string; small?: boolean }) {
  return (
    <div className={small ? 'loading small-loading' : 'loading'} aria-busy="true">
      <span dangerouslySetInnerHTML={{ __html: loaderSvg() }} />
      <p>{text}</p>
    </div>
  );
}
