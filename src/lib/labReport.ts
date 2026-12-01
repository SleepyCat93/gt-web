import { LAB_TESTS } from './clinical';

/** A value read from a lab report, for the person to check before saving. */
export interface FoundResult {
  test: string;
  name: string;
  value: string;
  unit: string;
  low: string;
  high: string;
}

/** How each known test is usually written in Spanish lab reports (lower case, no accents). */
const NAMES: [string, RegExp][] = [
  ['hba1c', /\bhba1c\b|hemoglobina glicosilada|glicohemoglobina|hemoglobina a1c/],
  ['glucose', /\bglucosa\b/],
  ['insulin', /\binsulina\b/],
  ['hdl', /\bhdl\b/],
  ['ldl', /\bldl\b/],
  ['cholesterol', /\bcolesterol\b/],
  ['triglycerides', /\btrigliceridos\b/],
  ['creatinine', /\bcreatinina\b/],
  ['uric_acid', /\bacido urico\b|\burato\b/],
  ['alt', /\bgpt\b|\balt\b|alanina aminotransferasa/],
  ['ast', /\bgot\b|\bast\b|aspartato aminotransferasa/],
  ['tsh', /\btsh\b|tirotropina/],
  ['vitamin_d', /vitamina d\b|25[\s-]*(oh|hidroxi)|calcidiol/],
  ['ferritin', /\bferritina\b/],
  ['b12', /\bb12\b|cobalamina/],
  ['hemoglobin', /^hemoglobina\b(?!.*(glic|a1c))|\bhemoglobina\s+\d/],
];

/** Lines that mention a test but are not its value (other analytes, urine, ratios…). */
const SKIP = /indice|cociente|ratio|orina|corpuscular|\bhcm\b|\bvcm\b|aclaramiento|no hdl/;

const NUMBER = /(?:^|[\s:*])([<>]?\s*\d+(?:[.,]\d+)?)(?![\d/])/;
const RANGE = /(\d+(?:[.,]\d+)?)\s*(?:-|–|—|a|hasta)\s*(\d+(?:[.,]\d+)?)/;
const BOUND = /([<>]=?|menor de|mayor de|inferior a|superior a)\s*(\d+(?:[.,]\d+)?)/;
const UNIT = /^\s*(mg\/dl|g\/dl|mmol\/l|µui\/ml|uui\/ml|mui\/l|mui\/ml|ng\/ml|pg\/ml|u\/l|ui\/l|%|µmol\/l|umol\/l)/i;

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
const dot = (s: string) => s.replace(',', '.').replace(/\s/g, '');

/** One result per known test found in the report's text lines, the first time it appears. */
export function readLabReport(lines: string[]): FoundResult[] {
  const out: FoundResult[] = [];
  for (const line of lines) {
    const low = plain(line);
    if (SKIP.test(low)) continue;
    const hit = NAMES.find(([key, re]) => re.test(low) && !out.some((f) => f.test === key));
    if (!hit) continue;
    const [key, re] = hit;
    const at = low.search(re) + (low.match(re)?.[0].length ?? 0);
    const rest = line.slice(at);
    const value = rest.match(NUMBER);
    if (!value) continue;
    const afterValue = rest.slice((value.index ?? 0) + value[0].length);
    const t = LAB_TESTS.find((x) => x.key === key)!;
    const unit = afterValue.match(UNIT)?.[1] ?? '';
    const range = afterValue.match(RANGE);
    const bound = range ? null : afterValue.match(BOUND);
    const isUpper = bound && /<|menor|inferior/.test(bound[1]);
    out.push({
      test: key,
      name: t.name,
      value: dot(value[1].replace(/[<>]/g, '')),
      unit: unit ? unit.replace(/^uui/i, 'µUI').replace(/^umol/i, 'µmol') : t.unit,
      low: range ? dot(range[1]) : bound && !isUpper ? dot(bound[2]) : '',
      high: range ? dot(range[2]) : bound && isUpper ? dot(bound[2]) : '',
    });
  }
  return out;
}

/** The report's date when it prints one ("Fecha: 20/11/2026"), as YYYY-MM-DD. */
export function reportDate(lines: string[]): string | null {
  for (const line of lines) {
    const m = plain(line).match(/fecha[^0-9]{0,30}(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
    if (!m) continue;
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    const d = `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (!Number.isNaN(new Date(`${d}T12:00`).getTime())) return d;
  }
  return null;
}
