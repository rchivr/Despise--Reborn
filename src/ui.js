// Despise Reborn: everything drawn in HTML on top of the game.
// HUD, messages, prompts, dialogs, the pause map, the camp and the run-over screen.
import { STATS, STAT_MAX, statCost, WEAPONS, SINS, SPELLS, JESTER_LINES, ENDINGS } from './config.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- HUD: hearts for health, a vial or a candle for mana ----------
const MANA_ROWS = 6;   // rows of ink in the vial, or of wax in the candle
function vialArt(frac) {
  const fill = Math.round(frac * MANA_ROWS);
  const rows = ['   _   ', '  [_]  ', '  | |  ', ' /   \\ '];
  const lines = rows.map(r => `<span class="glass">${r}</span>`);
  for (let k = MANA_ROWS - 1; k >= 0; k--) {
    const inside = k < fill ? (k === fill - 1 ? '~^~^~' : '#####') : '     ';
    lines.push(`<span class="glass">|</span><span class="ink">${inside}</span><span class="glass">|</span>`);
  }
  lines.push('<span class="glass"> \\___/ </span>');
  return lines.join('\n');
}
let flick = 0;
function candleArt(frac) {
  const wax = Math.ceil(frac * MANA_ROWS - 0.001), lines = [];
  flick = (flick + 1) % 3;
  const pad = MANA_ROWS - wax;            // the candle gets shorter as mana burns
  for (let k = 0; k < pad; k++) lines.push('       ');
  if (wax > 0) {
    lines.push(`<span class="flame">   ${['(', ')', '|'][flick]}   </span>`, `<span class="flame">  (')  </span>`, '<span class="wax">  _|_  </span>');
    for (let k = 0; k < wax; k++) lines.push(`<span class="wax"> |${k === 0 ? '~ ~' : '   '}| </span>`);
  } else lines.push('<span class="glass">   ~   </span>', '<span class="glass">  ~    </span>', '<span class="glass">  _|_  </span>');
  lines.push('<span class="glass">=======</span>');
  return lines.join('\n');
}
let last = {};
export function updateHUD(s) {
  // only touch the page when something changed, to keep phones smooth
  const set = (k, v, fn) => { if (last[k] !== v) { last[k] = v; fn(v); } };
  const half = Math.ceil(Math.max(0, s.hp) / 10);           // health in half hearts (20 HP per heart)
  set('hp', `${half}/${s.hpMax}`, () => {
    const n = Math.round(s.hpMax / 20);
    $('hearts').innerHTML = Array.from({ length: n }, (_, k) => `<i class="${half >= k * 2 + 2 ? 'full' : half === k * 2 + 1 ? 'half' : ''}">♥</i>`).join('');
  });
  const mf = Math.max(0, Math.min(1, s.mp / s.mpMax));
  set('mp', `${s.manaStyle}${Math.round(mf * MANA_ROWS * 2)}${s.manaStyle === 'candle' ? Math.floor(performance.now() / 180) : ''}`, () => {
    $('mana').innerHTML = s.manaStyle === 'candle' ? candleArt(mf) : vialArt(mf);
  });
  set('inkc', s.manaColor, v => $('mana').style.setProperty('--ink-c', v));
  set('hurt', s.hurt > 0, v => $('hud').classList.toggle('hurt', v));
}
export function resetHUD() { last = {}; }

let toastT = 0;
export function toast(text, ms = 1400) {
  const t = $('toast'); t.textContent = text; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms);
}
export function npcLabel(text, x, y) {
  const l = $('npcLabel');
  if (!text) { l.hidden = true; return; }
  l.hidden = false; if (l.textContent !== text) l.textContent = text;
  l.style.left = `${x}px`; l.style.top = `${y}px`;
}

export function bossBar(name, frac) {
  const b = $('bossBar');
  if (name === null) { b.hidden = true; return; }
  b.hidden = false; $('bossName').textContent = name;
  b.querySelector('.fill').style.width = `${Math.max(0, frac) * 100}%`;
}

let sayT = 0;
export function say(text, ms = 1600) {
  const m = $('msg'); m.textContent = text; m.style.opacity = 1;
  clearTimeout(sayT); sayT = setTimeout(() => m.style.opacity = 0, ms);
}

export function prompt(text, onClick) {
  const p = $('prompt');
  if (!text) { p.hidden = true; p.onclick = null; return; }
  if (p.textContent !== text) p.textContent = text;
  p.hidden = false; p.onclick = onClick;
}

// ---------- Dialogs (NPCs, boss choices) ----------
export function dialog({ who, text, options }) {
  $('dlgWho').textContent = who; $('dlgText').textContent = text;
  const box = $('dlgOpts'); box.innerHTML = '';
  options.forEach((o, i) => {
    const b = document.createElement('button');
    b.innerHTML = `<span class="num">${i + 1}</span>${esc(o.label)}${o.note ? `<small>${esc(o.note)}</small>` : ''}`;
    b.onclick = () => o.onPick();
    box.appendChild(b);
  });
  $('dialog').hidden = false;
  box.querySelector('button')?.focus();
}
export function closeDialog() { $('dialog').hidden = true; }
export function dialogOpen() { return !$('dialog').hidden; }
export function pickOption(n) { $('dlgOpts').querySelectorAll('button')[n]?.click(); }

