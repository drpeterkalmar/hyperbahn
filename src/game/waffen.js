// Waffen und Items (Phase 2, Konzept Peter 08.10.2026: „Waffen hart: Gleiter explodieren, Respawn nach ~2 s“).
// Rein und Node-testbar: Item-Boxen, Ziehung nach Platz (items.js), Geschosse, Minen, Schild, EMP, KI-Einsatz.
// Alles läuft in Bahn-Koordinaten (s, u) und im festen Schritt des Rennens; Zufall nur über den Renn-Seed.
// Schutzzonen: 500 m vor jeder Sprung-Lücke, in Lücke/Landezone und in Magnet-/Röhren-Passagen trifft nichts – sonst käme
// man nach einem Treffer nicht mehr über den Sprung. Geschosse fliegen dort mit und schlagen erst dahinter ein.
import { itemZufall, tabelle, ziehe } from './items.js';
import { spurGrenzen, kruemmungen, F_MAGNET, F_LUECKE, F_ROEHRE, F_SPRUNG, F_BOX, F_OFFEN_L, F_OFFEN_R, F_TEILER, F_LANDEZONE } from '../track/bahn.js';
import { BOOST, GLEITER } from '../config.js';

export const WAFFEN = {
  reihenAbstand: 1500, jeReihe: 4, radius: 2.5, boxPause: 2.5,   // m, Stück, m, s bis die Box wieder da ist
  roulette: 0.9, kiWarten: 1.1,                                  // s Ziehung, s KI-Verzögerung (Datenblatt)
  schutzVorSprung: 500,                                          // m ohne Treffer vor einer Lücke
  kuppe: { vorLuecke: 1500, ab: -0.0004, frueher: 350 },         // Item-Schub endet m vor Kuppen, die ≤ 1500 m vor einer Lücke liegen
  schutz: 3, schutzMensch: 5,                                    // s unverwundbar nach einem Treffer
  zelle: [0.4, 1.3], ueberladung: [0.45, 3.2], phase: [0.45, 4], // [+Höchsttempo, s]
  schildDauer: 20, empDauer: 2,
  mineLeben: 45, mineScharf: 0.8, mineRadius: 2.6,
  puls: { plus: 90, leben: 3.5 }, rakete: { plus: 55, min: 150, quer: 16, leben: 10, reichweite: 600 }, jaeger: { v: 245, quer: 30, leben: 45 },
  trefferL: 4.5, trefferQ: 2.6,
};

const SPERR = F_MAGNET | F_LUECKE | F_ROEHRE | F_SPRUNG | F_BOX | F_OFFEN_L | F_OFFEN_R | F_TEILER | F_LANDEZONE;
const SCHUTZ = F_MAGNET | F_LUECKE | F_ROEHRE | F_SPRUNG | F_LANDEZONE;
const EINZEL = { dreifachZelle: 3 };
const SICHT = { Leicht: 0.35, Mittel: 0.6, Profi: 0.8 };   // Anteil der Minen, die eine KI sieht und umfährt

// Item-Reihen: gleichmäßig über die Runde, nur auf ruhiger Bahn (20 m davor bis 60 m danach), nicht auf Pads
export function boxReihen(bahn, W = WAFFEN) {
  const n = Math.max(4, Math.min(9, Math.round(bahn.L / W.reihenAbstand))), N = bahn.N, ds = bahn.ds, reihen = [];
  const vor = Math.ceil(20 / ds), nach = Math.ceil(60 / ds);
  const frei = (i) => {
    const s = i * ds;
    if (s < 150 || s > bahn.L - 150) return false;
    for (let k = -vor; k <= nach; k++) if (bahn.flags[(i + k + N) % N] & SPERR) return false;
    return !bahn.pads.some((p) => s > p.s0 - 25 && s < p.s1 + 25) && !reihen.some((r) => Math.abs(r.s - s) < 450);
  };
  for (let k = 0; k < n; k++) {
    const i0 = Math.round(((k + 0.5) / n) * N), weit = Math.round(N / n / 2);
    for (let d = 0; d <= weit; d++) {
      const i = frei((i0 + d) % N) ? (i0 + d) % N : frei((i0 - d + N) % N) ? (i0 - d + N) % N : -1;
      if (i < 0) continue;
      const b = bahn.hw[i] - 4;
      reihen.push({ s: i * ds, us: Array.from({ length: W.jeReihe }, (_, j) => -b + (2 * b * j) / (W.jeReihe - 1)) });
      break;
    }
  }
  return reihen.sort((a, b) => a.s - b.s);
}

