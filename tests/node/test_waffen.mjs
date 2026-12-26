// Waffen und Items (Phase 2): Box-Plätze, Schutzzonen, Wirkung jedes Items, KI-Einsatz, Bedienung über die ROLLE-Taste,
// eigene Bestzeiten, reines Rennen ohne Waffen unverändert. Aufruf: node --test tests/node/test_waffen.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { ZEIT, leseRegler } from '../../src/config.js';
import { baueStrecke } from '../../src/track/alle.js';
import { F_LUECKE, F_MAGNET, F_ROEHRE, F_LANDEZONE } from '../../src/track/bahn.js';
import { Rennen, TEAMS } from '../../src/game/rennen.js';
import { Waffen, WAFFEN, boxReihen, schutzKarte } from '../../src/game/waffen.js';
import { ITEM_KURZ, tabelle, ziehe, itemZufall } from '../../src/game/items.js';
import { Eingabe } from '../../src/game/eingabe.js';
import { bestzeitSchluessel } from '../../src/game/bestzeiten.js';
import { EXPLOSION_ZEIT } from '../../src/physics/gleiter.js';
import { waffenRennen } from '../../tools/waffen_rennen.mjs';

leseRegler('');
const dt = ZEIT.schritt, NULL = { gas: 1, lenk: 0, bremseL: 0, bremseR: 0, nase: 0, rolle: 0, feuer: 0 };
const IDS = ['megastadt', 'wueste', 'riff', 'gebirge', 'orbit'];
const bahn = baueStrecke('megastadt');

// ruhige Stelle ohne Schutzzone: Mitte des Stücks hinter einer Item-Reihe
const ruhig = () => { const k = schutzKarte(bahn); for (const r of boxReihen(bahn)) { let ok = true; for (let d = 0; d < 400; d += 10) if (k[Math.floor((r.s + d) / bahn.ds) % bahn.N]) ok = false; if (ok) return r.s + 20; } throw new Error('keine ruhige Stelle'); };
const S0 = ruhig();
function feld(n = 2, abstand = 60, opt = {}) {
  const r = new Rennen(bahn, TEAMS.slice(0, n).map((t, k) => ({ ...t, spieler: k === 0 })), { runden: 3, ohneCountdown: true, waffen: { seed: 5, ...opt } });
  r.alle.forEach((t, k) => { t.g.setzeAuf(S0 + k * abstand, 0, 60); t.sAlt = t.g.s; r.waffen.st[k].sAlt = t.g.s; t.g.ereignisse.length = 0; });
  r.phase = 'rennen';
  return r;
}
const gib = (r, k, item, stueck = 1) => { const w = r.waffen.st[k]; w.item = item; w.stueck = stueck; w.roulette = 0; };
const lauf = (r, s, ein = NULL, je = null) => { const ev = []; for (let i = 0; i < s / dt; i++) { r.schritt(dt, ein); for (const t of r.alle) { for (const e of t.g.ereignisse) ev.push({ k: t.k, ...e }); t.g.ereignisse.length = 0; } if (je) je(); } return ev; };

test('Item-Boxen: 4–9 Reihen je Strecke, auf ruhiger Bahn, innerhalb der Fahrbahn, nie auf Boost-Pads', () => {
  for (const id of [...IDS, 'megastadt-lang']) {
    const b = baueStrecke(id), R = boxReihen(b);
    assert.ok(R.length >= 4 && R.length <= 9, `${id}: ${R.length} Reihen`);
    for (const r of R) {
      const i = Math.floor(r.s / b.ds);
      assert.ok(!(b.flags[i] & (F_LUECKE | F_MAGNET | F_ROEHRE | F_LANDEZONE)), `${id} ${r.s}`);
      for (const u of r.us) assert.ok(Math.abs(u) < b.hw[i] - 2, `${id}: Box bei u ${u}`);
      assert.ok(!b.pads.some((p) => r.s > p.s0 - 20 && r.s < p.s1 + 20), `${id}: Box auf Pad`);
    }
  }
});

