import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutlinePass } from 'three/addons/postprocessing/OutlinePass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ANNOTATIONS, GROUPS, TOUR, WORLDS, CHAPTERS } from './content.js';
import { WaterSim, NA, CL } from './sim.js';

// Fassung: index.html = Vollfassung (mit Erklärung), index.html?aufgabe = Schülerfassung (Beobachtungsaufträge)
const AUFGABE = new URLSearchParams(location.search).has('aufgabe');
document.body.classList.toggle('aufgabe', AUFGABE);

const $ = (id) => document.getElementById(id);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, k) => a + (b - a) * k;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const DEG = Math.PI / 180;
const fmt = (x, d = 1) => x.toFixed(d).replace('.', ',');
const rand = (a, b) => a + Math.random() * (b - a);

const TOUCH = matchMedia('(pointer: coarse)').matches;
const LOW = TOUCH || (navigator.hardwareConcurrency || 8) <= 4;

// ------------------------------------------------------------------ renderer / scene
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
const pixelRatio = Math.min(window.devicePixelRatio, LOW ? 1.5 : 2);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;

const BG = new THREE.Color('#060c18');
const scene = new THREE.Scene();
scene.background = BG;
scene.fog = new THREE.FogExp2(BG, 0.004);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.45;

const camera = new THREE.PerspectiveCamera(36, innerWidth / innerHeight, 0.1, 6000);
camera.position.set(-20, 25, 50);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.zoomToCursor = true;
controls.screenSpacePanning = true;

scene.add(new THREE.HemisphereLight(0x9fc4ff, 0x120d10, 0.6));
const key = new THREE.DirectionalLight(0xfff0da, 2.2);
key.position.set(-25, 35, 30);
scene.add(key);
const rim = new THREE.DirectionalLight(0x6fb6ff, 1.4);
rim.position.set(30, 18, -40);
scene.add(rim);
const fill = new THREE.DirectionalLight(0xcfe2ff, 0.7);
fill.position.set(10, -30, 30);
scene.add(fill);
for (const l of scene.children) if (l.isLight) l.layers.enableAll();

const WORLD_KEYS = CHAPTERS.flatMap((c) => c[2]);
const WL = (w) => WORLD_KEYS.indexOf(w);
let WX = {};

// Startansicht je Welt (bei Stufen: je Stufe), relativ zur Mitte der Welt
const HOME = {
  molekuel: [{ az: -18, el: 14, d: 6.5, t: [0, -0.3, 0] }, { az: -40, el: 18, d: 7, t: [0, -0.2, 0] }, { az: -14, el: 10, d: 13, t: [0, -0.3, 0] }, { az: 0, el: 6, d: 22, t: [3.75, -0.3, 0] }],
  bruecken: [{ az: -10, el: 12, d: 14, t: [0, 0, 0] }, { az: -20, el: 18, d: 46, t: [-2, -1, 0] }],
  ionen: { az: 0, el: 14, d: 46, t: [0, 0, 0] },
  oberflaeche: [{ az: -12, el: 10, d: 42, t: [0, 6, 0] }, { az: 8, el: 9, d: 19, t: [120.4, 3.2, -1.5] }],
  lipide: [{ az: -6, el: 6, d: 64, t: [-5, -1, 0] }, { az: -14, el: 10, d: 60, t: [-6, 1, 0] }, { az: -18, el: 8, d: 72, t: [-7, 1.5, 0] }, { az: -18, el: 8, d: 72, t: [-7, 1.5, 0] }],
  phasen: { az: -16, el: 10, d: 190, t: [-16, 2, 0] },
  pfeffer: { az: 0, el: 26, d: 150, t: [4, 6, 0] },
  aggregate: [{ az: -18, el: 12, d: 125, t: [-14, -4, 0] }, { az: -16, el: 22, d: 640, t: [0, 0, 0] }],
};
const SCALE = { molekuel: 9, bruecken: 30, ionen: 46, oberflaeche: 44, lipide: 46, phasen: 150, pfeffer: 150, aggregate: 200 };
const DIST = { molekuel: [3, 40], bruecken: [4, 120], ionen: [6, 160], oberflaeche: [6, 200], lipide: [8, 180], phasen: [20, 420], pfeffer: [8, 420], aggregate: [20, 1600] };

function dotTexture(inner, outer, size = 64) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, inner);
  gr.addColorStop(0.35, inner.replace(/[\d.]+\)$/, '.45)'));
  gr.addColorStop(1, outer);
  x.fillStyle = gr;
  x.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}
function stars() {
  const tex = dotTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)');
  for (const w of WORLD_KEYS) {
    const sc = SCALE[w] / 46, n = 450, pos = new Float32Array(n * 3);
    const c = homeTarget(w);
    for (let i = 0; i < n; i++) {
      const r = THREE.MathUtils.randFloat(45, 130) * sc, th = Math.random() * Math.PI * 2, ph = Math.acos(THREE.MathUtils.randFloatSpread(2));
      pos.set([c.x + r * Math.sin(ph) * Math.cos(th), c.y + r * Math.cos(ph) * 0.7, c.z + r * Math.sin(ph) * Math.sin(th)], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({ size: 0.5 * sc, map: tex, color: 0x86b6e8, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending });
    const pts = new THREE.Points(g, m);
    pts.layers.set(WL(w));
    scene.add(pts);
  }
}

// ------------------------------------------------------------------ post-processing
const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: LOW ? 2 : 4 });
const composer = new EffectComposer(renderer, rt);
composer.setPixelRatio(pixelRatio);
composer.setSize(innerWidth, innerHeight);
composer.addPass(new RenderPass(scene, camera));
let gtao = null;
if (!LOW) {
  gtao = new GTAOPass(scene, camera, innerWidth, innerHeight);
  gtao.updateGtaoMaterial({ radius: 0.5, distanceExponent: 1.4, thickness: 0.6, scale: 1.0, samples: 12 });
  gtao.blendIntensity = 0.6;
  composer.addPass(gtao);
}
const outline = new OutlinePass(new THREE.Vector2(innerWidth, innerHeight), scene, camera);
Object.assign(outline, { edgeStrength: 3.5, edgeGlow: 0.5, edgeThickness: 1.2, pulsePeriod: 0 });
outline.visibleEdgeColor.set('#ffb35c');
outline.hiddenEdgeColor.set('#3a2408');
composer.addPass(outline);
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.22, 0.4, 1.6));
composer.addPass(new OutputPass());

// ------------------------------------------------------------------ Zustand
const state = {
  playing: false, tourIdx: 0, tourT: 0, labels: true, motion: true, hbonds: true, zaehlen: false, huelle: true, polar: false, schnitt: true,
  world: 'molekuel', selected: null, flight: null, zoomGoal: null, highlight: [],
};
const stg = {};          // Stufen je Welt: { from, to, k, ek }
const exp = {};          // Abläufe je Welt: { t, running }
for (const w of WORLD_KEYS) {
  if (WORLDS[w].stages) stg[w] = { from: 0, to: 0, k: 1, ek: 1 };
  if (WORLDS[w].exp) exp[w] = { t: 0, running: false };
}
const expDur = (w) => { const e = WORLDS[w].exp; return Array.isArray(e) ? e[stg[w].to] : e; };
const stageOf = (w) => (stg[w] ? stg[w].to : 0);
// Wert einer Stufen-Funktion während der Überblendung
const sv = (w, f) => { const s = stg[w]; return lerp(f(s.from), f(s.to), s.ek); };
const nodes = {};
const meshes = [];
let meta = null;

// ------------------------------------------------------------------ Laden
const loader = new GLTFLoader();
const metaP = fetch('models/meta.json').then((r) => r.json());
loader.load('models/wasser.glb', async (gltf) => {
  meta = await metaP;
  setup(gltf);
  $('loadBar').style.width = '100%';
  $('loader').classList.add('done');
}, (e) => {
  if (e.total) {
    const p = Math.min(100, Math.round((e.loaded / e.total) * 100));
    $('loadBar').style.width = p + '%';
    $('loadPct').textContent = p + ' %';
  }
}, (err) => { $('loadPct').textContent = 'Fehler beim Laden: ' + err.message; });

// ------------------------------------------------------------------ Materialien
const GLOSSY = ['Glas', 'Wasser', 'Oel', 'Kopf', 'WO', 'WH', 'Atom', 'Tropfen', 'Pipette', 'Potential', 'WasserInnen'];
function physical(src) {
  const name = src.name;
  const tr = src.transparent ? src.opacity : null;
  const m = new THREE.MeshPhysicalMaterial({
    name, color: src.color.clone(), roughness: Math.max(0.15, src.roughness ?? 0.5), metalness: src.metalness ?? 0,
    clearcoat: GLOSSY.includes(name) ? 0.6 : 0.1, clearcoatRoughness: 0.3,
    emissive: src.emissive?.clone() ?? new THREE.Color(0), emissiveIntensity: src.emissiveIntensity ?? 1,
    transparent: tr != null, opacity: tr ?? 1, depthWrite: tr == null, vertexColors: !!src.vertexColors,
  });
  if (['Glas', 'Pipette', 'Orbital', 'Potential', 'WasserInnen'].includes(name)) m.side = THREE.DoubleSide;
  if (name === 'Wasser' || name === 'WasserInnen') { m.emissive.set('#0f3a6e'); m.emissiveIntensity = 0.8; m.envMapIntensity = 0.35; m.roughness = 0.22; m.clearcoat = 0.25; }
  if (name === 'Oel') { m.emissive.set('#5a4300'); m.emissiveIntensity = 0.6; }
  if (name === 'Potential') { m.emissive.set('#222222'); m.roughness = 0.35; }
  if (name === 'Orbital') { m.emissive.set('#3d6fb5'); m.emissiveIntensity = 0.7; }
  return m;
}

function layerOf(o) {
  const c = o.geometry.boundingSphere ? o.geometry.boundingSphere.center.clone().applyMatrix4(o.matrixWorld) : o.position;
  return clamp(Math.round(c.x / 1000), 0, WORLD_KEYS.length - 1);
}
function register(o, layer) {
  o.geometry.computeBoundingBox();
  o.geometry.computeBoundingSphere();
  o.updateMatrixWorld(true);
  o.layers.set(layer ?? layerOf(o));
  o.userData = { ...o.userData, base: o.material.color?.clone(), baseEmissive: o.material.emissive?.clone(), ann: null };
  meshes.push(o);
}

// ------------------------------------------------------------------ Bausteine für alle Welten
const I = {};
const W = {};               // Weltdaten
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s = new THREE.Vector3();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _v = new THREE.Vector3(), _w = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const WHITE = new THREE.Color('#ffffff');

function inst(name, proto, count, layer, { colors = false, material = null } = {}) {
  const p = nodes[proto];
  const mat = material || p.material.clone();
  if (colors) mat.color.set('#ffffff');
  const im = new THREE.InstancedMesh(p.geometry, mat, count);
  im.name = name;
  im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  im.frustumCulled = false;
  if (colors) for (let i = 0; i < count; i++) im.setColorAt(i, WHITE);
  if (mat.transparent) im.renderOrder = 30;
  scene.add(im);
  register(im, layer);
  I[name] = im;
  return im;
}
function mesh(name, proto, material, layer) {
  const p = nodes[proto];
  const m = new THREE.Mesh(p.geometry, material || p.material);
  m.name = name;
  scene.add(m);
  register(m, layer);
  return m;
}
function setInst(im, i, p, q, s) {
  if (typeof s === 'number') { if (s <= 1e-4) { im.setMatrixAt(i, ZERO); return; } _s.setScalar(s); } else _s.copy(s);
  im.setMatrixAt(i, _m.compose(p, q, _s));
}
// Stab bzw. Strich von a nach b (Prototyp entlang +y, Länge 1)
function setRod(im, i, a, b, r, k = 1) {
  _v.subVectors(b, a);
  const L = _v.length();
  if (L < 1e-4 || k <= 1e-4) { im.setMatrixAt(i, ZERO); return; }
  _q.setFromUnitVectors(UP, _v.divideScalar(L));
  _s.set(r * k, L, r * k);
  im.setMatrixAt(i, _m.compose(a, _q, _s));
}
function done(...ims) { for (const im of ims) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; } }
function hideRest(im, from) { for (let i = from; i < im.count; i++) im.setMatrixAt(i, ZERO); }
const ELC = {};
const elColor = (el) => (ELC[el] ||= new THREE.Color(meta.colors[el] || '#ff00ff'));
const ERAD = { H: 0.25, C: 0.38, O: 0.36, N: 0.37, P: 0.48 };

// Wassermoleküle als Instanzen (O rot, H weiß), Farbe je Instanz änderbar
function waterInst(prefix, n, layer) {
  const o = inst(prefix + '_WO', 'V_WO', n, layer, { colors: true });
  const h = inst(prefix + '_WH', 'V_WH', n, layer, { colors: true });
  for (let i = 0; i < n; i++) o.setColorAt(i, elColor('O'));
  return { o, h };
}
function dashInst(name, n, layer, color = '#7fd4ff', emissive = 1.2) {
  const mat = nodes.V_Bruecke.material.clone();
  mat.color.set(color); mat.emissive.set(color); mat.emissiveIntensity = emissive;
  return inst(name, 'V_Bruecke', n, layer, { material: mat });
}
function glowMat(color, opacity = 0.9) {
  return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false });
}
function randQuat(q = new THREE.Quaternion()) {
  const u1 = Math.random(), u2 = Math.random(), u3 = Math.random();
  const s1 = Math.sqrt(1 - u1), s2 = Math.sqrt(u1);
  return q.set(s1 * Math.sin(2 * Math.PI * u2), s1 * Math.cos(2 * Math.PI * u2), s2 * Math.sin(2 * Math.PI * u3), s2 * Math.cos(2 * Math.PI * u3));
}
// Lage eines Symbols: lokales +y → Richtung n, Drehung spin um n
function upQuat(n, spin, q = new THREE.Quaternion()) {
  q.setFromUnitVectors(UP, n);
  return q.multiply(_q2.setFromAxisAngle(UP, spin));
}
function randInBall(R, v = new THREE.Vector3()) {
  do v.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)); while (v.lengthSq() > 1);
  return v.multiplyScalar(R);
}

