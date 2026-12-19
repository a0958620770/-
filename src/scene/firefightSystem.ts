import * as THREE from 'three';
import { CraftsmanRig, createCraftsman } from './constructionCrew';
import { SiheyuanMaterials } from './materials';
import { mergeStaticMeshesByMaterial, optimizeCraftsmanRig } from './meshOptimizer';

export interface FirefightSystemHandle {
  group: THREE.Group;
  update: (
    elapsedSec: number,
    deltaSec: number,
    activeFactor: number,
    fireIntensity: number,
  ) => void;
  dispose: () => void;
}

interface WaterDrop {
  shooterIndex: number;
  phase: number;
  speed: number;
  spreadX: number;
  spreadZ: number;
  peakBoost: number;
}

interface SteamPuff {
  x: number;
  y: number;
  z: number;
  phase: number;
  speed: number;
  scale: number;
}

// Pre-allocated scratch helpers (zero GC in render loop)
const _dummy = new THREE.Object3D();

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function buildWaterBucket(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const bucket = new THREE.Group();
  const tubGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.13, 0.24, 10));
  const tub = new THREE.Mesh(tubGeo, mats.rawPineTimber);
  tub.position.y = 0.12;
  tub.castShadow = true;
  bucket.add(tub);

  const hoopGeo = trackGeo(new THREE.TorusGeometry(0.15, 0.014, 5, 12));
  hoopGeo.rotateX(Math.PI / 2);
  const hoop = new THREE.Mesh(hoopGeo, mats.darkTimber);
  hoop.position.y = 0.18;
  bucket.add(hoop);

  const waterGeo = trackGeo(new THREE.CircleGeometry(0.14, 10));
  waterGeo.rotateX(-Math.PI / 2);
  const water = new THREE.Mesh(waterGeo, mats.waterChannel);
  water.position.y = 0.215;
  bucket.add(water);

  const handleGeo = trackGeo(new THREE.TorusGeometry(0.145, 0.012, 5, 10, Math.PI));
  const handle = new THREE.Mesh(handleGeo, mats.ropeLashing);
  handle.position.y = 0.23;
  bucket.add(handle);

  mergeStaticMeshesByMaterial(bucket, { trackGeo });
  return bucket;
}

