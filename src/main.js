// Hyperbahn – Einstieg im Browser. Verdrahtet die reinen Module (Strecke, Physik, KI, Rennen, Zeit-Logik, Fahrhilfe) mit
// three.js-Grafik (Bahn, Gleiter, Stadt, Regen, Himmel, Kino-Look), HUD, Eingabe und Ton.
// Ablauf je Bild: Präsentations-Uhr (Echtzeit) → Sim-Uhr liefert n feste Physik-Schritte (Zeitlupe nur offline) →
// Ereignisse der Gleiter → Effekte (Blitze über die Blitz-Bremse) → Kamera → Kino-Look → HUD.
// VORBAU (ohne Browser geschrieben): Abnahme, Feinabstimmung am Bild und Mess-Gate macht der Heavy-Job.
// Mess-/Abnahme-Regler: ?autostart=1 (Menü überspringen), ?at=<Abschnittsname oder s in m> (Feld dort aufstellen, fliegender
// Start), ?autopilot=1 (Spieler fährt per KI – Screenshots/Mess-Gate), ?nosw (ohne Service-Worker), ?look=, ?kl=.
import * as THREE from 'three';
import { leseRegler, SPIEL, ZEIT, BLITZE, KAMERA, ACTION, GLEITER, BOOST, VORLAGE, SOG } from './config.js';
import { CUP, CUP_PUNKTE, cupBereit, finde, sichtbar, rundenDer, zufallsStrecke, ladeStrecke, STANDARD_STRECKE } from './track/strecken.js';
import { bestzeitSchluessel, trageBestzeitEin, leseBestzeit } from './game/bestzeiten.js';
import { F_MAGNET } from './track/bahn.js';
import { bauePlaene, wegFuer, Pilot, PROFILE } from './ai/pilot.js';
import { vorschauDaten } from './ui/vorschau.js';
import { fmtTime } from './core/util.js';
import { Rennen, TEAMS } from './game/rennen.js';
import { Fahrhilfe } from './game/fahrhilfe.js';
import { Eingabe } from './game/eingabe.js';
import { MomentWaechter } from './game/momente.js';
import { Uhr, ActionRegie, BlitzBremse, bus } from './core/zeit.js';
import { baueBahnMesh } from './gfx/bahnmesh.js';
import { baueGleiter, BAUFORM_LISTE, ladeGleiterModelle, WARNLICHT } from './gfx/gleitermesh.js';
import { KameraRig, wendeAn, leseKamera } from './gfx/kamera.js';
import { KinoLook } from './gfx/kinolook.js';
import { baueHimmel, neonUmgebung } from './gfx/himmel.js';
import { Funken } from './gfx/funken.js';
import { Bergung, baueDrohne } from './gfx/drohne.js';
import { SogSchlieren } from './gfx/sog.js';
import { WaffenBild } from './gfx/waffenbild.js';
import { ITEM_KURZ } from './game/items.js';
import { Hud, ladeEinstellungen } from './ui/hud.js';
import { Minikarte } from './gfx/minikarte.js';
import { GpuZeit } from './gfx/gpuzeit.js';
import { leseGefuehl, GEFUEHL, KLASSEN_LISTE } from './physics/fahrgefuehl.js';
import { RESET_SPERRE } from './physics/gleiter.js';
import { VERSION } from './version.js';
import { gVignetteDeckkraft } from './game/gvignette.js';

const q = leseRegler(location.search);
leseGefuehl(location.search);
leseKamera(location.search);
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;   // filmisch (Kino-Look übernimmt es ins Render-Target)
renderer.toneMappingExposure = 1.1;
renderer.outputColorSpace = THREE.SRGBColorSpace;
// Zähler (Draw-Calls/Dreiecke) über alle Durchgänge eines Bildes (Szene + Kino-Look + Minikarte) – je Bild zurückgesetzt
renderer.info.autoReset = false;
const gpu = q.get('gpu') === '1' ? new GpuZeit(renderer.getContext()) : null;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x0a0614, 0.00075);    // P2: Farbe/Dichte je Strecke (THEMA der Kulisse)
const camera = new THREE.PerspectiveCamera(70, 1, 0.3, 9000);
const hemi = new THREE.HemisphereLight(0x3a2a6a, 0x05030a, 0.5);
scene.add(hemi);
const mond = new THREE.DirectionalLight(0x8fb4ff, 0.35);   // Mond (Megastadt) bzw. Sonne (Wüste) – je Strecke
mond.position.set(-0.4, 1, 0.3);
scene.add(mond);
const himmel = baueHimmel();
scene.add(himmel);

const lookStufe = q.has('look') ? +q.get('look') : 1;
const kino = new KinoLook(renderer, { level: lookStufe, grade: 'neonnoir', stages: q.get('kl') || '', streak: q.has('streak') ? +q.get('streak') : 1.2 });

// --- Strecke (P2: Register track/strecken.js, Daten + Kulisse werden erst bei Bedarf geladen) ---
// Wahl: ?strecke=<id|kurz|lang|zufall> hat Vorrang, sonst die gemerkte Menü-Wahl; ?cup=1 wählt den Cup
const einst0 = ladeEinstellungen();
const LETZTE = 'hyperbahn-letzte-strecke';
const letzte = () => { try { return localStorage.getItem(LETZTE) || ''; } catch { return ''; } };
function startWahl() {
  const v = q.get('strecke');
  if (v === 'zufall') return zufallsStrecke(letzte());
  if (v && finde(v)) return finde(v).id;
  return (finde(einst0.strecke) || finde(STANDARD_STRECKE)).id;
}
const rundenText = (n) => `${n} ${n === 1 ? 'Runde' : 'Runden'}`;
const rundenVon = (id) => (q.has('runden') ? SPIEL.runden : rundenDer(id));
let bahn = null, plaene = null, plan = null, bahnMesh = null, kulisse = null, thema = null, RUNDEN = 2, absprungS = [], sonneDir = null;
let ladeNr = 0, umgebung = null;
let szeneDa = () => {}, planFertig = null;
const szeneBereit = new Promise((ok) => { szeneDa = ok; });
const blitze = new BlitzBremse({ reduziert: BLITZE.reduziert });
const funken = new Funken(scene);
const bergung = new Bergung(scene);   // Bergungs-Drohne nach Abflügen (Vorlage)
const waffenBild = new WaffenBild(scene, funken);   // Items, Minen, Geschosse, Explosionen (Phase 2)
const schlieren = new SogSchlieren(scene);   // Windschatten-Schlieren (P3)
let ton = null;
import('./audio/ton.js').then((m) => { ton = new m.Ton(); }).catch((e) => console.warn('Ton', e));
// P3: Audio-Kontext schon im Menü anlegen (im Leerlauf nach dem Vorwärmen, bzw. beim ersten Antippen) – nicht erst im
// Start-Klick (kostete ≈ 75 ms bei CPU ×4 genau im Moment des Starts). Ohne Geste bleibt er „suspended“, der Start-Klick
// weckt ihn nur noch auf; still bis zum Rennen (ruhe()), die Musik startet wie bisher im Rennen
const tonFrueh = () => { if (ton && hud.einst.ton && !(rennen && laeuft)) ton.start().then(() => { if (!(rennen && laeuft)) ton.ruhe(); }).catch(() => {}); };
addEventListener('pointerdown', tonFrueh, { once: true, capture: true });
addEventListener('keydown', tonFrueh, { once: true, capture: true });

