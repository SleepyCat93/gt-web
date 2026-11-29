import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { searchExercises, type Exercise } from '../api/training';

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Search the exercise catalogue and pick one. */
export default function ExercisePicker({ onPick, onCancel }: { onPick: (e: Exercise) => void; onCancel: () => void }) {
  const [term, setTerm] = useState('');
  const search = useDebounced(term);
  const results = useQuery({
    queryKey: ['exercise-search', search],
    queryFn: () => searchExercises(search),
    enabled: search.trim().length >= 2,
  });
  return (
    <div className="picker">
      <label>
        Buscar ejercicio
        <input autoFocus placeholder="p. ej. sentadilla" value={term} onChange={(e) => setTerm(e.target.value)} />
      </label>
      {results.isFetching && <p className="muted small">Buscando…</p>}
      {results.isError && <p className="error small">La búsqueda falló.</p>}
      <ul className="results">
        {(results.data ?? []).map((ex) => (
          <li key={ex.id}>
            <button className="result" onClick={() => onPick(ex)}>
              <span>{ex.name}</span>
              {ex.category && <span className="muted small">{ex.category}</span>}
            </button>
          </li>
        ))}
      </ul>
      {results.data?.length === 0 && <p className="muted small">Sin resultados.</p>}
      <button className="ghost small" onClick={onCancel}>
        Cancelar
      </button>
    </div>
  );
}

