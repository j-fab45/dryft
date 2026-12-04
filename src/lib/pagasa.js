import { getJSON } from './geo';
export const TIERS = [
  { name: 'Normal', color: '#10F5A0', msg: 'Light to moderate rain; normal road conditions.' },
  { name: 'Yellow', color: '#FFB020', msg: 'Flooding POSSIBLE in low-lying areas and near esteros. Monitor conditions.' },
  { name: 'Orange', color: '#FF6B00', msg: 'Flooding THREATENING. Expect impassable gutter-to-knee floods for pedestrians, motorcycles, and sedans.' },
  { name: 'Red', color: '#FF2E4C', msg: 'SEVERE flooding expected. Avoid low-lying corridors; high risk of waist-to-chest floods.' },
];
export const SIMS = {
  live: { label: 'Live Weather' },
  yellow: { label: 'Yellow (10 mm/hr)', rate: 10 },
  orange: { label: 'Orange (22 mm/hr)', rate: 22 },
  red: { label: 'Red (38 mm/hr)', rate: 38 },
};
// mm/hr thresholds 7.5 / 15 / 30; rolling 3-hour thresholds 15 / 30 / 65
export const classify = (rate, acc) =>
  Math.max(rate > 30 ? 3 : rate >= 15 ? 2 : rate >= 7.5 ? 1 : 0, acc > 65 ? 3 : acc >= 30 ? 2 : acc >= 15 ? 1 : 0);

export async function fetchRain(lat, lng) {
  try {
    const d = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=precipitation,rain,showers,weather_code&hourly=precipitation,precipitation_probability&forecast_days=1&timezone=Asia%2FManila`, 8000);
    const i = Math.max(0, d.hourly.time.indexOf(d.current.time.slice(0, 13) + ':00'));
    const acc = d.hourly.precipitation.slice(Math.max(0, i - 2), i + 1).reduce((a, b) => a + (b || 0), 0);
    return { rate: d.current.precipitation || 0, acc, ok: true };
  } catch { return { rate: 0, acc: 0, ok: false }; }
}
