import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CATEGORIES,
  createExercise,
  equipmentName,
  listEquipment,
  listMuscles,
  muscleName,
  type Option,
} from '../api/exerciseLibrary';
import { ApiError } from '../api/client';
import { shrinkPhoto } from '../lib/image';
import { keys } from '../hooks';

/** wger refuses videos over 100 MB. */
const MAX_VIDEO_MB = 100;

function Choices({
  legend,
  options,
  name,
  chosen,
  onChange,
}: {
  legend: string;
  options: Option[] | undefined;
  name: (o: Option) => string;
  chosen: number[];
  onChange: (ids: number[]) => void;
}) {
  return (
    <fieldset className="plain choices">
      <legend>{legend}</legend>
      {!options ? (
        <p className="muted small">Cargando…</p>
      ) : (
        options.map((o) => (
          <label key={o.id} className="check">
            <input
              type="checkbox"
              checked={chosen.includes(o.id)}
              onChange={() => onChange(chosen.includes(o.id) ? chosen.filter((x) => x !== o.id) : [...chosen, o.id])}
            />
            {name(o)}
          </label>
        ))
      )}
    </fieldset>
  );
}

function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 403) return 'Solo los entrenadores pueden crear ejercicios.';
    const body = (e.body ?? {}) as Record<string, unknown>;
    if (body.image) return 'La foto no es válida (JPG, PNG o WebP, sin animación).';
    if (body.video) return `El vídeo no es válido o pasa de ${MAX_VIDEO_MB} MB.`;
    if (body.name) return 'Revisa el nombre.';
    if (e.status === 413) return 'El archivo es demasiado grande.';
  }
  return 'No se pudo crear el ejercicio.';
}

/** A trainer creating their own exercise; it lands in their library as «Creado». */
export default function NewExercise({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const muscles = useQuery({ queryKey: ['muscles'], queryFn: listMuscles, staleTime: Infinity });
  const equipment = useQuery({ queryKey: ['equipment'], queryFn: listEquipment, staleTime: Infinity });
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [primary, setPrimary] = useState<number[]>([]);
  const [secondary, setSecondary] = useState<number[]>([]);
  const [gear, setGear] = useState<number[]>([]);
  const [description, setDescription] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [video, setVideo] = useState<File | null>(null);
  const tooBig = video !== null && video.size > MAX_VIDEO_MB * 1024 * 1024;

  const save = useMutation({
    mutationFn: async () =>
      createExercise({
        name,
        description,
        category: Number(category),
        muscles: primary,
        muscles_secondary: secondary.filter((m) => !primary.includes(m)),
        equipment: gear,
        image: photo ? await shrinkPhoto(photo) : null,
        video,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.myExercises });
      onDone();
    },
  });

  return (
    <form
      className="share"
      aria-label="Crear ejercicio"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <p>
        <strong>Crear ejercicio</strong>
        <br />
        <span className="muted sub">
          Solo lo verás tú y los clientes con los que lo compartas o a los que asignes una rutina que lo use.
        </span>
      </p>
      <label>
        Nombre
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} required autoFocus />
      </label>
      <label>
        Grupo muscular
        <select value={category} onChange={(e) => setCategory(e.target.value)} required>
          <option value="">Elige uno…</option>
          {CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <Choices legend="Músculos principales (opcional)" options={muscles.data} name={muscleName} chosen={primary} onChange={setPrimary} />
      <Choices
        legend="Músculos secundarios (opcional)"
        options={muscles.data?.filter((m) => !primary.includes(m.id))}
        name={muscleName}
        chosen={secondary}
        onChange={setSecondary}
      />
      <Choices legend="Material (opcional)" options={equipment.data} name={equipmentName} chosen={gear} onChange={setGear} />
      <label>
        Descripción (opcional)
        <textarea rows={4} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Cómo se hace, en qué fijarse…" />
      </label>
      <label>
        Foto (opcional)
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
      </label>
      <label>
        Vídeo (opcional, hasta {MAX_VIDEO_MB} MB)
        <input type="file" accept="video/mp4,video/webm,video/quicktime" onChange={(e) => setVideo(e.target.files?.[0] ?? null)} />
      </label>
      {tooBig && <p className="error">El vídeo pasa de {MAX_VIDEO_MB} MB.</p>}
      {save.isError && <p className="error">{errorText(save.error)}</p>}
      <div className="row">
        <button type="submit" disabled={save.isPending || tooBig || name.trim().length < 2 || !category}>
          {save.isPending ? 'Guardando…' : 'Crear'}
        </button>
        <button type="button" className="ghost" onClick={onDone}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
