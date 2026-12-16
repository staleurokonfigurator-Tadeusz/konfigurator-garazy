"use client";

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { v4 as uuidv4 } from 'uuid';
import { Camera, Check, Copy, Download, Info, Layers3, LayoutTemplate, Link2, RotateCcw, Share2, Sparkles, X, Zap } from 'lucide-react';
import type { GarageConfig } from '@/types';
import { CAR_SPECS, GARAGE_PRESETS, getCarFit, getGarageFacts, type CarType, type FitLevel } from '@/lib/garagePresets';
import { buildShareUrl, encodeShareConfig } from '@/lib/projectShare';
import { getAssemblyLayout } from '@/lib/garageAssembly';
import { getCarportLayout } from '@/lib/garageExtras';
import { legalUrls } from '@/lib/legalLinks';
import { FOUNDATION_CALCULATOR_NOTICE, FOUNDATION_NOTICE, QUOTE_CHOICES } from '@/lib/quoteSummary';
import { track } from '@/lib/analytics';
import { calculateFoundation, DEFAULT_FOUNDATION, foundationShoppingList, type FoundationOptions } from '@/lib/foundation';

/* ------------------------------------------------------------------ */
/* Wspólne                                                             */
/* ------------------------------------------------------------------ */

function Dialog({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  if (typeof document === 'undefined') return null;
  // Okno renderowane w <body> – kolor motywu przenosimy z kontenera konfiguratora.
  const theme = getComputedStyle(document.querySelector('.garage-configurator') || document.documentElement).getPropertyValue('--theme').trim() || '#e30613';
  return createPortal(<div style={{ '--theme': theme } as CSSProperties} className="fixed inset-0 z-[10000] flex items-end justify-center bg-zinc-950/60 p-0 backdrop-blur-sm md:items-center md:p-6" onClick={onClose}>
    <div role="dialog" aria-modal="true" aria-label={title} onClick={event => event.stopPropagation()}
      className={`max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl md:rounded-3xl md:p-7 ${wide ? 'md:max-w-3xl' : 'md:max-w-md'}`}>
      <div className="mb-4 flex items-start justify-between gap-4">
        <h2 className="text-lg font-black text-zinc-900 md:text-xl">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Zamknij" className="rounded-full p-2 text-zinc-500 hover:bg-zinc-100"><X size={20} /></button>
      </div>
      {children}
    </div>
  </div>, document.body);
}

const formatPrice = (value: number) => new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 }).format(value) + ' zł';
const fitColor: Record<FitLevel, string> = { ok: 'text-emerald-600', tight: 'text-amber-600', no: 'text-red-600' };
const fitDot: Record<FitLevel, string> = { ok: 'bg-emerald-500', tight: 'bg-amber-500', no: 'bg-red-500' };

/* ------------------------------------------------------------------ */
/* Gotowe układy + powierzchnia                                        */
/* ------------------------------------------------------------------ */

