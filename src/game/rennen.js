// Rennen: Startaufstellung, Countdown, Rundenzähler, Rangliste, Zieleinlauf, Gleiter-Gleiter-Stöße (rein, Node-testbar).
// Die Physik läuft für alle Teilnehmer im selben festen Schritt; KI-Teilnehmer holen ihre Eingaben vom Pilot, der Spieler
// liefert sie von außen (Eingabe + Fahrhilfe). Fortschritt = gefahrene Bogenlänge (Rückwärtsfahren zählt negativ),
// daher kein Abkürzen über den Start/Ziel-Strich.
// Fahrgefühl (Datenblatt): Start-Boost im Fenster um Grün (Überdrehen = Stotterer), Stöße nach Stoßgewicht der Klasse,
// Gummiband gegen den besten Menschen (ai/gummiband.js).
import { Gleiter } from '../physics/gleiter.js';
import { GEFUEHL, startWertung } from '../physics/fahrgefuehl.js';
import { gummiband } from '../ai/gummiband.js';
import { Waffen } from './waffen.js';
import { VORLAGE, SPIEL, BOOST, SOG, GLEITER } from '../config.js';

export const START = { reihe: 22, quer: 5.5, vorStrich: 12, countdown: 3 };

export class Rennen {
  // teilnehmer: [{ name, pilot (oder null = Spieler), farbe, klasse, spieler (true = Mensch, auch wenn ein Autopilot fährt) }]
  constructor(bahn, teilnehmer, opt = {}) {
    this.bahn = bahn;
    this.runden = opt.runden || 3;
    this.zeit = 0;
    this.phase = opt.ohneCountdown ? 'rennen' : 'countdown';
    this.countdown = opt.ohneCountdown ? 0 : START.countdown;
    this.zielReihenfolge = [];
    this.gummiStaerke = opt.gummiband ?? GEFUEHL.gummiband;
    this.alle = teilnehmer.map((t, k) => {
      const reihe = Math.floor(k / 2), seite = k % 2 ? -1 : 1;
      const abstand = START.vorStrich + reihe * START.reihe;
      const s = bahn.L - abstand;
      const spieler = t.spieler ?? !t.pilot;
      const g = new Gleiter(bahn, { id: k, s, u: seite * START.quer, v0: 0, klasse: t.klasse, ki: !spieler });
      return {
        k, name: t.name || `Fahrer ${k + 1}`, farbe: t.farbe, pilot: t.pilot || null, spieler, klasse: g.klasse,
        g, fortschritt: -abstand, sAlt: g.s, runde: 0, rundenStart: 0, rundenZeiten: [], beste: Infinity,
        ziel: null, platz: k + 1, start: { dauer: 0, tipp: null, alt: false, gewertet: false, staerke: 0, drehzahl: null }, warVor: false,
      };
    });
    this.gleiter = this.alle.map((t) => t.g);
    // Items und Waffen (Phase 2) nur auf Wunsch: opt.waffen = { seed, tabelle }; ohne = reines Rennen wie bis 0.1.19
    this.waffen = opt.waffen ? new Waffen(this, opt.waffen) : null;
    this.paarPause = new Map();   // Gleiter-Paar → Schritte ohne neuen Stoß-Impuls (weicher Stoß)
    this.paarLetzt = new Map();   // Gleiter-Paar → Rennzeit des letzten Stoßes (Folge-Stöße ohne Ton/Kamera)
    // fliegender Start (Abnahme, ?at=): kein Start-Boost-Fenster, nichts zu werten
    if (opt.ohneCountdown) for (const t of this.alle) t.start.gewertet = true;
  }

  get spieler() { return this.alle.find((t) => t.spieler) || null; }

