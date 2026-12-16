import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addLabResult, deleteLabResult, listLabResults, type LabResult } from '../api/clinical';
import { dayString, shortDay } from '../lib/date';
import { LAB_TESTS, decimalOrNull, flagOf, type Flag } from '../lib/clinical';
import { readLabReport, reportDate } from '../lib/labReport';
import { pdfLines } from '../lib/pdfText';
import { useActingAs } from '../hooks';
import Loading from '../components/Loading';

const FLAG: Record<Exclude<Flag, null>, string> = { low: 'Bajo', high: 'Alto', ok: 'En rango' };
const n = (v: string | null) => (v === null || v === '' ? null : Number(v));
const show = (v: string | number) => Number(v).toLocaleString('es-ES', { maximumFractionDigits: 2 });

function rangeText(low: string | null, high: string | null): string {
  if (low !== null && high !== null) return `${show(low)}–${show(high)}`;
  if (low !== null) return `> ${show(low)}`;
  if (high !== null) return `< ${show(high)}`;
  return '';
}

interface Row {
  test: string;
  name: string;
  value: string;
  unit: string;
  low: string;
  high: string;
}

const rowFor = (key: string): Row => {
  const t = LAB_TESTS.find((x) => x.key === key);
  return t
    ? { test: t.key, name: t.name, value: '', unit: t.unit, low: t.low === null ? '' : String(t.low), high: t.high === null ? '' : String(t.high) }
    : { test: 'custom', name: '', value: '', unit: '', low: '', high: '' };
};

