import { expect, it } from 'vitest';
import { readLabReport, reportDate } from '../lib/labReport';

const REPORT = [
  'LABORATORIO DE ANÁLISIS CLÍNICOS',
  'Fecha de extracción: 20/11/2026   Nº petición 12345',
  'BIOQUÍMICA',
  'Glucosa 112 mg/dL 70 - 110',
  'Hemoglobina glicosilada (HbA1c) * 5,9 % 4,0 - 5,6',
  'Colesterol total 214 mg/dL < 200',
  'Colesterol HDL 52 mg/dL > 40',
  'Colesterol LDL 138 mg/dL',
  'Índice aterogénico (Col/HDL) 4,1',
  'Colesterol no HDL 162 mg/dL',
  'Triglicéridos 121 mg/dL 0 - 150',
  'GOT (AST) 23 U/L 5 - 40',
  'GPT (ALT) 31 U/L 5 - 41',
  'HEMATOLOGÍA',
  'Hemoglobina 14,6 g/dL 13,0 - 17,5',
  'Hemoglobina corpuscular media 30,1 pg 27 - 33',
  '25-OH Vitamina D 21,3 ng/mL 30 - 100',
  'Glucosa en orina Negativo',
];

it('reads the known tests with value, unit and range', () => {
  const found = readLabReport(REPORT);
  const by = Object.fromEntries(found.map((f) => [f.test, f]));
  expect(found.map((f) => f.test).sort()).toEqual(['alt', 'ast', 'cholesterol', 'glucose', 'hba1c', 'hdl', 'hemoglobin', 'ldl', 'triglycerides', 'vitamin_d'].sort());
  expect(by.glucose).toMatchObject({ value: '112', unit: 'mg/dL', low: '70', high: '110' });
  expect(by.hba1c).toMatchObject({ value: '5.9', unit: '%', low: '4.0', high: '5.6' });
  expect(by.cholesterol).toMatchObject({ value: '214', low: '', high: '200' });
  expect(by.hdl).toMatchObject({ value: '52', low: '40', high: '' });
  expect(by.ldl).toMatchObject({ value: '138', low: '', high: '' });
  expect(by.hemoglobin).toMatchObject({ value: '14.6', unit: 'g/dL', low: '13.0', high: '17.5' });
  expect(by.vitamin_d).toMatchObject({ value: '21.3', unit: 'ng/mL', low: '30', high: '100' });
  expect(by.ast.name).toBe('GOT (AST)');
});

it('finds the report date', () => {
  expect(reportDate(REPORT)).toBe('2026-11-20');
  expect(reportDate(['Sin fecha'])).toBeNull();
});