// je Stützstelle: 1 = Schutzzone (kein Treffer), 2 = Item-Schub endet: Magnet/Röhre und Kuppen kurz vor einer Lücke (dort hob der
// Phasen-Turbo den Gleiter 37 m hoch aus, er segelte, verlor Tempo und setzte an der Schluchtkante auf → Absturz)
export function schutzKarte(bahn, W = WAFFEN) {
  const N = bahn.N, k = new Uint8Array(N), weit = Math.ceil(W.schutzVorSprung / bahn.ds);
  const { laengs } = kruemmungen(bahn), kw = Math.ceil(W.kuppe.vorLuecke / bahn.ds), kf = Math.ceil(W.kuppe.frueher / bahn.ds);
  for (let i = 0; i < N; i++) {
    const f = bahn.flags[i];
    if (f & SCHUTZ) k[i] |= 1;
    if (f & (F_MAGNET | F_ROEHRE)) k[i] |= 2;
    if (!(f & F_LUECKE) || (bahn.flags[(i - 1 + N) % N] & F_LUECKE)) continue;
    for (let d = 1; d <= weit; d++) k[(i - d + N) % N] |= 1;
    for (let d = weit; d <= kw; d++) if (laengs[(i - d + N) % N] < W.kuppe.ab) for (let e = 0; e <= kf; e++) k[(i - d - e + 2 * N) % N] |= 2;
  }
  return k;
}

export class Waffen {
  constructor(rennen, opt = {}) {
    this.r = rennen; this.bahn = rennen.bahn; this.seed = opt.seed ?? 1; this.tab = tabelle(opt.tabelle || 'hb');
    this.karte = schutzKarte(this.bahn);
    this.boxen = [];
    for (const [k, r] of boxReihen(this.bahn).entries()) for (const u of r.us) this.boxen.push({ s: r.s, u, reihe: k, pause: 0 });
    this.minen = []; this.geschosse = []; this.nr = 0; this.minenStand = 0;
    this.zaehler = { gezogen: 0, benutzt: 0, explosionen: 0, dreher: 0, abgewehrt: 0, emp: 0 };
    this.st = rennen.alle.map((t) => ({ item: null, stueck: 0, roulette: 0, nummer: 0, halt: 0, schutz: 0, schild: 0, phase: 0, feuerAlt: false,
      schub: false, sAlt: t.g.s, z: itemZufall(this.seed + 77, t.k, 0), geduld: 0, sicht: [], sichtStand: -1, explodiert: false }));
  }

  // gerichteter Abstand auf der Runde (b − a), −L/2 … L/2
  ab(a, b) { const L = this.bahn.L; let d = (b - a) % L; if (d < -L / 2) d += L; else if (d > L / 2) d -= L; return d; }
  zone(s) { const N = this.bahn.N; return this.karte[((Math.floor(s / this.bahn.ds) % N) + N) % N]; }
  verwundbar(t) { const w = this.st[t.k]; return !t.ziel && t.g.zustand === 'fahrt' && t.g.boden && w.schutz <= 0 && w.phase <= 0 && !(this.zone(t.g.s) & 1); }

  // vor dem Physik-Schritt: Feuer-Taste (Mensch) bzw. KI-Entscheidung
  eingabe(t, ein, dt) {
    const w = this.st[t.k];
    let feuer;
    if (t.pilot) { feuer = w.item !== null && this.kiWill(t, w, dt); }
    else { const an = !!ein.feuer; feuer = an && !w.feuerAlt; w.feuerAlt = an; }
    if (feuer) this.benutze(t);
  }

