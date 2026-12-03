"""Atommodelle (Kugel-Stab) für Wasser, CO2, Fettsäuren, Fett (Triglycerid) und Phospholipid (POPC).

Ohne bpy, nur numpy – lässt sich auch außerhalb von Blender testen:  python3 molekuele.py
Koordinaten in Å, three.js-Achsen (y oben). Vorgehen:
  1. Schweratome grob von Hand bzw. als Zickzack-Kette setzen,
  2. kurz „entspannen“ (Federn für Bindungslängen und -winkel, Abstoßung zwischen nicht gebundenen Atomen),
  3. Wasserstoffatome mit idealer Geometrie ergänzen (sp3 tetraedrisch, sp2 trigonal).
Jedes Atom trägt eine Region: 'polar' (hydrophil) oder 'apolar' (hydrophob) und eine Gruppe (für Beschriftungen).
"""
import math
import numpy as np

BOND = {("C", "C", 1): 1.53, ("C", "C", 2): 1.34, ("C", "O", 1): 1.43, ("C", "O", 2): 1.21, ("C", "N", 1): 1.50,
        ("O", "P", 1): 1.60, ("O", "P", 2): 1.48, ("C", "H", 1): 1.09, ("H", "O", 1): 0.97, ("C", "O", 1.5): 1.26}
COV = {"H": 0.31, "C": 0.76, "N": 0.71, "O": 0.66, "P": 1.07}


def blen(a, b, o):
    k = tuple(sorted((a, b))) + (o,)
    return BOND.get(k, COV[a] + COV[b])


