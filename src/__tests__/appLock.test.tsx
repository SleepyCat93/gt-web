import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const native = vi.hoisted(() => ({
  available: true,
  result: 'ok' as 'ok' | 'cancelled' | 'lockout',
  unlocks: 0,
  listener: null as null | ((s: { isActive: boolean }) => void),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, isPluginAvailable: (n: string) => n === 'AppLock' },
  registerPlugin: () => ({
    status: async () => ({ available: native.available, biometric: native.available }),
    unlock: async () => {
      native.unlocks++;
      if (native.result !== 'ok') throw Object.assign(new Error('no'), { code: native.result });
    },
  }),
}));
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: (_e: string, cb: (s: { isActive: boolean }) => void) => {
      native.listener = cb;
      return Promise.resolve({ remove: () => undefined });
    },
  },
}));
vi.mock('../api/auth', () => ({ logout: vi.fn() }));

import { AppLockCard, AppLockGate, AppLockOffer } from '../components/AppLock';
import { LOCK_AFTER_MS, appLockOn, setAppLock } from '../lib/appLock';
import { logout } from '../api/auth';

function gate() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route
          path="/"
          element={
            <AppLockGate>
              <p>Diario</p>
            </AppLockGate>
          }
        />
        <Route path="/login" element={<p>Login</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  native.available = true;
  native.result = 'ok';
  native.unlocks = 0;
});

it('opens unlocked when the lock is off', () => {
  gate();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(native.unlocks).toBe(0);
});

it('asks at once when the lock is on, and opens with the fingerprint', async () => {
  setAppLock(true);
  gate();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(native.unlocks).toBe(1);
});

it('stays locked after a failed try, and the password way signs out', async () => {
  setAppLock(true);
  native.result = 'lockout';
  gate();
  expect(await screen.findByRole('alert')).toHaveTextContent('Demasiados intentos');
  await userEvent.click(screen.getByRole('button', { name: 'Entrar con contraseña' }));
  expect(logout).toHaveBeenCalled();
  expect(await screen.findByText('Login')).toBeInTheDocument();
});

it('locks again after a while in the background, not after a short rest', async () => {
  setAppLock(true);
  gate();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  native.result = 'cancelled';
  const now = Date.now();
  const spy = vi.spyOn(Date, 'now');
  spy.mockReturnValue(now);
  native.listener!({ isActive: false });
  spy.mockReturnValue(now + 60_000);
  native.listener!({ isActive: true });
  expect(screen.queryByRole('dialog')).toBeNull();
  native.listener!({ isActive: false });
  spy.mockReturnValue(now + 60_000 + LOCK_AFTER_MS);
  native.listener!({ isActive: true });
  expect(await screen.findByRole('dialog', { name: 'CatTrainer está bloqueada' })).toBeInTheDocument();
  spy.mockRestore();
});

it('turns on in Settings only after one unlock', async () => {
  native.result = 'cancelled';
  render(<AppLockCard />);
  const box = screen.getByRole('checkbox', { name: 'Pedir la huella al abrir la app' });
  await waitFor(() => expect(box).toBeEnabled());
  await userEvent.click(box);
  expect(appLockOn()).toBe(false);
  native.result = 'ok';
  await userEvent.click(box);
  await waitFor(() => expect(appLockOn()).toBe(true));
});

it('is offered once after signing in', async () => {
  const { unmount } = render(<AppLockOffer />);
  await userEvent.click(await screen.findByRole('button', { name: 'Ahora no' }));
  unmount();
  render(<AppLockOffer />);
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByRole('dialog')).toBeNull();
});