// Thema der Kulisse anwenden: Himmel, Nebel, Licht, Farbkorrektur, Dunst, Umgebungs-Spiegelung
function wendeThemaAn(t) {
  himmel.setzeThema(t.himmel);
  scene.fog.color.set(t.nebel.farbe); scene.fog.density = t.nebel.dichte;
  hemi.color.set(t.licht.hemi[0]); hemi.groundColor.set(t.licht.hemi[1]); hemi.intensity = t.licht.hemi[2];
  const r = t.licht.richtung;
  mond.color.set(r.farbe); mond.intensity = r.staerke; mond.position.set(...r.dir);
  kino.grade = t.grade || 'neonnoir';
  kino.hazeCol.set(t.dunst ? t.dunst.farbe : 0xa9bbd0);
  kino.aerial = { density: 0.0003, falloff: 0.012, base: 0, max: 0.34, ...((t.dunst && t.dunst.aerial) || {}) };
  sonneDir = t.sonneKino ? new THREE.Vector3(...t.sonneKino).normalize() : null;
  if (umgebung) umgebung.dispose();
  umgebung = neonUmgebung(renderer, t.umgebung || {});
  scene.environment = umgebung;
}

// P3 Etappe 2: KI-Pläne im Worker (src/ai/plan_worker.js) parallel zu Bahn-Mesh und Kulisse; ohne Worker (oder bei Fehler)
// wie bisher im Hauptfaden. ?planworker=0 = immer im Hauptfaden
let planWorker = null, planNr = 0;
const planWarte = new Map();
function planeBerechnen(id, b, stadt = null) {
  let stadtOk = null, stadtP = null;
  if (stadt) stadtP = new Promise((ok) => { stadtOk = ok; });
  if (q.get('planworker') !== '0' && typeof Worker !== 'undefined') {
    try {
      if (!planWorker) {
        planWorker = new Worker(new URL('./ai/plan_worker.js', import.meta.url), { type: 'module' });
        planWorker.onmessage = (ev) => {
          const w = planWarte.get(ev.data.nr); if (!w) return;
          if (ev.data.stadtPlan) { if (w.stadt) w.stadt(ev.data.stadtPlan); return; }   // Zwischenergebnis: Stadt-Plan
          planWarte.delete(ev.data.nr); w(ev.data);
        };
        planWorker.onerror = (ev) => { console.warn('Plan-Worker', ev.message); for (const w of planWarte.values()) w({ fehler: ev.message || 'Worker' }); planWarte.clear(); planWorker = null; };
      }
      const nr = ++planNr;
      const plaeneP = new Promise((ok) => { ok.stadt = stadtOk; planWarte.set(nr, ok); planWorker.postMessage({ nr, id, suche: location.search, stadt }); })
        .then((d) => (d.plaene && d.N === b.N && Math.abs(d.L - b.L) < 1e-6 ? d.plaene : (d.fehler && console.warn('Plan-Worker', d.fehler), bauePlaene(b))));
      // ohne Stadt-Plan (Fehler im Worker) baut die Kulisse ihn selbst
      if (stadtOk) plaeneP.then(() => stadtOk(null));
      return { plaeneP, stadtP };
    } catch (e) { console.warn('Plan-Worker', e); }
  }
  if (stadtOk) stadtOk(null);
  return { plaeneP: Promise.resolve(bauePlaene(b)), stadtP };
}

// Strecke wechseln: Daten + Kulisse laden, alte Teile entsorgen, Plan/Bahn/Kulisse/Minikarte neu (ohne Neuladen der Seite)
async function wechsleStrecke(id) {
  const e = finde(id) || finde(STANDARD_STRECKE);
  if (bahn && bahn.id === e.id) return plaene ? bahn : planFertig;   // P3: Pläne noch im Worker → darauf warten
  const nr = ++ladeNr;
  let geladen;
  try { geladen = await Promise.all([ladeStrecke(e.id), e.kulisse()]); } catch (f) {   // 0.1.21: Netz weg → Meldung und neuer Versuch (index.html) statt dunklem Bild
    if (nr === ladeNr && window.__startFehler) {
      try { const u = new URL(location.href); u.searchParams.set('strecke', e.id); history.replaceState(null, '', u.toString()); } catch { /* file:// */ }
      window.__startFehler(f, !!(cup && cup.k));
    }
    throw f;
  }
  const [b, km] = geladen;
  if (nr !== ladeNr) return null;   // inzwischen eine andere Strecke gewählt
  laeuft = false;
  for (const m of meshes) { scene.remove(m.gruppe); scene.remove(m.spur); }
  meshes = []; rennen = null;
  if (bahnMesh) { scene.remove(bahnMesh.gruppe); bahnMesh.dispose(); }
  if (kulisse) { scene.remove(kulisse.gruppe); kulisse.dispose(); }
  if (karte) karte.dispose();
  const { plaeneP: planJob, stadtP } = planeBerechnen(e.id, b, e.id.startsWith('megastadt') ? { seed: 11, dichte: 1 } : null);   // P3: parallel im Worker
  planFertig = planJob.then(() => (nr === ladeNr ? bahn : null));
  bahn = b; plaene = null; plan = null;
  thema = km.THEMA; wendeThemaAn(thema);
  bahnMesh = baueBahnMesh(bahn, { look: thema.look });
  scene.add(bahnMesh.gruppe);
  kulisse = km.baueKulisse(bahn, { scene, blitze, renderer, himmel, hemi, stadtPlan: stadtP });
  scene.add(kulisse.gruppe);
  karte = new Minikarte(renderer, bahn, { modus: q.get('karte') || hud.einst.karte || '3d', nord: q.has('kartenord') ? q.get('kartenord') === '1' : hud.einst.karteNord });
  karte.reduziert = blitze.reduziert;
  RUNDEN = rundenVon(e.id);
  // „Speed OK“: Absprünge mit Mindesttempo der Strecke
  absprungS = bahn.abschnitte.map((a, k) => (a.typ === 'sprung' ? { s: bahn.segStart[k], vmin: (bahn.sprungMindest || {})[a.name] || 75 } : null)).filter(Boolean);
  hud.setzeStrecke(streckeInfo(e.id));
  if (gewaermt) modelle.then(() => setTimeout(() => vorwaermen(), 300));   // P3: neue Strecke = neue Kulisse/Materialien vorwärmen
  // Teilen-Link: URL zeigt die Strecke (ohne die Seite neu zu laden)
  try { const u = new URL(location.href); u.searchParams.set('strecke', e.id); history.replaceState(null, '', u.toString()); } catch { /* file:// */ }
  szeneDa();   // Menü kann die Strecke schon zeigen, die KI-Pläne rechnet der Worker noch
  const p = await planJob;
  if (nr !== ladeNr) return null;
  plaene = p; plan = p.sicher;
  return bahn;
}
function streckeInfo(id) {
  const e = finde(id), mega = e.id.startsWith('megastadt');
  return { id: e.id, name: e.name, runden: rundenVon(e.id),
    fassungen: mega ? [['megastadt', `Kurz · ${rundenText(rundenVon('megastadt'))}`], ['megastadt-lang', `Lang · ${rundenText(rundenVon('megastadt-lang'))}`]] : null };
}

