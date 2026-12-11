"use client";

import { GarageConfig, RoofType, WallFace, GarageElement, GateType, SheetProfile, CarportFace } from '@/types';
import { Home, Maximize, PaintBucket, Plus, Trash2, BoxSelect, Layers, ChevronDown, Edit2, Settings, Smartphone, Eye, FileText, Mail } from 'lucide-react';
import { isAddonAvailable, isReinforcedFrameAddon, cleanUnavailableOptions, updateGarageElement } from '@/lib/garageOptions';
import { v4 as uuidv4 } from 'uuid';
import React, { useMemo, useState, Dispatch, SetStateAction } from 'react';
import dynamic from 'next/dynamic';
import { getTrustedParentOrigin, postCheckoutToWordPress, WORDPRESS_MESSAGE_VERSION } from '@/lib/wordpressBridge';
import EditableDimension from './EditableDimension';
import { getCarportSides, getCarportSettings, withCarportSettings, getAnchoringPrice, isAnchoringAddon, getCarportSlatColor, getCarportSlatCount, setCarportSlatColors, getGateColor, type CarportSide } from '@/lib/garageExtras';
import { calculateGaragePrice } from '@/lib/garagePricing';
import { pricesVisible } from '@/lib/priceVisibility';
import { getFrontCanopy, hasSharedAssemblyRoof } from '@/lib/garageAssembly';
import RoofTypeIcon from './RoofTypeIcon';
import { GARAGE_HEIGHT_LABEL, ROOF_HEIGHT_NOTICE } from '@/lib/roofDimensions';
import { getPirPricePerM2, isPirGarage, MAX_GARAGE_WIDTH_CM, MAX_GARAGE_LENGTH_CM } from '@/lib/garageMaterial';

const OfferDialog = dynamic(() => import('@/components/OfferDialog'), { ssr: false });

interface ConfigPanelProps {
  /** Otwiera formularz „Poproś o wycenę” (gdy ceny są ukryte). */
  onRequestQuote?: () => void;
  config: GarageConfig;
  assemblyConfig?: GarageConfig;
  assemblyControls?: React.ReactNode;
  onDisableCarports?: () => void;
  outerCarportSide?: 'left' | 'right';
  setConfig: Dispatch<SetStateAction<GarageConfig>>;
  selectedWall: WallFace;
  setSelectedWall: Dispatch<SetStateAction<WallFace>>;
  appData: any;
  isGeneratingAR?: boolean;
  setIsGeneratingAR?: Dispatch<SetStateAction<boolean>>;
  isReadOnly?: boolean; 
  isOfferMode?: boolean;
  onCaptureViewsChange?: (capturing: boolean) => void;
  storeUrl?: string;
  requestARExport?: () => Promise<Blob>;
  activeDimId?: string | null;
  setActiveDimId?: Dispatch<SetStateAction<string | null>>;
}

const WOJEWODZTWA = [
  "Dolnośląskie", "Kujawsko-pomorskie", "Lubelskie", "Lubuskie", 
  "Łódzkie", "Małopolskie", "Mazowieckie", "Opolskie", 
  "Podkarpackie", "Podlaskie", "Pomorskie", "Śląskie", 
  "Świętokrzyskie", "Warmińsko-mazurskie", "Wielkopolskie", "Zachodniopomorskie"
];