// ------------------------------------------------------------------ Aufbau
function setup(gltf) {
  const root = gltf.scene;
  scene.add(root);
  root.updateMatrixWorld(true);
  root.traverse((o) => { if (o.name) nodes[o.name] = o; });
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.material = physical(o.material);
    if (o.material.transparent) o.renderOrder = 30;
    if (/^V_/.test(o.name)) { o.visible = false; return; }
    register(o);
  });
  WX = meta.worlds;
  stars();
  buildMolekuel();
  buildBruecken();
  buildIonen();
  buildOberflaeche();
  buildLipide();
  buildPhasen();
  buildPfeffer();
  buildAggregate();

  for (const a of ANNOTATIONS) a.list = meshesFor(a);
  for (const o of meshes) if (!o.userData.ann) o.userData.ann = annotationForName(o.name);

  buildUI();
  computeHome();
  goToStep(0, { instant: true });
  camera.position.copy(state.flight.toPos).sub(state.flight.toTarget).multiplyScalar(1.7).add(state.flight.toTarget);
  state.flight.fromPos.copy(camera.position);
}

// ================================================================== 1) Wassermolekül
function buildMolekuel() {
  const X = WX.molekuel, L = 0;
  const M = (W.molekuel = { X });
  const at = meta.mol.wasser.atoms;
  const mk = (name, el, r) => {
    const m = mesh(name, 'V_Atom', new THREE.MeshPhysicalMaterial({ color: elColor(el), roughness: 0.3, clearcoat: 0.6 }), L);
    m.userData.r = r;
    return m;
  };
  M.O = mk('M_O', 'O', 0.3);
  M.H = [mk('M_H1', 'H', 0.2), mk('M_H2', 'H', 0.2)];
  M.pO = new THREE.Vector3(X + at[0][1], at[0][2], at[0][3]);
  M.pH = [1, 2].map((i) => new THREE.Vector3(X + at[i][1], at[i][2], at[i][3]));
  M.O.position.copy(M.pO);
  M.H.forEach((h, i) => { h.position.copy(M.pH[i]); });
  // Stäbe
  M.stab = M.pH.map((ph, i) => {
    const s = mesh('M_Stab' + (i + 1), 'V_Stab', null, L);
    s.position.copy(M.pO);
    s.quaternion.setFromUnitVectors(UP, _v.subVectors(ph, M.pO).normalize());
    s.scale.set(0.075, M.pO.distanceTo(ph), 0.075);
    return s;
  });
  // Elektronenpaare: bindend (Ellipsoid auf der Bindung), frei (Keulen)
  const orb = nodes.V_Lobe.material;
  M.lobeB = M.pH.map((ph, i) => { const m = mesh('M_LobeB' + (i + 1), 'V_Atom', orb.clone(), L); m.renderOrder = 32; return m; });
  const u1 = M.pH[0].clone().sub(M.pO).normalize(), u2 = M.pH[1].clone().sub(M.pO).normalize();
  const bis = u1.clone().add(u2).normalize(), nrm = u1.clone().cross(u2).normalize();
  const a = 54.75 * DEG;
  M.lpDir = [1, -1].map((s) => bis.clone().multiplyScalar(-Math.cos(a)).addScaledVector(nrm, s * Math.sin(a)).normalize());
  M.lobeF = M.lpDir.map((d, i) => {
    const m = mesh('M_LobeF' + (i + 1), 'V_Lobe', orb.clone(), L);
    m.position.copy(M.pO);
    m.quaternion.setFromUnitVectors(UP, d);
    m.renderOrder = 32;
    return m;
  });
  M.el = inst('M_El', 'V_Atom', 8, L, { material: new THREE.MeshBasicMaterial({ color: '#ffe07a' }) });
  M.el.renderOrder = 33;
  // Dipol: Ladungsschwerpunkte (immer sichtbar, auch durch die Atome)
  M.cNeg = M.pO.clone();
  M.cPos = M.pH[0].clone().add(M.pH[1]).multiplyScalar(0.5);
  M.dNeg = mesh('M_Dipol_neg', 'V_Atom', glowMat('#ff5a5f'), L); M.dNeg.position.copy(M.cNeg);
  M.dPos = mesh('M_Dipol_pos', 'V_Atom', glowMat('#5a9bff'), L); M.dPos.position.copy(M.cPos);
  M.dLine = mesh('M_Dipol_linie', 'V_Stab', glowMat('#ffd166', 0.85), L);
  M.dLine.position.copy(M.cPos);
  M.dLine.quaternion.setFromUnitVectors(UP, _v.subVectors(M.cNeg, M.cPos).normalize());
  for (const m of [M.dNeg, M.dPos, M.dLine]) m.renderOrder = 50;
  // CO2 zum Vergleich
  const co = meta.mol.co2;
  M.co2 = [];
  M.co2x = X + meta.co2x;
  co.atoms.forEach((t, i) => {
    const m = new THREE.Mesh(nodes.V_Atom.geometry, new THREE.MeshPhysicalMaterial({ color: elColor(t[0]), roughness: 0.3, clearcoat: 0.6 }));
    m.name = 'C_Atom' + i;
    m.position.set(M.co2x + t[1], t[2], t[3]);
    m.userData.r = t[0] === 'C' ? 0.4 : 0.42;
    scene.add(m); register(m, L);
    M.co2.push(m);
  });
  co.sticks.forEach((s, i) => {
    const m = mesh('C_Stab' + i, 'V_Stab', null, L);
    m.position.set(M.co2x + s[0], s[1], s[2]);
    _a.set(s[3] - s[0], s[4] - s[1], s[5] - s[2]);
    m.quaternion.setFromUnitVectors(UP, _a.clone().normalize());
    m.userData.len = _a.length();
    M.co2.push(m);
  });
  M.cCO2 = mesh('C_Dipol', 'V_Atom', glowMat('#f4f1ea'), L);
  M.cCO2.position.set(M.co2x, 0, 0);
  M.cCO2.renderOrder = 50;
  for (const n of ['Pot_Wasser', 'Pot_CO2']) { nodes[n].material.transparent = true; nodes[n].renderOrder = 34; nodes[n].material.depthWrite = false; }
}

function updateMolekuel(time) {
  const M = W.molekuel;
  const f = (fn) => sv('molekuel', fn);
  const lob = f((s) => (s === 1 || s === 2 ? 1 : 0));
  const shift = f((s) => (s >= 2 ? 1 : 0));
  const pot = f((s) => (s >= 2 ? 1 : 0));
  const dip = f((s) => (s === 3 ? 1 : 0));
  const ang = f((s) => (s >= 1 ? 1 : 0));
  // Atome: bei Dipol etwas kleiner, damit die Schwerpunkte sichtbar bleiben
  const shrink = 1 - 0.35 * dip;
  M.O.scale.setScalar(0.3 * shrink);
  M.H.forEach((h) => h.scale.setScalar(0.2 * shrink));
  // bindende Elektronenpaare
  const tB = lerp(0.5, 0.3, shift);
  M.pH.forEach((ph, i) => {
    const lb = M.lobeB[i];
    lb.visible = lob > 0.01;
    lb.position.lerpVectors(M.pO, ph, tB);
    lb.quaternion.setFromUnitVectors(UP, _v.subVectors(ph, M.pO).normalize());
    lb.scale.set(0.2 * lob, 0.4 * lob, 0.2 * lob);
  });
  M.lobeF.forEach((lf) => { lf.visible = lob > 0.01; lf.scale.setScalar(Math.max(0.001, 0.85 * lob)); });
  // Elektronen (je zwei pro Paar), kreisen langsam
  let k = 0;
  const pairCenters = [
    ...M.pH.map((ph) => [_a.clone().lerpVectors(M.pO, ph, tB), ph.clone().sub(M.pO).normalize()]),
    ...M.lpDir.map((d) => [M.pO.clone().addScaledVector(d, 0.52), d]),
  ];
  for (const [c, d] of pairCenters) {
    const perp = _b.set(0, 0, 1).cross(d);
    if (perp.lengthSq() < 1e-4) perp.set(1, 0, 0);
    perp.normalize();
    const perp2 = _c.crossVectors(d, perp).normalize();
    for (const sgn of [1, -1]) {
      const ph = time * (state.motion ? 1.6 : 0) + k;
      _p.copy(c).addScaledVector(perp, sgn * 0.11 * Math.cos(ph)).addScaledVector(perp2, sgn * 0.11 * Math.sin(ph));
      setInst(M.el, k++, _p, _q.identity(), 0.055 * lob);
    }
  }
  done(M.el);
  const P = nodes.Pot_Wasser;
  P.visible = pot > 0.01;
  P.material.opacity = 0.42 * pot;
  nodes.Winkel.visible = ang > 0.01;
  nodes.Winkel.scale.setScalar(Math.max(ang, 0.001));
  nodes.Winkel.position.set(M.pO.x * (1 - ang), 0, 0);
  // Dipol
  M.dNeg.visible = M.dPos.visible = M.dLine.visible = dip > 0.01;
  M.dNeg.scale.setScalar(0.11 * dip);
  M.dPos.scale.setScalar(0.11 * dip);
  M.dLine.scale.set(0.025 * dip, M.cNeg.distanceTo(M.cPos), 0.025 * dip);
  // CO2
  const co = nodes.Pot_CO2;
  co.visible = dip > 0.01;
  co.material.opacity = 0.4 * dip;
  for (const m of M.co2) {
    m.visible = dip > 0.01;
    if (m.userData.len) m.scale.set(0.07 * dip, m.userData.len, 0.07 * dip);
    else m.scale.setScalar(Math.max(m.userData.r * 0.65 * dip, 0.001));
  }
  M.cCO2.visible = dip > 0.01;
  M.cCO2.scale.setScalar(0.13 * dip);
}

// ================================================================== 2) Wasserstoffbrücken (Simulation)
const SIM_SPEED = 0.5;      // ps Simulationszeit je Sekunde
function buildBruecken() {
  const L = 1, X = WX.bruecken;
  const B = (W.bruecken = { X, off: new THREE.Vector3(X, 0, 0) });
  B.dimer = waterInst('D', 2, L);
  B.dimerHB = dashInst('D_HB', 4, L);
  B.drop = waterInst('S', 80, L);
  B.dropHB = dashInst('S_HB', 320, L);
}
function initBruecken() {
  const B = W.bruecken;
  if (B.simD) return;
  B.simD = new WaterSim({ n: 2, rand: { typ: 'kugel', R: 1.5 }, T: 220, seed: 4 });
  B.simD.run(1.0);
  B.simS = new WaterSim({ n: 80, rand: { typ: 'kugel', R: 8.3 }, seed: 3 });
  B.simS.run(1.6);
  B.simD.findBonds(); B.simS.findBonds();
}

function drawWater(sim, wi, off, scale = 1, fadeFn = null, colorFn = null) {
  for (let i = 0; i < sim.n; i++) {
    _p.set(sim.p[i * 3] + off.x, sim.p[i * 3 + 1] + off.y, sim.p[i * 3 + 2] + off.z);
    _q.set(sim.q[i * 4], sim.q[i * 4 + 1], sim.q[i * 4 + 2], sim.q[i * 4 + 3]);
    const s = scale * (fadeFn ? fadeFn(i) : 1);
    setInst(wi.o, i, _p, _q, s);
    setInst(wi.h, i, _p, _q, s);
    if (colorFn) colorFn(i);
  }
  done(wi.o, wi.h);
}
function drawHB(sim, im, off, show, fadeFn = null) {
  let k = 0;
  if (show > 0.01) {
    for (const [i, h, j, dx, dy, dz] of sim.hb) {
      if (k >= im.count) break;
      const s = sim.s;
      _a.set(s[i * 9 + h * 3], s[i * 9 + h * 3 + 1], s[i * 9 + h * 3 + 2]);
      _b.set(s[i * 9] + dx, s[i * 9 + 1] + dy, s[i * 9 + 2] + dz);
      _v.subVectors(_b, _a);
      const d = _v.length();
      _v.divideScalar(d);
      _a.addScaledVector(_v, 0.38).add(off);
      _b.addScaledVector(_v, -0.62).add(off);
      setRod(im, k++, _a, _b, 0.06, show * (fadeFn ? fadeFn(i) : 1));
    }
  }
  hideRest(im, k);
  done(im);
}
function simStep(sim, dt, speed = SIM_SPEED) {
  if (!state.motion) return;
  const ps = Math.min(dt, 0.05) * speed;
  const n = Math.max(1, Math.round(ps / 0.002));
  for (let i = 0; i < n; i++) sim.step(ps / n);
  sim.findBonds();
}

function updateBruecken(time, dt) {
  const B = W.bruecken;
  initBruecken();
  const st = stageOf('bruecken');
  const kD = sv('bruecken', (s) => (s === 0 ? 1 : 0)), kS = 1 - kD;
  if (kD > 0.01) simStep(B.simD, dt, 0.35);
  if (kS > 0.01) simStep(B.simS, dt);
  drawWater(B.simD, B.dimer, B.off, kD);
  drawHB(B.simD, B.dimerHB, B.off, kD * (state.hbonds || st === 0 ? 1 : 0));
  drawWater(B.simS, B.drop, B.off, kS);
  drawHB(B.simS, B.dropHB, B.off, kS * (state.hbonds ? 1 : 0));
  let sum = 0;
  for (const v of B.simS.nhb) sum += v;
  B.avg = damp(B.avg ?? sum / B.simS.n, sum / B.simS.n, 1.5, dt);
  readout.rows = st === 0
    ? [['Brücke', B.simD.hb.length ? 'gebildet' : 'gelöst'], ['Abstand H···O', B.simD.hb.length ? `${fmt(hbLen(B.simD) * 100, 0)} pm` : '–'], ['Energie', '≈ 20 kJ/mol']]
    : [['Brücken gesamt', String(B.simS.hb.length)], ['je Molekül (Mittel)', fmt(B.avg)], ['simulierte Zeit', `${fmt(B.simS.time, 1)} ps`]];
  readout.bar = 0;
}
function hbLen(sim) {
  const [i, h, j, dx, dy, dz] = sim.hb[0];
  const s = sim.s;
  return Math.hypot(s[i * 9] + dx - s[i * 9 + h * 3], s[i * 9 + 1] + dy - s[i * 9 + h * 3 + 1], s[i * 9 + 2] + dz - s[i * 9 + h * 3 + 2]);
}

