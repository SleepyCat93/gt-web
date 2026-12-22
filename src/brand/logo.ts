/**
 * CatTrainer's logo: a black cat's face inside a progress ring, amber eyes.
 * One drawing for the app (Logo), the favicon and the Android icons
 * (scripts/brand-icons.cjs), so they never drift apart.
 */
export const BRAND = {
  amber: '#F5A524',
  tile: '#1F232B',
  cat: '#0A0B0E',
};

/** The mark on a 200×200 canvas, without background. */
export function logoMarkup(cat = BRAND.cat, accent = BRAND.amber): string {
  const eye = (cx: number) =>
    `<ellipse cx="${cx}" cy="104" rx="5" ry="7.5" fill="${accent}"/><ellipse cx="${cx}" cy="104" rx="1.3" ry="6" fill="#000"/>`;
  return (
    `<circle cx="100" cy="104" r="78" fill="none" stroke="${accent}" stroke-opacity=".22" stroke-width="14"/>` +
    `<path d="M100 26 A78 78 0 1 1 30 138" fill="none" stroke="${accent}" stroke-width="14" stroke-linecap="round"/>` +
    `<path d="M60 116 C60 92 66 82 66 82 L62 48 L88 66 C94 64 106 64 112 66 L138 48 L134 82 C134 82 140 92 140 116 C140 136 124 146 100 146 C76 146 60 136 60 116Z" fill="${cat}"/>` +
    eye(85) +
    eye(115)
  );
}

/** The app icon: the mark on a dark rounded tile. */
export function iconSvg(radius = 44): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" rx="${radius}" fill="${BRAND.tile}"/>${logoMarkup()}</svg>`;
}

/**
 * The loading drawing: the logo's cat awake, blinking and looking around, and
 * the ring chasing its tail. As text because index.html carries it too (see
 * vite.config.ts), so it is on screen before the app's code has arrived; the
 * movement is in styles.css.
 */
export function loaderSvg(): string {
  const eye = (cx: number) =>
    `<g class="cat-eye"><ellipse cx="${cx}" cy="104" rx="5" ry="7.5" fill="${BRAND.amber}"/><ellipse class="cat-pupil" cx="${cx}" cy="104" rx="1.3" ry="6" fill="#000"/></g>`;
  return (
    `<svg class="cat-loader" viewBox="0 0 200 200" aria-hidden="true"><rect width="200" height="200" rx="44" fill="${BRAND.tile}"/>` +
    `<circle cx="100" cy="104" r="78" fill="none" stroke="${BRAND.amber}" stroke-opacity=".22" stroke-width="14"/>` +
    `<path class="cat-ring" d="M100 26 A78 78 0 0 1 178 104" fill="none" stroke="${BRAND.amber}" stroke-width="14" stroke-linecap="round"/>` +
    `<path d="M60 116 C60 92 66 82 66 82 L62 48 L88 66 C94 64 106 64 112 66 L138 48 L134 82 C134 82 140 92 140 116 C140 136 124 146 100 146 C76 146 60 136 60 116Z" fill="${BRAND.cat}"/>` +
    `${eye(85)}${eye(115)}</svg>`
  );
}
