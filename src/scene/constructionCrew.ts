import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SiheyuanMaterials } from './materials';
import { mergeStaticMeshesByMaterial, optimizeCraftsmanRig } from './meshOptimizer';

export interface CraftsmanRig {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  leftForearm: THREE.Group;
  rightArm: THREE.Group;
  rightForearm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
}

export interface ConstructionCrewHandle {
  group: THREE.Group;
  siteLights: THREE.PointLight[];
  postOptimizeMerge: () => void;
  update: (elapsedSec: number, deltaSec: number, isWorking: boolean) => void;
  dispose: () => void;
}

export type HatStyle = 'straw' | 'cap' | 'headband' | 'none';

interface SharedCraftsmanGeos {
  contactShadow: THREE.BufferGeometry;
  legPants: THREE.BufferGeometry;
  shoe: THREE.BufferGeometry;
  chest: THREE.BufferGeometry;
  belt: THREE.BufferGeometry;
  headSkin: THREE.BufferGeometry;
  strawHat: THREE.BufferGeometry;
  cap: THREE.BufferGeometry;
  headband: THREE.BufferGeometry;
  headbandHair: THREE.BufferGeometry;
  hairBun: THREE.BufferGeometry;
  upperArm: THREE.BufferGeometry;
  forearmSkin: THREE.BufferGeometry;
}

let _sharedCraftsmanGeos: SharedCraftsmanGeos | null = null;

function mergePair(a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  const gA = a.index ? a.toNonIndexed() : a.clone();
  const gB = b.index ? b.toNonIndexed() : b.clone();
  a.dispose();
  b.dispose();
  const merged = mergeGeometries([gA, gB], false);
  gA.dispose();
  gB.dispose();
  if (!merged) {
    throw new Error('Failed to pre-merge shared craftsman geometry');
  }
  merged.computeBoundingSphere();
  return merged;
}

function getSharedCraftsmanGeos(): SharedCraftsmanGeos {
  if (_sharedCraftsmanGeos) return _sharedCraftsmanGeos;

  const contactShadow = new THREE.PlaneGeometry(0.9, 0.9);
  contactShadow.rotateX(-Math.PI / 2);

  // Pre-merge thigh + shin (both clothPants) into 1 single leg mesh -> saves 360+ draw calls scene-wide!
  const thigh = new THREE.CapsuleGeometry(0.082, 0.28, 1, 5);
  thigh.translate(0, -0.22, 0);
  const shin = new THREE.CapsuleGeometry(0.068, 0.28, 1, 5);
  shin.translate(0, -0.56, 0);
  const legPants = mergePair(thigh, shin);

  const shoe = new THREE.BoxGeometry(0.11, 0.08, 0.22);
  shoe.translate(0, -0.78, 0.04);

  const chest = new THREE.CylinderGeometry(0.17, 0.19, 0.5, 6);
  chest.scale(1.12, 1, 0.72);
  chest.translate(0, 0.27, 0);

  const belt = new THREE.CylinderGeometry(0.195, 0.195, 0.075, 6);
  belt.scale(1.13, 1, 0.74);
  belt.translate(0, 0.06, 0);

  // Pre-merge neck + skull (both skinTone) into 1 head mesh -> saves 180+ draw calls scene-wide!
  const neck = new THREE.CylinderGeometry(0.055, 0.065, 0.09, 5);
  neck.translate(0, 0.03, 0);
  const skull = new THREE.SphereGeometry(0.125, 6, 4);
  skull.translate(0, 0.16, 0);
  const headSkin = mergePair(neck, skull);

  const strawHat = new THREE.ConeGeometry(0.32, 0.16, 7);
  strawHat.translate(0, 0.29, 0);

  const cap = new THREE.SphereGeometry(0.132, 6, 4, 0, Math.PI * 2, 0, Math.PI * 0.55);
  cap.translate(0, 0.17, 0);

  const headband = new THREE.CylinderGeometry(0.132, 0.132, 0.05, 6);
  headband.translate(0, 0.21, 0);

  const headbandHair = new THREE.SphereGeometry(0.128, 6, 4, 0, Math.PI * 2, 0, Math.PI * 0.5);
  headbandHair.translate(0, 0.18, 0);

  // Pre-merge hair crown + scholarly topknot (both clothPants)
  const hairCrown = new THREE.SphereGeometry(0.129, 6, 4, 0, Math.PI * 2, 0, Math.PI * 0.52);
  hairCrown.translate(0, 0.175, 0);
  const bun = new THREE.SphereGeometry(0.045, 5, 3);
  bun.translate(0, 0.305, 0);
  const hairBun = mergePair(hairCrown, bun);

  const upperArm = new THREE.CapsuleGeometry(0.056, 0.2, 1, 5);
  upperArm.translate(0, -0.14, 0);

  // Pre-merge lower arm + hand (both skinTone) -> saves 360+ draw calls scene-wide!
  const lower = new THREE.CapsuleGeometry(0.046, 0.19, 1, 5);
  lower.translate(0, -0.13, 0);
  const hand = new THREE.SphereGeometry(0.048, 5, 3);
  hand.translate(0, -0.25, 0);
  const forearmSkin = mergePair(lower, hand);

  _sharedCraftsmanGeos = {
    contactShadow,
    legPants,
    shoe,
    chest,
    belt,
    headSkin,
    strawHat,
    cap,
    headband,
    headbandHair,
    hairBun,
    upperArm,
    forearmSkin,
  };
  return _sharedCraftsmanGeos;
}

