// Bild zu den Waffen (game/waffen.js): Item-Boxen, Minen, Geschosse, Schilde, Explosionen.
// Je Art ein InstancedMesh (zusammen 7 Draw-Calls), keine Lichter, keine Objekte je Schuss (Handy-Budget). Leuchtfarben > 1 für Bloom.
import * as THREE from 'three';
import { rahmenBei } from '../track/bahn.js';

const LEUCHT = (r, g, b, deck = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), transparent: true, opacity: deck, blending: THREE.AdditiveBlending, depthWrite: false });
// deckend statt additiv: vor der hellen Bahn bliebe additives Rot/Orange weiß
const FEST = (r, g, b) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b) });
const GESCHOSS = { pulsSchuss: [0.05, 0.9, 1.3], lenkrakete: [1.5, 0.42, 0.02], spitzenjaeger: [0.25, 1.4, 0.05] };
const MAX = { boxen: 48, minen: 40, geschosse: 24, schilde: 16 }, KNALL = 8, KNALL_ZEIT = 0.7;

export class WaffenBild {
  constructor(scene, funken) {
    this.funken = funken; this.gruppe = new THREE.Group(); this.gruppe.visible = false; scene.add(this.gruppe);
    const inst = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, n); m.frustumCulled = false; m.count = 0; this.gruppe.add(m); return m; };
    // Item-Box: dunkler Kern + Leuchtrahmen (zwölf Kanten als dünne Quader in einer Geometrie)
    this.kern = inst(new THREE.BoxGeometry(1.5, 1.5, 1.5), LEUCHT(0.55, 0.3, 0.0, 0.6), MAX.boxen);
    this.rahmen = inst(kanten(2.1, 0.2), FEST(1.5, 0.95, 0.03), MAX.boxen);
    this.minen = inst(new THREE.IcosahedronGeometry(1.0, 0), FEST(0.06, 0.0, 0.01), MAX.minen);
    this.dornen = inst(new THREE.IcosahedronGeometry(1.4, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.03, 0.02), wireframe: true }), MAX.minen);
    this.geschosse = inst(new THREE.OctahedronGeometry(0.6, 0), FEST(1, 1, 1), MAX.geschosse);
    this.schilde = inst(new THREE.IcosahedronGeometry(2.1, 1), Object.assign(LEUCHT(1, 1, 1, 0.3), { wireframe: true }), MAX.schilde);
    this.knaelle = inst(new THREE.IcosahedronGeometry(1, 3), LEUCHT(1, 1, 1, 0.22), KNALL);
    this.knall = []; this.zeit = 0;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._c = new THREE.Color();
    this._x = new THREE.Vector3(); this._y = new THREE.Vector3(); this._z = new THREE.Vector3(); this._d = new THREE.Quaternion(); this._oben = new THREE.Vector3(0, 1, 0);
    this.boxLage = null; this.bahn = null; this.abfrage = undefined;
  }

  // neues Rennen: Box-Plätze einmal ausrechnen (waffen = null → alles aus)
  setze(waffen) {
    this.w = waffen; this.gruppe.visible = !!waffen; this.knall.length = 0; this.boxLage = null;
    if (!waffen) return;
    this.boxLage = waffen.boxen.slice(0, MAX.boxen).map((b) => { const q = new THREE.Quaternion(), p = new THREE.Vector3(); this.lage(waffen.bahn, b.s, b.u, 1.6, p, q); return { p, q }; });
  }

  lage(bahn, s, u, h, p, q) {
    const r = this.abfrage ? rahmenBei(bahn, s, this.abfrage) : (this.abfrage = rahmenBei(bahn, s));
    p.set(r.P.x + r.Ls.x * u + r.Us.x * h, r.P.y + r.Ls.y * u + r.Us.y * h, r.P.z + r.Ls.z * u + r.Us.z * h);
    this._x.set(r.Ls.x, r.Ls.y, r.Ls.z); this._y.set(r.Us.x, r.Us.y, r.Us.z); this._z.crossVectors(this._x, this._y).normalize();
    this._x.crossVectors(this._y, this._z).normalize();
    q.setFromRotationMatrix(this._m.makeBasis(this._x, this._y, this._z));
  }

  // Explosion an einem Gleiter: Lichtkugel + Funkenregen; nah = Anteil der Funken (weit weg weniger)
  explodiere(g, nah = 1, eigen = false) {
    if (this.knall.length >= KNALL) this.knall.shift();
    this.knall.push({ p: new THREE.Vector3(g.p.x, g.p.y, g.p.z), t: 0, gr: eigen ? 1.2 : 6, hell: eigen ? 0.25 : 1 });   // eigener Treffer: klein und gedämpft, die Bahn bleibt sichtbar
    this.funken.spruehe(g.p, g.v, Math.round((eigen ? 40 : 80) * nah), 46, [1.9, 0.6, 0.05]);
    this.funken.spruehe(g.p, g.v, Math.round((eigen ? 20 : 40) * nah), 26, [1.6, 0.15, 0.03]);
  }

  update(dt, alle, ruhig = false) {
    const W = this.w; if (!W) return;
    this.zeit += dt; const t = this.zeit, m = this._m, s = this._s, p = this._p, q = this._q;
    let n = 0;
    this._d.setFromAxisAngle(this._oben, t * 1.6);
    for (let i = 0; i < this.boxLage.length; i++) {
      const b = W.boxen[i]; if (b.pause > 0.25) continue;
      const k = b.pause > 0 ? 1 - b.pause / 0.25 : 1, L = this.boxLage[i];
      m.compose(L.p, q.copy(L.q).multiply(this._d), s.setScalar(k)); this.kern.setMatrixAt(n, m); this.rahmen.setMatrixAt(n, m); n++;
    }
    fertig(this.kern, n); fertig(this.rahmen, n);
    n = 0;
    for (const x of W.minen) {
      if (n >= MAX.minen) break;
      this.lage(W.bahn, x.s, x.u, 1.3, p, q);
      m.compose(p, q.multiply(this._d), s.setScalar(ruhig ? 1.1 : 1 + 0.18 * Math.sin(t * 9 + x.id)));
      this.minen.setMatrixAt(n, m); this.dornen.setMatrixAt(n++, m);
    }
    fertig(this.minen, n); fertig(this.dornen, n);
    n = 0;
    for (const x of W.geschosse) {
      if (n >= MAX.geschosse) break;
      this.lage(W.bahn, x.s, x.u, 1.3, p, q);
      const f = GESCHOSS[x.art];
      this.geschosse.setColorAt(n, this._c.setRGB(f[0], f[1], f[2]));
      this.geschosse.setMatrixAt(n++, m.compose(p, q, s.set(1.5, 1.5, x.art === 'pulsSchuss' ? 4 : 6.5)));
      if (dt > 0) this.funken.spruehe(p, NULL, 2, 5, f);
    }
    fertig(this.geschosse, n);
    n = 0;
    for (const f of alle) {
      const w = W.st[f.k], g = f.g;
      if (n >= MAX.schilde || g.zustand !== 'fahrt') continue;
      const phase = w.phase > 0, emp = g.emp > 0, schutz = w.schutz > 0;
      if (!phase && !emp && !schutz && w.schild <= 0) continue;
      if (phase) this._c.setRGB(2.4, 1.9, 0.4); else if (w.schild > 0) this._c.setRGB(0.4, 2.0, 2.6); else if (emp) this._c.setRGB(1.5, 0.4, 2.6); else this._c.setRGB(0.5, 0.6, 0.8);
      this.schilde.setColorAt(n, this._c);
      p.set(g.p.x, g.p.y, g.p.z);
      this.schilde.setMatrixAt(n++, m.compose(p, q.setFromAxisAngle(this._oben, t), s.setScalar(ruhig ? 1 : 1 + 0.05 * Math.sin(t * 14 + f.k))));
    }
    fertig(this.schilde, n);
    n = 0;
    for (let i = this.knall.length - 1; i >= 0; i--) { const k = this.knall[i]; k.t += dt; if (k.t > KNALL_ZEIT) this.knall.splice(i, 1); }
    for (const k of this.knall) {
      const a = k.t / KNALL_ZEIT, h = (1 - a) ** 2 * (ruhig ? 0.45 : 1) * k.hell;
      this.knaelle.setColorAt(n, this._c.setRGB(1.8 * h, 0.6 * h, 0.06 * h));
      this.knaelle.setMatrixAt(n++, m.compose(k.p, q.identity(), s.setScalar(1.2 + k.gr * Math.sqrt(a))));
    }
    fertig(this.knaelle, n);
  }

  // Vorwärmen (main.js): je Art ein Exemplar vor der Menü-Kamera, damit die Shader vor dem Start fertig sind
  waerme(p) {
    this.gruppe.visible = true; this._m.makeTranslation(p.x, p.y, p.z);
    for (const o of this.gruppe.children) { o.setMatrixAt(0, this._m); if (o === this.geschosse || o === this.schilde || o === this.knaelle) o.setColorAt(0, this._c.setRGB(1, 1, 1)); fertig(o, 1); }
  }
  waermeEnde() { if (!this.w) this.gruppe.visible = false; }
}

const NULL = { x: 0, y: 0, z: 0 };
function fertig(o, n) { o.count = n; o.visible = n > 0; if (n) { o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true; } }

// zwölf Würfelkanten als eine Geometrie
function kanten(a, d) {
  const pos = [], idx = [], h = a / 2;
  const quader = (cx, cy, cz, x, y, z) => {
    const g = new THREE.BoxGeometry(x, y, z), o = pos.length / 3, P = g.attributes.position;
    for (let i = 0; i < P.count; i++) pos.push(P.getX(i) + cx, P.getY(i) + cy, P.getZ(i) + cz);
    for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + o);
    g.dispose();
  };
  for (const i of [-h, h]) for (const j of [-h, h]) { quader(0, i, j, a + d, d, d); quader(i, 0, j, d, a - d, d); quader(i, j, 0, d, d, a - d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return g;
}
