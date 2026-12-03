import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { POSES, deletePhoto, listPhotos, photoBlob, uploadPhoto, type Pose, type ProgressPhoto } from '../api/wellbeing';
import { monthDay } from '../lib/date';
import { shrinkPhoto } from '../lib/image';

const poseName = (p: string) => POSES.find((x) => x.value === p)?.label ?? 'Foto';

/** A private photo: fetched with the user's token and shown from memory. */
function Photo({ photo, alt }: { photo: ProgressPhoto; alt: string }) {
  const blob = useQuery({ queryKey: ['photo', photo.id], queryFn: () => photoBlob(photo.id), staleTime: Infinity, gcTime: 5 * 60_000 });
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob.data) return;
    const u = URL.createObjectURL(blob.data);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob.data]);
  if (blob.isError) return <span className="muted small">No se pudo cargar</span>;
  return url ? <img src={url} alt={alt} /> : <img alt="" aria-busy="true" />;
}

/** Before and after, same pose: the first photo of that pose against one chosen (the latest by default). */
function Compare({ photos }: { photos: ProgressPhoto[] }) {
  const poses = POSES.filter((p) => photos.filter((x) => x.pose === p.value).length >= 2);
  const [pose, setPose] = useState<Pose | null>(poses[0]?.value ?? null);
  const mine = photos.filter((x) => x.pose === (pose ?? poses[0]?.value)).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const [beforeId, setBefore] = useState<number | null>(null);
  const [afterId, setAfter] = useState<number | null>(null);
  if (!poses.length) return <p className="muted small">Para comparar hacen falta dos fotos de la misma pose (por ejemplo, dos de frente).</p>;
  const before = mine.find((x) => x.id === beforeId) ?? mine[0];
  const after = mine.find((x) => x.id === afterId) ?? mine[mine.length - 1];
  const pick = (value: number | undefined, set: (id: number) => void, label: string) => (
    <select aria-label={label} value={value} onChange={(e) => set(Number(e.target.value))}>
      {mine.map((x) => (
        <option key={x.id} value={x.id}>
          {monthDay(x.date)}
        </option>
      ))}
    </select>
  );
  return (
    <div aria-label="Comparar fotos">
      <div className="toolbar">
        <select aria-label="Pose a comparar" value={pose ?? ''} onChange={(e) => (setPose(e.target.value as Pose), setBefore(null), setAfter(null))}>
          {poses.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
        {pick(before?.id, setBefore, 'Antes')}
        {pick(after?.id, setAfter, 'Después')}
      </div>
      <div className="compare">
        <figure>
          <Photo photo={before} alt={`Antes, ${monthDay(before.date)}`} />
          <figcaption>Antes · {monthDay(before.date)}</figcaption>
        </figure>
        <figure>
          <Photo photo={after} alt={`Después, ${monthDay(after.date)}`} />
          <figcaption>Después · {monthDay(after.date)}</figcaption>
        </figure>
      </div>
    </div>
  );
}

/** Progress photos: add the day's, see them by date and compare before/after. Private to the user (and their trainer). */
export default function ProgressPhotos({ day, readOnly, compareFirst = false }: { day: string; readOnly: boolean; compareFirst?: boolean }) {
  const qc = useQueryClient();
  const photos = useQuery({ queryKey: ['photos'], queryFn: listPhotos });
  const [pose, setPose] = useState<Pose>('front');
  const [comparing, setComparing] = useState(compareFirst);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [showAll, setShowAll] = useState(false);
  const upload = useMutation({
    mutationFn: async (file: File) => uploadPhoto(await shrinkPhoto(file), day, pose),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['photos'] }),
  });
  const remove = useMutation({
    mutationFn: deletePhoto,
    onSuccess: () => {
      setConfirming(null);
      return qc.invalidateQueries({ queryKey: ['photos'] });
    },
  });
  const all = photos.data ?? [];
  // Opened from «Fotos» on a client's card: bring the comparison into view once the photos are in.
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (compareFirst && photos.isSuccess) box.current?.scrollIntoView?.({ block: 'start' });
  }, [compareFirst, photos.isSuccess]);
  const shown = showAll ? all : all.slice(0, 9);

  return (
    <section className="card anchor" ref={box} aria-label="Fotos de progreso">
      <h2>Fotos de progreso</h2>
      {!readOnly && (
        <div className="toolbar">
          <select aria-label="Pose" value={pose} onChange={(e) => setPose(e.target.value as Pose)}>
            {POSES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
          <label className="button-link small">
            {upload.isPending ? 'Subiendo…' : '+ Añadir foto'}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              aria-label="Añadir foto"
              disabled={upload.isPending}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) upload.mutate(f);
                e.target.value = '';
              }}
            />
          </label>
          {all.length >= 2 && (
            <button className="ghost small" aria-expanded={comparing} onClick={() => setComparing(!comparing)}>
              {comparing ? 'Ver todas' : 'Comparar'}
            </button>
          )}
        </div>
      )}
      {readOnly && all.length >= 2 && (
        <div className="toolbar">
          <button className="ghost small" aria-expanded={comparing} onClick={() => setComparing(!comparing)}>
            {comparing ? 'Ver todas las fotos' : 'Comparar antes y después'}
          </button>
        </div>
      )}
      {readOnly && photos.isSuccess && all.length < 2 && (
        <p className="muted small">
          {all.length === 0 ? 'Tu cliente aún no ha subido fotos.' : 'Tu cliente solo tiene una foto.'} Cuando suba dos de la misma pose podrás
          compararlas aquí.
        </p>
      )}
      {upload.isError && <p className="error small">No se pudo subir la foto (solo JPG o PNG).</p>}
      {comparing && all.length >= 2 && <Compare photos={all} />}
      {!readOnly && photos.isSuccess && all.length === 0 && (
        <p className="muted small">Hazte fotos con la misma luz y la misma pose cada pocas semanas: así se ve el cambio mejor que en la báscula.</p>
      )}
      {!comparing && shown.length > 0 && (
        <div className="photos">
          {shown.map((x) => (
            <figure key={x.id}>
              <Photo photo={x} alt={`${poseName(x.pose)}, ${monthDay(x.date)}`} />
              <figcaption>
                {poseName(x.pose)} · {monthDay(x.date)}
              </figcaption>
              {!readOnly &&
                (confirming === x.id ? (
                  <button className="small danger" disabled={remove.isPending} onClick={() => remove.mutate(x.id)}>
                    Borrar
                  </button>
                ) : (
                  <button className="ghost small" aria-label={`Borrar foto del ${monthDay(x.date)}`} onClick={() => setConfirming(x.id)}>
                    ✕
                  </button>
                ))}
            </figure>
          ))}
        </div>
      )}
      {!comparing && all.length > 9 && (
        <button className="ghost small" onClick={() => setShowAll(!showAll)}>
          {showAll ? 'Ver menos' : `Ver las ${all.length}`}
        </button>
      )}
      <p className="muted sub">{readOnly ? 'Solo las añade tu cliente.' : 'Solo las ves tú y tu entrenador, si tienes uno.'}</p>
    </section>
  );
}
