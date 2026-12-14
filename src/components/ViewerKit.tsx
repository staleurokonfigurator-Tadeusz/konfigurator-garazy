"use client";

/**
 * Wspólne elementy podglądu: niebo z mgłą, kamera 2D (rzut ortogonalny),
 * linie wymiarowe oraz pasek narzędzi nad płótnem. Wszystko poza grupą
 * eksportowaną do AR, więc model GLB pozostaje bez zmian.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { CameraControls, Html, Line, OrthographicCamera, useTexture } from '@react-three/drei';
import CameraControlsImpl from 'camera-controls';
import * as THREE from 'three';
import { legalUrls } from '@/lib/legalLinks';
import { Box, Camera, Maximize2, Minimize2, MoreHorizontal, Ruler, RotateCw, ShieldCheck, Square } from 'lucide-react';

export type ViewMode = '3d' | '2d';
export type PlanView = 'front' | 'back' | 'left' | 'right' | 'top';
export type V3 = [number, number, number];

export interface ViewerState {
  mode: ViewMode;
  planView: PlanView;
  showDimensions: boolean;
  autoRotate: boolean;
}

export const PLAN_VIEW_LABELS: Record<PlanView, string> = {
  front: 'Przód', back: 'Tył', left: 'Lewy bok', right: 'Prawy bok', top: 'Z góry',
};

/* ------------------------------------------------------------------ */
/* Niebo i mgła                                                        */
/* ------------------------------------------------------------------ */

const SKY_TOP = '#6f9bd0';
const SKY_HORIZON = '#dfe7ea';