class Mol:
    def __init__(self, name):
        self.name = name
        self.el, self.P, self.reg, self.grp, self.hyb, self.nh = [], [], [], [], [], []
        self.bonds = []          # (i, j, Ordnung)

    def add(self, el, p, reg="polar", grp="", hyb=3, nh=None):
        self.el.append(el)
        self.P.append(np.array(p, float))
        self.reg.append(reg)
        self.grp.append(grp)
        self.hyb.append(hyb)
        self.nh.append(nh)
        return len(self.el) - 1

    def bond(self, i, j, o=1):
        self.bonds.append((i, j, o))

    def nbrs(self, i):
        return [b if a == i else a for a, b, _ in self.bonds if i in (a, b)]

    # ---- Zickzack-Kette: n C-Atome ab p0 entlang axis, Zacken in Richtung zig; kink = (Index, Winkel°, Drehachse)
    def chain(self, prev, p0, axis, zig, n, grp, kinks=(), first_reg="apolar"):
        axis = np.array(axis, float); axis /= np.linalg.norm(axis)
        zig = np.array(zig, float); zig -= axis * zig.dot(axis); zig /= np.linalg.norm(zig)
        b, th = 1.53, math.radians(112)
        along, off = b * math.sin(th / 2), b * math.cos(th / 2)
        p = np.array(p0, float)
        ids = []
        sgn = 1
        for k in range(n):
            for (ki, ang, rot_ax) in kinks:
                if k == ki:
                    axis = rotate(axis, rot_ax, ang)
                    zig = rotate(zig, rot_ax, ang)
            if k:
                p = p + along * axis + sgn * off * zig
                sgn = -sgn
            i = self.add("C", p, "apolar", grp)
            if prev is not None:
                self.bond(prev, i, 1)
            prev = i
            ids.append(i)
        return ids

    # ---- Geometrie entspannen
    def relax(self, iters=4000, lr=0.02):
        P = np.array(self.P)
        n = len(P)
        nb = [set() for _ in range(n)]
        for a, b, _ in self.bonds:
            nb[a].add(b); nb[b].add(a)
        pairs, L0 = [], []
        for a, b, o in self.bonds:
            pairs.append((a, b)); L0.append(blen(self.el[a], self.el[b], o))
        # Winkel: 1-3-Abstände
        for c in range(n):
            ns = sorted(nb[c])
            for x in range(len(ns)):
                for y in range(x + 1, len(ns)):
                    a, b = ns[x], ns[y]
                    ang = 120.0 if self.hyb[c] == 2 else (112.0 if self.el[c] == "C" else 109.5)
                    if self.el[c] == "O" and self.hyb[c] == 3:
                        ang = 113.0 if self.el[a] != "H" and self.el[b] != "H" else 105
                    la = np.linalg.norm(P[a] - P[c]); lb = np.linalg.norm(P[b] - P[c])
                    la = blen(self.el[a], self.el[c], self.order(a, c)); lb = blen(self.el[b], self.el[c], self.order(b, c))
                    pairs.append((a, b)); L0.append(math.sqrt(la * la + lb * lb - 2 * la * lb * math.cos(math.radians(ang))))
        pairs = np.array(pairs); L0 = np.array(L0)
        # Abstoßung zwischen Atomen ohne 1-2/1-3-Beziehung
        close = set()
        for a in range(n):
            for b in nb[a]:
                close.add((min(a, b), max(a, b)))
                for c in nb[b]:
                    if c != a:
                        close.add((min(a, c), max(a, c)))
        rep = np.array([(a, b) for a in range(n) for b in range(a + 1, n) if (a, b) not in close])
        RC = np.array([2.3 if "H" in (self.el[a], self.el[b]) else 3.0 for a, b in rep]) if len(rep) else None
        for it in range(iters):
            G = np.zeros_like(P)
            d = P[pairs[:, 0]] - P[pairs[:, 1]]
            L = np.linalg.norm(d, axis=1) + 1e-9
            g = ((L - L0) / L)[:, None] * d
            np.add.at(G, pairs[:, 0], g)
            np.add.at(G, pairs[:, 1], -g)
            if len(rep):
                d = P[rep[:, 0]] - P[rep[:, 1]]
                L = np.linalg.norm(d, axis=1) + 1e-9
                m = L < RC
                if m.any():
                    g = (((L - RC) / L) * m)[:, None] * d * 0.3
                    np.add.at(G, rep[:, 0], g)
                    np.add.at(G, rep[:, 1], -g)
            P -= lr * 4 * G
        self.P = [p for p in P]

    def order(self, a, b):
        for x, y, o in self.bonds:
            if {x, y} == {a, b}:
                return o
        return 1

    # ---- Wasserstoffatome ergänzen
    def add_h(self):
        n0 = len(self.el)
        for i in range(n0):
            el = self.el[i]
            ns = self.nbrs(i)
            if el == "C":
                val = sum(self.order(i, j) for j in ns)
                need = int(round(4 - val))
            elif el == "O":
                need = self.nh[i] if self.nh[i] is not None else 0
            else:
                need = 0
            if need <= 0:
                continue
            c = self.P[i]
            U = [(self.P[j] - c) / np.linalg.norm(self.P[j] - c) for j in ns]
            L = 1.09 if el == "C" else 0.97
            H = []
            if self.hyb[i] == 2 and len(U) == 2:
                u = -(U[0] + U[1]); H.append(u / np.linalg.norm(u))
            elif len(U) == 3:
                u = -(U[0] + U[1] + U[2]); H.append(u / np.linalg.norm(u))
            elif len(U) == 2:
                bis = -(U[0] + U[1]); bis /= np.linalg.norm(bis)
                nrm = np.cross(U[0], U[1]); nrm /= np.linalg.norm(nrm)
                a = math.radians(54.75)
                for s in (1, -1)[:need]:
                    H.append(math.cos(a) * bis + s * math.sin(a) * nrm)
            elif len(U) == 1:
                ax = -U[0]
                j = ns[0]
                ref = [k for k in self.nbrs(j) if k != i]
                r = (self.P[ref[0]] - self.P[j]) if ref else np.array([0, 0, 1.0])
                r = r - ax * r.dot(ax); r /= np.linalg.norm(r)
                s = np.cross(ax, r)
                ang = math.radians(180 - 109.5) if el == "C" else math.radians(180 - 105)
                for k in range(need):
                    ph = math.pi + 2 * math.pi * k / 3
                    H.append(math.cos(ang) * ax + math.sin(ang) * (math.cos(ph) * r + math.sin(ph) * s))
            for u in H[:need]:
                h = self.add("H", c + L * u, self.reg[i], self.grp[i], 1)
                self.bond(i, h, 1)

    def export(self, scale=1.0, center=None):
        P = np.array(self.P) * scale
        if center is not None:
            P += np.array(center)
        atoms = [[e, *[round(float(x), 3) for x in p], r, g] for e, p, r, g in zip(self.el, P, self.reg, self.grp)]
        sticks = []
        for a, b, o in self.bonds:
            pa, pb = P[a], P[b]
            if o == 1 or o == 1.5:
                sticks.append([*np.round(pa, 3).tolist(), *np.round(pb, 3).tolist(), 1])
            else:
                # Doppelbindung: zwei Stäbe, versetzt in der Ebene der Nachbarn
                ns = [k for k in self.nbrs(a) if k != b] or [k for k in self.nbrs(b) if k != a]
                ref = P[ns[0]] if ns else pa + np.array([0, 0, 1.0])
                d = pb - pa; d /= np.linalg.norm(d)
                v = ref - pa; v = v - d * v.dot(d)
                if np.linalg.norm(v) < 1e-6:
                    v = np.cross(d, [0, 0, 1.0])
                v /= np.linalg.norm(v)
                off = 0.16 * scale
                for s in (1, -1):
                    sticks.append([*np.round(pa + s * off * v, 3).tolist(), *np.round(pb + s * off * v, 3).tolist(), 2])
        return {"atoms": atoms, "sticks": sticks}