test('Schutzzonen: 500 m vor jeder Lücke, in Lücke, Magnet und Röhre trifft nichts', () => {
  for (const id of IDS) {
    const b = baueStrecke(id), k = schutzKarte(b);
    for (let i = 0; i < b.N; i++) {
      if (b.flags[i] & (F_LUECKE | F_MAGNET | F_ROEHRE | F_LANDEZONE)) assert.ok(k[i] & 1, `${id} ${i}`);
      if (b.flags[i] & F_LUECKE) for (let d = 0; d < 490; d += 10) assert.ok(k[(i - Math.floor(d / b.ds) + b.N) % b.N] & 1, `${id}: ${d} m vor Lücke`);
    }
  }
});

test('Ziehung: jedes Item der Tabelle hat Zeichen und Namen, Führender bekommt nie Jäger/EMP/Phase, Letzter nie Mine', () => {
  const T = tabelle('hb'), namen = new Set();
  for (let n = 0; n < 3000; n++) { const a = ziehe(1, itemZufall(3, 0, n), T, 8), z = ziehe(8, itemZufall(3, 1, n), T, 8); namen.add(a); namen.add(z); assert.ok(!['spitzenjaeger', 'empWelle', 'phasenTurbo'].includes(a), a); assert.notEqual(z, 'mine'); }
  for (const a of namen) assert.ok(ITEM_KURZ[a], `ohne Anzeige: ${a}`);
});

test('Box einsammeln → 0,9 s Ziehung → Item, Box kommt nach 2,5 s wieder', () => {
  const r = feld(1), W = r.waffen, b = W.boxen.find((x) => x.reihe === 1), g = r.alle[0].g;
  g.setzeAuf(b.s - 12, b.u, 60); W.st[0].sAlt = g.s;
  const ev = lauf(r, 0.6);
  assert.ok(ev.some((e) => e.art === 'itemBox')); assert.ok(b.pause > 0); assert.equal(W.st[0].item, null);
  lauf(r, 0.9); assert.ok(W.st[0].item, 'Item gezogen');
  lauf(r, 2); assert.ok(b.pause <= 0, 'Box wieder da');
});

test('Rakete: Ziel explodiert, Respawn nach 1,8 s, danach kurz unverwundbar, Schütze bekommt Meldung', () => {
  const r = feld(2, 120); gib(r, 0, 'lenkrakete');
  const ev = lauf(r, 3, { ...NULL, feuer: 1 });
  const x = ev.find((e) => e.art === 'explosion'); assert.ok(x && x.k === 1, 'Gegner getroffen');
  assert.ok(ev.some((e) => e.art === 'abschuss' && e.k === 0));
  const zurueck = lauf(r, EXPLOSION_ZEIT + 0.1); assert.ok(ev.concat(zurueck).some((e) => e.art === 'respawn' && e.k === 1));
  assert.equal(r.alle[1].g.zustand, 'fahrt'); assert.ok(r.waffen.st[1].schutz > 0); assert.equal(r.waffen.verwundbar(r.alle[1]), false);
  assert.equal(r.alle[1].g.statistik.abfluege, 0, 'zählt nicht als Abflug');
});

test('Schild fängt genau einen Treffer ab', () => {
  const r = feld(2, 120); gib(r, 0, 'lenkrakete'); r.waffen.st[1].schild = 20;
  const ev = lauf(r, 3, { ...NULL, feuer: 1 });
  assert.ok(ev.some((e) => e.art === 'schildWeg' && e.k === 1)); assert.ok(!ev.some((e) => e.art === 'explosion')); assert.ok(r.waffen.st[1].schild <= 0);
});

test('Mine: Verfolger explodiert, wer sie legt, kommt heil weg', () => {
  const r = feld(2, -90); gib(r, 0, 'mine');
  const ev = lauf(r, 1, { ...NULL, feuer: 1 }), m = r.waffen.minen[0]; assert.ok(m, 'Mine liegt');
  r.alle[1].g.setzeAuf(m.s - 15, m.u, 60); r.alle[1].sAlt = r.waffen.st[1].sAlt = r.alle[1].g.s;   // genau dahinter (ungesteuert trüge ihn die Kurve daneben)
  ev.push(...lauf(r, 0.6));
  assert.ok(ev.some((e) => e.art === 'explosion' && e.k === 1)); assert.ok(!ev.some((e) => e.art === 'explosion' && e.k === 0)); assert.equal(r.waffen.minen.length, 0);
});

