import { useEffect, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { listMedicationLogs, listMedications, logDose } from '../api/clinical';
import { forgetReminders, onReminderAction, remindersAvailable, remindersOn, snooze, subscribeReminders, syncReminders } from '../api/reminders';
import { hasSession, subscribeSession } from '../api/auth';
import { addDays, dayString } from '../lib/date';
import { doseInstant, remindersFrom } from '../lib/clinical';

const logDay = (l: { datetime: string }) => dayString(new Date(l.datetime));

/**
 * Keeps the phone's medication reminders in step with the signed-in user's own
 * medication (never a client's, while working as one) and answers their buttons.
 * Renders nothing.
 */
export default function MedicationReminders() {
  const native = remindersAvailable();
  const on = useSyncExternalStore(subscribeReminders, remindersOn) && native;
  const qc = useQueryClient();
  const navigate = useNavigate();
  const since = addDays(dayString(), -1);
  // Keys under ['medications'] and ['medication-logs'], so any change there refreshes them.
  const meds = useQuery({ queryKey: ['medications', 'own'], queryFn: () => listMedications(true), enabled: on });
  const logs = useQuery({ queryKey: ['medication-logs', 'own', since], queryFn: () => listMedicationLogs(since, true), enabled: on && !!meds.data });

  useEffect(() => {
    if (!on || !meds.data || !logs.data) return;
    void syncReminders(remindersFrom(meds.data, logs.data, new Date(), logDay)).catch(() => undefined);
  }, [on, meds.data, logs.data]);

  // Back to the app: today's doses may have changed elsewhere.
  useEffect(() => {
    if (!on) return;
    const back = () => {
      if (document.visibilityState === 'visible') void qc.invalidateQueries({ queryKey: ['medication-logs', 'own'] });
    };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [on, qc]);

  useEffect(() => subscribeSession(() => !hasSession() && forgetReminders()), []);

  useEffect(
    () =>
      onReminderAction((action, extra, a) => {
        if (action === 'snooze') {
          void snooze(a.notification).catch(() => undefined);
          return;
        }
        if (action === 'tap') navigate('/medicacion');
        if (action !== 'taken') return;
        void (async () => {
          const all = qc.getQueryData<Awaited<ReturnType<typeof listMedications>>>(['medications', 'own']) ?? (await listMedications(true));
          const m = all?.find((x) => x.id === extra.medication);
          if (!m) return;
          await logDose(
            { medication: m.id, datetime: doseInstant(extra.day, extra.time), dose: m.dose, unit: m.unit, taken: true, site: '', notes: '' },
            true,
          );
          await qc.invalidateQueries({ queryKey: ['medication-logs'] });
        })().catch(() => navigate('/medicacion'));
      }),
    [qc, navigate],
  );

  return null;
}