def rotate(v, ax, ang):
    ax = np.array(ax, float); ax /= np.linalg.norm(ax)
    a = math.radians(ang)
    return v * math.cos(a) + np.cross(ax, v) * math.sin(a) + ax * ax.dot(v) * (1 - math.cos(a))


# --------------------------------------------------------------------------------------
# Moleküle
# --------------------------------------------------------------------------------------
def wasser():
    m = Mol("Wasser")
    hx, hy = 0.9572 * math.sin(math.radians(52.26)), 0.9572 * math.cos(math.radians(52.26))
    o = m.add("O", (0, 0, 0), "polar", "O")
    for s in (1, -1):
        h = m.add("H", (s * hx, -hy, 0), "polar", "H")
        m.bond(o, h)
    return m


def co2():
    m = Mol("CO2")
    c = m.add("C", (0, 0, 0), "apolar", "C", 1)
    for s in (1, -1):
        o = m.add("O", (s * 1.16, 0, 0), "polar", "O", 1)
        m.bond(c, o, 2)
    return m


def fettsaeure(n=16, db=None, name="Palmitinsäure", kink_dir=(0, 0, 1)):
    """Fettsäure mit Carboxy-Gruppe oben (y ≈ 0) und Kette nach unten. db = Nummer des ersten C der cis-Doppelbindung."""
    m = Mol(name)
    c1 = m.add("C", (0, 0, 0), "polar", "Carboxy", 2)
    o1 = m.add("O", (-1.05, 0.65, 0), "polar", "Carboxy")
    o2 = m.add("O", (1.15, 0.7, 0), "polar", "Carboxy", 3, nh=1)
    m.bond(c1, o1, 2); m.bond(c1, o2, 1)
    kinks = [(db, 32, kink_dir)] if db else ()
    ids = m.chain(c1, (0.4, -1.45, 0), (0, -1, 0), (1, 0, 0), n - 1, "Kette", kinks=kinks)
    if db:
        a, b = ids[db - 2], ids[db - 1]
        set_double(m, a, b)
    m.relax(2500)
    m.add_h()
    m.relax(500)
    return m


def set_double(m, a, b):
    m.bonds = [(x, y, 2 if {x, y} == {a, b} else o) for x, y, o in m.bonds]
    m.hyb[a] = m.hyb[b] = 2
    m.grp[a] = m.grp[b] = "Doppelbindung"


def acyl(m, o_ester, top, n, db=None, x_dir=(1, 0, 0), grp="Kette", kink_ax=(0, 0, 1)):
    """Acylrest an Ester-O: C1(=O) + Kette mit n C."""
    top = np.array(top, float)
    c1 = m.add("C", top, "polar", "Ester", 2)
    oc = m.add("O", top + np.array([0.0, 0.5, 1.1]), "polar", "Ester")
    m.bond(o_ester, c1); m.bond(c1, oc, 2)
    kinks = [(db - 1, 34, kink_ax)] if db else ()
    ids = m.chain(c1, top + np.array([0.0, -1.3, -0.4]), (0, -1, 0), x_dir, n - 1, grp, kinks=kinks)
    if db:
        set_double(m, ids[db - 2], ids[db - 1])
    return [c1] + ids


def triglycerid():
    m = Mol("Triglycerid")
    G, O = [], []
    for k, x in enumerate((-4.6, 0.0, 4.6)):
        g = m.add("C", (x * 0.55, 5.2 + (0.6 if k == 1 else 0), 0.6), "polar", "Glycerin")
        G.append(g)
        o = m.add("O", (x * 0.85, 4.0, 0.3), "polar", "Ester")
        m.bond(g, o)
        O.append(o)
    m.bond(G[0], G[1]); m.bond(G[1], G[2])
    acyl(m, O[0], (-4.6, 2.7, 0), 16, x_dir=(0, 0, 1))
    acyl(m, O[1], (0.0, 2.7, 0), 16, x_dir=(0, 0, 1))
    acyl(m, O[2], (4.6, 2.7, 0), 18, db=9, x_dir=(0, 0, 1), kink_ax=(0, 0, 1))
    m.relax(4000)
    m.add_h()
    m.relax(800)
    return m


