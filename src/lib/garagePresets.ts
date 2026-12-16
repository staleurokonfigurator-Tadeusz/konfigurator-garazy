import type { GarageConfig, GarageElement } from '@/types';
import { getAssemblyLayout } from './garageAssembly';
import { getCarportLayout } from './garageExtras';

/* ------------------------------------------------------------------ */
/* Gotowe układy                                                       */
/* ------------------------------------------------------------------ */

export interface GaragePreset {
  id: string;
  label: string;
  hint: string;
  apply: (current: GarageConfig, newId: () => string) => GarageConfig;
}

const gate = (newId: () => string, x: number, width = 250, height = 200, gateType: GarageElement['gateType'] = 'up-and-over'): GarageElement => ({
  id: newId(), type: 'gate', wall: 'front', x, y: 0, width, height,
  clearanceHeight: height - 10, gateType, hingeSide: 'left', profile: 'poziome-t14',
});

/**
 * Układ zmienia bryłę i otwory; kolory, materiał i opcje klienta zostają.
 * Bramy w standardowych rozmiarach z cennika (szer. 250/300, wys. 200).
 */
const base = (current: GarageConfig): GarageConfig => ({
  ...current,
  assembly: undefined,
  hasCarport: false,
  carportLeft: undefined,
  carportRight: undefined,
  frontCanopy: undefined,
});

export const GARAGE_PRESETS: GaragePreset[] = [
  {
    id: 'one-car', label: '1 auto', hint: '3 × 5 m · brama 2,5 m',
    apply: (current, newId) => ({ ...base(current), width: 300, length: 500, height: Math.max(current.height, 210), roofType: 'dual-slope', elements: [gate(newId, 0)] }),
  },
  {
    id: 'two-cars', label: '2 auta', hint: '6 × 5 m · 2 bramy',
    apply: (current, newId) => ({ ...base(current), width: 600, length: 500, height: Math.max(current.height, 210), roofType: 'dual-slope', elements: [gate(newId, -140), gate(newId, 140)] }),
  },
  {
    id: 'with-carport', label: 'Garaż + wiata', hint: '3 × 5 m + wiata 3 m',
    apply: (current, newId) => ({ ...base(current), width: 300, length: 500, height: Math.max(current.height, 210), roofType: 'slope-back', elements: [gate(newId, 0)], hasCarport: true, carportSide: 'right', carportWidth: 300 }),
  },
  {
    id: 'workshop', label: 'Warsztat', hint: '4 × 6 m · drzwi i okno',
    apply: (current, newId) => ({ ...base(current), width: 400, length: 600, height: Math.max(current.height, 230), roofType: 'dual-slope',
      elements: [
        gate(newId, 0, 300, 200, 'sectional'),
        { id: newId(), type: 'door', wall: 'right', x: 150, y: 0, width: 90, height: 200, hingeSide: 'left' },
        { id: newId(), type: 'window', wall: 'left', x: 0, y: 120, width: 80, height: 60 },
      ] }),
  },
];

/* ------------------------------------------------------------------ */
/* Powierzchnia i podpowiedzi                                          */
/* ------------------------------------------------------------------ */

export interface GarageFacts {
  /** Powierzchnia zabudowy całego układu (garaże + wiaty) w m². */
  builtArea: number;
  /** Powierzchnia samych garaży (zamkniętych) w m². */
  garageArea: number;
  /** Liczba miejsc dla aut: bramy od 230 cm na froncie + wiaty od 250 cm. */
  carSpaces: number;
  /** Czy powierzchnia przekracza 35 m² (inne formalności). */
  over35: boolean;
}

export function getGarageFacts(config: GarageConfig): GarageFacts {
  const layout = getAssemblyLayout(config);
  const units = [layout.first, ...(layout.second ? [layout.second] : [])];
  let builtArea = 0, garageArea = 0, carSpaces = 0;
  units.forEach(unit => {
    const sides = getCarportLayout(unit);
    garageArea += unit.width * unit.length / 10000;
    builtArea += (unit.width + sides.left + sides.right) * unit.length / 10000;
    const wideGates = unit.elements.filter(el => el.type === 'gate' && el.wall === 'front' && el.width >= 230).length;
    carSpaces += wideGates;
    carSpaces += [sides.left, sides.right].filter(width => width >= 250).length;
  });
  if (layout.second) {
    builtArea += layout.gap * layout.middleLength / 10000;
    if (config.assembly?.middleType !== 'recess' && layout.gap >= 250) carSpaces += 1;
  }
  const round = (value: number) => Math.round(value * 10) / 10;
  return { builtArea: round(builtArea), garageArea: round(garageArea), carSpaces, over35: builtArea > 35 };
}

/* ------------------------------------------------------------------ */
/* Auto w garażu                                                       */
/* ------------------------------------------------------------------ */

export type CarType = 'sedan' | 'suv';
export const CAR_SPECS: Record<CarType, { label: string; length: number; width: number; mirrors: number; height: number }> = {
  sedan: { label: 'Auto osobowe', length: 470, width: 185, mirrors: 205, height: 147 },
  suv: { label: 'SUV', length: 475, width: 195, mirrors: 215, height: 172 },
};

export type FitLevel = 'ok' | 'tight' | 'no';
export interface CarFit {
  level: FitLevel;
  lines: { level: FitLevel; text: string }[];
}

const worst = (levels: FitLevel[]): FitLevel => levels.includes('no') ? 'no' : levels.includes('tight') ? 'tight' : 'ok';

/** Ocena dla pierwszej bramy na froncie garażu (lub całej szerokości, gdy bramy nie ma). */
export function getCarFit(config: GarageConfig, carType: CarType): CarFit {
  const car = CAR_SPECS[carType];
  const unit = getAssemblyLayout(config).first;
  const frontGate = unit.elements.find(el => el.type === 'gate' && el.wall === 'front');
  const lines: CarFit['lines'] = [];
  const spareLength = unit.length - 8 - car.length;
  lines.push(spareLength >= 50
    ? { level: 'ok', text: `Długość: zapas ${spareLength} cm` }
    : spareLength >= 20 ? { level: 'tight', text: `Długość: tylko ${spareLength} cm zapasu` }
    : { level: 'no', text: `Za krótki o ${Math.max(1, -spareLength + 20)} cm` });
  if (frontGate) {
    const spareGate = frontGate.width - car.mirrors;
    lines.push(spareGate >= 30
      ? { level: 'ok', text: `Brama ${frontGate.width} cm: wjazd swobodny` }
      : spareGate >= 0 ? { level: 'tight', text: `Brama ${frontGate.width} cm: wjazd na styk` }
      : { level: 'no', text: `Brama ${frontGate.width} cm: za wąska` });
    const clear = frontGate.clearanceHeight || frontGate.height - 10;
    if (clear < car.height + 5) lines.push({ level: 'no', text: `Prześwit bramy ${clear} cm: za niski` });
  } else {
    lines.push({ level: 'tight', text: 'Brak bramy na froncie' });
  }
  const perCar = unit.width / Math.max(1, unit.elements.filter(el => el.type === 'gate' && el.wall === 'front').length);
  const doorSpace = Math.floor((perCar - 8 - car.width) / 2);
  lines.push(doorSpace >= 60
    ? { level: 'ok', text: `Na otwarcie drzwi: ok. ${doorSpace} cm z boku` }
    : doorSpace >= 35 ? { level: 'tight', text: `Drzwi: ciasno, ok. ${doorSpace} cm z boku` }
    : { level: 'no', text: 'Za mało miejsca na otwarcie drzwi' });
  return { level: worst(lines.map(line => line.level)), lines };
}
