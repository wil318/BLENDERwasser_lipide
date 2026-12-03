"""
Wasser und Lipide – Vorstufe zur Biomembran. Prozeduraler Blender-Aufbau und Export für den Three.js-Viewer.

Acht „Welten“ in einer Szene, je 1000 Einheiten auseinander (three.js-x), die Kamera sieht immer nur eine (Layer 0 – 7):
  Kapitel Wasser:   0 molekuel · 1 bruecken · 2 ionen · 3 oberflaeche
  Kapitel Lipide:   4 lipide   · 5 phasen   · 6 pfeffer · 7 aggregate
Teilchen-Welten in Å (1 Einheit = 1 Å); Makro-Teile (Schale, Pipette, Büroklammer) schematisch.

Alle Koordinaten werden hier in three.js-Achsen gedacht (y oben, z zum Betrachter) und mit B() nach Blender
umgerechnet (x, −z, y); der glTF-Export (+Y oben) macht daraus wieder three.js-Achsen.
Wassermoleküle, Atome, Lipid-Symbole, Pfefferkörner usw. zeichnet der Viewer als Instanzen (Prototypen V_* im GLB).
Wasser-Simulation (Wasserstoffbrücken, Ionen, Oberfläche) läuft im Viewer (web/src/sim.js).

Aufruf:
    blender -b --factory-startup --python blender/build_wasser.py -- [--no-render]
"""
import bpy, math, json, os, sys, time, random
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib
import helpers, molekuele
importlib.reload(helpers)
importlib.reload(molekuele)
from helpers import srgb, make_mat, coll, make_object, uvsphere, box, cyl, cone, merge, MATS, COLL
import molekuele as MO

T0 = time.time()
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
DO_RENDER = "--no-render" not in ARGS
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GLB_PATH = os.path.join(ROOT, "web/models/wasser.glb")
META_PATH = os.path.join(ROOT, "web/models/meta.json")
BLEND_PATH = os.path.join(ROOT, "blender/wasser.blend")
RENDER_PATH = os.path.join(ROOT, "web/img/render.jpg")
ICON_DIR = os.path.join(ROOT, "web/icons")
for p in (GLB_PATH, BLEND_PATH, RENDER_PATH, ICON_DIR + "/x"):
    os.makedirs(os.path.dirname(p), exist_ok=True)


def log(*a):
    print(f"[wasser {time.time() - T0:6.1f}s]", *a, flush=True)


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
MATS.clear()
COLL.clear()
rng = np.random.default_rng(11)
random.seed(11)

WX = {"molekuel": 0, "bruecken": 1000, "ionen": 2000, "oberflaeche": 3000,
      "lipide": 4000, "phasen": 5000, "pfeffer": 6000, "aggregate": 7000}

# --------------------------------------------------------------------------------------
# Farben (Lipid-Symbole wie im Biomembran-Modell)
# --------------------------------------------------------------------------------------
C = {
    "O": "#e0453a", "H": "#f2f2f2", "C": "#3c414a", "N": "#4a74e8", "P": "#f39a32",
    "Na": "#a78bfa", "Cl": "#4fd17a",
    "kopf": "#e46f56", "schwanz": "#f3d58b", "tgkopf": "#cdb98a", "glucose": "#8fd88a",
    "bruecke": "#7fd4ff", "wasser": "#2f7fd6", "oel": "#e8c547", "pfeffer": "#4a3626",
    "glas": "#cfe6ff", "klammer": "#b9c3cf", "lupe": "#c9a35c", "orbital": "#9fc4ff",
}
M = {
    "Atom": make_mat("Atom", "#ffffff", rough=0.32),
    "Stab": make_mat("Stab", "#cfd3da", rough=0.4),
    "Bruecke": make_mat("Bruecke", C["bruecke"], rough=0.4, emit=1.2),
    "Orbital": make_mat("Orbital", C["orbital"], rough=0.3, alpha=0.35),
    "Kopf": make_mat("Kopf", C["kopf"], rough=0.35, coat=0.6),
    "Schwanz": make_mat("Schwanz", C["schwanz"], rough=0.5),
    "TGKopf": make_mat("TGKopf", C["tgkopf"], rough=0.45),
    "Glucose": make_mat("Glucose", C["glucose"], rough=0.4),
    "WO": make_mat("WO", C["O"], rough=0.3),
    "WH": make_mat("WH", C["H"], rough=0.3),
    "Pfeffer": make_mat("Pfeffer", C["pfeffer"], rough=0.8),
    "Glas": make_mat("Glas", C["glas"], rough=0.05, alpha=0.18),
    "Wasser": make_mat("Wasser", C["wasser"], rough=0.1, alpha=0.4),
    "Oel": make_mat("Oel", C["oel"], rough=0.1, alpha=0.3),
    "Klammer": make_mat("Klammer", C["klammer"], rough=0.25, metal=0.9),
    "Lupe": make_mat("Lupe", C["lupe"], rough=0.3, metal=0.8),
    "LupeGrund": make_mat("LupeGrund", "#0b1626", rough=0.9, alpha=0.82),
    "Pipette": make_mat("Pipette", C["glas"], rough=0.05, alpha=0.3),
    "Gummi": make_mat("Gummi", "#c0392b", rough=0.6),
    "Tropfen": make_mat("Tropfen", "#9fd6ff", rough=0.05, alpha=0.6),
    "Linie": make_mat("Linie", C["lupe"], rough=0.4, emit=0.6),
    "WasserInnen": make_mat("WasserInnen", C["wasser"], rough=0.1, alpha=0.22),
}