def phospholipid():
    """POPC: sn1 Palmitoyl (links), sn2 Oleoyl (rechts, cis-Knick), sn3 Phosphocholin (oben)."""
    m = Mol("Phosphatidylcholin")
    n = m.add("N", (0.0, 14.6, 0.8), "polar", "Cholin")
    for p in ((1.3, 15.3, 1.1), (-1.2, 15.4, 1.2), (0.0, 14.8, -0.7)):
        c = m.add("C", p, "polar", "Cholin")
        m.bond(n, c)
    ca = m.add("C", (0.1, 13.1, 1.2), "polar", "Cholin"); m.bond(n, ca)
    cb = m.add("C", (-0.4, 11.8, 0.6), "polar", "Cholin"); m.bond(ca, cb)
    o11 = m.add("O", (0.0, 10.5, 0.9), "polar", "Phosphat"); m.bond(cb, o11)
    p = m.add("P", (0.0, 9.0, 0.4), "polar", "Phosphat"); m.bond(o11, p)
    o13 = m.add("O", (1.4, 8.9, -0.2), "polar", "Phosphat"); m.bond(p, o13, 2)
    o14 = m.add("O", (-1.3, 8.9, -0.4), "polar", "Phosphat"); m.bond(p, o14, 1.5)
    o12 = m.add("O", (0.0, 7.7, 1.4), "polar", "Phosphat"); m.bond(p, o12)
    g3 = m.add("C", (0.4, 6.4, 1.0), "polar", "Glycerin"); m.bond(o12, g3)
    g2 = m.add("C", (0.6, 5.0, 0.4), "polar", "Glycerin"); m.bond(g3, g2)
    g1 = m.add("C", (-0.9, 4.4, 0.3), "polar", "Glycerin"); m.bond(g2, g1)
    o31 = m.add("O", (-2.1, 3.9, 0.3), "polar", "Ester"); m.bond(g1, o31)
    o21 = m.add("O", (1.8, 4.2, 0.3), "polar", "Ester"); m.bond(g2, o21)
    acyl(m, o31, (-2.4, 2.6, 0), 16, x_dir=(0, 0, 1), grp="Kette1")
    acyl(m, o21, (2.4, 2.6, 0), 18, db=9, x_dir=(0, 0, 1), grp="Kette2", kink_ax=(0, 0, 1))
    m.relax(5000)
    m.add_h()
    m.relax(800)
    return m


def potential_surface(seg=64, rings=40):
    """Elektronendichte-Oberfläche des Wassermoleküls (vdW-ähnlich) mit Farbe nach elektrostatischem Potential.
    Gibt V (n×3), F, Farbwerte (−1 … +1) zurück. Bezugspunkt: O im Ursprung, H nach unten (wie wasser())."""
    w = wasser()
    P = np.array(w.P)
    R = np.array([1.52 if e == "O" else 1.20 for e in w.el]) * 0.95
    Q = np.array([-0.834, 0.417, 0.417])
    c = P.mean(axis=0) * 0.6

    def dens(x):
        d = np.linalg.norm(P - x, axis=1)
        return np.sum(np.exp(-2.2 * (d * d - R * R)))

    V, F, col = [], [], []
    for i in range(rings + 1):
        th = math.pi * i / rings
        for j in range(seg):
            ph = 2 * math.pi * j / seg
            u = np.array([math.sin(th) * math.cos(ph), math.cos(th), math.sin(th) * math.sin(ph)])
            lo, hi = 0.2, 4.0
            for _ in range(40):
                mid = (lo + hi) / 2
                if dens(c + u * mid) > 1.0:
                    lo = mid
                else:
                    hi = mid
            x = c + u * lo
            V.append(x)
            d = np.linalg.norm(P - x, axis=1)
            col.append(float(np.sum(Q / d)))
    for i in range(rings):
        for j in range(seg):
            a, b = i * seg + j, i * seg + (j + 1) % seg
            F.append((a, b, b + seg, a + seg))
    col = np.array(col)
    col = np.clip(col / np.abs(col).max() * 1.6, -1, 1)
    return np.array(V), F, col


if __name__ == "__main__":
    for mk in (wasser, co2, lambda: fettsaeure(), lambda: fettsaeure(18, 9, "Ölsäure"), triglycerid, phospholipid):
        m = mk()
        P = np.array(m.P)
        bl = [(np.linalg.norm(P[a] - P[b]), m.el[a] + m.el[b], o) for a, b, o in m.bonds]
        dev = max(abs(l - blen(m.el[a], m.el[b], o)) for (l, _, o), (a, b, _) in zip(bl, m.bonds))
        nb = set()
        for a, b, _ in m.bonds:
            nb.add((a, b)); nb.add((b, a))
        mind = 9
        for a in range(len(P)):
            for b in range(a + 1, len(P)):
                if (a, b) in nb:
                    continue
                if any((a, c) in nb and (c, b) in nb for c in range(len(P))):
                    continue
                mind = min(mind, np.linalg.norm(P[a] - P[b]))
        print(f"{m.name:22s} Atome {len(P):4d}  max. Abweichung Bindung {dev:.3f} Å  min. Abstand (1-4+) {mind:.2f} Å  "
              f"y {P[:, 1].min():.1f} … {P[:, 1].max():.1f}  x {P[:, 0].min():.1f} … {P[:, 0].max():.1f}")
    V, F, col = potential_surface(32, 20)
    print("Potentialfläche", V.shape, col.min(), col.max())
