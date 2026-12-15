import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { shortDay } from '../lib/date';

/**
 * Small SVG charts for the reports: one series each, a readout of the point
 * under the finger or mouse, and a table with the same numbers.
 */

export interface Datum {
  /** YYYY-MM-DD: the day, or the Monday of a week. */
  day: string;
  value: number;
}

interface Props {
  title: string;
  data: Datum[];
  /** How to write one value, e.g. "82,4 kg". */
  format: (v: number) => string;
  /** How to name one point in the readout and table, e.g. "lunes 30/11" or "semana del 30/11". */
  label?: (day: string) => string;
  /** Where a point leads, e.g. that day in the diary. A mouse click goes there; a tap picks the point and shows the link. */
  link?: { to: (day: string) => string; label: string };
  /** A dashed reference line, e.g. the kcal goal. */
  reference?: { value: number; label: string } | null;
  empty: string;
}

const H = 180;
const PAD = { top: 12, right: 12, bottom: 24, left: 44 };

/** Width of the chart box, followed as it resizes. A callback ref, because the box appears only once there is data. */
function useWidth() {
  const [width, setWidth] = useState(600);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: HTMLDivElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!el) return;
    if (el.clientWidth) setWidth(Math.max(240, el.clientWidth));
    if (typeof ResizeObserver === 'undefined') return;
    observer.current = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.round(e.contentRect.width))));
    observer.current.observe(el);
  }, []);
  useEffect(() => () => observer.current?.disconnect(), []);
  return { ref, width };
}