// ---------- The pause map: drag to pan, wheel or pinch to zoom ----------
const mv = { open: false, x: 0, y: 0, z: 14, data: null, ptrs: new Map(), pinch: 0 };
const mc = $('mapCanvas'), mctx = mc.getContext('2d');
const TILE = {
  '#': '#2a2a36', '.': '#6a6676', ',': '#5a5662', '~': '#3f6a4a', g: '#3f8a4c', T: '#1f5a2a', R: '#77736c', P: '#9a96a6', B: '#ffb050',
};
export function openMap(data) {
  mv.data = data; mv.open = true; $('mapView').hidden = false;
  const r = devicePixelRatio || 1; mc.width = innerWidth * r; mc.height = innerHeight * r;
  centerMap(); drawMap();
}
export function closeMap() { mv.open = false; $('mapView').hidden = true; }
export function mapOpen() { return mv.open; }
function centerMap() { mv.x = mv.data.player[0]; mv.y = mv.data.player[1]; }
function drawMap() {
  if (!mv.open) return;
  const d = mv.data, r = devicePixelRatio || 1, Z = mv.z * r, W = mc.width, H = mc.height;
  mctx.fillStyle = '#05060c'; mctx.fillRect(0, 0, W, H);
  const ox = W / 2 - mv.x * Z, oy = H / 2 - mv.y * Z;
  const chars = Z >= 12 * r;
  mctx.font = `700 ${Math.floor(Z * 0.9)}px "JetBrains Mono",monospace`; mctx.textAlign = 'center'; mctx.textBaseline = 'middle';
  for (let j = 0; j < d.H; j++) for (let i = 0; i < d.W; i++) {
    if (!d.seen[j * d.W + i]) continue;
    const c = d.g[j][i], x = ox + i * Z, y = oy + j * Z;
    if (x < -Z || y < -Z || x > W || y > H) continue;
    if (c === '#') {
      let edge = false;
      for (let b = -1; b <= 1 && !edge; b++) for (let a = -1; a <= 1; a++) { const n = d.g[j + b]?.[i + a]; if (n && n !== '#') { edge = true; break; } }
      if (!edge) continue;
    }
    if (chars) { mctx.fillStyle = TILE[c] || '#555'; mctx.fillText(c === 'g' ? '"' : c === ',' ? '.' : c === '~' ? ',' : c === 'T' ? '♣' : c === 'R' ? 'o' : c, x + Z / 2, y + Z / 2); }
    else { mctx.fillStyle = TILE[c] || '#555'; mctx.fillRect(x, y, Z + 0.5, Z + 0.5); }
  }
  const mark = (i, j, ch, color, size = 1.4) => {
    const x = ox + i * Z + Z / 2, y = oy + j * Z + Z / 2;
    mctx.font = `800 ${Math.max(14 * r, Z * size)}px "JetBrains Mono",monospace`;
    mctx.fillStyle = 'rgba(5,6,12,.75)'; mctx.beginPath(); mctx.arc(x, y, Math.max(10 * r, Z * size * 0.6), 0, 7); mctx.fill();
    mctx.fillStyle = color; mctx.fillText(ch, x, y);
  };
  d.marks.forEach(m => mark(m.i, m.j, m.ch, m.color));
  mark(d.player[0], d.player[1], '@', '#fff1c8', 1.6);
  mctx.fillStyle = '#e8dcc0'; mctx.font = `700 ${15 * r}px "JetBrains Mono",monospace`; mctx.textAlign = 'left';
  mctx.fillText(d.title, 20 * r, 30 * r);
}
mc.addEventListener('pointerdown', e => { mc.setPointerCapture(e.pointerId); mv.ptrs.set(e.pointerId, [e.clientX, e.clientY]); });
mc.addEventListener('pointermove', e => {
  if (!mv.ptrs.has(e.pointerId)) return;
  const [px, py] = mv.ptrs.get(e.pointerId);
  mv.ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  if (mv.ptrs.size === 2) {
    const [a, b] = [...mv.ptrs.values()], dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (mv.pinch) mv.z = Math.min(48, Math.max(4, mv.z * dist / mv.pinch));
    mv.pinch = dist;
  } else { mv.x -= (e.clientX - px) / mv.z; mv.y -= (e.clientY - py) / mv.z; }
  drawMap();
});
const lift = e => { mv.ptrs.delete(e.pointerId); if (mv.ptrs.size < 2) mv.pinch = 0; };
mc.addEventListener('pointerup', lift); mc.addEventListener('pointercancel', lift);
mc.addEventListener('wheel', e => {
  e.preventDefault();
  const r = mc.getBoundingClientRect(), f = e.deltaY < 0 ? 1.15 : 1 / 1.15;
  const nz = Math.min(48, Math.max(4, mv.z * f));
  // zoom around the cursor
  const cx = (e.clientX - r.width / 2) / mv.z + mv.x, cy = (e.clientY - r.height / 2) / mv.z + mv.y;
  mv.x = cx - (e.clientX - r.width / 2) / nz; mv.y = cy - (e.clientY - r.height / 2) / nz; mv.z = nz;
  drawMap();
}, { passive: false });
$('mapCenter').onclick = () => { centerMap(); drawMap(); };
$('mapZoomIn').onclick = () => { mv.z = Math.min(48, mv.z * 1.3); drawMap(); };
$('mapZoomOut').onclick = () => { mv.z = Math.max(4, mv.z / 1.3); drawMap(); };
addEventListener('resize', () => { if (mv.open) { const r = devicePixelRatio || 1; mc.width = innerWidth * r; mc.height = innerHeight * r; drawMap(); } });

