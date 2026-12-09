/** Browser tab title of each page, read aloud by screen readers on navigation. */
const TITLES: [prefix: string, title: string][] = [
  ['/login', 'Entrar'],
  ['/privacidad', 'Privacidad'],
  ['/condiciones', 'Condiciones'],
  ['/aviso-legal', 'Aviso legal'],
  ['/acuerdo-encargado', 'Acuerdo de encargado'],
  ['/add/', 'Añadir alimento'],
  ['/checkin', 'Check-In'],
  ['/alimentos', 'Alimentos'],
  ['/ejercicios/entreno', 'Entreno'],
  ['/ejercicios/biblioteca', 'Biblioteca de ejercicios'],
  ['/ejercicios/progreso', 'Progreso'],
  ['/ejercicios/rutina', 'Rutina'],
  ['/ejercicios', 'Ejercicios'],
  ['/clientes', 'Clientes'],
  ['/equipo', 'Equipo'],
  ['/dietas/importar', 'Importar dieta'],
  ['/dietas', 'Dietas'],
  ['/informes', 'Informes'],
  ['/medicacion', 'Medicación'],
  ['/analiticas', 'Analíticas'],
  ['/ciclo', 'Ciclo'],
  ['/ajustes', 'Ajustes'],
];

export function pageTitle(pathname: string): string {
  const found = TITLES.find(([prefix]) => pathname.startsWith(prefix));
  return found ? `${found[1]} · CatTrainer` : pathname === '/' ? 'Diario · CatTrainer' : 'CatTrainer';
}
