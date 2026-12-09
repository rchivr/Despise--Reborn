// Despise Reborn: dungeon generation.
// Map characters: # wall   . hall floor   , corridor   ~ moss   g grass (outdoors)
//                 T tree   R rock   P pillar   B brazier   (the last four block movement)
export const WALKABLE = '.,~g';

const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = a => a[Math.floor(Math.random() * a.length)];

// Area shapes, so rooms are not all boxes. Each returns true if cell (i, j) is inside.
const SHAPES = {
  rect: () => true,
  ellipse: (r, i, j) => ((i - r.cx) / (r.w / 2)) ** 2 + ((j - r.cy) / (r.h / 2)) ** 2 <= 1.05,
  cross: (r, i, j) => {
    const cw = Math.floor(r.w / 3), ch = Math.floor(r.h / 3), x = i - r.x, y = j - r.y;
    return !((x < cw || x >= r.w - cw) && (y < ch || y >= r.h - ch));
  },
  blob: (r, i, j) => {
    const dx = (i - r.cx) / (r.w / 2), dy = (j - r.cy) / (r.h / 2), a = Math.atan2(dy, dx);
    const edge = 1 + 0.18 * Math.sin(3 * a + r.p1) + 0.12 * Math.sin(5 * a + r.p2);
    return Math.hypot(dx, dy) <= edge * 0.95;
  },
};

export function generate(floor, sin) {
  for (let tries = 0; tries < 25; tries++) { const d = tryGenerate(floor, sin); if (reachable(d)) return d; }
  return tryGenerate(floor, sin);
}

function reachable(d) {
  const open = (i, j) => d.g[j] && WALKABLE.includes(d.g[j][i]);
  if (!open(...d.start) || !open(...d.stairs)) return false;
  const seen = new Set([d.start.join()]), q = [d.start];
  while (q.length) {
    const [i, j] = q.pop();
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = (i + a) + ',' + (j + b);
      if (!seen.has(k) && open(i + a, j + b)) { seen.add(k); q.push([i + a, j + b]); }
    }
  }
  return seen.has(d.stairs.join()) && d.spawns.every(s => seen.has(s.i + ',' + s.j)) && d.npcs.every(n => seen.has(n.i + ',' + n.j));
}

