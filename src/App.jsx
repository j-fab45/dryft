import { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, CircleMarker, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet-rotate'; // adds map rotation (heading-up); keep after leaflet
import { Footprints, Bike, Car, Truck, CloudRain, Sun, Moon, Info, Plus, Crosshair, X, Navigation, Search, Play, Pause } from 'lucide-react';
import DryftLogo from './components/DryftLogo';
import { MODES, DEPTHS, ST, status, statusLabel } from './lib/passability';
import { TIERS, SIMS, classify, fetchRain } from './lib/pagasa';
import { hav, getJSON, elevations } from './lib/geo';
import { planRoutes } from './lib/routing';
import { useNav } from './lib/useNav';
import NavHUD from './components/NavHUD';
import { getReports, addReport, confirmReport, markDry, subscribe } from './services/floodStorageService';

const MNL = [14.5995, 120.9842];
const SEV = ['clear', 'gutter', 'knee', 'waist', 'chest'];
const FILTERS = [['all', 'All Pins'], ['pass', 'Passable for My Mode'], ['block', 'Impassable for My Mode'], ['active', 'Active Floods'], ['hot', 'PAGASA Hotspots']];
const MODE_ICON = { ped: Footprints, moto: Bike, sedan: Car, suv: Truck };
const GLASS = 'bg-white/85 text-slate-900 border-black/10 dark:bg-[#0B0E14]/85 dark:text-white dark:border-white/10 backdrop-blur-xl border shadow-2xl rounded-2xl';
const B = 'border-black/10 dark:border-white/10';
const ago = t => { if (!t) return 'Historical choke point'; const m = Math.max(1, Math.round((Date.now() - t) / 6e4)); return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
const fmtTime = ts => new Date(ts * 1000).toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Manila' });

const buildIcon = p => {
  const d = DEPTHS[p.eff], sev = SEV.indexOf(p.eff), dashed = p.type === 'historical_hotspot' && p.eff === 'clear';
  return L.divIcon({ className: '', iconSize: [40, 40], iconAnchor: [20, 20],
    html: `<div class="sonar ${dashed ? 'dashed' : ''}" style="--c:${d.color};--s:${1.4 + sev * 0.5}">${p.eff !== 'clear' ? '<i></i>' : ''}<b>${d.short}</b></div>` });
};

const arrowIcon = deg => L.divIcon({ className: '', iconSize: [36, 36], iconAnchor: [18, 18],
  html: `<svg width="36" height="36" viewBox="0 0 36 36" style="transform:rotate(${Math.round(deg)}deg)"><circle cx="18" cy="18" r="16" fill="#0B0E14" fill-opacity=".7"/><path d="M18 5 27 28 18 23 9 28Z" fill="#00E5FF" stroke="#fff" stroke-width="1.5"/></svg>` });
const ICONS = {}; // one icon per look, so re-renders (e.g. radar playback) don't rebuild markers
const mkIcon = p => (ICONS[`${p.eff}|${p.type === 'historical_hotspot'}`] ??= buildIcon(p));
const TTL = 3 * 36e5; // active flood reports fade after 3 h unless re-confirmed
const CAP = [null, 'gutter', 'knee', 'chest']; // deepest depth a hotspot may show per warning tier
const capDepth = (d, l) => (SEV.indexOf(d) <= SEV.indexOf(CAP[l]) ? d : CAP[l]);
const DARK_INK = { '#10F5A0': '#0B8F5C', '#FFB020': '#B26B00', '#FF6B00': '#C24E00', '#FF2E4C': '#D1163A' }; // light-theme text colors
const Btn = ({ on, ...p }) => <button {...p} className={`grid h-11 w-11 place-items-center rounded-lg border ${B} ${on ? 'bg-cyan-400/20 text-cyan-400' : ''}`} />;

function MapBits({ mapRef, onTap, onMove, onDrag }) {
  const map = useMap();
  useEffect(() => { mapRef.current = map; }, [map]);
  useMapEvents({ dragstart: () => onDrag?.(), click: e => onTap([e.latlng.lat, e.latlng.lng]), moveend: () => { const c = map.getCenter(); onMove([c.lat, c.lng]); } });
  return null;
}

function Spark({ v }) {
  const a = v.filter(x => x != null);
  if (a.length < 2) return <div className="text-[10px] opacity-50">elevation unavailable</div>;
  const lo = Math.min(...a), hi = Math.max(...a, lo + 1);
  const P = v.map((x, i) => [i * (120 / (v.length - 1)), 26 - (((x ?? lo) - lo) / (hi - lo)) * 22]);
  return (
    <div>
      <svg width="120" height="30" className="overflow-visible">
        <polyline points={P.map(p => p.join(',')).join(' ')} fill="none" stroke="currentColor" opacity=".35" />
        {P.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="2.2" fill={v[i] == null ? '#888' : v[i] <= 6 ? '#FF2E4C' : v[i] <= 10 ? '#FFB020' : '#10F5A0'} />)}
      </svg>
      <div className="font-mono text-[10px] tabular-nums opacity-60">{lo.toFixed(0)}–{hi.toFixed(0)} m ASL</div>
    </div>
  );
}

export default function App() {
  const [dark, setDark] = useState(true);
  const [radar, setRadar] = useState(false), [frames, setFrames] = useState([]), [frameIdx, setFrameIdx] = useState(0), [playing, setPlaying] = useState(true);
  const [sim, setSim] = useState('live'), [filter, setFilter] = useState('all'), [mode, setMode] = useState('sedan');
  const [reports, setReports] = useState([]), [elev, setElev] = useState({}), [wx, setWx] = useState({ rate: 0, acc: 0, ok: true });
  const [me, setMe] = useState(null), [dest, setDest] = useState(null);
  const [routes, setRoutes] = useState([]), [best, setBest] = useState(0), [ri, setRi] = useState(0), [busy, setBusy] = useState(false);
  const [sel, setSel] = useState(null), [rep, setRep] = useState(false), [legend, setLegend] = useState(false);
  const [center, setCenter] = useState(MNL), [q, setQ] = useState(''), [hits, setHits] = useState([]), [err, setErr] = useState('');
  const mapRef = useRef(), prevZoom = useRef(null);
  const [tick, setTick] = useState(0);
  const [navOn, setNavOn] = useState(false), [navSim, setNavSim] = useState(false), [muted, setMuted] = useState(false);
  const [follow, setFollow] = useState(true), [headingUp, setHeadingUp] = useState(true), hdg = useRef(0);
  const ink = c => (dark ? c : DARK_INK[c] ?? c);
  useEffect(() => { const t = setInterval(() => setTick(x => x + 1), 6e4); return () => clearInterval(t); }, []);

  const simRate = SIMS[sim].rate;
  const rate = simRate ?? wx.rate, acc = simRate != null ? simRate * 1.5 : wx.acc;
  const level = classify(rate, acc), T = TIERS[level];

  useEffect(() => subscribe(setReports), []); 
  useEffect(() => { getReports().then(setReports); }, []);
  useEffect(() => { navigator.geolocation?.getCurrentPosition(p => setMe([p.coords.latitude, p.coords.longitude]), () => {}, { timeout: 8000 }); }, []);
  useEffect(() => { const go = () => fetchRain(MNL[0], MNL[1]).then(setWx); go(); const t = setInterval(go, 6e5); return () => clearInterval(t); }, []);
  useEffect(() => { if (!err) return; const t = setTimeout(() => setErr(''), 5000); return () => clearTimeout(t); }, [err]);

  // Fetch past radar frames and auto-frame regional view when radar turns on
  useEffect(() => {
    if (!radar) return;
    const z = mapRef.current?.getZoom() ?? 12;
    if (z > 9) { prevZoom.current = z; mapRef.current?.setZoom(9); }
    if (frames.length) { setFrameIdx(frames.length - 1); setPlaying(true); return; }

    getJSON('https://api.rainviewer.com/public/weather-maps.json')
      .then(d => {
        const list = (d?.radar?.past ?? []).map(f => ({
          time: f.time,
          url: `${d.host}${f.path}/256/{z}/{x}/{y}/2/1_1.png`,
        }));
        if (!list.length) throw new Error('No radar frames');
        setFrames(list);
        setFrameIdx(list.length - 1);
        setPlaying(true);
      })
      .catch(() => { setErr('Radar unavailable right now.'); setRadar(false); });
  }, [radar]);

  useEffect(() => { if (!radar && prevZoom.current) { mapRef.current?.setZoom(prevZoom.current); prevZoom.current = null; } }, [radar]);

  // Advance radar playback frames smoothly
  useEffect(() => {
    if (!radar || !playing || frames.length < 2) return;
    const t = setInterval(() => setFrameIdx(i => (i + 1) % frames.length), 700);
    return () => clearInterval(t);
  }, [radar, playing, frames.length]);

  useEffect(() => {
    const miss = reports.filter(p => p.elev == null && elev[p.id] === undefined);
    if (miss.length) elevations(miss.map(p => [p.lat, p.lng])).then(es => setElev(o => ({ ...o, ...Object.fromEntries(miss.map((p, i) => [p.id, es[i]])) })));
  }, [reports]);

  const pins = useMemo(() => reports.filter(p => p.type !== 'active_flood' || Date.now() - p.ts < TTL).map(p => ({
    ...p, elev: p.elev ?? elev[p.id],
    eff: p.type === 'historical_hotspot' ? (level > 0 && !(p.dryAt && Date.now() - p.dryAt < 108e5) ? capDepth(p.typical, level) : 'clear') : p.depth,
  })), [reports, elev, level, tick]);
  const effKey = pins.map(p => p.id + p.eff).join();
  const shown = pins.filter(p => filter === 'all' || (filter === 'pass' && status(p.eff, mode) !== 'blocked') || (filter === 'block' && status(p.eff, mode) === 'blocked') || (filter === 'active' && p.type === 'active_flood') || (filter === 'hot' && p.type === 'historical_hotspot'));
  const P = pins.find(p => p.id === sel);

  useEffect(() => {
    if (!dest) { setRoutes([]); return; }
    if (navOn) return; // route is frozen while navigating
    let live = true; setBusy(true);
    const t = setTimeout(() => planRoutes(me || MNL, dest, mode, pins)
      .then(r => { if (live) { setRoutes(r.routes); setBest(r.best); setRi(r.best); if (!r.routes.length) setErr('No route found.'); } })
      .catch(() => live && setErr('Routing timed out — try again.'))
      .finally(() => live && setBusy(false)), 600);
    return () => { live = false; clearTimeout(t); };
  }, [me, dest, mode, effKey, navOn]);

  const act = async f => { await f(sel); setReports(await getReports()); };
  async function submit(depth) {
    const dup = pins.find(p => p.type === 'active_flood' && p.depth === depth && hav(center, [p.lat, p.lng]) < 75);
    if (dup) { await confirmReport(dup.id); setReports(await getReports()); setRep(false); setSel(dup.id); return; }
    const [e] = await elevations([center]);
    const r = await addReport({ lat: center[0], lng: center[1], depth, elev: e, name: 'Reported street' });
    setReports(await getReports()); setRep(false); setSel(r.id);
  }
  async function search(e) {
    e.preventDefault();
    try { setHits(await getJSON(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=ph&bounded=1&viewbox=120.90,14.80,121.20,14.40&q=${encodeURIComponent(q)}`)); }
    catch { setErr('Search unavailable — tap the map to set a destination.'); }
  }

  const key = import.meta.env.VITE_CARTO_API_KEY;
  const tile = key
    ? { url: `https://{s}.basemaps.cartocdn.com/${dark ? 'dark_all' : 'rastertiles/voyager'}/{z}/{x}/{y}{r}.png?key=${key}`, att: '© OpenStreetMap contributors, © CARTO' }
    : { url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', att: '© OpenStreetMap contributors' };
  const R = routes[ri];
  const onReroute = async ll => {
    try { const r = await planRoutes(ll, dest, mode, pins); setRoutes(r.routes); setBest(r.best); setRi(r.best); }
    catch { setErr('Reroute failed — keep going or exit and retry.'); }
  };
  const ns = useNav({ active: navOn && !!R, route: R, mode, sim: navSim, muted, onReroute });
  const you = (navOn && ns.pos?.ll) || me;
  useEffect(() => { setFollow(true); if (navOn) mapRef.current?.setZoom(17); else mapRef.current?.setBearing?.(0); }, [navOn]);
  useEffect(() => {
    const m = mapRef.current;
    if (!navOn || !ns.pos || !m) return;
    if (follow) m.panTo(ns.pos.ll);
    if (m.setBearing) { // heading-up: smooth the heading, then rotate the map (if the sign looks inverted, use -hdg.current)
      if (headingUp && ns.pos.hd != null) hdg.current = (hdg.current + (((ns.pos.hd - hdg.current + 540) % 360) - 180) * 0.4 + 360) % 360;
      else if (!headingUp) hdg.current = 0;
      m.setBearing(hdg.current);
    }
  }, [ns.pos, follow, headingUp]);
  const curFrame = frames[frameIdx];
  const minsAgo = curFrame && frames.length ? Math.round((frames.at(-1).time - curFrame.time) / 60) : 0;

  return (
    <div className={`${dark ? 'dark' : ''} font-sans`}>
      <div className="relative h-[100dvh] w-full overflow-hidden">
        <MapContainer center={MNL} zoom={12} zoomControl={false} rotate bearing={0} touchRotate={false} shiftKeyRotate={false} rotateControl={false} className="absolute inset-0 z-0">
          <TileLayer key={tile.url} url={tile.url} attribution={tile.att} />
          {radar && frames.map((f, i) => (
            <TileLayer key={f.time} url={f.url} opacity={i === frameIdx ? 0.65 : 0} zIndex={5} maxNativeZoom={7} maxZoom={18} />
          ))}
          <MapBits mapRef={mapRef} onMove={setCenter} onDrag={() => navOn && setFollow(false)} onTap={pt => { if (!rep && !navOn) { setDest(pt); setSel(null); } }} />
          {routes.map((r, i) => i !== ri && <Polyline key={`${i}${r.blocked}${i === best}`} positions={r.pts} pathOptions={{ color: r.blocked ? '#FF2E4C' : '#8A94A6', weight: 4, opacity: 0.6 }} />)}
          {R && <Polyline key={`s${ri}${R.blocked}${ri === best}`} positions={R.pts} pathOptions={{ color: R.blocked ? '#FF2E4C' : ri === best ? '#10F5A0' : '#00E5FF', weight: 7, opacity: 0.95, className: ri === best && !R.blocked ? 'flow' : '' }} />}
          {you && (navOn ? <Marker position={you} icon={arrowIcon(headingUp && mapRef.current?.setBearing ? 0 : ns.pos?.hd ?? 0)} interactive={false} zIndexOffset={1000} /> : <CircleMarker center={you} radius={7} pathOptions={{ color: '#00E5FF', fillOpacity: 0.9 }} />)}
          {dest && <CircleMarker center={dest} radius={8} pathOptions={{ color: '#10F5A0', fillOpacity: 0.3 }} />}
          {shown.map(p => <Marker key={`${p.id}${p.eff}`} position={[p.lat, p.lng]} icon={mkIcon(p)} eventHandlers={{ click: () => setSel(p.id) }} />)}
        </MapContainer>
        {rep && <div className="pointer-events-none absolute inset-0 z-[900] grid place-items-center"><Crosshair className="h-9 w-9 text-cyan-400" /></div>}

        <div className={`${navOn ? 'hidden' : ''} pointer-events-none absolute inset-x-0 top-0 z-[1000] space-y-2 p-3 [&>*]:pointer-events-auto`}>
          <header className={`${GLASS} flex flex-wrap items-center gap-2 px-3 py-2`}>
            <DryftLogo /><span className="font-extrabold tracking-tight">Dryft</span>
            <div className="flex min-w-[150px] flex-1 items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded bg-black/10 dark:bg-white/10"><div className="h-full transition-all duration-700" style={{ width: `${Math.min(100, (rate / 40) * 100)}%`, background: T.color }} /></div>
              <span className="font-mono text-xs tabular-nums">{rate.toFixed(1)} mm/hr</span>
              <span className="rounded px-1.5 py-0.5 text-[10px] font-bold text-black" style={{ background: T.color }}>{!wx.ok && sim === 'live' ? 'OFFLINE' : T.name.toUpperCase()}</span>
            </div>
            <Btn on={radar} title="Radar Playback" onClick={() => setRadar(!radar)}><CloudRain className="h-4 w-4" /></Btn>
            <Btn title="Theme" onClick={() => setDark(!dark)}>{dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</Btn>
            <Btn title="Legend" onClick={() => setLegend(true)}><Info className="h-4 w-4" /></Btn>
            <select value={sim} onChange={e => setSim(e.target.value)} title="Dev Rain Simulator" className={`h-11 rounded-lg border bg-transparent px-1 text-xs ${B}`}>
              {Object.entries(SIMS).map(([k, s]) => <option key={k} value={k} className="text-black">{s.label}</option>)}
            </select>
          </header>

          {radar && curFrame && (
            <div className={`${GLASS} flex items-center gap-2.5 px-3 py-1.5`}>
              <Btn on={playing} title={playing ? 'Pause Radar' : 'Play Radar'} onClick={() => setPlaying(!playing)}>
                {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              </Btn>
              <input
                type="range"
                min={0}
                max={frames.length - 1}
                value={frameIdx}
                onChange={e => { setPlaying(false); setFrameIdx(+e.target.value); }}
                className="h-1.5 flex-1 cursor-pointer accent-[#00E5FF]"
              />
              <span className="whitespace-nowrap font-mono text-[11px] tabular-nums">
                {fmtTime(curFrame.time)}{' '}
                <span className={`font-bold ${minsAgo === 0 ? (dark ? 'text-[#10F5A0]' : 'text-[#0B8F5C]') : 'opacity-60'}`}>
                  {minsAgo === 0 ? 'LATEST' : `-${minsAgo}m`}
                </span>
              </span>
              <button onClick={() => setRadar(false)} title="Close Radar" className="opacity-60 hover:opacity-100">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {level > 0 && <div className={`rounded-xl px-3 py-2 text-xs ${level === 3 ? 'pulse-red' : ''}`} style={{ background: T.color, color: level === 3 ? '#fff' : '#000' }}><b>{T.name} Warning</b> — {T.msg} <span className="opacity-75">(Model estimate, not an official PAGASA warning.)</span></div>}
          {err && <div className="rounded-xl bg-[#FF2E4C] px-3 py-2 text-xs font-semibold text-white">{err}</div>}
          <div className="flex gap-1 overflow-x-auto pb-1">
            {FILTERS.map(([k, l]) => <button key={k} onClick={() => setFilter(k)} className={`${GLASS} !rounded-full whitespace-nowrap px-3 py-1 text-[11px] font-semibold ${filter === k ? '!border-cyan-400 text-cyan-400' : ''}`}>{l}</button>)}
          </div>
          <form onSubmit={search} className={`${GLASS} flex items-center gap-2 px-3 py-1.5`}>
            <Search className="h-4 w-4 opacity-60" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Where to? (Metro Manila) — or tap the map" className="flex-1 bg-transparent text-sm outline-none" />
          </form>
          {hits.length > 0 && <div className={`${GLASS} divide-y divide-black/10 dark:divide-white/10`}>{hits.map(h => <button key={h.place_id} className="block w-full px-3 py-2 text-left text-xs" onClick={() => { setDest([+h.lat, +h.lon]); mapRef.current?.flyTo([+h.lat, +h.lon], 14); setHits([]); }}>{h.display_name}</button>)}</div>}
        </div>

        <div className={`${navOn ? 'hidden' : ''} pointer-events-none absolute inset-x-0 bottom-0 z-[1000] space-y-2 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] [&>*]:pointer-events-auto`}>
          <div className="flex items-center justify-between">
            <Btn title="My location" onClick={() => me && mapRef.current?.flyTo(me, 15)}><Crosshair className="h-4 w-4" /></Btn>
            <button onClick={() => { setRep(true); setSel(null); }} className="flex items-center gap-1 rounded-full bg-[#10F5A0] px-4 py-2 text-sm font-bold text-black shadow-2xl"><Plus className="h-4 w-4" />Report Flood / Dry Street</button>
          </div>

          {rep && <div className={`${GLASS} p-3`}>
            <div className="flex justify-between text-sm font-bold">Pan to the crosshair, then tap depth<button onClick={() => setRep(false)}><X className="h-4 w-4" /></button></div>
            <div className="mt-2 grid grid-cols-5 gap-1">{SEV.map(d => <button key={d} onClick={() => submit(d)} className="rounded-lg border py-2 text-center font-mono text-xs font-bold" style={{ borderColor: DEPTHS[d].color, color: ink(DEPTHS[d].color) }}>{DEPTHS[d].short}<div className="font-sans text-[9px] font-semibold">{DEPTHS[d].word}</div></button>)}</div>
          </div>}

          {P && <div className={`${GLASS} p-3 text-sm`}>
            <div className="flex items-start justify-between">
              <div>
                <div className="font-bold">{P.name}</div>
                <div className="text-xs opacity-70">{DEPTHS[P.eff].label} · <span className="font-mono tabular-nums">{P.elev != null ? `${P.elev.toFixed(1)} m ASL` : '— m ASL'}</span>{P.elev != null && P.elev <= 6 && ' · low-lying catch basin'}</div>
                <div className="text-[11px] opacity-60">{ago(P.ts)}{P.confirms ? ` · ${P.confirms} confirms` : ''}</div>
              </div>
              <button onClick={() => setSel(null)}><X className="h-4 w-4" /></button>
            </div>
            <div className="mt-2 grid grid-cols-4 gap-1">{Object.keys(MODES).map(m => { const c = ink(ST[status(P.eff, m)].color); return <div key={m} className="rounded-lg border p-1.5 text-center text-[10px]" style={{ borderColor: c, color: c }}><div className="font-bold">{MODES[m].label}</div>{statusLabel(P.eff, m)}</div>; })}</div>
            <div className="mt-2 grid grid-cols-2 gap-2 text-xs font-bold">
              <button onClick={() => act(confirmReport)} className={`rounded-lg border py-2 ${B}`}>Confirm Still Flooded 👍</button>
              <button onClick={() => act(markDry)} className={`rounded-lg border py-2 ${B}`}>Mark as Subsided / Dry ✅</button>
            </div>
          </div>}

          {(dest || busy) && <div className={`${GLASS} p-3 text-sm`}>
            <div className="flex justify-between"><b>Rain-safe detours · {MODES[mode].label}</b><button onClick={() => setDest(null)}><X className="h-4 w-4" /></button></div>
            {busy && <div className="text-xs opacity-70">Scanning routes…</div>}
            <div className="mt-2 flex gap-2 overflow-x-auto">{routes.map((r, i) => (
              <button key={i} onClick={() => setRi(i)} className={`min-w-[150px] rounded-xl border p-2 text-left ${i === ri ? 'border-[#10F5A0]' : B}`}>
                <div className="flex justify-between text-xs"><b style={{ color: ink(r.blocked ? '#FF2E4C' : i === best ? '#10F5A0' : undefined) }}>{r.blocked ? `Blocked for ${MODES[mode].label}` : i === best ? 'Safest' : r.detour ? 'Detour' : `Route ${i + 1}`}</b><span className="font-mono tabular-nums">{r.score}/100</span></div>
                <div className="font-mono text-[11px] tabular-nums opacity-70">{(r.dist / 1000).toFixed(1)} km · {Math.round(r.dur / 60)} min · {r.hits.length} pins</div>
                <Spark v={r.elev} />
              </button>))}</div>
            {R && <div className="mt-2 flex gap-2">
              <button onClick={() => { setNavSim(false); setNavOn(true); }} className={`flex flex-1 items-center justify-center gap-2 rounded-xl py-2 font-bold ${R.blocked ? 'bg-[#FF2E4C] text-white' : 'bg-[#10F5A0] text-black'}`}><Navigation className="h-4 w-4" />{R.blocked ? `Start anyway — blocked for ${MODES[mode].label}` : 'Start Navigation'}</button>
              <button onClick={() => { setNavSim(true); setNavOn(true); }} title="Drive the route without GPS" className={`rounded-xl border px-3 text-xs font-semibold ${B}`}>Simulate</button>
            </div>}
          </div>}

          <div className={`${GLASS} grid grid-cols-4 gap-1 p-1.5`}>{Object.entries(MODES).map(([k, m]) => { const I = MODE_ICON[k]; return (
            <button key={k} onClick={() => setMode(k)} className={`flex flex-col items-center rounded-xl border py-1.5 text-[10px] font-semibold ${mode === k ? (dark ? 'border-[#10F5A0] text-[#10F5A0]' : 'border-[#0B8F5C] text-[#0B8F5C]') : 'border-transparent'}`}><I className="h-5 w-5" />{m.label}<span className="font-mono tabular-nums opacity-70">{m.limit}</span></button>); })}</div>
        </div>

        {navOn && <NavHUD glass={GLASS} ns={ns} sim={navSim} muted={muted} tier={level > 0 ? T : null} alert={err} onMute={() => { window.speechSynthesis?.cancel(); setMuted(m => !m); }} follow={follow} onRecenter={() => { setFollow(true); mapRef.current?.setZoom(17); }} headingUp={headingUp} onToggleHeading={() => setHeadingUp(h => !h)} onExit={() => setNavOn(false)} />}

        {legend && <div className="absolute inset-0 z-[1100] grid place-items-center bg-black/60 p-4" onClick={() => setLegend(false)}>
          <div className={`${GLASS} max-h-[85dvh] w-full max-w-md space-y-3 overflow-y-auto p-4 text-xs`} onClick={e => e.stopPropagation()}>
            <div className="flex justify-between text-sm font-bold">PAGASA & Passability<button onClick={() => setLegend(false)}><X className="h-4 w-4" /></button></div>
            {TIERS.map(t => <div key={t.name} className="flex gap-2"><span className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ background: t.color }} /><span><b>{t.name}</b> — {t.msg}</span></div>)}
            <table className="w-full text-center"><thead><tr><th />{Object.values(MODES).map(m => <th key={m.label} className="p-1">{m.label}</th>)}</tr></thead><tbody>{SEV.map(d => <tr key={d}><td className="p-1 text-left font-bold" style={{ color: ink(DEPTHS[d].color) }}>{DEPTHS[d].word}</td>{Object.keys(MODES).map(m => <td key={m} style={{ color: ink(ST[status(d, m)].color) }}>{statusLabel(d, m)}</td>)}</tr>)}</tbody></table>
            <p className="opacity-70">Warning tiers are estimated from Open-Meteo model data, not official PAGASA warnings. Depths are crowd-reported or illustrative, and active reports fade after 3 h. “Passable” does not mean safe — check official PAGASA/MMDA advisories and local conditions.</p>
          </div>
        </div>}
      </div>
    </div>
  );
}