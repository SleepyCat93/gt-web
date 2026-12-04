import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const native = vi.hoisted(() => ({ value: false }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native.value } }));

import { isIos, isStandalone, registerServiceWorker, shouldShowInstallHint } from '../lib/pwa';
import InstallHint from '../components/InstallHint';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';
const IPAD_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';

function setUa(ua: string, touch = 0) {
  Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
  Object.defineProperty(navigator, 'maxTouchPoints', { value: touch, configurable: true });
}

beforeEach(() => {
  native.value = false;
  localStorage.clear();
  setUa(IPHONE, 5);
  Object.defineProperty(navigator, 'standalone', { value: undefined, configurable: true });
});

describe('isIos', () => {
  it('detects iPhone, and iPad posing as a Mac with touch', () => {
    expect(isIos(IPHONE, 5)).toBe(true);
    expect(isIos(IPAD_DESKTOP, 5)).toBe(true);
  });
  it('ignores a real Mac and Android', () => {
    expect(isIos(IPAD_DESKTOP, 0)).toBe(false);
    expect(isIos(ANDROID, 5)).toBe(false);
  });
});

describe('install hint', () => {
  it('shows on an iPhone in the browser and stays hidden once dismissed', async () => {
    render(<InstallHint />);
    expect(screen.getByText(/Añadir a pantalla de inicio/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Entendido' }));
    expect(screen.queryByText(/Añadir a pantalla de inicio/)).toBeNull();
    expect(shouldShowInstallHint()).toBe(false);
  });
  it('is not shown once installed on the Home Screen', () => {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
    expect(isStandalone()).toBe(true);
    expect(shouldShowInstallHint()).toBe(false);
  });
  it('is not shown inside the Android app or on other devices', () => {
    native.value = true;
    expect(shouldShowInstallHint()).toBe(false);
    native.value = false;
    setUa(ANDROID, 5);
    expect(shouldShowInstallHint()).toBe(false);
  });
});

describe('registerServiceWorker', () => {
  it('does nothing in development builds or inside the Android app', () => {
    const add = vi.spyOn(window, 'addEventListener');
    registerServiceWorker(false);
    native.value = true;
    registerServiceWorker(true);
    expect(add).not.toHaveBeenCalledWith('load', expect.anything());
    add.mockRestore();
  });
  it('registers /sw.js on load in the web build', () => {
    const register = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'serviceWorker', { value: { register }, configurable: true });
    registerServiceWorker(true);
    window.dispatchEvent(new Event('load'));
    expect(register).toHaveBeenCalledWith('/sw.js', { scope: '/' });
  });
});