export function QuickStartCard({ config, setConfig, isReadOnly, onFoundation, onVisualize }: { config: GarageConfig; setConfig: (next: GarageConfig) => void; isReadOnly: boolean; onFoundation?: () => void; onVisualize?: () => void }) {
  const facts = useMemo(() => getGarageFacts(config), [config]);
  const [open, setOpen] = useState(true);
  const [pending, setPending] = useState<(typeof GARAGE_PRESETS)[number] | null>(null);
  const confirmPreset = pending && <PresetConfirm label={pending.label} hint={pending.hint}
    onCancel={() => setPending(null)}
    onConfirm={() => { setConfig(pending.apply(config, uuidv4)); setPending(null); }} />;
  return <section className="mb-4 overflow-hidden rounded-2xl border border-zinc-100 bg-zinc-50 shadow-sm">
    <button type="button" onClick={() => setOpen(value => !value)} className="flex w-full items-center justify-between gap-3 p-4 text-left md:p-5">
      <span className="flex items-center gap-2 text-base font-black text-zinc-900"><LayoutTemplate size={20} className="text-[var(--theme)]" />Szybki start</span>
      <span className="text-xs font-bold text-zinc-500">{facts.builtArea.toLocaleString('pl-PL')} m² · {facts.carSpaces} {facts.carSpaces === 1 ? 'miejsce' : facts.carSpaces >= 2 && facts.carSpaces <= 4 ? 'miejsca' : 'miejsc'} na auto</span>
    </button>
    {open && <div className="space-y-4 border-t border-zinc-100 bg-white p-4 md:p-5">
      {!isReadOnly && <div>
        <p className="mb-2 text-[11px] font-black uppercase tracking-[0.14em] text-zinc-500">Gotowe układy</p>
        <div className="grid grid-cols-2 gap-2">
          {GARAGE_PRESETS.map(preset => <button key={preset.id} type="button"
            onClick={() => setPending(preset)}
            className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-left transition-colors hover:border-[var(--theme)] hover:bg-white">
            <span className="block text-sm font-black text-zinc-900">{preset.label}</span>
            <span className="block text-[11px] font-semibold text-zinc-500">{preset.hint}</span>
          </button>)}
        </div>
      </div>}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-zinc-50 p-3"><p className="text-[10px] font-black uppercase tracking-wider text-zinc-500">Powierzchnia zabudowy</p><p className="text-xl font-black text-zinc-900">{facts.builtArea.toLocaleString('pl-PL')} m²</p>{facts.builtArea !== facts.garageArea && <p className="text-[11px] text-zinc-500">w tym garaż {facts.garageArea.toLocaleString('pl-PL')} m²</p>}</div>
        <div className="rounded-xl bg-zinc-50 p-3"><p className="text-[10px] font-black uppercase tracking-wider text-zinc-500">Miejsca na auta</p><p className="text-xl font-black text-zinc-900">{facts.carSpaces}</p><p className="text-[11px] text-zinc-500">bramy od 230 cm i wiaty</p></div>
      </div>
      <p className={`flex gap-2 rounded-xl p-3 text-[12px] leading-relaxed ${facts.over35 ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900'}`}>
        <Info size={16} className="mt-0.5 shrink-0" />
        <span>{facts.over35
          ? 'Powyżej 35 m² powierzchni zabudowy garaż zwykle wymaga pozwolenia na budowę.'
          : 'Wolnostojący, parterowy garaż do 35 m² powierzchni zabudowy zwykle wymaga tylko zgłoszenia.'} Warunki (m.in. liczba obiektów na działce, odległości od granicy) potwierdź w starostwie lub urzędzie miasta.</span>
      </p>
      {onVisualize && <button type="button" onClick={onVisualize} className="flex w-full items-center justify-between gap-3 rounded-xl bg-[var(--theme)] px-4 py-3 text-left text-white shadow-sm transition hover:brightness-110">
        <span className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/20"><Sparkles size={18} /></span><span><span className="block text-sm font-black">Przygotuj wizualizację</span><span className="block text-[11px] font-semibold text-white/85">widoki z każdej strony, wymiary i rzuty w PDF</span></span></span>
        <span className="text-lg font-black">›</span>
      </button>}
      {onFoundation && <button type="button" onClick={onFoundation} className="flex w-full items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white px-4 py-3 text-left transition-colors hover:border-[var(--theme)]">
        <span className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-100 text-zinc-700"><Layers3 size={18} /></span><span><span className="block text-sm font-black text-zinc-900">Policz fundament</span><span className="block text-[11px] font-semibold text-zinc-500">poglądowo – fundament wykonujesz we własnym zakresie</span></span></span>
        <span className="text-lg font-black text-[var(--theme)]">›</span>
      </button>}
    </div>}
    {confirmPreset}
  </section>;
}

function PresetConfirm({ label, hint, onCancel, onConfirm }: { label: string; hint: string; onCancel: () => void; onConfirm: () => void }) {
  return <Dialog title={`Układ „${label}”`} onClose={onCancel}>
    <div className="mb-5 flex items-center gap-3 rounded-2xl bg-zinc-50 p-4">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--theme)] text-white"><LayoutTemplate size={22} /></span>
      <div><p className="text-sm font-black text-zinc-900">{label}</p><p className="text-xs font-semibold text-zinc-500">{hint}</p></div>
    </div>
    <p className="mb-5 text-sm leading-relaxed text-zinc-600">Wymiary, bramy, drzwi i okna zostaną ustawione według tego układu. Wybrane kolory i materiał pozostaną bez zmian.</p>
    <div className="flex flex-col-reverse gap-2 sm:flex-row">
      <button type="button" onClick={onCancel} className="flex-1 rounded-xl border border-zinc-300 py-3 text-sm font-bold text-zinc-800 hover:bg-zinc-50">Anuluj</button>
      <button type="button" autoFocus onClick={onConfirm} className="flex-1 rounded-xl bg-[var(--theme)] py-3 text-sm font-bold text-white shadow-sm hover:brightness-110">Zastosuj układ</button>
    </div>
  </Dialog>;
}

/* ------------------------------------------------------------------ */
/* Auto w garażu                                                       */
/* ------------------------------------------------------------------ */

export function CarFitBadge({ config, carType }: { config: GarageConfig; carType: CarType }) {
  const fit = getCarFit(config, carType);
  const car = CAR_SPECS[carType];
  return <div className="pointer-events-auto max-w-[min(100%,20rem)] rounded-2xl border border-zinc-200 bg-white/95 p-3 shadow-xl backdrop-blur">
    <p className={`text-[13px] font-black ${fitColor[fit.level]}`}>
      {fit.level === 'ok' ? 'Auto się mieści' : fit.level === 'tight' ? 'Mieści się, ale ciasno' : 'Auto się nie mieści'}
    </p>
    <p className="mb-1.5 text-[11px] font-semibold text-zinc-500">{car.label} {(car.length / 100).toLocaleString('pl-PL')} × {(car.width / 100).toLocaleString('pl-PL')} m</p>
    <ul className="space-y-1">
      {fit.lines.map(line => <li key={line.text} className="flex items-center gap-2 text-[11.5px] font-semibold text-zinc-700"><span className={`h-2 w-2 shrink-0 rounded-full ${fitDot[line.level]}`} />{line.text}</li>)}
    </ul>
  </div>;
}

