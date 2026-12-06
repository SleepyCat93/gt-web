import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RestAlertsAsk, WelcomeAlerts } from '../components/LockedAlerts';
import * as restAlarm from '../api/restAlarm';

function wrap(ui: React.ReactNode) {
  return render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

it('asks during the rest once, and sets the alarm when allowed', async () => {
  vi.spyOn(restAlarm, 'lockedAlertsState').mockResolvedValue('off');
  const enable = vi.spyOn(restAlarm, 'enableLockedAlerts').mockResolvedValue('on');
  const onEnabled = vi.fn();
  const user = userEvent.setup();
  wrap(<RestAlertsAsk onEnabled={onEnabled} />);
  await user.click(await screen.findByRole('button', { name: 'Sí, avisar' }));
  expect(enable).toHaveBeenCalled();
  expect(onEnabled).toHaveBeenCalled();
  expect(restAlarm.lockedAlertsAsked()).toBe(true);
  expect(screen.queryByRole('group', { name: 'Avisar con la pantalla bloqueada' })).not.toBeInTheDocument();
});

it('does not ask again after «Ahora no»', async () => {
  vi.spyOn(restAlarm, 'lockedAlertsState').mockResolvedValue('off');
  const user = userEvent.setup();
  const first = wrap(<RestAlertsAsk onEnabled={() => {}} />);
  await user.click(await screen.findByRole('button', { name: 'Ahora no' }));
  first.unmount();
  wrap(<RestAlertsAsk onEnabled={() => {}} />);
  await new Promise((r) => setTimeout(r, 0));
  expect(screen.queryByRole('button', { name: 'Sí, avisar' })).not.toBeInTheDocument();
});

it('allows the alerts in the welcome with one tap and moves on', async () => {
  vi.spyOn(restAlarm, 'lockedAlertsState').mockResolvedValue('off');
  vi.spyOn(restAlarm, 'enableLockedAlerts').mockResolvedValue('on');
  const onDone = vi.fn();
  const user = userEvent.setup();
  wrap(<WelcomeAlerts onDone={onDone} />);
  await user.click(await screen.findByRole('button', { name: 'Permitir avisos' }));
  await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
});
