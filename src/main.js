// Despise Reborn: game code
// Sections: settings, dungeon generation, renderer and scene, level building,
// player, enemies, shards, particles, ASCII post-processing, input, combat,
// runs and floors, game loop.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
{
const $ = id => document.getElementById(id);

// ---------- Settings ----------
const S = 2;              // size of one map cell in world units
const WH = 3;             // wall height
const FINAL_FLOOR = 5;    // reach the stairs on this floor to win the run
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = a => a[Math.floor(Math.random() * a.length)];
const WALKABLE = '.,~g';

// ---------- Dungeon generation ----------
// Map characters: # wall, . room floor, , corridor, ~ moss, g outdoor grass,
// P pillar, B brazier, T tree (inside an outdoor clearing)
function generate(floor) {
  // retry until the start, the stairs and every enemy are reachable
  for (let tries = 0; tries < 20; tries++) { const d = tryGenerate(floor); if (reachable(d)) return d; }
  return tryGenerate(floor);
}
function reachable(d) {
  const open = (i, j) => d.g[j] && WALKABLE.includes(d.g[j][i]);
  if (!open(...d.start) || !open(...d.stairs)) return false;
  const seen = new Set([d.start.join()]), q = [d.start];
  while (q.length) {
    const [i, j] = q.pop();
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = (i + a) + ',' + (j + b); if (!seen.has(k) && open(i + a, j + b)) { seen.add(k); q.push([i + a, j + b]); } }
  }
  return seen.has(d.stairs.join()) && d.spawns.every(s => seen.has(s.i + ',' + s.j));
}
function tryGenerate(floor) {
  const W = 30 + floor * 4, H = 30 + floor * 4;
  const g = [...Array(H)].map(() => Array(W).fill('#'));
  const rooms = [];
  for (let t = 0; t < 400 && rooms.length < 5 + floor; t++) {
    // about half the areas are open-air clearings; the first area of floor 1 always is
    const out = rooms.length === 0 && floor === 1 ? true : Math.random() < 0.45;
    const w = out ? rnd(8, 12) : rnd(5, 9), h = out ? rnd(8, 12) : rnd(5, 9), x = rnd(1, W - w - 2), y = rnd(1, H - h - 2);
    if (rooms.some(r => x < r.x + r.w + 2 && x + w + 2 > r.x && y < r.y + r.h + 2 && y + h + 2 > r.y)) continue;
    rooms.push({ x, y, w, h, out, cx: x + (w >> 1), cy: y + (h >> 1) });
  }
  rooms.forEach(r => { for (let j = r.y; j < r.y + r.h; j++) for (let i = r.x; i < r.x + r.w; i++) g[j][i] = r.out ? 'g' : '.'; });
  // chain rooms nearest-first so corridors stay short
  const order = [rooms.shift()];
  while (rooms.length) {
    const l = order.at(-1);
    rooms.sort((a, b) => Math.hypot(a.cx - l.cx, a.cy - l.cy) - Math.hypot(b.cx - l.cx, b.cy - l.cy));
    order.push(rooms.shift());
  }
  const carve = (i, j) => { if (g[j] && g[j][i] === '#') g[j][i] = ','; };
  for (let k = 1; k < order.length; k++) {
    const a = order[k - 1], b = order[k];
    let x = a.cx, y = a.cy;
    const hor = () => { while (x !== b.cx) { carve(x, y); carve(x, y + 1); x += Math.sign(b.cx - x); } };
    const ver = () => { while (y !== b.cy) { carve(x, y); carve(x + 1, y); y += Math.sign(b.cy - y); } };
    if (Math.random() < 0.5) { hor(); ver(); } else { ver(); hor(); }
    carve(x, y);
  }
  // moss patches
  for (let n = 0; n < 4 + floor; n++) {
    const bx = rnd(0, W), by = rnd(0, H), br = rnd(2, 4);
    for (let j = by - br; j <= by + br; j++) for (let i = bx - br; i <= bx + br; i++)
      if (g[j] && (g[j][i] === '.' || g[j][i] === ',') && Math.hypot(i - bx, j - by) < br + Math.random() * 0.8) g[j][i] = '~';
  }
  // clearings get a few trees; indoor rooms get pillars and a brazier
  const braziers = [];
  order.forEach((r, k) => {
    if (r.out) {
      for (let n = rnd(1, 3); n > 0; n--) { const i = rnd(r.x + 2, r.x + r.w - 3), j = rnd(r.y + 2, r.y + r.h - 3); if (Math.abs(i - r.cx) > 1 || Math.abs(j - r.cy) > 1) g[j][i] = 'T'; }
      return;
    }
    if (k > 0 && r.w >= 7 && r.h >= 7) [[r.x + 1, r.y + 1], [r.x + r.w - 2, r.y + 1], [r.x + 1, r.y + r.h - 2], [r.x + r.w - 2, r.y + r.h - 2]].forEach(([i, j]) => g[j][i] = 'P');
    const [i, j] = pick([[r.x, r.y], [r.x + r.w - 1, r.y], [r.x, r.y + r.h - 1], [r.x + r.w - 1, r.y + r.h - 1]]);
    if (g[j][i] !== 'P') { g[j][i] = 'B'; braziers.push([i, j]); }
  });
  // enemy packs in every room except the first
  const spawns = [];
  order.slice(1).forEach(r => {
    const n = rnd(2, 3 + Math.floor(floor / 2));
    for (let k = 0; k < n; k++) {
      const roll = Math.random();
      const type = floor >= 2 && roll < 0.12 + floor * 0.03 ? 'brute' : roll < 0.45 ? 'wisp' : 'hollow';
      const i = rnd(r.x + 1, r.x + r.w - 2), j = rnd(r.y + 1, r.y + r.h - 2);
      if (WALKABLE.includes(g[j][i])) spawns.push({ type, i, j });
    }
  });
  const start = order[0], end = order.at(-1);
  return { g, W, H, braziers, spawns, start: [start.cx, start.cy], stairs: [end.cx, end.cy] };
}