export function buildFirefightSystem(
  mats: SiheyuanMaterials,
  isSoftwareGl: boolean,
): FirefightSystemHandle {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const rand = seededRand(5507);

  // 1. Four Composite 3D Firefighters / Villagers (救火眾人)
  // Two splashing water from the courtyard lotus vats onto Zhengfang,
  // one spraying East Xiangfang rafters, one running water bucket relay.
  const sprinterSpecs = [
    {
      homeX: -2.8,
      homeZ: 12.2,
      workX: -3.15,
      workZ: -6.4,
      targetX: -2.2,
      targetY: 4.5,
      targetZ: -10.5,
      yaw: Math.PI + 0.18,
      cloth: mats.clothIndigo,
      hat: 'headband' as const,
      phase: 0.0,
    },
    {
      homeX: 3.2,
      homeZ: 12.0,
      workX: 3.15,
      workZ: -6.4,
      targetX: 2.2,
      targetY: 4.6,
      targetZ: -10.5,
      yaw: Math.PI - 0.18,
      cloth: mats.clothOchre,
      hat: 'straw' as const,
      phase: 1.4,
    },
    {
      homeX: 5.5,
      homeZ: 11.4,
      workX: 4.75,
      workZ: -1.35,
      targetX: 9.0,
      targetY: 4.1,
      targetZ: -1.3,
      yaw: Math.PI * 0.5,
      cloth: mats.clothSlate,
      hat: 'headband' as const,
      phase: 2.7,
    },
  ];

  const shooters: Array<{
    rig: CraftsmanRig;
    bucket: THREE.Group;
    spec: (typeof sprinterSpecs)[number];
  }> = sprinterSpecs.map((spec) => {
    const rig = createCraftsman(mats, trackGeo, spec.cloth, spec.hat);
    rig.root.visible = false;
    group.add(rig.root);

    const bucket = buildWaterBucket(mats, trackGeo);
    bucket.position.set(0, -0.22, 0.16);
    bucket.rotation.x = 0.5;
    rig.rightForearm.add(bucket);
    optimizeCraftsmanRig(rig, new Set<THREE.Object3D>([bucket]), trackGeo);

    return { rig, bucket, spec };
  });

  // Bucket relay runner shuttling between the two lotus vats and stairs
  const runnerRig = createCraftsman(mats, trackGeo, mats.clothIndigo, 'cap');
  runnerRig.root.visible = false;
  group.add(runnerRig.root);
  const runnerBucket = buildWaterBucket(mats, trackGeo);
  runnerBucket.position.set(0, -0.28, 0.12);
  runnerRig.rightForearm.add(runnerBucket);
  optimizeCraftsmanRig(runnerRig, new Set<THREE.Object3D>([runnerBucket]), trackGeo);

  // Extra reserve wooden buckets placed beside the vats during firefighting
  const reserveBuckets: THREE.Group[] = [];
  for (const [bx, bz] of [
    [-3.7, -5.8],
    [3.7, -5.8],
  ]) {
    const rb = buildWaterBucket(mats, trackGeo);
    rb.position.set(bx, 0.08, bz);
    rb.visible = false;
    group.add(rb);
    reserveBuckets.push(rb);
  }

  // 2. Parabolic Water Jet Droplets (single InstancedMesh draw call)
  const dropCount = isSoftwareGl ? 54 : 108;
  const drops: WaterDrop[] = [];
  for (let i = 0; i < dropCount; i++) {
    drops.push({
      shooterIndex: i % shooters.length,
      phase: rand(),
      speed: 1.25 + rand() * 0.45,
      spreadX: (rand() - 0.5) * 1.15,
      spreadZ: (rand() - 0.5) * 1.05,
      peakBoost: 1.1 + rand() * 1.35,
    });
  }

  const dropGeo = trackGeo(new THREE.SphereGeometry(0.085, 6, 6));
  dropGeo.scale(0.85, 1.35, 0.85);
  const dropMat = new THREE.MeshBasicMaterial({
    color: 0xcbeeff,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    userData: { dynamicMaterial: true },
  });
  const dropInst = new THREE.InstancedMesh(dropGeo, dropMat, dropCount);
  dropInst.frustumCulled = false;
  dropInst.visible = false;
  group.add(dropInst);

  // 3. White Extinguishing Steam Clouds where water hits the hot eaves (single InstancedMesh)
  const steamCount = isSoftwareGl ? 18 : 36;
  const steamPuffs: SteamPuff[] = [];
  for (let i = 0; i < steamCount; i++) {
    const target = sprinterSpecs[i % sprinterSpecs.length];
    steamPuffs.push({
      x: target.targetX + (rand() - 0.5) * 3.2,
      y: target.targetY - 0.3 + rand() * 0.6,
      z: target.targetZ + (rand() - 0.5) * 2.4,
      phase: rand(),
      speed: 0.32 + rand() * 0.22,
      scale: 0.5 + rand() * 0.55,
    });
  }

  const steamGeo = trackGeo(new THREE.IcosahedronGeometry(0.45, 1));
  const steamMat = new THREE.MeshLambertMaterial({
    color: 0xf1f6f9,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    userData: { dynamicMaterial: true },
  });
  const steamInst = new THREE.InstancedMesh(steamGeo, steamMat, steamCount);
  steamInst.frustumCulled = false;
  steamInst.visible = false;
  group.add(steamInst);

  let arrivalBlend = 0;

  const update = (
    elapsedSec: number,
    deltaSec: number,
    activeFactor: number,
    fireIntensity: number,
  ) => {
    const dt = Math.min(deltaSec, 0.08);
    const active = activeFactor > 0.02;

    if (active) {
      arrivalBlend = Math.min(1, arrivalBlend + dt * 0.65);
    } else {
      arrivalBlend = Math.max(0, arrivalBlend - dt * 0.9);
    }

    const visibleNow = arrivalBlend > 0.02;
    for (let i = 0; i < shooters.length; i++) {
      shooters[i].rig.root.visible = visibleNow;
    }
    runnerRig.root.visible = visibleNow;
    for (let i = 0; i < reserveBuckets.length; i++) {
      reserveBuckets[i].visible = visibleNow;
    }

    const spraying = active && arrivalBlend > 0.82;
    dropInst.visible = spraying;
    steamInst.visible = spraying && fireIntensity > 0.04;

    if (!visibleNow) {
      return;
    }

    // Animate 3 primary bucket-heaving firefighters
    for (let i = 0; i < shooters.length; i++) {
      const sh = shooters[i];
      const { rig, spec } = sh;
      const posX = THREE.MathUtils.lerp(spec.homeX, spec.workX, arrivalBlend);
      const posZ = THREE.MathUtils.lerp(spec.homeZ, spec.workZ, arrivalBlend);
      rig.root.position.set(posX, 0.08, posZ);

      if (!spraying) {
        // Sprinting into inner courtyard
        const dx = spec.workX - spec.homeX;
        const dz = spec.workZ - spec.homeZ;
        rig.root.rotation.y = active ? Math.atan2(dx, dz) : Math.atan2(-dx, -dz);
        const stride = Math.sin(elapsedSec * 9.5 + spec.phase) * 0.62;
        rig.leftLeg.rotation.x = stride;
        rig.rightLeg.rotation.x = -stride;
        rig.hips.position.y = 0.84 + Math.abs(Math.sin(elapsedSec * 9.5 + spec.phase)) * 0.045;
        rig.torso.rotation.x = 0.22;
        rig.rightArm.rotation.x = -0.55;
        rig.leftArm.rotation.x = -0.35 + stride * 0.4;
      } else {
        // Aiming toward burning roof and heaving water rhythmically
        rig.root.rotation.y = spec.yaw;
        const heave = Math.sin(elapsedSec * 5.2 + spec.phase);
        rig.leftLeg.rotation.x = -0.22;
        rig.rightLeg.rotation.x = 0.22;
        rig.hips.position.y = 0.82 + Math.max(0, heave) * 0.03;
        rig.torso.rotation.x = 0.16 - heave * 0.24;
        rig.rightArm.rotation.x = -1.25 + heave * 0.55;
        rig.rightForearm.rotation.x = -0.45 + heave * 0.35;
        rig.leftArm.rotation.x = -1.05 + heave * 0.48;
      }
    }

    // Animate 4th villager running a quick water-bucket relay between lotus vats & stairs
    const shuttleT = (Math.sin(elapsedSec * 1.45) + 1) * 0.5;
    const shuttleX = THREE.MathUtils.lerp(-2.1, 2.1, shuttleT);
    const shuttleZ = -5.1;
    const rX = THREE.MathUtils.lerp(0.6, shuttleX, arrivalBlend);
    const rZ = THREE.MathUtils.lerp(11.8, shuttleZ, arrivalBlend);
    runnerRig.root.position.set(rX, 0.08, rZ);
    if (!spraying) {
      runnerRig.root.rotation.y = active ? Math.PI : 0;
    } else {
      runnerRig.root.rotation.y = Math.cos(elapsedSec * 1.45) >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    }
    const rStep = Math.sin(elapsedSec * 8.2) * 0.54;
    runnerRig.leftLeg.rotation.x = rStep;
    runnerRig.rightLeg.rotation.x = -rStep;
    runnerRig.hips.position.y = 0.84 + Math.abs(Math.sin(elapsedSec * 8.2)) * 0.035;
    runnerRig.torso.rotation.x = 0.14;
    runnerRig.rightArm.rotation.x = -0.42;
    runnerRig.leftArm.rotation.x = 0.28 * Math.sin(elapsedSec * 8.2);

    // Animate parabolic water jets from each firefighter's bucket up to the eaves
    if (spraying) {
      dropMat.opacity = 0.82 * activeFactor;
      for (let i = 0; i < dropCount; i++) {
        const d = drops[i];
        const sh = shooters[d.shooterIndex].spec;
        const u = (elapsedSec * d.speed + d.phase) % 1;

        const startX = sh.workX;
        const startY = 1.42;
        const startZ = sh.workZ;
        const endX = sh.targetX + d.spreadX;
        const endY = sh.targetY;
        const endZ = sh.targetZ + d.spreadZ;

        const px = THREE.MathUtils.lerp(startX, endX, u);
        const pz = THREE.MathUtils.lerp(startZ, endZ, u);
        const arc = 4 * u * (1 - u) * d.peakBoost;
        const py = THREE.MathUtils.lerp(startY, endY, u) + arc;

        const scale = (0.7 + Math.sin(u * Math.PI) * 0.65) * activeFactor;
        _dummy.position.set(px, py, pz);
        _dummy.rotation.set(u * 3.0, d.phase * 6.0, 0);
        _dummy.scale.setScalar(Math.max(0.05, scale));
        _dummy.updateMatrix();
        dropInst.setMatrixAt(i, _dummy.matrix);
      }
      dropInst.instanceMatrix.needsUpdate = true;

      // Animate white steam clouds rising where water meets fire
      if (steamInst.visible) {
        steamMat.opacity = 0.54 * activeFactor * Math.min(1, fireIntensity * 1.4);
        for (let i = 0; i < steamCount; i++) {
          const s = steamPuffs[i];
          const life = (elapsedSec * s.speed + s.phase) % 1;
          const envelope =
            life < 0.2 ? life / 0.2 : life > 0.7 ? Math.max(0.02, (1 - life) / 0.3) : 1.0;
          const puffScale = s.scale * (0.6 + life * 1.7) * envelope * activeFactor;

          _dummy.position.set(
            s.x + Math.sin(elapsedSec * 1.5 + i) * 0.35,
            s.y + life * 4.2,
            s.z + Math.cos(elapsedSec * 1.3 + i) * 0.3,
          );
          _dummy.rotation.set(elapsedSec * 0.4 + i, elapsedSec * 0.3, 0);
          _dummy.scale.setScalar(Math.max(0.02, puffScale));
          _dummy.updateMatrix();
          steamInst.setMatrixAt(i, _dummy.matrix);
        }
        steamInst.instanceMatrix.needsUpdate = true;
      }
    }
  };

  return {
    group,
    update,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      dropMat.dispose();
      steamMat.dispose();
    },
  };
}