/* ------------------------------------------------------------------ */
/* Udostępnianie                                                       */
/* ------------------------------------------------------------------ */

export function ShareDialog({ config, pageUrl, productType, onClose }: { config: GarageConfig; pageUrl: string; productType: string; onClose: () => void }) {
  const [url, setUrl] = useState('');
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const code = await encodeShareConfig(config);
        const link = buildShareUrl(pageUrl, productType, code);
        const QRCode = await import('qrcode');
        const image = await QRCode.toDataURL(link, { errorCorrectionLevel: 'L', margin: 1, width: 360 });
        if (!cancelled) { setUrl(link); setQr(image); }
      } catch {
        if (!cancelled) setError('Nie udało się przygotować linku. Spróbuj ponownie.');
      }
    })();
    return () => { cancelled = true; };
  }, [config, pageUrl, productType]);

  const copy = async () => {
    try { await navigator.clipboard.writeText(url); }
    catch {
      const field = document.getElementById('share-link-field') as HTMLInputElement | null;
      field?.select();
      document.execCommand('copy');
    }
    setCopied(true);
    track('share', 'link', true);
    window.setTimeout(() => setCopied(false), 2000);
  };
  const share = async () => {
    track('share', 'system', true);
    try { await navigator.share({ title: 'Mój projekt garażu', text: 'Zobacz mój projekt garażu', url }); } catch { /* anulowano */ }
  };
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return <Dialog title="Udostępnij projekt" onClose={onClose}>
    <p className="mb-4 text-sm text-zinc-600">Link otwiera dokładnie ten garaż w konfiguratorze. Można go dalej zmieniać – Twój projekt pozostaje bez zmian.</p>
    {error && <p className="mb-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
    {!url && !error && <div className="flex h-40 items-center justify-center"><div className="h-8 w-8 animate-spin rounded-full border-4 border-[var(--theme)] border-t-transparent" /></div>}
    {url && <>
      <div className="mb-3 flex gap-2">
        <input id="share-link-field" readOnly value={url} onFocus={event => event.currentTarget.select()} className="min-w-0 flex-1 rounded-xl border border-zinc-300 bg-zinc-50 px-3 py-2.5 text-xs text-zinc-700" />
        <button type="button" onClick={copy} className="flex shrink-0 items-center gap-1.5 rounded-xl bg-zinc-900 px-3 py-2.5 text-sm font-bold text-white">{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? 'Skopiowano' : 'Kopiuj'}</button>
      </div>
      {canShare && <button type="button" onClick={share} className="mb-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--theme)] py-3 text-sm font-bold text-white"><Share2 size={16} />Wyślij przez telefon</button>}
      <div className="flex flex-col items-center rounded-2xl bg-zinc-50 p-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={qr} alt="Kod QR z linkiem do projektu" className="h-44 w-44 rounded-lg bg-white p-1" />
        <p className="mt-2 text-center text-xs text-zinc-500">Zeskanuj telefonem, aby otworzyć projekt</p>
      </div>
    </>}
  </Dialog>;
}

/* ------------------------------------------------------------------ */
/* Porównanie wariantów                                                */
/* ------------------------------------------------------------------ */

export interface SavedVariant { config: GarageConfig; image: string; price: number; savedAt: number }

const roofLabels: Record<string, string> = {
  'dual-slope': 'Dwuspadowy prawo–lewo', 'dual-slope-front-back': 'Dwuspadowy przód–tył',
  'slope-front': 'Spad w przód', 'slope-back': 'Spad w tył', 'slope-left': 'Spad w lewo', 'slope-right': 'Spad w prawo',
};
const gateLabels: Record<string, string> = { 'up-and-over': 'uchylna', swing: 'dwuskrzydłowa', sectional: 'segmentowa' };

function describe(config: GarageConfig, colorLabel: (id?: string) => string) {
  const layout = getAssemblyLayout(config);
  const units = [layout.first, ...(layout.second ? [layout.second] : [])];
  const gates = units.flatMap(unit => unit.elements.filter(el => el.type === 'gate')).map(el => `${gateLabels[el.gateType || ''] || 'brama'} ${el.width}×${el.height}`);
  const others = units.flatMap(unit => unit.elements.filter(el => el.type !== 'gate'));
  const carports = units.map(unit => getCarportLayout(unit)).reduce((sum, sides) => sum + sides.left + sides.right, 0) + (layout.second ? layout.gap : 0);
  return [
    ['Wymiary', `${layout.width} × ${layout.length} cm, H ${layout.height} cm`],
    ['Dach', roofLabels[config.roofType] || config.roofType],
    ['Materiał', config.buildingMaterial === 'pir' ? 'Płyta warstwowa PIR' : 'Blacha'],
    ['Kolor ścian', colorLabel(config.wallColor)],
    ['Kolor bram', colorLabel(config.gateColor)],
    ['Bramy', gates.join(', ') || 'brak'],
    ['Drzwi, okna, świetliki', others.length ? String(others.length) : 'brak'],
    ['Wiata', carports ? `${carports} cm` : 'brak'],
  ];
}

