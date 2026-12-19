import * as THREE from 'three';
import {
  computeNanjingGateWaypoint,
  computeNanjingRampStep,
  RampStepOut,
  resolveCircleVsWorld,
  sampleMoatBridgeFloorY,
  WorldColliderBox,
  XZOut,
} from './collisionPhysics';
import { CraftsmanRig, createCraftsman } from './constructionCrew';
import { attachPatrolFlashlight } from './flashlightHelper';
import { SiheyuanMaterials } from './materials';
import { createHoistedFlagGeometry, type HoistedFlagCloth, updateHoistedFlagWave } from './flagAnimation';
import { optimizeCraftsmanRig } from './meshOptimizer';

export type PoliceFormation = 'cordon' | 'escort' | 'wedge';

export interface PoliceCompanyControlInput {
  active: boolean;
  moveX: number;
  moveZ: number;
  sprint: boolean;
  fireAllowed: boolean;
  formation: PoliceFormation;
  volleyNonce: number;
  reinforceNonce: number;
  deployHqNonce: number;
  deployMarketNonce: number;
  garrisonNanjing: boolean;
  clickMoveTarget: { x: number; z: number } | null;
}

export interface PoliceTargetQueryResult {
  kind: 'raider' | 'guard' | 'tank' | 'ija';
  idx: number;
  x: number;
  z: number;
  dist: number;
}

export interface PoliceUnitRenderInfo {
  x: number;
  y: number;
  z: number;
  hp: number;
  maxHp: number;
  alive: boolean;
}

export interface PoliceCompanyHandle {
  group: THREE.Group;
  getAliveCount: () => number;
  getTotalCount: () => number;
  getCompanyPosition: (out: THREE.Vector3) => void;
  getUnitInfos: () => PoliceUnitRenderInfo[];
  damageUnit: (idx: number, dmg: number) => void;
  setUnitEvacuated: (idx: number, evacuated: boolean) => void;
  healUnit: (
    idx: number,
    healAmount: number,
    allowRevive?: boolean,
    respawnX?: number,
    respawnZ?: number,
  ) => boolean;
  damageUnitsInRadius: (
    impactX: number,
    impactZ: number,
    radius: number,
    dmg: number,
  ) => void;
  syncDynamicMatrices: () => void;
  update: (
    elapsedSec: number,
    deltaSec: number,
    activeDefense: boolean,
    isOnFire: boolean,
    njGateZ: number,
    nanjingProgress: number,
    hqForecourtZ: number,
    control: PoliceCompanyControlInput | undefined,
    findNearestEnemy: (fromX: number, fromZ: number) => PoliceTargetQueryResult | null,
    onDealDamage: (
      kind: 'raider' | 'guard' | 'tank' | 'ija',
      idx: number,
      dmg: number,
      dirX: number,
      dirZ: number,
    ) => void,
    onRifleShot?: () => void,
    nightFlashlightOn?: boolean,
    worldColliders?: WorldColliderBox[],
    worldColliderCount?: number,
    gateOpen?: boolean,
  ) => void;
  dispose: () => void;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function createPoliceBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Deep police navy banner with crisp white-gold double trim
    ctx.fillStyle = '#0e2554';
    ctx.fillRect(0, 0, 256, 160);
    ctx.strokeStyle = '#f2d06b';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 240, 144);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(18, 18, 220, 124);

    // Police star crest on hoist side + bold calligraphy
    ctx.fillStyle = '#f7da74';
    ctx.font = 'bold 54px "Noto Serif TC", "Songti TC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('警 察 連', 128, 84);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface PoliceOfficerUnit {
  rig: CraftsmanRig;
  isCaptain: boolean;
  muzzleAnchor: THREE.Object3D;
  muzzleMesh: THREE.Mesh;
  flashlightGroup: THREE.Group;
  curX: number;
  curY: number;
  curZ: number;
  curYaw: number;
  hp: number;
  baseMaxHp: number;
  maxHp: number;
  alive: boolean;
  evacuated: boolean;
  deathTimer: number;
  fallT: number;
  shotCooldown: number;
  flashTimer: number;
  phase: number;
  walkPhase: number;
  wasMoving: boolean;
}

interface PoliceTracer {
  active: boolean;
  mesh: THREE.Mesh;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  age: number;
  duration: number;
}

/**
 * Extra Player-Controllable Capital Police Company (額外獨立操控 · 首都保安警察連)
 * 16 units (1 Captain with Police Company Banner + 15 Armed Constables in deep navy uniforms
 * & white-banded peaked police caps). Supports WASD/D-Pad/click-to-move, 3 tactical formations,
 * ceasefire/open-fire toggle, coordinated volley, instant reinforcement, and quick HQ/market deployment.
 */