// ================================================================== 3) Ionen
function buildIonen() {
  const L = 2, X = WX.ionen;
  const N = (W.ionen = { X, offNa: new THREE.Vector3(X - 11, 0, 0), offCl: new THREE.Vector3(X + 11, 0, 0) });
  N.wNa = { o: null, h: null };
  const all = waterInst('I', 100, L);
  N.w = all;
  N.na = mesh('I_Na', 'V_Atom', new THREE.MeshPhysicalMaterial({ color: elColor('Na'), roughness: 0.3, clearcoat: 0.6, emissive: elColor('Na'), emissiveIntensity: 0.15 }), L);
  N.na.position.copy(N.offNa); N.na.scale.setScalar(1.0);
  N.cl = mesh('I_Cl', 'V_Atom', new THREE.MeshPhysicalMaterial({ color: elColor('Cl'), roughness: 0.3, clearcoat: 0.6, emissive: elColor('Cl'), emissiveIntensity: 0.12 }), L);
  N.cl.position.copy(N.offCl); N.cl.scale.setScalar(1.75);
  N.bind = dashInst('I_Bind', 24, L, '#ffb35c', 1.0);
  N.hb = dashInst('I_HB', 200, L, '#7fd4ff', 0.6);
  N.cO = new THREE.Color(meta.colors.O), N.cH = new THREE.Color('#ffffff');
  N.dimO = new THREE.Color(meta.colors.O).multiplyScalar(0.28), N.dimH = new THREE.Color('#ffffff').multiplyScalar(0.3);
  N.hiO = new THREE.Color('#ff6a55');
}
function initIonen() {
  const N = W.ionen;
  if (N.simNa) return;
  N.simNa = new WaterSim({ n: 50, rand: { typ: 'kugel', R: 7.1 }, ionen: [{ ...NA, p: [0, 0, 0] }], seed: 7 });
  N.simCl = new WaterSim({ n: 50, rand: { typ: 'kugel', R: 7.1 }, ionen: [{ ...CL, p: [0, 0, 0] }], seed: 8 });
  N.simNa.run(1.6); N.simCl.run(1.6);
  N.simNa.findBonds(); N.simCl.findBonds();
}
function updateIonen(time, dt) {
  const N = W.ionen;
  initIonen();
  simStep(N.simNa, dt);
  simStep(N.simCl, dt);
  const shNa = new Set(N.simNa.shell(0, 3.15)), shCl = new Set(N.simCl.shell(0, 3.85));
  N.shNa = shNa; N.shCl = shCl;
  const hl = state.huelle;
  // Na: Instanzen 0–49, Cl: 50–99
  // Hülle hervorgehoben: Moleküle vor dem Ion (zur Kamera hin) ausblenden – Blick ins Innere
  const draw = (sim, off, base, shell) => {
    _c.subVectors(camera.position, off).normalize();
    for (let i = 0; i < sim.n; i++) {
      _p.set(sim.p[i * 3] + off.x, sim.p[i * 3 + 1] + off.y, sim.p[i * 3 + 2] + off.z);
      _q.set(sim.q[i * 4], sim.q[i * 4 + 1], sim.q[i * 4 + 2], sim.q[i * 4 + 3]);
      const inS = shell.has(i);
      const front = hl && !inS ? smooth((_v.subVectors(_p, off).dot(_c) - 0.5) / -1.5 + 1) : 1;
      setInst(N.w.o, base + i, _p, _q, front);
      setInst(N.w.h, base + i, _p, _q, front);
      N.w.o.setColorAt(base + i, hl ? (inS ? N.hiO : N.dimO) : N.cO);
      N.w.h.setColorAt(base + i, hl ? (inS ? N.cH : N.dimH) : N.cH);
    }
  };
  draw(N.simNa, N.offNa, 0, shNa);
  draw(N.simCl, N.offCl, 50, shCl);
  done(N.w.o, N.w.h);
  // Ion-Dipol-Linien: Na⁺ ··· O, Cl⁻ ··· H
  let k = 0;
  if (hl) {
    for (const i of shNa) {
      const s = N.simNa.s;
      _a.set(s[i * 9], s[i * 9 + 1], s[i * 9 + 2]).add(N.offNa);
      _v.subVectors(N.offNa, _a).normalize();
      _b.copy(N.offNa).addScaledVector(_v, -1.05);
      setRod(N.bind, k++, _a.addScaledVector(_v, 0.66), _b, 0.06);
    }
    for (const i of shCl) {
      const s = N.simCl.s;
      // näheres H-Atom
      let best = 1, bd = 1e9;
      for (const h of [1, 2]) { const d = Math.hypot(s[i * 9 + h * 3], s[i * 9 + h * 3 + 1], s[i * 9 + h * 3 + 2]); if (d < bd) { bd = d; best = h; } }
      _a.set(s[i * 9 + best * 3], s[i * 9 + best * 3 + 1], s[i * 9 + best * 3 + 2]).add(N.offCl);
      _v.subVectors(N.offCl, _a).normalize();
      _b.copy(N.offCl).addScaledVector(_v, -1.8);
      if (k < N.bind.count) setRod(N.bind, k++, _a.addScaledVector(_v, 0.4), _b, 0.06);
    }
  }
  hideRest(N.bind, k);
  done(N.bind);
  // Wasserstoffbrücken zwischen den Wassermolekülen (gedämpft)
  let j = 0;
  if (state.hbonds && !hl) {
    for (const [sim, off] of [[N.simNa, N.offNa], [N.simCl, N.offCl]]) {
      for (const [i, h, jj, dx, dy, dz] of sim.hb) {
        if (j >= N.hb.count) break;
        const s = sim.s;
        _a.set(s[i * 9 + h * 3], s[i * 9 + h * 3 + 1], s[i * 9 + h * 3 + 2]);
        _b.set(s[i * 9] + dx, s[i * 9 + 1] + dy, s[i * 9 + 2] + dz);
        _v.subVectors(_b, _a).normalize();
        _a.addScaledVector(_v, 0.38).add(off);
        _b.addScaledVector(_v, -0.62).add(off);
        setRod(N.hb, j++, _a, _b, 0.045);
      }
    }
  }
  hideRest(N.hb, j);
  done(N.hb);
  N.nNa = damp(N.nNa ?? shNa.size, shNa.size, 1.2, dt);
  N.nCl = damp(N.nCl ?? shCl.size, shCl.size, 1.2, dt);
  readout.rows = [['Na⁺: Moleküle in der Hülle', fmt(N.nNa)], ['Na⁺: zum Ion zeigt', AUFGABE ? '?' : 'O (δ−)'], ['Cl⁻: Moleküle in der Hülle', fmt(N.nCl)], ['Cl⁻: zum Ion zeigt', AUFGABE ? '?' : 'H (δ+)']];
  readout.bar = 0;
}

