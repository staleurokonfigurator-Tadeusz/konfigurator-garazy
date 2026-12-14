import { normalizeSharedRoof } from './garageAssembly';
import type { GarageConfig, GarageElement } from '@/types';
import { checkCollision, checkWallBounds, findValidPosition, getElementRect } from './collision';

const WALL_MARGIN = 5;
const MIN_OPENING_WIDTH: Record<GarageElement['type'], number> = { gate: 150, door: 60, window: 30, 'pvc-window': 30, skylight: 30 };
const wallLength = (config: Pick<GarageConfig, 'width' | 'length'>, wall: GarageElement['wall']) => wall === 'front' || wall === 'back' ? config.width : config.length;

export interface PricedAddon { id: string; label?: string; type?: string; price?: number }

export function requiresSectionalGate(addon: Pick<PricedAddon, 'id' | 'label'>): boolean {
  const text = `${addon.id} ${addon.label || ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return /segment/.test(text) && /(naped|automat|motor)/.test(text);
}

export function isAddonAvailable(config: Pick<GarageConfig, 'elements'>, addon: PricedAddon): boolean {
  return !requiresSectionalGate(addon) || config.elements.some(el => el.type === 'gate' && el.gateType === 'sectional');
}

export function cleanUnavailableOptions(config: GarageConfig, addons: PricedAddon[]): GarageConfig {
  config = normalizeSharedRoof(config);
  const extraOptions = config.extraOptions?.filter(id => {
    const addon = addons.find(item => item.id === id);
    return !addon || isAddonAvailable(config, addon);
  });
  const normalized = extraOptions?.length === config.extraOptions?.length ? config : { ...config, extraOptions };
  const obsolete = normalized as GarageConfig & { roofRiseCm?: unknown };
  if ((normalized.buildingMaterial === 'pir' && !normalized.gutters) || 'roofRiseCm' in obsolete) {
    const cleaned = { ...normalized, gutters: normalized.buildingMaterial === 'pir' || normalized.gutters };
    delete (cleaned as GarageConfig & { roofRiseCm?: unknown }).roofRiseCm;
    return normalizeSharedRoof(cleaned);
  }
  return normalized;
}

// Move a resized gate to a valid position. If a centred neighbour prevents a
// larger gate fitting, repack the gates together while leaving other openings fixed.
export function updateGarageElement(config: GarageConfig, id: string, updates: Partial<GarageElement>): GarageConfig | null {
  const original = config.elements.find(el => el.id === id);
  if (!original) return null;
  const updated = { ...original, ...updates };
  if (updates.height !== undefined && updates.y === undefined && ['window', 'pvc-window', 'skylight'].includes(updated.type)) {
    updated.y = Math.max(0, Math.min(config.height - updated.height - 5, original.y + (original.height - updated.height) / 2));
  }
  const wallWidth = updated.wall === 'front' || updated.wall === 'back' ? config.width : config.length;
  const positionChanged = updates.x !== undefined || updates.y !== undefined;
  const geometryChanged = positionChanged || updates.width !== undefined || updates.height !== undefined || updates.wall !== undefined;
  if (!geometryChanged) return { ...config, elements: config.elements.map(el => el.id === id ? updated : el) };
  const pos = findValidPosition(updated, config.elements, wallWidth, config.height);
  if (pos) {
    if (positionChanged && (pos.x !== updated.x || pos.y !== updated.y)) return null;
    return { ...config, elements: config.elements.map(el => el.id === id ? { ...updated, ...pos } : el) };
  }
  if (positionChanged || updated.type !== 'gate') return null;
  const wallGates = config.elements.filter(el => el.type === 'gate' && el.wall === updated.wall)
    .map(el => el.id === id ? updated : el).sort((a, b) => a.x - b.x);
  const fixed = config.elements.filter(el => el.wall === updated.wall && el.type !== 'gate');
  const gap = 5;
  const totalWidth = wallGates.reduce((sum, gate) => sum + gate.width, 0) + gap * (wallGates.length - 1);
  const minCenter = -wallWidth / 2 + 5 + totalWidth / 2;
  const maxCenter = wallWidth / 2 - 5 - totalWidth / 2;
  if (minCenter > maxCenter) return null;
  const preferred = Math.min(maxCenter, Math.max(minCenter, wallGates.reduce((sum, gate) => sum + gate.x, 0) / wallGates.length));
  const centers = [preferred, minCenter, maxCenter];
  for (let center = minCenter; center <= maxCenter; center += 10) centers.push(center);
  centers.sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred));
  for (const center of centers) {
    let edge = center - totalWidth / 2;
    const placed = wallGates.map(gate => {
      const next = { ...gate, x: edge + gate.width / 2 };
      edge += gate.width + gap;
      return next;
    });
    if (placed.every(gate => checkWallBounds(getElementRect(gate), wallWidth, config.height)
      && !fixed.some(el => checkCollision(getElementRect(gate), getElementRect(el))))) {
      return { ...config, elements: config.elements.map(el => placed.find(gate => gate.id === el.id) || el) };
    }
  }
  return null;
}


export function isReinforcedFrameAddon(addon: Pick<PricedAddon, 'id' | 'label'>): boolean {
  const text = (addon.id + ' ' + (addon.label || '')).toLowerCase();
  return /wzmocnion/.test(text) && /60\s*[x×]\s*40/.test(text);
}

/**
 * Po zmianie szerokości, długości lub wysokości garażu dopasowuje bramy, drzwi i okna do ścian:
 * za szerokie lub za wysokie otwory są zmniejszane do wymiaru ściany, a pozostałe przesuwane
 * do najbliższego wolnego miejsca. Otwór, którego nie da się zmieścić obok innych, zostaje
 * wewnątrz ściany (nie znika bez wiedzy klienta).
 */
export function fitElementsToWalls(config: GarageConfig): GarageConfig {
  const fitted = placeOnWalls(config);
  const conflicts = findOpeningConflicts(fitted);
  if (!conflicts.some(element => element.type === 'gate')) return fitted;
  // Kilka bram na zbyt wąskiej ścianie: wszystkie bramy tej ściany dostają równą, mniejszą szerokość.
  const shared = new Map<GarageElement['wall'], number>();
  new Set(conflicts.filter(element => element.type === 'gate').map(element => element.wall)).forEach(wall => {
    const wallGates = fitted.elements.filter(element => element.wall === wall && element.type === 'gate');
    const width = Math.floor((wallLength(config, wall) - 2 * WALL_MARGIN - 5 * (wallGates.length - 1)) / wallGates.length);
    if (width >= MIN_OPENING_WIDTH.gate) shared.set(wall, width);
  });
  if (!shared.size) return fitted;
  const narrowed = { ...fitted, elements: fitted.elements.map(element => element.type === 'gate' && shared.has(element.wall)
    ? { ...element, width: Math.min(element.width, shared.get(element.wall)!) } : element) };
  return placeOnWalls(narrowed);
}

function placeOnWalls(config: GarageConfig): GarageConfig {
  let changed = false;
  const placed: GarageElement[] = [];
  for (const original of config.elements) {
    const wall = wallLength(config, original.wall);
    let element = original;
    const maxWidth = Math.max(20, wall - 2 * WALL_MARGIN);
    const maxHeight = Math.max(20, config.height - WALL_MARGIN);
    if (element.width > maxWidth || element.height > maxHeight) {
      const height = Math.min(element.height, maxHeight);
      element = { ...element, width: Math.min(element.width, maxWidth), height,
        ...(element.type === 'gate' && element.clearanceHeight !== undefined ? { clearanceHeight: Math.min(element.clearanceHeight, height - 10) } : {}) };
    }
    const maxY = Math.max(0, config.height - WALL_MARGIN - element.height);
    const limitX = Math.max(0, wall / 2 - WALL_MARGIN - element.width / 2);
    const clamped = { x: Math.max(-limitX, Math.min(limitX, element.x)), y: Math.max(0, Math.min(maxY, element.y)) };
    if (clamped.x !== element.x || clamped.y !== element.y) element = { ...element, ...clamped };
    let position = findValidPosition(element, placed, wall, config.height);
    // Brak miejsca obok innych otworów: zmniejszamy otwór (do rozsądnego minimum), aż się zmieści.
    for (let width = element.width - 10; !position && width >= MIN_OPENING_WIDTH[element.type]; width -= 10) {
      const smaller = { ...element, width };
      position = findValidPosition(smaller, placed, wall, config.height);
      if (position) element = smaller;
    }
    if (position && (position.x !== element.x || position.y !== element.y)) element = { ...element, ...position };
    if (element !== original) changed = true;
    placed.push(element);
  }
  return changed ? { ...config, elements: placed } : config;
}

/** Otwory, które wychodzą poza ścianę lub nachodzą na inne (np. po zmniejszeniu garażu). */
export function findOpeningConflicts(config: GarageConfig): GarageElement[] {
  return config.elements.filter(element => {
    const rect = getElementRect(element);
    if (!checkWallBounds(rect, wallLength(config, element.wall), config.height)) return true;
    return config.elements.some(other => other.id !== element.id && other.wall === element.wall && checkCollision(rect, getElementRect(other)));
  });
}
