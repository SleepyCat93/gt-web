/**
 * The app's line icons, drawn for CatTrainer (24×24, stroke = currentColor),
 * so every phone shows the same thing instead of its own emoji.
 */
const PATHS = {
  diary: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4Z M5 17a3 3 0 0 1 3-3h11 M9 8h6',
  scale: 'M4 7h16l-2 13H6L4 7Z M9 7a3 3 0 0 1 6 0 M12 12l2-2',
  food: 'M7 3v8 M4.5 3v5a2.5 2.5 0 0 0 5 0V3 M7 11v10 M17 21V3c-2.5 1.5-3.5 4-3.5 7 0 2 1 3 3.5 3',
  dumbbell: 'M2 12h2 M20 12h2 M7 12h10 M4 9v6 M7 7v10 M17 7v10 M20 9v6',
  chart: 'M4 4v16h16 M7 15l4-4 3 3 5-6',
  pill: 'M9.5 4.5a5 5 0 0 1 7 7l-5 5a5 5 0 0 1-7-7l5-5Z M7 9.5l7.5 7.5',
  flask: 'M9 3h6 M10 3v6L5 18.5A1.7 1.7 0 0 0 6.5 21h11a1.7 1.7 0 0 0 1.5-2.5L14 9V3 M7.5 15h9',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z M12 2v3 M12 19v3 M2 12h3 M19 12h3 M4.9 4.9l2.1 2.1 M17 17l2.1 2.1 M4.9 19.1L7 17 M17 7l2.1-2.1',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z M2.5 20a6.5 6.5 0 0 1 13 0 M16 4.3a3.5 3.5 0 0 1 0 6.4 M18 14.5a6.5 6.5 0 0 1 3.5 5.5',
  clipboard: 'M9 4h6v3H9V4Z M9 5.5H6v15h12v-15h-3 M9 12h6 M9 16h4',
  flower: 'M12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z M12 7c0-3 3-4 3-4s1 3-1.5 5 M12 7c0-3-3-4-3-4s-1 3 1.5 5 M12 12v9 M12 17c-2 0-4-1.5-4-3.5 2 0 4 1.5 4 3.5Z',
  team: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z M9 15a3 3 0 0 1 6 0',
  menu: 'M4 7h16 M4 12h16 M4 17h16',
  close: 'M6 6l12 12 M18 6L6 18',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9L12 3.5Z',
  calendar: 'M4 6h16v14H4V6Z M4 10h16 M8 3v4 M16 3v4',
  scan: 'M4 8V6a2 2 0 0 1 2-2h2 M16 4h2a2 2 0 0 1 2 2v2 M20 16v2a2 2 0 0 1-2 2h-2 M8 20H6a2 2 0 0 1-2-2v-2 M4 12h16',
  flash: 'M13 2 4 14h6l-1 8 9-12h-6l1-8Z',
} as const;

export type IconName = keyof typeof PATHS;

export default function Icon({ name, size = 20, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={className ? `icon ${className}` : 'icon'}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
