import * as THREE from 'three';

/**
 * Vellum-style XPBD (Extended Position-Based Dynamics) Cloth Flag Engine.
 *
 * Implements the core mathematical pillars of SideFX Houdini Vellum inside our
 * real-time browser Hology Engine runtime with zero heap allocations per frame:
 *  - Multi-substep XPBD integration with per-constraint Lagrange multipliers (lambda)
 *    and FPS-independent physical compliance (alphaTilde = alpha / subDt^2)
 *  - Anisotropic structural stretch (H/V), diagonal shear, and 2-hop cross-span bend
 *    constraints for crisp silk/twill folds without rubber-taffy elongation
 *  - Aerodynamic normal drag, tangential skin friction, Bernoulli lift & vortex flutter
 *  - Exact world-space gravity transformed into angled/yawed pole coordinates
 *  - Natural calm-air pleated teardrop drape when wind drops to zero
 */
export interface HoistedFlagCloth {
  geometry: THREE.PlaneGeometry;
  width: number;
  height: number;
  cols: number;
  rows: number;
  count: number;
  poleClearR: number;
  baseY: Float32Array;
  pos: Float32Array;
  prevX: Float32Array;
  prevY: Float32Array;
  prevZ: Float32Array;
  velX: Float32Array;
  velY: Float32Array;
  velZ: Float32Array;
  invMass: Float32Array;
  foldAO: Float32Array;
  seedZ: Float32Array;
  /** Pre-baked flat XPBD constraint buffers (Vellum-style stretch, shear, and bend) */
  cA: Int32Array;
  cB: Int32Array;
  cRest: Float32Array;
  cCompliance: Float32Array;
  cLambda: Float32Array;
  cCount: number;
  localEnergy: number;
  lastElapsed: number;
  accumDt: number;
  stepInterval: number;
  subSteps: number;
  solverIters: number;
  isHero: boolean;
  stepCount?: number;
}

let _flagLowEndProfile = false;
export function setFlagLowEndProfile(lowEnd: boolean): void {
  _flagLowEndProfile = lowEnd;
}

export interface FlagWaveOptions {
  dt?: number;
  baseYaw?: number;
  poleTilt?: number; // tilt angle around local +X (rad), e.g. angled wall-mounted flagpoles
  windSpeed?: number;
  amplitude?: number;
  swayAmp?: number;
  droop?: number;
  /** Carrier world speed (m/s) — wakes calm flags and boosts flutter while moving/sprinting */
  carrySpeed?: number;
  /** Apparent headwind from carrier motion transformed into cloth local coordinates (m/s) */
  carryLocalVx?: number;
  carryLocalVy?: number;
  carryLocalVz?: number;
}

export interface GlobalWindState {
  speed: number; // m/s equivalent (~0.2 calm lull .. ~6 breeze .. ~18 typhoon)
  gustiness: number; // 0..1.5
  stormLevel: number; // 0..1
  typhoonLevel: number; // 0..1
  dirAngle: number; // prevailing wind yaw offset (rad)
  dirX: number; // canonical unit horizontal wind X (shared with rain & debris)
  dirZ: number; // canonical unit horizontal wind Z (shared with rain & debris)
  strength: number; // smoothed stochastic strength: 0 = dead calm, 0.5 = breeze, 1.0 = gust, 2+ = typhoon
}

const _globalWind: GlobalWindState = {
  speed: 5.4,
  gustiness: 0.24,
  stormLevel: 0,
  typhoonLevel: 0,
  dirAngle: 0,
  dirX: 1,
  dirZ: 0,
  strength: 0.55,
};

// Coherent stochastic battlefield wind simulator (zero-GC, shared across all flags)
const _windSim = {
  lastElapsed: -1,
  timeToNextShift: 2.1,
  targetStrength: 0.62,
  currentStrength: 0.55,
  targetDir: 0.08,
  currentDir: 0.04,
  rngState: 0x51a7f3c9,
  initialized: false,
};

function nextWindRand(): number {
  let x = _windSim.rngState | 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  _windSim.rngState = x;
  return ((x >>> 0) % 100000) / 100000;
}

