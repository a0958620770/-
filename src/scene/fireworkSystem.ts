import * as THREE from 'three';
import type { FxLightOut } from './dayNightSystem';

export interface FireworkSystemHandle {
  group: THREE.Group;
  getFxLight: (out: FxLightOut) => void;
  update: (elapsedSec: number, deltaSec: number, activeFactor: number) => void;
  dispose: () => void;
}

interface BurstShell {
  cycleDuration: number;
  phaseOffset: number;
  lastCycleIdx: number;
  burstTriggered: boolean;
  startX: number;
  startZ: number;
  apexX: number;
  apexY: number;
  apexZ: number;
  paletteIndex: number;
}

interface SparkSlot {
  shellIndex: number;
  dirX: number;
  dirY: number;
  dirZ: number;
  speed: number;
  hueJitter: number;
}

const PALETTES: THREE.Color[] = [
  new THREE.Color('#ffcf56'), // Imperial Gold
  new THREE.Color('#ff5540'), // Festive Vermilion
  new THREE.Color('#5ef2c0'), // Jade Emerald
  new THREE.Color('#ff7ce5'), // Peony Pink
  new THREE.Color('#6db8ff'), // Sapphire Blue
];

const _colorScratch = new THREE.Color();

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function buildFireworkSystem(
  softGlowMap: THREE.Texture,
  isSoftwareGl: boolean,
  onBurst?: () => void,
): FireworkSystemHandle {
  const group = new THREE.Group();
  const rand = seededRand(9641);

  const shellCount = 4;
  const sparksPerShell = isSoftwareGl ? 65 : 135;
  const totalPoints = shellCount * sparksPerShell;

  let fxFlashIntensity = 0;
  let fxFlashX = 0;
  let fxFlashY = 18;
  let fxFlashZ = 0;
  let fxFlashColorHex = 0xffcf56;

  const shells: BurstShell[] = [];
  for (let s = 0; s < shellCount; s++) {
    shells.push({
      cycleDuration: 2.75 + s * 0.42,
      phaseOffset: s * 0.72,
      lastCycleIdx: -1,
      burstTriggered: false,
      startX: -14 + s * 9.5,
      startZ: -20 + (s % 2) * 8,
      apexX: -12 + s * 8.2,
      apexY: 17.5 + (s % 3) * 3.2,
      apexZ: -16 + (s % 2) * 10,
      paletteIndex: s % PALETTES.length,
    });
  }

  const sparks: SparkSlot[] = [];
  for (let s = 0; s < shellCount; s++) {
    for (let k = 0; k < sparksPerShell; k++) {
      // Spherical distribution using golden spiral + mild jitter
      const u = (k + 0.5) / sparksPerShell;
      const phi = Math.acos(1 - 2 * u);
      const theta = Math.PI * (1 + Math.sqrt(5)) * k + (rand() - 0.5) * 0.35;
      const sinP = Math.sin(phi);
      sparks.push({
        shellIndex: s,
        dirX: sinP * Math.cos(theta),
        dirY: Math.cos(phi),
        dirZ: sinP * Math.sin(theta),
        speed: 4.8 + rand() * 4.4,
        hueJitter: (rand() - 0.5) * 0.14,
      });
    }
  }

  const positions = new Float32Array(totalPoints * 3);
  const colors = new Float32Array(totalPoints * 3);

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(colors, 3);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('color', colAttr);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 18, 0), 70);

  const mat = new THREE.PointsMaterial({
    map: softGlowMap,
    size: 0.72,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
    userData: { dynamicMaterial: true },
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.visible = false;
  group.add(points);

  const update = (elapsedSec: number, _deltaSec: number, activeFactor: number) => {
    const active = activeFactor > 0.02;
    points.visible = active;
    if (!active) {
      fxFlashIntensity = 0;
      for (let s = 0; s < shellCount; s++) {
        shells[s].lastCycleIdx = -1;
      }
      return;
    }

    mat.opacity = activeFactor * 0.96;
    const pArr = posAttr.array as Float32Array;
    const cArr = colAttr.array as Float32Array;

    let bestFlash = 0;
    let bestShellIdx = -1;

    // Advance shell launch/burst states
    for (let s = 0; s < shellCount; s++) {
      const sh = shells[s];
      const tTotal = elapsedSec + sh.phaseOffset;
      const cycleIdx = Math.floor(tTotal / sh.cycleDuration);
      const localT = (tTotal % sh.cycleDuration) / sh.cycleDuration; // 0..1

      if (cycleIdx !== sh.lastCycleIdx) {
        sh.lastCycleIdx = cycleIdx;
        sh.burstTriggered = false;
        // Deterministic pseudo-random sky coordinates per cycle
        const h1 = Math.sin(cycleIdx * 12.9898 + s * 78.233) * 43758.5453;
        const f1 = h1 - Math.floor(h1);
        const h2 = Math.sin(cycleIdx * 45.164 + s * 19.423) * 23421.631;
        const f2 = h2 - Math.floor(h2);
        const h3 = Math.sin(cycleIdx * 91.11 + s * 37.81) * 19532.42;
        const f3 = h3 - Math.floor(h3);

        sh.startX = -15 + f1 * 30;
        sh.startZ = -22 + f2 * 30;
        sh.apexX = sh.startX + (f3 - 0.5) * 4.5;
        sh.apexY = 17.0 + f3 * 9.5;
        sh.apexZ = sh.startZ + (f1 - 0.5) * 4.0;
        sh.paletteIndex = (cycleIdx + s) % PALETTES.length;
      }

      const burstAt = 0.28;
      if (localT >= burstAt && !sh.burstTriggered) {
        sh.burstTriggered = true;
        onBurst?.();
      }

      if (localT >= burstAt && localT < 0.72) {
        const flashAge = (localT - burstAt) / 0.44;
        const fade = Math.pow(1 - flashAge, 2.2);
        if (fade > bestFlash) {
          bestFlash = fade;
          bestShellIdx = s;
        }
      }
    }

    if (bestShellIdx >= 0) {
      const bsh = shells[bestShellIdx];
      fxFlashX = bsh.apexX;
      fxFlashY = bsh.apexY;
      fxFlashZ = bsh.apexZ;
      fxFlashColorHex = PALETTES[bsh.paletteIndex].getHex();
      fxFlashIntensity = 44 * bestFlash * activeFactor;
    } else {
      fxFlashIntensity = 0;
    }

    // Update all sparks cleanly in place
    for (let i = 0; i < totalPoints; i++) {
      const sp = sparks[i];
      const sh = shells[sp.shellIndex];
      const tTotal = elapsedSec + sh.phaseOffset;
      const localT = (tTotal % sh.cycleDuration) / sh.cycleDuration;
      const burstAt = 0.28;
      const idx = i * 3;

      if (localT < burstAt) {
        // Rising mortar comet trail
        const riseU = localT / burstAt;
        const easeRise = 1 - Math.pow(1 - riseU, 1.8);
        const trailIndex = i % sparksPerShell;
        const lag = (trailIndex / sparksPerShell) * 0.14;
        const u = Math.max(0, easeRise - lag);

        pArr[idx] = THREE.MathUtils.lerp(sh.startX, sh.apexX, u) + sp.dirX * 0.08;
        pArr[idx + 1] = THREE.MathUtils.lerp(1.5, sh.apexY, u);
        pArr[idx + 2] = THREE.MathUtils.lerp(sh.startZ, sh.apexZ, u) + sp.dirZ * 0.08;

        const bright = (1 - lag * 5.5) * activeFactor;
        cArr[idx] = 1.0 * bright;
        cArr[idx + 1] = 0.78 * bright;
        cArr[idx + 2] = 0.35 * bright;
      } else {
        // Aerial blooming burst with drag & gravity
        const burstSec = (localT - burstAt) * sh.cycleDuration;
        const life = (localT - burstAt) / (1 - burstAt); // 0..1
        const drag = 1 - Math.exp(-burstSec * 1.65);
        const dist = (sp.speed * drag) / 1.45;
        const gravityDrop = 2.6 * burstSec * burstSec * 0.38;

        pArr[idx] = sh.apexX + sp.dirX * dist;
        pArr[idx + 1] = sh.apexY + sp.dirY * dist - gravityDrop;
        pArr[idx + 2] = sh.apexZ + sp.dirZ * dist;

        const baseColor = PALETTES[sh.paletteIndex];
        _colorScratch.copy(baseColor);
        if (sp.hueJitter !== 0) {
          _colorScratch.offsetHSL(sp.hueJitter, 0, 0);
        }
        const twinkle = 0.78 + 0.22 * Math.sin(elapsedSec * 24 + i * 1.7);
        const fade = Math.pow(Math.max(0, 1 - life), 1.45) * twinkle * activeFactor;
        cArr[idx] = _colorScratch.r * fade;
        cArr[idx + 1] = _colorScratch.g * fade;
        cArr[idx + 2] = _colorScratch.b * fade;
      }
    }

    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  };

  return {
    group,
    getFxLight: (out: FxLightOut) => {
      out.active = fxFlashIntensity > 0.01;
      out.intensity = fxFlashIntensity;
      out.x = fxFlashX;
      out.y = fxFlashY;
      out.z = fxFlashZ;
      out.color = fxFlashColorHex;
      out.distance = 62;
    },
    update,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
