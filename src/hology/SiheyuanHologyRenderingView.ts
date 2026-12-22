import { RenderingHost } from '@hology/core/gameplay';
import { GraphicsRuntime, RenderingView, type RenderingViewOptions } from '@hology/core/rendering';
import * as THREE from 'three';
import {
  CpuTurboEngine,
  createCpuTurboEngine,
  isLowEndIntegratedGpuRenderer,
} from '../scene/cpuTurboEngine';
import { createDlss5NeuralRenderer, Dlss5NeuralRenderer } from '../scene/dlss5NeuralRenderer';
import { createFsrUpscaler, FsrUpscaler } from '../scene/fsrUpscaler';
import { createRayTracingRenderer, RayTracingRenderer } from '../scene/rayTracingRenderer';
import { BattlefieldBridgeService } from './BattlefieldBridgeService';

export function probeWebGlCapabilities(): { isSoftwareGl: boolean; isLowEndIGpu: boolean } {
  const probeCanvas = document.createElement('canvas');
  const gl = probeCanvas.getContext('webgl2');
  if (!gl) return { isSoftwareGl: true, isLowEndIGpu: false };
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param) || '');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  const isSoftwareGl =
    /SwiftShader|llvmpipe|Software Rasterizer|WARP|Microsoft Basic Render/i.test(gpu);
  const isLowEndIGpu = !isSoftwareGl && isLowEndIntegratedGpuRenderer(gpu);
  return { isSoftwareGl, isLowEndIGpu };
}

/**
 * Lightweight Hology application stub view used before loadGame() swaps in the
 * live SiheyuanHologyRenderingView, avoiding opening a second WebGL2 context on
 * constrained hardware such as Intel HD Graphics 4600.
 */