function stepGlobalWindSimulation(elapsedSec: number): void {
  if (!_windSim.initialized) {
    _windSim.initialized = true;
    _windSim.lastElapsed = elapsedSec;
    return;
  }
  const dt = elapsedSec - _windSim.lastElapsed;
  if (dt <= 0.0001) return;
  _windSim.lastElapsed = elapsedSec;
  const clampedDt = dt > 0.1 ? 0.1 : dt;

  const typhoon = _globalWind.typhoonLevel;
  const storm = _globalWind.stormLevel;

  _windSim.timeToNextShift -= clampedDt;
  if (_windSim.timeToNextShift <= 0) {
    const roll = nextWindRand();
    if (typhoon > 0.35) {
      _windSim.targetStrength = 1.55 + nextWindRand() * 1.15;
      _windSim.targetDir = (nextWindRand() - 0.5) * 1.05;
      _windSim.timeToNextShift = 0.75 + nextWindRand() * 1.75;
    } else if (storm > 0.25) {
      if (roll < 0.2) {
        _windSim.targetStrength = 0.06 + nextWindRand() * 0.16;
        _windSim.timeToNextShift = 2.0 + nextWindRand() * 2.4;
      } else if (roll < 0.62) {
        _windSim.targetStrength = 0.5 + nextWindRand() * 0.45;
        _windSim.timeToNextShift = 2.0 + nextWindRand() * 2.8;
      } else {
        _windSim.targetStrength = 1.0 + nextWindRand() * 0.55;
        _windSim.timeToNextShift = 1.5 + nextWindRand() * 2.2;
      }
      _windSim.targetDir = (nextWindRand() - 0.5) * 0.85;
    } else {
      if (roll < 0.32) {
        _windSim.targetStrength = 0.01 + nextWindRand() * 0.05;
        _windSim.timeToNextShift = 3.2 + nextWindRand() * 3.8;
      } else if (roll < 0.72) {
        _windSim.targetStrength = 0.38 + nextWindRand() * 0.34;
        _windSim.timeToNextShift = 2.6 + nextWindRand() * 3.6;
      } else {
        _windSim.targetStrength = 0.95 + nextWindRand() * 0.55;
        _windSim.timeToNextShift = 2.0 + nextWindRand() * 2.8;
      }
      _windSim.targetDir = (nextWindRand() - 0.5) * 0.68;
    }
  }

  const rising = _windSim.targetStrength > _windSim.currentStrength;
  const speedRate = typhoon > 0.35 ? 2.6 : rising ? 1.55 : 0.82;
  const alpha = 1 - Math.exp(-clampedDt * speedRate);
  _windSim.currentStrength += (_windSim.targetStrength - _windSim.currentStrength) * alpha;

  const dirAlpha = 1 - Math.exp(-clampedDt * 0.65);
  _windSim.currentDir += (_windSim.targetDir - _windSim.currentDir) * dirAlpha;

  _globalWind.strength = _windSim.currentStrength;
  // Single source of truth for wind direction: reversed typhoon leans toward +X, -Z (exact opposite of old -X, +Z)
  const effectiveAngle = _windSim.currentDir - typhoon * 0.46;
  _globalWind.dirAngle = effectiveAngle;
  _globalWind.dirX = Math.cos(effectiveAngle);
  _globalWind.dirZ = Math.sin(effectiveAngle);
}

export function setGlobalWindState(
  _speed: number,
  gustiness: number,
  stormLevel: number,
  typhoonLevel = 0,
  _dirAngle = 0,
): void {
  _globalWind.gustiness = gustiness;
  _globalWind.stormLevel = stormLevel;
  _globalWind.typhoonLevel = typhoonLevel;
  _globalWind.speed = Math.max(0.25, _globalWind.strength * 5.8 + typhoonLevel * 3.0);
}

export function getGlobalWindState(): Readonly<GlobalWindState> {
  return _globalWind;
}

/**
 * Central-difference unit normals + curvature cavity AO (aFoldAO) synced once per XPBD update.
 */