  // ein fester Physik-Schritt; einSpieler = Eingabe des Spielers (nach Fahrhilfe)
  // startSpieler (optional): Gas des Spielers nur für die Start-Wertung (z. B. ohne Auto-Gas der Fahrhilfe)
  schritt(dt, einSpieler, startSpieler = null) {
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      this.startGas(dt, -Math.max(0, this.countdown), startSpieler || einSpieler);
      if (this.countdown <= 0) {
        this.phase = 'rennen'; this.countdown = 0;
        // Drehzahl-Band (P1b, analoger Gas-Abzug): bei Grün im Band = voller Start-Boost, darüber Stotterer; Drehzahl halten
        // ist hier gewollt – die Dauergas-Regel gilt dann nicht
        const S = VORLAGE.start, d = startSpieler && startSpieler.drehzahl;
        const sp = this.spieler;
        if (S.band && sp && !sp.start.gewertet && typeof d === 'number') {
          sp.start.gewertet = true; sp.start.drehzahl = d;
          if (d >= S.lo && d <= S.hi) { sp.g.padBoost(); sp.g.statistik.startboost++; sp.g.ereignis('startboost', 1, { band: true }); }
          else if (d > S.hi) { sp.g.stotter = S.stotterer; sp.g.ereignis('stotterer', 1, { band: true }); }
        }
        // Überdrehen: zu langes Dauergas vor Grün → Triebwerks-Stotterer
        for (const t of this.alle) if (!t.start.gewertet && startWertung(null, t.start.dauer) === 'stotterer') { t.g.stotter = GEFUEHL.stotterer; t.start.gewertet = true; t.g.ereignis('stotterer', 1); }
      }
      return;
    }
    this.zeit += dt;
    if (this.zeit <= GEFUEHL.startfenster / 2 + 1e-9) this.startGas(dt, this.zeit, startSpieler || einSpieler);
    else this.startBoost();
    if (this.gummiStaerke > 0) gummiband(this, this.gummiStaerke);
    this.windschatten(dt);
    for (const t of this.alle) {
      let ein;
      if (t.ziel && t.spieler && !einSpieler && !t.pilot) ein = AUS;
      else if (t.pilot && !(t.spieler && einSpieler)) ein = t.pilot.steuer(t.g, dt, this.waffen ? this.waffen.hindernisse(t) : this.gleiter);
      else ein = einSpieler || AUS;
      if (this.waffen) this.waffen.eingabe(t, ein, dt);
      t.g.schritt(dt, ein);
      if (t.pilot && !t.spieler) this.kiFest(t, dt);
    }
    this.stoesse();
    this.fortschritt();
    if (this.waffen) this.waffen.schritt(dt);
    this.revancheSchritt();
  }

  // P3: KI steckt fest (an der Bande hängen geblieben, rückwärts, < 20 m/s länger als 2,5 s) → Reset wie der Spieler-Knopf
  kiFest(t, dt) {
    const g = t.g;
    if (g.zustand !== 'fahrt' || t.ziel) { g.festT = 0; return; }
    const vor = g.v.x * g.q.T.x + g.v.y * g.q.T.y + g.v.z * g.q.T.z;
    g.festT = vor < 20 ? (g.festT || 0) + dt : 0;
    if (g.festT > 2.5) { g.festT = 0; g.statistik.kiResets = (g.statistik.kiResets || 0) + 1; g.zuruecksetzen(GLEITER.vmax * 0.7); }
  }

  // KI-Revanche (P1b): eine KI „Mittel“/„Profi“, die der Mensch gerade überholt hat (Abstand < naehe m), bekommt für kurze
  // Zeit mehr Höchsttempo/Beschleunigung (Gleiter.revanche); nur offline, nur gegen Menschen
  revancheSchritt() {
    const R = VORLAGE.revanche, sp = this.spieler;
    if (!R.an || SPIEL.online || !sp || sp.ziel) return;
    for (const t of this.alle) {
      if (t === sp || !t.pilot || t.spieler) continue;
      const vor = t.fortschritt > sp.fortschritt;
      if (t.warVor && !vor && sp.fortschritt - t.fortschritt < R.naehe && ['Mittel', 'Profi'].includes(t.pilot.profil.name) && !t.ziel) {
        t.g.revanche = R.dauer; t.g.ereignis('revanche', 1); t.g.statistik.revanchen = (t.g.statistik.revanchen || 0) + 1;
      }
      t.warVor = vor;
    }
  }

  // Windschatten (P3): je Gleiter der nächste Vordermann im Kegel (±SOG.quer m quer, SOG.min…SOG.max m voraus, beide in
  // Fahrt); Ausscheren = der bisherige Vordermann ist noch nah (−3 … max+5 m), aber seitlich außerhalb des Kegels
  windschatten(dt) {
    if (SOG.staerke <= 0) return;
    const a = this.gleiter, L = this.bahn.L;
    for (const g of a) {
      if (g.zustand !== 'fahrt') { g.windschatten(dt, false, 0, -1, false); continue; }
      let best = -1, bestD = Infinity;
      for (let j = 0; j < a.length; j++) {
        const o = a[j]; if (o === g || o.zustand !== 'fahrt') continue;
        let ds = o.s - g.s; if (ds < -L / 2) ds += L; else if (ds > L / 2) ds -= L;
        if (ds >= SOG.min && ds <= SOG.max && ds < bestD && Math.abs(o.u - g.u) < SOG.quer) { best = j; bestD = ds; }
      }
      let seitlich = false;
      if (best < 0 && g.sogVor >= 0) {
        const o = a[g.sogVor];
        let ds = o.s - g.s; if (ds < -L / 2) ds += L; else if (ds > L / 2) ds -= L;
        seitlich = o.zustand === 'fahrt' && ds > -3 && ds < SOG.max + 5 && Math.abs(o.u - g.u) >= SOG.quer;
      }
      const nah = best >= 0 ? 1 - (1 - SOG.fern) * (bestD - SOG.min) / (SOG.max - SOG.min) : 0;
      g.windschatten(dt, best >= 0, nah, best, seitlich);
    }
  }

  // Start-Boost: Gas-Flanken um Grün mitschreiben (Spieler = Eingabe, KI/Autopilot = Start-Tipp des Piloten)
  startGas(dt, rel, einSpieler) {
    for (const t of this.alle) {
      const an = t.pilot && !(t.spieler && einSpieler) ? t.pilot.startGas(rel) > 0.5 : !!(einSpieler && einSpieler.gas > 0.5);
      const st = t.start;
      if (an && !st.alt) st.tipp = rel;
      st.dauer = an && rel <= 0 ? st.dauer + dt : (rel <= 0 ? 0 : st.dauer);
      st.alt = an;
    }
  }
  startBoost() {
    for (const t of this.alle) {
      const st = t.start;
      if (st.gewertet) continue;
      st.gewertet = true;
      if (VORLAGE.start.grad) {
        // abgestuft (P1b): Stärke nach Abstand zum Idealpunkt vor Grün
        const k = startStaerke(st.tipp);
        st.staerke = k;
        if (k > 0) { t.g.padBoost(BOOST.gewinn * k); t.g.statistik.startboost++; t.g.ereignis('startboost', k); }
      } else if (startWertung(st.tipp, 0) === 'boost') { t.g.padBoost(); t.g.statistik.startboost++; t.g.ereignis('startboost', 1); }
    }
  }

  fortschritt() {
    const L = this.bahn.L;
    for (const t of this.alle) {
      const g = t.g;
      let d = g.s - t.sAlt;
      if (d < -L / 2) d += L; else if (d > L / 2) d -= L;
      t.sAlt = g.s;
      // Respawn springt nach einem Sprung-Absturz hinter die Lücke: zählt (der Gleiter wäre dort gelandet)
      const resp = (g.respawns || 0) !== (t.respawnsAlt || 0);
      t.respawnsAlt = g.respawns || 0;
      if (Math.abs(d) > 80 && !resp) continue;
      t.fortschritt += d;
      // manueller Energie-Boost (P1b) ab Runde 2, bei 1-Runden-Rennen ab der Hälfte
      g.boostFrei = this.runden > 1 ? t.runde >= VORLAGE.energie.abRunde - 1 : t.fortschritt >= L / 2;
      const r = Math.floor(t.fortschritt / L);
      if (r > t.runde && r >= 1) {
        const rz = this.zeit - t.rundenStart;
        t.rundenZeiten.push(rz); t.beste = Math.min(t.beste, rz);
        t.rundenStart = this.zeit; t.runde = r;
        g.ereignis('runde', 1, { runde: r, zeit: rz });
        if (r >= this.runden && !t.ziel) {
          t.ziel = { zeit: this.zeit, platz: this.zielReihenfolge.length + 1 };
          this.zielReihenfolge.push(t);
          g.ereignis('ziel', 1, { platz: t.ziel.platz });
        }
      }
    }
    // Rangliste: Ziel nach Reihenfolge, sonst nach Fortschritt. P3: feste Liste, an Ort und Stelle sortiert (240× je Sekunde –
    // vorher je Schritt eine neue Liste + Vergleichsfunktion = ständige Speicherbereinigung)
    const sortiert = this.rangliste && this.rangliste.length === this.alle.length ? this.rangliste : this.alle.slice();
    sortiert.sort(rangVergleich);
    for (let i = 0; i < sortiert.length; i++) sortiert[i].platz = i + 1;
    this.rangliste = sortiert;
    if (this.alle.every((t) => t.ziel) || (this.spieler && this.spieler.ziel && this.phase === 'rennen' && this.alleKiNachZiel())) this.phase = 'ziel';
  }

  alleKiNachZiel() { return this.alle.every((t) => t.ziel || t.spieler); }

  // Gleiter-Gleiter: weiche Kugeln (Radius ~1,6 m quer / 2,2 m längs), Impulsaustausch entlang der Verbindungslinie.
  // p1c „weich“ (Peter 22.10.: „Zusammenstöße sind sehr hart“ → Rempler = Anstupsen):
  //  • Impuls je Gleiter = stoss (0,42, vorher 0,85) × Annäherungstempo × min(Deckel 2, Gewicht anderer/eigenes), höchstens
  //    stossMax m/s je Kontakt; nur in der Fahrfläche (kein Abheben/Wegdrücken von der Magnet-Bahn)
  //  • verteilt über STOSS_SCHRITTE Physik-Schritte statt eines Schlags, danach kurz Pause für das Paar (nur Trennung)
  //  • Trennung der Überlappung weich (Anteil je Schritt) und in der Fahrfläche
  //  • Drift bricht nur bei kräftigen Stößen ab
  // ?stoss=alt: Verhalten bis 0.1.1 (0,85 / Deckel 3, sofort, volle 3D-Richtung)
  stoesse() {
    const a = this.gleiter, L = this.bahn.L, alt = GEFUEHL.stossModus === 'alt';
    if (!alt) for (const g of a) {
      if (!g.stossN) continue;
      const k = 1 / g.stossN;
      g.v.x += g.stossRest.x * k; g.v.y += g.stossRest.y * k; g.v.z += g.stossRest.z * k;
      g.stossRest.x -= g.stossRest.x * k; g.stossRest.y -= g.stossRest.y * k; g.stossRest.z -= g.stossRest.z * k;
      g.stossN--;
    }
    for (const [key, n] of this.paarPause) { if (n <= 1) this.paarPause.delete(key); else this.paarPause.set(key, n - 1); }
    for (let i = 0; i < a.length; i++) {
      const gi = a[i]; if (gi.zustand !== 'fahrt') continue;
      for (let j = i + 1; j < a.length; j++) {
        const gj = a[j]; if (gj.zustand !== 'fahrt') continue;
        let ds = gj.s - gi.s; if (ds < -L / 2) ds += L; else if (ds > L / 2) ds -= L;
        if (Math.abs(ds) > 6) continue;
        const dx = gj.p.x - gi.p.x, dy = gj.p.y - gi.p.y, dz = gj.p.z - gi.p.z;
        // elliptischer Abstand im Rahmen von gi
        const lv = dx * gi.vor.x + dy * gi.vor.y + dz * gi.vor.z;
        const ll = dx * gi.links.x + dy * gi.links.y + dz * gi.links.z;
        const lo = dx * gi.oben.x + dy * gi.oben.y + dz * gi.oben.z;
        const e = (lv / 4.2) ** 2 + (ll / 2.6) ** 2 + (lo / 1.6) ** 2;
        if (e >= 1) continue;
        let nx, ny, nz, tief = (1 - Math.sqrt(e)) * 1.2;
        if (alt) {
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-3;
          nx = dx / d; ny = dy / d; nz = dz / d;
        } else {
          // Richtung in der Fahrfläche (gemittelte Bahn-Normale der beiden abziehen)
          const ux = gi.q.Us.x + gj.q.Us.x, uy = gi.q.Us.y + gj.q.Us.y, uz = gi.q.Us.z + gj.q.Us.z;
          const ul = Math.hypot(ux, uy, uz) || 1, h = (dx * ux + dy * uy + dz * uz) / ul;
          nx = dx - ux / ul * h; ny = dy - uy / ul * h; nz = dz - uz / ul * h;
          let d = Math.hypot(nx, ny, nz);
          if (d < 1e-3) { nx = gi.links.x; ny = gi.links.y; nz = gi.links.z; d = 1; }
          nx /= d; ny /= d; nz /= d;
          tief *= STOSS.trennung;
        }
        gi.p.x -= nx * tief / 2; gi.p.y -= ny * tief / 2; gi.p.z -= nz * tief / 2;
        gj.p.x += nx * tief / 2; gj.p.y += ny * tief / 2; gj.p.z += nz * tief / 2;
        const key = i * 64 + j;
        if (!alt && this.paarPause.has(key)) continue;
        const rel = (gj.v.x - gi.v.x) * nx + (gj.v.y - gi.v.y) * ny + (gj.v.z - gi.v.z) * nz;
        if (rel < 0) {
          // Impuls je Gleiter = stoss × Relativtempo × (Gewicht des anderen / eigenes), gedeckelt → Leichte fliegen weiter
          const wi = gi.kl.stoss, wj = gj.kl.stoss, D = alt ? 3.0 : GEFUEHL.stossDeckel, k0 = alt ? 0.85 : GEFUEHL.stoss;
          let ki = k0 * -rel * Math.min(D, wj / wi), kj = k0 * -rel * Math.min(D, wi / wj);
          if (!alt) { ki = Math.min(ki, GEFUEHL.stossMax); kj = Math.min(kj, GEFUEHL.stossMax); }
          if (alt) {
            gi.v.x -= nx * ki; gi.v.y -= ny * ki; gi.v.z -= nz * ki;
            gj.v.x += nx * kj; gj.v.y += ny * kj; gj.v.z += nz * kj;
          } else {
            plane(gi, -nx * ki, -ny * ki, -nz * ki); plane(gj, nx * kj, ny * kj, nz * kj);
            this.paarPause.set(key, STOSS.pause);
          }
          gi.schild = Math.max(0, gi.schild - 0.02 * Math.min(D, wj / wi) * Math.min(1, -rel / 20));
          gj.schild = Math.max(0, gj.schild - 0.02 * Math.min(D, wi / wj) * Math.min(1, -rel / 20));
          const st = alt ? Math.min(1, -rel / 15) : Math.min(1, Math.max(ki, kj) / 8);
          // Folge-Stoß desselben Kontakts (< STOSS.folge s nach dem letzten): nur Physik/Messung, kein Ton/Kamera-Ruck –
          // sonst ruckelt die Kamera beim Schleifen ~27× je Sekunde
          const folge = !alt && this.zeit - (this.paarLetzt.get(key) ?? -Infinity) < STOSS.folge;
          this.paarLetzt.set(key, this.zeit);
          gi.ereignis('stoss', st, { mit: gj.id, dv: [-nx * ki, -ny * ki, -nz * ki], rel: -rel, folge });
          gj.ereignis('stoss', st, { mit: gi.id, dv: [nx * kj, ny * kj, nz * kj], rel: -rel, folge });
          if (alt || st > STOSS.driftAb) { gi.drift.abbrechen(); gj.drift.abbrechen(); }
        }
      }
    }
  }

  // Beinahe-Kollision/knappes Überholen erkennen (für Action-Momente): Paare mit kleinem Abstand und hoher Relativfahrt
  knappeDuelle(gSpieler, dist = 4) {
    const L = this.bahn.L, out = [];
    for (const o of this.gleiter) {
      if (o === gSpieler || o.zustand !== 'fahrt') continue;
      let ds = o.s - gSpieler.s; if (ds < -L / 2) ds += L; else if (ds > L / 2) ds -= L;
      if (Math.abs(ds) < 8 && Math.abs(o.u - gSpieler.u) < dist) out.push({ o, ds, du: o.u - gSpieler.u, rel: gSpieler.tempo - o.tempo });
    }
    return out;
  }
}

