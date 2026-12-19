import * as THREE from 'three';
import { getGlobalWindState } from './flagAnimation';
import type { FxLightOut } from './dayNightSystem';

export interface RainSystemHandle {
  group: THREE.Group;
  getFlashIntensity: () => number;
  getFxLight: (out: FxLightOut) => void;
  update: (
    elapsedSec: number,
    deltaSec: number,
    rainFactor: number,
    timeCurrent: number,
    typhoonFactor?: number,
  ) => void;
  dispose: () => void;
}

interface SplashDrop {
  x: number;
  y: number;
  z: number;
  phase: number;
  speed: number;
  maxScale: number;
}

interface StormDebris {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotSpeedX: number;
  rotSpeedY: number;
  scale: number;
  phase: number;
}

// Pre-allocated scratch helpers (zero GC in render loop)
const _dummy = new THREE.Object3D();
const _segStart = new THREE.Vector3();
const _segEnd = new THREE.Vector3();
const _segDir = new THREE.Vector3();
const _segMid = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);
const _dayColor = new THREE.Color('#dceaf5');
const _duskColor = new THREE.Color('#bfa6b5');
const _nightColor = new THREE.Color('#7088ab');
const _typhoonTint = new THREE.Color('#c8dce8');

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function buildRainSystem(
  isSoftwareGl: boolean,
  onThunder?: (intensity: number) => void,
): RainSystemHandle {
  const group = new THREE.Group();
  const rand = seededRand(4099);

  // 1. Slanted Falling Rain & Typhoon Squall Streaks (single LineSegments draw call)
  const dropCount = isSoftwareGl ? 750 : 1650;
  const positions = new Float32Array(dropCount * 2 * 3);
  const velocities = new Float32Array(dropCount);

  const minX = -32;
  const maxX = 32;
  const minZ = -30;
  const maxZ = 42;
  const maxY = 26;

  for (let i = 0; i < dropCount; i++) {
    const x = minX + rand() * (maxX - minX);
    const y = rand() * maxY;
    const z = minZ + rand() * (maxZ - minZ);
    const speed = 18.5 + rand() * 8.5;
    const len = 0.65 + (speed - 18.5) * 0.05;

    velocities[i] = speed;

    const idx = i * 6;
    positions[idx] = x;
    positions[idx + 1] = y;
    positions[idx + 2] = z;

    positions[idx + 3] = x - 0.16 * len;
    positions[idx + 4] = y + len;
    positions[idx + 5] = z;
  }

  const rainGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  rainGeo.setAttribute('position', posAttr);
  rainGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 10, 6), 65);

  const rainMat = new THREE.LineBasicMaterial({
    color: 0xdceaf5,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    userData: { dynamicMaterial: true },
  });

  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  rainLines.visible = false;
  group.add(rainLines);

  // 2. Ground, Courtyard & Roof Splash Ripples (single InstancedMesh draw call)
  const splashes: SplashDrop[] = [];
  const splashCount = isSoftwareGl ? 42 : 90;

  for (let i = 0; i < splashCount; i++) {
    let sx = 0;
    let sy = 0.13;
    let sz = 0;
    const zone = i % 5;

    if (zone === 0 || zone === 1) {
      sx = -6.0 + rand() * 12.0;
      sz = -6.8 + rand() * 13.0;
      sy = 0.13;
    } else if (zone === 2) {
      sx = -5.5 + rand() * 13.5;
      sz = 9.4 + rand() * 3.5;
      sy = 0.13;
    } else if (zone === 3) {
      sx = -18.0 + rand() * 36.0;
      sz = 15.0 + rand() * 20.0;
      sy = 0.04;
    } else {
      if (i % 2 === 0) {
        sx = -5.8 + rand() * 11.6;
        sz = -12.6 + (rand() - 0.5) * 4.4;
        sy = 4.95;
      } else {
        sx = (rand() > 0.5 ? 1 : -1) * (8.5 + rand() * 2.2);
        sz = -5.5 + rand() * 8.6;
        sy = 4.05;
      }
    }

    splashes.push({
      x: sx,
      y: sy,
      z: sz,
      phase: rand(),
      speed: 1.55 + rand() * 0.9,
      maxScale: 0.95 + rand() * 0.85,
    });
  }

  const splashGeo = new THREE.RingGeometry(0.055, 0.095, 10);
  splashGeo.rotateX(-Math.PI / 2);

  const splashMat = new THREE.MeshBasicMaterial({
    color: 0xd8ebf7,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    userData: { dynamicMaterial: true },
  });

  const splashInst = new THREE.InstancedMesh(splashGeo, splashMat, splashCount);
  splashInst.frustumCulled = false;
  splashInst.visible = false;
  group.add(splashInst);

  // 2B. Typhoon Windblown Leaves & Foliage Debris (single InstancedMesh draw call)
  const debrisCount = isSoftwareGl ? 42 : 96;
  const debrisList: StormDebris[] = [];
  const debrisGeo = new THREE.PlaneGeometry(0.22, 0.1);
  const debrisMat = new THREE.MeshLambertMaterial({
    color: 0x4f7836,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.88,
    userData: { dynamicMaterial: true },
  });
  const debrisInst = new THREE.InstancedMesh(debrisGeo, debrisMat, debrisCount);
  debrisInst.frustumCulled = false;
  debrisInst.visible = false;
  const debrisLeafColor = new THREE.Color();
  for (let i = 0; i < debrisCount; i++) {
    debrisList.push({
      x: minX + rand() * (maxX - minX),
      y: 0.35 + rand() * 11.5,
      z: minZ + rand() * (maxZ - minZ),
      vx: 12 + rand() * 11,
      vy: (rand() - 0.52) * 2.2,
      vz: -(4.5 + rand() * 6.5),
      rotSpeedX: (rand() - 0.5) * 14,
      rotSpeedY: (rand() - 0.5) * 16,
      scale: 0.65 + rand() * 0.9,
      phase: rand() * Math.PI * 2,
    });
    debrisLeafColor.setHex(i % 4 === 0 ? 0x8b7344 : i % 3 === 0 ? 0x3b6428 : 0x56823a);
    debrisInst.setColorAt(i, debrisLeafColor);
  }
  if (debrisInst.instanceColor) debrisInst.instanceColor.needsUpdate = true;
  group.add(debrisInst);

  // 3. Thunderstorm Forked Lightning Bolts + Glow Core + Ground Flash + Sky PointLight
  const MAIN_SEGS = 18;
  const BRANCH_SEGS = 7;
  const TOTAL_CORE_SEGS = MAIN_SEGS + BRANCH_SEGS * 2;

  const boltSegGeo = new THREE.CylinderGeometry(0.11, 0.14, 1, 5, 1, true);
  const boltCoreMat = new THREE.MeshBasicMaterial({
    color: 0xf4faff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    userData: { dynamicMaterial: true },
  });
  const boltHaloMat = new THREE.MeshBasicMaterial({
    color: 0x8ec8ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    userData: { dynamicMaterial: true },
  });

  const boltCoreInst = new THREE.InstancedMesh(boltSegGeo, boltCoreMat, TOTAL_CORE_SEGS);
  boltCoreInst.frustumCulled = false;
  boltCoreInst.visible = false;
  group.add(boltCoreInst);

  const boltHaloInst = new THREE.InstancedMesh(boltSegGeo, boltHaloMat, TOTAL_CORE_SEGS);
  boltHaloInst.frustumCulled = false;
  boltHaloInst.visible = false;
  group.add(boltHaloInst);

  const groundFlashGeo = new THREE.CircleGeometry(4.4, 20);
  groundFlashGeo.rotateX(-Math.PI / 2);
  const groundFlashMat = new THREE.MeshBasicMaterial({
    color: 0xcce8ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    userData: { dynamicMaterial: true },
  });
  const groundFlash = new THREE.Mesh(groundFlashGeo, groundFlashMat);
  groundFlash.visible = false;
  group.add(groundFlash);

  let lightningX = 0;
  const lightningY = 28;
  let lightningZ = 0;

  const mainNodes = Array.from({ length: MAIN_SEGS + 1 }, () => new THREE.Vector3());
  const branchANodes = Array.from({ length: BRANCH_SEGS + 1 }, () => new THREE.Vector3());
  const branchBNodes = Array.from({ length: BRANCH_SEGS + 1 }, () => new THREE.Vector3());

  const placeSegment = (
    instIdx: number,
    a: THREE.Vector3,
    b: THREE.Vector3,
    thickness: number,
  ) => {
    _segStart.copy(a);
    _segEnd.copy(b);
    _segDir.subVectors(_segEnd, _segStart);
    const len = Math.max(0.05, _segDir.length());
    _segMid.addVectors(_segStart, _segEnd).multiplyScalar(0.5);
    _segDir.divideScalar(len);

    _dummy.position.copy(_segMid);
    _dummy.quaternion.setFromUnitVectors(_upAxis, _segDir);
    _dummy.scale.set(thickness, len * 1.04, thickness);
    _dummy.updateMatrix();
    boltCoreInst.setMatrixAt(instIdx, _dummy.matrix);

    _dummy.scale.set(thickness * 3.1, len * 1.06, thickness * 3.1);
    _dummy.updateMatrix();
    boltHaloInst.setMatrixAt(instIdx, _dummy.matrix);
  };

  let stormWasActive = false;
  let nextLightningIn = 1.1;
  let strikeAge = 99;
  const STRIKE_DURATION = 0.62;
  let thunderDelayLeft = -1;
  let pendingThunderIntensity = 1.0;
  let currentFlashIntensity = 0;
  let strikeCount = 0;

  const spawnLightningStrike = (typhoonBoost = 0) => {
    strikeCount += 1;
    const angle = rand() * Math.PI * 2;
    const dist = 14 + rand() * 34;
    const targetX = Math.cos(angle) * dist;
    const targetZ = 4 + Math.sin(angle) * dist;
    const topX = targetX + (rand() - 0.5) * 14;
    const topZ = targetZ + (rand() - 0.5) * 14;
    const topY = 44 + rand() * 8;

    for (let i = 0; i <= MAIN_SEGS; i++) {
      const t = i / MAIN_SEGS;
      const jitterAmp = Math.sin(t * Math.PI) * 3.8;
      mainNodes[i].set(
        THREE.MathUtils.lerp(topX, targetX, t) + (rand() - 0.5) * jitterAmp,
        THREE.MathUtils.lerp(topY, 0.2, t),
        THREE.MathUtils.lerp(topZ, targetZ, t) + (rand() - 0.5) * jitterAmp,
      );
    }

    const forkAIdx = 4 + Math.floor(rand() * 4);
    const forkBIdx = 8 + Math.floor(rand() * 4);
    const dirAx = (rand() > 0.5 ? 1 : -1) * (5 + rand() * 7);
    const dirAz = (rand() - 0.5) * 9;
    const dirBx = -Math.sign(dirAx) * (4 + rand() * 6);
    const dirBz = (rand() - 0.5) * 9;

    for (let i = 0; i <= BRANCH_SEGS; i++) {
      const t = i / BRANCH_SEGS;
      const j = t * 1.9;
      branchANodes[i].set(
        mainNodes[forkAIdx].x + dirAx * t + (rand() - 0.5) * j,
        mainNodes[forkAIdx].y - t * (12 + rand() * 3),
        mainNodes[forkAIdx].z + dirAz * t + (rand() - 0.5) * j,
      );
      branchBNodes[i].set(
        mainNodes[forkBIdx].x + dirBx * t + (rand() - 0.5) * j,
        mainNodes[forkBIdx].y - t * (10 + rand() * 3),
        mainNodes[forkBIdx].z + dirBz * t + (rand() - 0.5) * j,
      );
    }

    let slot = 0;
    for (let i = 0; i < MAIN_SEGS; i++) {
      const taper = 1.25 - (i / MAIN_SEGS) * 0.45;
      placeSegment(slot++, mainNodes[i], mainNodes[i + 1], taper);
    }
    for (let i = 0; i < BRANCH_SEGS; i++) {
      const taper = 0.62 * (1 - i / (BRANCH_SEGS + 1));
      placeSegment(slot++, branchANodes[i], branchANodes[i + 1], taper);
    }
    for (let i = 0; i < BRANCH_SEGS; i++) {
      const taper = 0.55 * (1 - i / (BRANCH_SEGS + 1));
      placeSegment(slot++, branchBNodes[i], branchBNodes[i + 1], taper);
    }
    boltCoreInst.instanceMatrix.needsUpdate = true;
    boltHaloInst.instanceMatrix.needsUpdate = true;

    groundFlash.position.set(targetX, 0.14, targetZ);
    lightningX = targetX * 0.65;
    lightningZ = targetZ * 0.65;

    strikeAge = 0;
    const closeness = THREE.MathUtils.clamp(1 - (dist - 14) / 36, 0.48, 1.0);
    pendingThunderIntensity = Math.min(1.15, closeness + typhoonBoost * 0.22);
    thunderDelayLeft = strikeCount === 1 ? 0.12 : 0.12 + (1 - closeness) * 0.34;
  };

  const update = (
    elapsedSec: number,
    deltaSec: number,
    rainFactor: number,
    timeCurrent: number,
    typhoonFactor = 0,
  ) => {
    const typhoon = THREE.MathUtils.clamp(typhoonFactor, 0, 1);
    const effectiveRain = Math.max(THREE.MathUtils.clamp(rainFactor, 0, 1), typhoon);
    const active = effectiveRain > 0.01;
    rainLines.visible = active;
    splashInst.visible = active;
    debrisInst.visible = typhoon > 0.04;

    if (!active) {
      stormWasActive = false;
      nextLightningIn = 1.1;
      strikeAge = 99;
      thunderDelayLeft = -1;
      currentFlashIntensity = 0;
      boltCoreInst.visible = false;
      boltHaloInst.visible = false;
      groundFlash.visible = false;
      return;
    }

    const dt = Math.min(deltaSec, 0.05);
    const spanX = maxX - minX;
    const spanZ = maxZ - minZ;

    // Unified global wind vector shared bit-for-bit with every XPBD cloth flag
    const gw = getGlobalWindState();
    const squallWave =
      0.78 +
      0.28 * Math.sin(elapsedSec * 1.45) +
      0.16 * Math.cos(elapsedSec * 3.1 + 0.6);
    const rainSlant = 0.16 + typhoon * 0.88 * squallWave;
    const windX = gw.dirX * rainSlant;
    const windZ = gw.dirZ * rainSlant;
    const speedMul = 1 + typhoon * 0.72;
    const lenMul = 1 + typhoon * 1.15;

    if (effectiveRain > 0.35) {
      if (!stormWasActive) {
        stormWasActive = true;
        nextLightningIn = typhoon > 0.3 ? 0.55 : 1.0;
      }
      nextLightningIn -= dt * (1 + typhoon * 0.65);
      if (nextLightningIn <= 0 && strikeAge >= STRIKE_DURATION) {
        spawnLightningStrike(typhoon);
        nextLightningIn = typhoon > 0.3 ? 2.2 + rand() * 3.1 : 4.2 + rand() * 5.2;
      }
    }

    if (thunderDelayLeft >= 0) {
      thunderDelayLeft -= dt;
      if (thunderDelayLeft <= 0) {
        thunderDelayLeft = -1;
        onThunder?.(pendingThunderIntensity);
      }
    }

    if (strikeAge < STRIKE_DURATION) {
      strikeAge += dt;
      const t = strikeAge;
      let flash = 0;
      if (t < 0.08) {
        flash = 1.0;
      } else if (t < 0.15) {
        flash = 0.22;
      } else if (t < 0.26) {
        flash = 0.88;
      } else if (t < STRIKE_DURATION) {
        const tail = (t - 0.26) / (STRIKE_DURATION - 0.26);
        flash = 0.88 * (1 - tail) * (1 - tail);
      }
      currentFlashIntensity = flash * effectiveRain;
      const boltVis = currentFlashIntensity > 0.02;
      boltCoreInst.visible = boltVis;
      boltHaloInst.visible = boltVis;
      groundFlash.visible = boltVis;
      boltCoreMat.opacity = Math.min(1, currentFlashIntensity * 1.15);
      boltHaloMat.opacity = Math.min(0.68, currentFlashIntensity * 0.6);
      groundFlashMat.opacity = Math.min(0.88, currentFlashIntensity * 0.8);
      const gfScale = 0.75 + currentFlashIntensity * 1.45;
      groundFlash.scale.set(gfScale, 1, gfScale);
    } else {
      currentFlashIntensity = 0;
      boltCoreInst.visible = false;
      boltHaloInst.visible = false;
      groundFlash.visible = false;
    }

    if (timeCurrent <= 0.5) {
      rainMat.color.copy(_dayColor).lerp(_duskColor, timeCurrent * 2);
    } else {
      rainMat.color.copy(_duskColor).lerp(_nightColor, (timeCurrent - 0.5) * 2);
    }
    if (typhoon > 0.05) {
      rainMat.color.lerp(_typhoonTint, typhoon * 0.45);
    }
    if (currentFlashIntensity > 0.02) {
      rainMat.color.lerp(_dayColor, Math.min(1, currentFlashIntensity * 0.85));
    }
    rainMat.opacity = Math.min(0.92, effectiveRain * (0.44 + typhoon * 0.28) + currentFlashIntensity * 0.28);
    splashMat.color.copy(rainMat.color);
    splashMat.opacity = Math.min(0.8, effectiveRain * (0.36 + typhoon * 0.2) + currentFlashIntensity * 0.22);

    // Update driving rain / squall sheet positions in place (zero GC)
    const arr = posAttr.array as Float32Array;
    const activeDropLimit = typhoon > 0.15 ? dropCount : Math.floor(dropCount * 0.82);
    for (let i = 0; i < dropCount; i++) {
      const idx = i * 6;
      if (i >= activeDropLimit) {
        arr[idx + 1] = -10;
        arr[idx + 4] = -10;
        continue;
      }
      const spd = velocities[i] * speedMul;
      const len = (0.65 + (velocities[i] - 18.5) * 0.05) * lenMul;

      let x = arr[idx] + windX * spd * dt;
      let y = arr[idx + 1] - spd * dt;
      let z = arr[idx + 2] + windZ * spd * dt;

      if (y < 0.05) {
        y += maxY;
      }
      if (x < minX) x += spanX;
      else if (x > maxX) x -= spanX;
      if (z < minZ) z += spanZ;
      else if (z > maxZ) z -= spanZ;

      arr[idx] = x;
      arr[idx + 1] = y;
      arr[idx + 2] = z;

      arr[idx + 3] = x - windX * len;
      arr[idx + 4] = y + len;
      arr[idx + 5] = z - windZ * len;
    }
    posAttr.needsUpdate = true;

    // Update expanding rain & storm ground splash ripples
    const splashSpeedMul = 1 + typhoon * 0.85;
    for (let i = 0; i < splashCount; i++) {
      const s = splashes[i];
      const life = (elapsedSec * s.speed * splashSpeedMul + s.phase) % 1;
      const scale = (0.25 + life * 1.55) * s.maxScale * effectiveRain;
      _dummy.position.set(s.x, s.y, s.z);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(scale, 1, scale);
      _dummy.updateMatrix();
      splashInst.setMatrixAt(i, _dummy.matrix);
    }
    splashInst.instanceMatrix.needsUpdate = true;

    // Update swirling typhoon leaves & twigs whipping through the air
    if (debrisInst.visible) {
      debrisMat.opacity = Math.min(0.92, typhoon * 0.95);
      for (let i = 0; i < debrisCount; i++) {
        const d = debrisList[i];
        const swirl = Math.sin(elapsedSec * 4.2 + d.phase);
        const leafSpd = Math.hypot(d.vx, d.vz) * squallWave * (0.55 + typhoon * 0.85);
        d.x += gw.dirX * leafSpd * dt;
        d.y += (d.vy + swirl * 2.4) * dt;
        d.z += (gw.dirZ * leafSpd + Math.cos(elapsedSec * 3.1 + d.phase) * 2.8) * dt;

        if (d.x < minX) d.x += spanX;
        else if (d.x > maxX) d.x -= spanX;
        if (d.z < minZ) d.z += spanZ;
        else if (d.z > maxZ) d.z -= spanZ;
        if (d.y < 0.25) d.y = 2.5 + rand() * 8.0;
        else if (d.y > 14.5) d.y = 1.0 + rand() * 5.0;

        _dummy.position.set(d.x, d.y, d.z);
        _dummy.rotation.set(
          elapsedSec * d.rotSpeedX + d.phase,
          elapsedSec * d.rotSpeedY,
          swirl * 1.2,
        );
        _dummy.scale.setScalar(d.scale * (0.35 + typhoon * 0.75));
        _dummy.updateMatrix();
        debrisInst.setMatrixAt(i, _dummy.matrix);
      }
      debrisInst.instanceMatrix.needsUpdate = true;
    }
  };

  return {
    group,
    getFlashIntensity: () => currentFlashIntensity,
    getFxLight: (out: FxLightOut) => {
      const intensity = currentFlashIntensity * 30.0;
      out.active = intensity > 0.01;
      out.intensity = intensity;
      out.x = lightningX;
      out.y = lightningY;
      out.z = lightningZ;
      out.color = 0xcbe6ff;
      out.distance = 155;
    },
    update,
    dispose: () => {
      rainGeo.dispose();
      rainMat.dispose();
      splashGeo.dispose();
      splashMat.dispose();
      debrisGeo.dispose();
      debrisMat.dispose();
      boltSegGeo.dispose();
      boltCoreMat.dispose();
      boltHaloMat.dispose();
      groundFlashGeo.dispose();
      groundFlashMat.dispose();
    },
  };
}
