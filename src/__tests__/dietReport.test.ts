import { expect, it } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { readDietDocument, readPiece, splitPieces } from '../lib/dietReport';
import { aliasKey, searchTerms, standardGrams, storeKey } from '../lib/dietMatch';
import { docxBytesLines, docxParagraphs } from '../lib/docxText';

/** A diet written the way trainers write them (made up, no real person). */
const DOC = [
  'PLAN NUTRICIONAL',
  'Suplementación',
  '**En ayunas: cardio 40 min**',
  '1 cap de berberina + 1 multivitamínico',
  'Cena : 2gr Omega 3 + 400mcg magnesio',
  'COMIDA 1 (desayuno)',
  'Tortita 200gr de claras 2 huevo + 75gr de avena + 100gr de frutos rojos con canela',
  '1 taza de café solo',
  'COMIDA 2 media mañana',
  '200gr de pollo/pavo',
  '+ 140gr de piña ½ aguacate',
  'COMIDA 3: Preentreno',
  '2 latas de atún al natural',
  '3 rodajas de piña',
  'COMIDA 4: comida postentreno muévela como te haga falta',
  '50 gr de kornflakes ( los mezclas todo)',
  'COMIDA 5:',
  '200gr verduras a la plancha ó 200gr lechuga o canónigos',
  '250gr de boniato o patata',
  '+ 10 ml aove',
  '1 gr de berberina justo antes de la cena',
  'POST-CENA :',
  '1 perla de omega 3',
  'INTRAENTRENO:7 gr de Maps con 10gr de creatina',
  'POST-ENTRENO: la comida que te toque.',
  '*3 litros de agua al día',
  'Dieta días de no entreno :',
  'COMIDA 1:',
  'Tortilla 200gr claras + 2 huevos enteros',
  'POST-CENA :',
  '150gr de kefir 0%',
  'OBSERVACIONES',
  'Puedes usar especias las que quieras.',
];

it('reads meals, foods with amounts and two diets', () => {
  const [train, rest, ...more] = readDietDocument(DOC);
  expect(more).toHaveLength(0);
  expect(train.label).toBe('Entreno');
  expect(rest.label).toBe('No entreno');
  expect(train.meals.map((m) => m.name)).toEqual([
    'Comida 1 · Desayuno',
    'Comida 2 · Media mañana',
    'Comida 3 · Preentreno',
    'Comida 4 · Post entreno',
    'Comida 5',
  ]);
  const foods = (i: number) => train.meals[i].foods.map((f) => [f.amount, f.unit, f.unitName, f.food]);
  expect(foods(0)).toEqual([
    [200, 'g', '', 'claras'],
    [2, 'ud', '', 'huevo'],
    [75, 'g', '', 'avena'],
    [100, 'g', '', 'frutos rojos'],
    [1, 'ud', 'taza', 'café solo'],
  ]);
  expect(train.meals[0].notes).toContain('Tortita');
  expect(train.meals[0].notes).toContain('con canela');
  expect(foods(1)).toEqual([
    [200, 'g', '', 'pollo'],
    [140, 'g', '', 'piña'],
    [0.5, 'ud', '', 'aguacate'],
  ]);
  expect(train.meals[1].foods[0].alternatives).toEqual(['pavo']);
  expect(foods(2)).toEqual([
    [2, 'ud', 'lata', 'atún al natural'],
    [3, 'ud', 'rodaja', 'piña'],
  ]);
  expect(foods(3)).toEqual([[50, 'g', '', 'kornflakes']]);
  expect(train.meals[3].notes).toEqual(['muévela como te haga falta', 'kornflakes: los mezclas todo']);
  expect(foods(4)).toEqual([
    [200, 'g', '', 'verduras a la plancha'],
    [250, 'g', '', 'boniato'],
    [10, 'ml', '', 'aove'],
  ]);
  expect(train.meals[4].foods[0].alternatives).toEqual(['lechuga', 'canónigos']);
  expect(train.meals[4].notes).toEqual(['1 gr de berberina justo antes de la cena']);
  // Supplements, empty meals and advice are kept as notes.
  expect(train.notes).toEqual(
    expect.arrayContaining([
      '1 cap de berberina + 1 multivitamínico',
      'Cena : 2gr Omega 3 + 400mcg magnesio',
      '3 litros de agua al día',
      'Post cena: 1 perla de omega 3',
      'Post entreno: la comida que te toque.',
    ]),
  );
  expect(rest.meals.map((m) => [m.name, m.time, m.foods.map((f) => f.food)])).toEqual([
    ['Comida 1', '08:00', ['claras', 'huevos enteros']],
    ['Post cena', '22:30', ['kefir 0%']],
  ]);
  expect(rest.notes).toContain('Puedes usar especias las que quieras.');
});

