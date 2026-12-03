import { api, apiAll } from './client';

/** What "Descargar mis datos" collects: every list the user owns in wger, as the API gives it. */
const LISTS: [string, string][] = [
  ['pesos', '/api/v2/weightentry/?ordering=date&limit=999'],
  ['categorias_de_medidas', '/api/v2/measurement-category/?limit=999'],
  ['medidas', '/api/v2/measurement/?ordering=date&limit=999'],
  ['planes_de_nutricion', '/api/v2/nutritionplan/?limit=999'],
  ['comidas', '/api/v2/meal/?limit=999'],
  ['alimentos_de_las_comidas', '/api/v2/mealitem/?limit=999'],
  ['diario_de_comidas', '/api/v2/nutritiondiary/?ordering=datetime&limit=999'],
  ['rutinas', '/api/v2/routine/?limit=999'],
  ['sesiones_de_entrenamiento', '/api/v2/workoutsession/?limit=999'],
  ['series_apuntadas', '/api/v2/workoutlog/?ordering=date&limit=999'],
  ['fotos_de_progreso', '/api/v2/gallery/?ordering=date&limit=999'],
];

/** Lists of modules a plain wger lacks: left out when the server answers 404. */
const OPTIONAL_LISTS: [string, string][] = [
  ['medicacion', '/api/v2/medication/?limit=999'],
  ['tomas_de_medicacion', '/api/v2/medication-log/?ordering=datetime&limit=999'],
  ['analiticas', '/api/v2/lab-result/?ordering=date&limit=999'],
  ['ciclo_menstrual', '/api/v2/cycle-day/?ordering=date&limit=999'],
  ['bienestar_y_agua', '/api/v2/daily-check/?ordering=date&limit=999'],
  ['mis_alimentos', '/api/v2/my-food/?limit=999'],
  ['mis_ejercicios', '/api/v2/my-exercise/?limit=999'],
  ['trofeos', '/api/v2/user-trophy/?limit=999'],
];

const SINGLE: [string, string][] = [
  ['perfil', '/api/v2/userprofile/'],
  ['objetivos_de_actividad', '/api/v2/client-goal/'],
  ['consentimiento', '/api/v2/consent/'],
  ['ajustes_del_ciclo', '/api/v2/cycle-settings/'],
];

/** All the user's data in one JSON document (right of access and portability). */
export async function collectMyData(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = { exportado: new Date().toISOString() };
  for (const [name, path] of SINGLE) out[name] = await api(path).catch(() => null);
  for (const [name, path] of LISTS) out[name] = await apiAll(path, 100);
  for (const [name, path] of OPTIONAL_LISTS) out[name] = await apiAll(path, 100).catch(() => null);
  // Days, exercises and targets of each routine: the routine list alone has only names and dates.
  const routines = (out.rutinas as { id: number }[] | null) ?? [];
  out.estructura_de_rutinas = await Promise.all(
    routines.map((r) => api(`/api/v2/routine/${r.id}/structure/`).catch(() => null)),
  );
  return out;
}

/** Save the data as a .json file in the browser. */
export function downloadJson(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
