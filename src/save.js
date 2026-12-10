// Despise Reborn: the save file, kept in this browser between visits.
const KEY = 'despise-reborn-save';

const fresh = () => ({
  shards: 0,
  stats: { vigor: 0, endurance: 0, strength: 0, luck: 0, mind: 0, intel: 0 },
  spared: [],          // sins whose boss you have spared at least once
  weapons: ['sword'],  // unlocked weapons
  weapon: 'sword',     // equipped weapon
  manaStyle: 'vial',   // how the mana meter looks: 'vial' or 'candle'
  endings: [],         // endings you have seen
  runs: 0,
  best: 0,             // deepest floor reached (1-7)
});

export const profile = load();

function load() {
  const p = fresh();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && typeof raw === 'object') {
      Object.assign(p, raw);
      p.stats = { ...fresh().stats, ...(raw.stats || {}) };
    }
    // carry over shards saved by the earlier version of the game
    const old = Number(localStorage.getItem('despise-shards'));
    if (old > 0) { p.shards += old; localStorage.removeItem('despise-shards'); }
  } catch (e) { /* storage unavailable: play without saving */ }
  return p;
}

export function saveProfile() {
  try { localStorage.setItem(KEY, JSON.stringify(profile)); } catch (e) { /* storage unavailable */ }
}
