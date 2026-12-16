import type { GarageConfig } from '@/types';
import { isPirGarage, getPirPricePerM2 } from './garageMaterial';
import { getCarportSides, getCarportSettings, getCarportSlatColorIds, getCarportLayout, getAnchoringPrice, isAnchoringAddon } from './garageExtras';
import { isAddonAvailable, isReinforcedFrameAddon, type PricedAddon } from './garageOptions';
import { getAssemblyLayout } from './garageAssembly';

export interface GaragePricingData {
  pricing?: Record<string, unknown>;
  baseConfig?: { h?: number };
  addons?: PricedAddon[];
  colors?: { id: string; type?: string; price?: unknown }[];
}
const safeNum = (value: unknown) => { const number = Number(value); return Number.isFinite(number) ? number : 0; };

/** Pozycje ceny – tylko do wglądu (PDF dla firmy); sama cena liczona jest jak dotąd. */
export interface PriceLine { label: string; amount: number }
interface PriceCollector { base: PriceLine[]; pctBase: { label: string; pct: number }[]; pctFinal: { label: string; pct: number }[]; after: PriceLine[] }

export function calculateGarageUnit(config: GarageConfig, appData: GaragePricingData, collect?: PriceCollector) {
  const pricing = appData.pricing || {}, customAddons = appData.addons || [], dbColors = appData.colors || [];
  const note = (label: string, amount: number) => { if (collect && amount) collect.base.push({ label, amount }); return amount; };
  const notePct = (kind: 'pctBase' | 'pctFinal', label: string, pct: number) => { if (collect && pct) collect[kind].push({ label, pct }); return pct; };
  const noteAfter = (label: string, amount: number) => { if (collect && amount) collect.after.push({ label, amount }); return amount; };

    let totalBase = 0; 
    let percentBaseMultiplier = 1;
    const totalFinal = 0;
    let percentFinalMultiplier = 1;

    const isDualSlopeRoof = config.roofType === 'dual-slope' || config.roofType === 'dual-slope-front-back';
    let baseM2Price = isPirGarage(config) ? getPirPricePerM2(pricing.sqm_pir_v) : (isDualSlopeRoof ? safeNum(pricing.sqm_dual_v) : safeNum(pricing.sqm_single_v));
    
    const baseH = safeNum(appData?.baseConfig?.h) || 210;
    const extraHeight = Math.max(0, config.height - baseH);
    const heightIncrements = Math.floor(extraHeight / 10);
    baseM2Price = baseM2Price * (1 + (heightIncrements * 0.10)); 
    
    const area = (config.width / 100) * (config.length / 100);
    totalBase += note(`Garaż ${config.width} × ${config.length} cm (${area.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} m² × ${Math.round(baseM2Price).toLocaleString('pl-PL')} zł/m²${heightIncrements ? `, wysokość ${config.height} cm: +${heightIncrements * 10}%` : ''})`, area * baseM2Price);

    if (config.hasCarport) {
      const carportWidth = getCarportLayout(config).extraWidth;
      const carportArea = (carportWidth / 100) * (config.length / 100);
      totalBase += note(`Wiata zintegrowana (${carportArea.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} m²)`, carportArea * safeNum(pricing.integrated_carport_m2_v));
    }

    if (config.gutters && !isPirGarage(config)) {
      let gutterMeters = 0;
      if (config.roofType === 'dual-slope') gutterMeters = (config.length / 100) * 2;
      else if (config.roofType === 'dual-slope-front-back') gutterMeters = (config.width / 100) * 2;
      else if (config.roofType === 'slope-back' || config.roofType === 'slope-front') gutterMeters = (config.width / 100); 
      else gutterMeters = (config.length / 100);
      totalBase += note(`Rynny i rury spustowe (${gutterMeters.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} mb)`, gutterMeters * safeNum(pricing.gutter_v));
    }

    let includedPirGateAvailable = isPirGarage(config);
    config.elements.forEach(el => {
      if (el.type === 'skylight') {
         totalBase += note(`Świetlik ${el.width} cm`, (el.width / 100) * safeNum(pricing.skylight_v));
      }
      if (el.type === 'window' || el.type === 'pvc-window') {
        const winLabel = `Okno ${el.width} × ${el.height} cm`;
        if (el.width === 80 && el.height === 60) totalBase += note(winLabel, safeNum(pricing.win_80x60));
        else if (el.width === 40 && el.height === 180) totalBase += note(winLabel, safeNum(pricing.win_40x180));
        else if (el.width === 60 && el.height === 180) totalBase += note(winLabel, safeNum(pricing.win_60x180));
        else {
          // Wymiar niestandardowy: cena najmniejszego okna z cennika, w którym się mieści
          // (a gdy jest większe od wszystkich – najdroższego). Wycenę i tak potwierdza handlowiec.
          const presets = [
            { w: 80, h: 60, price: safeNum(pricing.win_80x60) },
            { w: 40, h: 180, price: safeNum(pricing.win_40x180) },
            { w: 60, h: 180, price: safeNum(pricing.win_60x180) },
          ];
          const fitting = presets.filter(preset => el.width <= preset.w && el.height <= preset.h).sort((a, b) => a.price - b.price)[0];
          totalBase += note(`${winLabel} (wymiar niestandardowy)`, fitting ? fitting.price : Math.max(...presets.map(preset => preset.price)));
        }
      }
      if (el.type === 'gate') {
        const includedGate = includedPirGateAvailable;
        includedPirGateAvailable = false;
        const gateLabel = `Brama ${({ 'up-and-over': 'uchylna', sectional: 'segmentowa', swing: 'dwuskrzydłowa' } as Record<string, string>)[el.gateType || ''] || ''} ${el.width} × ${el.height} cm`.replace(/\s+/g, ' ');
        if (includedGate) collect?.base.push({ label: `${gateLabel} (w cenie PIR)`, amount: 0 });
        if (!includedGate) {
          const before = totalBase;
          if (el.gateType === 'up-and-over') {
            // Szerokości z cennika jak dotąd; niestandardowe – cena najbliższej większej bramy.
            if (el.width <= 200) totalBase += safeNum(pricing.gate_up_2x2);
            else if (el.width <= 300) totalBase += safeNum(pricing.gate_up_3x2);
            else if (el.width <= 400) totalBase += safeNum(pricing.gate_up_4x2);
            else totalBase += safeNum(pricing.gate_up_5x2);
          } else if (el.gateType === 'sectional') {
            // Rozmiary z cennika jak dotąd; niestandardowe – cena najbliższej większej bramy.
            if (el.width <= 300) totalBase += safeNum(pricing.gate_sec_3x2);
            else if (el.width <= 400) totalBase += safeNum(pricing.gate_sec_4x2);
            else totalBase += safeNum(pricing.gate_sec_5x2);
          } else if (el.gateType === 'swing') {
            if (el.width <= 200) totalBase += safeNum(pricing.gate_double_3x2) - 100; // orientacyjna cena bazowa
            else if (el.width <= 300) totalBase += safeNum(pricing.gate_double_3x2);
            else totalBase += safeNum(pricing.gate_double_4x2);
          }
          note(gateLabel, totalBase - before);
        }
        if (el.hasDoor) {
          totalBase += note('Drzwi w bramie', safeNum(pricing.door_in_gate_v));
        }
      }
      if (el.type === 'door') {
        const doorLabel = `Drzwi ${el.width} × ${el.height} cm`;
        if (pricing.door_t === 'fixed') totalBase += note(doorLabel, safeNum(pricing.door_v));
        else if (pricing.door_t === 'pct_base') percentBaseMultiplier += notePct('pctBase', doorLabel, safeNum(pricing.door_v)/100);
        else percentFinalMultiplier += notePct('pctFinal', doorLabel, safeNum(pricing.door_v)/100);
      }
    });

    if (!isPirGarage(config) && config.extraOptions?.includes('roofTile')) {
       totalBase += note('Dach z blachodachówki', area * safeNum(pricing.roof_tile_v));
    }

    if (config.extraOptions?.includes('cornerFlashings')) {
        if (pricing.flash_corner_t === 'fixed') totalBase += note('Obróbki narożne ścian', safeNum(pricing.flash_corner_v));
        else if (pricing.flash_corner_t === 'pct_base') percentBaseMultiplier += notePct('pctBase', 'Obróbki narożne ścian', safeNum(pricing.flash_corner_v)/100);
        else percentFinalMultiplier += notePct('pctFinal', 'Obróbki narożne ścian', safeNum(pricing.flash_corner_v)/100);
    }
    if (config.extraOptions?.includes('roofFlashings')) {
        if (pricing.flash_roof_t === 'fixed') totalBase += note('Obróbki krawędzi dachu', safeNum(pricing.flash_roof_v));
        else if (pricing.flash_roof_t === 'pct_base') percentBaseMultiplier += notePct('pctBase', 'Obróbki krawędzi dachu', safeNum(pricing.flash_roof_v)/100);
        else percentFinalMultiplier += notePct('pctFinal', 'Obróbki krawędzi dachu', safeNum(pricing.flash_roof_v)/100);
    }

    const activeColors = [
      config.wallColor, config.roofColor, config.gateColor, 
      config.doorColor, config.windowColor, 
      config.cornerFlashingColor, config.roofFlashingColor, config.gutterColor,
      ...getCarportSides(config).map(side => getCarportSettings(config, side).postColor),
      // Własne kolory bram i lameli liczą się tak samo jak pozostałe kolory (raz na kolor).
      ...(config.elements || []).filter(element => element.type === 'gate' && element.color).map(element => element.color as string),
      ...getCarportSlatColorIds(config),
    ];
    const uniqueColors = Array.from(new Set(activeColors));
    let hasWoodColor = false;

    uniqueColors.forEach(cId => {
       const c = dbColors.find((col) => col.id === cId);
       if (c && safeNum(c.price) > 0) totalBase += note(`Dopłata za kolor ${(c as { label?: string }).label || c.id}`, safeNum(c.price));
       if (c && c.type && c.type.toLowerCase().includes('drewn')) hasWoodColor = true;
    });

    if (hasWoodColor) {
        if (pricing.wood_t === 'fixed') totalBase += note('Kolor drewnopodobny', safeNum(pricing.wood_v));
        else if (pricing.wood_t === 'pct_base') percentBaseMultiplier += notePct('pctBase', 'Kolor drewnopodobny', safeNum(pricing.wood_v)/100);
        else percentFinalMultiplier += notePct('pctFinal', 'Kolor drewnopodobny', safeNum(pricing.wood_v)/100);
    }

    let customAddonTotal = 0;
    (config.extraOptions || []).forEach(addonId => {
      const addon = customAddons.find((a) => a.id === addonId);
      if (addon && isAddonAvailable(config, addon)) {
        if (isPirGarage(config) && isReinforcedFrameAddon(addon)) return;
        const addonLabel = (addon as { label?: string }).label || addon.id;
        if (isAnchoringAddon(addon)) { customAddonTotal += noteAfter(addonLabel, getAnchoringPrice(config)); return; }
        if (addon.type === 'fixed') customAddonTotal += noteAfter(addonLabel, safeNum(addon.price));
        else if (addon.type === 'pct' || addon.type === 'pct_total') percentFinalMultiplier += notePct('pctFinal', addonLabel, safeNum(addon.price) / 100);
        else if (addon.type === 'pct_base') percentBaseMultiplier += notePct('pctBase', addonLabel, safeNum(addon.price) / 100);
        else if (addon.type === 'm2') customAddonTotal += noteAfter(addonLabel, area * safeNum(addon.price));
        else if (addon.type === 'mb') customAddonTotal += noteAfter(addonLabel, ((config.width / 100) + (config.length / 100)) * 2 * safeNum(addon.price));
      }
    });

    if (collect) (collect as PriceCollector & { totals?: number[] }).totals = [totalBase, totalBase * percentBaseMultiplier];
    totalBase = totalBase * percentBaseMultiplier;
    return Math.round((totalBase + totalFinal) * percentFinalMultiplier + customAddonTotal);

}
export function calculateGaragePrice(config: GarageConfig, data: GaragePricingData) {
  const layout = getAssemblyLayout(config);
  const units = layout.second ? [layout.first, layout.second] : [layout.first];
  const base = units.reduce((sum, unit) => sum + calculateGarageUnit(unit, data), 0);
  const middle = layout.gap * layout.middleLength / 10000 * safeNum(data.pricing?.integrated_carport_m2_v);
  return Math.round((base + middle) * 100) / 100;
}

