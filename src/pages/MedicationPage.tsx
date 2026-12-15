import { useEffect, useState, useSyncExternalStore } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  deleteDose,
  deleteMedication,
  listMedicationLogs,
  listMedications,
  logDose,
  saveMedication,
  setMedicationActive,
  type Medication,
  type MedicationInput,
  type MedicationKind,
  type MedicationLog,
} from '../api/clinical';
import { addDays, dayString, formatDay } from '../lib/date';
import {
  SNOOZE_MINUTES,
  askExact,
  disableReminders,
  enableReminders,
  exactAllowed,
  remindersAvailable,
  remindersOn,
  subscribeReminders,
} from '../api/reminders';
import { disableWebPush, enableWebPush, webPushState, webPushSupported } from '../api/webPush';
import { isIos } from '../lib/pwa';
import { useActingAs } from '../hooks';
import { WEEKDAY_SHORT, decimalOrNull, doseInstant, dosesOf, nextDue, scheduleText, type Dose } from '../lib/clinical';
import Loading from '../components/Loading';

const KIND: Record<MedicationKind, string> = { medication: 'Medicamento', supplement: 'Suplemento', glp1: 'GLP-1' };
const SITES = ['Abdomen izq.', 'Abdomen dcha.', 'Muslo izq.', 'Muslo dcha.', 'Brazo izq.', 'Brazo dcha.'];

const logDay = (l: MedicationLog) => dayString(new Date(l.datetime));
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
const doseText = (dose: string | null, unit: string) => (dose ? `${Number(dose).toLocaleString('es-ES')} ${unit}`.trim() : unit);