function AddResults({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [date, setDate] = useState(dayString());
  const [lab, setLab] = useState('');
  const [rows, setRows] = useState<Row[]>([rowFor('glucose')]);
  const [read, setRead] = useState<'reading' | 'none' | 'error' | number | null>(null);
  const [why, setWhy] = useState('');
  async function fromPdf(file: File) {
    setRead('reading');
    try {
      const lines = await pdfLines(file);
      const found = readLabReport(lines);
      if (!found.length) return setRead('none');
      setRows(found);
      const d = reportDate(lines);
      if (d && d <= dayString()) setDate(d);
      setRead(found.length);
    } catch (e) {
      setWhy(e instanceof Error ? e.message : String(e));
      setRead('error');
    }
  }
  const setRow = (i: number, r: Partial<Row>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...r } : x)));
  const filled = rows.filter((r) => r.value.trim() && r.name.trim());
  // Values, minimums and maximums are stored as text: only send real numbers.
  const badNum = rows.some(
    (r) =>
      (r.value.trim() !== '' && decimalOrNull(r.value) === null) ||
      (r.low.trim() !== '' && decimalOrNull(r.low) === null) ||
      (r.high.trim() !== '' && decimalOrNull(r.high) === null),
  );
  // Rows a failed attempt already sent, counted by content: «Guardar» then
  // sends only the rest instead of duplicating them on the server.
  const sent = useRef(new Map<string, number>());
  const save = useMutation({
    mutationFn: async () => {
      // Each row sent before skips one identical row now, and no more: two
      // identical rows in one save are both sent, and a new row identical to
      // one a failed attempt sent is sent too. The unit is part of the key so
      // changing only the unit re-sends the row.
      const sentBefore = new Map(sent.current);
      for (const r of filled) {
        const key = `${date}|${r.test}|${r.name.trim()}|${r.value}|${r.low}|${r.high}|${r.unit}|${lab.trim()}`;
        const already = sentBefore.get(key) ?? 0;
        if (already > 0) {
          sentBefore.set(key, already - 1);
          continue;
        }
        await addLabResult({
          date,
          test: r.test,
          name: r.name.trim(),
          value: decimalOrNull(r.value)!,
          unit: r.unit,
          reference_low: r.low.trim() ? decimalOrNull(r.low) : null,
          reference_high: r.high.trim() ? decimalOrNull(r.high) : null,
          laboratory: lab.trim(),
          notes: '',
        });
        sent.current.set(key, (sent.current.get(key) ?? 0) + 1);
      }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['lab-results'] }),
    onSuccess: () => {
      sent.current.clear();
      onClose();
    },
  });
  return (
    <form
      className="share"
      aria-label="Añadir resultados"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <label className="button-link small">
        {read === 'reading' ? 'Leyendo…' : '📄 Leer de un PDF'}
        <input
          type="file"
          accept="application/pdf"
          className="sr-only"
          aria-label="Leer de un PDF"
          disabled={read === 'reading'}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void fromPdf(f);
            e.target.value = '';
          }}
        />
      </label>
      {typeof read === 'number' && (
        <p className="notice small" role="status">
          He encontrado {read} {read === 1 ? 'resultado' : 'resultados'}. Revisa cada valor, unidad y rango con el informe antes de guardar.
        </p>
      )}
      {read === 'none' && (
        <p className="muted small" role="status">
          No he encontrado resultados que reconozca. Si es un informe escaneado (una foto), no tiene texto que leer: escribe los valores.
        </p>
      )}
      {read === 'error' && (
        <p className="error small">
          No se pudo abrir el PDF.{why && <span className="muted sub"> ({why})</span>}
        </p>
      )}
      <p className="muted sub">El PDF se lee en tu dispositivo: no se sube a ningún sitio.</p>
      <div className="grid2">
        <label>
          Fecha del análisis
          <input type="date" value={date} max={dayString()} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <label>
          Laboratorio (opcional)
          <input value={lab} onChange={(e) => setLab(e.target.value)} maxLength={100} />
        </label>
      </div>
      {rows.map((r, i) => (
        <fieldset key={i} className="plain lab-row" aria-label={`Prueba ${i + 1}`}>
          <label>
            Prueba
            <select value={r.test === 'custom' ? 'custom' : r.test} onChange={(e) => setRow(i, rowFor(e.target.value))}>
              {LAB_TESTS.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.name}
                </option>
              ))}
              <option value="custom">Otra prueba…</option>
            </select>
          </label>
          {r.test === 'custom' && (
            <label>
              Nombre
              <input value={r.name} onChange={(e) => setRow(i, { name: e.target.value })} maxLength={100} />
            </label>
          )}
          <div className="grid2">
            <label>
              Resultado
              <input inputMode="decimal" value={r.value} onChange={(e) => setRow(i, { value: e.target.value })} />
            </label>
            <label>
              Unidad
              <input value={r.unit} onChange={(e) => setRow(i, { unit: e.target.value })} maxLength={20} />
            </label>
            <label>
              Mínimo
              <input inputMode="decimal" value={r.low} onChange={(e) => setRow(i, { low: e.target.value })} />
            </label>
            <label>
              Máximo
              <input inputMode="decimal" value={r.high} onChange={(e) => setRow(i, { high: e.target.value })} />
            </label>
          </div>
          {rows.length > 1 && (
            <button type="button" className="ghost small" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
              Quitar
            </button>
          )}
        </fieldset>
      ))}
      <button type="button" className="ghost small" onClick={() => setRows([...rows, rowFor(LAB_TESTS.find((t) => !rows.some((r) => r.test === t.key))?.key ?? 'custom')])}>
        + Otra prueba
      </button>
      <p className="muted sub">Los rangos que salen son orientativos: si tu informe trae otros, escribe los suyos.</p>
      {save.isError && (
        <p className="error small" role="alert">
          No se pudo guardar todo. Revisa los números.
        </p>
      )}
      {badNum && (
        <p className="error small" role="alert">
          Hay un valor que no es un número: revisa el resultado, el mínimo y el máximo.
        </p>
      )}
      <div className="row">
        <button type="submit" disabled={save.isPending || filled.length === 0 || badNum}>
          Guardar {filled.length > 1 ? `${filled.length} resultados` : 'resultado'}
        </button>
        <button type="button" className="ghost" onClick={onClose}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function TestRow({ results, readOnly }: { results: LabResult[]; readOnly: boolean }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState<number | null>(null);
  const remove = useMutation({ mutationFn: deleteLabResult, onSuccess: () => qc.invalidateQueries({ queryKey: ['lab-results'] }) });
  const [last, prev] = results;
  const flag = flagOf(Number(last.value), n(last.reference_low), n(last.reference_high));
  const delta = prev ? Number(last.value) - Number(prev.value) : 0;
  return (
    <>
      <tr>
        <td className="food">
          <span>
            <button className="linklike" aria-expanded={open} onClick={() => setOpen(!open)}>
              <strong>{last.name}</strong>
            </button>
            <span className="tags">{flag && <span className={`pill flag-${flag}`}>{FLAG[flag]}</span>}</span>
          </span>
        </td>
        <td className="num" data-label="Último">
          {show(last.value)} <span className="muted small">{last.unit}</span>
        </td>
        <td className="num" data-label="Fecha">
          {shortDay(last.date)}
        </td>
        <td className="num" data-label="Anterior">
          {prev ? (
            <>
              {show(prev.value)} {delta > 0 ? '↑' : delta < 0 ? '↓' : '='}
            </>
          ) : (
            '—'
          )}
        </td>
        <td className="num" data-label="Rango">
          {rangeText(last.reference_low, last.reference_high) || '—'}
        </td>
      </tr>
      {open && (
        <tr className="detail">
          <td colSpan={5}>
            <ul className="results">
              {results.map((r) => (
                <li key={r.id} className="draft">
                  <span>
                    {shortDay(r.date)} · <strong>{show(r.value)}</strong> {r.unit}
                    {r.laboratory && <span className="muted small"> · {r.laboratory}</span>}
                  </span>
                  {readOnly ? null : confirming === r.id ? (
                    <span className="row">
                      <button className="small danger" onClick={() => remove.mutate(r.id)}>
                        Borrar
                      </button>
                      <button className="ghost small" onClick={() => setConfirming(null)}>
                        No
                      </button>
                    </span>
                  ) : (
                    <button className="ghost small" aria-label={`Borrar ${r.name} del ${shortDay(r.date)}`} onClick={() => setConfirming(r.id)}>
                      ✕
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </td>
        </tr>
      )}
    </>
  );
}

/** Lab results: the latest value of each test against its range, and its history. */
export default function LabsPage() {
  const results = useQuery({ queryKey: ['lab-results'], queryFn: listLabResults });
  const [adding, setAdding] = useState(false);
  const acting = useActingAs();
  const header = (
    <header className="topbar">
      <h1 className="sr-only">Analíticas</h1>
    </header>
  );
  if (results.isLoading) return <Loading />;
  if (results.isError) return <p className="error">No se pudieron cargar las analíticas.</p>;
  if (results.data === null)
    return (
      <>
        {header}
        <p className="muted">Este servidor aún no tiene el módulo de analíticas.</p>
      </>
    );

  // One row per test, newest result first; known tests in their usual order.
  const groups = new Map<string, LabResult[]>();
  for (const r of results.data ?? []) {
    const key = r.test === 'custom' ? `custom:${r.name.toLowerCase()}` : r.test;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const order = (k: string) => {
    const i = LAB_TESTS.findIndex((t) => t.key === k);
    return i < 0 ? LAB_TESTS.length : i;
  };
  const keys = [...groups.keys()].sort((a, b) => order(a) - order(b) || a.localeCompare(b));

  return (
    <>
      {header}
      <section className="card datacard" aria-label="Resultados">
        {acting ? (
          <p className="muted sub">Solo las añade tu cliente.</p>
        ) : (
          <div className="toolbar">
            <button className="small" onClick={() => setAdding(!adding)} aria-expanded={adding}>
              + Añadir resultados
            </button>
          </div>
        )}
        {adding && !acting && <AddResults onClose={() => setAdding(false)} />}
        {keys.length === 0 ? (
          <p className="muted">Aún no hay resultados. Añade los de tu última analítica: glucosa, colesterol, vitamina D…</p>
        ) : (
          <table className="datatable labs">
            <thead>
              <tr>
                <th scope="col">Prueba</th>
                <th scope="col" className="num">
                  Último
                </th>
                <th scope="col" className="num">
                  Fecha
                </th>
                <th scope="col" className="num">
                  Anterior
                </th>
                <th scope="col" className="num">
                  Rango
                </th>
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => (
                <TestRow key={k} results={groups.get(k)!} readOnly={!!acting} />
              ))}
            </tbody>
          </table>
        )}
      </section>
      <p className="muted sub">Un valor fuera de rango no es un diagnóstico: coméntalo con tu médico.</p>
    </>
  );
}