export function createCraftsman(
  mats: SiheyuanMaterials,
  _trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  jacketMat: THREE.Material,
  hatStyle: HatStyle,
  withShadow = true,
): CraftsmanRig {
  const geos = getSharedCraftsmanGeos();
  const root = new THREE.Group();
  root.userData.isCraftsmanRig = true;

  // Soft radial contact shadow at bottom-center Y=0 (kept as root.children[0] for death hiding)
  const cs = withShadow
    ? new THREE.Mesh(geos.contactShadow, mats.contactShadow)
    : new THREE.Object3D();
  cs.position.y = 0.018;
  root.add(cs);

  // Hips / pelvis pivot at Y = 0.84m (total height ~1.70m)
  const hips = new THREE.Group();
  hips.position.y = 0.84;
  root.add(hips);

  // Legs (pre-merged thigh+shin + cloth shoe)
  const makeLeg = (xOffset: number): THREE.Group => {
    const legPivot = new THREE.Group();
    legPivot.position.set(xOffset, 0, 0);

    legPivot.add(new THREE.Mesh(geos.legPants, mats.clothPants));
    legPivot.add(new THREE.Mesh(geos.shoe, mats.darkTimber));

    return legPivot;
  };

  const leftLeg = makeLeg(-0.11);
  const rightLeg = makeLeg(0.11);
  hips.add(leftLeg, rightLeg);

  // Torso group (pivots from hips)
  const torso = new THREE.Group();
  hips.add(torso);

  const chest = new THREE.Mesh(geos.chest, jacketMat);
  chest.castShadow = withShadow;
  torso.add(chest);

  const belt = new THREE.Mesh(geos.belt, mats.clothPants);
  torso.add(belt);

  // Head & Hat (pre-merged neck+skull)
  const head = new THREE.Group();
  head.position.set(0, 0.56, 0);
  torso.add(head);

  head.add(new THREE.Mesh(geos.headSkin, mats.skinTone));

  if (hatStyle === 'straw') {
    head.add(new THREE.Mesh(geos.strawHat, mats.strawHat));
  } else if (hatStyle === 'cap') {
    head.add(new THREE.Mesh(geos.cap, mats.clothPants));
  } else if (hatStyle === 'headband') {
    head.add(new THREE.Mesh(geos.headband, mats.scrollPaper));
    head.add(new THREE.Mesh(geos.headbandHair, mats.clothPants));
  } else {
    head.add(new THREE.Mesh(geos.hairBun, mats.clothPants));
  }

  // Articulated Arms (pre-merged forearm+hand)
  const makeArm = (xOffset: number): { arm: THREE.Group; forearm: THREE.Group } => {
    const arm = new THREE.Group();
    arm.position.set(xOffset, 0.48, 0);

    arm.add(new THREE.Mesh(geos.upperArm, jacketMat));

    const forearm = new THREE.Group();
    forearm.position.y = -0.28;
    arm.add(forearm);

    forearm.add(new THREE.Mesh(geos.forearmSkin, mats.skinTone));

    return { arm, forearm };
  };

  const left = makeArm(-0.24);
  const right = makeArm(0.24);
  torso.add(left.arm, right.arm);

  return {
    root,
    hips,
    torso,
    head,
    leftArm: left.arm,
    leftForearm: left.forearm,
    rightArm: right.arm,
    rightForearm: right.forearm,
    leftLeg,
    rightLeg,
  };
}

/**
 * Builds traditional Bamboo & Timber Scaffolding (杉木竹鷹架) with lashed joints and catwalks.
 */
function buildBambooScaffolding(
  width: number,
  depth: number,
  tiers: number,
  tierHeight: number,
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const group = new THREE.Group();
  const totalH = tiers * tierHeight + 0.55;
  const cols = Math.max(3, Math.round(width / 2.2) + 1);

  const vertGeo = trackGeo(new THREE.CylinderGeometry(0.048, 0.055, totalH, 7));
  const horizGeo = trackGeo(new THREE.CylinderGeometry(0.04, 0.04, width + 0.4, 7));
  horizGeo.rotateZ(Math.PI / 2);
  const crossGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.036, depth + 0.25, 6));
  crossGeo.rotateX(Math.PI / 2);
  const knotGeo = trackGeo(new THREE.TorusGeometry(0.055, 0.018, 5, 8));
  const plankGeo = trackGeo(new THREE.BoxGeometry(width - 0.15, 0.06, depth * 0.72));

  for (let i = 0; i < cols; i++) {
    const x = -width / 2 + (i / (cols - 1)) * width;
    for (const z of [-depth / 2, depth / 2]) {
      const pole = new THREE.Mesh(vertGeo, mats.bambooPole);
      pole.position.set(x, totalH / 2, z);
      pole.castShadow = true;
      group.add(pole);
    }

    for (let t = 1; t <= tiers; t++) {
      const y = t * tierHeight;
      const cross = new THREE.Mesh(crossGeo, mats.bambooPole);
      cross.position.set(x, y, 0);
      group.add(cross);

      for (const z of [-depth / 2, depth / 2]) {
        const knot = new THREE.Mesh(knotGeo, mats.ropeLashing);
        knot.position.set(x, y, z);
        group.add(knot);
      }
    }
  }

  for (let t = 1; t <= tiers; t++) {
    const y = t * tierHeight;
    for (const z of [-depth / 2, depth / 2]) {
      const hPole = new THREE.Mesh(horizGeo, mats.bambooPole);
      hPole.position.set(0, y, z);
      group.add(hPole);
    }

    const plank = new THREE.Mesh(plankGeo, mats.rawPineTimber);
    plank.position.set(0, y + 0.04, 0);
    plank.castShadow = true;
    plank.receiveShadow = true;
    group.add(plank);

    const rail = new THREE.Mesh(horizGeo, mats.bambooPole);
    rail.position.set(0, y + 0.75, depth / 2);
    group.add(rail);
  }

  const diagLen = Math.hypot(width, tiers * tierHeight);
  const diagGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.036, diagLen, 6));
  const diag = new THREE.Mesh(diagGeo, mats.bambooPole);
  diag.position.set(0, (tiers * tierHeight) / 2, depth / 2 + 0.04);
  diag.rotation.z = Math.atan2(width, tiers * tierHeight);
  group.add(diag);

  const ladderLen = tiers * tierHeight + 0.6;
  const ladderRailGeo = trackGeo(new THREE.CylinderGeometry(0.034, 0.036, ladderLen, 6));
  const rungGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.5, 6));
  rungGeo.rotateZ(Math.PI / 2);

  const ladder = new THREE.Group();
  for (const sx of [-0.24, 0.24]) {
    const lr = new THREE.Mesh(ladderRailGeo, mats.rawPineTimber);
    lr.position.set(sx, ladderLen / 2, 0);
    ladder.add(lr);
  }
  const rungs = Math.floor(ladderLen / 0.38);
  for (let r = 1; r < rungs; r++) {
    const rg = new THREE.Mesh(rungGeo, mats.rawPineTimber);
    rg.position.set(0, r * 0.38, 0);
    ladder.add(rg);
  }
  ladder.position.set(width / 2 - 0.85, 0, depth / 2 + 0.65);
  ladder.rotation.x = -0.26;
  group.add(ladder);

  mergeStaticMeshesByMaterial(group, { freezeMatrices: true, trackGeo });

  return group;
}