def B(V):
    """three.js-Koordinaten → Blender-Koordinaten."""
    V = np.asarray(V, float)
    return np.stack([V[..., 0], -V[..., 2], V[..., 1]], axis=-1)


def obj(name, VF, mat, collection, smooth=True, colors=None):
    V, F = VF
    o = make_object(name, B(V), F, mat, collection, smooth=smooth)
    if colors is not None:
        me = o.data
        ca = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        for i, c in enumerate(colors):
            ca.data[i].color = (*c, 1.0)
    return o


# --------------------------------------------------------------------------------------
# Geometrie (three.js-Achsen)
# --------------------------------------------------------------------------------------
def frame_of(d):
    d = d / np.linalg.norm(d)
    a = np.array([1.0, 0, 0]) if abs(d[0]) < 0.9 else np.array([0, 1.0, 0])
    u = np.cross(d, a); u /= np.linalg.norm(u)
    return u, np.cross(d, u)


def tube(points, r, seg=10, caps=True):
    P = np.asarray(points, float)
    n = len(P)
    R = np.full(n, r) if np.isscalar(r) else np.asarray(r, float)
    T = np.gradient(P, axis=0)
    T /= np.linalg.norm(T, axis=1)[:, None]
    u, _ = frame_of(T[0])
    V, F = [], []
    for i in range(n):
        if i:
            u = u - T[i] * np.dot(u, T[i]); u /= np.linalg.norm(u)
        v = np.cross(T[i], u)
        for k in range(seg):
            ph = 2 * math.pi * k / seg
            V.append(P[i] + R[i] * (math.cos(ph) * u + math.sin(ph) * v))
    for i in range(n - 1):
        for k in range(seg):
            k2 = (k + 1) % seg
            F.append((i * seg + k, i * seg + k2, (i + 1) * seg + k2, (i + 1) * seg + k))
    if caps:
        c0, c1 = len(V), len(V) + 1
        V += [P[0], P[-1]]
        for k in range(seg):
            k2 = (k + 1) % seg
            F.append((c0, k2, k)); F.append((c1, (n - 1) * seg + k, (n - 1) * seg + k2))
    return np.array(V), F


def sphere(c, r, seg=20, rings=12):
    V, F = uvsphere(r, seg, rings)
    # uvsphere: Pol auf z → für three.js egal (Kugel)
    return V + np.array(c, float), F


def ellipsoid(c, r, seg=20, rings=12):
    V, F = uvsphere(1.0, seg, rings)
    return V * np.array(r) + np.array(c), F


def ring_tube(c, R, r, axis="z", seg=64, rseg=12, a0=0.0, a1=2 * math.pi):
    pts = []
    for k in range(seg + 1):
        a = a0 + (a1 - a0) * k / seg
        if axis == "z":
            pts.append((c[0] + R * math.cos(a), c[1] + R * math.sin(a), c[2]))
        else:  # Ring in der xz-Ebene
            pts.append((c[0] + R * math.cos(a), c[1], c[2] + R * math.sin(a)))
    closed = abs(a1 - a0 - 2 * math.pi) < 1e-6
    V, F = tube(pts, r, rseg, caps=not closed)
    return V, F


def cylinder_y(c, r, y0, y1, seg=48, caps=True):
    return cyl((c[0], y0, c[2]), (c[0], y1, c[2]), r, seg=seg, caps=caps)


def disc_y(c, r, y, seg=64, rings=1):
    V = [(c[0], y, c[2])]
    F = []
    for i in range(1, rings + 1):
        rr = r * i / rings
        for k in range(seg):
            a = 2 * math.pi * k / seg
            V.append((c[0] + rr * math.cos(a), y, c[2] + rr * math.sin(a)))
    for k in range(seg):
        F.append((0, 1 + (k + 1) % seg, 1 + k))
    for i in range(1, rings):
        a, b = 1 + (i - 1) * seg, 1 + i * seg
        for k in range(seg):
            F.append((a + k, a + (k + 1) % seg, b + (k + 1) % seg, b + k))
    return np.array(V, float), F


def shell_y(c, r_out, r_in, y0, y1, seg=64):
    """Offenes Gefäß: Wand (innen + außen), Boden, Rand."""
    parts = [cylinder_y(c, r_out, y0, y1, seg, caps=False), cylinder_y(c, r_in, y0 + 0.3, y1, seg, caps=False),
             disc_y(c, r_out, y0, seg), disc_y(c, r_in, y0 + 0.3, seg),
             ring_tube((c[0], y1, c[2]), (r_out + r_in) / 2, (r_out - r_in) / 2, axis="y", seg=seg, rseg=8)]
    V, F = merge(*parts)
    return V, F