function Section({ title, icon, children, defaultOpen = true }: { title: string; icon: React.ReactNode; children: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="bg-zinc-50 rounded-2xl border border-zinc-100 shadow-sm overflow-hidden mb-4">
      <button onClick={() => setOpen(!open)} className="w-full flex items-center justify-between gap-2 p-4 sm:p-5 text-left transition-colors hover:bg-zinc-100">
        <h2 className="flex items-center gap-2 font-bold text-lg text-zinc-900"><span className="text-[var(--theme)]">{icon}</span>{title}</h2>
        <ChevronDown size={20} className={`text-zinc-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="px-3 pb-4 sm:px-5 sm:pb-5 border-t border-zinc-200 pt-4">{children}</div>}
    </section>
  );
}

export default function ConfigPanel({ config, assemblyConfig, assemblyControls, onDisableCarports, outerCarportSide, setConfig, selectedWall, setSelectedWall, appData, isGeneratingAR, setIsGeneratingAR, isReadOnly = false, isOfferMode = false, onCaptureViewsChange, storeUrl, requestARExport, activeDimId, setActiveDimId, onRequestQuote }: ConfigPanelProps) {
  const [activeColorEdit, setActiveColorEdit] = useState<string | null>(null);
  // Edytor lameli wiaty: wybrana ściana i zaznaczone lamele (osobno dla lewej i prawej wiaty).
  const [slatUi, setSlatUi] = useState<Partial<Record<CarportSide, { face: CarportFace; selected: number[] }>>>({});
  const [elementError, setElementError] = useState('');
  const [region, setRegion] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isOfferOpen, setIsOfferOpen] = useState(false);
  
  const pricing = appData?.pricing || {};
  const isPir = isPirGarage(config);
  const pirPricePerM2 = getPirPricePerM2(pricing.sqm_pir_v);
  const customAddons = appData?.addons || [];
  const dbColors = appData?.colors || [];

  const groupedColors = useMemo(() => {
    const groups: Record<string, any[]> = {};
    dbColors.forEach((c: any) => {
      const groupName = c.type ? c.type.trim() : 'Inne';
      if (!groups[groupName]) {
        groups[groupName] = [];
      }
      groups[groupName].push(c);
    });
    return groups;
  }, [dbColors]);

  const getColorData = (id: string) => {
    const found = dbColors.find((c: any) => c.id === id);
    if (found) return found;
    if (id?.startsWith('#')) return { id, hex: id, label: id.toUpperCase(), texture: '' };
    return { id, hex: '#d4d4d4', label: 'Brak danych', texture: '' };
  };

  const safeNum = (val: any) => {
    const num = Number(val);
    return isNaN(num) ? 0 : num;
  };

  const orderConfig = assemblyConfig || config;
  const sharedRoof = hasSharedAssemblyRoof(orderConfig);
  const secondaryRoof = sharedRoof && outerCarportSide === 'right';
  const assemblyDisabled = Boolean(orderConfig.assembly) && appData?.features?.twoGarages === false;
  const calculatedPrice = useMemo(() => calculateGaragePrice(orderConfig, appData || {}), [orderConfig, appData]);
  // Ceny liczone jak zawsze, ale klient ich nie widzi (patrz lib/priceVisibility).
  const showPrices = pricesVisible(appData, isOfferMode);

  const updateConfig = <K extends keyof GarageConfig>(key: K, value: GarageConfig[K]) => {
    if (isReadOnly) return;
    setConfig(prev => {
      const next = { ...prev, [key]: value };
      if (key === 'buildingMaterial' && value === 'pir') {
        next.extraOptions = (prev.extraOptions || []).filter(option => option !== 'roofTile');
      }
      if (key === 'applyColorToAll' && value === true) {
        next.roofColor = prev.wallColor;
        next.gateColor = prev.wallColor;
        next.doorColor = prev.wallColor;
        next.windowColor = prev.wallColor;
        next.cornerFlashingColor = prev.wallColor;
        next.roofFlashingColor = prev.wallColor;
        next.gutterColor = prev.wallColor;
        next.carportBaseColor = prev.wallColor;
        next.carportLeft = {...prev.carportLeft, postColor:prev.wallColor};
        next.carportRight = {...prev.carportRight, postColor:prev.wallColor};
        next.elements = prev.elements.map(element => ({ ...element, color: undefined }));
      }
      return next;
    });
  };

  const handleColorSelect = (colorId: string) => {
    if (!activeColorEdit || isReadOnly) return;

    // Kolor jednej bramy (własny; wybór koloru wspólnego przywraca „jak pozostałe”).
    if (activeColorEdit.startsWith('gate:')) {
      const gateId = activeColorEdit.slice(5);
      setConfig(prev => ({ ...prev, applyColorToAll: false, elements: prev.elements.map(element => element.id !== gateId ? element : { ...element, color: colorId === prev.gateColor ? undefined : colorId }) }));
      setActiveColorEdit(null);
      return;
    }
    // Kolor wybranych lameli wiaty.
    if (activeColorEdit.startsWith('slats:')) {
      const [, side, face, list] = activeColorEdit.split(':');
      const indexes = list.split(',').map(Number).filter(Number.isFinite);
      setConfig(prev => setCarportSlatColors(prev, side as CarportSide, face as CarportFace, indexes, colorId));
      setSlatUi(previous => ({ ...previous, [side]: { ...(previous[side as CarportSide] || { face: face as CarportFace }), selected: [] } }));
      setActiveColorEdit(null);
      return;
    }
    
    if (config.applyColorToAll) {
      setConfig(prev => ({
        ...prev,
        wallColor: colorId, roofColor: colorId, gateColor: colorId, doorColor: colorId, windowColor: colorId, cornerFlashingColor: colorId, roofFlashingColor: colorId, gutterColor: colorId,
        carportBaseColor: colorId, carportLeft: {...prev.carportLeft, postColor:colorId}, carportRight: {...prev.carportRight, postColor:colorId},
        elements: prev.elements.map(element => ({ ...element, color: undefined })),
      }));
    } else if (activeColorEdit === 'carport-left' || activeColorEdit === 'carport-right') {
      const side = activeColorEdit === 'carport-left' ? 'left' : 'right';
      setConfig(prev => withCarportSettings(prev, side, { postColor: colorId }));
    } else if (activeColorEdit === 'gateColor') {
      // Kolor wspólny ustawia wszystkie bramy naraz.
      setConfig(prev => ({ ...prev, gateColor: colorId, elements: prev.elements.map(element => ({ ...element, color: undefined })) }));
    } else {
      updateConfig(activeColorEdit as keyof GarageConfig, colorId as any);
    }
    setActiveColorEdit(null);
  };

  const addElement = (type: GarageElement['type'], wall: WallFace = selectedWall) => {
    if (isReadOnly) return;
    let width = 80, height = 60; 
    if (type === 'gate') { width = 200; height = 200; }
    if (type === 'door') { width = 100; height = 200; }
    if (type === 'skylight') { width = 100; height = 30; }

    const wallWidth = wall === 'front' || wall === 'back' ? config.width : config.length;
    
    let startX = 0;
    if (wall === 'front' && type !== 'gate') {
      const hasGates = config.elements.some(e => e.wall === 'front' && e.type === 'gate');
      if (hasGates) {
        startX = -(wallWidth / 2) + (width / 2) + 20; 
      }
    }

    const newElement: GarageElement = { 
      id: uuidv4(), 
      type, 
      wall, 
      x: startX, 
      y: ['window', 'pvc-window', 'skylight'].includes(type) ? (config.height - height) / 2 : 0, 
      width, 
      height, 
      gateType: type === 'gate' ? 'up-and-over' : undefined, 
      profile: type === 'gate' ? config.gateProfile : undefined,
      clearanceHeight: type === 'gate' ? 190 : undefined, 
      hingeSide: 'left' 
    };

    const candidate = { ...config, elements: [...config.elements, newElement] };
    const placed = updateGarageElement(candidate, newElement.id, { width, height });
    if (placed) {
      setConfig(cleanUnavailableOptions(placed, customAddons));
      setElementError('');
      setSelectedWall(wall);
    } else { setElementError('Brak miejsca na tej ścianie. Zmień wymiary lub rozmieszczenie otworów.'); }
  };

  const updateElement = (id: string, updates: Partial<GarageElement>) => {
    if (isReadOnly && !updates.hasOwnProperty('isOpen')) return; 

    const next = updateGarageElement(config, id, updates);
    if (!next) { setElementError('Brak miejsca na taki rozmiar bramy lub otworu. Zwiększ szerokość ściany albo zmień rozmieszczenie elementów.'); return; }
    setElementError('');
    setConfig(cleanUnavailableOptions(next, customAddons));
  };

  const removeElement = (id: string) => {
    if (isReadOnly) return;
    setElementError('');
    setConfig(prev => cleanUnavailableOptions({ ...prev, elements: prev.elements.filter(e => e.id !== id) }, customAddons));
  }
  
  const gates = config.elements.filter(e => e.type === 'gate');
  const frontGates = gates.filter(gate => gate.wall === 'front');

  const handleCheckout = () => {
    if (isReadOnly || assemblyDisabled) return;
    setIsProcessing(true);

    try {
      let snapshotBase64 = '';
      const canvas = document.querySelector('canvas');
      if (canvas) {
        snapshotBase64 = canvas.toDataURL('image/jpeg', 0.6);
      }

      const targetOrigin = getTrustedParentOrigin(storeUrl || appData?.storeUrl);
      if (!targetOrigin) throw new Error('Domena sklepu nie znajduje się na liście zaufanych domen.');

      postCheckoutToWordPress({
        action: 'konfigurator_checkout',
        version: WORDPRESS_MESSAGE_VERSION,
        config: orderConfig,
        estimatedPrice: calculatedPrice,
        // Pole pozostaje tymczasowo dla zgodności ze starszą wtyczką. Nowa
        // wtyczka MUSI je ignorować i ponownie policzyć cenę po stronie serwera.
        price: calculatedPrice,
        thumbnail: snapshotBase64,
      }, targetOrigin);
    } catch (error) {
      console.error('Błąd podczas finalizacji:', error);
      alert(error instanceof Error ? error.message : 'Nie udało się bezpiecznie przekazać konfiguracji do sklepu.');
      setIsProcessing(false);
    }
  };

  const InlineColorSelector = () => (
    <div className="border-t border-zinc-800 bg-zinc-950 p-4 shadow-inner animate-in slide-in-from-top-2 duration-200">
      <div className="space-y-5">
        {Object.entries(groupedColors).map(([groupName, colors]) => (
          <div key={groupName}>
            <h5 className="mb-2 border-b border-zinc-800 pb-2 text-[11px] font-black uppercase tracking-[0.16em] text-zinc-400">{groupName}</h5>
            <div className="grid grid-cols-2 gap-2">
              {colors.map((c: any) => (
                <button key={c.id} onClick={() => handleColorSelect(c.id)} className="flex min-h-[58px] min-w-0 items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/60 px-3 py-2.5 text-left transition-all hover:border-[var(--theme)] hover:bg-zinc-800 focus:outline-none focus:ring-2 focus:ring-[var(--theme)]/40">
                  {c.texture ? (
                    <div className="h-9 w-9 shrink-0 rounded-lg border border-zinc-600 bg-cover bg-center shadow-sm" style={{backgroundImage: `url(${c.texture})`}}></div>
                  ) : (
                    <div className="h-9 w-9 shrink-0 rounded-lg border border-zinc-600 shadow-sm" style={{backgroundColor: c.hex}}></div>
                  )}
                  <span className="min-w-0 flex-1 break-words text-[11px] font-bold leading-snug text-zinc-200">
                    {c.label} {showPrices && safeNum(c.price) > 0 ? <span className="mt-1 block font-black text-[var(--theme)]">+{c.price} zł</span> : ''}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4 flex justify-end">
        <button onClick={() => setActiveColorEdit(null)} className="text-xs font-bold text-zinc-400 hover:text-white px-3 py-1.5 rounded-lg border border-zinc-700 hover:border-zinc-500 transition-colors">
          Zamknij panel
        </button>
      </div>
    </div>
  );

  // Edytor kolorów lameli: podgląd ściany, w którym każdą lamelę można zaznaczyć i przemalować.
  const renderSlatEditor = (side: CarportSide, label: string) => {
    const settings = getCarportSettings(config, side);
    const faces = (['front', 'side', 'back'] as const).filter(face => settings.walls[face]);
    if (!faces.length) return null;
    const ui = slatUi[side];
    const face = ui && faces.includes(ui.face as typeof faces[number]) ? ui.face : faces[0];
    const selected = ui && ui.face === face ? ui.selected : [];
    const count = getCarportSlatCount(config);
    const faceName = (value: CarportFace) => value === 'front' ? 'Przód' : value === 'back' ? 'Tył' : 'Bok';
    const setUi = (next: { face: CarportFace; selected: number[] }) => setSlatUi(previous => ({ ...previous, [side]: next }));
    const toggle = (index: number) => setUi({ face, selected: selected.includes(index) ? selected.filter(item => item !== index) : [...selected, index] });
    const editKey = `slats:${side}:${face}:${selected.join(',')}`;
    const custom = settings.slatColors[face] || [];
    return <div className="rounded-xl border border-zinc-200 bg-white p-3">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-bold uppercase text-zinc-500">Kolory lameli</p>
        {faces.length > 1 && <div className="flex gap-1 rounded-lg bg-zinc-100 p-1">
          {faces.map(item => <button key={item} type="button" onClick={() => setUi({ face: item, selected: [] })}
            className={`rounded-md px-2.5 py-1 text-xs font-bold ${item === face ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-500'}`}>{faceName(item)}</button>)}
        </div>}
      </div>
      <p className="mb-2 text-[11px] text-zinc-500">{isReadOnly ? `${label} – ${faceName(face).toLowerCase()}` : 'Kliknij lamele, aby je zaznaczyć, a potem zmień ich kolor.'}</p>
      <div className="flex flex-col gap-1 rounded-lg bg-zinc-800 p-1.5" role="group" aria-label={`${label} – lamele: ${faceName(face).toLowerCase()}`}>
        {Array.from({ length: count }, (_, k) => count - 1 - k).map(index => {
          const color = getColorData(getCarportSlatColor(config, side, face, index));
          const isSelected = selected.includes(index);
          return <button key={index} type="button" disabled={isReadOnly} aria-pressed={isSelected} onClick={() => toggle(index)}
            title={`Lamela ${index + 1}: ${color.label}`}
            className={`relative flex h-6 items-center justify-between rounded-[3px] bg-cover bg-center px-2 text-[10px] font-black transition ${isSelected ? 'ring-2 ring-[var(--theme)] ring-offset-1 ring-offset-zinc-800' : 'hover:brightness-110'}`}
            style={color.texture ? { backgroundImage: `url(${color.texture})` } : { backgroundColor: color.hex }}>
            <span className="rounded bg-black/45 px-1 text-white">{String(index + 1).padStart(2, '0')}</span>
            {custom[index] && <span className="rounded bg-black/45 px-1 text-white">{color.label}</span>}
          </button>;
        })}
      </div>
      {!isReadOnly && <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setUi({ face, selected: selected.length === count ? [] : Array.from({ length: count }, (_, index) => index) })}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-bold text-zinc-800">{selected.length === count ? 'Odznacz wszystkie' : 'Zaznacz wszystkie'}</button>
        {selected.length > 0 && <>
          <button type="button" onClick={() => setActiveColorEdit(activeColorEdit === editKey ? null : editKey)}
            className="rounded-lg bg-[var(--theme)] px-3 py-2 text-xs font-black text-white">Zmień kolor ({selected.length})</button>
          {selected.some(index => custom[index]) && <button type="button" onClick={() => { setConfig(prev => setCarportSlatColors(prev, side, face, selected, null)); setUi({ face, selected: [] }); }}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-bold text-zinc-700">Przywróć domyślny</button>}
        </>}
      </div>}
      {activeColorEdit?.startsWith(`slats:${side}:`) && !isReadOnly && <div className="mt-3 overflow-hidden rounded-xl"><InlineColorSelector /></div>}
    </div>;
  };

  return (
    <div className="pb-12">
      {sharedRoof && <p className="mb-4 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-sm leading-relaxed text-zinc-700">W tym układzie dach jest jeden. Wysokość okapu zmieniasz wspólnie dla obu garaży. Materiał, kolor i wypust wspólnego dachu ustawiasz przy garażu 1.</p>}
      <Section title="Materiał ścian i dachu" icon={<Layers size={20} />}>
        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
          {([{ id: 'sheet', label: 'Standardowa blacha', detail: showPrices ? 'Cena według cennika' : 'Blacha trapezowa lub na rąbek' },
            { id: 'pir', label: 'Płyta warstwowa PIR', detail: showPrices ? `${pirPricePerM2} zł / m² garażu · rynny, 1 brama i profil 60×40 w cenie` : 'Ocieplone ściany i dach · rynny, 1 brama i profil 60×40 w zestawie' }] as const).map(material => (
            <button key={material.id} disabled={isReadOnly} aria-pressed={(isPir ? 'pir' : 'sheet') === material.id}
              onClick={() => updateConfig('buildingMaterial', material.id)}
              className={`rounded-xl border-2 p-3 text-left ${(isPir ? 'pir' : 'sheet') === material.id ? 'border-[var(--theme)] bg-zinc-50' : 'border-zinc-200 bg-white'} disabled:cursor-not-allowed`}>
              <span className="block text-sm font-bold text-zinc-900">{material.label}</span>
              <span className="mt-1 block text-xs text-zinc-500">{material.detail}</span>
            </button>
          ))}
        </div>
        {isPir && showPrices && <p className="mt-3 text-xs text-zinc-600">Cena PIR za powierzchnię szerokość × długość obejmuje ściany, dach, orynnowanie, jedną bramę i profil wzmocniony 60×40. Kolejne bramy, dodatki i dopłaty za wysokość według cennika.</p>}
      </Section>
      <Section title="Wybierz Typ Garażu" icon={<Home size={20} />}>
        <div className="grid grid-cols-2 gap-3">
          {([
            { id: 'slope-back',  label: 'Spad w tył' },
            { id: 'dual-slope',  label: 'Dwuspadowy prawo–lewo' },
            { id: 'dual-slope-front-back', label: 'Dwuspadowy przód–tył' },
            { id: 'slope-left',  label: 'Spad w lewo' },
            { id: 'slope-right', label: 'Spad w prawo' },
            { id: 'slope-front', label: 'Spad w przód' },
          ] as { id: RoofType; label: string; }[]).map(rt => {
            const active = config.roofType === rt.id;
            return (
              <button
                key={rt.id}
                disabled={isReadOnly}
                onClick={() => updateConfig('roofType', rt.id)}
                aria-pressed={active}
                className={`group flex min-h-[150px] min-w-0 flex-col items-center justify-center gap-1 rounded-2xl border-2 p-3 transition-all ${
                  active
                    ? 'border-[var(--theme)] bg-zinc-50 shadow-sm text-[var(--theme)]'
                    : 'border-zinc-200 bg-white hover:border-zinc-300 text-zinc-600'
                } ${isReadOnly ? 'opacity-90 cursor-not-allowed' : ''}`}
              >
                <RoofTypeIcon type={rt.id} />
                <span className="text-xs font-bold text-center leading-tight">{rt.label}</span>
              </button>
            );
          })}
        </div>
      </Section>

      <Section title="Wymiary Główne" icon={<Maximize size={20} />}>
        <div className="space-y-6">
        {[{ label: 'Szerokość', key: 'width' as const, min: 200, max: MAX_GARAGE_WIDTH_CM, step: 1 }, { label: 'Długość', key: 'length' as const, min: 300, max: MAX_GARAGE_LENGTH_CM, step: 1 }, { label: GARAGE_HEIGHT_LABEL, key: 'height' as const, min: 200, max: 350, step: 1 }].map(dim => (
            <div key={dim.key}>
              <div className="flex items-center justify-between gap-3 mb-2 text-sm font-semibold text-zinc-700"><label>{dim.label}</label><EditableDimension label={dim.label} value={config[dim.key]} min={dim.min} max={dim.max} step={dim.step} readOnly={isReadOnly} onChange={value => updateConfig(dim.key, value)} /></div>
              {!isReadOnly && <input type="range" min={dim.min} max={dim.max} step={dim.step} value={config[dim.key]} onChange={(e) => updateConfig(dim.key, Number(e.target.value))} className="w-full" style={{accentColor: 'var(--theme)'}} />}
            </div>
          ))}
        </div>
      </Section>

      <p className="mb-4 rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm leading-relaxed text-zinc-700">{ROOF_HEIGHT_NOTICE}</p>

      {isPir && !secondaryRoof && <Section title="Wypust przed garażem" icon={<Home size={20} />}>
        <p className="mb-4 text-sm leading-relaxed text-zinc-600">Wysuń dach nad wjazdem. Ściana frontowa i brama pozostają na swoim miejscu. Wypust wraz ze ścianami bocznymi jest w cenie PIR.</p>
        <label className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-3 text-sm font-bold text-zinc-900">Dodaj wypust PIR
          <input type="checkbox" disabled={isReadOnly} checked={getFrontCanopy(config) > 0} onChange={event => setConfig(previous => ({...previous, frontCanopy:event.target.checked ? 50 : 0}))} className="h-5 w-5" />
        </label>
        {getFrontCanopy(config) > 0 && <div className="mt-4 space-y-3 text-zinc-900">
          <div className="flex items-center justify-between gap-2 text-sm font-semibold"><span>Wysunięcie dachu</span><EditableDimension label="Wypust dachu" value={getFrontCanopy(config)} min={1} max={150} readOnly={isReadOnly} onChange={value => setConfig(previous => ({...previous,frontCanopy:value}))} /></div>
          {!isReadOnly && <input aria-label="Wysunięcie dachu" type="range" min={1} max={150} step={1} value={getFrontCanopy(config)} onChange={event => setConfig(previous => ({...previous,frontCanopy:Number(event.target.value)}))} className="w-full" />}
          <label className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-3 text-sm font-bold">Ściany boczne wypustu
            <input type="checkbox" disabled={isReadOnly} checked={config.frontCanopyWalls !== false} onChange={event=>updateConfig('frontCanopyWalls',event.target.checked)} className="h-5 w-5" />
          </label>
        </div>}
      </Section>}
      <Section title="Zintegrowana Wiata" icon={<Home size={20} />}>
        <div className="space-y-4">
          {outerCarportSide && <p className="text-xs text-zinc-600">Wiata boczna dostępna po zewnętrznej stronie układu. Pomiędzy garażami ustawiasz wspólną wiatę w sekcji Układ zabudowy.</p>}
          <label className={`flex items-center justify-between p-3 rounded-lg border border-zinc-200 hover:bg-zinc-50 transition-colors bg-white shadow-sm ${isReadOnly ? 'cursor-not-allowed opacity-90' : 'cursor-pointer'}`}>
            <span className="text-sm font-semibold text-zinc-700">Dodaj wiatę do garażu</span>
            <input
              type="checkbox"
              disabled={isReadOnly}
              checked={Boolean(config.hasCarport || orderConfig.assembly)}
              onChange={(event) => {
                const enabled = event.target.checked;
                if (!enabled && onDisableCarports) {onDisableCarports();return;}
                setConfig(previous => ({
                  ...previous,
                  hasCarport: enabled,
                  carportWidth: enabled ? (previous.carportWidth || 300) : previous.carportWidth,
                  carportSide: enabled ? (outerCarportSide || previous.carportSide || 'right') : previous.carportSide,
                }));
              }}
              className="w-5 h-5 rounded text-[var(--theme)] focus:ring-[var(--theme)] disabled:opacity-50"
            />
          </label>

          {assemblyControls}
          {orderConfig.assembly && <label className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-3 text-sm font-bold text-zinc-700">Dodatkowa wiata po zewnętrznej stronie
            <input type="checkbox" disabled={isReadOnly} checked={Boolean(config.hasCarport)} onChange={event=>setConfig(previous=>({...previous,hasCarport:event.target.checked,carportSide:outerCarportSide || 'right'}))} className="h-5 w-5" />
          </label>}
          {config.hasCarport && <>
            <div className="grid grid-cols-3 gap-2">
              {([{id:'left',label:'Lewa'},{id:'right',label:'Prawa'},{id:'both',label:'Obie strony'}] as const).filter(side => !outerCarportSide || side.id === outerCarportSide).map(side =>
                <button key={side.id} type="button" disabled={isReadOnly} aria-pressed={(config.carportSide || 'right') === side.id}
                  onClick={() => updateConfig('carportSide',side.id)}
                  className={'min-h-11 rounded-lg border px-2 py-2 text-sm font-bold ' + ((config.carportSide || 'right') === side.id ? 'bg-zinc-800 text-white border-zinc-800' : 'bg-white text-zinc-700 border-zinc-300')}>{side.label}</button>)}
            </div>
            {getCarportSides(config).map(side => {
              const settings = getCarportSettings(config,side);
              const label = side === 'left' ? 'Wiata lewa' : 'Wiata prawa';
              const color = getColorData(settings.postColor);
              return <div key={side} className="space-y-4 rounded-xl border border-zinc-200 bg-zinc-50 p-3 sm:p-4">
                <h3 className="font-bold text-zinc-900">{label}</h3>
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2 text-sm font-semibold text-zinc-700">
                    <label>Szerokość</label><EditableDimension label={label + ' — szerokość'} value={settings.width} min={100} max={500} readOnly={isReadOnly}
                      onChange={width => setConfig(prev => withCarportSettings(prev,side,{width}))} />
                  </div>
                  {!isReadOnly && <input type="range" aria-label={label + ' — szerokość'} min={100} max={500} step={1} value={settings.width}
                    onChange={event => setConfig(prev => withCarportSettings(prev,side,{width:Number(event.target.value)}))} className="w-full" style={{accentColor:'var(--theme)'}} />}
                </div>
                <button type="button" disabled={isReadOnly} aria-label={'Zmień kolor słupów: ' + label} onClick={() => setActiveColorEdit(activeColorEdit === 'carport-' + side ? null : 'carport-' + side)}
                  className="flex w-full items-center gap-3 rounded-lg border border-zinc-300 bg-white p-3 text-left text-sm text-zinc-800">
                  <span className="h-8 w-8 shrink-0 rounded border border-zinc-300" style={{backgroundColor:color.hex,backgroundImage:color.texture ? 'url(' + color.texture + ')' : undefined,backgroundSize:'cover'}} />
                  <span className="min-w-0 flex-1 break-words">Kolor słupów<br/><strong>{color.label}</strong></span><PaintBucket size={18}/>
                </button>
                {activeColorEdit === 'carport-' + side && !isReadOnly && <InlineColorSelector />}
                <div>
                  <p className="mb-2 text-xs font-bold uppercase text-zinc-500">Zabudowa ścian (lamele)</p>
                  <div className="grid grid-cols-3 gap-2">
                    {(['front','side','back'] as const).map(face => <label key={face} className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-zinc-300 bg-white px-1 py-2 text-sm text-zinc-700">
                      <input type="checkbox" disabled={isReadOnly} checked={settings.walls[face]} aria-label={label + ' — ' + (face === 'front' ? 'przód' : face === 'back' ? 'tył' : 'bok')}
                        onChange={event => setConfig(prev => withCarportSettings(prev,side,{walls:{...getCarportSettings(prev,side).walls,[face]:event.target.checked}}))}/>
                      {face === 'front' ? 'Przód' : face === 'back' ? 'Tył' : 'Bok'}
                    </label>)}
                  </div>
                </div>
                {renderSlatEditor(side, label)}
              </div>;
            })}
          </>}
        </div>
      </Section>

      <Section title="Parametry Bram" icon={<BoxSelect size={20} />}>
        {!isReadOnly && (
          <div className="mb-4 flex flex-wrap justify-between items-center gap-3">
            <span className="text-sm font-medium text-zinc-700">Szybki wybór bram (przód)</span>
            <div className="flex gap-2 bg-white rounded-lg border border-zinc-200 p-1">
              <button onClick={() => setConfig(prev => ({...prev, elements: prev.elements.filter(e => e.type !== 'gate' || e.wall !== 'front')}))} className={`px-3 py-1 rounded-md text-sm transition-colors ${frontGates.length === 0 ? 'bg-zinc-100 font-bold text-[var(--theme)] shadow-sm' : 'text-zinc-500 hover:bg-zinc-50'}`}>0</button>
              <button onClick={() => { if (frontGates.length > 1) setConfig(prev => ({ ...prev, elements: prev.elements.filter(element => element.type !== 'gate' || element.wall !== 'front' || element.id === frontGates[0].id) })); if (frontGates.length === 0) addElement('gate', 'front'); }} className={`px-3 py-1 rounded-md text-sm transition-colors ${frontGates.length === 1 ? 'bg-zinc-100 font-bold text-[var(--theme)] shadow-sm' : 'text-zinc-500 hover:bg-zinc-50'}`}>1</button>
              <button onClick={() => { if (frontGates.length < 2) addElement('gate', 'front'); }} className={`px-3 py-1 rounded-md text-sm transition-colors ${frontGates.length >= 2 ? 'bg-zinc-100 font-bold text-[var(--theme)] shadow-sm' : 'text-zinc-500 hover:bg-zinc-50'}`}>2</button>
            </div>
          </div>
        )}

        {elementError && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">{elementError}</p>}
        {gates.length === 0 && (
          <div className="text-sm text-zinc-400 text-center py-6 bg-white border border-dashed rounded-lg mb-4 flex flex-col items-center justify-center gap-2">
            <BoxSelect size={24} className="opacity-20" />
            Brak bram. Dodaj ją na wybranej ścianie w sekcji poniżej.
          </div>
        )}

        {config.roofType === 'slope-front' && <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">⚠️ Dach spadowy w przód — max. wysokość bramy ograniczona.</div>}

        {gates.map((gate, i) => (
          <div key={gate.id} className={`bg-white p-4 rounded-xl border-2 transition-all shadow-sm relative group mb-3 ${activeDimId === gate.id ? 'border-[var(--theme)]' : 'border-zinc-200'}`}>
            <div className="flex flex-col min-[560px]:flex-row justify-between items-stretch min-[560px]:items-center gap-3 mb-4">
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-zinc-800">Brama #{i+1} · {gate.wall === 'front' ? 'przód' : gate.wall === 'back' ? 'tył' : gate.wall === 'left' ? 'lewa ściana' : 'prawa ściana'}</h3>
                <button 
                  onClick={() => { setSelectedWall(gate.wall); setActiveDimId?.(activeDimId === gate.id ? null : gate.id); }} 
                  className={`p-1.5 rounded-lg transition-colors shadow-sm ${activeDimId === gate.id ? 'bg-[var(--theme)] text-white' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 hover:text-[var(--theme)]'}`} 
                  title="Pokaż wymiary na modelu 3D"
                >
                  <Eye size={16} />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <select disabled={isReadOnly} value={gate.gateType} onChange={(e) => { 
                  const nType = e.target.value as GateType;
                  let nWidth = gate.width;
                  if (nType === 'sectional' && nWidth < 300) nWidth = 300;
                  if (nType === 'up-and-over' && nWidth === 300) nWidth = 290;
                  setSelectedWall(gate.wall);
                  updateElement(gate.id, { gateType: nType, width: nWidth, height: 200, isOpen: false, hasDoor: false }); 
                }} className="text-sm border-zinc-300 rounded-lg p-1 bg-zinc-50 text-zinc-900 font-bold disabled:opacity-80">
                  <option value="up-and-over">Uchylna</option>
                  <option value="sectional">Segmentowa</option>
                  <option value="swing">Dwuskrzydłowa</option>
                </select>
                {!isReadOnly && (
                  <button onClick={() => removeElement(gate.id)} className="text-red-400 hover:text-red-600 p-1.5 bg-red-50 hover:bg-red-100 rounded-lg transition-colors" title="Usuń bramę">
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
            </div>
            
            {(() => {
              const gateColor = getColorData(getGateColor(config, gate));
              const editing = activeColorEdit === 'gate:' + gate.id;
              return <div className="mb-4 overflow-hidden rounded-xl border border-zinc-200">
                <div className="flex items-center gap-3 bg-zinc-50 p-3">
                  <span className="h-9 w-9 shrink-0 rounded-lg border border-zinc-300 bg-cover bg-center" style={gateColor.texture ? { backgroundImage: `url(${gateColor.texture})` } : { backgroundColor: gateColor.hex }} />
                  <span className="min-w-0 flex-1 text-sm leading-tight text-zinc-800">Kolor bramy<br /><strong className="break-words">{gateColor.label}</strong>
                    <span className="block text-[11px] text-zinc-500">{gate.color ? 'własny kolor tej bramy' : gates.length > 1 ? 'wspólny dla wszystkich bram' : 'kolor bramy'}</span></span>
                  {!isReadOnly && gate.color && <button type="button" onClick={() => updateElement(gate.id, { color: undefined })}
                    className="shrink-0 rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-[11px] font-bold text-zinc-700">Jak pozostałe</button>}
                  {!isReadOnly && <button type="button" aria-label={`Zmień kolor bramy #${i + 1}`} onClick={() => setActiveColorEdit(editing ? null : 'gate:' + gate.id)}
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg border bg-white ${editing ? 'border-[var(--theme)] text-[var(--theme)]' : 'border-zinc-300 text-zinc-600'}`}><PaintBucket size={16} /></button>}
                </div>
                {editing && !isReadOnly && <InlineColorSelector />}
              </div>;
            })()}
            {isPir && i === 0 && <p className="mb-3 text-xs font-semibold text-zinc-600">Ta brama jest w cenie PIR. Dodatkowe drzwi i napęd według cennika.</p>}
            <div className="space-y-4 mb-3">
            {isOfferMode ? (() => {
              const gateWallWidth = gate.wall === 'front' || gate.wall === 'back' ? config.width : config.length;
              const left = Math.round(gateWallWidth / 2 + gate.x - gate.width / 2);
              return <div className="grid grid-cols-2 gap-3 rounded-xl border border-orange-200 bg-orange-50 p-3">
                <label className="text-[10px] font-bold uppercase text-zinc-600">Szerokość (cm)<input type="number" min={50} max={gateWallWidth} value={gate.width} onChange={event => updateElement(gate.id, { width: Number(event.target.value) })} className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-bold" /></label>
                <label className="text-[10px] font-bold uppercase text-zinc-600">Wysokość (cm)<input type="number" min={80} max={config.height} value={gate.height} onChange={event => updateElement(gate.id, { height: Number(event.target.value) })} className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-bold" /></label>
                <label className="text-[10px] font-bold uppercase text-zinc-600">Od lewej krawędzi (cm)<input type="number" min={0} max={Math.max(0, gateWallWidth - gate.width)} value={left} onChange={event => updateElement(gate.id, { x: Number(event.target.value) - gateWallWidth / 2 + gate.width / 2 })} className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-bold" /></label>
                <label className="text-[10px] font-bold uppercase text-zinc-600">Od posadzki (cm)<input type="number" min={0} max={Math.max(0, config.height - gate.height)} value={gate.y} onChange={event => updateElement(gate.id, { y: Number(event.target.value) })} className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-bold" /></label>
                <p className="col-span-2 text-[10px] text-zinc-600">Do prawej krawędzi: <strong>{Math.max(0, Math.round(gateWallWidth - left - gate.width))} cm</strong></p>
              </div>;
            })() : <div className="mb-2">
                <label className="text-[10px] text-zinc-500 font-bold uppercase mb-1 block">Wymiar Bramy (Wys x Szer)</label>
                <select 
                  disabled={isReadOnly}
                  value={`${gate.width}x${gate.height}`}
                  onChange={(e) => { 
                    const [w, h] = e.target.value.split('x').map(Number); 
                    updateElement(gate.id, { width: w, height: h }); 
                  }}
                  className="w-full border-zinc-300 rounded-lg p-2 text-sm bg-zinc-50 text-zinc-900 font-bold disabled:opacity-80 focus:ring-2 focus:ring-[var(--theme)]"
                >
                  {(() => {
                    const otherGatesWidth = config.elements.filter(e => e.wall === gate.wall && e.id !== gate.id).reduce((sum, e) => sum + e.width + 5, 0);
                    const gateWallWidth = gate.wall === 'front' || gate.wall === 'back' ? config.width : config.length;
                    const availableWidth = gateWallWidth - 10 - otherGatesWidth;
                    
                    if (gate.gateType === 'up-and-over') {
                      return (
                        <>
                          <option value="200x200" disabled={200 > availableWidth}>Wys: 200 x Szer: 200 cm</option>
                          <option value="290x200" disabled={290 > availableWidth}>Wys: 200 x Szer: 290 cm</option>
                          {gate.width === 300 && <option value="300x200">Wys: 200 x Szer: 300 cm (zapisany projekt)</option>}
                          <option value="400x200" disabled={400 > availableWidth}>Wys: 200 x Szer: 400 cm</option>
                          <option value="500x200" disabled={500 > availableWidth}>Wys: 200 x Szer: 500 cm</option>
                        </>
                      );
                    } else if (gate.gateType === 'swing') {
                      return (
                        <>
                          <option value="200x200" disabled={200 > availableWidth}>Wys: 200 x Szer: 200 cm</option>
                          <option value="300x200" disabled={300 > availableWidth}>Wys: 200 x Szer: 300 cm</option>
                          <option value="400x200" disabled={400 > availableWidth}>Wys: 200 x Szer: 400 cm</option>
                        </>
                      );
                    } else {
                      return (
                        <>
                          <option value="300x200" disabled={300 > availableWidth}>Wys: 200 x Szer: 300 cm</option>
                          <option value="400x200" disabled={400 > availableWidth}>Wys: 200 x Szer: 400 cm</option>
                          <option value="500x200" disabled={500 > availableWidth}>Wys: 200 x Szer: 500 cm</option>
                        </>
                      );
                    }
                  })()}
                </select>
              </div>}

              {(gate.gateType === 'up-and-over' || gate.gateType === 'swing') && (
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase text-zinc-500">Przetłoczenie bramy</label>
                  <select
                    disabled={isReadOnly}
                    value={gate.profile || config.gateProfile}
                    onChange={(event) => updateElement(gate.id, { profile: event.target.value as SheetProfile })}
                    className="w-full rounded-lg border-zinc-300 bg-zinc-50 p-2 text-sm font-bold text-zinc-900 disabled:opacity-80"
                  >
                    <option value="pionowe-t7">Pionowe T7</option>
                    <option value="poziome-t7">Poziome T7</option>
                    <option value="pionowe-t14">Pionowe T14</option>
                    <option value="poziome-t14">Poziome T14</option>
                    <option value="pionowe-t17">Pionowe T17</option>
                    <option value="poziome-t17">Poziome T17</option>
                    <option value="pionowe-rabek">Na rąbek</option>
                  </select>
                </div>
              )}
              
              {!isOfferMode && <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="text-[10px] text-zinc-500 font-bold uppercase">Przesunięcie w poziomie (cm)</label>
                  <input type="number" disabled={isReadOnly} value={gate.x} onChange={(e) => updateElement(gate.id, { x: Number(e.target.value) })} className="w-16 border border-zinc-300 p-1 rounded text-xs bg-zinc-50 outline-none text-right disabled:opacity-80 disabled:cursor-not-allowed" />
                </div>
                {!isReadOnly && (() => {
                  const gateWallWidth = gate.wall === 'front' || gate.wall === 'back' ? config.width : config.length;
                  return <input type="range" min={Math.ceil(-(gateWallWidth / 2) + gate.width/2)} max={Math.floor((gateWallWidth / 2) - gate.width/2)} step={1} value={gate.x} onChange={(e) => updateElement(gate.id, { x: Number(e.target.value) })} className="w-full" style={{accentColor: 'var(--theme)'}} />;
                })()}
              </div>}

              {(gate.gateType === 'up-and-over' || gate.gateType === 'swing') && (
                <div className="mt-2 pt-2 border-t border-zinc-100">
                  <label className={`flex items-center gap-2 text-xs font-bold text-zinc-600 ${isReadOnly ? 'cursor-not-allowed opacity-80' : 'cursor-pointer'}`}>
                    <input 
                      type="checkbox" 
                      disabled={isReadOnly} 
                      checked={gate.hasDoor || false}
                      onChange={(e) => updateElement(gate.id, { hasDoor: e.target.checked })} 
                      className="w-4 h-4 rounded text-[var(--theme)] focus:ring-[var(--theme)]" 
                    />
                    Dodatkowe drzwi w bramie{showPrices && <> (+{safeNum(pricing.door_in_gate_v)} zł)</>}
                  </label>
                </div>
              )}
            </div>

            <div className="mt-4 pt-3 border-t border-zinc-100">
              <button
                onClick={() => updateElement(gate.id, { isOpen: !gate.isOpen })}
                className={`w-full py-2 text-sm font-bold rounded-lg transition-all ${
                  gate.isOpen
                    ? 'bg-[var(--theme)] text-white shadow-md'
                    : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                }`}
              >
                {gate.isOpen ? '🔓 Zamknij bramę' : '🔑 Otwórz bramę'}
              </button>
            </div>
          </div>
        ))}
      </Section>

      <Section title="Bramy, Drzwi, Okna i Świetliki" icon={<Layers size={20} />}>
        <div className="mb-4">
          <label className="text-sm font-medium text-zinc-700 block mb-2">Edytuj ścianę:</label>
          <div className="flex gap-2">
            {(['front', 'back', 'left', 'right'] as WallFace[]).map(wall => (
              <button key={wall} onClick={() => setSelectedWall(wall)} className={`flex-1 py-2 text-xs font-bold uppercase rounded-lg transition-colors ${selectedWall === wall ? 'bg-zinc-800 text-white' : 'bg-white border border-zinc-300 text-zinc-600 hover:bg-zinc-100'}`}>
                {wall === 'front' ? 'Przód' : wall === 'back' ? 'Tył' : wall === 'left' ? 'Lewa' : 'Prawa'}
              </button>
            ))}
          </div>
        </div>
        {!isReadOnly && (
          <div className="flex gap-2 mb-4 overflow-x-auto pb-2">
            <button onClick={() => addElement('gate')} className="flex-none bg-white border border-zinc-300 text-zinc-700 px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-1 hover:border-zinc-400"><Plus size={16} /> Brama</button>
            <button onClick={() => addElement('door')} className="flex-none bg-white border border-zinc-300 text-zinc-700 px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-1 hover:border-zinc-400"><Plus size={16} /> Drzwi</button>
            <button onClick={() => addElement('window')} className="flex-none bg-white border border-zinc-300 text-zinc-700 px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-1 hover:border-zinc-400"><Plus size={16} /> Okno</button>
            <button onClick={() => addElement('skylight')} className="flex-none bg-white border border-zinc-300 text-zinc-700 px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-1 hover:border-zinc-400"><Plus size={16} /> Świetlik (mb)</button>
          </div>
        )}
        <div className="space-y-4">
          {config.elements.filter(e => e.wall === selectedWall && e.type === 'gate').map((gate, idx) => (
            <button
              key={`wall-gate-${gate.id}`}
              type="button"
              onClick={() => setActiveDimId?.(gate.id)}
              className="flex w-full items-center justify-between rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-left text-sm text-zinc-800 hover:border-orange-400"
            >
              <span className="font-bold">Brama #{idx + 1} · {gate.width} × {gate.height} cm</span>
              <span className="text-xs text-orange-700">Ustawienia wyżej</span>
            </button>
          ))}
          {config.elements.filter(e => e.wall === selectedWall).length === 0 ? (
            <div className="text-sm text-zinc-400 text-center py-4 bg-white border border-dashed rounded-lg">Brak elementów na tej ścianie.</div>
          ) : (
            config.elements.filter(e => e.wall === selectedWall && e.type !== 'gate').map((el, idx) => {
              const wallW = el.wall === 'front' || el.wall === 'back' ? config.width : config.length;
              const maxX = Math.max(0, Math.floor(wallW / 2) - Math.floor(el.width / 2));
              const maxY = Math.max(0, config.height - el.height);

              return (
                <div key={el.id} className={`bg-white p-4 rounded-xl border-2 transition-all shadow-sm relative group ${activeDimId === el.id ? 'border-[var(--theme)]' : 'border-zinc-200'}`}>
                  {!isReadOnly && (
                    <button onClick={() => removeElement(el.id)} className="absolute top-4 right-4 text-red-400 hover:text-red-600"><Trash2 size={18} /></button>
                  )}
                  
                  <div className="flex items-center gap-2 mb-4">
                    <h3 className="font-semibold text-zinc-800 capitalize">{el.type === 'door' ? 'Drzwi' : el.type === 'skylight' ? 'Świetlik (mb)' : 'Okno'} #{idx + 1}</h3>
                    <button 
                      onClick={() => { setSelectedWall(el.wall); setActiveDimId?.(activeDimId === el.id ? null : el.id); }} 
                      className={`p-1.5 rounded-lg transition-colors shadow-sm ${activeDimId === el.id ? 'bg-[var(--theme)] text-white' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 hover:text-[var(--theme)]'}`} 
                      title="Pokaż wymiary na modelu 3D"
                    >
                      <Eye size={16} />
                    </button>
                  </div>

                  <div className="space-y-4">
                  {!isOfferMode && (el.type === 'window' || el.type === 'pvc-window') ? (
                      <div className="mb-2">
                        <label className="text-[10px] text-zinc-500 font-bold uppercase mb-1 block">Wymiar Okna (Wys x Szer)</label>
                        <select 
                          disabled={isReadOnly}
                          value={`${el.width}x${el.height}`}
                          onChange={(e) => { 
                            const [w, h] = e.target.value.split('x').map(Number); 
                            updateElement(el.id, { width: w, height: h }); 
                          }}
                          className="w-full border-zinc-300 rounded-lg p-2 text-sm bg-zinc-50 text-zinc-900 font-bold disabled:opacity-80 focus:ring-2 focus:ring-[var(--theme)]"
                        >
                          {(() => {
                            const otherElemsWidth = config.elements.filter(e => e.wall === el.wall && e.id !== el.id).reduce((sum, e) => sum + e.width + 20, 0);
                            const availableWidth = wallW - otherElemsWidth;
                            return (
                              <>
                                <option value="80x60" disabled={availableWidth < 80 + 20 || config.height < 60 + 20}>Wys: 60 x Szer: 80 cm</option>
                                <option value="40x180" disabled={availableWidth < 40 + 20 || config.height < 180 + 20}>Wys: 180 x Szer: 40 cm</option>
                                <option value="60x180" disabled={availableWidth < 60 + 20 || config.height < 180 + 20}>Wys: 180 x Szer: 60 cm</option>
                              </>
                            );
                          })()}
                        </select>
                      </div>
                    ) : !isOfferMode && el.type === 'skylight' ? (
                       <div className="mb-2">
                          <label className="text-[10px] text-zinc-500 font-bold uppercase mb-1 block">Długość Świetlika (w cm)</label>
                          <input type="number" disabled={isReadOnly} value={el.width} onChange={(e) => updateElement(el.id, { width: Number(e.target.value) })} className="w-full border border-zinc-300 p-2 rounded text-sm bg-zinc-50 outline-none disabled:opacity-80" />
                          <p className="text-[10px] text-zinc-500 mt-1">Szerokość pobierana w metrach bieżących do cennika.</p>
                       </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-4 mb-2">
                        <div>
                          <div className="flex justify-between items-center mb-1">
                            <label className="text-[10px] text-zinc-500 font-bold uppercase truncate pr-1">Szer. (cm)</label>
                            <input type="number" disabled={isReadOnly} value={el.width} onChange={(e) => updateElement(el.id, { width: Number(e.target.value) })} className="w-16 border border-zinc-300 p-1 rounded text-xs bg-zinc-50 focus:bg-white focus:border-[var(--theme)] outline-none text-right disabled:opacity-80 disabled:cursor-not-allowed" />
                          </div>
                          {!isReadOnly && <input type="range" min={20} max={wallW} step={1} value={el.width} onChange={(e) => updateElement(el.id, { width: Number(e.target.value) })} className="w-full" style={{accentColor: 'var(--theme)'}} />}
                        </div>
                        <div>
                          <div className="flex justify-between items-center mb-1">
                            <label className="text-[10px] text-zinc-500 font-bold uppercase truncate pr-1">Wys. (cm)</label>
                            <input type="number" disabled={isReadOnly} value={el.height} onChange={(e) => updateElement(el.id, { height: Number(e.target.value) })} className="w-16 border border-zinc-300 p-1 rounded text-xs bg-zinc-50 focus:bg-white focus:border-[var(--theme)] outline-none text-right disabled:opacity-80 disabled:cursor-not-allowed" />
                          </div>
                          {!isReadOnly && <input type="range" min={20} max={config.height} step={1} value={el.height} onChange={(e) => updateElement(el.id, { height: Number(e.target.value) })} className="w-full" style={{accentColor: 'var(--theme)'}} />}
                        </div>
                      </div>
                    )}

                    {isOfferMode ? (() => {
                      const left = Math.round(wallW / 2 + el.x - el.width / 2);
                      return <div className="grid grid-cols-2 gap-3 rounded-xl border border-orange-200 bg-orange-50 p-3">
                        <label className="text-[10px] font-bold uppercase text-zinc-600">Od lewej krawędzi (cm)<input type="number" min={0} max={Math.max(0, wallW - el.width)} value={left} onChange={event => updateElement(el.id, { x: Number(event.target.value) - wallW / 2 + el.width / 2 })} className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-bold" /></label>
                        <label className="text-[10px] font-bold uppercase text-zinc-600">Od posadzki (cm)<input type="number" min={0} max={maxY} value={el.y} onChange={event => updateElement(el.id, { y: Number(event.target.value) })} className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-bold" /></label>
                        <p className="col-span-2 text-[10px] text-zinc-600">Do prawej krawędzi: <strong>{Math.max(0, Math.round(wallW - left - el.width))} cm</strong></p>
                      </div>;
                    })() : <div className="grid grid-cols-2 gap-4 mb-2">
                      <div>
                        <div className="flex justify-between items-center mb-1">
                          <label className="text-[10px] text-zinc-500 font-bold uppercase truncate pr-1">Przesunięcie w poziomie</label>
                          <input type="number" disabled={isReadOnly} value={el.x} onChange={(e) => updateElement(el.id, { x: Number(e.target.value) })} className="w-16 border border-zinc-300 p-1 rounded text-xs bg-zinc-50 focus:bg-white focus:border-[var(--theme)] outline-none text-right disabled:opacity-80 disabled:cursor-not-allowed" />
                        </div>
                        {!isReadOnly && <input type="range" min={-maxX} max={maxX} step={1} value={el.x} onChange={(e) => updateElement(el.id, { x: Number(e.target.value) })} className="w-full" style={{accentColor: 'var(--theme)'}} />}
                      </div>
                      <div>
                        <div className="flex justify-between items-center mb-1">
                          <label className="text-[10px] text-zinc-500 font-bold uppercase truncate pr-1">Wys. od podłoża (cm)</label>
                          <input type="number" disabled={isReadOnly} value={el.y} onChange={(e) => updateElement(el.id, { y: Number(e.target.value) })} className="w-16 border border-zinc-300 p-1 rounded text-xs bg-zinc-50 focus:bg-white focus:border-[var(--theme)] outline-none text-right disabled:opacity-80 disabled:cursor-not-allowed" />
                        </div>
                        {!isReadOnly && <input type="range" min={0} max={maxY} step={1} value={el.y} onChange={(e) => updateElement(el.id, { y: Number(e.target.value) })} className="w-full" style={{accentColor: 'var(--theme)'}} />}
                      </div>
                    </div>}

                    {el.type === 'door' && (
                      <div className="mt-2 pt-3 border-t border-zinc-100">
                        <label className="text-xs text-zinc-500 block mb-1">Strona zawiasów</label>
                        <div className="flex gap-2">
                          <button disabled={isReadOnly} onClick={() => updateElement(el.id, { hingeSide: 'left' })} className={`flex-1 py-1.5 text-xs font-semibold rounded ${el.hingeSide === 'left' ? 'bg-[var(--theme)] text-white shadow-sm' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'} ${isReadOnly ? 'cursor-not-allowed' : ''}`}>Lewe</button>
                          <button disabled={isReadOnly} onClick={() => updateElement(el.id, { hingeSide: 'right' })} className={`flex-1 py-1.5 text-xs font-semibold rounded ${el.hingeSide === 'right' ? 'bg-[var(--theme)] text-white shadow-sm' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'} ${isReadOnly ? 'cursor-not-allowed' : ''}`}>Prawe</button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Section>

      <Section title="Opcje Dodatkowe" icon={<Settings size={20} />}>
        <div className="space-y-3">
          <label className={`flex items-center justify-between p-3 rounded-lg border border-zinc-200 hover:bg-zinc-50 transition-colors bg-white shadow-sm ${isReadOnly ? 'cursor-not-allowed opacity-90' : 'cursor-pointer'}`}>
            <div className="flex items-center gap-3">
              <input type="checkbox" disabled={isReadOnly || isPir || secondaryRoof} checked={!isPir && !!config.extraOptions?.includes('roofTile')} onChange={(e) => { const next = e.target.checked ? [...(config.extraOptions || []), 'roofTile'] : (config.extraOptions || []).filter(x => x !== 'roofTile'); updateConfig('extraOptions' as any, next); }} className="w-5 h-5 rounded border-zinc-300 text-[var(--theme)] focus:ring-[var(--theme)] disabled:opacity-50" />
              <span className="text-sm font-semibold text-zinc-700">Dach: Blachodachówka</span>
            </div>
            <span className="text-xs font-bold text-[var(--theme)] bg-[var(--theme)]/10 px-2 py-1 rounded">
              {isPir ? 'Niedostępne dla PIR' : showPrices ? `+${Math.round((config.width / 100) * (config.length / 100) * safeNum(pricing.roof_tile_v))} zł` : 'Opcja'}
            </span>
          </label>

          <label className={`flex items-center justify-between p-3 rounded-lg border border-zinc-200 hover:bg-zinc-50 transition-colors bg-white shadow-sm ${isReadOnly ? 'cursor-not-allowed opacity-90' : 'cursor-pointer'}`}>
            <div className="flex items-center gap-3">
              <input type="checkbox" disabled={isReadOnly || isPir || secondaryRoof} checked={isPir || config.gutters} onChange={(e) => updateConfig('gutters', e.target.checked)} className="w-5 h-5 rounded border-zinc-300 text-[var(--theme)] focus:ring-[var(--theme)] disabled:opacity-50" />
              <span className="text-sm font-semibold text-zinc-700">Rynny i rury spustowe</span>
            </div>
            <span className="text-xs font-bold text-[var(--theme)] bg-[var(--theme)]/10 px-2 py-1 rounded">
              {isPir ? (showPrices ? 'W cenie PIR' : 'W zestawie PIR') : !showPrices ? 'Opcja' : <>+{Math.round((config.roofType === 'dual-slope' ? (config.length / 100) * 2 : config.roofType === 'dual-slope-front-back' ? (config.width / 100) * 2 : (config.roofType === 'slope-back' || config.roofType === 'slope-front' ? (config.width / 100) : (config.length / 100))) * safeNum(pricing.gutter_v))} zł</>}
            </span>
          </label>

          <label className={`flex items-center justify-between p-3 rounded-lg border border-zinc-200 hover:bg-zinc-50 transition-colors bg-white shadow-sm ${isReadOnly ? 'cursor-not-allowed opacity-90' : 'cursor-pointer'}`}>
            <div className="flex items-center gap-3">
              <input type="checkbox" disabled={isReadOnly} checked={config.extraOptions?.includes('cornerFlashings') ?? false} onChange={(e) => { const next = e.target.checked ? [...(config.extraOptions || []), 'cornerFlashings'] : (config.extraOptions || []).filter(x => x !== 'cornerFlashings'); updateConfig('extraOptions' as any, next); }} className="w-5 h-5 rounded border-zinc-300 text-[var(--theme)] focus:ring-[var(--theme)] disabled:opacity-50" />
              <span className="text-sm font-semibold text-zinc-700">Obróbki narożne ściany</span>
            </div>
            <span className="text-xs font-bold text-zinc-500 bg-zinc-100 px-2 py-1 rounded">
              {!showPrices ? 'Opcja' : pricing.flash_corner_t === 'pct' ? `+${safeNum(pricing.flash_corner_v)}%` : `+${safeNum(pricing.flash_corner_v)} zł`}
            </span>
          </label>

          <label className={`flex items-center justify-between p-3 rounded-lg border border-zinc-200 hover:bg-zinc-50 transition-colors bg-white shadow-sm ${isReadOnly ? 'cursor-not-allowed opacity-90' : 'cursor-pointer'}`}>
            <div className="flex items-center gap-3">
              <input type="checkbox" disabled={isReadOnly || secondaryRoof} checked={config.extraOptions?.includes('roofFlashings') ?? false} onChange={(e) => { const next = e.target.checked ? [...(config.extraOptions || []), 'roofFlashings'] : (config.extraOptions || []).filter(x => x !== 'roofFlashings'); updateConfig('extraOptions' as any, next); }} className="w-5 h-5 rounded border-zinc-300 text-[var(--theme)] focus:ring-[var(--theme)] disabled:opacity-50" />
              <span className="text-sm font-semibold text-zinc-700">Obróbki krawędzi dachu</span>
            </div>
            <span className="text-xs font-bold text-zinc-500 bg-zinc-100 px-2 py-1 rounded">
              {!showPrices ? 'Opcja' : pricing.flash_roof_t === 'pct' ? `+${safeNum(pricing.flash_roof_v)}%` : `+${safeNum(pricing.flash_roof_v)} zł`}
            </span>
          </label>

          {customAddons.filter((opt: {id: string; label?: string}) => isAddonAvailable(config, opt)).map((opt: any) => {
            const included = isPir && isReinforcedFrameAddon(opt);
            const isActive = included || (config.extraOptions || []).includes(opt.id);
            let priceLabel = `+${safeNum(opt.price)} zł`;
            if (isAnchoringAddon(opt)) priceLabel = `+${getAnchoringPrice(config)} zł`;
            else if (opt.type === 'pct' || opt.type === 'pct_total' || opt.type === 'pct_base') priceLabel = `+${safeNum(opt.price)}%`;
            else if (opt.type === 'm2') priceLabel = `+${safeNum(opt.price)} zł / m²`;
            else if (opt.type === 'mb') priceLabel = `+${safeNum(opt.price)} zł / mb`;

            if (included) priceLabel = showPrices ? 'W cenie PIR' : 'W zestawie PIR';
            else if (!showPrices) priceLabel = 'Opcja';
            return (
              <label key={opt.id} className={`flex items-center justify-between p-3 rounded-lg border border-zinc-200 hover:bg-zinc-50 transition-colors bg-white shadow-sm ${isReadOnly ? 'cursor-not-allowed opacity-90' : 'cursor-pointer'}`}>
                <div className="flex items-center gap-3">
                  <input type="checkbox" disabled={isReadOnly || included} checked={isActive} onChange={(e) => { const next = e.target.checked ? [...(config.extraOptions || []), opt.id] : (config.extraOptions || []).filter(x => x !== opt.id); updateConfig('extraOptions' as any, next); }} className="w-5 h-5 rounded border-zinc-300 text-[var(--theme)] focus:ring-[var(--theme)] disabled:opacity-50" />
                  <span className="text-sm font-semibold text-zinc-700">{opt.label}</span>
                </div>
                <span className="text-xs font-bold text-zinc-500 bg-zinc-100 px-2 py-1 rounded">{priceLabel}</span>
              </label>
            );
          })}
        </div>
      </Section>

      <Section title="Kolory Garażu i Przetłoczenia" icon={<PaintBucket size={20} />}>
        <div className="mb-6">
          {isPir ? <p className="text-sm text-zinc-600">Ściany PIR: panele z widocznymi łączeniami. Przetłoczenia blachy dotyczą tylko wariantu standardowego.</p> : <>
          <h3 className="font-bold text-sm mb-3 uppercase tracking-wider text-zinc-500">Wzór Przetłoczenia Ścian</h3>
          <div className="grid grid-cols-2 gap-3">
            {[
              { id: 'pionowe-t7', label: 'Pionowe T-7', lines: '|||||||||||' },
              { id: 'poziome-t7', label: 'Poziome T-7', lines: '========' },
              { id: 'pionowe-t14', label: 'Pionowe T-14', lines: '| | | | |' },
              { id: 'poziome-t14', label: 'Poziome T-14', lines: '= = = =' },
              { id: 'pionowe-t17', label: 'Pionowe T-17 (mini rąbek)', lines: '|  |  |  |' },
              { id: 'poziome-t17', label: 'Poziome T-17', lines: '=  =  =  =' },
              { id: 'pionowe-rabek', label: 'Blacha na rąbek', lines: '|    |    |' },
            ].map(prof => (
              <button 
                key={prof.id} 
                disabled={isReadOnly}
                onClick={() => updateConfig('wallProfile', prof.id as SheetProfile)}
                className={`p-3 rounded-xl border-2 flex flex-col items-center justify-center gap-2 transition-all ${config.wallProfile === prof.id ? 'border-[var(--theme)] bg-zinc-50' : 'border-zinc-200 hover:border-zinc-300 bg-white'} ${isReadOnly ? 'opacity-90 cursor-not-allowed' : ''}`}
              >
                <div className="w-12 h-10 border-t-2 border-l-2 border-r-2 border-zinc-800 flex items-center justify-center overflow-hidden relative bg-white">
                  <div className="absolute inset-0 opacity-20 text-[8px] font-mono flex items-center justify-center tracking-tighter">
                    {prof.lines}
                  </div>
                </div>
                <span className="text-xs font-semibold text-zinc-700">{prof.label}</span>
              </button>
            ))}
          </div></>}
        </div>

        <div className="bg-zinc-900 text-white rounded-xl overflow-hidden shadow-lg">
          <div className="p-4 flex items-center justify-between border-b border-zinc-800">
            <h3 className="font-bold tracking-widest flex items-center gap-2"><PaintBucket size={16}/> KOLORY GARAŻU</h3>
          </div>
          <div className="p-2 flex flex-col">
            {[
              { label: 'Kolor ścian', key: 'wallColor' },
              { label: 'Kolor dachu', key: 'roofColor' },
              { label: gates.length > 1 ? 'Bramy (wszystkie)' : 'Brama', key: 'gateColor' },
              { label: 'Kolor drzwi', key: 'doorColor' },
              { label: 'Kolor okien', key: 'windowColor' },
              { label: 'Kolor rynien', key: 'gutterColor' },
              { label: 'Obróbki narożne', key: 'cornerFlashingColor' },
              { label: 'Obróbki dachu', key: 'roofFlashingColor' },
            ].filter(item => !secondaryRoof || !['roofColor','roofFlashingColor','gutterColor'].includes(item.key)).map((item) => {
              const colorData = getColorData(config[item.key as keyof GarageConfig] as string);
              const isEditingThis = activeColorEdit === item.key;
              
              return (
                <React.Fragment key={item.key}>
                  <div className={`grid grid-cols-[minmax(0,1fr)_minmax(0,140px)_36px] items-center gap-3 rounded-lg p-3 transition-colors ${isEditingThis ? 'bg-zinc-800' : 'hover:bg-zinc-800'}`}>
                    <span className="text-sm font-medium leading-tight text-zinc-300">{item.label}:</span>
                    <div className="flex min-w-0 items-center gap-2">
                        {colorData.texture ? (
                          <div className="h-8 w-8 shrink-0 rounded-lg border border-zinc-600 bg-cover bg-center shadow-md" style={{backgroundImage: `url(${colorData.texture})`}}></div>
                        ) : (
                          <div className="h-8 w-8 shrink-0 rounded-lg border border-zinc-600 shadow-md" style={{backgroundColor: colorData.hex}}></div>
                        )}
                        <span className="min-w-0 break-words text-xs font-bold leading-tight">{colorData.label}</span>
                    </div>
                    {!isReadOnly ? (
                        <button 
                          onClick={() => setActiveColorEdit(isEditingThis ? null : item.key)}
                          aria-label={`Zmień: ${item.label}`}
                          className={`grid h-9 w-9 place-items-center rounded-lg border bg-zinc-800 transition-colors ${isEditingThis ? 'border-[var(--theme)] text-[var(--theme)]' : 'border-zinc-700 hover:border-zinc-500'}`}
                        >
                          <Edit2 size={14} />
                        </button>
                    ) : <span />}
                  </div>
                  {isEditingThis && !isReadOnly && <InlineColorSelector />}
                </React.Fragment>
              );
            })}
            
            <div className="flex items-center justify-between p-3 rounded-lg hover:bg-zinc-800 transition-colors border-t border-zinc-800 mt-2">
              <span className="text-sm font-medium text-zinc-300">Ściągnięcie folii:</span>
              <div className="flex items-center gap-4">
                <span className="text-xs font-bold w-24 text-right text-zinc-400">{config.removeFoil ? 'Tak' : 'Nie'}</span>
                {!isReadOnly && (
                  <button onClick={() => updateConfig('removeFoil', !config.removeFoil)} className="p-2 rounded bg-zinc-800 border border-zinc-700 hover:border-[var(--theme)] hover:text-[var(--theme)] transition-colors"><Edit2 size={14} /></button>
                )}
              </div>
            </div>
          </div>
          
          {!isReadOnly && (
            <div className="p-4 border-t border-zinc-800 bg-zinc-950">
              <label className="flex items-center gap-3 cursor-pointer">
                <input type="checkbox" checked={config.applyColorToAll} onChange={(e) => updateConfig('applyColorToAll', e.target.checked)} className="w-5 h-5 rounded border-zinc-700 bg-zinc-800 text-[var(--theme)]" />
                <span className="text-sm font-medium text-zinc-300">Użyj koloru dla wszystkich elementów</span>
              </label>
            </div>
          )}
        </div>
      </Section>
      
      <div className="mt-8 bg-zinc-900 border border-zinc-800 rounded-2xl p-6 shadow-xl text-white">
        {!isReadOnly && showPrices && (
          <div className="flex flex-col gap-2 mb-4">
            <label className="text-sm font-semibold text-zinc-300">Województwo {!isOfferMode && <span className="text-red-500">*</span>}</label>
            <select 
              value={region} 
              onChange={(e) => setRegion(e.target.value)} 
              className="p-3 rounded-lg text-zinc-900 bg-white border-none outline-none font-medium focus:ring-2" 
              style={{accentColor: 'var(--theme)'}} 
              required={!isOfferMode} 
            >
              <option value="" disabled>Wybierz z listy...</option>
              {WOJEWODZTWA.map(w => <option key={w} value={w}>{w}</option>)}
            </select>
          </div>
        )}
        {showPrices ? <div className={`flex justify-between items-end mb-6 ${isReadOnly ? 'pb-0 border-none' : 'pb-4 border-b border-zinc-700'}`}>
          <span className="text-zinc-400 font-medium">Cena całkowita:</span>
          <span className="text-3xl font-extrabold text-[var(--theme)]">{calculatedPrice} zł</span>
        </div> : !isReadOnly && <p className="mb-5 border-b border-zinc-700 pb-4 text-sm leading-relaxed text-zinc-300">Wyślij nam swój projekt – przygotujemy wycenę z montażem i odezwiemy się najszybciej, jak to możliwe.</p>}
        
        <button 
          onClick={() => setIsGeneratingAR && setIsGeneratingAR(true)} 
          disabled={isGeneratingAR}
          className="w-full flex items-center justify-center gap-2 font-bold py-3 px-6 rounded-xl text-zinc-900 bg-zinc-100 hover:bg-zinc-200 transition-all shadow-sm mb-3 disabled:opacity-50"
        >
          <Smartphone size={18} /> {isGeneratingAR ? 'Generowanie pakietu...' : 'Zobacz Garaż w AR (Na żywo)'}
        </button>

        {isOfferMode && (
          <button
            onClick={() => setIsOfferOpen(true)}
            disabled={assemblyDisabled}
            className="mb-3 flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-6 py-4 text-lg font-black uppercase text-white shadow-md transition-all hover:bg-orange-700"
          >
            <FileText size={20} /> Przygotuj ofertę
          </button>
        )}

        {!isReadOnly && !isOfferMode && !showPrices && (
          <button
            onClick={() => onRequestQuote?.()}
            disabled={assemblyDisabled}
            className="w-full font-black py-4 px-6 rounded-xl text-lg uppercase transition-all shadow-md bg-[var(--theme)] hover:opacity-90 text-white cursor-pointer disabled:opacity-50 flex justify-center items-center gap-2"
          >
            {assemblyDisabled ? 'Wybierz układ z jednym garażem' : <><Mail size={20} /> Poproś o wycenę</>}
          </button>
        )}

        {!isReadOnly && !isOfferMode && showPrices && (
          <button 
            onClick={handleCheckout} 
            disabled={isProcessing || assemblyDisabled}
            className="w-full font-bold py-4 px-6 rounded-xl text-lg uppercase transition-all shadow-md bg-[var(--theme)] hover:opacity-90 text-white cursor-pointer disabled:opacity-50 flex justify-center items-center gap-2"
          >
            {assemblyDisabled ? 'Wybierz układ z jednym garażem' : isProcessing ? 'Przekierowywanie do kasy...' : 'Kupuję i płacę'}
          </button>
        )}
      </div>

      {isOfferOpen && (
        <OfferDialog onCaptureViewsChange={onCaptureViewsChange}
          config={orderConfig}
          estimatedPrice={calculatedPrice}
          colors={dbColors}
          addons={customAddons}
          selectedWall={selectedWall}
          setSelectedWall={setSelectedWall}
          storeUrl={storeUrl || appData?.storeUrl}
          requestARExport={requestARExport}
          onClose={() => setIsOfferOpen(false)}
        />
      )}
    </div>
  );
}