/**
 * Builds a traditional Work Lantern (工地馬燈) hung on a wooden post or scaffold.
 */
export function buildSiteWorkLantern(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const g = new THREE.Group();
  const capGeo = trackGeo(new THREE.ConeGeometry(0.16, 0.1, 8));
  const cap = new THREE.Mesh(capGeo, mats.darkTimber);
  cap.position.y = 0.05;
  g.add(cap);

  const bulbGeo = trackGeo(new THREE.CylinderGeometry(0.09, 0.08, 0.2, 8));
  const bulb = new THREE.Mesh(bulbGeo, mats.siteLanternGlow);
  bulb.position.y = -0.09;
  g.add(bulb);

  const botGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.12, 0.04, 8));
  const bot = new THREE.Mesh(botGeo, mats.darkTimber);
  bot.position.y = -0.2;
  g.add(bot);
  return g;
}

interface Pt3 {
  x: number;
  y: number;
  z: number;
}

const _crewPos = new THREE.Vector3();
const _crewTan = new THREE.Vector3();

function samplePolyline(
  pts: Pt3[],
  u: number,
  outPos: THREE.Vector3,
  outTan: THREE.Vector3,
) {
  const clamped = THREE.MathUtils.clamp(u, 0, 1);
  const segCount = pts.length - 1;
  const scaled = clamped * segCount;
  const idx = Math.min(segCount - 1, Math.floor(scaled));
  const f = scaled - idx;
  const a = pts[idx];
  const b = pts[idx + 1];
  outPos.set(
    THREE.MathUtils.lerp(a.x, b.x, f),
    THREE.MathUtils.lerp(a.y, b.y, f),
    THREE.MathUtils.lerp(a.z, b.z, f),
  );
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  if (len > 1e-4) {
    outTan.set(dx / len, 0, dz / len);
  } else {
    outTan.set(0, 0, 1);
  }
}

function applyWalkStride(rig: CraftsmanRig, elapsedSec: number, phaseOffset: number) {
  const s = elapsedSec * 5.2 + phaseOffset;
  const step = Math.sin(s) * 0.46;
  rig.leftLeg.rotation.x = step;
  rig.rightLeg.rotation.x = -step;
  rig.hips.position.y = 0.84 + Math.abs(Math.sin(s)) * 0.032;
  rig.torso.rotation.x = 0.06;
  rig.torso.rotation.y = 0;
  rig.head.rotation.x = 0;
  rig.head.rotation.y = 0;
  rig.leftArm.rotation.x = -step * 0.55;
  rig.leftArm.rotation.z = 0;
  rig.leftForearm.rotation.x = -0.15;
  rig.rightArm.rotation.x = step * 0.55;
  rig.rightArm.rotation.z = 0;
  rig.rightForearm.rotation.x = -0.15;
}

