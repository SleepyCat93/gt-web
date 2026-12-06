import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { login, logout } from '../api/auth';
import { fakeFetch, page } from './fakeWger';

let acceptedDaysAgo = 1;
let trainer = false;

function wger() {
  return fakeFetch((url, init) => {
    const p = url.pathname;
    if (p === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (p === '/api/v2/consent/')
      return { body: { required_version: '1', accepted_version: '1', accepted: new Date(Date.now() - acceptedDaysAgo * 86_400_000).toISOString() } };
    if (p === '/api/v2/trainer-client/') return trainer ? { body: page([]) } : { status: 403 };
    if (p === '/api/v2/gym-member/') return { status: 403 };
    if (p === '/api/v2/userprofile/' && init.method === 'PATCH') return { body: { username: 'nueva', ...JSON.parse(String(init.body)) } };
    if (p === '/api/v2/userprofile/') return { body: { username: 'nueva', email: '', birthdate: null, height: null, gender: null, time_zone: '' } };
    if (p === '/api/v2/weightentry/' && init.method === 'POST') return { status: 201, body: { id: 1, ...JSON.parse(String(init.body)) } };
    if (p.startsWith('/api/v2/')) return { body: page([]) };
  });
}

function renderApp() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  acceptedDaysAgo = 1;
  trainer = false;
  logout();
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

it('welcomes a new client once: starting data, then the guide', async () => {
  const calls = wger();
  await login('nueva', 'x');
  const user = userEvent.setup();
  const { unmount } = renderApp();
  await user.click(await screen.findByRole('button', { name: 'Empezar' }));
  await user.type(screen.getByLabelText('Peso de hoy (kg)'), '68,4');
  await user.type(screen.getByLabelText('Altura (cm)'), '165');
  await user.click(screen.getByRole('button', { name: 'Guardar y seguir' }));
  // Then the phone's alerts, asked right there (this browser cannot send them, so it just goes on).
  expect(await screen.findByRole('heading', { name: 'Avisos del móvil' })).toBeInTheDocument();
  await user.click(await screen.findByRole('button', { name: 'Seguir' }));
  expect(await screen.findByText('Dónde está cada cosa')).toBeInTheDocument();
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/weightentry/')?.body).toMatchObject({ weight: 68.4 });
  expect(calls.find((c) => c.method === 'PATCH' && c.url === '/api/v2/userprofile/')?.body).toMatchObject({ height: 165 });
  await user.click(screen.getByRole('button', { name: 'Ir a mi diario' }));
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Bienvenida' })).not.toBeInTheDocument());

  unmount();
  renderApp();
  await screen.findAllByRole('link', { name: /Diario/ });
  expect(screen.queryByRole('region', { name: 'Bienvenida' })).not.toBeInTheDocument();
});

it('is not shown to trainers nor to clients who signed up long ago', async () => {
  trainer = true;
  wger();
  await login('nueva', 'x');
  const first = renderApp();
  await screen.findAllByRole('link', { name: /Diario/ });
  expect(screen.queryByRole('region', { name: 'Bienvenida' })).not.toBeInTheDocument();
  first.unmount();

  trainer = false;
  acceptedDaysAgo = 60;
  renderApp();
  await screen.findAllByRole('link', { name: /Diario/ });
  expect(screen.queryByRole('region', { name: 'Bienvenida' })).not.toBeInTheDocument();
});
