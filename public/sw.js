/*
 * Keeps the app usable without a connection. All records live in IndexedDB and
 * every page renders on the client, so the only things worth caching are the
 * page HTML and its static files. A dynamic page is cached once with a
 * placeholder id, and the real id is filled in when it is served offline.
 */
const CACHE = "reshi-v1";
const ID = "__id__";
const SHELLS = [
  "/",
  `/trips/${ID}`,
  `/trips/${ID}/scan`,
  `/trips/${ID}/stats`,
  `/receipts/${ID}`,
  `/receipts/${ID}/edit`,
];
const PUBLIC_FILES = ["/manifest.webmanifest", "/apple-touch-icon.png", "/icon-192.png", "/icon-512.png"];
const STATIC_PREFIX = "/_next/static/";
const STATIC_FILE_RE = /\/_next\/static\/[\w./~%-]+\.\w+/g;
// The id ends up inside HTML, so anything but the ids this app creates is refused.
const DYNAMIC_PATH_RE = /^\/(trips|receipts)\/([0-9a-zA-Z-]+)(\/[a-z]+)?$/;

/** Download every page shell and the files it needs, then drop files of older builds. */
async function precache() {
  const cache = await caches.open(CACHE);
  const shells = await Promise.all(
    SHELLS.map(async (path) => {
      const response = await fetch(path, { cache: "no-store" });
      if (!response.ok) throw new Error(`${path}: ${response.status}`);
      return { path, response, html: await response.clone().text() };
    }),
  );
  const staticFiles = new Set(shells.flatMap(({ html }) => html.match(STATIC_FILE_RE) ?? []));

  // Files first: a cached page must never point at a file that is missing.
  await cache.addAll(PUBLIC_FILES);
  await Promise.all(
    [...staticFiles].map(async (path) => {
      if (!(await cache.match(path, { ignoreVary: true }))) await cache.add(path);
    }),
  );
  await Promise.all(shells.map(({ path, response }) => cache.put(path, response)));

  for (const request of await cache.keys()) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith(STATIC_PREFIX) && !staticFiles.has(pathname)) await cache.delete(request);
  }
}

async function cachedPage(pathname) {
  const cache = await caches.open(CACHE);
  const exact = await cache.match(pathname, { ignoreVary: true });
  if (exact) return exact;

  const match = DYNAMIC_PATH_RE.exec(pathname);
  if (!match) return undefined;
  const [, section, id, subPage = ""] = match;
  const shell = await cache.match(`/${section}/${ID}${subPage}`, { ignoreVary: true });
  if (!shell) return undefined;
  return new Response((await shell.text()).replaceAll(ID, id), {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

async function servePage(request, pathname) {
  try {
    return await fetch(request);
  } catch (cause) {
    const page = await cachedPage(pathname);
    if (page) return page;
    throw cause;
  }
}

async function serveFile(request, pathname) {
  const cache = await caches.open(CACHE);
  return (await cache.match(pathname, { ignoreVary: true })) ?? fetch(request);
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

// Sent on every app start. It fails while offline, and then the cached copy simply stays.
self.addEventListener("message", (event) => {
  if (event.data === "refresh") event.waitUntil(precache().catch(() => undefined));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== "GET" || origin !== self.location.origin) return;
  if (request.mode === "navigate") event.respondWith(servePage(request, pathname));
  else if (pathname.startsWith(STATIC_PREFIX) || PUBLIC_FILES.includes(pathname)) {
    event.respondWith(serveFile(request, pathname));
  }
  // API calls and router data go to the network. When router data fails, Next.js falls back to a page load.
});
