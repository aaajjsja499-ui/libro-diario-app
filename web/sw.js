const CACHE = "libro-diario-app-v0-50";
const ARCHIVOS = ["./", "index.html", "app.js", "documentos.js", "vendor/jspdf-2.5.2.min.js", "config.js", "estilos.css", "manifest.webmanifest", "icono.svg", "xlsx.js"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS))));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== self.location.origin) return;
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});
