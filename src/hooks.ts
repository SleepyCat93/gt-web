import { useSyncExternalStore } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { getActingAs, subscribeActingAs } from './api/acting';
import { listGymMembers, listMyClients } from './api/coach';
import { getClientGoal } from './api/profile';
import { ensureDiary, getDayLog, getIngredient, getRangeLog, listSavedMeals, type Goals, type Ingredient } from './api/nutrition';
import { listSharedMeals } from './api/sharedMeals';
import { getExercise, type Exercise } from './api/training';
import { dayString } from './lib/date';

export const keys = {
  diary: ['diary'] as const,
  day: (planId: string, day: string) => ['day', planId, day] as const,
  ingredient: (id: number) => ['ingredient', id] as const,
  month: (planId: string, month: string) => ['month', planId, month] as const,
  saved: ['saved-meals'] as const,
  myFoods: ['my-foods'] as const,
  myExercises: ['my-exercises'] as const,
  sharedMeals: ['shared-meals'] as const,
};

export function useDiary() {
  return useQuery({ queryKey: keys.diary, queryFn: ensureDiary, staleTime: Infinity });
}

export function useDayLog(planId: string | undefined, day: string) {
  return useQuery({
    queryKey: keys.day(planId ?? '', day),
    queryFn: () => getDayLog(planId!, day),
    enabled: planId !== undefined,
  });
}

/** Ingredient details for a set of ids, cached across days. */
export function useIngredients(ids: number[]): Map<number, Ingredient> {
  return useIngredientsState(ids).map;
}

/** Like useIngredients, and whether some are still on their first load. */
export function useIngredientsState(ids: number[]): { map: Map<number, Ingredient>; pending: boolean } {
  const unique = [...new Set(ids)];
  const results = useQueries({
    queries: unique.map((id) => ({
      queryKey: keys.ingredient(id),
      queryFn: () => getIngredient(id),
      staleTime: Infinity,
    })),
  });
  const map = new Map<number, Ingredient>();
  results.forEach((r) => {
    if (r.data) map.set(r.data.id, r.data);
  });
  return { map, pending: results.some((r) => r.isPending) };
}

/** Days of a month (YYYY-MM) that have at least one log entry. */
export function useLoggedDays(planId: string | undefined, month: string) {
  return useQuery({
    queryKey: keys.month(planId ?? '', month),
    queryFn: async () => {
      const first = `${month}-01`;
      const [y, m] = month.split('-').map(Number);
      const next = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`;
      const log = await getRangeLog(planId!, first, next);
      return new Set(log.map((i) => dayString(new Date(i.datetime))));
    },
    enabled: planId !== undefined,
  });
}

export function useSavedMeals() {
  return useQuery({ queryKey: keys.saved, queryFn: listSavedMeals });
}

/** Saved meals of others: a trainer's clients', or the ones a trainer shares. */
export function useSharedMeals() {
  return useQuery({ queryKey: keys.sharedMeals, queryFn: listSharedMeals });
}

/** The client a trainer is working as, or null. */
export function useActingAs() {
  return useSyncExternalStore(subscribeActingAs, getActingAs);
}

/** The trainer's clients; null for users who are not trainers. */
export function useMyClients() {
  return useQuery({ queryKey: ['my-clients'], queryFn: listMyClients, staleTime: 60_000 });
}

/** Steps and cardio goals and the macro choice; null on a server without them. */
export function useClientGoal() {
  return useQuery({ queryKey: ['client-goal'], queryFn: getClientGoal, staleTime: 60_000 });
}

/**
 * The goals to show: the diary plan's, without the macros when the trainer
 * said they do not work with them.
 */
export function useGoals(): Goals | undefined {
  const diary = useDiary();
  const activity = useClientGoal();
  const goals = diary.data?.goals;
  if (!goals) return undefined;
  return activity.data?.use_macros === false ? { ...goals, protein: null, carbohydrates: null, fat: null } : goals;
}

/** The gym's users; null for users who are not gym managers. */
export function useGymMembers() {
  return useQuery({ queryKey: ['gym-members'], queryFn: listGymMembers, staleTime: 60_000 });
}

/** Names and groups of some exercises, as they load (cached for the session). */
export function useExercises(ids: number[]): Map<number, Exercise> {
  const unique = [...new Set(ids)];
  const results = useQueries({
    queries: unique.map((id) => ({ queryKey: ['exercise', id], queryFn: () => getExercise(id), staleTime: Infinity })),
  });
  const map = new Map<number, Exercise>();
  results.forEach((r) => r.data && map.set(r.data.id, r.data));
  return map;
}
