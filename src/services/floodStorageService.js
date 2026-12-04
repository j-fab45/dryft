// Dryft flood storage: Supabase + offline cache + outbox.
//
// Same exports as the old localStorage version (getReports / addReport / confirmReport / markDry),
// so App.jsx keeps working. Optional extras: subscribe(fn), sync(), syncInfo().
//
//   READ   getReports() answers from the on-device cache immediately and refreshes behind it.
//          Hotspots download as a delta (only rows changed since last time); live floods are the last 3 h.
//   WRITE  report / confirm / dry are saved to an on-device outbox first, shown instantly, and sent
//          whenever there is a connection. Nothing is lost if the phone is offline in a flood.
//   LIVE   a Realtime channel pushes other people's reports straight into the cache.
import { supabase, ensureUser } from '../lib/supabase';
import { HOTSPOTS } from '../data/metroManilaHotspots';

const TTL = 3 * 36e5; // same 3 h as App.jsx: older active reports / queued actions are meaningless
const PAGE = 1000;    // Supabase returns at most 1000 rows per request by default
const COLS = 'id,rev,type,name,lat,lng,depth,typical,elev,confirms,retired,last_seen_at,dry_at';
const offline = () => globalThis.navigator?.onLine === false;
const wait = ms => new Promise(r => setTimeout(r, ms));
const uid = () => globalThis.crypto?.randomUUID?.() ?? `r_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// ---------- tiny IndexedDB key-value store (memory fallback where IndexedDB is unavailable) ----------
const mem = new Map();
let dbp;
const db = () => (dbp ??= new Promise((res, rej) => {
  if (typeof indexedDB === 'undefined') return rej(new Error('no indexedDB'));
  const q = indexedDB.open('dryft', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('kv');
  q.onsuccess = () => res(q.result);
  q.onerror = () => rej(q.error);
}));
const idb = async (mode, fn) => {
  const d = await db();
  return new Promise((res, rej) => { const r = fn(d.transaction('kv', mode).objectStore('kv')); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
};
const kvGet = async k => { try { return await idb('readonly', s => s.get(k)); } catch { return mem.get(k); } };
const kvSet = async (k, v) => { mem.set(k, v); try { await idb('readwrite', s => s.put(v, k)); } catch {} };

// ---------- state (loaded once, mutated in place) ----------
// hot: hotspots by id + the newest `rev` we have | act: live floods + when we fetched them | box: outbox
let S;
const load = () => (S ??= (async () => {
  const [hot, act, box] = await Promise.all([kvGet('hot'), kvGet('act'), kvGet('box')]);
  return {
    hot: hot || { rows: Object.fromEntries(HOTSPOTS.map(h => [h.id, h])), rev: 0 }, // bundled 12 work on first offline launch
    act: act || { rows: [], at: 0 },
    box: (box || []).filter(o => Date.now() - o.at < TTL),
  };
})());
const save = (s, k) => kvSet(k, s[k]);

// DB row -> the pin shape App.jsx already uses
const toPin = r => ({
  id: r.id, type: r.type, name: r.name, lat: r.lat, lng: r.lng,
  depth: r.depth ?? undefined, typical: r.typical ?? undefined, elev: r.elev ?? undefined,
  confirms: r.confirms || 0,
  ts: r.last_seen_at ? Date.parse(r.last_seen_at) : null,
  dryAt: r.dry_at ? Date.parse(r.dry_at) : undefined,
});

// cache + still-unsent actions = what the user should see right now
function view(s) {
  const m = new Map([...Object.values(s.hot.rows), ...s.act.rows].map(p => [p.id, p]));
  for (const o of s.box) {
    if (o.op === 'add') { m.set(o.pin.id, o.pin); continue; }
    const p = m.get(o.id);
    if (!p) continue;
    m.set(o.id, o.op === 'confirm' ? { ...p, confirms: (p.confirms || 0) + 1, ts: o.at }
      : p.type === 'historical_hotspot' ? { ...p, dryAt: o.at }
      : { ...p, depth: 'clear', ts: o.at });
  }
  return [...m.values()];
}

// ---------- notify the UI (coalesced, also persists the cache) ----------
const subs = new Set();
let tm;
const emit = () => {
  clearTimeout(tm);
  tm = setTimeout(async () => { const s = await load(); save(s, 'hot'); save(s, 'act'); const v = view(s); subs.forEach(f => f(v)); }, 300);
};
export function subscribe(fn) { subs.add(fn); listen(); return () => subs.delete(fn); }

// ---------- pull ----------
async function syncHotspots() {
  const s = await load();
  let from = Math.max(0, (s.hot.rev || 0) - 200), top = s.hot.rev || 0; // small overlap: re-applying a row is harmless
  for (;;) {
    const { data, error } = await supabase.from('flood_reports').select(COLS)
      .eq('type', 'historical_hotspot').gt('rev', from).order('rev').limit(PAGE);
    if (error) throw error;
    if (!data.length) break;
    for (const r of data) {
      if (r.retired) delete s.hot.rows[r.id]; else s.hot.rows[r.id] = toPin(r);
      from = r.rev; top = Math.max(top, r.rev);
    }
  }
  s.hot.rev = top;
  await save(s, 'hot');
}

async function syncActive() {
  const s = await load();
  const { data, error } = await supabase.from('flood_reports').select(COLS)
    .eq('type', 'active_flood').gte('last_seen_at', new Date(Date.now() - TTL).toISOString())
    .order('last_seen_at', { ascending: false }).limit(PAGE);
  if (error) throw error;
  s.act = { rows: data.map(toPin), at: Date.now() };
  await save(s, 'act');
}

// ---------- push (outbox) ----------
const retryable = e => !e.status || e.status >= 500 || [401, 408, 429].includes(e.status); // network / server / auth hiccup

async function send(s, o) {
  const r = o.op === 'add'
    ? await supabase.from('flood_reports').insert(o.row)
    : await supabase.rpc(o.op === 'confirm' ? 'confirm_report' : 'mark_dry', { p_id: o.id });
  // 23505 = duplicate id: an earlier attempt got through but its reply was lost. That's success.
  if (r.error && r.error.code !== '23505') throw Object.assign(new Error(r.error.message), { status: r.status });
  if (o.op === 'add' && !s.act.rows.some(p => p.id === o.pin.id)) { s.act.rows.push(o.pin); await save(s, 'act'); }
}

let flushing;
export function flush() {
  if (!supabase || offline()) return Promise.resolve();
  return (flushing ??= (async () => {
    try {
      const s = await load();
      s.box = s.box.filter(o => Date.now() - o.at < TTL);
      if (!s.box.length) return;
      await ensureUser();
      while (s.box.length) {
        try { await send(s, s.box[0]); }
        catch (e) { if (retryable(e)) return; console.warn('[dryft] dropped a queued action the server rejected:', e.message); }
        s.box.shift();
        await save(s, 'box');
      }
    } catch {} finally { flushing = null; }
  })());
}

let syncing, last = 0, booted = false;
export function sync() {
  if (!supabase || offline()) return Promise.resolve();
  return (syncing ??= (async () => {
    try {
      await flush(); // push first, so the pull below already includes our own writes
      await Promise.all([syncHotspots(), syncActive()]);
      last = Date.now();
      emit();
    } catch {} finally { syncing = null; }
  })());
}

// ---------- live updates ----------
let ch;
function listen() {
  if (!supabase || ch) return;
  ch = supabase.channel('dryft-reports')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'flood_reports' }, async ({ eventType, new: r, old }) => {
      const s = await load();
      if (eventType === 'DELETE') { delete s.hot.rows[old.id]; s.act.rows = s.act.rows.filter(p => p.id !== old.id); }
      else if (r.type === 'historical_hotspot') { if (r.retired) delete s.hot.rows[r.id]; else s.hot.rows[r.id] = toPin(r); }
      else { const p = toPin(r), i = s.act.rows.findIndex(x => x.id === r.id); if (i < 0) s.act.rows.push(p); else s.act.rows[i] = p; }
      emit();
    })
    .subscribe();
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => sync()); // back in signal: send the outbox, catch up
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > 6e4) sync(); });
}

// ---------- public API ----------
export async function getReports() {
  const s = await load();
  if (!booted) { // first call of the session: if we have never synced, give the network a moment
    booted = true;
    const p = sync();
    if (!s.act.at) await Promise.race([p, wait(3500)]);
  } else if (Date.now() - last > 2e4) sync();
  return view(s);
}

async function enqueue(o) {
  const s = await load();
  s.box.push({ ...o, at: Date.now() });
  await save(s, 'box');
  (flushing || Promise.resolve()).then(flush).then(emit); // try now (after any send in progress); if offline it stays queued
}

export async function addReport({ lat, lng, depth, elev, name = 'Reported street' }) {
  const id = uid(); // generated on the device so a retried send can never create a duplicate
  const pin = { id, type: 'active_flood', name, lat, lng, depth, elev: elev ?? undefined, confirms: 0, ts: Date.now() };
  await enqueue({ op: 'add', row: { id, type: 'active_flood', name, lat, lng, depth, elev: elev ?? null }, pin });
  return pin;
}
export const confirmReport = id => enqueue({ op: 'confirm', id });
export const markDry = id => enqueue({ op: 'dry', id });

// for an optional "Offline · 2 pending · updated 12 min ago" badge
export const syncInfo = async () => { const s = await load(); return { pending: s.box.length, at: s.act.at || null }; };