function DoseRow({ dose, day, onDone, readOnly }: { dose: Dose; day: string; onDone: () => Promise<unknown>; readOnly: boolean }) {
  const m = dose.medication;
  const glp1 = m.kind === 'glp1';
  const [site, setSite] = useState('');
  const save = useMutation({
    mutationFn: (taken: boolean) =>
      logDose({ medication: m.id, datetime: doseInstant(day, dose.time), dose: m.dose, unit: m.unit, taken, site: taken ? site : '', notes: '' }),
    onSuccess: onDone,
  });
  const undo = useMutation({ mutationFn: deleteDose, onSuccess: onDone });
  const l = dose.log;
  return (
    <li className="draft dose">
      <span className="dose-time">{dose.time ?? 'Cuando sea'}</span>
      <span className="dose-what">
        <strong>{m.name}</strong>
        <span className="muted small">{doseText(m.dose, m.unit)}</span>
        {l && (
          <span className={`pill ${l.taken ? 'status-now' : ''}`}>
            {l.taken ? `✓ ${timeOf(l.datetime)}${l.site ? ` · ${l.site}` : ''}` : 'Saltada'}
          </span>
        )}
      </span>
      {readOnly ? null : l ? (
        <button className="ghost small" aria-label={`Deshacer ${m.name}`} disabled={undo.isPending} onClick={() => undo.mutate(l.id)}>
          Deshacer
        </button>
      ) : (
        <span className="row dose-actions">
          {glp1 && (
            <select aria-label={`Zona de ${m.name}`} value={site} onChange={(e) => setSite(e.target.value)}>
              <option value="">Zona…</option>
              {SITES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          )}
          <button className="small" aria-label={`Tomada ${m.name}`} disabled={save.isPending} onClick={() => save.mutate(true)}>
            ✓ Tomada
          </button>
          <button className="ghost small" aria-label={`Saltar ${m.name}`} disabled={save.isPending} onClick={() => save.mutate(false)}>
            Saltar
          </button>
        </span>
      )}
      {save.isError && (
        <span className="error small" role="alert">
          No se pudo registrar la toma.
        </span>
      )}
      {undo.isError && (
        <span className="error small" role="alert">
          No se pudo deshacer la toma.
        </span>
      )}
    </li>
  );
}

/** Turn the phone reminders on or off (Android app; the signed-in user's own medication). */
function RemindersCard() {
  const on = useSyncExternalStore(subscribeReminders, remindersOn);
  const [denied, setDenied] = useState(false);
  const [exact, setExact] = useState(true);
  useEffect(() => {
    if (on) void exactAllowed().then(setExact);
  }, [on]);
  const enable = useMutation({
    mutationFn: enableReminders,
    onSuccess: (p) => setDenied(p === 'denied'),
  });
  const disable = useMutation({ mutationFn: disableReminders });
  return (
    <section className="card" aria-label="Recordatorios">
      <h2>Recordatorios en el móvil</h2>
      {on ? (
        <>
          <p className="small">✓ Activados en este móvil. Suenan a la hora de cada toma, aunque la app esté cerrada.</p>
          {!exact && (
            <p className="small">
              Pueden llegar con unos minutos de retraso. Para que suenen a la hora justa, permite «Alarmas y recordatorios».{' '}
              <button className="ghost small" onClick={() => void askExact().then(setExact)}>
                Permitir hora exacta
              </button>
            </p>
          )}
          <button className="ghost small" disabled={disable.isPending} onClick={() => disable.mutate()}>
            Desactivar
          </button>
        </>
      ) : (
        <>
          <p className="small">
            Un aviso con sonido a la hora de cada toma, aunque la app esté cerrada. Desde el aviso la marcas como tomada o la pospones{' '}
            {SNOOZE_MINUTES} minutos.
          </p>
          {denied && (
            <p className="error small">Android no deja mostrar avisos a la app. Actívalos en Ajustes del móvil → Aplicaciones → la app → Notificaciones.</p>
          )}
          <button className="small" disabled={enable.isPending} onClick={() => enable.mutate()}>
            Activar recordatorios
          </button>
        </>
      )}
      <p className="muted sub">Solo avisan las tomas con hora; las de «cuando sea», no.</p>
    </section>
  );
}

/** Medication reminders for the web version, sent by the server (Web Push). */
function WebPushCard() {
  const [state, setState] = useState<Awaited<ReturnType<typeof webPushState>> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void webPushState().then(setState).catch(() => setState('unsupported'));
  }, []);
  const enable = useMutation({
    mutationFn: enableWebPush,
    onMutate: () => setFailed(false),
    onSuccess: (s) => {
      setState(s);
      setFailed(s === 'unsupported');
    },
    onError: () => setFailed(true),
  });
  const disable = useMutation({ mutationFn: disableWebPush, onSuccess: setState });
  if (state === null || (state === 'unsupported' && !failed)) return null;
  return (
    <section className="card" aria-label="Recordatorios">
      <h2>Recordatorios en este dispositivo</h2>
      {state === 'install' ? (
        <p className="small">
          En iPhone y iPad los avisos solo llegan a la app instalada: toca Compartir → «Añadir a pantalla de inicio», ábrela desde ahí y vuelve
          a esta página.
        </p>
      ) : state === 'on' ? (
        <>
          <p className="small">✓ Activados. Te llega un aviso a la hora de cada toma, aunque la app esté cerrada.</p>
          <button className="ghost small" disabled={disable.isPending} onClick={() => disable.mutate()}>
            Desactivar
          </button>
        </>
      ) : (
        <>
          <p className="small">
            Un aviso a la hora de cada toma, aunque la app esté cerrada. Por privacidad dice solo «Tienes una toma pendiente»: el nombre del
            medicamento lo ves al abrirla.
          </p>
          {state === 'denied' && (
            <p className="error small">
              {isIos()
                ? 'Los avisos están bloqueados. Actívalos en Ajustes del iPhone → Notificaciones → CatTrainer.'
                : 'El navegador tiene bloqueados los avisos de esta web. Permítelos desde el candado de la barra de direcciones.'}
            </p>
          )}
          {failed && <p className="error small">No se han podido activar ahora. Inténtalo más tarde.</p>}
          {state !== 'denied' && (
            <button className="small" disabled={enable.isPending} onClick={() => enable.mutate()}>
              Activar recordatorios
            </button>
          )}
        </>
      )}
      <p className="muted sub">Solo avisan las tomas con hora; las de «cuando sea», no.</p>
    </section>
  );
}

