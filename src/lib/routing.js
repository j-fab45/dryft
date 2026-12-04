import { MODES, status } from './passability';
import { hav, sample, getJSON, elevations } from './geo';
const PEN = { ok: 0, caution: 12, blocked: 40 };

async function fetchRoutes(prof, coords, alt) {
  const q = coords.map(c => `${c[1]},${c[0]}`).join(';');
  const url = p => `https://router.project-osrm.org/route/v1/${p}/${q}?alternatives=${alt}&overview=full&geometries=geojson&steps=true`;
  const d = await getJSON(url(prof), 12000).catch(() => getJSON(url('driving'), 12000)); // demo server may ignore foot
  return d.routes || [];
}

async function evaluate(r, mode, live, detour = false) {
  const pts = r.geometry.coordinates.map(([x, y]) => [y, x]);
  const s = sample(pts, 20), elev = await elevations(s);
  const hits = live.filter(p => pts.some(q => hav(q, [p.lat, p.lng]) < 120));
  const blocked = hits.some(p => status(p.eff, mode) === 'blocked');
  const low = elev.filter(e => e != null && e <= 6).length;
  const score = Math.max(0, Math.round(100 - hits.reduce((a, p) => a + PEN[status(p.eff, mode)], 0) - low * 1.5));
  const steps = r.legs.flatMap(l => l.steps).map(s => ({ type: s.maneuver.type, mod: s.maneuver.modifier, name: s.name, loc: [s.maneuver.location[1], s.maneuver.location[0]] }));
  return { pts, s, elev, hits, blocked, score, detour, steps, dist: r.distance, dur: r.duration };
}

// A point `m` metres to one side (s = +1 / -1) of a pin, perpendicular to the trip direction.
const sidestep = (p, a, b, m, s) => {
  const k = Math.cos((p.lat * Math.PI) / 180), dy = b[0] - a[0], dx = (b[1] - a[1]) * k, n = Math.hypot(dx, dy) || 1;
  return [p.lat - s * (dx / n) * (m / 111320), p.lng + s * (dy / n) * (m / (111320 * k))];
};

export async function planRoutes(from, to, mode, pins) {
  const prof = MODES[mode].osrm, live = pins.filter(p => p.eff !== 'clear');
  let routes = await Promise.all((await fetchRoutes(prof, [from, to], 3)).map(r => evaluate(r, mode, live)));
  // Every alternative hits an impassable pin: try via-points to either side of it and re-route.
  if (routes.length && routes.every(r => r.blocked)) {
    const bad = [...new Map(routes.flatMap(r => r.hits).filter(p => status(p.eff, mode) === 'blocked').map(p => [p.id, p])).values()].slice(0, 3);
    const extra = await Promise.all([1, -1].map(async s => {
      try {
        const via = bad.map(p => sidestep(p, from, to, 600, s)).sort((u, v) => hav(from, u) - hav(from, v));
        const [r] = await fetchRoutes(prof, [from, ...via, to], 'false');
        return r && evaluate(r, mode, live, true);
      } catch { return null; }
    }));
    routes = [...routes, ...extra.filter(Boolean)];
  }
  const rank = r => r.score - (r.blocked ? 100 : 0) - r.dur / 3600;
  const best = routes.reduce((b, r, i) => (rank(r) > rank(routes[b]) ? i : b), 0);
  return { routes, best };
}

// Up to 5 waypoints along the chosen route help Google follow it instead of re-routing through floods.
export const gmapsUrl = (a, b, mode, r) =>
  `https://www.google.com/maps/dir/?api=1&origin=${a}&destination=${b}&travelmode=${mode === 'ped' ? 'walking' : mode === 'moto' ? 'two-wheeler' : 'driving'}` +
  (r ? `&waypoints=${encodeURIComponent([3, 6, 9, 12, 15].map(i => r.s[i]).join('|'))}` : '');
