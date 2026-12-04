export const MODES = {
  ped: { label: 'Pedestrian', limit: '<8"', osrm: 'foot' },
  moto: { label: 'Motorcycle', limit: '<12"', osrm: 'driving' },
  sedan: { label: 'Sedan', limit: '<15"', osrm: 'driving' },
  suv: { label: 'SUV', limit: '<24"', osrm: 'driving' },
};
export const DEPTHS = {
  clear: { word: 'Clear', short: 'DRY', label: 'Dry', color: '#10F5A0' },
  gutter: { word: 'Gutter', short: '8"', label: 'Gutter-deep ~8 in / 20 cm', color: '#FFB020' },
  knee: { word: 'Knee', short: '19"', label: 'Knee-deep ~19 in / 48 cm', color: '#FF6B00' },
  waist: { word: 'Waist', short: '37"', label: 'Waist-deep ~37 in / 94 cm', color: '#FF2E4C' },
  chest: { word: 'Chest', short: '45"+', label: 'Chest-deep 45+ in / 114+ cm', color: '#FF2E4C' },
};
const [O, C, X] = ['ok', 'caution', 'blocked'];
// order: pedestrian, motorcycle, sedan, SUV
const M = { clear: [O, O, O, O], gutter: [C, C, O, O], knee: [X, X, X, C], waist: [X, X, X, X], chest: [X, X, X, X] };
const IDX = { ped: 0, moto: 1, sedan: 2, suv: 3 };
export const ST = { ok: { label: 'Passable', color: '#10F5A0' }, caution: { label: 'Caution', color: '#FFB020' }, blocked: { label: 'Impassable', color: '#FF2E4C' } };
export const status = (depth, mode) => M[depth][IDX[mode]];
export const statusLabel = (depth, mode) => (depth === 'chest' ? 'Danger' : ST[status(depth, mode)].label);
