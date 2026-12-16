import type { GarageConfig, GarageElement, WallFace } from '@/types';
import { getAssemblyLayout } from '@/lib/garageAssembly';
import { getCarportSettings, getCarportSides, getCarportSlatColor, getCarportSlatCount, getGateColor } from '@/lib/garageExtras';
import { PREVIEW_ROOF_RISE_CM } from '@/lib/roofDimensions';
import { isStandardOpeningSize } from '@/lib/garagePricing';

/**
 * Pełna specyfikacja konfiguracji do zapytania o wycenę (mail i ostatnia strona PDF).
 * Wszystko w języku zrozumiałym dla handlowca – bez skrótów technicznych z kodu.
 */
export interface QuoteCustomer {
  name: string;
  phone: string;
  email: string;
  street: string;
  postalCode: string;
  city: string;
  notes?: string;
  /** Rodzaj podłoża, wylewka i termin – wartości z QUOTE_CHOICES. */
  surface?: string;
  slab?: string;
  installDate?: string;
  smsConsent?: boolean;
}

/** Odpowiedzi do wyboru w formularzu wyceny (te same klucze rozpoznaje wtyczka WordPress). */
export const QUOTE_CHOICES = {
  surface: { kostka: 'Kostka brukowa', beton: 'Beton / wylewka', grunt: 'Grunt / trawa', kruszywo: 'Tłuczeń / kruszywo', nie_wiem: 'Jeszcze nie wiem' },
  slab: { jest: 'Tak, jest gotowa wylewka', brak: 'Nie ma – przygotuję we własnym zakresie', nie_wiem: 'Nie wiem' },
  installDate: { asap: 'Jak najszybciej', '1m': 'W ciągu miesiąca', '1-3m': 'Za 1–3 miesiące', '3m+': 'Za ponad 3 miesiące', nie_wiem: 'Jeszcze nie wiem' },
} as const;

/** Nie wykonujemy podłoża ani fundamentów – komunikat w formularzu, kalkulatorze, PDF i mailu. */
export const FOUNDATION_NOTICE = 'Nie wykonujemy podłoża ani fundamentów – utwardzone, wypoziomowane podłoże (np. płytę betonową) klient przygotowuje we własnym zakresie przed montażem.';
export const FOUNDATION_CALCULATOR_NOTICE = 'Kalkulator fundamentu jest tylko poglądowy – pomaga oszacować beton i materiały, ale nie jest projektem ani ofertą.';

const choiceLabel = (group: keyof typeof QUOTE_CHOICES, value?: string) =>
  (value && (QUOTE_CHOICES[group] as Record<string, string>)[value]) || '—';

export const PROFILE_NAMES: Record<string, string> = {
  'pionowe-t7': 'pionowe T-7', 'poziome-t7': 'poziome T-7',
  'pionowe-t14': 'pionowe T-14', 'poziome-t14': 'poziome T-14',
  'pionowe-t17': 'pionowe T-17 (mini rąbek)', 'poziome-t17': 'poziome T-17',
  'pionowe-rabek': 'blacha na rąbek (pionowa)',
};
const ROOF_NAMES: Record<string, string> = {
  'dual-slope': 'dwuspadowy (prawo–lewo)', 'dual-slope-front-back': 'dwuspadowy (przód–tył)',
  'slope-front': 'jednospadowy w przód', 'slope-back': 'jednospadowy w tył',
  'slope-left': 'jednospadowy w lewo', 'slope-right': 'jednospadowy w prawo',
};
const GATE_NAMES: Record<string, string> = { 'up-and-over': 'uchylna', swing: 'dwuskrzydłowa', sectional: 'segmentowa' };
const ELEMENT_NAMES: Record<string, string> = { door: 'Drzwi', window: 'Okno', 'pvc-window': 'Okno PCV', skylight: 'Świetlik' };
const WALL_NAMES: Record<WallFace, string> = { front: 'przód', back: 'tył', left: 'lewa ściana', right: 'prawa ściana' };
const FACE_NAMES: Record<string, string> = { front: 'przód', back: 'tył', side: 'bok' };
const OPTION_NAMES: Record<string, string> = {
  roofTile: 'Dach z blachodachówki', cornerFlashings: 'Obróbki narożne ścian', roofFlashings: 'Obróbki krawędzi dachu',
};

const profile = (value?: string) => PROFILE_NAMES[value || ''] || value || 'pionowe T-7';