  // KI: Gleiter + gesehene Minen als Hindernisse (Liste nur neu, wenn sich die Minen geändert haben)
  hindernisse(t) {
    if (!this.minen.length) return this.r.gleiter;
    const w = this.st[t.k];
    if (w.sichtStand !== this.minenStand) {
      w.sichtStand = this.minenStand; w.sicht.length = 0;
      for (const g of this.r.gleiter) w.sicht.push(g);
      const p = SICHT[t.pilot && t.pilot.profil.name] ?? 0.6;
      for (const m of this.minen) if (m.von !== t.k && itemZufall(this.seed + 13, t.k, m.id)() < p) w.sicht.push(m);
    }
    return w.sicht;
  }

  naechster(t, richtung, weit) {   // nächster Gegner voraus (+1) / dahinter (−1)
    let best = null, bd = weit;
    for (const o of this.r.alle) {
      if (o === t || o.ziel || o.g.zustand !== 'fahrt') continue;
      const d = this.ab(t.g.s, o.g.s) * richtung;
      if (d > 0 && d < bd) { bd = d; best = o; }
    }
    return best;
  }
  gerade(t, weit, faktor) {
    for (let k = 0; k <= weit; k += 20) {
      if (this.zone(t.g.s + k)) return false;
      if (k <= 300 && t.pilot.zielBei && t.pilot.zielBei(t.g.s + k) < GLEITER.vmax * faktor) return false;
    }
    return true;
  }
  kiWill(t, w, dt) {
    w.halt += dt;
    const g = t.g;
    if (w.halt < WAFFEN.kiWarten + w.geduld || g.zustand !== 'fahrt' || !g.boden || t.ziel) return false;
    const lang = w.halt > 12;
    switch (w.item) {
      case 'boostZelle': case 'dreifachZelle': case 'ueberladung': case 'phasenTurbo': return g.boost < 0.05 && this.gerade(t, lang ? 350 : 600, lang ? 1.0 : 1.15);
      case 'mine': { if (this.zone(g.s) & 1) return false; const o = this.naechster(t, -1, 70); return !!o || w.halt > 9; }
      case 'schildLadung': return w.halt > 5 || this.verfolger(t.k) < 160;
      case 'pulsSchuss': { const o = this.naechster(t, 1, 80); return (!!o && Math.abs(o.g.u - g.u) < 3 && !(this.zone(o.g.s) & 1)) || lang; }
      case 'lenkrakete': return !!this.naechster(t, 1, 350) || lang;
      case 'spitzenjaeger': case 'empWelle': return t.platz > 1 || lang;
      default: return true;
    }
  }

  // Abstand des nächsten Geschosses, das Fahrer k verfolgt (Warnung im HUD, KI-Schild), sonst Infinity
  verfolger(k) {
    let best = Infinity; const s = this.r.alle[k].g.s;
    for (const p of this.geschosse) if (p.ziel === k) { const d = this.ab(p.s, s); if (d > 0 && d < best) best = d; }
    return best;
  }