test('Puls = Dreher statt Explosion; EMP bremst alle anderen, endet nach 2 s', () => {
  let r = feld(2, 40); gib(r, 0, 'pulsSchuss');
  let ev = lauf(r, 1.5, { ...NULL, feuer: 1 });
  assert.ok(ev.some((e) => e.art === 'treffer' && e.k === 1)); assert.ok(!ev.some((e) => e.art === 'explosion'));
  r = feld(3, 40); gib(r, 0, 'empWelle'); ev = lauf(r, 0.5, { ...NULL, feuer: 1 });
  assert.deepEqual(ev.filter((e) => e.art === 'emp').map((e) => e.k).sort(), [1, 2]); assert.ok(r.alle[1].g.emp > 0); assert.ok(!(r.alle[0].g.emp > 0));
  lauf(r, 2); assert.ok(r.alle[1].g.emp <= 0);
});

test('In der Schutzzone vor einem Sprung schlägt keine Rakete ein, Minen lassen sich dort nicht legen', () => {
  const i = bahn.flags.findIndex((f, n) => (f & F_LUECKE) && !(bahn.flags[n - 1] & F_LUECKE)), s = i * bahn.ds - 350;
  const r = feld(2); r.alle[0].g.setzeAuf(s - 60, 0, 70); r.alle[1].g.setzeAuf(s, 0, 70); r.alle.forEach((t, k) => { t.sAlt = t.g.s; r.waffen.st[k].sAlt = t.g.s; });
  gib(r, 0, 'lenkrakete'); const ev = lauf(r, 1.5, { ...NULL, feuer: 1 });
  assert.ok(!ev.some((e) => e.art === 'explosion'));
  gib(r, 0, 'mine'); assert.equal(r.waffen.benutze(r.alle[0]), false); assert.equal(r.waffen.st[0].item, 'mine', 'Mine bleibt');
});

test('ROLLE-Taste: am Boden Feuer (einmal je Druck), in der Luft Rolle, über die Landung gehalten feuert nichts', () => {
  const e = new Eingabe(null); e.waffen = true;
  e.tasten.add('Space'); let a = e.lesen(dt, false); assert.equal(a.feuer, 1); assert.equal(a.rolle, 0);
  a = e.lesen(dt, true); assert.equal(a.rolle, 0, 'beim Abheben gehalten: keine Rolle');
  e.tasten.clear(); e.lesen(dt, true); e.tasten.add('Space'); a = e.lesen(dt, true); assert.equal(a.rolle, 1); assert.equal(a.feuer, 0);
  a = e.lesen(dt, false); assert.equal(a.feuer, 0, 'über die Landung gehalten');
  const r = feld(1); gib(r, 0, 'dreifachZelle', 3);
  lauf(r, 1, { ...NULL, feuer: 1 }); assert.equal(r.waffen.st[0].stueck, 2, 'gehalten = nur einmal');
  const alt = new Eingabe(null); alt.tasten.add('Space'); assert.equal(alt.lesen(dt, false).rolle, 1, 'ohne Waffen wie bisher');
});

test('Bestzeiten getrennt, Rennen ohne Waffen hat keine Waffen-Logik', () => {
  assert.notEqual(bestzeitSchluessel(bahn, 2, true), bestzeitSchluessel(bahn, 2)); assert.equal(bestzeitSchluessel(bahn, 2), bestzeitSchluessel(bahn, 2, false));
  assert.equal(new Rennen(bahn, [{ name: 'DU' }], {}).waffen, null); assert.ok(feld(1).waffen instanceof Waffen);
  assert.ok(WAFFEN.schutzVorSprung >= 500);
});

for (const id of IDS) test(`${id}: Bot-Rennen mit Waffen – alle im Ziel, unter 5 min, 0 Abflüge, Waffen kommen vor, gleicher Seed = gleiches Rennen`, () => {
  const c = {};
  for (const seed of [1, 12, 20]) {
    const a = waffenRennen(id, seed, 0, true, c);
    assert.equal(a.phase, 'ziel'); assert.ok(a.letzter < 300, `Letzter ${a.letzter}`); assert.deepEqual(a.abfluege, [], `Seed ${seed}`);
    assert.ok(a.z.benutzt >= 20 && a.z.explosionen >= 1 && a.z.explosionen <= 24, JSON.stringify(a.z));
    if (seed === 1) { const b = waffenRennen(id, seed, 0, true, c); assert.equal(a.sieger, b.sieger); assert.deepEqual(a.z, b.z); }
  }
});
