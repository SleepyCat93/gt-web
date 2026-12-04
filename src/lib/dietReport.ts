/**
 * Read a trainer's diet document (the lines of a .docx or PDF) into draft
 * diets for the trainer to check before saving. Plain rules, no AI: meal
 * headings ("COMIDA 1", "POST-CENA"…), and lines of foods with an amount
 * ("200gr de pollo + ½ aguacate"). What is not a food with an amount
 * (supplements, seasonings, advice) is kept as a note, never dropped silently.
 */

export type Unit = 'g' | 'ml' | 'ud';

export interface DraftFood {
  /** The piece of the document it came from, to show beside the match. */
  text: string;
  amount: number;
  unit: Unit;
  /** For 'ud': the word used ("lata", "rodaja"), or '' for plain pieces ("1 plátano"). */
  unitName: string;
  /** The food as written, without the amount. */
  food: string;
  /** Other options written with "o" / "/" ("boniato o patata" → ["patata"]). */
  alternatives: string[];
  /** What was in brackets after the food ("los mezclas todo"). */
  remark?: string;
}

export interface DraftMeal {
  name: string;
  /** "HH:MM", a guess from the meal's position; the trainer can change it. */
  time: string;
  foods: DraftFood[];
  /** Pieces that are not foods with an amount: supplements, seasonings, advice. */
  notes: string[];
}

export interface DraftDiet {
  /** "Entreno", "No entreno"… when the document has more than one; '' otherwise. */
  label: string;
  meals: DraftMeal[];
  /** Supplements and general advice from outside the meals. */
  notes: string[];
}

/** Lower case and no accents, keeping the length so positions match the original. */
const fold = (s: string) =>
  Array.from(s)
    .map((c) => c.normalize('NFD')[0])
    .join('')
    .toLowerCase();

export const plain = (s: string) => fold(s).replace(/\s+/g, ' ').trim();

const SUPPLEMENT =
  /\b(caps?|capsulas?|perlas?|uis?|ui|mcg|mg|multivitaminico|berberina|psinefrina|sinefrina|rala|creatina|maps|eaa|bcaa|omega ?3|magnesio|picolinato|cafeina|vitamina|zinc|ashwagandha|melatonina|electrolitos)\b/;

/** Words that may follow an amount and are a serving, not the food. */
const SERVINGS: Record<string, string> = {
  lata: 'lata',
  latas: 'lata',
  rodaja: 'rodaja',
  rodajas: 'rodaja',
  tostada: 'tostada',
  tostadas: 'tostada',
  torta: 'torta',
  tortas: 'torta',
  tortita: 'tortita',
  tortitas: 'tortita',
  taza: 'taza',
  tazas: 'taza',
  vaso: 'vaso',
  vasos: 'vaso',
  cucharada: 'cucharada',
  cucharadas: 'cucharada',
  cucharadita: 'cucharadita',
  cucharaditas: 'cucharadita',
  rebanada: 'rebanada',
  rebanadas: 'rebanada',
  loncha: 'loncha',
  lonchas: 'loncha',
  filete: 'filete',
  filetes: 'filete',
  unidad: '',
  unidades: '',
  pieza: '',
  piezas: '',
  scoop: 'scoop',
  scoops: 'scoop',
  cacito: 'cacito',
  cacitos: 'cacito',
  punado: 'puñado',
};

/** Meal names a heading may carry, as the trainer would read them. */
const MEAL_WORDS: [RegExp, string, string][] = [
  [/^desayuno\b/, 'Desayuno', '08:00'],
  [/^post[\s-]?desayuno\b/, 'Post desayuno', '09:00'],
  [/^media manana\b/, 'Media mañana', '11:00'],
  [/^almuerzo\b/, 'Almuerzo', '14:00'],
  [/^merienda\b/, 'Merienda', '17:30'],
  [/^pre[\s-]?entreno\b/, 'Preentreno', '17:00'],
  [/^intra[\s-]?entreno\b/, 'Intraentreno', '18:00'],
  [/^post[\s-]?entreno\b/, 'Post entreno', '19:00'],
  [/^post[\s-]?cena\b/, 'Post cena', '22:30'],
  [/^cena\b/, 'Cena', '21:00'],
  [/^antes de dormir\b/, 'Antes de dormir', '23:00'],
];

