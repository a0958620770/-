import * as THREE from 'three';
import { buildSiteWorkLantern, CraftsmanRig, createCraftsman } from './constructionCrew';
import { SiheyuanMaterials } from './materials';
import { mergeStaticMeshesByMaterial, optimizeCraftsmanRig } from './meshOptimizer';

export interface HerbMountainSystemHandle {
  group: THREE.Group;
  postOptimizeMerge: () => void;
  update: (
    elapsedSec: number,
    deltaSec: number,
    timeCurrent: number,
    badWeather?: boolean,
    isOnFire?: boolean,
  ) => void;
  dispose: () => void;
}

interface Waypoint {
  x: number;
  y: number;
  z: number;
}

const _vPos = new THREE.Vector3();
const _vTan = new THREE.Vector3();

function buildPathSampler(waypoints: Waypoint[]) {
  const segLengths: number[] = [];
  let totalLength = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    segLengths.push(len);
    totalLength += len;
  }

  return (u: number, outPos: THREE.Vector3, outTan: THREE.Vector3) => {
    const clamped = THREE.MathUtils.clamp(u, 0, 1);
    let targetDist = clamped * totalLength;

    for (let i = 0; i < segLengths.length; i++) {
      const len = segLengths[i];
      if (targetDist <= len || i === segLengths.length - 1) {
        const frac = len > 1e-5 ? THREE.MathUtils.clamp(targetDist / len, 0, 1) : 0;
        const a = waypoints[i];
        const b = waypoints[i + 1];
        outPos.set(
          THREE.MathUtils.lerp(a.x, b.x, frac),
          THREE.MathUtils.lerp(a.y, b.y, frac),
          THREE.MathUtils.lerp(a.z, b.z, frac),
        );
        const inv = len > 1e-5 ? 1 / len : 1;
        outTan.set((b.x - a.x) * inv, 0, (b.z - a.z) * inv);
        return;
      }
      targetDist -= len;
    }
  };
}

/**
 * Woven Bamboo Herb Back-Basket (竹編採藥背簍) filled with medicinal herbs
 */
function buildHerbBasket(
  mats: SiheyuanMaterials,
  herbMat: THREE.Material,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const basket = new THREE.Group();
  const bodyGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.13, 0.38, 10));
  const body = new THREE.Mesh(bodyGeo, mats.bambooPole);
  body.castShadow = true;
  basket.add(body);

  const rimGeo = trackGeo(new THREE.TorusGeometry(0.18, 0.022, 6, 12));
  rimGeo.rotateX(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, mats.ropeLashing);
  rim.position.y = 0.19;
  basket.add(rim);

  // Freshly picked herb leaves & golden blossoms overflowing from basket
  const leafGeo = trackGeo(new THREE.ConeGeometry(0.055, 0.16, 5));
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    const leaf = new THREE.Mesh(leafGeo, i % 2 === 0 ? herbMat : mats.lilyPad);
    leaf.position.set(Math.cos(ang) * 0.075, 0.24, Math.sin(ang) * 0.075);
    leaf.rotation.z = -Math.cos(ang) * 0.35;
    leaf.rotation.x = Math.sin(ang) * 0.35;
    basket.add(leaf);
  }
  return basket;
}

/**
 * Traditional Curved Herb Digging Hoe (小藥鋤)
 */
function buildHerbHoe(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const hoe = new THREE.Group();
  const handleGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.02, 0.68, 6));
  handleGeo.rotateX(Math.PI / 2);
  const handle = new THREE.Mesh(handleGeo, mats.rawPineTimber);
  handle.position.z = 0.26;
  hoe.add(handle);

  const bladeGeo = trackGeo(new THREE.BoxGeometry(0.055, 0.16, 0.03));
  const blade = new THREE.Mesh(bladeGeo, mats.steelBlade);
  blade.position.set(0, -0.05, 0.58);
  blade.rotation.x = 0.35;
  hoe.add(blade);
  return hoe;
}