// ---------- Renderer and scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0, 0, 0);
scene.fog = new THREE.Fog(0x000000, 22, 44);
const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 80);
scene.add(new THREE.HemisphereLight(0xc8d8ff, 0x3a3020, 1.4));
const sun = new THREE.DirectionalLight(0xfff0d8, 1.6); sun.position.set(8, 20, 6); scene.add(sun);

function tex(draw, s = 128) {
  const c = document.createElement('canvas'); c.width = c.height = s; draw(c.getContext('2d'), s);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
const brick = tex((g, s) => { g.fillStyle = '#8c7c68'; g.fillRect(0, 0, s, s); for (let y = 0; y < 4; y++) for (let x = 0; x < 3; x++) { g.fillStyle = `hsl(30,${12 + Math.random() * 10}%,${32 + Math.random() * 22}%)`; g.fillRect(x * 44 + (y % 2) * 22 - 22 + 3, y * 32 + 3, 38, 26); } });
const stone = tex((g, s) => { for (let i = 0; i < 1600; i++) { const v = 30 + Math.random() * 40; g.fillStyle = `rgb(${v},${v},${v + 8})`; g.fillRect(Math.random() * s, Math.random() * s, 4, 4); } g.strokeStyle = '#1a1a22'; g.lineWidth = 3; g.strokeRect(0, 0, s, s); });
const grass = tex((g, s) => { for (let i = 0; i < 1800; i++) { g.fillStyle = `hsl(${95 + Math.random() * 40},${45 + Math.random() * 20}%,${28 + Math.random() * 30}%)`; g.fillRect(Math.random() * s, Math.random() * s, 3, 6); } });
const moss = tex((g, s) => { for (let i = 0; i < 1600; i++) { g.fillStyle = `hsl(${120 + Math.random() * 25},45%,${12 + Math.random() * 25}%)`; g.fillRect(Math.random() * s, Math.random() * s, 4, 4); } });

const MAT = {
  wall: new THREE.MeshStandardMaterial({ map: brick, roughness: 0.9 }),
  floor: new THREE.MeshStandardMaterial({ map: stone, roughness: 1 }),
  moss: new THREE.MeshStandardMaterial({ map: moss, roughness: 1 }),
  grass: new THREE.MeshStandardMaterial({ map: grass, roughness: 1 }),
  blade: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }),
  trunk: new THREE.MeshStandardMaterial({ color: 0x6b4a32, roughness: 1 }),
  leaves: new THREE.MeshStandardMaterial({ color: 0x2f8a3e, roughness: 0.9 }),
  bowl: new THREE.MeshStandardMaterial({ color: 0x3a3530 }),
  flame: new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.6, 0.35) }),
  portal: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.4, 3.2) }),
  shard: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.3, 0.6) }),
};
const GEO = {
  wall: new THREE.BoxGeometry(S, WH, S),
  tile: new THREE.PlaneGeometry(S, S).rotateX(-Math.PI / 2),
  pillar: new THREE.CylinderGeometry(0.55, 0.65, WH, 10),
  blade: new THREE.BoxGeometry(0.1, 0.6, 0.1).translate(0, 0.3, 0),
  trunk: new THREE.CylinderGeometry(0.18, 0.26, 1.4, 7).translate(0, 0.7, 0),
  leaves: new THREE.ConeGeometry(1.05, 2.6, 7).translate(0, 2.5, 0),
  bowl: new THREE.CylinderGeometry(0.5, 0.35, 0.9, 10),
  flame: new THREE.ConeGeometry(0.35, 0.9, 8),
  ring: new THREE.TorusGeometry(0.85, 0.07, 6, 28),
  shard: new THREE.OctahedronGeometry(0.16),
};
const dm = new THREE.Object3D();
// grass blades sway in the GPU, so thousands of them cost almost nothing
const windTime = { value: 0 };
MAT.blade.onBeforeCompile = sh => {
  sh.uniforms.uTime = windTime;
  sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    vec4 ip = instanceMatrix * vec4(0., 0., 0., 1.);
    transformed.x += sin(uTime * 1.6 + ip.x * 0.6 + ip.z * 0.3) * 0.3 * position.y;
    transformed.z += cos(uTime * 1.3 + ip.z * 0.5) * 0.18 * position.y;`);
};

// a pool of four warm lights that follow the four nearest braziers
const fireLights = [...Array(4)].map(() => { const l = new THREE.PointLight(0xff9a40, 0, 16, 1.6); scene.add(l); return l; });

// ---------- Level building ----------
let L = null;      // current level: map data plus its scene objects
function solidAt(x, z) {
  const r = L.g[Math.round(z / S)]; if (!r) return true;
  const c = r[Math.round(x / S)];
  return c === undefined || !WALKABLE.includes(c);
}
const blocked = (x, z, r) => solidAt(x - r, z - r) || solidAt(x + r, z - r) || solidAt(x - r, z + r) || solidAt(x + r, z + r);

function buildLevel(data) {
  if (L) { scene.remove(L.group); L.group.traverse(o => { if (o.isInstancedMesh) o.dispose(); }); }
  const group = new THREE.Group(); scene.add(group);
  const walls = [], trees = [], stones = [], mosses = [], grasses = [], pillars = [];
  const isOpen = c => c && c !== '#';
  const indoor = c => c && '.,~PB'.includes(c);
  for (let j = 0; j < data.H; j++) for (let i = 0; i < data.W; i++) {
    const c = data.g[j][i];
    if (c === '#') {
      // edges of clearings are tree lines; everything else is brick
      let edge = false, nearIn = false, nearOut = false;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const n = data.g[j + b] && data.g[j + b][i + a];
        if (isOpen(n)) edge = true; if (indoor(n)) nearIn = true; if (n === 'g' || n === 'T') nearOut = true;
      }
      if (edge) (nearOut && !nearIn ? trees : walls).push([i, j]);
      continue;
    }
    (c === '~' ? mosses : c === 'g' || c === 'T' ? grasses : stones).push([i, j]);
    if (c === 'P') pillars.push([i, j]);
    if (c === 'T') trees.push([i, j]);
  }
  const inst = (geo, mat, list, y) => {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length)); m.count = list.length;
    list.forEach(([i, j], k) => { dm.position.set(i * S, y, j * S); dm.rotation.set(0, 0, 0); dm.scale.set(1, 1, 1); dm.updateMatrix(); m.setMatrixAt(k, dm.matrix); });
    group.add(m); return m;
  };
  inst(GEO.wall, MAT.wall, walls, WH / 2);
  inst(GEO.tile, MAT.floor, stones, 0);
  inst(GEO.tile, MAT.moss, mosses, 0);
  inst(GEO.tile, MAT.grass, grasses, 0);
  // trees, each a little different in size, lean and spot
  const trunks = new THREE.InstancedMesh(GEO.trunk, MAT.trunk, Math.max(1, trees.length)), crowns = new THREE.InstancedMesh(GEO.leaves, MAT.leaves, Math.max(1, trees.length));
  trunks.count = crowns.count = trees.length;
  trees.forEach(([i, j], k) => {
    const sc = 0.85 + Math.random() * 0.5;
    dm.position.set(i * S + (Math.random() - 0.5) * 0.6, 0, j * S + (Math.random() - 0.5) * 0.6);
    dm.rotation.set((Math.random() - 0.5) * 0.12, Math.random() * 6, (Math.random() - 0.5) * 0.12); dm.scale.set(sc, sc * (0.9 + Math.random() * 0.4), sc); dm.updateMatrix();
    trunks.setMatrixAt(k, dm.matrix); crowns.setMatrixAt(k, dm.matrix);
  });
  group.add(trunks, crowns);
  inst(GEO.pillar, MAT.wall, pillars, WH / 2);

  const braziers = data.braziers.map(([i, j]) => {
    const x = i * S, z = j * S;
    const bowl = new THREE.Mesh(GEO.bowl, MAT.bowl); bowl.position.set(x, 0.45, z);
    const flame = new THREE.Mesh(GEO.flame, MAT.flame); flame.position.set(x, 1.3, z);
    group.add(bowl, flame); return { x, z, flame };
  });

  // grass blades: thick in the clearings, sparse on indoor moss, a few flowers
  const bladeList = [];
  grasses.forEach(([i, j]) => { for (let k = 0; k < 16; k++) bladeList.push([i, j, true]); });
  mosses.forEach(([i, j]) => { for (let k = 0; k < 6; k++) bladeList.push([i, j, false]); });
  if (bladeList.length > 9000) bladeList.length = 9000;
  const blades = new THREE.InstancedMesh(GEO.blade, MAT.blade, Math.max(1, bladeList.length)); blades.count = bladeList.length;
  const bc = new THREE.Color();
  bladeList.forEach(([i, j, out], k) => {
    dm.position.set(i * S + (Math.random() - 0.5) * S, 0, j * S + (Math.random() - 0.5) * S);
    dm.rotation.set(0, Math.random() * 3, 0); dm.scale.set(1, out ? 0.7 + Math.random() * 1.1 : 0.5 + Math.random() * 0.8, 1); dm.updateMatrix();
    blades.setMatrixAt(k, dm.matrix);
    const fl = out && Math.random() < 0.025;
    if (fl) bc.setRGB(...pick([[2.2, 2.2, 1.4], [2.4, 1.2, 1.8], [1.4, 1.8, 2.6]]));
    else bc.setHSL(0.27 + Math.random() * 0.1, 0.6, out ? 0.35 + Math.random() * 0.25 : 0.25 + Math.random() * 0.15);
    blades.setColorAt(k, bc);
  });
  group.add(blades);

  // stairs down: a glowing portal ring
  const [si, sj] = data.stairs;
  const portal = new THREE.Group(); portal.position.set(si * S, 0, sj * S);
  const ringA = new THREE.Mesh(GEO.ring, MAT.portal); ringA.rotation.x = -Math.PI / 2; ringA.position.y = 0.08;
  const ringB = new THREE.Mesh(GEO.ring, MAT.portal); ringB.position.y = 1.1;
  portal.add(ringA, ringB); group.add(portal);

  L = { ...data, group, braziers, portal, ringB, enemies: [], shards: [] };
  data.spawns.forEach(s => spawnEnemy(s.type, s.i * S, s.j * S));
}

// ---------- Player ----------
const player = new THREE.Group();
const pMat = new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.5, metalness: 0.3 });
const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.8, 4, 10), pMat); body.position.y = 0.75;
const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), pMat); head.position.y = 1.5;
const sword = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 1.1), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 1.8, 3) })); sword.position.set(0.42, 0.9, 0.45);
player.add(body, head, sword); scene.add(player);
const plight = new THREE.PointLight(0x9fb8ff, 14, 12, 1.5); plight.position.y = 2.2; player.add(plight);
const P = { flash: 0, hp: 10, max: 10, mp: 10, mmax: 10, inv: 0, cd: 0, combo: 0, lastHit: 0, dash: 0, dcd: 0, face: new THREE.Vector3(0, 0, 1), dashDir: new THREE.Vector3() };

// ---------- Enemies ----------
const TYPES = {
  hollow: { hp: 3, speed: 2.8, r: 0.4, dmg: 1, scale: 1, robe: 0x4a3a66, eye: [5, 0.5, 0.3], shards: 1 },
  wisp:   { hp: 1, speed: 4.6, r: 0.3, dmg: 1, scale: 0.6, robe: 0x6a4aa8, eye: [2.5, 1, 5], shards: 1 },
  brute:  { hp: 9, speed: 1.8, r: 0.6, dmg: 2, scale: 1.5, robe: 0x5a3030, eye: [5, 1.5, 0.2], shards: 3 },
};
const robeGeo = new THREE.ConeGeometry(0.55, 1.7, 10, 1, true), hoodGeo = new THREE.SphereGeometry(0.32, 10, 8), eyeGeo = new THREE.SphereGeometry(0.07, 6, 6);
const robeMats = Object.fromEntries(Object.entries(TYPES).map(([k, T]) => [k, new THREE.MeshStandardMaterial({ color: T.robe, roughness: 0.7, side: THREE.DoubleSide })]));

function spawnEnemy(type, x, z) {
  const T = TYPES[type], g = new THREE.Group();
  const robe = new THREE.Mesh(robeGeo, robeMats[type]); robe.position.y = 0.95;
  const hood = new THREE.Mesh(hoodGeo, robeMats[type]); hood.position.y = 1.85;
  const eyeM = new THREE.MeshBasicMaterial({ color: new THREE.Color(...T.eye) });
  const e1 = new THREE.Mesh(eyeGeo, eyeM), e2 = new THREE.Mesh(eyeGeo, eyeM);
  e1.position.set(-0.11, 1.88, 0.27); e2.position.set(0.11, 1.88, 0.27);
  g.add(robe, hood, e1, e2); g.scale.setScalar(T.scale); g.position.set(x, 0, z);
  L.group.add(g);
  const hp = Math.ceil(T.hp * (1 + (run.floor - 1) * 0.25));
  L.enemies.push({ type, T, g, eyeM, hp, max: hp, hurt: 0, wind: 0, atk: Math.random(), kx: 0, kz: 0, awake: false, bob: Math.random() * 6 });
}

// ---------- Shards (the currency kept between runs) ----------
function dropShards(pos, n) {
  for (let k = 0; k < n; k++) {
    const m = new THREE.Mesh(GEO.shard, MAT.shard);
    m.position.set(pos.x + (Math.random() - 0.5), 0.6, pos.z + (Math.random() - 0.5));
    L.group.add(m); L.shards.push({ m, t: Math.random() * 6 });
  }
}

// ---------- Particles ----------
const N = 1600, pos = new Float32Array(N * 3), col = new Float32Array(N * 3), pd = [];
for (let i = 0; i < N; i++) { pd.push({ life: 0 }); pos[i * 3 + 1] = -99; }
const pg = new THREE.BufferGeometry();
pg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); pg.setAttribute('color', new THREE.BufferAttribute(col, 3));
const pts = new THREE.Points(pg, new THREE.PointsMaterial({ size: 1.5, sizeAttenuation: false, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
pts.frustumCulled = false; scene.add(pts);
let pi = 0;
function emit(x, y, z, vx, vy, vz, life, r, g, b, drag = 1) { const p = pd[pi]; pi = (pi + 1) % N; Object.assign(p, { x, y, z, vx, vy, vz, life, max: life, r, g, b, drag }); }
function puff(v, n, spd, life, r, g, b, up = 0) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.28, e = Math.random() * 2 - 1, s = spd * (0.3 + Math.random()), q = Math.sqrt(1 - e * e);
    emit(v.x, v.y, v.z, Math.cos(a) * s * q, e * s + up, Math.sin(a) * s * q, life * (0.5 + Math.random() * 0.7), r, g, b);
  }
}

// ---------- ASCII post-processing ----------
// The scene renders to a tiny image (one pixel per character cell); this shader
// draws each pixel as a character: brighter pixel, denser character, same color.
const GLYPHS = ' .:-=+*%#@', NG = GLYPHS.length;
const fc = document.createElement('canvas'); fc.width = 64 * NG; fc.height = 64;
const fg = fc.getContext('2d');
const fontTex = new THREE.CanvasTexture(fc); fontTex.minFilter = THREE.LinearFilter; fontTex.generateMipmaps = false;
function drawFont() {
  fg.clearRect(0, 0, fc.width, 64); fg.fillStyle = '#fff'; fg.font = '800 60px "JetBrains Mono",monospace';
  fg.textAlign = 'center'; fg.textBaseline = 'middle'; [...GLYPHS].forEach((ch, i) => fg.fillText(ch, i * 64 + 32, 34));
  fontTex.needsUpdate = true;
}
let rt = null;
const post = new THREE.ShaderMaterial({
  uniforms: { tScene: { value: null }, tFont: { value: fontTex }, grid: { value: new THREE.Vector2() }, cell: { value: 8 }, hurt: { value: 0 } },
  vertexShader: `void main(){gl_Position=vec4(position.xy,0.,1.);}`,
  fragmentShader: `
  uniform sampler2D tScene,tFont;uniform vec2 grid;uniform float cell,hurt;
  void main(){
    vec2 fcd=gl_FragCoord.xy;vec2 c=floor(fcd/cell);vec2 uv=(c+.5)/grid;vec2 suv=fcd/(cell*grid);
    vec3 col=texture2D(tScene,uv).rgb;
    vec3 glow=vec3(0.);
    for(int j=-3;j<=3;j++)for(int i=-3;i<=3;i++){vec2 o=vec2(i,j);float w=exp(-dot(o,o)*.22);glow+=max(texture2D(tScene,suv+o*1.3/grid).rgb-.55,0.)*w;}
    glow*=.07;
    float lum=dot(col,vec3(.3,.59,.11));
    float l=clamp(pow(lum,.45)*1.15,0.,.999);
    float gi=floor(l*${NG}.);
    vec2 lp=fract(fcd/cell);
    float g=texture2D(tFont,vec2((gi+lp.x)/${NG}.,lp.y)).r;
    vec3 hue=col/max(max(col.r,col.g),max(col.b,1e-4));
    vec3 o=hue*g*(.45+1.25*l)+glow+vec3(.006,.008,.02);
    o=mix(o,o*vec3(1.6,.4,.35),hurt);
    gl_FragColor=vec4(pow(max(o,0.),vec3(.4545)),1.);
  }`,
  depthTest: false, depthWrite: false,
});
const postScene = new THREE.Scene();
const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const triMesh = new THREE.Mesh(tri, post); triMesh.frustumCulled = false; postScene.add(triMesh);
const postCam = new THREE.Camera();

let camDist = 1;
function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr); renderer.setSize(innerWidth, innerHeight, false);
  const cell = Math.round((innerWidth < 600 ? 7 : 9) * dpr);
  const cols = Math.ceil(innerWidth * dpr / cell), rows = Math.ceil(innerHeight * dpr / cell);
  rt?.dispose();
  rt = new THREE.WebGLRenderTarget(cols, rows, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
  post.uniforms.tScene.value = rt.texture; post.uniforms.grid.value.set(cols, rows); post.uniforms.cell.value = cell;
  cam.aspect = cols / rows; cam.updateProjectionMatrix();
  camDist = cam.aspect < 1 ? 1.45 : 1;
  pts.material.size = 1.6 / dpr;
}
addEventListener('resize', resize); resize();

// ---------- Input ----------
const keys = new Set(), stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
let holdStrike = false;
addEventListener('keydown', e => {
  const k = e.key.toLowerCase(); keys.add(k);
  if (k === ' ') { e.preventDefault(); cast(); }
  if (k === 'shift' || k === 'k') dash();
  if (k.startsWith('arrow')) e.preventDefault();
});
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => { keys.clear(); holdStrike = false; });
const cv = renderer.domElement, stEl = $('stick'), knob = $('knob');
cv.addEventListener('pointerdown', e => {
  if (stick.id !== null || e.clientX > innerWidth * 0.6) return;
  stick.id = e.pointerId; stick.ox = e.clientX; stick.oy = e.clientY; stick.x = stick.y = 0;
  stEl.style.display = 'block'; stEl.style.left = e.clientX + 'px'; stEl.style.top = e.clientY + 'px'; $('hint').style.display = 'none';
});
addEventListener('pointermove', e => {
  if (e.pointerId !== stick.id) return;
  let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy; const d = Math.hypot(dx, dy), m = 50;
  if (d > m) { dx *= m / d; dy *= m / d; }
  stick.x = dx / m; stick.y = dy / m; knob.style.transform = `translate(${dx}px,${dy}px)`;
});
const endStick = e => { if (e.pointerId !== stick.id) return; stick.id = null; stick.x = stick.y = 0; stEl.style.display = 'none'; knob.style.transform = ''; };
addEventListener('pointerup', endStick); addEventListener('pointercancel', endStick);
$('fire').addEventListener('pointerdown', e => { e.preventDefault(); cast(); });
$('dash').addEventListener('pointerdown', e => { e.preventDefault(); dash(); });
$('strike').addEventListener('pointerdown', e => { e.preventDefault(); holdStrike = true; strike(); });
['pointerup', 'pointerleave', 'pointercancel'].forEach(t => $('strike').addEventListener(t, () => holdStrike = false));
$('again').addEventListener('click', () => newRun());

// ---------- Combat ----------
let shake = 0, hitStop = 0;
const pending = [];
function say(t, ms = 1500) { $('msg').textContent = t; $('msg').style.opacity = 1; clearTimeout(say.t); say.t = setTimeout(() => $('msg').style.opacity = 0, ms); }

function hurtEnemy(e, d, from, push = 1.2) {
  if (e.hp <= 0) return;
  e.hp -= d; e.hurt = 0.18; e.wind = 0; e.awake = true;
  const v = e.g.position.clone(); v.y = 1.1;
  puff(v, 18, 4, 0.45, ...e.T.eye.map(c => c * 0.8));
  const dir = e.g.position.clone().sub(from).setY(0).normalize();
  const k = push / (e.type === 'brute' ? 2.5 : 1);
  e.kx = dir.x * k * 9; e.kz = dir.z * k * 9;
  if (e.hp <= 0) {
    puff(v, 90, 5, 1.1, ...e.T.eye, 0.8);
    e.g.visible = false; run.kills++;
    P.mp = Math.min(P.mmax, P.mp + 1);
    dropShards(e.g.position, e.T.shards);
    hitStop = 0.05; shake = Math.max(shake, 0.12);
  }
}
function strike() {
  if (run.over || P.cd > 0) return;
  const now = clock.elapsedTime;
  P.combo = now - P.lastHit < 0.6 ? (P.combo % 3) + 1 : 1; P.lastHit = now;
  const big = P.combo === 3;
  P.cd = big ? 0.32 : 0.2;
  const o = player.position, f = P.face, arc = big ? 3.4 : 2.2, range = big ? 2.5 : 2.0;
  const n = big ? 110 : 55;
  for (let i = 0; i < n; i++) {
    const a = Math.atan2(f.z, f.x) + (i / n - 0.5) * arc, r = range * (0.55 + Math.random() * 0.25);
    emit(o.x + Math.cos(a) * r, 0.9 + Math.random() * 0.3, o.z + Math.sin(a) * r, Math.cos(a) * 1.6, 0, Math.sin(a) * 1.6, 0.28, big ? 3 : 1.5, big ? 2.6 : 2.4, big ? 1.2 : 4);
  }
  sword.rotation.y = P.combo === 2 ? 1.2 : -1.2;
  let hit = false;
  L.enemies.forEach(e => {
    if (e.hp <= 0) return;
    const to = e.g.position.clone().sub(o).setY(0), d = to.length();
    if (d < range + e.T.r && (d < 0.6 || to.normalize().dot(f) > Math.cos(arc / 2))) { hurtEnemy(e, big ? 2 : 1, o.clone(), big ? 1.8 : 1); hit = true; }
  });
  if (hit) { hitStop = Math.max(hitStop, big ? 0.07 : 0.03); shake = Math.max(shake, big ? 0.18 : 0.08); }
}
function dash() {
  if (run.over || P.dcd > 0) return;
  P.dash = 0.18; P.dcd = 0.7; P.inv = Math.max(P.inv, 0.25);
  const m = moveInput();
  P.dashDir.copy(m.lengthSq() > 0.01 ? m.normalize() : P.face);
}
function cast() {
  if (run.over) return;
  if (P.mp < 4) { say('Not enough ember', 800); return; }
  P.mp -= 4; const o = player.position.clone();
  for (let i = 0; i < 240; i++) { const a = i / 240 * 6.283, s = 8 + Math.random() * 1.5; emit(o.x, 0.4 + Math.random() * 0.4, o.z, Math.cos(a) * s, 0.3 + Math.random() * 0.8, Math.sin(a) * s, 0.9 + Math.random() * 0.3, 3.5, 2, 0.5, 0.93); }
  puff(o.clone().setY(1), 80, 2.5, 1.1, 4, 2.6, 1, 1.5);
  plight.intensity = 120; shake = Math.max(shake, 0.2);
  L.enemies.forEach(e => { const d = e.g.position.distanceTo(o); if (e.hp > 0 && d < 7) pending.push({ t: d / 8, fn: () => hurtEnemy(e, 3, o, 2) }); });
}
function hurtPlayer(d, from) {
  if (P.inv > 0 || run.over) return;
  P.hp -= d; P.inv = 0.6; P.flash = 0.35; shake = Math.max(shake, 0.25);
  puff(player.position.clone().setY(1), 25, 3, 0.5, 4, 0.4, 0.3);
  const dir = player.position.clone().sub(from).setY(0).normalize().multiplyScalar(0.6);
  if (!blocked(player.position.x + dir.x, player.position.z + dir.z, 0.38)) player.position.add(dir);
  if (P.hp <= 0) { puff(player.position.clone().setY(1), 220, 5, 1.4, 3, 2.5, 2, 1); player.visible = false; endRun(false); }
}

// ---------- Runs and floors ----------
const run = { floor: 1, time: 0, kills: 0, shards: 0, over: true };
let bank = 0;
try { bank = Number(localStorage.getItem('despise-shards')) || 0; } catch (e) { /* storage unavailable */ }
const fmt = t => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

function enterFloor(n) {
  run.floor = n;
  buildLevel(generate(n));
  player.position.set(L.start[0] * S, 0, L.start[1] * S);
  cam.position.set(player.position.x, 9.5 * camDist, player.position.z + 7.5 * camDist);
  say(n === FINAL_FLOOR ? `Floor ${n} · the last descent` : `Floor ${n}`);
}
function newRun() {
  Object.assign(run, { floor: 1, time: 0, kills: 0, shards: 0, over: false });
  Object.assign(P, { hp: P.max, mp: P.mmax, inv: 1, cd: 0, combo: 0, dash: 0, dcd: 0 });
  player.visible = true; $('over').hidden = true;
  enterFloor(1);
}
function endRun(won) {
  run.over = true; bank += run.shards;
  try { localStorage.setItem('despise-shards', String(bank)); } catch (e) { /* storage unavailable */ }
  setTimeout(() => {
    $('overTitle').textContent = won ? 'You escaped the depths' : `You fell on floor ${run.floor}`;
    $('overStats').textContent = `Time      ${fmt(run.time)}\nKills     ${run.kills}\nShards    +${run.shards}\n\nShard bank ${bank}\nUpgrades to spend them on are coming next.`;
    $('over').hidden = false; $('again').focus();
  }, won ? 600 : 1400);
}

// ---------- Game loop ----------
const clock = new THREE.Clock(), v3 = new THREE.Vector3(), mv = new THREE.Vector3();
function moveInput() {
  let mx = stick.x, mz = stick.y;
  if (keys.has('a') || keys.has('arrowleft')) mx -= 1; if (keys.has('d') || keys.has('arrowright')) mx += 1;
  if (keys.has('w') || keys.has('arrowup')) mz -= 1; if (keys.has('s') || keys.has('arrowdown')) mz += 1;
  return mv.set(mx, 0, mz);
}
function slide(obj, dx, dz, r) {
  const p = obj.position;
  if (!blocked(p.x + dx, p.z, r)) p.x += dx;
  if (!blocked(p.x, p.z + dz, r)) p.z += dz;
}

function loop() {
  requestAnimationFrame(loop);
  let dt = Math.min(0.05, clock.getDelta());
  const t = clock.elapsedTime;
  if (hitStop > 0) { hitStop -= dt; dt *= 0.15; }   // tiny freeze on hits for punch
  if (!run.over) run.time += dt;

  // player movement
  const m = moveInput(), ml = m.length();
  if (!run.over) {
    if (P.dash > 0) {
      P.dash -= dt; slide(player, P.dashDir.x * 17 * dt, P.dashDir.z * 17 * dt, 0.38);
      emit(player.position.x, 0.8, player.position.z, 0, 0.3, 0, 0.35, 1.2, 2, 3.5);
    } else if (ml > 0.1) {
      if (ml > 1) m.divideScalar(ml);
      slide(player, m.x * 5.5 * dt, m.z * 5.5 * dt, 0.38);
      P.face.set(m.x, 0, m.z).normalize();
      body.position.y = 0.75 + Math.abs(Math.sin(t * 10)) * 0.06;
    }
    if (holdStrike || keys.has('j') || keys.has('enter')) strike();
  }
  player.rotation.y += ((Math.atan2(P.face.x, P.face.z) - player.rotation.y + Math.PI * 3) % (Math.PI * 2) - Math.PI) * Math.min(1, dt * 14);
  sword.rotation.y *= Math.pow(0.001, dt);
  P.cd -= dt; P.dcd -= dt; P.inv -= dt; P.flash = Math.max(0, P.flash - dt);
  P.mp = Math.min(P.mmax, P.mp + dt * 0.5);
  plight.intensity += (14 - plight.intensity) * Math.min(1, dt * 4);
  player.visible = run.over && P.hp <= 0 ? false : !(P.inv > 0 && P.dash <= 0 && Math.floor(t * 20) % 2);

  // enemies
  const pp = player.position;
  L.enemies.forEach(e => {
    if (e.hp <= 0) return;
    const g = e.g, to = v3.copy(pp).sub(g.position).setY(0), d = to.length();
    e.hurt = Math.max(0, e.hurt - dt); e.atk -= dt;
    if (d < 9) e.awake = true;
    g.position.x += e.kx * dt; g.position.z += e.kz * dt;
    if (blocked(g.position.x, g.position.z, e.T.r)) { g.position.x -= e.kx * dt; g.position.z -= e.kz * dt; }
    e.kx *= Math.pow(0.002, dt); e.kz *= Math.pow(0.002, dt);
    const reach = e.T.r + 0.6;
    if (e.awake && !run.over) {
      if (e.wind > 0) {             // winding up an attack: eyes flare, then strike
        e.wind -= dt;
        if (e.wind <= 0 && d < reach + 0.35) hurtPlayer(e.T.dmg, g.position);
      } else if (d < reach && e.atk <= 0) {
        e.wind = e.type === 'brute' ? 0.45 : 0.3; e.atk = 1.0;
      } else if (d > reach * 0.8) {
        to.normalize();
        // keep a little space from other enemies so packs spread out
        L.enemies.forEach(o => { if (o !== e && o.hp > 0) { const dx = g.position.x - o.g.position.x, dz = g.position.z - o.g.position.z, dd = Math.hypot(dx, dz); if (dd < 1.1 && dd > 0.001) { to.x += dx / dd * 0.8; to.z += dz / dd * 0.8; } } });
        to.normalize().multiplyScalar(e.T.speed * dt);
        slide(g, to.x, to.z, e.T.r);
      }
    }
    g.position.y = e.type === 'wisp' ? 0.5 + Math.sin(t * 6 + e.bob) * 0.15 : Math.sin(t * 3 + e.bob) * 0.06;
    g.lookAt(pp.x, g.position.y, pp.z);
    const fl = e.hurt > 0 ? 8 : e.wind > 0 ? 2.2 : 1;
    e.eyeM.color.setRGB(...(e.hurt > 0 ? [8, 8, 8] : e.T.eye.map(c => c * fl)));
    if (Math.random() < dt * 4) emit(g.position.x + (Math.random() - 0.5) * 0.5, 0.2, g.position.z + (Math.random() - 0.5) * 0.5, 0, 0.6, 0, 1, ...e.T.eye.map(c => c * 0.2));
  });
  for (let i = pending.length - 1; i >= 0; i--) if ((pending[i].t -= dt) <= 0) { pending[i].fn(); pending.splice(i, 1); }

  // shards: float, then fly to the player
  for (let i = L.shards.length - 1; i >= 0; i--) {
    const s = L.shards[i]; s.t += dt; s.m.rotation.y += dt * 3;
    const d = s.m.position.distanceTo(v3.set(pp.x, 0.6, pp.z));
    if (!run.over && d < 3.5) s.m.position.lerp(v3, Math.min(1, dt * (10 / Math.max(d, 0.4))));
    else s.m.position.y = 0.6 + Math.sin(s.t * 3) * 0.12;
    if (!run.over && d < 0.6) { run.shards++; L.group.remove(s.m); L.shards.splice(i, 1); puff(s.m.position, 8, 1.5, 0.4, 3, 2.3, 0.6); }
  }

  // stairs
  const sx = L.stairs[0] * S, sz = L.stairs[1] * S;
  L.ringB.rotation.y += dt * 1.5; L.ringB.position.y = 1.1 + Math.sin(t * 2) * 0.1;
  if (Math.random() < dt * 20) { const a = Math.random() * 6.28; emit(sx + Math.cos(a) * 0.8, 0.1, sz + Math.sin(a) * 0.8, 0, 1.2 + Math.random(), 0, 1.2, 0.4, 2, 2.8); }
  if (!run.over && Math.hypot(pp.x - sx, pp.z - sz) < 1.1) {
    if (run.floor >= FINAL_FLOOR) { endRun(true); puff(pp.clone().setY(1), 200, 4, 1.4, 0.6, 2.5, 3, 1); }
    else { P.hp = Math.min(P.max, P.hp + 3); enterFloor(run.floor + 1); }
  }

  // braziers and the light pool
  L.braziers.forEach(b => {
    b.d = Math.hypot(b.x - pp.x, b.z - pp.z);
    b.flame.scale.y = 1 + Math.sin(t * 14 + b.z) * 0.15;
    if (b.d < 22 && Math.random() < dt * 12) emit(b.x + (Math.random() - 0.5) * 0.4, 1.5, b.z + (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4, 1.6 + Math.random(), (Math.random() - 0.5) * 0.4, 1.2, 3.5, 1.4 + Math.random(), 0.3);
  });
  const near = [...L.braziers].sort((a, b) => a.d - b.d);
  fireLights.forEach((l, k) => { const b = near[k]; if (b) { l.position.set(b.x, 2, b.z); l.intensity = 26 + Math.sin(t * 11 + b.x) * 4 + Math.random() * 4; } else l.intensity = 0; });

  // wind in the grass, and fireflies drifting over nearby clearings
  windTime.value = t;
  for (let k = 0; k < 3; k++) {
    const fx = pp.x + (Math.random() - 0.5) * 26, fz = pp.z + (Math.random() - 0.5) * 20;
    const row = L.g[Math.round(fz / S)];
    if (row && row[Math.round(fx / S)] === 'g' && Math.random() < dt * 6) emit(fx, 0.4 + Math.random() * 1.4, fz, (Math.random() - 0.5) * 0.5, 0.15, (Math.random() - 0.5) * 0.5, 2.5, 1.6, 2.6, 0.7);
  }

  // particles
  for (let i = 0; i < N; i++) {
    const p = pd[i];
    if (p.life > 0) {
      p.life -= dt; const dr = Math.pow(p.drag, dt * 60); p.vx *= dr; p.vy *= dr; p.vz *= dr;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; const a = Math.max(0, p.life / p.max);
      pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z; col[i * 3] = p.r * a; col[i * 3 + 1] = p.g * a; col[i * 3 + 2] = p.b * a;
    } else if (pos[i * 3 + 1] !== -99) { pos[i * 3 + 1] = -99; col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 0; }
  }
  pg.attributes.position.needsUpdate = true; pg.attributes.color.needsUpdate = true;

  // camera with a little shake
  shake = Math.max(0, shake - dt);
  cam.position.lerp(v3.set(pp.x, 9.5 * camDist, pp.z + 7.5 * camDist), Math.min(1, dt * 6));
  cam.lookAt(cam.position.x, 0, cam.position.z - 7.5 * camDist);
  if (shake > 0) { cam.position.x += (Math.random() - 0.5) * shake; cam.position.z += (Math.random() - 0.5) * shake; }

  post.uniforms.hurt.value = P.flash * 2;
  renderer.setRenderTarget(rt); renderer.render(scene, cam);
  renderer.setRenderTarget(null); renderer.render(postScene, postCam);

  // HUD
  const bar = (v, mx) => '█'.repeat(Math.max(0, Math.round(v))) + '░'.repeat(Math.max(0, mx - Math.round(v)));
  const foes = L.enemies.filter(e => e.hp > 0).length;
  $('hud').innerHTML = `<span class="hp">HP ${bar(P.hp, P.max)}</span>\n<span class="mp">EM ${bar(P.mp, P.mmax)}</span>\n<span class="ok">Floor ${run.floor}/${FINAL_FLOOR}  ${fmt(run.time)}  ◆ ${run.shards}  foes ${foes}</span>`;
}

document.fonts.load('800 60px "JetBrains Mono"').catch(() => {}).finally(() => {
  drawFont(); $('load').remove(); newRun(); loop();
});
}
