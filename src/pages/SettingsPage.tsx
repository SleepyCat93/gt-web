import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { logout } from '../api/auth';

export default function SettingsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  return (
    <section className="card">
      <h1>Ajustes</h1>
      <p className="muted">Pronto: perfil (altura, fecha de nacimiento, sexo), unidades e idioma, y cambiar la contraseña.</p>
      <button
        onClick={() => {
          logout();
          qc.clear();
          navigate('/login');
        }}
      >
        Cerrar sesión
      </button>
    </section>
  );
}
