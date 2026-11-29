import { api, type Page } from './client';

let spanishId: Promise<number | undefined> | null = null;

/** wger's id for Spanish (it differs between servers), looked up once. */
export function spanishLanguageId(): Promise<number | undefined> {
  spanishId ??= api<Page<{ id: number; short_name: string }>>('/api/v2/language/?short_name=es')
    .then((p) => p.results.find((l) => l.short_name === 'es')?.id)
    .catch(() => {
      spanishId = null;
      return undefined;
    });
  return spanishId;
}
