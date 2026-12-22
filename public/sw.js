/*
 * CatTrainer service worker (web version only, not the Android app).
 *
 * It keeps ONLY the app's own files: the page, the hashed /assets/ bundles,
 * icons and the manifest. It never stores answers from the API, the login or
 * /media/: personal and health data stay off the device's cache.
 *
 *  - Page loads, the manifest and the icons: network first; without a
 *    network, or when the page takes longer than PAGE_WAIT_MS (a weak
 *    signal), the cached copy. All the files a build is made of (the page
 *    lists them) are kept with its page, so every screen opens without a
 *    connection. The cache is named after the build's entry bundle, so a new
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
const PREFIX = "cattrainer-shell-";
// The cache a first install fills when there is no build cache yet.
const FIRST = `${PREFIX}v2`;
// The live build's cache, once a page load in this run of the worker has
// named it (see rotateToBuild). The browser stops and restarts workers often,
// and a new run starts without it: activeCache() then finds it.
let CACHE = null;
const SHELL = [
  "/",
  "/manifest.webmanifest",
  "/favicon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];
/** How long a page load may take when there is a kept page to show instead. */
const PAGE_WAIT_MS = 2000;
const NEVER = ["/api/", "/allauth/", "/media/"];

/** The build caches, oldest first: CacheStorage keeps them in creation order. */
async function buildCaches() {
  return (await caches.keys()).filter((k) => k.startsWith(PREFIX));
}

/*
 * The cache files go to now: the live build's. Before a page load has named
 * it in this run (a restarted worker, a new version just installed), it is the
 * newest build cache there is. Opening a default name instead would create a
 * cache newer than the live build's, which the next rotation would then keep
 * as «the previous build» while deleting the live one.
 */
async function activeCache() {
  if (CACHE) return CACHE;
  const all = await buildCaches();
  return all.length ? all[all.length - 1] : FIRST;
}

/** Keep a copy; a failure to keep it (storage full, blocked) is not an error. */
function keep(req, res) {
  return activeCache()
    .then((name) => caches.open(name))
    .then((c) => c.put(req, res))
    .catch(() => undefined);
}

/** The cache of the build a page belongs to: named after its entry bundle. */
function buildOf(html) {
  const entry = html.match(/\/assets\/[A-Za-z0-9_-]+\.js/);
  return entry ? `${PREFIX}${entry[0].slice("/assets/".length)}` : null;
}

/** Every file of a page's build, as the build wrote them in it (vite.config.ts). */
function filesOf(html) {
  const list = html.match(/<meta name="app-files" content="([^"]*)"/);
  return list ? list[1].split(" ").filter((f) => f.startsWith("/assets/")) : [];
}

