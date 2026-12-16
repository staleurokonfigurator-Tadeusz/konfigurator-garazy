import * as THREE from 'three';

/**
 * Fotorealistyczne ujęcia (path tracing) dla trybu „Fotorealistyczna” w „Przygotuj wizualizację”.
 * Ta sama scena co podgląd, ale światło liczone fizycznie: prawdziwe niebo (HDRI) jako
 * światło otoczenia, słońce z ostrymi cieniami, światło odbite od trawy i ścian.
 *
 * Żeby nie zawieszać słabszych komputerów:
 *  - obraz liczony jest małymi kafelkami, a po każdym kafelku przeglądarka dostaje oddech,
 *  - wynik nie jest kopiowany na ekran po każdej próbce (tylko raz, na końcu),
 *  - na końcu szum wygładza filtr (dzięki temu wystarcza mniej próbek).
 * Biblioteka i HDRI ładują się dopiero przy pierwszym użyciu (konfigurator zostaje lekki).
 */
export const PHOTO_EXPOSURE = 1.25;

export interface PathTraceSession {
  camera: THREE.PerspectiveCamera;
  /** Renderuje ujęcie z bieżącej kamery sesji; po zakończeniu obraz jest na płótnie WebGL. */
  render(options: { budgetMs: number; maxSamples: number; onProgress?: (fraction: number) => void; signal?: AbortSignal; sun?: THREE.Vector3 }): Promise<number>;
  dispose(): void;
}

export interface PathTraceOptions {
  /** Liczba kafelków w poziomie i pionie (więcej = mniejsze porcje pracy dla karty graficznej). */
  tiles?: number;
  signal?: AbortSignal;
  /** Średnia jasność nieba jako światła (strojenie). */
  envLevel?: number;
  exposure?: number;
  /** Wyłączenie odszumiania (tylko do testów). */
  rawOutput?: boolean;
}

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(x: number, y: number) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbm(x: number, y: number) { let v = 0, amp = 0.5; for (let i = 0; i < 5; i++) { v += amp * noise(x, y); x *= 2.03; y *= 2.03; amp *= 0.5; } return v; }

export function abortError() {
  const error = new Error('Przerwano przygotowanie wizualizacji.');
  error.name = 'AbortError';
  return error;
}

/** Oddaje sterowanie przeglądarce (odświeżenie ekranu, reakcja na kliknięcia). */
function breathe() {
  return new Promise(resolve => {
    if (typeof document !== 'undefined' && document.hidden) setTimeout(resolve, 16);
    else requestAnimationFrame(() => resolve(null));
  });
}

/**
 * Niebo HDRI (otwarta łąka, CC0) – tylko jako światło. Słońce z mapy jest „przycinane”,
 * bo słońce daje osobne światło kierunkowe ze sceny (ostre cienie w tym samym kierunku co w podglądzie).
 */
async function loadSkyLight(): Promise<THREE.DataTexture | null> {
  try {
    const { HDRLoader } = await import('three/examples/jsm/loaders/HDRLoader.js');
    const loader = new HDRLoader();
    loader.setDataType(THREE.FloatType);
    const texture = await loader.loadAsync('/hdri/park.hdr');
    const data = texture.image.data as Float32Array;
    const channels = data.length / (texture.image.width * texture.image.height);
    // Przycięcie najjaśniejszych pikseli (tarcza słońca i poświata wokół niej) do jasności nieba –
    // inaczej niebo świeciłoby z drugiego kierunku niż słońce sceny.
    const lum: number[] = [];
    const half = texture.image.width * Math.floor(texture.image.height / 2) * channels;
    for (let i = 0; i < half; i += channels * 5) lum.push(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
    lum.sort((a, b) => a - b);
    const cap = lum[Math.floor(lum.length * 0.5)] * 2;
    for (let i = 0; i < data.length; i += channels) {
      const l = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      if (l > cap) { const k = cap / l; data[i] *= k; data[i + 1] *= k; data[i + 2] *= k; }
    }
    // Średnia jasność górnej półkuli – do wyrównania z oświetleniem podglądu.
    let sum = 0, count = 0;
    const { width, height } = texture.image;
    for (let y = 0; y < height / 2; y++) for (let x = 0; x < width; x += 2) {
      const i = (y * width + x) * channels;
      sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]; count++;
    }
    texture.userData.meanSky = sum / Math.max(1, count);
    texture.mapping = THREE.EquirectangularReflectionMapping;
    texture.needsUpdate = true;
    return texture;
  } catch (error) {
    console.warn('Brak HDRI – światło z proceduralnego nieba.', error);
    return null;
  }
}

