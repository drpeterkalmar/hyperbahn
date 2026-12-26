// Bot-Rennen mit Waffen: node tools/waffen_rennen.mjs [strecke|alle] [rennen=2] [runden=0 → wie im Spiel]
import { leseRegler, ZEIT } from '../src/config.js';
import { baueStrecke } from '../src/track/alle.js';
import { rundenDer } from '../src/track/strecken.js';
import { bauePlaene, wegFuer, Pilot, PROFILE } from '../src/ai/pilot.js';
import { Rennen, TEAMS } from '../src/game/rennen.js';

const PROFIL = ['profi', 'mittel', 'mittel', 'leicht', 'mittel', 'profi', 'leicht', 'mittel'];
export function waffenRennen(id, seed = 1, runden = 0, mit = true, cache = {}) {
  leseRegler('');
  const bahn = cache.bahn || (cache.bahn = baueStrecke(id)), plaene = cache.plaene || (cache.plaene = bauePlaene(bahn));
  const teil = TEAMS.map((t, k) => ({ ...t, pilot: new Pilot(bahn, plaene[wegFuer(PROFILE[PROFIL[k]], seed * 100 + k * 17)], PROFILE[PROFIL[k]], seed * 100 + k * 17) }));
  const r = new Rennen(bahn, teil, { runden: runden || rundenDer(id), waffen: mit ? { seed } : null });
  const aus = { abfluege: [], benutzt: {}, wechsel: 0 }; let n = 0, alt = null;
  while (r.phase !== 'ziel' && n < 240 * 500) {
    r.schritt(ZEIT.schritt, null); n++;
    for (const g of r.gleiter) {
      for (const e of g.ereignisse) { if (e.art === 'absturz') aus.abfluege.push(`${e.grund}@${Math.round(e.s)}`); if (e.art === 'feuer') aus.benutzt[e.item] = (aus.benutzt[e.item] || 0) + 1; }
      g.ereignisse.length = 0;
    }
    if (n % 240 === 0) { const o = [...r.alle].sort((a, b) => a.platz - b.platz).map((t) => t.k); if (alt) for (let i = 0; i < 8; i++) if (o[i] !== alt[i]) aus.wechsel++; alt = o; }
  }
  const z = r.alle.map((t) => (t.ziel ? t.ziel.zeit : Infinity)).sort((a, b) => a - b);
  return { ...aus, r, sieger: z[0], letzter: z[7], phase: r.phase, z: r.waffen && r.waffen.zaehler };
}
if (process.argv[1] && process.argv[1].endsWith('waffen_rennen.mjs')) {
  const ids = !process.argv[2] || process.argv[2] === 'alle' ? ['megastadt', 'wueste', 'riff', 'gebirge', 'orbit'] : [process.argv[2]];
  for (const id of ids) { const c = {}; for (const mit of [false, true]) for (let s = 1; s <= +(process.argv[3] || 2); s++) {
    const a = waffenRennen(id, s, +(process.argv[4] || 0), mit, c);
    console.log(`${id} ${mit ? 'MIT ' : 'ohne'} #${s} ${a.phase} Sieger ${a.sieger.toFixed(1)} s, Letzter ${a.letzter.toFixed(1)} s, Wechsel ${a.wechsel}, Abflüge ${a.abfluege.length} ${a.abfluege.slice(0, 6).join(' ')} ${mit ? `Reihen ${a.r.waffen.boxen.length / 4} ${JSON.stringify(a.z)} ${JSON.stringify(a.benutzt)}` : ''}`);
  } }
}
