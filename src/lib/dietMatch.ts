import { plain } from './dietReport';

/**
 * How a food written in a diet ("aove", "proteína iso", "claras") is looked
 * up. The trainer's confirmed choices are learned under aliasKey(); the first
 * time, searchTerms() gives what to search for in the food database.
 */

/** Words that say how the food is served, not which food it is. */
const SERVING_WORDS =
  /\b(por encima|troceado|troceada|troceados|picado|picada|a la plancha|al horno|en ensalada|crudas?|crudos?|trocelalas bien|airfryer|molida|en polvo|sin azucar|naturales|natural|enteros?|enteras?)\b/g;

const STOP = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'al', 'a', 'en', 'y', 'un', 'una']);

/** The same food written in slightly different ways gets the same key ("Proteína ISO" = "proteina iso"). */
export function aliasKey(food: string): string {
  return plain(food)
    .replace(/[^a-z0-9ñ%\s]/g, ' ')
    .split(' ')
    .filter((w) => w && !STOP.has(w))
    .join(' ');
}

/** Abbreviations and brand-ish words trainers use, and what the database calls them. */
const SYNONYMS: Record<string, string> = {
  aove: 'aceite de oliva virgen extra',
  'aceite oliva extra': 'aceite de oliva virgen extra',
  'aceite oliva': 'aceite de oliva',
  claras: 'clara de huevo',
  'claras huevo': 'clara de huevo',
  huevo: 'huevo',
  huevos: 'huevo',
  'huevo cocido': 'huevo cocido',
  proteina: 'proteína de suero',
  'proteina iso': 'proteína de suero aislada',
  'proteina whey': 'proteína de suero',
  'crema arroz': 'crema de arroz',
  kornflakes: 'copos de maíz',
  cornflakes: 'copos de maíz',
  'pan wasa': 'pan crujiente',
  'maiz': 'tortitas de maíz',
  'gnoquis': 'ñoquis',
  kefir: 'kéfir',
  'kefir 0%': 'kéfir desnatado',
  'queso fresco batido 0%': 'queso fresco batido 0%',
  'cacao puro desgrasado': 'cacao puro desgrasado',
  champis: 'champiñones',
  'avena sabor': 'copos de avena',
  avena: 'copos de avena',
};

/** What to search for, best first: the known name, the food without serving words, then its first words. */
export function searchTerms(food: string): string[] {
  const key = aliasKey(food);
  const bare = aliasKey(plain(food).replace(SERVING_WORDS, ' '));
  const words = bare.split(' ');
  const out = [SYNONYMS[key], SYNONYMS[bare], bare, words.slice(0, 2).join(' '), words[0]];
  return [...new Set(out.filter((t): t is string => !!t && t.length >= 2))];
}

/**
 * The trainer's learned choices are stored as meal names of a hidden plan, and
 * wger meal names are at most 25 characters: longer keys are cut and get a
 * short hash so two long names never share one.
 */
export function storeKey(key: string): string {
  if (key.length <= 25) return key;
  let h = 0x811c9dc5;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
  return `${key.slice(0, 16)}#${h.toString(16).padStart(8, '0')}`;
}

/**
 * Usual weight in grams of one piece or serving, for "2 huevos", "1 plátano",
 * "1 lata de atún" when the food in the database has no unit of its own.
 * Edible part, medium size: a starting point the trainer checks.
 */
const PIECE_GRAMS: Record<string, number> = {
  huevo: 55,
  huevos: 55,
  clara: 33,
  claras: 33,
  yema: 17,
  yemas: 17,
  platano: 120,
  platanos: 120,
  banana: 120,
  kiwi: 75,
  kiwis: 75,
  manzana: 150,
  manzanas: 150,
  pera: 150,
  peras: 150,
  naranja: 150,
  naranjas: 150,
  mandarina: 70,
  mandarinas: 70,
  melocoton: 150,
  nectarina: 130,
  ciruela: 50,
  ciruelas: 50,
  albaricoque: 40,
  tomate: 120,
  tomates: 120,
  aguacate: 140,
  aguacates: 140,
  limon: 60,
  lima: 45,
  zanahoria: 70,
  patata: 150,
  yogur: 125,
  yogures: 125,
  tortita: 8,
  tortitas: 8,
};

/** Per serving word; a food can be more precise ("lata" of sardines is bigger than one of tuna). */
const SERVING_GRAMS: Record<string, { any?: number; foods?: Record<string, number> }> = {
  lata: { any: 60, foods: { atun: 56, sardinas: 85, caballa: 85, mejillones: 70, berberechos: 65 } },
  rodaja: { foods: { pina: 80, pan: 30, melon: 150, sandia: 200, pavo: 15, jamon: 15 } },
  tostada: { any: 10, foods: { pan: 30 } },
  torta: { any: 8 },
  tortita: { any: 8 },
  taza: { any: 200 },
  vaso: { any: 200 },
  cucharada: { any: 10 },
  cucharadita: { any: 5 },
  scoop: { any: 30 },
  cacito: { any: 30 },
  loncha: { any: 15 },
  rebanada: { any: 30 },
  filete: { any: 120 },
  'puñado': { any: 25 },
};

/** Grams of one piece or serving of a food as written, when there is a usual weight. */
export function standardGrams(food: string, unitName: string): number | null {
  const words = aliasKey(food).split(' ');
  if (unitName) {
    const s = SERVING_GRAMS[unitName];
    if (!s) return null;
    for (const w of words) if (s.foods?.[w]) return s.foods[w];
    return s.any ?? null;
  }
  return PIECE_GRAMS[words[0]] ?? null;
}
