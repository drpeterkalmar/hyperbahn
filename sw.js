// Service-Worker: offline spielbar, Cache-Busting über Inhalts-Hash (tools/update_sw.py)
const VERSION = '164d3290e0';
const CACHE = 'hyperbahn-' + VERSION;
// Datei → Prüfsumme (SHA-256, 16 Zeichen). 0.1.21: Datei für Datei statt addAll in einem Stück (wie Bandenkick 0.18): Unverändertes kommt
// aus der alten Version, schon Geladenes bleibt, wenn die App mittendrin zugeht – ein Update lädt nur, was sich geändert hat.
const HASH = {
  'assets/gleiter/hammer.glb': 'b3c3fd2233d2c5da',
  'assets/gleiter/klinge.glb': 'a246419fa5c72bca',
  'assets/gleiter/pfeil.glb': '96904a9f600474e3',
  'assets/gleiter/stachel.glb': '1254ce41214666b5',
  'assets/musik/cyber_runner.m4a': '2b9a1bc2ad28f15c',
  'css/style.css': '02b39c7e4180df92',
  'icons/apple-touch-icon.png': 'c5f7f29a5dba75d5',
  'icons/icon-192.png': 'fadbf0eac838f2c4',
  'icons/icon-512.png': '8be76b4554ce3c0a',
  'icons/icon-maskable-512.png': '0acce8c2366c8a04',
  'index.html': '76855bbaf3e60c70',
  'lib/addons/loaders/GLTFLoader.js': 'd6a2ddf42b914b8a',
  'lib/addons/utils/BufferGeometryUtils.js': 'aba9507c8d98a4e1',
  'lib/addons/utils/SkeletonUtils.js': '6c660e1682721267',
  'lib/three.core.min.js': 'c001a388abbe6958',
  'lib/three.module.min.js': 'f6079427efb0eef1',
  'manifest.webmanifest': 'ae967306988cb286',
  'src/ai/gummiband.js': '6962364a5471e646',
  'src/ai/pilot.js': '5729dc80cdb226d6',
  'src/ai/plan_worker.js': '52f93534ccab19df',
  'src/audio/ton.js': '74a382a3b76be7ef',
  'src/build.js': 'e497a2fefc8efbcd',
  'src/config.js': 'cac7db56a789216b',
  'src/core/util.js': 'afc9b707ee01deb6',
  'src/core/vec.js': '87af686d591b61fd',
  'src/core/zeit.js': '4ba463a9c9193a35',
  'src/game/bestzeiten.js': 'b552e6729b747080',
  'src/game/eingabe.js': '778e6d2dbe133b92',
  'src/game/fahrhilfe.js': 'f404d08d8ea695cf',
  'src/game/gvignette.js': '40675d2d4c5c4692',
  'src/game/items.js': 'a3ab2e1412387727',
  'src/game/momente.js': '054a6a0b8df842a0',
  'src/game/rennen.js': 'a81bf226d1cc9077',
  'src/game/waffen.js': '2bd88d789d100988',
  'src/gfx/bahn_geo.js': '5d9177fe530713da',
  'src/gfx/bahnmesh.js': 'b054501215f78937',
  'src/gfx/drohne.js': '1273582338ef6954',
  'src/gfx/funken.js': 'fc2483e6a70118d6',
  'src/gfx/gleitermesh.js': '40d7ab51dd3c4087',
  'src/gfx/gpuzeit.js': 'b9da36e3dbab80ff',
  'src/gfx/himmel.js': '229c2e5fbda2080b',
  'src/gfx/kamera.js': '9250e0e556707e63',
  'src/gfx/kern/taau.js': '02b3ba5ccd444d7d',
  'src/gfx/kern/taau_mathe.js': '3a977f59f7ec08a2',
  'src/gfx/kinolook.js': '8a78cd0017d6fd2f',
  'src/gfx/kulisse_gebirge.js': 'd185939bbe8bd0d5',
  'src/gfx/kulisse_kern.js': '4c7d2827fb39aabf',
  'src/gfx/kulisse_megastadt.js': '0c2839ce8fc3abcc',
  'src/gfx/kulisse_orbit.js': '9db1f2f008d87128',
  'src/gfx/kulisse_riff.js': '2a16212b412ab384',
  'src/gfx/kulisse_wueste.js': 'db73b4d08fa112f0',
  'src/gfx/minikarte.js': '2388c36b4d37d83b',
  'src/gfx/regen.js': '896ab7c644a4d480',
  'src/gfx/sog.js': '2a11359526d06645',
  'src/gfx/stadt.js': '5e0d27bcd1d00512',
  'src/gfx/stadt_plan.js': 'ddffa9d053ef4082',
  'src/gfx/waffenbild.js': 'f7f21860a5cb81b7',
  'src/main.js': '9692b1614501301c',
  'src/physics/fahrgefuehl.js': '048208fa22fe1a72',
  'src/physics/gleiter.js': 'af32ffa1905bac35',
  'src/track/alle.js': '40888cb4bd47ce60',
  'src/track/bahn.js': '6702f4bbf7d69b6c',
  'src/track/runden.js': '3fd59d6c34577da0',
  'src/track/strecke1.js': '6b571485804150f7',
  'src/track/strecke_gebirge.js': 'cfc5ca0c73c17cca',
  'src/track/strecke_orbit.js': '21f382c5d270ed8b',
  'src/track/strecke_riff.js': '6b60bde6ba62ce68',
  'src/track/strecke_wueste.js': '260b63986bebffa4',
  'src/track/strecken.js': '1b7ac0696d9e5c75',
  'src/ui/hud.js': '457293edde04f6a1',
  'src/ui/vorschau.js': 'cebeed362a3b7f28',
  'src/version.js': '38f5319150058a0f'
};
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
// 0.1.21, wie Stuntbahn 2.4.1 (Peter 26.12., iPhone: „FetchEvent.respondWith received an error: TypeError: Load failed“): ein Netzaussetzer bricht nicht mehr ab.
// Netzfehler → bis zu drei weitere Versuche (0,4 / 1,2 / 2,5 s); eine Antwort mit Fehlercode (404) wird durchgereicht wie bisher.
async function ausNetz(req) {
  let fehler;
  for (const ms of [0, 400, 1200, 2500]) {
    if (ms) await warte(ms);
    try { return await fetch(ms ? new Request(req.url, { cache: 'no-cache' }) : req); } catch (e) { fehler = e; }
    if (req.signal && req.signal.aborted) break;   // Seite ist schon weg
  }
  throw fehler;
}
const summe = async (r) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await r.clone().arrayBuffer()))].slice(0, 8).map((x) => x.toString(16).padStart(2, '0')).join('');
async function hole(neu, alte, u) {
  for (const c of [neu, ...alte]) {
    const r = await c.match(u);
    if (r && await summe(r) === HASH[u]) { if (c !== neu) await neu.put(u, r); return; }
  }
  // 'no-cache' fragt mit ETag nach (304 ohne Inhalt, wenn die Datei schon im HTTP-Cache liegt)
  const voll = (x) => new URL(x, self.registration.scope).href;
  let r = await ausNetz(new Request(voll(u), { cache: 'no-cache' }));
  if (r.ok && await summe(r) !== HASH[u]) r = await ausNetz(new Request(voll(u) + '?h=' + HASH[u], { cache: 'reload' }));   // Zwischenspeicher bei GitHub noch alt
  if (!r.ok) throw new Error(u + ' ' + r.status);
  await neu.put(u, r);
}
const eigene = async () => (await caches.keys()).filter((k) => k.startsWith('hyperbahn-') && k !== CACHE);
async function laden(nurFehlende) {
  const neu = await caches.open(CACHE), da = nurFehlende ? new Set((await neu.keys()).map((q) => q.url)) : null;
  const alte = await Promise.all((await eigene()).map((k) => caches.open(k)));
  const rest = Object.keys(HASH).filter((u) => !da || !da.has(new URL(u, self.registration.scope).href));
  await Promise.all(Array.from({ length: 6 }, async () => { while (rest.length) await hole(neu, alte, rest.shift()); }));
}
self.addEventListener('install', (e) => { e.waitUntil(laden().then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(eigene().then((ks) => Promise.all(ks.map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Die Seite meldet sich, sobald das Menü steht: fehlt im Speicher etwas, wird es jetzt in Ruhe nachgeladen
self.addEventListener('message', (e) => { if (e.data === 'pruefen') e.waitUntil(laden(true).catch(() => {})); });
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(caches.match('index.html', { cacheName: CACHE }).then((r) => r || fetch(req)));
    return;
  }
  e.respondWith(caches.match(req, { cacheName: CACHE, ignoreSearch: true }).then((r) => r || ausNetz(req).then((res) => {
    if (res.ok && res.status === 200) { const cp = res.clone(); caches.open(CACHE).then((c) => c.put(req, cp)).catch(() => {}); }
    return res;
  })));
});
