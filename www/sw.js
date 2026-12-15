// Service worker : garde les fichiers de l'appli sur le téléphone pour qu'elle s'ouvre même sans réseau
// (le mode Bluetooth marche alors sans Internet). Les mesures, elles, ne sont jamais mises en cache ici.
const VERSION = "meteo-sin-v1";   // changer ce numéro à chaque mise à jour de l'appli
const FICHIERS = [
  "./", "index.html", "app.css", "app.js", "source.js", "graphiques.js", "manifest.webmanifest",
  "icones/icone-192.png", "icones/icone-512.png", "icones/apple-touch-icon.png",
];

self.addEventListener("install", evenement => {
  evenement.waitUntil(caches.open(VERSION).then(cache => cache.addAll(FICHIERS)));
  self.skipWaiting();
});

self.addEventListener("activate", evenement => {
  evenement.waitUntil(caches.keys().then(noms =>
    Promise.all(noms.filter(nom => nom !== VERSION).map(nom => caches.delete(nom)))));
  self.clients.claim();
});

// Fichiers de l'appli : réseau d'abord (pour avoir la dernière version), sinon la copie gardée.
self.addEventListener("fetch", evenement => {
  const adresse = new URL(evenement.request.url);
  if (evenement.request.method !== "GET" || adresse.origin !== location.origin) return;   // mesures : pas de cache
  evenement.respondWith(
    fetch(evenement.request)
      .then(reponse => {
        const copie = reponse.clone();
        caches.open(VERSION).then(cache => cache.put(evenement.request, copie));
        return reponse;
      })
      .catch(() => caches.match(evenement.request, { ignoreSearch: true }))
  );
});
