import type { CarportFace, CarportSettings, GarageConfig } from '@/types';

export type CarportSide = 'left' | 'right';
export function getCarportSides(config: GarageConfig): CarportSide[] {
  if (!config.hasCarport) return [];
  return config.carportSide === 'both' ? ['left', 'right'] : [config.carportSide === 'left' ? 'left' : 'right'];
}
export function getCarportSettings(config: GarageConfig, side: CarportSide) {
  const settings = side === 'left' ? config.carportLeft : config.carportRight;
  return {
    width: settings?.width || config.carportWidth || 300,
    postColor: settings?.postColor || config.carportBaseColor || '#333333',
    walls: settings?.walls ?? config.carportWalls ?? { front: false, back: false, side: false },
    slatColors: settings?.slatColors || {},
  };
}

/* Lamele wiaty: 12 cm lamela + 4 cm prześwit, od 5 cm nad ziemią (jak w modelu 3D). */
export const CARPORT_SLAT_HEIGHT_CM = 12;
export const CARPORT_SLAT_GAP_CM = 4;
export function getCarportSlatCount(config: Pick<GarageConfig, 'height'>) {
  return Math.max(0, Math.floor(((config.height || 210) - 5) / (CARPORT_SLAT_HEIGHT_CM + CARPORT_SLAT_GAP_CM)));
}
/** Domyślnie lamele mają kolor ścian, a dwie środkowe – kolor wstawki. */
export function isCarportInsertSlat(index: number, count: number) {
  return index === Math.floor(count / 2) || index === Math.floor(count / 2) - 1;
}
export function getCarportSlatDefaultColor(config: GarageConfig, index: number) {
  return isCarportInsertSlat(index, getCarportSlatCount(config)) ? (config.carportInsertColor || config.gateColor) : config.wallColor;
}
export function getCarportSlatColor(config: GarageConfig, side: CarportSide, face: CarportFace, index: number) {
  return getCarportSettings(config, side).slatColors[face]?.[index] || getCarportSlatDefaultColor(config, index);
}
export function setCarportSlatColors(config: GarageConfig, side: CarportSide, face: CarportFace, indexes: number[], colorId: string | null): GarageConfig {
  const settings = getCarportSettings(config, side);
  const list = [...(settings.slatColors[face] || [])];
  indexes.forEach(index => { if (colorId) list[index] = colorId; else delete list[index]; });
  const clean = list.some(Boolean) ? Array.from(list, value => value || '') : undefined;
  const slatColors = { ...settings.slatColors };
  if (clean) slatColors[face] = clean; else delete slatColors[face];
  return withCarportSettings(config, side, { slatColors });
}
/** Wszystkie kolory użyte na lamelach (do cennika i PDF). */
export function getCarportSlatColorIds(config: GarageConfig) {
  return getCarportSides(config).flatMap(side => (['front', 'back', 'side'] as const)
    .filter(face => getCarportSettings(config, side).walls[face])
    .flatMap(face => (getCarportSettings(config, side).slatColors[face] || []).filter(Boolean)));
}
/** Kolor bramy: własny lub wspólny. */
export function getGateColor(config: Pick<GarageConfig, 'gateColor'>, element: { color?: string }) {
  return element.color || config.gateColor;
}
export function withCarportSettings(config: GarageConfig, side: CarportSide, settings: CarportSettings): GarageConfig {
  const key = side === 'left' ? 'carportLeft' : 'carportRight';
  return { ...config, [key]: { ...getCarportSettings(config, side), ...settings } };
}
export function getCarportLayout(config: GarageConfig) {
  const sides = getCarportSides(config);
  const left = sides.includes('left') ? getCarportSettings(config, 'left').width : 0;
  const right = sides.includes('right') ? getCarportSettings(config, 'right').width : 0;
  return { left, right, extraWidth: left + right, totalWidth: config.width + left + right, centerX: (right - left) / 2 };
}
export function isAnchoringAddon(addon: { id: string; label?: string }) {
  return /kotwicz|anchor/i.test(`${addon.id} ${addon.label || ''}`);
}
export function getAnchoringPrice(config: Pick<GarageConfig, 'width' | 'length'>) {
  const area = config.width * config.length / 10000;
  return area <= 36 ? 250 : area <= 50 ? 350 : 450;
}
export function normalizeDimension(text: string, min: number, max: number, step = 1) {
  if (!text.trim()) return null;
  const value = Number(text.replace(',', '.'));
  if (!Number.isFinite(value)) return null;
  return Math.min(max, Math.max(min, min + Math.round((value - min) / step) * step));
}