export function CompareDialog({ variant, current, colors, onClose, onRestore, onSave, showPrices = true }: {
  showPrices?: boolean;
  variant: SavedVariant | null; current: SavedVariant; colors: { id: string; label?: string }[];
  onClose: () => void; onRestore: () => void; onSave: () => void;
}) {
  const colorLabel = (id?: string) => colors.find(color => color.id === id)?.label || id || '—';
  if (!variant) {
    return <Dialog title="Porównaj warianty" onClose={onClose}>
      <p className="mb-4 text-sm text-zinc-600">Zapamiętaj obecny projekt jako wariant A, a potem zmieniaj go dowolnie (np. kolor, wiata, bramy). W każdej chwili zobaczysz oba warianty obok siebie z cenami.</p>
      <button type="button" onClick={onSave} className="w-full rounded-xl bg-[var(--theme)] py-3 text-sm font-bold text-white">Zapamiętaj jako wariant A</button>
    </Dialog>;
  }
  const a = describe(variant.config, colorLabel), b = describe(current.config, colorLabel);
  const diff = current.price - variant.price;
  return <Dialog title="Porównanie wariantów" onClose={onClose} wide>
    <div className="grid grid-cols-2 gap-3">
      {[['Wariant A (zapamiętany)', variant], ['Wariant B (obecny)', current]].map(([label, item]) => {
        const v = item as SavedVariant;
        return <div key={label as string} className="min-w-0">
          <p className="mb-1.5 text-[11px] font-black uppercase tracking-wider text-zinc-500">{label as string}</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {v.image ? <img src={v.image} alt={label as string} className="aspect-[4/3] w-full rounded-xl bg-zinc-100 object-cover" /> : <div className="aspect-[4/3] w-full rounded-xl bg-zinc-100" />}
          {showPrices && <p className="mt-2 text-xl font-black text-zinc-900 md:text-2xl">{formatPrice(v.price)}</p>}
        </div>;
      })}
    </div>
    {showPrices && <p className={`mt-2 text-sm font-bold ${diff > 0 ? 'text-amber-700' : diff < 0 ? 'text-emerald-700' : 'text-zinc-500'}`}>
      {diff === 0 ? 'Oba warianty mają tę samą cenę.' : `Wariant B jest ${diff > 0 ? 'droższy' : 'tańszy'} o ${formatPrice(Math.abs(diff))}.`}
    </p>}
    <div className="mt-4 overflow-hidden rounded-xl border border-zinc-200">
      {a.map(([label, valueA], index) => {
        const valueB = b[index][1];
        const changed = valueA !== valueB;
        return <div key={label} className={`grid grid-cols-[7rem_1fr_1fr] gap-2 border-b border-zinc-100 px-3 py-2 text-[12px] last:border-0 md:grid-cols-[10rem_1fr_1fr] ${changed ? 'bg-amber-50' : ''}`}>
          <span className="font-bold text-zinc-500">{label}</span>
          <span className="min-w-0 break-words text-zinc-800">{valueA}</span>
          <span className={`min-w-0 break-words ${changed ? 'font-bold text-zinc-900' : 'text-zinc-800'}`}>{valueB}</span>
        </div>;
      })}
    </div>
    <p className="mt-2 text-[11px] text-zinc-500">Ceny orientacyjne według cennika konfiguratora. Różnice zaznaczono na żółto.</p>
    <div className="mt-4 flex flex-col gap-2 md:flex-row">
      <button type="button" onClick={onRestore} className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-zinc-300 py-3 text-sm font-bold text-zinc-800"><RotateCcw size={16} />Wróć do wariantu A</button>
      <button type="button" onClick={onSave} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-zinc-900 py-3 text-sm font-bold text-white"><Link2 size={16} />Zapamiętaj obecny jako A</button>
    </div>
  </Dialog>;
}

/* ------------------------------------------------------------------ */
/* Kalkulator fundamentu                                               */
/* ------------------------------------------------------------------ */

const FOUNDATION_KEY = 'garage-foundation-options';

function Segmented<T extends string | number>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return <div className="flex gap-1 rounded-xl bg-zinc-100 p-1">
    {options.map(option => <button key={String(option.value)} type="button" onClick={() => onChange(option.value)}
      className={`flex-1 rounded-lg px-2 py-2 text-[12px] font-bold transition-colors ${value === option.value ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-500 hover:text-zinc-800'}`}>{option.label}</button>)}
  </div>;
}