// --- Spielzustand ---
const eingabe = new Eingabe(window);
const rig = new KameraRig();
let rennen = null, hilfe = null, waechter = null, regie = null, uhr = null, meshes = [], spielerT = null;
let galerie = null, fliegend = false, karte = null, cup = null;
let laeuft = false, praes = 0, vibLetzt = -9, autopilot = null, scheinBis = 0;
// ?at=Großer Looping | ?at=1600 → Bogenlänge oder null
function startStelle() {
  if (!q.has('at')) return null;
  const v = q.get('at');
  if (/^-?\d+(\.\d+)?$/.test(v)) return ((+v % bahn.L) + bahn.L) % bahn.L;
  const k = bahn.abschnitte.findIndex((a) => a.name.toLowerCase() === v.toLowerCase());   // Abschnitt der geladenen Strecke
  return k >= 0 ? Math.max(0, bahn.segStart[k] - 120) : null;
}

// Gleiter-Modelle (GLB) laden; das Rennen startet erst danach (Rückfall-Keil, falls das Laden scheitert)
const modelle = ladeGleiterModelle().catch((e) => console.warn('Gleiter-Modelle', e));
const hud = new Hud(document.getElementById('ui'), {
  strecke: streckeInfo(startWahl()),
  cup: cupBereit(),
  airbrake: q.get('airbrake') === '1',
  strecken: sichtbar().map((e) => ({ id: e.id, name: e.name, charakter: e.charakter, text: e.text, farbe: e.farbe, runden: rundenVon(e.id) })),
  // im laufenden Cup startet „NEU STARTEN“ nur das aktuelle Rennen neu, sonst beginnt ein neuer Cup
  onStart: (e) => modelle.then(() => (hud.cupAn && !(cup && rennen) ? starteCup(e) : bereit().then(() => starte(e)))),
  onWeiter: () => { if (rennen && rennen.phase !== 'ziel') { laeuft = true; hud.zeigeMenue(false); if (ton && hud.einst.ton) ton.musik('assets/musik/cyber_runner.m4a'); } },
  onStrecke: (id) => waehleStrecke(id),
  onTeilen: (id) => teilen(id),
  onNaechstes: () => naechstesCupRennen(),
  onEinstellung: (key, v) => {
    if (key === 'blitzeReduziert') blitze.reduziert = v;
    if (key === 'horizont') KAMERA.horizontHalten = v;
    if (key === 'action' && regie) regie.stufe = v;
    if (key === 'ton' && ton) ton.stumm(!v);
    if (key === 'karte' && karte) { karte.modus = v; karteRechteck(); }
    if (key === 'karteNord' && karte) karte.nord = v;
    if (key === 'blitzeReduziert' && karte) karte.reduziert = v;
  },
});
// Menü: Strecke wählen (Karte, Zufällig, Cup, Fassung der Megastadt)
let ladend = null;
const bereit = () => ladend || Promise.resolve(bahn);
function waehleStrecke(id) {
  if (id === 'cup') { hud.setzeStrecke({ ...streckeInfo(CUP[0]), cupStart: finde(CUP[0]).name }, true); ladend = wechsleStrecke(CUP[0]); return ladend; }
  if (id === 'zufall') { id = zufallsStrecke(bahn ? bahn.id : letzte()); hud.menueMeldung(`🎲 ${finde(id).name}`); }
  hud.setzeStrecke(streckeInfo(id), false);
  ladend = wechsleStrecke(id);
  return ladend;
}
function teilen(id) {
  const u = new URL(location.href); u.search = `?strecke=${id}`;
  const url = u.toString(), titel = `Hyperbahn – ${finde(id).name}`;
  if (navigator.share) navigator.share({ title: titel, url }).catch(() => {});
  else if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => hud.menueMeldung('Link kopiert: ' + url, 3), () => hud.menueMeldung(url, 4));
  else hud.menueMeldung(url, 4);
}
// Cup (P2): alle 5 Strecken nacheinander, Punkte je Platz (CUP_PUNKTE)
async function starteCup(e) {
  cup = { reihe: CUP.slice(), k: 0, punkte: {} };
  await wechsleStrecke(cup.reihe[0]);
  starte(e);
}
async function naechstesCupRennen() {
  if (!cup) return;
  cup.k++;
  if (cup.k >= cup.reihe.length) { cup = null; hud.setzeStrecke(streckeInfo(bahn.id), false); return; }
  hud.setzeStrecke({ ...streckeInfo(cup.reihe[cup.k]) }, true);
  await wechsleStrecke(cup.reihe[cup.k]);
  starte(hud.einst);
}
function cupWertung() {
  const plus = {};
  for (const t of rennen.rangliste) { const p = CUP_PUNKTE[t.platz - 1] || 0; plus[t.name] = p; cup.punkte[t.name] = (cup.punkte[t.name] || 0) + p; }
  const tabelle = Object.entries(cup.punkte).map(([name, punkte]) => ({ name, punkte, plus: plus[name] || 0, ich: name === spielerT.name }))
    .sort((a, b) => b.punkte - a.punkte || b.plus - a.plus);
  const n = cup.reihe.length, naechste = cup.k + 1 < n ? finde(cup.reihe[cup.k + 1]).name : null;
  return { k: cup.k, n, tabelle, naechste };
}
// Menü-Vorschauen: Strecken-Daten nacheinander (lazy, klein) laden, Band + Bestzeit je Karte
(async () => {
  let speicher = null; try { speicher = window.localStorage; } catch { /* privat */ }
  for (const e of sichtbar()) {
    try {
      const b = await ladeStrecke(e.id);
      const bz = leseBestzeit(speicher, bestzeitSchluessel(b, rundenVon(e.id), waffenAn(hud.einst)));
      hud.setzeVorschau(e.id, vorschauDaten(b), bz && bz.rennen != null ? `★ ${fmtTime(bz.rennen)}` : '');
    } catch (err) { console.warn('Vorschau', e.id, err); }
    await new Promise((r) => setTimeout(r, 30));
  }
})();
// Einstellungen aus dem Menü übernehmen, URL-Regler haben Vorrang
{
  const e = hud.einst;
  if (!q.has('blitze')) blitze.reduziert = e.blitzeReduziert; else blitze.reduziert = BLITZE.reduziert;
  if (!q.has('horizont')) KAMERA.horizontHalten = e.horizont;
  if (!q.has('action')) ACTION.stufe = e.action;
}
// 3D-Minikarte (?karte=3d|2d|aus, ?kartenord=1) je Strecke in wechsleStrecke(); Tippen = groß/klein
function karteRechteck() {
  if (!karte) return;
  const e = hud.k.karte;
  e.classList.toggle('aus', karte.modus === 'aus');
  const r = e.getBoundingClientRect();
  karte.setzeRechteck({ x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) });
}
hud.k.karte.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); hud.k.karte.classList.toggle('gross'); karteRechteck(); });
addEventListener('resize', () => setTimeout(karteRechteck, 50));
eingabe.bindeTouch(canvas, { bremseL: hud.k.bremseL, bremseR: hud.k.bremseR, rolle: hud.k.rolle });
hud.k.pause.addEventListener('click', () => { laeuft = false; hud.zeigeMenue(true, true); });
// Reset-Knopf (p1c): sofort beim Antippen (pointerdown), nicht erst beim Loslassen
hud.k.reset.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); ev.preventDefault(); eingabe.wuenscheReset(); });
hud.zeigeMenue(true);