// ---------- Camp between runs ----------
let jesterI = Math.floor(Math.random() * JESTER_LINES.length);
export function showCamp(profile, api) {
  const c = $('camp');
  const render = () => {
    const sp = new Set(profile.spared);
    const stats = STATS.map(s => {
      const lvl = profile.stats[s.id], cost = statCost(lvl), max = lvl >= STAT_MAX;
      return `<div class="row"><div><b>${s.name}</b> <span class="pips">${'■'.repeat(lvl)}${'□'.repeat(STAT_MAX - lvl)}</span><br><small>${s.desc}</small></div>
        <button data-buy="${s.id}" ${max || profile.shards < cost ? 'disabled' : ''}>${max ? 'Max' : `◆ ${cost}`}</button></div>`;
    }).join('');
    const weapons = Object.entries(WEAPONS).map(([id, w]) => {
      const have = profile.weapons.includes(id), on = profile.weapon === id;
      const need = w.needs ? `Spare ${w.needs.map(n => SINS.find(x => x.id === n).name).join(' + ')}` : '';
      return `<div class="row ${have ? '' : 'dim'}"><div><b>${w.name}</b>${w.twoHanded ? ' <small>(two-handed)</small>' : ''}<br><small>${have ? w.desc : need}</small></div>
        <button data-wpn="${id}" ${!have || on ? 'disabled' : ''}>${on ? 'Equipped' : have ? 'Equip' : 'Locked'}</button></div>`;
    }).join('');
    const sins = SINS.map(s => `<span class="${sp.has(s.id) ? 'on' : ''}" title="${s.name}">${s.name}</span>`).join('');
    const ends = Object.keys(ENDINGS).map(k => `<span class="${profile.endings.includes(k) ? 'on' : ''}">${k}</span>`).join('');
    c.innerHTML = `<div class="campWrap">
      <header><h1>The Last Camp</h1><p>At the edge of the kingdom. Runs survived: ${profile.runs} · Deepest floor: ${profile.best || '-'}/7</p><div class="bank">◆ ${profile.shards} shards</div>
        <div class="manaPick">Mana look: <button data-mana="vial" ${profile.manaStyle !== 'candle' ? 'disabled' : ''}>Ink vial</button><button data-mana="candle" ${profile.manaStyle === 'candle' ? 'disabled' : ''}>Candle</button></div></header>
      <pre class="fire" aria-hidden="true">      (  )
     ( )( )
    ( ^  ^ )
     \\|/\\|/
   ==========</pre>
      <section><h2>The Trader</h2><p class="q">"Strength for shards, knight. Fair as anything gets down here."</p>${stats}</section>
      <section><h2>The Jester</h2><p class="q" id="jesterLine">"${esc(JESTER_LINES[jesterI])}"</p><button id="jesterTalk">Talk again</button>
        <h3>Spared sins</h3><div class="tags">${sins}</div><h3>Endings seen</h3><div class="tags">${ends}</div></section>
      <section><h2>The Armory</h2>${weapons}</section>
      <button id="descend">Descend into Sloth</button>
    </div>`;
    c.querySelectorAll('[data-buy]').forEach(b => b.onclick = () => { api.buy(b.dataset.buy); render(); });
    c.querySelectorAll('[data-wpn]').forEach(b => b.onclick = () => { api.equip(b.dataset.wpn); render(); });
    $('jesterTalk').onclick = () => { jesterI = (jesterI + 1) % JESTER_LINES.length; $('jesterLine').textContent = `"${JESTER_LINES[jesterI]}"`; };
    c.querySelectorAll('[data-mana]').forEach(b => b.onclick = () => { api.mana(b.dataset.mana); render(); });
    $('descend').onclick = () => api.descend();
  };
  render(); c.hidden = false; c.scrollTop = 0;
}
export function hideCamp() { $('camp').hidden = true; }

// ---------- Run over / ending ----------
export function showOver({ title, text, stats, button }, onBtn) {
  $('overTitle').textContent = title; $('overText').textContent = text || ''; $('overStats').textContent = stats;
  $('overBtn').textContent = button || 'Return to camp'; $('overBtn').onclick = onBtn;
  $('over').hidden = false; $('overBtn').focus();
}
export function hideOver() { $('over').hidden = true; }

export function spellLabel(id, pts) {
  const s = SPELLS[id];
  return pts ? `${s.name} · ${pts}` : s.name;
}
