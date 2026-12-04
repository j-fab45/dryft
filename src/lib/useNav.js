import { useEffect, useMemo, useRef, useState } from 'react';
import { hav, bearing } from './geo';
import { status } from './passability';

// OSRM maneuver -> plain-language instruction
export const say = s => {
  const on = s.name ? ` onto ${s.name}` : '';
  if (s.type === 'depart') return `Head out${s.name ? ' on ' + s.name : ''}`;
  if (s.type === 'arrive') return 'Arrive at your destination';
  if (/roundabout|rotary/.test(s.type)) return `Take the roundabout${on}`;
  if (!s.mod || s.mod === 'straight' || s.type === 'continue' || s.type === 'new name') return `Continue${s.name ? ' on ' + s.name : ''}`;
  return `${s.type === 'fork' ? 'Keep' : 'Turn'} ${s.mod}${on}`;
};
const nearest = (pts, p) => { let bi = 0, bd = Infinity; pts.forEach((q, i) => { const d = hav(q, p); if (d < bd) { bd = d; bi = i; } }); return [bi, bd]; };

// In-app turn-by-turn: follows GPS (or a simulated drive) along `route`, speaks prompts, warns about floods, reroutes when off course.
export function useNav({ active, route, mode, sim, muted, onReroute }) {
  const [pos, setPos] = useState(null), [err, setErr] = useState('');
  const said = useRef(new Set()), lastRe = useRef(0), prev = useRef(null);

  const model = useMemo(() => {
    if (!route) return null;
    const { pts } = route, cum = [0];
    for (let i = 1; i < pts.length; i++) cum[i] = cum[i - 1] + hav(pts[i - 1], pts[i]);
    return {
      pts, cum, dur: route.dur,
      steps: route.steps.map(s => ({ ...s, at: nearest(pts, s.loc)[0] })),
      hazards: route.hits.filter(p => status(p.eff, mode) !== 'ok').map(p => ({ p, at: nearest(pts, [p.lat, p.lng])[0] })),
    };
  }, [route, mode]);

  useEffect(() => { said.current = new Set(); prev.current = null; setPos(null); setErr(''); }, [active]);

  useEffect(() => { // real GPS
    if (!active || sim) return;
    if (!navigator.geolocation) { setErr('Location is not available on this device.'); return; }
    const id = navigator.geolocation.watchPosition(
      p => {
        setErr('');
        const ll = [p.coords.latitude, p.coords.longitude], moved = !prev.current || hav(prev.current, ll) > 8;
        let hd = Number.isFinite(p.coords.heading) ? p.coords.heading : null; // null when standing still
        if (hd == null && prev.current && moved) hd = bearing(prev.current, ll);
        if (moved) prev.current = ll;
        setPos({ ll, acc: p.coords.accuracy, hd });
      },
      e => setErr(e.code === 1 ? 'Location permission denied.' : 'Waiting for GPS…'),
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 });
    return () => navigator.geolocation.clearWatch(id);
  }, [active, sim]);

  useEffect(() => { // simulated drive along the route
    if (!active || !sim || !model) return;
    let i = 0;
    const t = setInterval(() => { i = Math.min(i + 2, model.pts.length - 1); setPos({ ll: model.pts[i], acc: 5, hd: bearing(model.pts[i], model.pts[Math.min(i + 6, model.pts.length - 1)]) }); }, 500);
    return () => clearInterval(t);
  }, [active, sim, model]);

  const info = useMemo(() => {
    if (!model || !pos) return null;
    const [i, d] = nearest(model.pts, pos.ll), total = model.cum.at(-1) || 1, left = total - model.cum[i];
    const k = model.steps.findIndex(s => s.at > i && s.type !== 'depart');
    const step = model.steps[k < 0 ? model.steps.length - 1 : k];
    const hz = model.hazards.filter(h => h.at > i).sort((a, b) => a.at - b.at)[0];
    return {
      off: d > Math.max(60, pos.acc || 0), left, eta: (model.dur * left) / total, step,
      toStep: Math.max(0, model.cum[step.at] - model.cum[i]),
      hazard: hz && { p: hz.p, dist: model.cum[hz.at] - model.cum[i] }, arrived: left < 30,
    };
  }, [model, pos]);

  useEffect(() => { // off route -> reroute from where you are (at most every 15 s)
    if (info?.off && !sim && Date.now() - lastRe.current > 15000) { lastRe.current = Date.now(); onReroute(pos.ll); }
  }, [info?.off, pos]);

  useEffect(() => { // voice prompts (browser speech synthesis)
    if (!active || muted || !info || !window.speechSynthesis) return;
    const speak = (k, t) => { if (!said.current.has(k)) { said.current.add(k); window.speechSynthesis.speak(new SpeechSynthesisUtterance(t)); } };
    if (info.arrived) return speak('arr', 'You have arrived');
    if (info.toStep < 200) speak('s' + info.step.at, `In ${Math.max(10, Math.round(info.toStep / 10) * 10)} meters, ${say(info.step).toLowerCase()}`);
    if (info.hazard && info.hazard.dist < 500) speak('h' + info.hazard.p.id, `Flooded road ahead in ${Math.max(50, Math.round(info.hazard.dist / 50) * 50)} meters`);
  }, [info, muted, active]);

  useEffect(() => { // keep the screen on while navigating
    if (!active) return;
    let lock; navigator.wakeLock?.request('screen').then(l => (lock = l)).catch(() => {});
    return () => { lock?.release?.(); window.speechSynthesis?.cancel(); };
  }, [active]);

  return { pos, info, err };
}
