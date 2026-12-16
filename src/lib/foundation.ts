import type { GarageConfig } from '@/types';
import { getAssemblyLayout } from '@/lib/garageAssembly';
import { getCarportLayout } from '@/lib/garageExtras';

/**
 * Orientacyjny kalkulator fundamentu pod garaż i wiatę.
 * Nie wpływa na cenę konfiguratora – to informacja dla klienta.
 */
export type GarageFoundation = 'slab' | 'strip';
export type CarportFoundation = 'slab' | 'paving' | 'footings';

export interface FoundationOptions {
  garage: GarageFoundation;
  slabThickness: number;   // cm
  margin: number;          // cm – zapas płyty poza obrys ścian (z każdej strony)
  carport: CarportFoundation;
  concretePrice: number;   // zł/m³ bez transportu
}

export const DEFAULT_FOUNDATION: FoundationOptions = { garage: 'slab', slabThickness: 12, margin: 10, carport: 'paving', concretePrice: 450 };

export const STRIP = { width: 0.3, depth: 0.8 };      // ława obwodowa 30 × 80 cm
export const FOOTING = { side: 0.4, depth: 0.8 };     // stopa pod słup 40 × 40 × 80 cm
const MESH = { w: 5, h: 2.15, overlap: 0.15 };         // siatka Ø6 15×15, arkusz 5 × 2,15 m
const BASE_LAYER = 0.15;                               // podsypka zagęszczona 15 cm
const GRAVEL_DENSITY = 1.8;                            // t/m³
const RESERVE = 1.05;                                  // 5% zapasu betonu
const TRUCK = 8;                                       // m³ w jednej gruszce

export interface FoundationLine { label: string; detail: string; concrete: number }
export interface FoundationResult {
  lines: FoundationLine[];
  concrete: number;        // m³ z zapasem
  trucks: number;
  slabArea: number;        // m² płyt (do siatki, folii i podsypki)
  meshSheets: number;
  gravelTons: number;
  foilArea: number;
  pavingArea: number;
  hasCarport: boolean;
  cost: number;
}

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const pl = (value: number, digits = 2) => round(value, digits).toLocaleString('pl-PL');

export function calculateFoundation(config: GarageConfig, options: FoundationOptions): FoundationResult {
  const layout = getAssemblyLayout(config);
  const units = [layout.first, ...(layout.second ? [layout.second] : [])];
  const m = options.margin / 100, t = options.slabThickness / 100;
  const lines: FoundationLine[] = [];
  let slabArea = 0, pavingArea = 0;

  units.forEach((unit, index) => {
    const w = unit.width / 100, l = unit.length / 100;
    const name = units.length > 1 ? `Garaż ${index + 1}` : 'Garaż';
    if (options.garage === 'slab') {
      const area = (w + 2 * m) * (l + 2 * m);
      slabArea += area;
      lines.push({ label: `${name} – płyta`, detail: `${pl(w + 2 * m)} × ${pl(l + 2 * m)} m, gr. ${options.slabThickness} cm`, concrete: area * t });
    } else {
      const perimeter = 2 * (w + l);
      lines.push({ label: `${name} – ława obwodowa`, detail: `${pl(perimeter, 1)} mb, ${Math.round(STRIP.width * 100)} × ${Math.round(STRIP.depth * 100)} cm`, concrete: perimeter * STRIP.width * STRIP.depth });
    }

    const sides = getCarportLayout(unit);
    (['left', 'right'] as const).forEach(side => {
      const width = sides[side] / 100;
      if (!width) return;
      const label = `Wiata ${side === 'left' ? 'lewa' : 'prawa'}`;
      if (options.carport === 'slab') {
        const area = width * (l + 2 * m);
        slabArea += area;
        lines.push({ label: `${label} – płyta`, detail: `${pl(width)} × ${pl(l + 2 * m)} m, gr. ${options.slabThickness} cm`, concrete: area * t });
      } else if (options.carport === 'footings') {
        // Słupy na zewnętrznym boku wiaty: narożniki + pośrednie co ok. 5 m.
        const posts = 2 + Math.max(0, Math.ceil(l / 5) - 1);
        lines.push({ label: `${label} – stopy pod słupy`, detail: `${posts} szt. ${Math.round(FOOTING.side * 100)} × ${Math.round(FOOTING.side * 100)} × ${Math.round(FOOTING.depth * 100)} cm`, concrete: posts * FOOTING.side ** 2 * FOOTING.depth });
        pavingArea += width * l;
      } else {
        pavingArea += width * l;
      }
    });
  });

  // Przejazd między dwoma garażami (zestaw z wiatą środkową).
  if (layout.second && layout.gap) {
    const area = (layout.gap / 100) * (layout.middleLength / 100);
    if (options.carport === 'slab') {
      slabArea += area;
      lines.push({ label: 'Wiata środkowa – płyta', detail: `${pl(layout.gap / 100)} × ${pl(layout.middleLength / 100)} m`, concrete: area * t });
    } else pavingArea += area;
  }

  const net = lines.reduce((sum, line) => sum + line.concrete, 0);
  const concrete = round(net * RESERVE, 1);
  const effectiveSheet = (MESH.w - MESH.overlap) * (MESH.h - MESH.overlap);
  return {
    lines: lines.map(line => ({ ...line, concrete: round(line.concrete, 2) })),
    concrete,
    trucks: concrete > 0 ? Math.ceil(concrete / TRUCK) : 0,
    slabArea: round(slabArea, 1),
    meshSheets: slabArea > 0 ? Math.ceil(slabArea / effectiveSheet) : 0,
    gravelTons: round(slabArea * BASE_LAYER * GRAVEL_DENSITY, 1),
    foilArea: slabArea > 0 ? Math.ceil(slabArea * 1.1) : 0,
    pavingArea: round(pavingArea, 1),
    hasCarport: units.some(unit => getCarportLayout(unit).extraWidth > 0) || Boolean(layout.second && layout.gap),
    cost: Math.round(concrete * options.concretePrice),
  };
}

export function foundationShoppingList(result: FoundationResult, options: FoundationOptions) {
  const rows = [
    'Fundament – wyliczenie orientacyjne (fundament wykonujesz we własnym zakresie – Stal Euro nie wykonuje podłoża ani fundamentów)',
    ...result.lines.map(line => `• ${line.label}: ${line.detail} – ${line.concrete.toLocaleString('pl-PL')} m³`),
    `Beton C20/25 razem (z 5% zapasu): ${result.concrete.toLocaleString('pl-PL')} m³ (${result.trucks} ${result.trucks === 1 ? 'gruszka' : 'gruszki'})`,
  ];
  if (result.slabArea) rows.push(
    `Siatka zbrojeniowa Ø6 15×15 (arkusz 5×2,15 m): ${result.meshSheets} szt.`,
    `Podsypka 15 cm (piasek/kliniec): ok. ${result.gravelTons.toLocaleString('pl-PL')} t`,
    `Folia PE pod płytę: ok. ${result.foilArea} m²`,
  );
  if (result.pavingArea) rows.push(`Kostka pod wiatą: ok. ${result.pavingArea.toLocaleString('pl-PL')} m²`);
  rows.push(`Szacunkowy koszt betonu: ok. ${result.cost.toLocaleString('pl-PL')} zł (${options.concretePrice} zł/m³, bez transportu i robocizny)`);
  return rows.join('\n');
}