function waffenAn(e) { return GEFUEHL.items !== 'aus' && e.waffen !== false; }
function starte(e) {
  startAnalog = false;
  if (waermGruppe) { waermBilder = 0; vorwaermenEnde(); }
  performance.mark('hb-starte');
  for (const m of meshes) { scene.remove(m.gruppe); scene.remove(m.spur); }
  const anzahl = q.has('gegner') ? SPIEL.gegner : e.gegner;
  const ki = q.has('ki') ? SPIEL.ki : e.ki;
  const stufe = q.has('hilfe') ? SPIEL.hilfe : e.hilfe;
  const teil = [];
  // Gabelungen (P2): jede KI nimmt je nach Stärke den schnellen oder den sicheren Weg
  for (let k = 1; k <= anzahl; k++) teil.push({ ...TEAMS[k], klasse: KLASSEN_LISTE[k % 3], pilot: new Pilot(bahn, plaene[wegFuer(PROFILE[ki], 100 + k * 13)], PROFILE[ki], 100 + k * 13) });
  try { localStorage.setItem(LETZTE, bahn.id); } catch { /* privat */ }
  // Startplatz des Spielers: hinten im Feld (Standard 6 von 8 → Überholen von Anfang an), ?startplatz=1…8
  const platz = Math.max(1, Math.min(anzahl + 1, q.has('startplatz') ? +q.get('startplatz') : Math.min(anzahl + 1, 6)));
  teil.splice(platz - 1, 0, { ...TEAMS[0], name: 'DU', klasse: q.get('klasse') || e.klasse || 'mittel' });
  const at = startStelle();
  fliegend = at !== null;   // fliegender Start (Abnahme): kein Start-Boost-Fenster
  // Waffen (Phase 2): Menü-Schalter, ?items=0 = aus; Renn-Seed zufällig oder ?rennseed=
  const mitWaffen = waffenAn(e);
  rennen = new Rennen(bahn, teil, { runden: RUNDEN, ohneCountdown: at !== null, waffen: mitWaffen ? { seed: q.has('rennseed') ? +q.get('rennseed') : 1 + Math.floor(Math.random() * 1e6), tabelle: GEFUEHL.items } : null });
  waffenBild.setze(rennen.waffen); eingabe.waffen = mitWaffen;
  spielerT = rennen.spieler;
  if (at !== null) {
    // fliegender Start an einer Stelle (Abnahme/Screenshots): Feld versetzt dahinter, mit 85 % Höchsttempo
    rennen.alle.forEach((t, k) => { t.g.setzeAuf(at - k * 14, (k % 2 ? -1 : 1) * 4, GLEITER.vmax * 0.85); t.sAlt = t.g.s; });
  }
  autopilot = q.get('autopilot') === '1' ? new Pilot(bahn, plan, PROFILE.profi, 1) : null;
  hilfe = new Fahrhilfe(bahn, plaene, stufe);
  waechter = new MomentWaechter(bahn, plan);
  uhr = new Uhr({ online: SPIEL.online });
  if (regie) regie.ab && regie.ab();
  regie = new ActionRegie({ stufe: q.has('action') ? ACTION.stufe : e.action, online: SPIEL.online, blitze });
  regie.ab = regie.verbinde(bus);
  meshes = rennen.alle.map((t, k) => {
    const bf = BAUFORM_LISTE[k % BAUFORM_LISTE.length], i = meshVorrat.findIndex((x) => x.key === t.farbe + '|' + bf);
    const m = i >= 0 ? meshVorrat.splice(i, 1)[0].m : baueGleiter(t.farbe, bf);   // P3: vorgewärmt, sonst neu
    scene.add(m.gruppe); scene.add(m.spur);
    return m;
  });
  kino.setCarBox(new THREE.Box3(new THREE.Vector3(-1.6, -0.6, -2.8), new THREE.Vector3(1.6, 1.4, 2.8)));
  rig.init = false;
  if (ton && e.ton) ton.start().then(() => ton.musik('assets/musik/cyber_runner.m4a')).catch(() => {});
  if (ton) ton.stumm(!e.ton);
  hud.zeigeMenue(false);
  laeuft = true;
  karteRechteck();
  performance.mark('hb-starte-fertig'); ersteRennBilder = 3;
}
let ersteRennBilder = 0;

