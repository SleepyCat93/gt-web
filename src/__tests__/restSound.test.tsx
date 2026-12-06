import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import RestAlarmCard from '../components/RestAlarmCard';
import { DEFAULT_REST_SOUND, getRestSound, resetRestSoundCache, soundUrl } from '../lib/restSound';

function renderCard() {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <RestAlarmCard />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  resetRestSoundCache();
});
afterEach(() => vi.restoreAllMocks());

it('rings the boxing bell by default and remembers another sound', async () => {
  expect(DEFAULT_REST_SOUND).toBe('campana');
  const user = userEvent.setup();
  renderCard();
  expect(screen.getByRole('radio', { name: 'Campana de boxeo' })).toBeChecked();
  await user.click(screen.getByRole('radio', { name: 'Gong' }));
  expect(getRestSound()).toBe('gong');
  expect(localStorage.getItem('gt.restSound')).toBe('gong');
  resetRestSoundCache();
  expect(getRestSound()).toBe('gong');
});

it('plays a sound to try it, with a buzz', async () => {
  const play = vi.spyOn(window.HTMLMediaElement.prototype, 'play');
  const vibrate = vi.fn();
  Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
  const user = userEvent.setup();
  renderCard();
  await user.click(screen.getByRole('button', { name: 'Probar alarma digital' }));
  expect(play).toHaveBeenCalled();
  expect((play.mock.instances.at(-1) as unknown as HTMLAudioElement).src).toContain(soundUrl('alarma'));
  expect(vibrate).toHaveBeenCalled();
});

it('explains when the browser cannot ring with the screen locked', async () => {
  renderCard();
  expect(await screen.findByText(/Este navegador no puede avisar con la pantalla bloqueada/)).toBeInTheDocument();
});
