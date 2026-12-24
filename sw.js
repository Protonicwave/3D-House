// Keeps the app itself on the phone. Pictures are kept by js/pictures.js.

const SHELL = "ghar-shell-1";
const FILES = [
  "./",
  "style.css",
  "manifest.webmanifest",
  ...["boot", "decode", "lap", "light", "live", "main", "painter", "pictures", "turn", "walk"].map((file) => `js/${file}.js`),
  "fonts/gotu.woff2",
  "fonts/mukta.woff2",
  "icons/icon-180.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "pictures/facts.json",
  "pictures/poster.webp",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(FILES)));
});

self.addEventListener("activate", (event) => {
  const old = (names) => names.filter((name) => name.startsWith("ghar-shell-") && name !== SHELL);
  event.waitUntil(caches.keys().then((names) => Promise.all(old(names).map((name) => caches.delete(name)))));
});

// Fresh when there is a connection, so that a new version shows at once; saved when there is none.
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  const path = url.pathname.slice(new URL(self.registration.scope).pathname.length);
  if (!FILES.includes(path || "./")) return;
  event.respondWith(fetch(event.request).catch(() => caches.match(event.request, { ignoreSearch: true })));
});
