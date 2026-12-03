// Wasser-Simulation für den Viewer.
// Starre Wassermoleküle mit Teilladungen (TIP3P, CHARMM-Variante: kleine Abstoßung auch an H),
// Ionen als feste Ladungen. Bewegung: überdämpfte Langevin-Dynamik (Brownsche Bewegung) –
// keine Trägheit, aber die Verteilung der Lagen ist die richtige (Boltzmann). Einheiten: Å, ps, kcal/mol.
// Ränder: 'kugel' (Tropfen, weiche Kugelwand) oder 'platte' (periodisch in x und z, Boden unten, Oberfläche oben).

const KC = 332.0636;            // Coulomb-Konstante (kcal·Å/(mol·e²))
const QO = -0.834, QH = 0.417;
const SIG_O = 3.1507, EPS_O = 0.1521, SIG_H = 0.4, EPS_H = 0.046;
const RC = 8.0, RC2 = RC * RC;  // Abschneideradius (O–O)
// Lage der Atome im Molekül, bezogen auf den Schwerpunkt (O–H 0,9572 Å, Winkel 104,52°)
const HX = 0.9572 * Math.sin((104.52 / 2) * Math.PI / 180);
const HY0 = 0.9572 * Math.cos((104.52 / 2) * Math.PI / 180);
const COMY = (2 * 1.008 * HY0) / 18.015;
export const SITES = [[0, -COMY, 0], [HX, HY0 - COMY, 0], [-HX, HY0 - COMY, 0]];
const SQ = [QO, QH, QH];
const SSIG = [SIG_O, SIG_H, SIG_H], SEPS = [EPS_O, EPS_H, EPS_H];

