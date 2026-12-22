import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import BottomNav from '../components/BottomNav';

describe('BottomNav', () => {
  it('shows the five daily destinations and opens the menu', async () => {
    const onMenu = vi.fn();
    render(
      <MemoryRouter initialEntries={['/']}>
        <BottomNav onMenu={onMenu} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Diario' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Entreno' })).toHaveAttribute('href', '/ejercicios');
    expect(screen.getByRole('link', { name: 'Check-In' })).toHaveAttribute('href', '/checkin');
    expect(screen.getByRole('link', { name: 'Informes' })).toHaveAttribute('href', '/informes');
    await userEvent.click(screen.getByRole('button', { name: 'Menú' }));
    expect(onMenu).toHaveBeenCalledOnce();
  });

  it('hides during a workout', () => {
    render(
      <MemoryRouter initialEntries={['/ejercicios/entreno']}>
        <BottomNav onMenu={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('navigation', { name: 'Navegación principal' })).not.toBeInTheDocument();
  });
});
