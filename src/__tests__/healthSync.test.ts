import { expect, it } from 'vitest';
import { cardioByDay, planSync, sleepByDay, weightByDay } from '../lib/healthSync';

it('adds only what the app lacks and never lowers a typed value', () => {
  const plan = planSync(
    {
      steps: new Map([
        ['2026-11-28', 8000.4],
        ['2026-11-29', 3000],
        ['2026-11-30', 12000],
      ]),
      weight: new Map([
        ['2026-11-29', 72.46],
        ['2026-11-30', 72.1],
      ]),
      sleep: new Map([
        ['2026-11-29', 7.4],
        ['2026-11-30', 6],
      ]),
      cardio: new Map([['2026-11-30', 31.6]]),
    },
    {
      steps: new Map([
        ['2026-11-29', 5000],
        ['2026-11-30', 9000],
      ]),
      weightDays: new Set(['2026-11-30']),
      sleep: new Map([['2026-11-30', 8]]),
      cardio: new Map([['2026-11-30', 20]]),
    },
  );
  expect(plan.steps).toEqual([
    { day: '2026-11-28', value: 8000 },
    { day: '2026-11-30', value: 12000 },
  ]);
  expect(plan.weight).toEqual([{ day: '2026-11-29', value: 72.5 }]);
  expect(plan.sleep).toEqual([{ day: '2026-11-29', hours: 7.5 }]);
  expect(plan.cardio).toEqual([{ day: '2026-11-30', value: 32 }]);
});

it('never replaces a typed sleep, not even 0 h', () => {
  const plan = planSync(
    {
      steps: new Map(),
      weight: new Map(),
      sleep: new Map([
        ['2026-11-28', 7],
        ['2026-11-29', 6.5],
      ]),
      cardio: new Map(),
    },
    {
      steps: new Map(),
      weightDays: new Set(),
      sleep: new Map([
        ['2026-11-28', 0],
        ['2026-11-29', null],
      ]),
      cardio: new Map(),
    },
  );
  // 0 h is a typed record and stays; null means «no anotado» and gets filled.
  expect(plan.sleep).toEqual([{ day: '2026-11-29', hours: 6.5 }]);
});

it('turns samples into days', () => {
  const at = (d: string) => new Date(d).toISOString();
  expect(
    cardioByDay([
      { workoutType: 'running', startDate: at('2026-11-30T07:00'), endDate: at('2026-11-30T07:30') },
      { workoutType: 'strengthTraining', startDate: at('2026-11-30T18:00'), endDate: at('2026-11-30T19:00') },
      { workoutType: 'walking', startDate: at('2026-11-30T20:00'), endDate: at('2026-11-30T20:15') },
    ]),
  ).toEqual(new Map([['2026-11-30', 45]]));
  const sleep = sleepByDay([
    {
      startDate: at('2026-11-29T23:30'),
      endDate: at('2026-11-30T07:00'),
      value: 0,
      stages: [
        { stage: 'light', durationMinutes: 240 },
        { stage: 'awake', durationMinutes: 30 },
        { stage: 'deep', durationMinutes: 120 },
        { stage: 'rem', durationMinutes: 60 },
      ],
    },
  ]);
  expect(sleep.get('2026-11-30')).toBe(7);
  expect(
    weightByDay([
      { startDate: at('2026-11-30T21:00'), value: 73 },
      { startDate: at('2026-11-30T07:00'), value: 72.4 },
    ]),
  ).toEqual(new Map([['2026-11-30', 73]]));
});
