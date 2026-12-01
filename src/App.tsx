import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useSyncExternalStore } from 'react';
import { hasSession, subscribeSession } from './api/auth';
import LoginPage from './pages/LoginPage';
import DiaryPage from './pages/DiaryPage';
import AddFoodPage from './pages/AddFoodPage';
import SavedMealsPage from './pages/SavedMealsPage';
import CheckInPage from './pages/CheckInPage';
import SettingsPage from './pages/SettingsPage';
import ComingSoonPage from './pages/ComingSoonPage';
import ExercisesPage from './pages/ExercisesPage';
import WorkoutPage from './pages/WorkoutPage';
import ExerciseLibraryPage from './pages/ExerciseLibraryPage';
import ClientsPage from './pages/ClientsPage';
import RoutineEditorPage from './pages/RoutineEditorPage';
import DietsPage from './pages/DietsPage';
import DietEditorPage from './pages/DietEditorPage';
import ReportsPage from './pages/ReportsPage';
import TeamPage from './pages/TeamPage';
import Layout from './components/Layout';
import Footer from './components/Footer';
import ConsentGate from './components/ConsentGate';
import LegalPage from './pages/LegalPage';

function RequireSession({ children }: { children: JSX.Element }) {
  const location = useLocation();
  // Follows the session, so a refused refresh sends any page to the login.
  const signedIn = useSyncExternalStore(subscribeSession, hasSession);
  if (!signedIn) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return children;
}

export default function App() {
  return (
    <div className="app">
      <main className="content">
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/privacidad" element={<LegalPage doc="privacidad" />} />
          <Route path="/condiciones" element={<LegalPage doc="condiciones" />} />
          <Route path="/aviso-legal" element={<LegalPage doc="aviso-legal" />} />
          <Route
            element={
              <RequireSession>
                <ConsentGate>
                  <Layout />
                </ConsentGate>
              </RequireSession>
            }
          >
            <Route path="/" element={<DiaryPage />} />
            <Route path="/add/:day/:mealId" element={<AddFoodPage />} />
            <Route path="/checkin" element={<CheckInPage />} />
            <Route path="/alimentos" element={<SavedMealsPage />} />
            <Route path="/comidas" element={<Navigate to="/alimentos" replace />} />
            <Route path="/ejercicios" element={<ExercisesPage />} />
            <Route path="/ejercicios/entreno" element={<WorkoutPage />} />
            <Route path="/ejercicios/biblioteca" element={<ExerciseLibraryPage />} />
            <Route path="/ejercicios/rutina/nueva" element={<RoutineEditorPage />} />
            <Route path="/ejercicios/rutina/:id" element={<RoutineEditorPage />} />
            <Route path="/clientes" element={<ClientsPage />} />
            <Route path="/equipo" element={<TeamPage />} />
            <Route path="/dietas" element={<DietsPage />} />
            <Route path="/dietas/:id" element={<DietEditorPage />} />
            <Route path="/informes" element={<ReportsPage />} />
            <Route
              path="/medicacion"
              element={<ComingSoonPage title="Medicación" note="Necesita un módulo nuevo en el servidor." />}
            />
            <Route
              path="/analiticas"
              element={<ComingSoonPage title="Analíticas" note="Resultados de laboratorio (glucosa, colesterol…)." />}
            />
            <Route path="/ajustes" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <Footer />
    </div>
  );
}