// Zufallszahlen (reproduzierbar)
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class WaterSim {
  /**
   * @param {object} o
   *   n       Zahl der Wassermoleküle
   *   rand    { typ: 'kugel', R } oder { typ: 'platte', L, H }  (Platte: Boden y = 0, Breite L in x und z)
   *   ionen   [{ q, sig, eps, p: [x,y,z] }] feste Ionen
   *   T       Temperatur in K
   */
  constructor(o) {
    this.n = o.n;
    this.rand = o.rand;
    this.ionen = o.ionen || [];
    this.T = o.T ?? 300;
    this.Dt = o.Dt ?? 0.23;        // Diffusion, Å²/ps (Wasser bei 25 °C ≈ 0,23)
    this.Dr = o.Dr ?? 0.16;        // Rotationsdiffusion, rad²/ps
    this.rng = mulberry(o.seed ?? 1);
    const n = this.n;
    this.p = new Float64Array(n * 3);      // Schwerpunkt
    this.q = new Float64Array(n * 4);      // Orientierung (x, y, z, w)
    this.s = new Float64Array(n * 9);      // Atomlagen (O, H1, H2), Welt
    this.f = new Float64Array(n * 9);      // Kräfte auf die Atome
    this.tether = new Map();               // i → { y, k } (Schicht festhalten, nur y)
    this.hb = [];                          // Wasserstoffbrücken: [donor i, H-Index 1|2, Akzeptor j (−1−k für Ion k)]
    this.nhb = new Uint8Array(n);
    this.time = 0;
    this.place();
    this.updateSites();
  }

  gauss() {
    let u = 0, v = 0;
    while (u === 0) u = this.rng();
    v = this.rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  // Startlagen: Gitter mit Abstand ≈ 3,1 Å, zufällige Orientierung, nicht in den Ionen
  place() {
    const a = 3.1, r = this.rand, pts = [];
    if (r.typ === 'kugel') {
      const m = Math.ceil(r.R / a) + 1;
      for (let i = -m; i <= m; i++) for (let j = -m; j <= m; j++) for (let k = -m; k <= m; k++) {
        const x = i * a + (k % 2) * 0.4, y = j * a, z = k * a;
        pts.push([x, y, z, x * x + y * y + z * z]);
      }
      pts.sort((u, v) => u[3] - v[3]);
    } else {
      const m = Math.round(r.L / a);
      const aa = r.L / m;
      for (let j = 0; j < 40; j++) for (let i = 0; i < m; i++) for (let k = 0; k < m; k++) {
        pts.push([-r.L / 2 + (i + 0.5) * aa, 1.6 + j * a, -r.L / 2 + (k + 0.5) * aa, j]);
      }
    }
    const ok = pts.filter((pt) => this.ionen.every((io) => Math.hypot(pt[0] - io.p[0], pt[1] - io.p[1], pt[2] - io.p[2]) > 2.6));
    for (let i = 0; i < this.n; i++) {
      const pt = ok[i];
      this.p.set([pt[0], pt[1], pt[2]], i * 3);
      // zufällige Orientierung
      const u1 = this.rng(), u2 = this.rng(), u3 = this.rng();
      const s1 = Math.sqrt(1 - u1), s2 = Math.sqrt(u1);
      this.q.set([s1 * Math.sin(2 * Math.PI * u2), s1 * Math.cos(2 * Math.PI * u2), s2 * Math.sin(2 * Math.PI * u3), s2 * Math.cos(2 * Math.PI * u3)], i * 4);
    }
  }

  updateSites() {
    const { p, q, s } = this;
    for (let i = 0; i < this.n; i++) {
      const x = q[i * 4], y = q[i * 4 + 1], z = q[i * 4 + 2], w = q[i * 4 + 3];
      for (let k = 0; k < 3; k++) {
        const v = SITES[k];
        // v' = q v q*
        const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
        s[i * 9 + k * 3] = p[i * 3] + v[0] + w * tx + (y * tz - z * ty);
        s[i * 9 + k * 3 + 1] = p[i * 3 + 1] + v[1] + w * ty + (z * tx - x * tz);
        s[i * 9 + k * 3 + 2] = p[i * 3 + 2] + v[2] + w * tz + (x * ty - y * tx);
      }
    }
  }

  forces() {
    const { n, s, f } = this;
    const per = this.rand.typ === 'platte' ? this.rand.L : 0;
    f.fill(0);
    const FS = 1 / RC2;
    for (let i = 0; i < n; i++) {
      const oi = i * 9;
      for (let j = i + 1; j < n; j++) {
        const oj = j * 9;
        let dx = s[oi] - s[oj], dy = s[oi + 1] - s[oj + 1], dz = s[oi + 2] - s[oj + 2];
        let sx = 0, sz = 0;
        if (per) {
          if (dx > per / 2) sx = -per; else if (dx < -per / 2) sx = per;
          if (dz > per / 2) sz = -per; else if (dz < -per / 2) sz = per;
          dx += sx; dz += sz;
        }
        if (dx * dx + dy * dy + dz * dz > RC2) continue;
        for (let a = 0; a < 3; a++) {
          const ia = oi + a * 3;
          for (let b = 0; b < 3; b++) {
            const jb = oj + b * 3;
            const rx = s[ia] - s[jb] + sx, ry = s[ia + 1] - s[jb + 1], rz = s[ia + 2] - s[jb + 2] + sz;
            const r2 = rx * rx + ry * ry + rz * rz;
            const ir2 = 1 / r2, ir = Math.sqrt(ir2);
            // Coulomb, verschobene Kraft (geht bei RC stetig auf 0)
            let fr = KC * SQ[a] * SQ[b] * (ir2 - FS) * ir;           // F/r
            // Lennard-Jones
            const sig = 0.5 * (SSIG[a] + SSIG[b]), eps = Math.sqrt(SEPS[a] * SEPS[b]);
            const sr2 = sig * sig * ir2;
            if (sr2 > 0.15) {
              const sr6 = sr2 * sr2 * sr2;
              fr += 24 * eps * (2 * sr6 * sr6 - sr6) * ir2;
            }
            if (fr > 400) fr = 400; else if (fr < -400) fr = -400;
            f[ia] += fr * rx; f[ia + 1] += fr * ry; f[ia + 2] += fr * rz;
            f[jb] -= fr * rx; f[jb + 1] -= fr * ry; f[jb + 2] -= fr * rz;
          }
        }
      }
      // Ionen
      for (const io of this.ionen) {
        for (let a = 0; a < 3; a++) {
          const ia = oi + a * 3;
          const rx = s[ia] - io.p[0], ry = s[ia + 1] - io.p[1], rz = s[ia + 2] - io.p[2];
          const r2 = rx * rx + ry * ry + rz * rz;
          if (r2 > RC2 * 1.5) continue;
          const ir2 = 1 / r2, ir = Math.sqrt(ir2);
          let fr = KC * SQ[a] * io.q * (ir2 - FS / 1.5) * ir;
          const sig = 0.5 * (SSIG[a] + io.sig), eps = Math.sqrt(SEPS[a] * io.eps);
          const sr2 = sig * sig * ir2, sr6 = sr2 * sr2 * sr2;
          fr += 24 * eps * (2 * sr6 * sr6 - sr6) * ir2;
          if (fr > 400) fr = 400; else if (fr < -400) fr = -400;
          f[ia] += fr * rx; f[ia + 1] += fr * ry; f[ia + 2] += fr * rz;
        }
      }
    }
  }

  step(dt) {
    const { n, p, q, s, f } = this;
    this.forces();
    const kT = 0.0019872 * this.T;
    const mt = (this.Dt / kT) * dt, nt = Math.sqrt(2 * this.Dt * dt);
    const mr = (this.Dr / kT) * dt, nr = Math.sqrt(2 * this.Dr * dt);
    const r = this.rand;
    for (let i = 0; i < n; i++) {
      const oi = i * 9;
      let Fx = f[oi] + f[oi + 3] + f[oi + 6], Fy = f[oi + 1] + f[oi + 4] + f[oi + 7], Fz = f[oi + 2] + f[oi + 5] + f[oi + 8];
      const px = p[i * 3], py = p[i * 3 + 1], pz = p[i * 3 + 2];
      let tx = 0, ty = 0, tz = 0;
      for (let a = 0; a < 3; a++) {
        const ax = s[oi + a * 3] - px, ay = s[oi + a * 3 + 1] - py, az = s[oi + a * 3 + 2] - pz;
        const fx = f[oi + a * 3], fy = f[oi + a * 3 + 1], fz = f[oi + a * 3 + 2];
        tx += ay * fz - az * fy; ty += az * fx - ax * fz; tz += ax * fy - ay * fx;
      }
      // Ränder
      if (r.typ === 'kugel') {
        const d = Math.hypot(px, py, pz);
        if (d > r.R) { const k = -3 * (d - r.R) / d; Fx += k * px; Fy += k * py; Fz += k * pz; }
      } else {
        if (py < 1.4) Fy += 8 * (1.4 - py);
        if (py > r.H + 5) Fy -= 2 * (py - r.H - 5);
      }
      const te = this.tether.get(i);
      if (te) {
        Fy += -te.k * (py - te.y);
        if (te.x != null) { Fx += -te.k * (px - te.x); Fz += -te.k * (pz - te.z); }
      }
      let dx = mt * Fx + nt * this.gauss(), dy = mt * Fy + nt * this.gauss(), dz = mt * Fz + nt * this.gauss();
      const dl = Math.hypot(dx, dy, dz);
      if (dl > 0.12) { dx *= 0.12 / dl; dy *= 0.12 / dl; dz *= 0.12 / dl; }
      let nx = px + dx, ny = py + dy, nz = pz + dz;
      if (r.typ === 'platte') {
        const L = r.L;
        if (nx > L / 2) nx -= L; else if (nx < -L / 2) nx += L;
        if (nz > L / 2) nz -= L; else if (nz < -L / 2) nz += L;
      }
      p[i * 3] = nx; p[i * 3 + 1] = ny; p[i * 3 + 2] = nz;
      // Drehung (Weltachsen): Winkelvektor
      let wx = mr * tx + nr * this.gauss(), wy = mr * ty + nr * this.gauss(), wz = mr * tz + nr * this.gauss();
      const wl = Math.hypot(wx, wy, wz);
      if (wl > 0.25) { wx *= 0.25 / wl; wy *= 0.25 / wl; wz *= 0.25 / wl; }
      const ang = Math.hypot(wx, wy, wz);
      if (ang > 1e-9) {
        const h = ang / 2, sn = Math.sin(h) / ang;
        const ax = wx * sn, ay = wy * sn, az = wz * sn, aw = Math.cos(h);
        const x = q[i * 4], y = q[i * 4 + 1], z = q[i * 4 + 2], w = q[i * 4 + 3];
        let qx = aw * x + ax * w + ay * z - az * y;
        let qy = aw * y - ax * z + ay * w + az * x;
        let qz = aw * z + ax * y - ay * x + az * w;
        let qw = aw * w - ax * x - ay * y - az * z;
        const ql = Math.hypot(qx, qy, qz, qw);
        q[i * 4] = qx / ql; q[i * 4 + 1] = qy / ql; q[i * 4 + 2] = qz / ql; q[i * 4 + 3] = qw / ql;
      }
    }
    this.updateSites();
    this.time += dt;
  }

  run(ps, dt = 0.002) {
    const k = Math.max(1, Math.round(ps / dt));
    for (let i = 0; i < k; i++) this.step(ps / k);
  }

  // Wasserstoffbrücken (geometrisch): O···O < 3,5 Å und Winkel H–O_D···O_A < 30°
  // Ionen: H···Cl⁻ < 2,9 Å bzw. O···Na⁺ < 3,2 Å zählen als Hydrathülle (nicht als Brücke).
  findBonds() {
    const { n, s } = this;
    const per = this.rand.typ === 'platte' ? this.rand.L : 0;
    const hb = [];
    this.nhb.fill(0);
    const COS30 = Math.cos(30 * Math.PI / 180);
    for (let i = 0; i < n; i++) {
      const oi = i * 9;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const oj = j * 9;
        let dx = s[oj] - s[oi], dy = s[oj + 1] - s[oi + 1], dz = s[oj + 2] - s[oi + 2];
        if (per) {
          if (dx > per / 2) dx -= per; else if (dx < -per / 2) dx += per;
          if (dz > per / 2) dz -= per; else if (dz < -per / 2) dz += per;
        }
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > 12.25) continue;
        const d = Math.sqrt(d2);
        for (let h = 1; h <= 2; h++) {
          const hx = s[oi + h * 3] - s[oi], hy = s[oi + h * 3 + 1] - s[oi + 1], hz = s[oi + h * 3 + 2] - s[oi + 2];
          const c = (hx * dx + hy * dy + hz * dz) / (0.9572 * d);
          if (c > COS30) { hb.push([i, h, j, dx, dy, dz]); this.nhb[i]++; this.nhb[j]++; }
        }
      }
    }
    this.hb = hb;
    return hb;
  }

  // Wassermoleküle in der ersten Hydrathülle eines Ions
  shell(k, rmax) {
    const io = this.ionen[k], out = [];
    for (let i = 0; i < this.n; i++) {
      const d = Math.hypot(this.s[i * 9] - io.p[0], this.s[i * 9 + 1] - io.p[1], this.s[i * 9 + 2] - io.p[2]);
      if (d < rmax) out.push(i);
    }
    return out;
  }
}

// Ionen-Parameter (Joung & Cheatham 2008, für TIP3P)
export const NA = { q: 1, sig: 2.439, eps: 0.0874 };
export const CL = { q: -1, sig: 4.478, eps: 0.0356 };