// --- Effekte aus Gleiter-Ereignissen (nur Spieler bekommt Blitze/Kamera; alle bekommen Funken) ---
let blitzK = 0, blitzFarbe = [1, 1, 1], weiss = 0;
function blitz(k, farbe) {
  const w = blitze.blitz(praes, k);
  if (w > blitzK) { blitzK = w; blitzFarbe = farbe; }
}
function vibriere(ms) {
  // Peters Haptik-Regel: nur große Ereignisse, ≥ 25–35 ms, Mindestabstand
  if (praes - vibLetzt < 1.5 || !navigator.vibrate) return;
  vibLetzt = praes; navigator.vibrate(ms);
}
function ereignisse() {
  for (const t of rennen.alle) {
    const g = t.g, ich = t === spielerT;
    for (const e of g.ereignisse) {
      if (e.art === 'wand' || e.art === 'aufsetzer') funken.spruehe(g.p, g.v, ich ? 40 : 15, 16);
      if (e.art === 'explosion') {
        const w = Math.hypot(g.p.x - spielerT.g.p.x, g.p.y - spielerT.g.p.y, g.p.z - spielerT.g.p.z);
        waffenBild.explodiere(g, ich || w < 150 ? 1 : 0.35, ich);
        if (!ich && w < 250) { if (ton) ton.ereignis('explosion', 0.5 * (1 - w / 250)); rig.stoss(0.35 * (1 - w / 250)); }
      }
      if (!ich) continue;
      switch (e.art) {
        case 'pad': blitz(0.2 + 0.15 * e.staerke, [0.3, 1, 1]); rig.stoss(0.15); break;   // P1-Abnahme: 0,35+0,3 überstrahlte Pad-Ketten
        case 'ring': blitz(0.6, [1, 0.3, 0.9]); hud.meldung('BOOST-RING', praes, 0.8); break;
        case 'wand': blitz(0.4 * e.staerke, [1, 0.25, 0.1]); rig.stoss(0.5 * e.staerke); break;
        case 'landung': if (e.luft > 1.5) { blitz(0.5, [1, 0.9, 0.7]); rig.stoss(0.7); funken.spruehe(g.p, g.v, 60, 20); hud.meldung(`${e.luft.toFixed(1)} s · ${Math.round(e.weite)} m`, praes, 1.4); } break;
        case 'absprung':
          // offline: echter Zeitlupe-Akzent (0,3 s); online: Schein-Akzent (nur Kamera/Ton, Zeit bleibt echt)
          if (!uhr.akzent() && SPIEL.online && ZEIT.slowmo) scheinBis = praes + ZEIT.slowmoDauer;
          break;
        case 'magnet': blitz(0.45, [0.6, 0.25, 1]); vibriere(30); break;
        case 'rolle': if (!VE.an || VE.rolle > 0) hud.meldung('ROLLE ✓ – TURBO BEI DER LANDUNG', praes, 1); else { hud.meldung('TURBO!', praes, 1); blitz(0.55, [1, 0.85, 0.2]); } break;
        case 'rolleTurbo': hud.meldung('TURBO!', praes, 1); blitz(0.55, [1, 0.85, 0.2]); rig.stoss(0.3); break;
        case 'rolleNein': hud.meldung(e.grund === 'einmal' ? 'NUR EINE ROLLE JE SPRUNG' : 'ROLLE: ZU WENIG ENERGIE', praes, 0.9); break;
        case 'flugBoost': if (VORLAGE.flug.an) { hud.flugMesser(false, 0, praes, e, VORLAGE.flug.messer); if (e.stufe) { blitz(0.3 + 0.1 * e.stufe, [1, 0.85, 0.2]); rig.stoss(0.2); } } break;
        case 'schleuder': hud.meldung('SCHLEUDER-BOOST!', praes, 0.9); blitz(0.35, [0.5, 0.95, 1]); rig.stoss(0.2); break;
        case 'energieBoost': hud.meldung('BOOST', praes, 0.7); blitz(0.4, [1, 0.85, 0.2]); rig.stoss(0.25); break;
        case 'boostNein': hud.meldung(e.grund === 'runde' ? (rennen.runden > 1 ? 'BOOST AB RUNDE 2' : 'BOOST AB DER HÄLFTE') : 'ZU WENIG ENERGIE', praes, 0.9); break;
        case 'box': hud.meldung('BOXENGASSE – LADEN', praes, 1.2); break;
        case 'notlauf': hud.meldung('ENERGIE LEER – NOTLAUF', praes, 1.6); vibriere(40); break;
        case 'energieWarnung': hud.meldung('ENERGIE NIEDRIG – BOXENGASSE!', praes, 1.4); break;
        case 'patzer': hud.meldung('PATZER', praes, 1); break;
        case 'item': vibriere(15); break;
        case 'explosion': blitz(0.3, [1, 0.3, 0.08]); rig.stoss(1); vibriere(120); hud.meldung('GETROFFEN!', praes, 1.5); break;
        case 'emp': blitz(0.28, [0.5, 0.2, 1]); vibriere(60); hud.meldung('EMP – SCHUB GESTÖRT', praes, 1.4); break;
        case 'schildWeg': blitz(0.22, [0.2, 0.8, 1]); rig.stoss(0.4); hud.meldung('SCHILD HÄLT!', praes, 1); break;
        case 'abschuss': hud.meldung(e.hart ? `💥 ${rennen.alle[e.wen].name} ERWISCHT` : `${rennen.alle[e.wen].name} GETROFFEN`, praes, 1.2); break;
        case 'waffeNein': hud.meldung('HIER KEINE MINE', praes, 0.8); break;
        case 'absturz': hud.meldung('ABFLUG · BERGUNG', praes, 1.5); vibriere(60); break;
        case 'hartLandung': hud.meldung('HARTE LANDUNG', praes, 0.9); rig.stoss(0.6); break;
        case 'runde': hud.meldung(`RUNDE ${Math.min(e.runde + 1, rennen.runden)}`, praes, 1.2); break;
        case 'ziel': hud.meldung(`ZIEL · PLATZ ${e.platz}`, praes, 2.5); vibriere(60); break;
        case 'stoss': if (e.folge) continue; rig.stoss(0.3 * e.staerke); break;   // p1c: Schleif-Kontakt nur einmal spürbar
        case 'driftStufe': hud.meldung(['', 'DRIFT', 'DRIFT ✦✦', 'DRIFT ✦✦✦'][e.stufe], praes, 0.6); break;
        case 'driftWarnung': hud.meldung('ZU LANG!', praes, 0.6); break;
        case 'miniturbo': blitz(0.35 + 0.15 * e.stufe, DRIFT_FARBEN[e.stufe]); hud.meldung(e.stufe >= 3 ? 'ULTRA-TURBO' : 'MINI-TURBO', praes, 0.9); rig.stoss(0.2); break;
        case 'startboost': blitz(0.3 + 0.3 * e.staerke, [0.3, 1, 1]); hud.meldung(e.band ? 'START-BOOST · DREHZAHL PERFEKT' : e.staerke >= 0.95 ? 'PERFEKTER START!' : `START-BOOST ${Math.round(e.staerke * 100)} %`, praes, 1.2); break;
        case 'stotterer': hud.meldung(e.band ? 'ÜBERDREHT · DREHZAHL ZU HOCH' : 'ÜBERDREHT', praes, 1.2); break;
        case 'treffer': blitz(0.5, [1, 0.2, 0.2]); rig.stoss(0.8); vibriere(40); break;
        case 'abgefangen': hud.meldung('ABGEFANGEN', praes, 1); break;
        case 'neustart': hud.meldung('NEUSTART!', praes, 1); blitz(0.4, [0.3, 1, 0.5]); break;
        case 'reset': case 'respawn': hud.abblenden(); rig.init = false; break;   // p1c: kurze Überblendung, Kamera springt mit
      }
      if (ton) ton.ereignis(e.art, e.staerke);
    }
  }
  for (const t of rennen.alle) t.g.ereignisse.length = 0;
}

// Drift-Funken je Stufe: cyan → magenta → weiß-gold (HDR für Bloom)
const DRIFT_FARBEN = [[0.6, 2.2, 2.6], [0.6, 2.2, 2.6], [2.6, 0.5, 2.2], [3.2, 2.6, 1.2]];
const startEin = { gas: 0, drehzahl: undefined };
let startAnalog = false;
function driftFunken() {
  for (const t of rennen.alle) {
    const g = t.g;
    if (!g.drift.aktiv) continue;
    const s = g.drift.seite, c = DRIFT_FARBEN[g.drift.stufe];
    const p = { x: g.p.x - g.vor.x * 2 - g.links.x * s * 1.2, y: g.p.y - g.vor.y * 2 - g.links.y * s * 1.2 - g.oben.y * 0.6, z: g.p.z - g.vor.z * 2 - g.links.z * s * 1.2 };
    funken.spruehe(p, g.v, t === spielerT ? 3 : 1, 6, c);
  }
}

// „Speed OK“: nächster Absprung in ≤ 900 m voraus → Tempo gegen Mindesttempo × 1,15 (absprungS je Strecke)
function speedOk(g) {
  for (const a of absprungS) {
    let d = a.s - g.s; if (d < 0) d += bahn.L;
    if (d < 900) return g.tempo >= a.vmin * 1.15;
  }
  return null;
}

// 1-Klick-Reset (p1c): nur im laufenden Rennen; angemessener Schwung = Sprung-Mindesttempo × 1,15, falls von der sicheren
// Stelle aus ein Absprung in ≤ 900 m kommt (sonst landete man nach dem Reset in der Schlucht)
function zuruecksetzen() {
  if (!rennen || !laeuft || rennen.phase !== 'rennen' || spielerT.ziel) return;
  const g = spielerT.g;
  if (g.zustand === 'absturz' && g.absturzGrund === 'explosion') return;   // Respawn kommt nach 1,8 s von selbst
  let vMin = 0;
  for (const a of absprungS) { let d = a.s - g.sicherS; if (d < 0) d += bahn.L; if (d < 900) { vMin = a.vmin * 1.15; break; } }
  const r = g.zuruecksetzen(vMin);
  if (r === 'reset' || r === 'respawn') hud.meldung('ZURÜCK AUF DIE BAHN', praes, 0.9);
  else if (r === 'sprung') hud.meldung('IM SPRUNG – ERST LANDEN', praes, 0.9);
}