export interface PriceBreakdown { total: number; sections: { title: string; lines: PriceLine[]; subtotal: number }[] }

/** Rozbicie ceny na pozycje (do PDF dla firmy). Suma pozycji = calculateGaragePrice. */
export function calculateGaragePriceBreakdown(config: GarageConfig, data: GaragePricingData): PriceBreakdown {
  const layout = getAssemblyLayout(config);
  const units = layout.second ? [layout.first, layout.second] : [layout.first];
  const sections = units.map((unit, index) => {
    const collect: PriceCollector & { totals?: number[] } = { base: [], pctBase: [], pctFinal: [], after: [] };
    const subtotal = calculateGarageUnit(unit, data, collect);
    const [base, afterBasePct] = collect.totals || [0, 0];
    const lines: PriceLine[] = [
      ...collect.base,
      ...collect.pctBase.map(item => ({ label: `${item.label} (+${Math.round(item.pct * 1000) / 10}%)`, amount: base * item.pct })),
      ...collect.pctFinal.map(item => ({ label: `${item.label} (+${Math.round(item.pct * 1000) / 10}%)`, amount: afterBasePct * item.pct })),
      ...collect.after,
    ];
    const rounding = subtotal - lines.reduce((sum, line) => sum + line.amount, 0);
    if (Math.abs(rounding) >= 0.005) lines.push({ label: 'Zaokrąglenie', amount: rounding });
    return { title: units.length > 1 ? `Garaż ${index + 1}` : 'Garaż', lines, subtotal };
  });
  const middle = layout.gap * layout.middleLength / 10000 * safeNum(data.pricing?.integrated_carport_m2_v);
  if (middle) sections.push({ title: 'Część środkowa', lines: [{ label: `Wiata pośrodku (${layout.gap} × ${layout.middleLength} cm)`, amount: middle }], subtotal: middle });
  return { total: calculateGaragePrice(config, data), sections };
}

/** Czy otwór ma wymiar z cennika (bramy segmentowe są zawsze gotowymi rozmiarami). */
export function isStandardOpeningSize(el: { type: string; width: number; height: number; gateType?: string }) {
  if (el.type === 'window' || el.type === 'pvc-window') return [[80, 60], [40, 180], [60, 180]].some(([w, h]) => el.width === w && el.height === h);
  if (el.type === 'gate') {
    if (el.height !== 200) return false;
    if (el.gateType === 'swing') return [200, 300, 400].includes(el.width);
    if (el.gateType === 'sectional') return [300, 400, 500].includes(el.width);
    return [200, 290, 300, 400, 500].includes(el.width);
  }
  return true;
}