export async function createPathTraceSession(gl: THREE.WebGLRenderer, scene: THREE.Scene, options: PathTraceOptions = {}): Promise<PathTraceSession> {
  const [{ WebGLPathTracer, ProceduralEquirectTexture, DenoiseMaterial }, { FullScreenQuad }, skyLight] = await Promise.all([
    import('three-gpu-pathtracer'),
    import('three/examples/jsm/postprocessing/Pass.js'),
    loadSkyLight(),
  ]);
  if (options.signal?.aborted) { skyLight?.dispose(); throw abortError(); }

  // Elementy tylko dla podglądu (kopuła nieba, „miękki” cień kontaktowy, światło wypełniające) –
  // w path tracingu zastępuje je prawdziwe niebo, prawdziwe cienie i światło odbite.
  const hidden: THREE.Object3D[] = [];
  scene.traverse(object => { if (object.userData?.rasterOnly && object.visible) { object.visible = false; hidden.push(object); } });

  // Obejście ograniczenia biblioteki: bryły z kilkoma materiałami rozbijamy na czas
  // renderu na części z jednym materiałem (inaczej materiały kolejnych obiektów się przesuwają).
  const splits: { original: THREE.Mesh; parts: THREE.Mesh[] }[] = [];
  const multi: THREE.Mesh[] = [];
  scene.traverseVisible(object => { const mesh = object as THREE.Mesh; if (mesh.isMesh && Array.isArray(mesh.material)) multi.push(mesh); });
  multi.forEach(mesh => {
    const geometry = mesh.geometry as THREE.BufferGeometry;
    const materials = mesh.material as THREE.Material[];
    const parent = mesh.parent;
    if (!parent) return;
    const indexAttr = geometry.index;
    const total = indexAttr ? indexAttr.count : geometry.attributes.position.count;
    const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count: total, materialIndex: 0 }];
    const parts = groups.map(group => {
      const part = new THREE.BufferGeometry();
      Object.entries(geometry.attributes).forEach(([name, attribute]) => part.setAttribute(name, attribute));
      const count = Math.min(group.count, total - group.start);
      const indices = new Uint32Array(count);
      for (let k = 0; k < count; k++) indices[k] = indexAttr ? indexAttr.getX(group.start + k) : group.start + k;
      part.setIndex(new THREE.BufferAttribute(indices, 1));
      const partMesh = new THREE.Mesh(part, materials[group.materialIndex ?? 0] || materials[0]);
      partMesh.position.copy(mesh.position); partMesh.quaternion.copy(mesh.quaternion); partMesh.scale.copy(mesh.scale);
      partMesh.castShadow = mesh.castShadow; partMesh.receiveShadow = mesh.receiveShadow;
      parent.add(partMesh);
      return partMesh;
    });
    mesh.visible = false;
    splits.push({ original: mesh, parts });
  });

  // Kolory wierzchołków (np. cieniowanie dachu) bywają w formacie RGB, a biblioteka scala je
  // z domyślnymi RGBA – dane się rozjeżdżają i dach wychodzi czarny. Na czas renderu: RGBA.
  const colorAttributes = new Map<THREE.BufferGeometry, THREE.BufferAttribute | THREE.InterleavedBufferAttribute>();
  scene.traverseVisible(object => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry as THREE.BufferGeometry;
    const color = geometry.getAttribute('color');
    if (!color || color.itemSize !== 3 || colorAttributes.has(geometry)) return;
    const rgba = new Float32Array(color.count * 4);
    for (let k = 0; k < color.count; k++) { rgba[k * 4] = color.getX(k); rgba[k * 4 + 1] = color.getY(k); rgba[k * 4 + 2] = color.getZ(k); rgba[k * 4 + 3] = 1; }
    colorAttributes.set(geometry, color);
    geometry.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
  });

  // Materiały rozjaśniane na czas renderu (np. trawa – w podglądzie rozjaśnia ją światło pomocnicze).
  const tinted: { material: THREE.MeshStandardMaterial; color: THREE.Color }[] = [];
  scene.traverseVisible(object => {
    const mesh = object as THREE.Mesh;
    const factor = mesh.userData?.ptBrightness as number | undefined;
    const material = mesh.material as THREE.MeshStandardMaterial;
    if (!mesh.isMesh || !factor || Array.isArray(mesh.material) || !material?.color || tinted.some(entry => entry.material === material)) return;
    tinted.push({ material, color: material.color.clone() });
    material.color.multiplyScalar(factor);
  });

  const previous = {
    background: scene.background, environment: scene.environment,
    environmentIntensity: scene.environmentIntensity, backgroundIntensity: scene.backgroundIntensity,
    toneMappingExposure: gl.toneMappingExposure,
  };

  // Tło: gradient jak w podglądzie + chmury; poniżej horyzontu ziemia. (HDRI tylko świeci – w tle
  // nie ma drzew ani zabudowy.)
  const sky = new ProceduralEquirectTexture(2048, 1024);
  const zenith = new THREE.Color('#7fa9d6'), horizon = new THREE.Color('#dfe8f0'), ground = new THREE.Color('#5b6644'), cloud = new THREE.Color('#f9fafb'), cloudShade = new THREE.Color('#c9d1da');
  const direction = new THREE.Vector3();
  sky.generationCallback = (polar: THREE.Spherical, _uv: THREE.Vector2, _coord: THREE.Vector2, color: THREE.Color) => {
    direction.setFromSpherical(polar);
    const y = direction.y;
    if (y >= 0) {
      color.lerpColors(horizon, zenith, Math.pow(y, 0.5));
      const u = direction.x / (y + 0.1) * 1.1, v = direction.z / (y + 0.1) * 1.1;
      const density = fbm(u + 3.7, v + 1.3);
      const amount = smooth(0.5, 0.74, density) * smooth(0.015, 0.22, y) * 0.9;
      // Spód chmur lekko ciemniejszy – wyglądają na bardziej „puszyste”.
      color.lerp(cloudShade.clone().lerp(cloud, smooth(0.55, 0.85, density)), amount);
    } else {
      color.lerpColors(horizon, ground, Math.min(1, -y * 8));
    }
  };
  sky.update();
  scene.background = sky;
  scene.backgroundIntensity = 1;
  if (skyLight) {
    scene.environment = skyLight;
    // Jasność nieba z HDRI wyrównana do jasności podglądu (słońce świeci osobno).
    const mean = (skyLight.userData.meanSky as number) || 1;
    scene.environmentIntensity = (options.envLevel ?? 0.2) / mean;
  } else {
    scene.environment = sky;
    scene.environmentIntensity = 0.45;
  }
  // Jaśniej niż dawniej (0,95) – zdjęcia wyglądały na niedoświetlone.
  gl.toneMappingExposure = options.exposure ?? PHOTO_EXPOSURE;

  const tracer = new WebGLPathTracer(gl);
  const tiles = Math.max(1, Math.min(8, Math.round(options.tiles ?? 3)));
  tracer.tiles.set(tiles, tiles);
  tracer.minSamples = 1;
  tracer.fadeDuration = 0;
  tracer.renderDelay = 0;
  tracer.rasterizeScene = false;
  tracer.dynamicLowRes = false;
  tracer.renderToCanvas = false;
  tracer.bounces = 5;
  tracer.filterGlossyFactor = 0.5;
  tracer.renderScale = 1;
  tracer.synchronizeRenderSize = true;

  // Lekkie wygładzanie szumu: filtr zachowujący krawędzie i drobne detale (trawa, kostka, blacha).
  const denoise = new DenoiseMaterial({ sigma: 1.1, kSigma: 2, threshold: 0.08 });
  const output = new FullScreenQuad(denoise);

  // Słońce: najsilniejsze światło kierunkowe sceny. Dla ujęć „zdjęciowych” ustawiamy je tak,
  // żeby jedna ściana była w słońcu, a druga w cieniu – jak na prawdziwym zdjęciu.
  let sunLight: THREE.DirectionalLight | null = null;
  scene.traverseVisible(object => {
    const light = object as THREE.DirectionalLight;
    if (light.isDirectionalLight && (!sunLight || light.intensity > sunLight.intensity)) sunLight = light;
  });
  const sun = sunLight as THREE.DirectionalLight | null;
  const sunSaved = sun ? { position: sun.position.clone(), intensity: sun.intensity } : null;
  const aimSun = (direction?: THREE.Vector3) => {
    if (!sun || !sunSaved) return;
    if (direction) {
      const distance = sunSaved.position.distanceTo(sun.target.position) || 20;
      sun.position.copy(sun.target.position).addScaledVector(direction.clone().normalize(), distance);
      sun.intensity = sunSaved.intensity * 1.3;
    } else {
      sun.position.copy(sunSaved.position);
      sun.intensity = sunSaved.intensity;
    }
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
  };

  const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 1500);
  let prepared = false;

  return {
    camera,
    async render({ budgetMs, maxSamples, onProgress, signal, sun: sunDirection }) {
      aimSun(sunDirection);
      if (!prepared) {
        tracer.setScene(scene, camera);
        prepared = true;
        // Rozgrzewka: pierwsza próbka kompiluje shader (kilka sekund, przy kolejnym użyciu szybciej).
        const warmup = performance.now();
        while (tracer.samples < 1 / (tiles * tiles) && performance.now() - warmup < 90000) {
          if (signal?.aborted) throw abortError();
          tracer.renderSample();
          await breathe();
        }
      }
      else { tracer.updateCamera(); tracer.updateLights(); }
      tracer.reset();
      const started = performance.now();
      while (tracer.samples < maxSamples && performance.now() - started < budgetMs) {
        if (signal?.aborted) throw abortError();
        // Jeden kafelek, potem oddech – komputer pozostaje responsywny.
        tracer.renderSample();
        onProgress?.(Math.min(1, Math.max((performance.now() - started) / budgetMs, tracer.samples / maxSamples)));
        await breathe();
      }
      // Wynik z odszumieniem na płótno (w tym samym zadaniu – gotowy do skopiowania).
      denoise.map = tracer.target.texture;
      denoise.sigma = options.rawOutput ? 0.0001 : 1.1;
      gl.setRenderTarget(null);
      output.render(gl);
      return tracer.samples;
    },
    dispose() {
      aimSun();
      tracer.dispose();
      output.dispose();
      denoise.dispose();
      sky.dispose();
      skyLight?.dispose();
      scene.background = previous.background;
      scene.environment = previous.environment;
      scene.environmentIntensity = previous.environmentIntensity;
      scene.backgroundIntensity = previous.backgroundIntensity;
      gl.toneMappingExposure = previous.toneMappingExposure;
      hidden.forEach(object => { object.visible = true; });
      tinted.forEach(({ material, color }) => material.color.copy(color));
      colorAttributes.forEach((attribute, geometry) => geometry.setAttribute('color', attribute));
      splits.forEach(({ original, parts }) => {
        parts.forEach(part => { part.removeFromParent(); part.geometry.dispose(); });
        original.visible = true;
      });
    },
  };
}
