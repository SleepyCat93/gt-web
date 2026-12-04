// Regenerate the favicon, the Android icons and splash, and the web app icons from src/brand/logo.ts.
// Needs Playwright with Chromium (not a project dependency):  node scripts/brand-icons.mjs
import { buildSync } from 'esbuild';
import { writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const tmp = mkdtempSync(join(tmpdir(), 'brand-'));
buildSync({ entryPoints: ['src/brand/logo.ts'], outfile: join(tmp, 'logo.mjs'), format: 'esm', bundle: true });
const { BRAND, logoMarkup, iconSvg } = await import(join(tmp, 'logo.mjs'));
const { chromium } = createRequire(import.meta.url)('playwright');

const RES = 'android/app/src/main/res';
const DENSITY = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const BG = '#14161B';

writeFileSync('public/favicon.svg', iconSvg());

const browser = await chromium.launch();
const page = await browser.newPage();
async function png(svg, w, h, path) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block}</style>${svg}`);
  await page.screenshot({ path, omitBackground: true });
}
const mark = logoMarkup();
for (const [d, k] of Object.entries(DENSITY)) {
  const icon = Math.round(48 * k);
  const fg = Math.round(108 * k);
  // Legacy icons: the rounded tile, and a round one.
  await png(iconSvg(36).replace('<svg ', `<svg width="${icon}" height="${icon}" `), icon, icon, `${RES}/mipmap-${d}/ic_launcher.png`);
  await png(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${icon}" height="${icon}" viewBox="0 0 200 200"><circle cx="100" cy="100" r="100" fill="${BRAND.tile}"/><g transform="translate(18 16) scale(.82)">${mark}</g></svg>`,
    icon, icon, `${RES}/mipmap-${d}/ic_launcher_round.png`,
  );
  // Adaptive icon foreground: the mark inside the 66/108 safe zone.
  await png(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${fg}" height="${fg}" viewBox="0 0 108 108"><g transform="translate(21 20) scale(.33)">${mark}</g></svg>`,
    fg, fg, `${RES}/mipmap-${d}/ic_launcher_foreground.png`,
  );
}
// Splash: the mark and the name, centred on the dark background.
const splash = (w, h) => {
  const s = Math.min(w, h) * 0.32;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${BG}"/>
<g transform="translate(${(w - s) / 2} ${h / 2 - s * 0.7}) scale(${s / 200})">${mark}</g>
<text x="50%" y="${h / 2 + s * 0.55}" text-anchor="middle" font-family="system-ui,Roboto,sans-serif" font-weight="800" font-size="${s * 0.26}" fill="#ECECEA">Cat<tspan fill="${BRAND.amber}">Trainer</tspan></text></svg>`;
};
const SPLASH = {
  drawable: [480, 320], 'drawable-land-mdpi': [480, 320], 'drawable-land-hdpi': [800, 480], 'drawable-land-xhdpi': [1280, 720],
  'drawable-land-xxhdpi': [1600, 960], 'drawable-land-xxxhdpi': [1920, 1280], 'drawable-port-mdpi': [320, 480], 'drawable-port-hdpi': [480, 800],
  'drawable-port-xhdpi': [720, 1280], 'drawable-port-xxhdpi': [960, 1600], 'drawable-port-xxxhdpi': [1280, 1920],
};
for (const [dir, [w, h]] of Object.entries(SPLASH)) await png(splash(w, h), w, h, `${RES}/${dir}/splash.png`);
// Web app (PWA) icons: iPhone Home Screen, Android/desktop install, maskable.
mkdirSync('public/icons', { recursive: true });
const square = (size, pad) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 200 200"><rect width="200" height="200" fill="${BRAND.tile}"/><g transform="translate(${pad} ${pad - 2}) scale(${(200 - 2 * pad) / 200})">${mark}</g></svg>`;
await png(square(180, 22), 180, 180, 'public/icons/apple-touch-icon.png');
await png(iconSvg(36).replace('<svg ', '<svg width="192" height="192" '), 192, 192, 'public/icons/icon-192.png');
await png(iconSvg(36).replace('<svg ', '<svg width="512" height="512" '), 512, 512, 'public/icons/icon-512.png');
await png(square(512, 40), 512, 512, 'public/icons/maskable-512.png');
await browser.close();
writeFileSync(`${RES}/values/ic_launcher_background.xml`, `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${BRAND.tile}</color>\n</resources>\n`);
console.log('Icons written.');