// ================================================================== 4) Oberflächenspannung
function buildOberflaeche() {
  const L = 3, X = WX.oberflaeche;
  const O = (W.oberflaeche = { X, off: new THREE.Vector3(X, 0, 0), S: meta.slab });
  O.w = waterInst('O_W', O.S.n, L);
  O.hb = dashInst('O_HB', 400, L);
  O.haloI = mesh('O_Innen', 'V_Atom', new THREE.MeshBasicMaterial({ color: '#7fd4ff', transparent: true, opacity: 0.22, depthWrite: false }), L);
  O.haloR = mesh('O_Rand', 'V_Atom', new THREE.MeshBasicMaterial({ color: '#ffb35c', transparent: true, opacity: 0.24, depthWrite: false }), L);
  for (const h of [O.haloI, O.haloR]) { h.scale.setScalar(1.7); h.renderOrder = 36; }
  const am = new THREE.MeshPhysicalMaterial({ color: '#ffe4a8', emissive: '#ffd166', emissiveIntensity: 0.9, roughness: 0.4 });
  O.arS = inst('O_PfeilS', 'V_Stab', 12, L, { material: am });
  O.arK = inst('O_PfeilK', 'V_Spitze', 12, L, { material: am });
  const sm = new THREE.MeshPhysicalMaterial({ color: '#ff9a3c', emissive: '#ff7a1a', emissiveIntensity: 1.2, roughness: 0.4 });
  O.sumS = inst('O_SummeS', 'V_Stab', 2, L, { material: sm });
  O.sumK = inst('O_SummeK', 'V_Spitze', 2, L, { material: sm });
  for (const im of [O.arS, O.arK, O.sumS, O.sumK]) im.renderOrder = 40;
  // Rand des Ausschnitts (gestrichelte Kanten)
  const Lw = O.S.L, H = O.S.H + 1.5;
  const g = new THREE.EdgesGeometry(new THREE.BoxGeometry(Lw, H, Lw));
  const lines = new THREE.LineSegments(g, new THREE.LineDashedMaterial({ color: '#5d7090', dashSize: 0.5, gapSize: 0.4, transparent: true, opacity: 0.5 }));
  lines.computeLineDistances();
  lines.position.set(X, H / 2, 0);
  lines.layers.set(L);
  scene.add(lines);
  O.cnt = [new THREE.Color('#f2f2f2'), new THREE.Color('#9cc8f0'), new THREE.Color('#9cc8f0'), new THREE.Color('#3f8fe0'), new THREE.Color('#1f5fbf')];
}
function initOberflaeche() {
  const O = W.oberflaeche;
  if (O.sim) return;
  const S = O.S;
  O.sim = new WaterSim({ n: S.n, rand: { typ: 'platte', L: S.L, H: S.H }, seed: 5 });
  O.sim.run(2.0);
  const sim = O.sim, n = sim.n;
  const ys = Array.from({ length: n }, (_, i) => sim.p[i * 3 + 1]).sort((a, b) => b - a);
  O.ytop = ys.slice(0, 18).reduce((a, b) => a + b, 0) / 18;
  // Molekül innen: nahe (0, Mitte, 0); Oberfläche: oberste Lage nahe (4, ·, −2)
  const near = (x, y, z, f = () => true) => {
    let best = -1, bd = 1e9;
    for (let i = 0; i < n; i++) {
      if (!f(i)) continue;
      const d = Math.hypot(sim.p[i * 3] - x, sim.p[i * 3 + 1] - y, sim.p[i * 3 + 2] - z);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  };
  O.iIn = near(-3, O.ytop / 2, 0);
  O.iSurf = near(4, O.ytop, 0, (i) => sim.p[i * 3 + 1] > O.ytop - 1.5);
  sim.tether.set(O.iIn, { y: O.ytop / 2, x: -3, z: 0.3, k: 1.2 });
  sim.tether.set(O.iSurf, { y: O.ytop - 0.3, x: 4, z: 0.3, k: 1.2 });
  O.sum = [new THREE.Vector3(), new THREE.Vector3()];
  sim.run(0.4);
  sim.findBonds();
}
function updateOberflaeche(time, dt) {
  const O = W.oberflaeche;
  initOberflaeche();
  const sim = O.sim, S = O.S, hl = S.L / 2;
  simStep(sim, dt);
  // Ränder des periodischen Ausschnitts weich ausblenden; vordere Lage weg (Schnitt), damit man ins Innere sieht
  const fade = (i) => (i === O.iIn || i === O.iSurf ? 1 : smooth((hl - Math.abs(sim.p[i * 3])) / 1.0) * smooth((2.6 - sim.p[i * 3 + 2]) / 1.4) * smooth((hl + sim.p[i * 3 + 2]) / 1.0));
  const z = state.zaehlen;
  drawWater(sim, O.w, O.off, 1, fade, (i) => {
    O.w.o.setColorAt(i, z ? O.cnt[Math.min(sim.nhb[i], 4)] : elColor('O'));
    O.w.h.setColorAt(i, z ? O.cnt[Math.min(sim.nhb[i], 4)] : WHITE);
  });
  drawHB(sim, O.hb, O.off, state.hbonds ? 1 : 0, fade);
  // Summe der Brückenrichtungen je Molekül, gemittelt je Schicht
  const vec = (O.vec ||= new Float32Array(sim.n * 3));
  vec.fill(0);
  for (const [i, , j, dx, dy, dz] of sim.hb) {
    const d = Math.hypot(dx, dy, dz);
    vec[i * 3] += dx / d; vec[i * 3 + 1] += dy / d; vec[i * 3 + 2] += dz / d;
    vec[j * 3] -= dx / d; vec[j * 3 + 1] -= dy / d; vec[j * 3 + 2] -= dz / d;
  }
  O.layerSum = { top: new THREE.Vector3(), mid: new THREE.Vector3() };
  let nt = 0, nm = 0;
  for (let i = 0; i < sim.n; i++) {
    const y = sim.p[i * 3 + 1];
    if (y > O.ytop - 2.2) { O.layerSum.top.x += vec[i * 3]; O.layerSum.top.y += vec[i * 3 + 1]; O.layerSum.top.z += vec[i * 3 + 2]; nt++; }
    else if (y < O.ytop - 4.5 && y > 3.5) { O.layerSum.mid.x += vec[i * 3]; O.layerSum.mid.y += vec[i * 3 + 1]; O.layerSum.mid.z += vec[i * 3 + 2]; nm++; }
  }
  O.layerSum.top.divideScalar(Math.max(nt, 1));
  O.layerSum.mid.divideScalar(Math.max(nm, 1));
  // Hervorgehobene Moleküle, Pfeile zu den Brückenpartnern
  let k = 0;
  const vis = sv('oberflaeche', (s) => (s === 0 ? 1 : 0));
  [O.iIn, O.iSurf].forEach((m, idx) => {
    const halo = idx ? O.haloR : O.haloI;
    _c.set(sim.p[m * 3], sim.p[m * 3 + 1], sim.p[m * 3 + 2]).add(O.off);
    halo.position.copy(_c);
    halo.visible = vis > 0.01;
    for (const [i, h, j, dx, dy, dz] of sim.hb) {
      if (i !== m && j !== m) continue;
      const sgn = i === m ? 1 : -1;
      _v.set(dx * sgn, dy * sgn, dz * sgn).normalize();
      if (k < O.arS.count) {
        _a.copy(_c).addScaledVector(_v, 0.7);
        _b.copy(_c).addScaledVector(_v, 2.0);
        setRod(O.arS, k, _a, _b, 0.06, vis);
        _q.setFromUnitVectors(UP, _v);
        setInst(O.arK, k, _b, _q, _s.set(0.17, 0.42, 0.17).multiplyScalar(vis));
        k++;
      }
    }
    // dicker Pfeil: Summe gemittelt über alle Moleküle derselben Schicht (innen bzw. oberste Lage) und über die Zeit
    O.sum[idx].lerp(idx ? O.layerSum.top : O.layerSum.mid, 1 - Math.exp(-dt * 1.5));
    const L = O.sum[idx].length() * 1.6;
    if (L > 0.12 && vis > 0.01) {
      _v.copy(O.sum[idx]).divideScalar(L);
      _a.copy(_c).addScaledVector(_v, 0.8);
      _b.copy(_c).addScaledVector(_v, 0.8 + 2.2 * L);
      setRod(O.sumS, idx, _a, _b, 0.14, vis);
      _q.setFromUnitVectors(UP, _v);
      setInst(O.sumK, idx, _b, _q, _s.set(0.34, 0.7, 0.34).multiplyScalar(vis));
    } else { O.sumS.setMatrixAt(idx, ZERO); O.sumK.setMatrixAt(idx, ZERO); }
  });
  hideRest(O.arS, k); hideRest(O.arK, k);
  done(O.arS, O.arK, O.sumS, O.sumK);
  // Mittlere Zahl der Brücken: oberste Lage vs. Inneres
  let a = 0, na = 0, b = 0, nb = 0;
  for (let i = 0; i < sim.n; i++) {
    const y = sim.p[i * 3 + 1];
    if (y > O.ytop - 2.2) { a += sim.nhb[i]; na++; } else if (y < O.ytop - 4.5 && y > 3.5) { b += sim.nhb[i]; nb++; }
  }
  O.top = damp(O.top ?? a / na, a / Math.max(na, 1), 0.6, dt);
  O.mid = damp(O.mid ?? b / nb, b / Math.max(nb, 1), 0.6, dt);
  readout.rows = stageOf('oberflaeche') === 0
    ? [['Brücken je Molekül innen', fmt(O.mid)], ['… an der Oberfläche', fmt(O.top)], ...(AUFGABE ? [] : [['Summe der Kräfte innen', '≈ 0'], ['… an der Oberfläche', 'nach innen']])]
    : [['Oberflächenspannung', '72 mN/m (25 °C)'], ['Dichte Stahl : Wasser', '7,9 : 1']];
  readout.bar = 0;
}

// ================================================================== 5) Lipide (Atommodelle → Symbol)
const GROUP_ANN = { Carboxy: 'carboxy', Kette: 'kette', Kette1: 'kette', Kette2: 'kette', Doppelbindung: 'doppel', Glycerin: 'glycerin', Ester: 'ester', Phosphat: 'phosphat', Cholin: 'phosphat' };
const LIP_SETS = { palmitin: [-7, 9.5, 0], oelsaeure: [5, 9.5, 0], tg: [0, 6, 0], pl: [0, 1, 0] };
const LIP_STAGE = [['palmitin', 'oelsaeure'], ['tg'], ['pl'], ['pl']];
const SYM = { s: 1.3, y: 8 };
function buildLipide() {
  const L = 4, X = WX.lipide;
  const Lp = (W.lipide = { X, sets: {} });
  for (const [k, off] of Object.entries(LIP_SETS)) {
    const mol = meta.mol[k];
    const n = mol.atoms.length;
    const A = inst('L_A_' + k, 'V_Atom', n, L, { colors: true });
    const S = inst('L_S_' + k, 'V_Stab', mol.sticks.length, L);
    const o = new THREE.Vector3(X + off[0], off[1], off[2]);
    const pos = mol.atoms.map((t) => new THREE.Vector3(t[1], t[2], t[3]).add(o));
    A.userData.instAnn = mol.atoms.map((t) => GROUP_ANN[t[5]] || null);
    const set = { k, A, S, o, pos, atoms: mol.atoms, sticks: mol.sticks, groups: {} };
    mol.atoms.forEach((t, i) => { (set.groups[t[5]] ||= []).push(i); });
    set.center = {};
    for (const [g, ids] of Object.entries(set.groups)) {
      const c = new THREE.Vector3();
      ids.forEach((i) => c.add(pos[i]));
      set.center[g] = c.divideScalar(ids.length);
    }
    Lp.sets[k] = set;
  }
  // Symbol (Phospholipid) und Ziele der Atome beim Übergang
  const so = new THREE.Vector3(X, SYM.y + LIP_SETS.pl[1] - 1, 0);
  Lp.symK = mesh('L_SymKopf', 'V_Kopf', nodes.V_Kopf.material.clone(), L);
  Lp.symS = mesh('L_SymSchwanz', 'V_Schwanz', nodes.V_Schwanz.material.clone(), L);
  for (const m of [Lp.symK, Lp.symS]) { m.position.copy(so); m.scale.setScalar(SYM.s); m.material.transparent = true; }
  Lp.so = so;
  const pl = Lp.sets.pl;
  const s = SYM.s;
  const tail1 = [[-0.18, -0.45], [-0.18, -1.2], [-0.17, -2.05]].map(([x, y]) => new THREE.Vector3(x * 10 * s, y * 10 * s, 0).add(so));
  const tail2 = [[0.18, -0.45], [0.18, -1.05], [0.25, -1.25], [0.38, -1.65], [0.42, -2.0]].map(([x, y]) => new THREE.Vector3(x * 10 * s, y * 10 * s, 0).add(so));
  const along = (pts, t) => {
    const seg = [];
    let tot = 0;
    for (let i = 1; i < pts.length; i++) { const d = pts[i].distanceTo(pts[i - 1]); seg.push(d); tot += d; }
    let x = t * tot;
    for (let i = 0; i < seg.length; i++) { if (x <= seg[i]) return pts[i].clone().lerp(pts[i + 1], x / seg[i]); x -= seg[i]; }
    return pts[pts.length - 1].clone();
  };
  const ys = (g) => (pl.groups[g] || []).map((i) => pl.pos[i].y);
  const r1 = [Math.max(...ys('Kette1')), Math.min(...ys('Kette1'))];
  const r2 = [Math.max(...ys('Kette2'), ...ys('Doppelbindung')), Math.min(...ys('Kette2'), ...ys('Doppelbindung'))];
  const pc = new THREE.Vector3();
  let np = 0;
  pl.atoms.forEach((t, i) => { if (t[4] === 'polar') { pc.add(pl.pos[i]); np++; } });
  pc.divideScalar(np);
  pl.target = pl.atoms.map((t, i) => {
    const p = pl.pos[i];
    if (t[4] === 'polar') return p.clone().sub(pc).multiplyScalar(0.28).add(so);
    const two = t[5] === 'Kette2' || t[5] === 'Doppelbindung';
    const r = two ? r2 : r1;
    return along(two ? tail2 : tail1, clamp((r[0] - p.y) / (r[0] - r[1]), 0, 1)).add(new THREE.Vector3(0, 0, p.z * 0.3));
  });
  Lp.cPolar = new THREE.Color(meta.colors.kopf);
  Lp.cApolar = new THREE.Color(meta.colors.schwanz);
}
function updateLipide(time) {
  const Lp = W.lipide;
  const morph = sv('lipide', (s) => (s === 3 ? 1 : 0));
  const pol = state.polar;
  for (const set of Object.values(Lp.sets)) {
    const w = sv('lipide', (s) => (LIP_STAGE[s].includes(set.k) ? 1 : 0));
    const vis = w > 0.01;
    set.A.visible = set.S.visible = vis;
    if (!vis) continue;
    const isPl = set.k === 'pl';
    const mk = isPl ? smooth(morph * 1.25) : 0;
    const fade = isPl ? 1 - smooth((morph - 0.45) / 0.5) : 1;
    set.atoms.forEach((t, i) => {
      _p.copy(set.pos[i]);
      if (mk > 0) _p.lerp(set.target[i], mk);
      const r = (ERAD[t[0]] || 0.35) * w * fade * (1 - 0.4 * mk);
      setInst(set.A, i, _p, _q.identity(), r);
      const c = elColor(t[0]);
      set.A.setColorAt(i, pol ? tmpColor.copy(c).lerp(t[4] === 'polar' ? Lp.cPolar : Lp.cApolar, 0.75) : c);
    });
    const sf = w * (isPl ? 1 - smooth(morph * 2) : 1);
    set.sticks.forEach((s, i) => {
      _a.set(s[0], s[1], s[2]).add(set.o);
      _b.set(s[3], s[4], s[5]).add(set.o);
      setRod(set.S, i, _a, _b, s[6] === 2 ? 0.07 : 0.11, sf);
    });
    done(set.A, set.S);
  }
  const sk = smooth((morph - 0.35) / 0.65);
  for (const m of [Lp.symK, Lp.symS]) {
    m.visible = sk > 0.01;
    m.material.opacity = sk;
    m.material.depthWrite = sk > 0.98;
  }
}
const tmpColor = new THREE.Color();

// ================================================================== 6) Öl und Wasser
function buildPhasen() {
  const L = 5, X = WX.phasen;
  const P = meta.phasen;
  const hw = P.w / 2 - 2, hh = P.h - 2, hd = P.d / 2 - 2;
  const Ph = (W.phasen = { X, items: [] });
  const inBox = (v, yr) => v.set(rand(-hw, hw), rand(yr[0], yr[1]), rand(-hd, hd));
  const startPos = () => inBox(new THREE.Vector3(), [-hh, hh]);
  // Wasser
  const NW = 260;
  Ph.w = waterInst('P_W', NW, L);
  // Ränder je Art; Ziel im passenden Bereich
  const add = (kind, im, idx, end, qe, extra = {}) => Ph.items.push({ kind, im, idx, s: startPos().add(_v.set(X, 0, 0)), e: end.add(_v.set(X, 0, 0)), qs: randQuat(), qe, d: Math.random(), ph: Math.random() * 6.28, ...extra });
  for (let i = 0; i < NW; i++) add('w', null, i, inBox(new THREE.Vector3(), [-hh, -2.2]), randQuat());
  // Fett (Triglycerid): ganz im Öl
  const NT = 12;
  Ph.tgK = inst('P_TGKopf', 'V_TGKopf', NT, L);
  Ph.tgS = inst('P_TGSchwanz', 'V_TGSchwanz', NT, L);
  for (let i = 0; i < NT; i++) {
    let p, q, ok = false;
    for (let tries = 0; tries < 200 && !ok; tries++) {
      p = inBox(new THREE.Vector3(), [5, hh - 2]);
      q = randQuat();
      _v.set(0, -17, 0).applyQuaternion(q).add(p);
      ok = Math.abs(_v.x) < hw && _v.y > 3 && _v.y < hh && Math.abs(_v.z) < hd;
    }
    add('tg', null, i, p, q);
  }
  // Phospholipide an der Grenzfläche: Kopf im Wasser, Schwänze ins Öl
  Ph.plK = inst('P_Kopf', 'V_Kopf', 24, L);
  Ph.plS = inst('P_Schwanz', 'V_Schwanz', 24, L);
  let j = 0;
  for (let a = 0; a < 6; a++) for (let b = 0; b < 4; b++) {
    const p = new THREE.Vector3(-hw + 4 + a * ((2 * hw - 8) / 5) + rand(-1.2, 1.2), -2.2, -hd + 3 + b * ((2 * hd - 6) / 3) + rand(-1, 1));
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI).multiply(_q2.setFromAxisAngle(UP, rand(0, 6.28)));
    add('pl', null, j++, p, q);
  }
  // Glucose und Ionen im Wasser
  Ph.glc = inst('P_Glc', 'V_Glucose', 6, L);
  for (let i = 0; i < 6; i++) add('glc', null, i, inBox(new THREE.Vector3(), [-hh + 3, -8]), randQuat());
  Ph.ion = inst('P_Ion', 'V_Atom', 6, L, { colors: true });
  for (let i = 0; i < 6; i++) {
    Ph.ion.setColorAt(i, elColor(i < 3 ? 'Na' : 'Cl'));
    add('ion', null, i, inBox(new THREE.Vector3(), [-hh + 3, -8]), new THREE.Quaternion(), { r: i < 3 ? 1.0 : 1.75 });
  }
  Ph.anchor = { glc: Ph.items.find((x) => x.kind === 'glc'), tg: Ph.items.find((x) => x.kind === 'tg'), pl: Ph.items.filter((x) => x.kind === 'pl')[9] };
}
function updatePhasen(time) {
  const Ph = W.phasen;
  const t = exp.phasen.t;
  const jit = state.motion ? 1 : 0;
  for (const it of Ph.items) {
    const k = easeInOut(smooth((t - 1 - it.d * 4) / 4.5));
    _p.lerpVectors(it.s, it.e, k);
    const amp = (it.kind === 'w' ? 0.6 : 0.35) * jit;
    _p.x += amp * Math.sin(time * 1.3 + it.ph); _p.y += amp * Math.sin(time * 1.1 + it.ph * 2); _p.z += amp * Math.sin(time * 0.9 + it.ph * 3);
    _q.slerpQuaternions(it.qs, it.qe, k);
    it.cur = it.cur || new THREE.Vector3();
    it.cur.copy(_p);
    if (it.kind === 'w') { setInst(Ph.w.o, it.idx, _p, _q, 1); setInst(Ph.w.h, it.idx, _p, _q, 1); }
    else if (it.kind === 'tg') { setInst(Ph.tgK, it.idx, _p, _q, 1); setInst(Ph.tgS, it.idx, _p, _q, 1); }
    else if (it.kind === 'pl') { setInst(Ph.plK, it.idx, _p, _q, 1); setInst(Ph.plS, it.idx, _p, _q, 1); }
    else if (it.kind === 'glc') setInst(Ph.glc, it.idx, _p, _q, 1);
    else setInst(Ph.ion, it.idx, _p, _q, it.r);
  }
  done(Ph.w.o, Ph.w.h, Ph.tgK, Ph.tgS, Ph.plK, Ph.plS, Ph.glc, Ph.ion);
  const K = smooth((t - 4) / 7);
  nodes.Phase_Wasser.material.opacity = 0.32 * K;
  nodes.Phase_Oel.material.opacity = 0.26 * K;
  nodes.Phase_Wasser.visible = nodes.Phase_Oel.visible = K > 0.01;
  readout.rows = [['Zustand', t < 1 ? 'geschüttelt: alles gemischt' : t < 9 ? 'die Teilchen ordnen sich' : 'getrennt: Öl oben, Wasser unten'],
    ['Wasser (unten)', t > 9 ? 'Wasser, Glucose, Ionen' : '–'], ['Öl (oben)', t > 9 ? 'Fett' : '–'], ['Grenzfläche', t > 9 ? 'Phospholipide' : '–']];
  readout.bar = clamp(t / expDur('phasen'), 0, 1);
}