function elementLine(element: GarageElement, colorLabel: (id?: string) => string, config: GarageConfig) {
  const size = `${element.width} × ${element.height} cm${isStandardOpeningSize(element) ? '' : ' (wymiar niestandardowy)'}`;
  // x to położenie środka otworu względem środka ściany – podajemy odległość od lewego narożnika.
  const wallLength = element.wall === 'front' || element.wall === 'back' ? config.width : config.length;
  const fromLeft = Math.max(0, Math.round(wallLength / 2 + element.x - element.width / 2));
  // Świetlik to pas przezierny w ścianie (nie w dachu) – ma położenie jak okno.
  const height = element.type === 'gate' || element.type === 'door' ? '' : `, ${Math.round(element.y)} cm nad posadzką`;
  const place = `${WALL_NAMES[element.wall] || element.wall}, ${fromLeft} cm od lewego narożnika${height}`;
  if (element.type === 'gate') {
    const extras = [
      `profil ${profile(element.profile || config.gateProfile)}`,
      `kolor ${colorLabel(getGateColor(config, element))}${element.color ? ' (własny)' : ''}`,
      element.hasDoor ? 'drzwi w bramie' : '',
    ].filter(Boolean).join(', ');
    return `Brama ${GATE_NAMES[element.gateType || 'up-and-over'] || element.gateType} ${size} – ${place}; ${extras}`;
  }
  const hinge = element.type === 'door' ? `, zawiasy ${element.hingeSide === 'right' ? 'prawe' : 'lewe'}` : '';
  return `${ELEMENT_NAMES[element.type] || element.type} ${size} – ${place}${hinge}`;
}

function unitRows(config: GarageConfig, colorLabel: (id?: string) => string, prefix: string, addons: { id: string; label?: string }[]): [string, string][] {
  const rows: [string, string][] = [];
  const name = (label: string) => prefix ? `${prefix}: ${label}` : label;
  rows.push([name('Wymiary'), `szer. ${config.width} × dł. ${config.length} cm, wysokość do okapu ${config.height} cm`]);
  rows.push([name('Materiał'), config.buildingMaterial === 'pir' ? 'płyta warstwowa PIR' : 'blacha']);
  if (config.buildingMaterial !== 'pir') {
    rows.push([name('Ściany'), `${profile(config.wallProfile)}, kolor ${colorLabel(config.wallColor)}`]);
    rows.push([name('Dach'), `${config.extraOptions?.includes('roofTile') ? 'blachodachówka' : profile(config.roofProfile)}, kolor ${colorLabel(config.roofColor)}`]);
  } else {
    rows.push([name('Kolor ścian / dachu'), `${colorLabel(config.wallColor)} / ${colorLabel(config.roofColor)}`]);
  }
  rows.push([name('Bramy (kolor wspólny)'), `${colorLabel(config.gateColor)}, profil ${profile(config.gateProfile)}`]);
  rows.push([name('Drzwi / okna'), `${colorLabel(config.doorColor)}, profil drzwi ${profile(config.doorProfile)} / okna ${colorLabel(config.windowColor)}`]);
  rows.push([name('Obróbki i rynny'), `narożne: ${colorLabel(config.cornerFlashingColor)}, dachowe: ${colorLabel(config.roofFlashingColor)}, rynny: ${config.gutters || config.buildingMaterial === 'pir' ? colorLabel(config.gutterColor) : 'bez rynien'}`]);
  const elements = config.elements || [];
  rows.push([name('Bramy, drzwi, okna'), elements.length ? elements.map(element => '• ' + elementLine(element, colorLabel, config)).join('\n') : 'brak']);
  const options = (config.extraOptions || []).map(id => OPTION_NAMES[id] || addons.find(addon => addon.id === id)?.label || id);
  if (config.gutters) options.unshift('Rynny i rury spustowe');
  if (config.removeFoil) options.push('Ściągnięcie folii');
  rows.push([name('Opcje dodatkowe'), options.length ? options.join(', ') : 'brak']);
  getCarportSides(config).forEach(side => {
    const settings = getCarportSettings(config, side);
    const walls = settings.walls ? (['front', 'back', 'side'] as const).filter(face => settings.walls?.[face]).map(face => FACE_NAMES[face]) : [];
    const slatCount = getCarportSlatCount(config);
    const custom = (['front', 'back', 'side'] as const).flatMap(face => {
      if (!settings.walls?.[face]) return [];
      const changed = (settings.slatColors?.[face] || []).map((value, index) => value ? `${index + 1}: ${colorLabel(getCarportSlatColor(config, side, face, index))}` : '').filter(Boolean);
      return changed.length ? [`${FACE_NAMES[face]} – lamele ${changed.join(', ')}`] : [];
    });
    rows.push([name(`Wiata ${side === 'left' ? 'lewa' : 'prawa'}`), [
      `szerokość ${settings.width} cm, słupy ${colorLabel(settings.postColor)}`,
      walls.length ? `ściany z lameli: ${walls.join(', ')} (${slatCount} lameli na ścianę)` : 'bez ścian z lameli',
      ...custom,
    ].join('\n')]);
  });
  return rows;
}

