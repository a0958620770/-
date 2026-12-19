import * as THREE from 'three';
import { buildSiteWorkLantern, CraftsmanRig, createCraftsman } from './constructionCrew';
import { SiheyuanMaterials } from './materials';
import { mergeStaticMeshesByMaterial, optimizeCraftsmanRig } from './meshOptimizer';

export interface MineSystemHandle {
  group: THREE.Group;
  postOptimizeMerge: () => void;
  update: (
    elapsedSec: number,
    deltaSec: number,
    timeCurrent: number,
    isRaining?: boolean,
    isOnFire?: boolean,
  ) => void;
  dispose: () => void;
}

interface Waypoint {
  x: number;
  y: number;
  z: number;
}

// Pre-allocated scratch helpers (zero GC in render loop)
const _vA = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _dummy = new THREE.Object3D();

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
 * Composite 3D Miner's Pickaxe (十字鎬)
 */
function buildPickaxe(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const pick = new THREE.Group();
  const handleGeo = trackGeo(new THREE.CylinderGeometry(0.02, 0.024, 0.72, 6));
  handleGeo.rotateX(Math.PI / 2);
  const handle = new THREE.Mesh(handleGeo, mats.rawPineTimber);
  handle.position.z = 0.28;
  pick.add(handle);

  const headGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.05, 0.055));
  const head = new THREE.Mesh(headGeo, mats.steelBlade);
  head.position.z = 0.6;
  pick.add(head);

  const tipGeo = trackGeo(new THREE.ConeGeometry(0.032, 0.14, 4));
  for (const sx of [-1, 1]) {
    const tip = new THREE.Mesh(tipGeo, mats.steelBlade);
    tip.position.set(sx * 0.28, 0, 0.6);
    tip.rotation.z = -sx * (Math.PI / 2);
    pick.add(tip);
  }
  return pick;
}

/**
 * Composite 3D Ore Minecart (採礦木鐵礦車)
 */
function buildMinecart(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const cart = new THREE.Group();

  // Chassis rails
  const frameGeo = trackGeo(new THREE.BoxGeometry(0.76, 0.08, 1.15));
  const frame = new THREE.Mesh(frameGeo, mats.darkTimber);
  frame.position.y = 0.22;
  frame.castShadow = true;
  cart.add(frame);

  // 4 flanged iron wheels
  const wheelGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.06, 10));
  wheelGeo.rotateZ(Math.PI / 2);
  for (const wx of [-0.36, 0.36]) {
    for (const wz of [-0.38, 0.38]) {
      const wheel = new THREE.Mesh(wheelGeo, mats.steelBlade);
      wheel.position.set(wx, 0.14, wz);
      cart.add(wheel);
    }
  }

  // Slanted wooden ore hopper walls
  const tubGeo = trackGeo(new THREE.BoxGeometry(0.84, 0.48, 1.12));
  const tub = new THREE.Mesh(tubGeo, mats.rawPineTimber);
  tub.position.y = 0.5;
  tub.castShadow = true;
  cart.add(tub);

  // Iron reinforcing bands
  const bandGeo = trackGeo(new THREE.BoxGeometry(0.87, 0.05, 1.15));
  for (const by of [0.34, 0.68]) {
    const band = new THREE.Mesh(bandGeo, mats.steelBlade);
    band.position.y = by;
    cart.add(band);
  }

  // Heaped ore chunks inside minecart
  const oreChunkGeo = trackGeo(new THREE.DodecahedronGeometry(0.14, 0));
  for (let i = 0; i < 8; i++) {
    const isGold = i % 3 === 0;
    const chunk = new THREE.Mesh(oreChunkGeo, isGold ? mats.deityGold : mats.roofRidge);
    chunk.position.set(
      ((i % 3) - 1) * 0.2,
      0.75 + (i % 2) * 0.08,
      (Math.floor(i / 3) - 1) * 0.28,
    );
    chunk.rotation.set(i * 0.7, i * 1.1, i * 0.4);
    cart.add(chunk);
  }

  return cart;
}