// ================================================================== 7) Pfefferversuch
function buildPfeffer() {
  const L = 6, X = WX.pfeffer;
  const F = meta.pfeffer;
  const Pf = (W.pfeffer = { X, F });
  const NP = 300;
  Pf.pep = inst('F_Pfeffer', 'V_Pfeffer', NP, L);
  Pf.flakes = [];
  for (let i = 0; i < NP; i++) {
    const r = (F.sr - 1.2) * Math.sqrt(Math.random()), a = Math.random() * 6.283;
    Pf.flakes.push({ r, a, s: rand(0.7, 1.6), m: rand(0.2, 2.4), edge: rand(0.4, 2.4), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(rand(-0.15, 0.15), rand(0, 6.28), rand(-0.15, 0.15))), da: rand(-0.04, 0.04) });
  }
  Pf.drop = nodes.Tropfen;
  Pf.drop.userData.base = Pf.drop.position.clone();
  Pf.wave = new THREE.Mesh(new THREE.TorusGeometry(1, 0.08, 8, 96), new THREE.MeshBasicMaterial({ color: '#cfeaff', transparent: true, opacity: 0.5, depthWrite: false }));
  Pf.wave.rotation.x = Math.PI / 2;
  Pf.wave.layers.set(L);
  scene.add(Pf.wave);
  // Lupe: Wassermoleküle (Schnitt), Brücken an der Oberfläche, Lipide, Pfefferkorn
  const sc = 0.3, R = F.lr / sc - 3, ys = -6;
  Pf.sc = sc; Pf.R = R; Pf.ys = ys;
  Pf.lc = new THREE.Vector3(F.lx, F.ly, 0);
  const mol = [];
  const top = [], second = [];
  for (let j = 0; j < 30; j++) {
    const y = ys - 1.4 - j * 3.1;
    for (let i = -24; i <= 24; i++) {
      const x = i * 3.25 + (j % 2) * 1.6;
      if (Math.hypot(x, y) > R - 1.5) continue;
      mol.push({ x, y, q: randQuat(), ph: Math.random() * 6.28, row: j });
      if (j === 0) top.push(mol.length - 1);
      if (j === 1) second.push(mol.length - 1);
    }
  }
  Pf.mol = mol;
  Pf.lw = waterInst('L_W', mol.length, L);
  // Brücken: Nachbarn in der obersten Lage und zur zweiten Lage
  Pf.pairs = [];
  for (let a = 0; a < top.length - 1; a++) Pf.pairs.push([top[a], top[a + 1]]);
  for (const t of top) {
    let best = -1, bd = 1e9;
    for (const s of second) { const d = Math.hypot(mol[t].x - mol[s].x, mol[t].y - mol[s].y); if (d < bd) { bd = d; best = s; } }
    if (best >= 0 && bd < 4) Pf.pairs.push([t, best]);
  }
  Pf.lhb = dashInst('L_HB', Pf.pairs.length, L);
  Pf.lip = [];
  for (let j = 0; j < 18; j++) Pf.lip.push({ x: -68 + 8 * j + rand(-0.8, 0.8), spin: rand(0, 6.28), ph: Math.random() * 6.28 });
  Pf.lk = inst('L_Kopf', 'V_Kopf', Pf.lip.length, L);
  Pf.ls = inst('L_Schwanz', 'V_Schwanz', Pf.lip.length, L);
  Pf.lpep = mesh('L_Pfeffer', 'V_Pfeffer', null, L);
  Pf.lpep.userData.noPick = false;
  for (const im of [Pf.lw.o, Pf.lw.h, Pf.lhb, Pf.lk, Pf.ls]) im.renderOrder = 35;
  Pf.lpep.renderOrder = 35;
  nodes.Lupe_Grund.renderOrder = 20;
}
const toLupe = (Pf, x, y, z, out) => out.set(Pf.lc.x + x * Pf.sc, Pf.lc.y + y * Pf.sc, z * Pf.sc);
function updatePfeffer(time) {
  const Pf = W.pfeffer, F = Pf.F;
  const t = exp.pfeffer.t;
  const tipY = F.pipY - 0.5;
  // Tropfen
  const d = Pf.drop;
  const grow = smooth(t / 1.4);
  const fall = clamp((t - 1.6) / 0.6, 0, 1);
  const hit = t > 2.2;
  const spread = smooth((t - 2.2) / 0.5);
  d.visible = t > 0.05 && spread < 0.99;
  d.position.set(F.sx, hit ? F.wl : lerp(tipY - 0.55 * grow, F.wl + 0.3, fall * fall), 0);
  d.scale.set(1 + 3 * spread, Math.max(0.001, grow * (1 - 0.85 * spread)), 1 + 3 * spread);
  // Front des Films auf der Schale
  const Rend = F.sr - 3;
  const R = hit ? Rend * (1 - Math.exp(-(t - 2.2) / 0.55)) : 0;
  Pf.wave.visible = hit && t < 4.5;
  Pf.wave.position.set(F.sx, F.wl + 0.05, 0);
  Pf.wave.scale.setScalar(Math.max(R + 0.6, 0.01));
  Pf.wave.material.opacity = 0.55 * (1 - smooth((t - 2.6) / 1.8));
  // Pfeffer
  Pf.flakes.forEach((f, i) => {
    let r = f.r, a = f.a;
    if (hit) {
      const push = R + f.m;
      if (push > r) { r = Math.min(push, F.sr - f.edge); a += f.da * smooth((push - f.r) / 6); }
    }
    _p.set(F.sx + r * Math.cos(a), F.wl + 0.06, r * Math.sin(a));
    if (state.motion) { _p.x += 0.04 * Math.sin(time * 0.7 + i); _p.z += 0.04 * Math.cos(time * 0.6 + i * 1.3); }
    setInst(Pf.pep, i, _p, f.q, f.s);
  });
  done(Pf.pep);
  // Lupe (Zeitlupe): Front wandert von links nach rechts
  const xf = -84 + 200 * smooth((t - 2.6) / 8.5);
  Pf.xf = xf;
  const jit = state.motion ? 1 : 0;
  const lipPresent = [];
  Pf.lip.forEach((l, j) => {
    const k = smooth((xf - l.x + 4) / 10);
    const x = Math.min(l.x, xf - 2);
    const tilt = lerp(65, 8, smooth((xf - l.x) / 40)) * DEG;
    if (k > 0.02) lipPresent.push(x);
    toLupe(Pf, x + 0.3 * jit * Math.sin(time + l.ph), Pf.ys - 2.6, 0, _p);
    _q.setFromAxisAngle(_v.set(0, 0, 1), Math.PI - tilt + 0.06 * jit * Math.sin(time * 0.8 + l.ph));
    _q.multiply(_q2.setFromAxisAngle(UP, l.spin));
    setInst(Pf.lk, j, _p, _q, k * Pf.sc);
    setInst(Pf.ls, j, _p, _q, k * Pf.sc);
  });
  done(Pf.lk, Pf.ls);
  const nearLip = (x) => lipPresent.some((lx) => Math.abs(lx - x) < 3.6);
  Pf.mol.forEach((m, i) => {
    let s = 1, dy = 0;
    if (m.row === 0 && nearLip(m.x)) { s = 0; }
    toLupe(Pf, m.x + 0.18 * jit * Math.sin(time * 1.7 + m.ph), m.y + dy + 0.18 * jit * Math.cos(time * 1.3 + m.ph), 0, _p);
    _q.copy(m.q);
    if (jit) _q.multiply(_q2.setFromAxisAngle(UP, 0.3 * Math.sin(time * 0.9 + m.ph)));
    setInst(Pf.lw.o, i, _p, _q, s * Pf.sc);
    setInst(Pf.lw.h, i, _p, _q, s * Pf.sc);
  });
  done(Pf.lw.o, Pf.lw.h);
  Pf.pairs.forEach(([a, b], i) => {
    const ma = Pf.mol[a], mb = Pf.mol[b];
    const broken = nearLip(ma.x) || nearLip(mb.x);
    toLupe(Pf, ma.x, ma.y, 0, _a); toLupe(Pf, mb.x, mb.y, 0, _b);
    _v.subVectors(_b, _a).normalize();
    _a.addScaledVector(_v, 0.7 * Pf.sc); _b.addScaledVector(_v, -0.7 * Pf.sc);
    setRod(Pf.lhb, i, _a, _b, 0.2 * Pf.sc, broken || !state.hbonds ? 0 : 1);
  });
  done(Pf.lhb);
  // Pfefferkorn in der Lupe: wird von der Front weggeschoben
  const px = Math.max(36, xf + 22);
  const out = smooth((Pf.R - 14 - px) / 8);
  toLupe(Pf, px, Pf.ys + 1.5, 0, Pf.lpep.position);
  Pf.lpep.scale.set(40 * Pf.sc * out, 40 * Pf.sc * out, 40 * Pf.sc * out);
  Pf.lpep.visible = out > 0.01;
  const gam = hit ? lerp(72, 30, smooth((t - 2.2) / 2.5)) : 72;
  readout.rows = [['Oberflächenspannung Mitte', `${Math.round(gam)} mN/m`], ['… am Rand', '72 mN/m'],
    ['Pfeffer', !hit ? 'gleichmäßig verteilt' : R < Rend * 0.9 ? 'weicht nach außen aus' : 'am Rand gesammelt'], ['Lupe', 'Zeitlupe, Teilchenebene']];
  readout.bar = clamp(t / expDur('pfeffer'), 0, 1);
}

// ================================================================== 8) Micelle und Vesikel
function buildAggregate() {
  const L = 7, X = WX.aggregate;
  const A = (W.aggregate = { X, c: new THREE.Vector3(X, 0, 0) });
  const Mi = meta.micelle;
  A.mic = Mi.dir.map((d) => {
    const n = new THREE.Vector3().fromArray(d);
    return { n, e: n.clone().multiplyScalar(Mi.r).add(A.c), qe: upQuat(n, rand(0, 6.28)), s: randInBall(58).add(A.c), qs: randQuat(), d: Math.random(), ph: Math.random() * 6.28 };
  });
  A.fk = inst('A_FKopf', 'V_FKopf', A.mic.length, L);
  A.fs = inst('A_FSchwanz', 'V_FSchwanz', A.mic.length, L);
  // Wasser um die Micelle
  const NW = 320;
  A.wm = [];
  for (let i = 0; i < NW; i++) {
    const v = new THREE.Vector3();
    do randInBall(72, v); while (v.length() < 27);
    A.wm.push({ p: v.add(A.c), q: randQuat(), ph: Math.random() * 6.28 });
  }
  A.w = waterInst('A_W', NW, L);
  // Vesikel
  const V = meta.vesikel;
  A.V = V;
  A.ves = V.lip.map(([leaf, th, ph, spin]) => ({ leaf, th, ph, spin, s: randInBall(330).add(A.c), qs: randQuat(), d: Math.random(), jp: Math.random() * 6.28, front: Math.sin(th) * Math.sin(ph) > 0.04 }));
  A.vk = inst('A_Kopf', 'V_KopfL', A.ves.length, L);
  A.vs = inst('A_Schwanz', 'V_SchwanzL', A.ves.length, L);
  A.inner = nodes.Wasser_Innen;
  A.inner.material.depthWrite = false;
  A.mid = new THREE.Vector3();
}
// Lage eines Vesikel-Lipids bei Krümmung c (0 = flacher Fleck, 1 = geschlossenes Vesikel)
function vesPose(l, c, P, N) {
  const R = W.aggregate.V.rm;
  const sh = Math.sin(l.th / 2);
  if (c < 1e-3) {
    const s = 2 * R * sh;
    P.set(s * Math.cos(l.ph), 0, s * Math.sin(l.ph));
    N.set(0, 1, 0);
  } else {
    const rho = R / c;
    const al = 2 * Math.asin(Math.min(1, c * sh));
    const sa = Math.sin(al), ca = Math.cos(al);
    N.set(sa * Math.cos(l.ph), ca, sa * Math.sin(l.ph));
    P.set(rho * N.x, rho * (ca - 1), rho * N.z);
  }
}
function updateAggregate(time) {
  const A = W.aggregate;
  const st = stageOf('aggregate');
  const vm = sv('aggregate', (s) => (s === 0 ? 1 : 0)), vv = 1 - vm;
  const t = exp.aggregate.t;
  const jit = state.motion ? 1 : 0;
  const cut = state.schnitt;
  // Micelle
  const tm = st === 0 ? t : 99;
  A.fk.visible = A.fs.visible = vm > 0.01;
  if (vm > 0.01) {
    A.mic.forEach((m, i) => {
      const k = easeInOut(smooth((tm - 0.5 - m.d * 4) / 5));
      _p.lerpVectors(m.s, m.e, k);
      const amp = lerp(1.6, 0.3, k) * jit;
      _p.x += amp * Math.sin(time * 1.1 + m.ph); _p.y += amp * Math.sin(time * 0.9 + m.ph * 2); _p.z += amp * Math.sin(time * 1.3 + m.ph * 3);
      _q.slerpQuaternions(m.qs, m.qe, k);
      const sc = vm * (cut && m.n.z > 0.18 ? 0 : 1);
      setInst(A.fk, i, _p, _q, sc);
      setInst(A.fs, i, _p, _q, sc);
    });
    done(A.fk, A.fs);
  }
  A.w.o.visible = A.w.h.visible = vm > 0.01;
  if (vm > 0.01) {
    A.wm.forEach((w, i) => {
      _p.copy(w.p);
      if (jit) { _p.x += 0.4 * Math.sin(time * 1.5 + w.ph); _p.y += 0.4 * Math.cos(time * 1.2 + w.ph); }
      const sc = vm * (cut && w.p.z > 0 ? 0 : 1);
      setInst(A.w.o, i, _p, w.q, sc);
      setInst(A.w.h, i, _p, w.q, sc);
    });
    done(A.w.o, A.w.h);
  }
  // Vesikel
  const tv = st === 1 ? t : 0;
  A.vk.visible = A.vs.visible = vv > 0.01;
  const c = smooth((tv - 8) / 7);
  A.c_ = c;
  if (vv > 0.01) {
    // Mittelpunkt der Zielform (damit das Gebilde in der Bildmitte bleibt)
    const mid = A.mid.set(0, 0, 0);
    if (c > 1e-3) {
      let n = 0;
      for (const l of A.ves) { vesPose(l, c, _a, _b); mid.add(_a); n++; }
      mid.divideScalar(n);
    }
    const d = A.V.d;
    A.ves.forEach((l, i) => {
      vesPose(l, c, _a, _b);
      _a.sub(mid).addScaledVector(_b, l.leaf * d).add(A.c);
      _w.copy(_b).multiplyScalar(l.leaf);
      upQuat(_w, l.spin, _q);
      const k = easeInOut(smooth((tv - 0.3 - l.d * 3.2) / 4));
      _p.lerpVectors(l.s, _a, k);
      const amp = lerp(3, 0.6, k) * jit;
      _p.x += amp * Math.sin(time * 0.9 + l.jp); _p.y += amp * Math.sin(time * 1.1 + l.jp * 2); _p.z += amp * Math.sin(time * 0.8 + l.jp * 3);
      _q2.copy(l.qs).slerp(_q, k);
      const sc = vv * (cut && l.front ? 0 : 1);
      setInst(A.vk, i, _p, _q2, sc);
      setInst(A.vs, i, _p, _q2, sc);
    });
    done(A.vk, A.vs);
  }
  const wi = vv * smooth((tv - 14.5) / 2);
  A.inner.visible = wi > 0.01;
  A.inner.material.opacity = 0.24 * wi;
  if (st === 0) {
    readout.rows = [['Zustand', tm < 1.5 ? 'einzeln im Wasser' : tm < 8.5 ? 'lagern sich zusammen' : 'Micelle'], ['Moleküle', String(A.mic.length)], ['Durchmesser', '≈ 4 nm'], ['Inneres', 'Schwänze, kein Wasser']];
  } else {
    readout.rows = [['Zustand', tv < 1 ? 'einzeln im Wasser' : tv < 7.5 ? 'Doppelschicht-Fleck bildet sich' : tv < 8.3 ? 'Fleck mit offenem Rand' : c < 0.98 ? 'Fleck krümmt sich' : 'Vesikel (geschlossen)'],
      ['Lipide', `${A.V.nOut} außen · ${A.V.nIn} innen`], ['Durchmesser', '≈ 25 nm'], ['Rand', c < 0.98 ? 'offen: Schwänze am Wasser' : 'keiner']];
  }
  readout.bar = clamp(t / expDur('aggregate'), 0, 1);
}

