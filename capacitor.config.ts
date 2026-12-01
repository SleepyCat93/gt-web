import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Android app: the same web, packaged. Build it with VITE_SERVER_URL set to
 * the server's address (see README, «App Android»). The app id stays the same
 * whatever the final name is, so updates install over the pilot version.
 */
const config: CapacitorConfig = {
  appId: 'io.github.sleepycat93.coach',
  appName: 'GT Testing',
  webDir: 'dist',
  android: {
    // Only HTTPS servers; no mixed content.
    allowMixedContent: false,
  },
  plugins: {
    // Medication reminders: the status-bar icon (res/drawable/ic_stat_pill.xml).
    LocalNotifications: { smallIcon: 'ic_stat_pill', iconColor: '#111827' },
  },
};

export default config;