function syncClothNormalsAndAO(
  cloth: HoistedFlagCloth,
  updateAttribute: boolean,
  computeAOFlag = cloth.isHero,
): void {
  const { cols, rows, pos, foldAO, geometry } = cloth;
  const normAttr = geometry.attributes.normal as THREE.BufferAttribute;
  const normArr = normAttr.array as Float32Array;
  const aoAttr =
    updateAttribute && computeAOFlag
      ? (geometry.attributes.aFoldAO as THREE.BufferAttribute | undefined)
      : undefined;
  const computeAO = Boolean(aoAttr);
  const invScale = 1.25 / Math.max(0.16, cloth.width * 0.22);

  for (let r = 0; r < rows; r++) {
    const rUp = r > 0 ? r - 1 : 0;
    const rDn = r < rows - 1 ? r + 1 : rows - 1;
    const rowOff = r * cols;
    const upOff = rUp * cols;
    const dnOff = rDn * cols;
    for (let c = 0; c < cols; c++) {
      const cLt = c > 0 ? c - 1 : 0;
      const cRt = c < cols - 1 ? c + 1 : cols - 1;

      const iC = (rowOff + c) * 3;
      const iL = (rowOff + cLt) * 3;
      const iR = (rowOff + cRt) * 3;
      const iU = (upOff + c) * 3;
      const iD = (dnOff + c) * 3;

      const tx = pos[iR] - pos[iL];
      const ty = pos[iR + 1] - pos[iL + 1];
      const tz = pos[iR + 2] - pos[iL + 2];

      const bx = pos[iU] - pos[iD];
      const by = pos[iU + 1] - pos[iD + 1];
      const bz = pos[iU + 2] - pos[iD + 2];

      let nx = ty * bz - tz * by;
      let ny = tz * bx - tx * bz;
      let nz = tx * by - ty * bx;
      const lenSq = nx * nx + ny * ny + nz * nz;
      if (lenSq > 1e-10) {
        const inv = 1 / Math.sqrt(lenSq);
        nx *= inv;
        ny *= inv;
        nz *= inv;
      } else {
        nx = 0;
        ny = 0;
        nz = 1;
      }

      // Soften hoist-edge normals so the pinned seam shades seamlessly against the mast
      if (c === 0 && cRt === 1) {
        nx *= 0.42;
        ny *= 0.42;
        nz = nz * 0.42 + 0.58;
        const nLenSq = nx * nx + ny * ny + nz * nz;
        if (nLenSq > 1e-8) {
          const inv = 1 / Math.sqrt(nLenSq);
          nx *= inv;
          ny *= inv;
          nz *= inv;
        }
      }

      normArr[iC] = nx;
      normArr[iC + 1] = ny;
      normArr[iC + 2] = nz;

      if (computeAO) {
        if (c > 0 && c < cols - 1) {
          const avgX = 0.25 * (pos[iL] + pos[iR] + pos[iU] + pos[iD]) - pos[iC];
          const avgY =
            0.25 * (pos[iL + 1] + pos[iR + 1] + pos[iU + 1] + pos[iD + 1]) - pos[iC + 1];
          const avgZ =
            0.25 * (pos[iL + 2] + pos[iR + 2] + pos[iU + 2] + pos[iD + 2]) - pos[iC + 2];
          const curv = Math.abs(avgX * nx + avgY * ny + avgZ * nz);
          const occ = curv * invScale;
          foldAO[rowOff + c] = 1.0 - (occ > 0.34 ? 0.34 : occ);
        } else {
          foldAO[rowOff + c] = c === 0 ? 0.92 : 1.0;
        }
      }
    }
  }

  if (updateAttribute) {
    normAttr.needsUpdate = true;
    if (aoAttr) aoAttr.needsUpdate = true;
  }
}

/**
 * Single Vellum-style XPBD substep:
 *  1. Semi-implicit symplectic integration with aerodynamic drag, lift, vortex flutter,
 *     exact Earth gravity in pole-local frame, and calm-air pleated curtain drape.
 *  2. True XPBD compliance relaxation with Lagrange multiplier accumulation (dLambda).
 *  3. Velocity recovery from position delta + calm-air energy damping + clamp.
 */
