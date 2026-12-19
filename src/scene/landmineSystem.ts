import * as THREE from 'three';
import { computeMoatBridgeWaypoint, sampleMoatBridgeFloorY, XZOut } from './collisionPhysics';
import { CraftsmanRig, createCraftsman } from './constructionCrew';
import { SiheyuanMaterials } from './materials';
import { mergeStaticMeshesByMaterial, optimizeCraftsmanRig } from './meshOptimizer';

export type MineTriggerKind = 'none' | 'infantry' | 'tank';

export interface LandmineSystemHandle {
  group: THREE.Group;
  postOptimizeMerge: () => void;
  getArmedCount: () => number;
  getTotalCount: () => number;
  getDetonatedCount: () => number;
  isPlantingActive: () => boolean;
  syncDynamicMatrices: () => void;
  update: (
    elapsedSec: number,
    deltaSec: number,
    fortifyActive: boolean,
    isOnFire: boolean,
    checkEnemyTrigger: (
      x: number,
      z: number,
      infantryRadius: number,
      tankRadius: number,
    ) => MineTriggerKind,
    onDetonate: (
      x: number,
      z: number,
      blastRadius: number,
      infantryDmg: number,
      tankDmg: number,
      triggerKind: 'infantry' | 'tank',
    ) => void,
  ) => void;
  dispose: () => void;
}

interface MineSlot {
  x: number;
  z: number;
  sector: number; // 0 = West, 1 = Center, 2 = East
  state: 'empty' | 'planting' | 'armed' | 'detonated';
  plantProgress: number; // 0..1 while being buried
  replantCooldown: number; // seconds after detonation before engineers re-approach
  assignedEngineer: number; // -1 if none
  root: THREE.Group;
  moundMesh: THREE.Mesh;
  mineBody: THREE.Group;
  markerPin: THREE.Group;
  craterGroup: THREE.Group;
}