it('reads amounts and pieces', () => {
  expect(readPiece('1,5 kg de patata')).toMatchObject({ amount: 1500, unit: 'g', food: 'patata' });
  expect(readPiece('media pechuga')).toMatchObject({ amount: 0.5, unit: 'ud', food: 'pechuga' });
  expect(readPiece('canela')).toBeNull();
  expect(splitPieces('2000uis de vitamina d3+k2')).toEqual(['2000uis de vitamina d3+k2']);
  expect(splitPieces('2gr de omega 3 + 1 kiwi')).toEqual(['2gr de omega 3', '1 kiwi']);
});

it('gives each food a stable key and search terms', () => {
  expect(aliasKey('Proteína ISO')).toBe(aliasKey('proteina iso'));
  expect(aliasKey('Atún al natural')).toBe('atun natural');
  expect(searchTerms('aove')[0]).toBe('aceite de oliva virgen extra');
  expect(searchTerms('plátano troceado')).toEqual(['platano']);
  expect(storeKey('pollo')).toBe('pollo');
  const long = storeKey('bebida almendras vegetal sin azucar barista');
  expect(long).toHaveLength(25);
  expect(long).not.toBe(storeKey('bebida almendras vegetal sin azucar clasica'));
});

/** A minimal .docx: a zip with word/document.xml, deflated like Word does. */
function docx(paragraphs: string[]): Uint8Array {
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    paragraphs.map((p) => `<w:p><w:r><w:t xml:space="preserve">${p}</w:t></w:r></w:p>`).join('') +
    '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Celda</w:t><w:tab/><w:t>uno</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>';
  const name = Buffer.from('word/document.xml');
  const raw = Buffer.from(xml);
  const data = deflateRawSync(raw);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(raw.length, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(raw.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt32LE(0, 42);
  const cdOffset = local.length + name.length + data.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12);
  end.writeUInt32LE(cdOffset, 16);
  return new Uint8Array(Buffer.concat([local, name, data, central, name, end]));
}

it('reads the paragraphs of a .docx on the device', async () => {
  expect(await docxBytesLines(docx(['COMIDA 1:', '200gr de pollo', '   ']))).toEqual(['COMIDA 1:', '200gr de pollo', 'Celda uno']);
});

it('refuses old .doc files and other files', async () => {
  await expect(docxBytesLines(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0]))).rejects.toThrow('.doc antiguo');
  await expect(docxBytesLines(new Uint8Array(100))).rejects.toThrow('no es un .docx');
  expect(() => docxParagraphs('<roto')).toThrow();
});

it('knows the usual weight of pieces and servings', () => {
  expect(standardGrams('huevos enteros', '')).toBe(55);
  expect(standardGrams('Plátano troceado', '')).toBe(120);
  expect(standardGrams('kiwi', '')).toBe(75);
  expect(standardGrams('aguacate', '')).toBe(140);
  expect(standardGrams('atún al natural', 'lata')).toBe(56);
  expect(standardGrams('sardinas al natural', 'lata')).toBe(85);
  expect(standardGrams('piña', 'rodaja')).toBe(80);
  expect(standardGrams('maíz', 'torta')).toBe(8);
  expect(standardGrams('bowl de espinacas', '')).toBeNull();
  expect(standardGrams('algo', 'rodaja')).toBeNull();
});