function stepClothXPBD(
  cloth: HoistedFlagCloth,
  subDt: number,
  elapsedSec: number,
  phase: number,
  windSpeedMul: number,
  droop: number,
  swayAmp: number,
  poleTilt = 0,
  baseYaw = 0,
  carrySpeed = 0,
  carryLocalVx = 0,
  carryLocalVy = 0,
  carryLocalVz = 0,
): void {
  const {
    cols,
    rows,
    count,
    width,
    height,
    poleClearR,
    baseY,
    pos,
    prevX,
    prevY,
    prevZ,
    velX,
    velY,
    velZ,
    invMass,
    cA,
    cB,
    cRest,
    cCompliance,
    cLambda,
    cCount,
    solverIters,
  } = cloth;

  const normArr = (cloth.geometry.attributes.normal as THREE.BufferAttribute).array as Float32Array;
  const invSubDt = 1 / subDt;
  const invSubDtSq = invSubDt * invSubDt;
  const energy = cloth.localEnergy > 2.6 ? 2.6 : cloth.localEnergy < 0 ? 0 : cloth.localEnergy;
  const typhoon = _globalWind.typhoonLevel;
  // Smooth calm factor: 1.0 at dead calm -> 0.0 once breeze reaches >= 0.52
  const calmT = energy < 0.52 ? 1 - energy / 0.52 : 0;
  const calmFactor = calmT * calmT * (3 - 2 * calmT);

  // Full inverse rotation Ry(-baseYaw) * Rx(-poleTilt) so gravity ALWAYS pulls straight to Earth
  const cosT = poleTilt === 0 ? 1 : Math.cos(poleTilt);
  const sinT = poleTilt === 0 ? 0 : Math.sin(poleTilt);
  const cosBy = baseYaw === 0 ? 1 : Math.cos(baseYaw);
  const sinBy = baseYaw === 0 ? 0 : Math.sin(baseYaw);

  const downLx = sinT * sinBy;
  const downLy = -cosT;
  const downLz = sinT * cosBy;

  const gravity = 9.81 + droop * 1.6;
  const gravX = gravity * downLx;
  const gravY = gravity * downLy;
  const gravZ = gravity * downLz;

  const windPow = energy <= 0.001 ? 0 : Math.pow(energy, 1.1);
  // Dramatic violent gust surges synchronized across all flags during strong wind & typhoon!
  const globalGustPulse =
    1 +
    (_globalWind.gustiness * 0.45 + typhoon * 0.92) *
      Math.max(
        0,
        Math.sin(elapsedSec * (2.6 + typhoon * 2.4)) * 0.68 +
          Math.sin(elapsedSec * (5.9 + typhoon * 4.1) + 0.8) * 0.42,
      );
  const windMag =
    windPow *
    11.2 *
    windSpeedMul *
    globalGustPulse *
    (droop > 0 ? Math.max(0.6, 1 - droop * 0.25) : 1);
  const headingYaw =
    _globalWind.dirAngle * Math.min(1, 0.25 + energy * 0.75) +
    Math.sin(elapsedSec * (0.68 + energy * 0.55 + typhoon * 1.45) + phase) *
      (swayAmp + typhoon * 0.26) *
      (0.2 + energy * 0.95);
  const cosY = Math.cos(headingYaw);
  const sinY = Math.sin(headingYaw);
  const wWx = windMag * cosY;
  const wWy =
    windMag *
      (0.06 +
        0.03 * Math.sin(elapsedSec * 1.08 + phase) +
        typhoon * 0.24 * Math.sin(elapsedSec * 4.6 + phase * 1.3)) -
    droop * 1.1;
  const wWz = windMag * sinY;

  // Transform wind into cloth local frame + inject real carrier apparent headwind!
  const wy1 = wWy * cosT + wWz * sinT;
  const wz1 = -wWy * sinT + wWz * cosT;
  const baseWx = wWx * cosBy + wz1 * sinBy + carryLocalVx;
  const baseWy = wy1 + carryLocalVy;
  const baseWz = -wWx * sinBy + wz1 * cosBy + carryLocalVz;

  const airDamp = Math.pow(0.955 - calmFactor * 0.055, subDt * 60);
  const cdNormal = 0.84; // Vellum aerodynamic drag coefficient normal to fabric
  const cdTangent = 0.22; // Tangential skin drag
  const clLift = 0.26; // Subtle Bernoulli lift perpendicular to relative flow
  const turbScale =
    0.018 +
    energy * 2.35 +
    typhoon * 4.4 * globalGustPulse +
    Math.min(2.8, carrySpeed * 0.34);
  const tShift = elapsedSec * (1.85 + energy * 4.2 + typhoon * 5.2 + carrySpeed * 0.45) + phase;
  const tShiftFast = tShift * 1.52;
  const vortexFreq = elapsedSec * (9.2 + energy * 6.8 + typhoon * 8.4 + carrySpeed * 0.72) + phase;
  const vortexAmp =
    (energy > 0.3 ? (energy - 0.3) * 4.9 + typhoon * 6.2 * globalGustPulse : 0) +
    Math.min(3.6, carrySpeed * 0.42);
  const invColsM1 = 1 / Math.max(1, cols - 1);
  const invRowsM1 = 1 / Math.max(1, rows - 1);
  const motionCalmSuppress = carrySpeed > 0.15 ? Math.max(0, 1 - carrySpeed * 0.45) : 1;
  const drapePull = calmFactor * motionCalmSuppress * (poleTilt !== 0 ? 17.5 : 14.0);
  const hangDirX = Math.abs(downLx) > 0.08 ? (downLx >= 0 ? 1 : -1) : 1;
  const swayCalm = Math.sin(elapsedSec * 0.92 + phase) * 0.02 * width;

  // 1. Force integration (gravity + aerodynamic drag/lift + vortex flutter + calm pleated drape)
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    if (invMass[i] <= 0) {
      pos[i3] = 0;
      pos[i3 + 1] = baseY[i];
      pos[i3 + 2] = 0;
      continue;
    }

    const x = pos[i3];
    const y = pos[i3 + 1];
    const z = pos[i3 + 2];
    prevX[i] = x;
    prevY[i] = y;
    prevZ[i] = z;

    const vx = velX[i];
    const vy = velY[i];
    const vz = velZ[i];
    const u = (i % cols) * invColsM1;
    const vNorm = Math.floor(i / cols) * invRowsM1;

    // Travelling curl-like turbulence waves along the cloth span
    const edZ =
      Math.sin(x * 3.15 - tShift + y * 1.35 + phase) * 0.66 +
      Math.sin(x * 5.95 - tShiftFast + phase * 1.35) * 0.34;
    const edY = Math.cos(x * 2.75 - tShift * 0.92 + y * 1.65 + phase) * 0.64;

    const rvx = baseWx + edY * turbScale * 0.16 - vx;
    const rvy = baseWy + edY * turbScale * 0.38 - vy;
    const rvz = baseWz + edZ * turbScale - vz;

    const nx = normArr[i3];
    const ny = normArr[i3 + 1];
    const nz = normArr[i3 + 2];

    const vDotN = rvx * nx + rvy * ny + rvz * nz;
    const absVdn = vDotN < 0 ? -vDotN : vDotN;
    let pDrag = vDotN * absVdn * cdNormal;
    if (pDrag > 42) pDrag = 42;
    else if (pDrag < -42) pDrag = -42;

    // Tangential relative airflow + subtle aerodynamic lift perpendicular to surface
    const tvx = rvx - vDotN * nx;
    const tvy = rvy - vDotN * ny;
    const tvz = rvz - vDotN * nz;
    const liftMag = Math.min(10, absVdn * 0.55) * clLift * (0.25 + 0.75 * u);

    const vortex =
      u > 0.54 && vortexAmp > 0 ? Math.sin(vortexFreq + y * 4.35) * (u - 0.54) * vortexAmp : 0;

    let ax = pDrag * nx + tvx * cdTangent * (1 + u * 0.55) + gravX;
    let ay = pDrag * ny + tvy * cdTangent + gravY + liftMag;
    let az = pDrag * nz + tvz * cdTangent + gravZ + vortex;

    // Calm-air silk/twill teardrop drape guide (zero zig-zags when wind dies down)
    if (drapePull > 0.01) {
      const uPow = Math.sqrt(u);
      const pleatWave = Math.sin(u * Math.PI * 3.0 + phase * 0.35 + vNorm * 0.32);
      const breathe =
        Math.sin(elapsedSec * 1.05 + phase - vNorm * 2.0 - u * 1.7) * 0.012 * width * u;
      let tx: number;
      let ty: number;
      let tz: number;
      if (poleTilt !== 0) {
        const hangLen = width * u * 0.94;
        const flare = poleClearR * 1.28 + width * (0.042 * u + 0.028 * u * pleatWave);
        tx = downLx * hangLen + hangDirX * flare * (0.4 + 0.6 * vNorm);
        ty = baseY[i] + downLy * hangLen - height * 0.08 * u;
        tz = downLz * hangLen + pleatWave * width * 0.072 * uPow + breathe + swayCalm * u;
      } else {
        const outSpan = width * (0.11 + 0.23 * uPow * (1 - 0.22 * vNorm));
        const dropSpan = width * 0.74 * Math.pow(u, 1.08);
        tx = Math.max(poleClearR * 1.14, outSpan + pleatWave * width * 0.02 * u);
        ty = baseY[i] - dropSpan - height * 0.05 * u;
        tz = pleatWave * width * 0.082 * uPow * (0.65 + 0.35 * vNorm) + breathe + swayCalm * u;
      }
      ax += (tx - x) * drapePull - vx * calmFactor * 3.5;
      ay += (ty - y) * drapePull - vy * calmFactor * 3.5;
      az += (tz - z) * drapePull - vz * calmFactor * 3.5;
    }

    const accSq = ax * ax + ay * ay + az * az;
    if (accSq > 3600) {
      const s = 60 / Math.sqrt(accSq);
      ax *= s;
      ay *= s;
      az *= s;
    }

    const nvx = (vx + ax * subDt) * airDamp;
    const nvy = (vy + ay * subDt) * airDamp;
    const nvz = (vz + az * subDt) * airDamp;
    velX[i] = nvx;
    velY[i] = nvy;
    velZ[i] = nvz;

    pos[i3] = x + nvx * subDt;
    pos[i3 + 1] = y + nvy * subDt;
    pos[i3 + 2] = z + nvz * subDt;
  }

  // 2. Reset Lagrange multipliers only when multi-iteration XPBD accumulates them
  if (solverIters > 1) {
    cLambda.fill(0);
  }

  const poleClearSq = poleClearR * poleClearR;
  const maxSpan = width * 1.015;
  const maxSpanSq = maxSpan * maxSpan;
  const maxDrop = height * 1.04 + width * 1.015;

  // 3. True XPBD Gauss-Seidel relaxation with compliance alphaTilde = alpha / subDt^2
  for (let iter = 0; iter < solverIters; iter++) {
    const firstPass = iter === 0;
    for (let k = 0; k < cCount; k++) {
      const a = cA[k];
      const b = cB[k];
      const w1 = invMass[a];
      const w2 = invMass[b];
      const wSum = w1 + w2;
      if (wSum <= 0) continue;

      const a3 = a * 3;
      const b3 = b * 3;
      const dx = pos[b3] - pos[a3];
      const dy = pos[b3 + 1] - pos[a3 + 1];
      const dz = pos[b3 + 2] - pos[a3 + 2];
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq < 1e-12) continue;

      const dist = Math.sqrt(distSq);
      const C = dist - cRest[k];
      const alphaTilde = cCompliance[k] * invSubDtSq;
      const denom = wSum + alphaTilde;
      if (denom < 1e-12) continue;

      const dLambda = firstPass
        ? -C / denom
        : (-C - alphaTilde * cLambda[k]) / denom;
      if (solverIters > 1) {
        cLambda[k] = firstPass ? dLambda : cLambda[k] + dLambda;
      }

      const invDist = 1 / dist;
      const scale = dLambda * invDist;
      const cx = dx * scale;
      const cy = dy * scale;
      const cz = dz * scale;

      if (w1 > 0) {
        pos[a3] -= cx * w1;
        pos[a3 + 1] -= cy * w1;
        pos[a3 + 2] -= cz * w1;
      }
      if (w2 > 0) {
        pos[b3] += cx * w2;
        pos[b3 + 1] += cy * w2;
        pos[b3 + 2] += cz * w2;
      }
    }

    // Hoist pin + cylindrical pole collision + inextensible reach clamp
    for (let i = 0; i < count; i++) {
      if (invMass[i] <= 0) continue;
      const i3 = i * 3;
      let px = pos[i3];
      let py = pos[i3 + 1];
      let pz = pos[i3 + 2];

      const rSq = px * px + pz * pz;
      if (rSq < poleClearSq) {
        if (rSq > 1e-8) {
          const push = poleClearR / Math.sqrt(rSq);
          px *= push;
          pz *= push;
        } else {
          px = poleClearR;
          pz = 0;
        }
      }
      if (px < -poleClearR * 0.48) px = -poleClearR * 0.48;

      const dyHoist = py - baseY[i];
      const dSq = px * px + dyHoist * dyHoist + pz * pz;
      if (dSq > maxSpanSq) {
        const hs = maxSpan / Math.sqrt(dSq);
        px *= hs;
        py = baseY[i] + dyHoist * hs;
        pz *= hs;
      }
      if (poleTilt === 0 && dyHoist < -maxDrop) py = baseY[i] - maxDrop;

      pos[i3] = px;
      pos[i3 + 1] = py;
      pos[i3 + 2] = pz;
    }
  }

  // 4. First-order velocity update & calm damping
  const maxVel = typhoon > 0.3 ? 16.5 : 12.5;
  const maxVelSq = maxVel * maxVel;
  for (let i = 0; i < count; i++) {
    if (invMass[i] <= 0) continue;
    const i3 = i * 3;
    let nvx = (pos[i3] - prevX[i]) * invSubDt;
    let nvy = (pos[i3 + 1] - prevY[i]) * invSubDt;
    let nvz = (pos[i3 + 2] - prevZ[i]) * invSubDt;

    if (calmFactor > 0.2) {
      const cd = 1 - calmFactor * 0.1;
      nvx *= cd;
      nvy *= cd;
      nvz *= cd;
    }

    const vSq = nvx * nvx + nvy * nvy + nvz * nvz;
    if (vSq > maxVelSq) {
      const s = maxVel / Math.sqrt(vSq);
      nvx *= s;
      nvy *= s;
      nvz *= s;
    }
    velX[i] = nvx;
    velY[i] = nvy;
    velZ[i] = nvz;
  }
}

