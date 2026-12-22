import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { lazy, Suspense, useEffect, useRef, useSyncExternalStore } from 'react';
import { hasSession, subscribeSession } from './api/auth';
import LoginPage from './pages/LoginPage';
import DiaryPage from './pages/DiaryPage';
// The legal pages are public (Google Play reads them): no extra download.
import LegalPage from './pages/LegalPage';
import Layout from './components/Layout';
import { AppLockGate } from './components/AppLock';
import Footer from './components/Footer';
import ConsentGate from './components/ConsentGate';
import AgreementGate from './components/AgreementGate';
import WelcomeGate from './components/Welcome';
import ErrorBoundary from './components/ErrorBoundary';
import Loading from './components/Loading';
import { pageTitle } from './lib/pageTitle';

/*
 * Every page but the login, the diary and the legal texts is its own download, so the app
 * opens sooner on a slow connection (the scanner, pdf.js and the trainer's
 * screens are only fetched when used). prefetchPages() fetches them all once
 * the app is idle, so they still work later without a connection.
 */
const pages = {
  AddFoodPage: () => import('./pages/AddFoodPage'),
  SavedMealsPage: () => import('./pages/SavedMealsPage'),
  CheckInPage: () => import('./pages/CheckInPage'),
  SettingsPage: () => import('./pages/SettingsPage'),
  ExercisesPage: () => import('./pages/ExercisesPage'),
  WorkoutPage: () => import('./pages/WorkoutPage'),
  ExerciseLibraryPage: () => import('./pages/ExerciseLibraryPage'),
  ClientsPage: () => import('./pages/ClientsPage'),
  RoutineEditorPage: () => import('./pages/RoutineEditorPage'),
  DietsPage: () => import('./pages/DietsPage'),
  DietEditorPage: () => import('./pages/DietEditorPage'),
  DietImportPage: () => import('./pages/DietImportPage'),
  ReportsPage: () => import('./pages/ReportsPage'),
  TeamPage: () => import('./pages/TeamPage'),
  MedicationPage: () => import('./pages/MedicationPage'),
  LabsPage: () => import('./pages/LabsPage'),
  ProgressPage: () => import('./pages/ProgressPage'),
  CyclePage: () => import('./pages/CyclePage'),
};

/** Download every page in the background (they then work offline too).
 * The bottom-nav destinations go first, the rest only after a pause, so a
 * first visit on a metered connection does not fetch all 17 chunks at once. */
export function prefetchPages(): void {
  const first = ['WorkoutPage', 'CheckInPage', 'ReportsPage'] as const;
  first.forEach((key) => void pages[key]().catch(() => undefined));
  window.setTimeout(() => {
    Object.entries(pages)
      .filter(([key]) => !(first as readonly string[]).includes(key))
      .forEach(([, load]) => void load().catch(() => undefined));
  }, 4_000);
}

const AddFoodPage = lazy(pages.AddFoodPage);
const SavedMealsPage = lazy(pages.SavedMealsPage);
const CheckInPage = lazy(pages.CheckInPage);
const SettingsPage = lazy(pages.SettingsPage);
const ExercisesPage = lazy(pages.ExercisesPage);
const WorkoutPage = lazy(pages.WorkoutPage);
const ExerciseLibraryPage = lazy(pages.ExerciseLibraryPage);
const ClientsPage = lazy(pages.ClientsPage);
const RoutineEditorPage = lazy(pages.RoutineEditorPage);
const DietsPage = lazy(pages.DietsPage);
const DietEditorPage = lazy(pages.DietEditorPage);
const DietImportPage = lazy(pages.DietImportPage);
const ReportsPage = lazy(pages.ReportsPage);
const TeamPage = lazy(pages.TeamPage);
const MedicationPage = lazy(pages.MedicationPage);
const LabsPage = lazy(pages.LabsPage);
const ProgressPage = lazy(pages.ProgressPage);
const CyclePage = lazy(pages.CyclePage);

function RequireSession({ children }: { children: JSX.Element }) {
  const location = useLocation();
  // Follows the session, so a refused refresh sends any page to the login.
  const signedIn = useSyncExternalStore(subscribeSession, hasSession);
  if (!signedIn) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return children;
}

/** Pages that show the licences footer; inside the app it lives in Ajustes → Acerca de. */
const FOOTER_PATHS = ['/login', '/privacidad', '/condiciones', '/aviso-legal', '/acuerdo-encargado'];

/**
 * Each page names itself in the tab and, after a navigation, keyboard and
 * screen reader focus moves to the new page instead of staying on the link.
 */
function usePageAnnouncement(pathname: string) {
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  useEffect(() => {
    document.title = pageTitle(pathname);
    if (first.current) {
      first.current = false;
      return;
    }
    main.current?.focus({ preventScroll: true });
  }, [pathname]);
  return main;
}

export default function App() {
  const { pathname } = useLocation();
  const main = usePageAnnouncement(pathname);
  return (
    <div className="app">
      <main className="content" ref={main} tabIndex={-1}>
        <ErrorBoundary resetKey={pathname}>
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/privacidad" element={<LegalPage doc="privacidad" />} />
              <Route path="/condiciones" element={<LegalPage doc="condiciones" />} />
              <Route path="/aviso-legal" element={<LegalPage doc="aviso-legal" />} />
              <Route path="/acuerdo-encargado" element={<LegalPage doc="acuerdo-encargado" />} />
              <Route
                element={
                  <RequireSession>
                    <AppLockGate>
                      <ConsentGate>
                        <AgreementGate>
                          <WelcomeGate>
                            <Layout />
                          </WelcomeGate>
                        </AgreementGate>
                      </ConsentGate>
                    </AppLockGate>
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
          </Suspense>
        </ErrorBoundary>
      </main>
      {FOOTER_PATHS.includes(pathname) && <Footer />}
    </div>
  );
}