  benutze(t) {
    const w = this.st[t.k], g = t.g, art = w.item;
    if (!art || w.roulette > 0 || g.zustand !== 'fahrt' || t.ziel) return false;
    const F = WAFFEN;
    if (art === 'mine' && (this.zone(g.s) & 1)) { g.ereignis('waffeNein', 1); return false; }
    switch (art) {
      case 'boostZelle': case 'dreifachZelle': this.schub(w, g, F.zelle); break;
      case 'ueberladung': this.schub(w, g, F.ueberladung); break;
      case 'phasenTurbo': this.schub(w, g, F.phase); w.phase = F.phase[1]; break;
      case 'schildLadung': w.schild = F.schildDauer; break;
      case 'mine': this.minen.push({ id: 1000 + this.nr++, zustand: 'fahrt', s: this.runde(g.s - 6), u: g.u, tempo: 0, von: t.k, t: 0 }); this.minenStand++; break;
      case 'empWelle': for (const o of this.r.alle) if (o !== t && !o.ziel && this.st[o.k].phase <= 0) {
        const wo = this.st[o.k];
        if (wo.schild > 0) { wo.schild = 0; o.g.ereignis('schildWeg', 1); this.zaehler.abgewehrt++; continue; }
        o.g.emp = F.empDauer; o.g.ereignis('emp', 1, { von: t.k }); this.zaehler.emp++;
      } break;
      default: {
        const vor = Math.max(20, g.v.x * g.q.T.x + g.v.y * g.q.T.y + g.v.z * g.q.T.z), quer = g.v.x * g.q.Ls.x + g.v.y * g.q.Ls.y + g.v.z * g.q.Ls.z;
        const p = { id: 5000 + this.nr++, art, von: t.k, ziel: -1, s: this.runde(g.s + 5), u: g.u, v: vor + F.puls.plus, du: art === 'pulsSchuss' ? quer : 0, t: 0 };
        if (art === 'lenkrakete') { const o = this.naechster(t, 1, F.rakete.reichweite); p.ziel = o ? o.k : -1; }
        if (art === 'spitzenjaeger') { let o = null; for (const x of this.r.alle) if (x !== t && !x.ziel && (!o || x.platz < o.platz)) o = x; p.ziel = o ? o.k : -1; }
        this.geschosse.push(p);
      }
    }
    g.ereignis('feuer', 1, { item: art }); this.zaehler.benutzt++;
    if (--w.stueck <= 0) { w.item = null; w.stueck = 0; }
    w.halt = 0;
    return true;
  }
  runde(s) { const L = this.bahn.L; return ((s % L) + L) % L; }
  schub(w, g, [gewinn, dauer]) { g.boost = Math.min(BOOST.deckel, Math.max(g.boost, gewinn)); g.boostZeit = Math.max(g.boostZeit, dauer); w.schub = true; }

  // Treffer: hart = Explosion (Rakete, Mine, Spitzenjäger), sonst Dreher (Puls)
  triff(t, von, hart) {
    const w = this.st[t.k];
    if (w.schild > 0) { w.schild = 0; w.schutz = 1; t.g.ereignis('schildWeg', 1); this.zaehler.abgewehrt++; return; }
    if (hart) { t.g.explodiere(von); w.explodiert = true; this.zaehler.explosionen++; w.item = null; w.stueck = 0; w.roulette = 0; }
    else { t.g.treffer(1); this.zaehler.dreher++; }
    w.schutz = t.spieler ? WAFFEN.schutzMensch : WAFFEN.schutz;
    if (von >= 0 && von !== t.k) this.r.alle[von].g.ereignis('abschuss', 1, { wen: t.k, hart });
  }

  schritt(dt) {
    const F = WAFFEN, alle = this.r.alle;
    for (const b of this.boxen) if (b.pause > 0) b.pause -= dt;
    for (const t of alle) {
      const w = this.st[t.k], g = t.g;
      if (g.zustand === 'fahrt') { if (w.schutz > 0) w.schutz -= dt; w.explodiert = false; }   // Schutz läuft erst ab dem Respawn
      g.empFrei = g.emp > 0 && !!(this.zone(g.s) & 1);
      if (w.schild > 0) w.schild -= dt;
      if (w.phase > 0) w.phase -= dt;
      // Item-Schub endet vor Magnet-/Röhren-Passagen (dort hebt der Gleiter über ~110 m/s ab); Pads bleiben unberührt
      if (w.schub) { if (g.boost <= 0) w.schub = false; else if ((this.zone(g.s) | this.zone(g.s + g.tempo * 1.2)) & 2) { g.boostZeit = Math.min(g.boostZeit, 0.01); w.schub = false; } }
      if (w.roulette > 0) { w.roulette -= dt; if (w.roulette <= 0) this.ziehen(t, w); }
      const d = this.ab(w.sAlt, g.s);
      if (g.zustand === 'fahrt' && !t.ziel && w.item === null && w.roulette <= 0 && d > 0 && d < 20 && g.h < 4) {
        for (const b of this.boxen) {
          if (b.pause > 0 || Math.abs(b.u - g.u) > F.radius) continue;
          const v = this.ab(w.sAlt, b.s);
          if (v <= 0 || v > d) continue;
          b.pause = F.boxPause; w.roulette = F.roulette; g.ereignis('itemBox', 1); break;
        }
      }
      w.sAlt = g.s;
    }
    this.minenSchritt(dt); this.geschossSchritt(dt);
  }

