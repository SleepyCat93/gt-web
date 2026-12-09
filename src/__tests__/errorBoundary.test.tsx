import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import ErrorBoundary, { isChunkLoadError } from '../components/ErrorBoundary';
import { recentErrors } from '../lib/errorLog';

function Broken(): JSX.Element {
  throw new Error('render failed');
}

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

it('shows what happened and a way on instead of a blank screen, and logs it', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  render(
    <ErrorBoundary resetKey="/a">
      <Broken />
    </ErrorBoundary>,
  );
  expect(screen.getByRole('alert')).toHaveTextContent('Algo ha fallado');
  expect(screen.getByRole('button', { name: 'Recargar' })).toBeInTheDocument();
  expect(recentErrors().some((e) => e.message.includes('render failed'))).toBe(true);
});

it('going to another page clears the error', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { rerender } = render(
    <ErrorBoundary resetKey="/a">
      <Broken />
    </ErrorBoundary>,
  );
  rerender(
    <ErrorBoundary resetKey="/b">
      <p>Otra página</p>
    </ErrorBoundary>,
  );
  expect(screen.getByText('Otra página')).toBeInTheDocument();
});

it('recognises a page that could not be downloaded after an update', () => {
  expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: /assets/x.js'))).toBe(true);
  expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
  expect(isChunkLoadError(new Error('render failed'))).toBe(false);
});