class ApplicationBootstrapView {
  readonly container: HTMLElement;
  readonly options: RenderingViewOptions = { backend: 'webgl' };
  readonly sharedGraphicsRuntime = new GraphicsRuntime();
  readonly scene = new THREE.Scene();
  camera: THREE.Camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.08, 480);
  running = false;
  paused = true;
  presentationOnly = false;
  simulationTime = 0;
  simulationTimeScale = 1;
  fpsCap: number | null = null;
  showStats = false;
  statsStyle = 'simple';
  csm = null;
  postProcessVolumes: unknown[] = [];
  postProcessSettings: Record<string, unknown> = {};
  baseToneMapping: THREE.ToneMapping = THREE.ACESFilmicToneMapping;
  baseToneMappingExposure = 1.06;
  lightVolume: Record<string, unknown> = {};
  lightProbeIntensity = 1;
  outlinePass = { visibleEdgeColor: new THREE.Color(), edgeThickness: 1 };

  private readonly loopCallbacks: Array<(dt: number) => unknown> = [];
  private active = false;
  private rafId = 0;

  // Lightweight capability object satisfying KTX2Loader.detectSupport without a GL context
  readonly renderer = {
    extensions: { has: () => false },
    capabilities: { isWebGL2: true, getMaxAnisotropy: () => 4 },
  } as unknown as THREE.WebGLRenderer;

  constructor(container: HTMLElement) {
    this.container = container;
  }

  get requestedBackend(): 'webgl' {
    return 'webgl';
  }
  get activeBackend(): 'webgl' {
    return 'webgl';
  }
  get canvas(): HTMLCanvasElement | null {
    return null;
  }
  get initialized(): boolean {
    return true;
  }
  get webGpuDevice(): null {
    return null;
  }
  get experimentalWebGpuDevice(): null {
    return null;
  }
  get webGlRenderer(): THREE.WebGLRenderer {
    return this.renderer;
  }
  get usesStandaloneWebGpuFrame(): boolean {
    return false;
  }
  get gpuVfxSceneNormals(): boolean {
    return false;
  }
  get usesDedicatedActorMeshes(): boolean {
    return false;
  }
  getClientSize(target = new THREE.Vector2()): THREE.Vector2 {
    return target.set(
      this.container.clientWidth || window.innerWidth,
      this.container.clientHeight || window.innerHeight,
    );
  }
  getRenderSize(target = new THREE.Vector2()): THREE.Vector2 {
    return this.getClientSize(target);
  }
  setCamera(cam: THREE.Camera): void {
    this.camera = cam;
  }
  resizeRender(): void {}
  onLoop(cb: (dt: number) => unknown): void {
    if (!this.loopCallbacks.includes(cb)) this.loopCallbacks.push(cb);
  }
  removeOnLoop(cb: (dt: number) => unknown): void {
    const idx = this.loopCallbacks.indexOf(cb);
    if (idx !== -1) this.loopCallbacks.splice(idx, 1);
  }
  loop(onFrame: (dt: number) => unknown, _showStats?: boolean, onInputFrame?: (inactive: boolean) => void): void {
    this.running = true;
    const step = () => {
      if (!this.active || !this.running) return;
      onInputFrame?.(false);
      onFrame(0.016);
      for (let i = 0; i < this.loopCallbacks.length; i++) {
        this.loopCallbacks[i](0.016);
      }
    };
    this.rafId = window.requestAnimationFrame(step);
  }
  async compileAsync(): Promise<void> {}
  async initTexturesAsync(): Promise<void> {}
  async initializeBackend(): Promise<void> {}
  initTextures(): void {}
  initTexture(): void {}
  render(): void {}
  setEnableOutlines(): void {}
  setSelectedObjects(): void {}
  setPaused(v: boolean): void {
    this.paused = v;
  }
  setProfilingEnabled(): void {}
  getLastFrameProfile(): null {
    return null;
  }
  addPostProcessVolume(): void {}
  removePostProcessVolume(): void {}
  addPostProcessEffect(): Record<string, unknown> {
    return {};
  }
  setWorldEnvironment(): void {}
  setSceneSDFGISettings(_settings?: unknown): void {}
  configureAmbientOcclusion(_enabled?: boolean, _options?: unknown): void {}
  setBaseToneMapping(toneMapping?: THREE.ToneMapping | number, exposure = 1): void {
    if (typeof toneMapping === 'number') this.baseToneMapping = toneMapping as THREE.ToneMapping;
    this.baseToneMappingExposure = exposure;
  }
  getCamera(): THREE.Camera {
    return this.camera;
  }
  getLightVolume(): Record<string, unknown> {
    return this.lightVolume;
  }
  setLightVolume(volume: Record<string, unknown> = {}): void {
    this.lightVolume = volume;
  }
  addWaterPostProcessVolume(): void {}
  removeWaterPostProcessVolume(): void {}
  addCluster(): void {}
  invalidateEnvironment(): void {}
  invalidateShadows(): void {}
  registerStaticSpatialObject(): () => void {
    return () => {};
  }
  registerExperimentalStaticDrawSet(): () => void {
    return () => {};
  }
  refreshStaticSpatialObjects(): void {}
  registerCpuVfxMesh(): Record<string, unknown> {
    return {};
  }
  registerGpuVfxRuntime(): () => void {
    return () => {};
  }
  registerWebGpuPresentationExtension(): () => void {
    return () => {};
  }
  registerWebGpuRenderGraphExtension(): () => void {
    return () => {};
  }
  registerExperimentalWebGpuRenderGraphExtension(): () => void {
    return () => {};
  }
  activatePresentation(): void {
    this.active = true;
  }
  suspendPresentation(): void {
    this.active = false;
    this.stopAnimationLoop();
  }
  stopAnimationLoop(): void {
    this.running = false;
    if (this.rafId) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }
  stop(): void {
    this.suspendPresentation();
    this.loopCallbacks.length = 0;
  }
}

/**
 * High-performance Hology RenderingView tailored for Intel HD Graphics 4600 & GTX 1060+:
 * - Single direct forward WebGL2 pipeline (no mandatory HalfFloat MRT G-buffer bloat)
 * - CpuTurboEngine MessageChannel loop + WebGL2 GPU fence sync
 * - Shadow map caching with hysteresis (< 55 FPS disable, >= 95 FPS re-enable)
 * - Sharp DPR floor (min 0.78 on iGPU) + optional FSR / DLSS5 / RayTracing passes
 */
