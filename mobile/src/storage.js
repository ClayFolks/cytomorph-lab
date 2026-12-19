// Tiny storage helper. Uses localStorage when available (Expo web) and
// falls back to an in-memory map on native so the app never crashes.
const memory = new Map();

function store() {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {}
  return null;
}

export function loadJSON(key, fallback) {
  try {
    const ls = store();
    const raw = ls ? ls.getItem(key) : memory.get(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function saveJSON(key, value) {
  try {
    const raw = JSON.stringify(value);
    const ls = store();
    if (ls) ls.setItem(key, raw);
    else memory.set(key, raw);
  } catch {}
}