export function buildMineSystem(
  mats: SiheyuanMaterials,
  isSoftwareGl: boolean,
): MineSystemHandle {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  // =========================================================================
  // 1. WEST-SOUTH QUARRY & TIMBER MINE PORTAL (門外西南山石礦場, X=-18.8, Z=27.6)
  // =========================================================================
  const quarryGroup = new THREE.Group();
  quarryGroup.position.set(-18.8, 0, 27.6);
  group.add(quarryGroup);

  // Crushed gravel quarry apron
  const apronGeo = trackGeo(new THREE.CylinderGeometry(5.6, 6.2, 0.05, 14));
  const apron = new THREE.Mesh(apronGeo, mats.hutongGround);
  apron.position.set(1.8, 0.025, -0.4);
  apron.receiveShadow = true;
  quarryGroup.add(apron);

  // Earth access trail connecting Quarry (-12.8, 26.8) to Country Lane (-10.8, 22.3)
  const spurGeo = trackGeo(new THREE.BoxGeometry(2.1, 0.035, 5.2));
  const spur = new THREE.Mesh(spurGeo, mats.flagstone);
  spur.position.set(-11.8, 0.016, 24.7);
  spur.rotation.y = 0.38;
  spur.receiveShadow = true;
  group.add(spur);

  // Sculpted Layered Cliff Boulders (山崖礦石體)
  const rockDefs: Array<[number, number, number, number, number, number, boolean]> = [
    [-1.8, 1.65, -0.2, 2.3, 2.1, 2.4, false],
    [-2.4, 2.9, -0.8, 1.85, 1.6, 1.9, true],
    [-1.6, 1.4, 2.2, 1.9, 1.6, 1.7, false],
    [-1.2, 1.35, -2.5, 1.75, 1.5, 1.8, true],
    [-0.2, 2.75, -0.1, 1.55, 1.25, 2.0, false],
    [0.5, 0.65, 2.7, 1.25, 0.85, 1.15, true],
    [0.9, 0.55, -2.2, 1.1, 0.75, 1.0, false],
  ];
  const baseRockGeo = trackGeo(new THREE.DodecahedronGeometry(1, 0));
  for (let i = 0; i < rockDefs.length; i++) {
    const [rx, ry, rz, sx, sy, sz, isLighter] = rockDefs[i];
    const boulder = new THREE.Mesh(baseRockGeo, isLighter ? mats.stonePlinth : mats.roofRidge);
    boulder.position.set(rx, ry, rz);
    boulder.scale.set(sx, sy, sz);
    boulder.rotation.set(i * 0.45, i * 0.85, i * 0.25);
    boulder.castShadow = true;
    boulder.receiveShadow = true;
    quarryGroup.add(boulder);
  }

  // Embedded Sparkling Ore Veins (金礦脈 / 銅綠結晶) protruding on rock face
  const veinGeo = trackGeo(new THREE.OctahedronGeometry(0.24, 0));
  const veinCoords: Array<[number, number, number, boolean]> = [
    [0.18, 1.25, 0.75, true],
    [0.24, 1.05, 0.45, false],
    [-0.1, 1.4, -1.75, true],
    [0.35, 0.9, 2.35, true],
    [-0.35, 1.15, 2.65, false],
    [0.45, 0.6, -1.65, true],
  ];
  for (let i = 0; i < veinCoords.length; i++) {
    const [vx, vy, vz, gold] = veinCoords[i];
    const crystal = new THREE.Mesh(veinGeo, gold ? mats.deityGold : mats.bronzeHardware);
    crystal.position.set(vx, vy, vz);
    crystal.scale.set(1.1, 1.45, 0.9);
    crystal.rotation.set(0.4 + i, 0.7 * i, 0.2);
    quarryGroup.add(crystal);
  }

  // Timber-Shored Mine Tunnel Portal (坑木礦洞口) facing +X
  const tunnelPortal = new THREE.Group();
  tunnelPortal.position.set(0.35, 0, -0.15);
  quarryGroup.add(tunnelPortal);

  const voidGeo = trackGeo(new THREE.BoxGeometry(1.5, 1.95, 1.45));
  const tunnelVoid = new THREE.Mesh(voidGeo, mats.oxHoof);
  tunnelVoid.position.set(-0.55, 0.98, 0);
  tunnelPortal.add(tunnelVoid);

  const postGeo = trackGeo(new THREE.BoxGeometry(0.16, 2.15, 0.16));
  const capGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.18, 1.95));
  for (const fx of [0.15, 0.65]) {
    for (const fz of [-0.78, 0.78]) {
      const post = new THREE.Mesh(postGeo, mats.rawPineTimber);
      post.position.set(fx, 1.075, fz);
      post.castShadow = true;
      tunnelPortal.add(post);
    }
    const cap = new THREE.Mesh(capGeo, mats.darkTimber);
    cap.position.set(fx, 2.16, 0);
    cap.castShadow = true;
    tunnelPortal.add(cap);
  }

  // Hanging Mine Portal Work Lantern
  const mineLantern = buildSiteWorkLantern(mats, trackGeo);
  mineLantern.position.set(0.75, 1.98, 0.55);
  tunnelPortal.add(mineLantern);

  // Wooden/Iron Ore Track Rails (礦車軌道) leading out eastward from tunnel
  const railGeo = trackGeo(new THREE.BoxGeometry(4.8, 0.045, 0.055));
  for (const rz of [-0.36, 0.36]) {
    const rail = new THREE.Mesh(railGeo, mats.steelBlade);
    rail.position.set(2.4, 0.06, -0.15 + rz);
    quarryGroup.add(rail);
  }
  const sleeperGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.04, 1.05));
  for (let s = 0; s < 9; s++) {
    const sl = new THREE.Mesh(sleeperGeo, mats.darkTimber);
    sl.position.set(0.35 + s * 0.52, 0.03, -0.15);
    quarryGroup.add(sl);
  }

  // Minecart on rails
  const minecart = buildMinecart(mats, trackGeo);
  minecart.rotation.y = Math.PI / 2;
  minecart.position.set(2.8, 0.08, -0.15);
  quarryGroup.add(minecart);

  // Sorted Ore Pile beside track
  const heapGeo = trackGeo(new THREE.ConeGeometry(0.85, 0.62, 8));
  const heap = new THREE.Mesh(heapGeo, mats.roofRidge);
  heap.position.set(4.1, 0.31, 1.45);
  heap.castShadow = true;
  quarryGroup.add(heap);
  for (let i = 0; i < 4; i++) {
    const nugget = new THREE.Mesh(veinGeo, mats.deityGold);
    nugget.position.set(3.8 + (i % 2) * 0.45, 0.25 + (i > 1 ? 0.18 : 0), 1.2 + i * 0.15);
    nugget.scale.setScalar(0.65);
    quarryGroup.add(nugget);
  }

  // Subtle flying rock sparks when pickaxes strike (single InstancedMesh)
  const chipCount = isSoftwareGl ? 10 : 18;
  const chipGeo = trackGeo(new THREE.OctahedronGeometry(0.055, 0));
  const chipInst = new THREE.InstancedMesh(chipGeo, mats.deityGold, chipCount);
  chipInst.frustumCulled = false;
  quarryGroup.add(chipInst);

  // =========================================================================
  // 2. THREE COMPOSITE 3D MINERS (3 名礦工：白天挖礦，夜晚／雨天沿路走回三合院)
  // =========================================================================
  const miner1 = createCraftsman(mats, trackGeo, mats.clothIndigo, 'headband');
  group.add(miner1.root);
  const pick1 = buildPickaxe(mats, trackGeo);
  pick1.position.set(0, -0.26, 0.06);
  miner1.rightForearm.add(pick1);

  const miner2 = createCraftsman(mats, trackGeo, mats.clothOchre, 'straw');
  group.add(miner2.root);
  const pick2 = buildPickaxe(mats, trackGeo);
  pick2.position.set(0, -0.26, 0.06);
  miner2.rightForearm.add(pick2);

  const miner3 = createCraftsman(mats, trackGeo, mats.clothSlate, 'cap');
  group.add(miner3.root);
  const minerLantern = buildSiteWorkLantern(mats, trackGeo);
  minerLantern.position.set(0, -0.26, 0.08);
  miner3.leftForearm.add(minerLantern);

  optimizeCraftsmanRig(miner1, undefined, trackGeo);
  optimizeCraftsmanRig(miner2, undefined, trackGeo);
  optimizeCraftsmanRig(miner3, undefined, trackGeo);
  mergeStaticMeshesByMaterial(minecart, { trackGeo });
  mergeStaticMeshesByMaterial(group, {
    skip: new Set<THREE.Object3D>([
      minecart,
      chipInst,
      miner1.root,
      miner2.root,
      miner3.root,
    ]),
    freezeMatrices: true,
    trackGeo,
  });

  // Commute waypoints:
  // u = 0 -> Resting inside Siheyuan Daozuo/Outer Courtyard (-1.5..0.5, Z=13.0)
  // u = 1 -> Quarry work stations (-17.5..-14.8, Z=26.6..29.4)
  const makeMinerPath = (homeX: number, homeZ: number, workX: number, workZ: number) =>
    buildPathSampler([
      { x: homeX, y: 0.08, z: homeZ },
      { x: 9.6, y: 0.08, z: 13.8 }, // Inside Guangliang Gate
      { x: 9.6, y: 0.04, z: 18.2 }, // Outside Guangliang Gate
      { x: 8.6, y: 0.02, z: 22.1 }, // Country lane
      { x: -11.4, y: 0.02, z: 22.3 }, // Westward along country lane north of moat
      { x: -14.9, y: 0.02, z: 23.0 }, // Dry west flank outside horizontal moat stone bank
      { x: -15.1, y: 0.02, z: 26.4 }, // Quarry access trail outside moat
      { x: workX, y: 0.03, z: workZ }, // Quarry station
    ]);

  const sampleM1 = makeMinerPath(-2.2, 13.0, -17.6, 26.1);
  const sampleM2 = makeMinerPath(-0.9, 13.0, -17.3, 29.4);
  const sampleM3 = makeMinerPath(0.4, 13.0, -14.8, 26.8);

  const miners: Array<{
    rig: CraftsmanRig;
    sampler: ReturnType<typeof makeMinerPath>;
    workYaw: number;
    homeYaw: number;
    phase: number;
    mode: 'pick' | 'cart';
  }> = [
    { rig: miner1, sampler: sampleM1, workYaw: -Math.PI * 0.38, homeYaw: Math.PI, phase: 0, mode: 'pick' },
    { rig: miner2, sampler: sampleM2, workYaw: -Math.PI * 0.56, homeYaw: Math.PI, phase: 1.5, mode: 'pick' },
    { rig: miner3, sampler: sampleM3, workYaw: -Math.PI * 0.34, homeYaw: Math.PI, phase: 0.8, mode: 'cart' },
  ];

  let mineJourney = 0.88; // Start near quarry in daytime

  const update = (
    elapsedSec: number,
    deltaSec: number,
    timeCurrent: number,
    isRaining = false,
    isOnFire = false,
  ) => {
    const dt = Math.min(deltaSec, 0.1);
    const isNightOrDusk = timeCurrent >= 0.45;
    // Go home to Siheyuan at night or in rain (unless compound is on fire!)
    const shouldGoHome = (isNightOrDusk || isRaining) && !isOnFire;
    const goal = shouldGoHome ? 0 : 1;

    minerLantern.visible = timeCurrent > 0.25 || isRaining;

    const speed = 0.092;
    if (goal === 1) {
      mineJourney = Math.min(1, mineJourney + speed * dt);
    } else {
      mineJourney = Math.max(0, mineJourney - speed * dt);
    }

    const walking = Math.abs(goal - mineJourney) > 0.002;
    const travelSign = goal === 1 ? 1 : -1;
    const atQuarry = !walking && mineJourney >= 0.998;

    // Gentle rolling ore cart sway while miner 3 tends it
    minecart.position.x = atQuarry ? 2.8 + Math.sin(elapsedSec * 1.1) * 0.35 : 2.8;

    // Flying rock/gold sparks during pickaxe strikes
    chipInst.visible = atQuarry;
    if (atQuarry) {
      for (let i = 0; i < chipCount; i++) {
        const life = (elapsedSec * 1.9 + i * 0.27) % 1;
        const fromFirst = i % 2 === 0;
        const bx = fromFirst ? 0.28 : 0.38;
        const by = fromFirst ? 1.1 : 0.9;
        const bz = fromFirst ? -1.4 : 2.15;
        const spreadAngle = i * 1.7;
        const px = bx + Math.cos(spreadAngle) * life * 0.65;
        const py = by + Math.sin(life * Math.PI) * 0.55 - life * 0.45;
        const pz = bz + Math.sin(spreadAngle) * life * 0.65;
        const s = Math.sin(life * Math.PI);
        _dummy.position.set(px, Math.max(0.05, py), pz);
        _dummy.rotation.set(elapsedSec * 5 + i, elapsedSec * 4, 0);
        _dummy.scale.setScalar(Math.max(0.01, s));
        _dummy.updateMatrix();
        chipInst.setMatrixAt(i, _dummy.matrix);
      }
      chipInst.instanceMatrix.needsUpdate = true;
    }

    for (let i = 0; i < miners.length; i++) {
      const m = miners[i];
      m.sampler(mineJourney, _vA, _dir);
      m.rig.root.position.copy(_vA);

      if (walking) {
        m.rig.root.rotation.y = Math.atan2(_dir.x * travelSign, _dir.z * travelSign);
        const stride = Math.sin(elapsedSec * 4.8 + m.phase) * 0.46;
        m.rig.leftLeg.rotation.x = stride;
        m.rig.rightLeg.rotation.x = -stride;
        m.rig.hips.position.y = 0.84 + Math.abs(Math.sin(elapsedSec * 4.8 + m.phase)) * 0.03;
        m.rig.torso.rotation.x = 0.08;
        m.rig.rightArm.rotation.x = -0.25 + stride * 0.35;
        m.rig.rightForearm.rotation.x = -0.2;
        m.rig.leftArm.rotation.x = i === 2 && minerLantern.visible ? -0.68 : -stride * 0.35;
        m.rig.leftForearm.rotation.x = i === 2 && minerLantern.visible ? -0.35 : -0.15;
      } else if (atQuarry) {
        m.rig.root.rotation.y = m.workYaw;
        m.rig.leftLeg.rotation.x = -0.15;
        m.rig.rightLeg.rotation.x = 0.15;
        m.rig.hips.position.y = 0.84;

        if (m.mode === 'pick') {
          const swing = Math.sin(elapsedSec * 4.2 + m.phase);
          m.rig.torso.rotation.x = 0.24 + swing * 0.22;
          m.rig.rightArm.rotation.x = -1.25 + swing * 0.72;
          m.rig.rightForearm.rotation.x = -0.35 + swing * 0.25;
          m.rig.leftArm.rotation.x = -0.95 + swing * 0.55;
        } else {
          // Pushing / inspecting ore cart
          const push = Math.sin(elapsedSec * 1.1);
          m.rig.torso.rotation.x = 0.28;
          m.rig.rightArm.rotation.x = -0.92 + push * 0.12;
          m.rig.leftArm.rotation.x = -0.92 - push * 0.12;
        }
      } else {
        // Resting at home inside Siheyuan Daozuo eaves
        m.rig.root.rotation.y = m.homeYaw;
        m.rig.leftLeg.rotation.x = 0;
        m.rig.rightLeg.rotation.x = 0;
        m.rig.hips.position.y = 0.84;
        m.rig.torso.rotation.x = 0.03;
        m.rig.rightArm.rotation.x = -0.15;
        m.rig.rightForearm.rotation.x = -0.15;
        m.rig.leftArm.rotation.x = -0.15;
        m.rig.leftForearm.rotation.x = -0.15;
      }
    }
  };

  return {
    group,
    postOptimizeMerge: () => {
      mergeStaticMeshesByMaterial(minecart, { bakeFlatColors: true, trackGeo });
      mergeStaticMeshesByMaterial(group, {
        skip: new Set<THREE.Object3D>([
          minecart,
          chipInst,
          miner1.root,
          miner2.root,
          miner3.root,
        ]),
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
    },
    update,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
    },
  };
}
