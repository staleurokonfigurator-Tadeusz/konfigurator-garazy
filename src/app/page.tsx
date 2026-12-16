"use client";

import React, { useState, UIEvent, useEffect, useRef, useCallback } from 'react';
import { GarageConfig, ProductType, WallFace, type AppData } from '@/types';
import ConfigPanel from '@/components/ConfigPanel';
import CarportConfigPanel from '@/components/CarportConfigPanel';
import PergolaConfigPanel from '@/components/PergolaConfigPanel';
import TrashConfigPanel from '@/components/TrashConfigPanel';
import { v4 as uuidv4 } from 'uuid';
import dynamic from 'next/dynamic';
import { Car, Columns2, DoorOpen, Eye, FileDown, Layers3, Mail, Share2, Sparkles, X } from 'lucide-react';
import { CarFitBadge, CompareDialog, EMPTY_QUOTE_DRAFT, FoundationDialog, QuickStartCard, QuoteDialog, ShareDialog, VisualizationDialog, type QuoteDraft, type QuoteState, type SavedVariant, type VisualizationState } from '@/components/GarageExtras';
import { customerRows, quoteMaterialSections, quoteSpecRows, type QuoteCustomer } from '@/lib/quoteSummary';
import { buildShareUrl, encodeShareConfig } from '@/lib/projectShare';
import { createQuoteNumber, requestInstallDistance, sendQuoteRequest } from '@/lib/wordpressBridge';
import { getThreePerformanceProfile } from '@/lib/threePerformance';
import type { VisualizationCaptureFn, VisualizationMode } from '@/components/VisualizationCapture';
import type { CarType } from '@/lib/garagePresets';
import { decodeShareConfig } from '@/lib/projectShare';
import { calculateGaragePrice, calculateGaragePriceBreakdown } from '@/lib/garagePricing';
import { pricesVisible } from '@/lib/priceVisibility';
import { isWoodColor, localWoodTexture, withBuiltInColors } from '@/lib/woodTextures';
import type { ViewerTool } from '@/components/ViewerKit';
import Script from 'next/script';
import AssemblyPanel from '@/components/AssemblyPanel';
import { standaloneUnit, hasSharedAssemblyRoof, getAssemblyLayout } from '@/lib/garageAssembly';
import ProjectToolbar from '@/components/ProjectToolbar';
import CookieNotice from '@/components/CookieNotice';
import { projectStorageKey, readDraft, writeDraft } from '@/lib/projectStorage';
import { cleanUnavailableOptions, fitElementsToWalls } from '@/lib/garageOptions';
import { setLegalSiteOrigin } from '@/lib/legalLinks';
import { flushAnalytics, initAnalytics, track } from '@/lib/analytics';
import { setOfferDefaults, setOfferPrefillFromParam } from '@/lib/offerPrefill';

// Element <model-viewer> (web component) – React traktuje go jak zwykły znacznik HTML.
const ModelViewer = 'model-viewer' as unknown as React.FC<React.HTMLAttributes<HTMLElement> & Record<string, unknown>>;

const LoadingFallback = () => (
  <div className="flex flex-col items-center justify-center h-full w-full bg-zinc-900 text-[var(--theme,orange)]">
    <div className="w-12 h-12 border-4 border-current border-t-transparent rounded-full animate-spin mb-4"></div>
    <p className="text-xs font-bold tracking-widest text-zinc-400 uppercase">Wczytywanie środowiska 3D...</p>
  </div>
);

const CanvasArea = dynamic(() => import('@/components/CanvasArea'), { ssr: false, loading: LoadingFallback });
const CarportCanvasArea = dynamic(() => import('@/components/CarportCanvasArea'), { ssr: false, loading: LoadingFallback });
const PergolaCanvasArea = dynamic(() => import('@/components/PergolaCanvasArea'), { ssr: false, loading: LoadingFallback });
const TrashCanvasArea = dynamic(() => import('@/components/TrashCanvasArea'), { ssr: false, loading: LoadingFallback });

const DEFAULT_RAL_9006_ID = 'ral-9006';

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
/** Czeka (do 5 s), aż scena 3D zarejestruje funkcję robiącą ujęcia, i daje jej chwilę na ułożenie widoku. */
async function waitForCapture(ref: { current: VisualizationCaptureFn | null }, settle: boolean) {
  const started = Date.now();
  while (!ref.current && Date.now() - started < 5000) await sleep(100);
  await sleep(settle ? 1500 : 450);
  return ref.current;
}

const findRal9006Id = (colors: Array<{ id?: string; label?: string }> = []) => {
  const ral9006 = colors.find(color => `${color.id || ''} ${color.label || ''}`.toLowerCase().includes('9006'));
  return ral9006?.id || DEFAULT_RAL_9006_ID;
};

const applyDefaultRal9006 = (config: GarageConfig, colorId: string): GarageConfig => ({
  ...config,
  wallColor: colorId,
  roofColor: colorId,
  gateColor: colorId,
  doorColor: colorId,
  windowColor: colorId,
  cornerFlashingColor: colorId,
  roofFlashingColor: colorId,
  gutterColor: colorId,
  carportBaseColor: colorId,
  carportInsertColor: colorId,
});