/** Gradientowe niebo (jedna kula z prostym shaderem) i mgła ukrywająca krawędź trawy. */
export function SkyBackdrop({ fogNear = 28, fogFar = 90 }: { fogNear?: number; fogFar?: number }) {
  const material = useMemo(() => new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(SKY_TOP) },
      horizon: { value: new THREE.Color(SKY_HORIZON) },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; varying vec3 vDir;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
      void main(){ float h = clamp(vDir.y, 0.0, 1.0); vec3 c = mix(horizon, top, pow(h, 0.55));
        // Miękkie cumulusy: rzutowane na „sufit” nieba, zanikają przy horyzoncie.
        vec2 uv = vDir.xz / max(vDir.y + 0.12, 0.05) * 1.3;
        float cloud = smoothstep(0.52, 0.78, fbm(uv + vec2(3.7, 1.3)));
        float fade = smoothstep(0.02, 0.25, vDir.y);
        c = mix(c, vec3(0.97, 0.97, 0.98), cloud * fade * 0.85);
        c -= vec3(0.05) * cloud * fade * smoothstep(0.7, 0.95, fbm(uv * 1.7));
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
      }`,
  }), []);
  useEffect(() => () => material.dispose(), [material]);
  return <>
    <fog attach="fog" args={[SKY_HORIZON, fogNear, fogFar]} />
    <mesh material={material} renderOrder={-10} frustumCulled={false} raycast={() => null} userData={{ rasterOnly: true }}>
      <sphereGeometry args={[400, 24, 12]} />
    </mesh>
  </>;
}

/** Jasne tło „kartki” dla rzutów 2D. */
export function PlanBackdrop() {
  return <color attach="background" args={['#f5f7f9']} />;
}

/* ------------------------------------------------------------------ */
/* Kamery                                                              */
/* ------------------------------------------------------------------ */

export interface SceneBounds { minX: number; maxX: number; minZ: number; maxZ: number; height: number }

/**
 * Rzut ortogonalny – bez perspektywy, więc proporcje na ekranie odpowiadają
 * rzeczywistym wymiarom. Przesuwanie jednym palcem, powiększanie dwoma.
 */
export function PlanCameraRig({ view, bounds }: { view: PlanView; bounds: SceneBounds }) {
  const controlsRef = useRef<CameraControls>(null);
  const cameraRef = useRef<THREE.OrthographicCamera>(null);
  const size = useThree(state => state.size);
  const invalidate = useThree(state => state.invalidate);
  const cx = (bounds.minX + bounds.maxX) / 2, cz = (bounds.minZ + bounds.maxZ) / 2;
  const spanX = bounds.maxX - bounds.minX, spanZ = bounds.maxZ - bounds.minZ;
  const top = view === 'top';
  // Margines na linie wymiarowe po obu stronach.
  const horizontal = (view === 'front' || view === 'back' || top ? spanX : spanZ) + 3.2;
  const vertical = (top ? spanZ : bounds.height) + (top ? 3.6 : 2.4);
  // Miejsce zajęte przez paski przycisków (telefon: wybór rzutu u góry, przyciski na dole).
  const phone = size.width < 768;
  const reserveTop = phone ? 44 : 12, reserveBottom = phone ? 46 : 120;
  const usableHeight = Math.max(80, size.height - reserveTop - reserveBottom);
  const zoom = Math.max(4, Math.min(size.width / horizontal, usableHeight / vertical));
  const screenShift = (reserveBottom - reserveTop) / 2 / zoom; // przesunięcie rysunku nad paski
  const targetY = top ? 0 : bounds.height / 2 - 0.35 - screenShift;
  const far = 60;
  const position: V3 = top ? [cx, far, cz + 0.55 + screenShift] : view === 'front' ? [cx, targetY, bounds.maxZ + far] : view === 'back' ? [cx, targetY, bounds.minZ - far]
    : view === 'left' ? [bounds.minX - far, targetY, cz] : view === 'right' ? [bounds.maxX + far, targetY, cz] : [cx, far, cz];
  const target: V3 = [top ? cx : (view === 'left' || view === 'right' ? (view === 'left' ? bounds.minX : bounds.maxX) : cx), targetY,
    top ? cz + 0.55 + screenShift : (view === 'front' ? bounds.maxZ : view === 'back' ? bounds.minZ : cz)];

  // drei tworzy nową instancję CameraControls po zmianie domyślnej kamery,
  // dlatego ustawienie widoku jest ponawiane dla każdej nowej instancji.
  const viewKey = [view, zoom, ...position, ...target].join('|');
  const applied = useRef<{ controls: CameraControls | null; key: string }>({ controls: null, key: '' });
  useFrame(() => {
    const camera = cameraRef.current, controls = controlsRef.current;
    if (!camera || !controls) return;
    if (applied.current.controls === controls && applied.current.key === viewKey) return;
    applied.current = { controls, key: viewKey };
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    controls.setLookAt(...position, ...target, false);
    controls.zoomTo(zoom, false);
    invalidate();
  });
  useEffect(() => { invalidate(); }, [viewKey, invalidate]);

  return <>
    <OrthographicCamera key={top ? 'top' : 'side'} ref={cameraRef} makeDefault near={0.1} far={400} position={position}
      up={top ? [0, 0, -1] : [0, 1, 0]} zoom={zoom} />
    <CameraControls key={`plan-${top}`} ref={controlsRef} makeDefault minZoom={zoom * 0.5} maxZoom={zoom * 8}
      azimuthRotateSpeed={0} polarRotateSpeed={0}
      mouseButtons={{ left: CameraControlsImpl.ACTION.TRUCK, middle: CameraControlsImpl.ACTION.TRUCK, right: CameraControlsImpl.ACTION.TRUCK, wheel: CameraControlsImpl.ACTION.ZOOM }}
      touches={{ one: CameraControlsImpl.ACTION.TOUCH_TRUCK, two: CameraControlsImpl.ACTION.TOUCH_ZOOM_TRUCK, three: CameraControlsImpl.ACTION.NONE }} />
  </>;
}

/** Powolny obrót kamery wokół modelu (tryb prezentacji). */
export function AutoRotate({ enabled, speed = 0.25 }: { enabled: boolean; speed?: number }) {
  const controls = useThree(state => state.controls) as unknown as CameraControlsImpl | null;
  useFrame((state, delta) => {
    if (!enabled || !controls || typeof controls.rotate !== 'function') return;
    controls.rotate(delta * speed, 0, false);
    state.invalidate();
  });
  // Pierwsza klatka musi zostać zamówiona przy frameloop="demand".
  const invalidate = useThree(state => state.invalidate);
  useEffect(() => { if (enabled) invalidate(); }, [enabled, invalidate]);
  return null;
}

/* ------------------------------------------------------------------ */
/* Wymiary                                                             */
/* ------------------------------------------------------------------ */

const DIM_COLOR = '#1f2937';
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];

export type DimTone = 'dark' | 'light' | 'accent' | 'muted';

export function DimLabel({ position, children, tone = 'dark' }: { position: V3; children: ReactNode; tone?: DimTone }) {
  if (tone === 'muted') return <Html position={position} center zIndexRange={[30, 0]} style={{ pointerEvents: 'none' }}>
    <div className="whitespace-nowrap rounded border border-zinc-300/80 bg-white/85 px-1 py-px text-[9px] font-bold leading-tight text-zinc-600 shadow-sm md:text-[10px]">{children}</div>
  </Html>;
  const cls = tone === 'accent' ? 'bg-[var(--theme,#ea580c)] text-white border-white/40'
    : tone === 'light' ? 'bg-white/95 text-zinc-800 border-zinc-300' : 'bg-zinc-900/90 text-white border-white/20';
  return <Html position={position} center zIndexRange={[40, 0]} style={{ pointerEvents: 'none' }}>
    <div className={`whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[10px] font-black leading-tight shadow-md md:text-[11px] ${cls}`}>{children}</div>
  </Html>;
}

/**
 * Linia wymiarowa: punkty a i b leżą na konstrukcji, `offset` odsuwa linię
 * na zewnątrz. Rysuje linie pomocnicze, kreski zakończeń i opis w środku.
 */
export function DimLine({ a, b, offset, label, tone = 'dark', labelShift = 0.18 }: { a: V3; b: V3; offset: V3; label: ReactNode; tone?: DimTone; labelShift?: number }) {
  // Wymiary drugoplanowe (np. odsunięcia otworów): cieńsze, szare linie.
  const color = tone === 'muted' ? '#6b7280' : DIM_COLOR;
  const weight = tone === 'muted' ? 0.7 : 1;
  const len = Math.hypot(offset[0], offset[1], offset[2]) || 1;
  const dir = scale(offset, 1 / len);
  const a2 = add(a, offset), b2 = add(b, offset);
  const ext = 0.08;
  const along: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const alongLen = Math.hypot(...along) || 1;
  const u = scale(along, 1 / alongLen);
  // Kreska zakończenia: ukośna 45° w płaszczyźnie wyznaczonej przez linię i odsunięcie.
  const tick = (p: V3): V3[] => [add(p, scale(add(u, dir), -0.07)), add(p, scale(add(u, dir), 0.07))];
  const mid = scale(add(a2, b2), 0.5);
  return <group>
    <Line points={[add(a, scale(dir, 0.04)), add(a2, scale(dir, ext))]} color={color} lineWidth={1 * weight} transparent opacity={0.55} />
    <Line points={[add(b, scale(dir, 0.04)), add(b2, scale(dir, ext))]} color={color} lineWidth={1 * weight} transparent opacity={0.55} />
    <Line points={[a2, b2]} color={color} lineWidth={1.6 * weight} />
    <Line points={tick(a2)} color={color} lineWidth={2 * weight} />
    <Line points={tick(b2)} color={color} lineWidth={2 * weight} />
    <DimLabel position={add(mid, scale(dir, labelShift * 0))} tone={tone}>{label}</DimLabel>
  </group>;
}

/** Wymiary ogólne bryły (szerokość, długość, wysokość) dla prostych produktów. */
export function BoxDimensions({ bounds, wallHeight, ridgeHeight, mode, planView, widthLabel = 'Szer.', lengthLabel = 'Dł.' }: {
  bounds: SceneBounds; wallHeight: number; ridgeHeight?: number; mode: ViewMode; planView: PlanView; widthLabel?: string; lengthLabel?: string;
}) {
  const { minX, maxX, minZ, maxZ } = bounds;
  const cm = (m: number) => `${Math.round(m * 100)} cm`;
  const plan = mode === '2d';
  const showWidth = !plan || planView === 'front' || planView === 'back' || planView === 'top';
  const showLength = !plan || planView === 'left' || planView === 'right' || planView === 'top';
  const showHeight = !plan || planView !== 'top';
  const below: V3 = [0, -0.45, 0];
  const widthZ = plan && planView === 'back' ? minZ : maxZ;
  const lengthX = plan && planView === 'left' ? minX : maxX;
  return <group>
    {showWidth && <DimLine a={[minX, 0.01, widthZ]} b={[maxX, 0.01, widthZ]} offset={plan && planView !== 'top' ? below : [0, 0, 0.75]} label={`${widthLabel} ${cm(maxX - minX)}`} />}
    {showLength && <DimLine a={[lengthX, 0.01, maxZ]} b={[lengthX, 0.01, minZ]} offset={plan && planView !== 'top' ? below : [lengthX === minX ? -0.75 : 0.75, 0, 0]} label={`${lengthLabel} ${cm(maxZ - minZ)}`} />}
    {showHeight && (() => {
      const side = plan && (planView === 'left' || planView === 'right');
      const corner: V3 = side ? [lengthX, 0, maxZ] : [plan && planView === 'back' ? maxX : minX, 0, widthZ];
      const off: V3 = side ? [0, 0, planView === 'left' ? 0.7 : 0.7] : [plan && planView === 'back' ? 0.7 : -0.7, 0, 0];
      const far: V3 = side ? [lengthX, 0, minZ] : [plan && planView === 'back' ? minX : maxX, 0, widthZ];
      const farOff: V3 = side ? [0, 0, -0.7] : [plan && planView === 'back' ? -0.7 : 0.7, 0, 0];
      return <>
        <DimLine a={corner} b={[corner[0], wallHeight, corner[2]]} offset={off} label={`H ${cm(wallHeight)}`} />
        {ridgeHeight && ridgeHeight > wallHeight + 0.01 && <DimLine a={far} b={[far[0], ridgeHeight, far[2]]} offset={farOff} label={<>maks. ≈ {cm(ridgeHeight)}</>} tone="light" />}
      </>;
    })()}
    {plan && planView !== 'top' && <Line points={[[minX - 3, 0.002, planView === 'back' ? minZ - 0.01 : planView === 'front' ? maxZ + 0.01 : (minZ + maxZ) / 2],
      [maxX + 3, 0.002, planView === 'back' ? minZ - 0.01 : planView === 'front' ? maxZ + 0.01 : (minZ + maxZ) / 2]]} color="#6b7280" lineWidth={2} />}
    {plan && (planView === 'left' || planView === 'right') && <Line points={[[lengthX + (planView === 'left' ? -0.01 : 0.01), 0.002, minZ - 3], [lengthX + (planView === 'left' ? -0.01 : 0.01), 0.002, maxZ + 3]]} color="#6b7280" lineWidth={2} />}
  </group>;
}

/* ------------------------------------------------------------------ */
/* Pasek narzędzi                                                      */
/* ------------------------------------------------------------------ */

export function useViewerState(initial?: Partial<ViewerState>) {
  const [state, setState] = useState<ViewerState>({ mode: '3d', planView: 'front', showDimensions: false, autoRotate: false, ...initial });
  return [state, setState] as const;
}

const btn = 'pointer-events-auto flex h-8 items-center gap-1.5 rounded-xl px-2 text-[10px] md:text-[11px] font-black uppercase tracking-wide shadow-lg backdrop-blur transition-colors md:h-10 md:px-3';
const idle = 'bg-white/90 text-zinc-800 hover:bg-white border border-zinc-200';
const active = 'bg-zinc-900 text-white border border-zinc-900';

/**
 * Nakładka z przyciskami: 3D/2D, rodzaj rzutu, wymiary, obrót, zdjęcie, pełny ekran.
 * `children` to <Canvas>. Rozszerzenie na pełny ekran działa także w iframe.
 */
export interface ViewerTool {
  id: string;
  label: string;
  icon: ReactNode;
  onClick: () => void;
  active?: boolean;
  /** Na komputerze pokazywane jako osobny przycisk, na telefonie w menu. */
  primary?: boolean;
  /** Ukryj w widoku 2D (np. auto, bramy). */
  only3d?: boolean;
  /** Wyróżniony przycisk w kolorze marki. */
  accent?: boolean;
}

export function ViewerShell({ state, setState, children, hideToolbar = false, fileName = 'projekt-staleuro', tools = [], badge }: {
  state: ViewerState; setState: React.Dispatch<React.SetStateAction<ViewerState>>; children: ReactNode; hideToolbar?: boolean; fileName?: string;
  tools?: ViewerTool[]; badge?: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!expanded) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setExpanded(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded]);

  const takePhoto = () => {
    const canvas = wrapper.current?.querySelector('canvas');
    if (!canvas) return;
    try {
      const link = document.createElement('a');
      link.download = `${fileName}-${state.mode}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch { /* Płótno niedostępne (np. utracony kontekst WebGL). */ }
  };

  const plan = state.mode === '2d';
  const visibleTools = tools.filter(tool => !(plan && tool.only3d));
  const primaryTools = visibleTools.filter(tool => tool.primary);
  return <div ref={wrapper} className={expanded ? 'fixed inset-0 z-[9999] bg-zinc-900' : 'relative h-full w-full'}>
    {children}
    {!hideToolbar && <>
      <div className="pointer-events-none absolute bottom-2 left-2 right-2 z-20 flex items-end justify-between gap-1 md:bottom-4 md:left-4 md:right-4">
        <div className="flex gap-1 md:gap-1.5">
          <div className="pointer-events-auto flex overflow-hidden rounded-xl border border-zinc-200 bg-white/90 shadow-lg backdrop-blur">
            <button type="button" aria-pressed={!plan} onClick={() => setState(s => ({ ...s, mode: '3d' }))} className={`flex h-8 items-center gap-1 px-2 text-[10px] font-black md:h-10 md:px-3 md:text-[11px] ${!plan ? 'bg-zinc-900 text-white' : 'text-zinc-700'}`}><Box size={14} />3D</button>
            <button type="button" aria-pressed={plan} onClick={() => setState(s => ({ ...s, mode: '2d', autoRotate: false, showDimensions: true }))} className={`flex h-8 items-center gap-1 px-2 text-[10px] font-black md:h-10 md:px-3 md:text-[11px] ${plan ? 'bg-zinc-900 text-white' : 'text-zinc-700'}`}><Square size={14} />2D</button>
          </div>
          {primaryTools.map(tool => <button key={tool.id} type="button" aria-pressed={tool.active} onClick={tool.onClick} className={`${btn} ${tool.accent ? 'border-transparent bg-[var(--theme)] text-white hover:brightness-110' : tool.active ? active : idle} hidden md:flex`}>
            {tool.icon}<span>{tool.label}</span>
          </button>)}
          <button type="button" aria-pressed={state.showDimensions} onClick={() => setState(s => ({ ...s, showDimensions: !s.showDimensions }))} className={`${btn} ${state.showDimensions ? active : idle}`}>
            <Ruler size={14} /><span className="hidden sm:inline">{state.showDimensions ? 'Ukryj wymiary' : 'Pokaż wymiary'}</span><span className="sm:hidden">Wymiary</span>
          </button>
        </div>
        <div className="relative flex gap-1 md:gap-1.5">
          {visibleTools.length > 0 && <button type="button" title="Więcej narzędzi" aria-label="Więcej narzędzi" aria-expanded={menuOpen} onClick={() => setMenuOpen(open => !open)} className={`${btn} ${menuOpen ? active : idle}`}><MoreHorizontal size={16} /><span className="hidden lg:inline">Więcej</span></button>}
          {menuOpen && <button type="button" aria-label="Zamknij menu" onClick={() => setMenuOpen(false)} className="pointer-events-auto fixed inset-0 z-[9998] cursor-default bg-zinc-950/40 md:bg-transparent" />}
          {menuOpen && <div className="pointer-events-auto fixed inset-x-0 bottom-0 z-[9999] max-h-[80dvh] overflow-y-auto rounded-t-3xl border border-zinc-200 bg-white p-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl md:absolute md:inset-x-auto md:bottom-full md:right-0 md:mb-2 md:w-60 md:rounded-2xl md:p-1.5">
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-zinc-300 md:hidden" />
            {visibleTools.map(tool => <button key={tool.id} type="button" onClick={() => { setMenuOpen(false); tool.onClick(); }}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[15px] font-bold md:py-2.5 md:text-[13px] ${tool.primary ? 'md:hidden' : ''} ${tool.active ? 'bg-zinc-900 text-white' : 'text-zinc-800 hover:bg-zinc-100'}`}>
              <span className="flex h-5 w-5 items-center justify-center">{tool.icon}</span>{tool.label}
            </button>)}
            <a href={legalUrls().privacy} target="_blank" rel="noopener" onClick={() => setMenuOpen(false)} className="mt-1 flex w-full items-center gap-3 rounded-xl border-t border-zinc-100 px-3 py-3 text-left text-[13px] font-semibold text-zinc-500 hover:bg-zinc-100 md:py-2 md:text-[12px]">
              <span className="flex h-5 w-5 items-center justify-center"><ShieldCheck size={15} /></span>Polityka prywatności
            </a>
          </div>}
          {!plan && <button type="button" title="Obracaj model" aria-label="Obracaj model" aria-pressed={state.autoRotate} onClick={() => setState(s => ({ ...s, autoRotate: !s.autoRotate }))} className={`${btn} ${state.autoRotate ? active : idle}`}><RotateCw size={15} /></button>}
          <button type="button" title="Zapisz zdjęcie" aria-label="Zapisz zdjęcie projektu" onClick={takePhoto} className={`${btn} ${idle}`}><Camera size={15} /></button>
          <button type="button" title={expanded ? 'Zamknij pełny ekran' : 'Pełny ekran'} aria-label={expanded ? 'Zamknij pełny ekran' : 'Pełny ekran'} onClick={() => setExpanded(v => !v)} className={`${btn} ${expanded ? active : idle}`}>{expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
        </div>
      </div>
      {badge && !plan && <div className="pointer-events-none absolute left-2 right-2 top-2 z-20 flex justify-end md:left-auto md:right-4 md:top-4">{badge}</div>}
      {plan && <div className="pointer-events-none absolute left-2 right-2 top-2 z-20 flex justify-center md:bottom-16 md:top-auto">
        <div className="pointer-events-auto flex max-w-full overflow-x-auto rounded-xl border border-zinc-200 bg-white/95 p-0.5 shadow-lg">
          {(Object.keys(PLAN_VIEW_LABELS) as PlanView[]).map(view => <button key={view} type="button" onClick={() => setState(s => ({ ...s, planView: view }))}
            className={`whitespace-nowrap rounded-lg px-2 py-1.5 text-[10px] font-black uppercase tracking-wide md:px-3 md:text-[11px] ${state.planView === view ? 'bg-[var(--theme,#ea580c)] text-white' : 'text-zinc-600'}`}>{PLAN_VIEW_LABELS[view]}</button>)}
        </div>
      </div>}
    </>}
  </div>;
}

/** Lekka trawa pod produktami bez własnego podłoża (wiata, pergola). */
export function SimpleGround({ size = 80 }: { size?: number }) {
  const source = useTexture('/textures/trawa-light-v3.webp');
  const texture = useMemo(() => {
    const t = source.clone();
    t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
    t.repeat.set(size * 0.3, size * 0.3);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 2;
    t.needsUpdate = true;
    return t;
  }, [source, size]);
  useEffect(() => () => texture.dispose(), [texture]);
  const variation = useGrassVariation();
  return <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow raycast={() => null}>
    <planeGeometry args={[size, size]} />
    <meshStandardMaterial map={texture} aoMap={variation} aoMapIntensity={1} color="#8c977a" roughness={0.98} metalness={0} />
  </mesh>;
}

/** Widok 3D lub 2D z wymiarami dla produktów o prostej bryle. */
export function ProductViewExtras({ viewer, bounds, wallHeight, ridgeHeight, overview = false }: {
  viewer: ViewerState; bounds: SceneBounds; wallHeight: number; ridgeHeight?: number; overview?: boolean;
}) {
  const plan = !overview && viewer.mode === '2d';
  return <>
    {plan ? <PlanBackdrop /> : <SkyBackdrop />}
    {!overview && viewer.showDimensions && <BoxDimensions bounds={bounds} wallHeight={wallHeight} ridgeHeight={ridgeHeight} mode={plan ? '2d' : '3d'} planView={viewer.planView} />}
    {plan && <PlanCameraRig view={viewer.planView} bounds={bounds} />}
    <AutoRotate enabled={!plan && viewer.autoRotate} />
  </>;
}

function seeded(seed: number) {
  let value = seed;
  return () => { value = (value * 16807) % 2147483647; return (value - 1) / 2147483646; };
}

/** Duże, nieregularne plamy jaśniejszej i ciemniejszej trawy (mapa AO, 128 px). */
export function useGrassVariation() {
  const texture = useMemo(() => {
    const size = 128, data = new Uint8Array(size * size * 4), random = seeded(77);
    const grid = 8, values = Array.from({ length: grid * grid }, () => random());
    const at = (x: number, y: number) => values[((y + grid) % grid) * grid + ((x + grid) % grid)];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const gx = x / size * grid, gy = y / size * grid, ix = Math.floor(gx), iy = Math.floor(gy);
      const fx = (gx - ix) ** 2 * (3 - 2 * (gx - ix)), fy = (gy - iy) ** 2 * (3 - 2 * (gy - iy));
      const v = (at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy;
      const shade = Math.round(255 * (0.72 + v * 0.28)), o = (y * size + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = shade; data[o + 3] = 255;
    }
    const result = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    result.wrapS = result.wrapT = THREE.RepeatWrapping;
    result.magFilter = THREE.LinearFilter; result.minFilter = THREE.LinearFilter;
    result.repeat.set(3, 3);
    result.needsUpdate = true;
    return result;
  }, []);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}
