import { useRef, useState, type FormEvent } from 'react';
import type React from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addMeasurement,
  addWeight,
  deleteWeight,
  checkinCategories,
  createCategory,
  latestMeasurement,
  latestWeights,
} from '../api/body';
import { dayString, formatDay } from '../lib/date';
import { checkinGroup } from '../lib/checkin';
import { useActingAs } from '../hooks';
import { useSearchParams } from 'react-router-dom';
import ActivityCard from '../components/ActivityCard';
import { WaterCard, WellbeingCard } from '../components/Wellbeing';
import ProgressPhotos from '../components/ProgressPhotos';

const num = (s: string) => Number(s.replace(',', '.'));
const fmt = (v: string | number) => Number(v).toLocaleString('es-ES', { maximumFractionDigits: 1 });
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

const JUMPS = [
  ['ci-medidas', 'Peso y medidas'],
  ['ci-estado', 'Cómo estás'],
  ['ci-agua', 'Agua'],
  ['ci-fotos', 'Fotos'],
  ['ci-actividad', 'Actividad'],
] as const;

/** Scroll to a part of the page without changing the route's URL. */
function jump(e: React.MouseEvent, id: string) {
  e.preventDefault();
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** One form for the day's weight and every body measurement. */
export default function CheckInPage() {
  const qc = useQueryClient();
  // The diary links here with ?day= to log that day's activity.
  const [params] = useSearchParams();
  const askedDay = /^\d{4}-\d{2}-\d{2}$/.test(params.get('day') ?? '') ? params.get('day')! : undefined;
  const [day, setDay] = useState(askedDay ?? dayString());
  const [weight, setWeight] = useState('');
  // A trainer working as a client sees the weight but cannot change it.
  const acting = useActingAs();
  // «Fotos» on a client's card opens the check-in straight on the photo comparison.
  const comparePhotos = params.get('fotos') === 'comparar';
  const [values, setValues] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUnit, setNewUnit] = useState('cm');

  const weights = useQuery({ queryKey: ['weights'], queryFn: () => latestWeights() });
  const categories = useQuery({ queryKey: ['checkin-categories'], queryFn: checkinCategories });
  const [showMore, setShowMore] = useState(false);
  // Weekly tape measures up front; the rest folded; device metrics not at all.
  const main = (categories.data ?? []).filter((c) => checkinGroup(c) === 'main');
  const more = (categories.data ?? []).filter((c) => checkinGroup(c) === 'more');
  const shown = showMore ? [...main, ...more] : main;
  const latest = useQueries({
    queries: shown.map((c) => ({
      queryKey: ['latest-measurement', c.id],
      queryFn: () => latestMeasurement(c.id),
    })),
  });

  // Entries a failed attempt already sent: pressing «Guardar» again must not
  // duplicate them. Keyed by content, so editing a value sends it again.
  const sent = useRef(new Set<string>());
  const save = useMutation({
    mutationFn: async () => {
      if (weight.trim()) {
        const key = `peso|${day}|${weight.trim()}`;
        if (!sent.current.has(key)) {
          await addWeight(day, num(weight));
          sent.current.add(key);
        }
      }
      for (const [categoryId, v] of Object.entries(values)) {
        if (!v.trim()) continue;
        const key = `${categoryId}|${day}|${v.trim()}`;
        if (sent.current.has(key)) continue;
        await addMeasurement(categoryId, day, num(v));
        sent.current.add(key);
      }
    },
    onSuccess: () => {
      sent.current.clear();
      setWeight('');
      setValues({});
      setSaved(true);
      qc.invalidateQueries({ queryKey: ['weights'] });
      qc.invalidateQueries({ queryKey: ['latest-measurement'] });
    },
  });

  const addCategory = useMutation({
    mutationFn: () => createCategory(newName, newUnit),
    onSuccess: () => {
      setAdding(false);
      setNewName('');
      return qc.invalidateQueries({ queryKey: ['checkin-categories'] });
    },
  });

  const [confirming, setConfirming] = useState<string | null>(null);
  const removeWeight = useMutation({
    mutationFn: deleteWeight,
    onSuccess: () => {
      setConfirming(null);
      return qc.invalidateQueries({ queryKey: ['weights'] });
    },
  });

  const lastWeight = weights.data?.[0];
  const nothingToSave = !weight.trim() && Object.values(values).every((v) => !v.trim());

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaved(false);
    save.mutate();
  }

  return (
    <>
      <nav className="jump" aria-label="Partes del check-in">
        {JUMPS.map(([id, label]) => (
          <a key={id} href={`#${id}`} onClick={(e) => jump(e, id)}>
            {label}
          </a>
        ))}
      </nav>
      {/* On a desktop the parts flow in two columns. */}
      <div className="desk-cols">
        <section className="card anchor" id="ci-medidas">
          <h1 className="sr-only">Check-In</h1>
          <form onSubmit={onSubmit}>
            <label>
              Fecha
              <input type="date" value={day} max={dayString()} onChange={(e) => setDay(e.target.value)} required />
            </label>
            {acting ? (
              <p className="muted small">El peso solo lo puede registrar {acting.name}.</p>
            ) : (
              <label>
                Peso (kg)
                <input
                  inputMode="decimal"
                  value={weight}
                  onChange={(e) => setWeight(e.target.value)}
                  placeholder={lastWeight ? `Último: ${fmt(lastWeight.weight)} · ${shortDate(lastWeight.date)}` : 'p. ej. 72,5'}
                />
              </label>
            )}

            <h2 className="section-title">Medidas</h2>
            {shown.map((c, i) => {
              const last = latest[i]?.data;
              return (
                <label key={c.id}>
                  {c.name} ({c.unit})
                  <input
                    inputMode="decimal"
                    value={values[c.id] ?? ''}
                    onChange={(e) => setValues({ ...values, [c.id]: e.target.value })}
                    placeholder={last ? `Último: ${fmt(last.value)} · ${shortDate(last.date)}` : ''}
                  />
                </label>
              );
            })}
            {more.length > 0 && (
              <button type="button" className="ghost small" aria-expanded={showMore} onClick={() => setShowMore(!showMore)}>
                {showMore ? 'Menos medidas' : `Más medidas (${more.length})`}
              </button>
            )}
            {categories.data && main.length + more.length === 0 && (
              <p className="muted small">Aún no hay medidas. Añade la primera (cintura, cadera…).</p>
            )}

            {save.isError && <p className="error">No se pudo guardar. Revisa los valores.</p>}
            {saved && (
              <p className="muted" role="status">
                Guardado el check-in del {formatDay(day).toLowerCase()}.
              </p>
            )}
            <button type="submit" disabled={nothingToSave || save.isPending}>
              Guardar check-in
            </button>
          </form>
        </section>

        <section className="card">
          {adding ? (
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                addCategory.mutate();
              }}
            >
              <label className="grow">
                Nueva medida
                <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="p. ej. Cintura" required />
              </label>
              <label>
                Unidad
                <input value={newUnit} onChange={(e) => setNewUnit(e.target.value)} required />
              </label>
              <button type="submit" disabled={addCategory.isPending}>
                Añadir
              </button>
              <button type="button" className="ghost" onClick={() => setAdding(false)}>
                Cancelar
              </button>
            </form>
          ) : (
            <button className="ghost" onClick={() => setAdding(true)}>
              + Añadir una medida (cintura, cadera, % grasa…)
            </button>
          )}
        </section>
        <div id="ci-estado" className="anchor">
          <WellbeingCard day={day} readOnly={!!acting} />
        </div>
        <div id="ci-agua" className="anchor">
          <WaterCard day={day} readOnly={!!acting} />
        </div>


        {(weights.data?.length ?? 0) > 0 && (
          <section className="card" aria-label="Últimos pesos">
            <h2>Últimos pesos</h2>
            <ul className="results">
              {weights.data!.slice(0, 7).map((w) => (
                <li key={w.id} className="draft">
                  <span>{shortDate(w.date)}</span>
                  <span className="row">
                    <strong>{fmt(w.weight)} kg</strong>
                    {acting ? null : confirming === w.id ? (
                      <>
                        <button className="small danger" onClick={() => removeWeight.mutate(w.id)} disabled={removeWeight.isPending}>
                          Borrar
                        </button>
                        <button className="ghost small" onClick={() => setConfirming(null)}>
                          No
                        </button>
                      </>
                    ) : (
                      <button className="ghost small" aria-label={`Borrar el peso del ${shortDate(w.date)}`} onClick={() => setConfirming(w.id)}>
                        ✕
                      </button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div id="ci-fotos" className="anchor">
          <ProgressPhotos day={day} readOnly={!!acting} compareFirst={comparePhotos} />
        </div>
        <div id="ci-actividad" className="anchor">
          <ActivityCard key={day} initialDay={day} hideDay />
        </div>
      </div>
    </>
  );
}