const INITIAL_CONFIG: GarageConfig = {
  width: 300, length: 500, height: 210,
  roofType: 'dual-slope', gutters: false,
  elements: [{ id: uuidv4(), type: 'gate', wall: 'front', x: 0, y: 0, width: 250, height: 200, clearanceHeight: 190, gateType: 'up-and-over', hingeSide: 'left', profile: 'poziome-t14' }],
  applyColorToAll: false,
  removeFoil: false,
  roofColor: DEFAULT_RAL_9006_ID, roofProfile: 'pionowe-t7',
  wallColor: DEFAULT_RAL_9006_ID, wallProfile: 'poziome-t14',
  gateColor: DEFAULT_RAL_9006_ID, gateProfile: 'poziome-t14',
  doorColor: DEFAULT_RAL_9006_ID, doorProfile: 'poziome-t14',
  cornerFlashingColor: DEFAULT_RAL_9006_ID,
  roofFlashingColor: DEFAULT_RAL_9006_ID,
  gutterColor: DEFAULT_RAL_9006_ID,
  windowColor: DEFAULT_RAL_9006_ID,
  carportBaseColor: DEFAULT_RAL_9006_ID,
  carportInsertColor: DEFAULT_RAL_9006_ID,
};

// Dane zapasowe, gdy aplikacja jest otwarta bez WordPressa (np. podgląd na Vercelu).
const FALLBACK_DATA = {
  storeUrl: "https://konfigurator.staleuro.pl/konfigurator", themeColor: "#dc2626",
  baseConfig: { w: 300, l: 500, h: 210, p: 5000 },
  pricing: { 
    sqm_t: 'fixed', sqm_v: 150, door_t: 'fixed', door_v: 500, window_t: 'fixed', window_v: 300, skylight_t: 'fixed', skylight_v: 150, 
    wood_t: 'pct', wood_v: 15, gutter_t: 'pct', gutter_v: 5, flash_corner_t: 'fixed', flash_corner_v: 100, flash_roof_t: 'fixed', flash_roof_v: 100
  },
  addons: [], colors: []
};

const CONFIG_STEPS = [
  { id: 1, label: 'Dach' },
  { id: 2, label: 'Wymiary' },
  { id: 3, label: 'Bramy i Okna' },
  { id: 4, label: 'Opcje i Kolory' }
];

