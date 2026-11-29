import { useQueries, useQuery } from '@tanstack/react-query';
import { ensureDiary, getDayLog, getIngredient, type Ingredient } from './api/nutrition';

export const keys = {
  diary: ['diary'] as const,
  day: (planId: string, day: string) => ['day', planId, day] as const,
  ingredient: (id: number) => ['ingredient', id] as const,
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
  return map;
}
