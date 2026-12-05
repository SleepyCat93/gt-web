import { Capacitor } from "@capacitor/core";
import { api, ApiError } from "./client";
import { isIos, isStandalone } from "../lib/pwa";

/**
 * Medication reminders for the web version (phone browser, installed iPhone
 * app or computer). wger sends them by Web Push with a generic text: the name
 * of the medicine never leaves the server. The Android app uses its own local
 * reminders instead.
 */

const PATH = "/api/v2/push-subscription/";

type WebPushState = "unsupported" | "install" | "off" | "on" | "denied";

/** The browser can receive Web Push (not the Android app). */
export function webPushSupported(): boolean {
  if (Capacitor.isNativePlatform()) return false;
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/** Turns the VAPID public key (base64url) into the bytes the browser asks for. */
export function keyBytes(base64url: string): Uint8Array {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!webPushSupported()) return null;
  return (await navigator.serviceWorker.getRegistration("/")) ?? null;
}

/** Whether reminders can be turned on here, and whether they already are. */
export async function webPushState(): Promise<WebPushState> {
  // iPhone and iPad only deliver Web Push to the app added to the Home Screen.
  if (!Capacitor.isNativePlatform() && isIos() && !isStandalone())
    return "install";
  if (!webPushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await registration();
  if (!reg) return "unsupported";
  return (await reg.pushManager.getSubscription()) ? "on" : "off";
}

/** The server's public key, or null when it has no Web Push configured. */
async function publicKey(): Promise<string | null> {
  try {
    const r = await api<{ public_key: string }>(PATH, {}, true);
    return r.public_key || null;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

/** Asks permission (must follow a tap) and subscribes this device. */
export async function enableWebPush(): Promise<WebPushState> {
  const reg = await registration();
  if (!reg) return "unsupported";
  const key = await publicKey();
  if (!key) return "unsupported";
  const permission = await Notification.requestPermission();
  if (permission !== "granted")
    return permission === "denied" ? "denied" : "off";
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(key),
  });
  const json = sub.toJSON();
  await api(
    PATH,
    {
      method: "POST",
      body: JSON.stringify({
        endpoint: json.endpoint,
        p256dh: json.keys?.p256dh,
        auth: json.keys?.auth,
      }),
    },
    true,
  );
  return "on";
}

/** Stops the reminders on this device and tells the server. */
export async function disableWebPush(): Promise<WebPushState> {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return "off";
  await api(
    PATH,
    { method: "DELETE", body: JSON.stringify({ endpoint: sub.endpoint }) },
    true,
  ).catch(() => undefined);
  await sub.unsubscribe();
  return "off";
}

/**
 * On sign-out the device stops receiving this account's reminders. The token
 * is already gone, so only the browser side is undone; the server drops the
 * subscription the next time the push service answers that it no longer exists.
 */
export async function forgetWebPush() {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  await sub?.unsubscribe();
}
