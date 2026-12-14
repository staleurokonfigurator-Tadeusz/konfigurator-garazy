"use client";

import { Canvas, useThree } from '@react-three/fiber';
import { CameraControls, ContactShadows, Edges, Html, Line, useTexture } from '@react-three/drei';
import { GarageConfig, WallFace, type ColorOption } from '@/types';
import MiddleCarport from './MiddleCarport';
import LightweightEnvironment from './LightweightEnvironment';
import { getAssemblyLayout, getSharedRoofProfile } from '@/lib/garageAssembly';
import { getCarportLayout } from '@/lib/garageExtras';
import GarageModel from './GarageModel';
import { Suspense, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { getThreePerformanceProfile } from '@/lib/threePerformance';
import { getGarageCameraDistance } from '@/lib/garageMaterial';
import { getGarageCameraView } from '@/lib/garageCamera';
import { AutoRotate, PlanBackdrop, PlanCameraRig, SkyBackdrop, ViewerShell, type ViewerTool, useGrassVariation, useViewerState, type SceneBounds } from './ViewerKit';
import GarageDimensions from './GarageDimensions';
import GarageCars from './CarModel';
import VisualizationCapture, { type VisualizationCaptureFn } from './VisualizationCapture';
import type { CarType } from '@/lib/garagePresets';
import type { ReactNode } from 'react';

interface CanvasAreaProps {
  config: GarageConfig;
  activeGarage?: 0 | 1;
  cameraOverview?: boolean;
  selectedWall: WallFace;
  activeDimId?: string | null;
  colors?: ColorOption[];
  isGeneratingAR?: boolean;
  onExportAR?: (url: string) => void;
  /** Podgląd auta w garażu (null – wyłączony). */
  carType?: CarType | null;
  /** Otwórz wszystkie bramy. */
  gatesOpen?: boolean;
  tools?: ViewerTool[];
  badge?: ReactNode;
  /** Trwa przygotowanie wizualizacji – scena bez auta, wymiarów i otwartych bram. */
  capturing?: boolean;
  /** Rejestruje funkcję robiącą realistyczne ujęcia do dokumentu PDF. */
  onVisualizationReady?: (capture: VisualizationCaptureFn | null) => void;
}

function CameraRig({ selectedWall, config, activeGarage, activeDimId, overview }: { selectedWall: WallFace; config: GarageConfig; activeGarage: 0 | 1; activeDimId?: string | null; overview: boolean }) {
  const controlsRef = useRef<CameraControls>(null);
  const size = useThree(state => state.size);
  const view = getGarageCameraView(config, selectedWall, size.width / Math.max(size.height, 1), activeGarage, activeDimId, overview);
  const layout = getAssemblyLayout(config);
  const internalWall = Boolean(layout.second) && !overview && ((activeGarage === 1 && selectedWall === 'left') || (activeGarage === 0 && selectedWall === 'right'));
  let [cameraX, cameraY, cameraZ] = view.position;
  let [targetX, targetY, targetZ] = view.target;
  if (!activeDimId && !overview && !internalWall) {
    // Widok „katalogowy”: środek budynku, lekko z boku i z góry; odległość
    // dobrana tak, by cała bryła wypełniała kadr (także na telefonie).
    const dx = cameraX - targetX, dz = cameraZ - targetZ, flat = Math.hypot(dx, dz) || 1;
    const angle = 0.5, cos = Math.cos(angle), sin = Math.sin(angle);
    const dirX = (dx * cos - dz * sin) / flat, dirZ = (dx * sin + dz * cos) / flat;
    const width = layout.width / 100, length = (layout.length + layout.frontProjection) / 100, height = layout.height / 100 + 0.4;
    const halfV = 25 * Math.PI / 180, halfH = Math.atan(Math.tan(halfV) * size.width / Math.max(size.height, 1));
    const radius = 0.5 * Math.hypot(width, length, height * 0.6);
    const distance = radius / Math.tan(Math.min(halfV, halfH)) * 1.3 + 0.8;
    const elevation = 0.3;
    targetX = layout.centerX / 100; targetZ = layout.frontProjection / 200; targetY = height * 0.42;
    cameraX = targetX + dirX * distance * Math.cos(elevation);
    cameraZ = targetZ + dirZ * distance * Math.cos(elevation);
    cameraY = targetY + distance * Math.sin(elevation);
  }
  useEffect(() => {
    controlsRef.current?.setLookAt(cameraX, cameraY, cameraZ, targetX, targetY, targetZ, true);
  }, [cameraX, cameraY, cameraZ, targetX, targetY, targetZ]);
  return <CameraControls ref={controlsRef} minPolarAngle={Math.PI / 8} maxPolarAngle={Math.PI / 2 - 0.05} minDistance={2} maxDistance={Math.max(25, view.distance * 1.5)} makeDefault />;
}

function MeasurementArrow({ start, end, value }: { start: [number, number, number], end: [number, number, number], value: number }) {
  if (value <= 0) return null; 
  const midX = (start[0] + end[0]) / 2;
  const midY = (start[1] + end[1]) / 2;
  const midZ = (start[2] + end[2]) / 2;
  return (
    <group>
      <Line points={[start, end]} color="#ea580c" lineWidth={2} dashed={true} dashSize={0.1} gapSize={0.05} />
      <Html position={[midX, midY, midZ]} center zIndexRange={[100, 0]} style={{ pointerEvents: 'none' }}>
        <div className="bg-white text-zinc-900 text-[11px] font-black px-1.5 py-0.5 rounded shadow-sm border border-zinc-200 whitespace-nowrap">{value} cm</div>
      </Html>
    </group>
  );
}

function DimensionsOverlay({ config, activeId }: { config: GarageConfig, activeId: string }) {
  const el = config.elements.find(e => e.id === activeId);
  if (!el) return null;

  const w = config.width / 100; const l = config.length / 100; const h = config.height / 100;
  const wallW = (el.wall === 'front' || el.wall === 'back') ? w : l;
  const elW = el.width / 100; const elH = el.height / 100; const elX = el.x / 100; const elY = el.y / 100;

  const gapLeft = (elX - elW / 2) - (-wallW / 2);
  const gapRight = (wallW / 2) - (elX + elW / 2);
  const gapBottom = elY;
  const gapTop = h - (elY + elH);

  let pos: [number, number, number] = [0, 0, 0];
  let rot: [number, number, number] = [0, 0, 0];

  const offset = 0.05; 
  if (el.wall === 'front') { pos = [elX, elY + elH/2, l/2 + offset]; }
  else if (el.wall === 'back') { pos = [-elX, elY + elH/2, -l/2 - offset]; rot = [0, Math.PI, 0]; }
  else if (el.wall === 'left') { pos = [-w/2 - offset, elY + elH/2, elX]; rot = [0, -Math.PI/2, 0]; }
  else if (el.wall === 'right') { pos = [w/2 + offset, elY + elH/2, -elX]; rot = [0, Math.PI/2, 0]; }

  // ODWROTNY FORMAT WYMIARÓW DLA ARCHITEKTURY
  const labelText = `${el.height} x ${el.width} cm`;

  return (
    <group position={pos} rotation={rot}>
      <mesh><planeGeometry args={[elW, elH]} /><meshBasicMaterial color="#ea580c" transparent opacity={0.3} depthTest={false} side={THREE.DoubleSide} /><Edges color="#ea580c" scale={1} /></mesh>
      <Html center position={[0, 0, 0]} zIndexRange={[100, 0]} style={{ pointerEvents: 'none' }}>
        <div className="bg-zinc-900 text-white px-3 py-1.5 rounded-lg border-2 border-orange-500 shadow-2xl flex flex-col items-center whitespace-nowrap animate-bounce-in"><span className="text-[10px] text-orange-400 font-bold uppercase tracking-wider">Wymiary Otworu</span><span className="text-lg font-black">{labelText}</span></div>
      </Html>
      <MeasurementArrow start={[-elW/2, 0, 0]} end={[-elW/2 - gapLeft, 0, 0]} value={Math.round(gapLeft * 100)} />
      <MeasurementArrow start={[elW/2, 0, 0]} end={[elW/2 + gapRight, 0, 0]} value={Math.round(gapRight * 100)} />
      <MeasurementArrow start={[0, -elH/2, 0]} end={[0, -elH/2 - gapBottom, 0]} value={Math.round(gapBottom * 100)} />
      <MeasurementArrow start={[0, elH/2, 0]} end={[0, elH/2 + gapTop, 0]} value={Math.round(gapTop * 100)} />
    </group>
  );
}

function SceneGround({ config }: { config: GarageConfig }) {
  const size = useThree(state => state.size);
  const aspect = size.width / Math.max(size.height, 1);
  const groundSize = Math.max(60, 2 * (
    Math.max(getGarageCameraDistance(config, 'front', aspect), getGarageCameraDistance(config, 'left', aspect))
    + Math.max(config.width, config.length) / 200 + 10
  ));
  const grassSource = useTexture('/textures/trawa-light-v3.webp');
  const drivewaySource = useTexture('/textures/podjazd-light-v3.webp');
  const grass = useMemo(() => {
    const texture = grassSource.clone();
    texture.wrapS = texture.wrapT = THREE.MirroredRepeatWrapping;
    texture.repeat.set(groundSize * 0.3, groundSize * 0.3);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 2;
    texture.needsUpdate = true;
    return texture;
  }, [grassSource, groundSize]);

  const driveway = useMemo(() => {
    const texture = drivewaySource.clone();
    texture.wrapS = texture.wrapT = THREE.MirroredRepeatWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 2;
    texture.needsUpdate = true;
    return texture;
  }, [drivewaySource]);

  const drivewayBump = useMemo(() => {
    const texture = drivewaySource.clone();
    texture.wrapS = texture.wrapT = THREE.MirroredRepeatWrapping;
    texture.colorSpace = THREE.NoColorSpace;
    texture.anisotropy = 2;
    texture.needsUpdate = true;
    return texture;
  }, [drivewaySource]);

  const grassVariation = useGrassVariation();
  const layout = getAssemblyLayout(config);
  const drivewayWidth = config.assembly ? layout.width / 100 : Math.max(3.2, Math.min(6, config.width / 100));
  const garageFront = layout.length / 200;

  useEffect(() => {
    const tileSize = 1.35;
    driveway.repeat.set(drivewayWidth / tileSize, 8 / tileSize);
    drivewayBump.repeat.copy(driveway.repeat);
  }, [driveway, drivewayBump, drivewayWidth]);

  useEffect(() => () => {
    grass.dispose();
    driveway.dispose();
    drivewayBump.dispose();
  }, [grass, driveway, drivewayBump]);

  return (
    <group>
      {/* ptBrightness: w renderze fotorealistycznym trawa nie dostaje rozjaśnienia z „pomocniczych” świateł podglądu. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow position={[0, -0.035, 0]} userData={{ ptBrightness: 1.35 }}>
        <planeGeometry args={[groundSize, groundSize]} />
        <meshStandardMaterial map={grass} aoMap={grassVariation} aoMapIntensity={1} color="#8c977a" roughness={0.98} metalness={0} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow position={[layout.centerX/100, -0.018, garageFront + 4]}>
        <planeGeometry args={[drivewayWidth, 8]} />
        <meshStandardMaterial map={driveway} bumpMap={drivewayBump} bumpScale={0.016} color="#d6d1c8" roughness={0.94} metalness={0} />
      </mesh>
    </group>
  );
}

/** Betonowy cokół pod budynkiem. */
function GaragePlinth({ config }: { config: GarageConfig }) {
  const layout = getAssemblyLayout(config);
  const plinth = useMemo(() => {
    const geometry = new THREE.BoxGeometry(1, 0.036, 1);
    geometry.translate(0, -0.018, 0);
    return geometry;
  }, []);
  useEffect(() => () => plinth.dispose(), [plinth]);
  const footprints = [
    { unit: layout.first, x: layout.firstX, z: layout.firstZ },
    ...(layout.second ? [{ unit: layout.second, x: layout.secondX, z: layout.secondZ }] : []),
  ].map(({ unit, x, z }) => {
    const sides = getCarportLayout(unit);
    return { x: (x + (sides.right - sides.left) / 2) / 100, z: z / 100, width: (unit.width + sides.left + sides.right) / 100 + 0.3, length: unit.length / 100 + 0.3 };
  });
  if (layout.second) footprints.push({ x: layout.middleX / 100, z: (layout.length - layout.middleLength) / 200, width: layout.gap / 100, length: layout.middleLength / 100 + 0.3 });

  return <>{footprints.map((footprint, index) => <mesh key={index} geometry={plinth} position={[footprint.x, 0, footprint.z]} scale={[footprint.width, 1, footprint.length]} receiveShadow>
    <meshStandardMaterial color="#b9b6ae" roughness={0.92} metalness={0} />
  </mesh>)}</>;
}

function ARExporter({ isGenerating, onExport }: { isGenerating: boolean; onExport: (url: string) => void }) {
  const { scene } = useThree();

  useEffect(() => {
    if (!isGenerating) return;

    const performExport = async () => {
      try {
        const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
        const exporter = new GLTFExporter();
        const garageGroup = scene.getObjectByName('garageModelGroup');
        
        if (!garageGroup) {
          throw new Error("Główna grupa modelu nie została znaleziona.");
        }

        exporter.parse(
          garageGroup,
          (gltf) => {
            const blob = new Blob([gltf as ArrayBuffer], { type: 'model/gltf-binary' });
            const url = URL.createObjectURL(blob);
            onExport(url);
          },
          (error) => {
            console.error('Błąd parsowania GLTF:', error);
            onExport(''); 
          },
          { binary: true }
        );
      } catch (err) {
        console.error('Błąd krytyczny eksportu do AR:', err);
        onExport(''); 
      }
    };

    const timer = window.setTimeout(performExport, 500);
    return () => window.clearTimeout(timer);

  }, [isGenerating, scene, onExport]);

  return null;
}

export default function CanvasArea({ config, activeGarage = 0, cameraOverview = false, selectedWall, activeDimId, colors = [], isGeneratingAR = false, onExportAR, carType = null, gatesOpen = false, tools = [], badge, capturing = false, onVisualizationReady }: CanvasAreaProps) {
  const renderProfile = useMemo(() => getThreePerformanceProfile(), []);
  const [viewer, setViewer] = useViewerState();
  // Zdjęcia do oferty PDF są zawsze robione w 3D, bez nakładek.
  const clean = cameraOverview || capturing;
  const mode = clean ? '3d' : viewer.mode;
  const showDimensions = !clean && viewer.showDimensions;
  const plan = mode === '2d';
  // Zdjęcia do oferty PDF zawsze z zamkniętymi bramami i bez auta.
  const showCar = !clean && Boolean(carType);
  const openGates = !clean && (gatesOpen || showCar);
  const layout = getAssemblyLayout(config);
  const sharedRoof = getSharedRoofProfile(config);
  const sharedRoofConfig = {...layout.first,width:layout.width,length:layout.length,height:layout.height,hasCarport:false,elements:[],frontCanopy:layout.frontProjection};
  const edited = activeGarage && layout.second ? layout.second : layout.first;
  const shadowExtent = Math.max(10, layout.width / 100, (layout.length + layout.frontProjection) / 100) * 0.75;
  const bounds: SceneBounds = {
    minX: (layout.centerX - layout.width / 2) / 100, maxX: (layout.centerX + layout.width / 2) / 100,
    minZ: -layout.length / 200, maxZ: (layout.length / 2 + layout.frontProjection) / 100, height: (layout.height + 40) / 100,
  };
  const contactShadowKey = useMemo(() => JSON.stringify({
    width: config.width,
    length: config.length,
    height: config.height,
    roof: config.roofType,
    carport: [config.hasCarport, config.carportWidth, config.carportSide, config.carportLeft, config.carportRight],
    elements: config.elements,
    assembly: config.assembly,
    projection: config.frontCanopy,
    canopyWalls: config.frontCanopyWalls,
  }), [config.width, config.length, config.height, config.roofType, config.hasCarport, config.carportWidth, config.carportSide, config.carportLeft, config.carportRight, config.elements, config.assembly, config.frontCanopy, config.frontCanopyWalls]);

  return (
    <ViewerShell state={viewer} setState={setViewer} hideToolbar={cameraOverview || isGeneratingAR} fileName="garaz-staleuro" tools={tools} badge={clean ? undefined : badge}>
    <Canvas
      frameloop="demand"
      dpr={renderProfile.dpr}
      performance={{ min: renderProfile.lowPower ? 0.35 : 0.5 }}
      gl={{ preserveDrawingBuffer: true, powerPreference: renderProfile.lowPower ? 'default' : 'high-performance', antialias: renderProfile.antialias }}
      onCreated={({ gl }) => {
        gl.outputColorSpace = THREE.SRGBColorSpace;
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1;
      }}
      shadows={{ type: THREE.PCFShadowMap }}
      camera={{ position: [5, 3, 7], fov: 50, near: 0.1, far: 900 }}
      className="w-full h-full"
    >
      <color attach="background" args={['#dbe4ea']} />
      <ambientLight intensity={plan ? 0.45 : 0.03} />
      <hemisphereLight args={['#dfe9f3', '#6f6a58', plan ? 0.9 : 0.42]} />
      <directionalLight position={[shadowExtent * 0.75, shadowExtent * 1.5, shadowExtent * 1.05]} intensity={plan ? 1.2 : 2.7} color="#ffeed6" castShadow={!plan} shadow-mapSize-width={renderProfile.shadowMapSize} shadow-mapSize-height={renderProfile.shadowMapSize} shadow-bias={-0.00015} shadow-normalBias={0.015} shadow-camera-near={0.5} shadow-camera-far={shadowExtent * 5} shadow-camera-left={-shadowExtent} shadow-camera-right={shadowExtent} shadow-camera-top={shadowExtent} shadow-camera-bottom={-shadowExtent} />
      <directionalLight position={[-8, 6, -6]} intensity={0.35} color="#cfe0f2" userData={{ rasterOnly: true }} />

      <Suspense fallback={null}>
        <LightweightEnvironment intensity={plan ? 0.9 : 0.65} />
        <group name="garageModelGroup">
          <group position={[layout.firstX/100,0,layout.firstZ/100]}><GarageModel config={layout.first} colors={colors} hideRoof={Boolean(sharedRoof)} sharedRoof={sharedRoof || undefined} worldX={layout.firstX} gatesOpen={openGates} /></group>
          {layout.second && <>
            <group position={[layout.secondX/100,0,layout.secondZ/100]}><GarageModel config={layout.second} colors={colors} hideRoof={Boolean(sharedRoof)} sharedRoof={sharedRoof || undefined} worldX={layout.secondX} gatesOpen={openGates} /></group>
            <MiddleCarport config={config} colors={colors} />
            {sharedRoof && <group position={[layout.centerX/100,0,0]} name="sharedAssemblyRoof"><GarageModel config={sharedRoofConfig} colors={colors} roofOnly /></group>}
          </>}
        </group>
        {showCar && carType && <GarageCars config={config} type={carType} />}
        {activeDimId && !plan && !capturing && <group position={activeGarage && layout.second ? [layout.secondX/100,0,layout.secondZ/100] : [layout.firstX/100,0,layout.firstZ/100]}><DimensionsOverlay config={edited} activeId={activeDimId} /></group>}
        {showDimensions && <GarageDimensions config={config} mode={mode} planView={viewer.planView} />}
        {plan ? <PlanBackdrop /> : <><SkyBackdrop fogNear={Math.max(30, shadowExtent * 3)} fogFar={Math.max(95, shadowExtent * 9)} /><SceneGround config={config} /><GaragePlinth config={config} /></>}
      </Suspense>

      {!plan && <ContactShadows userData={{ rasterOnly: true }} key={contactShadowKey} position={[0, 0.002, 0]} opacity={0.62} scale={Math.max(30, shadowExtent * 3)} blur={1.8} far={2.5} resolution={renderProfile.contactShadowResolution} frames={1} />}

      {plan
        ? <PlanCameraRig view={viewer.planView} bounds={bounds} />
        : <CameraRig selectedWall={selectedWall} config={config} activeGarage={activeGarage} activeDimId={activeDimId} overview={cameraOverview} />}
      <AutoRotate enabled={!plan && viewer.autoRotate && !cameraOverview} />

      {onVisualizationReady && !plan && <VisualizationCapture config={config} register={onVisualizationReady} />}
      {isGeneratingAR && onExportAR && <ARExporter isGenerating={isGeneratingAR} onExport={onExportAR} />}
    </Canvas>
    </ViewerShell>
  );
}