export class SiheyuanHologyRenderingView {
  readonly container: HTMLElement;
  readonly bridge: BattlefieldBridgeService;
  readonly options: RenderingViewOptions = { backend: 'webgl' };
  readonly sharedGraphicsRuntime: GraphicsRuntime;
  readonly scene = new THREE.Scene();
  readonly isSoftwareGl: boolean;
  readonly isLowEndIGpu: boolean;
  readonly disableHeavyAaAndShadows: boolean;

  camera: THREE.Camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.08, 480);
  running = false;
  paused = false;
  presentationOnly = false;
  simulationTime = 0;
  simulationTimeScale = 1;
  fpsCap: number | null = null;
  showStats = false;
  statsStyle = 'simple';
  csm = null;
  postProcessVolumes: unknown[] = [];
  postProcessSettings: Record<string, unknown> = {};
  baseToneMapping: THREE.ToneMapping = THREE.ACESFilmicToneMapping;
  baseToneMappingExposure = 1.06;
  lightVolume: Record<string, unknown> = {};
  lightProbeIntensity = 1;
  outlinePass = { visibleEdgeColor: new THREE.Color(), edgeThickness: 1 };

  readonly renderer: THREE.WebGLRenderer;
  readonly cpuTurbo: CpuTurboEngine;
  readonly rayTracingRenderer: RayTracingRenderer;
  readonly fsrUpscaler: FsrUpscaler;
  readonly dlss5Renderer: Dlss5NeuralRenderer;

  private readonly clock = new THREE.Clock();
  private readonly loopCallbacks: Array<(dt: number) => unknown> = [];
  private disposed = false;
  private presenting = false;
  private frameId = 0;
  private renderBusy = false;
  private renderDirty = false;
  private onFrameCallback: ((dt: number) => unknown) | null = null;
  private onInputFrameCallback: ((inactive: boolean) => void) | undefined;

  private fpsFrames = 0;
  private fpsLastSample = performance.now();
  private cpuTelemetryLastSample = performance.now();
  private lastDprAdjustAt = performance.now();
  private currentDpr: number;
  private lastMeasuredFps = 60;
  private totalFrameCounter = 0;
  private lowFpsStreak = 0;
  private shadowStaticOnly = false;

  // Dynamic lighting / atmosphere references wired by AtmosphereWeatherActor & VillageEconomyActor
  sunDirGetter: (() => THREE.Vector3) | null = null;
  skyTintGetter: (() => THREE.Color) | null = null;
  weatherWetnessGetter: (() => number) | null = null;
  keyLightShadowSync: ((enabled: boolean) => void) | null = null;
  farmlandStatusGetter: (() => ReturnType<NonNullable<BattlefieldBridgeService['callbacks']['onFarmlandStatus']> extends (s: infer S) => void ? () => S : never>) | null = null;
  needsShadowRefresh = true;

  private readonly sunDirScratch = new THREE.Vector3();
  private readonly defaultSkyTintScratch = new THREE.Color('#8ec5e8');

  private readonly handleResizeBound: () => void;
  private readonly handleContextLostBound: (e: Event) => void;
  private readonly handleContextRestoredBound: () => void;

  constructor(
    container: HTMLElement,
    bridge: BattlefieldBridgeService,
    sharedGraphicsRuntime: GraphicsRuntime,
  ) {
    this.container = container;
    this.bridge = bridge;
    this.sharedGraphicsRuntime = sharedGraphicsRuntime;

    const caps = probeWebGlCapabilities();
    this.isSoftwareGl = caps.isSoftwareGl;
    this.isLowEndIGpu = caps.isLowEndIGpu;
    this.disableHeavyAaAndShadows = caps.isSoftwareGl || caps.isLowEndIGpu;

    const width = container.clientWidth || window.innerWidth || 1280;
    const height = container.clientHeight || window.innerHeight || 720;

    const renderer = new THREE.WebGLRenderer({
      antialias: !this.disableHeavyAaAndShadows,
      stencil: false,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);

    const nativeDpr = window.devicePixelRatio || 1;
    const initialDpr =
      this.isSoftwareGl
        ? 0.58
        : this.isLowEndIGpu
          ? 0.62
          : bridge.performanceMode
            ? Math.min(nativeDpr, 0.8)
            : Math.min(nativeDpr, 1.0);
    renderer.setPixelRatio(initialDpr);
    this.currentDpr = initialDpr;

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = this.disableHeavyAaAndShadows
      ? THREE.NoToneMapping
      : THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.shadowMap.enabled = !this.disableHeavyAaAndShadows && !bridge.performanceMode;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);

    this.renderer = renderer;
    this.cpuTurbo = createCpuTurboEngine(
      renderer,
      bridge.cpuTuneMode,
      this.isSoftwareGl,
      this.isLowEndIGpu,
    );
    bridge.callbacks.onCpuTelemetryUpdate?.(this.cpuTurbo.getSnapshot());

    this.rayTracingRenderer = createRayTracingRenderer(renderer, bridge.rayTracingMode);
    this.rayTracingRenderer.resize(width, height, initialDpr);

    this.fsrUpscaler = createFsrUpscaler(renderer, bridge.fsrMode);
    this.fsrUpscaler.resize(width, height, initialDpr);

    this.dlss5Renderer = createDlss5NeuralRenderer(renderer, bridge.dlss5Mode);
    this.dlss5Renderer.resize(width, height, initialDpr);

    this.handleContextLostBound = (e: Event) => {
      e.preventDefault();
      bridge.onContextLostFn?.(true);
    };
    this.handleContextRestoredBound = () => {
      bridge.onContextLostFn?.(false);
      this.wakeRender();
    };
    canvas.addEventListener('webglcontextlost', this.handleContextLostBound);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestoredBound);

    this.handleResizeBound = () => this.resizeRender(true);
    window.addEventListener('resize', this.handleResizeBound);

    bridge.wakeRenderFn = () => this.wakeRender();
    bridge.syncQualityFn = () => this.syncQuality();
  }

  get requestedBackend(): 'webgl' {
    return 'webgl';
  }
  get activeBackend(): 'webgl' {
    return 'webgl';
  }
  get canvas(): HTMLCanvasElement | null {
    return this.renderer.domElement;
  }
  get initialized(): boolean {
    return !this.disposed;
  }
  get webGpuDevice(): null {
    return null;
  }
  get experimentalWebGpuDevice(): null {
    return null;
  }
  get webGlRenderer(): THREE.WebGLRenderer {
    return this.renderer;
  }
  get usesStandaloneWebGpuFrame(): boolean {
    return false;
  }
  get gpuVfxSceneNormals(): boolean {
    return false;
  }
  get usesDedicatedActorMeshes(): boolean {
    return false;
  }

  getClientSize(target = new THREE.Vector2()): THREE.Vector2 {
    return target.set(
      this.container.clientWidth || window.innerWidth || 1280,
      this.container.clientHeight || window.innerHeight || 720,
    );
  }

  getRenderSize(target = new THREE.Vector2()): THREE.Vector2 {
    return this.renderer.getSize(target);
  }

  setCamera(camera: THREE.Camera): void {
    this.camera = camera;
    this.resizeRender(true);
  }

  private computeDprBounds() {
    const fast = this.bridge.performanceMode || this.isSoftwareGl || this.isLowEndIGpu;
    const nativeDpr = window.devicePixelRatio || 1;
    const baseDpr = this.isSoftwareGl
      ? 0.58
      : this.isLowEndIGpu
        ? 0.66
        : this.bridge.performanceMode
          ? Math.min(nativeDpr, 0.82)
          : Math.min(nativeDpr, this.shadowStaticOnly ? 0.92 : 1.0);
    const minDpr = this.isSoftwareGl
      ? 0.45
      : this.isLowEndIGpu
        ? 0.48
        : this.bridge.performanceMode
          ? 0.62
          : 0.72;
    const maxDpr = this.isSoftwareGl
      ? 0.68
      : this.isLowEndIGpu
        ? 0.75
        : this.bridge.performanceMode
          ? 0.88
          : 1.08;
    return { fast, baseDpr, minDpr, maxDpr };
  }

  syncQuality(): void {
    if (this.disposed) return;
    this.cpuTurbo.setMode(this.bridge.cpuTuneMode);
    const budgetNow = this.cpuTurbo.getBudget();
    const { fast, baseDpr, minDpr, maxDpr } = this.computeDprBounds();
    const nextDpr = Math.max(
      minDpr,
      Math.min(maxDpr, Number((baseDpr * budgetNow.renderScale).toFixed(2))),
    );
    this.currentDpr = nextDpr;
    this.renderer.setPixelRatio(nextDpr);

    const cw = this.container.clientWidth || window.innerWidth || 1280;
    const ch = this.container.clientHeight || window.innerHeight || 720;
    this.rayTracingRenderer.setMode(fast ? 'off' : this.bridge.rayTracingMode);
    this.rayTracingRenderer.resize(cw, ch, nextDpr);
    this.fsrUpscaler.setMode(this.isLowEndIGpu || this.isSoftwareGl ? 'off' : this.bridge.fsrMode);
    this.fsrUpscaler.resize(cw, ch, nextDpr);
    this.dlss5Renderer.setMode(this.isLowEndIGpu || this.isSoftwareGl ? 'off' : this.bridge.dlss5Mode);
    this.dlss5Renderer.resize(cw, ch, nextDpr);

    this.renderer.toneMapping =
      this.disableHeavyAaAndShadows || this.bridge.performanceMode
        ? THREE.NoToneMapping
        : THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = !fast;
    this.keyLightShadowSync?.(!fast);
    if (!fast) {
      this.shadowStaticOnly = false;
      this.lowFpsStreak = 0;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.bridge.callbacks.onCpuTelemetryUpdate?.(this.cpuTurbo.getSnapshot());
  }

  resizeRender(_force?: boolean): void {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth || 1280;
    const h = this.container.clientHeight || window.innerHeight || 720;
    if (this.camera instanceof THREE.PerspectiveCamera) {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    const { baseDpr, minDpr, maxDpr } = this.computeDprBounds();
    const nextDpr = Math.max(
      minDpr,
      Math.min(maxDpr, Number((baseDpr * this.cpuTurbo.getBudget().renderScale).toFixed(2))),
    );
    this.currentDpr = nextDpr;
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(nextDpr);
    this.rayTracingRenderer.resize(w, h, nextDpr);
    this.fsrUpscaler.resize(w, h, nextDpr);
    this.dlss5Renderer.resize(w, h, nextDpr);
    this.wakeRender();
  }

  onLoop(onFrame: (deltaTime: number) => unknown): void {
    if (!this.loopCallbacks.includes(onFrame)) {
      this.loopCallbacks.push(onFrame);
    }
  }

  removeOnLoop(onFrame: (deltaTime: number) => unknown): void {
    const idx = this.loopCallbacks.indexOf(onFrame);
    if (idx !== -1) this.loopCallbacks.splice(idx, 1);
  }

  loop(
    onFrame: (deltaTime: number) => unknown,
    _showStats?: boolean,
    onInputFrame?: (inactive: boolean) => void,
  ): void {
    this.onFrameCallback = onFrame;
    this.onInputFrameCallback = onInputFrame;
    this.running = true;
    this.presenting = true;
    this.wakeRender();
  }

  wakeRender(): void {
    if (this.disposed || !this.running || !this.presenting) return;
    if (this.renderBusy) {
      this.renderDirty = true;
      return;
    }
    this.renderBusy = true;
    this.frameId = this.cpuTurbo.scheduleNextFrame(() => {
      this.renderDirty = false;
      this.stepAndRender();
    });
  }

  private stepAndRender(): void {
    if (this.disposed || !this.running || !this.presenting) {
      this.renderBusy = false;
      return;
    }
    const stepStart = performance.now();
    const rawDelta = this.clock.getDelta();
    const delta = Math.min(Math.max(rawDelta, 0.002), 0.05);
    this.simulationTime = this.clock.elapsedTime;
    this.bridge.elapsedSec = this.simulationTime;

    if (!this.paused) {
      this.onInputFrameCallback?.(false);
      this.onFrameCallback?.(delta);
      for (let i = 0; i < this.loopCallbacks.length; i++) {
        this.loopCallbacks[i](delta);
      }
    }

    this.render(delta);

    const cpuStepMs = performance.now() - stepStart;
    const cpuBudget = this.cpuTurbo.recordFrameSample(cpuStepMs, delta, this.lastMeasuredFps);
    this.cpuTurbo.markGpuFrameSubmitted();

    this.fpsFrames += 1;
    const now = performance.now();
    const span = now - this.fpsLastSample;
    if (span >= 500) {
      const measured = Math.round((this.fpsFrames * 1000) / span);
      this.lastMeasuredFps = measured;
      this.bridge.callbacks.onFpsUpdate?.(measured);
      if (this.farmlandStatusGetter) {
        this.bridge.callbacks.onFarmlandStatus?.(this.farmlandStatusGetter());
      }

      if (!this.isSoftwareGl && !this.isLowEndIGpu && !this.bridge.performanceMode) {
        if (measured < 32) {
          this.lowFpsStreak += 1;
          if (this.lowFpsStreak >= 3 && !this.shadowStaticOnly) {
            this.shadowStaticOnly = true;
            this.renderer.shadowMap.enabled = false;
            this.keyLightShadowSync?.(false);
          }
        } else if (measured >= 50) {
          this.lowFpsStreak = 0;
          if (this.shadowStaticOnly) {
            this.shadowStaticOnly = false;
            this.renderer.shadowMap.enabled = true;
            this.keyLightShadowSync?.(true);
          }
        }
      }

      if (now - this.lastDprAdjustAt >= (this.isLowEndIGpu ? 800 : 1800)) {
        const { baseDpr, minDpr, maxDpr } = this.computeDprBounds();
        const targetDpr = Math.max(
          minDpr,
          Math.min(maxDpr, Number((baseDpr * cpuBudget.renderScale).toFixed(2))),
        );
        if (Math.abs(targetDpr - this.currentDpr) >= 0.04) {
          this.currentDpr = targetDpr;
          this.lastDprAdjustAt = now;
          this.renderer.setPixelRatio(targetDpr);
          const rw = this.container.clientWidth || window.innerWidth || 1280;
          const rh = this.container.clientHeight || window.innerHeight || 720;
          this.rayTracingRenderer.resize(rw, rh, targetDpr);
          this.fsrUpscaler.resize(rw, rh, targetDpr);
          this.dlss5Renderer.resize(rw, rh, targetDpr);
        }
      }

      this.fpsFrames = 0;
      this.fpsLastSample = now;
    }

    if (now - this.cpuTelemetryLastSample >= 750) {
      this.cpuTelemetryLastSample = now;
      this.bridge.callbacks.onCpuTelemetryUpdate?.(this.cpuTurbo.getSnapshot());
    }

    this.renderBusy = false;
    if (!this.disposed && this.running && this.presenting && (this.renderDirty || true)) {
      this.wakeRender();
    }
  }

  render(_deltaTime = 0): void {
    if (this.disposed) return;

    this.totalFrameCounter += 1;
    const cpuBudgetNow = this.cpuTurbo.getBudget();
    if (this.renderer.shadowMap.enabled) {
      if (this.needsShadowRefresh) {
        this.renderer.shadowMap.needsUpdate = true;
        this.needsShadowRefresh = false;
      } else if (
        !this.shadowStaticOnly &&
        this.totalFrameCounter % cpuBudgetNow.shadowInterval === 0
      ) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    }

    this.camera.updateMatrixWorld(this.camera.children.length > 0);

    if (
      !this.isSoftwareGl &&
      !this.isLowEndIGpu &&
      !this.bridge.performanceMode &&
      this.bridge.rayTracingMode !== 'off' &&
      this.sunDirGetter
    ) {
      this.sunDirScratch.copy(this.sunDirGetter()).normalize();
      const skyTint = this.skyTintGetter ? this.skyTintGetter() : this.defaultSkyTintScratch;
      const wetness = this.weatherWetnessGetter ? this.weatherWetnessGetter() : 0;
      this.rayTracingRenderer.render(
        this.scene,
        this.camera as THREE.PerspectiveCamera,
        this.sunDirScratch,
        skyTint,
        wetness,
        this.simulationTime,
      );
    } else if (!this.isSoftwareGl && !this.isLowEndIGpu && this.bridge.dlss5Mode !== 'off') {
      this.dlss5Renderer.render(this.scene, this.camera as THREE.PerspectiveCamera);
    } else if (!this.isSoftwareGl && !this.isLowEndIGpu && this.bridge.fsrMode !== 'off') {
      this.fsrUpscaler.render(this.scene, this.camera);
    } else {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
    }
  }

  getLastMeasuredFps(): number {
    return this.lastMeasuredFps;
  }

  async initializeBackend(): Promise<void> {}
  async compileAsync(): Promise<void> {}
  async initTexturesAsync(): Promise<void> {}
  initTextures(): void {}
  initTexture(): void {}
  setEnableOutlines(): void {}
  setSelectedObjects(): void {}
  setPaused(value: boolean): void {
    this.paused = value;
  }
  setProfilingEnabled(): void {}
  getLastFrameProfile(): null {
    return null;
  }
  addPostProcessVolume(): void {}
  removePostProcessVolume(): void {}
  addPostProcessEffect(): Record<string, unknown> {
    return {};
  }
  setWorldEnvironment(): void {}
  setSceneSDFGISettings(_settings?: unknown): void {}
  configureAmbientOcclusion(_enabled?: boolean, _options?: unknown): void {}
  setBaseToneMapping(toneMapping?: THREE.ToneMapping | number, exposure = 1): void {
    if (typeof toneMapping === 'number') this.baseToneMapping = toneMapping as THREE.ToneMapping;
    this.baseToneMappingExposure = exposure;
  }
  getCamera(): THREE.Camera {
    return this.camera;
  }
  getLightVolume(): Record<string, unknown> {
    return this.lightVolume;
  }
  setLightVolume(volume: Record<string, unknown> = {}): void {
    this.lightVolume = volume;
  }
  addWaterPostProcessVolume(): void {}
  removeWaterPostProcessVolume(): void {}
  addCluster(): void {}
  invalidateEnvironment(): void {}
  invalidateShadows(): void {
    this.needsShadowRefresh = true;
  }
  registerStaticSpatialObject(): () => void {
    return () => {};
  }
  registerExperimentalStaticDrawSet(): () => void {
    return () => {};
  }
  refreshStaticSpatialObjects(): void {}
  registerCpuVfxMesh(): Record<string, unknown> {
    return {};
  }
  registerGpuVfxRuntime(): () => void {
    return () => {};
  }
  registerWebGpuPresentationExtension(): () => void {
    return () => {};
  }
  registerWebGpuRenderGraphExtension(): () => void {
    return () => {};
  }
  registerExperimentalWebGpuRenderGraphExtension(): () => void {
    return () => {};
  }

  activatePresentation(): void {
    this.presenting = true;
  }

  suspendPresentation(): void {
    this.presenting = false;
    this.stopAnimationLoop();
  }

  stopAnimationLoop(): void {
    this.running = false;
    this.renderBusy = false;
    if (this.frameId) {
      this.cpuTurbo.cancelScheduledFrame(this.frameId);
      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);
      this.frameId = 0;
    }
  }

  stop(_dispose = true): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopAnimationLoop();
    this.loopCallbacks.length = 0;
    this.bridge.wakeRenderFn = null;
    this.bridge.syncQualityFn = null;

    window.removeEventListener('resize', this.handleResizeBound);
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('webglcontextlost', this.handleContextLostBound);
    canvas.removeEventListener('webglcontextrestored', this.handleContextRestoredBound);

    this.rayTracingRenderer.dispose();
    this.fsrUpscaler.dispose();
    this.dlss5Renderer.dispose();
    this.cpuTurbo.dispose();
    this.renderer.dispose();
    if (canvas.parentNode === this.container) {
      this.container.removeChild(canvas);
    }
  }
}

export function createSiheyuanRenderingHost(
  container: HTMLElement,
  bridge: BattlefieldBridgeService,
): RenderingHost {
  const sharedGraphicsRuntime = new GraphicsRuntime();
  const appView = new ApplicationBootstrapView(container) as unknown as RenderingView;
  return new RenderingHost(
    appView,
    true,
    () =>
      new SiheyuanHologyRenderingView(
        container,
        bridge,
        sharedGraphicsRuntime,
      ) as unknown as RenderingView,
  );
}