export function quoteSpecRows(config: GarageConfig, colorLabel: (id?: string) => string, addons: { id: string; label?: string }[] = []): [string, string][] {
  if (config.productType === 'trash') {
    return [['Produkt', 'Wiata śmietnikowa'], ['Wymiary', `${config.width} × ${config.length} cm, wysokość ${config.height} cm`], ['Kolor', colorLabel(config.wallColor)]];
  }
  const layout = getAssemblyLayout(config);
  const rows: [string, string][] = [
    ['Całość', `${layout.width} × ${layout.length} cm, dach ${ROOF_NAMES[config.roofType] || config.roofType}, szczyt ≈ ${layout.height + PREVIEW_ROOF_RISE_CM} cm`],
  ];
  if (config.assembly) {
    rows.push(['Układ', `dwa garaże, odstęp ${config.assembly.gapWidth} cm (${config.assembly.middleType === 'recess' ? 'wnęka' : 'wiata pośrodku'})`]);
    rows.push(...unitRows(config, colorLabel, 'Garaż 1', addons), ...unitRows(config.assembly.second, colorLabel, 'Garaż 2', addons));
  } else {
    rows.push(...unitRows(config, colorLabel, '', addons));
  }
  return rows;
}

export function customerRows(customer: QuoteCustomer): [string, string][] {
  return [
    ['Imię i nazwisko', customer.name],
    ['Telefon', customer.phone],
    ['E-mail', customer.email],
    ['Adres montażu', `${customer.street}, ${customer.postalCode} ${customer.city}`],
    ['Podłoże', choiceLabel('surface', customer.surface)],
    ['Wylewka', choiceLabel('slab', customer.slab)],
    ['Termin montażu', choiceLabel('installDate', customer.installDate)],
    ['Uwagi', customer.notes?.trim() || '—'],
  ];
}

/* ------------------------------------------------------------------ */
/* Lista materiałów (PDF dla firmy) – orientacyjne ilości na ścianę.   */
/* ------------------------------------------------------------------ */

export interface MaterialSection { title: string; rows: [string, string][] }

const m2 = (value: number) => `${(Math.round(value * 100) / 100).toLocaleString('pl-PL')} m²`;
const mb = (value: number) => `${(Math.round(value * 100) / 100).toLocaleString('pl-PL')} mb`;

function gableExtra(config: GarageConfig, wall: WallFace) {
  const rise = PREVIEW_ROOF_RISE_CM / 100;
  const span = (wall === 'front' || wall === 'back' ? config.width : config.length) / 100;
  const roof = config.roofType;
  if (roof === 'dual-slope') return wall === 'front' || wall === 'back' ? span * rise / 2 : 0;
  if (roof === 'dual-slope-front-back') return wall === 'left' || wall === 'right' ? span * rise / 2 : 0;
  if (roof === 'slope-front' || roof === 'slope-back') return wall === 'left' || wall === 'right' ? span * rise / 2 : 0;
  if (roof === 'slope-left' || roof === 'slope-right') return wall === 'front' || wall === 'back' ? span * rise / 2 : 0;
  return 0;
}

function gutterMeters(config: GarageConfig) {
  if (config.roofType === 'dual-slope') return (config.length / 100) * 2;
  if (config.roofType === 'dual-slope-front-back') return (config.width / 100) * 2;
  if (config.roofType === 'slope-back' || config.roofType === 'slope-front') return config.width / 100;
  return config.length / 100;
}

