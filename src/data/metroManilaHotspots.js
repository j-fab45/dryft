// Real Metro Manila choke points. Coordinates are approximate; `typical` is the illustrative depth
// shown once PAGASA reaches Yellow or higher.
const RAW = [
  ['h-espana-maceda', 'España Blvd–Maceda', 14.6100, 120.9930, 'waist'],
  ['h-taft-un-pedrogil', 'Taft Ave–UN/Pedro Gil', 14.5826, 120.9847, 'knee'],
  ['h-edsa-aguinaldo', 'EDSA–Camp Aguinaldo', 14.6070, 121.0560, 'knee'],
  ['h-c5-bagong-ilog', 'C5–Bagong Ilog', 14.5663, 121.0759, 'knee'],
  ['h-araneta-maria-clara', 'Araneta Ave–Maria Clara', 14.6245, 121.0030, 'knee'],
  ['h-maysilo-circle', 'Maysilo Circle, Mandaluyong', 14.5838, 121.0233, 'waist'],
  ['h-chino-roces-tamo', 'Chino Roces–Pasong Tamo, Makati', 14.5540, 121.0150, 'gutter'],
  ['h-katipunan-ateneo', 'Katipunan–Ateneo Gate 3', 14.6403, 121.0777, 'knee'],
  ['h-commonwealth-tandang-sora', 'Commonwealth–Tandang Sora', 14.6767, 121.0557, 'gutter'],
  ['h-r-papa-rizal', 'R. Papa Rizal Ave', 14.6110, 120.9810, 'waist'],
  ['h-marcos-santolan', 'Marcos Highway–Santolan', 14.6213, 121.0868, 'knee'],
  ['h-sucat-evacom', 'Sucat–Evacom', 14.4600, 121.0450, 'knee'],
];
export const HOTSPOTS = RAW.map(([id, name, lat, lng, typical]) => ({
  id, name, lat, lng, typical, type: 'historical_hotspot', confirms: 0, ts: null,
}));
