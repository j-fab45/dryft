export const hav = (a, b) => {
  const r = Math.PI / 180, dLa = (b[0] - a[0]) * r, dLo = (b[1] - a[1]) * r;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLo / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(x));
};
export const sample = (pts, n = 20) => Array.from({ length: n }, (_, i) => pts[Math.round((i * (pts.length - 1)) / (n - 1))]);
export async function getJSON(url, ms = 9000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error(r.status); return await r.json(); }
  finally { clearTimeout(t); }
}
// Elevations rarely change, so cache them by ~10 m grid cell in localStorage.
const EC = (() => { try { return JSON.parse(localStorage.getItem('dryft_elev')) || {}; } catch { return {}; } })();
const ek = p => `${p[0].toFixed(4)},${p[1].toFixed(4)}`;
// pts: [[lat,lng],...] -> metres ASL (null where unavailable)
export async function elevations(pts) {
  const need = pts.filter(p => EC[ek(p)] === undefined);
  if (need.length) {
    try {
      const d = await getJSON(`https://api.open-meteo.com/v1/elevation?latitude=${need.map(p => p[0].toFixed(5)).join(',')}&longitude=${need.map(p => p[1].toFixed(5)).join(',')}`);
      need.forEach((p, i) => { if (d.elevation[i] != null) EC[ek(p)] = d.elevation[i]; });
      try { localStorage.setItem('dryft_elev', JSON.stringify(EC)); } catch {}
    } catch {}
  }
  return pts.map(p => EC[ek(p)] ?? null);
}
// initial compass bearing a -> b, degrees 0-360
export const bearing = (a, b) => {
  const r = Math.PI / 180, dl = (b[1] - a[1]) * r;
  const y = Math.sin(dl) * Math.cos(b[0] * r), x = Math.cos(a[0] * r) * Math.sin(b[0] * r) - Math.sin(a[0] * r) * Math.cos(b[0] * r) * Math.cos(dl);
  return (Math.atan2(y, x) / r + 360) % 360;
};