/** Keep the files that are not kept yet, a few at a time. False if any is still missing. */
async function keepFiles(name, files) {
  const c = await caches.open(name);
  const left = [...files];
  let all = true;
  const worker = async () => {
    for (let f = left.shift(); f; f = left.shift()) {
      try {
        if (await caches.match(f, { cacheName: name, ignoreVary: true })) continue;
        // A file two builds share is copied: the older build's cache goes some day.
        const res = (await caches.match(f, { ignoreVary: true })) || (await fetch(f));
        if (!res.ok) throw new Error(`${res.status}`);
        await c.put(f, res);
      } catch {
        all = false;
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return all;
}

/*
 * The new version's files go into its own build's cache, named from the page
 * the server gives now. The newest cache there is still belongs to the
 * previous build: writing the new page there would overwrite the one its open
 * tabs fall back on without a network. Without a page to name the build, the
 * first install fills FIRST; later ones leave the caches to the next page load.
 */
async function installShell() {
  let name = null;
  let page = null;
  let files = [];
  try {
    const res = await fetch("/", { cache: "no-store" });
    if (res.ok) {
      const html = await res.text();
      name = buildOf(html);
      files = filesOf(html);
      page = new Response(html, { headers: { "Content-Type": "text/html;charset=utf-8" } });
    }
  } catch {
    // No network: nothing to name the build after.
  }
  if (!name) {
    if ((await buildCaches()).length) return;
    name = FIRST;
  }
  const c = await caches.open(name);
  // A new version cut off half way: its page is not kept, so the previous one,
  // which works whole, still is the one that opens without a connection.
  const before = await hasPage();
  if (!(await keepFiles(name, files)) && before) page = null;
  // Each file on its own: one missing (a renamed icon, a blip) must not
  // cancel the whole install, which addAll would do.
  await Promise.all(
    SHELL.filter((u) => u !== "/" || page || !before).map((u) =>
      (u === "/" && page ? c.put("/", page) : c.add(u)).catch(() => undefined),
    ),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    installShell()
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  // The build caches are not touched here: open tabs of the live build load
  // their files from its cache. rotateToBuild keeps their number bounded.
  event.waitUntil(self.clients.claim());
});

/*
 * The cache is named after the entry bundle the page loads: a new deploy
 * (new file hashes) rotates it. Tabs still open on the previous build keep
 * loading their files from its cache, so that one stays; the older ones —
 * which no open page can need any more — are deleted, so caches do not pile
 * up from deploy to deploy. The newest build cache other than the new one is
 * the previous build's (see activeCache and installShell: only the live
 * build's cache is ever created after it).
 */
async function rotateToBuild(html) {
  const name = buildOf(html);
  if (!name || name === CACHE) return;
  CACHE = name;
  const others = (await buildCaches()).filter((k) => k !== name);
  const previous = others[others.length - 1];
  await Promise.all(others.filter((k) => k !== previous).map((k) => caches.delete(k)));
}

/*
 * The page without a network: the live build's copy. caches.match alone
 * would answer from the oldest cache that has one, an older build's page.
 * Only if the live build's cache has no page (its copy could not be kept)
 * does the newest other build that has one answer: its files sit in its own
 * cache, so it still works, which the browser's error page would not.
 */
async function keptPage() {
  const live = await activeCache();
  const newestFirst = [live, ...(await buildCaches()).filter((k) => k !== live).reverse()];
  for (const cacheName of newestFirst) {
    const page = await caches.match("/", { cacheName });
    if (page) return page;
  }
  return null;
}
const hasPage = async () => !!(await keptPage());

/*
 * The page: the network's if it comes in time, else the kept one. The late
 * answer is still kept, for the next time.
 */
async function openPage(fromNetwork) {
  let timer;
  const inTime = await Promise.race([
    fromNetwork.catch(() => null),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), PAGE_WAIT_MS);
    }),
  ]);
  clearTimeout(timer);
  if (inTime && inTime.status < 500) return inTime;
  return (await keptPage()) || inTime || fromNetwork.catch(() => Response.error());
}

/*
 * Keep the page a load brought and rotate to its build. It runs after the
 * page has been handed over: a slow or full storage must not delay it.
 */
async function keepPage(res) {
  try {
    const html = await res.text();
    const name = buildOf(html);
    const files = filesOf(html);
    if (name && files.length) {
      const known = !!(await caches.match("/", { cacheName: name }));
      const all = await keepFiles(name, files);
      // A new version cut off half way: the one that works whole stays as
      // the page to open without a connection.
      if (!all && !known && (await hasPage())) return;
    }
    await rotateToBuild(html);
    await keep("/", new Response(html, { headers: { "Content-Type": "text/html;charset=utf-8" } }));
  } catch {
    // The copy stays as it was.
  }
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
    // Copied before the page is handed over, which uses its body up.
    let copy = null;
    const fromNetwork = fetch(req).then((res) => {
      if (res.ok) copy = res.clone();
      return res;
    });
    // The page goes out at once; keeping its copy carries on behind it.
    event.waitUntil(
      fromNetwork.then(
        () => (copy ? keepPage(copy) : undefined),
        () => undefined,
      ),
    );
    event.respondWith(openPage(fromNetwork));
    return;
  }

  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/sounds/")) {
    // Cache first: their names carry the build's hash, so their content
    // never changes under the same address.
    event.respondWith(
      // ignoreVary: kept by this worker, asked for by the page as a module; the
      // different Origin header must not make it look like another file.
      caches.match(req, { ignoreVary: true }).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) void keep(req, res.clone());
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
          if (res.ok) void keep(req, res.clone());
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
