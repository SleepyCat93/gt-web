import { useSyncExternalStore } from "react";
import { Capacitor } from "@capacitor/core";

/**
 * The web version can be installed on a phone or a computer (a PWA). Inside
 * the Android app none of this applies: the app is already installed.
 */

const DISMISSED = "gt.installHintDismissed";

type NavigatorWithStandalone = Navigator & { standalone?: boolean };

/** Running from the Home Screen or as an installed desktop app. */
export function isStandalone(): boolean {
  if ((navigator as NavigatorWithStandalone).standalone === true) return true;
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches
  );
}

/** An iPhone or iPad (iPadOS reports itself as a Mac with a touch screen). */
export function isIos(
  ua = navigator.userAgent,
  touchPoints = navigator.maxTouchPoints ?? 0,
): boolean {
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  return /Macintosh/.test(ua) && touchPoints > 1;
}

/** An iPhone/iPad in the browser, CatTrainer not yet on its Home Screen. */
export function canInstallOnIos(): boolean {
  return !Capacitor.isNativePlatform() && !isStandalone() && isIos();
}

/**
 * Which browser on an iPhone/iPad. Only Safari can put a web app on the Home
 * Screen with every step we draw; other browsers (Chrome, Firefox, Edge…) and
 * the browsers inside other apps (Instagram, Facebook…) are told to open
 * CatTrainer in Safari.
 */
export type IosBrowser = "safari" | "other" | "in-app";
export function iosBrowser(ua = navigator.userAgent): IosBrowser {
  if (
    /FBAN|FBAV|FB_IAB|Instagram|Line\/|Twitter|TikTok|musical_ly|Snapchat|LinkedInApp|Pinterest|GSA\//.test(
      ua,
    )
  )
    return "in-app";
  if (/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|YaBrowser|DuckDuckGo|Brave/.test(ua))
    return "other";
  return "safari";
}

/**
 * Safari's own version (Version/26.1 → 26). Safari 26 keeps saying
 * «iPhone OS 18_6» in the user agent, so the OS number cannot be trusted.
 */
export function safariVersion(ua = navigator.userAgent): number {
  const m = /Version\/(\d+)/.exec(ua);
  return m ? Number(m[1]) : 0;
}

/**
 * iOS 26 moved Safari's Share button into the «···» menu (the default
 * compact layout). Older Safari shows it in the toolbar.
 */
export function shareBehindMore(ua = navigator.userAgent): boolean {
  return safariVersion(ua) >= 26;
}

/** An iPad: Safari's toolbar is at the top, so the arrow points up. */
export function isIpad(
  ua = navigator.userAgent,
  touchPoints = navigator.maxTouchPoints ?? 0,
): boolean {
  return /iPad/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);
}

/** An Android phone or tablet in the browser (not the CatTrainer app). */
export function isAndroidBrowser(ua = navigator.userAgent): boolean {
  return !Capacitor.isNativePlatform() && /Android/.test(ua);
}

function dismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED) === "1";
  } catch {
    return false;
  }
}

/** Show «Add to Home Screen» help: iPhone/iPad in the browser, not yet installed, not dismissed. */
export function shouldShowInstallHint(): boolean {
  return canInstallOnIos() && !dismissed();
}

/** Show the «Instalar» sheet: an Android browser that offers the real install, not dismissed. */
export function shouldOfferAndroidInstall(): boolean {
  return (
    isAndroidBrowser() && installAvailable() && !isStandalone() && !dismissed()
  );
}

export function dismissInstallHint() {
  try {
    localStorage.setItem(DISMISSED, "1");
  } catch {
    // Storage blocked: the hint may show again, nothing breaks.
  }
}

/**
 * Chrome, Edge and Samsung Internet (Android and computers) fire
 * «beforeinstallprompt» when the web can be installed. We keep that event so a
 * button can open the browser's own «Instalar» window with one tap. Safari
 * (iPhone, iPad, Mac) never fires it: Apple does not let a web install itself.
 */
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

let deferredPrompt: BeforeInstallPromptEvent | null = null;
const installListeners = new Set<() => void>();
function notifyInstall() {
  installListeners.forEach((l) => l());
}

/** Start listening as early as possible: the browser may fire before the first screen. */
export function listenInstallPrompt() {
  if (Capacitor.isNativePlatform()) return;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    notifyInstall();
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    dismissInstallHint();
    notifyInstall();
  });
}

export function installAvailable(): boolean {
  return deferredPrompt !== null;
}

/** Opens the browser's install window. The event works only once, so it is dropped after. */
export async function promptInstall(): Promise<
  "accepted" | "dismissed" | "unavailable"
> {
  const e = deferredPrompt;
  if (!e) return "unavailable";
  deferredPrompt = null;
  notifyInstall();
  try {
    await e.prompt();
    const { outcome } = await e.userChoice;
    if (outcome === "accepted") dismissInstallHint();
    return outcome;
  } catch {
    // The browser refused the prompt: the sheet stays as it is.
    return "unavailable";
  }
}

/** True while the browser offers a real install (re-renders when that changes). */
export function useInstallAvailable(): boolean {
  return useSyncExternalStore(
    (cb) => {
      installListeners.add(cb);
      return () => installListeners.delete(cb);
    },
    installAvailable,
    () => false,
  );
}

/** Tests only: forget a kept install event. */
export function resetInstallPrompt() {
  deferredPrompt = null;
}

/**
 * The service worker keeps the app's own files (never API answers) so the
 * installed app opens fast and shows its offline screen without a network.
 * Only in production builds of the web, never inside the Android app.
 */
export function registerServiceWorker(isProd = import.meta.env.PROD) {
  if (
    !isProd ||
    Capacitor.isNativePlatform() ||
    !("serviceWorker" in navigator)
  )
    return;
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .catch(() => undefined);
  });
}