function unitMaterials(config: GarageConfig, colorLabel: (id?: string) => string, prefix: string): MaterialSection[] {
  const pir = config.buildingMaterial === 'pir';
  const name = (label: string) => prefix ? `${prefix} – ${label}` : label;
  const cladding = pir ? 'płyta warstwowa PIR, panele poziome' : profile(config.wallProfile);
  const walls: WallFace[] = ['front', 'back', 'left', 'right'];
  const sections: MaterialSection[] = [];
  let totalNet = 0;
  const wallRows: [string, string][] = walls.map(wall => {
    const span = wall === 'front' || wall === 'back' ? config.width : config.length;
    const gross = span / 100 * config.height / 100 + gableExtra(config, wall);
    const items = (config.elements || []).filter(element => element.wall === wall);
    const openings = items.reduce((sum, element) => sum + element.width / 100 * element.height / 100, 0);
    const net = Math.max(0, gross - openings);
    totalNet += net;
    const list = items.map(element => '• ' + elementLine(element, colorLabel, config)).join('\n');
    return [`Ściana: ${WALL_NAMES[wall]}`, [
      `${span} × ${config.height} cm${gableExtra(config, wall) ? ' + szczyt' : ''} – brutto ${m2(gross)}, otwory ${m2(openings)}, netto ${m2(net)}`,
      `${cladding}, kolor ${colorLabel(config.wallColor)}`,
      list || 'bez otworów',
    ].join('\n')];
  });
  sections.push({ title: name('Ściany'), rows: [...wallRows, ['Razem ściany (netto)', `${m2(totalNet)} – ${cladding}, kolor ${colorLabel(config.wallColor)}`]] });

  const rise = PREVIEW_ROOF_RISE_CM / 100;
  const dual = config.roofType === 'dual-slope' || config.roofType === 'dual-slope-front-back';
  const run = (config.roofType === 'dual-slope' || config.roofType === 'slope-left' || config.roofType === 'slope-right' ? config.width : config.length) / 100;
  const along = (config.roofType === 'dual-slope' || config.roofType === 'slope-left' || config.roofType === 'slope-right' ? config.length : config.width) / 100;
  const slopeLength = dual ? 2 * Math.hypot(run / 2, rise) : Math.hypot(run, rise);
  const roofArea = slopeLength * along;
  const roofCover = pir ? 'płyta warstwowa PIR' : config.extraOptions?.includes('roofTile') ? 'blachodachówka' : profile(config.roofProfile);
  const gates = (config.elements || []).filter(element => element.type === 'gate');
  const perimeter = 2 * (config.width + config.length) / 100;
  const flashRows: [string, string][] = [
    ['Dach', `${ROOF_NAMES[config.roofType] || config.roofType}, ${roofCover}, kolor ${colorLabel(config.roofColor)} – ok. ${m2(roofArea)} połaci (bez okapów)`],
    ['Obróbki narożne', config.extraOptions?.includes('cornerFlashings') ? `tak – 4 × ${config.height} cm ≈ ${mb(4 * config.height / 100)}, kolor ${colorLabel(config.cornerFlashingColor)}` : 'nie'],
    ['Obróbki krawędzi dachu', config.extraOptions?.includes('roofFlashings') || pir ? `tak – obwód dachu ≈ ${mb(perimeter)}${dual ? ` + kalenica ${mb(along)}` : ''}, kolor ${colorLabel(config.roofFlashingColor)}` : 'nie'],
    ['Rynny i rury spustowe', config.gutters || pir ? `tak – rynny ≈ ${mb(gutterMeters(config))}, kolor ${colorLabel(config.gutterColor)}` : 'nie'],
    ['Bramy', gates.length ? gates.map(gate => `• ${GATE_NAMES[gate.gateType || 'up-and-over'] || gate.gateType} ${gate.width} × ${gate.height} cm, ${profile(gate.profile || config.gateProfile)}, kolor ${colorLabel(getGateColor(config, gate))}${gate.hasDoor ? ', z drzwiami' : ''}`).join('\n') : 'brak'],
  ];
  if (config.frontCanopy) flashRows.push(['Wypust dachu PIR', `${config.frontCanopy} cm, ściany boczne wypustu: ${config.frontCanopyWalls !== false ? 'tak' : 'nie'}`]);
  sections.push({ title: name('Dach, obróbki, rynny, bramy'), rows: flashRows });
  return sections;
}

export function quoteMaterialSections(config: GarageConfig, colorLabel: (id?: string) => string): MaterialSection[] {
  if (config.productType === 'trash') return [];
  if (config.assembly) return [...unitMaterials(config, colorLabel, 'Garaż 1'), ...unitMaterials(config.assembly.second, colorLabel, 'Garaż 2')];
  return unitMaterials(config, colorLabel, '');
}