/**
 * Builds a Vellum-style XPBD cloth mesh whose hoist edge sits flush at local x = 0.
 * Higher compliance on bend constraints produces natural soft silk/twill drapery
 * while near-zero compliance on structural constraints eliminates taffy stretching.
 */
export function createHoistedFlagGeometry(
  width: number,
  height: number,
  _widthSegments = 10,
  _heightSegments = 6,
): HoistedFlagCloth {
  const isHero = width > 1.5;
  const effWSegs = width <= 1.25 ? 7 : isHero ? 11 : 8;
  const effHSegs = width <= 1.25 ? 4 : isHero ? 7 : 5;
  const cols = effWSegs + 1;
  const rows = effHSegs + 1;
  const count = cols * rows;

  const geometry = new THREE.PlaneGeometry(width, height, effWSegs, effHSegs);
  geometry.translate(width * 0.5, 0, 0);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  if (geometry.boundingSphere) {
    geometry.boundingSphere.radius += width * 0.6;
  }

  const posAttr = geometry.attributes.position as THREE.BufferAttribute;
  const pos = posAttr.array as Float32Array;
  const baseY = new Float32Array(count);
  const prevX = new Float32Array(count);
  const prevY = new Float32Array(count);
  const prevZ = new Float32Array(count);
  const velX = new Float32Array(count);
  const velY = new Float32Array(count);
  const velZ = new Float32Array(count);
  const invMass = new Float32Array(count);
  const foldAO = new Float32Array(count);
  const seedZ = new Float32Array(count);

  const dx = width / effWSegs;
  const dy = height / effHSegs;
  const diag = Math.hypot(dx, dy);
  const poleClearR = Math.max(0.036, Math.min(0.068, width * 0.032));

  // Vellum physical compliance values (m/N): smaller = stiffer
  const STRETCH_COMPLIANCE = 0.000018; // crisp woven warp/weft
  const SHEAR_COMPLIANCE = 0.00016; // soft bias shear
  const BEND_COMPLIANCE = 0.0024; // flowing cloth fold bending

  const tmpA: number[] = [];
  const tmpB: number[] = [];
  const tmpRest: number[] = [];
  const tmpComp: number[] = [];
  const pushC = (a: number, b: number, restLen: number, compliance: number) => {
    tmpA.push(a);
    tmpB.push(b);
    tmpRest.push(restLen);
    tmpComp.push(compliance);
  };

  // Structural horizontal (warp)
  for (let r = 0; r < rows; r++) {
    const rowOff = r * cols;
    for (let c = 0; c < cols - 1; c++) {
      pushC(rowOff + c, rowOff + c + 1, dx, STRETCH_COMPLIANCE);
    }
  }
  // Structural vertical (weft)
  for (let c = 1; c < cols; c++) {
    for (let r = 0; r < rows - 1; r++) {
      pushC(r * cols + c, (r + 1) * cols + c, dy, STRETCH_COMPLIANCE * 1.15);
    }
  }
  // Diagonal shear
  for (let r = 0; r < rows - 1; r++) {
    const row0 = r * cols;
    const row1 = (r + 1) * cols;
    for (let c = 0; c < cols - 1; c++) {
      pushC(row0 + c, row1 + c + 1, diag, SHEAR_COMPLIANCE);
      pushC(row0 + c + 1, row1 + c, diag, SHEAR_COMPLIANCE);
    }
  }
  // Horizontal 2-hop bending
  for (let r = 0; r < rows; r++) {
    const rowOff = r * cols;
    for (let c = 0; c < cols - 2; c++) {
      pushC(rowOff + c, rowOff + c + 2, dx * 2, BEND_COMPLIANCE);
    }
  }
  // Vertical 2-hop bending (prevents flat ribbon collapse on all hero & mid flags)
  for (let c = 1; c < cols; c++) {
    for (let r = 0; r < rows - 2; r++) {
      pushC(r * cols + c, (r + 2) * cols + c, dy * 2, BEND_COMPLIANCE * 1.25);
    }
  }

  for (let r = 0; r < rows; r++) {
    const vNorm = r / Math.max(1, rows - 1);
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const i3 = i * 3;
      const bx = pos[i3];
      const by = pos[i3 + 1];
      const u = c / Math.max(1, cols - 1);

      baseY[i] = by;
      invMass[i] = c === 0 ? 0 : 0.94 + 0.16 * (1 - vNorm);
      seedZ[i] =
        Math.sin(u * 10.5 + vNorm * 2.4 + width * 3.1) * 0.72 +
        Math.cos(u * 16.2 - vNorm * 3.1) * 0.35;
      foldAO[i] = c === 0 ? 0.92 : 1.0;

      const z0 = c === 0 ? 0 : seedZ[i] * width * 0.05 * u;
      pos[i3 + 2] = z0;
      prevX[i] = bx;
      prevY[i] = by;
      prevZ[i] = z0;
    }
  }

  geometry.setAttribute('aFoldAO', new THREE.BufferAttribute(foldAO, 1));

  const stepInterval = 1 / 100;
  const cCount = tmpA.length;
  const cloth: HoistedFlagCloth = {
    geometry,
    width,
    height,
    cols,
    rows,
    count,
    poleClearR,
    baseY,
    pos,
    prevX,
    prevY,
    prevZ,
    velX,
    velY,
    velZ,
    invMass,
    foldAO,
    seedZ,
    cA: Int32Array.from(tmpA),
    cB: Int32Array.from(tmpB),
    cRest: Float32Array.from(tmpRest),
    cCompliance: Float32Array.from(tmpComp),
    cLambda: new Float32Array(cCount),
    cCount,
    localEnergy: 0.55,
    lastElapsed: -1,
    accumDt: ((width * 37.13) % 1) * stepInterval,
    stepInterval,
    subSteps: 1,
    solverIters: isHero ? 2 : 1,
    isHero,
    stepCount: 0,
  };

  syncClothNormalsAndAO(cloth, true);
  for (let w = 0; w < 18; w++) {
    stepClothXPBD(cloth, 1 / 120, w / 60, width * 1.37, 1.0, 0, 0.06, 0, 0);
  }
  syncClothNormalsAndAO(cloth, true);
  posAttr.needsUpdate = true;

  return cloth;
}

