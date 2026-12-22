import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import DiaryPage from '../pages/DiaryPage';
import { addLogItem, deleteLogItem, getDayLog, getIngredient, getRangeLog } from '../api/nutrition';

const DAY = '2026-12-22';
const YESTERDAY = '2026-12-21';

const ingredient = {
  id: 1, name: 'Yogur', brand: null, code: null,
  energy: 100, protein: 10, carbohydrates: 5, fat: 2,
};

const sourceItem = {
  id: 'src1', plan: 'diary', meal: 'm0', ingredient: 1, weight_unit: null,
  datetime: `${YESTERDAY}T12:00:00`, amount: 100,
};
const existingItem = { ...sourceItem, id: 'existing', datetime: `${DAY}T12:00:00`, amount: 50 };

vi.mock('../api/nutrition', () => ({
  MEAL_NAMES: ['Desayuno', 'Comida', 'Merienda', 'Cena'],
  MEAL_TIMES: { Desayuno: '08:00', Comida: '14:00', Merienda: '18:00', Cena: '21:00' },
  addLogItem: vi.fn(),
  createSavedMeal: vi.fn(),
  deleteLogItem: vi.fn(),
  getDayLog: vi.fn(),
  getIngredient: vi.fn(),
  getRangeLog: vi.fn(),
}));
vi.mock('../api/diets', () => ({
  activeOn: () => [],
  dietLogs: vi.fn().mockResolvedValue([]),
  listAssigned: vi.fn().mockResolvedValue([]),
}));
vi.mock('../components/ActivitySummary', () => ({ default: () => null }));
vi.mock('../components/DietOfDay', () => ({ default: () => null }));
// Mutable so a test can drop every goal and exercise the no-goals branch.
let mockGoals: { energy: number | null; protein: number | null; carbohydrates: number | null; fat: number | null } = {
  energy: 2000, protein: 100, carbohydrates: 200, fat: 60,
};
let mockLogItems: typeof sourceItem[] = [];
// null = plain client (goals are the trainer's call); [] = trainer with clients.
let mockClientsData: unknown = null;

vi.mock('../hooks', () => ({
  keys: {
    day: (planId: string, day: string) => ['day', planId, day],
    month: (planId: string, month: string) => ['month', planId, month],
  },
  useDiary: () => ({
    data: {
      planId: 'diary',
      meals: [{ id: 'm0', plan: 'diary', name: 'Desayuno', time: '08:00' }],
      goals: mockGoals,
    },
    isPending: false, isError: false,
  }),
  useActingAs: () => null,
  useMyClients: () => ({ data: mockClientsData }),
  useDayLog: () => ({ data: mockLogItems, isPending: false, isError: false }),
  useGoals: () => mockGoals,
  useIngredientsState: () => ({ map: new Map([[1, ingredient]]), pending: false }),
  useLoggedDays: () => ({ data: new Set<string>() }),
}));

