import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ExerciseInfoSheet } from '../components/workout/ExerciseSheets';
import type { Exercise } from '../api/training';

vi.mock('../api/training', () => ({
  exercisesOfCategory: vi.fn(),
  searchExercises: vi.fn(),
}));

const exercise: Exercise = {
  id: 1,
  name: 'Sentadilla',
  description: 'Baja con control.',
  images: ['https://example.test/a.jpg', 'https://example.test/b.jpg'],
  video: null,
  muscles: ['Cuádriceps'],
  musclesSecondary: [],
  equipment: [],
  author: null,
  category: null,
};

describe('ExerciseInfoSheet images', () => {
  it('loads the main picture lazily and decodes it asynchronously', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ExerciseInfoSheet exercise={exercise} onClose={vi.fn()} />
      </QueryClientProvider>,
    );
    const img = screen.getByAltText('Cómo se hace: Sentadilla');
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(img).toHaveAttribute('decoding', 'async');
  });
});
