import { api, ApiError, type Page } from './client';

export type MedicationKind = 'medication' | 'supplement' | 'glp1';

export interface Medication {
  id: number;
  name: string;
  kind: MedicationKind;
  dose: string | null;
  unit: string;
  /** "HH:MM", sorted */
  times: string[];
  /** 0 = Monday; empty = every day */
  weekdays: number[];
  start: string | null;
  end: string | null;
  notes: string;
  active: boolean;
}

export type MedicationInput = Omit<Medication, 'id'>;

export interface MedicationLog {
  id: number;
  medication: number;
  datetime: string;
  dose: string | null;
  unit: string;
  taken: boolean;
  site: string;
  notes: string;
}

export interface LabResult {
  id: number;
  date: string;
  test: string;
  name: string;
  value: string;
  unit: string;
  reference_low: string | null;
  reference_high: string | null;
  laboratory: string;
  notes: string;
}

export type LabResultInput = Omit<LabResult, 'id'>;

/** null when the server has no such module yet (plain wger answers 404). */
async function orMissing<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

/** `own`: the signed-in user's, even while working as a client (phone reminders). */
export async function listMedications(own = false): Promise<Medication[] | null> {
  const page = await orMissing(api<Page<Medication>>('/api/v2/medication/?limit=200', {}, own));
  return page ? page.results : null;
}

export function saveMedication(input: MedicationInput, id?: number): Promise<Medication> {
  return api<Medication>(id ? `/api/v2/medication/${id}/` : '/api/v2/medication/', {
    method: id ? 'PATCH' : 'POST',
    body: JSON.stringify(input),
  });
}

export function setMedicationActive(id: number, active: boolean): Promise<Medication> {
  return api<Medication>(`/api/v2/medication/${id}/`, { method: 'PATCH', body: JSON.stringify({ active }) });
}

export function deleteMedication(id: number): Promise<void> {
  return api<void>(`/api/v2/medication/${id}/`, { method: 'DELETE' });
}

/** Doses from a day on (inclusive), newest first. */
export async function listMedicationLogs(since: string, own = false): Promise<MedicationLog[]> {
  const page = await api<Page<MedicationLog>>(`/api/v2/medication-log/?datetime__date__gte=${since}&ordering=-datetime&limit=500`, {}, own);
  return page.results;
}

export function logDose(input: Omit<MedicationLog, 'id'>, own = false): Promise<MedicationLog> {
  return api<MedicationLog>('/api/v2/medication-log/', { method: 'POST', body: JSON.stringify(input) }, own);
}

export function deleteDose(id: number): Promise<void> {
  return api<void>(`/api/v2/medication-log/${id}/`, { method: 'DELETE' });
}

export async function listLabResults(): Promise<LabResult[] | null> {
  const page = await orMissing(api<Page<LabResult>>('/api/v2/lab-result/?ordering=-date&limit=1000'));
  return page ? page.results : null;
}

export function addLabResult(input: LabResultInput): Promise<LabResult> {
  return api<LabResult>('/api/v2/lab-result/', { method: 'POST', body: JSON.stringify(input) });
}

export function deleteLabResult(id: number): Promise<void> {
  return api<void>(`/api/v2/lab-result/${id}/`, { method: 'DELETE' });
}
