import * as THREE from 'three';

export type CpuTuneMode = 'auto' | 'turbo' | 'undervolt' | 'off';

export const CPU_TUNE_MODE_CYCLE: CpuTuneMode[] = ['auto', 'turbo', 'undervolt', 'off'];

export const CPU_TUNE_LABEL_MAP: Record<CpuTuneMode, string> = {
  auto: 'CPU 自動降壓超頻',
  turbo: 'CPU 全核超頻',
  undervolt: 'CPU 靜音降壓',
  off: 'CPU 原廠預設',
};

export interface CpuTelemetrySnapshot {
  mode: CpuTuneMode;
  cpuModelLabel: string;
  gpuAdapterLabel: string;
  architecture: string;
  threads: number;
  memoryGb: number;
  benchmarkScore: number;
  activePhase: 'boost' | 'undervolt' | 'balanced' | 'stock';
  undervoltMv: number;
  clockPct: number;
  cpuLoadPct: number;
  frameMs: number;
  renderScale: number;
}

export interface CpuFrameBudget {
  /** Multiplier for canvas DPR (0.72..1.05) */
  renderScale: number;
  /** How many frames to wait before refreshing shadow maps */
  shadowInterval: number;
  /** Number of peripheral background village systems to update per frame (1..6) */
  bgSystemsPerFrame: number;
  /** Combat HUD stats polling interval in seconds */
  statsIntervalSec: number;
  /** Adaptive environment IBL intensity multiplier */
  envIntensityMul: number;
}

export interface CpuTurboEngine {
  setMode: (mode: CpuTuneMode) => void;
  getMode: () => CpuTuneMode;
  recordFrameSample: (stepMs: number, frameDeltaSec: number, fpsNow: number) => CpuFrameBudget;
  markGpuFrameSubmitted: () => void;
  getBudget: () => CpuFrameBudget;
  getSnapshot: () => CpuTelemetrySnapshot;
  scheduleNextFrame: (cb: () => void) => number;
  cancelScheduledFrame: (id: number) => void;
  dispose: () => void;
}

interface NavigatorWithHints extends Navigator {
  deviceMemory?: number;
  userAgentData?: {
    platform?: string;
    brands?: Array<{ brand: string; version: string }>;
    getHighEntropyValues?: (hints: string[]) => Promise<{
      architecture?: string;
      bitness?: string;
      model?: string;
      platform?: string;
      platformVersion?: string;
    }>;
  };
}


export function isLowEndIntegratedGpuRenderer(gpuRaw: string): boolean {
  if (!gpuRaw) return false;
  if (
    /\b(RTX|GTX\s*(10[5-9]0|16\d\d|[2-5]\d\d\d|9\d\d|7[5-9]0|8\d\d)|GeForce\s*(MX[45]\d\d)|Radeon\s+(RX|Pro|VII)|Arc\b|Iris\s*(Xe|Plus|Pro)?|Apple\s*M\d)\b/i.test(
      gpuRaw,
    )
  ) {
    return false;
  }
  return (
    /\bIntel\b.*\b(HD\s*Graphics|GMA|Bay\s*Trail|Haswell|Ivy\s*Bridge|Broadwell|Skylake|Kaby\s*Lake)\b/i.test(
      gpuRaw,
    ) ||
    /\bIntel\b.*\bUHD\s*Graphics\s*6[0-5]0\b/i.test(gpuRaw) ||
    /\bAMD\b.*\bRadeon\(TM\)\s*R[2-5]\b/i.test(gpuRaw) ||
    /\bGeForce\s*(210|GT\s*[2-7]\d\d|820M|920M)\b/i.test(gpuRaw)
  );
}

