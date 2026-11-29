import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { hasSession } from './api/auth';
import LoginPage from './pages/LoginPage';
import DiaryPage from './pages/DiaryPage';
import AddFoodPage from './pages/AddFoodPage';
import SavedMealsPage from './pages/SavedMealsPage';
import Footer from './components/Footer';

function RequireSession({ children }: { children: JSX.Element }) {
  const location = useLocation();
  if (!hasSession()) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return children;
}

export default function App() {
  return (
    <div className="app">
      <main className="content">
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/"
            element={
              <RequireSession>
                <DiaryPage />
              </RequireSession>
            }
          />
          <Route
            path="/add/:day/:mealId"
            element={
              <RequireSession>
                <AddFoodPage />
              </RequireSession>
            }
          />
          <Route
            path="/comidas"
            element={
              <RequireSession>
                <SavedMealsPage />
              </RequireSession>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <Footer />
    </div>
  );
}