// Bestzeiten (P1b) je Fassung + Rundenzahl + Streckenlänge – nur echte Rennen (kein fliegender Start, kein Autopilot)
function bestzeit() {
  if (fliegend || autopilot || !spielerT.ziel) return null;
  let speicher = null; try { speicher = window.localStorage; } catch { /* privat */ }
  const r = trageBestzeitEin(speicher, bestzeitSchluessel(bahn, rennen.runden, !!rennen.waffen), spielerT.ziel.zeit, spielerT.beste);
  const name = bahn.id === 'megastadt' ? 'Megastadt Kurz' : bahn.id === 'megastadt-lang' ? 'Megastadt Lang' : bahn.name;
  return { ...r.neu, neuRennen: r.neuRennen && !!r.alt, neuRunde: r.neuRunde && !!r.alt, titel: `Bestzeit ${name} · ${rundenText(rennen.runden)}` };
}

// ROLLE-Taste (P1b): am Boden Energie-Boost (ab Runde 2, genug Energie), in der Luft Rolle (1× je Sprung, genug Energie)
const VE = VORLAGE.energie;
const tasteAus = { boden: true, moeglich: false, boost: false };
function tasteZustand(g) {
  tasteAus.boden = g.boden; tasteAus.boost = !!VE.an;
  tasteAus.moeglich = g.boden ? g.boostFrei && g.schild >= VE.kosten + VE.rest
    : !g.rolle && (VE.an ? VE.rolle <= 0 || (!g.gerollt && g.schild >= VE.rolle + VE.rolleMin) : !g.gerollt);
  if (!VE.an && g.boden) tasteAus.moeglich = false;   // P3 ohne Energie: am Boden keine Funktion (nur Rolle im Sprung)
  return tasteAus;
}

// Item-Feld im HUD: gezogenes Item, laufende Ziehung (Zeichen wechseln) und Warnung vor Verfolgern
const itemAus = { art: null, zeichen: '', name: '', dreht: false, gefahr: '' }, ALLE_ZEICHEN = Object.values(ITEM_KURZ);
let warnTon = 0;
function itemZustand() {
  const W = rennen.waffen, w = W.st[spielerT.k], a = itemAus, d = W.verfolger(spielerT.k);
  a.art = w.item; a.dreht = w.roulette > 0;
  const kz = w.item ? ITEM_KURZ[w.item] : a.dreht ? ALLE_ZEICHEN[Math.floor(praes * 12) % ALLE_ZEICHEN.length] : null;
  a.zeichen = kz ? kz[0] : ''; a.name = !kz || a.dreht ? '' : w.stueck > 1 ? `${kz[1]} ×${w.stueck}` : kz[1];
  a.gefahr = d < 300 ? `⚠ RAKETE HINTEN ${Math.max(10, Math.round(d / 10) * 10)} m` : '';
  if (a.gefahr && ton && praes > warnTon) { ton.ereignis('warnung'); warnTon = praes + Math.max(0.15, d / 500); }
  return a;
}