interface EngineerUnit {
  idx: number;
  sector: number;
  rig: CraftsmanRig;
  shovelGroup: THREE.Group;
  carriedMine: THREE.Group;
  dirtPuffs: THREE.Mesh[];
  homeX: number;
  homeZ: number;
  curX: number;
  curZ: number;
  curYaw: number;
  phase: number;
  state: 'standby' | 'fetching' | 'moving_to_slot' | 'digging' | 'returning';
  targetSlotIdx: number;
  digTimer: number;
  fetchTimer: number;
  carryingMine: boolean;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/**
 * Builds the ROC Army Combat Engineer Landmine-Laying System (國軍工兵埋設地雷系統).
 * Tied directly to the 「加固防禦」 button: 3 uniformed combat engineers sprint out with
 * entrenching shovels and anti-tank/anti-personnel mines to excavate, bury, and arm a
 * 18-mine defensive minefield along the Siheyuan approach corridors (carefully clear of the
 * West Moat), automatically replanting detonated mines while fortification mode is active.
 */
export function buildLandmineSystem(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  armyUniformMat: THREE.Material,
  guardHelmetMat: THREE.Material,
  attachKmtEmblems: (rig: CraftsmanRig, isPeakedCap?: boolean) => void,
): LandmineSystemHandle {
  const group = new THREE.Group();

  // --- Shared PBR Materials (distinct roughness & metalness contrast) ---
  const soilMoundMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b2d1f,
      roughness: 0.96,
      metalness: 0.02,
    }),
  );
  const mineCaseMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x455238,
      roughness: 0.62,
      metalness: 0.45,
    }),
  );
  const minePlateMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2b3226,
      roughness: 0.46,
      metalness: 0.62,
    }),
  );
  const fuzeBrassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc99f3d,
      roughness: 0.26,
      metalness: 0.85,
    }),
  );
  const markerRedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc42d22,
      roughness: 0.55,
      metalness: 0.12,
    }),
  );
  const craterCharMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1a1613,
      roughness: 0.97,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const shovelSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3c4146,
      roughness: 0.42,
      metalness: 0.78,
    }),
  );
  const crateWoodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x555b3e,
      roughness: 0.84,
      metalness: 0.06,
    }),
  );

  // --- Shared Composite Geometries ---
  const moundGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.42, 0.085, 12));
  const minePanGeo = trackGeo(new THREE.CylinderGeometry(0.185, 0.205, 0.072, 14));
  const mineRimGeo = trackGeo(new THREE.TorusGeometry(0.19, 0.016, 6, 14));
  mineRimGeo.rotateX(Math.PI / 2);
  const minePlateGeo = trackGeo(new THREE.CylinderGeometry(0.115, 0.132, 0.032, 12));
  const fuzeCapGeo = trackGeo(new THREE.CylinderGeometry(0.03, 0.034, 0.038, 10));
  const prongGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.014, 0.016));
  const markerPostGeo = trackGeo(new THREE.CylinderGeometry(0.009, 0.011, 0.24, 6));
  const markerTagGeo = trackGeo(new THREE.BoxGeometry(0.075, 0.048, 0.01));

  const craterDiscGeo = trackGeo(new THREE.CircleGeometry(0.72, 16));
  craterDiscGeo.rotateX(-Math.PI / 2);
  const craterBermGeo = trackGeo(new THREE.TorusGeometry(0.74, 0.11, 6, 16));
  craterBermGeo.rotateX(Math.PI / 2);

  // Entrenching shovel geometries (handle + T-grip + ferrule + blade)
  const shovelShaftGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.018, 0.56, 7));
  const shovelGripGeo = trackGeo(new THREE.CylinderGeometry(0.015, 0.015, 0.11, 6));
  shovelGripGeo.rotateZ(Math.PI / 2);
  const shovelCollarGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.065, 7));
  const shovelBladeGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.21, 0.018));
  const dirtClodGeo = trackGeo(new THREE.DodecahedronGeometry(0.048, 0));
  const helmGeo = trackGeo(
    new THREE.SphereGeometry(0.152, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.62),
  );

  const buildCompositeMineMesh = (scale = 1.0): THREE.Group => {
    const mine = new THREE.Group();
    const pan = new THREE.Mesh(minePanGeo, mineCaseMat);
    pan.position.y = 0.036;
    pan.castShadow = true;
    pan.receiveShadow = true;
    mine.add(pan);

    const rim = new THREE.Mesh(mineRimGeo, minePlateMat);
    rim.position.y = 0.068;
    mine.add(rim);

    const plate = new THREE.Mesh(minePlateGeo, minePlateMat);
    plate.position.y = 0.082;
    mine.add(plate);

    const fuze = new THREE.Mesh(fuzeCapGeo, fuzeBrassMat);
    fuze.position.y = 0.105;
    mine.add(fuze);

    for (let p = 0; p < 3; p++) {
      const prong = new THREE.Mesh(prongGeo, fuzeBrassMat);
      prong.position.y = 0.102;
      prong.rotation.y = (p * Math.PI) / 3;
      mine.add(prong);
    }
    if (scale !== 1.0) {
      mine.scale.setScalar(scale);
    }
    mergeStaticMeshesByMaterial(mine, { trackGeo });
    return mine;
  };

  // --- Forward Landmine Supply Depot Crate (behind Siheyuan front sandbag parapet) ---
  const supplyDepotX = -3.8;
  const supplyDepotZ = 20.45;
  const supplyDepotGroup = new THREE.Group();
  supplyDepotGroup.position.set(supplyDepotX, 0.02, supplyDepotZ);
  supplyDepotGroup.visible = false;
  group.add(supplyDepotGroup);

  const crateBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.92, 0.42, 0.56)),
    crateWoodMat,
  );
  crateBody.position.y = 0.21;
  crateBody.castShadow = true;
  crateBody.receiveShadow = true;
  supplyDepotGroup.add(crateBody);

  const crateLid = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.96, 0.06, 0.6)),
    mats.darkTimber,
  );
  crateLid.position.set(0, 0.44, -0.14);
  crateLid.rotation.x = -0.58;
  supplyDepotGroup.add(crateLid);

  const crateStripe = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.93, 0.075, 0.57)),
    markerRedMat,
  );
  crateStripe.position.y = 0.22;
  supplyDepotGroup.add(crateStripe);

  // Spare stacked landmines resting beside the supply crate
  for (let sm = 0; sm < 3; sm++) {
    const spare = buildCompositeMineMesh(0.92);
    spare.position.set(0.72 + (sm === 2 ? -0.1 : sm * 0.02), sm * 0.075, 0.04);
    supplyDepotGroup.add(spare);
  }
  mergeStaticMeshesByMaterial(supplyDepotGroup, { trackGeo });

  // --- 18 Tactical Chokepoint Landmines (West Dry Flank + Center Bridgehead/Gate + East Dry Flank) ---
  // All verified clear of Horizontal Moat, Irrigation Ditch, Field Hospital, Crops, Trench, Harvest Depot & Haystack
  const mineLayout: Array<{ x: number; z: number; sector: number }> = [
    // Sector 0: West Dry Moat Flank Corridor (blocks Tank #102/#104, West Siege Ladders & Flanking Raiders)
    { x: -15.2, z: 24.4, sector: 0 },
    { x: -17.1, z: 25.9, sector: 0 },
    { x: -15.2, z: 27.6, sector: 0 },
    { x: -17.0, z: 29.8, sector: 0 },
    { x: -15.4, z: 32.8, sector: 0 },
    { x: -16.8, z: 36.2, sector: 0 },

    // Sector 1: Center Bridgehead, Bridge Approach Road & South City Gate Kill-Zone (blocks Tank #101/#105 & Center Assault)
    { x: -2.15, z: 22.95, sector: 1 },
    { x: 2.15, z: 22.95, sector: 1 },
    { x: -1.15, z: 31.35, sector: 1 },
    { x: 1.15, z: 31.35, sector: 1 },
    { x: -0.35, z: 33.2, sector: 1 },
    { x: -1.5, z: 37.6, sector: 1 },

    // Sector 2: East Dry Moat Flank Corridor (blocks Tank #103/#106 & East Siege Ladders, clear of Harvest Depot & Haystack)
    { x: 15.2, z: 24.6, sector: 2 },
    { x: 17.2, z: 26.2, sector: 2 },
    { x: 15.3, z: 28.0, sector: 2 },
    { x: 17.5, z: 31.6, sector: 2 },
    { x: 15.0, z: 35.6, sector: 2 },
    { x: 16.6, z: 37.8, sector: 2 },
  ];

  const mines: MineSlot[] = mineLayout.map((cfg) => {
    const root = new THREE.Group();
    root.position.set(cfg.x, 0.02, cfg.z);
    group.add(root);

    const moundMesh = new THREE.Mesh(moundGeo, soilMoundMat);
    moundMesh.position.y = 0.036;
    moundMesh.receiveShadow = true;
    moundMesh.visible = false;
    root.add(moundMesh);

    const mineBody = buildCompositeMineMesh(1.0);
    mineBody.position.y = 0.028;
    mineBody.visible = false;
    root.add(mineBody);

    // Friendly defender-side subtle warning stake (north side of mine so friendly troops spot the field)
    const markerPin = new THREE.Group();
    markerPin.position.set(0.24, 0, -0.22);
    markerPin.rotation.z = -0.14;
    const post = new THREE.Mesh(markerPostGeo, mats.rawPineTimber);
    post.position.y = 0.12;
    markerPin.add(post);
    const tag = new THREE.Mesh(markerTagGeo, markerRedMat);
    tag.position.set(0.028, 0.205, 0);
    markerPin.add(tag);
    markerPin.visible = false;
    root.add(markerPin);

    // Charred detonation crater (visible after blast until replanted)
    const craterGroup = new THREE.Group();
    const craterDisc = new THREE.Mesh(craterDiscGeo, craterCharMat);
    craterDisc.position.y = 0.022;
    craterGroup.add(craterDisc);
    const craterBerm = new THREE.Mesh(craterBermGeo, soilMoundMat);
    craterBerm.position.y = 0.035;
    craterBerm.scale.set(1, 0.45, 1);
    craterGroup.add(craterBerm);
    craterGroup.visible = false;
    root.add(craterGroup);

    return {
      x: cfg.x,
      z: cfg.z,
      sector: cfg.sector,
      state: 'empty',
      plantProgress: 0,
      replantCooldown: 0,
      assignedEngineer: -1,
      root,
      moundMesh,
      mineBody,
      markerPin,
      craterGroup,
    };
  });

  // --- 3 Uniformed ROC Army Combat Engineers (國軍工兵埋雷手) ---
  const engineerConfigs = [
    { sector: 0, homeX: -6.2, homeZ: 20.45, phase: 0.0 },
    { sector: 1, homeX: -1.6, homeZ: 20.45, phase: 1.4 },
    { sector: 2, homeX: 5.8, homeZ: 20.45, phase: 2.7 },
  ];

  const engineers: EngineerUnit[] = engineerConfigs.map((cfg, idx) => {
    const rig = createCraftsman(mats, trackGeo, armyUniformMat, 'cap', false);
    const helm = new THREE.Mesh(helmGeo, guardHelmetMat);
    helm.position.set(0, 0.175, 0);
    rig.head.add(helm);
    attachKmtEmblems(rig, false);

    // Composite Entrenching Shovel held in right hand
    const shovelGroup = new THREE.Group();
    const shaft = new THREE.Mesh(shovelShaftGeo, mats.rawPineTimber);
    shaft.position.y = -0.22;
    shovelGroup.add(shaft);
    const grip = new THREE.Mesh(shovelGripGeo, mats.darkTimber);
    grip.position.y = 0.06;
    shovelGroup.add(grip);
    const collar = new THREE.Mesh(shovelCollarGeo, shovelSteelMat);
    collar.position.y = -0.49;
    shovelGroup.add(collar);
    const blade = new THREE.Mesh(shovelBladeGeo, shovelSteelMat);
    blade.position.set(0, -0.61, 0.012);
    blade.rotation.x = 0.14;
    shovelGroup.add(blade);
    shovelGroup.position.set(0, -0.22, 0.06);
    shovelGroup.rotation.x = Math.PI * 0.46;
    rig.rightForearm.add(shovelGroup);

    // Composite Carried Landmine held in left hand while running to a planting spot
    const carriedMine = buildCompositeMineMesh(0.82);
    carriedMine.position.set(0.02, -0.24, 0.14);
    carriedMine.rotation.x = Math.PI * 0.45;
    carriedMine.visible = false;
    rig.leftForearm.add(carriedMine);

    // 4 small pooled dirt-clod particles kicked up while digging
    const dirtPuffs: THREE.Mesh[] = [];
    for (let d = 0; d < 4; d++) {
      const clod = new THREE.Mesh(dirtClodGeo, soilMoundMat);
      clod.visible = false;
      group.add(clod);
      dirtPuffs.push(clod);
    }

    optimizeCraftsmanRig(rig, new Set<THREE.Object3D>([carriedMine]), trackGeo);
    rig.root.position.set(cfg.homeX, 0.02, cfg.homeZ);
    rig.root.visible = false;
    group.add(rig.root);

    return {
      idx,
      sector: cfg.sector,
      rig,
      shovelGroup,
      carriedMine,
      dirtPuffs,
      homeX: cfg.homeX,
      homeZ: cfg.homeZ,
      curX: cfg.homeX,
      curZ: cfg.homeZ,
      curYaw: 0,
      phase: cfg.phase,
      state: 'standby',
      targetSlotIdx: -1,
      digTimer: 0,
      fetchTimer: 0,
      carryingMine: true,
    };
  });

  let detonatedTotal = 0;
  let everDeployed = false;

  const pickNextMineSlot = (sector: number): number => {
    // Prefer an unplanted/detonated slot in the engineer's own sector first
    let bestIdx = -1;
    let bestScore = Infinity;
    for (let i = 0; i < mines.length; i++) {
      const m = mines[i];
      if (m.assignedEngineer !== -1) continue;
      if (m.state === 'armed' || m.state === 'planting') continue;
      if (m.state === 'detonated' && m.replantCooldown > 0) continue;
      const sectorPenalty = m.sector === sector ? 0 : 100;
      const orderBias = m.z; // plant closest front-line mines first!
      const score = sectorPenalty + orderBias;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const resetEngineerPose = (eng: EngineerUnit, elapsedSec: number) => {
    eng.rig.hips.position.y = 0.88;
    eng.rig.torso.rotation.set(0.06, 0, 0);
    eng.rig.head.rotation.set(0, Math.sin(elapsedSec * 1.1 + eng.phase) * 0.22, 0);
    eng.rig.leftLeg.rotation.x = 0;
    eng.rig.rightLeg.rotation.x = 0;
    eng.rig.rightArm.rotation.x = -0.58;
    eng.rig.rightForearm.rotation.x = -0.32;
    eng.rig.leftArm.rotation.x = -0.25;
    eng.rig.leftForearm.rotation.x = -0.18;
    eng.carriedMine.visible = false;
    for (let d = 0; d < eng.dirtPuffs.length; d++) {
      eng.dirtPuffs[d].visible = false;
    }
  };

  const update: LandmineSystemHandle['update'] = (
    elapsedSec,
    deltaSec,
    fortifyActive,
    isOnFire,
    checkEnemyTrigger,
    onDetonate,
  ) => {
    const dt = Math.min(Math.max(deltaSec, 0.001), 0.05);

    if (fortifyActive && !isOnFire) {
      everDeployed = true;
    }
    supplyDepotGroup.visible = everDeployed && !isOnFire;

    // 1. Update replant cooldowns & check armed landmines for enemy infantry / tank detonation
    for (let i = 0; i < mines.length; i++) {
      const m = mines[i];
      if (m.replantCooldown > 0) {
        m.replantCooldown = Math.max(0, m.replantCooldown - dt);
      }

      if (m.state === 'armed') {
        const trigger = checkEnemyTrigger(m.x, m.z, 1.12, 2.15);
        if (trigger !== 'none') {
          m.state = 'detonated';
          m.plantProgress = 0;
          m.replantCooldown = 5.5;
          m.assignedEngineer = -1;
          m.moundMesh.visible = false;
          m.mineBody.visible = false;
          m.markerPin.visible = false;
          m.craterGroup.visible = true;
          detonatedTotal += 1;

          const blastRadius = trigger === 'tank' ? 4.35 : 3.85;
          const infantryDmg = trigger === 'tank' ? 145 : 138;
          const tankDmg = trigger === 'tank' ? 260 : 145;
          onDetonate(m.x, m.z, blastRadius, infantryDmg, tankDmg, trigger);
        }
      }
    }

    // 2. Drive the 3 Combat Engineers when 「加固防禦」 is active
    const canDeploy = fortifyActive && !isOnFire;
    for (let e = 0; e < engineers.length; e++) {
      const eng = engineers[e];

      if (!canDeploy) {
        // Release any unfinished mine slot if user turns off Fortify mid-plant
        if (eng.targetSlotIdx >= 0) {
          const slot = mines[eng.targetSlotIdx];
          if (slot.assignedEngineer === eng.idx) {
            slot.assignedEngineer = -1;
            if (slot.state === 'planting') {
              slot.state = 'empty';
              slot.plantProgress = 0;
              slot.moundMesh.visible = false;
              slot.mineBody.visible = false;
              slot.markerPin.visible = false;
            }
          }
          eng.targetSlotIdx = -1;
        }
        eng.state = 'standby';
        eng.rig.root.visible = false;
        for (let d = 0; d < eng.dirtPuffs.length; d++) {
          eng.dirtPuffs[d].visible = false;
        }
        continue;
      }

      eng.rig.root.visible = true;

      // State transitions
      if (eng.state === 'standby' || eng.state === 'returning') {
        const nextSlot = pickNextMineSlot(eng.sector);
        if (nextSlot >= 0) {
          eng.targetSlotIdx = nextSlot;
          mines[nextSlot].assignedEngineer = eng.idx;
          if (eng.carryingMine) {
            eng.state = 'moving_to_slot';
          } else {
            eng.state = 'fetching';
            eng.fetchTimer = 0;
          }
        }
      }

      // Execute active engineer state (always routed cleanly over Center Bridge or dry flanks!)
      const _engWp: XZOut = { x: 0, z: 0 };
      if (eng.state === 'fetching') {
        computeMoatBridgeWaypoint(eng.curX, eng.curZ, supplyDepotX, supplyDepotZ, _engWp);
        const dx = _engWp.x - eng.curX;
        const dz = _engWp.z - eng.curZ;
        const dist = Math.hypot(dx, dz);
        const directDist = Math.hypot(supplyDepotX - eng.curX, supplyDepotZ - eng.curZ);
        if (directDist > 0.62 && dist > 0.06) {
          const speed = 3.55;
          const step = Math.min(dist, speed * dt);
          eng.curX += (dx / dist) * step;
          eng.curZ += (dz / dist) * step;
          eng.curYaw = lerpAngle(eng.curYaw, Math.atan2(dx, dz), 1 - Math.exp(-10 * dt));

          const stride = Math.sin(elapsedSec * 10.2 + eng.phase);
          const floorY = sampleMoatBridgeFloorY(eng.curX, eng.curZ);
          eng.rig.root.position.set(eng.curX, floorY + Math.abs(stride) * 0.04, eng.curZ);
          eng.rig.root.rotation.set(0, eng.curYaw, 0);
          eng.rig.hips.position.y = 0.88;
          eng.rig.torso.rotation.x = 0.14;
          eng.rig.head.rotation.x = 0;
          eng.rig.leftLeg.rotation.x = stride * 0.65;
          eng.rig.rightLeg.rotation.x = -stride * 0.65;
          eng.rig.rightArm.rotation.x = -0.52 - stride * 0.25;
          eng.rig.rightForearm.rotation.x = -0.32;
          eng.rig.leftArm.rotation.x = stride * 0.48;
          eng.rig.leftForearm.rotation.x = -0.25;
          eng.carriedMine.visible = false;
        } else {
          eng.fetchTimer += dt;
          eng.rig.hips.position.y = 0.76;
          eng.rig.torso.rotation.x = 0.42;
          eng.rig.leftArm.rotation.x = -1.05;
          eng.rig.leftForearm.rotation.x = -0.35;
          eng.rig.leftLeg.rotation.x = -0.26;
          eng.rig.rightLeg.rotation.x = 0.26;
          if (eng.fetchTimer >= 0.45) {
            eng.carryingMine = true;
            eng.carriedMine.visible = true;
            eng.state = eng.targetSlotIdx >= 0 ? 'moving_to_slot' : 'returning';
          }
        }
        for (let d = 0; d < eng.dirtPuffs.length; d++) {
          eng.dirtPuffs[d].visible = false;
        }
      } else if (eng.state === 'moving_to_slot' && eng.targetSlotIdx >= 0) {
        const slot = mines[eng.targetSlotIdx];
        const standX = slot.x;
        const standZ = slot.z > 30.0 ? slot.z + 0.52 : slot.z - 0.52; // stay on dry side of bank
        computeMoatBridgeWaypoint(eng.curX, eng.curZ, standX, standZ, _engWp);
        const dx = _engWp.x - eng.curX;
        const dz = _engWp.z - eng.curZ;
        const dist = Math.hypot(dx, dz);
        const directDist = Math.hypot(standX - eng.curX, standZ - eng.curZ);
        eng.carriedMine.visible = eng.carryingMine;

        if (directDist > 0.16 && dist > 0.06) {
          const speed = 3.45;
          const step = Math.min(dist, speed * dt);
          eng.curX += (dx / dist) * step;
          eng.curZ += (dz / dist) * step;
          eng.curYaw = lerpAngle(eng.curYaw, Math.atan2(dx, dz), 1 - Math.exp(-10 * dt));

          const stride = Math.sin(elapsedSec * 9.8 + eng.phase);
          const floorY = sampleMoatBridgeFloorY(eng.curX, eng.curZ);
          eng.rig.root.position.set(eng.curX, floorY + Math.abs(stride) * 0.038, eng.curZ);
          eng.rig.root.rotation.set(0, eng.curYaw, 0);
          eng.rig.hips.position.y = 0.88;
          eng.rig.torso.rotation.x = 0.15;
          eng.rig.head.rotation.x = 0;
          eng.rig.leftLeg.rotation.x = stride * 0.62;
          eng.rig.rightLeg.rotation.x = -stride * 0.62;
          eng.rig.rightArm.rotation.x = -0.58 - stride * 0.22;
          eng.rig.rightForearm.rotation.x = -0.35;
          // Left arm steadies carried landmine in front
          eng.rig.leftArm.rotation.x = -0.78 + stride * 0.08;
          eng.rig.leftForearm.rotation.x = -0.45;
        } else {
          eng.curX = standX;
          eng.curZ = standZ;
          eng.state = 'digging';
          eng.digTimer = 0;
          slot.state = 'planting';
          slot.plantProgress = 0;
          slot.craterGroup.visible = false;
          slot.moundMesh.visible = true;
          slot.mineBody.visible = false;
          slot.markerPin.visible = false;
        }
        for (let d = 0; d < eng.dirtPuffs.length; d++) {
          eng.dirtPuffs[d].visible = false;
        }
      } else if (eng.state === 'digging' && eng.targetSlotIdx >= 0) {
        const slot = mines[eng.targetSlotIdx];
        const DIG_DURATION = 1.25;
        eng.digTimer += dt;
        const u = Math.min(1, eng.digTimer / DIG_DURATION);
        slot.plantProgress = u;

        // Face directly toward the mine pit while digging
        const facePitYaw = Math.atan2(slot.x - eng.curX, slot.z - eng.curZ);
        eng.curYaw = lerpAngle(eng.curYaw, facePitYaw, 1 - Math.exp(-12 * dt));
        eng.rig.root.position.set(eng.curX, 0.02, eng.curZ);
        eng.rig.root.rotation.set(0, eng.curYaw, 0);

        // Deep kneeling/crouching engineer posture while digging & burying the mine
        const digSwing = Math.sin(elapsedSec * 12.5 + eng.phase);
        eng.rig.hips.position.y = 0.64;
        eng.rig.torso.rotation.x = 0.56 + Math.max(0, digSwing) * 0.14;
        eng.rig.head.rotation.x = 0.32;
        eng.rig.leftLeg.rotation.x = -0.72;
        eng.rig.rightLeg.rotation.x = 0.52;

        if (u < 0.52) {
          // Phase 1: Digging shallow circular mine hole with entrenching shovel
          eng.carriedMine.visible = true;
          eng.rig.rightArm.rotation.x = -1.25 + digSwing * 0.48;
          eng.rig.rightForearm.rotation.x = -0.35 + digSwing * 0.25;
          eng.rig.leftArm.rotation.x = -0.62;
          eng.rig.leftForearm.rotation.x = -0.45;
          slot.moundMesh.visible = true;
          const moundScale = 0.35 + (u / 0.52) * 0.65;
          slot.moundMesh.scale.set(moundScale, moundScale * 0.75, moundScale);
          slot.mineBody.visible = false;
        } else {
          // Phase 2: Placing landmine into excavated hole, packing earth & arming brass fuze
          const placeU = (u - 0.52) / 0.48;
          eng.carriedMine.visible = false;
          eng.carryingMine = false;
          eng.rig.rightArm.rotation.x = -1.18 + Math.sin(placeU * Math.PI * 3) * 0.22;
          eng.rig.rightForearm.rotation.x = -0.42;
          eng.rig.leftArm.rotation.x = -1.24 + Math.cos(placeU * Math.PI * 2) * 0.16;
          eng.rig.leftForearm.rotation.x = -0.32;

          slot.moundMesh.visible = true;
          slot.moundMesh.scale.set(1, 0.72 + placeU * 0.28, 1);
          slot.mineBody.visible = true;
          // Settle mine gently down into the soil bed
          slot.mineBody.position.y = 0.14 * (1 - placeU) + 0.028;
          slot.markerPin.visible = placeU > 0.65;
        }

        // Animated kicked-up dirt clods during excavation
        for (let d = 0; d < eng.dirtPuffs.length; d++) {
          const clod = eng.dirtPuffs[d];
          const cyc = (elapsedSec * 3.1 + d * 0.27 + eng.phase) % 1;
          const ang = d * 1.65 + eng.phase;
          const rad = 0.12 + cyc * 0.38;
          const height = 4 * cyc * (1 - cyc) * 0.42;
          clod.visible = u < 0.88;
          clod.position.set(
            slot.x + Math.cos(ang) * rad,
            0.05 + height,
            slot.z + Math.sin(ang) * rad,
          );
          clod.rotation.set(cyc * 5, cyc * 4, 0);
          clod.scale.setScalar(0.65 + (1 - cyc) * 0.6);
        }

        if (u >= 1) {
          slot.state = 'armed';
          slot.plantProgress = 1;
          slot.assignedEngineer = -1;
          slot.moundMesh.visible = true;
          slot.moundMesh.scale.set(1, 1, 1);
          slot.mineBody.visible = true;
          slot.mineBody.position.y = 0.028;
          slot.markerPin.visible = true;
          slot.craterGroup.visible = false;

          eng.targetSlotIdx = -1;
          eng.carryingMine = false;
          for (let d = 0; d < eng.dirtPuffs.length; d++) {
            eng.dirtPuffs[d].visible = false;
          }

          // Immediately check if another mine slot needs planting
          const nextSlot = pickNextMineSlot(eng.sector);
          if (nextSlot >= 0) {
            eng.targetSlotIdx = nextSlot;
            mines[nextSlot].assignedEngineer = eng.idx;
            eng.state = 'fetching';
            eng.fetchTimer = 0;
          } else {
            eng.state = 'returning';
          }
        }
      } else if (eng.state === 'returning') {
        computeMoatBridgeWaypoint(eng.curX, eng.curZ, eng.homeX, eng.homeZ, _engWp);
        const dx = _engWp.x - eng.curX;
        const dz = _engWp.z - eng.curZ;
        const dist = Math.hypot(dx, dz);
        const directDist = Math.hypot(eng.homeX - eng.curX, eng.homeZ - eng.curZ);
        eng.carriedMine.visible = false;
        if (directDist > 0.18 && dist > 0.06) {
          const speed = 3.2;
          const step = Math.min(dist, speed * dt);
          eng.curX += (dx / dist) * step;
          eng.curZ += (dz / dist) * step;
          eng.curYaw = lerpAngle(eng.curYaw, Math.atan2(dx, dz), 1 - Math.exp(-9 * dt));
          const stride = Math.sin(elapsedSec * 9.0 + eng.phase);
          const floorY = sampleMoatBridgeFloorY(eng.curX, eng.curZ);
          eng.rig.root.position.set(eng.curX, floorY + Math.abs(stride) * 0.035, eng.curZ);
          eng.rig.root.rotation.set(0, eng.curYaw, 0);
          eng.rig.hips.position.y = 0.88;
          eng.rig.torso.rotation.x = 0.1;
          eng.rig.head.rotation.x = 0;
          eng.rig.leftLeg.rotation.x = stride * 0.56;
          eng.rig.rightLeg.rotation.x = -stride * 0.56;
          eng.rig.rightArm.rotation.x = -0.55 - stride * 0.2;
          eng.rig.leftArm.rotation.x = stride * 0.42;
        } else {
          eng.curX = eng.homeX;
          eng.curZ = eng.homeZ;
          eng.state = 'standby';
          eng.carryingMine = true; // resupplied behind parapet
        }
        for (let d = 0; d < eng.dirtPuffs.length; d++) {
          eng.dirtPuffs[d].visible = false;
        }
      } else {
        // Alert standby behind front parapet facing south (watching the minefield!)
        eng.curYaw = lerpAngle(eng.curYaw, 0, 1 - Math.exp(-8 * dt));
        eng.rig.root.position.set(eng.homeX, 0.02, eng.homeZ);
        eng.rig.root.rotation.set(0, eng.curYaw, 0);
        resetEngineerPose(eng, elapsedSec);
      }
    }
  };

  return {
    group,
    postOptimizeMerge: () => {
      mergeStaticMeshesByMaterial(supplyDepotGroup, {
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      for (let m = 0; m < mines.length; m++) {
        const ms = mines[m];
        mergeStaticMeshesByMaterial(ms.mineBody, { bakeFlatColors: true, trackGeo });
        mergeStaticMeshesByMaterial(ms.markerPin, { bakeFlatColors: true, trackGeo });
        mergeStaticMeshesByMaterial(ms.craterGroup, { bakeFlatColors: true, trackGeo });
      }
    },
    getArmedCount: () => {
      let c = 0;
      for (let i = 0; i < mines.length; i++) {
        if (mines[i].state === 'armed') c += 1;
      }
      return c;
    },
    getTotalCount: () => mines.length,
    getDetonatedCount: () => detonatedTotal,
    isPlantingActive: () => {
      for (let e = 0; e < engineers.length; e++) {
        const st = engineers[e].state;
        if (st === 'fetching' || st === 'moving_to_slot' || st === 'digging') return true;
      }
      return false;
    },
    syncDynamicMatrices: () => {
      for (let m = 0; m < mines.length; m++) {
        const ms = mines[m];
        if (ms.state === 'planting' || ms.state === 'armed') {
          ms.moundMesh.updateMatrixWorld(false);
          ms.mineBody.updateMatrixWorld(true);
        }
      }
      for (let e = 0; e < engineers.length; e++) {
        const eng = engineers[e];
        if (eng.state === 'digging') {
          for (let d = 0; d < eng.dirtPuffs.length; d++) {
            if (eng.dirtPuffs[d].visible) {
              eng.dirtPuffs[d].updateMatrixWorld(false);
            }
          }
        }
      }
    },
    update,
    dispose: () => {
      // All geometries and materials are registered via trackGeo/trackMat in sentrySystem
    },
  };
}
