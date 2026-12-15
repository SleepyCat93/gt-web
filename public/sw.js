/*
 * CatTrainer service worker (web version only, not the Android app).
 *
 * It keeps ONLY the app's own files: the page, the hashed /assets/ bundles,
 * icons and the manifest. It never stores answers from the API, the login or
 * /media/: personal and health data stay off the device's cache.
 *
 *  - Page loads, the manifest and the icons: network first; without a
 *    network, the cached copy (the app then shows its own «Sin conexión»
 *    screen). The cache is named after the build's entry bundle, so a new
 *    deploy rotates it; the previous build's cache stays for the tabs still
 *    open on it, and older ones are deleted.
 *  - /assets/ and /sounds/: cache first (their names carry the build's
 *    hash, so their content never changes under the same address).
 *  - Everything else: straight to the network, untouched.
 *
 * It also shows the medication reminders and the end of the rest between sets
 * that wger sends by Web Push. Their text is generic on purpose: the medicine
 * is only visible inside the app.
 */
// Reassigned when a new build's entry bundle shows up (see rotateToBuild).
let CACHE = "cattrainer-shell-v2";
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
      .then((c) =>
        // Each file on its own: one missing (a renamed icon, a blip) must
        // not cancel the whole install, which addAll would do.
        Promise.all(SHELL.map((u) => c.add(u).catch(() => undefined))),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  // The build caches are not touched here: this script does not know which
  // build is live (CACHE is only set once a page loads), and wiping all but
  // its own would empty the cache that open tabs of the live build use.
  // rotateToBuild keeps their number bounded.
  event.waitUntil(self.clients.claim());
});

/*
 * The cache is named after the entry bundle the page loads: a new deploy
 * (new file hashes) rotates it. Tabs still open on the previous build keep
 * loading their files from its cache, so that one stays; the older ones —
 * which no open page can need any more — are deleted, so caches do not pile
 * up from deploy to deploy. caches.keys() lists them in creation order: the
 * newest one other than the new build's is the previous build's.
 */
async function rotateToBuild(html) {
  const entry = html.match(/\/assets\/[A-Za-z0-9_-]+\.js/);
  if (!entry) return;
  const name = `cattrainer-shell-${entry[0].slice("/assets/".length)}`;
  if (name === CACHE) return;
  CACHE = name;
  const others = (await caches.keys()).filter((k) => k !== name);
  const previous = others[others.length - 1];
  await Promise.all(others.filter((k) => k !== previous).map((k) => caches.delete(k)));
}

/*
 * Only paths of this app: «//otro.org» or «/\otro.org» in a push would
 * send the notification's tap to another site (a protocol-relative URL).
 */
function appUrl(u) {
  try {
    const parsed = new URL(u, self.location.origin);
    return parsed.origin === self.location.origin ? parsed.pathname + parsed.search + parsed.hash : "/";
  } catch {
    return "/";
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (NEVER.some((p) => url.pathname.startsWith(p))) return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then(async (res) => {
          if (res.ok) {
            const html = await res.clone().text();
            await rotateToBuild(html);
            const c = await caches.open(CACHE);
            await c.put("/", new Response(html, { headers: { "Content-Type": "text/html;charset=utf-8" } }));
          }
          return res;
        })
        .catch(() => caches.match("/").then((r) => r || Response.error())),
    );
    return;
  }

  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/sounds/")) {
    // Cache first: their names carry the build's hash, so their content
    // never changes under the same address.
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
    return;
  }

  if (SHELL.includes(url.pathname)) {
    // Network first: the manifest and the icons change between versions,
    // and a stale copy would keep offering the old app.
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || Response.error())),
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
  const url = typeof data.url === "string" ? appUrl(data.url) : "/";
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