def half_shell(c, r_out, r_in, y0, y1, seg=64):
    """Hintere Hälfte eines Gefäßes (Querschnitt)."""
    def wall(r, ya, yb):
        V, F = [], []
        for k in range(seg + 1):
            a = math.pi + math.pi * k / seg
            V += [(c[0] + r * math.cos(a), ya, c[2] + r * math.sin(a)), (c[0] + r * math.cos(a), yb, c[2] + r * math.sin(a))]
        for k in range(seg):
            F.append((2 * k, 2 * k + 2, 2 * k + 3, 2 * k + 1))
        return np.array(V), F
    def ring(ya, yb):
        V, F = [], []
        for k in range(seg + 1):
            a = math.pi + math.pi * k / seg
            V += [(c[0] + r_in * math.cos(a), yb, c[2] + r_in * math.sin(a)), (c[0] + r_out * math.cos(a), yb, c[2] + r_out * math.sin(a))]
        for k in range(seg):
            F.append((2 * k, 2 * k + 2, 2 * k + 3, 2 * k + 1))
        return np.array(V), F
    def bottom(r, y):
        V = [(c[0], y, c[2])] + [(c[0] + r * math.cos(math.pi + math.pi * k / seg), y, c[2] + r * math.sin(math.pi + math.pi * k / seg)) for k in range(seg + 1)]
        F = [(0, k + 1, k + 2) for k in range(seg)]
        return np.array(V), F
    return merge(wall(r_out, y0, y1), wall(r_in, y0 + 0.3, y1), ring(y0, y1), bottom(r_out, y0), bottom(r_in, y0 + 0.3))


# ======================================================================================
# 1) Prototypen
# ======================================================================================
coll("Vorlagen")
HX = 0.9572 * math.sin(math.radians(52.26))
HY0 = 0.9572 * math.cos(math.radians(52.26))
COMY = 2 * 1.008 * HY0 / 18.015
WO_VF = sphere((0, -COMY, 0), 0.66, 16, 10)
WH_VF = merge(sphere((HX, HY0 - COMY, 0), 0.4, 12, 8), sphere((-HX, HY0 - COMY, 0), 0.4, 12, 8))
ATOM_VF = sphere((0, 0, 0), 1.0, 22, 14)
ATOM_L_VF = sphere((0, 0, 0), 1.0, 10, 6)
STAB_VF = cyl((0, 0, 0), (0, 1, 0), 1.0, seg=12, caps=False)
DASH = []
for k in range(5):
    y0 = k * 0.2 + 0.03
    DASH.append(cyl((0, y0, 0), (0, y0 + 0.12, 0), 1.0, seg=8))
DASH_VF = merge(*DASH)
SPITZE_VF = cone((0, 0, 0), (0, 1, 0), 1.0, seg=20)
LOBE_VF = None
# Orbital-Keule: Tropfenform entlang +y, Länge 1
lv, lf = [], []
seg_l, rings_l = 20, 16
for i in range(rings_l + 1):
    t = i / rings_l
    y = t
    r = 0.38 * math.sin(math.pi * t) ** 0.9 * (0.35 + 0.65 * t)
    for k in range(seg_l):
        a = 2 * math.pi * k / seg_l
        lv.append((r * math.cos(a), y, r * math.sin(a)))
for i in range(rings_l):
    for k in range(seg_l):
        a, b = i * seg_l + k, i * seg_l + (k + 1) % seg_l
        lf.append((a, b, b + seg_l, a + seg_l))
LOBE_VF = (np.array(lv), lf)


# Lipid-Symbol (wie Biomembran, ×10 in Å): Kopf bei y = 0, Schwänze nach −y
def lipid_symbol(lo=False):
    s = 10.0
    sg, rg = (10, 6) if lo else (18, 11)
    ts = 5 if lo else 8
    head = merge(sphere((0, 0, 0), 0.42 * s, sg, rg), cyl((-0.2 * s, -0.42 * s, 0), (0.2 * s, -0.42 * s, 0), 0.12 * s, seg=ts))
    t1 = tube([(-0.18 * s, -0.45 * s, 0), (-0.18 * s, -1.2 * s, 0), (-0.17 * s, -2.05 * s, 0)], 0.13 * s, seg=ts)
    kink = [(0.18, -0.45), (0.18, -1.05), (0.25, -1.25), (0.38, -1.65), (0.42, -2.0)]
    t2 = tube([(x * s, y * s, 0) for x, y in kink], 0.13 * s, seg=ts)
    return head, merge(t1, t2)


def fs_symbol(lo=False):
    sg, rg = (10, 6) if lo else (16, 10)
    head = sphere((0, 0, 0), 3.3, sg, rg)
    tail = tube([(0, -3.2, 0), (0, -10, 0), (0.15, -16.5, 0)], 1.25, seg=5 if lo else 8)
    return head, tail


def tg_symbol():
    head = ellipsoid((0, 0, 0), (4.6, 2.0, 2.0), 18, 10)
    tails = [tube([(x, -1.6, 0), (x, -9, 0), (x + (0.6 if x > 0 else 0), -17.5, 0)], 1.25, seg=8) for x in (-3.0, 0.0, 3.0)]
    return head, merge(*tails)