const NUMBERED_TIMES = ['08:00', '11:00', '14:00', '17:00', '20:30', '22:30'];

/** A heading: "COMIDA 3: Preentreno", "COMIDA 1 (desayuno)", "POST-CENA :", "INTRAENTRENO: 7 gr…". */
function heading(line: string): { name: string; time: string; rest: string } | null {
  const f = fold(line);
  const numbered = f.match(/^\s*comida\s*(\d+)\s*[:.\-–]?\s*/);
  if (numbered) {
    const n = Number(numbered[1]);
    let rest = line.slice(numbered[0].length).trim();
    let label = '';
    let time = NUMBERED_TIMES[n - 1] ?? '12:00';
    const r = fold(rest).replace(/^\(\s*/, '');
    for (const [re, name, t] of [...MEAL_WORDS, [/^comida post[\s-]?entreno\b/, 'Post entreno', '19:00'] as [RegExp, string, string]]) {
      const m = r.match(re);
      if (!m) continue;
      label = name;
      time = t;
      const skip = rest.length - r.length + m[0].length;
      rest = rest.slice(skip).replace(/^\s*\)?\s*[:.\-–]?\s*/, '');
      break;
    }
    return { name: label ? `Comida ${n} · ${label}` : `Comida ${n}`, time, rest };
  }
  for (const [re, name, time] of MEAL_WORDS) {
    const m = f.match(new RegExp(re.source + /(?:\s*(?:\([^)]*\))?\s*[:.\-–]\s*|\s*$)/.source));
    if (m && m.index === 0) return { name, time, rest: line.slice(m[0].length).trim() };
  }
  return null;
}

const AMOUNT = /^(\d+(?:[.,]\d+)?|½|¼|¾|1\/2|1\/4|medio|media)\s*(kg|gramos?|grs?\.?|g\.?|ml|cl|l)?(?![a-z])\s*/;
const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '1/2': 0.5, '1/4': 0.25, medio: 0.5, media: 0.5 };

/** "200gr de pollo/pavo" → amount, unit and food; null when there is no amount. */
export function readPiece(piece: string): DraftFood | null {
  const text = piece.replace(/^[\s\-•·]+|[\s,.;]+$/g, '');
  const f = fold(text);
  const m = f.match(AMOUNT);
  if (!m) return null;
  let amount = FRACTIONS[m[1]] ?? Number(m[1].replace(',', '.'));
  const u = (m[2] ?? '').replace('.', '');
  let unit: Unit = 'ud';
  if (u === 'kg') [unit, amount] = ['g', amount * 1000];
  else if (u === 'l') [unit, amount] = ['ml', amount * 1000];
  else if (u === 'cl') [unit, amount] = ['ml', amount * 10];
  else if (u === 'ml') unit = 'ml';
  else if (u) unit = 'g';
  let at = m[0].length;
  let unitName = '';
  if (unit === 'ud') {
    const w = f.slice(at).match(/^([a-z]+)\s*/);
    if (w && w[1] in SERVINGS) {
      unitName = SERVINGS[w[1]];
      at += w[0].length;
    }
  }
  const de = f.slice(at).match(/^de\s+/);
  if (de) at += de[0].length;
  const rest = text.slice(at).trim();
  if (!rest || !(amount > 0)) return null;
  // Options: "boniato o patata", "pollo/pavo", "verduras ó 200gr lechuga".
  // "kornflakes (los mezclas todo)": what is in brackets is a remark, not the food.
  const remark = rest.match(/\s*\(([^)]*)\)\s*/);
  const named = remark ? rest.replace(remark[0], ' ').trim() : rest;
  const [food, ...others] = named.split(/\s+(?:o|ó|u)\s+|\s*\/\s*/i).map((s) => s.trim());
  const alternatives = others
    .map((o) => {
      const a = fold(o).match(AMOUNT);
      return (a ? o.slice(a[0].length).replace(/^de\s+/i, '') : o).trim();
    })
    .filter(Boolean);
  return { text, amount, unit, unitName, food, alternatives, ...(remark?.[1].trim() ? { remark: remark[1].trim() } : {}) };
}