export function buildConstructionCrew(
  mats: SiheyuanMaterials,
  isSoftwareGl: boolean,
): ConstructionCrewHandle {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  // =========================================================================
  // 1. BAMBOO SCAFFOLDING AT EAST XIANGFANG (X = 6.3, Z = -1.2)
  // =========================================================================
  const eastScaffold = buildBambooScaffolding(8.4, 1.15, 2, 1.32, mats, trackGeo);
  eastScaffold.rotation.y = -Math.PI / 2;
  eastScaffold.position.set(6.3, 0.08, -1.2);
  group.add(eastScaffold);

  const eastWorkLantern = buildSiteWorkLantern(mats, trackGeo);
  eastWorkLantern.position.set(5.75, 3.2, -3.5);
  group.add(eastWorkLantern);

  // =========================================================================
  // 2. BAMBOO SCAFFOLDING AT ZHENGFANG WEST EAVE (X = -4.65, Z = -8.55)
  // =========================================================================
  const zhengScaffold = buildBambooScaffolding(4.2, 1.05, 2, 1.48, mats, trackGeo);
  zhengScaffold.position.set(-4.65, 0.08, -8.55);
  group.add(zhengScaffold);

  const zhengWorkLantern = buildSiteWorkLantern(mats, trackGeo);
  zhengWorkLantern.position.set(-2.65, 3.65, -8.05);
  group.add(zhengWorkLantern);

  // =========================================================================
  // 3. TIMBER A-FRAME PULLEY HOIST (木質三角吊架) AT ZHENGFANG EAST BAY
  // =========================================================================
  const hoistGroup = new THREE.Group();
  hoistGroup.position.set(4.5, 0.08, -8.05);
  group.add(hoistGroup);

  const legLen = 5.4;
  const hoistLegGeo = trackGeo(new THREE.CylinderGeometry(0.065, 0.08, legLen, 8));
  const legOffsets: Array<[number, number, number, number]> = [
    [-0.95, 0.85, -0.15, -0.18],
    [0.95, 0.85, -0.15, 0.18],
    [0, -1.15, 0.22, 0],
  ];
  legOffsets.forEach(([lx, lz, rx, rz]) => {
    const leg = new THREE.Mesh(hoistLegGeo, mats.rawPineTimber);
    leg.position.set(lx * 0.5, legLen / 2 - 0.12, lz * 0.5);
    leg.rotation.set(rx, 0, rz);
    leg.castShadow = true;
    hoistGroup.add(leg);
  });

  const wheelGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 0.08, 12));
  wheelGeo.rotateZ(Math.PI / 2);
  const pulleyWheel = new THREE.Mesh(wheelGeo, mats.darkTimber);
  pulleyWheel.position.set(0, 5.05, 0);
  hoistGroup.add(pulleyWheel);

  const cablePivot = new THREE.Group();
  cablePivot.position.set(0, 5.05, 0);
  hoistGroup.add(cablePivot);

  const cableGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 1, 6));
  const cableMesh = new THREE.Mesh(cableGeo, mats.ropeLashing);
  cableMesh.position.y = -1.2;
  cableMesh.scale.y = 2.4;
  cablePivot.add(cableMesh);

  const slungBeamGroup = new THREE.Group();
  slungBeamGroup.position.y = -2.4;
  cablePivot.add(slungBeamGroup);

  const slungBeamGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.12, 2.8, 10));
  slungBeamGeo.rotateZ(Math.PI / 2);
  const slungBeam = new THREE.Mesh(slungBeamGeo, mats.vermilionWood);
  slungBeam.castShadow = true;
  slungBeamGroup.add(slungBeam);

  const hoistWorker = createCraftsman(mats, trackGeo, mats.clothIndigo, 'headband');
  group.add(hoistWorker.root);

  // =========================================================================
  // 4. CARPENTER SAWING STATION (木匠鋸木架) IN WEST COURTYARD (X = -3.8, Z = 2.6)
  // =========================================================================
  const sawStation = new THREE.Group();
  sawStation.position.set(-3.8, 0.08, 2.6);
  group.add(sawStation);

  const horseTopGeo = trackGeo(new THREE.BoxGeometry(0.9, 0.08, 0.1));
  const horseLegGeo = trackGeo(new THREE.BoxGeometry(0.07, 0.72, 0.07));
  for (const hz of [-0.75, 0.75]) {
    const top = new THREE.Mesh(horseTopGeo, mats.rawPineTimber);
    top.position.set(0, 0.68, hz);
    top.castShadow = true;
    sawStation.add(top);

    for (const lx of [-0.32, 0.32]) {
      for (const lz of [-0.14, 0.14]) {
        const hl = new THREE.Mesh(horseLegGeo, mats.rawPineTimber);
        hl.position.set(lx, 0.34, hz + lz);
        hl.rotation.x = lz * 0.9;
        hl.rotation.z = -lx * 0.45;
        sawStation.add(hl);
      }
    }
  }

  const workLogGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.12, 2.8, 10));
  workLogGeo.rotateX(Math.PI / 2);
  const workLog = new THREE.Mesh(workLogGeo, mats.rawPineTimber);
  workLog.position.set(0, 0.82, 0);
  workLog.castShadow = true;
  sawStation.add(workLog);

  const spareLogGeo = trackGeo(new THREE.CylinderGeometry(0.09, 0.1, 2.5, 8));
  spareLogGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < 3; i++) {
    const sl = new THREE.Mesh(spareLogGeo, mats.rawPineTimber);
    sl.position.set(-1.15 + (i % 2) * 0.22, 0.1 + Math.floor(i / 2) * 0.18, 0.1);
    sl.castShadow = true;
    sawStation.add(sl);
  }

  const sawdustGeo = trackGeo(new THREE.ConeGeometry(0.42, 0.11, 12));
  const sawdust = new THREE.Mesh(sawdustGeo, mats.strawHat);
  sawdust.position.set(0, 0.055, 0);
  sawStation.add(sawdust);

  const carp1 = createCraftsman(mats, trackGeo, mats.clothIndigo, 'straw');
  group.add(carp1.root);

  const carp2 = createCraftsman(mats, trackGeo, mats.clothOchre, 'cap');
  group.add(carp2.root);

  const bowSaw = new THREE.Group();
  bowSaw.position.set(0, 0.96, 0);
  sawStation.add(bowSaw);
  const bladeGeo = trackGeo(new THREE.BoxGeometry(1.1, 0.045, 0.01));
  const blade = new THREE.Mesh(bladeGeo, mats.steelBlade);
  bowSaw.add(blade);
  const handleGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.36, 0.05));
  for (const sx of [-0.52, 0.52]) {
    const h = new THREE.Mesh(handleGeo, mats.darkTimber);
    h.position.set(sx, 0.14, 0);
    bowSaw.add(h);
  }
  const crossBarGeo = trackGeo(new THREE.BoxGeometry(1.08, 0.045, 0.045));
  const crossBar = new THREE.Mesh(crossBarGeo, mats.darkTimber);
  crossBar.position.set(0, 0.3, 0);
  bowSaw.add(crossBar);

  const carpPostGeo = trackGeo(new THREE.CylinderGeometry(0.045, 0.055, 2.3, 6));
  const carpPost = new THREE.Mesh(carpPostGeo, mats.rawPineTimber);
  carpPost.position.set(-1.35, 1.15, -1.1);
  carpPost.castShadow = true;
  sawStation.add(carpPost);

  const carpLantern = buildSiteWorkLantern(mats, trackGeo);
  carpLantern.position.set(-1.15, 2.18, -1.1);
  sawStation.add(carpLantern);

  // =========================================================================
  // 5. MASTER ARCHITECT / FOREMAN (大木作工頭) WITH BLUEPRINT SCROLL
  // =========================================================================
  const master = createCraftsman(mats, trackGeo, mats.clothSlate, 'cap');
  group.add(master.root);

  const scrollGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.02, 0.28));
  const scroll = new THREE.Mesh(scrollGeo, mats.scrollPaper);
  scroll.position.set(0, -0.26, 0.08);
  scroll.rotation.x = 0.3;
  master.leftForearm.add(scroll);

  // =========================================================================
  // 6. ROOF TILER, SCAFFOLD MASON & EAVE PAINTER
  // =========================================================================
  const roofTiler = createCraftsman(mats, trackGeo, mats.clothOchre, 'straw');
  group.add(roofTiler.root);

  const trowelGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.018, 0.22));
  const trowel = new THREE.Mesh(trowelGeo, mats.steelBlade);
  trowel.position.set(0, -0.25, 0.1);
  roofTiler.rightForearm.add(trowel);

  const spareTileGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.35, 6));
  spareTileGeo.rotateZ(Math.PI / 2);
  for (let i = 0; i < 6; i++) {
    const st = new THREE.Mesh(spareTileGeo, mats.roofTile);
    st.position.set(8.75 + (i % 2) * 0.15, 4.46 + Math.floor(i / 2) * 0.11, 0.22);
    group.add(st);
  }

  const scaffoldMason = createCraftsman(mats, trackGeo, mats.clothIndigo, 'headband');
  group.add(scaffoldMason.root);

  const masonTrowel = new THREE.Mesh(trowelGeo, mats.steelBlade);
  masonTrowel.position.set(0, -0.25, 0.1);
  scaffoldMason.rightForearm.add(masonTrowel);

  const eavePainter = createCraftsman(mats, trackGeo, mats.clothSlate, 'cap');
  group.add(eavePainter.root);

  const brushGeo = trackGeo(new THREE.CylinderGeometry(0.02, 0.015, 0.28, 6));
  const brush = new THREE.Mesh(brushGeo, mats.rawPineTimber);
  brush.position.set(0, -0.26, 0.08);
  brush.rotation.x = Math.PI / 2;
  eavePainter.rightForearm.add(brush);

  // =========================================================================
  // 7. WALKING TIMBER BEARERS (抬木工兩人) IN INNER COURTYARD
  // =========================================================================
  const bearerPair = new THREE.Group();
  bearerPair.position.set(2.8, 0.08, 1.2);
  group.add(bearerPair);

  const bearerFront = createCraftsman(mats, trackGeo, mats.clothOchre, 'headband');
  group.add(bearerFront.root);

  const bearerBack = createCraftsman(mats, trackGeo, mats.clothIndigo, 'straw');
  group.add(bearerBack.root);

  const carriedBeamGeo = trackGeo(new THREE.CylinderGeometry(0.09, 0.1, 3.3, 8));
  carriedBeamGeo.rotateX(Math.PI / 2);
  const carriedBeam = new THREE.Mesh(carriedBeamGeo, mats.rawPineTimber);
  carriedBeam.position.set(0.24, 1.38, 0);
  carriedBeam.castShadow = true;
  bearerPair.add(carriedBeam);

  // =========================================================================
  // 8. OUTER COURTYARD BRICK STACKS & WHEELBARROW WORKER (獨輪車搬磚工)
  // =========================================================================
  const brickCount = 48;
  const singleBrickGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.1, 0.12));
  const brickStackInst = new THREE.InstancedMesh(singleBrickGeo, mats.greyBrick, brickCount);
  brickStackInst.castShadow = true;
  brickStackInst.receiveShadow = true;
  const bDummy = new THREE.Object3D();
  let bIdx = 0;
  for (let layer = 0; layer < 4; layer++) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        bDummy.position.set(
          6.0 + c * 0.27 + (layer % 2) * 0.04,
          0.08 + 0.05 + layer * 0.105,
          13.65 + r * 0.15,
        );
        bDummy.rotation.set(0, (layer % 2) * 0.04, 0);
        bDummy.updateMatrix();
        brickStackInst.setMatrixAt(bIdx++, bDummy.matrix);
      }
    }
  }
  brickStackInst.instanceMatrix.needsUpdate = true;
  brickStackInst.computeBoundingSphere();
  group.add(brickStackInst);

  const brickStacker = createCraftsman(mats, trackGeo, mats.clothSlate, 'straw');
  group.add(brickStacker.root);

  const handBrick = new THREE.Mesh(singleBrickGeo, mats.greyBrick);
  handBrick.position.set(0, -0.25, 0.08);
  brickStacker.rightForearm.add(handBrick);

  const barrowGroup = new THREE.Group();
  barrowGroup.position.set(3.8, 0.08, 12.4);
  group.add(barrowGroup);

  const barrowWorker = createCraftsman(mats, trackGeo, mats.clothIndigo, 'straw');
  group.add(barrowWorker.root);

  const wheelRimGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.07, 12));
  wheelRimGeo.rotateZ(Math.PI / 2);
  const barrowWheel = new THREE.Mesh(wheelRimGeo, mats.darkTimber);
  barrowWheel.position.set(0, 0.32, 0.32);
  barrowWheel.castShadow = true;
  barrowGroup.add(barrowWheel);

  const barrowBedGeo = trackGeo(new THREE.BoxGeometry(0.62, 0.12, 0.95));
  const barrowBed = new THREE.Mesh(barrowBedGeo, mats.rawPineTimber);
  barrowBed.position.set(0, 0.48, 0.15);
  barrowBed.castShadow = true;
  barrowGroup.add(barrowBed);

  const handleBarGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.06, 1.4));
  for (const sx of [-0.26, 0.26]) {
    const hb = new THREE.Mesh(handleBarGeo, mats.rawPineTimber);
    hb.position.set(sx, 0.56, -0.25);
    hb.rotation.x = -0.14;
    barrowGroup.add(hb);
  }
  const loadGeo = trackGeo(new THREE.BoxGeometry(0.48, 0.24, 0.62));
  const load = new THREE.Mesh(loadGeo, mats.greyBrick);
  load.position.set(0, 0.66, 0.18);
  barrowGroup.add(load);

  mergeStaticMeshesByMaterial(hoistGroup, {
    skip: new Set<THREE.Object3D>([pulleyWheel, cablePivot]),
    trackGeo,
  });
  mergeStaticMeshesByMaterial(sawStation, {
    skip: new Set<THREE.Object3D>([bowSaw, carpLantern]),
    trackGeo,
  });
  mergeStaticMeshesByMaterial(carpLantern, { trackGeo });
  mergeStaticMeshesByMaterial(eastWorkLantern, { trackGeo });
  mergeStaticMeshesByMaterial(zhengWorkLantern, { trackGeo });
  mergeStaticMeshesByMaterial(barrowGroup, {
    skip: new Set<THREE.Object3D>([barrowWheel]),
    trackGeo,
  });

  for (const workerRig of [
    hoistWorker,
    carp1,
    carp2,
    master,
    roofTiler,
    scaffoldMason,
    eavePainter,
    bearerFront,
    bearerBack,
    brickStacker,
    barrowWorker,
  ]) {
    optimizeCraftsmanRig(workerRig, undefined, trackGeo);
  }

  mergeStaticMeshesByMaterial(group, {
    skip: new Set<THREE.Object3D>([
      eastScaffold,
      eastWorkLantern,
      zhengScaffold,
      zhengWorkLantern,
      hoistGroup,
      sawStation,
      bearerPair,
      brickStackInst,
      barrowGroup,
      hoistWorker.root,
      carp1.root,
      carp2.root,
      master.root,
      roofTiler.root,
      scaffoldMason.root,
      eavePainter.root,
      bearerFront.root,
      bearerBack.root,
      brickStacker.root,
      barrowWorker.root,
    ]),
    freezeMatrices: true,
    trackGeo,
  });

  // Site lantern glow is driven by emissive siteLanternGlow + palace lantern PointLights (zero extra PointLight shader cost)
  const siteLights: THREE.PointLight[] = [];

  // =========================================================================
  // 10. RETURN-TO-HALL WAYPOINTS (0 = resting inside Siheyuan, 1 = on station)
  // =========================================================================
  // West Xiangfang interior door: (-7.8, 0.5, -1.2)
  // West Erfang interior door: (-9.8, 0.5, -10.8)
  // Daozuo Fang interior door: (-4.2, 0.44, 13.4)
  const carp1Path: Pt3[] = [
    { x: -8.2, y: 0.46, z: -1.2 },
    { x: -6.8, y: 0.08, z: -0.6 },
    { x: -5.2, y: 0.08, z: 1.4 },
    { x: -4.35, y: 0.08, z: 2.6 },
  ];
  const carp2Path: Pt3[] = [
    { x: -8.2, y: 0.46, z: -1.2 },
    { x: -6.4, y: 0.08, z: -0.2 },
    { x: -4.2, y: 0.08, z: 1.8 },
    { x: -3.25, y: 0.08, z: 2.6 },
  ];
  const hoistPath: Pt3[] = [
    { x: -9.8, y: 0.48, z: -11.2 },
    { x: -6.0, y: 0.08, z: -7.5 },
    { x: 2.2, y: 0.08, z: -7.0 },
    { x: 5.55, y: 0.08, z: -7.2 },
  ];
  const masterPath: Pt3[] = [
    { x: -9.8, y: 0.48, z: -11.2 },
    { x: -5.5, y: 0.08, z: -7.5 },
    { x: -1.5, y: 0.12, z: -5.5 },
    { x: 1.35, y: 0.12, z: -4.35 },
  ];
  const eavePainterPath: Pt3[] = [
    { x: -9.8, y: 0.48, z: -11.2 },
    { x: -6.6, y: 0.08, z: -8.8 },
    { x: -3.5, y: 0.08, z: -7.4 },
    { x: -4.65, y: 3.11, z: -8.55 },
  ];
  const scaffoldMasonPath: Pt3[] = [
    { x: -8.2, y: 0.46, z: -1.2 },
    { x: -3.0, y: 0.08, z: -1.2 },
    { x: 4.5, y: 0.08, z: 1.5 },
    { x: 6.3, y: 2.79, z: -1.65 },
  ];
  const roofTilerPath: Pt3[] = [
    { x: -8.2, y: 0.46, z: -1.2 },
    { x: -2.5, y: 0.08, z: -0.5 },
    { x: 4.6, y: 0.08, z: 2.2 },
    { x: 8.45, y: 4.22, z: 1.15 },
  ];
  const brickStackerPath: Pt3[] = [
    { x: -4.2, y: 0.44, z: 13.8 },
    { x: 0.5, y: 0.08, z: 13.2 },
    { x: 4.0, y: 0.08, z: 13.8 },
    { x: 5.35, y: 0.08, z: 13.8 },
  ];
  const barrowWorkerPath: Pt3[] = [
    { x: -4.2, y: 0.44, z: 13.8 },
    { x: -1.0, y: 0.08, z: 13.0 },
    { x: 2.2, y: 0.08, z: 12.6 },
  ];
  const bearerHome: Pt3 = { x: -8.2, y: 0.46, z: -1.2 };

  // Start mostly emerged in the morning so initial load shows life immediately
  let crewProgress = 0.88;
  let workClock = 0;
  let walkClock = 0;

  const update = (elapsedSec: number, deltaSec: number, isWorking: boolean) => {
    const dt = Math.min(deltaSec, 0.1);
    const prevProgress = crewProgress;
    const speed = 0.28; // ~3.5s smooth commute from courtyard halls to stations

    if (isWorking) {
      crewProgress = Math.min(1, crewProgress + speed * dt);
      if (crewProgress >= 0.999) {
        workClock += dt;
      }
    } else {
      crewProgress = Math.max(0, crewProgress - speed * dt);
    }

    const walking = crewProgress > 0.001 && crewProgress < 0.999;
    if (walking) {
      walkClock += dt;
    }
    const dirSign = crewProgress >= prevProgress ? 1 : -1;
    const insideVisible = crewProgress > 0.05;

    // ---------------------------------------------------------------------
    // Helper to position commuting ground/scaffold craftsmen
    // ---------------------------------------------------------------------
    const positionCommuter = (
      rig: CraftsmanRig,
      path: Pt3[],
      phase: number,
      workYaw: number,
    ) => {
      rig.root.visible = insideVisible;
      if (!insideVisible) return false;
      if (crewProgress < 0.999) {
        samplePolyline(path, crewProgress, _crewPos, _crewTan);
        rig.root.position.copy(_crewPos);
        rig.root.rotation.y = Math.atan2(_crewTan.x * dirSign, _crewTan.z * dirSign);
        applyWalkStride(rig, elapsedSec, phase);
        return false;
      }
      const last = path[path.length - 1];
      rig.root.position.set(last.x, last.y, last.z);
      rig.root.rotation.y = workYaw;
      rig.leftLeg.rotation.x = 0;
      rig.rightLeg.rotation.x = 0;
      rig.hips.position.y = 0.84;
      return true;
    };

    // A. Carpenters sawing back-and-forth
    const carp1Working = positionCommuter(carp1, carp1Path, 0.2, Math.PI / 2);
    const carp2Working = positionCommuter(carp2, carp2Path, 1.5, -Math.PI / 2);
    if (carp1Working && carp2Working) {
      const sawWave = Math.sin(workClock * 4.2);
      bowSaw.position.x = sawWave * 0.22;
      bowSaw.position.y = 0.96 + Math.abs(sawWave) * 0.025;

      carp1.torso.rotation.x = 0.22 + sawWave * 0.14;
      carp1.rightArm.rotation.x = -0.78 - sawWave * 0.36;
      carp1.leftArm.rotation.x = -0.78 - sawWave * 0.36;
      carp1.rightForearm.rotation.x = -0.35 + sawWave * 0.18;
      carp1.leftForearm.rotation.x = -0.35 + sawWave * 0.18;

      carp2.torso.rotation.x = 0.22 - sawWave * 0.14;
      carp2.rightArm.rotation.x = -0.78 + sawWave * 0.36;
      carp2.leftArm.rotation.x = -0.78 + sawWave * 0.36;
      carp2.rightForearm.rotation.x = -0.35 - sawWave * 0.18;
      carp2.leftForearm.rotation.x = -0.35 - sawWave * 0.18;
    } else {
      bowSaw.position.set(0, 0.96, 0);
    }

    // B. Pulley Hoist Operator
    if (positionCommuter(hoistWorker, hoistPath, 0.7, -0.7)) {
      const hoistPhase = (Math.sin(workClock * 0.95) + 1) * 0.5;
      const ropeLen = 1.6 + hoistPhase * 1.45;
      cableMesh.scale.y = ropeLen;
      cableMesh.position.y = -ropeLen / 2;
      slungBeamGroup.position.y = -ropeLen;
      slungBeamGroup.rotation.y = Math.sin(workClock * 0.8) * 0.08;
      pulleyWheel.rotation.x = hoistPhase * Math.PI * 3;

      const pullWave = Math.sin(workClock * 2.8);
      hoistWorker.torso.rotation.x = 0.12 + pullWave * 0.1;
      hoistWorker.rightArm.rotation.x = -1.25 + pullWave * 0.35;
      hoistWorker.leftArm.rotation.x = -1.1 - pullWave * 0.35;
    }

    // C. Master Architect inspecting eaves
    if (positionCommuter(master, masterPath, 2.1, Math.PI - 0.25)) {
      master.head.rotation.x = -0.24 + Math.sin(workClock * 1.1) * 0.06;
      master.head.rotation.y = Math.sin(workClock * 0.7) * 0.22;
      master.leftArm.rotation.x = -0.65;
      master.leftForearm.rotation.x = -0.55;
      master.rightArm.rotation.x = -0.95 + Math.sin(workClock * 1.9) * 0.22;
      master.rightArm.rotation.z = -0.18;
    }

    // D. Roof Tiler, Scaffold Mason & Eave Painter
    if (positionCommuter(roofTiler, roofTilerPath, 1.1, -Math.PI / 2)) {
      const tileWave = Math.sin(workClock * 3.1);
      roofTiler.hips.position.y = 0.68;
      roofTiler.leftLeg.rotation.x = -0.7;
      roofTiler.rightLeg.rotation.x = -0.85;
      roofTiler.torso.rotation.x = 0.45 + tileWave * 0.12;
      roofTiler.rightArm.rotation.x = -1.0 + tileWave * 0.42;
      roofTiler.leftArm.rotation.x = -0.75;
    }

    if (positionCommuter(scaffoldMason, scaffoldMasonPath, 2.6, Math.PI / 2)) {
      const masonWave = Math.sin(workClock * 4.8);
      scaffoldMason.torso.rotation.y = Math.sin(workClock * 1.3) * 0.18;
      scaffoldMason.rightArm.rotation.x = -1.15 + masonWave * 0.25;
      scaffoldMason.rightArm.rotation.z = -0.15 + Math.cos(workClock * 4.8) * 0.22;
      scaffoldMason.leftArm.rotation.x = -0.45;
    }

    if (positionCommuter(eavePainter, eavePainterPath, 0.5, Math.PI)) {
      const paintWave = Math.sin(workClock * 3.4);
      eavePainter.head.rotation.x = -0.18;
      eavePainter.rightArm.rotation.x = -1.65 + paintWave * 0.28;
      eavePainter.rightArm.rotation.z = -0.12 + Math.cos(workClock * 1.7) * 0.18;
      eavePainter.leftArm.rotation.x = -0.6;
    }

    // E. Two Walking Timber Bearers (carry beam when working; set beam down & walk into West Xiangfang when resting)
    bearerFront.root.visible = insideVisible;
    bearerBack.root.visible = insideVisible;
    if (crewProgress >= 0.999) {
      const walkCycle = workClock * 0.52;
      const walkPingPong = Math.sin(walkCycle);
      const walkDir = Math.cos(walkCycle) >= 0 ? 1 : -1;
      const pairZ = 2.5 + walkPingPong * 2.1;
      const pairRot = walkDir > 0 ? 0 : Math.PI;
      bearerPair.position.set(2.8, 0.08, pairZ);
      bearerPair.rotation.y = pairRot;
      carriedBeam.position.set(0.24, 1.38, 0);

      const fwd = walkDir > 0 ? 1 : -1;
      bearerFront.root.position.set(2.8, 0.08, pairZ - 1.25 * fwd);
      bearerFront.root.rotation.y = pairRot;
      bearerBack.root.position.set(2.8, 0.08, pairZ + 1.25 * fwd);
      bearerBack.root.rotation.y = pairRot;

      const stride = workClock * 5.2;
      const stepA = Math.sin(stride) * 0.48;
      const stepB = Math.sin(stride + 0.5) * 0.48;
      bearerFront.leftLeg.rotation.x = stepA;
      bearerFront.rightLeg.rotation.x = -stepA;
      bearerFront.hips.position.y = 0.84 + Math.abs(Math.sin(stride)) * 0.035;
      bearerFront.rightArm.rotation.x = -0.42;
      bearerFront.rightArm.rotation.z = -0.35;
      bearerFront.leftArm.rotation.x = 0.25 * Math.sin(stride);

      bearerBack.leftLeg.rotation.x = stepB;
      bearerBack.rightLeg.rotation.x = -stepB;
      bearerBack.hips.position.y = 0.84 + Math.abs(Math.sin(stride + 0.5)) * 0.035;
      bearerBack.rightArm.rotation.x = -0.42;
      bearerBack.rightArm.rotation.z = -0.35;
      bearerBack.leftArm.rotation.x = 0.25 * Math.sin(stride + 0.5);
    } else {
      // Set beam down neatly on the ground while bearers walk inside
      bearerPair.position.set(2.8, 0.08, 2.5);
      bearerPair.rotation.y = 0;
      carriedBeam.position.set(0.24, 0.1, 0);

      if (insideVisible) {
        const bx1 = THREE.MathUtils.lerp(bearerHome.x, 2.8, crewProgress);
        const by1 = THREE.MathUtils.lerp(bearerHome.y, 0.08, crewProgress);
        const bz1 = THREE.MathUtils.lerp(bearerHome.z, 1.25, crewProgress);
        const bx2 = THREE.MathUtils.lerp(bearerHome.x, 2.8, crewProgress);
        const bz2 = THREE.MathUtils.lerp(bearerHome.z, 3.75, crewProgress);
        const yaw1 = Math.atan2((2.8 - bearerHome.x) * dirSign, (1.25 - bearerHome.z) * dirSign);
        const yaw2 = Math.atan2((2.8 - bearerHome.x) * dirSign, (3.75 - bearerHome.z) * dirSign);

        bearerFront.root.position.set(bx1, by1, bz1);
        bearerFront.root.rotation.y = yaw1;
        applyWalkStride(bearerFront, elapsedSec, 0.3);

        bearerBack.root.position.set(bx2, by1, bz2);
        bearerBack.root.rotation.y = yaw2;
        applyWalkStride(bearerBack, elapsedSec, 1.7);
      }
    }

    // F. Brick Stacker
    if (positionCommuter(brickStacker, brickStackerPath, 1.9, Math.PI / 2)) {
      const stackWave = Math.sin(workClock * 2.4);
      brickStacker.torso.rotation.x = 0.22 + stackWave * 0.22;
      brickStacker.rightArm.rotation.x = -0.75 + stackWave * 0.4;
      brickStacker.leftArm.rotation.x = -0.65 + stackWave * 0.35;
    }

    // G. Wheelbarrow Worker (parks wheelbarrow at outer courtyard & walks into Daozuo Fang when not working)
    barrowWorker.root.visible = insideVisible;
    if (crewProgress >= 0.999) {
      const wbCycle = workClock * 0.42;
      const wbPos = Math.sin(wbCycle);
      const wbDir = Math.cos(wbCycle) >= 0 ? 1 : -1;
      const barrowX = 3.2 + wbPos * 2.1;
      const barrowRot = wbDir > 0 ? Math.PI / 2 : -Math.PI / 2;
      barrowGroup.position.set(barrowX, 0.08, 12.4);
      barrowGroup.rotation.y = barrowRot;
      barrowWheel.rotation.x = (wbPos * 2.1) / 0.32;

      barrowWorker.root.position.set(barrowX - wbDir * 0.95, 0.08, 12.4);
      barrowWorker.root.rotation.y = barrowRot;

      const wbStride = workClock * 4.8;
      const wbStep = Math.sin(wbStride) * 0.45;
      barrowWorker.leftLeg.rotation.x = wbStep;
      barrowWorker.rightLeg.rotation.x = -wbStep;
      barrowWorker.torso.rotation.x = 0.24;
      barrowWorker.leftArm.rotation.x = -0.62;
      barrowWorker.rightArm.rotation.x = -0.62;
      barrowWorker.hips.position.y = 0.84 + Math.abs(Math.sin(wbStride)) * 0.03;
    } else {
      barrowGroup.position.set(3.2, 0.08, 12.4);
      barrowGroup.rotation.y = Math.PI / 2;
      if (insideVisible) {
        samplePolyline(barrowWorkerPath, crewProgress, _crewPos, _crewTan);
        barrowWorker.root.position.copy(_crewPos);
        barrowWorker.root.rotation.y = Math.atan2(
          _crewTan.x * dirSign,
          _crewTan.z * dirSign,
        );
        applyWalkStride(barrowWorker, elapsedSec, 2.3);
      }
    }
  };

  return {
    group,
    siteLights,
    postOptimizeMerge: () => {
      mergeStaticMeshesByMaterial(hoistGroup, {
        skip: new Set<THREE.Object3D>([pulleyWheel, cablePivot]),
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(sawStation, {
        skip: new Set<THREE.Object3D>([bowSaw, carpLantern]),
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(carpLantern, { bakeFlatColors: true, trackGeo });
      mergeStaticMeshesByMaterial(eastWorkLantern, { bakeFlatColors: true, trackGeo });
      mergeStaticMeshesByMaterial(zhengWorkLantern, { bakeFlatColors: true, trackGeo });
      mergeStaticMeshesByMaterial(barrowGroup, {
        skip: new Set<THREE.Object3D>([barrowWheel]),
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(group, {
        skip: new Set<THREE.Object3D>([
          eastScaffold,
          eastWorkLantern,
          zhengScaffold,
          zhengWorkLantern,
          hoistGroup,
          sawStation,
          bearerPair,
          brickStackInst,
          barrowGroup,
          hoistWorker.root,
          carp1.root,
          carp2.root,
          master.root,
          roofTiler.root,
          scaffoldMason.root,
          eavePainter.root,
          bearerFront.root,
          bearerBack.root,
          brickStacker.root,
          barrowWorker.root,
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