function rangVergleich(a, b) {
  if (a.ziel && b.ziel) return a.ziel.platz - b.ziel.platz;
  if (a.ziel) return -1; if (b.ziel) return 1;
  return b.fortschritt - a.fortschritt;
}

// Abgestufter Start-Boost (P1b): Tipp-Zeitpunkt relativ zu Grün → Stärke 0…1 (Idealpunkt = 1, Fensterrand = rand)
export function startStaerke(tipp) {
  const S = VORLAGE.start;
  if (tipp == null) return 0;
  const d = Math.abs(tipp - S.ideal);
  return d > S.fenster ? 0 : 1 - (1 - S.rand) * d / S.fenster;
}

// weicher Stoß (p1c): Impuls über `schritte` Physik-Schritte, danach `pause` Schritte kein neuer Impuls für das Paar,
// Trennung der Überlappung je Schritt zum Anteil `trennung`, Drift-Abbruch erst ab Stoß-Stärke `driftAb`, Stöße desselben
// Paars innerhalb `folge` s gelten als Folge-Stöße (kein Ton, kein Kamera-Ruck)
export const STOSS = { schritte: 3, pause: 6, trennung: 0.35, driftAb: 0.35, folge: 0.4 };
// geplanten Impuls (dv) auf den Gleiter legen: wird in STOSS.schritte Schritten ausgezahlt
function plane(g, x, y, z) {
  g.stossRest.x += x; g.stossRest.y += y; g.stossRest.z += z;
  g.stossN = STOSS.schritte;
}

const AUS = { gas: 0, lenk: 0, bremseL: 0, bremseR: 0, nase: 0, rolle: 0 };

// Zeitfahr-/Testhelfer: Rennen mit n KI-Fahrern (Profil je Fahrer) – für das KI-Gate und den Autopiloten
export const TEAMS = [
  { name: 'Vanta', farbe: 0x00e5ff }, { name: 'Kyrie', farbe: 0xff2bd6 }, { name: 'Oszill', farbe: 0xffd400 },
  { name: 'Nadir', farbe: 0x7cff4f }, { name: 'Halcyon', farbe: 0xff6a00 }, { name: 'Ion', farbe: 0x9b5cff },
  { name: 'Ferro', farbe: 0xff3b3b }, { name: 'Quell', farbe: 0xf2f2f2 },
];
