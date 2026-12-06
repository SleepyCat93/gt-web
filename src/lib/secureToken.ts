import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * The app's own native plugin (android/.../SecureTokenPlugin.java): values
 * encrypted with an AES key kept in the Android Keystore.
 */
export interface SecureTokenPlugin {
  get(options: { key: string }): Promise<{ value: string | null }>;
  set(options: { key: string; value: string }): Promise<void>;
  remove(options: { key: string }): Promise<void>;
}

let plugin: SecureTokenPlugin | null = null;

/** Created on first use, so the web build never touches the native bridge. */
export function secureToken(): SecureTokenPlugin {
  return (plugin ??= registerPlugin<SecureTokenPlugin>('SecureToken'));
}

export function secureStoreAvailable(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('SecureToken');
  } catch {
    return false;
  }
}