function tryGenerate(floor, sin) {
  const W = 30 + floor * 3, H = 30 + floor * 3;
  const g = [...Array(H)].map(() => Array(W).fill('#'));
  const want = 4 + Math.floor(floor / 2);
  const rooms = [];
  for (let t = 0; t < 500 && rooms.length < want; t++) {
    const first = rooms.length === 0;
    const out = first && floor === 0 ? true : Math.random() < sin.outdoor;
    const big = rooms.length === want - 1;       // the last area is the boss arena
    const w = out ? rnd(9, 13) + (big ? 2 : 0) : rnd(6, 10) + (big ? 3 : 0);
    const h = out ? rnd(9, 13) + (big ? 2 : 0) : rnd(6, 10) + (big ? 3 : 0);
    const x = rnd(1, W - w - 2), y = rnd(1, H - h - 2);
    if (rooms.some(r => x < r.x + r.w + 2 && x + w + 2 > r.x && y < r.y + r.h + 2 && y + h + 2 > r.y)) continue;
    const shape = out ? 'blob' : pick(['rect', 'rect', 'cross', 'ellipse']);
    rooms.push({ x, y, w, h, out, shape, cx: x + (w >> 1), cy: y + (h >> 1), p1: Math.random() * 6, p2: Math.random() * 6 });
  }
  rooms.forEach(r => {
    for (let j = r.y; j < r.y + r.h; j++) for (let i = r.x; i < r.x + r.w; i++)
      if (SHAPES[r.shape](r, i, j)) g[j][i] = r.out ? 'g' : '.';
  });

  // chain areas nearest-first, then carve two-wide winding corridors between them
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
    const hor = (to) => { while (x !== to) { carve(x, y); carve(x, y + 1); x += Math.sign(to - x); } };
    const ver = (to) => { while (y !== to) { carve(x, y); carve(x + 1, y); y += Math.sign(to - y); } };
    // a dog-leg through a random midpoint makes corridors less straight
    const mx = Math.round((a.cx + b.cx) / 2 + rnd(-3, 3)), my = Math.round((a.cy + b.cy) / 2 + rnd(-3, 3));
    if (Math.random() < 0.5) { hor(mx); ver(my); hor(b.cx); ver(b.cy); } else { ver(my); hor(mx); ver(b.cy); hor(b.cx); }
    carve(x, y);
  }

  // moss creeping over indoor floors
  for (let n = 0; n < 3 + floor; n++) {
    const bx = rnd(0, W), by = rnd(0, H), br = rnd(2, 4);
    for (let j = by - br; j <= by + br; j++) for (let i = bx - br; i <= bx + br; i++)
      if (g[j] && (g[j][i] === '.' || g[j][i] === ',') && Math.hypot(i - bx, j - by) < br + Math.random() * 0.8) g[j][i] = '~';
  }

  // furniture: trees and rocks outside, pillars and braziers inside, props everywhere
  const braziers = [], props = [];
  const near = (r, i, j) => Math.abs(i - r.cx) <= 2 && Math.abs(j - r.cy) <= 2;
  order.forEach((r, k) => {
    const cells = [];
    for (let j = r.y; j < r.y + r.h; j++) for (let i = r.x; i < r.x + r.w; i++) if (g[j][i] === 'g' || g[j][i] === '.' || g[j][i] === '~') cells.push([i, j]);
    const edgeCells = cells.filter(([i, j]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => g[j + b][i + a] === '#'));
    if (r.out) {
      for (let n = rnd(2, 4); n > 0; n--) { const [i, j] = pick(cells); if (!near(r, i, j)) g[j][i] = Math.random() < 0.7 ? 'T' : 'R'; }
    } else {
      if (k > 0 && r.shape === 'rect' && r.w >= 8 && r.h >= 8)
        [[r.x + 2, r.y + 2], [r.x + r.w - 3, r.y + 2], [r.x + 2, r.y + r.h - 3], [r.x + r.w - 3, r.y + r.h - 3]].forEach(([i, j]) => { if (g[j][i] === '.' || g[j][i] === '~') g[j][i] = 'P'; });
      for (let n = 0; n < 2 && edgeCells.length; n++) {
        const [i, j] = pick(edgeCells);
        if (!near(r, i, j) && (g[j][i] === '.' || g[j][i] === '~')) { g[j][i] = 'B'; braziers.push([i, j]); }
      }
    }
    const pool = r.out ? cells : edgeCells;
    for (let n = rnd(2, 5); n > 0 && pool.length; n--) {
      const [i, j] = pick(pool);
      if (WALKABLE.includes(g[j][i]) && !near(r, i, j)) props.push({ type: pick(sin.props), i, j, out: r.out });
    }
  });

  // enemy packs everywhere except the first area; the boss waits in the last
  const spawns = [];
  order.slice(1, -1).forEach(r => {
    const n = rnd(3, 4 + Math.floor(floor / 2));
    for (let k = 0; k < n; k++) {
      const roll = Math.random();
      const tier = floor >= 1 && roll < 0.12 + floor * 0.03 ? 2 : roll < 0.45 ? 0 : 1;
      const i = rnd(r.x + 1, r.x + r.w - 2), j = rnd(r.y + 1, r.y + r.h - 2);
      if (WALKABLE.includes(g[j][i])) spawns.push({ tier, i, j });
    }
  });
  // one or two strangers waiting in the middle areas
  const npcs = [];
  const mids = order.slice(1, -1);
  const nNpc = mids.length ? Math.min(mids.length, Math.random() < 0.35 ? 2 : 1) : 0;
  [...mids].sort(() => Math.random() - 0.5).slice(0, nNpc).forEach(r => {
    const i = r.cx + rnd(-1, 1), j = r.cy + rnd(-1, 1);
    if (WALKABLE.includes(g[j][i])) npcs.push({ i, j });
  });

  const start = order[0], end = order.at(-1);
  return { g, W, H, braziers, props, spawns, npcs, start: [start.cx, start.cy], stairs: [end.cx, end.cy], bossRoom: end };
}