/**
 * Steps the Vellum-style XPBD cloth solver forward using sub-stepped fixed-rate clocks.
 */
export function updateHoistedFlagWave(
  mesh: THREE.Mesh,
  cloth: HoistedFlagCloth,
  elapsedSec: number,
  phase = 0,
  options?: FlagWaveOptions,
): void {
  if (!mesh.visible) return;
  stepGlobalWindSimulation(elapsedSec);

  const baseYaw = options?.baseYaw ?? 0;
  const poleTilt = options?.poleTilt ?? 0;
  if (poleTilt !== 0 && mesh.rotation.x !== poleTilt) {
    mesh.rotation.x = poleTilt;
  }
  if (mesh.rotation.y !== baseYaw) {
    mesh.rotation.y = baseYaw;
  }

  let dt = options?.dt ?? (cloth.lastElapsed >= 0 ? elapsedSec - cloth.lastElapsed : 1 / 60);
  if (dt < 0 || dt > 0.06) dt = 1 / 60;
  cloth.lastElapsed = elapsedSec;
  cloth.accumDt += dt;

  // 100 FPS flag physics cadence across all flags (single fast substep keeps CPU minimal)
  const effInterval = 1 / 100;
  if (cloth.accumDt < effInterval) return;

  const simDt = cloth.accumDt > 0.025 ? 0.025 : cloth.accumDt;
  cloth.accumDt = 0;

  const windSpeed = options?.windSpeed ?? 5.4;
  const swayAmp = options?.swayAmp ?? 0.08;
  const droop = options?.droop ?? 0;
  const carrySpeed = options?.carrySpeed ?? 0;
  const carryLocalVx = options?.carryLocalVx ?? 0;
  const carryLocalVy = options?.carryLocalVy ?? 0;
  const carryLocalVz = options?.carryLocalVz ?? 0;

  const localSpatialGust =
    1 +
    0.28 * Math.sin(elapsedSec * 0.61 + phase * 2.17) +
    0.18 * Math.cos(elapsedSec * 1.17 - phase * 1.43);
  const motionEnergyBoost = carrySpeed > 0.1 ? carrySpeed * 0.24 : 0;
  const rawTarget = Math.max(0, _globalWind.strength * localSpatialGust + motionEnergyBoost);
  const energyRate = rawTarget > cloth.localEnergy ? (carrySpeed > 0.2 ? 8.5 : 2.5) : 1.35;
  cloth.localEnergy += (rawTarget - cloth.localEnergy) * (1 - Math.exp(-simDt * energyRate));

  const windSpeedMul = Math.max(0.25, Math.min(2.4, windSpeed / 5.4));

  const savedIters = cloth.solverIters;
  if (_flagLowEndProfile) {
    cloth.solverIters = 1;
  }
  stepClothXPBD(
    cloth,
    simDt,
    elapsedSec,
    phase,
    windSpeedMul,
    droop,
    swayAmp,
    poleTilt,
    baseYaw,
    carrySpeed,
    carryLocalVx,
    carryLocalVy,
    carryLocalVz,
  );
  cloth.solverIters = savedIters;

  (cloth.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  const stepNum = (cloth.stepCount = (cloth.stepCount ?? 0) + 1);
  if (!_flagLowEndProfile && cloth.isHero) {
    syncClothNormalsAndAO(cloth, true, (stepNum & 1) === 0);
  } else if (cloth.isHero || (stepNum & 1) === 0) {
    syncClothNormalsAndAO(cloth, true, false);
  }
}