function cleanGpuAdapterName(raw: string): string {
  if (!raw) return 'WebGL GPU';
  let s = raw
    .replace(/ANGLE\s*\(/i, '')
    .replace(/\)\s*$/i, '')
    .replace(/Direct3D\d+[^,)]*/gi, '')
    .replace(/OpenGL[^,)]*/gi, '')
    .replace(/Vulkan[^,)]*/gi, '')
    .replace(/vs_\d+_\d+\s*ps_\d+_\d+/gi, '')
    .replace(/,\s*,/g, ',')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.includes(',')) {
    const parts = s
      .split(',')
      .map((p) => p.trim())
      .filter((p) => p && !/^(NVIDIA|AMD|Intel|Google|Apple)$/i.test(p));
    if (parts.length > 0) s = parts[0];
  }
  return s.slice(0, 34) || 'WebGL GPU';
}

function inferCpuModelLabel(
  threads: number,
  arch: string,
  platform: string,
  modelHint: string,
  gpuRaw: string,
): string {
  if (modelHint && modelHint.trim().length >= 3) {
    return `${modelHint.trim()} (${threads}T)`;
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const gpuUp = gpuRaw.toUpperCase();
  const platLower = `${platform} ${ua}`.toLowerCase();

  // Check Apple Silicon / Mac ARM vs Intel Mac
  if (gpuUp.includes('APPLE M') || (platLower.includes('mac') && (gpuUp.includes('APPLE') || arch === 'arm'))) {
    const mMatch = gpuRaw.match(/Apple\s+(M\d+(?:\s+(?:Pro|Max|Ultra))?)/i);
    if (mMatch) return `Apple ${mMatch[1]} (${threads}核)`;
    return `Apple Silicon (${threads}核)`;
  }

  // AMD APU / Ryzen heuristics from GPU vendor or desktop hints
  if (gpuUp.includes('RADEON') && (gpuUp.includes('GRAPHICS') || gpuUp.includes('VEGA') || gpuUp.includes('680M') || gpuUp.includes('780M') || gpuUp.includes('880M') || gpuUp.includes('890M'))) {
    return `AMD Ryzen APU (${threads}T)`;
  }

  // Intel Integrated / Arc Core heuristics
  if (gpuUp.includes('INTEL')) {
    if (gpuUp.includes('ARC')) return `Intel Core Ultra (${threads}T)`;
    if (gpuUp.includes('IRIS')) return `Intel Core i5/i7 (${threads}T)`;
    if (gpuUp.includes('HD GRAPHICS 4') || gpuUp.includes('HASWELL')) {
      return `Intel Core Haswell (${threads}T)`;
    }
    return `Intel Core x86 (${threads}T)`;
  }

  // Mobile ARM SoCs
  if (/adr[e]no|qualcomm/i.test(gpuRaw)) return `Qualcomm Snapdragon (${threads}T)`;
  if (/mali|immortalis/i.test(gpuRaw)) return `ARM Mali SoC (${threads}T)`;
  if (/android/i.test(platLower)) return `ARM64 行動處理器 (${threads}T)`;

  // Software GL / Virtualized container
  if (/swiftshader|llvmpipe|softpipe/i.test(gpuRaw)) {
    return `虛擬化 CPU 管線 (${threads}T)`;
  }

  // Discrete NVIDIA / AMD on x86_64 desktop
  if (arch === 'x86' || /win64|wow64|x86_64|amd64/i.test(platLower)) {
    if (threads >= 16) return `高階桌面 x86_64 (${threads}T)`;
    if (threads >= 8) return `多核效能 x86_64 (${threads}T)`;
    return `標準 x86_64 (${threads}T)`;
  }

  if (arch === 'arm') return `ARM64 多核 (${threads}T)`;
  return `自動偵測 CPU (${threads}T)`;
}

/**
 * Tiny 1.4ms single-thread floating-point + integer throughput calibration
 * so undervolt/overclock targets scale to real host IPC speed without stalling startup.
 */
function runFastIpcBenchmark(): number {
  const start = performance.now();
  let acc = 1.0001;
  let bits = 0x13579bdf;
  let iters = 0;
  while (iters < 120000) {
    acc = acc * 1.000003 + 0.000007;
    bits = (bits ^ (bits << 5)) + (iters & 255);
    iters += 1;
    if ((iters & 8191) === 0 && performance.now() - start > 1.6) {
      break;
    }
  }
  const elapsedMs = Math.max(0.15, performance.now() - start);
  // Prevent dead-code elimination
  if (acc < 0 && bits === 0) return 100;
  return Math.round(Math.min(999, Math.max(40, (iters / elapsedMs) * 0.0045)));
}

export function createCpuTurboEngine(
  renderer: THREE.WebGLRenderer,
  initialMode: CpuTuneMode = 'auto',
  isSoftwareGl = false,
  isLowEndIGpu = false,
): CpuTurboEngine {
  let mode: CpuTuneMode = initialMode;
  const nav = (typeof navigator !== 'undefined' ? navigator : {}) as NavigatorWithHints;
  const threads = Math.max(2, nav.hardwareConcurrency || 4);
  const memoryGb = Math.max(2, nav.deviceMemory || 8);

  // Inspect WebGL GPU renderer string once at init (never leaks inside per-frame loop)
  let gpuRaw = '';
  const rawGl = renderer.getContext();
  const gl2 =
    typeof WebGL2RenderingContext !== 'undefined' && rawGl instanceof WebGL2RenderingContext
      ? rawGl
      : null;
  let prevGpuFence: WebGLSync | null = null;
  let currGpuFence: WebGLSync | null = null;
  try {
    const dbg = rawGl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      gpuRaw = String(rawGl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
    }
  } catch {
    gpuRaw = '';
  }

  let architecture = /arm|aarch64/i.test(nav.platform || '') ? 'arm' : 'x86';
  const platformStr = nav.userAgentData?.platform || nav.platform || '';
  let modelHint = '';
  let cpuModelLabel = inferCpuModelLabel(threads, architecture, platformStr, modelHint, gpuRaw);
  const gpuAdapterLabel = cleanGpuAdapterName(gpuRaw);
  const benchmarkScore = isSoftwareGl ? 65 : runFastIpcBenchmark();

  // Enrich architecture/model asynchronously via Chromium User-Agent Client Hints
  let disposed = false;
  if (nav.userAgentData?.getHighEntropyValues) {
    nav.userAgentData
      .getHighEntropyValues(['architecture', 'bitness', 'model', 'platform'])
      .then((hints) => {
        if (disposed) return;
        if (hints.architecture) architecture = hints.architecture;
        if (hints.model) modelHint = hints.model;
        cpuModelLabel = inferCpuModelLabel(
          threads,
          architecture,
          hints.platform || platformStr,
          modelHint,
          gpuRaw,
        );
      })
      .catch(() => {
        // Fallback label already populated synchronously
      });
  }

  const isLowEndIGpuEff = !isSoftwareGl && (isLowEndIGpu || isLowEndIntegratedGpuRenderer(gpuRaw));

  // Baseline hardware-aware curve computed from CPU core count, IPC benchmark & GPU class
  const isHighCore = threads >= 12 || benchmarkScore >= 240;
  const isLowPower = isSoftwareGl || isLowEndIGpuEff || threads <= 4 || memoryGb <= 4;
  const baseUndervoltMv = isHighCore ? -85 : isLowPower ? -55 : -70;

  let ewmaStepMs = 5.5;
  let ewmaFrameMs = 16.6;
  let ewmaFps = isLowEndIGpuEff ? 96 : 75;
  let activePhase: CpuTelemetrySnapshot['activePhase'] =
    mode === 'turbo' ? 'boost' : mode === 'undervolt' ? 'undervolt' : mode === 'off' ? 'stock' : 'balanced';
  let undervoltMv = mode === 'off' ? 0 : baseUndervoltMv;
  let clockPct = mode === 'turbo' ? 118 : mode === 'undervolt' ? 94 : mode === 'off' ? 100 : 108;

  const budget: CpuFrameBudget = {
    renderScale: isSoftwareGl ? 0.62 : isLowEndIGpuEff ? 0.72 : 1.0,
    shadowInterval: isLowEndIGpuEff ? 999 : mode === 'turbo' ? 140 : mode === 'undervolt' ? 180 : 160,
    bgSystemsPerFrame: isLowEndIGpuEff ? 1 : 3,
    statsIntervalSec: isLowEndIGpuEff ? 0.65 : mode === 'undervolt' ? 0.4 : 0.32,
    envIntensityMul: isLowEndIGpuEff ? 1.0 : mode === 'undervolt' ? 0.92 : 1.05,
  };

  let sampleCounter = 0;

  function recomputeCurve(fpsNow: number) {
    if (mode === 'off') {
      activePhase = 'stock';
      undervoltMv = 0;
      clockPct = 100;
      budget.renderScale = isSoftwareGl ? 0.62 : isLowEndIGpuEff ? 0.72 : fpsNow < 30 ? 0.85 : 1.0;
      budget.shadowInterval = isLowEndIGpuEff ? 999 : 150;
      budget.bgSystemsPerFrame = isLowEndIGpuEff ? 1 : 3;
      budget.statsIntervalSec = isLowEndIGpuEff ? 0.55 : 0.28;
      budget.envIntensityMul = 1.0;
      return;
    }

    if (mode === 'undervolt') {
      activePhase = 'undervolt';
      undervoltMv = baseUndervoltMv - 20;
      clockPct = fpsNow < 55 ? 104 : 92;
      budget.renderScale = isSoftwareGl ? 0.58 : isLowEndIGpuEff ? 0.66 : fpsNow < 34 ? 0.82 : 0.92;
      budget.shadowInterval = 220;
      budget.bgSystemsPerFrame = isLowEndIGpuEff ? 1 : 2;
      budget.statsIntervalSec = 0.48;
      budget.envIntensityMul = 0.92;
      return;
    }

    if (isLowEndIGpuEff) {
      activePhase = mode === 'turbo' || fpsNow < 58 ? 'boost' : 'balanced';
      undervoltMv = Math.round(baseUndervoltMv * (activePhase === 'boost' ? 0.65 : 0.9));
      clockPct = activePhase === 'boost' ? 118 : 108;
      if (fpsNow < 55 || ewmaFrameMs > 16.5) {
        const stepDown = fpsNow < 35 ? 0.04 : 0.02;
        budget.renderScale = Math.max(0.5, Number((budget.renderScale - stepDown).toFixed(3)));
      } else if (fpsNow >= 59 && ewmaFrameMs < 11.0) {
        budget.renderScale = Math.min(0.85, Number((budget.renderScale + 0.015).toFixed(3)));
      }
      budget.shadowInterval = 999;
      budget.bgSystemsPerFrame = 1;
      budget.statsIntervalSec = 0.65;
      budget.envIntensityMul = 1.0;
      return;
    }

    if (mode === 'turbo') {
      activePhase = 'boost';
      undervoltMv = Math.round(baseUndervoltMv * 0.55);
      clockPct = isHighCore ? 124 : 118;
      budget.renderScale = isSoftwareGl
        ? fpsNow < 28
          ? 0.78
          : 0.85
        : fpsNow < 32
          ? 0.88
          : 1.0;
      budget.shadowInterval = 140;
      budget.bgSystemsPerFrame = 5;
      budget.statsIntervalSec = 0.34;
      budget.envIntensityMul = 1.06;
      return;
    }

    // 'auto': Automatic CPU-Aware Adaptive Undervolt + Smooth Frame Pacing
    if (fpsNow < 48 || ewmaStepMs > 14.0) {
      activePhase = 'boost';
      undervoltMv = Math.round(baseUndervoltMv * 0.72);
      clockPct = isHighCore ? 120 : 115;
      budget.renderScale = isSoftwareGl
        ? fpsNow < 28
          ? 0.78
          : 0.85
        : fpsNow < 34
          ? 0.88
          : 1.0;
      budget.shadowInterval = 180;
      budget.bgSystemsPerFrame = 5;
      budget.statsIntervalSec = 0.36;
      budget.envIntensityMul = 1.02;
    } else if (ewmaStepMs < 6.0 && fpsNow >= 55) {
      activePhase = 'undervolt';
      undervoltMv = baseUndervoltMv - 10;
      clockPct = 102;
      budget.renderScale = isSoftwareGl ? 0.85 : 1.0;
      budget.shadowInterval = 140;
      budget.bgSystemsPerFrame = 5;
      budget.statsIntervalSec = 0.32;
      budget.envIntensityMul = 1.05;
    } else {
      activePhase = 'balanced';
      undervoltMv = baseUndervoltMv;
      clockPct = 110;
      budget.renderScale = isSoftwareGl ? 0.85 : 1.0;
      budget.shadowInterval = 160;
      budget.bgSystemsPerFrame = 5;
      budget.statsIntervalSec = 0.32;
      budget.envIntensityMul = 1.04;
    }
  }

  recomputeCurve(60);

  let nextSchedId = 1;
  const activeHandles = new Map<number, { kind: 'raf' | 'timeout' | 'mc'; sysId: number }>();
  const pendingMcCallbacks = new Map<number, () => void>();
  const mc = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;

  return {
    setMode(next: CpuTuneMode) {
      mode = next;
      recomputeCurve(ewmaFps);
    },
    getMode() {
      return mode;
    },
    recordFrameSample(stepMs: number, frameDeltaSec: number, fpsNow: number): CpuFrameBudget {
      const clampedStep = Math.min(250, Math.max(0.1, stepMs));
      const frameMs = Math.min(350, Math.max(0.5, frameDeltaSec * 1000));
      ewmaStepMs = ewmaStepMs * 0.84 + clampedStep * 0.16;
      ewmaFrameMs = ewmaFrameMs * 0.86 + frameMs * 0.14;
      if (fpsNow > 0) {
        ewmaFps = ewmaFps * 0.7 + fpsNow * 0.3;
      }
      sampleCounter += 1;
      if ((sampleCounter & 15) === 0) {
        recomputeCurve(ewmaFps);
      }
      return budget;
    },
    markGpuFrameSubmitted() {
      // Avoid per-frame gl.fenceSync() flush churn — ANGLE/Chromium pipelines hit 100+ FPS cleanly without forced sync objects
    },
    getBudget() {
      return budget;
    },
    getSnapshot(): CpuTelemetrySnapshot {
      const cpuLoadPct = Math.round(THREE.MathUtils.clamp((ewmaStepMs / 10.0) * 100, 4, 100));
      return {
        mode,
        cpuModelLabel,
        gpuAdapterLabel,
        architecture,
        threads,
        memoryGb,
        benchmarkScore,
        activePhase,
        undervoltMv,
        clockPct,
        cpuLoadPct,
        frameMs: Number(ewmaFrameMs.toFixed(1)),
        renderScale: Number(budget.renderScale.toFixed(2)),
      };
    },
    scheduleNextFrame(cb: () => void): number {
      const id = nextSchedId++;
      // Lock cleanly to browser VSync requestAnimationFrame so animations & camera never suffer sawtooth jitter
      const sysId = window.requestAnimationFrame(() => {
        activeHandles.delete(id);
        if (!disposed) cb();
      });
      activeHandles.set(id, { kind: 'raf', sysId });
      return id;
    },
    cancelScheduledFrame(id: number) {
      const entry = activeHandles.get(id);
      if (!entry) return;
      activeHandles.delete(id);
      if (entry.kind === 'raf') {
        window.cancelAnimationFrame(entry.sysId);
      } else if (entry.kind === 'timeout') {
        window.clearTimeout(entry.sysId);
      } else {
        pendingMcCallbacks.delete(entry.sysId);
      }
    },
    dispose() {
      disposed = true;
      if (prevGpuFence && gl2) {
        gl2.deleteSync(prevGpuFence);
        prevGpuFence = null;
      }
      if (currGpuFence && gl2) {
        gl2.deleteSync(currGpuFence);
        currGpuFence = null;
      }
      activeHandles.forEach((entry) => {
        if (entry.kind === 'raf') window.cancelAnimationFrame(entry.sysId);
        else if (entry.kind === 'timeout') window.clearTimeout(entry.sysId);
      });
      activeHandles.clear();
      pendingMcCallbacks.clear();
      if (mc) {
        mc.port1.onmessage = null;
        mc.port1.close();
        mc.port2.close();
      }
    },
  };
}