export function FoundationDialog({ config, onClose }: { config: GarageConfig; onClose: () => void }) {
  const [options, setOptions] = useState<FoundationOptions>(() => {
    try { return { ...DEFAULT_FOUNDATION, ...JSON.parse(localStorage.getItem(FOUNDATION_KEY) || '{}') }; } catch { return DEFAULT_FOUNDATION; }
  });
  const [copied, setCopied] = useState(false);
  useEffect(() => { try { localStorage.setItem(FOUNDATION_KEY, JSON.stringify(options)); } catch { /* brak pamięci */ } }, [options]);
  const result = useMemo(() => calculateFoundation(config, options), [config, options]);
  const set = <K extends keyof FoundationOptions>(key: K, value: FoundationOptions[K]) => setOptions(current => ({ ...current, [key]: value }));
  const copy = async () => {
    const text = foundationShoppingList(result, options);
    try { await navigator.clipboard.writeText(text); } catch {
      const area = document.createElement('textarea'); area.value = text; document.body.appendChild(area); area.select(); document.execCommand('copy'); area.remove();
    }
    setCopied(true); window.setTimeout(() => setCopied(false), 2000);
  };
  const fmt = (value: number, digits = 1) => value.toLocaleString('pl-PL', { maximumFractionDigits: digits });

  return <Dialog title="Kalkulator fundamentu" onClose={onClose} wide>
    <p className="mb-4 flex gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-[12.5px] font-semibold leading-relaxed text-red-800"><Info size={16} className="mt-0.5 shrink-0" />
      <span>{FOUNDATION_NOTICE} {FOUNDATION_CALCULATOR_NOTICE}</span>
    </p>
    <div className="grid gap-5 md:grid-cols-[1fr_1.1fr]">
      <div className="space-y-4">
        <div>
          <p className="mb-1.5 text-[11px] font-black uppercase tracking-wider text-zinc-500">Pod garażem</p>
          <Segmented value={options.garage} onChange={value => set('garage', value)} options={[{ value: 'slab', label: 'Płyta betonowa' }, { value: 'strip', label: 'Ława obwodowa' }]} />
        </div>
        {(options.garage === 'slab' || options.carport === 'slab') && <div>
          <p className="mb-1.5 text-[11px] font-black uppercase tracking-wider text-zinc-500">Grubość płyty</p>
          <Segmented value={options.slabThickness} onChange={value => set('slabThickness', value)} options={[10, 12, 15, 20].map(v => ({ value: v, label: `${v} cm` }))} />
        </div>}
        {result.hasCarport && <div>
          <p className="mb-1.5 text-[11px] font-black uppercase tracking-wider text-zinc-500">Pod wiatą</p>
          <Segmented value={options.carport} onChange={value => set('carport', value)} options={[{ value: 'paving', label: 'Kostka' }, { value: 'footings', label: 'Stopy' }, { value: 'slab', label: 'Płyta' }]} />
        </div>}
        <label className="block">
          <span className="mb-1.5 block text-[11px] font-black uppercase tracking-wider text-zinc-500">Cena betonu C20/25</span>
          <span className="flex items-center gap-2 rounded-xl border border-zinc-300 bg-white px-3 py-2 focus-within:border-[var(--theme)]">
            <input type="number" inputMode="numeric" min={200} max={1000} step={10} value={options.concretePrice}
              onChange={event => set('concretePrice', Math.min(1000, Math.max(0, Number(event.target.value) || 0)))}
              className="w-full bg-transparent text-sm font-bold text-zinc-900 outline-none" />
            <span className="shrink-0 text-xs font-bold text-zinc-500">zł/m³</span>
          </span>
          <span className="mt-1 block text-[11px] text-zinc-500">Zwykle ok. 390–470 zł/m³ bez transportu – zależy od regionu.</span>
        </label>
      </div>

      <div className="rounded-2xl bg-zinc-50 p-4">
        <div className="mb-3 grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-white p-3 shadow-sm"><p className="text-[10px] font-black uppercase tracking-wider text-zinc-500">Beton razem</p><p className="text-2xl font-black text-zinc-900">{fmt(result.concrete)} m³</p><p className="text-[11px] text-zinc-500">z 5% zapasu · {result.trucks} {result.trucks === 1 ? 'gruszka' : 'gruszki'}</p></div>
          <div className="rounded-xl bg-white p-3 shadow-sm"><p className="text-[10px] font-black uppercase tracking-wider text-zinc-500">Koszt betonu</p><p className="text-2xl font-black text-[var(--theme)]">≈ {formatPrice(result.cost)}</p><p className="text-[11px] text-zinc-500">bez transportu i robocizny</p></div>
        </div>
        <ul className="divide-y divide-zinc-200 text-[12.5px]">
          {result.lines.map(line => <li key={line.label} className="flex justify-between gap-3 py-2"><span><b className="text-zinc-900">{line.label}</b><br /><span className="text-zinc-500">{line.detail}</span></span><span className="shrink-0 font-bold text-zinc-800">{fmt(line.concrete, 2)} m³</span></li>)}
          {result.slabArea > 0 && <>
            <li className="flex justify-between gap-3 py-2"><span className="text-zinc-700">Siatka Ø6 15×15 (arkusz 5×2,15 m)</span><b className="shrink-0">{result.meshSheets} szt.</b></li>
            <li className="flex justify-between gap-3 py-2"><span className="text-zinc-700">Podsypka zagęszczona 15 cm</span><b className="shrink-0">≈ {fmt(result.gravelTons)} t</b></li>
            <li className="flex justify-between gap-3 py-2"><span className="text-zinc-700">Folia PE pod płytę</span><b className="shrink-0">≈ {result.foilArea} m²</b></li>
          </>}
          {result.pavingArea > 0 && <li className="flex justify-between gap-3 py-2"><span className="text-zinc-700">Kostka pod wiatą</span><b className="shrink-0">≈ {fmt(result.pavingArea)} m²</b></li>}
        </ul>
        <button type="button" onClick={copy} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 py-3 text-sm font-bold text-white">{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? 'Skopiowano listę' : 'Kopiuj listę materiałów'}</button>
      </div>
    </div>
    <p className="mt-4 flex gap-2 rounded-xl bg-amber-50 p-3 text-[12px] leading-relaxed text-amber-900"><Info size={16} className="mt-0.5 shrink-0" />
      <span>Wyliczenie orientacyjne – nie wpływa na cenę garażu. Rodzaj, grubość i zbrojenie fundamentu dobierz z wykonawcą, zależnie od gruntu i obciążenia. {options.garage === 'slab' ? 'Płyta powinna być wypoziomowana, a garaż przykotwiony do podłoża.' : 'Przy ławie posadzkę wewnątrz wykonuje się osobno (np. kostka lub wylewka).'}</span>
    </p>
  </Dialog>;
}

