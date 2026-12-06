/*
 * CatTrainer service worker (web version only, not the Android app).
 *
 * It keeps ONLY the app's own files: the page, the hashed /assets/ bundles,
 * icons and the manifest. It never stores answers from the API, the login or
 * /media/: personal and health data stay off the device's cache.
 *
 *  - Page loads: network first; without a network, the cached page (the app
 *    then shows its own «Sin conexión» screen).
 *  - /assets/ and /sounds/: cache first (asset names change with every build).
 *  - Everything else: straight to the network, untouched.
 *
 * It also shows the medication reminders and the end of the rest between sets
 * that wger sends by Web Push. Their text is generic on purpose: the medicine
 * is only visible inside the app.
 */
const CACHE = "cattrainer-shell-v1";
const SHELL = [
  "/",
  "/manifest.webmanifest",
  "/favicon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];
const NEVER = ["/api/", "/allauth/", "/media/"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (NEVER.some((p) => url.pathname.startsWith(p))) return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put("/", copy));
          }
          return res;
        })
        .catch(() => caches.match("/").then((r) => r || Response.error())),
    );
    return;
  }

  if (
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/sounds/") ||
    SHELL.includes(url.pathname)
  ) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" ? data.title : "CatTrainer";
  const body =
    typeof data.body === "string" ? data.body : "Tienes un aviso pendiente.";
  const url =
    typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/";
  if (data.kind === "rest") {
    event.waitUntil(showRestOver(title, body, url));
    return;
  }
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: "cattrainer-medicacion",
      renotify: true,
      data: { url },
    }),
  );
});

/*
 * End of the rest between sets. With the workout on screen the page itself
 * rings, so the notification is shown silently and closed at once (browsers
 * require every push to show one). Otherwise: a loud one that buzzes.
 */
async function showRestOver(title, body, url) {
  const windows = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  const onScreen = windows.some((c) => c.visibilityState === "visible");
  const tag = "cattrainer-descanso";
  await self.registration.showNotification(title, {
    body,
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    tag,
    renotify: !onScreen,
    silent: onScreen,
    vibrate: onScreen ? undefined : [500, 200, 500, 200, 500],
    requireInteraction: false,
    data: { url },
  });
  if (onScreen) {
    const shown = await self.registration.getNotifications({ tag });
    shown.forEach((n) => n.close());
  }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((list) => {
        for (const c of list) {
          if (new URL(c.url).origin === self.location.origin && "focus" in c) {
            return c
              .focus()
              .then((w) => (w && "navigate" in w ? w.navigate(url) : w));
          }
        }
        return self.clients.openWindow(url);
      }),
  );
});
