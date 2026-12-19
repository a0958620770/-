import * as THREE from 'three';
import {
  computeNanjingGateWaypoint,
  resolveCircleVsWorld,
  sampleMoatBridgeFloorY,
  WorldColliderBox,
} from './collisionPhysics';
import { CraftsmanRig, createCraftsman } from './constructionCrew';
import { enhanceClothMaterial, SiheyuanMaterials } from './materials';
import { createHoistedFlagGeometry, updateHoistedFlagWave } from './flagAnimation';
import { mergeStaticMeshesByMaterial, optimizeCraftsmanRig } from './meshOptimizer';

export const HOSPITAL_LOCAL_X = 13.75;
export const HOSPITAL_LOCAL_Z = -4.8;
export const HOSPITAL_X = -1.5 + HOSPITAL_LOCAL_X;
export const HOSPITAL_Z = -22.0 + HOSPITAL_LOCAL_Z;

export interface PatientQueryResult {
  kind: 'regular' | 'police';
  idx: number;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  dist: number;
}

export interface HospitalStatusSnapshot {
  activeMedics: number;
  carryingCount: number;
  treatingCount: number;
  rescueCount: number;
  revivalCount: number;
}

export interface FieldHospitalHandle {
  group: THREE.Group;
  getRescueCount: () => number;
  getActiveMedicsCount: () => number;
  getHospitalStatus: () => HospitalStatusSnapshot;
  postOptimizeMerge: () => void;
  syncDynamicMatrices: () => void;
  update: (
    elapsedSec: number,
    deltaSec: number,
    isOnFire: boolean,
    medicSurgeNonce: number,
    findPatient: (
      fromX: number,
      fromZ: number,
      isClaimed: (kind: 'regular' | 'police', idx: number) => boolean,
    ) => PatientQueryResult | null,
    getPatientPos: (
      kind: 'regular' | 'police',
      idx: number,
      out: { x: number; z: number; hp: number; maxHp: number; alive: boolean },
    ) => boolean,
    setPatientCarried: (kind: 'regular' | 'police', idx: number, carried: boolean) => void,
    treatPatient: (
      kind: 'regular' | 'police',
      idx: number,
      healAmount: number,
      allowRevive: boolean,
      respawnX?: number,
      respawnZ?: number,
    ) => boolean,
    applyHospitalAuraHeal: (centerX: number, centerZ: number, radius: number, healHp: number) => void,
    njGateZ?: number,
    nanjingProgress?: number,
    siheyuanVisible?: boolean,
    gateOpen?: boolean,
    worldColliders?: WorldColliderBox[],
    worldColliderCount?: number,
  ) => void;
  dispose: () => void;
}

interface MedicUnit {
  rig: CraftsmanRig;
  medkit: THREE.Group;
  stretcherGroup: THREE.Group;
  carriedUniformMesh: THREE.Mesh;
  homeOffsetX: number;
  homeOffsetZ: number;
  cotOffsetX: number;
  cotOffsetZ: number;
  homeX: number;
  homeZ: number;
  cotX: number;
  cotZ: number;
  curX: number;
  curY: number;
  curZ: number;
  curYaw: number;
  state: 'idle' | 'dispatch' | 'loading' | 'carrying' | 'hospital_treat' | 'treating' | 'returning';
  targetKind: 'none' | 'regular' | 'police';
  targetIdx: number;
  treatTimer: number;
  phase: number;
  walkPhase: number;
  wasMoving: boolean;
}

