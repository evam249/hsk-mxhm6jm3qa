// Service worker mínimo (9-nov-2026): guarda la app para que se abra sin conexión.
// Desde el 17-dic-2026, cada versión se descarga entera al instalarse y su caché no se vuelve a escribir. Antes se
// renovaba fichero a fichero al abrir la app, y un corte de red o una publicación a medias podían juntar el
// index.html de una versión con el js/ de otra y dejar la app sin arrancar.
// Por eso hay que cambiar VERSION en cada publicación: si no, la versión nueva no llega nunca a quien ya tiene la app.
// herramientas/preparar_publicacion.sh lo comprueba, y pruebas/sw.sh prueba este fichero.
var VERSION = 'hsk-2026-12-17-1';
var ARCHIVOS = ['./', './index.html', './manifest.webmanifest', './lib/ts-fsrs-6.0.1.umd.js', './js/repaso.js', './js/progreso.js', './js/tonos.js', './js/datos-frases.js',
  './img/cabecera-paisaje.svg', './img/logo-montanas.svg', './img/nube.svg', './img/tarjeta-paisaje.svg',
  './img/icono-192.png', './img/icono-512.png', './img/apple-touch-icon.png'];

self.addEventListener('install', function (e) {
  // cache:'reload' → del servidor, no de la caché del navegador: GitHub Pages manda max-age=600 y, si la app se había
  // abierto hacía menos de 10 minutos, se guardaban los ficheros viejos con el nombre de la versión nueva.
  // addAll es todo o nada: si falla un fichero, sigue la versión anterior y se reintenta en otra apertura.
  e.waitUntil(caches.open(VERSION).then(function (c) {
    return c.addAll(ARCHIVOS.map(function (u) { return new Request(u, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    // Solo las cachés de esta app (prefijo hsk-): en GitHub Pages el dominio lo comparten otras apps
    return Promise.all(ks.filter(function (k) { return k.indexOf('hsk-') === 0 && k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
// Lo guardado y, si no está, la red. Aquí no se guarda nada.
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(function (c) {
    return c.match(e.request, { ignoreSearch: true });
  }).then(function (guardado) { return guardado || fetch(e.request); }));
});
// La app pregunta qué versión la está sirviendo (Ajustes); así el número está solo aquí.
self.addEventListener('message', function (e) {
  if (e.data === 'version' && e.ports && e.ports[0]) e.ports[0].postMessage(VERSION);
});