def glucose():
    parts = []
    R = 1.45
    pts = [(R * math.cos(math.pi / 3 * k + math.pi / 6), R * math.sin(math.pi / 3 * k + math.pi / 6), 0.25 * (-1) ** k) for k in range(6)]
    for k in range(6):
        parts.append(sphere(pts[k], 0.42, 10, 6))
        parts.append(cyl(pts[k], pts[(k + 1) % 6], 0.16, seg=6))
        d = np.array(pts[k]); d[2] = 0; d = d / np.linalg.norm(d)
        q = np.array(pts[k]) + d * 1.35 + np.array([0, 0, 0.5 * (-1) ** k])
        if k != 0:
            parts.append(cyl(pts[k], q, 0.14, seg=6))
            parts.append(sphere(q, 0.36, 8, 6))
    V, F = merge(*parts)
    return V * 1.4, F


def pepper_flake(seed):
    r = np.random.default_rng(seed)
    V, F = uvsphere(1.0, 10, 6)
    V = V.copy()
    n = r.normal(size=3)
    for i, v in enumerate(V):
        k = 1 + 0.28 * math.sin(3 * v[0] + n[0]) * math.cos(2.4 * v[1] + n[1]) + 0.15 * math.sin(4 * v[2] + n[2])
        V[i] = v * k
    V *= np.array([0.55, 0.45, 0.16])     # flaches Korn (uvsphere: z ist die flache Achse) → später gedreht
    return np.stack([V[:, 0], V[:, 2], V[:, 1]], axis=1), F


HEAD_VF, TAIL_VF = lipid_symbol()
HEADL_VF, TAILL_VF = lipid_symbol(lo=True)
FSH_VF, FST_VF = fs_symbol()
FSHL_VF, FSTL_VF = fs_symbol(lo=True)
TGH_VF, TGT_VF = tg_symbol()

PROTOS = {
    "V_WO": (WO_VF, M["WO"]), "V_WH": (WH_VF, M["WH"]), "V_Atom": (ATOM_VF, M["Atom"]), "V_AtomL": (ATOM_L_VF, M["Atom"]),
    "V_Stab": (STAB_VF, M["Stab"]), "V_Bruecke": (DASH_VF, M["Bruecke"]), "V_Spitze": (SPITZE_VF, M["Bruecke"]),
    "V_Lobe": (LOBE_VF, M["Orbital"]),
    "V_Kopf": (HEAD_VF, M["Kopf"]), "V_Schwanz": (TAIL_VF, M["Schwanz"]),
    "V_KopfL": (HEADL_VF, M["Kopf"]), "V_SchwanzL": (TAILL_VF, M["Schwanz"]),
    "V_FKopf": (FSH_VF, M["Kopf"]), "V_FSchwanz": (FST_VF, M["Schwanz"]),
    "V_FKopfL": (FSHL_VF, M["Kopf"]), "V_FSchwanzL": (FSTL_VF, M["Schwanz"]),
    "V_TGKopf": (TGH_VF, M["TGKopf"]), "V_TGSchwanz": (TGT_VF, M["Schwanz"]),
    "V_Glucose": (glucose(), M["Glucose"]), "V_Pfeffer": (pepper_flake(3), M["Pfeffer"]),
}
for n, (vf, m) in PROTOS.items():
    o = obj(n, vf, m, "Vorlagen")
    o.location = (0, 0, -900)
log("Prototypen")

# ======================================================================================
# 2) Moleküle (Atommodelle) → meta
# ======================================================================================
MOL = {}
w = MO.wasser()
MOL["wasser"] = w.export()
MOL["co2"] = MO.co2().export()
MOL["palmitin"] = MO.fettsaeure(16, None, "Palmitinsäure").export()
MOL["oelsaeure"] = MO.fettsaeure(18, 9, "Ölsäure").export()
MOL["tg"] = MO.triglycerid().export()
MOL["pl"] = MO.phospholipid().export()
log("Atommodelle:", {k: len(v["atoms"]) for k, v in MOL.items()})

# Elektronendichte-/Potentialfläche (Wasser) – rot = negativ, blau = positiv
coll("Molekuel")
PV, PF, PC = MO.potential_surface(72, 44)


def pot_colors(vals):
    red, white, blue = np.array(srgb("#e5484d")), np.array(srgb("#f4f1ea")), np.array(srgb("#3f7fe8"))
    out = []
    for v in vals:
        out.append(tuple(white + (red - white) * (-v) if v < 0 else white + (blue - white) * v))
    return out