// ------------------------------------------------------------------ Annotationen
const matchName = (p, name) => name === p || name.startsWith(p);
function annotationForName(name) {
  for (const a of ANNOTATIONS) for (const p of a.meshes) if (matchName(p, name)) return a;
  return null;
}
function meshesFor(a) { return meshes.filter((o) => a.meshes.some((p) => matchName(p, o.name))); }
const annById = (id) => ANNOTATIONS.find((a) => a.id === id);

// ------------------------------------------------------------------ Kamera
function computeHome() {
  const aspect = innerWidth / innerHeight;
  state.distScale = aspect >= 1.45 ? 1 : 1.45 / aspect;
}
function homeView(w) { const h = HOME[w]; return Array.isArray(h) ? h[stageOf(w)] : h; }
function homeTarget(w) { const h = Array.isArray(HOME[w]) ? HOME[w][0] : HOME[w]; return new THREE.Vector3(WX[w] + h.t[0], h.t[1], h.t[2]); }
function viewToPose(v, w) {
  const t = new THREE.Vector3().fromArray(v.t || [0, 0, 0]);
  t.x += WX[w];
  const d = Math.min(v.d * state.distScale, DIST[w][1] * 0.95);
  const az = v.az * DEG, el = v.el * DEG;
  const p = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).multiplyScalar(d).add(t);
  return { pos: p, target: t };
}
function flyTo(pos, target, dur = 1.6) {
  state.flight = { fromPos: camera.position.clone(), fromTarget: controls.target.clone(), toPos: pos.clone(), toTarget: target.clone(), t: 0, dur };
}
function currentView() {
  const s = TOUR[state.tourIdx];
  return s.world === state.world && (s.stage == null || s.stage === stageOf(state.world)) ? s.view : homeView(state.world);
}
function resetView() { const p = viewToPose(currentView(), state.world); flyTo(p.pos, p.target); }
function focusOn(a) {
  const box = new THREE.Box3();
  for (const o of a.list) if (o.visible && !o.isInstancedMesh && o.material?.depthTest !== false) box.expandByObject(o);
  const sc = SCALE[state.world] / 46;
  if (box.isEmpty() || box.getSize(_v).length() > 60 * sc) {
    const p = anchorPos(a, new THREE.Vector3());
    if (!p) return;
    box.setFromCenterAndSize(p, new THREE.Vector3(6, 6, 6).multiplyScalar(sc));
  }
  const c = box.getCenter(new THREE.Vector3());
  const r = box.getSize(new THREE.Vector3()).length() * 0.5;
  const dir = camera.position.clone().sub(controls.target).normalize();
  const dist = clamp((r / Math.sin((camera.fov * DEG) / 2)) * 1.1, DIST[state.world][0] * 2, DIST[state.world][1] * 0.6);
  flyTo(c.clone().addScaledVector(dir, dist), c, 1.2);
}
canvas.addEventListener('pointerdown', () => { state.flight = null; state.zoomGoal = null; });
canvas.addEventListener('wheel', () => { state.flight = null; state.zoomGoal = null; }, { passive: true });

function setWorld(w, fly = true) {
  const changed = state.world !== w;
  state.world = w;
  const L = WL(w);
  camera.layers.set(L);
  ray.layers.set(L);
  controls.minDistance = DIST[w][0];
  controls.maxDistance = DIST[w][1];
  scene.fog.density = 0.16 / SCALE[w];
  if (gtao) gtao.updateGtaoMaterial({ radius: 0.5 * SCALE[w] / 46 });
  document.querySelectorAll('[data-world]').forEach((b) => b.classList.toggle('on', b.dataset.world === w));
  $('procName').textContent = WORLDS[w].name;
  $('proc').classList.toggle('has-stages', !!WORLDS[w].stages);
  $('proc').classList.toggle('has-exp', !!WORLDS[w].exp);
  document.querySelectorAll('#partList li[data-w]').forEach((li) => li.classList.toggle('hide', li.dataset.w !== w));
  document.querySelectorAll('.chip.wchip').forEach((c) => c.classList.toggle('show', c.dataset.w === w));
  buildStageBtns();
  if (changed && exp[w]) resetExp(w);
  updateExpUI();
  if (fly) resetView();
}

function buildStageBtns() {
  const w = state.world, sb = $('stageBtns');
  sb.innerHTML = '';
  (WORLDS[w].stages || []).forEach((s, i) => {
    const b = document.createElement('button');
    b.className = 'pbtn';
    b.dataset.stage = i;
    b.title = `${s.who}: ${s.name}`;
    b.textContent = s.short;
    b.addEventListener('click', () => {
      stopTour();
      setStage(w, i);
      if (exp[w]) { resetExp(w); exp[w].running = true; updateExpUI(); }
      resetView();
    });
    sb.appendChild(b);
  });
  updateStageUI();
}
function setStage(w, s, { instant = false } = {}) {
  const S = stg[w];
  if (!S) return;
  if (s === S.to && S.k >= 1 && !instant) { updateStageUI(); return; }
  S.from = S.k < 0.5 ? S.from : S.to;
  S.to = s;
  S.k = instant ? 1 : 0;
  if (instant) S.from = s;
  updateStageUI();
}
function updateStageUI() {
  const w = state.world, S = stg[w];
  if (!S) return;
  document.querySelectorAll('#stageBtns [data-stage]').forEach((b) => b.classList.toggle('on', +b.dataset.stage === S.to));
  const st = WORLDS[w].stages[S.to];
  $('stageWho').textContent = st.who;
  $('stageModel').textContent = st.name;
}

// ------------------------------------------------------------------ Abläufe
function resetExp(w) {
  if (!exp[w]) return;
  exp[w].t = 0;
  exp[w].running = false;
  updateExpUI();
}
function updateExpUI() {
  const w = state.world, e = exp[w];
  if (!e) return;
  const run = WORLDS[w].run || 'Start';
  $('btnRun').textContent = e.running ? '❚❚ Pause' : e.t >= expDur(w) ? '↺ Nochmal' : `▶ ${run}`;
  $('btnRun').classList.toggle('on', e.running);
}
function stepExp(dt) {
  const w = state.world, e = exp[w];
  if (!e || !e.running) return;
  e.t += dt;
  if (e.t >= expDur(w)) { e.t = expDur(w); e.running = false; updateExpUI(); }
}
const readout = { rows: [], bar: 0 };