export function buildPoliceCompanySystem(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  muzzleMat: THREE.Material,
): PoliceCompanyHandle {
  const group = new THREE.Group();
  const customTextures: THREE.Texture[] = [];

  // Distinctive Police Company PBR Materials (Midnight Police Navy + Crisp White Belts & Cap Bands + Brass Badges)
  const policeUniformMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x152847,
      roughness: 0.78,
      metalness: 0.08,
    }),
  );
  const policeWhiteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf4f5f8,
      roughness: 0.55,
      metalness: 0.05,
    }),
  );
  const policeBrassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe6be56,
      roughness: 0.32,
      metalness: 0.78,
    }),
  );
  const policeGunSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2a2e34,
      roughness: 0.42,
      metalness: 0.7,
    }),
  );
  const policeTracerMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x9be7ff,
    }),
  );
  const bannerTex = createPoliceBannerTexture();
  customTextures.push(bannerTex);
  const bannerMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: bannerTex,
      roughness: 0.62,
      metalness: 0.08,
      side: THREE.DoubleSide,
    }),
  );

  // Active Selection Aura Ring beneath the Police Company (visible when player is controlling 警察連)
  const auraRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x3b82f6,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const auraOuterMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf2d06b,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const auraGroup = new THREE.Group();
  auraGroup.visible = false;
  group.add(auraGroup);

  const auraInner = new THREE.Mesh(trackGeo(new THREE.RingGeometry(1.75, 2.05, 28)), auraRingMat);
  auraInner.rotation.x = -Math.PI / 2;
  auraInner.position.y = 0.07;
  auraGroup.add(auraInner);

  const auraOuter = new THREE.Mesh(trackGeo(new THREE.RingGeometry(2.2, 2.38, 28)), auraOuterMat);
  auraOuter.rotation.x = -Math.PI / 2;
  auraOuter.position.y = 0.075;
  auraGroup.add(auraOuter);

  // Shared Geometries for Police Uniform Details & Carbines
  const capCrownGeo = trackGeo(new THREE.CylinderGeometry(0.165, 0.142, 0.075, 10));
  const capBandGeo = trackGeo(new THREE.CylinderGeometry(0.148, 0.148, 0.036, 10));
  const capVisorGeo = trackGeo(new THREE.CylinderGeometry(0.145, 0.145, 0.025, 10, 1, false, -0.9, 1.8));
  const capBadgeGeo = trackGeo(new THREE.CircleGeometry(0.032, 10));
  const beltStrapGeo = trackGeo(new THREE.BoxGeometry(0.048, 0.56, 0.275));
  const waistBeltGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.065, 0.23));
  const chestShieldGeo = trackGeo(new THREE.CircleGeometry(0.046, 10));

  const carbineButtGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.11, 0.28));
  const carbineButtPlateGeo = trackGeo(new THREE.BoxGeometry(0.053, 0.114, 0.014));
  const carbineForeGeo = trackGeo(new THREE.BoxGeometry(0.048, 0.072, 0.44));
  const carbineHandguardGeo = trackGeo(new THREE.BoxGeometry(0.042, 0.03, 0.26));
  const carbineRecGeo = trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.2, 8));
  carbineRecGeo.rotateX(Math.PI / 2);
  const carbineBoltGeo = trackGeo(new THREE.CylinderGeometry(0.007, 0.007, 0.052, 6));
  carbineBoltGeo.rotateZ(Math.PI / 2);
  const carbineMagGeo = trackGeo(new THREE.BoxGeometry(0.032, 0.095, 0.054));
  const carbineTgGeo = trackGeo(new THREE.BoxGeometry(0.014, 0.006, 0.076));
  const carbineBandGeo = trackGeo(new THREE.BoxGeometry(0.052, 0.06, 0.024));
  const carbineRearSightGeo = trackGeo(new THREE.BoxGeometry(0.02, 0.018, 0.046));
  const carbineFrontSightGeo = trackGeo(new THREE.TorusGeometry(0.012, 0.0028, 5, 8));
  const carbineBarrelGeo = trackGeo(new THREE.CylinderGeometry(0.013, 0.0165, 0.62, 10));
  carbineBarrelGeo.rotateX(Math.PI / 2);
  const muzzleGeo = trackGeo(new THREE.ConeGeometry(0.095, 0.34, 6));
  muzzleGeo.rotateX(Math.PI / 2);

  // Initial Station: West Flank of Hutong Market Plaza (-7.4, 20.4) — clear of Regular Army (east) & market stalls!
  let ctrlX = -7.4;
  let ctrlZ = 20.4;
  let ctrlYaw = 0;

  let lastVolleyNonce = 0;
  let lastReinforceNonce = 0;
  let lastDeployHqNonce = 0;
  let lastDeployMarketNonce = 0;
  let volleyTimer = 0;
  let bannerMeshRef: THREE.Mesh | null = null;
  let bannerClothRef: HoistedFlagCloth | null = null;
  let bannerPivotRef: THREE.Group | null = null;
  let autoDestination: { x: number; z: number } | null = null;

  const POLICE_COUNT = 36; // 1 Captain + 35 Armed Constables (2.25x expansion)
  const officers: PoliceOfficerUnit[] = [];

  for (let i = 0; i < POLICE_COUNT; i++) {
    const isCaptain = i === 0;
    const rig = createCraftsman(mats, trackGeo, policeUniformMat, 'cap', i < 4);

    // Police Peaked Cap with Crisp White Band & Brass Star Badge (白圈警察大盤帽)
    const crown = new THREE.Mesh(capCrownGeo, policeUniformMat);
    crown.position.set(0, 0.245, 0);
    rig.head.add(crown);

    const whiteBand = new THREE.Mesh(capBandGeo, policeWhiteMat);
    whiteBand.position.set(0, 0.205, 0);
    rig.head.add(whiteBand);

    const visor = new THREE.Mesh(capVisorGeo, policeGunSteelMat);
    visor.position.set(0, 0.19, 0.045);
    rig.head.add(visor);

    const capBadge = new THREE.Mesh(capBadgeGeo, policeBrassMat);
    capBadge.position.set(0, 0.228, 0.155);
    rig.head.add(capBadge);

    // Crisp White Police Duty Cross-Belt, Waist Belt & Brass Chest Badge
    const crossStrap = new THREE.Mesh(beltStrapGeo, policeWhiteMat);
    crossStrap.position.set(0, 0.28, 0);
    crossStrap.rotation.z = 0.44;
    rig.torso.add(crossStrap);

    const waistBelt = new THREE.Mesh(waistBeltGeo, policeWhiteMat);
    waistBelt.position.set(0, 0.05, 0);
    rig.torso.add(waistBelt);

    const chestShield = new THREE.Mesh(chestShieldGeo, policeBrassMat);
    chestShield.position.set(-0.085, 0.34, 0.145);
    rig.torso.add(chestShield);

    // High-Detail Police Carbine Rifle (高精細保安警察卡賓槍: 核桃木托+鋼底板+機匣槍機+彈匣+護木箍+前後準星)
    const carbine = new THREE.Group();
    const cButt = new THREE.Mesh(carbineButtGeo, mats.darkTimber);
    cButt.position.set(0, -0.022, -0.14);
    cButt.rotation.x = 0.09;
    carbine.add(cButt);
    const cButtPlate = new THREE.Mesh(carbineButtPlateGeo, policeGunSteelMat);
    cButtPlate.position.set(0, -0.034, -0.28);
    cButtPlate.rotation.x = 0.09;
    carbine.add(cButtPlate);
    const cFore = new THREE.Mesh(carbineForeGeo, mats.darkTimber);
    cFore.position.set(0, 0.004, 0.22);
    carbine.add(cFore);
    const cHg = new THREE.Mesh(carbineHandguardGeo, mats.rawPineTimber);
    cHg.position.set(0, 0.038, 0.28);
    carbine.add(cHg);
    const cRec = new THREE.Mesh(carbineRecGeo, policeGunSteelMat);
    cRec.position.set(0, 0.036, 0.09);
    carbine.add(cRec);
    const cBolt = new THREE.Mesh(carbineBoltGeo, policeBrassMat);
    cBolt.position.set(-0.032, 0.034, 0.045);
    cBolt.rotation.z = -0.38;
    carbine.add(cBolt);
    const cMag = new THREE.Mesh(carbineMagGeo, policeGunSteelMat);
    cMag.position.set(0, -0.056, 0.14);
    cMag.rotation.x = 0.12;
    carbine.add(cMag);
    const cTg = new THREE.Mesh(carbineTgGeo, policeGunSteelMat);
    cTg.position.set(0, -0.044, 0.05);
    carbine.add(cTg);
    const cRearSight = new THREE.Mesh(carbineRearSightGeo, policeGunSteelMat);
    cRearSight.position.set(0, 0.056, 0.19);
    carbine.add(cRearSight);
    const barrel = new THREE.Mesh(carbineBarrelGeo, policeGunSteelMat);
    barrel.position.set(0, 0.04, 0.56);
    carbine.add(barrel);
    for (const bz of [0.34, 0.44]) {
      const band = new THREE.Mesh(carbineBandGeo, policeGunSteelMat);
      band.position.set(0, 0.024, bz);
      carbine.add(band);
    }
    const cFrontSight = new THREE.Mesh(carbineFrontSightGeo, policeGunSteelMat);
    cFrontSight.position.set(0, 0.064, 0.84);
    carbine.add(cFrontSight);
    carbine.position.set(-0.04, -0.18, 0.18);
    carbine.rotation.x = Math.PI * 0.46;
    rig.rightForearm.add(carbine);

    const muzzleAnchor = new THREE.Object3D();
    muzzleAnchor.position.set(0, 0.03, 0.88);
    carbine.add(muzzleAnchor);

    const muzzleMesh = new THREE.Mesh(muzzleGeo, muzzleMat);
    muzzleMesh.position.set(0, 0.03, 1.02);
    muzzleMesh.visible = false;
    carbine.add(muzzleMesh);

    // Police Company Captain carries tall upright "警察連" Company Guidon Banner on left hand!
    if (isCaptain) {
      const bannerPivot = new THREE.Group();
      bannerPivot.position.set(0.02, -0.06, 0.06);
      rig.leftForearm.add(bannerPivot);
      bannerPivotRef = bannerPivot;

      const pole = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.022, 0.026, 2.45, 6)),
        mats.darkTimber,
      );
      pole.position.set(0, 1.15, 0);
      bannerPivot.add(pole);

      const finial = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.055, 8, 6)), policeBrassMat);
      finial.position.set(0, 2.4, 0);
      bannerPivot.add(finial);

      const flagCloth = createHoistedFlagGeometry(1.12, 0.7, 12, 7);
      trackGeo(flagCloth.geometry);
      const flag = new THREE.Mesh(flagCloth.geometry, bannerMat);
      flag.position.set(0.02, 2.0, 0);
      bannerPivot.add(flag);
      bannerMeshRef = flag;
      bannerClothRef = flagCloth;
      rig.root.scale.setScalar(1.06);
    }

    const flashlightGroup = attachPatrolFlashlight(
      rig,
      'police',
      isCaptain ? 'chest' : 'leftHand',
    );
    const skipSet = new Set<THREE.Object3D>([muzzleAnchor, muzzleMesh, flashlightGroup]);
    if (isCaptain && bannerPivotRef) {
      skipSet.add(bannerPivotRef);
      if (bannerMeshRef) skipSet.add(bannerMeshRef);
    }
    optimizeCraftsmanRig(rig, skipSet, trackGeo);

    const col = i % 9;
    const row = Math.floor(i / 9);
    const initX = ctrlX + (col - 4) * 0.85;
    const initZ = ctrlZ - row * 0.85;
    rig.root.position.set(initX, 0.02, initZ);
    group.add(rig.root);

    officers.push({
      rig,
      isCaptain,
      muzzleAnchor,
      muzzleMesh,
      flashlightGroup,
      curX: initX,
      curY: 0.02,
      curZ: initZ,
      curYaw: 0,
      hp: isCaptain ? 170 : 125,
      baseMaxHp: isCaptain ? 170 : 125,
      maxHp: isCaptain ? 170 : 125,
      alive: true,
      evacuated: false,
      deathTimer: 0,
      fallT: 0,
      shotCooldown: 0.25 + (i % 5) * 0.14,
      flashTimer: 0,
      phase: i * 0.57,
      walkPhase: i * 0.57,
      wasMoving: false,
    });
  }

  // Pooled Crisp Police Carbine Tracers (zero GC)
  const tracerGeo = trackGeo(new THREE.BoxGeometry(0.045, 0.045, 1.15));
  const tracers: PoliceTracer[] = Array.from({ length: 36 }, () => {
    const mesh = new THREE.Mesh(tracerGeo, policeTracerMat);
    mesh.visible = false;
    group.add(mesh);
    return {
      active: false,
      mesh,
      startPos: new THREE.Vector3(),
      endPos: new THREE.Vector3(),
      age: 0,
      duration: 0.16,
    };
  });
  let nextTracerIdx = 0;

  const _muzzleWorld = new THREE.Vector3();
  const _wpOut: XZOut = { x: 0, z: 0 };
  const _rampOut: RampStepOut = { x: 0, y: 0.02, z: 0 };
  const _colOut: XZOut = { x: 0, z: 0 };
  const _unitInfoBuf: PoliceUnitRenderInfo[] = officers.map((o) => ({
    x: o.curX,
    y: o.curY,
    z: o.curZ,
    hp: o.hp,
    maxHp: o.maxHp,
    alive: o.alive,
  }));

  const damageUnit = (idx: number, dmg: number) => {
    if (idx < 0 || idx >= officers.length) return;
    const o = officers[idx];
    if (!o.alive) return;
    // Nanjing City granite battlements (Y >= 4m) provide 76% merlon parapet cover
    const onBattlement = o.curY >= 4.0;
    const coverMult = onBattlement ? 0.24 : o.curY > 2.0 ? 0.65 : 1.0;
    const minChip = onBattlement ? 1.5 : 4;
    o.hp = Math.max(0, o.hp - Math.max(minChip, dmg * coverMult));
    if (o.hp <= 0) {
      o.alive = false;
      o.deathTimer = 0;
      o.fallT = 0;
      o.muzzleMesh.visible = false;
    }
  };

  const damageUnitsInRadius = (impactX: number, impactZ: number, radius: number, dmg: number) => {
    const rSq = radius * radius;
    for (let i = 0; i < officers.length; i++) {
      const o = officers[i];
      if (!o.alive) continue;
      const dx = o.curX - impactX;
      const dz = o.curZ - impactZ;
      if (dx * dx + dz * dz <= rSq) {
        const wallElevScale = o.curY >= 4.0 ? 0.35 : 1.0;
        damageUnit(i, dmg * wallElevScale);
      }
    }
  };

  let lastGarrisonNanjing = false;
  const _officerCollideInit = new Uint8Array(officers.length);
  const _officerMoved = new Uint8Array(officers.length);
  const _officerPushed = new Uint8Array(officers.length);
  let _policeFrame = 0;

  const update = (
    elapsedSec: number,
    deltaSec: number,
    activeDefense: boolean,
    isOnFire: boolean,
    njGateZ: number,
    nanjingProgress: number,
    hqForecourtZ: number,
    control: PoliceCompanyControlInput | undefined,
    findNearestEnemy: (fromX: number, fromZ: number) => PoliceTargetQueryResult | null,
    onDealDamage: (
      kind: 'raider' | 'guard' | 'tank' | 'ija',
      idx: number,
      dmg: number,
      dirX: number,
      dirZ: number,
    ) => void,
    onRifleShot?: () => void,
    nightFlashlightOn = false,
    worldColliders?: WorldColliderBox[],
    worldColliderCount = 0,
    gateOpen = true,
  ) => {
    const dt = Math.min(Math.max(deltaSec, 0.001), 0.05);
    const curFrame = _policeFrame++;
    const active = Boolean(control?.active);
    const fireAllowed = control ? control.fireAllowed : true;
    const formation: PoliceFormation = control ? control.formation : 'cordon';

    // Handle Player Command Nonces (Volley, Reinforce, Quick Deploy to HQ / Market)
    if (control && control.volleyNonce > lastVolleyNonce) {
      lastVolleyNonce = control.volleyNonce;
      volleyTimer = 1.05;
    }
    volleyTimer = Math.max(0, volleyTimer - dt);

    if (control && control.reinforceNonce > lastReinforceNonce) {
      lastReinforceNonce = control.reinforceNonce;
      for (let i = 0; i < officers.length; i++) {
        const o = officers[i];
        o.alive = true;
        o.hp = o.maxHp;
        o.deathTimer = 0;
        o.fallT = 0;
        o.rig.root.rotation.set(0, o.curYaw, 0);
      }
    }

    const garrisonNanjing = Boolean(control?.garrisonNanjing);
    if (garrisonNanjing && !lastGarrisonNanjing) {
      autoDestination = { x: -1.5, z: njGateZ - 3.6 };
    } else if (!garrisonNanjing && lastGarrisonNanjing && !active) {
      autoDestination = { x: -7.4, z: 20.4 };
    }
    lastGarrisonNanjing = garrisonNanjing;

    if (control && control.deployHqNonce > lastDeployHqNonce) {
      lastDeployHqNonce = control.deployHqNonce;
      autoDestination = { x: -1.5, z: hqForecourtZ + 1.8 };
    }
    if (control && control.deployMarketNonce > lastDeployMarketNonce) {
      lastDeployMarketNonce = control.deployMarketNonce;
      autoDestination = { x: -7.4, z: 20.4 };
    }

    // Steering: WASD/D-Pad > Click-to-Move > Nanjing Garrison Anchor > Quick Deploy Destination
    let playerSteering = false;
    if (active && control && !isOnFire) {
      const kLen = Math.hypot(control.moveX, control.moveZ);
      if (kLen > 0.05) {
        playerSteering = true;
        autoDestination = null;
        const spd = control.sprint ? 8.2 : 5.4;
        const nx = control.moveX / kLen;
        const nz = control.moveZ / kLen;
        ctrlX = THREE.MathUtils.clamp(ctrlX + nx * spd * dt, -35, 35);
        ctrlZ = THREE.MathUtils.clamp(ctrlZ + nz * spd * dt, -84, 44);
        ctrlYaw = lerpAngle(ctrlYaw, Math.atan2(nx, nz), 1 - Math.exp(-9.5 * dt));
      } else if (control.clickMoveTarget) {
        playerSteering = true;
        autoDestination = null;
        computeNanjingGateWaypoint(
          ctrlX,
          ctrlZ,
          control.clickMoveTarget.x,
          control.clickMoveTarget.z,
          njGateZ,
          nanjingProgress,
          _wpOut,
          njGateZ < -26.0,
          gateOpen,
        );
        const dx = _wpOut.x - ctrlX;
        const dz = _wpOut.z - ctrlZ;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.28) {
          const spd = dist > 7 ? 7.6 : 5.2;
          const step = Math.min(dist, spd * dt);
          ctrlX = THREE.MathUtils.clamp(ctrlX + (dx / dist) * step, -35, 35);
          ctrlZ = THREE.MathUtils.clamp(ctrlZ + (dz / dist) * step, -84, 44);
          ctrlYaw = lerpAngle(ctrlYaw, Math.atan2(dx, dz), 1 - Math.exp(-9.5 * dt));
        }
      }
    }

    if (garrisonNanjing && !playerSteering && !isOnFire) {
      // Smoothly march through Zhonghua Gate and hold clear forecourt center (just south of sandtable)
      const gTargetX = -1.5;
      const gTargetZ = njGateZ - 4.8;
      computeNanjingGateWaypoint(ctrlX, ctrlZ, gTargetX, gTargetZ, njGateZ, nanjingProgress, _wpOut, njGateZ < -26.0, gateOpen);
      const dx = _wpOut.x - ctrlX;
      const dz = _wpOut.z - ctrlZ;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.25) {
        const spd = dist > 10 ? 9.5 : 7.4;
        const step = Math.min(dist, spd * dt);
        ctrlX = THREE.MathUtils.clamp(ctrlX + (dx / dist) * step, -35, 35);
        ctrlZ = THREE.MathUtils.clamp(ctrlZ + (dz / dist) * step, -84, 44);
        ctrlYaw = lerpAngle(ctrlYaw, Math.atan2(dx, dz), 1 - Math.exp(-9 * dt));
      } else {
        ctrlX = gTargetX;
        ctrlZ = gTargetZ;
        ctrlYaw = lerpAngle(ctrlYaw, 0, 1 - Math.exp(-7 * dt));
      }
      autoDestination = null;
    } else if (autoDestination && !isOnFire) {
      computeNanjingGateWaypoint(
        ctrlX,
        ctrlZ,
        autoDestination.x,
        autoDestination.z,
        njGateZ,
        nanjingProgress,
        _wpOut,
        njGateZ < -26.0,
        gateOpen,
      );
      const dx = _wpOut.x - ctrlX;
      const dz = _wpOut.z - ctrlZ;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.35) {
        const spd = 7.8;
        const step = Math.min(dist, spd * dt);
        ctrlX = THREE.MathUtils.clamp(ctrlX + (dx / dist) * step, -35, 35);
        ctrlZ = THREE.MathUtils.clamp(ctrlZ + (dz / dist) * step, -84, 44);
        ctrlYaw = lerpAngle(ctrlYaw, Math.atan2(dx, dz), 1 - Math.exp(-9 * dt));
      } else {
        autoDestination = null;
        ctrlYaw = lerpAngle(ctrlYaw, 0, 1 - Math.exp(-6 * dt));
      }
    }
    if (worldColliders && worldColliderCount > 0) {
      resolveCircleVsWorld(ctrlX, 0.02, ctrlZ, 0.55, worldColliders, worldColliderCount, _colOut);
      ctrlX = _colOut.x;
      ctrlZ = _colOut.z;
    }

    // Update Active Aura Ring & Police Company Banner Wind Wave
    auraGroup.visible = active && !isOnFire;
    if (auraGroup.visible) {
      auraGroup.position.set(ctrlX, 0.02, ctrlZ);
      auraOuter.rotation.z = elapsedSec * 1.1;
    }
    if (bannerMeshRef && bannerClothRef) {
      updateHoistedFlagWave(bannerMeshRef, bannerClothRef, elapsedSec, 0.2, {
        dt,
        windSpeed: 5.7,
        amplitude: 0.13,
        swayAmp: 0.09,
      });
    }

    const fwdX = Math.sin(ctrlYaw);
    const fwdZ = Math.cos(ctrlYaw);
    const rightX = Math.cos(ctrlYaw);
    const rightZ = -Math.sin(ctrlYaw);

    const canEngage = !isOnFire && (volleyTimer > 0 || (fireAllowed && activeDefense));

    for (let i = 0; i < officers.length; i++) {
      const o = officers[i];

      if (!o.alive) {
        o.flashlightGroup.visible = false;
        if (o.evacuated) {
          o.rig.root.visible = false;
          continue;
        }
        o.rig.root.visible = true;
        o.deathTimer += dt;
        o.fallT = Math.min(1, o.fallT + dt * 3.8);
        o.rig.root.rotation.x = o.fallT * (Math.PI * 0.48);
        o.rig.root.position.y = Math.max(0.08, o.curY - o.fallT * 0.35);
        if (o.deathTimer >= 13.5) {
          o.alive = true;
          o.evacuated = false;
          o.maxHp = o.baseMaxHp;
          o.hp = o.maxHp;
          o.deathTimer = 0;
          o.fallT = 0;
          if (garrisonNanjing) {
            // Deploy cleanly from the Supreme Headquarters (總司令部) Grand Steps forecourt inside Nanjing City
            o.curX = -1.5 + ((i % 3) - 1) * 0.55;
            o.curY = 0.28;
            o.curZ = njGateZ - 8.75;
            o.curYaw = 0;
          } else {
            o.curX = ctrlX;
            o.curY = 0.02;
            o.curZ = ctrlZ - 1.2;
            o.curYaw = ctrlYaw;
          }
          o.rig.root.position.set(o.curX, o.curY, o.curZ);
          o.rig.root.rotation.set(0, o.curYaw, 0);
        }
        continue;
      }

      let goalX: number;
      let goalZ: number;
      let goalY: number;

      if (garrisonNanjing && !playerSteering) {
        // Expanded Nanjing City Garrison for all 36 Police units (battlements + aprons + forecourt flanks):
        if (i >= 1 && i <= 12 && nanjingProgress >= 0.35) {
          const wallLocalX = [
            -15.6, -14.6, -13.6, -11.4, -10.3, -9.2,
            9.2, 10.3, 11.4, 13.6, 14.6, 15.6,
          ];
          goalX = -1.5 + wallLocalX[i - 1];
          goalZ = njGateZ + (i % 2 === 0 ? 0.3 : -0.15);
          goalY = 5.22;
        } else if (o.isCaptain) {
          // East ceremonial bay between HQ Honor Guard (+2.48) and Flagpole (+4.7), keeping HQ Steps clear!
          goalX = -1.5 + 3.55;
          goalZ = njGateZ - 8.35;
          goalY = 0.02;
        } else if (i >= 13 && i <= 22) {
          const apronIdx = i - 13;
          const apronRow = Math.floor(apronIdx / 5);
          const apronCol = apronIdx % 5;
          const apronLocalX = [-15.0, -13.2, -11.4, 3.2, 5.2];
          goalX = -1.5 + apronLocalX[apronCol];
          goalZ = njGateZ - 2.0 - apronRow * 1.15;
          goalY = 0.02;
        } else if (i <= 12) {
          const preCol = (i - 1) % 6;
          const preRow = Math.floor((i - 1) / 6);
          const preWallXs = [-5.85, -4.65, -2.55, 2.55, 4.65, 5.85];
          goalX = -1.5 + preWallXs[preCol];
          goalZ = njGateZ - 7.05 - preRow * 0.95;
          goalY = 0.02;
        } else {
          // Reserve constables (23..35) cleanly arrayed across HQ forecourt flanks clear of buildings
          const fIdx = i - 23;
          const flankSlots: ReadonlyArray<[number, number]> = [
            [-3.55, -8.35],
            [-5.85, -8.35],
            [5.85, -8.35],
            [-3.55, -7.1],
            [3.55, -7.1],
            [-5.4, -5.8],
            [-3.8, -5.8],
            [3.8, -5.8],
            [5.4, -5.8],
            [-5.4, -4.6],
            [-3.8, -4.6],
            [3.8, -4.6],
            [5.4, -4.6],
          ];
          const [fx, fz] = flankSlots[fIdx % flankSlots.length];
          goalX = -1.5 + fx;
          goalZ = njGateZ + fz;
          goalY = 0.02;
        }
      } else {
        // Compute Formation Slot Offset (Captain leads front-center!)
        let localRight = 0;
        let localBack = 0;
        if (o.isCaptain) {
          localRight = 0;
          localBack = -1.15;
        } else {
          const idx = i - 1; // 0..34
          if (formation === 'cordon') {
            // Wide 3-rank Street Cordon Line (12 + 12 + 11)
            const row = Math.floor(idx / 12);
            const col = idx % 12;
            const rowCount = row < 2 ? 12 : 11;
            localRight = (col - (rowCount - 1) / 2) * 0.88;
            localBack = row * 0.95;
          } else if (formation === 'escort') {
            // Protective 7x5 Escort Box
            const col = idx % 7;
            const row = Math.floor(idx / 7);
            localRight = (col - 3.0) * 0.92;
            localBack = row * 0.92;
          } else {
            // Tactical V-Wedge Assault
            const row = Math.floor((Math.sqrt(8 * idx + 1) - 1) / 2);
            const rowStart = (row * (row + 1)) / 2;
            const posInRow = idx - rowStart;
            localRight = (posInRow - row * 0.5) * 1.02;
            localBack = row * 0.92;
          }
        }

        goalX = THREE.MathUtils.clamp(ctrlX + rightX * localRight - fwdX * localBack, -36, 36);
        goalZ = THREE.MathUtils.clamp(ctrlZ + rightZ * localRight - fwdZ * localBack, -84, 44);
        goalY = 0.02;
      }

      // Night Patrol Beat: when night patrol flashlights are on & idle, police actively patrol their beat!
      if (nightFlashlightOn && !playerSteering && !activeDefense) {
        if (goalY > 2.0) {
          goalX += Math.sin(elapsedSec * 0.55 + o.phase) * 0.52;
        } else {
          goalX += Math.sin(elapsedSec * 0.52 + o.phase) * 0.65;
          goalZ += Math.cos(elapsedSec * 0.44 + o.phase) * 0.42;
        }
      }

      // Unified Zhonghua Gate, Moat Bridge, Staircase-Bypass & interior stone-ramp navigation
      computeNanjingRampStep(
        o.curX,
        o.curY,
        o.curZ,
        goalX,
        goalY,
        goalZ,
        njGateZ,
        nanjingProgress,
        _rampOut,
        njGateZ < -26.0,
        gateOpen,
      );
      const dx = _rampOut.x - o.curX;
      const dz = _rampOut.z - o.curZ;
      const dist = Math.hypot(dx, dz);
      const directDist = Math.hypot(goalX - o.curX, goalZ - o.curZ);
      let moving = false;

      if (dist > 0.08 && (directDist > 0.08 || Math.abs(_rampOut.y - o.curY) > 0.25)) {
        const moveSpd = dist > 5 ? 8.4 : nightFlashlightOn && !playerSteering && !activeDefense ? 2.1 : 6.4;
        const step = Math.min(dist, moveSpd * dt);
        o.curX += (dx / dist) * step;
        o.curZ += (dz / dist) * step;
        o.curYaw = lerpAngle(o.curYaw, Math.atan2(dx, dz), 1 - Math.exp(-10 * dt));
        moving = true;
      }
      const targetY =
        _rampOut.y < 1.0 ? Math.max(_rampOut.y, sampleMoatBridgeFloorY(o.curX, o.curZ)) : _rampOut.y;
      o.curY = THREE.MathUtils.damp(o.curY, targetY, targetY > 1.0 ? 22 : 12, dt);
      // Police sharpshooters stationed atop the Nanjing City wall gain 2x Max HP & parapet recovery (城上防禦兩倍血量＋掩體防護)
      const onCityWall = o.curY >= 4.0;
      const desiredMaxHp = onCityWall ? o.baseMaxHp * 2 : o.baseMaxHp;
      if (o.maxHp !== desiredMaxHp) {
        const hpRatio = o.maxHp > 0 ? o.hp / o.maxHp : 1;
        o.maxHp = desiredMaxHp;
        o.hp = Math.max(1, Math.min(o.maxHp, Math.round(o.maxHp * hpRatio)));
      }
      if (onCityWall && o.hp < o.maxHp) {
        o.hp = Math.min(o.maxHp, o.hp + 7.5 * dt);
      }

      _officerMoved[i] = moving ? 1 : 0;
      if (
        worldColliders &&
        worldColliderCount > 0 &&
        (moving || _officerCollideInit[i] === 0 || (curFrame & 31) === (i & 31))
      ) {
        resolveCircleVsWorld(o.curX, o.curY, o.curZ, 0.38, worldColliders, worldColliderCount, _colOut);
        o.curX = _colOut.x;
        o.curZ = _colOut.z;
        _officerCollideInit[i] = 1;
      }

      const enemy = canEngage ? findNearestEnemy(o.curX, o.curZ) : null;
      const maxRange = o.curY > 2.0 ? 64.0 : 42.0;
      const aimTarget = enemy && enemy.dist <= maxRange ? enemy : null;

      if (!moving) {
        const targetYaw = aimTarget
          ? Math.atan2(aimTarget.x - o.curX, aimTarget.z - o.curZ)
          : ctrlYaw;
        o.curYaw = lerpAngle(o.curYaw, targetYaw, 1 - Math.exp(-9 * dt));
      }

      o.rig.root.position.set(o.curX, o.curY, o.curZ);
      o.rig.root.rotation.set(0, o.curYaw, 0);

      // Walk / Aiming / Banner Holding Posture + Night Patrol Flashlight Sweep (smooth continuous phase + damped poses)
      o.flashlightGroup.visible = nightFlashlightOn;
      const poseAlpha = 1 - Math.exp(-12 * dt);
      let targetLeftLeg = 0;
      let targetRightLeg = 0;
      let targetLeftArm = o.isCaptain ? -0.28 : -0.12;
      let targetRightArm = -0.32;
      let targetRightForearm = -0.25;
      let targetTorsoX = 0;
      if (moving) {
        o.walkPhase += dt * 7.8;
        const stride = Math.sin(o.walkPhase) * 0.46;
        targetLeftLeg = stride;
        targetRightLeg = -stride;
        targetLeftArm = o.isCaptain ? -0.34 : -stride * 0.42;
        targetRightArm = -0.68;
        targetRightForearm = -0.35;
        targetTorsoX = 0.08;
      } else if (aimTarget) {
        targetLeftLeg = -0.16;
        targetRightLeg = 0.18;
        targetLeftArm = o.isCaptain ? -0.32 : -1.05;
        targetRightArm = -1.28;
        targetRightForearm = -0.22;
        targetTorsoX = 0.08;
      }
      o.wasMoving = moving;
      o.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(o.rig.leftLeg.rotation.x, targetLeftLeg, poseAlpha);
      o.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(o.rig.rightLeg.rotation.x, targetRightLeg, poseAlpha);
      o.rig.leftArm.rotation.x = THREE.MathUtils.lerp(o.rig.leftArm.rotation.x, targetLeftArm, poseAlpha);
      o.rig.rightArm.rotation.x = THREE.MathUtils.lerp(o.rig.rightArm.rotation.x, targetRightArm, poseAlpha);
      o.rig.rightForearm.rotation.x = THREE.MathUtils.lerp(o.rig.rightForearm.rotation.x, targetRightForearm, poseAlpha);
      o.rig.torso.rotation.x = THREE.MathUtils.lerp(o.rig.torso.rotation.x, targetTorsoX, poseAlpha);

      if (nightFlashlightOn) {
        const sweep = Math.sin(elapsedSec * 1.65 + o.phase * 1.4) * 0.4;
        if (o.isCaptain) {
          o.flashlightGroup.rotation.y = sweep;
        } else if (!aimTarget) {
          o.rig.leftArm.rotation.x = -0.96;
          o.rig.leftArm.rotation.y = sweep;
          o.rig.leftForearm.rotation.x = -0.32;
        } else {
          o.rig.leftArm.rotation.y = 0;
        }
      } else {
        o.rig.leftArm.rotation.y = 0;
        if (o.isCaptain) o.flashlightGroup.rotation.y = 0;
      }
      if (o.isCaptain && bannerPivotRef) {
        // Keep the Police Company Guidon vertical & dignified in every stance
        bannerPivotRef.rotation.x = -(o.rig.leftArm.rotation.x + o.rig.torso.rotation.x);
      }

      // Carbine Firing & Tracer Dispatch
      o.flashTimer = Math.max(0, o.flashTimer - dt);
      o.muzzleMesh.visible = o.flashTimer > 0;

      if (aimTarget && canEngage) {
        o.shotCooldown -= dt;
        if (o.shotCooldown <= 0) {
          o.shotCooldown = (volleyTimer > 0 ? 0.38 : 0.88) + ((i * 0.13) % 0.32);
          o.flashTimer = 0.075;
          o.muzzleMesh.visible = true;
          _muzzleWorld.set(
            o.curX + Math.sin(o.curYaw) * 0.75,
            o.curY + 1.22,
            o.curZ + Math.cos(o.curYaw) * 0.75,
          );

          const tr = tracers[nextTracerIdx % tracers.length];
          nextTracerIdx += 1;
          tr.active = true;
          tr.age = 0;
          tr.duration = 0.14;
          tr.startPos.copy(_muzzleWorld);
          tr.endPos.set(aimTarget.x, 1.05, aimTarget.z);
          tr.mesh.position.copy(_muzzleWorld);
          tr.mesh.lookAt(tr.endPos);
          tr.mesh.visible = true;

          onDealDamage(
            aimTarget.kind,
            aimTarget.idx,
            aimTarget.kind === 'tank' ? 16 : 30,
            aimTarget.x - o.curX,
            aimTarget.z - o.curZ,
          );
          if (i % 3 === 0) onRifleShot?.();
        }
      }
    }

    // Update Pooled Police Carbine Tracers
    for (let t = 0; t < tracers.length; t++) {
      const tr = tracers[t];
      if (!tr.active) continue;
      tr.age += dt;
      const u = tr.age / tr.duration;
      if (u >= 1) {
        tr.active = false;
        tr.mesh.visible = false;
        continue;
      }
      tr.mesh.position.lerpVectors(tr.startPos, tr.endPos, u);
    }

    // Pairwise solid body separation among living police officers + final world wall clamp
    const sepMin = 0.68;
    const sepMinSq = sepMin * sepMin;
    _officerPushed.fill(0);
    for (let i = 0; i < officers.length; i++) {
      const a = officers[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < officers.length; j++) {
        const b = officers[j];
        if (!b.alive) continue;
        if (Math.abs(a.curY - b.curY) > 1.2) continue;
        const dx = b.curX - a.curX;
        const dz = b.curZ - a.curZ;
        const d2 = dx * dx + dz * dz;
        if (d2 < sepMinSq) {
          const d = d2 > 1e-6 ? Math.sqrt(d2) : 0.001;
          const push = (sepMin - d) * 0.5;
          const nx = d2 > 1e-6 ? dx / d : 1;
          const nz = d2 > 1e-6 ? dz / d : 0;
          a.curX -= nx * push;
          a.curZ -= nz * push;
          b.curX += nx * push;
          b.curZ += nz * push;
          _officerPushed[i] = 1;
          _officerPushed[j] = 1;
        }
      }
    }
    for (let i = 0; i < officers.length; i++) {
      const o = officers[i];
      if (o.alive) {
        if (o.curY > 4.6 && o.curZ > njGateZ - 1.2) {
          // Keep wall-top police strictly within the safe walkway depth (clear of front merlons & rear parapet)
          o.curZ = THREE.MathUtils.clamp(o.curZ, njGateZ - 0.85, njGateZ + 0.78);
        } else if (
          worldColliders &&
          worldColliderCount > 0 &&
          _officerPushed[i] === 1
        ) {
          resolveCircleVsWorld(o.curX, o.curY, o.curZ, 0.38, worldColliders, worldColliderCount, _colOut);
          o.curX = _colOut.x;
          o.curZ = _colOut.z;
        }
        if (_officerMoved[i] === 1 || _officerPushed[i] === 1 || (curFrame & 31) === (i & 31)) {
          o.rig.root.position.set(o.curX, o.curY, o.curZ);
        }
      }
      const info = _unitInfoBuf[i];
      info.x = o.curX;
      info.y = o.curY;
      info.z = o.curZ;
      info.hp = o.hp;
      info.maxHp = o.maxHp;
      info.alive = o.alive;
    }
  };

  return {
    group,
    getAliveCount: () => {
      let c = 0;
      for (let i = 0; i < officers.length; i++) {
        if (officers[i].alive) c += 1;
      }
      return c;
    },
    getTotalCount: () => officers.length,
    getCompanyPosition: (out: THREE.Vector3) => {
      out.set(ctrlX, 0.02, ctrlZ);
    },
    getUnitInfos: () => _unitInfoBuf,
    damageUnit,
    setUnitEvacuated: (idx: number, evacuated: boolean) => {
      if (idx < 0 || idx >= officers.length) return;
      const o = officers[idx];
      o.evacuated = evacuated;
      o.rig.root.visible = !evacuated;
    },
    healUnit: (
      idx: number,
      healAmount: number,
      allowRevive = true,
      respawnX?: number,
      respawnZ?: number,
    ): boolean => {
      if (idx < 0 || idx >= officers.length) return false;
      const o = officers[idx];
      if (!o.alive) {
        if (!allowRevive) return false;
        o.alive = true;
        o.evacuated = false;
        o.rig.root.visible = true;
        o.hp = Math.min(o.maxHp, Math.max(Math.round(o.maxHp * 0.92), healAmount));
        o.deathTimer = 0;
        o.fallT = 0;
        if (respawnX !== undefined && respawnZ !== undefined) {
          o.curX = respawnX;
          o.curZ = respawnZ;
          o.curY = 0.02;
          o.rig.root.position.set(o.curX, o.curY, o.curZ);
        }
        o.rig.root.rotation.set(0, o.curYaw, 0);
        return true;
      }
      if (o.hp >= o.maxHp) return false;
      o.hp = Math.min(o.maxHp, o.hp + healAmount);
      return true;
    },
    damageUnitsInRadius,
    syncDynamicMatrices: () => {
      for (let t = 0; t < tracers.length; t++) {
        if (tracers[t].active) {
          tracers[t].mesh.updateMatrixWorld(false);
        }
      }
    },
    update,
    dispose: () => {
      customTextures.forEach((t) => t.dispose());
    },
  };
}