export default function Home() {
  const [config, setConfig] = useState<GarageConfig>(INITIAL_CONFIG);
  const [appData, setAppData] = useState<AppData | null>(null);
  const [activeGarage, setActiveGarage] = useState<0 | 1>(0);
  const [selectedWall, setSelectedWall] = useState<WallFace>('front');
  const [isCapturingOfferViews, setIsCapturingOfferViews] = useState(false);
  const [activeStep, setActiveStep] = useState(1);
  // Na telefonie przycisk „Poproś o wycenę” jest przyklejony do dołu, dopóki klient nie dojdzie do końca panelu.
  const [panelAtEnd, setPanelAtEnd] = useState(false);
  const [isReadOnly, setIsReadOnly] = useState(false);
  const [activeDimId, setActiveDimId] = useState<string | null>(null);
  const [wpAdminUrl, setWpAdminUrl] = useState("");
  const [storeUrl, setStoreUrl] = useState("");
  const [isOfferMode, setIsOfferMode] = useState(false);
  const [activeOfferProduct, setActiveOfferProduct] = useState<ProductType>('garage');
  const offerProductConfigs = useRef<Partial<Record<ProductType, GarageConfig>>>({});

  const [isGeneratingAR, setIsGeneratingAR] = useState<boolean>(false);
  const [arBlobUrl, setArBlobUrl] = useState<string | null>(null);
  const offerExportRef = useRef<{ resolve: (blob: Blob) => void; reject: (error: Error) => void } | null>(null);

  // Narzędzia podglądu: auto w garażu, bramy, udostępnianie, porównanie, rysunek PDF.
  const [carType, setCarType] = useState<CarType | null>(null);
  const [gatesOpen, setGatesOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [variantA, setVariantA] = useState<SavedVariant | null>(null);
  const [currentVariant, setCurrentVariant] = useState<SavedVariant | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [foundationOpen, setFoundationOpen] = useState(false);
  // Wizualizacja: realistyczne ujęcia z każdej strony + rzuty w jednym PDF.
  const [visualization, setVisualization] = useState<VisualizationState | null>(null);
  const [quote, setQuote] = useState<QuoteState | null>(null);
  const [quoteDraft, setQuoteDraft] = useState<QuoteDraft>(EMPTY_QUOTE_DRAFT);
  const [capturingVisualization, setCapturingVisualization] = useState(false);
  const visualizationCapture = useRef<VisualizationCaptureFn | null>(null);
  const registerVisualization = useCallback((capture: VisualizationCaptureFn | null) => { visualizationCapture.current = capture; }, []);

  const initialProject = useRef<GarageConfig>(INITIAL_CONFIG);
  const [projectKey, setProjectKey] = useState('');
  const [draftError, setDraftError] = useState(false);
  // Embed data and browser storage are available only after hydration.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const params = new URLSearchParams(window.location.search);
    const initDataRaw = params.get('init_data');
    const savedConfigBase64 = params.get('load_config');
    const storeUrl = params.get('store_url');
    // Stan zależy od parametrów strony osadzającej i musi zostać odczytany po hydracji.
    const offerMode = params.get('offer_mode') === '1';
    setIsOfferMode(offerMode);

    if (storeUrl) {
      const decodedStoreUrl = decodeURIComponent(storeUrl).replace(/\/$/, "");
      setStoreUrl(decodedStoreUrl);
      setWpAdminUrl(`${decodedStoreUrl}/wp-admin/admin.php?page=garage-orders`);
    }

    let payload = FALLBACK_DATA as AppData;
    if (initDataRaw) {
      try { payload = JSON.parse(decodeURIComponent(escape(window.atob(decodeURIComponent(initDataRaw))))); }
      catch { /* Use standalone defaults if embed data is invalid. */ }
    }
    // Wymiary bazowe muszą być liczbami – brak ich w danych z WordPressa nie może zatrzymać aplikacji.
    const base = { ...FALLBACK_DATA.baseConfig, ...payload.baseConfig };
    payload = { ...payload, baseConfig: { w: Number(base.w) || 300, l: Number(base.l) || 500, h: Number(base.h) || 210, p: Number(base.p) || 0 } };
    setLegalSiteOrigin(storeUrl ? decodeURIComponent(storeUrl) : payload.storeUrl);
    setOfferDefaults(storeUrl ? decodeURIComponent(storeUrl) : payload.storeUrl);
    setOfferPrefillFromParam(params.get('offer_customer'));
    // Statystyki tylko dla klientów (nie w panelu wycen i nie w podglądzie zamówienia).
    initAnalytics({ enabled: !offerMode && !savedConfigBase64, storeUrl: storeUrl ? decodeURIComponent(storeUrl) : payload.storeUrl });
    track('open', payload.activeType || 'garage', true);
    // Kolory wbudowane w aplikację (np. Winchester jasny), jeśli WordPress ich jeszcze nie ma.
    // Dekory drewnopodobne bierzemy z plików aplikacji (próbki kolorów działają bez zewnętrznych serwerów i CORS).
    payload = { ...payload, colors: withBuiltInColors(payload.colors || []).map(color => isWoodColor(color) ? { ...color, texture: localWoodTexture(color) || color.texture } : color) } as typeof payload;
    setAppData(payload);
    const initial = applyDefaultRal9006({ ...INITIAL_CONFIG,
      width: payload.baseConfig!.w!, length: payload.baseConfig!.l!, height: payload.baseConfig!.h!,
    }, findRal9006Id(payload.colors));
    initialProject.current = initial;
    // Projekt udostępniony linkiem: wtyczka przekazuje ?projekt= jako share_config.
    const sharedCode = params.get('share_config');
    if (sharedCode && !savedConfigBase64) {
      setConfig(initial);
      decodeShareConfig(sharedCode).then(shared => {
        if (shared) setConfig(fitElementsToWalls(cleanUnavailableOptions({ ...initial, ...shared }, payload.addons || [])));
      });
      return;
    }
    if (savedConfigBase64) {
      try {
        // Starsze zapisane projekty mogą nie mieć nowszych pól – uzupełniamy je wartościami domyślnymi.
        const saved = JSON.parse(decodeURIComponent(escape(window.atob(decodeURIComponent(savedConfigBase64))))) as Partial<GarageConfig>;
        setConfig(fitElementsToWalls({ ...initial, ...saved, elements: Array.isArray(saved.elements) ? saved.elements : [] }));
        setIsReadOnly(true);
      } catch { setConfig(initial); }
      return;
    }
    if (offerMode && (!payload.activeType || payload.activeType === 'garage')) {
      const key = projectStorageKey(storeUrl || payload.storeUrl || '', true);
      let draft: GarageConfig | null = null;
      try { draft = readDraft(window.localStorage, key); } catch { setDraftError(true); }
      setConfig(cleanUnavailableOptions(draft || initial, payload.addons || []));
      setProjectKey(key);
    } else { setConfig(initial); }
  }, []);

  useEffect(() => {
    if (!isOfferMode || activeOfferProduct !== 'garage' || !projectKey || isReadOnly) return;
    try { writeDraft(window.localStorage, projectKey, config); setDraftError(false); }
    catch { setDraftError(true); }
  }, [config, projectKey, isReadOnly, isOfferMode, activeOfferProduct]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const setGarageConfig = useCallback<React.Dispatch<React.SetStateAction<GarageConfig>>>(next => {
    setConfig(previous => cleanUnavailableOptions(typeof next === 'function' ? next(previous) : next, appData?.addons || []));
  }, [appData]);
  const editSecond = activeGarage === 1 && Boolean(config.assembly);
  const editLayout = getAssemblyLayout(config);
  const editedConfig = editSecond ? editLayout.second! : (config.assembly ? {...editLayout.first,assembly:config.assembly} : config);
  const setEditedConfig: React.Dispatch<React.SetStateAction<GarageConfig>> = next => setGarageConfig(previous => {
    if (editSecond && previous.assembly) {
      const second = standaloneUnit(cleanUnavailableOptions(typeof next === 'function' ? next(previous.assembly.second) : next, appData?.addons || []), 'right');
      const commonHeight = hasSharedAssemblyRoof({...previous,roofType:second.roofType}) && second.height !== previous.assembly.second.height;
      return {...previous,roofType:second.roofType,height:commonHeight ? second.height : previous.height,assembly:{...previous.assembly,second}};
    }
    const unit = typeof next === 'function' ? next({...previous,height:editedConfig.height}) : next;
    return previous.assembly ? {...standaloneUnit(unit,'left'),assembly:{...previous.assembly,second:{...previous.assembly.second,roofType:unit.roofType,height:hasSharedAssemblyRoof({...previous,roofType:unit.roofType}) && unit.height !== previous.height ? unit.height : previous.assembly.second.height}}} : unit;
  });
  const resetProject = () => {
    setGarageConfig({ ...initialProject.current, elements: initialProject.current.elements.map(element => ({...element, id:uuidv4()})) });
    setSelectedWall('front'); setActiveDimId(null); setActiveStep(1);
  };

  const switchOfferProduct = (next: ProductType) => {
    if (next === activeOfferProduct) return;
    offerProductConfigs.current[activeOfferProduct] = config;
    const saved = offerProductConfigs.current[next];
    if (saved) setConfig(saved);
    else if (next === 'trash') {
      const defaults = appData?.trashConfig || appData?.baseConfig || {};
      setConfig({
        ...applyDefaultRal9006(INITIAL_CONFIG, findRal9006Id(appData?.colors || [])),
        productType: 'trash', width: Number(defaults.w) || 300, length: Number(defaults.l) || 300,
        height: Number(defaults.h) || 220, roofType: 'slope-back', elements: [],
        trashPanelPattern: 'wide', trashPanelColors: {},
      });
    } else setConfig(offerProductConfigs.current.garage || initialProject.current);
    setActiveOfferProduct(next);
    setSelectedWall('front');
    setActiveDimId(null);
  };

  useEffect(() => () => {
    if (arBlobUrl) URL.revokeObjectURL(arBlobUrl);
  }, [arBlobUrl]);

  // Dotarcie do kolejnych kroków konfiguratora (raz na otwarcie) – do statystyk ścieżki klienta.
  useEffect(() => { track('step', ['dach', 'wymiary', 'bramy', 'opcje'][activeStep - 1] || '', true); }, [activeStep]);

  const handleScroll = (e: UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget;
    const scrollableHeight = target.scrollHeight - target.clientHeight;
    if (scrollableHeight <= 0) return;
    const scrollPercentage = target.scrollTop / scrollableHeight;
    setPanelAtEnd(scrollPercentage > 0.94);
    if (scrollPercentage < 0.20) setActiveStep(1);
    else if (scrollPercentage < 0.45) setActiveStep(2);
    else if (scrollPercentage < 0.70) setActiveStep(3);
    else setActiveStep(4);
  };

  const handleExportAR = useCallback((url: string) => {
    setIsGeneratingAR(false);
    if (offerExportRef.current) {
      const pending = offerExportRef.current;
      offerExportRef.current = null;
      if (!url) {
        pending.reject(new Error('Nie udało się wyeksportować modelu AR.'));
        return;
      }
      fetch(url)
        .then(response => response.blob())
        .then(blob => pending.resolve(blob))
        .catch(() => pending.reject(new Error('Nie udało się odczytać modelu AR.')))
        .finally(() => URL.revokeObjectURL(url));
      return;
    }
    if (url) {
      track('ar', '', true);
      setArBlobUrl(previousUrl => {
        if (previousUrl) URL.revokeObjectURL(previousUrl);
        return url;
      });
    } else {
      alert("Wystąpił błąd podczas przygotowywania modelu AR. Odśwież stronę i spróbuj ponownie.");
    }
  }, []);

  const requestOfferARExport = useCallback(() => new Promise<Blob>((resolve, reject) => {
    if (offerExportRef.current) {
      reject(new Error('Eksport modelu AR jest już uruchomiony.'));
      return;
    }
    offerExportRef.current = { resolve, reject };
    setIsGeneratingAR(true);
    window.setTimeout(() => {
      if (!offerExportRef.current) return;
      offerExportRef.current = null;
      setIsGeneratingAR(false);
      reject(new Error('Eksport modelu AR przekroczył limit czasu.'));
    }, 45_000);
  }), []);

  const snapshotCanvas = () => {
    try { return (document.querySelector('main canvas') as HTMLCanvasElement | null)?.toDataURL('image/jpeg', 0.72) || ''; }
    catch { return ''; }
  };
  /* Zapytanie o wycenę: formularz → wizualizacja PDF (ujęcia, wymiary, rzuty, specyfikacja) → e-mail. */
  const openQuote = () => {
    track('quote_open', '', true);
    setQuote(current => current?.status === 'sending' ? current : { status: 'form' });
  };
  const sendQuote = async () => {
    if (quote?.status === 'sending') return;
    const productType = activeProductType || 'garage';
    const colorLabel = (id?: string) => appData?.colors?.find((color: { id: string; label?: string }) => color.id === id)?.label || id || '—';
    const customer: QuoteCustomer = {
      name: quoteDraft.name.trim(), phone: quoteDraft.phone.trim(), email: quoteDraft.email.trim(),
      street: quoteDraft.street.trim(), postalCode: quoteDraft.postalCode.trim(), city: quoteDraft.city.trim(), notes: quoteDraft.notes.trim(),
      surface: quoteDraft.surface, slab: quoteDraft.slab, installDate: quoteDraft.installDate, smsConsent: quoteDraft.smsConsent,
    };
    const quoteConfig = productType === 'trash' ? { ...config, productType: 'trash' as const } : config;
    const spec = quoteSpecRows(quoteConfig, colorLabel, appData?.addons || []);
    setQuote({ status: 'sending', step: 'Przygotowuję wizualizację…', progress: 0.03 });
    try {
      const quoteNumber = createQuoteNumber();
      const pageUrl = storeUrl || appData?.storeUrl || window.location.href;
      // Odległość liczy serwer (jak w e-mailu); pytamy równolegle z przygotowaniem ujęć.
      const distancePromise = productType === 'garage'
        ? requestInstallDistance({ postalCode: customer.postalCode, city: customer.city, storeUrl: storeUrl || appData?.storeUrl }).catch(() => null)
        : Promise.resolve(null);
      let shareUrl = '';
      try { shareUrl = buildShareUrl(pageUrl, productType, await encodeShareConfig(quoteConfig)); } catch { shareUrl = ''; }
      const productName = productType === 'carport' ? 'wiata' : productType === 'pergola' ? 'pergola' : productType === 'trash' ? 'wiata śmietnikowa' : 'garaż';
      const summary = `${productName} ${quoteConfig.width} × ${quoteConfig.length} cm, wysokość ${quoteConfig.height} cm`;
      let pdf: Blob | undefined, companyPdf: Blob | undefined, image: Blob | undefined;
      if (productType === 'garage') {
        setCapturingVisualization(true);
        const capture = await waitForCapture(visualizationCapture, gatesOpen || Boolean(carType));
        if (!capture) throw new Error('Scena 3D nie jest gotowa.');
        const shots = await capture({
          mode: 'fast', width: 1400,
          onProgress: (done, total) => setQuote(current => current && current.status === 'sending' ? { ...current, step: `Przygotowuję wizualizację: ujęcie ${Math.min(total, Math.floor(done) + 1)} z ${total}`, progress: 0.05 + 0.6 * done / Math.max(1, total) } : current),
        });
        setCapturingVisualization(false);
        setQuote({ status: 'sending', step: 'Składam dokument PDF z wymiarami i rzutami…', progress: 0.72 });
        const { generateVisualizationPdf } = await import('@/lib/offerPdf');
        const quoteInfo = { customer: customerRows(customer), spec, number: quoteNumber };
        pdf = await generateVisualizationPdf(config, shots, { brand: pdfBrand(), colorLabel, download: false, quote: quoteInfo });
        // Wersja dla firmy: numer, klient na początku, odległość, link, cena z rozbiciem i lista materiałów.
        try {
          const distance = await distancePromise;
          companyPdf = await generateVisualizationPdf(config, shots, {
            brand: pdfBrand(), colorLabel, download: false, quote: quoteInfo,
            internal: {
              number: quoteNumber,
              createdAt: new Date().toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw', dateStyle: 'long', timeStyle: 'short' }),
              summary, distance: distance || undefined, shareUrl: shareUrl || undefined,
              customer: customerRows(customer),
              price: appData ? calculateGaragePriceBreakdown(config, appData) : undefined,
              materials: quoteMaterialSections(config, colorLabel),
            },
          });
        } catch (error) {
          console.warn('PDF dla firmy nie powstał – wysyłam wersję podstawową.', error);
        }
      } else {
        const snapshot = snapshotCanvas();
        if (snapshot) image = await (await fetch(snapshot)).blob();
      }
      setQuote({ status: 'sending', step: 'Wysyłam zapytanie…', progress: 0.88 });
      const result = await sendQuoteRequest({
        payload: JSON.stringify({
          customer, spec, product: productName, shareUrl, website: quoteDraft.website, number: quoteNumber,
          summary,
          estimatedPrice: productType === 'garage' ? calculateGaragePrice(config, appData || {}) : undefined,
        }),
        config: JSON.stringify(quoteConfig),
        pdf, companyPdf, image,
        storeUrl: storeUrl || appData?.storeUrl,
      });
      if (!result.ok) throw new Error(result.message || 'Nie udało się wysłać zapytania.');
      setQuote({ status: 'done' });
      setQuoteDraft(EMPTY_QUOTE_DRAFT);
      // Statystyki: co klienci wybierają w wysłanych zapytaniach (bez danych osobowych).
      track('quote_sent', productName);
      track('product', productName);
      track('size', `${quoteConfig.width} × ${quoteConfig.length} cm`);
      if (productType === 'garage') {
        track('roof', ({ 'dual-slope': 'dwuspadowy', 'single-slope': 'jednospadowy', 'flat': 'płaski' } as Record<string, string>)[quoteConfig.roofType] || quoteConfig.roofType);
        track('color', colorLabel(quoteConfig.wallColor));
        track('gates', String(quoteConfig.elements.filter(element => element.type === 'gate').length));
      }
      flushAnalytics();
    } catch (error) {
      console.error(error);
      setQuote({ status: 'error', message: error instanceof Error && error.message !== 'Scena 3D nie jest gotowa.' ? error.message : 'Nie udało się przygotować zapytania. Spróbuj ponownie.' });
    } finally {
      setCapturingVisualization(false);
    }
  };
  const snapshotVariant = (): SavedVariant => ({ config, image: snapshotCanvas(), price: calculateGaragePrice(config, appData || {}), savedAt: Date.now() });
  const openCompare = () => { setCurrentVariant(snapshotVariant()); setCompareOpen(true); };
  const downloadDrawing = async () => {
    if (pdfBusy) return;
    setPdfBusy(true);
    try {
      const { generateDrawingPdf } = await import('@/lib/offerPdf');
      await generateDrawingPdf(config, { brand: /gard-?house/i.test(storeUrl || appData?.storeUrl || '') ? 'gardhouse' : 'staleuro' });
    } catch (error) {
      console.error(error);
      alert('Nie udało się przygotować rysunku PDF. Spróbuj ponownie.');
    } finally { setPdfBusy(false); }
  };
  const pdfBrand = (): 'staleuro' | 'gardhouse' => /gard-?house/i.test(storeUrl || appData?.storeUrl || '') ? 'gardhouse' : 'staleuro';
  const downloadBlob = (blob: Blob, name: string) => {
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = name; link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  };
  const visualizationAbort = useRef<AbortController | null>(null);
  const lastVisualizationMode = useRef<VisualizationMode>('fast');
  const openVisualization = () => {
    if (visualization && (visualization.status === 'working' || visualization.status === 'pdf')) return;
    setVisualization({ status: 'choose', done: 0, total: 7, shots: [] });
  };
  const cancelVisualization = () => { visualizationAbort.current?.abort(); };
  const prepareVisualization = async (mode: VisualizationMode) => {
    if (visualization && (visualization.status === 'working' || visualization.status === 'pdf')) return;
    lastVisualizationMode.current = mode;
    const settle = gatesOpen || Boolean(carType);
    const abort = new AbortController();
    visualizationAbort.current = abort;
    setVisualization({ status: 'working', mode, done: 0, total: 7, shots: [] });
    setCapturingVisualization(true);
    try {
      // Scena przełącza się na „czysty” widok 3D (bramy zamknięte, bez auta i nakładek).
      const capture = await waitForCapture(visualizationCapture, settle);
      if (!capture) throw new Error('Scena 3D nie jest gotowa.');
      const shots = await capture({
        mode,
        signal: abort.signal,
        onProgress: (done, total, realistic) => setVisualization(current => current && current.status === 'working' ? { ...current, done, total, realistic } : current),
      });
      setCapturingVisualization(false);
      setVisualization(current => current && { ...current, status: 'pdf' });
      const { generateVisualizationPdf } = await import('@/lib/offerPdf');
      const colorLabel = (id?: string) => appData?.colors?.find((color: { id: string; label?: string }) => color.id === id)?.label || id || '—';
      const blob = await generateVisualizationPdf(config, shots, { brand: pdfBrand(), colorLabel });
      setVisualization({ status: 'done', mode, done: shots.length, total: shots.length, shots, blob });
      track('visualization', mode);
    } catch (error) {
      if ((error as Error)?.name === 'AbortError') setVisualization(null);
      else {
        console.error(error);
        setVisualization({ status: 'error', mode, done: 0, total: 7, shots: [] });
      }
    } finally {
      if (visualizationAbort.current === abort) visualizationAbort.current = null;
      setCapturingVisualization(false);
    }
  };
  const garageTools: ViewerTool[] = [
    { id: 'visualization', label: 'Przygotuj wizualizację', icon: <Sparkles size={15} />, primary: true, accent: true, onClick: openVisualization },
    { id: 'car', label: carType ? `Auto: ${carType === 'sedan' ? 'osobowe' : 'SUV'}` : 'Pokaż auto', icon: <Car size={15} />, active: Boolean(carType), primary: true, only3d: true,
      onClick: () => setCarType(type => type === null ? 'sedan' : type === 'sedan' ? 'suv' : null) },
    { id: 'gates', label: gatesOpen ? 'Zamknij bramy' : 'Otwórz bramy', icon: <DoorOpen size={15} />, active: gatesOpen, only3d: true,
      onClick: () => setGatesOpen(open => !open) },
    ...(!isReadOnly ? [
      { id: 'share', label: 'Udostępnij projekt', icon: <Share2 size={15} />, onClick: () => setShareOpen(true) },
      { id: 'compare', label: variantA ? 'Porównaj z wariantem A' : 'Porównaj warianty', icon: <Columns2 size={15} />, onClick: openCompare },
    ] : []),
    { id: 'foundation', label: 'Kalkulator fundamentu', icon: <Layers3 size={15} />, onClick: () => setFoundationOpen(true) },
    { id: 'pdf', label: pdfBusy ? 'Przygotowuję PDF…' : 'Rysunek 2D (PDF)', icon: <FileDown size={15} />, onClick: downloadDrawing },
  ];

  if (!appData) return <div className="flex h-screen items-center justify-center bg-zinc-900"><div className="animate-spin w-10 h-10 border-4 border-orange-500 border-t-transparent rounded-full"></div></div>;

  const activeProductType = isOfferMode ? activeOfferProduct : appData?.activeType;
  const stickyQuote = !isOfferMode && !isReadOnly && !pricesVisible(appData, isOfferMode);

  return (
    <>
      {arBlobUrl && <Script type="module" src="https://ajax.googleapis.com/ajax/libs/model-viewer/3.4.0/model-viewer.min.js" strategy="afterInteractive" />}

      {arBlobUrl && (
        <div className="fixed inset-0 z-[999999] bg-zinc-900 flex flex-col">
          <button onClick={() => setArBlobUrl(null)} className="absolute top-6 right-6 z-10 bg-white p-3 rounded-full shadow-lg hover:bg-zinc-200 transition-colors">
            <X size={24} className="text-zinc-900" />
          </button>
          <ModelViewer
            src={arBlobUrl}
            ar="true"
            ar-modes="webxr scene-viewer quick-look"
            camera-controls="true"
            auto-rotate="true"
            shadow-intensity="1.5"
            environment-image="neutral"
            exposure="1"
            style={{ width: '100%', height: '100%' }}
          >
            <button slot="ar-button" className="absolute bottom-10 left-1/2 -translate-x-1/2 bg-[var(--theme)] text-white px-8 py-4 rounded-full font-bold shadow-2xl text-lg flex items-center gap-2 border-2 border-white/20">
              <Eye size={20} /> Zobacz na żywo w skali 1:1
            </button>
          </ModelViewer>
        </div>
      )}

      <main className="garage-configurator flex flex-col md:flex-row h-dvh w-full overflow-hidden bg-zinc-50" style={{ '--theme': appData.themeColor } as React.CSSProperties}>
        <div className={`w-full relative bg-zinc-900 shadow-inner h-[min(28svh,240px)] shrink-0 md:h-full ${isReadOnly ? 'md:w-[65%]' : 'md:w-[60%]'}`}>
          {activeProductType === 'carport' ? (
            <CarportCanvasArea config={config} selectedWall={selectedWall} colors={appData?.colors || []} isGeneratingAR={isGeneratingAR} onExportAR={handleExportAR} />
          ) : activeProductType === 'pergola' ? (
            <PergolaCanvasArea config={config} selectedWall={selectedWall} colors={appData?.colors || []} isGeneratingAR={isGeneratingAR} onExportAR={handleExportAR} />
          ) : activeProductType === 'trash' ? (
            <TrashCanvasArea config={config} selectedWall={selectedWall} activeDimId={activeDimId} colors={appData?.colors || []} isGeneratingAR={isGeneratingAR} onExportAR={handleExportAR} />
          ) : (
            <CanvasArea activeGarage={editSecond ? 1 : 0} cameraOverview={isCapturingOfferViews}
              config={config} 
              selectedWall={selectedWall} 
              colors={appData?.colors || []} 
              activeDimId={activeDimId}
              isGeneratingAR={isGeneratingAR}
              onExportAR={handleExportAR}
              carType={carType}
              gatesOpen={gatesOpen}
              tools={garageTools}
              capturing={capturingVisualization}
              onVisualizationReady={registerVisualization}
              badge={carType ? <CarFitBadge config={config} carType={carType} /> : undefined}
            />
          )}
          {isReadOnly && (
            <div className="absolute top-3 left-3 right-3 md:top-6 md:left-6 md:right-auto pointer-events-none z-10">
              <div className="bg-zinc-900/90 backdrop-blur-md px-3 py-2 md:px-6 md:py-4 rounded-2xl border border-zinc-800 shadow-2xl">
                <h1 className="text-sm md:text-2xl font-black text-white tracking-tight uppercase">Podgląd Produkcyjny <span className="text-[var(--theme)]">3D</span></h1>
                <p className="hidden md:block text-zinc-400 text-sm mt-1">Rozwiń sekcje w panelu i kliknij ikonę oka przy elemencie, by sprawdzić wymiary.</p>
              </div>
            </div>
          )}
          {isGeneratingAR && (
            <div className="absolute inset-0 bg-zinc-900/90 backdrop-blur-md z-50 flex flex-col items-center justify-center text-white">
              <div className="animate-spin w-16 h-16 border-4 border-[var(--theme)] border-t-transparent rounded-full mb-6"></div>
              <h2 className="text-2xl font-black uppercase tracking-widest">Generowanie Pakietu AR</h2>
              <p className="text-zinc-400 mt-2 text-sm max-w-sm text-center">Kompresja geometrii i mapowanie tekstur. Prosimy o chwilę cierpliwości...</p>
            </div>
          )}
        </div>

        <div className={`w-full flex flex-col flex-1 min-h-0 md:h-full bg-white border-l border-zinc-200 shadow-[-4px_0_25px_rgba(0,0,0,0.05)] relative z-10 ${isReadOnly ? 'md:w-[35%]' : 'md:w-[40%]'}`}>
          
          {/* WSKAŹNIK KROKÓW */}
          {!isReadOnly && (
            <div className="p-4 bg-white border-b border-zinc-100 hidden md:block">
              <div className="flex items-center justify-between relative">
                <div className="absolute top-1/2 left-0 w-full h-[2px] bg-zinc-100 -z-10 -translate-y-1/2" />
                {CONFIG_STEPS.map(step => (
                  <div key={step.id} className="flex flex-col items-center gap-1 z-10">
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black transition-colors ${activeStep >= step.id ? 'bg-[var(--theme)] text-white shadow-md shadow-[var(--theme)]/20' : 'bg-zinc-200 text-zinc-500'}`}>
                      {step.id}
                    </div>
                    <span className={`text-[9px] font-bold uppercase tracking-wider ${activeStep >= step.id ? 'text-zinc-800' : 'text-zinc-400'}`}>{step.label}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {isOfferMode && !isReadOnly && <div className="border-b border-zinc-200 bg-zinc-50 p-3">
            <p className="mb-2 text-[10px] font-black uppercase tracking-[0.18em] text-zinc-500">Rodzaj oferty</p>
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-white p-1 shadow-sm ring-1 ring-zinc-200">
              <button type="button" onClick={() => switchOfferProduct('garage')} className={`rounded-lg px-3 py-2 text-sm font-bold ${activeOfferProduct === 'garage' ? 'bg-zinc-900 text-white' : 'text-zinc-600'}`}>Garaż</button>
              <button type="button" onClick={() => switchOfferProduct('trash')} className={`rounded-lg px-3 py-2 text-sm font-bold ${activeOfferProduct === 'trash' ? 'bg-zinc-900 text-white' : 'text-zinc-600'}`}>Wiata śmietnikowa</button>
            </div>
          </div>}

          <div className={`flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 md:p-6 custom-scrollbar scroll-smooth ${stickyQuote ? 'pb-24 md:pb-6' : ''}`} onScroll={handleScroll}>
            {activeProductType === 'carport' ? (
              <CarportConfigPanel config={config} setConfig={setConfig} appData={appData} onRequestQuote={openQuote} />
            ) : activeProductType === 'pergola' ? (
              <PergolaConfigPanel config={config} setConfig={setConfig} appData={appData} onRequestQuote={openQuote} />
            ) : activeProductType === 'trash' ? (
              <TrashConfigPanel config={config} setConfig={setConfig} selectedWall={selectedWall} setSelectedWall={setSelectedWall} appData={appData} isOfferMode={isOfferMode} storeUrl={storeUrl || appData?.storeUrl} requestARExport={requestOfferARExport} onCaptureViewsChange={setIsCapturingOfferViews} activeDimId={activeDimId} setActiveDimId={setActiveDimId} onRequestQuote={openQuote} />
            ) : (
              <>
              {isOfferMode && activeOfferProduct === 'garage' && !isReadOnly && projectKey && <ProjectToolbar config={config} storageKey={projectKey} onLoad={next=>{setGarageConfig(next);setActiveDimId(null);setSelectedWall('front');}} onReset={resetProject} draftError={draftError} />}

              <QuickStartCard config={config} isReadOnly={isReadOnly} onFoundation={() => setFoundationOpen(true)} onVisualize={openVisualization} setConfig={next => { setGarageConfig(next); setActiveGarage(0); setSelectedWall('front'); setActiveDimId(null); }} />

              <ConfigPanel key={editSecond ? 'second' : 'first'}
                assemblyControls={(appData?.features?.twoGarages !== false || config.assembly) && (config.hasCarport || config.assembly) && <AssemblyPanel config={config} setConfig={setGarageConfig} activeGarage={editSecond ? 1 : 0} onSelect={index => {setActiveGarage(index);setActiveDimId(null);setSelectedWall('front');}} enabled={appData?.features?.twoGarages !== false} isReadOnly={isReadOnly} />}
                onDisableCarports={() => {setGarageConfig({...standaloneUnit(config),hasCarport:false});setActiveGarage(0);setActiveDimId(null);}}
                config={editedConfig}
                assemblyConfig={config}
                outerCarportSide={config.assembly ? (editSecond ? 'right' : 'left') : undefined}
                setConfig={setEditedConfig}
                selectedWall={selectedWall} 
                setSelectedWall={setSelectedWall} 
                appData={appData} 
                isGeneratingAR={isGeneratingAR} 
                setIsGeneratingAR={setIsGeneratingAR} 
                isReadOnly={isReadOnly}
                isOfferMode={isOfferMode}
                onCaptureViewsChange={setIsCapturingOfferViews}
                storeUrl={storeUrl || appData?.storeUrl}
                requestARExport={requestOfferARExport}
                activeDimId={activeDimId} 
                setActiveDimId={setActiveDimId}
                onRequestQuote={openQuote}
              />
              </>
            )}
          </div>

          {stickyQuote && !panelAtEnd && !quote && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-white via-white/95 to-white/0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-6 md:hidden">
              <button type="button" onClick={openQuote} className="pointer-events-auto flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--theme)] py-3.5 text-sm font-black uppercase tracking-wide text-white shadow-lg shadow-[var(--theme)]/30">
                <Mail size={18} /> Poproś o wycenę
              </button>
            </div>
          )}
          {isReadOnly && (
            <div className="pt-4 border-t border-zinc-200 bg-white">
              <a href={wpAdminUrl || "#"} className="w-full flex justify-center items-center py-4 font-bold bg-zinc-950 text-white hover:bg-zinc-900 transition-colors">
                ← Wróć do zamówień
              </a>
            </div>
          )}
        </div>
      </main>
      {!isOfferMode && <CookieNotice />}
      {quote && <QuoteDialog state={quote} draft={quoteDraft} setDraft={setQuoteDraft} onSubmit={sendQuote} onClose={() => setQuote(null)} />}
      {visualization && <VisualizationDialog state={visualization} onClose={() => setVisualization(null)} onRetry={() => prepareVisualization(lastVisualizationMode.current)}
        onChoose={prepareVisualization} onCancel={cancelVisualization} lowPower={getThreePerformanceProfile().lowPower}
        onDownload={() => visualization.blob && downloadBlob(visualization.blob, 'wizualizacja-garazu.pdf')} />}
      {foundationOpen && <FoundationDialog config={config} onClose={() => setFoundationOpen(false)} />}
      {shareOpen && <ShareDialog config={config} pageUrl={storeUrl || appData?.storeUrl || (typeof window !== 'undefined' ? window.location.href : '')} productType={activeProductType || 'garage'} onClose={() => setShareOpen(false)} />}
      {compareOpen && currentVariant && <CompareDialog variant={variantA} current={currentVariant} colors={appData?.colors || []} showPrices={pricesVisible(appData, isOfferMode)}
        onClose={() => setCompareOpen(false)}
        onSave={() => { setVariantA(snapshotVariant()); setCompareOpen(false); }}
        onRestore={() => { if (variantA) setGarageConfig(variantA.config); setCompareOpen(false); }} />}
    </>
  );
}
