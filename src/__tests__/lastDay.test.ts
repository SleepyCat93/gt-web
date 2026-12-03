import { expect, it } from 'vitest';
import { lastDay } from '../lib/workout';
import type { WorkoutLog } from '../api/training';

const log = (id: string, date: string, weight: number): WorkoutLog => ({
  id,
  date,
  session: null,
  routine: null,
  iteration: null,
  slot_entry: null,
  exercise: 7,
  repetitions: 10,
  weight,
});

it('takes the sets of the last day, oldest first, even without a routine', () => {
  // newest first, as the API returns them
  const history = [
    log('c', '2026-11-27T16:30:00+01:00', 60),
    log('b', '2026-11-27T16:23:00+01:00', 55),
    log('a', '2026-11-20T16:20:00+01:00', 50),
  ];
  expect(lastDay(history).map((l) => l.id)).toEqual(['b', 'c']);
});

it('is empty without history', () => {
  expect(lastDay([])).toEqual([]);
});