MP = make_mat("Potential", "#ffffff", rough=0.3, alpha=0.55)
_vc = MP.node_tree.nodes.new("ShaderNodeVertexColor")
_vc.layer_name = "Col"
MP.node_tree.links.new(_vc.outputs["Color"], MP.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
o_pot = obj("Pot_Wasser", (PV + np.array([WX["molekuel"], 0, 0]), PF), MP, "Molekuel", colors=pot_colors(PC))
# Potentialfläche CO2 (symmetrisch: O negativ, C positiv) – zum Vergleich
co2 = MO.co2()
CO2_X = 7.5


def co2_surface(seg=64, rings=36):
    P = np.array(co2.P)
    R = np.array([1.6 if e == "C" else 1.52 for e in co2.el]) * 0.95
    Q = np.array([0.7, -0.35, -0.35])

    def dens(x):
        d = np.linalg.norm(P - x, axis=1)
        return np.sum(np.exp(-2.2 * (d * d - R * R)))
    V, F, col = [], [], []
    for i in range(rings + 1):
        th = math.pi * i / rings
        for j in range(seg):
            ph = 2 * math.pi * j / seg
            u = np.array([math.cos(th), math.sin(th) * math.cos(ph), math.sin(th) * math.sin(ph)])
            lo, hi = 0.2, 5.0
            for _ in range(40):
                mid = (lo + hi) / 2
                if dens(u * mid) > 1.0:
                    lo = mid
                else:
                    hi = mid
            x = u * lo
            V.append(x)
            col.append(float(np.sum(Q / np.linalg.norm(P - x, axis=1))))
    for i in range(rings):
        for j in range(seg):
            a, b = i * seg + j, i * seg + (j + 1) % seg
            F.append((a, a + seg, b + seg, b))
    col = np.array(col)
    return np.array(V), F, np.clip(col / np.abs(col).max() * 1.4, -1, 1)


CV, CF, CC = co2_surface()
obj("Pot_CO2", (CV + np.array([WX["molekuel"] + CO2_X, 0, 0]), CF), MP, "Molekuel", colors=pot_colors(CC))
# Winkel-Bogen H–O–H (104,5°)
wa = np.array(w.P)
a1 = math.atan2(wa[1][1], wa[1][0]); a2 = math.atan2(wa[2][1], wa[2][0])
obj("Winkel", ring_tube((WX["molekuel"], 0, 0), 0.62, 0.025, "z", 32, 6, min(a1, a2), max(a1, a2)), make_mat("WinkelM", "#ffd166", emit=1.0), "Molekuel")
log("Potentialflächen")

# ======================================================================================
# 3) Oberfläche: Wasser-Platte (Teilchen) und Makro mit Büroklammer
# ======================================================================================
coll("Oberflaeche")
SLAB_L, SLAB_N = 18.0, 150
SLAB_H = SLAB_N / (SLAB_L * SLAB_L * 0.0334) + 1.4
OX = WX["oberflaeche"]
# Makro-Szene rechts daneben (Stufe „Büroklammer“)
MX = OX + 120
DR, WL = 16.0, 4.0
obj("Gefaess", half_shell((MX, 0, 0), DR + 0.5, DR, -0.2, 7.5), M["Glas"], "Oberflaeche")


def clip_path():
    """Büroklammer (Draht), in der xz-Ebene, Länge ≈ 9."""
    pts = []
    def arc(cx, cz, r, a0, a1, n=14):
        for k in range(n + 1):
            a = a0 + (a1 - a0) * k / n
            pts.append((cx + r * math.cos(a), cz + r * math.sin(a)))
    pts.append((3.2, -0.55))
    pts.append((-3.6, -0.55))
    arc(-3.6, 0.15, 0.7, -math.pi / 2, -3 * math.pi / 2)
    pts.append((4.4, 0.85))
    arc(4.4, 0.0, 0.85, math.pi / 2, -math.pi / 2)
    pts.append((-2.6, -0.85))
    arc(-2.6, -0.25, 0.6, -math.pi / 2, -3 * math.pi / 2)
    pts.append((2.4, 0.35))
    return pts


CP = clip_path()
CLIP_Y = WL - 0.78
CLIP_Z = -1.15
clip3 = [(MX + x, CLIP_Y, z + CLIP_Z) for x, z in CP]
obj("Klammer", tube(np.array(clip3), 0.13, seg=10), M["Klammer"], "Oberflaeche")




def surf_h(x, z, P):
    d = np.min(np.hypot(P[:, 0] - x, P[:, 1] - (z - CLIP_Z)))
    inside = (abs(x - 0.4) < 4.3 and abs(z - CLIP_Z) < 0.85)
    depth = 0.8 * math.exp(-(d / 1.6) ** 2) + (0.3 if inside else 0) * math.exp(-(d / 1.0) ** 2)
    r = math.hypot(x, z)
    men = 0.35 * math.exp(-(DR - r) / 0.5)        # Meniskus am Glas
    return WL - depth + men


def dent_surface():
    """Wasser im Querschnitt (hintere Hälfte, z ≤ 0): Oberfläche mit Mulde unter der Klammer, Schnittfläche, Wand, Boden."""
    nr, na = 60, 96
    P = np.array(CP)
    V, F = [(MX, surf_h(0, 0, P), 0.0)], []
    for i in range(1, nr + 1):
        r = DR * (i / nr) ** 0.85
        for k in range(na + 1):
            a = math.pi + math.pi * k / na
            x, z = r * math.cos(a), r * math.sin(a)
            V.append((MX + x, surf_h(x, z, P), z))
    row = na + 1
    for k in range(na):
        F.append((0, 1 + k + 1, 1 + k))
    for i in range(nr - 1):
        a, b = 1 + i * row, 1 + (i + 1) * row
        for k in range(na):
            F.append((a + k, a + k + 1, b + k + 1, b + k))
    # Seitenwand (halbe Zylinderwand)
    base = len(V)
    rim = [1 + (nr - 1) * row + k for k in range(row)]
    for k in range(row):
        a = math.pi + math.pi * k / na
        V.append((MX + DR * math.cos(a), 0.1, DR * math.sin(a)))
    for k in range(na):
        F.append((rim[k], rim[k + 1], base + k + 1, base + k))
    # Boden (Halbkreis)
    c = len(V)
    V.append((MX, 0.1, 0.0))
    for k in range(na):
        F.append((c, base + k, base + k + 1))
    # Schnittfläche bei z = 0
    nx = 160
    s0 = len(V)
    for k in range(nx + 1):
        x = -DR + 2 * DR * k / nx
        V.append((MX + x, surf_h(x, -1e-4, P), 0.0))
        V.append((MX + x, 0.1, 0.0))
    for k in range(nx):
        a = s0 + 2 * k
        F.append((a, a + 1, a + 3, a + 2))
    return np.array(V), F


obj("Makro_Wasser", dent_surface(), M["Wasser"], "Oberflaeche")
log("Oberfläche/Makro")

# ======================================================================================
# 4) Öl und Wasser (Küvette)
# ======================================================================================
coll("Phasen")
PX0 = WX["phasen"]
PW, PH, PD = 64.0, 34.0, 26.0          # Breite, Höhe je Phase, Tiefe (Å)
obj("Kuevette", merge(*[cyl(a, b, 0.25, seg=6) for a, b in [
    ((PX0 + sx * PW / 2, -PH, sz * PD / 2), (PX0 + sx * PW / 2, PH, sz * PD / 2)) for sx in (-1, 1) for sz in (-1, 1)] + [
    ((PX0 - PW / 2, y, sz * PD / 2), (PX0 + PW / 2, y, sz * PD / 2)) for y in (-PH, PH) for sz in (-1, 1)] + [
    ((PX0 + sx * PW / 2, y, -PD / 2), (PX0 + sx * PW / 2, y, PD / 2)) for y in (-PH, PH) for sx in (-1, 1)]]),
    make_mat("KuevetteM", "#9fb7d6", rough=0.3, emit=0.15), "Phasen")
obj("Phase_Wasser", box((PX0, -PH / 2, 0), (PW - 0.6, PH - 0.3, PD - 0.6)), M["Wasser"], "Phasen", smooth=False)
obj("Phase_Oel", box((PX0, PH / 2, 0), (PW - 0.6, PH - 0.3, PD - 0.6)), M["Oel"], "Phasen", smooth=False)
log("Phasen")

# ======================================================================================
# 5) Pfefferversuch: Petrischale, Pipette, Lupe
# ======================================================================================
coll("Pfeffer")
FX0 = WX["pfeffer"]
SX, SR, SWL = FX0 - 30.0, 30.0, 2.6      # Schalenmitte (x), Radius, Wasserhöhe
obj("Schale", shell_y((SX, 0, 0), SR + 0.6, SR, -0.3, 5.0, seg=96), M["Glas"], "Pfeffer")
obj("Pf_Wasser", merge(disc_y((SX, 0, 0), SR - 0.05, SWL, 96), cylinder_y((SX, 0, 0), SR - 0.05, 0.05, SWL, 96, caps=False)), M["Wasser"], "Pfeffer")
PIP_Y0 = SWL + 9.0
pip = merge(
    tube([(SX, PIP_Y0, 0), (SX, PIP_Y0 + 1.6, 0)], [0.12, 0.45], seg=16, caps=False),
    cylinder_y((SX, 0, 0), 0.45, PIP_Y0 + 1.6, PIP_Y0 + 14, 24, caps=False),
)
obj("Pipette", pip, M["Pipette"], "Pfeffer")
obj("Pipette_Ball", merge(ellipsoid((SX, PIP_Y0 + 16.4, 0), (1.25, 2.6, 1.25), 24, 14), cylinder_y((SX, 0, 0), 0.6, PIP_Y0 + 13.6, PIP_Y0 + 14.4, 24)), M["Gummi"], "Pfeffer")
obj("Pipette_Fuellung", cylinder_y((SX, 0, 0), 0.38, PIP_Y0 + 1.7, PIP_Y0 + 6.5, 20), M["Tropfen"], "Pfeffer")
obj("Tropfen", sphere((0, 0, 0), 0.55, 18, 12), M["Tropfen"], "Pfeffer").location = tuple(B([SX, PIP_Y0 - 0.4, 0]).tolist())

# Lupe (Teilchenebene) rechts
LX, LY, LR = FX0 + 38.0, 14.0, 22.0
obj("Lupe_Rahmen", ring_tube((LX, LY, 0), LR, 0.7, "z", 128, 14), M["Lupe"], "Pfeffer")
gV, gF = disc_y((0, 0, 0), LR, 0, 96)
gV = np.stack([gV[:, 0] + LX, gV[:, 2] + LY, gV[:, 1] - 3.0], axis=1)
obj("Lupe_Grund", (gV, [f[::-1] for f in gF]), M["LupeGrund"], "Pfeffer")
# Verbindungslinien Lupe → Schale (Rand der Lupe zu einem Punkt auf der Wasseroberfläche)
PT = np.array([SX + 12.0, SWL + 0.05, 0])
lines = []
for a in (math.radians(150), math.radians(215)):
    q = np.array([LX + LR * math.cos(a), LY + LR * math.sin(a), 0])
    lines.append(tube([PT, q], 0.12, seg=6))
obj("Lupe_Linie", merge(*lines, sphere(PT, 0.5, 12, 8)), M["Linie"], "Pfeffer")
log("Pfeffer")

# ======================================================================================
# 6) Micelle und Vesikel: Ziel-Lagen
# ======================================================================================
coll("Aggregate")
AX = WX["aggregate"]


def fib(n, seed=0):
    r = np.random.default_rng(seed)
    i = np.arange(n) + 0.5
    phi = math.pi * (3 - math.sqrt(5)) * i
    y = 1 - 2 * i / n
    rr = np.sqrt(1 - y * y)
    P = np.stack([rr * np.cos(phi), y, rr * np.sin(phi)], axis=1)
    P += r.normal(scale=0.012, size=P.shape)
    return P / np.linalg.norm(P, axis=1)[:, None]


MIC_N, MIC_R = 64, 17.0
mic_dir = fib(MIC_N, 3)
VES_RM, VES_D = 100.0, 23.5               # Mittelfläche, Abstand Kopf ↔ Mitte
AREA = 64.0                                # Fläche je Lipid (Å²)
N_OUT = int(4 * math.pi * (VES_RM + VES_D) ** 2 / AREA)
N_IN = int(4 * math.pi * (VES_RM - VES_D) ** 2 / AREA)
ves = []
for leaf, n in ((1, N_OUT), (-1, N_IN)):
    P = fib(n, 5 if leaf > 0 else 6)
    for p in P:
        th = math.acos(max(-1, min(1, p[1])))
        ph = math.atan2(p[2], p[0])
        ves.append([leaf, round(th, 4), round(ph, 4), round(float(rng.uniform(0, 6.283)), 3)])
obj("Wasser_Innen", sphere((AX, 0, 0), VES_RM - VES_D - 4.0, 48, 32), M["WasserInnen"], "Aggregate")
log(f"Vesikel: {N_OUT} außen + {N_IN} innen, Micelle {MIC_N}")

# ======================================================================================
# 7) Meta + Export
# ======================================================================================
meta = {
    "units": "Teilchen-Welten 1 Einheit = 1 Å; three.js: +x rechts, +y oben, +z zum Betrachter",
    "worlds": WX,
    "colors": C,
    "mol": MOL,
    "co2x": CO2_X,
    "slab": {"L": SLAB_L, "n": SLAB_N, "H": round(SLAB_H, 2)},
    "makro": {"x": MX, "r": DR, "wl": WL, "clipY": CLIP_Y, "clipZ": CLIP_Z},
    "phasen": {"x": PX0, "w": PW, "h": PH, "d": PD},
    "pfeffer": {"sx": SX, "sr": SR, "wl": SWL, "pipY": PIP_Y0, "lx": LX, "ly": LY, "lr": LR, "pt": PT.round(3).tolist()},
    "micelle": {"r": MIC_R, "dir": mic_dir.round(4).tolist()},
    "vesikel": {"rm": VES_RM, "d": VES_D, "nOut": N_OUT, "nIn": N_IN, "lip": ves},
    "stats": {"blender": bpy.app.version_string, "objects": sum(1 for o in bpy.data.objects if o.type == "MESH")},
}
with open(META_PATH, "w") as fh:
    json.dump(meta, fh, ensure_ascii=False, separators=(",", ":"))
for o in bpy.data.objects:
    o.select_set(o.type == "MESH")
bpy.ops.export_scene.gltf(filepath=GLB_PATH, export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
                          export_cameras=False, export_lights=False, export_animations=False, export_extras=False)
log(f"GLB {os.path.getsize(GLB_PATH) / 1e6:.2f} MB, meta {os.path.getsize(META_PATH) / 1e6:.2f} MB")

# ======================================================================================
# 8) Vorschaubild (Vesikel im Schnitt + Wassermolekül) und Icon (Wassermolekül mit Potentialfläche)
# ======================================================================================
for c_ in list(COLL):
    for o in COLL[c_].objects:
        o.hide_render = True


def realize(name, proto, mat, items, collection="Render"):
    V0, F0 = proto
    Vs, Fs, off = [], [], 0
    for (p, Rm) in items:
        Vs.append(V0 @ Rm.T + np.array(p))
        Fs += [tuple(i + off for i in f) for f in F0]
        off += len(V0)
    return obj(name, (np.concatenate(Vs), Fs), mat, collection)


def frame_up(n, spin):
    """Rotationsmatrix: lokales +y → n, Drehung spin um n."""
    n = np.asarray(n, float) / np.linalg.norm(n)
    a = np.array([1.0, 0, 0]) if abs(n[0]) < 0.9 else np.array([0, 0, 1.0])
    u = np.cross(a, n); u /= np.linalg.norm(u)
    v = np.cross(n, u)
    c, s = math.cos(spin), math.sin(spin)
    u2, v2 = c * u + s * v, -s * u + c * v
    return np.stack([u2, n, v2], axis=1)


# Vesikel (hintere Hälfte z < 8) in der Render-Welt bei x = 20000
RX = 20000.0
items_h = []
for leaf, th, ph, sp in ves:
    nrm = np.array([math.sin(th) * math.cos(ph), math.cos(th), math.sin(th) * math.sin(ph)])
    p = nrm * (VES_RM + leaf * VES_D)
    if p[2] > 6:
        continue
    items_h.append((p + np.array([RX, 0, 0]), frame_up(nrm * leaf, sp)))
realize("R_Kopf", HEADL_VF, M["Kopf"], items_h)
realize("R_Schwanz", TAILL_VF, M["Schwanz"], items_h)
obj("R_Innen", sphere((RX, 0, 0), VES_RM - VES_D - 4.0, 48, 32), M["WasserInnen"], "Render")
log("Renderszene")

world = bpy.data.worlds.new("World")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs["Color"].default_value = (*srgb("#060c18"), 1)
bg.inputs["Strength"].default_value = 1.0


def light(name, kind, loc, energy, color, size=10.0, target=(0, 0, 0)):
    ld = bpy.data.lights.new(name, kind)
    ld.energy = energy
    ld.color = srgb(color)
    if kind == "AREA":
        ld.size = size
    lo = bpy.data.objects.new(name, ld)
    scene.collection.objects.link(lo)
    lo.location = loc
    lo.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return lo


scene.render.engine = "BLENDER_EEVEE"
ee = scene.eevee
ee.taa_render_samples = 48
ee.use_gtao = True
ee.gtao_distance = 6.0
ee.use_soft_shadows = True
scene.view_settings.view_transform = "AgX"

cam_data = bpy.data.cameras.new("Kamera")
cam_data.lens = 50
cam_data.clip_end = 3000
cam = bpy.data.objects.new("Kamera", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam_target = bpy.data.objects.new("Kameraziel", None)
scene.collection.objects.link(cam_target)
tc = cam.constraints.new("TRACK_TO")
tc.target = cam_target
tc.track_axis = "TRACK_NEGATIVE_Z"
tc.up_axis = "UP_Y"


def set_view(az, el, d, target3):
    t = Vector(B(target3).tolist())
    a, e = math.radians(az), math.radians(el)
    cam_target.location = t
    cam.location = t + Vector((d * math.cos(e) * math.sin(a), -d * math.cos(e) * math.cos(a), d * math.sin(e)))


if DO_RENDER:
    Lk = light("Key", "AREA", tuple(B([RX - 300, 400, 500]).tolist()), 4.0e6, "#fff0da", 200, target=tuple(B([RX, 0, 0]).tolist()))
    Lr = light("Rim", "AREA", tuple(B([RX + 400, 200, -400]).tolist()), 2.4e6, "#6fb6ff", 200, target=tuple(B([RX, 0, 0]).tolist()))
    Lf = light("Fill", "AREA", tuple(B([RX + 200, -300, 400]).tolist()), 1.0e6, "#cfe2ff", 200, target=tuple(B([RX, 0, 0]).tolist()))
    scene.render.resolution_x, scene.render.resolution_y = 1600, 1000
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 88
    set_view(-18, 14, 760, [RX + 10, 0, 0])
    scene.render.filepath = RENDER_PATH
    bpy.ops.render.render(write_still=True)
    log("Vorschaubild gerendert")
    # Icon: Wassermolekül mit Potentialfläche
    for o in COLL["Render"].objects:
        o.hide_render = True
    bpy.data.objects["Pot_Wasser"].hide_render = False
    IX = WX["molekuel"]
    for nm in ("Key", "Rim", "Fill"):
        bpy.data.objects.remove(bpy.data.objects[nm])
    light("Key", "AREA", tuple(B([IX - 6, 8, 10]).tolist()), 1800, "#fff0da", 6, target=tuple(B([IX, 0, 0]).tolist()))
    light("Rim", "AREA", tuple(B([IX + 8, 4, -8]).tolist()), 500, "#6fb6ff", 6, target=tuple(B([IX, 0, 0]).tolist()))
    light("Fill", "AREA", tuple(B([IX + 4, -6, 8]).tolist()), 600, "#cfe2ff", 6, target=tuple(B([IX, 0, 0]).tolist()))
    realize("R_Atome", ATOM_VF, M["WO"], [((IX, 0, 0), np.eye(3) * 0.62)], "Render2")
    realize("R_H", ATOM_VF, M["WH"], [((IX + p[0], p[1], p[2]), np.eye(3) * 0.4) for p in np.array(w.P)[1:]], "Render2")
    scene.render.resolution_x = scene.render.resolution_y = 1024
    scene.render.image_settings.file_format = "PNG"
    set_view(0, 10, 7.2, [IX, -0.35, 0])
    icon_master = os.path.join(ICON_DIR, "icon-1024.png")
    scene.render.filepath = icon_master
    bpy.ops.render.render(write_still=True)
    for sz in (512, 192, 180):
        img = bpy.data.images.load(icon_master)
        img.scale(sz, sz)
        img.filepath_raw = os.path.join(ICON_DIR, f"icon-{sz}.png")
        img.file_format = "PNG"
        img.save()
        bpy.data.images.remove(img)
    log("Icons gerendert")

bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH, compress=True)
log("fertig:", BLEND_PATH)