// --- Hauptschleife ---
let tAlt = performance.now() / 1000;
window.__app = { ready: true, frames: 0 };   // wie Stuntbahn: tests/util.py wartet auf ready + frames
function bild() {
  requestAnimationFrame(bild);
  if (++window.__app.frames === 1) performance.mark('hb-erstes-bild');   // P3: Messpunkt Kaltstart (tests/p3_ruckeln.py)
  renderer.info.reset();
  if (gpu) gpu.sammle();
  const tJetzt = performance.now() / 1000;
  const dt = Math.min(0.1, tJetzt - tAlt); tAlt = tJetzt;
  praes += dt;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) {
    renderer.setSize(w, h, false); camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix();
  }
  let fx = null;
  if (rennen && laeuft) {
    fx = regie.aktualisiere(praes);
    uhr.faktorExtern = fx.zeitFaktor;          // wirkt nur offline (Uhr ignoriert ihn online)
    const n = uhr.tick(dt);
    const g = spielerT.g;
    if (eingabe.resetGewuenscht()) zuruecksetzen();
    hud.resetGesperrt(rennen.phase !== 'rennen' || g.zeit - (g.resetZeit ?? -Infinity) < RESET_SPERRE);
    for (let i = 0; i < n; i++) {
      const roh = eingabe.lesen(ZEIT.schritt, !g.boden);
      let ein = autopilot ? autopilot.steuer(g, ZEIT.schritt, rennen.gleiter) : hilfe.anwenden(g, roh, ZEIT.schritt, rennen.gleiter);
      // Countdown/Start-Fenster: Start-Boost per Tipp (Taste ↑, Gamepad RT, Touch irgendwo) – kein Auto-Gas, sonst Überdrehen
      if (!fliegend && (rennen.phase === 'countdown' || rennen.zeit < GEFUEHL.startfenster)) {
        const startGas = autopilot ? autopilot.startGas(rennen.phase === 'countdown' ? -rennen.countdown : rennen.zeit) : (eingabe.startGas() ? 1 : 0);
        startEin.gas = startGas;
        // Drehzahl-Band (P1b): nur wer im Countdown den analogen Gas-Abzug benutzt hat, wird nach dem Band gewertet
        const dz = autopilot ? null : eingabe.startDrehzahl();
        if (dz != null && dz > 0.05 && rennen.phase === 'countdown') startAnalog = true;
        startEin.drehzahl = startAnalog ? dz : undefined;
        if (rennen.phase === 'countdown') ein = { ...ein, gas: startGas };
      }
      spielerT.ein = ein;
      rennen.schritt(ZEIT.schritt, ein, startEin);
      waechter.pruefe(g, rennen, praes);
      ereignisse();
    }
    driftFunken();
    // Notlauf (P1b): leere Energie sprüht Funken
    for (const t of rennen.alle) if (t.g.notlauf && t.g.zustand === 'fahrt') funken.spruehe(t.g.p, t.g.v, t === spielerT ? 2 : 1, 8, [3, 0.6, 0.2]);
    if (rennen.phase === 'ziel' && laeuft) {
      laeuft = false; const best = bestzeit(), cw = cup && !fliegend && !autopilot ? cupWertung() : null;
      setTimeout(() => hud.ziel(rennen.rangliste, spielerT.k, best, cw), 1500);
      if (cw && !cw.naechste) cup = null;
    }
    const bergZeit = VORLAGE.bergung.zeit > 0 ? VORLAGE.bergung.zeit : 1.6;
    rennen.alle.forEach((t, k) => { meshes[k].setzeLage(t.g); const knall = t.g.zustand === 'absturz' && t.g.absturzGrund === 'explosion'; meshes[k].gruppe.visible = meshes[k].spur.visible = !knall; if (!knall) bergung.update(dt, t.g, meshes[k], bergZeit); meshes[k].update(dt, t.g, t === spielerT ? spielerT.ein : t.pilot && t.pilot.ein); });
    waffenBild.update(dt, rennen.alle, blitze.reduziert);
    schlieren.update(dt, g, g.sogVor >= 0 ? rennen.gleiter[g.sogVor] : null);
    rig.update(dt, g, fx);
    const schein = praes < scheinBis ? 1 : 0;   // Schein-Akzent online: kurzer Ran-Zoom statt Zeitlupe
    rig.fov -= 8 * schein;
    wendeAn(camera, rig);
    hud.update({
      tempo: g.tempo, platz: spielerT.platz, von: rennen.alle.length, runde: spielerT.runde, runden: rennen.runden,
      zeit: rennen.zeit - spielerT.rundenStart, beste: spielerT.beste, schild: VE.an ? g.schild : null,
      sog: g.sog, sogLade: g.sogZeit / SOG.lade, boost: Math.min(1, (g.boost + g.mt) / BOOST.deckel),
      magnet: !!(g.q.flags & F_MAGNET), speedOk: speedOk(g), countdown: rennen.countdown,
      warn: VE.an && g.schild < VE.warnung, taste: tasteZustand(g), item: rennen.waffen ? itemZustand() : null, weg: g.zustand === 'absturz' && g.absturzGrund === 'explosion',
    }, praes);
    document.body.classList.toggle('ruhig', blitze.reduziert);
    if (VORLAGE.flug.an) hud.flugMesser(!g.boden && g.zustand === 'fahrt', g.luftZeit, praes);
    // G-Vignette (P1b) und Drehzahl im Countdown (nur mit analogem Gas-Abzug)
    hud.gVignette(gVignetteDeckkraft(g.gLast, blitze.reduziert));
    hud.drehzahl(rennen.phase === 'countdown' && startAnalog && VORLAGE.start.band ? startEin.drehzahl : null, VORLAGE.start);
    WARNLICHT.ruhig = blitze.reduziert;
    if (ton) ton.update({ tempo: g.tempo, vmax: GLEITER.vmax, boost: g.boost, magnet: g.magnet, wand: g.wandKontakt > 0, luft: !g.boden, sog: g.sog * g.sogNah, tonFaktor: fx.ton * (praes < scheinBis ? 0.8 : 1) });
  } else {
    if (ton) ton.ruhe();
    // Menü: langsame Kamerafahrt über die Strecke (oder feste Galerie-Kamera, __hb.galerie())
    if (galerie) { camera.position.copy(galerie.pos); camera.up.set(0, 1, 0); camera.lookAt(galerie.ziel); camera.fov = 40; camera.updateProjectionMatrix(); }
    const s = (praes * 40) % bahn.L, i = Math.floor(s / bahn.ds);
    if (!galerie) {
      camera.position.set(bahn.px[i] + 60, bahn.py[i] + 40, bahn.pz[i] + 60);
      camera.up.set(0, 1, 0);
      camera.lookAt(bahn.px[i], bahn.py[i], bahn.pz[i]);
    }
  }
  himmel.update(praes, camera.position);
  bahnMesh.update(praes, { blitze, boost: rennen && laeuft ? Math.min(1, spielerT.g.boost) : 0 });
  if (kulisse) kulisse.update(dt, praes, camera.position, rennen && laeuft ? spielerT.g.v : NULL3, { ruhig: blitze.reduziert, blitze });
  funken.update(dt);
  // Blitze abklingen lassen (Kino-Look: Bloom-Puls + Farbblitz)
  blitzK = Math.max(0, blitzK - dt * 4);
  weiss = fx ? fx.weiss : 0;
  const g = rennen ? spielerT.g : null;
  const karteBild = rennen && laeuft && karte ? karte.vorbereiten(praes, rennen.alle, spielerT.k)
    : waermBilder > 0 && karte ? karte.vorbereiten(praes, scheinFeld, 1) : null;
  if (gpu) gpu.start('szene');
  kino.render(scene, camera, {
    overlayTex: karteBild,
    dt, run: !!(rennen && laeuft) || waermBilder > 0, sunDir: sonneDir,
    // Kino-Look ist auf 80–190 km/h geeicht → Tempo skaliert (?blur=); im Bullet-Time-Halbkreis keine Bewegungsunschärfe
    // (Zeit steht, nur die Kamera fährt – die Unschärfe würde sonst die ganze Stadt verschmieren)
    speed: waermBilder > 0 ? 30 : g && !(fx && fx.orbitAn) ? g.tempo * KAMERA.unschaerfe * (g.boden ? 1 : 0.8) : 0,
    // P3: Windschatten verstärkt die Tempo-Streifen des Kino-Looks (Sog zieht sichtbar)
    boost: waermBilder > 0 ? 0.6 : g ? Math.min(1, g.boost + 0.4 * g.sog * g.sogNah) : 0, car: meshes[0] ? meshes[0].gruppe : null,
    flash: { k: blitzK, col: blitzFarbe }, white: weiss,
    action: fx ? { sat: fx.saettigung, vig: fx.vignette, ca: fx.ca, radial: fx.radial } : null,
  });
  if (gpu) gpu.ende();
  if (karteBild && !kino.overlayGezeichnet) karte.zeichneDirekt();   // Stufe Einfach: eigener kleiner Durchgang
  if (waermBilder > 0 && --waermBilder === 0) vorwaermenEnde();
  if (ersteRennBilder > 0) performance.mark('hb-rennbild-' + (4 - ersteRennBilder--));
}
const NULL3 = { x: 0, y: 0, z: 0 };
// P3 Etappe 2 (Peter: „ruckeln zeitweise und starten langsam“): Vorwärmen im Menü – sobald Strecke und Gleiter-Modelle da
// sind, liegen für 2 Bilder alle Gleiter-Bauformen, Funken, Windschatten-Schlieren und eine Bergungs-Drohne vor der
// Menü-Kamera (unter dem Menü kaum sichtbar) und der Kino-Look rechnet einen Renn-Durchgang (Bewegungsunschärfe, Boost):
// Shader kompiliert (parallel, wo der Browser es kann) und Geometrie/Texturen hochgeladen, bevor der Countdown läuft.
// ?vorwaermen=0 = wie bisher (alles erst im ersten Rennbild)
const VORWAERMEN = q.get('vorwaermen') !== '0';
let waermBilder = 0, waermGruppe = null, gewaermt = '';
const meshVorrat = [];   // vorgewärmte Gleiter { key: 'farbe|bauform', m }
// Minikarte im Vorwärm-Bild: zwei Schein-Teilnehmer an der Kamera (kompiliert Karten-Shader + Overlay-Durchgang)
const scheinFeld = [{ g: { p: new THREE.Vector3(), vor: { x: 0, y: 0, z: -1 }, oben: { x: 0, y: 1, z: 0 }, s: 0 }, platz: 1, farbe: 0xffffff },
  { g: { p: new THREE.Vector3(), vor: { x: 0, y: 0, z: -1 }, oben: { x: 0, y: 1, z: 0 }, s: 0 }, platz: 2, farbe: 0xff2bd6 }];