  ziehen(t, w) {
    w.item = ziehe(t.platz, itemZufall(this.seed, t.k, w.nummer++), this.tab, alleFahrer(this.r)); w.stueck = EINZEL[w.item] || 1;
    w.halt = 0; w.geduld = w.z() * 1.5 + (t.pilot && t.pilot.profil.name === 'Leicht' ? 2 : 0);
    this.zaehler.gezogen++; t.g.ereignis('item', 1, { item: w.item });
  }

  minenSchritt(dt) {
    const F = WAFFEN;
    for (let i = this.minen.length - 1; i >= 0; i--) {
      const m = this.minen[i]; m.t += dt;
      let weg = m.t > F.mineLeben;
      if (!weg && m.t > F.mineScharf) for (const t of this.r.alle) {
        if (Math.abs(this.ab(m.s, t.g.s)) > 3 || Math.abs(m.u - t.g.u) > F.mineRadius || t.g.h > 3 || !this.verwundbar(t)) continue;
        this.triff(t, m.von, true); weg = true; break;
      }
      // Minen räumen Verfolger ab: Geschoss und Mine heben sich auf
      if (!weg) for (let j = this.geschosse.length - 1; j >= 0; j--) {
        const p = this.geschosse[j];
        if (Math.abs(this.ab(m.s, p.s)) < 4 && Math.abs(m.u - p.u) < 2.2) { this.geschosse.splice(j, 1); weg = true; break; }
      }
      if (weg) { this.minen.splice(i, 1); this.minenStand++; }
    }
  }

  geschossSchritt(dt) {
    const F = WAFFEN, b = this.bahn, N = b.N;
    for (let j = this.geschosse.length - 1; j >= 0; j--) {
      const p = this.geschosse[j]; p.t += dt;
      const z = p.ziel >= 0 ? this.r.alle[p.ziel] : null;
      const leben = p.art === 'pulsSchuss' ? F.puls.leben : p.art === 'lenkrakete' ? F.rakete.leben : F.jaeger.leben;
      let weg = p.t > leben;
      if (z && z.ziel) p.ziel = -1;
      if (z && p.ziel >= 0) {
        const d = this.ab(p.s, z.g.s), quer = p.art === 'spitzenjaeger' ? F.jaeger.quer : F.rakete.quer;
        p.v = p.art === 'spitzenjaeger' ? F.jaeger.v : Math.max(F.rakete.min, z.g.tempo + F.rakete.plus);
        if (d > 0 && d < 14 && !this.verwundbar(z)) { p.v = Math.min(p.v, z.g.tempo); p.t += dt; }   // Schutzzone: dranbleiben, Zeit läuft doppelt
        if (d < 250) p.du = Math.max(-quer, Math.min(quer, (z.g.u - p.u) * 4)); else p.du = 0;
        if (d < -15 && p.art === 'lenkrakete') p.ziel = -1;   // vorbei
      } else if (p.art !== 'pulsSchuss') p.du = 0;
      p.s = this.runde(p.s + p.v * dt); p.u += p.du * dt;
      const i = ((Math.floor(p.s / b.ds) % N) + N) % N, gr = spurGrenzen(b, i, p.u, 0.8, 0, _gr);
      if (p.u < gr[0]) { p.u = gr[0]; p.du = Math.abs(p.du); } else if (p.u > gr[1]) { p.u = gr[1]; p.du = -Math.abs(p.du); }   // Puls prallt ab
      if (!weg) for (const t of this.r.alle) {
        if (t.k === p.von && p.t < 1.5) continue;
        if (p.art === 'spitzenjaeger' && t.k !== p.ziel) continue;   // fliegt an allen anderen vorbei
        if (Math.abs(this.ab(p.s, t.g.s)) > F.trefferL || Math.abs(p.u - t.g.u) > F.trefferQ || t.g.h > 4 || !this.verwundbar(t)) continue;
        this.triff(t, p.von, p.art !== 'pulsSchuss'); weg = true; break;
      }
      if (weg) this.geschosse.splice(j, 1);
    }
  }
}

function alleFahrer(r) { return r.alle.length; }
const _gr = [0, 0];
