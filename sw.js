// Keeps the app itself on the phone. Pictures are kept by js/pictures.js.

const SHELL = "ghar-shell-3";
const PICTURES = "ghar-pictures-2"; // as in js/pictures.js
const FILES = [
  "./",
  "style.css",
  "manifest.webmanifest",
  ...["boot", "construction", "decode", "lap", "light", "live", "main", "mixer", "painter", "panel", "pictures", "sky", "slide", "turn", "walk"].map((file) => `js/${file}.js`),
  "fonts/ghar.woff2",
  "fonts/gotu.woff2",
  "fonts/mukta.woff2",
  "icons/icon-180.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "pictures/facts.json",
  "pictures/blueprint.svg",
  ...["00", "door", "terrace", "above", "original", "terracotta", "forest", "charcoal", "rose", "taupe", "chocolate", "slate", "olive"].map((view) => `pictures/cards/${view}.webp`),
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(FILES)));
});

self.addEventListener("activate", (event) => {
  const old = (names) => names.filter((name) => name.startsWith("ghar-") && name !== SHELL && name !== PICTURES);
  event.waitUntil(caches.keys().then((names) => Promise.all(old(names).map((name) => caches.delete(name)))));
});

// Fresh when there is a connection, so that a new version shows at once; saved when there is none.
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  const path = url.pathname.slice(new URL(self.registration.scope).pathname.length);
  if (!FILES.includes(path || "./")) return;
  event.respondWith(fetch(event.request).catch(() => caches.match(event.request, { ignoreSearch: true })));
});