async function vorwaermen() {
  if (!VORWAERMEN || !bahn || gewaermt === bahn.id || rennen) return;
  gewaermt = bahn.id;
  const t0 = performance.now();
  const g = new THREE.Group();
  // Gleiter für die Standard-Aufstellung (7 Gegner, DU auf Platz 6) gleich fertig bauen – starte() nimmt sie aus dem Vorrat
  if (!meshVorrat.length) {
    const reihe = TEAMS.slice(1, 8).map((t) => t.farbe); reihe.splice(5, 0, TEAMS[0].farbe);
    reihe.forEach((farbe, k) => { const bf = BAUFORM_LISTE[k % BAUFORM_LISTE.length]; meshVorrat.push({ key: farbe + '|' + bf, m: baueGleiter(farbe, bf) }); });
  }
  meshVorrat.forEach(({ m }, k) => { m.gruppe.position.set((k % 4 - 1.5) * 5, Math.floor(k / 4) * 3, 0); g.add(m.gruppe); g.add(m.spur); });
  const d = baueDrohne(); d.gruppe.position.set(0, 4, 0); d.gruppe.visible = true; g.add(d.gruppe);
  // vor die aktuelle Menü-Kamera stellen
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
  g.position.copy(camera.position).addScaledVector(dir, 22); g.lookAt(camera.position);
  scene.add(g); waermGruppe = g;
  funken.spruehe(g.position, NULL3, 30, 4); funken.spruehe(g.position, NULL3, 10, 4, DRIFT_FARBEN[2]);
  schlieren.linien.visible = true;
  if (waffenAn(hud.einst)) waffenBild.waerme(g.position);
  karteRechteck();
  for (const t of scheinFeld) t.g.p.copy(g.position);
  try { if (renderer.compileAsync) await renderer.compileAsync(scene, camera); } catch (e) { console.warn('Vorwärmen', e); }
  if (!waermGruppe) return;   // inzwischen gestartet
  waermBilder = 2;   // die nächsten 2 Menü-Bilder: Kino-Look im Renn-Modus, danach weg
  window.__hb.vorgewaermt = { strecke: bahn.id, ms: Math.round(performance.now() - t0), programme: renderer.info.programs.length };
}
function vorwaermenEnde() {
  if (waermGruppe) { scene.remove(waermGruppe); waermGruppe = null; }
  schlieren.linien.visible = false; waffenBild.waermeEnde();
}

// erste Strecke laden, dann zeichnen; ?cup=1 wählt den Cup, ?autostart=1 startet sofort
ladend = q.get('cup') === '1' && cupBereit() ? waehleStrecke('cup') : wechsleStrecke(startWahl());
szeneBereit.then(() => requestAnimationFrame(bild));   // P3: erstes Bild, sobald Bahn + Kulisse stehen (Pläne evtl. noch im Worker)
ladend.then(() => {
  performance.mark('hb-strecke-bereit'); window.__startOk && window.__startOk();
  // Vorwärmen erst, wenn das Menü steht und die Modelle geladen sind (nicht vor dem ersten Bild)
  modelle.then(() => setTimeout(() => vorwaermen(), 300));
  modelle.then(() => setTimeout(tonFrueh, 1200));
  modelle.then(() => setTimeout(() => window.__swRegistrieren && window.__swRegistrieren(), 2000));   // P3: Offline-Cache erst jetzt
  if (q.get('autostart') === '1') modelle.then(() => (hud.cupAn ? starteCup(hud.einst) : starte(hud.einst)));
});

// Qualitäts-Automatik (einfach): Bildrate je Sekunde → Kino-Look passt die Renderskala an. TODO Heavy-Job: Grafik-
// Autopilot aus der Stuntbahn (kern/autopilot.js) übernehmen, sobald das Mess-Gate läuft.
let fpsN = 0, fpsT = 0, skalaLang = 0;
const SKALA_RUHE = q.get('skalaruhe') !== '0';
(function fpsMessen() {
  requestAnimationFrame(fpsMessen);
  fpsN++;
  const t = performance.now() / 1000;
  if (!fpsT) fpsT = t;
  if (t - fpsT >= 1) {
    const fps = fpsN / (t - fpsT); fpsN = 0; fpsT = t; window.__hb.fps = fps;
    if (laeuft && !q.has('look')) {
      // P3: Auflösungs-Regler mit Ruhe – jede Änderung legt die Render-Ziele neu an (Hänger). Runter erst nach 2 s in Folge
      // unter 52 Bildern/s, rauf erst nach 4 s über 58,5, und nicht in den ersten 3 s eines Rennens. ?skalaruhe=0 = jede Sekunde
      if (!SKALA_RUHE) kino.adapt(fps);
      else {
        skalaLang = fps < 52 ? Math.min(0, skalaLang) - 1 : fps > 58.5 ? Math.max(0, skalaLang) + 1 : 0;
        if (rennen && rennen.zeit > 3 && (skalaLang <= -2 || skalaLang >= 4)) { kino.adapt(fps); skalaLang = 0; }
      }
    }
  }
})();

// für Mess-/Abnahme-Skripte des Heavy-Jobs (Screenshots, Collagen, Mess-Gate)
window.__hb = {
  version: VERSION, kino, renderer, blitze, gpu, fps: 0, get meshes() { return meshes; }, get ton() { return ton; },
  get bahn() { return bahn; }, get plan() { return plan; }, get karte() { return karte; }, get strecke() { return bahn && bahn.id; },
  get cup() { return cup; }, ladeStrecke: (id) => waehleStrecke(id), get kulisse() { return kulisse; },
  get rennen() { return rennen; }, get spieler() { return spielerT && spielerT.g; }, get rig() { return rig; }, reset: () => zuruecksetzen(),
  starte: () => modelle.then(() => bereit()).then(() => starte(hud.einst)), regie: () => regie,   // P3: wartet auch auf die KI-Pläne (Worker)
  // Action-Moment sofort auslösen (Bildfolgen für die Collage): art z. B. 'sprungScheitel', 'ueberholen', 'beinahe'
  moment: (art = 'sprungScheitel') => { if (!regie) return null; regie.letzt = -Infinity; const g = spielerT.g; return regie.melde(art, 1, { x: g.p.x, y: g.p.y, z: g.p.z }, {}, praes); },
  // Gleiter-Galerie (Abnahme-Bild): alle Bauformen in Teamfarben nebeneinander auf der Start-Geraden, Kamera schräg vorn
  galerie: (farben = [0x00e5ff, 0xff2bd6, 0xffd400, 0xff3b3b], s0 = 300) => {
    laeuft = false; hud.zeigeMenue(false); document.querySelector('.hud').style.display = 'none';
    for (const m of meshes) { scene.remove(m.gruppe); scene.remove(m.spur); }
    const R = new Rennen(bahn, [{ name: 'a' }], { ohneCountdown: true });
    meshes = BAUFORM_LISTE.map((b, k) => {
      const m = baueGleiter(farben[k % farben.length], b); const g = R.alle[0].g;
      g.setzeAuf(s0, -9 + k * 6, 0); m.setzeLage(g); m.update(1 / 60, { ...g, boost: 0.3, tempo: 0, p: g.p }, { gas: 0.6, lenk: 0 });
      scene.add(m.gruppe); return m;
    });
    const i = Math.round((s0 + 16) / bahn.ds);
    galerie = { pos: new THREE.Vector3(bahn.px[i] + bahn.lx[i] * 6 + bahn.ux[i] * 4, bahn.py[i] + bahn.uy[i] * 4, bahn.pz[i] + bahn.lz[i] * 6),
      ziel: (() => { const z = bahn.punkt(s0, 0, 1); return new THREE.Vector3(z.x, z.y, z.z); })() };
    return BAUFORM_LISTE;
  },
  // Spieler an eine Stelle setzen (s in m oder Abschnittsname), Tempo v (m/s)
  setze: (wo, v = GLEITER.vmax) => {
    const k = typeof wo === 'string' ? bahn.abschnitte.findIndex((a) => a.name === wo) : -1;
    const s = k >= 0 ? bahn.segStart[k] : +wo;
    spielerT.g.setzeAuf(s, 0, v); spielerT.sAlt = spielerT.g.s; rig.init = false;
  },
};
