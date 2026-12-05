import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useSyncExternalStore } from 'react';
import { hasSession, subscribeSession } from './api/auth';
import LoginPage from './pages/LoginPage';
import DiaryPage from './pages/DiaryPage';
import AddFoodPage from './pages/AddFoodPage';
import SavedMealsPage from './pages/SavedMealsPage';
import CheckInPage from './pages/CheckInPage';
import SettingsPage from './pages/SettingsPage';
import ExercisesPage from './pages/ExercisesPage';
import WorkoutPage from './pages/WorkoutPage';
import ExerciseLibraryPage from './pages/ExerciseLibraryPage';
import ClientsPage from './pages/ClientsPage';
import RoutineEditorPage from './pages/RoutineEditorPage';
import DietsPage from './pages/DietsPage';
import DietEditorPage from './pages/DietEditorPage';
import DietImportPage from './pages/DietImportPage';
import ReportsPage from './pages/ReportsPage';
import TeamPage from './pages/TeamPage';
import Layout from './components/Layout';
import Footer from './components/Footer';
import ConsentGate from './components/ConsentGate';
import AgreementGate from './components/AgreementGate';
import WelcomeGate from './components/Welcome';
import LegalPage from './pages/LegalPage';
import MedicationPage from './pages/MedicationPage';
import LabsPage from './pages/LabsPage';
import ProgressPage from './pages/ProgressPage';
import CyclePage from './pages/CyclePage';

function RequireSession({ children }: { children: JSX.Element }) {
  const location = useLocation();
  // Follows the session, so a refused refresh sends any page to the login.
  const signedIn = useSyncExternalStore(subscribeSession, hasSession);
  if (!signedIn) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return children;
}

/** Pages that show the licences footer; inside the app it lives in Ajustes → Acerca de. */
const FOOTER_PATHS = ['/login', '/privacidad', '/condiciones', '/aviso-legal', '/acuerdo-encargado'];

export default function App() {
  const { pathname } = useLocation();
  return (
    <div className="app">
      <main className="content">
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/privacidad" element={<LegalPage doc="privacidad" />} />
          <Route path="/condiciones" element={<LegalPage doc="condiciones" />} />
          <Route path="/aviso-legal" element={<LegalPage doc="aviso-legal" />} />
          <Route path="/acuerdo-encargado" element={<LegalPage doc="acuerdo-encargado" />} />
          <Route
            element={
              <RequireSession>
                <ConsentGate>
                  <AgreementGate>
                    <WelcomeGate>
                      <Layout />
                    </WelcomeGate>
                  </AgreementGate>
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
            <Route path="/ejercicios/progreso" element={<ProgressPage />} />
            <Route path="/ejercicios/rutina/nueva" element={<RoutineEditorPage />} />
            <Route path="/ejercicios/rutina/:id" element={<RoutineEditorPage />} />
            <Route path="/clientes" element={<ClientsPage />} />
            <Route path="/equipo" element={<TeamPage />} />
            <Route path="/dietas" element={<DietsPage />} />
            <Route path="/dietas/importar" element={<DietImportPage />} />
            <Route path="/dietas/:id" element={<DietEditorPage />} />
            <Route path="/informes" element={<ReportsPage />} />
            <Route path="/medicacion" element={<MedicationPage />} />
            <Route path="/analiticas" element={<LabsPage />} />
            <Route path="/ciclo" element={<CyclePage />} />
            <Route path="/ajustes" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      {FOOTER_PATHS.includes(pathname) && <Footer />}
    </div>
  );
}