export function buildHerbMountainSystem(
  mats: SiheyuanMaterials,
  _isSoftwareGl: boolean,
): HerbMountainSystemHandle {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const customMaterials: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    customMaterials.push(m);
    return m;
  };

  const mountainRockMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c635e, roughness: 0.9, metalness: 0.04 }),
  );
  const mountainMossMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4c6e44, roughness: 0.88, metalness: 0.0 }),
  );
  const herbPurpleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x9b5de5, roughness: 0.65, metalness: 0.0 }),
  );
  const pineNeedlesMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x2d5436, roughness: 0.84, metalness: 0.0 }),
  );

  // =========================================================================
  // 1. EMERALD HERB MOUNTAIN MASSIF (翠微藥山) AT NE (21.5, 0, -26.5)
  // =========================================================================
  const mountain = new THREE.Group();
  mountain.position.set(21.5, 0, -26.5);
  group.add(mountain);

  // Layered terraced rocky mountain peaks
  const peaks: Array<{
    x: number;
    z: number;
    rTop: number;
    rBot: number;
    h: number;
    mat: THREE.Material;
  }> = [
    { x: 0, z: -1.5, rTop: 2.2, rBot: 7.4, h: 7.8, mat: mountainMossMat },
    { x: 4.5, z: -3.2, rTop: 1.6, rBot: 6.2, h: 10.6, mat: mountainRockMat },
    { x: -4.2, z: -0.2, rTop: 2.4, rBot: 5.5, h: 5.2, mat: mountainMossMat },
    { x: 2.4, z: 2.8, rTop: 2.6, rBot: 5.2, h: 3.1, mat: mountainMossMat },
    { x: -1.8, z: 4.2, rTop: 2.2, rBot: 4.2, h: 1.8, mat: mountainMossMat },
  ];

  peaks.forEach((pk, idx) => {
    const geo = trackGeo(new THREE.CylinderGeometry(pk.rTop, pk.rBot, pk.h, 8));
    const mesh = new THREE.Mesh(geo, pk.mat);
    mesh.position.set(pk.x, pk.h * 0.5 - 0.1, pk.z);
    mesh.rotation.y = idx * 0.48;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mountain.add(mesh);
  });

  // Boulders & Rock Outcrops
  const boulderGeo = trackGeo(new THREE.DodecahedronGeometry(0.85, 0));
  const boulders: Array<[number, number, number, number]> = [
    [-4.8, 1.4, 3.6, 1.1],
    [4.4, 2.2, 2.4, 1.3],
    [0.8, 3.6, 1.8, 0.95],
    [-2.5, 5.2, -1.2, 1.05],
    [2.8, 7.6, -2.2, 1.2],
  ];
  boulders.forEach(([bx, by, bz, s], i) => {
    const b = new THREE.Mesh(boulderGeo, mountainRockMat);
    b.position.set(bx, by, bz);
    b.scale.set(s * 1.2, s * 0.78, s);
    b.rotation.set(i * 0.5, i * 1.1, i * 0.3);
    b.castShadow = true;
    mountain.add(b);
  });

  // Alpine Pine Trees (山松) perched on mountain ledges
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.22, 2.2, 7));
  const pineTierGeo = trackGeo(new THREE.ConeGeometry(1.15, 1.35, 7));
  const pines: Array<[number, number, number, number]> = [
    [-4.8, 4.9, -0.4, 1.05],
    [4.6, 9.8, -3.0, 1.2],
    [0.2, 7.5, -1.6, 1.15],
    [4.2, 2.9, 3.0, 0.95],
    [-3.5, 1.6, 4.4, 0.9],
  ];
  pines.forEach(([px, py, pz, s]) => {
    const tree = new THREE.Group();
    tree.position.set(px, py, pz);
    tree.scale.setScalar(s);
    const trunk = new THREE.Mesh(trunkGeo, mats.treeBark);
    trunk.position.y = 1.0;
    trunk.castShadow = true;
    tree.add(trunk);
    for (let t = 0; t < 3; t++) {
      const tier = new THREE.Mesh(pineTierGeo, pineNeedlesMat);
      tier.position.y = 1.85 + t * 0.72;
      tier.scale.setScalar(1 - t * 0.22);
      tier.castShadow = true;
      tree.add(tier);
    }
    mountain.add(tree);
  });

  // Winding Stone-Step Trail (青石採藥山階) leading up the mountain slope
  const stepPositions: Array<[number, number, number, number]> = [
    [17.6, 0.05, -18.5, 0.3],
    [18.2, 0.28, -20.0, 0.2],
    [18.8, 0.68, -21.4, 0.25],
    [19.5, 1.25, -22.6, 0.1],
    [20.4, 1.95, -23.6, -0.25],
    [21.4, 2.68, -24.2, -0.4],
    [22.3, 3.22, -24.0, -0.6],
  ];
  const stepGeo = trackGeo(new THREE.BoxGeometry(1.25, 0.16, 0.92));
  stepPositions.forEach(([sx, sy, sz, rotY]) => {
    const st = new THREE.Mesh(stepGeo, mats.flagstone);
    st.position.set(sx, sy, sz);
    st.rotation.y = rotY;
    st.receiveShadow = true;
    st.castShadow = true;
    group.add(st);
  });

  // East Outer Mountain Trail linking Guangliang Gate alley to the mountain trailhead
  const eastTrailGeo = trackGeo(new THREE.BoxGeometry(1.85, 0.03, 36.8));
  const eastTrail = new THREE.Mesh(eastTrailGeo, mats.flagstone);
  eastTrail.position.set(16.2, 0.015, -0.5);
  eastTrail.receiveShadow = true;
  group.add(eastTrail);

  const gateLinkGeo = trackGeo(new THREE.BoxGeometry(7.2, 0.03, 1.85));
  const gateLink = new THREE.Mesh(gateLinkGeo, mats.flagstone);
  gateLink.position.set(13.0, 0.015, 18.4);
  gateLink.receiveShadow = true;
  group.add(gateLink);

  // Mountain Trailhead Lantern (山腳引路燈)
  const trailLanternPostGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.075, 2.4, 7));
  const trailLanternPost = new THREE.Mesh(trailLanternPostGeo, mats.rawPineTimber);
  trailLanternPost.position.set(16.9, 1.2, -18.0);
  trailLanternPost.castShadow = true;
  group.add(trailLanternPost);

  const trailLantern = buildSiteWorkLantern(mats, trackGeo);
  trailLantern.position.set(16.9, 2.15, -18.0);
  group.add(trailLantern);

  // Wild Medicinal Herb Clusters (靈芝 / 紫花 / 金草藥叢) along upper slopes
  const herbPatchCoords: Array<[number, number, number]> = [
    [19.2, 1.85, -23.8],
    [20.6, 2.45, -22.2],
    [22.6, 3.25, -24.6],
    [21.2, 3.15, -25.6],
    [18.4, 1.35, -22.9],
    [23.2, 3.05, -22.6],
  ];
  const stemGeo = trackGeo(new THREE.ConeGeometry(0.14, 0.28, 6));
  const blossomGeo = trackGeo(new THREE.SphereGeometry(0.065, 6, 5));
  herbPatchCoords.forEach(([hx, hy, hz], i) => {
    const cluster = new THREE.Group();
    cluster.position.set(hx, hy, hz);
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2;
      const stem = new THREE.Mesh(stemGeo, mats.lilyPad);
      stem.position.set(Math.cos(ang) * 0.14, 0.1, Math.sin(ang) * 0.14);
      cluster.add(stem);

      const bloom = new THREE.Mesh(blossomGeo, i % 2 === 0 ? herbPurpleMat : mats.koiGold);
      bloom.position.set(Math.cos(ang) * 0.14, 0.24, Math.sin(ang) * 0.14);
      cluster.add(bloom);
    }
    group.add(cluster);
  });

  // =========================================================================
  // 2. TWO HERB GATHERERS (採藥人) COMMUTING HOME AT NIGHT
  // =========================================================================
  const gatherer1: CraftsmanRig = createCraftsman(mats, trackGeo, mats.clothIndigo, 'straw');
  const basket1 = buildHerbBasket(mats, herbPurpleMat, trackGeo);
  basket1.position.set(0, 0.24, -0.24);
  basket1.rotation.x = 0.08;
  gatherer1.torso.add(basket1);
  const hoe1 = buildHerbHoe(mats, trackGeo);
  hoe1.position.set(0, -0.22, 0.04);
  hoe1.rotation.x = 0.2;
  gatherer1.rightForearm.add(hoe1);
  group.add(gatherer1.root);

  const gatherer2: CraftsmanRig = createCraftsman(mats, trackGeo, mats.clothOchre, 'straw');
  const basket2 = buildHerbBasket(mats, mats.koiGold, trackGeo);
  basket2.position.set(0, 0.24, -0.24);
  basket2.rotation.x = 0.08;
  gatherer2.torso.add(basket2);
  const hoe2 = buildHerbHoe(mats, trackGeo);
  hoe2.position.set(0, -0.22, 0.04);
  hoe2.rotation.x = 0.2;
  gatherer2.rightForearm.add(hoe2);
  optimizeCraftsmanRig(gatherer1, undefined, trackGeo);
  optimizeCraftsmanRig(gatherer2, undefined, trackGeo);
  group.add(gatherer2.root);

  mergeStaticMeshesByMaterial(group, {
    skip: new Set<THREE.Object3D>([gatherer1.root, gatherer2.root]),
    freezeMatrices: true,
    trackGeo,
  });

  // Commute path: Siheyuan Outer Courtyard (u=0) -> Guangliang Gate -> East Trail -> Mountain Slope (u=1)
  const makeSampler = (homeX: number, homeZ: number, workX: number, workY: number, workZ: number) =>
    buildPathSampler([
      { x: homeX, y: 0.08, z: homeZ },
      { x: 9.6, y: 0.08, z: 14.5 },
      { x: 9.6, y: 0.02, z: 18.4 },
      { x: 16.2, y: 0.02, z: 18.4 },
      { x: 16.2, y: 0.02, z: -16.8 },
      { x: 17.6, y: 0.14, z: -18.5 },
      { x: 19.3, y: 1.25, z: -22.3 },
      { x: workX, y: workY, z: workZ },
    ]);

  const sampler1 = makeSampler(6.2, 12.2, 20.6, 2.15, -23.4);
  const sampler2 = makeSampler(4.6, 13.4, 22.3, 3.25, -24.1);

  let u1 = 1.0;
  let u2 = 1.0;

  const animateGatherer = (
    rig: CraftsmanRig,
    sampler: (u: number, p: THREE.Vector3, t: THREE.Vector3) => void,
    u: number,
    goal: number,
    elapsedSec: number,
    phase: number,
    stayOutsideIfFire: boolean,
  ) => {
    const clampedU = stayOutsideIfFire ? Math.max(u, 0.18) : u;
    sampler(clampedU, _vPos, _vTan);
    rig.root.position.copy(_vPos);

    const isMoving = Math.abs(goal - u) > 0.01 && !(stayOutsideIfFire && u <= 0.19);
    if (isMoving) {
      const sign = goal > u ? 1 : -1;
      rig.root.rotation.y = Math.atan2(_vTan.x * sign, _vTan.z * sign);
      const step = Math.sin(elapsedSec * 5.2 + phase) * 0.46;
      rig.leftLeg.rotation.x = step;
      rig.rightLeg.rotation.x = -step;
      rig.torso.rotation.x = 0.08;
      rig.leftArm.rotation.x = -step * 0.5;
      rig.rightArm.rotation.x = step * 0.45 - 0.15;
    } else if (u > 0.95) {
      // On mountain slope: crouch and dig medicinal herbs
      rig.root.rotation.y = phase < 1 ? 0.6 : -0.8;
      const digCycle = Math.sin(elapsedSec * 2.8 + phase);
      rig.leftLeg.rotation.x = 0.25;
      rig.rightLeg.rotation.x = -0.25;
      rig.torso.rotation.x = 0.55 + Math.max(0, digCycle) * 0.16;
      rig.rightArm.rotation.x = -0.95 - digCycle * 0.45;
      rig.rightForearm.rotation.x = -0.35;
      rig.leftArm.rotation.x = -0.65;
    } else {
      // Returned home inside Siheyuan courtyard for the night
      rig.root.rotation.y = Math.PI;
      rig.leftLeg.rotation.x = 0;
      rig.rightLeg.rotation.x = 0;
      rig.torso.rotation.x = 0.03;
      rig.leftArm.rotation.x = -0.15;
      rig.rightArm.rotation.x = -0.2;
    }
  };

  const update = (
    elapsedSec: number,
    deltaSec: number,
    timeCurrent: number,
    badWeather = false,
    isOnFire = false,
  ) => {
    const dt = Math.min(deltaSec, 0.1);
    const isNightOrDusk = timeCurrent >= 0.45;
    const shouldGather = !isNightOrDusk && !badWeather && !isOnFire;
    const goal = shouldGather ? 1 : isOnFire ? 0.2 : 0;

    const speed1 = 0.068;
    const speed2 = 0.062;
    if (u1 < goal) u1 = Math.min(goal, u1 + dt * speed1);
    else if (u1 > goal) u1 = Math.max(goal, u1 - dt * speed1);

    if (u2 < goal) u2 = Math.min(goal, u2 + dt * speed2);
    else if (u2 > goal) u2 = Math.max(goal, u2 - dt * speed2);

    animateGatherer(gatherer1, sampler1, u1, goal, elapsedSec, 0.0, isOnFire);
    animateGatherer(gatherer2, sampler2, u2, goal, elapsedSec, 1.4, isOnFire);
  };

  return {
    group,
    postOptimizeMerge: () => {
      mergeStaticMeshesByMaterial(group, {
        skip: new Set<THREE.Object3D>([gatherer1.root, gatherer2.root]),
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
    },
    update,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      customMaterials.forEach((m) => m.dispose());
    },
  };
}
