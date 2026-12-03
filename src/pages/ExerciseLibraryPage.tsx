import { Link, useSearchParams } from 'react-router-dom';
import MyExercises from '../components/MyExercises';
import RoutineLibrary from '../components/RoutineLibrary';

type Tab = 'ejercicios' | 'rutinas';

/** Exercises and routines to manage: the trainer builds routines from here and assigns them. */
export default function ExerciseLibraryPage() {
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('ver') === 'rutinas' ? 'rutinas' : 'ejercicios';
  const go = (t: Tab) => setParams(t === 'ejercicios' ? {} : { ver: t }, { replace: true });
  return (
    <>
      <header className="topbar">
        <Link className="ghost small button-link" to="/ejercicios" aria-label="Volver a Ejercicios">
          ‹
        </Link>
        <h1 className="day">Biblioteca</h1>
      </header>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'ejercicios'} className={`tab${tab === 'ejercicios' ? ' on' : ''}`} onClick={() => go('ejercicios')}>
          Ejercicios
        </button>
        <button role="tab" aria-selected={tab === 'rutinas'} className={`tab${tab === 'rutinas' ? ' on' : ''}`} onClick={() => go('rutinas')}>
          Rutinas
        </button>
      </div>
      {tab === 'ejercicios' ? <MyExercises /> : <RoutineLibrary />}
    </>
  );
}