function renderDiary() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/?day=${DAY}`]}>
        <DiaryPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGoals = { energy: 2000, protein: 100, carbohydrates: 200, fat: 60 };
  mockLogItems = [];
  mockClientsData = null;
  vi.mocked(getDayLog).mockImplementation(async (_plan, day) => (day === DAY ? [existingItem] : [sourceItem]));
  vi.mocked(getRangeLog).mockResolvedValue([sourceItem]);
  vi.mocked(getIngredient).mockResolvedValue(ingredient as never);
  vi.mocked(addLogItem).mockResolvedValue({ id: 'created-1' } as never);
  vi.mocked(deleteLogItem).mockResolvedValue(undefined as never);
});
afterEach(() => vi.unstubAllGlobals());

describe('DiaryPage trend', () => {
  it('exposes the seven-day trend as a labelled image for screen readers', async () => {
    renderDiary();
    const trend = await screen.findByRole('img', { name: /Calorías de los últimos siete días:/ });
    expect(trend).toHaveAccessibleName(/100 kcal/);
    expect(trend).toHaveAccessibleName(/0 kcal/);
  });
});

describe('DiaryPage copy day', () => {
  it('asks before copying onto a day that already has entries and does not add yet', async () => {
    renderDiary();
    await userEvent.click(await screen.findByRole('button', { name: 'Copiar de ayer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('ya tiene comidas');
    expect(addLogItem).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Añadir igualmente' }));
    await waitFor(() => expect(addLogItem).toHaveBeenCalledTimes(1));
    expect(addLogItem).toHaveBeenCalledWith(expect.objectContaining({ day: DAY, ingredientId: 1, amount: 100 }));
    expect(await screen.findByText('Día copiado.')).toBeInTheDocument();
  });

  it('rolls back what was added when a later item fails', async () => {
    vi.mocked(getDayLog).mockImplementation(async (_plan, day) =>
      day === DAY ? [] : [sourceItem, { ...sourceItem, id: 'src2' }],
    );
    vi.mocked(addLogItem)
      .mockResolvedValueOnce({ id: 'created-1' } as never)
      .mockRejectedValueOnce(new Error('server'));
    renderDiary();
    await userEvent.click(await screen.findByRole('button', { name: 'Copiar de ayer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo copiar el día');
    expect(deleteLogItem).toHaveBeenCalledWith('created-1');
  });
});

describe('DiaryPage ring mode switch', () => {
  it('shows the Comido/Queda/Ambos switch when there are goals and changes the centre number', async () => {
    mockLogItems = [existingItem]; // 50 g of a 100 kcal/100 g ingredient
    renderDiary();
    const queda = await screen.findByRole('button', { name: 'Queda' });
    expect(screen.getByTestId('day-kcal')).toHaveTextContent('50');
    await userEvent.click(queda);
    // 2000 kcal goal minus the 50 kcal eaten.
    expect(screen.getByTestId('day-left')).toHaveTextContent('1950');
    expect(await screen.findByText('Quedan 1950 kcal')).toBeInTheDocument();
  });

  it('hides the dead switch without goals and tells a plain client the trainer sets them', async () => {
    mockGoals = { energy: null, protein: null, carbohydrates: null, fat: null };
    renderDiary();
    expect(await screen.findByText('Sin objetivos: los pone tu entrenador.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /define/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Comido' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Queda' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ambos' })).not.toBeInTheDocument();
  });

  it('links a trainer without goals to Ajustes, where they can set them', async () => {
    mockGoals = { energy: null, protein: null, carbohydrates: null, fat: null };
    mockClientsData = []; // a trainer: useMyClients returns data (SettingsPage's rule)
    renderDiary();
    expect(await screen.findByText(/Sin objetivos:/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /define sus calorías y macros/ })).toHaveAttribute('href', '/ajustes');
    expect(screen.queryByRole('button', { name: 'Queda' })).not.toBeInTheDocument();
  });
});

describe('DiaryPage summary actions layout', () => {
  it('shows the nutrient detail as a full-width disclosure and exports as a secondary row', async () => {
    renderDiary();
    const toggle = await screen.findByRole('button', { name: 'Detalle de nutrientes' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveClass('detail-toggle');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Ocultar detalle' })).toBeInTheDocument();

    expect(screen.getByRole('group', { name: 'Copiar comidas entre días' })).toContainElement(
      screen.getByRole('button', { name: 'Copiar de ayer' }),
    );
    expect(screen.getByRole('button', { name: 'Copiar al día siguiente' })).toBeInTheDocument();
    // Copy is the primary pair (amber tint via .copy-btn); export is a
    // plain text link, not another bordered ghost button.
    expect(screen.getByRole('button', { name: 'Copiar de ayer' })).toHaveClass('copy-btn');
    expect(screen.getByRole('button', { name: 'Copiar al día siguiente' })).toHaveClass('copy-btn');
    expect(screen.getByText('Exportar')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Día (CSV)' })).toHaveClass('export-btn');
    expect(screen.getByRole('button', { name: 'Semana (CSV)' })).toHaveClass('export-btn');
  });
});

describe('DiaryPage CSV export', () => {
  it('downloads a day CSV with the header and the row', async () => {
    // jsdom's Blob has no text(); capture the parts through a minimal stand-in.
    class FakeBlob {
      parts: string[];
      constructor(parts: string[]) {
        this.parts = parts;
      }
      async text() {
        return this.parts.join('');
      }
    }
    let captured: FakeBlob | null = null;
    vi.stubGlobal('Blob', FakeBlob);
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: (blob: FakeBlob) => { captured = blob; return 'blob:csv'; },
      revokeObjectURL: vi.fn(),
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    renderDiary();
    await userEvent.click(await screen.findByRole('button', { name: 'Día (CSV)' }));
    await waitFor(() => expect(click).toHaveBeenCalledOnce());
    expect(captured).not.toBeNull();
    const text = await (captured as unknown as FakeBlob).text();
    expect(text).toContain('fecha;comida;alimento;cantidad;unidad;kcal;proteina_g;hidratos_g;grasa_g');
    expect(text).toContain('Desayuno');
    expect(text).toContain('Yogur');
    expect(text).toContain('100');
  });
});