/** Three or four round tick values covering lo..hi. */
function ticks(lo: number, hi: number): number[] {
  if (hi === lo) return [lo];
  const raw = (hi - lo) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

function compact(v: number): string {
  return Math.abs(v) >= 10000 ? `${Math.round(v / 1000)}k` : v.toLocaleString('es-ES', { maximumFractionDigits: 1 });
}

function Frame({
  title,
  data,
  format,
  label = shortDay,
  empty,
  link,
  reference,
  children,
}: Props & { children: (width: number, pick: (i: number | null) => void, picked: number | null) => JSX.Element }) {
  const { ref, width } = useWidth();
  const [picked, setPicked] = useState<number | null>(null);
  // Until a point is picked, show the latest one with something in it.
  const latest = data.reduce((best, d, i) => (d.value ? i : best), data.length - 1);
  const shown = Math.min(picked ?? latest, data.length - 1);
  // A point picked before the data shrank would index past the end: clamp it.
  const safePicked = picked === null ? null : Math.min(picked, data.length - 1);

  return (
    <section className="card chart" aria-label={title}>
      <div className="meal-head">
        <h2>{title}</h2>
        {/* The goal line is named here, where it never covers the bars. */}
        {reference && (
          <span className="ref-legend muted small">
            <span className="ref-swatch" aria-hidden="true" /> {reference.label}
          </span>
        )}
      </div>
      {/* All zeros and no goal to compare with: words, not empty axes. */}
      {data.length === 0 || (data.every((d) => !d.value) && !reference) ? (
        <p className="muted">{empty}</p>
      ) : (
        <>
          <p className="readout" aria-live="polite">
            <strong>{format(data[shown].value)}</strong> <span className="muted small nowrap">{label(data[shown].day)}</span>
            {link && (
              <Link className="readout-link small" to={link.to(data[shown].day)}>
                {link.label} ›
              </Link>
            )}
          </p>
          <div ref={ref} className="chart-box">
            {children(width, setPicked, safePicked)}
          </div>
          <details className="small">
            <summary>Ver tabla</summary>
            <table className="table">
              <tbody>
                {[...data].reverse().map((d) => (
                  <tr key={d.day}>
                    <td>{label(d.day)}</td>
                    <td className="num">{format(d.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </section>
  );
}

function scales(width: number, data: Datum[], reference: Props['reference'], zeroBased: boolean) {
  const values = data.map((d) => d.value).concat(reference ? [reference.value] : []);
  let lo = zeroBased ? 0 : Math.min(...values);
  let hi = Math.max(...values);
  if (!zeroBased) {
    const pad = Math.max((hi - lo) * 0.15, 0.5);
    lo -= pad;
    hi += pad;
  } else hi = hi * 1.1 || 1;
  const yt = ticks(lo, hi);
  lo = Math.min(lo, yt[0]);
  const iw = width - PAD.left - PAD.right;
  const ih = H - PAD.top - PAD.bottom;
  const y = (v: number) => PAD.top + ih - ((v - lo) / (hi - lo || 1)) * ih;
  return { iw, ih, y, yt };
}

function Axes({ width, yt, y, data, xOf, label }: { width: number; yt: number[]; y: (v: number) => number; data: Datum[]; xOf: (i: number) => number; label: (d: string) => string }) {
  const marks = data.length <= 2 ? data.map((_, i) => i) : [0, Math.floor((data.length - 1) / 2), data.length - 1];
  return (
    <g className="axes" aria-hidden="true">
      {yt.map((t) => (
        <g key={t}>
          <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className="grid" />
          <text x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end">
            {compact(t)}
          </text>
        </g>
      ))}
      {[...new Set(marks)].map((i) => (
        <text key={i} x={xOf(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'}>
          {label(data[i].day).replace(/^semana del /, '')}
        </text>
      ))}
    </g>
  );
}

function nearest(e: PointerEvent<SVGSVGElement> | MouseEvent<SVGSVGElement>, n: number, xOf: (i: number) => number): number {
  const rect = e.currentTarget.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / (rect.width || 1)) * Number(e.currentTarget.getAttribute('viewBox')?.split(' ')[2] ?? rect.width);
  let best = 0;
  for (let i = 1; i < n; i++) if (Math.abs(xOf(i) - x) < Math.abs(xOf(best) - x)) best = i;
  return best;
}

/**
 * Mouse: hovering picks the point (it stays picked, so the readout link can be reached) and a click opens it. Touch and pen: a tap
 * picks it and keeps it picked, so the link in the readout can be tapped.
 */
function pointer(
  data: Datum[],
  xOf: (i: number) => number,
  pick: (i: number | null) => void,
  link: Props['link'],
  navigate: (to: string) => void,
) {
  return {
    onPointerMove: (e: PointerEvent<SVGSVGElement>) => e.pointerType === 'mouse' && pick(nearest(e, data.length, xOf)),
    onPointerDown: (e: PointerEvent<SVGSVGElement>) => pick(nearest(e, data.length, xOf)),
    onClick: (e: MouseEvent<SVGSVGElement>) => {
      const pe = e.nativeEvent as globalThis.PointerEvent;
      if (link && (pe.pointerType === 'mouse' || pe.pointerType === undefined) && e.detail > 0)
        navigate(link.to(data[nearest(e, data.length, xOf)].day));
    },
    style: link ? { cursor: 'pointer' } : undefined,
  };
}

export function LineChart(props: Props) {
  const { data, reference, label = shortDay } = props;
  const navigate = useNavigate();
  return (
    <Frame {...props}>
      {(width, pick, picked) => {
        const { iw, y, yt } = scales(width, data, reference, false);
        const xOf = (i: number) => PAD.left + (data.length === 1 ? iw / 2 : (i / (data.length - 1)) * iw);
        const path = data.map((d, i) => `${i ? 'L' : 'M'}${xOf(i).toFixed(1)},${y(d.value).toFixed(1)}`).join('');
        const last = picked ?? data.length - 1;
        return (
          <svg
            viewBox={`0 0 ${width} ${H}`}
            width={width}
            height={H}
            role="img"
            aria-label={`${props.title}: ${data.length} puntos`}
            {...pointer(data, xOf, pick, props.link, navigate)}
          >
            <Axes width={width} yt={yt} y={y} data={data} xOf={xOf} label={label} />
            {reference && <line className="ref" x1={PAD.left} x2={width - PAD.right} y1={y(reference.value)} y2={y(reference.value)} />}
            <path d={path} className="series-line" />
            {data.length <= 40 && data.map((d, i) => <circle key={d.day} cx={xOf(i)} cy={y(d.value)} r={3} className="series-dot" />)}
            <line className="cross" x1={xOf(last)} x2={xOf(last)} y1={PAD.top} y2={H - PAD.bottom} />
            <circle cx={xOf(last)} cy={y(data[last].value)} r={5} className="series-dot on" />
          </svg>
        );
      }}
    </Frame>
  );
}

export function BarChart(props: Props) {
  const { data, reference, label = shortDay } = props;
  const navigate = useNavigate();
  return (
    <Frame {...props}>
      {(width, pick, picked) => {
        const { iw, y, yt } = scales(width, data, reference, true);
        const slot = iw / data.length;
        const bw = Math.max(2, Math.min(28, slot - 2));
        const xOf = (i: number) => PAD.left + slot * i + slot / 2;
        const base = y(0);
        return (
          <svg
            viewBox={`0 0 ${width} ${H}`}
            width={width}
            height={H}
            role="img"
            aria-label={`${props.title}: ${data.length} barras`}
            {...pointer(data, xOf, pick, props.link, navigate)}
          >
            <Axes width={width} yt={yt} y={y} data={data} xOf={xOf} label={label} />
            {data.map((d, i) => {
              const top = y(d.value);
              const h = Math.max(0, base - top);
              const r = Math.min(4, bw / 2, h);
              // Rounded at the data end only, square on the baseline.
              const x0 = xOf(i) - bw / 2;
              const p = `M${x0},${base}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + bw - r}Q${x0 + bw},${top} ${x0 + bw},${top + r}V${base}Z`;
              return <path key={d.day} d={h > 0 ? p : ''} className={picked === i ? 'series-bar on' : 'series-bar'} />;
            })}
            {reference && (
              <g>
                <line className="ref" x1={PAD.left} x2={width - PAD.right} y1={y(reference.value)} y2={y(reference.value)} />
              </g>
            )}
          </svg>
        );
      }}
    </Frame>
  );
}
