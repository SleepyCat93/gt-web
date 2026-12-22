import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { prefetchPages } from '../App';

// All lazy page modules are mocked so prefetchPages() can import them in
// the test environment without pulling in the real pages.
vi.mock('../pages/AddFoodPage', () => ({ default: () => null }));
vi.mock('../pages/SavedMealsPage', () => ({ default: () => null }));
vi.mock('../pages/CheckInPage', () => ({ default: () => null }));
vi.mock('../pages/SettingsPage', () => ({ default: () => null }));
vi.mock('../pages/ExercisesPage', () => ({ default: () => null }));
vi.mock('../pages/WorkoutPage', () => ({ default: () => null }));
vi.mock('../pages/ExerciseLibraryPage', () => ({ default: () => null }));
vi.mock('../pages/ClientsPage', () => ({ default: () => null }));
vi.mock('../pages/RoutineEditorPage', () => ({ default: () => null }));
vi.mock('../pages/DietsPage', () => ({ default: () => null }));
vi.mock('../pages/DietEditorPage', () => ({ default: () => null }));
vi.mock('../pages/DietImportPage', () => ({ default: () => null }));
vi.mock('../pages/ReportsPage', () => ({ default: () => null }));
vi.mock('../pages/TeamPage', () => ({ default: () => null }));
vi.mock('../pages/MedicationPage', () => ({ default: () => null }));
vi.mock('../pages/LabsPage', () => ({ default: () => null }));
vi.mock('../pages/ProgressPage', () => ({ default: () => null }));
vi.mock('../pages/CyclePage', () => ({ default: () => null }));

describe('prefetchPages', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('schedules the second batch 4 seconds out, instead of fetching every page at once', () => {
    const setTimeoutSpy = vi.spyOn(window, 'setTimeout');
    prefetchPages();
    // The first batch (Workout, Check-In, Reports) is kicked off immediately
    // by the dynamic imports in prefetchPages; only the rest wait.
    expect(setTimeoutSpy).toHaveBeenCalledTimes(1);
    expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 4_000);
    // Advancing less than the delay must not run the second batch.
    vi.advanceTimersByTime(3_999);
    expect(setTimeoutSpy).toHaveBeenCalledTimes(1);
    // Reaching the delay runs exactly the scheduled callback.
    vi.advanceTimersByTime(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