const EMPTY: MedicationInput = { name: '', kind: 'medication', dose: null, unit: 'mg', times: ['09:00'], weekdays: [], start: null, end: null, notes: '', active: true };

function MedicationForm({ initial, onClose }: { initial: Medication | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState<MedicationInput>(initial ?? EMPTY);
  const set = <K extends keyof MedicationInput>(k: K, v: MedicationInput[K]) => setF({ ...f, [k]: v });
  // The dose is stored as text: block anything that is not a number before
  // it becomes «NaN mg» in the reminders.
  const doseBad = f.dose !== null && f.dose.trim() !== '' && decimalOrNull(f.dose) === null;
  const save = useMutation({
    mutationFn: () =>
      saveMedication(
        { ...f, name: f.name.trim(), dose: f.dose == null ? null : decimalOrNull(f.dose), times: f.times.filter(Boolean) },
        initial?.id,
      ),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['medications'] });
      onClose();
    },
  });
  const toggleDay = (d: number) => set('weekdays', f.weekdays.includes(d) ? f.weekdays.filter((x) => x !== d) : [...f.weekdays, d].sort());
  return (
    <form
      className="share"
      aria-label={initial ? `Editar ${initial.name}` : 'Nuevo medicamento'}
      onSubmit={(e) => {
        e.preventDefault();
        if (!doseBad) save.mutate();
      }}
    >
      <div className="tabs">
        {(Object.keys(KIND) as MedicationKind[]).map((k) => (
          <button key={k} type="button" className={`tab${f.kind === k ? ' on' : ''}`} aria-pressed={f.kind === k} onClick={() => set('kind', k)}>
            {KIND[k]}
          </button>
        ))}
      </div>
      <label>
        Nombre
        <input value={f.name} onChange={(e) => set('name', e.target.value)} required maxLength={100} />
      </label>
      <div className="grid2">
        <label>
          Dosis
          <input inputMode="decimal" value={f.dose ?? ''} onChange={(e) => set('dose', e.target.value.replace(',', '.') || null)} />
        </label>
        <label>
          Unidad
          <input value={f.unit} onChange={(e) => set('unit', e.target.value)} maxLength={20} list="dose-units" />
          <datalist id="dose-units">
            {['mg', 'g', 'µg', 'ml', 'UI', 'cápsulas', 'comprimidos', 'gotas'].map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </label>
      </div>
      <fieldset className="plain">
        <legend className="small">Días (ninguno marcado = todos)</legend>
        <div className="row weekdays">
          {WEEKDAY_SHORT.map((d, i) => (
            <button key={d + i} type="button" className={`check${f.weekdays.includes(i) ? ' on' : ''}`} aria-pressed={f.weekdays.includes(i)} onClick={() => toggleDay(i)}>
              {d}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="plain">
        <legend className="small">Horas</legend>
        <div className="row">
          {f.times.map((t, i) => (
            <span key={i} className="row">
              <input type="time" aria-label={`Hora ${i + 1}`} value={t} onChange={(e) => set('times', f.times.map((x, j) => (j === i ? e.target.value : x)))} />
              <button type="button" className="ghost small" aria-label={`Quitar hora ${i + 1}`} onClick={() => set('times', f.times.filter((_, j) => j !== i))}>
                ✕
              </button>
            </span>
          ))}
          <button type="button" className="ghost small" onClick={() => set('times', [...f.times, '21:00'])}>
            + Hora
          </button>
        </div>
      </fieldset>
      <div className="grid2">
        <label>
          Desde
          <input type="date" value={f.start ?? ''} onChange={(e) => set('start', e.target.value || null)} />
        </label>
        <label>
          Hasta
          <input type="date" value={f.end ?? ''} min={f.start ?? undefined} onChange={(e) => set('end', e.target.value || null)} />
        </label>
      </div>
      <label>
        Notas
        <input value={f.notes} onChange={(e) => set('notes', e.target.value)} maxLength={1000} placeholder="Con comida, en ayunas…" />
      </label>
      {doseBad && (
        <p className="error small" role="alert">
          La dosis debe ser un número, por ejemplo 500 o 1,5.
        </p>
      )}
      {save.isError && (
        <p className="error small" role="alert">
          No se pudo guardar. Revisa la dosis y las fechas.
        </p>
      )}
      <div className="row">
        <button type="submit" disabled={save.isPending || !f.name.trim() || doseBad}>
          Guardar
        </button>
        <button type="button" className="ghost" onClick={onClose}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

/** Medicines, supplements and GLP-1: today's doses, the list and what was taken. */
export default function MedicationPage() {
  const qc = useQueryClient();
  const today = dayString();
  const [day, setDay] = useState(today);
  const [editing, setEditing] = useState<Medication | 'new' | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const acting = useActingAs();
  const meds = useQuery({ queryKey: ['medications'], queryFn: () => listMedications() });
  const since = addDays(today, -30);
  const logs = useQuery({ queryKey: ['medication-logs', since], queryFn: () => listMedicationLogs(since), enabled: !!meds.data });
  const refresh = () => qc.invalidateQueries({ queryKey: ['medication-logs'] });
  const pause = useMutation({
    mutationFn: (m: Medication) => setMedicationActive(m.id, !m.active),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['medications'] }),
  });
  const remove = useMutation({
    mutationFn: deleteMedication,
    onSuccess: () => {
      setConfirming(null);
      return Promise.all([qc.invalidateQueries({ queryKey: ['medications'] }), refresh()]);
    },
  });

  const header = (
    <header className="topbar">
      <h1 className="sr-only">Medicación</h1>
    </header>
  );
  if (meds.isLoading) return <Loading />;
  if (meds.isError) return <p className="error">No se pudo cargar la medicación.</p>;
  if (meds.data === null)
    return (
      <>
        {header}
        <p className="muted">Este servidor aún no tiene el módulo de medicación.</p>
      </>
    );

  const all = meds.data ?? [];
  const doses = dosesOf(all, logs.data ?? [], day, logDay);
  const glp1 = all.filter((m) => m.kind === 'glp1' && m.active);
  const history = (logs.data ?? []).slice(0, 20);
  const nameOf = (id: number) => all.find((m) => m.id === id)?.name ?? '—';

  return (
    <>
      {header}
      {/* On a desktop the cards flow in two columns. */}
      <div className="desk-cols">
        <section className="card" aria-label="Tomas del día">
          <div className="cal-head">
            <button className="ghost small" aria-label="Día anterior" onClick={() => setDay(addDays(day, -1))}>
              ‹
            </button>
            <strong>{day === today ? 'Hoy' : formatDay(day)}</strong>
            <button className="ghost small" aria-label="Día siguiente" disabled={day >= today} onClick={() => setDay(addDays(day, 1))}>
              ›
            </button>
          </div>
          {doses.length === 0 ? (
            <p className="muted small">{all.length ? 'Nada que tomar este día.' : 'Añade abajo lo que tomas y aquí verás las tomas de cada día.'}</p>
          ) : (
            <ul className="results">
              {doses.map((d, i) => (
                <DoseRow key={`${d.medication.id}-${d.time}-${i}-${day}`} dose={d} day={day} onDone={refresh} readOnly={!!acting} />
              ))}
            </ul>
          )}
        </section>

        {glp1.map((m) => {
          const last = (logs.data ?? []).find((l) => l.medication === m.id && l.taken);
          const next = nextDue(m, last && logDay(last) === today ? addDays(today, 1) : today);
          return (
            <section key={m.id} className="card" aria-label={`Seguimiento de ${m.name}`}>
              <h2>
                {m.name} <span className="pill">GLP-1</span>
              </h2>
              <p className="small">
                Última dosis:{' '}
                {last ? `${formatDay(logDay(last))}, ${doseText(last.dose, last.unit)}${last.site ? ` en ${last.site.toLowerCase()}` : ''}` : 'sin registrar en el último mes'}
              </p>
              {next && <p className="small">Próxima: {next === today ? 'hoy' : formatDay(next)}</p>}
              {last?.site && <p className="muted sub">Cambia de zona en cada inyección.</p>}
            </section>
          );
        })}

        {remindersAvailable() && !acting && <RemindersCard />}
        {!remindersAvailable() && !acting && (webPushSupported() || isIos()) && <WebPushCard />}

        <h2 className="section-title">Lo que tomo</h2>
        <section className="card" aria-label="Lo que tomo">
          {acting ? (
            <p className="muted sub">Solo lo cambia tu cliente.</p>
          ) : editing === 'new' ? (
            <MedicationForm initial={null} onClose={() => setEditing(null)} />
          ) : (
            <button className="small" onClick={() => setEditing('new')}>
              + Añadir
            </button>
          )}
          {all.length === 0 && <p className="muted small">Aún no hay nada. Añade medicamentos, suplementos o un GLP-1.</p>}
          <ul className="results">
            {all.map((m) =>
              editing !== 'new' && editing?.id === m.id ? (
                <li key={m.id}>
                  <MedicationForm initial={m} onClose={() => setEditing(null)} />
                </li>
              ) : (
                <li key={m.id} className={`draft med${m.active ? '' : ' muted'}`}>
                  <span className="med-info">
                    <strong>{m.name}</strong> <span className="pill">{KIND[m.kind]}</span>
                    {!m.active && <span className="pill">En pausa</span>}
                    <br />
                    <span className="muted small">
                      {[doseText(m.dose, m.unit), scheduleText(m)].filter(Boolean).join(' · ')}
                      {m.end ? ` · hasta ${formatDay(m.end)}` : ''}
                    </span>
                    {m.notes && <span className="muted sub"> · {m.notes}</span>}
                  </span>
                  {acting ? null : confirming === m.id ? (
                    <span className="row">
                      <button className="small danger" disabled={remove.isPending} onClick={() => remove.mutate(m.id)}>
                        Borrar
                      </button>
                      <button className="ghost small" onClick={() => setConfirming(null)}>
                        No
                      </button>
                    </span>
                  ) : (
                    <span className="row">
                      <button className="ghost small" aria-label={`Editar ${m.name}`} onClick={() => setEditing(m)}>
                        ✎
                      </button>
                      <button className="ghost small" aria-label={`${m.active ? 'Pausar' : 'Reanudar'} ${m.name}`} onClick={() => pause.mutate(m)}>
                        {m.active ? 'Pausar' : 'Reanudar'}
                      </button>
                      <button className="ghost small" aria-label={`Borrar ${m.name}`} onClick={() => setConfirming(m.id)}>
                        ✕
                      </button>
                    </span>
                  )}
                </li>
              ),
            )}
          </ul>
          {confirming !== null && <p className="muted sub">Al borrarlo se borra también su historial de tomas.</p>}
        </section>

        {history.length > 0 && (
          <>
            <h2 className="section-title">Últimas tomas</h2>
            <section className="card" aria-label="Últimas tomas">
              <ul className="results">
                {history.map((l) => (
                  <li key={l.id} className="draft">
                    <span>
                      {formatDay(logDay(l))} {timeOf(l.datetime)} · {nameOf(l.medication)}{' '}
                      <span className="muted small">
                        {l.taken ? doseText(l.dose, l.unit) : 'saltada'}
                        {l.site ? ` · ${l.site}` : ''}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
        <p className="muted sub">Esto es un registro personal: no sustituye las indicaciones de tu médico.</p>
      </div>
    </>
  );
}