/** Split a line into pieces: at " + " and before a new amount ("Tortita 200gr de claras 2 huevo"). */
export function splitPieces(line: string): string[] {
  return line
    .split(/(?:^|\s)\+|\+(?=\s)/)
    .flatMap((p) => p.split(/\s+(?=(?:\d+(?:[.,]\d+)?|½|¼|¾)\s*(?:kg|gr?s?|gramos?|ml)?\.?\s*[a-zA-ZñÑáéíóúÁÉÍÓÚ])(?<!(?:omega|vitamina|d|b|\s[oóu])\s+)/))
    .map((p) => p.trim())
    .filter((p) => p && /[\p{L}\d]/u.test(p));
}

export function readDietDocument(lines: string[]): DraftDiet[] {
  const diets: DraftDiet[] = [{ label: '', meals: [], notes: [] }];
  let diet = diets[0];
  let meal: DraftMeal | null = null;
  let section: 'start' | 'supplements' | 'meals' | 'notes' = 'start';

  for (const raw of lines) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line) continue;
    const f = plain(line);
    if (/^plan nutricional\b/.test(f) && f.length < 40) continue;

    // A second diet in the same document: "Días de no entreno", "Dieta días de descanso".
    const day = f.match(/^(?:dieta\s+)?(?:para\s+)?(?:los\s+)?dias?\s+de\s+(no entreno|descanso|entreno)\b/);
    if (day) {
      const label = day[1] === 'entreno' ? 'Entreno' : day[1] === 'descanso' ? 'Descanso' : 'No entreno';
      if (diet.meals.length) {
        if (!diet.label) diet.label = label === 'Entreno' ? 'No entreno' : 'Entreno';
        diet = { label, meals: [], notes: [] };
        diets.push(diet);
      } else diet.label = label;
      meal = null;
      section = 'start';
      continue;
    }
    if (/^suplementacion\b/.test(f)) {
      section = 'supplements';
      continue;
    }
    if (/^(observaciones|notas|recomendaciones)\b/.test(f)) {
      section = 'notes';
      meal = null;
      continue;
    }
    if (line.startsWith('*') || section === 'notes') {
      diet.notes.push(line.replace(/^\*+\s*|\s*\*+$/g, ''));
      continue;
    }

    // In the supplements block only a numbered meal ends it ("Cena: 2gr omega 3" is a supplement).
    const h = section === 'supplements' && !/^comida\s*\d/.test(f) ? null : heading(line);
    if (h) {
      meal = { name: h.name, time: h.time, foods: [], notes: [] };
      diet.meals.push(meal);
      section = 'meals';
      if (!h.rest) continue;
      if (!/\d|½/.test(h.rest)) {
        meal.notes.push(h.rest);
        continue;
      }
      addLine(meal, h.rest);
      continue;
    }
    if (section === 'supplements' || !meal) {
      diet.notes.push(line);
      continue;
    }
    addLine(meal, line);
  }

  // Meals with no foods (intra-workout supplements, "la comida que te toque") become notes.
  for (const d of diets) {
    for (const m of d.meals.filter((m) => !m.foods.length))
      d.notes.push(`${m.name}: ${m.notes.join(' · ') || '(sin alimentos)'}`);
    d.meals = d.meals.filter((m) => m.foods.length);
  }
  return diets.filter((d) => d.meals.length);
}

function addLine(meal: DraftMeal, line: string) {
  for (const piece of splitPieces(line)) {
    if (SUPPLEMENT.test(plain(piece))) {
      meal.notes.push(piece);
      continue;
    }
    const food = readPiece(piece);
    if (!food) {
      meal.notes.push(piece.replace(/[\s,.;]+$/, ''));
      continue;
    }
    // "1 kiwi con canela": the food is the kiwi; what goes with it is a note.
    const withIdx = plain(food.food).search(/\s(con|y)\s/);
    if (withIdx > 0 && !/^(cafe|te|infusion)\b/.test(plain(food.food))) {
      const tail = food.food.slice(withIdx).trim();
      food.food = food.food.slice(0, withIdx).trim();
      meal.notes.push(tail);
    }
    if (food.remark) meal.notes.push(`${food.food}: ${food.remark}`);
    meal.foods.push(food);
  }
}
