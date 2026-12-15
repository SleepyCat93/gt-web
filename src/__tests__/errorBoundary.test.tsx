import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import ErrorBoundary, { isChunkLoadError } from '../components/ErrorBoundary';
import { recentErrors } from '../lib/errorLog';

function Broken(): JSX.Element {
  throw new Error('render failed');
}

function ChunkBroken(): JSX.Element {
  throw new TypeError('Failed to fetch dynamically imported module: /assets/x.js');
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

it('reloads once after an update error and marks the flag so a second failure only shows', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const onReload = vi.fn();
  render(
    <ErrorBoundary resetKey="/a" onReload={onReload}>
      <ChunkBroken />
    </ErrorBoundary>,
  );
  expect(onReload).toHaveBeenCalledTimes(1);
  expect(sessionStorage.getItem('gt.chunkReload')).not.toBeNull();
  expect(screen.getByRole('alert')).toHaveTextContent('Algo ha fallado');
});

it('shows the error instead of looping when storage is blocked', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const reload = vi.fn();
  const locationDescriptor = Object.getOwnPropertyDescriptor(window, 'location');
  const storageDescriptor = Object.getOwnPropertyDescriptor(window, 'sessionStorage');
  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { ...window.location, reload },
  });
  Object.defineProperty(window, 'sessionStorage', {
    configurable: true,
    get() {
      throw new DOMException('blocked', 'SecurityError');
    },
  });
  try {
    render(
      <ErrorBoundary resetKey="/a">
        <ChunkBroken />
      </ErrorBoundary>,
    );
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Algo ha fallado');
  } finally {
    if (locationDescriptor) Object.defineProperty(window, 'location', locationDescriptor);
    if (storageDescriptor) Object.defineProperty(window, 'sessionStorage', storageDescriptor);
  }
});
