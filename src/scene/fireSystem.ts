import * as THREE from 'three';
import type { FxLightOut } from './dayNightSystem';

export interface FireSystemHandle {
  group: THREE.Group;
  getFxLight: (out: FxLightOut) => void;
  update: (
    elapsedSec: number,
    deltaSec: number,
    fireFactor: number,
    rainFactor: number,
  ) => void;
  dispose: () => void;
}

interface FlameAnchor {
  x: number;
  y: number;
  z: number;
  baseScale: number;
  heightScale: number;
  phase: number;
  speed: number;
  swayOffset: number;
}

interface SmokePuff {
  originX: number;
  originY: number;
  originZ: number;
  phase: number;
  speed: number;
  baseScale: number;
  driftX: number;
  driftZ: number;
}

// Pre-allocated scratch helpers (zero GC in render loop)
const _dummy = new THREE.Object3D();
const _cCore = new THREE.Color('#fff199');
const _cMid = new THREE.Color('#ff7314');
const _cTip = new THREE.Color('#d92408');
const _cSmokeDark = new THREE.Color('#231f1e');
const _cSmokeWarm = new THREE.Color('#47352c');
const _cScratch = new THREE.Color();

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function buildFireSystem(isSoftwareGl: boolean): FireSystemHandle {
  const group = new THREE.Group();
  const rand = seededRand(8821);

  // Flame source clusters across Zhengfang (正房), East/West Xiangfang (東西廂房), and Daozuo (倒座房)
  const flameClusters: Array<{
    cx: number;
    cy: number;
    cz: number;
    spreadX: number;
    spreadY: number;
    spreadZ: number;
    count: number;
    scale: number;
  }> = [
    // Zhengfang main hall veranda eaves, lintel & pitched roof
    { cx: 0, cy: 4.35, cz: -10.3, spreadX: 9.6, spreadY: 1.5, spreadZ: 2.0, count: 44, scale: 1.32 },
    { cx: 0, cy: 5.75, cz: -12.6, spreadX: 11.0, spreadY: 1.2, spreadZ: 2.6, count: 28, scale: 1.45 },
    // East Xiangfang exposed wooden rafters & half-tiled roof
    { cx: 9.4, cy: 3.7, cz: -1.2, spreadX: 2.2, spreadY: 1.3, spreadZ: 8.6, count: 32, scale: 1.22 },
    // West Xiangfang eaves & roof
    { cx: -9.4, cy: 3.7, cz: -1.2, spreadX: 2.0, spreadY: 1.2, spreadZ: 8.2, count: 24, scale: 1.15 },
    // Daozuo Fang south hall roof eaves
    { cx: -4.2, cy: 3.55, cz: 14.8, spreadX: 10.5, spreadY: 1.0, spreadZ: 1.8, count: 20, scale: 1.05 },
  ];

  const flames: FlameAnchor[] = [];
  for (const cl of flameClusters) {
    const n = isSoftwareGl ? Math.max(8, Math.round(cl.count * 0.55)) : cl.count;
    for (let i = 0; i < n; i++) {
      flames.push({
        x: cl.cx + (rand() - 0.5) * cl.spreadX,
        y: cl.cy + (rand() - 0.4) * cl.spreadY,
        z: cl.cz + (rand() - 0.5) * cl.spreadZ,
        baseScale: cl.scale * (0.65 + rand() * 0.75),
        heightScale: 1.1 + rand() * 0.9,
        phase: rand() * Math.PI * 2,
        speed: 5.5 + rand() * 5.0,
        swayOffset: rand() * Math.PI * 2,
      });
    }
  }

  // Sculpted organic flame tongue geometry using LatheGeometry pivoted at bottom center
  const flameProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.26, 0.14),
    new THREE.Vector2(0.34, 0.42),
    new THREE.Vector2(0.24, 0.84),
    new THREE.Vector2(0.11, 1.24),
    new THREE.Vector2(0.0, 1.56),
  ];
  const flameGeo = new THREE.LatheGeometry(flameProfile, 7);
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.86,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    userData: { dynamicMaterial: true },
  });

  const flameInst = new THREE.InstancedMesh(flameGeo, flameMat, flames.length);
  flameInst.frustumCulled = false;
  flameInst.visible = false;
  // Initialize instance color buffer cleanly
  for (let i = 0; i < flames.length; i++) {
    flameInst.setColorAt(i, _cMid);
  }
  if (flameInst.instanceColor) {
    flameInst.instanceColor.needsUpdate = true;
  }
  group.add(flameInst);

  // 2. Thick Rising Smoke Plumes (single InstancedMesh)
  const smokeOrigins = [
    { x: -3.2, y: 5.4, z: -12.4 },
    { x: 0.4, y: 6.0, z: -12.2 },
    { x: 3.8, y: 5.4, z: -12.5 },
    { x: 9.4, y: 4.9, z: -2.6 },
    { x: 9.4, y: 4.9, z: 1.2 },
    { x: -9.4, y: 4.8, z: -1.2 },
    { x: -4.2, y: 4.4, z: 14.8 },
  ];
  const smokeCount = isSoftwareGl ? 42 : 84;
  const smokePuffs: SmokePuff[] = [];
  for (let i = 0; i < smokeCount; i++) {
    const src = smokeOrigins[i % smokeOrigins.length];
    smokePuffs.push({
      originX: src.x + (rand() - 0.5) * 1.4,
      originY: src.y + rand() * 0.6,
      originZ: src.z + (rand() - 0.5) * 1.4,
      phase: rand(),
      speed: 0.14 + rand() * 0.11,
      baseScale: 0.75 + rand() * 0.8,
      driftX: -0.6 - rand() * 1.4,
      driftZ: 0.4 + rand() * 1.2,
    });
  }

  const smokeGeo = new THREE.IcosahedronGeometry(0.65, 1);
  const smokeMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    userData: { dynamicMaterial: true },
  });

  const smokeInst = new THREE.InstancedMesh(smokeGeo, smokeMat, smokeCount);
  smokeInst.frustumCulled = false;
  smokeInst.visible = false;
  for (let i = 0; i < smokeCount; i++) {
    smokeInst.setColorAt(i, _cSmokeDark);
  }
  if (smokeInst.instanceColor) {
    smokeInst.instanceColor.needsUpdate = true;
  }
  group.add(smokeInst);

  // 3. Swirling Rising Embers & Sparks (single Points draw call)
  const emberCount = isSoftwareGl ? 120 : 260;
  const emberPos = new Float32Array(emberCount * 3);
  const emberSpeeds = new Float32Array(emberCount);
  const emberSeeds = new Float32Array(emberCount);

  for (let i = 0; i < emberCount; i++) {
    const src = smokeOrigins[i % smokeOrigins.length];
    emberPos[i * 3] = src.x + (rand() - 0.5) * 5.0;
    emberPos[i * 3 + 1] = src.y - 0.6 + rand() * 12.0;
    emberPos[i * 3 + 2] = src.z + (rand() - 0.5) * 4.5;
    emberSpeeds[i] = 2.6 + rand() * 3.4;
    emberSeeds[i] = rand() * Math.PI * 2;
  }

  const emberGeo = new THREE.BufferGeometry();
  const emberAttr = new THREE.BufferAttribute(emberPos, 3);
  emberAttr.setUsage(THREE.DynamicDrawUsage);
  emberGeo.setAttribute('position', emberAttr);
  emberGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 8, 0), 40);

  const emberMat = new THREE.PointsMaterial({
    color: 0xffa638,
    size: 0.22,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    userData: { dynamicMaterial: true },
  });

  const emberPoints = new THREE.Points(emberGeo, emberMat);
  emberPoints.frustumCulled = false;
  emberPoints.visible = false;
  group.add(emberPoints);

  // 4. Pooled central fire light state (driven via shared fxPointLight)
  let fireLightIntensity = 0;
  let fireLightX = 0;
  let fireLightY = 5.2;
  let fireLightZ = -9.2;

  const update = (
    elapsedSec: number,
    deltaSec: number,
    fireFactor: number,
    rainFactor: number,
  ) => {
    const active = fireFactor > 0.01;
    flameInst.visible = active;
    smokeInst.visible = active;
    emberPoints.visible = active;

    if (!active) {
      fireLightIntensity = 0;
      return;
    }

    const dt = Math.min(deltaSec, 0.08);
    // Rain slightly suppresses open flames while thickening steam & smoke
    const rainDamp = 1 - rainFactor * 0.36;
    const effectiveFire = fireFactor * rainDamp;

    flameMat.opacity = THREE.MathUtils.clamp(fireFactor * 0.88 * rainDamp, 0, 0.9);
    smokeMat.opacity = THREE.MathUtils.clamp(fireFactor * (0.48 + rainFactor * 0.16), 0, 0.68);
    emberMat.opacity = THREE.MathUtils.clamp(fireFactor * 0.9 * rainDamp, 0, 0.95);

    // Update billowing flame tongues
    for (let i = 0; i < flames.length; i++) {
      const f = flames[i];
      const t1 = Math.sin(elapsedSec * f.speed + f.phase);
      const t2 = Math.cos(elapsedSec * (f.speed * 1.43) + f.swayOffset);
      const flicker = 0.72 + t1 * 0.22 + t2 * 0.14;

      const sXZ = f.baseScale * (0.85 + t2 * 0.18) * Math.sqrt(effectiveFire);
      const sY = f.baseScale * f.heightScale * flicker * effectiveFire;

      _dummy.position.set(
        f.x + t2 * 0.12,
        f.y,
        f.z + t1 * 0.1,
      );
      _dummy.rotation.set(
        t1 * 0.16,
        f.phase + elapsedSec * 0.6,
        t2 * 0.18 - 0.08,
      );
      _dummy.scale.set(sXZ, Math.max(0.05, sY), sXZ);
      _dummy.updateMatrix();
      flameInst.setMatrixAt(i, _dummy.matrix);

      // Cycle flame heat color from bright gold-white core to deep orange-crimson
      const heat = THREE.MathUtils.clamp(0.45 + t1 * 0.35 + t2 * 0.2, 0, 1);
      if (heat > 0.6) {
        _cScratch.copy(_cMid).lerp(_cCore, (heat - 0.6) / 0.4);
      } else {
        _cScratch.copy(_cTip).lerp(_cMid, heat / 0.6);
      }
      flameInst.setColorAt(i, _cScratch);
    }
    flameInst.instanceMatrix.needsUpdate = true;
    if (flameInst.instanceColor) flameInst.instanceColor.needsUpdate = true;

    // Update rising billowing smoke puffs
    for (let i = 0; i < smokeCount; i++) {
      const p = smokePuffs[i];
      const life = (elapsedSec * p.speed + p.phase) % 1;
      const rise = life * 12.8;
      // Grow rapidly as smoke rises, then shrink/fade near top of life
      const envelope =
        life < 0.15
          ? life / 0.15
          : life > 0.78
            ? Math.max(0.01, (1 - life) / 0.22)
            : 1.0;
      const puffScale = p.baseScale * (0.65 + life * 1.95) * envelope * fireFactor;

      _dummy.position.set(
        p.originX + p.driftX * life * 2.4 + Math.sin(elapsedSec * 1.1 + i) * 0.35,
        p.originY + rise,
        p.originZ + p.driftZ * life * 2.2 + Math.cos(elapsedSec * 0.9 + i) * 0.3,
      );
      _dummy.rotation.set(elapsedSec * 0.25 + i, elapsedSec * 0.35, i * 0.5);
      _dummy.scale.setScalar(Math.max(0.02, puffScale));
      _dummy.updateMatrix();
      smokeInst.setMatrixAt(i, _dummy.matrix);

      // Warm ember underglow near base, cooling to dark soot higher up
      _cScratch.copy(_cSmokeWarm).lerp(_cSmokeDark, THREE.MathUtils.clamp(life * 2.2, 0, 1));
      smokeInst.setColorAt(i, _cScratch);
    }
    smokeInst.instanceMatrix.needsUpdate = true;
    if (smokeInst.instanceColor) smokeInst.instanceColor.needsUpdate = true;

    // Update swirling rising embers
    const eArr = emberAttr.array as Float32Array;
    for (let i = 0; i < emberCount; i++) {
      const idx = i * 3;
      const spd = emberSpeeds[i];
      const seed = emberSeeds[i];

      eArr[idx] += (Math.sin(elapsedSec * 3.1 + seed) * 1.1 - 0.45) * dt;
      eArr[idx + 1] += spd * dt;
      eArr[idx + 2] += (Math.cos(elapsedSec * 2.7 + seed) * 1.1 + 0.35) * dt;

      if (eArr[idx + 1] > 18.5) {
        const src = smokeOrigins[i % smokeOrigins.length];
        eArr[idx] = src.x + Math.sin(seed + elapsedSec) * 2.4;
        eArr[idx + 1] = src.y - 0.8;
        eArr[idx + 2] = src.z + Math.cos(seed + elapsedSec) * 2.2;
      }
    }
    emberAttr.needsUpdate = true;

    // Update central fire light state
    const wave =
      0.84 +
      Math.sin(elapsedSec * 9.5) * 0.1 +
      Math.sin(elapsedSec * 16.3) * 0.08;
    fireLightIntensity = 42 * effectiveFire * wave;
    fireLightX = Math.sin(elapsedSec * 7.2) * 0.35;
    fireLightY = 5.2 + Math.cos(elapsedSec * 8.6) * 0.2;
    fireLightZ = -8.8 + Math.sin(elapsedSec * 6.4) * 0.3;
  };

  return {
    group,
    getFxLight: (out: FxLightOut) => {
      out.active = fireLightIntensity > 0.01;
      out.intensity = fireLightIntensity;
      out.x = fireLightX;
      out.y = fireLightY;
      out.z = fireLightZ;
      out.color = 0xff6b1a;
      out.distance = 36;
    },
    update,
    dispose: () => {
      flameGeo.dispose();
      flameMat.dispose();
      smokeGeo.dispose();
      smokeMat.dispose();
      emberGeo.dispose();
      emberMat.dispose();
    },
  };
}
