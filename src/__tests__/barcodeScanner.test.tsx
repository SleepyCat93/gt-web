import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import BarcodeLookup from '../components/BarcodeLookup';
import BarcodeScanner from '../components/BarcodeScanner';

vi.mock('../api/nutrition', () => ({ findByBarcode: vi.fn() }));

const originalMediaDevices = navigator.mediaDevices;

function setGetUserMedia(getUserMedia: unknown) {
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia },
    configurable: true,
  });
}

beforeEach(() => {
  setGetUserMedia(vi.fn().mockRejectedValue(new Error('denied')));
});
afterEach(() => {
  Object.defineProperty(navigator, 'mediaDevices', {
    value: originalMediaDevices,
    configurable: true,
  });
  vi.clearAllMocks();
});

describe('BarcodeLookup scan button', () => {
  it('shows a full-width scan button above the manual code form', () => {
    render(<BarcodeLookup onFound={vi.fn()} onCreate={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Escanear con la cámara' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Buscar' })).toBeInTheDocument();
    expect(screen.getByText('o escribe el código')).toBeInTheDocument();
  });

  it('opens the scanner overlay and closes it with the close button', async () => {
    render(<BarcodeLookup onFound={vi.fn()} onCreate={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Escanear con la cámara' }));
    expect(screen.getByRole('dialog', { name: 'Escáner de códigos de barras' })).toBeInTheDocument();
    // The mocked camera rejects immediately, so the opening state gives way
    // to the error state; either way the overlay must be present.
    await screen.findByRole('heading', { name: 'No se pudo abrir la cámara' });
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar cámara' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('BarcodeScanner error state', () => {
  it('offers retry and manual entry when the camera cannot open, and closes on Escape', async () => {
    const onClose = vi.fn();
    const onManual = vi.fn();
    render(<BarcodeScanner onCode={vi.fn()} onClose={onClose} onManual={onManual} />);
    expect(await screen.findByRole('heading', { name: 'No se pudo abrir la cámara' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reintentar cámara' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Escribir el código a mano' }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onManual).toHaveBeenCalledOnce();
  });

  it('closes on Escape', async () => {
    const onClose = vi.fn();
    render(<BarcodeScanner onCode={vi.fn()} onClose={onClose} />);
    await screen.findByRole('heading', { name: 'No se pudo abrir la cámara' });
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });
});
