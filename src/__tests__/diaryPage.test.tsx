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
vi.mock('../hooks', () => ({
  keys: {
    day: (planId: string, day: string) => ['day', planId, day],
    month: (planId: string, month: string) => ['month', planId, month],
  },
  useDiary: () => ({
    data: {
      planId: 'diary',
      meals: [{ id: 'm0', plan: 'diary', name: 'Desayuno', time: '08:00' }],
      goals: { energy: 2000, protein: 100, carbohydrates: 200, fat: 60 },
    },
    isPending: false, isError: false,
  }),
  useDayLog: () => ({ data: [], isPending: false, isError: false }),
  useGoals: () => ({ energy: 2000, protein: 100, carbohydrates: 200, fat: 60 }),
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
    await userEvent.click(await screen.findByRole('button', { name: 'Copiar el día anterior' }));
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
    await userEvent.click(await screen.findByRole('button', { name: 'Copiar el día anterior' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo copiar el día');
    expect(deleteLogItem).toHaveBeenCalledWith('created-1');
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
    await userEvent.click(await screen.findByRole('button', { name: 'Exportar día (CSV)' }));
    await waitFor(() => expect(click).toHaveBeenCalledOnce());
    expect(captured).not.toBeNull();
    const text = await (captured as unknown as FakeBlob).text();
    expect(text).toContain('fecha;comida;alimento;cantidad;unidad;kcal;proteina_g;hidratos_g;grasa_g');
    expect(text).toContain('Desayuno');
    expect(text).toContain('Yogur');
    expect(text).toContain('100');
  });
});