// ------------------------------------------------------------------ UI
const hotspots = [];
const tags = [];
function buildUI() {
  const list = $('partList');
  let n = 0;
  GROUPS.forEach(([w, label, ids]) => {
    list.insertAdjacentHTML('beforeend', `<li class="grp" data-w="${w}">${label}</li>`);
    for (const id of ids) {
      const a = annById(id);
      a.no = ++n;
      const li = document.createElement('li');
      li.dataset.w = w;
      li.innerHTML = `<button data-id="${a.id}"><span class="n">${String(a.no).padStart(2, '0')}</span><span class="dot" style="background:${a.color}"></span><span>${a.title}</span></button>`;
      li.firstChild.addEventListener('click', () => select(a.id, true));
      list.appendChild(li);
    }
  });
  $('partCount').textContent = String(n);
  $('indexToggle').addEventListener('click', () => {
    const c = $('index').classList.toggle('collapsed');
    $('indexToggle').setAttribute('aria-expanded', String(!c));
  });
  if (innerWidth < 1100 || innerHeight < 760) $('index').classList.add('collapsed');
  if (AUFGABE) $('eyebrow').textContent = 'Biologie · EF · Aufgabenfassung';

  CHAPTERS.forEach(([, , ws], ci) => {
    const box = $('worlds' + ci);
    for (const w of ws) {
      const b = document.createElement('button');
      b.className = 'pbtn';
      b.dataset.world = w;
      b.title = WORLDS[w].name;
      b.textContent = WORLDS[w].short;
      b.addEventListener('click', () => { stopTour(); setWorld(w); });
      box.appendChild(b);
    }
  });
  $('btnRun').addEventListener('click', () => {
    const w = state.world, e = exp[w];
    stopTour();
    if (e.t >= expDur(w)) e.t = 0;
    e.running = !e.running;
    updateExpUI();
  });
  $('btnReset').addEventListener('click', () => resetExp(state.world));

  const host = $('hotspots');
  for (const a of ANNOTATIONS) {
    const el = document.createElement('button');
    el.className = 'hs';
    el.style.setProperty('--c', a.color);
    el.setAttribute('aria-label', a.title);
    el.innerHTML = `<span class="ring">${a.no}</span><span class="lbl">${a.title}</span>`;
    el.addEventListener('click', (ev) => { ev.stopPropagation(); select(a.id); });
    host.appendChild(el);
    hotspots.push({ a, el, pos: new THREE.Vector3() });
  }
  buildTags(host);

  buildTimeline();
  $('play').addEventListener('click', togglePlay);
  $('scrub').addEventListener('input', () => {
    const v = +$('scrub').value / 1000;
    const i = Math.floor(v);
    if (i !== state.tourIdx) goToStep(i);
    state.tourT = (v - i) * TOUR[state.tourIdx].seconds;
  });
  $('phasePrev').addEventListener('click', () => step(-1));
  $('phaseNext').addEventListener('click', () => step(1));

  const toggle = (id, keyName, after) => chip(id, () => { state[keyName] = !state[keyName]; setChip(id, state[keyName]); after?.(); });
  toggle('motion', 'motion');
  toggle('hbonds', 'hbonds');
  toggle('zaehlen', 'zaehlen');
  toggle('huelle', 'huelle');
  toggle('polar', 'polar');
  toggle('schnitt', 'schnitt');
  toggle('labels', 'labels', () => $('hotspots').classList.toggle('hide-labels', !state.labels));
  $('reset').addEventListener('click', resetView);
  $('infoClose').addEventListener('click', () => select(null));
  $('infoFocus').addEventListener('click', () => state.selected && focusOn(state.selected));
  const cycle = (d) => {
    const order = ANNOTATIONS.filter((a) => a.world === state.world && visibleInStage(a)).sort((x, y) => x.no - y.no);
    if (!order.length) return;
    const i = state.selected ? order.indexOf(state.selected) : -1;
    select(order[(i + d + order.length) % order.length].id, true);
  };
  $('infoPrev').addEventListener('click', () => cycle(-1));
  $('infoNext').addEventListener('click', () => cycle(1));

  const slider = $('zoomSlider');
  slider.addEventListener('input', () => { state.zoomGoal = sliderToDist(+slider.value); state.sliderActive = true; state.flight = null; });
  slider.addEventListener('change', () => { state.sliderActive = false; });
  $('zoomIn').addEventListener('click', () => { state.flight = null; state.zoomGoal = clamp(currentDist() / 1.5, controls.minDistance, controls.maxDistance); });
  $('zoomOut').addEventListener('click', () => { state.flight = null; state.zoomGoal = clamp(currentDist() * 1.5, controls.minDistance, controls.maxDistance); });

  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    if (e.key === 'Escape') select(null);
    if (e.key === 'ArrowRight') step(1);
    if (e.key === 'ArrowLeft') step(-1);
    const st = WORLDS[state.world].stages;
    if (st && /^[1-9]$/.test(e.key) && +e.key <= st.length) $('stageBtns').children[+e.key - 1].click();
    if (e.key === 'b' || e.key === 'B') $('motion').click();
    if (e.key === 'h' || e.key === 'H') $('hbonds').click();
    if (e.key === '+' || e.key === '=') $('zoomIn').click();
    if (e.key === '-') $('zoomOut').click();
  });

  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
    const hit = pick(e.clientX, e.clientY);
    select(hit ? hit.id : null);
  });
  if (!TOUCH) {
    let raf = 0;
    canvas.addEventListener('pointermove', (e) => {
      if (raf || e.buttons) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const a = pick(e.clientX, e.clientY);
        const tip = $('hoverTip');
        tip.classList.toggle('on', !!a);
        canvas.style.cursor = a ? 'pointer' : '';
        if (a) {
          tip.textContent = a.title;
          tip.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 12}px)`;
        }
      });
    });
  }
}

// Feste Beschriftungen (HTML) je Welt
function buildTags(host) {
  const mkTag = (cls, html, get, show) => {
    const el = document.createElement('div');
    el.className = 'tag gone ' + cls;
    el.innerHTML = `<span>${html}</span>`;
    host.appendChild(el);
    tags.push({ el, get, show });
  };
  const inW = (w, f = () => true, minK = 0.6) => () => state.world === w && (!stg[w] || stg[w].k > minK) && f(stageOf(w));
  const M = W.molekuel, X0 = M.X;
  // Wassermolekül
  mkTag('', 'O', (v) => v.copy(M.pO).add(_w.set(0, 0.55, 0)), inW('molekuel', (s) => s <= 1));
  mkTag('', 'H', (v) => v.copy(M.pH[0]).add(_w.set(0.15, -0.4, 0)), inW('molekuel', (s) => s <= 1));
  mkTag('', 'H', (v) => v.copy(M.pH[1]).add(_w.set(-0.15, -0.4, 0)), inW('molekuel', (s) => s <= 1));
  mkTag('yel', '104,5°', (v) => v.copy(M.pO).add(_w.set(0, -0.82, 0)), inW('molekuel', (s) => s === 1 || s === 2));
  mkTag('dm', AUFGABE ? 'EN 3,5' : 'δ− · EN 3,5', (v) => v.copy(M.pO).add(_w.set(0, 1.75, 0)), inW('molekuel', (s) => s === 2));
  mkTag('dp', AUFGABE ? 'EN 2,1' : 'δ+ · EN 2,1', (v) => v.copy(M.pH[0]).add(_w.set(0.9, -1.0, 0)), inW('molekuel', (s) => s === 2));
  mkTag('dp', AUFGABE ? 'EN 2,1' : 'δ+ · EN 2,1', (v) => v.copy(M.pH[1]).add(_w.set(-0.9, -1.0, 0)), inW('molekuel', (s) => s === 2));
  mkTag('dm', 'δ−', (v) => v.copy(M.pO).add(_w.set(0, 1.75, 0)), inW('molekuel', (s) => s === 3));
  mkTag('dp', 'δ+', (v) => v.copy(M.pH[0]).add(_w.set(0.9, -1.0, 0)), inW('molekuel', (s) => s === 3));
  mkTag('dp', 'δ+', (v) => v.copy(M.pH[1]).add(_w.set(-0.9, -1.0, 0)), inW('molekuel', (s) => s === 3));
  mkTag('big', 'H₂O · gewinkelt', (v) => v.set(X0, -2.7, 0), inW('molekuel', (s) => s === 3));
  mkTag('big', 'CO₂ · linear', (v) => v.set(M.co2x, -2.7, 0), inW('molekuel', (s) => s === 3));
  mkTag('mid dm', '− Schwerpunkt', (v) => v.copy(M.cNeg).add(_w.set(-1.6, 0.15, 0)), inW('molekuel', (s) => s === 3 && !AUFGABE));
  mkTag('mid dp', '+ Schwerpunkt', (v) => v.copy(M.cPos).add(_w.set(-1.6, -0.15, 0)), inW('molekuel', (s) => s === 3 && !AUFGABE));
  mkTag('yel', AUFGABE ? 'Schwerpunkte' : 'Schwerpunkte fallen zusammen', (v) => v.set(M.co2x, 1.9, 0), inW('molekuel', (s) => s === 3));
  // Wasserstoffbrücke (zwei Moleküle)
  const B = W.bruecken;
  const dimerBond = (v, part) => {
    const sim = B.simD;
    if (!sim || !sim.hb.length) return false;
    const [i, h, , dx, dy, dz] = sim.hb[0], s = sim.s;
    if (part === 'H') v.set(s[i * 9 + h * 3], s[i * 9 + h * 3 + 1], s[i * 9 + h * 3 + 2]);
    else if (part === 'O') v.set(s[i * 9] + dx, s[i * 9 + 1] + dy, s[i * 9 + 2] + dz);
    else v.set(s[i * 9 + h * 3] * 0.5 + (s[i * 9] + dx) * 0.5, s[i * 9 + h * 3 + 1] * 0.5 + (s[i * 9 + 1] + dy) * 0.5, s[i * 9 + h * 3 + 2] * 0.5 + (s[i * 9 + 2] + dz) * 0.5);
    v.add(B.off);
    if (part === 'H') v.y -= 0.45; else if (part === 'O') v.y += 0.75; else v.y += 0.35;
    return true;
  };
  mkTag('dp', 'δ+', (v) => dimerBond(v, 'H'), inW('bruecken', (s) => s === 0));
  mkTag('dm', 'δ−', (v) => dimerBond(v, 'O'), inW('bruecken', (s) => s === 0));
  mkTag('cy', 'Wasserstoffbrücke', (v) => dimerBond(v, 'M') && v.add(_w.set(0, 0.6, 0)), inW('bruecken', (s) => s === 0 && !AUFGABE));
  // Ionen
  const N = W.ionen;
  mkTag('big', 'Na⁺', (v) => v.copy(N.offNa).add(_w.set(0, 9.2, 0)), inW('ionen'));
  mkTag('big', 'Cl⁻', (v) => v.copy(N.offCl).add(_w.set(0, 9.2, 0)), inW('ionen'));
  const shellAtom = (v, ion) => {
    const sim = ion === 'na' ? N.simNa : N.simCl, sh = ion === 'na' ? N.shNa : N.shCl;
    if (!sim || !sh || !sh.size) return false;
    let best = -1, by = -1e9;
    for (const i of sh) if (sim.s[i * 9 + 2] > by) { by = sim.s[i * 9 + 2]; best = i; }
    const k = ion === 'na' ? 0 : (Math.hypot(sim.s[best * 9 + 3], sim.s[best * 9 + 4], sim.s[best * 9 + 5]) < Math.hypot(sim.s[best * 9 + 6], sim.s[best * 9 + 7], sim.s[best * 9 + 8]) ? 1 : 2);
    v.set(sim.s[best * 9 + k * 3], sim.s[best * 9 + k * 3 + 1], sim.s[best * 9 + k * 3 + 2]).add(ion === 'na' ? N.offNa : N.offCl);
    v.y += 0.6;
    return true;
  };
  mkTag('dm', 'δ−', (v) => shellAtom(v, 'na'), inW('ionen', () => state.huelle && !AUFGABE));
  mkTag('dp', 'δ+', (v) => shellAtom(v, 'cl'), inW('ionen', () => state.huelle && !AUFGABE));
  // Oberfläche
  const O = W.oberflaeche;
  mkTag('side', 'Luft', (v) => v.set(O.X - 6, O.S.H + 4, 0), inW('oberflaeche', (s) => s === 0));
  mkTag('side', 'Wasser', (v) => v.set(O.X - O.S.L / 2 - 1, 3, O.S.L / 2), inW('oberflaeche', (s) => s === 0));
  mkTag('side', 'Mulde', (v) => v.set(meta.makro.x + 0.4, meta.makro.wl - 1.3, 0.2), inW('oberflaeche', (s) => s === 1));
  mkTag('side cy', 'Wasser (Querschnitt)', (v) => v.set(meta.makro.x - 10, 1.6, 0.2), inW('oberflaeche', (s) => s === 1));
  // Lipide
  const Lp = W.lipide;
  const gc = (set, g, dx, dy) => (v) => { const c = Lp.sets[set].center[g]; if (!c) return false; v.copy(c).add(_w.set(dx, dy, 0)); return true; };
  const inL = (s) => inW('lipide', (x) => x === s, 0.7);
  mkTag('am', AUFGABE ? 'Carboxy-Gruppe' : 'Carboxy-Gruppe · polar', gc('palmitin', 'Carboxy', -5, 1.5), inL(0));
  mkTag('lp', AUFGABE ? 'Kohlenwasserstoff-Kette' : 'Kette · unpolar', gc('palmitin', 'Kette', -6, -4), inL(0));
  mkTag('', 'Palmitinsäure (gesättigt)', (v) => v.set(Lp.X - 7, -13.5, 0), inL(0));
  mkTag('', 'Ölsäure (ungesättigt)', (v) => v.set(Lp.X + 9, -13.5, 0), inL(0));
  mkTag('yel', 'C=C (cis)', gc('oelsaeure', 'Doppelbindung', 3.2, 0.6), inL(0));
  mkTag('', 'Glycerin', gc('tg', 'Glycerin', 0, 3), inL(1));
  mkTag('am', 'Esterbindungen', gc('tg', 'Ester', -9, 0), inL(1));
  mkTag('lp', AUFGABE ? '3 Fettsäurereste' : '3 Fettsäurereste · unpolar', gc('tg', 'Kette', 0, -14), inL(1));
  mkTag('dp', 'Cholin (+)', gc('pl', 'Cholin', 5, 1), inL(2));
  mkTag('dm', 'Phosphat (−)', gc('pl', 'Phosphat', 6, 0), inL(2));
  mkTag('', 'Glycerin', gc('pl', 'Glycerin', 6, 0), inL(2));
  mkTag('lp', '2 Fettsäurereste', gc('pl', 'Kette1', -8, -6), inL(2));
  mkTag('side am', 'polar', (v) => v.copy(Lp.so).add(_w.set(-11, 0, 0)), inL(3));
  mkTag('side lp', 'unpolar', (v) => v.copy(Lp.so).add(_w.set(-11, -15, 0)), inL(3));
  // Öl und Wasser
  const Ph = W.phasen, PM = meta.phasen;
  const done9 = () => exp.phasen.t > 9.5;
  mkTag('side lp', 'Öl · unpolar', (v) => v.set(Ph.X + PM.w / 2 + 2, PM.h * 0.55, PM.d / 2), () => state.world === 'phasen' && done9());
  mkTag('side cy', 'Wasser · polar', (v) => v.set(Ph.X + PM.w / 2 + 2, -PM.h * 0.55, PM.d / 2), () => state.world === 'phasen' && done9());
  mkTag('side am', 'Grenzfläche', (v) => v.set(Ph.X + PM.w / 2 + 2, 0, PM.d / 2), () => state.world === 'phasen' && done9());
  mkTag('hy', AUFGABE ? 'Glucose' : 'hydrophil = lipophob', (v) => { const it = Ph.anchor.glc; if (!it?.cur) return false; v.copy(it.cur).y += 4; return true; }, () => state.world === 'phasen' && done9());
  mkTag('lp', AUFGABE ? 'Fett' : 'hydrophob = lipophil', (v) => { const it = Ph.anchor.tg; if (!it?.cur) return false; v.copy(it.cur).y += 5; return true; }, () => state.world === 'phasen' && done9());
  mkTag('am', AUFGABE ? 'Phospholipid' : 'amphiphil', (v) => { const it = Ph.anchor.pl; if (!it?.cur) return false; v.copy(it.cur).y += 27; return true; }, () => state.world === 'phasen' && done9());
  // Pfeffer
  const Pf = W.pfeffer;
  mkTag('', 'Spülmittel', (v) => v.set(Pf.F.sx + 2.5, Pf.F.pipY + 9, 0), () => state.world === 'pfeffer' && exp.pfeffer.t < 3);
  mkTag('side', 'Lupe · Teilchenebene', (v) => v.set(Pf.F.lx, Pf.F.ly + Pf.F.lr + 3.2, 0), () => state.world === 'pfeffer');
  mkTag('side', 'Luft', (v) => toLupe(Pf, -30, 34, 0, v), () => state.world === 'pfeffer');
  mkTag('side cy', 'Wasser', (v) => toLupe(Pf, -30, -40, 0, v), () => state.world === 'pfeffer');
  mkTag('am', AUFGABE ? 'Film' : 'Monoschicht', (v) => { if (Pf.xf < -62) return false; toLupe(Pf, clamp(Pf.xf - 14, -56, 40), 24, 0, v); return true; }, () => state.world === 'pfeffer');
  mkTag('', 'Pfefferkorn', (v) => { if (!Pf.lpep.visible) return false; v.copy(Pf.lpep.position).y += 2.6; return true; }, () => state.world === 'pfeffer');
  // Aggregate
  const A = W.aggregate;
  const inA = (s, f = () => true) => () => state.world === 'aggregate' && stageOf('aggregate') === s && stg.aggregate.k > 0.7 && f();
  mkTag('am', AUFGABE ? 'Köpfe' : 'Köpfe · hydrophil', (v) => v.copy(A.c).add(_w.set(-16, 17, 0)), inA(0, () => exp.aggregate.t > 9));
  mkTag('lp', AUFGABE ? 'Schwänze' : 'Schwänze · hydrophob', (v) => v.copy(A.c).add(_w.set(3, -3, 0)), inA(0, () => exp.aggregate.t > 9 && state.schnitt));
  mkTag('side cy', 'Wasser', (v) => v.copy(A.c).add(_w.set(48, 30, 0)), inA(0));
  mkTag('side am', AUFGABE ? 'Rand des Flecks' : 'offener Rand: Schwänze am Wasser', (v) => v.copy(A.c).add(_w.set(-2 * A.V.rm * 0.97, 0, 0)), inA(1, () => exp.aggregate.t > 6.5 && exp.aggregate.t < 9));
  mkTag('side cy', 'Wasser außen', (v) => v.copy(A.c).add(_w.set(170, 120, 0)), inA(1, () => exp.aggregate.t > 16));
}

function buildTimeline() {
  const ticks = $('ticks');
  ticks.innerHTML = '';
  TOUR.forEach((s, i) => {
    const x = (i / TOUR.length) * 100;
    ticks.insertAdjacentHTML('beforeend', `<i style="left:${x}%"></i><span style="left:${x + 50 / TOUR.length}%">${i + 1}</span>`);
  });
  $('phaseTrack').innerHTML = TOUR.map(() => '<i style="--w:1"><b></b></i>').join('');
  $('scrub').max = String(TOUR.length * 1000 - 1);
}

function chip(id, fn) { $(id).addEventListener('click', fn); }
function setChip(id, on) {
  $(id).classList.toggle('on', on);
  $(id).setAttribute('aria-pressed', String(on));
}
function stopTour() {
  if (!state.playing) return;
  state.playing = false;
  $('play').classList.add('paused');
}

const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function pickables() { return meshes.filter((o) => o.visible && (o.userData.ann || o.userData.instAnn) && !o.userData.noPick && (o.parent?.visible ?? true)); }
function pick(x, y) {
  ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(pickables(), false);
  for (const h of hits) {
    let a = h.object.userData.ann;
    if (h.object.userData.instAnn && h.instanceId != null) a = annById(h.object.userData.instAnn[h.instanceId]);
    if (state.world === 'lipide' && stageOf('lipide') === 3 && h.object.name.startsWith('L_A_')) continue;
    if (!a || !visibleInStage(a)) continue;
    return a;
  }
  return null;
}
const visibleInStage = (a) => !a.stages || a.stages.includes(stageOf(a.world));

function select(id, fly = false) {
  const a = id ? annById(id) : null;
  state.selected = a;
  document.querySelectorAll('#partList button').forEach((b) => b.classList.toggle('active', b.dataset.id === id));
  hotspots.forEach((h) => h.el.classList.toggle('active', h.a === a));
  outline.selectedObjects = a ? a.list.filter((o) => o.visible && !o.isInstancedMesh) : highlightObjects();
  if (a) outline.visibleEdgeColor.set(a.color);
  const info = $('info');
  if (!a) { info.classList.remove('open'); info.setAttribute('aria-hidden', 'true'); return; }
  info.style.setProperty('--c', a.color);
  $('infoKicker').textContent = a.kicker;
  $('infoTitle').textContent = a.title;
  $('infoText').textContent = AUFGABE ? a.aufgabe : a.text;
  const facts = AUFGABE ? (a.factsAufgabe || a.facts) : a.facts;
  $('infoFacts').innerHTML = (facts || []).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  info.classList.add('open');
  info.setAttribute('aria-hidden', 'false');
  if (a.world !== state.world) setWorld(a.world, !fly);
  if (a.stages && !a.stages.includes(stageOf(a.world))) {
    setStage(a.world, a.stages[0]);
    if (exp[a.world]) { resetExp(a.world); exp[a.world].running = true; updateExpUI(); }
  }
  if (fly) setTimeout(() => focusOn(a), stg[a.world] && stg[a.world].k < 1 ? 900 : 0);
}
function highlightObjects() {
  return state.highlight.length && state.highlight.length < 4
    ? state.highlight.flatMap((h) => h.list.filter((o) => o.visible && !o.isInstancedMesh && o.material?.depthTest !== false))
    : [];
}

// ------------------------------------------------------------------ Rundgang
function goToStep(i, { instant = false } = {}) {
  state.tourIdx = ((i % TOUR.length) + TOUR.length) % TOUR.length;
  state.tourT = 0;
  const s = TOUR[state.tourIdx];
  $('phaseNo').textContent = String(state.tourIdx + 1).padStart(2, '0');
  $('phaseStep').textContent = s.kicker;
  const h3 = $('phaseTitle');
  h3.textContent = s.title;
  h3.classList.remove('swap');
  void h3.offsetWidth;
  h3.classList.add('swap');
  $('phaseText').textContent = AUFGABE ? s.aufgabe : s.text;
  if (s.stage != null) setStage(s.world, s.stage, { instant });
  setWorld(s.world, false);
  if (s.exp) {
    resetExp(s.world);
    exp[s.world].running = !!s.exp.run;
    if (s.exp.end) exp[s.world].t = expDur(s.world);
    updateExpUI();
  }
  state.highlight = (s.highlight || []).map(annById);
  select(null);
  outline.visibleEdgeColor.set(state.highlight[0]?.color || '#ffb84d');
  const p = viewToPose(s.view, s.world);
  if (instant) {
    state.flight = { fromPos: p.pos.clone(), fromTarget: p.target.clone(), toPos: p.pos, toTarget: p.target, t: 0, dur: 2.4 };
    controls.target.copy(p.target);
  } else flyTo(p.pos, p.target, 1.8);
}
function step(d) { goToStep(state.tourIdx + d); }
function togglePlay() {
  state.playing = !state.playing;
  $('play').classList.toggle('paused', !state.playing);
  $('play').setAttribute('aria-label', state.playing ? 'Pause' : 'Rundgang abspielen');
}

// ------------------------------------------------------------------ Zoom
const currentDist = () => camera.position.distanceTo(controls.target);
const sliderToDist = (v) => controls.minDistance * Math.pow(controls.maxDistance / controls.minDistance, 1 - v / 1000);
const distToSlider = (d) => 1000 * (1 - Math.log(d / controls.minDistance) / Math.log(controls.maxDistance / controls.minDistance));

// ------------------------------------------------------------------ Schleife
const clock = new THREE.Clock();
let frame = 0;
const UPDATE = { molekuel: updateMolekuel, bruecken: updateBruecken, ionen: updateIonen, oberflaeche: updateOberflaeche, lipide: updateLipide, phasen: updatePhasen, pfeffer: updatePfeffer, aggregate: updateAggregate };

function tick() {
  try { tickInner(); } catch (e) { console.error(e); window.__err = String(e.stack); }
  requestAnimationFrame(tick);
}
function tickInner() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const time = clock.elapsedTime;
  frame++;
  if (meta) {
    const s = TOUR[state.tourIdx];
    if (state.playing) {
      state.tourT += dt;
      if (state.tourT >= s.seconds) goToStep(state.tourIdx + 1);
    }
    const prog = (state.tourIdx + Math.min(state.tourT / s.seconds, 1)) / TOUR.length;
    const scrub = $('scrub');
    if (document.activeElement !== scrub) scrub.value = String(Math.round(prog * TOUR.length * 1000));
    scrub.style.setProperty('--p', (prog * 100).toFixed(2) + '%');
    $('phaseTrack').querySelectorAll('b').forEach((b, i) => {
      b.style.width = (i < state.tourIdx ? 100 : i > state.tourIdx ? 0 : Math.min(state.tourT / s.seconds, 1) * 100) + '%';
    });
    for (const S of Object.values(stg)) {
      if (S.k < 1) S.k = Math.min(1, S.k + dt / 1.6);
      S.ek = easeInOut(S.k);
    }
    stepExp(dt);
    readout.rows = [];
    UPDATE[state.world](time, dt);
    const pulseT = 0.5 + 0.5 * Math.sin(time * 3.2);
    for (const o of meshes) {
      const u = o.userData, m = o.material;
      if (!u.ann || !m.emissive || o.isInstancedMesh || m.depthTest === false) continue;
      if (state.highlight.includes(u.ann)) m.emissive.copy(m.color).multiplyScalar(0.05 + 0.12 * pulseT);
      else if (u.baseEmissive) m.emissive.copy(u.baseEmissive);
    }
    if (!state.selected) outline.selectedObjects = highlightObjects();
  }
  if (state.flight) {
    const f = state.flight;
    f.t += dt / f.dur;
    const k = easeInOut(Math.min(f.t, 1));
    camera.position.lerpVectors(f.fromPos, f.toPos, k);
    controls.target.lerpVectors(f.fromTarget, f.toTarget, k);
    if (f.t >= 1) state.flight = null;
  } else if (state.zoomGoal) {
    const d = currentDist();
    const nd = damp(d, state.zoomGoal, 8, dt);
    camera.position.sub(controls.target).setLength(nd).add(controls.target);
    if (Math.abs(nd - state.zoomGoal) < 0.01 * SCALE[state.world] / 46) state.zoomGoal = null;
  }
  controls.update();
  if (meta) {
    updateHotspots();
    updateTags();
    if (!state.sliderActive) $('zoomSlider').value = String(Math.round(distToSlider(currentDist())));
    if (frame % 6 === 0) updateReadout();
    if (frame % 10 === 0) fitIndex();
  }
  composer.render();
}

function fitIndex() {
  const ol = $('partList');
  if ($('index').classList.contains('collapsed') || !ol.offsetParent) return;
  const top = ol.getBoundingClientRect().top;
  const limit = $('phase').getBoundingClientRect().top - 16;
  const h = Math.max(48, Math.floor(limit - top - 8));
  if (ol.style.maxHeight !== h + 'px') ol.style.maxHeight = h + 'px';
}

function updateReadout() {
  const e = exp[state.world];
  if (e) $('procBar').style.width = (100 * e.t / expDur(state.world)).toFixed(1) + '%';
  $('count').innerHTML = readout.rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  if (e && !e.running && e.t >= expDur(state.world) && !$('btnRun').textContent.startsWith('↺')) updateExpUI();
}

// Ankerpunkte der Bausteine (für die nummerierten Marken)
function anchorPos(a, out) {
  const k = a.anchor;
  const M = W.molekuel;
  switch (k) {
    case 'dyn:O': return out.copy(M.pO).add(_w.set(-0.5, 0.45, 0.3));
    case 'dyn:H': return out.copy(M.pH[0]).add(_w.set(0.35, -0.3, 0.2));
    case 'dyn:bindung': return out.lerpVectors(M.pO, M.pH[1], 0.5).add(_w.set(-0.2, 0, 0.2));
    case 'dyn:freiep': return out.copy(M.pO).addScaledVector(M.lpDir[0], 0.9);
    case 'dyn:winkel': return out.copy(M.pO).add(_w.set(0.2, -0.75, 0.2));
    case 'dyn:pot': return out.copy(M.pO).add(_w.set(0.9, 1.0, 0.6));
    case 'dyn:dipol': return out.copy(M.cPos).add(_w.set(0.4, 0, 0.3));
    case 'dyn:co2': return out.set(M.co2x + 1.4, 1.0, 0.6);
    case 'dyn:wmol': {
      const B = W.bruecken, sim = stageOf('bruecken') === 0 ? B.simD : B.simS;
      if (!sim) return null;
      return out.set(sim.p[0], sim.p[1] + 0.9, sim.p[2]).add(B.off);
    }
    case 'dyn:hb': {
      const B = W.bruecken, sim = stageOf('bruecken') === 0 ? B.simD : B.simS;
      if (!sim || !sim.hb.length) return null;
      let best = sim.hb[0], bz = -1e9;
      for (const h of sim.hb) if (sim.s[h[0] * 9 + 2] > bz) { bz = sim.s[h[0] * 9 + 2]; best = h; }
      const [i, hh, , dx, dy, dz] = best, s = sim.s;
      return out.set(s[i * 9 + hh * 3] * 0.5 + (s[i * 9] + dx) * 0.5, s[i * 9 + hh * 3 + 1] * 0.5 + (s[i * 9 + 1] + dy) * 0.5, s[i * 9 + hh * 3 + 2] * 0.5 + (s[i * 9 + 2] + dz) * 0.5).add(W.bruecken.off);
    }
    case 'dyn:netz': return out.copy(W.bruecken.off).add(_w.set(-6, 7, 3));
    case 'dyn:na': return out.copy(W.ionen.offNa).add(_w.set(0, 1.6, 1.2));
    case 'dyn:cl': return out.copy(W.ionen.offCl).add(_w.set(0, 2.3, 1.2));
    case 'dyn:hydrat': return out.copy(W.ionen.offNa).add(_w.set(2.4, -2.2, 1.5));
    case 'dyn:innen': return W.oberflaeche.haloI.visible ? out.copy(W.oberflaeche.haloI.position).add(_w.set(0, 1.8, 0)) : null;
    case 'dyn:rand': return W.oberflaeche.haloR.visible ? out.copy(W.oberflaeche.haloR.position).add(_w.set(0, 2.0, 0)) : null;
    case 'dyn:klammer': return out.set(meta.makro.x + 2.5, meta.makro.clipY + 0.8, meta.makro.clipZ);
    case 'dyn:haut': return out.set(meta.makro.x - 6, meta.makro.wl + 0.2, -3);
    case 'dyn:symkopf': return out.copy(W.lipide.so).add(_w.set(0, 6, 3));
    case 'dyn:symschwanz': return out.copy(W.lipide.so).add(_w.set(-2.4, -14, 2));
    case 'dyn:wphase': return out.set(WX.phasen - 22, -24, 6);
    case 'dyn:ophase': return out.set(WX.phasen - 22, 26, 6);
    case 'dyn:glc': return W.phasen.anchor.glc.cur ? out.copy(W.phasen.anchor.glc.cur) : null;
    case 'dyn:tg': return W.phasen.anchor.tg.cur ? out.copy(W.phasen.anchor.tg.cur) : null;
    case 'dyn:pl': return W.phasen.anchor.pl.cur ? out.copy(W.phasen.anchor.pl.cur).add(_w.set(0, 12, 0)) : null;
    case 'dyn:schale': return out.set(meta.pfeffer.sx - 20, meta.pfeffer.wl + 1, 20);
    case 'dyn:pfeffer': { const f = W.pfeffer; f.pep.getMatrixAt(5, _m); return out.setFromMatrixPosition(_m).add(_w.set(0, 0.6, 0)); }
    case 'dyn:pipette': return out.set(meta.pfeffer.sx, meta.pfeffer.pipY + 6, 0);
    case 'dyn:film': { const Pf = W.pfeffer; if (Pf.xf < -60) return null; return toLupe(Pf, clamp(Pf.xf - 20, -60, 30), 6, 0, out); }
    case 'dyn:woben': { const Pf = W.pfeffer; return toLupe(Pf, 40, -14, 0, out); }
    case 'dyn:micelle': return out.copy(W.aggregate.c).add(_w.set(0, 20, 12));
    case 'dyn:vesikel': return out.copy(W.aggregate.c).add(_w.set(-60, 90, 40));
    case 'dyn:innenraum': return exp.aggregate.t > 16 ? out.copy(W.aggregate.c).add(_w.set(20, -20, 0)) : null;
    default:
      if (k.startsWith('dyn:g:')) {
        const g = k.slice(6), Lp = W.lipide;
        for (const set of LIP_STAGE[stageOf('lipide')].map((n) => Lp.sets[n])) {
          const c = set.center[g] || (g === 'Kette' ? set.center.Kette1 : null);
          if (c) return out.copy(c).add(_w.set(0, 0, 2.5));
        }
        return null;
      }
  }
  return null;
}

function project(pos) {
  _v.copy(pos).project(camera);
  if (_v.z > 1 || Math.abs(_v.x) > 1.1 || Math.abs(_v.y) > 1.1) return null;
  return [(_v.x * 0.5 + 0.5) * innerWidth, (-_v.y * 0.5 + 0.5) * innerHeight];
}

function updateHotspots() {
  for (const h of hotspots) {
    let gone = h.a.world !== state.world || !visibleInStage(h.a);
    if (!gone && stg[state.world] && stg[state.world].k < 0.7) gone = true;
    if (!gone && state.highlight.length && !state.highlight.includes(h.a) && state.selected !== h.a) gone = true;
    const p = !gone && anchorPos(h.a, h.pos);
    const xy = p && project(h.pos);
    if (!xy) gone = true;
    h.el.classList.toggle('gone', gone);
    if (!gone) h.el.style.transform = `translate(${xy[0].toFixed(1)}px, ${xy[1].toFixed(1)}px)`;
  }
}

function updateTags() {
  for (const t of tags) {
    let show = state.labels && t.show();
    if (show) {
      const ok = t.get(_c);
      const xy = ok !== false && project(_c);
      if (xy) t.el.style.transform = `translate(${xy[0].toFixed(1)}px, ${xy[1].toFixed(1)}px)`;
      else show = false;
    }
    t.el.classList.toggle('gone', !show);
  }
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setSize(innerWidth, innerHeight);
  gtao?.setSize(innerWidth, innerHeight);
  computeHome();
});
document.addEventListener('gesturestart', (e) => e.preventDefault());
requestAnimationFrame(tick);
window.__wasser = { state, stg, exp, W, goToStep, setStage, setWorld, nodes, I, camera, controls, scene, get frame() { return frame; } };

if ('serviceWorker' in navigator && !/localhost|127\.0\.0\.1/.test(location.hostname)) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