interface HealPulseEffect {
  active: boolean;
  ring: THREE.Mesh;
  crossGroup: THREE.Group;
  age: number;
  duration: number;
  x: number;
  z: number;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function createRedCrossTexture(withLabel = false): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f6f3eb';
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = '#c8bfb0';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 240, 240);

    // Crisp crimson Red Cross emblem
    ctx.fillStyle = '#c81d25';
    const cy = withLabel ? 104 : 128;
    const armLen = withLabel ? 108 : 136;
    const armThick = withLabel ? 38 : 46;
    ctx.fillRect(128 - armThick / 2, cy - armLen / 2, armThick, armLen);
    ctx.fillRect(128 - armLen / 2, cy - armThick / 2, armLen, armThick);

    if (withLabel) {
      ctx.fillStyle = '#1f2937';
      ctx.font = 'bold 42px "Noto Serif TC", "Songti TC", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('戰 地 醫 院', 128, 212);
      // Reinforced hoist canvas heading & twin brass grommets + cloth grain
      ctx.strokeStyle = 'rgba(0,0,0,0.035)';
      ctx.lineWidth = 1;
      for (let x = 14; x < 256; x += 4) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, 256);
        ctx.stroke();
      }
      ctx.fillStyle = '#e5dfd0';
      ctx.fillRect(0, 0, 12, 256);
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(12, 0, 2, 256);
      for (const gy of [36, 220]) {
        ctx.fillStyle = '#8b6a21';
        ctx.beginPath();
        ctx.arc(6, gy, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#dfc16c';
        ctx.beginPath();
        ctx.arc(6, gy, 3.0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createHospitalPlaqueTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 144;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f4f0e4';
    ctx.fillRect(0, 0, 512, 144);
    ctx.strokeStyle = '#b91c1c';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 496, 128);

    // Flanking Red Cross emblems
    ctx.fillStyle = '#c81d25';
    for (const cx of [58, 454]) {
      ctx.fillRect(cx - 10, 42, 20, 60);
      ctx.fillRect(cx - 30, 62, 60, 20);
    }

    ctx.fillStyle = '#1d2430';
    ctx.font = 'bold 54px "Noto Serif TC", "Songti TC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('國軍戰地醫院', 256, 74);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds the Nationalist Army Field Hospital (國軍戰地野戰醫院) + 4 Active Battlefield Medics (戰地衛生兵).
 * Medics sprint out onto the battlefield to stabilize, heal, and revive wounded/fallen Regular Army & Police units!
 */
export function buildFieldHospitalSystem(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
): FieldHospitalHandle {
  const group = new THREE.Group();
  const customTextures: THREE.Texture[] = [];

  const redCrossTex = createRedCrossTexture(false);
  const redCrossFlagTex = createRedCrossTexture(true);
  const plaqueTex = createHospitalPlaqueTexture();
  customTextures.push(redCrossTex, redCrossFlagTex, plaqueTex);

  // Materials
  const tentCanvasMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb9b092,
      roughness: 0.9,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
  );
  const tentRoofMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd5ccb2,
      roughness: 0.86,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
  );
  const whiteLinenMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf4f2ec,
      roughness: 0.82,
      metalness: 0.02,
    }),
  );
  const blanketMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6b7760,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );
  const redCrossPanelMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: redCrossTex,
      roughness: 0.65,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
  );
  const redCrossFlagMat = trackMat(
    enhanceClothMaterial(
      new THREE.MeshPhysicalMaterial({
        map: redCrossFlagTex,
        normalMap: mats.kmtFlag.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: mats.kmtFlag.roughnessMap,
        roughness: 1.0,
        metalness: 0.0,
        sheen: 0.58,
        sheenRoughness: 0.72,
        sheenColor: new THREE.Color(0xfff5ea),
        side: THREE.DoubleSide,
      }),
    ),
  );
  const plaqueMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: plaqueTex,
      roughness: 0.45,
      metalness: 0.1,
    }),
  );
  const crimsonCrossMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.45,
      metalness: 0.1,
    }),
  );
  const medicUniformMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x868a6a,
      roughness: 0.86,
      metalness: 0.04,
    }),
  );
  const medicHelmetMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf1eee6,
      roughness: 0.5,
      metalness: 0.18,
    }),
  );
  const medCrateMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x566448,
      roughness: 0.84,
      metalness: 0.08,
    }),
  );
  const healGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const healCrossMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x6ee7b7,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    }),
  );

  // =========================================================================
  // 1. COMPOSITE 3D FIELD HOSPITAL TENT COMPOUND INSIDE NANJING CITY
  //    (localX = +13.75, localZ = -4.80 relative to Nanjing Gate, opening West)
  // =========================================================================
  const campRoot = new THREE.Group();
  campRoot.position.set(HOSPITAL_X, 0.02, HOSPITAL_Z);
  campRoot.rotation.y = -Math.PI * 0.5; // Entrance faces -X (West into Nanjing Inner Courtyard!)
  campRoot.scale.setScalar(0.72);
  group.add(campRoot);

  // Compacted stone & timber medical triage platform
  const padGeo = trackGeo(new THREE.BoxGeometry(8.6, 0.08, 7.6));
  const padMesh = new THREE.Mesh(padGeo, mats.stonePlinth);
  padMesh.position.set(0, 0.04, 0);
  padMesh.receiveShadow = true;
  campRoot.add(padMesh);

  // Protective sandbag ring around the rear & flanks of the tent
  const bagGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.24, 0.34));
  for (let b = 0; b < 11; b++) {
    const bx = -3.4 + b * 0.68;
    const bag = new THREE.Mesh(bagGeo, mats.scrollPaper);
    bag.position.set(bx, 0.18, -3.45);
    campRoot.add(bag);
  }
  for (const side of [-1, 1]) {
    for (let b = 0; b < 8; b++) {
      const bz = -3.1 + b * 0.72;
      const bag = new THREE.Mesh(bagGeo, mats.scrollPaper);
      bag.position.set(side * 4.05, 0.18, bz);
      bag.rotation.y = Math.PI / 2;
      campRoot.add(bag);
    }
  }

  // Tent Timber Frame Poles
  const cornerPoleGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.065, 2.25, 7));
  const ridgePoleGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.07, 3.65, 8));
  for (const sx of [-3.1, 0, 3.1]) {
    for (const sz of [-2.3, 2.3]) {
      const pole = new THREE.Mesh(cornerPoleGeo, mats.darkTimber);
      pole.position.set(sx, 1.16, sz);
      pole.castShadow = true;
      campRoot.add(pole);
    }
  }
  for (const sx of [-3.1, 3.1]) {
    const rPole = new THREE.Mesh(ridgePoleGeo, mats.darkTimber);
    rPole.position.set(sx, 1.86, 0);
    campRoot.add(rPole);
  }
  const topBeam = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 6.6, 8)),
    mats.darkTimber,
  );
  topBeam.rotation.z = Math.PI / 2;
  topBeam.position.set(0, 3.52, 0);
  campRoot.add(topBeam);

  // Pitched A-Frame Canvas Roof Slopes (2 broad pitched slopes)
  const roofSlopeGeo = trackGeo(new THREE.BoxGeometry(6.7, 0.07, 2.95));
  for (const side of [-1, 1]) {
    const slope = new THREE.Mesh(roofSlopeGeo, tentRoofMat);
    slope.position.set(0, 2.84, side * 1.25);
    slope.rotation.x = side * 0.54;
    slope.castShadow = true;
    slope.receiveShadow = true;
    campRoot.add(slope);

    // Large crisp Red Cross roof emblem panel on BOTH roof slopes (visible from bird's-eye view!)
    const rcRoof = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(1.72, 1.72)),
      redCrossPanelMat,
    );
    rcRoof.position.set(0, 2.93, side * 1.28);
    rcRoof.rotation.x = -Math.PI / 2 + side * 0.54;
    campRoot.add(rcRoof);
  }

  // Rear & Side Canvas Tent Walls (front +Z is open archway so cots & doctors are clearly visible!)
  const backWall = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(6.3, 2.15, 0.08)),
    tentCanvasMat,
  );
  backWall.position.set(0, 1.15, -2.32);
  campRoot.add(backWall);

  const sideWallGeo = trackGeo(new THREE.BoxGeometry(0.08, 2.15, 4.65));
  for (const side of [-1, 1]) {
    const sw = new THREE.Mesh(sideWallGeo, tentCanvasMat);
    sw.position.set(side * 3.14, 1.15, 0);
    campRoot.add(sw);
  }

  // Front entrance rolled-back canopy flaps & "國軍戰地醫院" signboard
  const frontFlapGeo = trackGeo(new THREE.BoxGeometry(1.35, 2.15, 0.08));
  for (const side of [-1, 1]) {
    const flap = new THREE.Mesh(frontFlapGeo, tentCanvasMat);
    flap.position.set(side * 2.46, 1.15, 2.32);
    campRoot.add(flap);
  }
  const plaque = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.2, 0.88, 0.12)),
    plaqueMat,
  );
  plaque.position.set(0, 2.55, 2.42);
  campRoot.add(plaque);

  // 4 Field Hospital Cots / Stretchers inside the tent + 2 resting convalescent patients + IV stands
  const cotFrameGeo = trackGeo(new THREE.BoxGeometry(0.84, 0.1, 1.92));
  const cotLegGeo = trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.44, 6));
  const mattressGeo = trackGeo(new THREE.BoxGeometry(0.76, 0.14, 1.82));
  const pillowGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.12, 0.34));
  const blanketGeo = trackGeo(new THREE.BoxGeometry(0.78, 0.16, 1.15));
  const ivPoleGeo = trackGeo(new THREE.CylinderGeometry(0.014, 0.016, 1.65, 6));
  const ivBottleGeo = trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.18, 8));

  for (let c = 0; c < 4; c++) {
    const cx = -2.1 + c * 1.4;
    const cz = -0.85;
    const cot = new THREE.Group();
    cot.position.set(cx, 0.08, cz);

    const frame = new THREE.Mesh(cotFrameGeo, mats.darkTimber);
    frame.position.y = 0.44;
    cot.add(frame);
    for (const lx of [-0.36, 0.36]) {
      for (const lz of [-0.84, 0.84]) {
        const leg = new THREE.Mesh(cotLegGeo, mats.darkTimber);
        leg.position.set(lx, 0.22, lz);
        cot.add(leg);
      }
    }
    const mattress = new THREE.Mesh(mattressGeo, whiteLinenMat);
    mattress.position.y = 0.54;
    cot.add(mattress);

    const pillow = new THREE.Mesh(pillowGeo, whiteLinenMat);
    pillow.position.set(0, 0.64, -0.66);
    cot.add(pillow);

    const blanket = new THREE.Mesh(blanketGeo, blanketMat);
    blanket.position.set(0, 0.59, 0.25);
    cot.add(blanket);

    // Resting bandaged wounded soldier silhouette on cots 0 and 2
    if (c === 0 || c === 2) {
      const head = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.13, 8, 6)), mats.skinTone);
      head.position.set(0, 0.72, -0.58);
      cot.add(head);
      const bandage = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.136, 0.136, 0.09, 10)),
        whiteLinenMat,
      );
      bandage.position.set(0, 0.75, -0.58);
      cot.add(bandage);
    }

    if (c === 1 || c === 3) {
      const ivPole = new THREE.Mesh(ivPoleGeo, mats.steelBlade);
      ivPole.position.set(0.48, 0.85, -0.52);
      cot.add(ivPole);
      const bottle = new THREE.Mesh(ivBottleGeo, whiteLinenMat);
      bottle.position.set(0.42, 1.54, -0.52);
      cot.add(bottle);
    }

    campRoot.add(cot);
  }

  // Front Triage Medical Table & Stacked Red-Cross Supply Crates outside the entrance
  const tableTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.55, 0.08, 0.76)),
    mats.darkTimber,
  );
  tableTop.position.set(-1.95, 0.82, 1.65);
  campRoot.add(tableTop);
  const tableCloth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.48, 0.03, 0.72)),
    whiteLinenMat,
  );
  tableCloth.position.set(-1.95, 0.87, 1.65);
  campRoot.add(tableCloth);

  const crateGeo = trackGeo(new THREE.BoxGeometry(0.74, 0.44, 0.52));
  const crateBadgeGeo = trackGeo(new THREE.PlaneGeometry(0.32, 0.32));
  for (const [cx, cy, cz, ry] of [
    [2.15, 0.3, 2.85, 0.18],
    [2.85, 0.3, 2.65, -0.25],
    [2.35, 0.72, 2.78, 0.08],
  ]) {
    const cr = new THREE.Mesh(crateGeo, medCrateMat);
    cr.position.set(cx, cy, cz);
    cr.rotation.y = ry;
    campRoot.add(cr);
    const badge = new THREE.Mesh(crateBadgeGeo, redCrossPanelMat);
    badge.position.set(0, 0, 0.265);
    cr.add(badge);
  }

  // Stretcher Handcart / Field Ambulance Cart parked beside entrance
  const cartGroup = new THREE.Group();
  cartGroup.position.set(-3.1, 0.08, 2.95);
  cartGroup.rotation.y = 0.25;
  const cartBed = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.05, 0.14, 2.05)),
    mats.darkTimber,
  );
  cartBed.position.y = 0.54;
  cartGroup.add(cartBed);
  const cartCanvas = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.95, 0.12, 1.92)),
    whiteLinenMat,
  );
  cartCanvas.position.y = 0.65;
  cartGroup.add(cartCanvas);
  const wheelGeo = trackGeo(new THREE.CylinderGeometry(0.38, 0.38, 0.08, 12));
  wheelGeo.rotateZ(Math.PI / 2);
  for (const side of [-1, 1]) {
    const wheel = new THREE.Mesh(wheelGeo, mats.darkTimber);
    wheel.position.set(side * 0.58, 0.38, 0);
    cartGroup.add(wheel);
  }
  campRoot.add(cartGroup);

  // Tall Red Cross Hospital Flagpole beside the entrance
  const flagPole = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.04, 0.052, 5.2, 8)),
    mats.darkTimber,
  );
  flagPole.position.set(3.55, 2.64, 3.05);
  campRoot.add(flagPole);

  const flagFinial = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.09, 8, 6)),
    mats.deityGold,
  );
  flagFinial.position.set(3.55, 5.28, 3.05);
  campRoot.add(flagFinial);

  const hospitalFlagCloth = createHoistedFlagGeometry(1.65, 1.15, 12, 7);
  trackGeo(hospitalFlagCloth.geometry);
  const hospitalFlagMesh = new THREE.Mesh(
    hospitalFlagCloth.geometry,
    redCrossFlagMat,
  );
  hospitalFlagMesh.position.set(3.58, 4.55, 3.05);
  hospitalFlagMesh.castShadow = true;
  campRoot.add(hospitalFlagMesh);

  // Batch ~120 static tent, cot, sandbag, crate & cart meshes into ~10 draw calls (skip animated flag)
  mergeStaticMeshesByMaterial(campRoot, {
    skip: new Set<THREE.Object3D>([hospitalFlagMesh]),
    freezeMatrices: true,
    trackGeo,
  });

  // =========================================================================
  // 2. 4 ACTIVE BATTLEFIELD MEDICS (戰地衛生兵 — White Helmet + Red Cross Apron + Medkit)
  // =========================================================================
  const helmGeo = trackGeo(
    new THREE.SphereGeometry(0.15, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
  );
  const helmCrossVGeo = trackGeo(new THREE.BoxGeometry(0.028, 0.082, 0.018));
  const helmCrossHGeo = trackGeo(new THREE.BoxGeometry(0.082, 0.028, 0.018));
  const apronGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.44, 0.25));
  const armBandGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.068, 0.09, 8));
  const medBoxGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.18, 0.12));
  const medHandleGeo = trackGeo(new THREE.BoxGeometry(0.1, 0.04, 0.03));

  const stretcherPoleGeo = trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 1.92, 6));
  stretcherPoleGeo.rotateX(Math.PI / 2);
  const stretcherBedGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.045, 1.46));
  const carriedTorsoGeo = trackGeo(new THREE.BoxGeometry(0.36, 0.18, 0.62));
  const carriedLegsGeo = trackGeo(new THREE.BoxGeometry(0.3, 0.15, 0.56));
  const carriedHeadGeo = trackGeo(new THREE.SphereGeometry(0.125, 8, 6));
  const carriedBandageGeo = trackGeo(new THREE.CylinderGeometry(0.132, 0.132, 0.075, 8));
  const carriedKhakiMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x6b6f47, roughness: 0.85, metalness: 0.04 }),
  );
  const carriedPoliceMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x172b56, roughness: 0.78, metalness: 0.08 }),
  );

  // Offsets relative to hospital center (HOSPITAL_X, njGateZ + HOSPITAL_LOCAL_Z)
  // Entrance faces -X (West), cots sit inside around +0.35 local X
  const medicHomeOffsets: Array<[number, number, number, number, number]> = [
    [-3.15, -1.6, 0.35, -1.5, 0.2],
    [-3.25, -0.5, 0.35, -0.5, 1.4],
    [-3.25, 0.6, 0.35, 0.5, 2.7],
    [-3.15, 1.65, 0.35, 1.5, 4.1],
  ];

  const medics: MedicUnit[] = medicHomeOffsets.map(([ohx, ohz, ocotX, ocotZ, phase]) => {
    const hx = HOSPITAL_X + ohx;
    const hz = HOSPITAL_Z + ohz;
    const cotX = HOSPITAL_X + ocotX;
    const cotZ = HOSPITAL_Z + ocotZ;
    const rig = createCraftsman(mats, trackGeo, medicUniformMat, 'cap', false);

    // White Medical Steel Helmet with front Red Cross
    const helm = new THREE.Mesh(helmGeo, medicHelmetMat);
    helm.position.set(0, 0.17, 0);
    rig.head.add(helm);

    const hcv = new THREE.Mesh(helmCrossVGeo, crimsonCrossMat);
    hcv.position.set(0, 0.22, 0.148);
    rig.head.add(hcv);
    const hch = new THREE.Mesh(helmCrossHGeo, crimsonCrossMat);
    hch.position.set(0, 0.22, 0.148);
    rig.head.add(hch);

    // White Medical Triage Apron with prominent front & back Red Cross
    const apron = new THREE.Mesh(apronGeo, whiteLinenMat);
    apron.position.set(0, 0.24, 0);
    rig.torso.add(apron);

    for (const sz of [0.132, -0.132]) {
      const cv = new THREE.Mesh(helmCrossVGeo, crimsonCrossMat);
      cv.scale.set(1.4, 1.6, 1);
      cv.position.set(0, 0.29, sz);
      rig.torso.add(cv);
      const ch = new THREE.Mesh(helmCrossHGeo, crimsonCrossMat);
      ch.scale.set(1.4, 1.6, 1);
      ch.position.set(0, 0.29, sz);
      rig.torso.add(ch);
    }

    // White Medical Armband on left arm
    const band = new THREE.Mesh(armBandGeo, whiteLinenMat);
    band.position.set(0, -0.08, 0);
    rig.leftArm.add(band);

    // Red-Cross Emergency Medical Satchel carried in right hand
    const medkit = new THREE.Group();
    const mBox = new THREE.Mesh(medBoxGeo, whiteLinenMat);
    medkit.add(mBox);
    const mHandle = new THREE.Mesh(medHandleGeo, mats.darkTimber);
    mHandle.position.set(0, 0.11, 0);
    medkit.add(mHandle);
    for (const mz of [0.066, -0.066]) {
      const mv = new THREE.Mesh(helmCrossVGeo, crimsonCrossMat);
      mv.position.set(0, 0, mz);
      medkit.add(mv);
      const mh = new THREE.Mesh(helmCrossHGeo, crimsonCrossMat);
      mh.position.set(0, 0, mz);
      medkit.add(mh);
    }
    medkit.position.set(0, -0.26, 0.04);
    rig.rightForearm.add(medkit);

    // 3D Wooden Field Stretcher + Carried Fallen Soldier Body (visible when carrying corpse into Field Hospital!)
    const stretcherGroup = new THREE.Group();
    for (const sx of [-0.3, 0.3]) {
      const pole = new THREE.Mesh(stretcherPoleGeo, mats.rawPineTimber);
      pole.position.set(sx, 0, 0);
      stretcherGroup.add(pole);
    }
    const bed = new THREE.Mesh(stretcherBedGeo, whiteLinenMat);
    bed.position.set(0, 0.02, 0.02);
    stretcherGroup.add(bed);

    const carriedUniformMesh = new THREE.Mesh(carriedTorsoGeo, carriedKhakiMat);
    carriedUniformMesh.position.set(0, 0.13, -0.06);
    stretcherGroup.add(carriedUniformMesh);

    const carriedLegs = new THREE.Mesh(carriedLegsGeo, mats.clothPants);
    carriedLegs.position.set(0, 0.11, 0.48);
    stretcherGroup.add(carriedLegs);

    const carriedHead = new THREE.Mesh(carriedHeadGeo, mats.skinTone);
    carriedHead.position.set(0, 0.16, -0.52);
    stretcherGroup.add(carriedHead);

    const carriedBandage = new THREE.Mesh(carriedBandageGeo, whiteLinenMat);
    carriedBandage.position.set(0, 0.19, -0.52);
    stretcherGroup.add(carriedBandage);

    // Red Cross blanket emblem across carried soldier
    const bcv = new THREE.Mesh(helmCrossVGeo, crimsonCrossMat);
    bcv.rotation.x = Math.PI / 2;
    bcv.scale.set(1.6, 1.8, 1);
    bcv.position.set(0, 0.23, 0.04);
    stretcherGroup.add(bcv);
    const bch = new THREE.Mesh(helmCrossHGeo, crimsonCrossMat);
    bch.rotation.x = Math.PI / 2;
    bch.scale.set(1.6, 1.8, 1);
    bch.position.set(0, 0.23, 0.04);
    stretcherGroup.add(bch);

    stretcherGroup.position.set(0, 0.72, 1.05);
    stretcherGroup.visible = false;
    rig.root.add(stretcherGroup);

    // Batch medic helmet/apron crosses, medkit crosses & stretcher parts (preserving carriedUniformMesh material swap)
    mergeStaticMeshesByMaterial(medkit, { trackGeo });
    mergeStaticMeshesByMaterial(stretcherGroup, {
      skip: new Set<THREE.Object3D>([carriedUniformMesh]),
      trackGeo,
    });
    optimizeCraftsmanRig(rig, new Set<THREE.Object3D>([medkit, stretcherGroup]), trackGeo);

    rig.root.position.set(hx, 0.02, hz);
    rig.root.rotation.y = -Math.PI * 0.5;
    group.add(rig.root);

    return {
      rig,
      medkit,
      stretcherGroup,
      carriedUniformMesh,
      homeOffsetX: ohx,
      homeOffsetZ: ohz,
      cotOffsetX: ocotX,
      cotOffsetZ: ocotZ,
      homeX: hx,
      homeZ: hz,
      cotX,
      cotZ,
      curX: hx,
      curY: 0.02,
      curZ: hz,
      curYaw: -Math.PI * 0.5,
      state: 'idle',
      targetKind: 'none',
      targetIdx: -1,
      treatTimer: 0,
      phase,
      walkPhase: phase,
      wasMoving: false,
    };
  });

  // =========================================================================
  // 3. POOLED HEALING PULSE RINGS & FLOATING MEDICAL CROSSES (ZERO-GC)
  // =========================================================================
  const MAX_PULSES = 10;
  const pulseRingGeo = trackGeo(new THREE.RingGeometry(0.42, 0.72, 18));
  pulseRingGeo.rotateX(-Math.PI / 2);
  const floatCrossVGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.42, 0.05));
  const floatCrossHGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.11, 0.05));

  const healPulses: HealPulseEffect[] = Array.from({ length: MAX_PULSES }, () => {
    const ring = new THREE.Mesh(pulseRingGeo, healGlowMat);
    ring.visible = false;
    group.add(ring);

    const crossGroup = new THREE.Group();
    const cv = new THREE.Mesh(floatCrossVGeo, healCrossMat);
    const ch = new THREE.Mesh(floatCrossHGeo, healCrossMat);
    crossGroup.add(cv, ch);
    crossGroup.visible = false;
    group.add(crossGroup);

    return {
      active: false,
      ring,
      crossGroup,
      age: 0,
      duration: 1.15,
      x: 0,
      z: 0,
    };
  });
  let nextPulseIdx = 0;

  const spawnHealPulse = (x: number, z: number) => {
    const p = healPulses[nextPulseIdx % MAX_PULSES];
    nextPulseIdx += 1;
    p.active = true;
    p.age = 0;
    p.x = x;
    p.z = z;
    p.ring.position.set(x, 0.09, z);
    p.ring.scale.setScalar(0.6);
    p.ring.visible = true;
    p.crossGroup.position.set(x, 1.55, z);
    p.crossGroup.scale.setScalar(0.9);
    p.crossGroup.visible = true;
  };

  let rescueCount = 0;
  let revivalCount = 0;
  let lastMedicSurgeNonce = 0;
  let medicSurgeTimer = 0;
  let auraTickAccum = 0;
  let prevNjGateZ = -22.0;
  const _patientScratch = { x: 0, z: 0, hp: 0, maxHp: 100, alive: true };
  const _wpOut = { x: 0, z: 0 };
  const _colOut = { x: 0, z: 0 };

  const update = (
    elapsedSec: number,
    deltaSec: number,
    isOnFire: boolean,
    medicSurgeNonce: number,
    findPatient: (
      fromX: number,
      fromZ: number,
      isClaimed: (kind: 'regular' | 'police', idx: number) => boolean,
    ) => PatientQueryResult | null,
    getPatientPos: (
      kind: 'regular' | 'police',
      idx: number,
      out: { x: number; z: number; hp: number; maxHp: number; alive: boolean },
    ) => boolean,
    setPatientCarried: (kind: 'regular' | 'police', idx: number, carried: boolean) => void,
    treatPatient: (
      kind: 'regular' | 'police',
      idx: number,
      healAmount: number,
      allowRevive: boolean,
      respawnX?: number,
      respawnZ?: number,
    ) => boolean,
    applyHospitalAuraHeal: (centerX: number, centerZ: number, radius: number, healHp: number) => void,
    njGateZ = -22.0,
    nanjingProgress = 1.0,
    siheyuanVisible = njGateZ < -26.0,
    gateOpen = true,
    worldColliders?: WorldColliderBox[],
    worldColliderCount = 0,
  ) => {
    const dt = Math.min(Math.max(deltaSec, 0.001), 0.05);
    const hospCenterX = HOSPITAL_X;
    const hospCenterZ = njGateZ + HOSPITAL_LOCAL_Z;
    const gateShiftDz = njGateZ - prevNjGateZ;
    prevNjGateZ = njGateZ;

    campRoot.position.set(hospCenterX, 0.02, hospCenterZ);

    for (let i = 0; i < medics.length; i++) {
      const m = medics[i];
      m.homeX = hospCenterX + m.homeOffsetX;
      m.homeZ = hospCenterZ + m.homeOffsetZ;
      m.cotX = hospCenterX + m.cotOffsetX;
      m.cotZ = hospCenterZ + m.cotOffsetZ;
      if (Math.abs(gateShiftDz) > 1e-4 && (m.state === 'idle' || m.state === 'hospital_treat')) {
        m.curZ += gateShiftDz;
      }
    }

    // Verlet cloth physics on Field Hospital Red Cross Flag
    updateHoistedFlagWave(hospitalFlagMesh, hospitalFlagCloth, elapsedSec, 0.5, {
      dt,
      windSpeed: 5.0,
      amplitude: 0.125,
      swayAmp: 0.08,
    });

    if (medicSurgeNonce > lastMedicSurgeNonce) {
      lastMedicSurgeNonce = medicSurgeNonce;
      medicSurgeTimer = 12.0;
      spawnHealPulse(hospCenterX - 3.0, hospCenterZ);
    }
    if (medicSurgeTimer > 0) {
      medicSurgeTimer = Math.max(0, medicSurgeTimer - dt);
    }

    // Passive Field Hospital perimeter healing aura every 0.5s
    if (!isOnFire) {
      auraTickAccum += dt;
      if (auraTickAccum >= 0.5) {
        auraTickAccum = 0;
        applyHospitalAuraHeal(hospCenterX - 1.5, hospCenterZ, 9.5, medicSurgeTimer > 0 ? 15 : 8);
      }
    }

    const sprintSpeed = medicSurgeTimer > 0 ? 10.6 : 7.8;
    const carrySpeed = medicSurgeTimer > 0 ? 8.2 : 5.9;
    const loadDuration = medicSurgeTimer > 0 ? 0.26 : 0.42;
    const hospitalTreatDuration = medicSurgeTimer > 0 ? 0.65 : 1.1;
    const fieldTreatDuration = medicSurgeTimer > 0 ? 0.48 : 0.8;

    const isClaimedByOther = (selfIdx: number) => (kind: 'regular' | 'police', idx: number) => {
      for (let k = 0; k < medics.length; k++) {
        if (k === selfIdx) continue;
        const om = medics[k];
        if (om.targetKind === kind && om.targetIdx === idx) return true;
      }
      return false;
    };

    for (let i = 0; i < medics.length; i++) {
      const m = medics[i];

      if (isOnFire) {
        if ((m.state === 'carrying' || m.state === 'hospital_treat') && m.targetKind !== 'none') {
          setPatientCarried(m.targetKind, m.targetIdx, false);
        }
        m.state = 'returning';
        m.targetKind = 'none';
        m.targetIdx = -1;
        m.stretcherGroup.visible = false;
        m.medkit.visible = true;
      }

      // 1. Acquire a fallen corpse (priority!) or wounded comrade if idle or returning
      if (!isOnFire && (m.state === 'idle' || m.state === 'returning')) {
        const found = findPatient(m.curX, m.curZ, isClaimedByOther(i));
        if (found) {
          m.state = 'dispatch';
          m.targetKind = found.kind;
          m.targetIdx = found.idx;
          m.treatTimer = 0;
        }
      }

      let goalX = m.homeX;
      let goalZ = m.homeZ;
      let kneelingNow = false;
      let carryingNow = false;
      let moveSpd = sprintSpeed;

      if (m.state === 'dispatch' || m.state === 'loading' || m.state === 'treating') {
        if (m.targetKind === 'none' || !getPatientPos(m.targetKind, m.targetIdx, _patientScratch)) {
          m.state = 'returning';
          m.targetKind = 'none';
          m.targetIdx = -1;
        } else if (_patientScratch.alive && _patientScratch.hp >= _patientScratch.maxHp - 1) {
          m.state = 'returning';
          m.targetKind = 'none';
          m.targetIdx = -1;
        } else {
          goalX = _patientScratch.x;
          goalZ = _patientScratch.z;
          const distToPatient = Math.hypot(goalX - m.curX, goalZ - m.curZ);

          if (distToPatient <= 1.45) {
            kneelingNow = true;
            m.curYaw = lerpAngle(
              m.curYaw,
              Math.atan2(goalX - m.curX, goalZ - m.curZ),
              1 - Math.exp(-10 * dt),
            );
            m.treatTimer += dt;

            if (!_patientScratch.alive) {
              // FALLEN CORPSE: Kneel to load the body onto our 3D stretcher, then carry INSIDE the Field Hospital!
              m.state = 'loading';
              if (m.treatTimer >= loadDuration) {
                setPatientCarried(m.targetKind, m.targetIdx, true);
                m.carriedUniformMesh.material =
                  m.targetKind === 'police' ? carriedPoliceMat : carriedKhakiMat;
                m.stretcherGroup.visible = true;
                m.stretcherGroup.position.set(0, 0.72, 1.05);
                m.medkit.visible = false;
                m.treatTimer = 0;
                m.state = 'carrying';
              }
            } else {
              // LIVING WOUNDED SOLDIER: Rapid battlefield first-aid bandage on the spot
              m.state = 'treating';
              if (m.treatTimer >= fieldTreatDuration) {
                const healed = treatPatient(
                  m.targetKind,
                  m.targetIdx,
                  medicSurgeTimer > 0 ? 75 : 55,
                  false,
                );
                if (healed) {
                  rescueCount += 1;
                  spawnHealPulse(_patientScratch.x, _patientScratch.z);
                }
                m.treatTimer = 0;
                m.targetKind = 'none';
                m.targetIdx = -1;
                m.state = 'returning';
              }
            }
          } else {
            m.state = 'dispatch';
          }
        }
      } else if (m.state === 'carrying') {
        // Carry the fallen body on the 3D stretcher straight INTO the Field Hospital tent!
        carryingNow = true;
        moveSpd = carrySpeed;
        goalX = m.cotX;
        goalZ = m.cotZ;
        m.stretcherGroup.visible = true;
        m.stretcherGroup.position.set(0, 0.72, 1.05);
        m.medkit.visible = false;

        const distToCot = Math.hypot(goalX - m.curX, goalZ - m.curZ);
        if (distToCot <= 0.65) {
          m.state = 'hospital_treat';
          m.treatTimer = 0;
          spawnHealPulse(m.cotX, m.cotZ);
        }
      } else if (m.state === 'hospital_treat') {
        // Surgical treatment INSIDE the Field Hospital tent beside the cots -> revive & discharge!
        kneelingNow = true;
        goalX = m.cotX;
        goalZ = m.cotZ;
        m.stretcherGroup.visible = true;
        m.stretcherGroup.position.set(0, 0.36, 0.88);
        m.medkit.visible = false;
        m.curYaw = lerpAngle(m.curYaw, Math.PI * 0.5, 1 - Math.exp(-8 * dt));
        m.treatTimer += dt;

        if (m.treatTimer >= hospitalTreatDuration) {
          if (m.targetKind !== 'none') {
            setPatientCarried(m.targetKind, m.targetIdx, false);
            const revived = treatPatient(
              m.targetKind,
              m.targetIdx,
              120,
              true,
              m.homeX - 0.35,
              m.homeZ,
            );
            if (revived) {
              rescueCount += 1;
              revivalCount += 1;
              spawnHealPulse(m.cotX, m.cotZ);
              spawnHealPulse(m.homeX - 0.35, m.homeZ);
            }
          }
          m.stretcherGroup.visible = false;
          m.medkit.visible = true;
          m.treatTimer = 0;
          m.targetKind = 'none';
          m.targetIdx = -1;
          m.state = 'returning';
        }
      } else {
        m.stretcherGroup.visible = false;
        m.medkit.visible = true;
      }

      // 2. Move medic cleanly through Zhonghua Gate / Moat Bridge / Nanjing Courtyard
      let stepGoalX = goalX;
      let stepGoalZ = goalZ;
      if (!kneelingNow) {
        computeNanjingGateWaypoint(
          m.curX,
          m.curZ,
          goalX,
          goalZ,
          njGateZ,
          nanjingProgress,
          _wpOut,
          siheyuanVisible,
          gateOpen,
        );
        stepGoalX = _wpOut.x;
        stepGoalZ = _wpOut.z;
      }

      const dx = stepGoalX - m.curX;
      const dz = stepGoalZ - m.curZ;
      const dist = Math.hypot(dx, dz);
      const directDist = Math.hypot(goalX - m.curX, goalZ - m.curZ);
      const isMoving =
        !kneelingNow &&
        (m.wasMoving ? dist > 0.08 && directDist > 0.14 : dist > 0.18 && directDist > 0.28);
      m.wasMoving = isMoving;

      if (isMoving) {
        const step = Math.min(dist, moveSpd * dt);
        m.curX += (dx / dist) * step;
        m.curZ += (dz / dist) * step;
        m.curYaw = lerpAngle(m.curYaw, Math.atan2(dx, dz), 1 - Math.exp(-10 * dt));
      } else if (m.state === 'returning' && directDist <= 0.35) {
        m.state = 'idle';
        m.curYaw = lerpAngle(m.curYaw, -Math.PI * 0.5, 1 - Math.exp(-6 * dt));
      }

      if (worldColliders && worldColliderCount > 0 && m.state !== 'hospital_treat') {
        resolveCircleVsWorld(m.curX, m.curY, m.curZ, 0.32, worldColliders, worldColliderCount, _colOut);
        m.curX = _colOut.x;
        m.curZ = _colOut.z;
      }
      const floorY = sampleMoatBridgeFloorY(m.curX, m.curZ);
      m.curY = THREE.MathUtils.damp(m.curY, floorY, 12.0, dt);

      // 3. Procedural Medic Kinematics (continuous walk phase + smooth damped pose blending)
      const poseAlpha = 1 - Math.exp(-12 * dt);
      let targetRootY = m.curY;
      let targetTorsoX = 0.02;
      let targetLeftLeg = 0;
      let targetRightLeg = 0;
      let targetRightArm = -0.22;
      let targetRightForearm = -0.25;
      let targetLeftArm = -0.1;
      let targetLeftForearm = -0.18;
      if (kneelingNow) {
        const bandaging = Math.sin(elapsedSec * 12.0 + m.phase);
        targetRootY = Math.max(-0.22, m.curY - 0.22);
        targetTorsoX = 0.48;
        targetLeftLeg = -0.92;
        targetRightLeg = 0.7;
        targetRightArm = -1.15 + bandaging * 0.22;
        targetRightForearm = -0.45;
        targetLeftArm = -1.1 - bandaging * 0.22;
        targetLeftForearm = -0.48;
      } else if (carryingNow && isMoving) {
        m.walkPhase += dt * 8.4;
        const stride = Math.sin(m.walkPhase);
        targetRootY = m.curY + Math.abs(stride) * 0.035;
        targetTorsoX = 0.08;
        targetLeftLeg = stride * 0.48;
        targetRightLeg = -stride * 0.48;
        targetRightArm = -0.92;
        targetRightForearm = -0.25;
        targetLeftArm = -0.92;
        targetLeftForearm = -0.25;
      } else if (isMoving) {
        m.walkPhase += dt * 10.5;
        const stride = Math.sin(m.walkPhase);
        targetRootY = m.curY + Math.abs(stride) * 0.06;
        targetTorsoX = 0.14;
        targetLeftLeg = stride * 0.62;
        targetRightLeg = -stride * 0.62;
        targetRightArm = -0.35 + stride * 0.3;
        targetRightForearm = -0.3;
        targetLeftArm = -stride * 0.52;
        targetLeftForearm = -0.35;
      } else {
        const idleBreath = Math.sin(elapsedSec * 2.1 + m.phase);
        targetTorsoX = 0.02 + idleBreath * 0.015;
      }
      m.rig.root.position.set(
        m.curX,
        THREE.MathUtils.lerp(m.rig.root.position.y, targetRootY, poseAlpha),
        m.curZ,
      );
      m.rig.root.rotation.set(0, m.curYaw, 0);
      m.rig.torso.rotation.x = THREE.MathUtils.lerp(m.rig.torso.rotation.x, targetTorsoX, poseAlpha);
      m.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(m.rig.leftLeg.rotation.x, targetLeftLeg, poseAlpha);
      m.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(m.rig.rightLeg.rotation.x, targetRightLeg, poseAlpha);
      m.rig.rightArm.rotation.x = THREE.MathUtils.lerp(m.rig.rightArm.rotation.x, targetRightArm, poseAlpha);
      m.rig.rightForearm.rotation.x = THREE.MathUtils.lerp(m.rig.rightForearm.rotation.x, targetRightForearm, poseAlpha);
      m.rig.leftArm.rotation.x = THREE.MathUtils.lerp(m.rig.leftArm.rotation.x, targetLeftArm, poseAlpha);
      m.rig.leftForearm.rotation.x = THREE.MathUtils.lerp(m.rig.leftForearm.rotation.x, targetLeftForearm, poseAlpha);
    }

    // 4. Animate Healing Pulse Rings & Rising Medical Crosses
    for (let p = 0; p < MAX_PULSES; p++) {
      const fx = healPulses[p];
      if (!fx.active) continue;
      fx.age += dt;
      if (fx.age >= fx.duration) {
        fx.active = false;
        fx.ring.visible = false;
        fx.crossGroup.visible = false;
        continue;
      }
      const u = fx.age / fx.duration;
      const ringScale = 0.6 + u * 2.3;
      fx.ring.scale.setScalar(ringScale);
      fx.ring.position.set(fx.x, 0.09 + u * 0.18, fx.z);

      fx.crossGroup.position.set(fx.x, 1.55 + u * 1.15, fx.z);
      fx.crossGroup.rotation.y = elapsedSec * 3.0 + p;
      const cScale = (1 - u * 0.45) * 1.05;
      fx.crossGroup.scale.setScalar(cScale);
    }
  };

  return {
    group,
    getRescueCount: () => rescueCount,
    getActiveMedicsCount: () =>
      medics.filter(
        (m) =>
          m.state === 'dispatch' ||
          m.state === 'loading' ||
          m.state === 'carrying' ||
          m.state === 'hospital_treat' ||
          m.state === 'treating',
      ).length,
    getHospitalStatus: () => {
      let activeMedics = 0;
      let carryingCount = 0;
      let treatingCount = 0;
      for (let i = 0; i < medics.length; i++) {
        const st = medics[i].state;
        if (
          st === 'dispatch' ||
          st === 'loading' ||
          st === 'carrying' ||
          st === 'hospital_treat' ||
          st === 'treating'
        ) {
          activeMedics += 1;
        }
        if (st === 'carrying' || st === 'loading') {
          carryingCount += 1;
        }
        if (st === 'hospital_treat' || st === 'treating') {
          treatingCount += 1;
        }
      }
      return {
        activeMedics,
        carryingCount,
        treatingCount,
        rescueCount,
        revivalCount,
      };
    },
    postOptimizeMerge: () => {
      mergeStaticMeshesByMaterial(campRoot, {
        skip: new Set<THREE.Object3D>([hospitalFlagMesh]),
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      for (let i = 0; i < medics.length; i++) {
        const m = medics[i];
        mergeStaticMeshesByMaterial(m.medkit, {
          bakeFlatColors: true,
          trackGeo,
        });
        mergeStaticMeshesByMaterial(m.stretcherGroup, {
          skip: new Set<THREE.Object3D>([m.carriedUniformMesh]),
          bakeFlatColors: true,
          trackGeo,
        });
      }
    },
    syncDynamicMatrices: () => {
      hospitalFlagMesh.updateMatrixWorld(false);
      for (let i = 0; i < medics.length; i++) {
        medics[i].rig.root.updateMatrixWorld(true);
      }
      for (let p = 0; p < MAX_PULSES; p++) {
        const fx = healPulses[p];
        if (!fx.active) continue;
        fx.ring.updateMatrixWorld(false);
        fx.crossGroup.updateMatrixWorld(true);
      }
    },
    update,
    dispose: () => {
      customTextures.forEach((t) => t.dispose());
    },
  };
}