/* ------------------------------------------------------------------ */
/* Wizualizacja (postęp i wynik)                                       */
/* ------------------------------------------------------------------ */

export interface VisualizationState {
  status: 'choose' | 'working' | 'pdf' | 'done' | 'error';
  mode?: 'fast' | 'photo';
  realistic?: boolean;
  done: number;
  total: number;
  shots: { id: string; title: string; image: string }[];
  blob?: Blob;
}

export function VisualizationDialog({ state, onClose, onDownload, onRetry, onChoose, onCancel, lowPower = false }: {
  state: VisualizationState; onClose: () => void; onDownload: () => void; onRetry: () => void;
  onChoose: (mode: 'fast' | 'photo') => void; onCancel: () => void; lowPower?: boolean;
}) {
  const busy = state.status === 'working' || state.status === 'pdf';
  const percent = state.status === 'pdf' ? 100 : Math.round(state.done / Math.max(1, state.total) * 100);
  const photo = state.mode === 'photo';
  const option = 'flex w-full items-start gap-3 rounded-2xl border-2 p-4 text-left transition-colors';
  return <Dialog title="Wizualizacja garażu" onClose={busy ? () => undefined : onClose} wide>
    {state.status === 'choose' && <div className="space-y-3">
      <p className="text-sm text-zinc-600">Dokument PDF z widokami z każdej strony, widokiem z góry i rzutami z wymiarami. Wybierz jakość widoków:</p>
      <button type="button" onClick={() => onChoose('fast')} className={`${option} border-zinc-200 hover:border-[var(--theme)]`}>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700"><Zap size={20} /></span>
        <span><span className="block text-sm font-black text-zinc-900">Szybka <span className="font-semibold text-zinc-500">· kilka sekund</span></span>
          <span className="block text-[12px] text-zinc-600">Wyraźne widoki z cieniami – dobre do szybkiego pokazania projektu. Działa na każdym urządzeniu.</span></span>
      </button>
      <button type="button" onClick={() => onChoose('photo')} className={`${option} border-[var(--theme)] bg-[color-mix(in_srgb,var(--theme)_6%,white)] hover:brightness-[0.98]`}>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--theme)] text-white"><Camera size={20} /></span>
        <span><span className="block text-sm font-black text-zinc-900">Fotorealistyczna <span className="font-semibold text-zinc-500">· ok. {lowPower ? '2–3 minut' : '1–2 minut'}</span></span>
          <span className="block text-[12px] text-zinc-600">Dwa widoki jak zdjęcie z aparatu: światło liczone fizycznie, prawdziwe cienie i odbicia. Komputer pozostaje używalny, a render można przerwać.</span>
          {lowPower && <span className="mt-1 block text-[11px] font-semibold text-amber-700">Na tym urządzeniu może to potrwać dłużej – najlepiej użyć komputera.</span>}</span>
      </button>
    </div>}
    {busy && <div className="py-4">
      <div className="mb-3 flex items-center gap-3">
        <div className="h-7 w-7 shrink-0 animate-spin rounded-full border-[3px] border-[var(--theme)] border-t-transparent" />
        <p className="text-sm font-bold text-zinc-800">{state.status === 'pdf' ? 'Składam dokument PDF z rzutami i wymiarami…' : state.realistic ? `Renderuję fotorealistycznie: ujęcie ${Math.min(state.total, Math.floor(state.done) + 1)} z ${state.total}` : `Renderuję ujęcia: ${Math.floor(state.done)} z ${state.total}`}</p>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-zinc-100"><div className="h-full rounded-full bg-[var(--theme)] transition-all duration-300" style={{ width: `${percent}%` }} /></div>
      <p className="mt-3 text-xs text-zinc-500">{photo ? 'Światło liczone fizycznie (jak w programach do wizualizacji): niebo, słońce, cienie i odbicia. Pierwsze użycie trwa trochę dłużej – przeglądarka przygotowuje silnik. Nie zamykaj strony.' : 'Przygotowuję widoki z każdej strony, z góry i rzuty techniczne. To potrwa kilka sekund – nie zamykaj strony.'}</p>
      {state.status === 'working' && <button type="button" onClick={onCancel} className="mt-4 w-full rounded-xl border border-zinc-300 py-2.5 text-sm font-bold text-zinc-800 hover:bg-zinc-50">Przerwij</button>}
    </div>}
    {state.status === 'error' && <div className="space-y-4">
      <p className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">Nie udało się przygotować wizualizacji. Spróbuj ponownie – jeśli problem się powtórzy, odśwież stronę.</p>
      <button type="button" onClick={onRetry} className="w-full rounded-xl bg-[var(--theme)] py-3 text-sm font-bold text-white">Spróbuj ponownie</button>
    </div>}
    {state.status === 'done' && <div>
      <p className="mb-3 text-sm text-zinc-600">Dokument został pobrany: realistyczne widoki z każdej strony z wymiarami, widok z góry oraz rzuty techniczne.</p>
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {state.shots.map((shot, index) => <figure key={shot.id} className={`overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 ${index === 0 ? 'col-span-2 row-span-2' : ''}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shot.image} alt={shot.title} className="aspect-video w-full object-cover" />
          <figcaption className="px-2 py-1.5 text-[11px] font-bold text-zinc-700">{shot.title}</figcaption>
        </figure>)}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="button" onClick={onClose} className="flex-1 rounded-xl border border-zinc-300 py-3 text-sm font-bold text-zinc-800 hover:bg-zinc-50">Zamknij</button>
        <button type="button" onClick={onDownload} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--theme)] py-3 text-sm font-bold text-white"><Download size={16} />Pobierz PDF ponownie</button>
      </div>
    </div>}
  </Dialog>;
}

/* ------------------------------------------------------------------ */
/* Zapytanie o wycenę                                                  */
/* ------------------------------------------------------------------ */

export interface QuoteDraft {
  name: string; phone: string; email: string;
  street: string; postalCode: string; city: string;
  notes: string; consent: boolean; website: string;
  surface: string; slab: string; installDate: string; smsConsent: boolean;
}
export const EMPTY_QUOTE_DRAFT: QuoteDraft = { name: '', phone: '', email: '', street: '', postalCode: '', city: '', notes: '', consent: false, website: '', surface: '', slab: '', installDate: '', smsConsent: false };

export interface QuoteState {
  status: 'form' | 'sending' | 'done' | 'error';
  step?: string;
  progress?: number;
  message?: string;
}

export function QuoteDialog({ state, draft, setDraft, onSubmit, onClose }: {
  state: QuoteState; draft: QuoteDraft; setDraft: (next: QuoteDraft) => void;
  onSubmit: () => void; onClose: () => void;
}) {
  const busy = state.status === 'sending';
  const [touched, setTouched] = useState(false);
  const set = (key: keyof QuoteDraft) => (event: { target: { value: string } }) => setDraft({ ...draft, [key]: event.target.value });
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim());
  const phoneOk = draft.phone.replace(/\D/g, '').length >= 9;
  const postalOk = /^\d{2}-?\d{3}$/.test(draft.postalCode.trim());
  const missing = {
    name: !draft.name.trim(), phone: !phoneOk, email: !emailOk,
    street: !draft.street.trim(), postalCode: !postalOk, city: !draft.city.trim(), consent: !draft.consent,
  };
  const valid = !Object.values(missing).some(Boolean);
  const field = 'mt-1 w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-zinc-900 outline-none focus:border-[var(--theme)] focus:ring-2 focus:ring-[var(--theme)]/20';
  const border = (bad: boolean) => touched && bad ? 'border-red-400' : 'border-zinc-300';
  const label = 'block text-xs font-bold text-zinc-700';
  const submit = (event: { preventDefault: () => void }) => {
    event.preventDefault();
    setTouched(true);
    if (valid && !busy) onSubmit();
  };

  return <Dialog title="Poproś o wycenę" onClose={busy ? () => undefined : onClose}>
    {state.status === 'done' ? <div className="py-2 text-center">
      <span className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><Check size={28} /></span>
      <p className="text-base font-black text-zinc-900">Dziękujemy! Zapytanie zostało wysłane.</p>
      <p className="mt-2 text-sm text-zinc-600">Otrzymaliśmy Twój projekt z wizualizacją i wymiarami. Na Twój e-mail wysłaliśmy potwierdzenie z wizualizacją. Przygotujemy wycenę i skontaktujemy się telefonicznie lub e-mailem.</p>
      <button type="button" onClick={onClose} className="mt-5 w-full rounded-xl bg-[var(--theme)] py-3 text-sm font-bold text-white">Zamknij</button>
    </div> : busy ? <div className="py-4">
      <div className="mb-3 flex items-center gap-3">
        <div className="h-7 w-7 shrink-0 animate-spin rounded-full border-[3px] border-[var(--theme)] border-t-transparent" />
        <p className="text-sm font-bold text-zinc-800">{state.step || 'Wysyłam zapytanie…'}</p>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-zinc-100"><div className="h-full rounded-full bg-[var(--theme)] transition-all duration-300" style={{ width: `${Math.round((state.progress || 0) * 100)}%` }} /></div>
      <p className="mt-3 text-xs text-zinc-500">Dołączamy wizualizację z każdej strony, wymiary i rzuty. Nie zamykaj strony.</p>
    </div> : <form onSubmit={submit} noValidate className="space-y-3">
      <p className="text-sm text-zinc-600">Wyślij nam swój projekt – dołączymy do niego wizualizację i wymiary. Przygotujemy wycenę z montażem i odezwiemy się najszybciej, jak to możliwe.</p>
      <p className="flex gap-2 rounded-xl bg-amber-50 p-3 text-xs font-semibold leading-relaxed text-amber-900"><Info size={15} className="mt-0.5 shrink-0" /><span>{FOUNDATION_NOTICE}</span></p>
      {state.status === 'error' && <p className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{state.message || 'Nie udało się wysłać zapytania. Spróbuj ponownie.'}</p>}
      <label className={label}>Imię i nazwisko *<input autoComplete="name" value={draft.name} onChange={set('name')} maxLength={120} className={`${field} ${border(missing.name)}`} /></label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className={label}>Telefon *<input type="tel" autoComplete="tel" inputMode="tel" value={draft.phone} onChange={set('phone')} maxLength={40} className={`${field} ${border(missing.phone)}`} /></label>
        <label className={label}>E-mail *<input type="email" autoComplete="email" inputMode="email" value={draft.email} onChange={set('email')} maxLength={160} className={`${field} ${border(missing.email)}`} /></label>
      </div>
      <p className="pt-1 text-[11px] font-black uppercase tracking-[0.14em] text-zinc-500">Adres montażu</p>
      <label className={label}>Ulica i numer (lub nr działki) *<input autoComplete="street-address" value={draft.street} onChange={set('street')} maxLength={160} className={`${field} ${border(missing.street)}`} /></label>
      <div className="grid grid-cols-[7.5rem_1fr] gap-3">
        <label className={label}>Kod pocztowy *<input autoComplete="postal-code" inputMode="numeric" placeholder="00-000" value={draft.postalCode} onChange={set('postalCode')} maxLength={6} className={`${field} ${border(missing.postalCode)}`} /></label>
        <label className={label}>Miejscowość *<input autoComplete="address-level2" value={draft.city} onChange={set('city')} maxLength={80} className={`${field} ${border(missing.city)}`} /></label>
      </div>
      <p className="pt-1 text-[11px] font-black uppercase tracking-[0.14em] text-zinc-500">Miejsce i termin (opcjonalnie)</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className={label}>Rodzaj podłoża<select value={draft.surface} onChange={set('surface')} className={`${field} border-zinc-300`}>
          <option value="">Wybierz…</option>
          {Object.entries(QUOTE_CHOICES.surface).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select></label>
        <label className={label}>Czy jest wylewka?<select value={draft.slab} onChange={set('slab')} className={`${field} border-zinc-300`}>
          <option value="">Wybierz…</option>
          {Object.entries(QUOTE_CHOICES.slab).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select></label>
      </div>
      <label className={label}>Planowany termin montażu<select value={draft.installDate} onChange={set('installDate')} className={`${field} border-zinc-300`}>
        <option value="">Wybierz…</option>
        {Object.entries(QUOTE_CHOICES.installDate).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select></label>
      <label className={label}>Uwagi (opcjonalnie)<textarea value={draft.notes} onChange={set('notes')} maxLength={3000} rows={3} placeholder="Np. dojazd, wymiary działki, dodatkowe pytania" className={`${field} border-zinc-300 resize-y`} /></label>
      {/* Pole-pułapka na boty – niewidoczne dla ludzi. */}
      <input tabIndex={-1} autoComplete="off" aria-hidden="true" value={draft.website} onChange={set('website')} className="absolute -left-[9999px] h-0 w-0 opacity-0" />
      <label className={`flex items-start gap-2.5 rounded-xl p-2 text-xs text-zinc-600 ${touched && missing.consent ? 'bg-red-50' : ''}`}>
        <input type="checkbox" checked={draft.consent} onChange={event => setDraft({ ...draft, consent: event.target.checked })} className="mt-0.5 h-4 w-4 shrink-0 rounded border-zinc-300 text-[var(--theme)]" />
        <span>Wyrażam zgodę na przetwarzanie moich danych w celu przygotowania wyceny i kontaktu w tej sprawie. Administratorem danych jest E-PROM Sp. z o.o. Szczegóły w <a href={legalUrls().privacy} target="_blank" rel="noopener" className="font-bold text-[var(--theme)] underline">polityce prywatności</a>. *</span>
      </label>
      <label className="flex items-start gap-2.5 rounded-xl p-2 text-xs text-zinc-600">
        <input type="checkbox" checked={draft.smsConsent} onChange={event => setDraft({ ...draft, smsConsent: event.target.checked })} className="mt-0.5 h-4 w-4 shrink-0 rounded border-zinc-300 text-[var(--theme)]" />
        <span>Zgadzam się na kontakt SMS w sprawie wyceny i terminu montażu (opcjonalnie).</span>
      </label>
      {touched && !valid && <p className="text-xs font-semibold text-red-600">Uzupełnij zaznaczone pola{missing.postalCode && draft.postalCode ? ' (kod pocztowy w formacie 00-000)' : ''}.</p>}
      <button type="submit" className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--theme)] py-3.5 text-sm font-black uppercase text-white shadow-sm hover:brightness-110">Wyślij zapytanie</button>
    </form>}
  </Dialog>;
}
