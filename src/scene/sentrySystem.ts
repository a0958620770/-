import * as THREE from 'three';
import { AirbaseControlState, buildNanjingAirbaseSystem } from './airbaseSystem';
import { buildChiangCommander, ChiangWeaponType } from './chiangCommander';
import { ChiangShoeId, SHOE_BY_ID } from './shoeShopCatalog';
import {
  BulletRaycastHit,
  computeNanjingGateWaypoint,
  computeNanjingRampStep,
  createWorldColliderPool,
  populateWorldColliders,
  RampStepOut,
  raycastWorldWalls,
  resolveCircleVsWorld,
  sampleMoatBridgeFloorY,
  sampleNanjingFloorY,
  XZOut,
} from './collisionPhysics';
import { buildSiteWorkLantern, CraftsmanRig, createCraftsman } from './constructionCrew';
import type { FxLightOut } from './dayNightSystem';
import {
  createHoistedFlagGeometry,
  getGlobalWindState,
  type HoistedFlagCloth,
  updateHoistedFlagWave,
} from './flagAnimation';
import {
  createEnemyRagdollState,
  type EnemyRagdollState,
  initEnemyRagdoll,
  resetEnemyRagdoll,
  stepEnemyRagdoll,
} from './ragdollPhysics';
import { buildEnemyAirNavySystem } from './enemyAirNavySystem';
import { buildEnemyTankCompany } from './enemyTankSystem';
import { buildFieldHospitalSystem, PatientQueryResult } from './fieldHospitalSystem';
import { attachPatrolFlashlight, isNightFlashlightActive } from './flashlightHelper';
import { buildIjaEliteSystem, IjaTargetHit } from './ijaEliteSystem';
import { buildLandmineSystem } from './landmineSystem';
import { SiheyuanMaterials } from './materials';
import {
  buildNanjingCityFortress,
  NANJING_BASE_GATE_Z,
  NANJING_CENTER_X,
  NANJING_HQ_LOCAL_Z,
} from './nanjingCitySystem';
import {
  buildNavyAndWhampoaSystem,
  NavyControlState,
  NavyFleetStance,
} from './navyAndWhampoaSystem';
import {
  buildPoliceCompanySystem,
  PoliceCompanyControlInput,
  PoliceFormation,
  PoliceTargetQueryResult,
} from './policeCompanySystem';
import { DestructibleBuildingTarget } from './siheyuanBuilder';
import { buildSouthEnemyCity } from './southEnemyCitySystem';
import { mergeStaticMeshesByMaterial, optimizeCraftsmanRig } from './meshOptimizer';

export type {
  AirbaseControlState,
  ChiangWeaponType,
  NavyControlState,
  NavyFleetStance,
  PoliceCompanyControlInput,
  PoliceFormation,
};

export type ArmyOrder = 'patrol' | 'drill' | 'hold' | 'charge' | 'surge' | 'nanjing';
export type EnemyOrder = 'standby' | 'assault' | 'defense' | 'surge';
export type DetonateTargetId = 'zhengfang' | 'eastXiangfang' | 'westXiangfang' | 'daozuo' | 'all';

export interface RallyPoint {
  x: number;
  z: number;
}

export interface ChiangControlInput {
  active: boolean;
  firstPerson?: boolean;
  weapon?: ChiangWeaponType;
  shoe?: ChiangShoeId;
  holdFlag?: boolean;
  aiming?: boolean;
  aimYaw?: number;
  aimPitch?: number;
  eyeBobY?: number;
  moveX: number;
  moveZ: number;
  sprint: boolean;
  clickMoveTarget: RallyPoint | null;
  fireNonce: number;
  fireHeld?: boolean;
  reloading?: boolean;
  jumpNonce?: number;
  rallyNonce: number;
  strikeNonce: number;
  resetNonce: number;
}

export interface ArmyDirectControlInput {
  active: boolean;
  moveX: number;
  moveZ: number;
  sprint: boolean;
  fireAllowed: boolean;
  formation: 'square' | 'line' | 'wedge';
  volleyNonce: number;
  clickMoveTarget: RallyPoint | null;
}

export interface MortarControlState {
  targetX: number;
  targetZ: number;
  elevationDeg: number;
  autoFire: boolean;
  showReticle: boolean;
  fireNonce: number;
}

export interface FriendlyArtilleryControlState {
  enabled: boolean;
  autoTarget: boolean;
  targetX: number;
  targetZ: number;
  showReticle: boolean;
  fireNonce: number;
  deployToNanjing: boolean;
  bombardEnemyCity?: boolean;
}

export interface CombatStats {
  enemyKills: number;
  friendlyLosses: number;
  enemiesAlive: number;
  regularsAlive: number;
  damagedBuildings: number;
  buildingIntegrityPct: number;
  repairingActive: boolean;
  fortifyPct: number;
  nanjingPct: number;
  gateLmgsOnline: boolean;
  airbasePct: number;
  bombersReady: boolean;
  bombersAirborne: number;
  enemyTanksAlive: number;
  policeAlive: number;
  ijaAlive: number;
  hospitalRescues: number;
  hospitalActiveMedics: number;
  hospitalCarrying: number;
  hospitalTreating: number;
  hospitalRevivals: number;
  nanjingCivilians: number;
  nanjingIntegrityPct?: number;
  nanjingRuinedZones?: number;
  southCityIntegrityPct?: number;
  southCityRuinedZones?: number;
  plantedLadders?: number;
  armedMines?: number;
  totalMines?: number;
  enemyShipsAlive?: number;
  enemyPlanesActive?: number;
}

export interface SentrySystemHandle {
  group: THREE.Group;
  update: (
    elapsedSec: number,
    deltaSec: number,
    intruderMode: boolean,
    isOnFire?: boolean,
    armyOrder?: ArmyOrder,
    rallyPoint?: RallyPoint | null,
    mortarControl?: MortarControlState,
    cameraYaw?: number,
    enemyOrder?: EnemyOrder,
    enemyTargetPoint?: RallyPoint | null,
    enemySpawnNonce?: number,
    enemyArtilleryActive?: boolean,
    repairDispatchNonce?: number,
    friendlyArtControl?: FriendlyArtilleryControlState,
    friendlySpawnNonce?: number,
    detonateRequest?: { id: DetonateTargetId; nonce: number } | null,
    chiangControl?: ChiangControlInput,
    friendlyContinuousSpawn?: boolean,
    fortifyActive?: boolean,
    nanjingBuildActive?: boolean,
    nanjingBoostNonce?: number,
    armyDirectControl?: ArmyDirectControlInput,
    nanjingForward?: boolean,
    airbaseControl?: AirbaseControlState,
    enemyTanksAttack?: boolean,
    policeControl?: PoliceCompanyControlInput,
    ijaAttack?: boolean,
    nanjingGateOpen?: boolean,
    medicSurgeNonce?: number,
    timeCurrent?: number,
    nightFlashlight?: boolean,
    navyControl?: NavyControlState,
    enemyAirAttack?: boolean,
    enemyNavyAttack?: boolean,
    mealTimeActive?: boolean,
    grainStock?: number,
    barracksRestActive?: boolean,
  ) => void;
  applyHarvestSupply: (yieldJin: number) => void;
  getChiangPosition: (out: THREE.Vector3) => void;
  getChiangPose: (out: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    moving: boolean;
    sprinting: boolean;
    firing: boolean;
    rallying: boolean;
    shotSeq: number;
    nearShoeShop: boolean;
    nearWeaponShop: boolean;
  }) => void;
  getChiangCrosshairState: (out: {
    onEnemy: boolean;
    hitSeq: number;
    headshot: boolean;
    friendlyFireSeq?: number;
  }) => void;
  getArmySquadPosition: (out: THREE.Vector3) => void;
  getPoliceCompanyPosition: (out: THREE.Vector3) => void;
  getNanjingGateTargets: () => THREE.Object3D[];
  findNearestMarketEnemy: (
    fromX: number,
    fromZ: number,
  ) => {
    kind: 'raider' | 'guard' | 'lmg' | 'artcrew' | 'ija' | 'tank' | 'plane' | 'ship';
    idx: number;
    x: number;
    y: number;
    z: number;
    dist: number;
  } | null;
  damageEnemySupport: (
    kind: 'raider' | 'guard' | 'lmg' | 'artcrew' | 'ija' | 'tank' | 'plane' | 'ship',
    idx: number,
    dmg: number,
    dirX: number,
    dirZ: number,
  ) => void;
  getWorldColliders: () => ReturnType<typeof createWorldColliderPool>;
  getWorldColliderCount: () => number;
  getFxLight: (out: FxLightOut) => void;
  postOptimizeMerge: () => void;
  syncDynamicMatrices: () => void;
  dispose: () => void;
}

// All enemy combatants (including front-row LMG gunners & artillery crews) can be shot and killed
type EnemyTargetKind = 'none' | 'raider' | 'guard' | 'lmg' | 'artcrew' | 'ija' | 'tank' | 'plane' | 'ship';
type AlliedFaction = 'roc' | 'us' | 'uk' | 'ussr' | 'france' | 'rok' | 'gongnong' | 'balu' | 'xinsi';

interface EnemyTargetProxy {
  curX: number;
  curY: number;
  curZ: number;
  state: 'alive' | 'dead';
}

interface ShooterUnit {
  rig: CraftsmanRig;
  rifle: THREE.Group;
  flashlightGroup: THREE.Group;
  muzzleAnchor: THREE.Object3D;
  muzzleMesh: THREE.Mesh;
  baseX: number;
  baseY: number;
  baseZ: number;
  combatX: number;
  combatZ: number;
  curX: number;
  curY: number;
  curZ: number;
  curYaw: number;
  walkPhase: number;
  moveBlend: number;
  wasMoving: boolean;
  patrolSpanX: number;
  kind: 'sentry' | 'regular';
  faction?: AlliedFaction;
  flagMesh?: THREE.Mesh | null;
  flagCloth?: HoistedFlagCloth | null;
  isLmg: boolean;
  lastShotCycle: number;
  shotHitDealt: boolean;
  shotWillHit: boolean;
  shotMissX: number;
  shotMissY: number;
  shotMissZ: number;
  shotTargetKind: EnemyTargetKind;
  shotTargetIdx: number;
  lmgCooldown: number;
  lmgBurstLeft: number;
  lmgFlashTimer: number;
  lmgTracerTimer: number;
  lmgTracerStartX: number;
  lmgTracerStartY: number;
  lmgTracerStartZ: number;
  lmgTracerEndX: number;
  lmgTracerEndY: number;
  lmgTracerEndZ: number;
  hp: number;
  baseMaxHp: number;
  maxHp: number;
  state: 'alive' | 'dead';
  beingEvacuated: boolean;
  deathTimer: number;
  fallDir: number;
  fallRoll: number;
  fallT: number;
  hitFlinch: number;
  bayonetCooldown: number;
  poolIdx: number;
  helmMesh?: THREE.Object3D | null;
  slungRifle?: THREE.Group | null;
  eatBowl?: THREE.Group | null;
  eatChopsticks?: THREE.Group | null;
  eatBandage?: THREE.Object3D | null;
  hasRaggedBandage?: boolean;
  nearestEnemyCache: {
    valid: boolean;
    kind: EnemyTargetKind;
    idx: number;
    dist: number;
    x: number;
    y: number;
    z: number;
  };
  retargetTimer: number;
  shotBlocked: boolean;
  eatH1: number;
  eatH2: number;
  eatH3: number;
  eatStyleIdx: number;
  eatSpd: number;
  eatPh: number;
  eatYawBias: number;
  eatLeanBias: number;
  eatHelmTiltY: number;
  eatHelmTiltZ: number;
  eatHelmPitch: number;
}

interface CombatEnemyUnit {
  rig: CraftsmanRig;
  flashlightGroup: THREE.Group;
  isGuard: boolean;
  isKpa?: boolean;
  isManchukuo?: boolean;
  flagMesh?: THREE.Mesh | null;
  flagCloth?: HoistedFlagCloth | null;
  isRifleman: boolean;
  isSmg: boolean;
  muzzleAnchor: THREE.Object3D | null;
  muzzleMesh: THREE.Mesh | null;
  spawnX: number;
  spawnZ: number;
  targetX: number;
  targetZ: number;
  patrolSpanX: number;
  phaseOffset: number;
  curX: number;
  curY: number;
  curZ: number;
  curYaw: number;
  walkPhase: number;
  wasMoving: boolean;
  hp: number;
  maxHp: number;
  state: 'alive' | 'dead';
  corpseTimer: number;
  velX: number;
  velY: number;
  velZ: number;
  fallT: number;
  fallDir: number;
  fallSpin: number;
  fallRoll: number;
  deathKind?: 'body' | 'headshot' | 'blast';
  ragdoll?: EnemyRagdollState;
  hitFlinch: number;
  staggerTimer?: number;
  woundStage?: number;
  lastShotCycle: number;
  shotDealt: boolean;
  shotTargetRegIdx: number;
  meleeCooldown: number;
  poolIdx: number;
  shotBlocked?: boolean;
  shotEndX?: number;
  shotEndY?: number;
  shotEndZ?: number;
}

const _dummy = new THREE.Object3D();
const _hpEnemyColor = new THREE.Color(0xef4444);
const _hpFriendlyColor = new THREE.Color(0x22c55e);

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

/**
 * High-Detail 3D Mauser Kar98k / Chiang Kai-shek Type 24 Rifle (高精細毛瑟 98k / 中正式步槍)
 * Origin at trigger/stock grip, barrel pointing forward along +Z.
 */
function buildKar98kRifle(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  withBayonet = false,
): THREE.Group {
  const rifle = new THREE.Group();

  // Contoured Walnut Buttstock, Wrist Grip, Steel Buttplate & Sling Cutout
  const butt = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.052, 0.122, 0.33)), mats.darkTimber);
  butt.position.set(0, -0.028, -0.225);
  butt.rotation.x = 0.09;
  rifle.add(butt);

  const buttPlate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.055, 0.126, 0.014)), mats.steelBlade);
  buttPlate.position.set(0, -0.042, -0.39);
  buttPlate.rotation.x = 0.09;
  rifle.add(buttPlate);

  const wrist = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.044, 0.068, 0.12)), mats.darkTimber);
  wrist.position.set(0, -0.008, -0.065);
  wrist.rotation.x = 0.24;
  rifle.add(wrist);

  const foreStock = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.05, 0.078, 0.62)), mats.darkTimber);
  foreStock.position.set(0, 0.006, 0.22);
  rifle.add(foreStock);

  // Upper wooden handguard enclosing rear barrel + tangent ladder rear sight block
  const guard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.044, 0.032, 0.38)), mats.rawPineTimber);
  guard.position.set(0, 0.048, 0.28);
  rifle.add(guard);

  // Trigger guard, curved trigger & internal 5-round Mauser magazine floorplate
  const trigGuard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.016, 0.006, 0.088)), mats.steelBlade);
  trigGuard.position.set(0, -0.048, 0.008);
  rifle.add(trigGuard);
  const trigFront = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.016, 0.03, 0.007)), mats.steelBlade);
  trigFront.position.set(0, -0.033, 0.05);
  rifle.add(trigFront);
  const trigger = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.006, 0.022, 0.008)), mats.steelBlade);
  trigger.position.set(0, -0.032, 0.005);
  trigger.rotation.x = -0.25;
  rifle.add(trigger);
  const magFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.036, 0.012, 0.11)), mats.steelBlade);
  magFloor.position.set(0, -0.034, 0.105);
  rifle.add(magFloor);

  // Cylindrical milled Mauser 98 steel receiver, loading bridge & turned-down bolt with spherical knob
  const recCylGeo = trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.22, 6));
  recCylGeo.rotateX(Math.PI / 2);
  const receiver = new THREE.Mesh(recCylGeo, mats.steelBlade);
  receiver.position.set(0, 0.046, 0.04);
  rifle.add(receiver);

  const boltStemGeo = trackGeo(new THREE.CylinderGeometry(0.0075, 0.0075, 0.058, 4));
  boltStemGeo.rotateZ(Math.PI / 2);
  const bolt = new THREE.Mesh(boltStemGeo, mats.steelBlade);
  bolt.position.set(-0.034, 0.044, -0.015);
  bolt.rotation.z = -0.45;
  rifle.add(bolt);
  const boltKnob = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.013, 5, 3)), mats.steelBlade);
  boltKnob.position.set(-0.058, 0.031, -0.015);
  rifle.add(boltKnob);

  // Graduated tangent rear sight leaf
  const rearSight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.022, 0.018, 0.068)), mats.steelBlade);
  rearSight.position.set(0, 0.068, 0.195);
  rifle.add(rearSight);

  // Long tapered steel barrel, underbarrel steel cleaning rod, twin H-bands & hooded front sight
  const barrelGeo = trackGeo(new THREE.CylinderGeometry(0.0135, 0.0175, 0.74, 6));
  barrelGeo.rotateX(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, mats.steelBlade);
  barrel.position.set(0, 0.054, 0.455);
  rifle.add(barrel);

  const rodGeo = trackGeo(new THREE.CylinderGeometry(0.0045, 0.0045, 0.32, 4));
  rodGeo.rotateX(Math.PI / 2);
  const cleanRod = new THREE.Mesh(rodGeo, mats.steelBlade);
  cleanRod.position.set(0, 0.026, 0.62);
  rifle.add(cleanRod);

  const bandGeo = trackGeo(new THREE.BoxGeometry(0.055, 0.066, 0.028));
  for (const bz of [0.38, 0.54]) {
    const band = new THREE.Mesh(bandGeo, mats.steelBlade);
    band.position.set(0, 0.034, bz);
    rifle.add(band);
  }

  const frontSightPost = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.01, 0.028, 0.018)), mats.steelBlade);
  frontSightPost.position.set(0, 0.074, 0.785);
  rifle.add(frontSightPost);
  const sightHoodGeo = trackGeo(new THREE.TorusGeometry(0.014, 0.0032, 3, 6));
  const sightHood = new THREE.Mesh(sightHoodGeo, mats.steelBlade);
  sightHood.position.set(0, 0.078, 0.785);
  rifle.add(sightHood);

  // Fixed Steel Bayonet (中正式刺刀) with crossguard hilt, wooden grip scales & tapered fuller blade
  if (withBayonet) {
    const hilt = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.022, 0.028, 0.1)), mats.darkTimber);
    hilt.position.set(0, 0.016, 0.67);
    rifle.add(hilt);
    const crossGuard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.026, 0.072, 0.014)), mats.steelBlade);
    crossGuard.position.set(0, 0.028, 0.722);
    rifle.add(crossGuard);
    const blade = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.011, 0.026, 0.31)), mats.steelBlade);
    blade.position.set(0, 0.018, 0.885);
    rifle.add(blade);
  }

  return rifle;
}

/**
 * High-Detail 3D Type 73 / ZB-26 Light Machine Gun (高精細 73式 / 捷克式輕機槍)
 * Finned cooling barrel, top curved 30-round ribbed magazine, wooden carry handle,
 * hinged shoulder rest buttstock, gas cylinder, trumpet flash hider & spiked V-bipod.
 */
function buildType73LMG(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const lmg = new THREE.Group();

  // Heavy milled steel receiver + top dust-cover feed port + right charging handle
  const rec = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.072, 0.094, 0.45)), mats.steelBlade);
  rec.position.set(0, 0.02, 0.045);
  lmg.add(rec);

  const recTopCover = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.022, 0.34)), mats.steelBlade);
  recTopCover.position.set(0, 0.074, 0.04);
  lmg.add(recTopCover);

  const chHandle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.036, 0.016, 0.022)), mats.steelBlade);
  chHandle.position.set(-0.048, 0.034, -0.02);
  lmg.add(chHandle);

  // Wooden buttstock with hinged steel buttplate, top shoulder rest flap & ergonomic pistol grip + trigger guard
  const stock = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.056, 0.112, 0.34)), mats.darkTimber);
  stock.position.set(0, -0.015, -0.32);
  stock.rotation.x = 0.08;
  lmg.add(stock);
  const stockPlate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.12, 0.016)), mats.steelBlade);
  stockPlate.position.set(0, -0.028, -0.49);
  stockPlate.rotation.x = 0.08;
  lmg.add(stockPlate);
  const shoulderRest = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.056, 0.01, 0.095)), mats.steelBlade);
  shoulderRest.position.set(0, 0.036, -0.44);
  lmg.add(shoulderRest);

  const grip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.04, 0.124, 0.052)), mats.darkTimber);
  grip.position.set(0, -0.086, -0.102);
  grip.rotation.x = -0.28;
  lmg.add(grip);
  const tgLoop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.018, 0.008, 0.082)), mats.steelBlade);
  tgLoop.position.set(0, -0.068, -0.04);
  lmg.add(tgLoop);
  const trig = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.008, 0.028, 0.01)), mats.steelBlade);
  trig.position.set(0, -0.048, -0.048);
  trig.rotation.x = -0.22;
  lmg.add(trig);

  // Signature top-mounted curved 30-round ribbed box magazine + reinforced feed collar
  const magCollar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.056, 0.032, 0.088)), mats.steelBlade);
  magCollar.position.set(0, 0.092, 0.105);
  lmg.add(magCollar);
  const magLower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.042, 0.155, 0.072)), mats.darkTimber);
  magLower.position.set(0, 0.165, 0.112);
  magLower.rotation.x = 0.14;
  lmg.add(magLower);
  const magUpper = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.04, 0.135, 0.068)), mats.steelBlade);
  magUpper.position.set(0, 0.285, 0.144);
  magUpper.rotation.x = 0.34;
  lmg.add(magUpper);
  const magRib = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.048, 0.14, 0.016)), mats.steelBlade);
  magRib.position.set(0, 0.21, 0.124);
  magRib.rotation.x = 0.22;
  lmg.add(magRib);

  // Quick-change barrel carry handle with wooden grip sleeve + offset rear aperture sight
  const handlePost = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.014, 0.065, 0.02)), mats.steelBlade);
  handlePost.position.set(0.036, 0.085, 0.26);
  lmg.add(handlePost);
  const handleGripGeo = trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.11, 5));
  handleGripGeo.rotateX(Math.PI / 2);
  const handleGrip = new THREE.Mesh(handleGripGeo, mats.rawPineTimber);
  handleGrip.position.set(0.036, 0.118, 0.21);
  lmg.add(handleGrip);

  // Heavy Finned Quick-Change Cooling Barrel (7 radial cooling fins!) + lower gas cylinder + regulator + conical flash hider
  const barrelGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.022, 0.68, 6));
  barrelGeo.rotateX(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, mats.steelBlade);
  barrel.position.set(0, 0.036, 0.56);
  lmg.add(barrel);

  const finGeo = trackGeo(new THREE.CylinderGeometry(0.033, 0.033, 0.012, 6));
  finGeo.rotateX(Math.PI / 2);
  for (let fi = 0; fi < 7; fi++) {
    const fin = new THREE.Mesh(finGeo, mats.steelBlade);
    fin.position.set(0, 0.036, 0.3 + fi * 0.034);
    lmg.add(fin);
  }

  const gasGeo = trackGeo(new THREE.CylinderGeometry(0.013, 0.015, 0.44, 5));
  gasGeo.rotateX(Math.PI / 2);
  const gasTube = new THREE.Mesh(gasGeo, mats.steelBlade);
  gasTube.position.set(0, -0.008, 0.45);
  lmg.add(gasTube);

  const gasBlock = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.032, 0.068, 0.044)), mats.steelBlade);
  gasBlock.position.set(0, 0.022, 0.66);
  lmg.add(gasBlock);

  // Tall protective front sight ears
  for (const fx of [-0.012, 0.012]) {
    const fEar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.006, 0.045, 0.022)), mats.steelBlade);
    fEar.position.set(fx, 0.072, 0.78);
    lmg.add(fEar);
  }

  const flashGeo = trackGeo(new THREE.CylinderGeometry(0.03, 0.016, 0.115, 6));
  flashGeo.rotateX(Math.PI / 2);
  const flashHider = new THREE.Mesh(flashGeo, mats.steelBlade);
  flashHider.position.set(0, 0.036, 0.93);
  lmg.add(flashHider);

  // Deployed front V-bipod legs with spiked skid feet
  const bipodGeo = trackGeo(new THREE.CylinderGeometry(0.011, 0.009, 0.34, 5));
  const footGeo = trackGeo(new THREE.BoxGeometry(0.046, 0.014, 0.056));
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(bipodGeo, mats.steelBlade);
    leg.position.set(side * 0.1, -0.145, 0.46);
    leg.rotation.z = side * 0.42;
    leg.rotation.x = 0.12;
    lmg.add(leg);
    const foot = new THREE.Mesh(footGeo, mats.steelBlade);
    foot.position.set(side * 0.168, -0.295, 0.485);
    lmg.add(foot);
  }

  return lmg;
}

/**
 * High-Detail 3D Assault Submachine Gun (高精細敵軍突擊衝鋒槍) for Enemy Assault Raiders
 */
function buildEnemySmg(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const smg = new THREE.Group();

  // Wooden buttstock + steel buttplate + angled pistol grip + open trigger guard
  const stock = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.044, 0.098, 0.25)), mats.darkTimber);
  stock.position.set(0, -0.018, -0.165);
  stock.rotation.x = 0.09;
  smg.add(stock);
  const sPlate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.048, 0.102, 0.014)), mats.steelBlade);
  sPlate.position.set(0, -0.03, -0.292);
  sPlate.rotation.x = 0.09;
  smg.add(sPlate);

  const grip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.036, 0.105, 0.046)), mats.darkTimber);
  grip.position.set(0, -0.068, -0.025);
  grip.rotation.x = -0.28;
  smg.add(grip);
  const tg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.016, 0.007, 0.068)), mats.steelBlade);
  tg.position.set(0, -0.056, 0.032);
  smg.add(tg);

  // Cylindrical blued steel receiver + side charging handle + rear flip sight
  const recCylGeo = trackGeo(new THREE.CylinderGeometry(0.028, 0.028, 0.3, 6));
  recCylGeo.rotateX(Math.PI / 2);
  const receiver = new THREE.Mesh(recCylGeo, mats.steelBlade);
  receiver.position.set(0, 0.032, 0.085);
  smg.add(receiver);

  const boltHandle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.034, 0.012, 0.016)), mats.steelBlade);
  boltHandle.position.set(0.034, 0.036, 0.04);
  smg.add(boltHandle);

  const rearSight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.022, 0.02, 0.024)), mats.steelBlade);
  rearSight.position.set(0, 0.064, -0.025);
  smg.add(rearSight);

  // Magazine well + curved 32-round ribbed box magazine + floorplate
  const magWell = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.044, 0.055, 0.064)), mats.steelBlade);
  magWell.position.set(0, -0.012, 0.145);
  smg.add(magWell);
  const mag = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.032, 0.195, 0.052)), mats.steelBlade);
  mag.position.set(0, -0.105, 0.165);
  mag.rotation.x = 0.2;
  smg.add(mag);
  const magFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.038, 0.012, 0.058)), mats.darkTimber);
  magFloor.position.set(0, -0.2, 0.184);
  magFloor.rotation.x = 0.2;
  smg.add(magFloor);

  // Perforated barrel cooling shroud with ringed vent collars, hooded front sight & compensator muzzle
  const shroudGeo = trackGeo(new THREE.CylinderGeometry(0.024, 0.026, 0.34, 6));
  shroudGeo.rotateX(Math.PI / 2);
  const shroud = new THREE.Mesh(shroudGeo, mats.steelBlade);
  shroud.position.set(0, 0.036, 0.37);
  smg.add(shroud);

  const ventRingGeo = trackGeo(new THREE.TorusGeometry(0.0255, 0.0032, 3, 6));
  for (let vr = 0; vr < 4; vr++) {
    const ring = new THREE.Mesh(ventRingGeo, mats.darkTimber);
    ring.position.set(0, 0.036, 0.27 + vr * 0.065);
    smg.add(ring);
  }

  const frontSight = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.014, 0.0032, 3, 6)), mats.steelBlade);
  frontSight.position.set(0, 0.068, 0.52);
  smg.add(frontSight);

  const muzzleGeo = trackGeo(new THREE.CylinderGeometry(0.014, 0.016, 0.11, 5));
  muzzleGeo.rotateX(Math.PI / 2);
  const barrelTip = new THREE.Mesh(muzzleGeo, mats.steelBlade);
  barrelTip.position.set(0, 0.036, 0.58);
  smg.add(barrelTip);

  const comp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.028, 0.028, 0.036)), mats.steelBlade);
  comp.position.set(0, 0.036, 0.625);
  smg.add(comp);

  return smg;
}

/**
 * High-Detail 3D Pan-Drum Light Machine Gun (高精細 DP-28 轉盤輕機槍) for Enemy Camp LMG Nest
 */
function buildEnemyLightMG(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const lmg = new THREE.Group();

  // Contoured wooden rifle stock + steel buttplate + trigger guard
  const stock = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.054, 0.112, 0.31)), mats.darkTimber);
  stock.position.set(0, -0.016, -0.285);
  stock.rotation.x = 0.09;
  lmg.add(stock);
  const buttPlate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.058, 0.118, 0.016)), mats.steelBlade);
  buttPlate.position.set(0, -0.03, -0.442);
  buttPlate.rotation.x = 0.09;
  lmg.add(buttPlate);
  const tg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.02, 0.008, 0.085)), mats.steelBlade);
  tg.position.set(0, -0.062, -0.085);
  lmg.add(tg);

  // Heavy milled steel receiver + rear tangent sight ears + charging handle
  const rec = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.074, 0.086, 0.44)), mats.steelBlade);
  rec.position.set(0, 0.02, 0.045);
  lmg.add(rec);
  const chHandle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.042, 0.016, 0.022)), mats.steelBlade);
  chHandle.position.set(-0.048, 0.026, -0.015);
  lmg.add(chHandle);

  // Signature horizontal circular 47-round pan-drum magazine with rim lip, radial ribs & central winding hub
  const drum = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.15, 0.15, 0.046, 10)), mats.steelBlade);
  drum.position.set(0, 0.092, 0.085);
  lmg.add(drum);
  const drumRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.15, 0.008, 4, 10)), mats.darkTimber);
  drumRim.rotation.x = Math.PI / 2;
  drumRim.position.set(0, 0.092, 0.085);
  lmg.add(drumRim);
  const drumCap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.042, 0.046, 0.062, 6)), mats.darkTimber);
  drumCap.position.set(0, 0.098, 0.085);
  lmg.add(drumCap);

  // Perforated heavy cooling barrel jacket with vent collars + under-gas tube + hooded front sight + flared conical flash hider
  const jacketGeo = trackGeo(new THREE.CylinderGeometry(0.029, 0.033, 0.56, 6));
  jacketGeo.rotateX(Math.PI / 2);
  const jacket = new THREE.Mesh(jacketGeo, mats.steelBlade);
  jacket.position.set(0, 0.032, 0.52);
  lmg.add(jacket);

  const ventBandGeo = trackGeo(new THREE.TorusGeometry(0.032, 0.0038, 3, 6));
  for (let vb = 0; vb < 5; vb++) {
    const band = new THREE.Mesh(ventBandGeo, mats.darkTimber);
    band.position.set(0, 0.032, 0.34 + vb * 0.09);
    lmg.add(band);
  }

  const gasGeo = trackGeo(new THREE.CylinderGeometry(0.013, 0.014, 0.44, 5));
  gasGeo.rotateX(Math.PI / 2);
  const gasTube = new THREE.Mesh(gasGeo, mats.steelBlade);
  gasTube.position.set(0, -0.01, 0.46);
  lmg.add(gasTube);

  const frontSight = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.016, 0.0035, 3, 6)), mats.steelBlade);
  frontSight.position.set(0, 0.072, 0.77);
  lmg.add(frontSight);

  const coneGeo = trackGeo(new THREE.CylinderGeometry(0.034, 0.018, 0.125, 6));
  coneGeo.rotateX(Math.PI / 2);
  const flashCone = new THREE.Mesh(coneGeo, mats.steelBlade);
  flashCone.position.set(0, 0.032, 0.86);
  lmg.add(flashCone);

  // Deployed V-bipod legs with flat steel spade feet
  const bipodGeo = trackGeo(new THREE.CylinderGeometry(0.012, 0.01, 0.34, 5));
  const spadeFootGeo = trackGeo(new THREE.BoxGeometry(0.052, 0.014, 0.058));
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(bipodGeo, mats.steelBlade);
    leg.position.set(side * 0.11, -0.145, 0.44);
    leg.rotation.z = side * 0.42;
    leg.rotation.x = 0.12;
    lmg.add(leg);
    const foot = new THREE.Mesh(spadeFootGeo, mats.steelBlade);
    foot.position.set(side * 0.18, -0.295, 0.465);
    lmg.add(foot);
  }

  return lmg;
}

/**
 * Composite 3D Enemy Field Artillery Howitzer (敵軍野戰加農榴彈砲)
 * Spoked carriage wheels, split trail legs, sloped armor gun shield, elevating recoiling barrel.
 * Origin at ground axle center, barrel pointing along +Z (rotated PI to aim North toward Siheyuan).
 */
function buildEnemyFieldGun(
  mats: SiheyuanMaterials,
  gunMetalMat: THREE.Material,
  muzzleMat: THREE.Material,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): {
  root: THREE.Group;
  elevPivot: THREE.Group;
  barrelGroup: THREE.Group;
  muzzleAnchor: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
} {
  const root = new THREE.Group();

  // Heavy axle beam
  const axleGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 1.56, 6));
  axleGeo.rotateZ(Math.PI / 2);
  const axle = new THREE.Mesh(axleGeo, gunMetalMat);
  axle.position.set(0, 0.52, 0);
  root.add(axle);

  // Twin spoked steel/timber carriage wheels (radius 0.52m)
  const rimGeo = trackGeo(new THREE.TorusGeometry(0.5, 0.055, 5, 10));
  rimGeo.rotateY(Math.PI / 2);
  const hubGeo = trackGeo(new THREE.CylinderGeometry(0.09, 0.09, 0.14, 6));
  hubGeo.rotateZ(Math.PI / 2);
  const spokeGeo = trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.96, 4));

  for (const side of [-1, 1]) {
    const wheel = new THREE.Group();
    wheel.position.set(side * 0.78, 0.52, 0);
    const rim = new THREE.Mesh(rimGeo, mats.darkTimber);
    wheel.add(rim);
    const hub = new THREE.Mesh(hubGeo, gunMetalMat);
    wheel.add(hub);
    for (let sp = 0; sp < 4; sp++) {
      const spoke = new THREE.Mesh(spokeGeo, mats.darkTimber);
      spoke.rotation.x = (sp * Math.PI) / 4;
      wheel.add(spoke);
    }
    root.add(wheel);
  }

  // Split steel trail legs angled backward (-Z) with ground recoil spades
  const trailGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.12, 2.05));
  const spadeGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.24, 0.08));
  for (const side of [-1, 1]) {
    const trail = new THREE.Mesh(trailGeo, gunMetalMat);
    trail.position.set(side * 0.44, 0.28, -0.95);
    trail.rotation.y = side * -0.28;
    trail.rotation.x = 0.22;
    root.add(trail);

    const spade = new THREE.Mesh(spadeGeo, gunMetalMat);
    spade.position.set(side * 0.72, 0.12, -1.86);
    spade.rotation.x = -0.35;
    root.add(spade);
  }

  // Sloped armored gun shield protecting crew
  const shieldGeo = trackGeo(new THREE.BoxGeometry(1.36, 1.02, 0.07));
  const shield = new THREE.Mesh(shieldGeo, gunMetalMat);
  shield.position.set(0, 0.88, 0.24);
  shield.rotation.x = -0.22;
  root.add(shield);

  // Elevating cradle + recoiling cannon barrel assembly
  const elevPivot = new THREE.Group();
  elevPivot.position.set(0, 0.74, 0.02);
  root.add(elevPivot);

  const cradleGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.22, 0.85));
  const cradle = new THREE.Mesh(cradleGeo, gunMetalMat);
  cradle.position.set(0, -0.02, 0.2);
  elevPivot.add(cradle);

  const barrelGroup = new THREE.Group();
  elevPivot.add(barrelGroup);

  const breechGeo = trackGeo(new THREE.BoxGeometry(0.26, 0.26, 0.42));
  const breech = new THREE.Mesh(breechGeo, gunMetalMat);
  breech.position.set(0, 0.08, -0.32);
  barrelGroup.add(breech);

  const barrelGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.105, 2.35, 8));
  barrelGeo.rotateX(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, gunMetalMat);
  barrel.position.set(0, 0.09, 0.96);
  barrelGroup.add(barrel);

  const recuperatorGeo = trackGeo(new THREE.CylinderGeometry(0.048, 0.052, 1.35, 6));
  recuperatorGeo.rotateX(Math.PI / 2);
  const recuperator = new THREE.Mesh(recuperatorGeo, mats.steelBlade);
  recuperator.position.set(0, -0.02, 0.56);
  barrelGroup.add(recuperator);

  const brakeGeo = trackGeo(new THREE.CylinderGeometry(0.098, 0.082, 0.22, 6));
  brakeGeo.rotateX(Math.PI / 2);
  const muzzleBrake = new THREE.Mesh(brakeGeo, gunMetalMat);
  muzzleBrake.position.set(0, 0.09, 2.18);
  barrelGroup.add(muzzleBrake);

  const muzzleAnchor = new THREE.Object3D();
  muzzleAnchor.position.set(0, 0.09, 2.34);
  barrelGroup.add(muzzleAnchor);

  const flashGeo = trackGeo(new THREE.ConeGeometry(0.38, 1.25, 6));
  flashGeo.rotateX(Math.PI / 2);
  const muzzleFlash = new THREE.Mesh(flashGeo, muzzleMat);
  muzzleFlash.position.set(0, 0.09, 2.92);
  muzzleFlash.visible = false;
  barrelGroup.add(muzzleFlash);

  return { root, elevPivot, barrelGroup, muzzleAnchor, muzzleFlash };
}

export function buildSentrySystem(
  mats: SiheyuanMaterials,
  _isSoftwareGl: boolean,
  onRifleShot?: (isLmg?: boolean) => void,
  onMortarFire?: () => void,
  onMortarImpact?: () => void,
  onHitFlesh?: (lethal?: boolean) => void,
  onEnemyShot?: (isAuto?: boolean) => void,
  onCombatStats?: (stats: CombatStats) => void,
  destructibleBuildings: DestructibleBuildingTarget[] = [],
  onEnemyCannonFire?: () => void,
  onChiangShot?: (weapon: ChiangWeaponType) => void,
  onMolotovBurst?: () => void,
): SentrySystemHandle {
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

  const customTextures: THREE.Texture[] = [];
  const createTaegeukgiTexture = (): THREE.CanvasTexture => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 172;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#f8f9fb';
      ctx.fillRect(0, 0, 256, 172);
      const cx = 128;
      const cy = 86;
      const r = 38;
      // Red upper half & blue lower half Taegeuk
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.42);
      ctx.beginPath();
      ctx.arc(0, 0, r, Math.PI, 0);
      ctx.fillStyle = '#cd2e3a';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI);
      ctx.fillStyle = '#0047a0';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(-r * 0.5, 0, r * 0.5, 0, Math.PI * 2);
      ctx.fillStyle = '#cd2e3a';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(r * 0.5, 0, r * 0.5, 0, Math.PI * 2);
      ctx.fillStyle = '#0047a0';
      ctx.fill();
      ctx.restore();
      // Four black corner trigrams (乾坤坎離)
      const drawTrigram = (tx: number, ty: number, ang: number, broken: [boolean, boolean, boolean]) => {
        ctx.save();
        ctx.translate(tx, ty);
        ctx.rotate(ang);
        ctx.fillStyle = '#14171c';
        for (let b = 0; b < 3; b++) {
          const y = (b - 1) * 10;
          if (!broken[b]) {
            ctx.fillRect(-20, y - 3, 40, 6);
          } else {
            ctx.fillRect(-20, y - 3, 17, 6);
            ctx.fillRect(3, y - 3, 17, 6);
          }
        }
        ctx.restore();
      };
      drawTrigram(54, 42, -0.58, [false, false, false]);
      drawTrigram(202, 42, 0.58, [true, false, true]);
      drawTrigram(54, 130, 0.58, [false, true, false]);
      drawTrigram(202, 130, -0.58, [true, true, true]);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    customTextures.push(tex);
    return tex;
  };
  const createDprkFlagTexture = (): THREE.CanvasTexture => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 152;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#024fa2';
      ctx.fillRect(0, 0, 256, 152);
      ctx.fillStyle = '#f8f8fa';
      ctx.fillRect(0, 24, 256, 104);
      ctx.fillStyle = '#ed1c27';
      ctx.fillRect(0, 30, 256, 92);
      // White disc + crimson 5-pointed star on hoist side
      const cx = 86;
      const cy = 76;
      ctx.beginPath();
      ctx.arc(cx, cy, 32, 0, Math.PI * 2);
      ctx.fillStyle = '#f8f8fa';
      ctx.fill();
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rad = i % 2 === 0 ? 27 : 10.5;
        const px = cx + Math.cos(a) * rad;
        const py = cy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = '#ed1c27';
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    customTextures.push(tex);
    return tex;
  };
  // Historic Five-Color Manchukuo Flag (五色旗 / 滿洲國旗): bright yellow field + upper-left red/blue/white/black canton
  const createManchukuoFlagTexture = (): THREE.CanvasTexture => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 152;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#f2c21a';
      ctx.fillRect(0, 0, 256, 152);
      const cw = 128;
      const ch = 76;
      const stripeH = ch / 4;
      ctx.fillStyle = '#c8232c';
      ctx.fillRect(0, 0, cw, stripeH);
      ctx.fillStyle = '#1b4b9c';
      ctx.fillRect(0, stripeH, cw, stripeH);
      ctx.fillStyle = '#f5f4f0';
      ctx.fillRect(0, stripeH * 2, cw, stripeH);
      ctx.fillStyle = '#18181b';
      ctx.fillRect(0, stripeH * 3, cw, stripeH);
      // Subtle crisp cloth border frame
      ctx.strokeStyle = 'rgba(72, 48, 8, 0.25)';
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, 252, 148);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    customTextures.push(tex);
    return tex;
  };
  // Iconic Manchukuo Five-Color Star Helmet Badge (五色星徽章)
  const createManchukuoBadgeTexture = (): THREE.CanvasTexture => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 64, 64);
      const cx = 32;
      const cy = 32;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rad = i % 2 === 0 ? 30 : 12;
        const px = cx + Math.cos(a) * rad;
        const py = cy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = '#f2c21a';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#5c3c08';
      ctx.stroke();
      const colors = ['#c8232c', '#1b4b9c', '#f5f4f0', '#18181b'];
      for (let s = 0; s < 4; s++) {
        ctx.fillStyle = colors[s];
        ctx.fillRect(21, 20 + s * 6, 22, 6);
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    customTextures.push(tex);
    return tex;
  };
  const makeAlliedFlagMat = (draw: (ctx: CanvasRenderingContext2D) => void) => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 172;
    const ctx = canvas.getContext('2d');
    if (ctx) draw(ctx);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    customTextures.push(tex);
    return trackMat(
      new THREE.MeshLambertMaterial({
        map: tex,
        side: THREE.DoubleSide,
      }),
    );
  };

  // Distinct materials: Sentries (blue-grey/indigo guard), Regular Army (ROC), US, UK, USSR, Free France, ROK, and KPA
  const sentryUniformMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x384b63, roughness: 0.84, metalness: 0.02 }),
  );
  const armyUniformMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4f5b3c, roughness: 0.82, metalness: 0.04 }),
  );
  const usUniformMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x6b6747, roughness: 0.82, metalness: 0.04 }),
  );
  const usHelmetMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3d4b33, roughness: 0.52, metalness: 0.3 }),
  );
  const ukUniformMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x7d6b47, roughness: 0.84, metalness: 0.03 }),
  );
  const ukHelmetMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4b4c3d, roughness: 0.54, metalness: 0.3 }),
  );
  const ussrUniformMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x6d693c, roughness: 0.84, metalness: 0.03 }),
  );
  const ussrHelmetMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3e4d34, roughness: 0.52, metalness: 0.3 }),
  );
  const frUniformMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x555c4a, roughness: 0.84, metalness: 0.03 }),
  );
  const frHelmetMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x404a3e, roughness: 0.52, metalness: 0.32 }),
  );
  const usFlagMat = makeAlliedFlagMat((ctx) => {
    for (let s = 0; s < 13; s++) {
      ctx.fillStyle = s % 2 === 0 ? '#b22234' : '#f8f9fb';
      ctx.fillRect(0, (s * 172) / 13, 256, 172 / 13 + 0.5);
    }
    ctx.fillStyle = '#253c78';
    ctx.fillRect(0, 0, 108, 92);
    ctx.fillStyle = '#ffffff';
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 6; c++) {
        ctx.fillRect(9 + c * 17, 9 + r * 17, 5, 5);
      }
    }
  });
  const ukFlagMat = makeAlliedFlagMat((ctx) => {
    ctx.fillStyle = '#012169';
    ctx.fillRect(0, 0, 256, 172);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 28;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(256, 172);
    ctx.moveTo(256, 0);
    ctx.lineTo(0, 172);
    ctx.stroke();
    ctx.strokeStyle = '#c8102e';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(256, 172);
    ctx.moveTo(256, 0);
    ctx.lineTo(0, 172);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(104, 0, 48, 172);
    ctx.fillRect(0, 62, 256, 48);
    ctx.fillStyle = '#c8102e';
    ctx.fillRect(114, 0, 28, 172);
    ctx.fillRect(0, 72, 256, 28);
  });
  const ussrFlagMat = makeAlliedFlagMat((ctx) => {
    ctx.fillStyle = '#cc141c';
    ctx.fillRect(0, 0, 256, 172);
    ctx.fillStyle = '#ffd633';
    ctx.beginPath();
    ctx.arc(54, 54, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#cc141c';
    ctx.beginPath();
    ctx.arc(59, 50, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd633';
    ctx.fillRect(42, 24, 24, 6);
  });
  const frFlagMat = makeAlliedFlagMat((ctx) => {
    ctx.fillStyle = '#002395';
    ctx.fillRect(0, 0, 86, 172);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(86, 0, 84, 172);
    ctx.fillStyle = '#ed2939';
    ctx.fillRect(170, 0, 86, 172);
    // Cross of Lorraine
    ctx.fillStyle = '#c8102e';
    ctx.fillRect(124, 34, 8, 104);
    ctx.fillRect(108, 52, 40, 8);
    ctx.fillRect(102, 76, 52, 8);
  });
  const rokUniformMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3d5438, roughness: 0.8, metalness: 0.05 }),
  );
  const rokHelmetMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x2f432b, roughness: 0.48, metalness: 0.36 }),
  );
  const rokBadgeWhiteMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf5f7fa, roughness: 0.45, metalness: 0.08 }),
  );
  const rokBadgeRedMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xcd2e3a, roughness: 0.45, metalness: 0.08 }),
  );
  const rokBadgeBlueMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0047a0, roughness: 0.45, metalness: 0.08 }),
  );
  const rokFlagMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: createTaegeukgiTexture(),
      roughness: 0.65,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
  );
  const kpaUniformMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x8d7c50, roughness: 0.86, metalness: 0.03 }),
  );
  const kpaHelmetMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c6642, roughness: 0.56, metalness: 0.28 }),
  );
  const kpaRedMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xc91e28, roughness: 0.48, metalness: 0.1 }),
  );
  const kpaFlagMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: createDprkFlagTexture(),
      roughness: 0.66,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
  );
  // Manchukuo Imperial Army (滿洲國軍): highly recognizable golden-ochre tunics, crimson collar tabs, yellow armbands & Five-Color flags
  const manchukuoUniformMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xc8a138, roughness: 0.82, metalness: 0.03 }),
  );
  const manchukuoHelmetMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x8a7026, roughness: 0.48, metalness: 0.34 }),
  );
  const manchukuoCrimsonMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x9e1b22, roughness: 0.56, metalness: 0.08 }),
  );
  const manchukuoGoldMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf4c824, roughness: 0.42, metalness: 0.18 }),
  );
  const manchukuoBadgeMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: createManchukuoBadgeTexture(),
      transparent: true,
      alphaTest: 0.15,
      roughness: 0.4,
      metalness: 0.2,
    }),
  );
  const manchukuoFlagMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: createManchukuoFlagTexture(),
      roughness: 0.62,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
  );
  const guardHelmetMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b4436, roughness: 0.5, metalness: 0.38 }),
  );
  const armyFlagMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb62b22,
      roughness: 0.78,
      metalness: 0.0,
      side: THREE.DoubleSide,
    }),
  );
  // Workers' & Peasants' Red Army (中國工農紅軍 / 工農軍) & Eighth Route Army (國民革命軍第八路軍)
  const gongnongUniformMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x46586b, roughness: 0.86, metalness: 0.02 }),
  );
  const gongnongCapMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4b5e72, roughness: 0.84, metalness: 0.02 }),
  );
  const gongnongRedMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd42228, roughness: 0.52, metalness: 0.06 }),
  );
  const baluUniformMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x8e7f52, roughness: 0.86, metalness: 0.02 }),
  );
  const baluCapMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x88794d, roughness: 0.84, metalness: 0.02 }),
  );
  const baluArmbandTex = (() => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#f2f6fb';
      ctx.fillRect(0, 0, 128, 64);
      ctx.strokeStyle = '#2458a6';
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, 120, 56);
      ctx.fillStyle = '#1b468f';
      ctx.font = 'bold 34px "Noto Serif TC", "Songti TC", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('八 路', 64, 34);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    customTextures.push(t);
    return t;
  })();
  const baluArmbandMat = trackMat(
    new THREE.MeshStandardMaterial({ map: baluArmbandTex, roughness: 0.72, metalness: 0.02 }),
  );
  const gongnongFlagMat = makeAlliedFlagMat((ctx) => {
    ctx.fillStyle = '#c4161c';
    ctx.fillRect(0, 0, 256, 172);
    ctx.strokeStyle = '#f2c94c';
    ctx.lineWidth = 5;
    ctx.strokeRect(4, 4, 248, 164);
    // White cloth hoist bar
    ctx.fillStyle = '#f5f2e8';
    ctx.fillRect(0, 0, 24, 172);
    ctx.fillStyle = '#1a1816';
    ctx.font = 'bold 13px "Noto Serif TC", "Songti TC", serif';
    ctx.textAlign = 'center';
    ['工', '農', '紅', '軍'].forEach((ch, idx) => {
      ctx.fillText(ch, 12, 34 + idx * 34);
    });
    // Golden Five-Pointed Star in center-left field
    ctx.fillStyle = '#ffd447';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 34 : 14;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const x = 140 + Math.cos(a) * r;
      const y = 86 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  });
  const baluFlagMat = makeAlliedFlagMat((ctx) => {
    ctx.fillStyle = '#c61e24';
    ctx.fillRect(0, 0, 256, 172);
    // Navy Blue Canton with White 12-Ray Sun (國民革命軍第八路軍戰旗)
    ctx.fillStyle = '#000095';
    ctx.fillRect(0, 0, 108, 86);
    const cx = 54;
    const cy = 43;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    for (let i = 0; i < 24; i++) {
      const r = i % 2 === 0 ? 30 : 15;
      const a = (i * Math.PI) / 12 - Math.PI / 2;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#000095';
    ctx.beginPath();
    ctx.arc(cx, cy, 13.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 11.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f2c94c';
    ctx.lineWidth = 4;
    ctx.strokeRect(3, 3, 250, 166);
    ctx.fillStyle = '#ffd966';
    ctx.font = 'bold 28px "Noto Serif TC", "Songti TC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('第八路軍', 180, 96);
  });
  // New Fourth Army (國民革命軍陸軍新編第四軍 / 新四軍 N4A)
  const xinsiUniformMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c6f82, roughness: 0.86, metalness: 0.02 }),
  );
  const xinsiCapMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x536679, roughness: 0.84, metalness: 0.02 }),
  );
  const xinsiArmbandTex = (() => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#f4f7fc';
      ctx.fillRect(0, 0, 128, 64);
      ctx.strokeStyle = '#1b5eb0';
      ctx.lineWidth = 7;
      ctx.strokeRect(3.5, 3.5, 121, 57);
      // Red accent bar across bottom matching iconic N4A sleeve patch
      ctx.fillStyle = '#c82026';
      ctx.fillRect(7, 43, 114, 14);
      ctx.fillStyle = '#123e7d';
      ctx.font = 'bold 28px "Noto Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('N4A', 64, 24);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px "Noto Serif TC", "Songti TC", serif';
      ctx.fillText('新 四 軍', 64, 50);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    customTextures.push(t);
    return t;
  })();
  const xinsiArmbandMat = trackMat(
    new THREE.MeshStandardMaterial({ map: xinsiArmbandTex, roughness: 0.72, metalness: 0.02 }),
  );
  const xinsiFlagMat = makeAlliedFlagMat((ctx) => {
    ctx.fillStyle = '#c41e26';
    ctx.fillRect(0, 0, 256, 172);
    // Blue-Sky White-Sun canton reflecting N4A's united-front NRA designation
    ctx.fillStyle = '#000095';
    ctx.fillRect(0, 0, 108, 86);
    const cx = 54;
    const cy = 43;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    for (let i = 0; i < 24; i++) {
      const r = i % 2 === 0 ? 30 : 15;
      const a = (i * Math.PI) / 12 - Math.PI / 2;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#000095';
    ctx.beginPath();
    ctx.arc(cx, cy, 13.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 11.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f2c94c';
    ctx.lineWidth = 4;
    ctx.strokeRect(3, 3, 250, 166);
    ctx.fillStyle = '#ffe074';
    ctx.font = 'bold 30px "Noto Serif TC", "Songti TC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('新四軍', 180, 76);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 20px "Noto Sans", sans-serif';
    ctx.fillText('N4A', 180, 116);
  });
  const intruderClothMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1d1c22, roughness: 0.9, metalness: 0.04 }),
  );
  const muzzleMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffd269,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const enemyMuzzleMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff5a28,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const tracerMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffe484,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const enemyTracerMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff4426,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );

  // =========================================================================
  // 1. TWO ELEVATED TIMBER WATCHTOWERS (西南角木石高腳哨塔 & 廣亮大門東側哨塔)
  // =========================================================================
  const watchTowerGroups: THREE.Group[] = [];
  const buildWatchTower = (wx: number, wz: number) => {
    const towerGroup = new THREE.Group();
    towerGroup.position.set(wx, 0.02, wz);
    group.add(towerGroup);
    watchTowerGroups.push(towerGroup);

    // Stone foundation plinth
    const baseGeo = trackGeo(new THREE.BoxGeometry(2.25, 0.18, 2.25));
    const base = new THREE.Mesh(baseGeo, mats.stonePlinth);
    base.position.y = 0.09;
    base.receiveShadow = true;
    towerGroup.add(base);

    // 4 stout lower tower stilts (Y: 0.18 -> 3.42)
    const stiltGeo = trackGeo(new THREE.CylinderGeometry(0.085, 0.105, 3.28, 7));
    for (const [px, pz] of [
      [-0.86, -0.86],
      [0.86, -0.86],
      [-0.86, 0.86],
      [0.86, 0.86],
    ]) {
      const stilt = new THREE.Mesh(stiltGeo, mats.darkTimber);
      stilt.position.set(px, 1.8, pz);
      stilt.castShadow = true;
      towerGroup.add(stilt);
    }

    // Mid-height horizontal tie beams & diagonal X-braces on left/right sides
    const tieGeoX = trackGeo(new THREE.BoxGeometry(1.78, 0.1, 0.1));
    const tieGeoZ = trackGeo(new THREE.BoxGeometry(0.1, 0.1, 1.78));
    for (const ty of [1.65, 3.34]) {
      for (const sz of [-0.86, 0.86]) {
        const tx = new THREE.Mesh(tieGeoX, mats.rawPineTimber);
        tx.position.set(0, ty, sz);
        towerGroup.add(tx);
      }
      for (const sx of [-0.86, 0.86]) {
        const tz = new THREE.Mesh(tieGeoZ, mats.rawPineTimber);
        tz.position.set(sx, ty, 0);
        towerGroup.add(tz);
      }
    }

    const braceGeo = trackGeo(new THREE.BoxGeometry(0.075, 2.22, 0.075));
    for (const sz of [-0.86, 0.86]) {
      const b1 = new THREE.Mesh(braceGeo, mats.rawPineTimber);
      b1.position.set(0, 1.78, sz);
      b1.rotation.z = 0.72;
      towerGroup.add(b1);
      const b2 = new THREE.Mesh(braceGeo, mats.rawPineTimber);
      b2.position.set(0, 1.78, sz);
      b2.rotation.z = -0.72;
      towerGroup.add(b2);
    }

    // Rear timber ladder climbing up to platform
    const railGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.036, 3.65, 6));
    for (const lx of [-0.24, 0.24]) {
      const rail = new THREE.Mesh(railGeo, mats.rawPineTimber);
      rail.position.set(lx, 1.75, -1.16);
      rail.rotation.x = 0.2;
      towerGroup.add(rail);
    }
    const rungGeo = trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.52, 6));
    rungGeo.rotateZ(Math.PI / 2);
    for (let r = 0; r < 9; r++) {
      const t = (r + 0.6) / 9.5;
      const rung = new THREE.Mesh(rungGeo, mats.rawPineTimber);
      rung.position.set(0, 0.35 + t * 3.1, -1.52 + t * 0.68);
      towerGroup.add(rung);
    }

    // Elevated Guard Observation Deck (Y = 3.40m)
    const deckGeo = trackGeo(new THREE.BoxGeometry(2.26, 0.14, 2.26));
    const deck = new THREE.Mesh(deckGeo, mats.rawPineTimber);
    deck.position.y = 3.41;
    deck.castShadow = true;
    deck.receiveShadow = true;
    towerGroup.add(deck);

    // Waist-high parapet rails + front sandbag shield on top deck
    const railTopGeoX = trackGeo(new THREE.BoxGeometry(2.15, 0.09, 0.09));
    const railTopGeoZ = trackGeo(new THREE.BoxGeometry(0.09, 0.09, 2.15));
    const frontParapet = new THREE.Mesh(railTopGeoX, mats.darkTimber);
    frontParapet.position.set(0, 4.18, 1.02);
    towerGroup.add(frontParapet);
    const frontSkirtGeo = trackGeo(new THREE.BoxGeometry(2.12, 0.56, 0.14));
    const frontSkirt = new THREE.Mesh(frontSkirtGeo, mats.scrollPaper);
    frontSkirt.position.set(0, 3.76, 1.0);
    towerGroup.add(frontSkirt);
    for (const sx of [-1.02, 1.02]) {
      const sideParapet = new THREE.Mesh(railTopGeoZ, mats.darkTimber);
      sideParapet.position.set(sx, 4.18, 0);
      towerGroup.add(sideParapet);
    }

    // 4 Upper Roof Posts (Y: 3.48 -> 5.42)
    const upPostGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.062, 1.98, 7));
    for (const [px, pz] of [
      [-0.95, -0.95],
      [0.95, -0.95],
      [-0.95, 0.95],
      [0.95, 0.95],
    ]) {
      const up = new THREE.Mesh(upPostGeo, mats.darkTimber);
      up.position.set(px, 4.46, pz);
      towerGroup.add(up);
    }

    // Overhanging Pyramid Tiled Roof + Top Finial
    const capRoofGeo = trackGeo(new THREE.ConeGeometry(1.78, 0.88, 4));
    capRoofGeo.rotateY(Math.PI / 4);
    const capRoof = new THREE.Mesh(capRoofGeo, mats.roofTile);
    capRoof.position.y = 5.76;
    capRoof.castShadow = true;
    towerGroup.add(capRoof);

    const topBeadGeo = trackGeo(new THREE.SphereGeometry(0.11, 8, 6));
    const topBead = new THREE.Mesh(topBeadGeo, mats.deityGold);
    topBead.position.y = 6.24;
    towerGroup.add(topBead);

    const postLantern = buildSiteWorkLantern(mats, trackGeo);
    postLantern.position.set(0.95, 5.15, 0.98);
    towerGroup.add(postLantern);

    mergeStaticMeshesByMaterial(towerGroup, {
      freezeMatrices: true,
      trackGeo,
    });
  };

  buildWatchTower(-12.0, 18.2); // SW Corner Watchtower
  buildWatchTower(12.2, 18.2); // East Guangliang Gate Watchtower

  // 1B. TWO DEDICATED WATCHTOWER TORCH-BEARER GUARDS (雙哨塔舉火把衛兵 — 烈焰火把照亮城樓)
  const torchClothMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b2618,
      roughness: 0.92,
      metalness: 0.04,
    }),
  );
  const torchOuterFlameMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff6b1a,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const torchInnerFlameMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfff099,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const torchHaloMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff922e,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const torchEmberMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffd266,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );

  const torchHandleGeo = trackGeo(new THREE.CylinderGeometry(0.024, 0.018, 0.66, 7));
  const torchHeadGeo = trackGeo(new THREE.CylinderGeometry(0.052, 0.036, 0.16, 8));
  const torchOuterGeo = trackGeo(new THREE.ConeGeometry(0.095, 0.34, 8));
  const torchInnerGeo = trackGeo(new THREE.ConeGeometry(0.054, 0.21, 7));
  const torchHaloGeo = trackGeo(new THREE.SphereGeometry(0.24, 9, 7));
  const torchEmberGeo = trackGeo(new THREE.OctahedronGeometry(0.022, 0));
  const torchHelmetDomeGeo = trackGeo(new THREE.SphereGeometry(0.142, 6, 4, 0, Math.PI * 2, 0, Math.PI * 0.56));
  const torchHelmetRimGeo = trackGeo(new THREE.CylinderGeometry(0.148, 0.156, 0.045, 6, 1, true));

  interface WatchtowerTorchGuard {
    rig: CraftsmanRig;
    outerFlame: THREE.Mesh;
    innerFlame: THREE.Mesh;
    halo: THREE.Mesh;
    embers: Array<{ mesh: THREE.Mesh; phase: number; radius: number }>;
    baseYaw: number;
    phase: number;
  }

  const watchtowerTorchGuards: WatchtowerTorchGuard[] = [
    { x: -11.42, z: 18.62, baseYaw: 0.14, phase: 0.4 }, // SW Corner Watchtower
    { x: 11.62, z: 18.62, baseYaw: -0.14, phase: 2.3 }, // East Guangliang Gate Watchtower
  ].map(({ x, z, baseYaw, phase }) => {
    const rig = createCraftsman(mats, trackGeo, sentryUniformMat, 'cap');
    rig.root.position.set(x, 3.48, z);
    rig.root.rotation.y = baseYaw;
    group.add(rig.root);

    // Steel helmet over guard head
    const hDome = new THREE.Mesh(torchHelmetDomeGeo, guardHelmetMat);
    hDome.position.set(0, 0.08, 0);
    rig.head.add(hDome);
    const hRim = new THREE.Mesh(torchHelmetRimGeo, guardHelmetMat);
    hRim.position.set(0, 0.06, 0);
    rig.head.add(hRim);

    // Wooden Firebrand Torch held aloft in guard's right hand
    const torchGroup = new THREE.Group();
    torchGroup.position.set(0, -0.24, 0.05);
    torchGroup.rotation.x = 1.12;
    rig.rightForearm.add(torchGroup);

    const handle = new THREE.Mesh(torchHandleGeo, mats.darkTimber);
    handle.position.y = 0.24;
    torchGroup.add(handle);

    const clothWrap = new THREE.Mesh(torchHeadGeo, torchClothMat);
    clothWrap.position.y = 0.57;
    torchGroup.add(clothWrap);

    const outerFlame = new THREE.Mesh(torchOuterGeo, torchOuterFlameMat);
    outerFlame.position.y = 0.78;
    torchGroup.add(outerFlame);

    const innerFlame = new THREE.Mesh(torchInnerGeo, torchInnerFlameMat);
    innerFlame.position.y = 0.73;
    torchGroup.add(innerFlame);

    const halo = new THREE.Mesh(torchHaloGeo, torchHaloMat);
    halo.position.y = 0.76;
    torchGroup.add(halo);

    const embers = Array.from({ length: 4 }, (_, ei) => {
      const em = new THREE.Mesh(torchEmberGeo, torchEmberMat);
      em.position.set(0, 0.8 + ei * 0.14, 0);
      torchGroup.add(em);
      return { mesh: em, phase: phase + ei * 1.57, radius: 0.045 + (ei % 2) * 0.03 };
    });

    // Pose guard holding the torch boldly forward & high over the parapet
    rig.rightArm.rotation.set(-1.32, 0, -0.18);
    rig.rightForearm.rotation.set(-0.22, 0, 0);
    rig.leftArm.rotation.set(-0.28, 0, 0.14);
    rig.leftForearm.rotation.set(-0.42, 0, 0);

    optimizeCraftsmanRig(rig, new Set<THREE.Object3D>([torchGroup]), trackGeo);

    return { rig, outerFlame, innerFlame, halo, embers, baseYaw, phase };
  });

  // =========================================================================
  // 2. REGULAR ARMY GARRISON LINE & SANDBAGS (正規軍防線掩體與軍旗, X=5.6..7.6, Z=20.0)
  // =========================================================================
  const garrison = new THREE.Group();
  garrison.position.set(6.3, 0.02, 20.1);
  group.add(garrison);

  // Stacked Sandbag Breastwork facing South (+Z) — widened for 12-soldier platoon
  const bagGeo = trackGeo(new THREE.CapsuleGeometry(0.14, 0.34, 2, 5));
  bagGeo.rotateZ(Math.PI / 2);
  for (let row = 0; row < 2; row++) {
    const count = 9 - row;
    for (let c = 0; c < count; c++) {
      const bag = new THREE.Mesh(bagGeo, mats.scrollPaper);
      bag.position.set(-2.15 + c * 0.54 + row * 0.27, 0.14 + row * 0.24, 0.55);
      bag.receiveShadow = true;
      garrison.add(bag);
    }
  }

  // Wooden Ammo Crates behind sandbags
  const ammoCrateGeo = trackGeo(new THREE.BoxGeometry(0.55, 0.34, 0.38));
  const crate = new THREE.Mesh(ammoCrateGeo, armyUniformMat);
  crate.position.set(-2.05, 0.17, -0.1);
  garrison.add(crate);
  const crate2 = new THREE.Mesh(ammoCrateGeo, armyUniformMat);
  crate2.position.set(1.85, 0.17, -0.1);
  garrison.add(crate2);

  // Regimental Flagpole & Pennant Banner
  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.04, 3.2, 6));
  const flagpole = new THREE.Mesh(poleGeo, mats.darkTimber);
  flagpole.position.set(2.55, 1.6, -0.15);
  flagpole.castShadow = true;
  garrison.add(flagpole);

  const finialGeo = trackGeo(new THREE.ConeGeometry(0.06, 0.18, 6));
  const finial = new THREE.Mesh(finialGeo, mats.deityGold);
  finial.position.set(2.55, 3.28, -0.15);
  garrison.add(finial);

  const garrisonFlagCloth = createHoistedFlagGeometry(1.38, 0.9, 12, 7);
  trackGeo(garrisonFlagCloth.geometry);
  const flagMesh = new THREE.Mesh(garrisonFlagCloth.geometry, mats.kmtFlag);
  flagMesh.position.set(2.58, 2.75, -0.15);
  flagMesh.castShadow = true;
  garrison.add(flagMesh);

  // Left-flank Ceremonial Flagpole flying National Revolutionary Army Military Flag (國民革命軍軍旗)
  const nraPole = new THREE.Mesh(poleGeo, mats.darkTimber);
  nraPole.position.set(-2.55, 1.6, -0.15);
  nraPole.castShadow = true;
  garrison.add(nraPole);

  const nraFinial = new THREE.Mesh(finialGeo, mats.deityGold);
  nraFinial.position.set(-2.55, 3.28, -0.15);
  garrison.add(nraFinial);

  const garrisonNraFlagCloth = createHoistedFlagGeometry(1.38, 0.9, 12, 7);
  trackGeo(garrisonNraFlagCloth.geometry);
  const nraFlagMesh = new THREE.Mesh(garrisonNraFlagCloth.geometry, mats.nraArmyFlag);
  nraFlagMesh.position.set(-2.52, 2.75, -0.15);
  nraFlagMesh.castShadow = true;
  garrison.add(nraFlagMesh);

  // Prominent Kuomintang Blue Sky White Sun Emblem Shield mounted on Regular Army Sandbag Parapet
  const garrisonEmblemGeo = trackGeo(new THREE.CircleGeometry(0.32, 14));
  const garrisonEmblem = new THREE.Mesh(garrisonEmblemGeo, mats.kmtEmblem);
  garrisonEmblem.position.set(0, 0.34, 0.72);
  garrison.add(garrisonEmblem);

  mergeStaticMeshesByMaterial(garrison, {
    skip: new Set<THREE.Object3D>([flagMesh, nraFlagMesh]),
    freezeMatrices: true,
    trackGeo,
  });

  // Helper: attach crisp Kuomintang Emblem (青天白日國民黨徽) onto Regular Army helmets, chest & left shoulder
  const kmtHelmBadgeGeo = trackGeo(new THREE.CircleGeometry(0.052, 8));
  const kmtChestBadgeGeo = trackGeo(new THREE.CircleGeometry(0.072, 8));
  const kmtArmBadgeGeo = trackGeo(new THREE.CircleGeometry(0.05, 8));
  const attachKmtEmblems = (rig: CraftsmanRig, isPeakedCap = false) => {
    const helmBadge = new THREE.Mesh(kmtHelmBadgeGeo, mats.kmtEmblem);
    helmBadge.position.set(0, isPeakedCap ? 0.25 : 0.225, isPeakedCap ? 0.135 : 0.146);
    rig.head.add(helmBadge);

    const chestBadge = new THREE.Mesh(kmtChestBadgeGeo, mats.kmtEmblem);
    chestBadge.position.set(0, 0.34, 0.155);
    rig.torso.add(chestBadge);

    const backBadge = new THREE.Mesh(kmtChestBadgeGeo, mats.kmtEmblem);
    backBadge.position.set(0, 0.34, -0.155);
    backBadge.rotation.y = Math.PI;
    rig.torso.add(backBadge);

    const armBadge = new THREE.Mesh(kmtArmBadgeGeo, mats.kmtEmblem);
    armBadge.position.set(-0.088, -0.06, 0);
    armBadge.rotation.y = -Math.PI / 2;
    rig.leftArm.add(armBadge);
  };

  // =========================================================================
  // 3. BUILD 2 WATCHTOWER SENTRIES + 12 REGULAR ARMY RIFLEMEN + 1 OFFICER
  // =========================================================================
  // Shared shooter kit geometries (hoisted once for all 38 regulars & watchtower sentries)
  const shooterHelmGeo = trackGeo(
    new THREE.SphereGeometry(0.148, 6, 4, 0, Math.PI * 2, 0, Math.PI * 0.58),
  );
  const shooterStrapGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.56, 0.28));
  const shooterPouchLmgGeo = trackGeo(new THREE.BoxGeometry(0.3, 0.14, 0.1));
  const shooterPouchRifleGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.11, 0.08));
  const shooterAmmoPackGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.3, 0.15));
  const shooterMuzzleLmgGeo = trackGeo(new THREE.ConeGeometry(0.13, 0.44, 6));
  shooterMuzzleLmgGeo.rotateX(Math.PI / 2);
  const shooterMuzzleRifleGeo = trackGeo(new THREE.ConeGeometry(0.1, 0.36, 6));
  shooterMuzzleRifleGeo.rotateX(Math.PI / 2);

  const rokBadgeDiscGeo = trackGeo(new THREE.CircleGeometry(0.036, 8));
  const rokBadgeDotGeo = trackGeo(new THREE.CircleGeometry(0.017, 6));
  const unitFlagPoleGeo = trackGeo(new THREE.CylinderGeometry(0.02, 0.024, 2.45, 5));

  // Shared Ragged Outdoor Meal Props (崩缺搪瓷碗・白飯蔬菜・竹筷・背槍・髒繃帶)
  const messTinBowlMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb7b4a6, roughness: 0.72, metalness: 0.25 }),
  );
  const messRiceMoundMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf1ece0, roughness: 0.9 }),
  );
  const messVegBitMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4b7734, roughness: 0.85 }),
  );
  const messChopstickMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb5955a, roughness: 0.85 }),
  );
  const messBandageMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd8cdb8, roughness: 0.95 }),
  );
  const eatBowlGeo = trackGeo(new THREE.CylinderGeometry(0.092, 0.056, 0.068, 6));
  const eatRiceGeo = trackGeo(new THREE.SphereGeometry(0.082, 6, 3, 0, Math.PI * 2, 0, Math.PI * 0.5));
  const eatVegGeo = trackGeo(new THREE.BoxGeometry(0.036, 0.022, 0.032));
  const eatChopstickGeo = trackGeo(new THREE.CylinderGeometry(0.0055, 0.0035, 0.23, 4));
  const slungStockGeo = trackGeo(new THREE.BoxGeometry(0.052, 0.76, 0.068));
  const slungBarrelGeo = trackGeo(new THREE.CylinderGeometry(0.015, 0.017, 0.92, 5));
  const headBandageGeo = trackGeo(new THREE.CylinderGeometry(0.138, 0.138, 0.072, 6));
  const armBandageGeo = trackGeo(new THREE.CylinderGeometry(0.076, 0.076, 0.095, 6));
  let shooterBuiltSeq = 0;

  const ukBrimGeo = trackGeo(new THREE.CylinderGeometry(0.19, 0.21, 0.025, 7));
  const frCrestGeo = trackGeo(new THREE.BoxGeometry(0.032, 0.042, 0.22));
  const clothCapOctGeo = trackGeo(new THREE.CylinderGeometry(0.155, 0.142, 0.088, 8));
  const clothCapRoundGeo = trackGeo(new THREE.CylinderGeometry(0.142, 0.145, 0.082, 10));
  const clothVisorGeo = trackGeo(new THREE.BoxGeometry(0.168, 0.018, 0.092));
  const redCollarTabGeo = trackGeo(new THREE.BoxGeometry(0.048, 0.03, 0.022));
  const baluArmbandGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.068, 0.105, 8));
  const buildShooter = (
    kind: 'sentry' | 'regular',
    baseX: number,
    baseY: number,
    baseZ: number,
    combatX: number,
    combatZ: number,
    patrolSpanX: number,
    withShadow = true,
    isLmg = false,
    faction: AlliedFaction = 'roc',
    withFlag = false,
  ): ShooterUnit => {
    const unitSeq = shooterBuiltSeq++;
    const isRok = faction === 'rok';
    const isUs = faction === 'us';
    const isUk = faction === 'uk';
    const isUssr = faction === 'ussr';
    const isFrance = faction === 'france';
    const isGongnong = faction === 'gongnong';
    const isBalu = faction === 'balu';
    const isXinsi = faction === 'xinsi';
    const uniformMat =
      kind === 'sentry'
        ? sentryUniformMat
        : isUs
          ? usUniformMat
          : isUk
            ? ukUniformMat
            : isUssr
              ? ussrUniformMat
              : isFrance
                ? frUniformMat
                : isRok
                  ? rokUniformMat
                  : isGongnong
                    ? gongnongUniformMat
                    : isBalu
                      ? baluUniformMat
                      : isXinsi
                        ? xinsiUniformMat
                        : armyUniformMat;
    const helmMat = isUs
      ? usHelmetMat
      : isUk
        ? ukHelmetMat
        : isUssr
          ? ussrHelmetMat
          : isFrance
            ? frHelmetMat
            : isRok
              ? rokHelmetMat
              : guardHelmetMat;
    const rig = createCraftsman(
      mats,
      trackGeo,
      uniformMat,
      'cap',
      withShadow,
    );

    let helmGroup: THREE.Group | null = null;
    if (isGongnong || isBalu || isXinsi) {
      // Historical cloth field cap (工農軍八角紅星帽 / 八路軍布軍帽 / 新四軍灰藍布帽)
      const capMat = isGongnong ? gongnongCapMat : isXinsi ? xinsiCapMat : baluCapMat;
      const capMesh = new THREE.Mesh(
        isGongnong ? clothCapOctGeo : clothCapRoundGeo,
        capMat,
      );
      capMesh.position.set(0, 0.215, 0);
      rig.head.add(capMesh);
      const visor = new THREE.Mesh(clothVisorGeo, capMat);
      visor.position.set(0, 0.175, 0.155);
      visor.rotation.x = 0.18;
      rig.head.add(visor);
      if (isGongnong) {
        const redStar = new THREE.Mesh(rokBadgeDiscGeo, gongnongRedMat);
        redStar.position.set(0, 0.222, 0.148);
        rig.head.add(redStar);
      } else {
        const kmtCapBtn = new THREE.Mesh(rokBadgeDiscGeo, mats.kmtEmblem);
        kmtCapBtn.position.set(0, 0.222, 0.146);
        rig.head.add(kmtCapBtn);
      }
    } else {
      // Steel combat helmet wrapped in a Group so the mesh stays child-free for BatchedMesh instancing
      helmGroup = new THREE.Group();
      helmGroup.position.set(0, 0.175, 0);
      const helm = new THREE.Mesh(shooterHelmGeo, helmMat);
      helmGroup.add(helm);
      rig.head.add(helmGroup);
      if (isUk) {
        const brim = new THREE.Mesh(ukBrimGeo, ukHelmetMat);
        brim.position.set(0, 0.165, 0);
        rig.head.add(brim);
      } else if (isFrance) {
        const crest = new THREE.Mesh(frCrestGeo, frHelmetMat);
        crest.position.set(0, 0.305, 0);
        rig.head.add(crest);
      }
    }

    // Cross-belt, cartridge pouches & Allied Faction Insignia
    if (kind === 'regular') {
      const strap = new THREE.Mesh(shooterStrapGeo, mats.darkTimber);
      strap.position.set(0, 0.28, 0);
      strap.rotation.z = 0.42;
      rig.torso.add(strap);

      const pouch = new THREE.Mesh(
        isLmg ? shooterPouchLmgGeo : shooterPouchRifleGeo,
        mats.darkTimber,
      );
      pouch.position.set(0, 0.06, 0.16);
      rig.torso.add(pouch);

      // Mobile LMG Gunners carry a heavy steel ammunition pack & crossed bandolier!
      if (isLmg) {
        const strap2 = new THREE.Mesh(shooterStrapGeo, mats.darkTimber);
        strap2.position.set(0, 0.28, 0);
        strap2.rotation.z = -0.42;
        rig.torso.add(strap2);

        const ammoPack = new THREE.Mesh(shooterAmmoPackGeo, helmMat);
        ammoPack.position.set(0, 0.25, -0.17);
        rig.torso.add(ammoPack);
      }

      if (isRok) {
        const disc = new THREE.Mesh(rokBadgeDiscGeo, rokBadgeWhiteMat);
        disc.position.set(0, 0.205, 0.156);
        rig.head.add(disc);
        const topDot = new THREE.Mesh(rokBadgeDotGeo, rokBadgeRedMat);
        topDot.position.set(0, 0.214, 0.159);
        rig.head.add(topDot);
        const botDot = new THREE.Mesh(rokBadgeDotGeo, rokBadgeBlueMat);
        botDot.position.set(0, 0.196, 0.159);
        rig.head.add(botDot);
        const chestPatch = new THREE.Mesh(rokBadgeDiscGeo, rokBadgeWhiteMat);
        chestPatch.position.set(-0.085, 0.34, 0.145);
        rig.torso.add(chestPatch);
      } else if (isUs || isUssr || isUk || isFrance) {
        const badgeMat = isUssr
          ? rokBadgeRedMat
          : isFrance
            ? rokBadgeBlueMat
            : rokBadgeWhiteMat;
        const armStar = new THREE.Mesh(rokBadgeDiscGeo, badgeMat);
        armStar.position.set(-0.088, -0.05, 0);
        armStar.rotation.y = -Math.PI / 2;
        rig.leftArm.add(armStar);
        if (isUssr || isUs) {
          const hStar = new THREE.Mesh(rokBadgeDotGeo, isUssr ? rokBadgeRedMat : rokBadgeWhiteMat);
          hStar.position.set(0, 0.22, 0.148);
          rig.head.add(hStar);
        }
      } else if (isGongnong) {
        // Signature twin crimson Red Army collar tabs (紅領章)
        for (const cx of [-0.078, 0.078]) {
          const tab = new THREE.Mesh(redCollarTabGeo, gongnongRedMat);
          tab.position.set(cx, 0.43, 0.138);
          rig.torso.add(tab);
        }
      } else if (isBalu) {
        // Signature blue-and-white 「八路」 upper-left sleeve armband (八路軍臂章)
        const armBand = new THREE.Mesh(baluArmbandGeo, baluArmbandMat);
        armBand.position.set(0, -0.055, 0);
        armBand.rotation.y = -Math.PI / 2;
        rig.leftArm.add(armBand);
      } else if (isXinsi) {
        // Signature blue/white/red 「N4A 新四軍」 upper-left sleeve armband (新四軍臂章)
        const armBand = new THREE.Mesh(baluArmbandGeo, xinsiArmbandMat);
        armBand.position.set(0, -0.055, 0);
        armBand.rotation.y = -Math.PI / 2;
        rig.leftArm.add(armBand);
      } else {
        attachKmtEmblems(rig, false);
      }
    }

    const rifle = isLmg
      ? buildType73LMG(mats, trackGeo)
      : buildKar98kRifle(mats, trackGeo, kind === 'regular');
    if (isLmg) {
      rifle.scale.setScalar(0.86);
      rifle.position.set(-0.04, -0.18, 0.16);
      rifle.rotation.x = Math.PI * 0.47;
    } else {
      rifle.position.set(-0.04, -0.18, 0.18);
      rifle.rotation.x = Math.PI * 0.46;
    }
    rig.rightForearm.add(rifle);

    const muzzleAnchor = new THREE.Object3D();
    muzzleAnchor.position.set(0, isLmg ? 0.036 : 0.055, isLmg ? 0.98 : 0.82);
    rifle.add(muzzleAnchor);

    const muzzleMesh = new THREE.Mesh(
      isLmg ? shooterMuzzleLmgGeo : shooterMuzzleRifleGeo,
      muzzleMat,
    );
    muzzleMesh.position.set(0, isLmg ? 0.036 : 0.055, isLmg ? 1.16 : 0.98);
    muzzleMesh.visible = false;
    rifle.add(muzzleMesh);

    let flagMesh: THREE.Mesh | null = null;
    let flagCloth: HoistedFlagCloth | null = null;
    if (withFlag) {
      const pole = new THREE.Mesh(unitFlagPoleGeo, mats.darkTimber);
      pole.position.set(0.02, 0.72, 0.08);
      rig.leftForearm.add(pole);
      const factionFlagMat =
        faction === 'us'
          ? usFlagMat
          : faction === 'uk'
            ? ukFlagMat
            : faction === 'ussr'
              ? ussrFlagMat
              : faction === 'france'
                ? frFlagMat
                : faction === 'rok'
                  ? rokFlagMat
                  : faction === 'gongnong'
                    ? gongnongFlagMat
                    : faction === 'balu'
                      ? baluFlagMat
                      : faction === 'xinsi'
                        ? xinsiFlagMat
                        : unitSeq % 2 === 0
                          ? mats.nraArmyFlag
                          : mats.kmtFlag;
      flagCloth = createHoistedFlagGeometry(1.12, 0.72, 10, 6);
      trackGeo(flagCloth.geometry);
      flagMesh = new THREE.Mesh(flagCloth.geometry, factionFlagMat);
      flagMesh.position.set(0.03, 1.58, 0.08);
      rig.leftForearm.add(flagMesh);
    }

    let slungRifle: THREE.Group | null = null;
    let eatBowl: THREE.Group | null = null;
    let eatChopsticks: THREE.Group | null = null;
    let eatBandage: THREE.Group | null = null;
    const hasRaggedBandage = kind === 'regular' && unitSeq % 3 !== 0;

    if (kind === 'regular') {
      slungRifle = new THREE.Group();
      const sStock = new THREE.Mesh(slungStockGeo, mats.darkTimber);
      const sBarrel = new THREE.Mesh(slungBarrelGeo, mats.steelBlade);
      sBarrel.position.set(0, 0.18, 0.02);
      slungRifle.add(sStock, sBarrel);
      slungRifle.position.set(0, 0.3, -0.17);
      slungRifle.rotation.z = 0.56;
      slungRifle.visible = false;
      rig.torso.add(slungRifle);

      eatBowl = new THREE.Group();
      const bowlMesh = new THREE.Mesh(eatBowlGeo, messTinBowlMat);
      const riceMound = new THREE.Mesh(eatRiceGeo, messRiceMoundMat);
      riceMound.position.y = 0.022;
      riceMound.scale.set(1, 0.56, 1);
      const vegChunk1 = new THREE.Mesh(eatVegGeo, messVegBitMat);
      vegChunk1.position.set(0.025, 0.048, 0.015);
      const vegChunk2 = new THREE.Mesh(eatVegGeo, messVegBitMat);
      vegChunk2.position.set(-0.022, 0.044, -0.014);
      eatBowl.add(bowlMesh, riceMound, vegChunk1, vegChunk2);
      eatBowl.position.set(0.02, -0.22, 0.09);
      eatBowl.visible = false;
      rig.leftForearm.add(eatBowl);

      eatChopsticks = new THREE.Group();
      const stickL = new THREE.Mesh(eatChopstickGeo, messChopstickMat);
      stickL.position.set(-0.014, 0, 0);
      stickL.rotation.z = 0.08;
      const stickR = new THREE.Mesh(eatChopstickGeo, messChopstickMat);
      stickR.position.set(0.014, 0, 0);
      stickR.rotation.z = -0.08;
      eatChopsticks.add(stickL, stickR);
      eatChopsticks.position.set(-0.02, -0.2, 0.14);
      eatChopsticks.rotation.x = Math.PI * 0.44;
      eatChopsticks.visible = false;
      rig.rightForearm.add(eatChopsticks);

      if (hasRaggedBandage) {
        eatBandage = new THREE.Group();
        if (unitSeq % 2 === 0) {
          const bMesh = new THREE.Mesh(headBandageGeo, messBandageMat);
          eatBandage.add(bMesh);
          eatBandage.position.set(0, 0.115, 0.006);
          eatBandage.rotation.z = (unitSeq % 4 === 0 ? 1 : -1) * 0.08;
          rig.head.add(eatBandage);
        } else {
          const bMesh = new THREE.Mesh(armBandageGeo, messBandageMat);
          eatBandage.add(bMesh);
          eatBandage.position.set(0, -0.04, 0);
          rig.leftArm.add(eatBandage);
        }
        eatBandage.visible = false;
      }
    }

    mergeStaticMeshesByMaterial(rifle, {
      skip: new Set<THREE.Object3D>([muzzleAnchor, muzzleMesh]),
      trackGeo,
    });
    const flashlightGroup = attachPatrolFlashlight(rig, 'army', withFlag ? 'chest' : 'leftHand');
    const skipSet = new Set<THREE.Object3D>([rifle, muzzleAnchor, muzzleMesh, flashlightGroup]);
    if (helmGroup) skipSet.add(helmGroup);
    if (flagMesh) skipSet.add(flagMesh);
    if (slungRifle) skipSet.add(slungRifle);
    if (eatBowl) skipSet.add(eatBowl);
    if (eatChopsticks) skipSet.add(eatChopsticks);
    if (eatBandage) skipSet.add(eatBandage);
    optimizeCraftsmanRig(rig, skipSet, trackGeo);

    rig.root.position.set(baseX, baseY, baseZ);
    group.add(rig.root);

    const unitMaxHp = isLmg ? 150 : isUs || isUssr ? 130 : 122;

    return {
      rig,
      rifle,
      flashlightGroup,
      muzzleAnchor,
      muzzleMesh,
      baseX,
      baseY,
      baseZ,
      combatX,
      combatZ,
      curX: baseX,
      curY: baseY,
      curZ: baseZ,
      curYaw: 0,
      walkPhase: Math.abs(baseX * 0.7 + baseZ * 0.3),
      moveBlend: 0,
      wasMoving: false,
      patrolSpanX,
      kind,
      faction,
      flagMesh,
      flagCloth,
      isLmg,
      lastShotCycle: -1,
      shotHitDealt: false,
      shotWillHit: true,
      shotMissX: 0,
      shotMissY: 0,
      shotMissZ: 0,
      shotTargetKind: 'none',
      shotTargetIdx: -1,
      lmgCooldown: 0.06,
      lmgBurstLeft: isLmg ? 3 : 0,
      lmgFlashTimer: 0,
      lmgTracerTimer: 0,
      lmgTracerStartX: 0,
      lmgTracerStartY: 0,
      lmgTracerStartZ: 0,
      lmgTracerEndX: 0,
      lmgTracerEndY: 1.06,
      lmgTracerEndZ: 0,
      hp: unitMaxHp,
      baseMaxHp: unitMaxHp,
      maxHp: unitMaxHp,
      state: 'alive',
      beingEvacuated: false,
      deathTimer: 0,
      fallDir: -1,
      fallRoll: 0,
      fallT: 0,
      hitFlinch: 0,
      bayonetCooldown: 0,
      poolIdx: -1,
      helmMesh: helmGroup,
      slungRifle,
      eatBowl,
      eatChopsticks,
      eatBandage,
      hasRaggedBandage,
      nearestEnemyCache: {
        valid: false,
        kind: 'none',
        idx: -1,
        dist: 999,
        x: 0,
        y: 1.08,
        z: 0,
      },
      retargetTimer: -((unitSeq % 8) * 0.02),
      shotBlocked: false,
      ...(() => {
        const eatIdx = Math.max(0, unitSeq - 2);
        const h1 = ((Math.sin(eatIdx * 12.9898 + 1.23) * 43758.5453) % 1 + 1) % 1;
        const h2 = ((Math.sin(eatIdx * 78.233 + 4.56) * 29341.17) % 1 + 1) % 1;
        const h3 = ((Math.sin(eatIdx * 37.719 + 7.89) * 19283.63) % 1 + 1) % 1;
        return {
          eatH1: h1,
          eatH2: h2,
          eatH3: h3,
          eatStyleIdx: (eatIdx * 3 + Math.floor(eatIdx / 6)) % 8,
          eatSpd: 0.78 + h1 * 0.54,
          eatPh: eatIdx * 2.137 + h2 * Math.PI,
          eatYawBias: (h3 - 0.5) * 0.28,
          eatLeanBias: (h2 - 0.5) * 0.12,
          eatHelmTiltY: (h1 - 0.5) * 0.28,
          eatHelmTiltZ: (h3 - 0.5) * 0.34,
          eatHelmPitch: 0.08 + h2 * 0.14,
        };
      })(),
    };
  };

  // EXACTLY 2 Sentries stationed high on the two Watchtower platforms (Y = 3.50m):
  // Sentry 0: East Guangliang Gate Watchtower
  // Sentry 1: SW Corner Watchtower
  const sentry0 = buildShooter('sentry', 12.2, 3.5, 18.2, 12.2, 18.55, 0.85);
  const sentry1 = buildShooter('sentry', -12.0, 3.5, 18.2, -12.0, 18.55, 0.7);

  // Full WWII Allied Coalition Army (54 Active Garrison + 14 Continuous Wave = 68 Troops):
  // 12 ROC (indices 0..11) + 10 US (12..21) + 10 UK (22..31) + 10 USSR (32..41) + 6 Free France (42..47) + 6 ROK (48..53)
  const friendlyGateSpawns = [
    { x: 6.4, z: 17.5 },  // Guangliang Gate East
    { x: 0.0, z: 17.5 },  // Central Daozuofang Gate
    { x: -6.2, z: 17.8 }, // West Garrison Gate
  ];
  // Supreme Headquarters (國民革命軍總司令部) Grand Ceremonial Steps spawn coordinates inside Nanjing City
  const HQ_DOOR_WORLD_X = NANJING_CENTER_X;
  const HQ_SPAWN_LOCAL_Z = -8.78; // Foot of HQ Grand Steps (safely south of HQ collider -9.45 & north of sandtable -7.62)
  const _spawnPosOut = { x: 0, z: 0 };
  const resolveFriendlySpawnPos = (
    regIdx: number,
    fromHq: boolean,
    curNjGateZ: number,
    out: { x: number; z: number },
  ) => {
    if (fromHq) {
      out.x = HQ_DOOR_WORLD_X + ((regIdx % 5) - 2) * 0.44;
      out.z = curNjGateZ + HQ_SPAWN_LOCAL_Z + (Math.floor(regIdx / 5) % 2) * 0.22;
      return;
    }
    const gate = friendlyGateSpawns[regIdx % 3];
    out.x = gate.x + ((Math.floor(regIdx / 3) % 3) - 1) * 0.78;
    out.z = gate.z;
  };
  const REGULAR_GARRISON_COUNT = 180; // 96 ROC + 15 US + 15 UK + 12 USSR + 9 Free France + 9 ROK + 8 工農軍 + 8 八路軍 + 8 新四軍
  const alliedWaveFactions: AlliedFaction[] = [
    'roc',
    'roc',
    'us',
    'uk',
    'ussr',
    'france',
    'rok',
    'gongnong',
    'balu',
    'xinsi',
  ];
  const regularTroops: ShooterUnit[] = [];
  for (let i = 0; i < 220; i++) {
    if (i < REGULAR_GARRISON_COUNT) {
      let faction: AlliedFaction = 'roc';
      let isBearer = false;
      if (i < 96) {
        faction = 'roc';
        isBearer = i === 0 || i === 24 || i === 48 || i === 72;
      } else if (i < 156) {
        const coalIdx = i - 96; // 0..59 (60 Coalition Allies)
        faction =
          coalIdx < 15
            ? 'us'
            : coalIdx < 30
              ? 'uk'
              : coalIdx < 42
                ? 'ussr'
                : coalIdx < 51
                  ? 'france'
                  : 'rok';
        isBearer =
          coalIdx === 0 ||
          coalIdx === 15 ||
          coalIdx === 30 ||
          coalIdx === 42 ||
          coalIdx === 51;
      } else if (i < 164) {
        faction = 'gongnong';
        isBearer = i === 156;
      } else if (i < 172) {
        faction = 'balu';
        isBearer = i === 164;
      } else {
        faction = 'xinsi';
        isBearer = i === 172;
      }

      let rx = 0;
      let rz = 21.0;
      let frontShadow = false;
      let isLmgGunner = false;
      if (i < 120) {
        const rank = Math.floor(i / 40); // 0..2
        const file = i % 40; // 0..39
        rx = -16.4 + file * 0.84;
        rz = 21.75 - rank * 0.74;
        frontShadow = rank === 0 && file % 4 === 0;
        isLmgGunner = file % 8 === 1;
      } else if (i < 156) {
        const wFlank = i - 120; // 0..35 (18 West flank + 18 East flank)
        const isEast = wFlank >= 18;
        const local = isEast ? wFlank - 18 : wFlank;
        const fRow = Math.floor(local / 9); // 0..1
        const fCol = local % 9; // 0..8
        rx = isEast ? 17.2 + fCol * 0.85 : -24.2 + fCol * 0.85;
        rz = 21.1 - fRow * 0.82;
        frontShadow = fRow === 0 && fCol % 4 === 0;
        isLmgGunner = fCol === 2 || fCol === 6;
      } else if (i < 164) {
        // 小隊工農軍 (8名: 前左翼雙排方陣 + 紅軍旗手 + 輕機槍手)
        const gnIdx = i - 156; // 0..7
        const gnRow = Math.floor(gnIdx / 4); // 0..1
        const gnCol = gnIdx % 4; // 0..3
        rx = -23.6 + gnCol * 0.92;
        rz = 23.0 - gnRow * 0.85;
        frontShadow = gnRow === 0 && gnCol % 2 === 0;
        isLmgGunner = gnIdx === 4;
      } else if (i < 172) {
        // 小隊八路軍 (8名: 前右翼雙排方陣 + 八路軍戰旗手 + 輕機槍手)
        const blIdx = i - 164; // 0..7
        const blRow = Math.floor(blIdx / 4); // 0..1
        const blCol = blIdx % 4; // 0..3
        rx = 18.2 + blCol * 0.92;
        rz = 23.0 - blRow * 0.85;
        frontShadow = blRow === 0 && blCol % 2 === 0;
        isLmgGunner = blIdx === 4;
      } else {
        // 小隊新四軍 (8名: 前左翼內側雙排方陣 + 新四軍N4A戰旗手 + 輕機槍手)
        const xsIdx = i - 172; // 0..7
        const xsRow = Math.floor(xsIdx / 4); // 0..1
        const xsCol = xsIdx % 4; // 0..3
        rx = -23.6 + xsCol * 0.92;
        rz = 25.0 - xsRow * 0.85;
        frontShadow = xsRow === 0 && xsCol % 2 === 0;
        isLmgGunner = xsIdx === 4;
      }
      regularTroops.push(
        buildShooter(
          'regular',
          rx,
          0.02,
          rz,
          rx,
          rz,
          0,
          frontShadow,
          isLmgGunner,
          faction,
          isBearer,
        ),
      );
    } else {
      const wIdx = i - REGULAR_GARRISON_COUNT;
      const gate = friendlyGateSpawns[wIdx % 3];
      const spreadX = ((Math.floor(wIdx / 3) % 5) - 2) * 0.82;
      const rx = gate.x + spreadX;
      const rz = gate.z;
      const isLmgGunner = wIdx % 4 === 0;
      const u = buildShooter(
        'regular',
        rx,
        0.02,
        rz,
        rx,
        20.6,
        0,
        false,
        isLmgGunner,
        alliedWaveFactions[wIdx % alliedWaveFactions.length],
        false,
      );
      u.rig.root.visible = false;
      regularTroops.push(u);
    }
  }
  const regPushedFlags = new Uint8Array(regularTroops.length);

  const shooters: ShooterUnit[] = [sentry0, sentry1, ...regularTroops];

  // Regular Army Squad Officer (正規軍排長 — peaked cap with Kuomintang emblem + saber)
  const officer = createCraftsman(mats, trackGeo, armyUniformMat, 'cap');
  const visorGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.03, 6, 1, false, -0.9, 1.8));
  const visor = new THREE.Mesh(visorGeo, mats.darkTimber);
  visor.position.set(0, 0.21, 0.04);
  officer.head.add(visor);
  attachKmtEmblems(officer, true);

  const saberGeo = trackGeo(new THREE.BoxGeometry(0.022, 0.68, 0.05));
  const saber = new THREE.Mesh(saberGeo, mats.steelBlade);
  saber.position.set(0, -0.32, 0.22);
  saber.rotation.x = Math.PI * 0.35;
  officer.rightForearm.add(saber);

  const officerBowl = new THREE.Group();
  const offBowlMesh = new THREE.Mesh(eatBowlGeo, messTinBowlMat);
  const offRice = new THREE.Mesh(eatRiceGeo, messRiceMoundMat);
  offRice.position.y = 0.022;
  offRice.scale.set(1, 0.56, 1);
  const offVeg = new THREE.Mesh(eatVegGeo, messVegBitMat);
  offVeg.position.set(0.02, 0.046, 0.01);
  officerBowl.add(offBowlMesh, offRice, offVeg);
  officerBowl.position.set(0.02, -0.22, 0.09);
  officerBowl.visible = false;
  officer.leftForearm.add(officerBowl);

  const officerChopsticks = new THREE.Group();
  const offStickL = new THREE.Mesh(eatChopstickGeo, messChopstickMat);
  offStickL.position.set(-0.014, 0, 0);
  offStickL.rotation.z = 0.08;
  const offStickR = new THREE.Mesh(eatChopstickGeo, messChopstickMat);
  offStickR.position.set(0.014, 0, 0);
  offStickR.rotation.z = -0.08;
  officerChopsticks.add(offStickL, offStickR);
  officerChopsticks.position.set(-0.02, -0.2, 0.14);
  officerChopsticks.rotation.x = Math.PI * 0.44;
  officerChopsticks.visible = false;
  officer.rightForearm.add(officerChopsticks);

  const officerBandage = new THREE.Mesh(armBandageGeo, messBandageMat);
  officerBandage.position.set(0, -0.04, 0);
  officerBandage.visible = false;
  officer.leftArm.add(officerBandage);

  const officerFlashlight = attachPatrolFlashlight(officer, 'army', 'leftHand');
  optimizeCraftsmanRig(
    officer,
    new Set<THREE.Object3D>([saber, officerBowl, officerChopsticks, officerBandage, officerFlashlight]),
    trackGeo,
  );
  officer.root.position.set(6.45, 0.02, 18.85);
  group.add(officer.root);

  // Dedicated Barracks Guard Booth Duty Policeman (營區警衛亭駐守警察)
  const dutyPoliceNavyMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x13223b, roughness: 0.8, metalness: 0.04 }),
  );
  const dutyPoliceWhiteMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf4f1e8, roughness: 0.72, metalness: 0.04 }),
  );
  const dutyPoliceBrassMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd9af3a, roughness: 0.32, metalness: 0.65 }),
  );
  const dutyPoliceRig = createCraftsman(mats, trackGeo, dutyPoliceNavyMat, 'cap');
  const dpCapBand = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.146, 0.148, 0.042, 6)),
    dutyPoliceWhiteMat,
  );
  dpCapBand.position.set(0, 0.195, 0);
  dutyPoliceRig.head.add(dpCapBand);
  const dpVisor = new THREE.Mesh(visorGeo, mats.darkTimber);
  dpVisor.position.set(0, 0.21, 0.04);
  dutyPoliceRig.head.add(dpVisor);
  attachKmtEmblems(dutyPoliceRig, true);
  const dpBelt = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.41, 0.06, 0.25)),
    dutyPoliceWhiteMat,
  );
  dpBelt.position.set(0, 0.02, 0);
  dutyPoliceRig.torso.add(dpBelt);
  const dpBadge = new THREE.Mesh(
    trackGeo(new THREE.OctahedronGeometry(0.036, 0)),
    dutyPoliceBrassMat,
  );
  dpBadge.scale.set(0.95, 1.15, 0.4);
  dpBadge.position.set(0.1, 0.28, 0.13);
  dutyPoliceRig.torso.add(dpBadge);

  const dpCarbine = buildKar98kRifle(mats, trackGeo, false);
  const dpMuzzleAnchor = new THREE.Object3D();
  dpMuzzleAnchor.position.set(0, 0.055, 0.82);
  dpCarbine.add(dpMuzzleAnchor);
  const dpMuzzleMesh = new THREE.Mesh(shooterMuzzleRifleGeo, muzzleMat);
  dpMuzzleMesh.position.set(0, 0.055, 0.98);
  dpMuzzleMesh.visible = false;
  dpCarbine.add(dpMuzzleMesh);
  dpCarbine.position.set(0, -0.24, 0.06);
  dpCarbine.rotation.x = Math.PI * 0.45;
  dutyPoliceRig.rightForearm.add(dpCarbine);

  mergeStaticMeshesByMaterial(dpCarbine, {
    skip: new Set<THREE.Object3D>([dpMuzzleAnchor, dpMuzzleMesh]),
    trackGeo,
  });
  const dutyPoliceFlashlight = attachPatrolFlashlight(dutyPoliceRig, 'police', 'leftHand');
  optimizeCraftsmanRig(
    dutyPoliceRig,
    new Set<THREE.Object3D>([dpCarbine, dpMuzzleAnchor, dpMuzzleMesh, dutyPoliceFlashlight]),
    trackGeo,
  );
  let dpCurX = NANJING_CENTER_X - 3.6;
  let dpCurY = 0.02;
  let dpCurZ = NANJING_BASE_GATE_Z - 19.6;
  let dpCurYaw = Math.PI * 0.42;
  let dpWalkPhase = 0;
  let dpWasMoving = false;
  let dpLastShotCycle = -1;
  let dpShotHitDealt = false;
  let dpShotWillHit = true;
  let dpTracerStart = new THREE.Vector3();
  let dpTracerEnd = new THREE.Vector3();
  dutyPoliceRig.root.position.set(dpCurX, dpCurY, dpCurZ);
  dutyPoliceRig.root.rotation.y = dpCurYaw;
  group.add(dutyPoliceRig.root);

  // =========================================================================
  // 3A. CONTROLLABLE HERO COMMANDER: GENERALISSIMO CHIANG KAI-SHEK (蔣中正／委員長)
  //     Stationed at the Supreme Headquarters (總司令部) inside Nanjing City!
  // =========================================================================
  const chiang = buildChiangCommander(mats, trackGeo, trackMat, muzzleMat);
  let chiangX = NANJING_CENTER_X;
  let chiangY = 0.02;
  let chiangVelY = 0;
  let chiangZ = NANJING_BASE_GATE_Z + NANJING_HQ_LOCAL_Z;
  let chiangStationedAtHq = true;
  let chiangYaw = 0;
  let chiangLastMoving = false;
  let chiangLastSprinting = false;
  let chiangPrevX = chiangX;
  let chiangPrevY = chiangY;
  let chiangPrevZ = chiangZ;
  let chiangVelX = 0;
  let chiangVelYActual = 0;
  let chiangVelZ = 0;
  let chiangMoveSpeed = 0;
  let chiangFlagLocalYaw = Math.PI / 2;
  let chiangWalkPhase = 0;
  let chiangJumpBufferTimer = 0;
  let chiangBurstLeft = 0;
  let chiangNextShotTime = -1;
  let chiangFlashTimer = 0;
  let chiangRallyAnimTimer = 0;
  let chiangRallyWaveAge = 99;
  let chiangStrikeAnimTimer = 0;
  let chiangAuraBuffTimer = 0;
  let chiangAutoFireCooldown = 0;
  let chiangNextBoltIdx = 0;
  let chiangNextSparkIdx = 0;
  let chiangCrosshairOnEnemy = false;
  let chiangHitSeq = 0;
  let chiangFfSeq = 0;
  const chiangBoltFriendlyIdx = new Int16Array(chiang.tracerBolts.length).fill(-1);
  const chiangBoltFriendlyHeadshot = new Uint8Array(chiang.tracerBolts.length);
  const _ffRayHit = { idx: -1, t: Infinity, x: 0, y: 0, z: 0, isHead: false };
  const findFriendlyHitOnRay = (
    ox: number,
    oy: number,
    oz: number,
    tx: number,
    ty: number,
    tz: number,
    maxDist: number,
  ): boolean => {
    const rdx = tx - ox;
    const rdy = ty - oy;
    const rdz = tz - oz;
    const rLen = Math.hypot(rdx, rdy, rdz);
    if (rLen < 0.7) return false;
    const ux = rdx / rLen;
    const uy = rdy / rLen;
    const uz = rdz / rLen;
    const limit = Math.min(rLen, maxDist);
    let bestT = limit;
    let bestIdx = -1;
    let bestHead = false;
    for (let i = 0; i < regularTroops.length; i++) {
      const s = regularTroops[i];
      if (s.state !== 'alive') continue;
      const ax = s.curX - ox;
      const ay = s.curY + 1.05 - oy;
      const az = s.curZ - oz;
      const proj = ax * ux + ay * uy + az * uz;
      if (proj < 0.7 || proj >= bestT - 0.12) continue;
      const px = ox + ux * proj;
      const py = oy + uy * proj;
      const pz = oz + uz * proj;
      if (py < s.curY + 0.08 || py > s.curY + 1.88) continue;
      const hDist = Math.hypot(px - s.curX, pz - s.curZ);
      const isHead = py >= s.curY + 1.46;
      const hitRadius = isHead ? 0.25 : 0.35;
      if (hDist <= hitRadius) {
        bestT = proj;
        bestIdx = i;
        bestHead = isHead;
      }
    }
    if (bestIdx < 0) return false;
    _ffRayHit.idx = bestIdx;
    _ffRayHit.t = bestT;
    _ffRayHit.x = ox + ux * bestT;
    _ffRayHit.y = oy + uy * bestT;
    _ffRayHit.z = oz + uz * bestT;
    _ffRayHit.isHead = bestHead;
    return true;
  };
  let chiangShotSeq = 0;
  let chiangBoltCycle = 0;
  let chiangBoltHoldTimer = 0;
  let chiangReloadProgress = 0;
  let chiangReloadingPrev = false;
  let chiangLastHeadshot = false;
  let lastChiangFireNonce = 0;
  let lastChiangFireHeld = false;
  let lastChiangJumpNonce = 0;
  let lastChiangRallyNonce = 0;
  let lastChiangStrikeNonce = 0;
  let lastChiangResetNonce = 0;
  let chiangStrikeTargetX = 0;
  let chiangStrikeTargetZ = 34;
  let chiangStrikeOverrideTimer = 0;

  // World-space zero-GC spinning metallic brass shell casing pool (with gravity + ground bounce!)
  const worldShellBrassMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0xf4c84c,
      emissive: 0x4d3306,
      emissiveIntensity: 0.45,
      specular: 0xfff7cc,
      shininess: 112,
    }),
  );
  const worldShellGeo = trackGeo(new THREE.CylinderGeometry(0.011, 0.012, 0.048, 6));
  worldShellGeo.rotateX(Math.PI / 2);

  interface WorldShellCasing {
    active: boolean;
    mesh: THREE.Mesh;
    vx: number;
    vy: number;
    vz: number;
    rx: number;
    ry: number;
    rz: number;
    age: number;
    maxAge: number;
    bounced: boolean;
  }

  const MAX_WORLD_SHELLS = 40;
  const worldShells: WorldShellCasing[] = Array.from({ length: MAX_WORLD_SHELLS }, () => {
    const mesh = new THREE.Mesh(worldShellGeo, worldShellBrassMat);
    mesh.visible = false;
    group.add(mesh);
    return {
      active: false,
      mesh,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      age: 0,
      maxAge: 2.1,
      bounced: false,
    };
  });
  let nextWorldShellIdx = 0;
  const _ejectWorldPos = new THREE.Vector3();

  const spawnWorldShellCasing = (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    lenScale = 1.0,
  ) => {
    const sh = worldShells[nextWorldShellIdx % MAX_WORLD_SHELLS];
    nextWorldShellIdx += 1;
    sh.active = true;
    sh.bounced = false;
    sh.age = 0;
    sh.maxAge = 2.1;
    sh.mesh.position.set(x, y, z);
    sh.mesh.scale.set(1.0, 1.0, lenScale);
    sh.mesh.rotation.set(nextWorldShellIdx * 1.1, nextWorldShellIdx * 1.7, nextWorldShellIdx * 0.9);
    sh.vx = vx;
    sh.vy = vy;
    sh.vz = vz;
    sh.rx = 16 + (nextWorldShellIdx % 5) * 3.5;
    sh.ry = 20 + (nextWorldShellIdx % 4) * 4.2;
    sh.rz = 14 + (nextWorldShellIdx % 3) * 4.0;
    sh.mesh.visible = true;
  };

  chiang.rig.root.position.set(chiangX, 0.02, chiangZ);
  group.add(chiang.rig.root);
  group.add(chiang.rallyWaveRing);
  for (let cb = 0; cb < chiang.tracerBolts.length; cb++) {
    group.add(chiang.tracerBolts[cb].mesh);
  }
  for (let cs = 0; cs < chiang.impactSparks.length; cs++) {
    group.add(chiang.impactSparks[cs].mesh);
  }

  // =========================================================================
  // 3A2. FORTIFICATIONS + PROGRESSIVE NANJING CITY FORTRESS (位於三合院後方的南京城)
  //      + TWO TYPE 73 LIGHT MACHINE GUNS ATOP THE NANJING CITY GATE
  // =========================================================================
  const nanjingFortress = buildNanjingCityFortress(
    mats,
    trackGeo,
    trackMat,
    buildType73LMG,
    armyUniformMat,
    guardHelmetMat,
    muzzleMat,
    tracerMat,
    attachKmtEmblems,
  );
  group.add(nanjingFortress.group);

  // Combat Engineer Landmine-Laying System (國軍工兵於加固防禦時同步埋設地雷)
  const landmineSystem = buildLandmineSystem(
    mats,
    trackGeo,
    trackMat,
    armyUniformMat,
    guardHelmetMat,
    attachKmtEmblems,
  );
  group.add(landmineSystem.group);

  // =========================================================================
  // 3A2b. EAST WHAMPOA MILITARY ACADEMY (黃埔軍校) & WEST ROC NAVY FLEET (中華民國海軍)
  // =========================================================================
  const navyAndWhampoa = buildNavyAndWhampoaSystem(mats);
  group.add(navyAndWhampoa.group);

  // =========================================================================
  // 3A2c. ALLIED SOLDIER BURNING MOLOTOV COCKTAILS (我軍士兵投擲燃燒汽油彈 & 烈焰濃煙火海)
  // =========================================================================
  const molotovGlassMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0x8a4c14,
      emissive: 0xd94808,
      emissiveIntensity: 0.72,
      specular: 0xffe099,
      shininess: 88,
    }),
  );
  const molotovFlameOuterMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff4506,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const molotovFlameMidMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff8814,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const molotovFlameInnerMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfff08a,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const molotovScorchMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x140b06,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const molotovBottleGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.095, 0.3, 7));
  const molotovNeckGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.06, 0.12, 6));
  const molotovWickGeo = trackGeo(new THREE.ConeGeometry(0.18, 0.56, 6));
  const molotovTrailGeo = trackGeo(new THREE.SphereGeometry(0.14, 6, 6));
  const molotovScorchDiscGeo = trackGeo(new THREE.CircleGeometry(2.9, 16));
  molotovScorchDiscGeo.rotateX(-Math.PI / 2);
  const molotovPoolDiscGeo = trackGeo(new THREE.CircleGeometry(2.65, 16));
  molotovPoolDiscGeo.rotateX(-Math.PI / 2);
  const molotovFireConeGeo = trackGeo(new THREE.ConeGeometry(0.74, 2.05, 6));
  const molotovSmokePuffGeo = trackGeo(new THREE.DodecahedronGeometry(0.58, 0));
  const molotovEmberGeo = trackGeo(new THREE.OctahedronGeometry(0.085, 0));

  interface MolotovProjectile {
    active: boolean;
    root: THREE.Group;
    wickOuter: THREE.Mesh;
    wickInner: THREE.Mesh;
    trailMeshes: THREE.Mesh[];
    trailMats: THREE.MeshBasicMaterial[];
    startX: number;
    startY: number;
    startZ: number;
    endX: number;
    endZ: number;
    peakY: number;
    age: number;
    dur: number;
  }

  interface MolotovFirePool {
    active: boolean;
    root: THREE.Group;
    scorchDisc: THREE.Mesh;
    scorchMat: THREE.MeshBasicMaterial;
    baseDisc: THREE.Mesh;
    baseMat: THREE.MeshBasicMaterial;
    flames: THREE.Mesh[];
    flameBaseX: number[];
    flameBaseZ: number[];
    flameBaseScale: number[];
    smokePuffs: THREE.Mesh[];
    smokeMats: THREE.MeshBasicMaterial[];
    embers: THREE.Mesh[];
    x: number;
    z: number;
    age: number;
    maxAge: number;
    tickAccum: number;
  }

  const MAX_MOLOTOV_BOTTLES = 6;
  const molotovProjectiles: MolotovProjectile[] = Array.from({ length: MAX_MOLOTOV_BOTTLES }, () => {
    const root = new THREE.Group();
    const body = new THREE.Mesh(molotovBottleGeo, molotovGlassMat);
    root.add(body);
    const neck = new THREE.Mesh(molotovNeckGeo, molotovGlassMat);
    neck.position.y = 0.2;
    root.add(neck);
    const wickOuter = new THREE.Mesh(molotovWickGeo, molotovFlameOuterMat);
    wickOuter.position.y = 0.44;
    root.add(wickOuter);
    const wickInner = new THREE.Mesh(molotovWickGeo, molotovFlameInnerMat);
    wickInner.position.y = 0.39;
    wickInner.scale.set(0.62, 0.7, 0.62);
    root.add(wickInner);
    root.visible = false;
    group.add(root);

    // 5-segment blazing fire trail streaming behind the flying Molotov bottle
    const trailMeshes: THREE.Mesh[] = [];
    const trailMats: THREE.MeshBasicMaterial[] = [];
    for (let t = 0; t < 5; t++) {
      const tMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: t < 2 ? 0xffd24c : 0xff5210,
          transparent: true,
          opacity: 0.85 - t * 0.14,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      const tMesh = new THREE.Mesh(molotovTrailGeo, tMat);
      tMesh.visible = false;
      group.add(tMesh);
      trailMeshes.push(tMesh);
      trailMats.push(tMat);
    }

    return {
      active: false,
      root,
      wickOuter,
      wickInner,
      trailMeshes,
      trailMats,
      startX: 0,
      startY: 1.5,
      startZ: 0,
      endX: 0,
      endZ: 0,
      peakY: 4.5,
      age: 0,
      dur: 0.9,
    };
  });

  const MAX_MOLOTOV_POOLS = 8;
  const molotovPools: MolotovFirePool[] = Array.from({ length: MAX_MOLOTOV_POOLS }, () => {
    const root = new THREE.Group();
    const scorchMat = trackMat(molotovScorchMat.clone());
    scorchMat.userData = { ...scorchMat.userData, dynamicMaterial: true };
    const scorchDisc = new THREE.Mesh(molotovScorchDiscGeo, scorchMat);
    scorchDisc.position.y = 0.025;
    root.add(scorchDisc);

    const baseMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff4c08,
        transparent: true,
        opacity: 0.84,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        userData: { dynamicMaterial: true },
      }),
    );
    const baseDisc = new THREE.Mesh(molotovPoolDiscGeo, baseMat);
    baseDisc.position.y = 0.048;
    root.add(baseDisc);

    // 8 roaring multi-layered flame tongues (bright yellow-white cores + leaping orange-red flames)
    const flames: THREE.Mesh[] = [];
    const flameBaseX: number[] = [];
    const flameBaseZ: number[] = [];
    const flameBaseScale: number[] = [];
    const offsets: Array<[number, number, number, number]> = [
      [0, 0, 1.32, 2],
      [0.12, -0.08, 1.18, 0],
      [-0.95, 0.58, 1.02, 0],
      [0.98, 0.5, 0.98, 1],
      [-0.68, -0.92, 1.0, 1],
      [0.82, -0.78, 0.94, 2],
      [-1.32, -0.14, 0.84, 0],
      [0.24, 1.18, 0.86, 1],
    ];
    for (let fi = 0; fi < offsets.length; fi++) {
      const [ox, oz, sc, matKind] = offsets[fi];
      const fMat =
        matKind === 2
          ? molotovFlameInnerMat
          : matKind === 1
            ? molotovFlameMidMat
            : molotovFlameOuterMat;
      const fMesh = new THREE.Mesh(molotovFireConeGeo, fMat);
      fMesh.position.set(ox, 0.92 * sc, oz);
      fMesh.scale.set(sc, sc, sc);
      root.add(fMesh);
      flames.push(fMesh);
      flameBaseX.push(ox);
      flameBaseZ.push(oz);
      flameBaseScale.push(sc);
    }

    // 4 rising dark billowing smoke puffs above the burning gasoline pool
    const smokePuffs: THREE.Mesh[] = [];
    const smokeMats: THREE.MeshBasicMaterial[] = [];
    for (let si = 0; si < 4; si++) {
      const sMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x241d1a,
          transparent: true,
          opacity: 0.46,
          depthWrite: false,
          userData: { dynamicMaterial: true },
        }),
      );
      const sMesh = new THREE.Mesh(molotovSmokePuffGeo, sMat);
      sMesh.position.set(0, 1.2 + si * 0.7, 0);
      root.add(sMesh);
      smokePuffs.push(sMesh);
      smokeMats.push(sMat);
    }

    // 4 rising glowing fire embers swirling above the flames
    const embers: THREE.Mesh[] = [];
    for (let ei = 0; ei < 4; ei++) {
      const eMesh = new THREE.Mesh(molotovEmberGeo, molotovFlameInnerMat);
      eMesh.position.set(0, 1.4, 0);
      root.add(eMesh);
      embers.push(eMesh);
    }

    root.visible = false;
    group.add(root);
    return {
      active: false,
      root,
      scorchDisc,
      scorchMat,
      baseDisc,
      baseMat,
      flames,
      flameBaseX,
      flameBaseZ,
      flameBaseScale,
      smokePuffs,
      smokeMats,
      embers,
      x: 0,
      z: 0,
      age: 0,
      maxAge: 8.5,
      tickAccum: 0,
    };
  });
  let nextMolotovBottleIdx = 0;
  let nextMolotovPoolIdx = 0;
  let nextMolotovThrowTime = 1.2;
  let molotovSearchCursor = 0;

  // =========================================================================
  // 3A3. PROGRESSIVE NANJING AIR FORCE BASE + TWO KMT HEAVY BOMBERS
  //      (南京城完工後自動修築空軍基地，兩架轟炸機於跑道起降並可選擇是否轟炸)
  // =========================================================================
  const airbaseSystem = buildNanjingAirbaseSystem(mats, trackGeo, trackMat);
  group.add(airbaseSystem.group);

  // =========================================================================
  // 3A4. ENEMY ARMORED TANK COMPANY (對面敵軍裝甲坦克連 · 兩排共6輛中型戰車)
  // =========================================================================
  const enemyTankCompany = buildEnemyTankCompany(mats, trackGeo, trackMat);
  group.add(enemyTankCompany.group);

  // =========================================================================
  // 3A4B. ENEMY AIR FORCE & ENEMY NAVY FLEET (敵方空軍戰機群＋敵方海軍驅逐艦／砲艦)
  // =========================================================================
  const enemyAirNavySystem = buildEnemyAirNavySystem(trackGeo, trackMat);
  group.add(enemyAirNavySystem.group);

  // =========================================================================
  // 3A5. INDEPENDENT CONTROLLABLE POLICE COMPANY (首都武裝警察連 · 連長+15警員共16名)
  // =========================================================================
  const policeCompany = buildPoliceCompanySystem(mats, trackGeo, trackMat, muzzleMat);
  group.add(policeCompany.group);
  const _policeTargetScratch: PoliceTargetQueryResult = {
    kind: 'raider',
    idx: 0,
    x: 0,
    z: 0,
    dist: 0,
  };

  // =========================================================================
  // 3A6. WELL-EQUIPPED IJA ELITE DETACHMENT (日軍精銳中隊 · 軍官+3挺99式輕機槍+2具89式擲彈筒+8名三八式刺刀步兵)
  // =========================================================================
  const ijaEliteCompany = buildIjaEliteSystem(mats, trackGeo, trackMat, enemyMuzzleMat);
  group.add(ijaEliteCompany.group);
  const _ijaTargetScratch: IjaTargetHit = {
    kind: 'regular',
    idx: 0,
    x: 0,
    z: 0,
    dist: 0,
  };

  // =========================================================================
  // 3A7. NATIONALIST ARMY FIELD HOSPITAL & 4 BATTLEFIELD MEDICS (國軍戰地醫院與衛生兵救護隊)
  // =========================================================================
  const fieldHospital = buildFieldHospitalSystem(mats, trackGeo, trackMat);
  group.add(fieldHospital.group);
  const _patientQueryScratch: PatientQueryResult = {
    kind: 'regular',
    idx: 0,
    x: 0,
    z: 0,
    hp: 0,
    maxHp: 115,
    alive: true,
    dist: 0,
  };

  // =========================================================================
  // 3B. ROOF PRONE SENTRY WITH TYPE 73 LMG (胡同市集後屋頂伏臥 73式輕機槍哨兵)
  // Positioned on south roof slope of Daozuofang (-2.0, 4.62, 15.72) behind market
  // =========================================================================
  const roofNest = new THREE.Group();
  roofNest.position.set(-2.0, 3.92, 16.65);
  roofNest.rotation.x = 0.58;
  group.add(roofNest);

  // Timber bipod board & 3 sandbags wedged onto roof tiles
  const roofBoardGeo = trackGeo(new THREE.BoxGeometry(1.15, 0.08, 0.56));
  const roofBoard = new THREE.Mesh(roofBoardGeo, mats.rawPineTimber);
  roofBoard.position.set(0, -0.02, 0);
  roofNest.add(roofBoard);

  for (let b = 0; b < 3; b++) {
    const sBag = new THREE.Mesh(bagGeo, mats.scrollPaper);
    sBag.position.set(-0.34 + b * 0.34, 0.12, 0.1);
    roofNest.add(sBag);
  }
  const roofAmmoBox = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.32, 0.18, 0.22)),
    armyUniformMat,
  );
  roofAmmoBox.position.set(0.46, 0.12, -0.18);
  roofNest.add(roofAmmoBox);

  // Prone Roof Sentry Rig
  const roofMount = new THREE.Group();
  roofMount.position.set(-2.0, 4.62, 15.72);
  group.add(roofMount);

  const roofGunner = createCraftsman(mats, trackGeo, sentryUniformMat, 'cap');
  if (roofGunner.root.children[0]) {
    roofGunner.root.children[0].visible = false; // Hide ground contact shadow on sloped roof
  }
  const roofHelmGeo = trackGeo(
    new THREE.SphereGeometry(0.148, 6, 4, 0, Math.PI * 2, 0, Math.PI * 0.58),
  );
  const roofHelm = new THREE.Mesh(roofHelmGeo, guardHelmetMat);
  roofHelm.position.set(0, 0.175, 0);
  roofGunner.head.add(roofHelm);

  // Prone posture: hips pitched forward along roof slope, legs splayed uphill, chest braced
  roofGunner.hips.position.set(0, 0, 0);
  roofGunner.hips.rotation.x = Math.PI / 2 + 0.62;
  roofGunner.leftLeg.rotation.set(0.05, 0, -0.18);
  roofGunner.rightLeg.rotation.set(0.05, 0, 0.18);
  roofGunner.torso.rotation.x = -0.34;
  roofGunner.head.rotation.x = -1.55;
  roofGunner.rightArm.rotation.set(-1.35, -0.18, 0.2);
  roofGunner.rightForearm.rotation.x = -0.85;
  roofGunner.leftArm.rotation.set(-1.42, 0.24, -0.2);
  roofGunner.leftForearm.rotation.x = -0.78;
  const roofGunnerFlashlight = attachPatrolFlashlight(roofGunner, 'army', 'chest');
  optimizeCraftsmanRig(roofGunner, new Set<THREE.Object3D>([roofGunnerFlashlight]), trackGeo);
  roofMount.add(roofGunner.root);

  // Mounted Type 73 LMG Pivot at forward sandbag rest
  const roofLmgPivot = new THREE.Group();
  roofLmgPivot.position.set(-2.0, 4.44, 16.32);
  group.add(roofLmgPivot);

  const roofLmg = buildType73LMG(mats, trackGeo);
  roofLmgPivot.add(roofLmg);

  const lmgMuzzleAnchor = new THREE.Object3D();
  lmgMuzzleAnchor.position.set(0, 0.036, 0.98);
  roofLmg.add(lmgMuzzleAnchor);

  const lmgMuzzleGeo = trackGeo(new THREE.ConeGeometry(0.12, 0.44, 6));
  lmgMuzzleGeo.rotateX(Math.PI / 2);
  const lmgMuzzleMesh = new THREE.Mesh(lmgMuzzleGeo, muzzleMat);
  lmgMuzzleMesh.position.set(0, 0.036, 1.18);
  lmgMuzzleMesh.visible = false;
  roofLmg.add(lmgMuzzleMesh);

  mergeStaticMeshesByMaterial(roofLmg, {
    skip: new Set<THREE.Object3D>([lmgMuzzleAnchor, lmgMuzzleMesh]),
    freezeMatrices: true,
    trackGeo,
  });

  let roofLmgYaw = 0;
  let roofLmgPitch = 0.22;
  let roofLmgLastShot = -1;

  // =========================================================================
  // 3C. CONTROLLABLE MORTAR BATTERY POSITION (可控 82mm 迫擊砲陣地, -8.8, 19.6)
  // =========================================================================
  const MORTAR_X = -8.8;
  const MORTAR_Z = 19.6;

  const mortarPit = new THREE.Group();
  mortarPit.position.set(MORTAR_X, 0.02, MORTAR_Z);
  group.add(mortarPit);

  // Wooden duckboard deck
  const duckboardGeo = trackGeo(new THREE.BoxGeometry(2.35, 0.05, 2.2));
  const duckboard = new THREE.Mesh(duckboardGeo, mats.rawPineTimber);
  duckboard.position.set(0, 0.025, 0);
  duckboard.receiveShadow = true;
  mortarPit.add(duckboard);

  // Horseshoe sandbag revetment open slightly at rear, facing South (+Z)
  for (let i = 0; i < 11; i++) {
    const angle = -Math.PI * 0.72 + (i / 10) * Math.PI * 1.44;
    const sx = Math.sin(angle) * 1.38;
    const sz = Math.cos(angle) * 1.32;
    const lowBag = new THREE.Mesh(bagGeo, mats.scrollPaper);
    lowBag.position.set(sx, 0.14, sz);
    lowBag.rotation.y = angle;
    lowBag.receiveShadow = true;
    mortarPit.add(lowBag);

    if (i >= 2 && i <= 8) {
      const topBag = new THREE.Mesh(bagGeo, mats.scrollPaper);
      topBag.position.set(sx * 0.98, 0.36, sz * 0.98);
      topBag.rotation.y = angle + 0.08;
      mortarPit.add(topBag);
    }
  }

  // Mortar Shell Crates & Upright Spare Rounds
  const mortarCrate = new THREE.Mesh(ammoCrateGeo, armyUniformMat);
  mortarCrate.position.set(0.95, 0.22, -0.45);
  mortarCrate.rotation.y = -0.25;
  mortarPit.add(mortarCrate);

  const spareShellGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.042, 0.32, 6));
  for (let sp = 0; sp < 3; sp++) {
    const spare = new THREE.Mesh(spareShellGeo, armyUniformMat);
    spare.position.set(0.84 + sp * 0.11, 0.55, -0.46);
    mortarPit.add(spare);
  }

  // Traversing Mortar Turret (Yaw pivot) + Tube Assembly (Elevation pivot)
  const mortarTurret = new THREE.Group();
  mortarTurret.position.set(0, 0.08, 0);
  mortarPit.add(mortarTurret);

  const baseplateGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.36, 0.07, 7));
  const baseplate = new THREE.Mesh(baseplateGeo, mats.steelBlade);
  baseplate.position.set(0, 0.02, -0.18);
  mortarTurret.add(baseplate);

  // Articulated Bipod A-Frame
  const bipodLegGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.018, 0.92, 5));
  for (const side of [-1, 1]) {
    const mLeg = new THREE.Mesh(bipodLegGeo, mats.steelBlade);
    mLeg.position.set(side * 0.22, 0.42, 0.24);
    mLeg.rotation.z = side * 0.28;
    mLeg.rotation.x = -0.16;
    mortarTurret.add(mLeg);
  }
  const crossBraceGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.045, 0.055));
  const crossBrace = new THREE.Mesh(crossBraceGeo, mats.steelBlade);
  crossBrace.position.set(0, 0.78, 0.18);
  mortarTurret.add(crossBrace);

  // Elevating Barrel Tube Pivot
  const mortarElevPivot = new THREE.Group();
  mortarElevPivot.position.set(0, 0.08, -0.18);
  mortarElevPivot.rotation.x = Math.PI / 2 - (60 * Math.PI) / 180;
  mortarTurret.add(mortarElevPivot);

  const mortarTubeGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.074, 1.32, 7));
  const mortarTube = new THREE.Mesh(mortarTubeGeo, mats.steelBlade);
  mortarTube.position.set(0, 0.66, 0);
  mortarTube.castShadow = true;
  mortarElevPivot.add(mortarTube);

  const muzzleCollarGeo = trackGeo(new THREE.CylinderGeometry(0.088, 0.074, 0.11, 7));
  const muzzleCollar = new THREE.Mesh(muzzleCollarGeo, mats.steelBlade);
  muzzleCollar.position.set(0, 1.29, 0);
  mortarElevPivot.add(muzzleCollar);

  const mortarMuzzleAnchor = new THREE.Object3D();
  mortarMuzzleAnchor.position.set(0, 1.36, 0);
  mortarElevPivot.add(mortarMuzzleAnchor);

  const mortarBlastGeo = trackGeo(new THREE.ConeGeometry(0.28, 0.85, 6));
  const mortarBlastMesh = new THREE.Mesh(mortarBlastGeo, muzzleMat);
  mortarBlastMesh.position.set(0, 1.72, 0);
  mortarBlastMesh.visible = false;
  mortarElevPivot.add(mortarBlastMesh);

  // 2-Man Mortar Crew (Gunner left, Loader right inside pit, bearing Kuomintang Emblems)
  const mortarGunner = createCraftsman(mats, trackGeo, armyUniformMat, 'cap');
  const mgHelm = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.148, 6, 4, 0, Math.PI * 2, 0, Math.PI * 0.58)),
    guardHelmetMat,
  );
  mgHelm.position.set(0, 0.175, 0);
  mortarGunner.head.add(mgHelm);
  attachKmtEmblems(mortarGunner, false);
  mortarGunner.hips.position.y = 0.58; // Crouching stance
  mortarGunner.leftLeg.rotation.x = -0.85;
  mortarGunner.rightLeg.rotation.x = 0.45;
  mortarGunner.torso.rotation.x = 0.25;
  mortarGunner.rightArm.rotation.x = -1.05;
  mortarGunner.rightForearm.rotation.x = -0.65;
  mortarGunner.leftArm.rotation.x = -0.8;
  mortarGunner.root.position.set(-0.56, 0.05, -0.15);
  mortarGunner.root.rotation.y = Math.PI * 0.35;
  optimizeCraftsmanRig(mortarGunner, undefined, trackGeo);
  mortarTurret.add(mortarGunner.root);

  const mortarLoader = createCraftsman(mats, trackGeo, armyUniformMat, 'cap');
  const mlHelm = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.148, 6, 4, 0, Math.PI * 2, 0, Math.PI * 0.58)),
    guardHelmetMat,
  );
  mlHelm.position.set(0, 0.175, 0);
  mortarLoader.head.add(mlHelm);
  attachKmtEmblems(mortarLoader, false);
  mortarLoader.hips.position.y = 0.72;
  mortarLoader.leftLeg.rotation.x = -0.45;
  mortarLoader.rightLeg.rotation.x = 0.25;
  mortarLoader.torso.rotation.x = 0.18;
  mortarLoader.root.position.set(0.56, 0.05, 0.12);
  mortarLoader.root.rotation.y = -Math.PI * 0.42;
  mortarTurret.add(mortarLoader.root);

  // KMT Emblem plaque on Mortar sandbag breastwork
  const mortarEmblem = new THREE.Mesh(garrisonEmblemGeo, mats.kmtEmblem);
  mortarEmblem.position.set(0, 0.34, 1.52);
  mortarPit.add(mortarEmblem);

  mergeStaticMeshesByMaterial(mortarElevPivot, {
    skip: new Set<THREE.Object3D>([mortarMuzzleAnchor, mortarBlastMesh]),
    freezeMatrices: true,
    trackGeo,
  });
  mergeStaticMeshesByMaterial(mortarTurret, {
    skip: new Set<THREE.Object3D>([mortarElevPivot, mortarGunner.root, mortarLoader.root]),
    freezeMatrices: true,
    trackGeo,
  });
  mergeStaticMeshesByMaterial(mortarPit, {
    skip: new Set<THREE.Object3D>([mortarTurret]),
    freezeMatrices: true,
    trackGeo,
  });

  const carryShell = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.036, 0.044, 0.3, 5)),
    mats.steelBlade,
  );
  carryShell.position.set(0, -0.24, 0.08);
  carryShell.rotation.x = Math.PI * 0.35;
  mortarLoader.leftForearm.add(carryShell);
  optimizeCraftsmanRig(mortarLoader, new Set<THREE.Object3D>([carryShell]), trackGeo);

  // Live Target Crosshair Reticle on the Ground
  const mortarReticle = new THREE.Group();
  mortarReticle.visible = false;
  group.add(mortarReticle);

  const retOuterGeo = trackGeo(new THREE.RingGeometry(0.95, 1.12, 28));
  retOuterGeo.rotateX(-Math.PI / 2);
  const retOuterMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff8a24,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
    }),
  );
  const retOuter = new THREE.Mesh(retOuterGeo, retOuterMat);
  retOuter.position.y = 0.06;
  mortarReticle.add(retOuter);

  const retInnerGeo = trackGeo(new THREE.RingGeometry(0.25, 0.38, 16));
  retInnerGeo.rotateX(-Math.PI / 2);
  const retInner = new THREE.Mesh(retInnerGeo, retOuterMat);
  retInner.position.y = 0.065;
  mortarReticle.add(retInner);

  const retBarGeo = trackGeo(new THREE.BoxGeometry(2.5, 0.02, 0.08));
  const retBarX = new THREE.Mesh(retBarGeo, retOuterMat);
  retBarX.position.y = 0.065;
  mortarReticle.add(retBarX);
  const retBarZ = new THREE.Mesh(retBarGeo, retOuterMat);
  retBarZ.rotation.y = Math.PI / 2;
  retBarZ.position.y = 0.065;
  mortarReticle.add(retBarZ);

  // 3 Pre-allocated Flying Mortar Shells + 3 Ground Explosion FX Slots (zero GC)
  const MAX_MORTAR_SHELLS = 3;
  const shellGeo = trackGeo(new THREE.ConeGeometry(0.085, 0.36, 7));
  shellGeo.rotateX(Math.PI / 2);
  const shellMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffc857,
      emissive: 0xff6a1a,
      emissiveIntensity: 0.9,
      roughness: 0.35,
      metalness: 0.4,
    }),
  );

  interface MortarShellSlot {
    active: boolean;
    mesh: THREE.Mesh;
    startTime: number;
    flightDur: number;
    peakExtra: number;
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
  }
  const mortarShells: MortarShellSlot[] = [];
  for (let i = 0; i < MAX_MORTAR_SHELLS; i++) {
    const m = new THREE.Mesh(shellGeo, shellMat);
    m.visible = false;
    group.add(m);
    mortarShells.push({
      active: false,
      mesh: m,
      startTime: 0,
      flightDur: 1.4,
      peakExtra: 9.0,
      startPos: new THREE.Vector3(),
      endPos: new THREE.Vector3(),
    });
  }

  const fireballGeo = trackGeo(new THREE.SphereGeometry(1.0, 7, 5));
  const shockRingGeo = trackGeo(new THREE.RingGeometry(0.65, 1.0, 14));
  shockRingGeo.rotateX(-Math.PI / 2);
  const smokeGeo = trackGeo(new THREE.SphereGeometry(0.75, 6, 4));

  interface MortarBlastSlot {
    active: boolean;
    startTime: number;
    root: THREE.Group;
    fireball: THREE.Mesh;
    fireMat: THREE.MeshBasicMaterial;
    shockRing: THREE.Mesh;
    shockMat: THREE.MeshBasicMaterial;
    smokePuffs: THREE.Mesh[];
    smokeMat: THREE.MeshBasicMaterial;
  }
  const MAX_BLAST_SLOTS = 8;
  const mortarBlasts: MortarBlastSlot[] = [];
  for (let i = 0; i < MAX_BLAST_SLOTS; i++) {
    const bRoot = new THREE.Group();
    bRoot.visible = false;
    group.add(bRoot);

    const fireMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff8c2b,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        userData: { dynamicMaterial: true },
      }),
    );
    const fireball = new THREE.Mesh(fireballGeo, fireMat);
    fireball.position.y = 0.55;
    bRoot.add(fireball);

    const shockMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffcf78,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        userData: { dynamicMaterial: true },
      }),
    );
    const shockRing = new THREE.Mesh(shockRingGeo, shockMat);
    shockRing.position.y = 0.08;
    bRoot.add(shockRing);

    const smokeMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x3b3530,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        userData: { dynamicMaterial: true },
      }),
    );
    const smokePuffs: THREE.Mesh[] = [];
    for (let p = 0; p < 3; p++) {
      const puff = new THREE.Mesh(smokeGeo, smokeMat);
      puff.position.set((p - 1) * 0.55, 0.7 + p * 0.35, ((p % 2) - 0.5) * 0.45);
      bRoot.add(puff);
      smokePuffs.push(puff);
    }

    mortarBlasts.push({
      active: false,
      startTime: 0,
      root: bRoot,
      fireball,
      fireMat,
      shockRing,
      shockMat,
      smokePuffs,
      smokeMat,
    });
  }

  let mortarYaw = 0.45;
  let mortarPitch = Math.PI / 2 - (60 * Math.PI) / 180;
  let mortarRecoil = 0;
  let mortarMuzzleBlastAge = 99;
  let lastSeenFireNonce = 0;
  let queuedSalvoCount = 0;
  let nextMortarFireTime = -1;
  let nextAutoBarrageTime = 0;
  let nextShellSlot = 0;
  let nextBlastSlot = 0;

  // =========================================================================
  // 4. INSTANCED TRACER ROUNDS (6 Shooters + 4 Continuous LMG) & 5 INTRUDERS
  // =========================================================================
  const LMG_TRACER_SLOTS = 4;
  const LMG_SHOT_INTERVAL = 0.09; // ~666 RPM true continuous full-auto
  const LMG_FLIGHT_TIME = 0.25;
  const tracerGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 1.35, 5));
  tracerGeo.rotateX(Math.PI / 2);
  const tracerInst = new THREE.InstancedMesh(
    tracerGeo,
    tracerMat,
    shooters.length + LMG_TRACER_SLOTS + 1,
  );
  tracerInst.frustumCulled = false;
  tracerInst.visible = false;
  group.add(tracerInst);
  const tracerParked = new Uint8Array(shooters.length + LMG_TRACER_SLOTS + 1);
  const waveResetDone = new Uint8Array(shooters.length);

  const lmgTracerSlots = Array.from({ length: LMG_TRACER_SLOTS }, () => ({
    startTime: -10,
    startPos: new THREE.Vector3(),
    endPos: new THREE.Vector3(),
    targetKind: 'none' as EnemyTargetKind,
    targetIdx: -1,
    hitApplied: true,
    willHit: true,
  }));

  // Enemy crimson-orange tracers (4 camp guards + 18 raiders + 24 KPA + 5x4 Immortal LMG rapid streams)
  const ENEMY_LMG_SLOTS = 4;
  const ENEMY_LMG_COUNT = 5;
  const ENEMY_RAIDER_COUNT = 66; // 18 Raiders + 24 KPA + 24 Manchukuo Imperial Army
  const worldColliders = createWorldColliderPool();
  const _sentryWallHit: BulletRaycastHit = { hit: false, t: 1, x: 0, y: 0, z: 0 };
  const _wpOut: XZOut = { x: 0, z: 0 };
  const _rampOut: RampStepOut = { x: 0, y: 0.02, z: 0 };
  const _colOut: XZOut = { x: 0, z: 0 };
  const enemyTracerInst = new THREE.InstancedMesh(
    tracerGeo,
    enemyTracerMat,
    4 + ENEMY_RAIDER_COUNT + ENEMY_LMG_SLOTS * ENEMY_LMG_COUNT,
  );
  enemyTracerInst.frustumCulled = false;
  enemyTracerInst.visible = false;
  group.add(enemyTracerInst);
  const enemyTracerParked = new Uint8Array(4 + ENEMY_RAIDER_COUNT + ENEMY_LMG_SLOTS * ENEMY_LMG_COUNT);
  let prevHpBarSlot = 0;

  // Flying crimson blood splatter droplets (zero GC single InstancedMesh)
  const MAX_BLOOD_DROPS = 64;
  const bloodDropGeo = trackGeo(new THREE.SphereGeometry(0.055, 5, 4));
  const bloodDropMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xa60c0c,
      transparent: true,
      opacity: 0.92,
    }),
  );
  const bloodBurstInst = new THREE.InstancedMesh(bloodDropGeo, bloodDropMat, MAX_BLOOD_DROPS);
  bloodBurstInst.frustumCulled = false;
  bloodBurstInst.visible = false;
  group.add(bloodBurstInst);

  const bloodDrops = Array.from({ length: MAX_BLOOD_DROPS }, () => ({
    active: false,
    parked: false,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    age: 0,
    maxAge: 0.45,
  }));
  let nextBloodDropSlot = 0;

  // Ground dark crimson blood pools beneath corpses (zero GC single InstancedMesh)
  const MAX_BLOOD_POOLS = 56;
  const bloodPoolGeo = trackGeo(new THREE.CircleGeometry(0.56, 12));
  bloodPoolGeo.rotateX(-Math.PI / 2);
  const bloodPoolMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c0505,
      roughness: 0.2,
      metalness: 0.08,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
  );
  const bloodPoolInst = new THREE.InstancedMesh(bloodPoolGeo, bloodPoolMat, MAX_BLOOD_POOLS);
  bloodPoolInst.frustumCulled = false;
  bloodPoolInst.visible = false;
  group.add(bloodPoolInst);

  const bloodPools = Array.from({ length: MAX_BLOOD_POOLS }, () => ({
    active: false,
    parked: false,
    x: 0,
    z: 0,
    age: 0,
    fading: false,
    fadeT: 0,
  }));
  let nextBloodPoolSlot = 0;

  // Floating Mini Health Bars ONLY for wounded living units (zero GC, 2 draw calls total)
  const MAX_HP_BARS = 420;
  const hpBgGeo = trackGeo(new THREE.PlaneGeometry(0.6, 0.075));
  const hpBgMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x161414,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const hpBgInst = new THREE.InstancedMesh(hpBgGeo, hpBgMat, MAX_HP_BARS);
  hpBgInst.frustumCulled = false;
  hpBgInst.visible = false;
  group.add(hpBgInst);

  const hpFillGeo = trackGeo(new THREE.PlaneGeometry(0.56, 0.048));
  const hpFillMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const hpFillInst = new THREE.InstancedMesh(hpFillGeo, hpFillMat, MAX_HP_BARS);
  hpFillInst.frustumCulled = false;
  hpFillInst.visible = false;
  for (let b = 0; b < MAX_HP_BARS; b++) {
    hpFillInst.setColorAt(b, _hpEnemyColor);
  }
  if (hpFillInst.instanceColor) {
    hpFillInst.instanceColor.needsUpdate = true;
  }
  group.add(hpFillInst);

  let latestWorldColliderCount = populateWorldColliders(
    worldColliders,
    NANJING_BASE_GATE_Z,
    false,
    0.18,
    true,
  );

  // =========================================================================
  // 4B. SOUTH ENEMY WALLED SMALL CITY (對岸古城 / 南關小城)
  // Replaces the makeshift tent camp across the south moat with a fortified walled town
  // =========================================================================
  const southEnemyCity = buildSouthEnemyCity(mats, trackGeo, trackMat);
  group.add(southEnemyCity.group);

  const tentCanvasMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3a3731, roughness: 0.88, metalness: 0.02 }),
  );

  // Helper: Arm enemy unit with Kar98k rifle or assault submachine gun (with crimson muzzle flash)
  const armEnemyUnit = (
    rig: CraftsmanRig,
    weapon: 'rifle' | 'smg',
  ): { muzzleAnchor: THREE.Object3D; muzzleMesh: THREE.Mesh } => {
    const gun =
      weapon === 'smg' ? buildEnemySmg(mats, trackGeo) : buildKar98kRifle(mats, trackGeo, false);
    gun.position.set(-0.04, -0.18, 0.18);
    gun.rotation.x = Math.PI * 0.46;
    rig.rightForearm.add(gun);

    const muzzleAnchor = new THREE.Object3D();
    muzzleAnchor.position.set(0, weapon === 'smg' ? 0.038 : 0.055, weapon === 'smg' ? 0.62 : 0.82);
    gun.add(muzzleAnchor);

    const muzzleGeo = trackGeo(new THREE.ConeGeometry(weapon === 'smg' ? 0.09 : 0.1, 0.34, 6));
    muzzleGeo.rotateX(Math.PI / 2);
    const muzzleMesh = new THREE.Mesh(muzzleGeo, enemyMuzzleMat);
    muzzleMesh.position.set(0, weapon === 'smg' ? 0.038 : 0.055, weapon === 'smg' ? 0.76 : 0.96);
    muzzleMesh.visible = false;
    gun.add(muzzleMesh);
    return { muzzleAnchor, muzzleMesh };
  };

  // 4 Always-Visible South Town Sentries (南岸小城城門與城前哨兵 — 全員配步槍、真正會還擊也會被打死)
  const campGuards: CombatEnemyUnit[] = [
    { baseX: -2.6, baseZ: 37.8, patrolSpanX: 2.8, phase: 0.0 },
    { baseX: -8.2, baseZ: 38.6, patrolSpanX: 2.2, phase: 1.5 },
    { baseX: 5.2, baseZ: 38.6, patrolSpanX: 2.2, phase: 2.7 },
    { baseX: -1.5, baseZ: 42.4, patrolSpanX: 1.4, phase: 0.9 },
  ].map((cfg, idx) => {
    const rig = createCraftsman(mats, trackGeo, intruderClothMat, 'headband', false);
    const { muzzleAnchor, muzzleMesh } = armEnemyUnit(rig, 'rifle');
    const flashlightGroup = attachPatrolFlashlight(rig, 'axis', 'leftHand');
    optimizeCraftsmanRig(
      rig,
      new Set<THREE.Object3D>([muzzleAnchor, muzzleMesh, flashlightGroup]),
      trackGeo,
    );
    rig.root.position.set(cfg.baseX, 0.02, cfg.baseZ);
    rig.root.rotation.y = Math.PI;
    group.add(rig.root);
    return {
      rig,
      flashlightGroup,
      isGuard: true,
      isRifleman: true,
      isSmg: false,
      muzzleAnchor,
      muzzleMesh,
      spawnX: cfg.baseX,
      spawnZ: cfg.baseZ,
      targetX: cfg.baseX,
      targetZ: cfg.baseZ,
      patrolSpanX: cfg.patrolSpanX,
      phaseOffset: cfg.phase,
      curX: cfg.baseX,
      curY: 0.02,
      curZ: cfg.baseZ,
      curYaw: Math.PI,
      walkPhase: cfg.phase,
      wasMoving: false,
      hp: 120,
      maxHp: 120,
      state: 'alive',
      corpseTimer: 0,
      velX: 0,
      velY: 0,
      velZ: 0,
      fallT: 0,
      fallDir: idx % 2 === 0 ? -1 : 1,
      fallSpin: ((idx % 3) - 1) * 0.25,
      fallRoll: ((idx % 2) * 2 - 1) * 0.22,
      hitFlinch: 0,
      lastShotCycle: -1,
      shotDealt: false,
      shotTargetRegIdx: -1,
      meleeCooldown: 0,
      poolIdx: -1,
    };
  });

  // =========================================================================
  // 4B2. ROW OF 5 ARMORED ENEMY MACHINE GUN BUNKERS (敵軍一排五座重裝機槍陣地, Z=36.6)
  // Reinforced sandbags + bolted steel gun shields; gunners can be shot, killed & respawn!
  // =========================================================================
  const ENEMY_LMG_INTERVAL = 0.145;
  const ENEMY_LMG_FLIGHT = 0.25;
  const enemyArmorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x26292e,
      roughness: 0.42,
      metalness: 0.72,
    }),
  );
  const armyGunMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b4834,
      roughness: 0.5,
      metalness: 0.52,
    }),
  );
  const lmgShieldGeo = trackGeo(new THREE.BoxGeometry(0.74, 0.5, 0.055));
  const lmgHelmGeo = trackGeo(new THREE.SphereGeometry(0.155, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6));

  const enemyLmgGunners: CombatEnemyUnit[] = [];
  const enemyLmgNests = [
    { x: -9.6, z: 36.6, phase: 0.0 },
    { x: -5.0, z: 36.6, phase: 0.032 },
    { x: -0.4, z: 36.6, phase: 0.064 },
    { x: 4.2, z: 36.6, phase: 0.096 },
    { x: 8.8, z: 36.6, phase: 0.128 },
  ].map((cfg, idx) => {
    const nestGroup = new THREE.Group();
    nestGroup.position.set(cfg.x, 0.02, cfg.z);
    group.add(nestGroup);

    // Reinforced crescent sandbag bunker facing North (-Z)
    for (let b = 0; b < 5; b++) {
      const a = (b - 2) * 0.34;
      const bag = new THREE.Mesh(bagGeo, mats.scrollPaper);
      bag.position.set(Math.sin(a) * 1.02, 0.14, -Math.cos(a) * 0.72);
      bag.rotation.y = a;
      nestGroup.add(bag);
      if (b >= 1 && b <= 3) {
        const topBag = new THREE.Mesh(bagGeo, mats.scrollPaper);
        topBag.position.set(Math.sin(a) * 0.96, 0.35, -Math.cos(a) * 0.68);
        topBag.rotation.y = a + 0.06;
        nestGroup.add(topBag);
      }
    }
    const crate = new THREE.Mesh(ammoCrateGeo, tentCanvasMat);
    crate.position.set(0.68, 0.17, 0.25);
    crate.rotation.y = -0.25;
    nestGroup.add(crate);

    const pivot = new THREE.Group();
    pivot.position.set(0, 0.66, -0.38);
    pivot.rotation.y = Math.PI;
    nestGroup.add(pivot);

    // Bolted steel gun shield mounted right on LMG pivot
    const gunShield = new THREE.Mesh(lmgShieldGeo, enemyArmorMat);
    gunShield.position.set(0, 0.14, 0.32);
    gunShield.rotation.x = -0.14;
    pivot.add(gunShield);

    const gun = buildEnemyLightMG(mats, trackGeo);
    pivot.add(gun);

    const muzzleAnchor = new THREE.Object3D();
    muzzleAnchor.position.set(0, 0.032, 0.93);
    gun.add(muzzleAnchor);

    const mGeo = trackGeo(new THREE.ConeGeometry(0.11, 0.38, 6));
    mGeo.rotateX(Math.PI / 2);
    const muzzleMesh = new THREE.Mesh(mGeo, enemyMuzzleMat);
    muzzleMesh.position.set(0, 0.032, 1.09);
    muzzleMesh.visible = false;
    gun.add(muzzleMesh);

    mergeStaticMeshesByMaterial(pivot, {
      skip: new Set<THREE.Object3D>([muzzleAnchor, muzzleMesh]),
      freezeMatrices: true,
      trackGeo,
    });
    mergeStaticMeshesByMaterial(nestGroup, {
      skip: new Set<THREE.Object3D>([pivot]),
      freezeMatrices: true,
      trackGeo,
    });

    // Armored LMG gunner with dark steel helmet (zero shadow cost, shootable & killable!)
    const gRig = createCraftsman(mats, trackGeo, intruderClothMat, 'headband', false);
    const helm = new THREE.Mesh(lmgHelmGeo, enemyArmorMat);
    helm.position.set(0, 0.175, 0);
    gRig.head.add(helm);
    optimizeCraftsmanRig(gRig, undefined, trackGeo);
    gRig.root.position.set(cfg.x, 0.02, cfg.z + 0.52);
    gRig.root.rotation.y = Math.PI;
    group.add(gRig.root);

    const dummyFlash = new THREE.Group();
    dummyFlash.visible = false;
    const gunnerUnit: CombatEnemyUnit = {
      rig: gRig,
      flashlightGroup: dummyFlash,
      isGuard: true,
      isRifleman: false,
      isSmg: true,
      muzzleAnchor: null,
      muzzleMesh: null,
      spawnX: cfg.x,
      spawnZ: cfg.z + 0.52,
      targetX: cfg.x,
      targetZ: cfg.z + 0.52,
      patrolSpanX: 0,
      phaseOffset: cfg.phase,
      curX: cfg.x,
      curY: 0.02,
      curZ: cfg.z + 0.52,
      curYaw: Math.PI,
      walkPhase: 0,
      wasMoving: false,
      hp: 150,
      maxHp: 150,
      state: 'alive',
      corpseTimer: 0,
      velX: 0,
      velY: 0,
      velZ: 0,
      fallT: 0,
      fallDir: idx % 2 === 0 ? -1 : 1,
      fallSpin: ((idx % 3) - 1) * 0.25,
      fallRoll: ((idx % 2) * 2 - 1) * 0.22,
      hitFlinch: 0,
      lastShotCycle: -1,
      shotDealt: false,
      shotTargetRegIdx: -1,
      meleeCooldown: 0,
      poolIdx: -1,
    };
    enemyLmgGunners.push(gunnerUnit);

    const slots = Array.from({ length: ENEMY_LMG_SLOTS }, () => ({
      startPos: new THREE.Vector3(),
      endPos: new THREE.Vector3(),
      startTime: -10,
      targetRegIdx: -1,
      hitApplied: true,
    }));

    return {
      x: cfg.x,
      z: cfg.z,
      phase: cfg.phase,
      pivot,
      gun,
      muzzleAnchor,
      muzzleMesh,
      gunnerRig: gRig,
      gunnerUnit,
      slots,
      yaw: Math.PI,
      pitch: 0,
      lastShot: -1,
    };
  });

  // =========================================================================
  // 4B3. 2 ENEMY FIELD ARTILLERY HOWITZERS (敵軍兩門野戰砲, 西 -6.8 / 東 +5.4, Z=38.0 小城北垣前砲位)
  // Fires heavy high-arc artillery shells directly into the 4 Siheyuan halls!
  // =========================================================================
  const artShellGeo = trackGeo(new THREE.ConeGeometry(0.11, 0.46, 8));
  artShellGeo.rotateX(Math.PI / 2);
  const enemyArtShellMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xff9233,
      emissive: 0xff3c14,
      emissiveIntensity: 1.15,
      roughness: 0.3,
      metalness: 0.4,
    }),
  );
  const friendlyArtShellMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffe074,
      emissive: 0xff9c24,
      emissiveIntensity: 1.1,
      roughness: 0.3,
      metalness: 0.45,
    }),
  );
  // Shared artillery loading props: gleaming brass shell casing + dark steel ogive warhead + spent casing + reload bar
  const artBrassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd4a644,
      roughness: 0.28,
      metalness: 0.85,
    }),
  );
  const artWarheadMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3f4a38,
      roughness: 0.42,
      metalness: 0.65,
    }),
  );
  const artCasingGeo = trackGeo(new THREE.CylinderGeometry(0.056, 0.06, 0.34, 8));
  artCasingGeo.rotateX(Math.PI / 2);
  const artWarheadGeo = trackGeo(new THREE.ConeGeometry(0.055, 0.19, 8));
  artWarheadGeo.rotateX(Math.PI / 2);
  const artReloadBgGeo = trackGeo(new THREE.PlaneGeometry(0.92, 0.085));
  const artReloadFillGeo = trackGeo(new THREE.PlaneGeometry(0.86, 0.05));
  const artReloadBgMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x161412,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const artReloadFriendlyMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf4c542,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const artReloadEnemyMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff6b3d,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );

  const createFreshArtShell = (): THREE.Group => {
    const sg = new THREE.Group();
    const casing = new THREE.Mesh(artCasingGeo, artBrassMat);
    casing.position.z = -0.05;
    sg.add(casing);
    const tip = new THREE.Mesh(artWarheadGeo, artWarheadMat);
    tip.position.z = 0.21;
    sg.add(tip);
    sg.visible = false;
    return sg;
  };

  const createArtReloadBar = (isFriendly: boolean) => {
    const root = new THREE.Group();
    root.position.set(0, 1.88, 0);
    const bg = new THREE.Mesh(artReloadBgGeo, artReloadBgMat);
    root.add(bg);
    const fill = new THREE.Mesh(
      artReloadFillGeo,
      isFriendly ? artReloadFriendlyMat : artReloadEnemyMat,
    );
    fill.position.z = 0.008;
    root.add(fill);
    root.visible = false;
    return { root, fill };
  };

  const createSpentArtCasing = () => {
    const mesh = new THREE.Mesh(artCasingGeo, artBrassMat);
    mesh.visible = false;
    group.add(mesh);
    return {
      mesh,
      active: false,
      age: 0,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      rotSpeedX: 0,
      rotSpeedY: 0,
    };
  };

  const _artEjectOrigin = new THREE.Vector3();
  const spawnSpentArtCasing = (
    c: ReturnType<typeof createSpentArtCasing>,
    gunX: number,
    gunY: number,
    gunZ: number,
    gunYaw: number,
    seed: number,
  ) => {
    const backX = -Math.sin(gunYaw);
    const backZ = -Math.cos(gunYaw);
    const rightX = Math.cos(gunYaw);
    const rightZ = -Math.sin(gunYaw);
    _artEjectOrigin.set(gunX + backX * 0.62, gunY + 0.84, gunZ + backZ * 0.62);
    c.pos.copy(_artEjectOrigin);
    c.vel.set(
      backX * (2.6 + Math.abs(Math.sin(seed * 3.1)) * 0.8) + rightX * (Math.sin(seed * 5.7) * 0.55),
      2.55 + Math.abs(Math.cos(seed * 2.3)) * 0.5,
      backZ * (2.6 + Math.abs(Math.sin(seed * 3.1)) * 0.8) + rightZ * (Math.sin(seed * 5.7) * 0.55),
    );
    c.rotSpeedX = 11.5;
    c.rotSpeedY = (seed % 2 === 0 ? 1 : -1) * 5.4;
    c.age = 0;
    c.active = true;
    c.mesh.position.copy(c.pos);
    c.mesh.rotation.set(0, gunYaw, 0);
    c.mesh.visible = true;
  };

  const stepSpentArtCasing = (c: ReturnType<typeof createSpentArtCasing>, dt: number) => {
    if (!c.active) return;
    c.age += dt;
    if (c.age >= 2.2) {
      c.active = false;
      c.mesh.visible = false;
      return;
    }
    if (c.pos.y > 0.08 || c.vel.y > 0) {
      c.vel.y -= 13.8 * dt;
      c.pos.x += c.vel.x * dt;
      c.pos.y += c.vel.y * dt;
      c.pos.z += c.vel.z * dt;
      c.mesh.rotation.x += c.rotSpeedX * dt;
      c.mesh.rotation.y += c.rotSpeedY * dt;
      if (c.pos.y <= 0.08) {
        c.pos.y = 0.08;
        c.vel.y = Math.abs(c.vel.y) > 1.1 ? -c.vel.y * 0.34 : 0;
        c.vel.x *= 0.45;
        c.vel.z *= 0.45;
        c.rotSpeedX *= 0.35;
        c.rotSpeedY *= 0.35;
      }
    } else {
      c.vel.x *= Math.exp(-7 * dt);
      c.vel.z *= Math.exp(-7 * dt);
      c.pos.x += c.vel.x * dt;
      c.pos.z += c.vel.z * dt;
    }
    c.mesh.position.copy(c.pos);
  };

  const enemyArtCrew: CombatEnemyUnit[] = [];
  const enemyFieldGuns = [
    { x: -6.8, z: 38.0, nextFireDelay: 1.2 },
    { x: 5.4, z: 38.0, nextFireDelay: 3.3 },
  ].map((cfg, idx) => {
    const builtGun = buildEnemyFieldGun(mats, enemyArmorMat, enemyMuzzleMat, trackGeo);
    builtGun.root.position.set(cfg.x, 0.02, cfg.z);
    builtGun.root.rotation.y = Math.PI;
    group.add(builtGun.root);

    // Side sandbags & shell crate
    for (const side of [-1, 1]) {
      const fBag = new THREE.Mesh(bagGeo, mats.scrollPaper);
      fBag.position.set(side * 1.15, 0.14, 0.65);
      fBag.rotation.y = side * 0.25;
      builtGun.root.add(fBag);
    }
    const shellCrate = new THREE.Mesh(ammoCrateGeo, tentCanvasMat);
    shellCrate.position.set(1.22, 0.17, -0.55);
    builtGun.root.add(shellCrate);

    // 2 Shootable/Killable Enemy Artillery Crewmen in world space (so ragdolls never spin with the gun!)
    const makeArtCrewUnit = (
      rig: CraftsmanRig,
      localX: number,
      localZ: number,
      yawOff: number,
      unitIdx: number,
    ): CombatEnemyUnit => {
      const wx = cfg.x - localX;
      const wz = cfg.z - localZ;
      rig.root.position.set(wx, 0.02, wz);
      rig.root.rotation.y = Math.PI + yawOff;
      group.add(rig.root);
      const dummyFlash = new THREE.Group();
      dummyFlash.visible = false;
      const unit: CombatEnemyUnit = {
        rig,
        flashlightGroup: dummyFlash,
        isGuard: true,
        isRifleman: false,
        isSmg: false,
        muzzleAnchor: null,
        muzzleMesh: null,
        spawnX: wx,
        spawnZ: wz,
        targetX: wx,
        targetZ: wz,
        patrolSpanX: 0,
        phaseOffset: unitIdx * 0.7,
        curX: wx,
        curY: 0.02,
        curZ: wz,
        curYaw: Math.PI + yawOff,
        walkPhase: 0,
        wasMoving: false,
        hp: 120,
        maxHp: 120,
        state: 'alive',
        corpseTimer: 0,
        velX: 0,
        velY: 0,
        velZ: 0,
        fallT: 0,
        fallDir: unitIdx % 2 === 0 ? -1 : 1,
        fallSpin: ((unitIdx % 3) - 1) * 0.25,
        fallRoll: ((unitIdx % 2) * 2 - 1) * 0.22,
        hitFlinch: 0,
        lastShotCycle: -1,
        shotDealt: false,
        shotTargetRegIdx: -1,
        meleeCooldown: 0,
        poolIdx: -1,
      };
      enemyArtCrew.push(unit);
      return unit;
    };

    const gunner = createCraftsman(mats, trackGeo, intruderClothMat, 'headband', false);
    const gh = new THREE.Mesh(lmgHelmGeo, enemyArmorMat);
    gh.position.set(0, 0.175, 0);
    gunner.head.add(gh);
    optimizeCraftsmanRig(gunner, undefined, trackGeo);
    const gunnerUnit = makeArtCrewUnit(gunner, -0.72, -0.78, 0.28, idx * 2);

    const loader = createCraftsman(mats, trackGeo, intruderClothMat, 'headband', false);
    const lh = new THREE.Mesh(lmgHelmGeo, enemyArmorMat);
    lh.position.set(0, 0.175, 0);
    loader.head.add(lh);
    optimizeCraftsmanRig(loader, undefined, trackGeo);
    const loaderUnit = makeArtCrewUnit(loader, 0.72, -0.78, -0.32, idx * 2 + 1);

    mergeStaticMeshesByMaterial(builtGun.root, {
      skip: new Set<THREE.Object3D>([builtGun.elevPivot]),
      trackGeo,
    });
    mergeStaticMeshesByMaterial(builtGun.barrelGroup, {
      skip: new Set<THREE.Object3D>([builtGun.muzzleFlash]),
      trackGeo,
    });

    const shells = [0, 1].map(() => {
      const shellMesh = new THREE.Mesh(artShellGeo, enemyArtShellMat);
      shellMesh.visible = false;
      group.add(shellMesh);
      return {
        active: false,
        mesh: shellMesh,
        startTime: 0,
        flightDur: 1.7,
        peakExtra: 11.2,
        startPos: new THREE.Vector3(),
        endPos: new THREE.Vector3(),
        targetBldgIdx: 0,
      };
    });

    const loaderShell = createFreshArtShell();
    loaderShell.position.set(0, 0.28, 0.4);
    loader.torso.add(loaderShell);
    const gunnerShell = createFreshArtShell();
    gunnerShell.position.set(0, 0.28, 0.4);
    gunner.torso.add(gunnerShell);
    const reloadBar = createArtReloadBar(false);
    group.add(reloadBar.root);
    const spentCasing = createSpentArtCasing();

    return {
      x: cfg.x,
      z: cfg.z,
      root: builtGun.root,
      elevPivot: builtGun.elevPivot,
      barrelGroup: builtGun.barrelGroup,
      muzzleAnchor: builtGun.muzzleAnchor,
      muzzleFlash: builtGun.muzzleFlash,
      gunner,
      loader,
      gunnerUnit,
      loaderUnit,
      loaderShell,
      gunnerShell,
      reloadBar,
      spentCasing,
      loaded: true,
      reloadTimer: 0,
      reloadDur: 2.6,
      yaw: Math.PI,
      pitch: -0.44,
      recoil: 0,
      flashAge: 99,
      nextFireTime: cfg.nextFireDelay,
      targetBldgIdx: idx % Math.max(1, destructibleBuildings.length),
      salvoCount: 0,
      shells,
    };
  });

  // =========================================================================
  // 4B4. 6 FRIENDLY REGULAR ARMY FIELD ARTILLERY HOWITZERS IN FRONT OF HUTONG MARKET
  // (我軍國軍六門野戰砲陣地，西翼三門＋東翼三門部署於胡同市集正前方 Z = 22.8，印有青天白日徽)
  // =========================================================================
  const gunShieldEmblemGeo = trackGeo(new THREE.CircleGeometry(0.24, 18));
  const friendlyFieldGuns = [
    {
      x: -13.6,
      z: 22.8,
      flankX: -16.2,
      nanjingX: -14.6,
      nanjingZ: -19.8,
      nanjingPlazaX: -6.6,
      nanjingPlazaZ: -25.4,
      nextFireDelay: 1.2,
    },
    {
      x: -8.8,
      z: 22.8,
      flankX: -15.6,
      nanjingX: -11.4,
      nanjingZ: -19.8,
      nanjingPlazaX: -4.2,
      nanjingPlazaZ: -25.4,
      nextFireDelay: 1.8,
    },
    {
      x: -4.0,
      z: 22.8,
      flankX: -15.0,
      nanjingX: -8.2,
      nanjingZ: -19.8,
      nanjingPlazaX: -1.8,
      nanjingPlazaZ: -25.4,
      nextFireDelay: 2.4,
    },
    {
      x: 2.4,
      z: 22.8,
      flankX: 14.4,
      nanjingX: 7.6,
      nanjingZ: -19.8,
      nanjingPlazaX: 1.8,
      nanjingPlazaZ: -25.4,
      nextFireDelay: 3.0,
    },
    {
      x: 7.2,
      z: 22.8,
      flankX: 15.0,
      nanjingX: 10.8,
      nanjingZ: -19.8,
      nanjingPlazaX: 4.2,
      nanjingPlazaZ: -25.4,
      nextFireDelay: 3.6,
    },
    {
      x: 12.0,
      z: 22.8,
      flankX: 15.6,
      nanjingX: 14.0,
      nanjingZ: -19.8,
      nanjingPlazaX: 6.6,
      nanjingPlazaZ: -25.4,
      nextFireDelay: 4.2,
    },
  ].map((cfg) => {
    const builtGun = buildEnemyFieldGun(mats, armyGunMat, muzzleMat, trackGeo);
    builtGun.root.position.set(cfg.x, 0.02, cfg.z);
    builtGun.root.rotation.y = 0; // Facing South (+Z) toward enemy camp
    group.add(builtGun.root);

    // Kuomintang Blue Sky with a White Sun Emblem right on the front armored gun shield
    const shieldBadge = new THREE.Mesh(gunShieldEmblemGeo, mats.kmtEmblem);
    shieldBadge.position.set(0, 0.92, 0.295);
    shieldBadge.rotation.x = -0.22;
    builtGun.root.add(shieldBadge);

    // Protective front sandbag parapet & ammo crate (auto-stowed while marching between Market & Nanjing City)
    const emplacementGroup = new THREE.Group();
    builtGun.root.add(emplacementGroup);
    for (let b = 0; b < 5; b++) {
      const a = (b - 2) * 0.34;
      const fBag = new THREE.Mesh(bagGeo, mats.scrollPaper);
      fBag.position.set(Math.sin(a) * 1.48, 0.14, Math.cos(a) * 1.15);
      fBag.rotation.y = -a;
      emplacementGroup.add(fBag);
      if (b >= 1 && b <= 3) {
        const topBag = new THREE.Mesh(bagGeo, mats.scrollPaper);
        topBag.position.set(Math.sin(a) * 1.42, 0.35, Math.cos(a) * 1.12);
        topBag.rotation.y = -a + 0.05;
        emplacementGroup.add(topBag);
      }
    }
    const bagBadge = new THREE.Mesh(garrisonEmblemGeo, mats.kmtEmblem);
    bagBadge.position.set(0, 0.28, 1.38);
    emplacementGroup.add(bagBadge);

    const crate = new THREE.Mesh(ammoCrateGeo, armyUniformMat);
    crate.position.set(-1.18, 0.17, -0.58);
    emplacementGroup.add(crate);

    // 2 Regular Army Artillery Crewmen bearing KMT emblems & helmets
    const gunner = createCraftsman(mats, trackGeo, armyUniformMat, 'cap', false);
    const gh = new THREE.Mesh(lmgHelmGeo, guardHelmetMat);
    gh.position.set(0, 0.175, 0);
    gunner.head.add(gh);
    attachKmtEmblems(gunner, false);
    gunner.root.position.set(-0.74, 0, -0.82);
    gunner.root.rotation.y = 0.28;
    optimizeCraftsmanRig(gunner, undefined, trackGeo);
    builtGun.root.add(gunner.root);

    const loader = createCraftsman(mats, trackGeo, armyUniformMat, 'cap', false);
    const lh = new THREE.Mesh(lmgHelmGeo, guardHelmetMat);
    lh.position.set(0, 0.175, 0);
    loader.head.add(lh);
    attachKmtEmblems(loader, false);
    loader.root.position.set(0.74, 0, -0.82);
    loader.root.rotation.y = -0.32;
    optimizeCraftsmanRig(loader, undefined, trackGeo);
    builtGun.root.add(loader.root);

    mergeStaticMeshesByMaterial(builtGun.root, {
      skip: new Set<THREE.Object3D>([builtGun.elevPivot, emplacementGroup, gunner.root, loader.root]),
      trackGeo,
    });
    mergeStaticMeshesByMaterial(emplacementGroup, { trackGeo });
    mergeStaticMeshesByMaterial(builtGun.barrelGroup, {
      skip: new Set<THREE.Object3D>([builtGun.muzzleFlash]),
      trackGeo,
    });

    const shellMesh = new THREE.Mesh(artShellGeo, friendlyArtShellMat);
    shellMesh.visible = false;
    group.add(shellMesh);

    const loaderShell = createFreshArtShell();
    loaderShell.position.set(0, 0.28, 0.4);
    loader.torso.add(loaderShell);
    const reloadBar = createArtReloadBar(true);
    group.add(reloadBar.root);
    const spentCasing = createSpentArtCasing();

    return {
      homeX: cfg.x,
      homeZ: cfg.z,
      flankX: cfg.flankX,
      nanjingX: cfg.nanjingX,
      nanjingZ: cfg.nanjingZ,
      nanjingPlazaX: cfg.nanjingPlazaX,
      nanjingPlazaZ: cfg.nanjingPlazaZ,
      x: cfg.x,
      y: 0.02,
      z: cfg.z,
      root: builtGun.root,
      emplacementGroup,
      elevPivot: builtGun.elevPivot,
      barrelGroup: builtGun.barrelGroup,
      muzzleAnchor: builtGun.muzzleAnchor,
      muzzleFlash: builtGun.muzzleFlash,
      gunner,
      loader,
      loaderShell,
      reloadBar,
      spentCasing,
      loaded: true,
      reloadTimer: 0,
      reloadDur: 2.8,
      queuedFire: false,
      yaw: 0,
      pitch: -0.34,
      recoil: 0,
      flashAge: 99,
      nextFireTime: cfg.nextFireDelay,
      shell: {
        active: false,
        mesh: shellMesh,
        startTime: 0,
        flightDur: 1.35,
        peakExtra: 7.8,
        startPos: new THREE.Vector3(),
        endPos: new THREE.Vector3(),
      },
    };
  });

  // =========================================================================
  // 4C. 18 RAIDERS + 24 NORTH KOREAN KPA + 24 MANCHUKUO IMPERIAL ARMY (總計66名)
  // =========================================================================
  const tentSpawns = [
    { x: -2.8, z: 42.8 }, // Town Square West Side
    { x: -1.5, z: 44.4 }, // Central Town Boulevard
    { x: 0.2, z: 42.8 },  // Town Square East Side
  ];
  const kpaCollarGeo = trackGeo(new THREE.BoxGeometry(0.056, 0.028, 0.022));
  const kpaStarGeo = trackGeo(new THREE.OctahedronGeometry(0.032, 0));
  const manchuEpauletGeo = trackGeo(new THREE.BoxGeometry(0.095, 0.028, 0.068));
  const manchuArmbandGeo = trackGeo(new THREE.CylinderGeometry(0.072, 0.072, 0.095, 8));
  const manchuArmStripeGeo = trackGeo(new THREE.CylinderGeometry(0.075, 0.075, 0.026, 8));
  const manchuBadgeGeo = trackGeo(new THREE.PlaneGeometry(0.11, 0.11));
  const manchuSashGeo = trackGeo(new THREE.BoxGeometry(0.075, 0.62, 0.3));
  const manchuRimGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.022, 0.11));

  const intruderConfigs = Array.from({ length: ENEMY_RAIDER_COUNT }, (_, idx) => {
    const isManchukuo = idx >= 42;
    const isKpa = idx >= 18 && idx < 42;
    if (isManchukuo) {
      const mIdx = idx - 42; // 0..23 (2 crisp golden-ochre ranks across open enemy front line!)
      const rank = Math.floor(mIdx / 12); // 0 = front rank, 1 = rear rank
      const col = mIdx % 12; // 0..11
      const spawnX = -16.5 + col * 3.0 + (rank === 1 ? 0.9 : 0);
      const spawnZ = 29.1 + rank * 1.7;
      return {
        isKpa: false,
        isManchukuo: true,
        spawnX,
        spawnZ,
        targetX: -14.0 + (col / 11) * 28.0,
        targetZ: 20.6 + rank * 1.0,
        phaseOffset: (mIdx * 0.41) % 3.1,
        flankSide: mIdx % 2 === 0 ? -1 : 1,
      };
    }
    if (isKpa) {
      const kIdx = idx - 18; // 0..23 (2 ranks of 12 KPA soldiers spread wide across opposite front)
      const rank = Math.floor(kIdx / 12); // 0..1
      const col = kIdx % 12; // 0..11
      const spawnX = -15.2 + col * 2.55 + (rank === 1 ? 0.55 : 0);
      const spawnZ = 33.4 + rank * 2.15;
      return {
        isKpa: true,
        isManchukuo: false,
        spawnX,
        spawnZ,
        targetX: -12.5 + (col / 11) * 23.0,
        targetZ: 21.0 + rank * 1.1,
        phaseOffset: (kIdx * 0.37) % 2.9,
        flankSide: kIdx % 2 === 0 ? -1 : 1,
      };
    }
    const tent = tentSpawns[idx % 3];
    const lane = Math.floor(idx / 3);
    const spreadX = ((lane % 3) - 1) * 1.15;
    const spreadZ = Math.floor(lane / 3) * 0.95;
    return {
      isKpa: false,
      isManchukuo: false,
      spawnX: tent.x + spreadX,
      spawnZ: tent.z + spreadZ,
      targetX: -10.5 + (idx / 17) * 21.0,
      targetZ: 21.4 + (idx % 3) * 0.65,
      phaseOffset: (idx * 0.43) % 2.9,
      flankSide: idx % 2 === 0 ? -1 : 1,
    };
  });

  const intruders: CombatEnemyUnit[] = intruderConfigs.map((cfg, idx) => {
    const isKpa = cfg.isKpa;
    const isManchukuo = cfg.isManchukuo;
    const isRifleman = idx % 2 === 0;
    const isSmg = !isRifleman;
    const rig = createCraftsman(
      mats,
      trackGeo,
      isManchukuo ? manchukuoUniformMat : isKpa ? kpaUniformMat : intruderClothMat,
      isManchukuo || isKpa ? 'cap' : 'headband',
      false,
    );
    let flagMesh: THREE.Mesh | null = null;
    let flagCloth: HoistedFlagCloth | null = null;
    if (isManchukuo) {
      const mIdx = idx - 42;
      // Distinct Manchukuo golden-ochre helmet + visor brim + bold Five-Color Star front badge
      const helm = new THREE.Mesh(shooterHelmGeo, manchukuoHelmetMat);
      helm.position.set(0, 0.178, 0);
      rig.head.add(helm);
      const visor = new THREE.Mesh(manchuRimGeo, manchukuoHelmetMat);
      visor.position.set(0, 0.105, 0.145);
      visor.rotation.x = 0.25;
      rig.head.add(visor);
      const badge = new THREE.Mesh(manchuBadgeGeo, manchukuoBadgeMat);
      badge.position.set(0, 0.205, 0.168);
      rig.head.add(badge);

      // Crimson-maroon collar tabs & shoulder epaulets (instant Manchukuo uniform silhouette!)
      for (const side of [-1, 1]) {
        const tab = new THREE.Mesh(kpaCollarGeo, manchukuoCrimsonMat);
        tab.position.set(side * 0.068, 0.44, 0.124);
        rig.torso.add(tab);
        const epaulet = new THREE.Mesh(manchuEpauletGeo, manchukuoCrimsonMat);
        epaulet.position.set(side * 0.165, 0.46, 0);
        rig.torso.add(epaulet);
      }
      // Golden-yellow left upper-arm brassard/armband with crimson stripe
      const band = new THREE.Mesh(manchuArmbandGeo, manchukuoGoldMat);
      band.position.set(0, -0.06, 0);
      rig.leftArm.add(band);
      const bandStripe = new THREE.Mesh(manchuArmStripeGeo, manchukuoCrimsonMat);
      bandStripe.position.set(0, -0.06, 0);
      rig.leftArm.add(bandStripe);

      // Cross-leather strap + officer crimson sash on 3 platoon leaders
      const strap = new THREE.Mesh(shooterStrapGeo, mats.darkTimber);
      strap.position.set(0, 0.27, 0);
      strap.rotation.z = 0.42;
      rig.torso.add(strap);
      if (mIdx === 5 || mIdx === 17 || mIdx === 18) {
        const sash = new THREE.Mesh(manchuSashGeo, manchukuoCrimsonMat);
        sash.position.set(0, 0.26, 0);
        sash.rotation.z = -0.46;
        rig.torso.add(sash);
      }

      // 3 Giant Fluttering Five-Color Manchukuo Flags (五色旗) across West, Center & East!
      if (mIdx === 12 || mIdx === 17 || mIdx === 23) {
        const pole = new THREE.Mesh(unitFlagPoleGeo, mats.darkTimber);
        pole.position.set(0.02, 0.82, 0.08);
        rig.leftForearm.add(pole);
        flagCloth = createHoistedFlagGeometry(1.28, 0.82, 10, 6);
        trackGeo(flagCloth.geometry);
        flagMesh = new THREE.Mesh(flagCloth.geometry, manchukuoFlagMat);
        flagMesh.position.set(0.03, 1.72, 0.08);
        rig.leftForearm.add(flagMesh);
      }
    } else if (isKpa) {
      // KPA Olive SSh-40 Steel Helmet + Crimson 5-Pointed Star + Red Collar Tabs + Cross-Strap
      const helm = new THREE.Mesh(shooterHelmGeo, kpaHelmetMat);
      helm.position.set(0, 0.175, 0);
      rig.head.add(helm);
      const redStar = new THREE.Mesh(kpaStarGeo, kpaRedMat);
      redStar.position.set(0, 0.21, 0.155);
      redStar.scale.set(1.0, 1.0, 0.35);
      rig.head.add(redStar);
      for (const side of [-1, 1]) {
        const tab = new THREE.Mesh(kpaCollarGeo, kpaRedMat);
        tab.position.set(side * 0.068, 0.44, 0.122);
        rig.torso.add(tab);
      }
      const strap = new THREE.Mesh(shooterStrapGeo, mats.darkTimber);
      strap.position.set(0, 0.27, 0);
      strap.rotation.z = 0.42;
      rig.torso.add(strap);

      // 2 KPA Battle Standard-Bearers carrying fluttering DPRK flags!
      if (idx === 18 || idx === 30) {
        const pole = new THREE.Mesh(unitFlagPoleGeo, mats.darkTimber);
        pole.position.set(0.02, 0.72, 0.08);
        rig.leftForearm.add(pole);
        flagCloth = createHoistedFlagGeometry(1.12, 0.72, 10, 6);
        trackGeo(flagCloth.geometry);
        flagMesh = new THREE.Mesh(flagCloth.geometry, kpaFlagMat);
        flagMesh.position.set(0.03, 1.58, 0.08);
        rig.leftForearm.add(flagMesh);
      }
    }
    const { muzzleAnchor, muzzleMesh } = armEnemyUnit(rig, isSmg ? 'smg' : 'rifle');
    const flashlightGroup = attachPatrolFlashlight(rig, 'axis', flagMesh ? 'chest' : 'leftHand');
    const skipSet = new Set<THREE.Object3D>([muzzleAnchor, muzzleMesh, flashlightGroup]);
    if (flagMesh) skipSet.add(flagMesh);
    optimizeCraftsmanRig(rig, skipSet, trackGeo);
    rig.root.position.set(cfg.spawnX, 0.02, cfg.spawnZ);
    rig.root.visible = isKpa || isManchukuo; // 24 KPA + 24 Manchukuo troops immediately visible on opposite front!
    group.add(rig.root);
    return {
      rig,
      flashlightGroup,
      isGuard: false,
      isKpa,
      isManchukuo,
      flagMesh,
      flagCloth,
      isRifleman,
      isSmg,
      muzzleAnchor,
      muzzleMesh,
      spawnX: cfg.spawnX,
      spawnZ: cfg.spawnZ,
      targetX: cfg.targetX,
      targetZ: cfg.targetZ,
      patrolSpanX: cfg.flankSide,
      phaseOffset: cfg.phaseOffset,
      curX: cfg.spawnX,
      curY: 0.02,
      curZ: cfg.spawnZ,
      curYaw: Math.PI,
      walkPhase: cfg.phaseOffset,
      wasMoving: false,
      hp: isManchukuo ? 120 : isKpa ? 125 : 120,
      maxHp: isManchukuo ? 120 : isKpa ? 125 : 120,
      state: 'alive',
      corpseTimer: 0,
      velX: 0,
      velY: 0,
      velZ: 0,
      fallT: 0,
      fallDir: idx % 2 === 0 ? -1 : 1,
      fallSpin: ((idx % 3) - 1) * 0.28,
      fallRoll: ((idx % 2) * 2 - 1) * 0.24,
      hitFlinch: 0,
      lastShotCycle: -1,
      shotDealt: false,
      shotTargetRegIdx: -1,
      meleeCooldown: 0,
      poolIdx: -1,
    };
  });

  // Zero-GC 2D spatial hash grid for solid soldier/enemy separation physics
  const SEP_GRID_DIM = 160;
  const SEP_GRID_HALF = 80;
  const regGridHead = new Int32Array(SEP_GRID_DIM * SEP_GRID_DIM).fill(-1);
  const regGridNext = new Int32Array(regularTroops.length).fill(-1);
  const regTouchedCells = new Int32Array(regularTroops.length);
  const regRestSkip = new Uint8Array(regularTroops.length);
  const intrGridHead = new Int32Array(SEP_GRID_DIM * SEP_GRID_DIM).fill(-1);
  const intrGridNext = new Int32Array(intruders.length).fill(-1);
  const intrTouchedCells = new Int32Array(intruders.length);
  const intrPushedFlags = new Uint8Array(intruders.length);
  const intrPeaceResetDone = new Uint8Array(intruders.length);
  const cgTargetIdx = new Int16Array(campGuards.length).fill(-1);
  const cgRetargetTimer = new Float32Array(campGuards.length);
  const intrTargetIdx = new Int16Array(intruders.length).fill(-1);
  const intrRetargetTimer = new Float32Array(intruders.length);
  const regCollideInit = new Uint8Array(regularTroops.length);

  // =========================================================================
  // 4D. SIHEYUAN BUILDING COLLAPSE, BURNING FIRE, RISING SMOKE, RUBBLE & 6 REPAIR CRAFTSMEN
  // =========================================================================
  const buildingStates = destructibleBuildings.map((target, idx) => ({
    target,
    damage: 0,        // 0 = intact, 1 = heavily collapsed
    prevDamage: -1,   // track deform changes so static halls don't rebuild world matrices
    fireIntensity: 0, // 0 = no fire, 1 = blazing inferno
    tiltSignX: idx % 2 === 0 ? 1 : -1,
    tiltSignZ: idx < 2 ? 1 : -1,
  }));
  let prevBldgFlame = 0;
  let prevBldgSmoke = 0;
  let prevBldgRubble = 0;

  const FLAMES_PER_BLDG = 10;
  const SMOKES_PER_BLDG = 8;
  const RUBBLE_PER_BLDG = 10;
  const maxBldgCount = Math.max(1, buildingStates.length);

  const bldgFlameGeo = trackGeo(new THREE.ConeGeometry(0.55, 2.35, 6));
  bldgFlameGeo.translate(0, 1.0, 0);
  const bldgFlameMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff7b1c,
      transparent: true,
      opacity: 0.86,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const bldgFlameInst = new THREE.InstancedMesh(
    bldgFlameGeo,
    bldgFlameMat,
    maxBldgCount * FLAMES_PER_BLDG,
  );
  bldgFlameInst.frustumCulled = false;
  bldgFlameInst.visible = false;
  group.add(bldgFlameInst);

  const bldgSmokeGeo = trackGeo(new THREE.SphereGeometry(0.92, 7, 6));
  const bldgSmokeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x2a2421,
      transparent: true,
      opacity: 0.54,
      depthWrite: false,
    }),
  );
  const bldgSmokeInst = new THREE.InstancedMesh(
    bldgSmokeGeo,
    bldgSmokeMat,
    maxBldgCount * SMOKES_PER_BLDG,
  );
  bldgSmokeInst.frustumCulled = false;
  bldgSmokeInst.visible = false;
  group.add(bldgSmokeInst);

  const bldgRubbleGeo = trackGeo(new THREE.DodecahedronGeometry(0.42, 0));
  const bldgRubbleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b332d,
      roughness: 0.92,
      metalness: 0.05,
    }),
  );
  const bldgRubbleInst = new THREE.InstancedMesh(
    bldgRubbleGeo,
    bldgRubbleMat,
    maxBldgCount * RUBBLE_PER_BLDG,
  );
  bldgRubbleInst.frustumCulled = false;
  bldgRubbleInst.visible = false;
  group.add(bldgRubbleInst);

  let bldgFireIntensity = 0;
  let bldgFireX = 0;
  let bldgFireY = 4;
  let bldgFireZ = 0;

  // 6 Repair Craftsmen (搶修工匠) who rush to extinguish fire & slowly rebuild collapsed halls
  const repairClothMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3f5e78, roughness: 0.84, metalness: 0.04 }),
  );
  const malletHandleGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 6));
  const malletHeadGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.09, 0.09));
  const repairCrew = Array.from({ length: 6 }, (_, idx) => {
    const standbyX = -3.4 + (idx % 3) * 3.4;
    const standbyZ = idx < 3 ? 2.8 : 5.2;
    const rig = createCraftsman(mats, trackGeo, repairClothMat, 'headband', false);

    // Wooden carpenter mallet in right hand
    const mallet = new THREE.Group();
    const mh = new THREE.Mesh(malletHandleGeo, mats.rawPineTimber);
    mh.position.y = -0.18;
    mallet.add(mh);
    const mHead = new THREE.Mesh(malletHeadGeo, mats.darkTimber);
    mHead.position.y = -0.38;
    mallet.add(mHead);
    mallet.position.set(0, -0.22, 0.08);
    mallet.rotation.x = Math.PI * 0.42;
    rig.rightForearm.add(mallet);

    optimizeCraftsmanRig(rig, undefined, trackGeo);
    rig.root.position.set(standbyX, 0.02, standbyZ);
    rig.root.visible = false;
    group.add(rig.root);

    return {
      rig,
      standbyX,
      standbyZ,
      curX: standbyX,
      curZ: standbyZ,
      curYaw: 0,
      phase: idx * 1.05,
    };
  });

  let lastEnemySpawnNonce = 0;
  let lastRepairDispatchNonce = 0;
  let lastFriendlyArtilleryNonce = 0;
  let lastFriendlySpawnNonce = 0;
  let lastDetonateNonce = 0;
  let repairBoostTimer = 0;
  let friendlyWaveBoostTimer = 0;
  let friendlyContinuousSpawnTimer = 0;

  // Royal Blue & Gold Ground Target Reticle for Player-Controlled Friendly Field Artillery
  const friendlyArtReticle = new THREE.Group();
  friendlyArtReticle.visible = false;
  group.add(friendlyArtReticle);

  const fArtOuterGeo = trackGeo(new THREE.RingGeometry(1.15, 1.36, 32));
  fArtOuterGeo.rotateX(-Math.PI / 2);
  const fArtOuterMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x3b82f6,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
  );
  const fArtOuter = new THREE.Mesh(fArtOuterGeo, fArtOuterMat);
  fArtOuter.position.y = 0.068;
  friendlyArtReticle.add(fArtOuter);

  const fArtInnerGeo = trackGeo(new THREE.RingGeometry(0.32, 0.46, 20));
  fArtInnerGeo.rotateX(-Math.PI / 2);
  const fArtInnerMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf4c44e,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    }),
  );
  const fArtInner = new THREE.Mesh(fArtInnerGeo, fArtInnerMat);
  fArtInner.position.y = 0.072;
  friendlyArtReticle.add(fArtInner);

  const fArtBarGeo = trackGeo(new THREE.BoxGeometry(3.0, 0.02, 0.09));
  const fArtBarX = new THREE.Mesh(fArtBarGeo, fArtOuterMat);
  fArtBarX.position.y = 0.07;
  friendlyArtReticle.add(fArtBarX);
  const fArtBarZ = new THREE.Mesh(fArtBarGeo, fArtOuterMat);
  fArtBarZ.rotation.y = Math.PI / 2;
  fArtBarZ.position.y = 0.07;
  friendlyArtReticle.add(fArtBarZ);

  const rallyMarker = new THREE.Group();
  rallyMarker.visible = false;
  group.add(rallyMarker);

  const ringMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xd93829,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.86,
    }),
  );
  const ringGeo = trackGeo(new THREE.RingGeometry(0.48, 0.66, 24));
  ringGeo.rotateX(-Math.PI / 2);
  const rallyRing = new THREE.Mesh(ringGeo, ringMat);
  rallyRing.position.y = 0.04;
  rallyMarker.add(rallyRing);

  const diamondGeo = trackGeo(new THREE.OctahedronGeometry(0.18, 0));
  const diamondMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf4c44e,
      emissive: 0xa33214,
      emissiveIntensity: 0.55,
      roughness: 0.35,
      metalness: 0.4,
    }),
  );
  const rallyDiamond = new THREE.Mesh(diamondGeo, diamondMat);
  rallyDiamond.position.y = 0.82;
  rallyMarker.add(rallyDiamond);

  // Dark Crimson Enemy Invasion Target Marker
  const enemyTargetMarker = new THREE.Group();
  enemyTargetMarker.visible = false;
  group.add(enemyTargetMarker);

  const enemyRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xef233c,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    }),
  );
  const enemyTargetRing = new THREE.Mesh(ringGeo, enemyRingMat);
  enemyTargetRing.position.y = 0.045;
  enemyTargetMarker.add(enemyTargetRing);

  const enemyDiamondMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xff3b5c,
      emissive: 0x9b0d1f,
      emissiveIntensity: 0.72,
      roughness: 0.3,
      metalness: 0.45,
    }),
  );
  const enemyTargetDiamond = new THREE.Mesh(diamondGeo, enemyDiamondMat);
  enemyTargetDiamond.position.y = 0.86;
  enemyTargetMarker.add(enemyTargetDiamond);

  let officerCurX = 6.45;
  let officerCurY = 0.02;
  let officerCurZ = 18.85;
  let officerCurYaw = 0;

  // Player-controllable full-army formation anchor (操控全士兵)
  let squadCtrlX = 6.45;
  let squadCtrlZ = 20.1;
  let squadCtrlYaw = 0;
  let lastArmyVolleyNonce = 0;
  let armyVolleyTimer = 0;

  let lastBestFlashIntensity = 0;
  let bestFlashX = 0;
  let bestFlashY = 1.5;
  let bestFlashZ = 0;
  const _njFxScratch: FxLightOut = {
    active: false,
    intensity: 0,
    x: 0,
    y: 0,
    z: 0,
    color: 0xff6b24,
    distance: 34,
  };

  const muzzleWorld = new THREE.Vector3();
  const targetWorld = new THREE.Vector3();
  const dirScratch = new THREE.Vector3();
  const mortarMuzzleWorld = new THREE.Vector3();
  const mortarTanScratch = new THREE.Vector3();

  // Persistent combat tally
  let enemyKills = 0;
  let friendlyLosses = 0;
  let lastReportedKey = '';
  let lastStatsReportTime = -1;

  const spawnBloodBurst = (
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    count: number,
    speedScale: number,
  ) => {
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    for (let c = 0; c < count; c++) {
      const slot = bloodDrops[nextBloodDropSlot % MAX_BLOOD_DROPS];
      nextBloodDropSlot += 1;
      const spreadA = ((c - count * 0.5) / Math.max(1, count)) * 1.45;
      const cs = Math.cos(spreadA);
      const sn = Math.sin(spreadA);
      const vxDir = nx * cs - nz * sn;
      const vzDir = nx * sn + nz * cs;
      slot.active = true;
      slot.parked = false;
      slot.x = x;
      slot.y = y;
      slot.z = z;
      slot.vx = vxDir * (1.4 + (c % 3) * 0.85) * speedScale;
      slot.vy = (1.6 + (c % 4) * 0.65) * speedScale;
      slot.vz = vzDir * (1.4 + ((c + 1) % 3) * 0.85) * speedScale;
      slot.age = 0;
      slot.maxAge = 0.38 + (c % 3) * 0.08;
    }
  };

  const spawnBloodPool = (x: number, z: number): number => {
    const idx = nextBloodPoolSlot % MAX_BLOOD_POOLS;
    nextBloodPoolSlot += 1;
    const pool = bloodPools[idx];
    pool.active = true;
    pool.parked = false;
    pool.x = x;
    pool.z = z;
    pool.age = 0;
    pool.fading = false;
    pool.fadeT = 0;
    return idx;
  };

  const _enemyProxy: EnemyTargetProxy = { curX: 0, curY: 1.0, curZ: 0, state: 'alive' };

  const getEnemyUnit = (kind: EnemyTargetKind, idx: number): EnemyTargetProxy | null => {
    if (kind === 'raider' && idx >= 0 && idx < intruders.length) return intruders[idx];
    if (kind === 'guard' && idx >= 0 && idx < campGuards.length) return campGuards[idx];
    if (kind === 'lmg' && idx >= 0 && idx < enemyLmgGunners.length) return enemyLmgGunners[idx];
    if (kind === 'artcrew' && idx >= 0 && idx < enemyArtCrew.length) return enemyArtCrew[idx];
    if (kind === 'ija') {
      const ijaList = ijaEliteCompany.getUnitInfos();
      if (idx >= 0 && idx < ijaList.length) {
        const iu = ijaList[idx];
        _enemyProxy.curX = iu.x;
        _enemyProxy.curY = iu.y;
        _enemyProxy.curZ = iu.z;
        _enemyProxy.state = iu.alive ? 'alive' : 'dead';
        return _enemyProxy;
      }
    }
    if (kind === 'tank') {
      const tankList = enemyTankCompany.getTankUnits();
      if (idx >= 0 && idx < tankList.length) {
        const tu = tankList[idx];
        _enemyProxy.curX = tu.x;
        _enemyProxy.curY = tu.y + 1.15;
        _enemyProxy.curZ = tu.z;
        _enemyProxy.state = tu.alive ? 'alive' : 'dead';
        return _enemyProxy;
      }
    }
    if (kind === 'plane') {
      const planes = enemyAirNavySystem.getAirbornePlanes();
      for (let p = 0; p < planes.length; p++) {
        const pl = planes[p];
        if (pl.idx === idx) {
          _enemyProxy.curX = pl.x;
          _enemyProxy.curY = pl.y;
          _enemyProxy.curZ = pl.z;
          _enemyProxy.state = 'alive';
          return _enemyProxy;
        }
      }
    }
    if (kind === 'ship') {
      const ships = enemyAirNavySystem.getShipInfos();
      if (idx >= 0 && idx < ships.length) {
        const sh = ships[idx];
        _enemyProxy.curX = sh.x;
        _enemyProxy.curY = sh.y + 1.2;
        _enemyProxy.curZ = sh.z;
        _enemyProxy.state = sh.alive ? 'alive' : 'dead';
        return _enemyProxy;
      }
    }
    return null;
  };

  const _nearestEnemyProxy: EnemyTargetProxy = { curX: 0, curY: 1.08, curZ: 0, state: 'alive' };
  const findNearestLivingEnemy = (
    fromX: number,
    fromZ: number,
    allowGuards = true,
  ): { kind: EnemyTargetKind; idx: number; dist: number; unit: EnemyTargetProxy } | null => {
    let bestKind: EnemyTargetKind = 'none';
    let bestIdx = -1;
    let bestDistSq = Infinity;
    let bestX = 0;
    let bestY = 1.08;
    let bestZ = 0;

    for (let i = 0; i < intruders.length; i++) {
      const e = intruders[i];
      if (!e.rig.root.visible || e.state !== 'alive') continue;
      const d2 = (e.curX - fromX) * (e.curX - fromX) + (e.curZ - fromZ) * (e.curZ - fromZ);
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestKind = 'raider';
        bestIdx = i;
        bestX = e.curX;
        bestY = Math.max(1.08, e.curY + 1.05);
        bestZ = e.curZ;
      }
    }

    if (allowGuards) {
      for (let g = 0; g < campGuards.length; g++) {
        const e = campGuards[g];
        if (!e.rig.root.visible || e.state !== 'alive') continue;
        const d2 = (e.curX - fromX) * (e.curX - fromX) + (e.curZ - fromZ) * (e.curZ - fromZ);
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestKind = 'guard';
          bestIdx = g;
          bestX = e.curX;
          bestY = Math.max(1.08, e.curY + 1.05);
          bestZ = e.curZ;
        }
      }
      for (let l = 0; l < enemyLmgGunners.length; l++) {
        const e = enemyLmgGunners[l];
        if (!e.rig.root.visible || e.state !== 'alive') continue;
        const d2 = (e.curX - fromX) * (e.curX - fromX) + (e.curZ - fromZ) * (e.curZ - fromZ);
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestKind = 'lmg';
          bestIdx = l;
          bestX = e.curX;
          bestY = Math.max(0.95, e.curY + 0.92);
          bestZ = e.curZ;
        }
      }
      for (let c = 0; c < enemyArtCrew.length; c++) {
        const e = enemyArtCrew[c];
        if (!e.rig.root.visible || e.state !== 'alive') continue;
        const d2 = (e.curX - fromX) * (e.curX - fromX) + (e.curZ - fromZ) * (e.curZ - fromZ);
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestKind = 'artcrew';
          bestIdx = c;
          bestX = e.curX;
          bestY = Math.max(1.08, e.curY + 1.05);
          bestZ = e.curZ;
        }
      }
    }

    // Include 66 Axis Elite troops in unified Allied Coalition targeting!
    const ijaNear = ijaEliteCompany.findNearestAliveUnit(fromX, fromZ);
    if (ijaNear) {
      const id2 = ijaNear.dist * ijaNear.dist;
      if (id2 < bestDistSq) {
        bestDistSq = id2;
        bestKind = 'ija';
        bestIdx = ijaNear.idx;
        bestX = ijaNear.x;
        bestY = 1.08;
        bestZ = ijaNear.z;
      }
    }

    // Include Enemy Tanks so our troops & LMGs can also engage advancing armor!
    const tankNear = enemyTankCompany.findNearestAliveTank(fromX, fromZ);
    if (tankNear) {
      const td2 = tankNear.dist * tankNear.dist;
      if (td2 < bestDistSq) {
        bestDistSq = td2;
        bestKind = 'tank';
        bestIdx = tankNear.idx;
        bestX = tankNear.x;
        bestY = 1.15;
        bestZ = tankNear.z;
      }
    }

    if (bestKind === 'none') return null;
    _nearestEnemyProxy.curX = bestX;
    _nearestEnemyProxy.curY = bestY;
    _nearestEnemyProxy.curZ = bestZ;
    _nearestEnemyProxy.state = 'alive';
    return { kind: bestKind, idx: bestIdx, dist: Math.sqrt(bestDistSq), unit: _nearestEnemyProxy };
  };

  const findNearestLivingRegular = (
    fromX: number,
    fromZ: number,
  ): { idx: number; unit: ShooterUnit; dist: number } | null => {
    let bestIdx = -1;
    let bestDistSq = Infinity;
    for (let i = 0; i < regularTroops.length; i++) {
      const r = regularTroops[i];
      if (!r.rig.root.visible || r.state !== 'alive') continue;
      const d2 = (r.curX - fromX) * (r.curX - fromX) + (r.curZ - fromZ) * (r.curZ - fromZ);
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) return null;
    return { idx: bestIdx, unit: regularTroops[bestIdx], dist: Math.sqrt(bestDistSq) };
  };

  // Zero-GC deterministic battlefield accuracy roll for friendly NRA firearms:
  // close range (~10m) stays crisp; long range & moving bursts scatter realistically.
  const rollFriendlyHit = (
    seed: number,
    dist: number,
    baseCloseAcc: number,
    moving = false,
  ): boolean => {
    const h = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    const r = h - Math.floor(h);
    const distFactor =
      dist <= 8
        ? 1.0
        : dist >= 52
          ? 0.18
          : 1.0 - ((dist - 8) / 44) * 0.82;
    const combatJitter = 0.72 + Math.sin(seed * 0.37) * 0.16;
    const chance = Math.min(
      0.58,
      Math.max(0.07, baseCloseAcc * distFactor * (moving ? 0.58 : 1.0) * combatJitter),
    );
    return r < chance;
  };

  const damageEnemy = (
    kind: EnemyTargetKind,
    idx: number,
    dmg: number,
    hitDirX: number,
    hitDirZ: number,
    blastPower = 0,
    isHeadshot = false,
    ignoreSpawnGrace = false,
  ) => {
    if (kind === 'ija') {
      const ijaList = ijaEliteCompany.getUnitInfos();
      const iu = idx >= 0 && idx < ijaList.length ? ijaList[idx] : null;
      if (!iu || !iu.alive) return;
      const killed = ijaEliteCompany.damageUnit(
        idx,
        dmg,
        hitDirX,
        hitDirZ,
        blastPower,
        isHeadshot,
      );
      spawnBloodBurst(
        iu.x,
        iu.y + (isHeadshot ? 1.52 : 1.1),
        iu.z,
        hitDirX,
        hitDirZ,
        killed ? (isHeadshot ? 8 : 6) : 3,
        killed ? (isHeadshot ? 1.35 : 1.15) : 0.85,
      );
      if (killed) {
        enemyKills += 1;
        onHitFlesh?.(true);
      } else {
        onHitFlesh?.(false);
      }
      return;
    }

    if (kind === 'tank') {
      const tankList = enemyTankCompany.getTankUnits();
      const tu = idx >= 0 && idx < tankList.length ? tankList[idx] : null;
      if (!tu || !tu.alive) return;
      const armorDmg = Math.max(24, Math.round(dmg * 0.72));
      const killed = enemyTankCompany.damageTank(idx, armorDmg);
      if (killed) enemyKills += 1;
      onHitFlesh?.(killed);
      return;
    }

    if (kind === 'plane') {
      const airDmg = Math.max(22, Math.round(dmg * 0.85));
      const killed = enemyAirNavySystem.damagePlane(idx, airDmg, ignoreSpawnGrace);
      if (killed) enemyKills += 1;
      onHitFlesh?.(killed);
      return;
    }

    if (kind === 'ship') {
      const shipDmg = Math.max(28, Math.round(dmg * 0.95));
      const killed = enemyAirNavySystem.damageShip(idx, shipDmg);
      if (killed) enemyKills += 1;
      onHitFlesh?.(killed);
      return;
    }

    const u =
      kind === 'raider' && idx >= 0 && idx < intruders.length
        ? intruders[idx]
        : kind === 'guard' && idx >= 0 && idx < campGuards.length
          ? campGuards[idx]
          : kind === 'lmg' && idx >= 0 && idx < enemyLmgGunners.length
            ? enemyLmgGunners[idx]
            : kind === 'artcrew' && idx >= 0 && idx < enemyArtCrew.length
              ? enemyArtCrew[idx]
              : null;
    if (!u || u.state !== 'alive') return;
    const effectiveDmg = isHeadshot ? Math.max(dmg, 9999) : dmg;
    u.hp = Math.max(0, u.hp - effectiveDmg);
    u.hitFlinch = 1.0;

    if (u.hp > 0) {
      u.woundStage = Math.min(3, (u.woundStage ?? 0) + 1);
      u.staggerTimer = Math.max(u.staggerTimer ?? 0, 0.65 + u.woundStage * 0.22);
      spawnBloodBurst(u.curX, u.curY + 1.1, u.curZ, hitDirX, hitDirZ, 4, 0.9);
      onHitFlesh?.(false);
      return;
    }

    // Lethal Kill!
    u.state = 'dead';
    u.corpseTimer = 0;
    u.fallT = 0;
    const dKind = blastPower > 0 ? 'blast' : isHeadshot ? 'headshot' : 'body';
    u.deathKind = dKind;
    if (isHeadshot) {
      u.fallDir = -1;
    }
    u.poolIdx = -1;
    if (u.muzzleMesh) u.muzzleMesh.visible = false;
    if (u.rig.root.children[0]) u.rig.root.children[0].visible = false;

    const len = Math.hypot(hitDirX, hitDirZ) || 1;
    const nx = hitDirX / len;
    const nz = hitDirZ / len;
    if (blastPower > 0) {
      u.velX = nx * (3.8 + blastPower * 5.6);
      u.velZ = nz * (3.8 + blastPower * 5.6);
      u.velY = 4.4 + blastPower * 4.8;
      u.curY = Math.max(u.curY, 0.28);
      spawnBloodBurst(u.curX, 1.0, u.curZ, nx, nz, 8, 1.55);
    } else if (isHeadshot) {
      u.velX = nx * 1.95;
      u.velZ = nz * 1.95;
      u.velY = 0;
      u.poolIdx = spawnBloodPool(u.curX, u.curZ);
      spawnBloodBurst(u.curX, 1.52, u.curZ, nx, nz, 8, 1.32);
    } else {
      u.velX = nx * 0.78;
      u.velZ = nz * 0.78;
      u.velY = 0;
      u.poolIdx = spawnBloodPool(u.curX, u.curZ);
      spawnBloodBurst(u.curX, 1.12, u.curZ, nx, nz, 6, 1.08);
    }

    if (!u.ragdoll) u.ragdoll = createEnemyRagdollState();
    initEnemyRagdoll(
      u.ragdoll,
      u.rig,
      u.curYaw,
      nx,
      nz,
      dKind,
      idx * 17.3 + enemyKills * 3.7 + u.curX * 1.9,
      blastPower,
    );

    enemyKills += 1;
    onHitFlesh?.(true);
  };

  const damageRegular = (
    regIdx: number,
    dmg: number,
    hitDirX: number,
    hitDirZ: number,
  ) => {
    if (regIdx < 0 || regIdx >= regularTroops.length) return;
    const s = regularTroops[regIdx];
    if (s.state !== 'alive') return;

    // Craftsmen fortifications reduce damage up to 35%; Nanjing City granite battlements (Y >= 4m) provide 76% merlon parapet cover!
    const fortifyMitigation = 1 - nanjingFortress.getFortifyProgress() * 0.35;
    const njGateNow = NANJING_BASE_GATE_Z + nanjingFortress.getCurrentShiftZ();
    const onBattlement = s.curY >= 4.0;
    const nanjingCover = onBattlement
      ? 0.24
      : s.curZ < njGateNow + 4.0 && s.curZ > njGateNow - 16.0
        ? 0.6
        : 1.0;
    const minChip = onBattlement ? 1.5 : 4;
    const effectiveDmg = Math.max(minChip, dmg * fortifyMitigation * nanjingCover);

    s.hp = Math.max(0, s.hp - effectiveDmg);
    s.hitFlinch = 1.0;

    if (s.hp > 0) {
      spawnBloodBurst(s.curX, s.curY + 1.08, s.curZ, hitDirX, hitDirZ, 3, 0.85);
      onHitFlesh?.(false);
      return;
    }

    // Regular Army Soldier Killed in Action!
    s.state = 'dead';
    s.deathTimer = 0;
    s.fallT = 0;
    s.muzzleMesh.visible = false;
    if (s.rig.root.children[0]) s.rig.root.children[0].visible = false;
    if (s.curY < 0.5) {
      s.poolIdx = spawnBloodPool(s.curX, s.curZ);
    }
    spawnBloodBurst(s.curX, s.curY + 1.13, s.curZ, hitDirX, hitDirZ, 6, 1.05);

    friendlyLosses += 1;
    onHitFlesh?.(true);
  };

  const update = (
    elapsedSec: number,
    deltaSec: number,
    intruderMode: boolean,
    isOnFire = false,
    armyOrder: ArmyOrder = 'patrol',
    rallyPoint: RallyPoint | null = null,
    mortarControl?: MortarControlState,
    cameraYaw = 0.55,
    enemyOrder: EnemyOrder = 'standby',
    enemyTargetPoint: RallyPoint | null = null,
    enemySpawnNonce = 0,
    enemyArtilleryActive = false,
    repairDispatchNonce = 0,
    friendlyArtControl?: FriendlyArtilleryControlState,
    friendlySpawnNonce = 0,
    detonateRequest: { id: DetonateTargetId; nonce: number } | null = null,
    chiangControl?: ChiangControlInput,
    friendlyContinuousSpawn = false,
    fortifyActive = false,
    nanjingBuildActive = true,
    nanjingBoostNonce = 0,
    armyDirectControl?: ArmyDirectControlInput,
    nanjingForward = false,
    airbaseControl: AirbaseControlState = { takeoff: false, bombing: false },
    enemyTanksAttack = false,
    policeControl?: PoliceCompanyControlInput,
    ijaAttack = false,
    nanjingGateOpen = true,
    medicSurgeNonce = 0,
    timeCurrent = 0,
    nightFlashlight = false,
    navyControl?: NavyControlState,
    enemyAirAttack = false,
    enemyNavyAttack = false,
    mealTimeActive = false,
    grainStock = 0,
    barracksRestActive = false,
  ) => {
    const dt = Math.min(Math.max(deltaSec, 0.001), 0.05);
    const activeDefense =
      (intruderMode ||
        enemyOrder === 'assault' ||
        enemyOrder === 'defense' ||
        enemyTanksAttack ||
        ijaAttack ||
        enemyAirAttack ||
        enemyNavyAttack) &&
      !isOnFire;
    const flashlightActive = isNightFlashlightActive(timeCurrent, nightFlashlight);
    let bestFlashIntensity = 0;

    // Player-controllable Full-Army (全士兵) steering, formation & ceasefire/volley state
    const armyDirectActive = Boolean(armyDirectControl?.active);
    const armyFireAllowed = armyDirectControl ? armyDirectControl.fireAllowed : true;
    const armyFormation = armyDirectControl ? armyDirectControl.formation : 'square';
    if (armyDirectControl && armyDirectControl.volleyNonce > lastArmyVolleyNonce) {
      lastArmyVolleyNonce = armyDirectControl.volleyNonce;
      armyVolleyTimer = 0.95;
    }
    armyVolleyTimer = Math.max(0, armyVolleyTimer - dt);

    if (armyDirectActive && armyDirectControl && !isOnFire) {
      const aLen = Math.hypot(armyDirectControl.moveX, armyDirectControl.moveZ);
      if (aLen > 0.05) {
        const aSpd = armyDirectControl.sprint ? 7.8 : 5.2;
        const anx = armyDirectControl.moveX / aLen;
        const anz = armyDirectControl.moveZ / aLen;
        squadCtrlX = THREE.MathUtils.clamp(squadCtrlX + anx * aSpd * dt, -34, 34);
        squadCtrlZ = THREE.MathUtils.clamp(squadCtrlZ + anz * aSpd * dt, -84, 43);
        squadCtrlYaw = lerpAngle(squadCtrlYaw, Math.atan2(anx, anz), 1 - Math.exp(-9 * dt));
      } else if (armyDirectControl.clickMoveTarget) {
        const prevNjGateZ = NANJING_BASE_GATE_Z + nanjingFortress.getCurrentShiftZ();
        const prevNjProg = nanjingFortress.getNanjingProgress();
        const prevGateOpen = nanjingFortress.isGateOpen() || prevNjProg < 0.35;
        computeNanjingGateWaypoint(
          squadCtrlX,
          squadCtrlZ,
          armyDirectControl.clickMoveTarget.x,
          armyDirectControl.clickMoveTarget.z,
          prevNjGateZ,
          prevNjProg,
          _wpOut,
          !nanjingForward,
          prevGateOpen,
        );
        const adx = _wpOut.x - squadCtrlX;
        const adz = _wpOut.z - squadCtrlZ;
        const aDist = Math.hypot(adx, adz);
        if (aDist > 0.25) {
          const aSpd = aDist > 7 ? 7.2 : 5.0;
          const aStep = Math.min(aDist, aSpd * dt);
          squadCtrlX = THREE.MathUtils.clamp(squadCtrlX + (adx / aDist) * aStep, -34, 34);
          squadCtrlZ = THREE.MathUtils.clamp(squadCtrlZ + (adz / aDist) * aStep, -84, 43);
          squadCtrlYaw = lerpAngle(squadCtrlYaw, Math.atan2(adx, adz), 1 - Math.exp(-9 * dt));
        }
      }
    } else if (rallyPoint) {
      squadCtrlX = rallyPoint.x;
      squadCtrlZ = rallyPoint.z;
    }

    // Advance Siheyuan perimeter fortification & Expanded Nanjing City fortress construction (with operable Zhonghua Gate & Inner Civilians!)
    nanjingFortress.update(
      elapsedSec,
      dt,
      fortifyActive,
      nanjingBuildActive,
      nanjingBoostNonce,
      isOnFire,
      nanjingForward,
      nanjingGateOpen,
      activeDefense,
      flashlightActive,
      mealTimeActive,
    );
    const nanjingProgress = nanjingFortress.getNanjingProgress();
    const fortifyProgress = nanjingFortress.getFortifyProgress();

    // Advance ROC Army Combat Engineer Landmine-Laying & Live Enemy/Tank Detonation (加固防禦同步埋雷)
    landmineSystem.update(
      elapsedSec,
      dt,
      fortifyActive,
      isOnFire,
      (mx, mz, infR, tankR) => {
        const tankR2 = tankR * tankR;
        const tanks = enemyTankCompany.getTankUnits();
        for (let ti = 0; ti < tanks.length; ti++) {
          const tk = tanks[ti];
          if (!tk.alive) continue;
          const dx = tk.x - mx;
          const dz = tk.z - mz;
          if (dx * dx + dz * dz <= tankR2) return 'tank';
        }
        const infR2 = infR * infR;
        for (let ri = 0; ri < intruders.length; ri++) {
          const u = intruders[ri];
          if (u.state !== 'alive') continue;
          const dx = u.curX - mx;
          const dz = u.curZ - mz;
          if (dx * dx + dz * dz <= infR2) return 'infantry';
        }
        for (let gi = 0; gi < campGuards.length; gi++) {
          const u = campGuards[gi];
          if (u.state !== 'alive') continue;
          const dx = u.curX - mx;
          const dz = u.curZ - mz;
          if (dx * dx + dz * dz <= infR2) return 'infantry';
        }
        const ijaUnits = ijaEliteCompany.getUnitInfos();
        for (let ji = 0; ji < ijaUnits.length; ji++) {
          const ju = ijaUnits[ji];
          if (!ju.alive) continue;
          const dx = ju.x - mx;
          const dz = ju.z - mz;
          if (dx * dx + dz * dz <= infR2) return 'infantry';
        }
        return 'none';
      },
      (impactX, impactZ, blastRadius, infantryDmg, tankDmg) => {
        onMortarImpact?.();
        const bSlot = mortarBlasts[nextBlastSlot % MAX_BLAST_SLOTS];
        nextBlastSlot += 1;
        bSlot.active = true;
        bSlot.startTime = elapsedSec;
        bSlot.root.position.set(impactX, 0.05, impactZ);
        bSlot.root.visible = true;

        const rSq = blastRadius * blastRadius;
        for (let ri = 0; ri < intruders.length; ri++) {
          const u = intruders[ri];
          if (u.state !== 'alive') continue;
          const dx = u.curX - impactX;
          const dz = u.curZ - impactZ;
          if (dx * dx + dz * dz <= rSq) {
            damageEnemy('raider', ri, infantryDmg, dx, dz, 1.65);
          }
        }
        for (let gi = 0; gi < campGuards.length; gi++) {
          const u = campGuards[gi];
          if (u.state !== 'alive') continue;
          const dx = u.curX - impactX;
          const dz = u.curZ - impactZ;
          if (dx * dx + dz * dz <= rSq) {
            damageEnemy('guard', gi, infantryDmg, dx, dz, 1.65);
          }
        }
        for (let li = 0; li < enemyLmgGunners.length; li++) {
          const u = enemyLmgGunners[li];
          if (u.state !== 'alive') continue;
          const dx = u.curX - impactX;
          const dz = u.curZ - impactZ;
          if (dx * dx + dz * dz <= rSq) {
            damageEnemy('lmg', li, infantryDmg, dx, dz, 1.65);
          }
        }
        for (let ci = 0; ci < enemyArtCrew.length; ci++) {
          const u = enemyArtCrew[ci];
          if (u.state !== 'alive') continue;
          const dx = u.curX - impactX;
          const dz = u.curZ - impactZ;
          if (dx * dx + dz * dz <= rSq) {
            damageEnemy('artcrew', ci, infantryDmg, dx, dz, 1.65);
          }
        }
        enemyKills += enemyTankCompany.damageTanksInRadius(
          impactX,
          impactZ,
          blastRadius + 1.15,
          tankDmg,
        );
        enemyKills += ijaEliteCompany.damageUnitsInRadius(
          impactX,
          impactZ,
          blastRadius + 0.85,
          infantryDmg,
          1.65,
        );
        // Realistic danger-close friendly fire from friendly mortar shells!
        let mortarHitAlly = false;
        for (let fi = 0; fi < regularTroops.length; fi++) {
          const s = regularTroops[fi];
          if (s.state !== 'alive') continue;
          const dx = s.curX - impactX;
          const dz = s.curZ - impactZ;
          const d2 = dx * dx + dz * dz;
          if (d2 <= rSq) {
            const falloff = 1 - Math.sqrt(d2) / Math.max(0.5, blastRadius + 0.5);
            damageRegular(fi, Math.round(infantryDmg * 0.45 * Math.max(0.35, falloff)), dx, dz);
            mortarHitAlly = true;
          }
        }
        if (mortarHitAlly) {
          chiangFfSeq += 1;
        }
      },
    );
    const njShiftZ = nanjingFortress.getCurrentShiftZ();
    const njGateZ = NANJING_BASE_GATE_Z + njShiftZ;
    const njGateSealed = !nanjingFortress.isGateOpen() && nanjingProgress >= 0.35;
    const worldColliderCount = populateWorldColliders(
      worldColliders,
      njGateZ,
      njGateSealed,
      nanjingProgress,
      !nanjingForward,
    );
    latestWorldColliderCount = worldColliderCount;

    // Advance East Whampoa Military Academy & West ROC Navy River Fleet (with live naval gun bombardment!)
    navyAndWhampoa.update(
      elapsedSec,
      dt,
      activeDefense,
      isOnFire,
      njGateZ,
      nanjingProgress,
      (fromX, fromZ) => {
        if (friendlyArtControl?.bombardEnemyCity) {
          return southEnemyCity.getBombardmentTarget(
            Math.floor(elapsedSec * 0.65) + Math.abs(Math.round(fromZ)),
          );
        }
        if (enemyNavyAttack || Math.cos(elapsedSec * 0.72 + fromZ * 0.1) > 0.2) {
          const enemyShip = enemyAirNavySystem.findNearestAliveShip(fromX, fromZ);
          if (enemyShip && (enemyNavyAttack || enemyShip.dist < 62)) {
            return { x: enemyShip.x, z: enemyShip.z };
          }
        }
        const tankT = enemyTankCompany.findNearestAliveTank(fromX, fromZ);
        if (tankT && Math.sin(elapsedSec * 0.9 + fromX) > 0.15) {
          return { x: tankT.x, z: tankT.z };
        }
        const ijaT = ijaEliteCompany.findNearestAliveUnit(fromX, fromZ);
        if (ijaT && Math.cos(elapsedSec * 0.85) > 0.05) {
          return { x: ijaT.x, z: ijaT.z };
        }
        const nearE = findNearestLivingEnemy(fromX, fromZ, true);
        return nearE
          ? { x: nearE.unit.curX, z: nearE.unit.curZ }
          : southEnemyCity.getBombardmentTarget(Math.floor(elapsedSec * 0.5));
      },
      (impactX, impactZ, radius, dmg) => {
        onMortarImpact?.();
        const bSlot = mortarBlasts[nextBlastSlot % MAX_BLAST_SLOTS];
        nextBlastSlot += 1;
        bSlot.active = true;
        bSlot.startTime = elapsedSec;
        bSlot.root.position.set(impactX, 0.05, impactZ);
        bSlot.root.visible = true;

        const rSq = radius * radius;
        for (let r = 0; r < intruders.length; r++) {
          const u = intruders[r];
          if (u.state !== 'alive') continue;
          const dx = u.curX - impactX;
          const dz = u.curZ - impactZ;
          if (dx * dx + dz * dz <= rSq) {
            damageEnemy('raider', r, dmg, dx, dz, 1.45);
          }
        }
        for (let g = 0; g < campGuards.length; g++) {
          const u = campGuards[g];
          if (u.state !== 'alive') continue;
          const dx = u.curX - impactX;
          const dz = u.curZ - impactZ;
          if (dx * dx + dz * dz <= rSq) {
            damageEnemy('guard', g, dmg, dx, dz, 1.45);
          }
        }
        for (let l = 0; l < enemyLmgGunners.length; l++) {
          const u = enemyLmgGunners[l];
          if (u.state !== 'alive') continue;
          const dx = u.curX - impactX;
          const dz = u.curZ - impactZ;
          if (dx * dx + dz * dz <= rSq) {
            damageEnemy('lmg', l, dmg, dx, dz, 1.45);
          }
        }
        for (let c = 0; c < enemyArtCrew.length; c++) {
          const u = enemyArtCrew[c];
          if (u.state !== 'alive') continue;
          const dx = u.curX - impactX;
          const dz = u.curZ - impactZ;
          if (dx * dx + dz * dz <= rSq) {
            damageEnemy('artcrew', c, dmg, dx, dz, 1.45);
          }
        }
        enemyKills += enemyTankCompany.damageTanksInRadius(impactX, impactZ, radius + 1.5, Math.round(dmg * 1.25));
        enemyKills += ijaEliteCompany.damageUnitsInRadius(impactX, impactZ, radius + 1.1, dmg, 1.35);
        enemyKills += enemyAirNavySystem.damageShipsInRadius(impactX, impactZ, radius + 2.6, Math.round(dmg * 1.45));
        southEnemyCity.registerBombImpact(impactX, impactZ, radius + 2.8, 0.25, true);
      },
      () => {
        onMortarFire?.();
      },
      navyControl,
    );

    // Animate both Watchtower Torch-Bearer Guards & blazing flickering firebrand torches
    const nightBoost = 1 + THREE.MathUtils.clamp(timeCurrent, 0, 1) * 0.85;
    for (let tg = 0; tg < watchtowerTorchGuards.length; tg++) {
      const g = watchtowerTorchGuards[tg];
      const ph = elapsedSec * 9.5 + g.phase;
      const flicker =
        0.84 +
        Math.sin(ph) * 0.12 +
        Math.sin(ph * 2.37 + 0.7) * 0.08 +
        Math.cos(ph * 3.9) * 0.05;

      // Guard alert stance: scans horizon, shifts torch slightly in the breeze
      g.rig.head.rotation.y = Math.sin(elapsedSec * 0.65 + g.phase) * 0.42;
      g.rig.torso.rotation.y = Math.sin(elapsedSec * 0.65 + g.phase) * 0.08;
      g.rig.rightArm.rotation.x = -1.32 + Math.sin(elapsedSec * 1.45 + g.phase) * 0.06;
      g.rig.rightArm.rotation.z = -0.18 + Math.cos(elapsedSec * 1.1 + g.phase) * 0.05;

      // Dancing 2-layer flames & warm additive halo
      g.outerFlame.scale.set(
        0.92 + Math.sin(ph * 1.4) * 0.14,
        0.86 + flicker * 0.34,
        0.92 + Math.cos(ph * 1.2) * 0.14,
      );
      g.outerFlame.rotation.y = elapsedSec * 2.2 + g.phase;
      g.outerFlame.rotation.z = Math.sin(ph * 0.8) * 0.14;

      g.innerFlame.scale.set(
        0.88 + Math.cos(ph * 1.9) * 0.12,
        0.82 + flicker * 0.3,
        0.88 + Math.sin(ph * 1.7) * 0.12,
      );
      const haloScale = (0.88 + flicker * 0.26) * (0.95 + nightBoost * 0.24);
      g.halo.scale.setScalar(haloScale);

      // Rising glowing ember sparks drifting upward into the sky
      for (let ei = 0; ei < g.embers.length; ei++) {
        const em = g.embers[ei];
        const t = (elapsedSec * 1.15 + em.phase) % 1;
        const ang = elapsedSec * 3.8 + em.phase * 2.1;
        em.mesh.position.set(
          Math.cos(ang) * em.radius * (0.5 + t),
          0.74 + t * 0.78,
          Math.sin(ang) * em.radius * (0.5 + t),
        );
        em.mesh.scale.setScalar(Math.max(0.01, (1 - t) * 1.05));
      }
    }

    // Advance Allied Soldier Burning Molotov Cocktails (我軍士兵不定時投擲燃燒汽油彈，空中拖尾火焰落地形成烈焰濃煙火海)
    if (activeDefense && !isOnFire && elapsedSec >= nextMolotovThrowTime && regularTroops.length > 0) {
      let thrown = false;
      for (let tries = 0; tries < regularTroops.length; tries++) {
        const sIdx = (molotovSearchCursor + tries) % regularTroops.length;
        const soldier = regularTroops[sIdx];
        if (!soldier.rig.root.visible || soldier.state !== 'alive') continue;
        const target = findNearestLivingEnemy(soldier.curX, soldier.curZ, true);
        if (!target || target.dist < 4.5 || target.dist > 26.5) continue;

        const bottle = molotovProjectiles[nextMolotovBottleIdx % MAX_MOLOTOV_BOTTLES];
        nextMolotovBottleIdx += 1;
        bottle.active = true;
        bottle.startX = soldier.curX;
        bottle.startY = soldier.curY + 1.65;
        bottle.startZ = soldier.curZ;
        bottle.endX = target.unit.curX + Math.sin(elapsedSec * 19.3 + sIdx) * 0.85;
        bottle.endZ = target.unit.curZ + Math.cos(elapsedSec * 17.1 + sIdx) * 0.85;
        bottle.peakY = Math.max(bottle.startY, 0.2) + 3.0 + Math.min(4.4, target.dist * 0.16);
        bottle.age = 0;
        bottle.dur = THREE.MathUtils.clamp(0.55 + target.dist * 0.036, 0.62, 1.32);
        bottle.root.position.set(bottle.startX, bottle.startY, bottle.startZ);
        bottle.root.visible = true;
        for (let t = 0; t < bottle.trailMeshes.length; t++) {
          bottle.trailMeshes[t].position.set(bottle.startX, bottle.startY, bottle.startZ);
          bottle.trailMeshes[t].visible = true;
        }

        // Brief soldier arm heave visual
        soldier.rig.rightArm.rotation.x = -2.25;
        molotovSearchCursor = (sIdx + 5) % regularTroops.length;
        thrown = true;
        break;
      }
      // Organic lively throw cadence (1.8s ~ 3.6s) during active combat
      const jitterSec = 1.8 + Math.abs(Math.sin(elapsedSec * 3.7 + nextMolotovBottleIdx * 1.9)) * 1.8;
      nextMolotovThrowTime = elapsedSec + (thrown ? jitterSec : 0.85);
    }

    for (let mb = 0; mb < MAX_MOLOTOV_BOTTLES; mb++) {
      const bottle = molotovProjectiles[mb];
      if (!bottle.active) continue;
      bottle.age += dt;
      const u = Math.min(1, bottle.age / bottle.dur);
      const px = THREE.MathUtils.lerp(bottle.startX, bottle.endX, u);
      const pz = THREE.MathUtils.lerp(bottle.startZ, bottle.endZ, u);
      const baseLineY = THREE.MathUtils.lerp(bottle.startY, 0.15, u);
      const arcH = bottle.peakY - Math.max(bottle.startY, 0.15);
      const arcBoost = 4 * u * (1 - u) * arcH;
      const py = baseLineY + arcBoost;
      bottle.root.position.set(px, py, pz);
      bottle.root.rotation.x += dt * 13.5;
      bottle.root.rotation.z += dt * 7.2;

      // Flickering burning rag flame on the flying bottle
      const wickPulse = 0.85 + Math.sin(elapsedSec * 42 + mb * 2.1) * 0.26;
      bottle.wickOuter.scale.set(wickPulse, 0.9 + wickPulse * 0.35, wickPulse);
      bottle.wickInner.scale.set(0.62 * wickPulse, 0.72 * wickPulse, 0.62 * wickPulse);

      // Update trailing mid-air flame & ember ribbon behind the tumbling bottle
      for (let t = 0; t < bottle.trailMeshes.length; t++) {
        const tu = Math.max(0, u - (t + 1) * 0.048);
        const tx = THREE.MathUtils.lerp(bottle.startX, bottle.endX, tu);
        const tz = THREE.MathUtils.lerp(bottle.startZ, bottle.endZ, tu);
        const ty = THREE.MathUtils.lerp(bottle.startY, 0.15, tu) + 4 * tu * (1 - tu) * arcH;
        const tm = bottle.trailMeshes[t];
        tm.position.set(
          tx + Math.sin(elapsedSec * 25 + t * 1.7) * 0.06,
          ty + 0.08 * t,
          tz + Math.cos(elapsedSec * 23 + t * 1.9) * 0.06,
        );
        const sc = (1.18 - t * 0.18) * (0.85 + Math.sin(elapsedSec * 36 + t) * 0.22);
        tm.scale.setScalar(Math.max(0.25, sc));
        tm.visible = u > (t + 1) * 0.025;
      }

      // Warm airborne firelight glow
      if (7.2 > bestFlashIntensity) {
        bestFlashIntensity = 7.2;
        bestFlashX = px;
        bestFlashY = py + 0.35;
        bestFlashZ = pz;
      }

      if (u >= 1) {
        bottle.active = false;
        bottle.root.visible = false;
        for (let t = 0; t < bottle.trailMeshes.length; t++) {
          bottle.trailMeshes[t].visible = false;
        }
        onMolotovBurst?.();

        // Spawn roaring burning gasoline fire pool on the ground
        const pool = molotovPools[nextMolotovPoolIdx % MAX_MOLOTOV_POOLS];
        nextMolotovPoolIdx += 1;
        pool.active = true;
        pool.x = bottle.endX;
        pool.z = bottle.endZ;
        pool.age = 0;
        pool.maxAge = 8.5;
        pool.tickAccum = 0;
        pool.root.position.set(pool.x, 0.02, pool.z);
        pool.root.scale.setScalar(1);
        pool.scorchMat.opacity = 0.72;
        pool.baseMat.opacity = 0.88;
        pool.root.visible = true;

        // Bright impact ignition flash
        if (15.5 > bestFlashIntensity) {
          bestFlashIntensity = 15.5;
          bestFlashX = pool.x;
          bestFlashY = 1.35;
          bestFlashZ = pool.z;
        }

        // Immediate splash ignition damage on enemies at impact point
        const initR2 = 3.15 * 3.15;
        for (let r = 0; r < intruders.length; r++) {
          const e = intruders[r];
          if (e.state !== 'alive') continue;
          const dx = e.curX - pool.x;
          const dz = e.curZ - pool.z;
          if (dx * dx + dz * dz <= initR2) {
            damageEnemy('raider', r, 42, dx, dz, 0.6);
          }
        }
        for (let g = 0; g < campGuards.length; g++) {
          const e = campGuards[g];
          if (e.state !== 'alive') continue;
          const dx = e.curX - pool.x;
          const dz = e.curZ - pool.z;
          if (dx * dx + dz * dz <= initR2) {
            damageEnemy('guard', g, 42, dx, dz, 0.6);
          }
        }
        for (let l = 0; l < enemyLmgGunners.length; l++) {
          const e = enemyLmgGunners[l];
          if (e.state !== 'alive') continue;
          const dx = e.curX - pool.x;
          const dz = e.curZ - pool.z;
          if (dx * dx + dz * dz <= initR2) {
            damageEnemy('lmg', l, 42, dx, dz, 0.6);
          }
        }
        for (let c = 0; c < enemyArtCrew.length; c++) {
          const e = enemyArtCrew[c];
          if (e.state !== 'alive') continue;
          const dx = e.curX - pool.x;
          const dz = e.curZ - pool.z;
          if (dx * dx + dz * dz <= initR2) {
            damageEnemy('artcrew', c, 42, dx, dz, 0.6);
          }
        }
        enemyKills += ijaEliteCompany.damageUnitsInRadius(pool.x, pool.z, 3.15, 44, 0.55);
        enemyKills += enemyTankCompany.damageTanksInRadius(pool.x, pool.z, 3.4, 34);
      }
    }

    for (let mp = 0; mp < MAX_MOLOTOV_POOLS; mp++) {
      const pool = molotovPools[mp];
      if (!pool.active) continue;
      pool.age += dt;
      if (pool.age >= pool.maxAge) {
        pool.active = false;
        pool.root.visible = false;
        continue;
      }
      const lifeRatio = pool.age / pool.maxAge;
      const ignitePop = Math.min(1, pool.age / 0.22);
      const fade = lifeRatio > 0.76 ? 1 - (lifeRatio - 0.76) / 0.24 : 1;
      const intensity = ignitePop * fade;

      pool.scorchMat.opacity = 0.74 * Math.min(1, fade * 1.4);
      pool.baseMat.opacity = (0.76 + Math.sin(elapsedSec * 17 + mp) * 0.12) * intensity;
      pool.baseDisc.scale.setScalar(0.82 + 0.22 * ignitePop + Math.sin(elapsedSec * 12 + mp) * 0.04);

      // Animate 8 tall dancing flame tongues
      for (let fi = 0; fi < pool.flames.length; fi++) {
        const fl = pool.flames[fi];
        const baseSc = pool.flameBaseScale[fi];
        const flickerH = 0.78 + Math.sin(elapsedSec * (15.5 + fi * 2.9) + mp * 1.7) * 0.34;
        const swayX = Math.sin(elapsedSec * (8.5 + fi * 1.4) + mp) * 0.12;
        const swayZ = Math.cos(elapsedSec * (7.8 + fi * 1.6) + mp) * 0.12;
        fl.position.set(
          pool.flameBaseX[fi] + swayX,
          0.95 * baseSc * flickerH * intensity,
          pool.flameBaseZ[fi] + swayZ,
        );
        fl.scale.set(
          baseSc * (0.76 + 0.28 * intensity),
          baseSc * (1.02 * flickerH * intensity),
          baseSc * (0.76 + 0.28 * intensity),
        );
        fl.rotation.y = elapsedSec * (3.1 + fi * 0.75);
      }

      // Animate 4 rising dark smoke puffs billowing skyward from the fire pool
      for (let si = 0; si < pool.smokePuffs.length; si++) {
        const puff = pool.smokePuffs[si];
        const sMat = pool.smokeMats[si];
        const phase = (pool.age * 0.62 + si * 0.25) % 1;
        const driftAngle = mp * 1.7 + si * 1.57 + elapsedSec * 0.65;
        const driftR = 0.25 + phase * 0.85;
        puff.position.set(
          Math.cos(driftAngle) * driftR,
          0.85 + phase * 3.55,
          Math.sin(driftAngle) * driftR,
        );
        const puffScale = (0.65 + phase * 1.35) * (0.6 + 0.4 * fade);
        puff.scale.setScalar(puffScale);
        puff.rotation.y += dt * (0.9 + si * 0.3);
        puff.rotation.x += dt * 0.6;
        sMat.opacity = Math.sin(phase * Math.PI) * 0.48 * fade;
      }

      // Animate 4 swirling glowing fire embers rising above the flames
      for (let ei = 0; ei < pool.embers.length; ei++) {
        const em = pool.embers[ei];
        const ePhase = (pool.age * 1.35 + ei * 0.25) % 1;
        const eAngle = elapsedSec * (3.8 + ei) + mp * 2.1 + ei * 1.57;
        const eRad = 0.35 + ePhase * 1.15;
        em.position.set(
          Math.cos(eAngle) * eRad,
          0.7 + ePhase * 2.85,
          Math.sin(eAngle) * eRad,
        );
        em.scale.setScalar((1.15 - ePhase * 0.8) * intensity);
        em.rotation.y += dt * 11;
      }

      // Warm flickering firelight on surrounding ground & troops
      const fireGlow = (8.8 + Math.sin(elapsedSec * 22 + mp * 1.9) * 1.8) * intensity;
      if (fireGlow > bestFlashIntensity) {
        bestFlashIntensity = fireGlow;
        bestFlashX = pool.x;
        bestFlashY = 1.35;
        bestFlashZ = pool.z;
      }

      // Continuous fire burn DoT every 0.35s to any enemy walking through the burning gasoline
      pool.tickAccum += dt;
      if (pool.tickAccum >= 0.35) {
        pool.tickAccum = 0;
        const burnR2 = 3.15 * 3.15;
        for (let r = 0; r < intruders.length; r++) {
          const e = intruders[r];
          if (e.state !== 'alive') continue;
          const dx = e.curX - pool.x;
          const dz = e.curZ - pool.z;
          if (dx * dx + dz * dz <= burnR2) {
            damageEnemy('raider', r, 16, dx * 0.1, dz * 0.1, 0.14);
          }
        }
        for (let g = 0; g < campGuards.length; g++) {
          const e = campGuards[g];
          if (e.state !== 'alive') continue;
          const dx = e.curX - pool.x;
          const dz = e.curZ - pool.z;
          if (dx * dx + dz * dz <= burnR2) {
            damageEnemy('guard', g, 16, dx * 0.1, dz * 0.1, 0.14);
          }
        }
        for (let l = 0; l < enemyLmgGunners.length; l++) {
          const e = enemyLmgGunners[l];
          if (e.state !== 'alive') continue;
          const dx = e.curX - pool.x;
          const dz = e.curZ - pool.z;
          if (dx * dx + dz * dz <= burnR2) {
            damageEnemy('lmg', l, 16, dx * 0.1, dz * 0.1, 0.14);
          }
        }
        for (let c = 0; c < enemyArtCrew.length; c++) {
          const e = enemyArtCrew[c];
          if (e.state !== 'alive') continue;
          const dx = e.curX - pool.x;
          const dz = e.curZ - pool.z;
          if (dx * dx + dz * dz <= burnR2) {
            damageEnemy('artcrew', c, 16, dx * 0.1, dz * 0.1, 0.14);
          }
        }
        enemyKills += ijaEliteCompany.damageUnitsInRadius(pool.x, pool.z, 3.15, 18, 0.14);
        enemyKills += enemyTankCompany.damageTanksInRadius(pool.x, pool.z, 3.45, 14);
      }
    }

    // Advance Nanjing Rear Air Force Base (builds automatically after Nanjing City finishes!) & Bomber Squadron
    const enemyAirHot =
      !isOnFire &&
      (enemyAirAttack ||
        enemyOrder === 'assault' ||
        enemyOrder === 'surge');
    airbaseSystem.update(
      elapsedSec,
      dt,
      nanjingProgress,
      njShiftZ,
      nanjingBuildActive,
      nanjingFortress.isBoostActive(),
      isOnFire,
      airbaseControl,
      () => {
        if (airbaseControl?.bombardEnemyCity || friendlyArtControl?.bombardEnemyCity) {
          return southEnemyCity.getBombardmentTarget(Math.floor(elapsedSec * 0.5));
        }
        const tankTarget = enemyTankCompany.findNearestAliveTank(-1.5, 34.0);
        if (tankTarget && Math.sin(elapsedSec * 0.7) > 0.1) {
          return { x: tankTarget.x, z: tankTarget.z };
        }
        const ijaTarget = ijaEliteCompany.findNearestAliveUnit(16.0, 36.0);
        if (ijaTarget && Math.cos(elapsedSec * 0.65) > 0.0) {
          return { x: ijaTarget.x, z: ijaTarget.z };
        }
        const target = findNearestLivingEnemy(-1.5, 36.0, true);
        return target
          ? { x: target.unit.curX, z: target.unit.curZ }
          : southEnemyCity.getBombardmentTarget(Math.floor(elapsedSec * 0.45));
      },
      (impactX, impactZ, blastRadius) => {
        onMortarImpact?.();
        const rSq = blastRadius * blastRadius;
        for (let r = 0; r < intruders.length; r++) {
          const u = intruders[r];
          if (u.state !== 'alive') continue;
          const dx = u.curX - impactX;
          const dz = u.curZ - impactZ;
          if (dx * dx + dz * dz <= rSq) {
            damageEnemy('raider', r, 120, dx, dz, 1.5);
          }
        }
        for (let g = 0; g < campGuards.length; g++) {
          const u = campGuards[g];
          if (u.state !== 'alive') continue;
          const dx = u.curX - impactX;
          const dz = u.curZ - impactZ;
          if (dx * dx + dz * dz <= rSq) {
            damageEnemy('guard', g, 120, dx, dz, 1.5);
          }
        }
        for (let l = 0; l < enemyLmgGunners.length; l++) {
          const u = enemyLmgGunners[l];
          if (u.state !== 'alive') continue;
          const dx = u.curX - impactX;
          const dz = u.curZ - impactZ;
          if (dx * dx + dz * dz <= rSq) {
            damageEnemy('lmg', l, 120, dx, dz, 1.5);
          }
        }
        for (let c = 0; c < enemyArtCrew.length; c++) {
          const u = enemyArtCrew[c];
          if (u.state !== 'alive') continue;
          const dx = u.curX - impactX;
          const dz = u.curZ - impactZ;
          if (dx * dx + dz * dz <= rSq) {
            damageEnemy('artcrew', c, 120, dx, dz, 1.5);
          }
        }
        enemyKills += enemyTankCompany.damageTanksInRadius(impactX, impactZ, blastRadius + 2.0, 165);
        enemyKills += ijaEliteCompany.damageUnitsInRadius(impactX, impactZ, blastRadius + 1.4, 145, 1.4);
        enemyKills += enemyAirNavySystem.damageShipsInRadius(impactX, impactZ, blastRadius + 2.6, 175);
        southEnemyCity.registerBombImpact(impactX, impactZ, blastRadius + 2.4, 0.28, true);
      },
      enemyAirHot,
      (fromX, fromY, fromZ) => {
        const planes = enemyAirNavySystem.getAirbornePlanes();
        let bestIdx = -1;
        let bestX = 0;
        let bestY = 0;
        let bestZ = 0;
        let bestD2 = Infinity;
        for (let p = 0; p < planes.length; p++) {
          const pl = planes[p];
          const dx = pl.x - fromX;
          const dy = pl.y - fromY;
          const dz = pl.z - fromZ;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestIdx = pl.idx;
            bestX = pl.x;
            bestY = pl.y;
            bestZ = pl.z;
          }
        }
        return bestIdx >= 0
          ? { idx: bestIdx, x: bestX, y: bestY, z: bestZ, dist: Math.sqrt(bestD2) }
          : null;
      },
      (idx, dmg) => {
        if (enemyAirNavySystem.damagePlane(idx, dmg)) {
          enemyKills += 1;
          onMortarImpact?.();
        }
      },
      () => onRifleShot?.(true),
    );
    const airbaseProgress = airbaseSystem.getAirbaseProgress();
    const bombersReady = airbaseSystem.areBombersReady();
    const bombersAirborne = airbaseSystem.getAirborneCount();

    // Advance Enemy Armored Tank Company (對面敵軍坦克連: 6輛戰車移動、砲塔追蹤、主砲齊射與戰損重生)
    enemyTankCompany.update(
      elapsedSec,
      dt,
      activeDefense,
      enemyOrder,
      enemyTanksAttack,
      enemyTargetPoint,
      isOnFire,
      (fromX, fromZ) => {
        let bestX = -1.5;
        let bestZ = nanjingForward ? njGateZ + 1.0 : 19.8;
        let bestD2 = Infinity;
        for (let r = 0; r < regularTroops.length; r++) {
          const s = regularTroops[r];
          if (!s.rig.root.visible || s.state !== 'alive') continue;
          const d2 = (s.curX - fromX) * (s.curX - fromX) + (s.curZ - fromZ) * (s.curZ - fromZ);
          if (d2 < bestD2) {
            bestD2 = d2;
            bestX = s.curX;
            bestZ = s.curZ;
          }
        }
        const policeUnitsNow = policeCompany.getUnitInfos();
        for (let p = 0; p < policeUnitsNow.length; p++) {
          const pu = policeUnitsNow[p];
          if (!pu.alive) continue;
          const d2 = (pu.x - fromX) * (pu.x - fromX) + (pu.z - fromZ) * (pu.z - fromZ);
          if (d2 < bestD2) {
            bestD2 = d2;
            bestX = pu.x;
            bestZ = pu.z;
          }
        }
        return { x: bestX, z: bestZ };
      },
      (impactX, impactZ, blastRadius) => {
        onMortarImpact?.();
        const rSq = blastRadius * blastRadius;
        for (let r = 0; r < regularTroops.length; r++) {
          const s = regularTroops[r];
          if (!s.rig.root.visible || s.state !== 'alive') continue;
          const dx = s.curX - impactX;
          const dz = s.curZ - impactZ;
          if (dx * dx + dz * dz <= rSq) {
            const wallElevScale = s.curY >= 4.0 ? 0.38 : 1.0;
            damageRegular(r, 68 * wallElevScale, dx || 0.2, dz || -0.6);
          }
        }
        policeCompany.damageUnitsInRadius(impactX, impactZ, blastRadius, 62);
        if (impactZ <= njGateZ + 9.5 && impactX >= -25.0 && impactX <= 22.0) {
          nanjingFortress.registerBombImpact(impactX, impactZ, blastRadius + 2.5, 0.2, true);
          nanjingFortress.registerWallImpact(impactX, 1.4 + Math.abs(Math.sin(elapsedSec * 5.3)) * 3.4, true);
          nanjingFortress.registerWallImpact(impactX - 0.65, 2.1 + Math.abs(Math.cos(elapsedSec * 7.1)) * 2.2, false);
          nanjingFortress.registerWallImpact(impactX + 0.65, 1.7 + Math.abs(Math.sin(elapsedSec * 6.4)) * 2.5, false);
          if (nanjingProgress >= 0.25 && Math.abs(impactX - -1.5) < 4.5 && impactZ <= njGateZ + 6.0) {
            nanjingFortress.registerGateSiegeDamage(0.24);
          }
        }
      },
      onEnemyCannonFire,
      worldColliders,
      worldColliderCount,
      (hitX, hitZ, dmg) => {
        onEnemyShot?.(true);
        for (let r = 0; r < regularTroops.length; r++) {
          const s = regularTroops[r];
          if (!s.rig.root.visible || s.state !== 'alive') continue;
          const dx = s.curX - hitX;
          const dz = s.curZ - hitZ;
          if (dx * dx + dz * dz <= 3.6) {
            const wallScale = s.curY >= 4.0 ? 0.5 : 1.0;
            damageRegular(r, Math.round(dmg * wallScale), dx || 0.2, dz || -0.3);
          }
        }
        policeCompany.damageUnitsInRadius(hitX, hitZ, 2.1, Math.round(dmg * 0.85));
        if (nanjingProgress >= 0.25 && hitZ <= njGateZ + 5.5 && Math.abs(hitX - -1.5) < 20.0) {
          nanjingFortress.registerWallImpact(hitX, 1.5 + Math.abs(Math.sin(elapsedSec * 7.4)) * 2.4, false);
          if (Math.abs(hitX - -1.5) < 4.5) {
            nanjingFortress.registerGateSiegeDamage(0.03);
          }
        }
      },
    );
    const enemyTanksAlive = enemyTankCompany.getAliveCount();

    // Advance Enemy Air Force (敵方空軍轟炸與掃射) & Enemy Navy Fleet (敵方海軍艦砲轟擊)
    enemyAirNavySystem.update(
      elapsedSec,
      dt,
      enemyOrder,
      enemyAirAttack,
      enemyNavyAttack,
      enemyTargetPoint,
      isOnFire,
      (fromX, fromZ) => {
        let bestX = -1.5;
        let bestZ = nanjingForward ? njGateZ + 2.0 : 18.0;
        let bestD2 = Infinity;
        for (let r = 0; r < regularTroops.length; r++) {
          const s = regularTroops[r];
          if (!s.rig.root.visible || s.state !== 'alive') continue;
          const d2 = (s.curX - fromX) * (s.curX - fromX) + (s.curZ - fromZ) * (s.curZ - fromZ);
          if (d2 < bestD2) {
            bestD2 = d2;
            bestX = s.curX;
            bestZ = s.curZ;
          }
        }
        const pUnits = policeCompany.getUnitInfos();
        for (let p = 0; p < pUnits.length; p++) {
          const pu = pUnits[p];
          if (!pu.alive) continue;
          const d2 = (pu.x - fromX) * (pu.x - fromX) + (pu.z - fromZ) * (pu.z - fromZ);
          if (d2 < bestD2) {
            bestD2 = d2;
            bestX = pu.x;
            bestZ = pu.z;
          }
        }
        return { x: bestX, z: bestZ };
      },
      (impactX, impactZ, blastRadius, dmg) => {
        onMortarImpact?.();
        const rSq = blastRadius * blastRadius;
        for (let r = 0; r < regularTroops.length; r++) {
          const s = regularTroops[r];
          if (!s.rig.root.visible || s.state !== 'alive') continue;
          const dx = s.curX - impactX;
          const dz = s.curZ - impactZ;
          if (dx * dx + dz * dz <= rSq) {
            const wallScale = s.curY >= 4.0 ? 0.55 : 1.0;
            damageRegular(r, Math.round(dmg * wallScale), dx || 0.2, dz || -0.4);
          }
        }
        policeCompany.damageUnitsInRadius(impactX, impactZ, blastRadius, Math.round(dmg * 0.9));
        for (let b = 0; b < buildingStates.length; b++) {
          const bs = buildingStates[b];
          const bdx = bs.target.centerX - impactX;
          const bdz = bs.target.centerZ - impactZ;
          if (bdx * bdx + bdz * bdz <= (blastRadius + 3.5) * (blastRadius + 3.5)) {
            bs.damage = Math.min(1, bs.damage + 0.16 * (1 - fortifyProgress * 0.5));
            bs.fireIntensity = Math.max(bs.fireIntensity, 0.78);
          }
        }
        if (impactZ <= njGateZ + 9.5 && impactX >= -25.0 && impactX <= 22.0) {
          nanjingFortress.registerBombImpact(impactX, impactZ, blastRadius + 2.5, 0.24, true);
          nanjingFortress.registerWallImpact(impactX, 2.8 + Math.abs(Math.sin(elapsedSec * 5.1)) * 2.2, true);
          if (nanjingProgress >= 0.25 && Math.abs(impactX - -1.5) < 4.8 && impactZ <= njGateZ + 6.5) {
            nanjingFortress.registerGateSiegeDamage(0.22);
          }
        }
      },
      (impactX, impactZ, blastRadius, dmg) => {
        onMortarImpact?.();
        const rSq = blastRadius * blastRadius;
        for (let r = 0; r < regularTroops.length; r++) {
          const s = regularTroops[r];
          if (!s.rig.root.visible || s.state !== 'alive') continue;
          const dx = s.curX - impactX;
          const dz = s.curZ - impactZ;
          if (dx * dx + dz * dz <= rSq) {
            const wallScale = s.curY >= 4.0 ? 0.42 : 1.0;
            damageRegular(r, Math.round(dmg * wallScale), dx || 0.4, dz || -0.2);
          }
        }
        policeCompany.damageUnitsInRadius(impactX, impactZ, blastRadius, Math.round(dmg * 0.85));
        if (impactZ <= njGateZ + 9.5 && impactX >= -25.0 && impactX <= 22.0) {
          nanjingFortress.registerBombImpact(impactX, impactZ, blastRadius + 2.5, 0.22, true);
          nanjingFortress.registerWallImpact(impactX, 1.8 + Math.abs(Math.cos(elapsedSec * 4.7)) * 2.8, true);
          if (nanjingProgress >= 0.25 && Math.abs(impactX - -1.5) < 4.8 && impactZ <= njGateZ + 6.5) {
            nanjingFortress.registerGateSiegeDamage(0.20);
          }
        }
      },
      onEnemyCannonFire,
      () => onEnemyShot?.(true),
      (fromX, fromY, fromZ) => {
        const craft = airbaseSystem.getAirborneAircraft();
        let bestIdx = -1;
        let bestX = 0;
        let bestY = 0;
        let bestZ = 0;
        let bestD2 = Infinity;
        for (let a = 0; a < craft.length; a++) {
          const pl = craft[a];
          const dx = pl.x - fromX;
          const dy = pl.y - fromY;
          const dz = pl.z - fromZ;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestIdx = pl.idx;
            bestX = pl.x;
            bestY = pl.y;
            bestZ = pl.z;
          }
        }
        return bestIdx >= 0
          ? { idx: bestIdx, x: bestX, y: bestY, z: bestZ, dist: Math.sqrt(bestD2) }
          : null;
      },
      (idx, dmg) => {
        if (airbaseSystem.damageAircraft(idx, dmg)) {
          onMortarImpact?.();
        }
      },
      () => onMortarImpact?.(),
      { centerX: -1.5, gateZ: njGateZ, progress: nanjingProgress },
    );
    const enemyShipsAlive = enemyAirNavySystem.getAliveShipCount();
    const enemyPlanesActive = enemyAirNavySystem.getActivePlaneCount();

    // Advance Independent Player-Controllable Police Company (獨立操控警察連 · 16名)
    policeCompany.update(
      elapsedSec,
      dt,
      activeDefense,
      isOnFire,
      njGateZ,
      nanjingProgress,
      nanjingFortress.getHqForecourtWorldZ(),
      policeControl,
      (fromX, fromZ) => {
        let bestD2 = Infinity;
        let found = false;
        for (let i = 0; i < intruders.length; i++) {
          const e = intruders[i];
          if (!e.rig.root.visible || e.state !== 'alive') continue;
          const d2 = (e.curX - fromX) * (e.curX - fromX) + (e.curZ - fromZ) * (e.curZ - fromZ);
          if (d2 < bestD2) {
            bestD2 = d2;
            _policeTargetScratch.kind = 'raider';
            _policeTargetScratch.idx = i;
            _policeTargetScratch.x = e.curX;
            _policeTargetScratch.z = e.curZ;
            found = true;
          }
        }
        for (let g = 0; g < campGuards.length; g++) {
          const e = campGuards[g];
          if (!e.rig.root.visible || e.state !== 'alive') continue;
          const d2 = (e.curX - fromX) * (e.curX - fromX) + (e.curZ - fromZ) * (e.curZ - fromZ);
          if (d2 < bestD2) {
            bestD2 = d2;
            _policeTargetScratch.kind = 'guard';
            _policeTargetScratch.idx = g;
            _policeTargetScratch.x = e.curX;
            _policeTargetScratch.z = e.curZ;
            found = true;
          }
        }
        const tankTarget = enemyTankCompany.findNearestAliveTank(fromX, fromZ);
        if (tankTarget) {
          const td2 = tankTarget.dist * tankTarget.dist;
          if (td2 < bestD2) {
            bestD2 = td2;
            _policeTargetScratch.kind = 'tank';
            _policeTargetScratch.idx = tankTarget.idx;
            _policeTargetScratch.x = tankTarget.x;
            _policeTargetScratch.z = tankTarget.z;
            found = true;
          }
        }
        const ijaNear = ijaEliteCompany.findNearestAliveUnit(fromX, fromZ);
        if (ijaNear) {
          const id2 = ijaNear.dist * ijaNear.dist;
          if (id2 < bestD2) {
            bestD2 = id2;
            _policeTargetScratch.kind = 'ija';
            _policeTargetScratch.idx = ijaNear.idx;
            _policeTargetScratch.x = ijaNear.x;
            _policeTargetScratch.z = ijaNear.z;
            found = true;
          }
        }
        if (!found) return null;
        _policeTargetScratch.dist = Math.sqrt(bestD2);
        return _policeTargetScratch;
      },
      (kind, idx, dmg, dirX, dirZ) => {
        const dist = Math.hypot(dirX, dirZ);
        if (!rollFriendlyHit(elapsedSec * 97 + idx * 13.7 + dmg, dist, 0.46, false)) {
          return;
        }
        if (kind === 'tank') {
          const tks = enemyTankCompany.getTankUnits();
          const tu = tks[idx];
          if (tu && tu.alive) {
            enemyKills += enemyTankCompany.damageTanksInRadius(tu.x, tu.z, 2.4, dmg);
          }
        } else if (kind === 'ija') {
          const killed = ijaEliteCompany.damageUnit(idx, dmg, dirX, dirZ, 0);
          if (killed) {
            enemyKills += 1;
            onHitFlesh?.(true);
          } else {
            onHitFlesh?.(false);
          }
        } else {
          damageEnemy(kind, idx, dmg, dirX, dirZ, 0);
        }
      },
      () => onRifleShot?.(false),
      flashlightActive,
      worldColliders,
      worldColliderCount,
      !njGateSealed,
    );
    const policeAlive = policeCompany.getAliveCount();

    // Advance Well-Equipped IJA Elite Detachment (日軍精銳中隊 · 14名：軍刀軍官、99式輕機槍、89式擲彈筒與三八式刺刀步兵)
    ijaEliteCompany.update(
      elapsedSec,
      dt,
      activeDefense,
      enemyOrder,
      ijaAttack,
      enemyTargetPoint,
      isOnFire,
      (fromX, fromZ) => {
        let bestD2 = Infinity;
        let found = false;
        for (let r = 0; r < regularTroops.length; r++) {
          const s = regularTroops[r];
          if (!s.rig.root.visible || s.state !== 'alive') continue;
          const d2 = (s.curX - fromX) * (s.curX - fromX) + (s.curZ - fromZ) * (s.curZ - fromZ);
          if (d2 < bestD2) {
            bestD2 = d2;
            _ijaTargetScratch.kind = 'regular';
            _ijaTargetScratch.idx = r;
            _ijaTargetScratch.x = s.curX;
            _ijaTargetScratch.z = s.curZ;
            found = true;
          }
        }
        const pUnits = policeCompany.getUnitInfos();
        for (let p = 0; p < pUnits.length; p++) {
          const pu = pUnits[p];
          if (!pu.alive) continue;
          const d2 = (pu.x - fromX) * (pu.x - fromX) + (pu.z - fromZ) * (pu.z - fromZ);
          if (d2 < bestD2) {
            bestD2 = d2;
            _ijaTargetScratch.kind = 'police';
            _ijaTargetScratch.idx = p;
            _ijaTargetScratch.x = pu.x;
            _ijaTargetScratch.z = pu.z;
            found = true;
          }
        }
        if (!found) return null;
        _ijaTargetScratch.dist = Math.sqrt(bestD2);
        return _ijaTargetScratch;
      },
      (kind, idx, dmg, dirX, dirZ) => {
        if (kind === 'regular') {
          damageRegular(idx, dmg, dirX, dirZ);
        } else {
          policeCompany.damageUnit(idx, dmg);
        }
      },
      (impactX, impactZ, blastRadius, dmg) => {
        const rSq = blastRadius * blastRadius;
        for (let r = 0; r < regularTroops.length; r++) {
          const s = regularTroops[r];
          if (!s.rig.root.visible || s.state !== 'alive') continue;
          const dx = s.curX - impactX;
          const dz = s.curZ - impactZ;
          if (dx * dx + dz * dz <= rSq) {
            const wallElevScale = s.curY >= 4.0 ? 0.35 : 1.0;
            damageRegular(r, dmg * wallElevScale, dx || 0.2, dz || -0.5);
          }
        }
        policeCompany.damageUnitsInRadius(impactX, impactZ, blastRadius, dmg);
        if (impactZ <= njGateZ + 8.5 && impactX >= -24.0 && impactX <= 21.0) {
          nanjingFortress.registerBombImpact(impactX, impactZ, blastRadius + 1.5, 0.11, false);
          nanjingFortress.registerWallImpact(impactX, 1.6 + Math.abs(Math.sin(elapsedSec * 4.7)) * 3.6, true);
          nanjingFortress.registerWallImpact(impactX + 0.5, 3.1, false);
        }
      },
      (isAuto) => {
        onEnemyShot?.(isAuto);
        if (nanjingProgress >= 0.22 && (activeDefense || ijaAttack)) {
          // IJA rifles & Type 99 LMGs pepper the Nanjing City Wall during assaults
          const wallSpanX = -1.5 + Math.sin(elapsedSec * 19.7 + (isAuto ? 1.3 : 4.1)) * 16.5;
          const wallY = 1.1 + Math.abs(Math.cos(elapsedSec * 27.3)) * 4.4;
          nanjingFortress.registerWallImpact(wallSpanX, wallY, false);
        }
      },
      onMortarImpact,
      flashlightActive,
      NANJING_BASE_GATE_Z + njShiftZ,
      nanjingProgress,
      worldColliders,
      worldColliderCount,
      (dmg) => nanjingFortress.registerGateSiegeDamage(dmg),
    );
    const ijaAlive = ijaEliteCompany.getAliveCount();

    // Advance Nationalist Army Field Hospital & 4 Active Battlefield Medics (抬屍體進戰地醫院治療 + 現場救治傷兵!)
    fieldHospital.update(
      elapsedSec,
      dt,
      isOnFire,
      medicSurgeNonce,
      (fromX, fromZ, isClaimed) => {
        let bestScore = Infinity;
        let found = false;
        // Scan Regular Army troops (including Mobile LMG gunners) — strongly prioritize fallen corpses for stretcher evacuation!
        for (let r = 0; r < regularTroops.length; r++) {
          const s = regularTroops[r];
          if (!s.rig.root.visible || s.beingEvacuated) continue;
          if (s.state === 'alive' && s.hp >= s.maxHp - 2) continue;
          if (isClaimed('regular', r)) continue;
          const dist = Math.hypot(s.curX - fromX, s.curZ - fromZ);
          const score = dist + (s.state === 'dead' ? -18.0 : 0);
          if (score < bestScore) {
            bestScore = score;
            _patientQueryScratch.kind = 'regular';
            _patientQueryScratch.idx = r;
            _patientQueryScratch.x = s.curX;
            _patientQueryScratch.z = s.curZ;
            _patientQueryScratch.hp = s.hp;
            _patientQueryScratch.maxHp = s.maxHp;
            _patientQueryScratch.alive = s.state === 'alive';
            _patientQueryScratch.dist = dist;
            found = true;
          }
        }
        // Scan Police Company officers too!
        const pUnits = policeCompany.getUnitInfos();
        for (let p = 0; p < pUnits.length; p++) {
          const pu = pUnits[p];
          if (pu.alive && pu.hp >= pu.maxHp - 2) continue;
          if (isClaimed('police', p)) continue;
          const dist = Math.hypot(pu.x - fromX, pu.z - fromZ);
          const score = dist + (!pu.alive ? -18.0 : 0);
          if (score < bestScore) {
            bestScore = score;
            _patientQueryScratch.kind = 'police';
            _patientQueryScratch.idx = p;
            _patientQueryScratch.x = pu.x;
            _patientQueryScratch.z = pu.z;
            _patientQueryScratch.hp = pu.hp;
            _patientQueryScratch.maxHp = pu.maxHp;
            _patientQueryScratch.alive = pu.alive;
            _patientQueryScratch.dist = dist;
            found = true;
          }
        }
        return found ? _patientQueryScratch : null;
      },
      (kind, idx, out) => {
        if (kind === 'regular') {
          if (idx < 0 || idx >= regularTroops.length) return false;
          const s = regularTroops[idx];
          if (!s.rig.root.visible && !s.beingEvacuated) return false;
          out.x = s.curX;
          out.z = s.curZ;
          out.hp = s.hp;
          out.maxHp = s.maxHp;
          out.alive = s.state === 'alive';
          return true;
        }
        const pUnits = policeCompany.getUnitInfos();
        if (idx < 0 || idx >= pUnits.length) return false;
        const pu = pUnits[idx];
        out.x = pu.x;
        out.z = pu.z;
        out.hp = pu.hp;
        out.maxHp = pu.maxHp;
        out.alive = pu.alive;
        return true;
      },
      (kind, idx, carried) => {
        if (kind === 'regular') {
          if (idx < 0 || idx >= regularTroops.length) return;
          const s = regularTroops[idx];
          s.beingEvacuated = carried;
          if (carried) {
            s.rig.root.visible = false;
            if (s.poolIdx >= 0) {
              bloodPools[s.poolIdx].fading = true;
              s.poolIdx = -1;
            }
          } else {
            s.rig.root.visible = true;
          }
          return;
        }
        policeCompany.setUnitEvacuated(idx, carried);
      },
      (kind, idx, healAmount, allowRevive, respawnX, respawnZ) => {
        if (kind === 'regular') {
          if (idx < 0 || idx >= regularTroops.length) return false;
          const s = regularTroops[idx];
          if (!s.rig.root.visible && !s.beingEvacuated) return false;
          if (s.state === 'dead') {
            if (!allowRevive) return false;
            s.state = 'alive';
            s.beingEvacuated = false;
            s.rig.root.visible = true;
            s.hp = Math.min(s.maxHp, Math.max(Math.round(s.maxHp * 0.95), healAmount));
            s.deathTimer = 0;
            s.fallT = 0;
            if (s.poolIdx >= 0) {
              bloodPools[s.poolIdx].fading = true;
              s.poolIdx = -1;
            }
            if (respawnX !== undefined && respawnZ !== undefined) {
              s.curX = respawnX;
              s.curZ = respawnZ;
              s.curY = s.baseY;
              s.curYaw = Math.PI * 0.5;
              s.rig.root.position.set(s.curX, s.curY, s.curZ);
            }
            s.rig.root.rotation.set(0, s.curYaw, 0);
            s.rig.leftArm.rotation.set(0, 0, 0);
            s.rig.rightArm.rotation.set(0, 0, 0);
            if (s.rig.root.children[0]) s.rig.root.children[0].visible = true;
            return true;
          }
          if (s.hp >= s.maxHp) return false;
          s.hp = Math.min(s.maxHp, s.hp + healAmount);
          return true;
        }
        return policeCompany.healUnit(idx, healAmount, allowRevive, respawnX, respawnZ);
      },
      (centerX, centerZ, radius, healHp) => {
        const rSq = radius * radius;
        for (let r = 0; r < regularTroops.length; r++) {
          const s = regularTroops[r];
          if (!s.rig.root.visible || s.state !== 'alive' || s.hp >= s.maxHp) continue;
          const dx = s.curX - centerX;
          const dz = s.curZ - centerZ;
          if (dx * dx + dz * dz <= rSq) {
            s.hp = Math.min(s.maxHp, s.hp + healHp);
          }
        }
        const pUnits = policeCompany.getUnitInfos();
        for (let p = 0; p < pUnits.length; p++) {
          const pu = pUnits[p];
          if (!pu.alive || pu.hp >= pu.maxHp) continue;
          const dx = pu.x - centerX;
          const dz = pu.z - centerZ;
          if (dx * dx + dz * dz <= rSq) {
            policeCompany.healUnit(p, healHp, false);
          }
        }
      },
      njGateZ,
      nanjingProgress,
      !nanjingForward,
      !njGateSealed,
      worldColliders,
      worldColliderCount,
    );
    const hospitalRescues = fieldHospital.getRescueCount();
    const nanjingCivilians = nanjingFortress.getCivilianCount();

    // Verlet cloth physics on regimental & South Small City banners + lantern flicker
    updateHoistedFlagWave(flagMesh, garrisonFlagCloth, elapsedSec, 0.4, {
      dt,
      windSpeed: 5.4,
      amplitude: 0.13,
      swayAmp: 0.09,
    });
    updateHoistedFlagWave(nraFlagMesh, garrisonNraFlagCloth, elapsedSec, 1.35, {
      dt,
      windSpeed: 5.5,
      amplitude: 0.13,
      swayAmp: 0.09,
    });
    southEnemyCity.update(elapsedSec, dt, flashlightActive);

    // Update optional tactical rally / full-army control marker on ground
    const markerPos =
      armyDirectActive && !isOnFire
        ? { x: squadCtrlX, z: squadCtrlZ }
        : rallyPoint && !isOnFire
          ? rallyPoint
          : null;
    if (markerPos) {
      rallyMarker.visible = true;
      rallyMarker.position.set(markerPos.x, 0.02, markerPos.z);
      rallyDiamond.rotation.y = elapsedSec * 2.4;
      rallyDiamond.position.y = 0.78 + Math.sin(elapsedSec * 3.8) * 0.1;
      const pulse = 0.94 + Math.sin(elapsedSec * 4.5) * 0.08;
      rallyRing.scale.set(pulse, 1, pulse);
    } else {
      rallyMarker.visible = false;
    }

    // Update dark crimson enemy invasion target marker on ground
    if (enemyTargetPoint && !isOnFire) {
      enemyTargetMarker.visible = true;
      enemyTargetMarker.position.set(enemyTargetPoint.x, 0.02, enemyTargetPoint.z);
      enemyTargetDiamond.rotation.y = -elapsedSec * 2.8;
      enemyTargetDiamond.position.y = 0.84 + Math.sin(elapsedSec * 4.4) * 0.12;
      const ePulse = 0.92 + Math.sin(elapsedSec * 5.2) * 0.1;
      enemyTargetRing.scale.set(ePulse, 1, ePulse);
    } else {
      enemyTargetMarker.visible = false;
    }

    // Player-triggered instant enemy tent wave spawn
    if (enemySpawnNonce > lastEnemySpawnNonce) {
      lastEnemySpawnNonce = enemySpawnNonce;
      ijaEliteCompany.respawnAll();
      for (let i = 0; i < intruders.length; i++) {
        const intr = intruders[i];
        if (intr.state === 'dead' || !intr.rig.root.visible) {
          intr.state = 'alive';
          intr.hp = intr.maxHp;
          intr.corpseTimer = 0;
          intr.velX = 0;
          intr.velY = 0;
          intr.velZ = 0;
          intr.fallT = 0;
          intr.curX = intr.spawnX;
          intr.curY = 0.02;
          intr.curZ = intr.spawnZ;
          intr.curYaw = Math.PI;
          intr.lastShotCycle = -1;
          intr.shotDealt = false;
          if (intr.poolIdx >= 0) {
            bloodPools[intr.poolIdx].fading = true;
            intr.poolIdx = -1;
          }
          intr.rig.root.rotation.set(0, Math.PI, 0);
          intr.rig.leftArm.rotation.set(0, 0, 0);
          intr.rig.rightArm.rotation.set(0, 0, 0);
          if (intr.rig.root.children[0]) intr.rig.root.children[0].visible = true;
        }
      }
    }

    // Player-triggered craftsman emergency repair boost (2.2x faster for 18s)
    if (repairDispatchNonce > lastRepairDispatchNonce) {
      lastRepairDispatchNonce = repairDispatchNonce;
      repairBoostTimer = 18.0;
      nanjingFortress.boostCityRepair();
    }
    if (repairBoostTimer > 0) {
      repairBoostTimer = Math.max(0, repairBoostTimer - dt);
    }

    // Player-triggered friendly Hutong Market field artillery immediate salvo (or Chiang's Artillery Strike)
    let triggerFriendlySalvo = Boolean(
      friendlyArtControl && friendlyArtControl.fireNonce > lastFriendlyArtilleryNonce,
    );
    if (triggerFriendlySalvo && friendlyArtControl) {
      lastFriendlyArtilleryNonce = friendlyArtControl.fireNonce;
    }

    // Player-triggered instant friendly Regular Army wave surge (trained troops emerge from Supreme Headquarters 總司令部 when Zhonghua Gate is open or garrisoned inside Nanjing!)
    const spawnFromHq = armyOrder === 'nanjing' || !njGateSealed;
    if (friendlySpawnNonce > lastFriendlySpawnNonce) {
      lastFriendlySpawnNonce = friendlySpawnNonce;
      friendlyWaveBoostTimer = 26.0;
      for (let r = 0; r < regularTroops.length; r++) {
        const s = regularTroops[r];
        if (s.state === 'dead' || !s.rig.root.visible) {
          resolveFriendlySpawnPos(r, spawnFromHq, njGateZ, _spawnPosOut);
          s.state = 'alive';
          s.maxHp = s.baseMaxHp;
          s.hp = s.maxHp;
          s.deathTimer = 0;
          s.fallT = 0;
          s.curX = _spawnPosOut.x;
          s.curY = spawnFromHq ? 0.28 : s.baseY;
          s.curZ = _spawnPosOut.z;
          s.curYaw = 0;
          s.lastShotCycle = -1;
          if (s.poolIdx >= 0) {
            bloodPools[s.poolIdx].fading = true;
            s.poolIdx = -1;
          }
          s.rig.root.visible = true;
          s.rig.root.position.set(s.curX, s.curY, s.curZ);
          s.rig.root.rotation.set(0, 0, 0);
          s.rig.leftArm.rotation.set(0, 0, 0);
          s.rig.rightArm.rotation.set(0, 0, 0);
          if (s.rig.root.children[0]) s.rig.root.children[0].visible = true;
        }
      }
    }
    if (friendlyWaveBoostTimer > 0) {
      friendlyWaveBoostTimer = Math.max(0, friendlyWaveBoostTimer - dt);
    }
    const friendlySurgeActive =
      !isOnFire &&
      (friendlyContinuousSpawn || armyOrder === 'surge' || friendlyWaveBoostTimer > 0);

    // Nonstop continuous KMT troop spawning stream (trained soldiers march out from Supreme Headquarters 總司令部!)
    if (friendlySurgeActive) {
      friendlyContinuousSpawnTimer += dt;
      if (friendlyContinuousSpawnTimer >= 0.45) {
        friendlyContinuousSpawnTimer = 0;
        for (let r = 0; r < regularTroops.length; r++) {
          const s = regularTroops[r];
          if (!s.rig.root.visible || (s.state === 'dead' && s.deathTimer >= 0.55)) {
            resolveFriendlySpawnPos(r, spawnFromHq, njGateZ, _spawnPosOut);
            s.state = 'alive';
            s.maxHp = s.baseMaxHp;
            s.hp = s.maxHp;
            s.deathTimer = 0;
            s.fallT = 0;
            s.curX = _spawnPosOut.x;
            s.curY = spawnFromHq ? 0.28 : s.baseY;
            s.curZ = _spawnPosOut.z;
            s.curYaw = 0;
            s.lastShotCycle = -1;
            if (s.poolIdx >= 0) {
              bloodPools[s.poolIdx].fading = true;
              s.poolIdx = -1;
            }
            s.rig.root.visible = true;
            s.rig.root.position.set(s.curX, s.curY, s.curZ);
            s.rig.root.rotation.set(0, 0, 0);
            s.rig.leftArm.rotation.set(0, 0, 0);
            s.rig.rightArm.rotation.set(0, 0, 0);
            if (s.rig.root.children[0]) s.rig.root.children[0].visible = true;
            break; // Stream soldiers out steadily one-by-one every 0.45s!
          }
        }
      }
    } else {
      friendlyContinuousSpawnTimer = 0;
    }

    // Player-triggered selective Siheyuan building self-destruct detonation!
    if (detonateRequest && detonateRequest.nonce > lastDetonateNonce) {
      lastDetonateNonce = detonateRequest.nonce;
      let detonatedAny = false;
      for (let b = 0; b < buildingStates.length; b++) {
        const bs = buildingStates[b];
        if (detonateRequest.id !== 'all' && bs.target.id !== detonateRequest.id) continue;
        detonatedAny = true;
        bs.damage = 1.0;
        bs.fireIntensity = 1.0;

        // Dual massive fireball explosions on the detonated hall
        for (let ex = 0; ex < 2; ex++) {
          const bSlot = mortarBlasts[nextBlastSlot % MAX_BLAST_SLOTS];
          nextBlastSlot += 1;
          bSlot.active = true;
          bSlot.startTime = elapsedSec;
          bSlot.root.position.set(
            bs.target.centerX + (ex === 0 ? -1.1 : 1.1),
            Math.max(0.6, bs.target.roofY * 0.48),
            bs.target.centerZ + (ex === 0 ? 0.65 : -0.65),
          );
          bSlot.root.visible = true;
        }

        // Scorched-earth 11.5m demolition shockwave blasts nearby invading enemies sky-high
        const DET_R = 11.5;
        for (let r = 0; r < intruders.length; r++) {
          const e = intruders[r];
          if (!e.rig.root.visible || e.state !== 'alive') continue;
          const bdx = e.curX - bs.target.centerX;
          const bdz = e.curZ - bs.target.centerZ;
          const d = Math.hypot(bdx, bdz);
          if (d < DET_R) {
            const pwr = Math.max(0.35, 1.35 * (1 - d / (DET_R + 0.8)));
            damageEnemy('raider', r, Math.round(240 * pwr), bdx || 0.4, bdz || 0.8, pwr);
          }
        }
      }
      if (detonatedAny) {
        onEnemyCannonFire?.();
        onMortarImpact?.();
      }
    }

    // =====================================================================
    // 0A. PLAYER-CONTROLLABLE GENERALISSIMO CHIANG KAI-SHEK (蔣中正操控系統)
    // =====================================================================
    const chiangActive = Boolean(chiangControl?.active);
    const chiangFp = Boolean(chiangActive && chiangControl?.firstPerson);
    chiang.rig.root.visible = !chiangFp;
    chiang.auraGroup.visible = chiangActive && !chiangFp;
    if (chiangActive && !chiangFp) {
      chiang.auraOuterRing.rotation.z = elapsedSec * 1.15;
      chiang.auraStar.rotation.y = cameraYaw - chiangYaw;
      chiang.auraStar.position.y = 2.38 + Math.sin(elapsedSec * 3.6) * 0.08;
    }

    const hqForecourtZ = nanjingFortress.getHqForecourtWorldZ();
    if (chiangControl && chiangControl.resetNonce > lastChiangResetNonce) {
      lastChiangResetNonce = chiangControl.resetNonce;
      chiangX = NANJING_CENTER_X;
      chiangY = 0.02;
      chiangVelY = 0;
      chiangZ = hqForecourtZ;
      chiangStationedAtHq = true;
      chiangYaw = 0;
    }

    if (chiangActive && chiangControl && (chiangControl.jumpNonce ?? 0) > lastChiangJumpNonce) {
      lastChiangJumpNonce = chiangControl.jumpNonce ?? 0;
      chiangJumpBufferTimer = 0.14;
    }
    chiangJumpBufferTimer = Math.max(0, chiangJumpBufferTimer - dt);

    const chiangWeapon: ChiangWeaponType = chiangControl?.weapon ?? 'c96';
    const chiangIsDeagle = chiangWeapon === 'deagle';
    const chiangIsBenelliM4 = chiangWeapon === 'benelli_m4';
    const chiangIsAk = chiangWeapon === 'ak47';
    const chiangIsSovietAk = chiangWeapon === 'soviet_ak47';
    const chiangIsHuochong = chiangWeapon === 'huochong';
    const chiangIsSten = chiangWeapon === 'sten';
    const chiangIsGlock = chiangWeapon === 'glock18';
    const chiangIsPpsh = chiangWeapon === 'ppsh';
    const chiangIsMp40 = chiangWeapon === 'mp40';
    const chiangIsType73 = chiangWeapon === 'type73';
    const chiangIsTwoHanded =
      chiangIsBenelliM4 ||
      chiangIsAk ||
      chiangIsSovietAk ||
      chiangIsHuochong ||
      chiangIsSten ||
      chiangIsPpsh ||
      chiangIsMp40 ||
      chiangIsType73;
    chiang.pistolGroup.visible = chiangWeapon === 'c96';
    chiang.deagleGroup.visible = chiangIsDeagle;
    chiang.benelliM4Group.visible = chiangIsBenelliM4;
    chiang.ak47Group.visible = chiangIsAk;
    chiang.sovietAk47Group.visible = chiangIsSovietAk;
    chiang.huochongGroup.visible = chiangIsHuochong;
    chiang.stenGroup.visible = chiangIsSten;
    chiang.glock18Group.visible = chiangIsGlock;
    chiang.ppshGroup.visible = chiangIsPpsh;
    chiang.mp40Group.visible = chiangIsMp40;
    chiang.type73Group.visible = chiangIsType73;
    const chiangHoldFlag = chiangControl?.holdFlag ?? true;
    chiang.saberGroup.visible = (!chiangIsTwoHanded && !chiangHoldFlag) || chiangRallyAnimTimer > 0;
    chiang.nraFlagGroup.visible = chiangHoldFlag && !chiangFp;

    const chiangShoeId: ChiangShoeId = chiangControl?.shoe ?? 'officer_black_boot';
    const chiangShoeSpec = SHOE_BY_ID[chiangShoeId] ?? SHOE_BY_ID.officer_black_boot;
    chiang.applyShoeStyle(chiangShoeId);

    const chiangReloading = Boolean(chiangControl?.reloading);
    if (chiangReloading) {
      if (!chiangReloadingPrev) {
        chiangReloadProgress = 0;
      }
      const reloadDur =
        chiangIsPpsh
          ? 2.05
          : chiangIsHuochong
            ? 1.9
            : chiangIsType73
              ? 1.85
              : chiangIsSovietAk
                ? 1.75
                : chiangIsAk
                  ? 1.65
                  : chiangIsSten || chiangIsMp40
                    ? 1.5
                    : chiangIsDeagle
                      ? 1.45
                      : chiangIsGlock
                        ? 1.2
                        : 1.25;
      chiangReloadProgress = Math.min(1, chiangReloadProgress + dt / reloadDur);
    } else {
      chiangReloadProgress = 0;
    }
    chiangReloadingPrev = chiangReloading;
    const chiangFireHeld = !chiangReloading && Boolean(chiangControl?.fireHeld);
    if (lastChiangFireHeld && !chiangFireHeld) {
      // Stop firing immediately the instant the player releases the trigger!
      chiangBurstLeft = 0;
    }
    lastChiangFireHeld = chiangFireHeld;

    if (chiangControl && chiangControl.fireNonce > lastChiangFireNonce) {
      lastChiangFireNonce = chiangControl.fireNonce;
      if (!chiangFireHeld) {
        chiangBurstLeft = Math.max(chiangBurstLeft, 1);
      }
      if (chiangNextShotTime < elapsedSec) {
        chiangNextShotTime = elapsedSec;
      }
    }
    if (chiangFireHeld && chiangNextShotTime < elapsedSec) {
      chiangNextShotTime = elapsedSec;
    }

    if (chiangControl && chiangControl.rallyNonce > lastChiangRallyNonce) {
      lastChiangRallyNonce = chiangControl.rallyNonce;
      chiangRallyAnimTimer = 1.65;
      chiangRallyWaveAge = 0;
      chiangAuraBuffTimer = 14.0;
      friendlyWaveBoostTimer = Math.max(friendlyWaveBoostTimer, 24.0);
      // Heal all living Regular Army soldiers to 100% HP & surge reinforcements from Supreme HQ (總司令部)
      for (let r = 0; r < regularTroops.length; r++) {
        const s = regularTroops[r];
        if (s.state === 'alive' && s.rig.root.visible) {
          s.hp = s.maxHp;
        } else {
          resolveFriendlySpawnPos(r, spawnFromHq, njGateZ, _spawnPosOut);
          s.state = 'alive';
          s.maxHp = s.baseMaxHp;
          s.hp = s.maxHp;
          s.deathTimer = 0;
          s.fallT = 0;
          s.curX = _spawnPosOut.x;
          s.curY = spawnFromHq ? 0.28 : s.baseY;
          s.curZ = _spawnPosOut.z;
          s.curYaw = 0;
          s.lastShotCycle = -1;
          if (s.poolIdx >= 0) {
            bloodPools[s.poolIdx].fading = true;
            s.poolIdx = -1;
          }
          s.rig.root.visible = true;
          s.rig.root.position.set(s.curX, s.curY, s.curZ);
          s.rig.root.rotation.set(0, 0, 0);
          s.rig.leftArm.rotation.set(0, 0, 0);
          s.rig.rightArm.rotation.set(0, 0, 0);
          if (s.rig.root.children[0]) s.rig.root.children[0].visible = true;
        }
      }
    }

    const chiangShooterAim = Boolean(chiangActive && typeof chiangControl?.aimYaw === 'number');
    const chiangAimYaw =
      chiangShooterAim && typeof chiangControl?.aimYaw === 'number' ? chiangControl.aimYaw : chiangYaw;
    const chiangAimPitch =
      chiangShooterAim && typeof chiangControl?.aimPitch === 'number' ? chiangControl.aimPitch : -0.02;

    if (chiangControl && chiangControl.strikeNonce > lastChiangStrikeNonce) {
      lastChiangStrikeNonce = chiangControl.strikeNonce;
      chiangStrikeAnimTimer = 1.15;
      const strikeEnemy = findNearestLivingEnemy(chiangX, chiangZ, true);
      if (chiangFp) {
        chiangStrikeTargetX = THREE.MathUtils.clamp(chiangX + Math.sin(chiangAimYaw) * 18, -32, 32);
        chiangStrikeTargetZ = THREE.MathUtils.clamp(chiangZ + Math.cos(chiangAimYaw) * 18, -18, 58);
      } else if (strikeEnemy) {
        chiangStrikeTargetX = strikeEnemy.unit.curX;
        chiangStrikeTargetZ = strikeEnemy.unit.curZ;
      } else {
        chiangStrikeTargetX = THREE.MathUtils.clamp(chiangX + Math.sin(chiangYaw) * 14, -32, 32);
        chiangStrikeTargetZ = THREE.MathUtils.clamp(chiangZ + Math.cos(chiangYaw) * 14, -18, 58);
      }
      chiangStrikeOverrideTimer = 2.6;
      triggerFriendlySalvo = true;
      queuedSalvoCount = 3;
      if (nextMortarFireTime < elapsedSec) {
        nextMortarFireTime = elapsedSec;
      }
    }

    chiangFlashTimer = Math.max(0, chiangFlashTimer - dt);
    chiangRallyAnimTimer = Math.max(0, chiangRallyAnimTimer - dt);
    chiangStrikeAnimTimer = Math.max(0, chiangStrikeAnimTimer - dt);
    chiangAuraBuffTimer = Math.max(0, chiangAuraBuffTimer - dt);
    chiangAutoFireCooldown = Math.max(0, chiangAutoFireCooldown - dt);
    chiangStrikeOverrideTimer = Math.max(0, chiangStrikeOverrideTimer - dt);

    // Passive leadership aura: heal nearby friendly Regular Army soldiers slowly
    if (chiangAuraBuffTimer > 0 || chiangActive) {
      for (let r = 0; r < regularTroops.length; r++) {
        const s = regularTroops[r];
        if (!s.rig.root.visible || s.state !== 'alive') continue;
        const d2 = (s.curX - chiangX) * (s.curX - chiangX) + (s.curZ - chiangZ) * (s.curZ - chiangZ);
        if (d2 < 81 && s.hp < s.maxHp) {
          s.hp = Math.min(s.maxHp, s.hp + (chiangAuraBuffTimer > 0 ? 18 : 6) * dt);
        }
      }
    }

    // Movement: WASD/Arrows relative direction OR click-to-move destination
    let chiangMoving = false;
    let chiangSprinting = false;
    if (chiangActive && chiangControl) {
      const kLen = Math.hypot(chiangControl.moveX, chiangControl.moveZ);
      if (kLen > 0.05) {
        chiangStationedAtHq = false;
        chiangSprinting = chiangControl.sprint;
        const spd = (chiangSprinting ? 8.6 : 5.4) * chiangShoeSpec.speedMul;
        const nx = chiangControl.moveX / kLen;
        const nz = chiangControl.moveZ / kLen;
        chiangX = THREE.MathUtils.clamp(chiangX + nx * spd * dt, -36, 36);
        chiangZ = THREE.MathUtils.clamp(chiangZ + nz * spd * dt, -84, 45);
        if (!chiangShooterAim) {
          chiangYaw = lerpAngle(chiangYaw, Math.atan2(nx, nz), 1 - Math.exp(-12 * dt));
        }
        chiangMoving = true;
      } else if (!chiangShooterAim && chiangControl.clickMoveTarget) {
        chiangStationedAtHq = false;
        let goalX = chiangControl.clickMoveTarget.x;
        let goalZ = chiangControl.clickMoveTarget.z;
        if (chiangY < 2.0) {
          computeNanjingGateWaypoint(
            chiangX,
            chiangZ,
            goalX,
            goalZ,
            njGateZ,
            nanjingProgress,
            _wpOut,
            !nanjingForward,
            !njGateSealed,
          );
          goalX = _wpOut.x;
          goalZ = _wpOut.z;
        }
        const dxC = goalX - chiangX;
        const dzC = goalZ - chiangZ;
        const distC = Math.hypot(dxC, dzC);
        if (distC > 0.35) {
          chiangSprinting = distC > 6.0;
          const spd = (chiangSprinting ? 7.6 : 5.2) * chiangShoeSpec.speedMul;
          const step = Math.min(distC, spd * dt);
          chiangX = THREE.MathUtils.clamp(chiangX + (dxC / distC) * step, -36, 36);
          chiangZ = THREE.MathUtils.clamp(chiangZ + (dzC / distC) * step, -84, 45);
          chiangYaw = lerpAngle(chiangYaw, Math.atan2(dxC, dzC), 1 - Math.exp(-11 * dt));
          chiangMoving = true;
        }
      }
    }

    if (chiangShooterAim && typeof chiangControl?.aimYaw === 'number') {
      chiangYaw = chiangControl.aimYaw;
    }
    chiangLastMoving = chiangMoving;
    chiangLastSprinting = chiangSprinting;

    // Keep Generalissimo smoothly synchronized with the Supreme HQ inside Nanjing City while stationed there
    let chiangGroundY = 0.02;
    if (chiangStationedAtHq) {
      chiangX = NANJING_CENTER_X;
      chiangZ = hqForecourtZ;
      chiangY = 0.02;
      chiangVelY = 0;
      if (!chiangActive && !activeDefense) {
        chiangYaw = lerpAngle(chiangYaw, Math.sin(elapsedSec * 0.42) * 0.25, 1 - Math.exp(-3 * dt));
      }
    } else {
      // Sample Nanjing interior Ming stone staircases & elevated wall walkways BEFORE collision so ascending onto Y=5.22m clears the 5.15m wall box seamlessly!
      const preFloorY = sampleNanjingFloorY(chiangX, chiangY, chiangZ, njGateZ, nanjingProgress);
      const colCheckY = Math.max(chiangY, preFloorY);
      resolveCircleVsWorld(chiangX, colCheckY, chiangZ, 0.48, worldColliders, worldColliderCount, _colOut);
      chiangX = _colOut.x;
      chiangZ = _colOut.z;

      chiangGroundY = sampleNanjingFloorY(chiangX, chiangY, chiangZ, njGateZ, nanjingProgress);

      // Jump initiation from ground, stone staircases, or elevated Nanjing city wall battlements!
      if (chiangJumpBufferTimer > 0 && chiangY <= chiangGroundY + 0.1 && chiangVelY <= 0.05) {
        chiangVelY = 6.9 * chiangShoeSpec.jumpMul;
        chiangY = chiangGroundY + 0.04;
        chiangJumpBufferTimer = 0;
      }

      if (chiangVelY > 0 || chiangY > chiangGroundY + 0.58) {
        // True jump arc or dropping off the city wall ledge
        chiangVelY -= 16.8 * dt;
        chiangY += chiangVelY * dt;
        if (chiangY <= chiangGroundY) {
          chiangY = chiangGroundY;
          chiangVelY = 0;
        }
      } else {
        // Smooth stair ascent & descent along the 24 Ming stone treads
        chiangY = chiangGroundY;
        chiangVelY = 0;
      }

      if (!chiangActive && !activeDefense) {
        chiangYaw = lerpAngle(chiangYaw, Math.sin(elapsedSec * 0.42) * 0.25, 1 - Math.exp(-3 * dt));
      }
    }

    // Auto-defend with Mauser C96 / AK-47 / Sten SMG / Glock 18 / PPSh-41 / MP40 / Type 73 LMG if enemies charge close (disabled in manual FP)
    const nearChiangEnemy = findNearestLivingEnemy(chiangX, chiangZ, true);
    if (
      !chiangFp &&
      activeDefense &&
      nearChiangEnemy &&
      nearChiangEnemy.dist <
        (chiangIsType73
          ? 21.0
          : chiangIsAk
            ? 19.5
            : chiangIsMp40
              ? 18.2
              : chiangIsPpsh
                ? 17.8
                : chiangIsSten
                  ? 17.0
                  : chiangIsGlock
                    ? 16.0
                    : 13.5) &&
      chiangBurstLeft === 0 &&
      chiangAutoFireCooldown <= 0
    ) {
      chiangBurstLeft = chiangIsPpsh
        ? 14
        : chiangIsType73
          ? 8
          : chiangIsMp40 || chiangIsGlock
            ? 6
            : chiangIsSten
              ? 5
              : chiangIsAk
                ? 4
                : 2;
      chiangNextShotTime = elapsedSec;
      chiangAutoFireCooldown = chiangIsPpsh
        ? 0.68
        : chiangIsType73
          ? 0.95
          : chiangIsMp40
            ? 1.0
            : chiangIsGlock
              ? 1.05
              : chiangIsSten
                ? 1.15
                : chiangIsAk
                  ? 1.35
                  : 1.65;
    }

    // Exact First-Person Crosshair 3D Raycast (zero-GC, synced bit-for-bit with eye camera)
    const chiangAiming = Boolean(chiangShooterAim && chiangControl?.aiming);
    const chiangEyeY = chiangY + 1.74 + (chiangFp ? (chiangControl?.eyeBobY ?? 0) : 0);
    const cosAimP = Math.cos(chiangAimPitch);
    const fpAimDirX = Math.sin(chiangAimYaw) * cosAimP;
    const fpAimDirY = Math.sin(chiangAimPitch);
    const fpAimDirZ = Math.cos(chiangAimYaw) * cosAimP;
    const fpMaxRange = chiangIsType73
      ? 210
      : chiangIsAk
        ? 185
        : chiangIsMp40
          ? 175
          : chiangIsPpsh
            ? 168
            : chiangIsSten
              ? 165
              : chiangIsGlock
                ? 160
                : 155;

    let fpHitT = fpMaxRange;
    let fpHitKind: EnemyTargetKind = 'none';
    let fpHitIdx = -1;
    let fpHitHeadshot = false;
    let fpHitWall = false;

    if (chiangShooterAim) {
      const hLenSq = fpAimDirX * fpAimDirX + fpAimDirZ * fpAimDirZ;
      const hLen = Math.sqrt(Math.max(1e-8, hLenSq));
      // Tight, fair infantry capsule radius (0.42m hip-fire / 0.36m ADS) so bullets hit dead-center on crosshair
      const infantryRadius = chiangAiming ? 0.38 : 0.44;
      const infantryRadiusSq = infantryRadius * infantryRadius;

      const testInfantryRay = (
        kind: EnemyTargetKind,
        idx: number,
        ex: number,
        baseY: number,
        ez: number,
        headYOffset = 1.38,
      ) => {
        if (hLenSq < 1e-6) return;
        const toX = ex - chiangX;
        const toZ = ez - chiangZ;
        const tClosest = (toX * fpAimDirX + toZ * fpAimDirZ) / hLenSq;
        if (tClosest <= 0.25 || tClosest >= fpHitT) return;
        const px = chiangX + fpAimDirX * tClosest;
        const pz = chiangZ + fpAimDirZ * tClosest;
        const dxP = px - ex;
        const dzP = pz - ez;
        const perpSq = dxP * dxP + dzP * dzP;
        if (perpSq > infantryRadiusSq) return;
        const halfChord = Math.sqrt(Math.max(0, infantryRadiusSq - perpSq)) / hLen;
        const tHit = Math.max(0.25, tClosest - halfChord);
        if (tHit >= fpHitT) return;
        const py = chiangEyeY + fpAimDirY * tHit;
        if (py < baseY - 0.08 || py > baseY + 1.88) return;
        fpHitT = tHit;
        fpHitKind = kind;
        fpHitIdx = idx;
        fpHitHeadshot = py >= baseY + headYOffset;
        fpHitWall = false;
      };

      for (let i = 0; i < intruders.length; i++) {
        const e = intruders[i];
        if (e.rig.root.visible && e.state === 'alive') {
          testInfantryRay('raider', i, e.curX, e.curY, e.curZ);
        }
      }
      for (let g = 0; g < campGuards.length; g++) {
        const e = campGuards[g];
        if (e.rig.root.visible && e.state === 'alive') {
          testInfantryRay('guard', g, e.curX, e.curY, e.curZ);
        }
      }
      for (let l = 0; l < enemyLmgGunners.length; l++) {
        const e = enemyLmgGunners[l];
        if (e.rig.root.visible && e.state === 'alive') {
          testInfantryRay('lmg', l, e.curX, e.curY - 0.16, e.curZ, 1.32);
        }
      }
      for (let c = 0; c < enemyArtCrew.length; c++) {
        const e = enemyArtCrew[c];
        if (e.rig.root.visible && e.state === 'alive') {
          testInfantryRay('artcrew', c, e.curX, e.curY, e.curZ);
        }
      }
      const ijaList = ijaEliteCompany.getUnitInfos();
      for (let j = 0; j < ijaList.length; j++) {
        const e = ijaList[j];
        if (e.alive) testInfantryRay('ija', j, e.x, 0.02, e.z);
      }
      const tankList = enemyTankCompany.getTankUnits();
      for (let t = 0; t < tankList.length; t++) {
        const tk = tankList[t];
        if (!tk.alive) continue;
        const ocX = tk.x - chiangX;
        const ocY = 1.15 - chiangEyeY;
        const ocZ = tk.z - chiangZ;
        const proj = ocX * fpAimDirX + ocY * fpAimDirY + ocZ * fpAimDirZ;
        if (proj <= 0.4 || proj >= fpHitT) continue;
        const distSq = ocX * ocX + ocY * ocY + ocZ * ocZ - proj * proj;
        const tankR = 2.15;
        if (distSq <= tankR * tankR) {
          const tHit = Math.max(0.4, proj - Math.sqrt(Math.max(0, tankR * tankR - distSq)));
          if (tHit < fpHitT) {
            fpHitT = tHit;
            fpHitKind = 'tank';
            fpHitIdx = t;
            fpHitHeadshot = false;
            fpHitWall = false;
          }
        }
      }

      const airPlanes = enemyAirNavySystem.getAirbornePlanes();
      for (let p = 0; p < airPlanes.length; p++) {
        const pl = airPlanes[p];
        const ocX = pl.x - chiangX;
        const ocY = pl.y - chiangEyeY;
        const ocZ = pl.z - chiangZ;
        const proj = ocX * fpAimDirX + ocY * fpAimDirY + ocZ * fpAimDirZ;
        if (proj <= 0.6 || proj >= fpHitT) continue;
        const distSq = ocX * ocX + ocY * ocY + ocZ * ocZ - proj * proj;
        const planeR = 2.95;
        if (distSq <= planeR * planeR) {
          const tHit = Math.max(0.6, proj - Math.sqrt(Math.max(0, planeR * planeR - distSq)));
          if (tHit < fpHitT) {
            fpHitT = tHit;
            fpHitKind = 'plane';
            fpHitIdx = pl.idx;
            fpHitHeadshot = false;
            fpHitWall = false;
          }
        }
      }
      const enemyShips = enemyAirNavySystem.getShipInfos();
      for (let sIdx = 0; sIdx < enemyShips.length; sIdx++) {
        const sh = enemyShips[sIdx];
        if (!sh.alive) continue;
        const ocX = sh.x - chiangX;
        const ocY = sh.y + 1.25 - chiangEyeY;
        const ocZ = sh.z - chiangZ;
        const proj = ocX * fpAimDirX + ocY * fpAimDirY + ocZ * fpAimDirZ;
        if (proj <= 0.8 || proj >= fpHitT) continue;
        const distSq = ocX * ocX + ocY * ocY + ocZ * ocZ - proj * proj;
        const shipR = 3.9;
        if (distSq <= shipR * shipR) {
          const tHit = Math.max(0.8, proj - Math.sqrt(Math.max(0, shipR * shipR - distSq)));
          if (tHit < fpHitT) {
            fpHitT = tHit;
            fpHitKind = 'ship';
            fpHitIdx = sIdx;
            fpHitHeadshot = false;
            fpHitWall = false;
          }
        }
      }

      // Check solid walls, buildings & Nanjing City fortifications along the FP aim ray (bullets never pierce walls!)
      if (
        raycastWorldWalls(
          chiangX,
          chiangEyeY,
          chiangZ,
          chiangX + fpAimDirX * fpMaxRange,
          chiangEyeY + fpAimDirY * fpMaxRange,
          chiangZ + fpAimDirZ * fpMaxRange,
          worldColliders,
          worldColliderCount,
          _sentryWallHit,
        )
      ) {
        const tWall = _sentryWallHit.t * fpMaxRange;
        if (tWall > 0.2 && tWall < fpHitT) {
          fpHitT = tWall;
          fpHitKind = 'none';
          fpHitIdx = -1;
          fpHitHeadshot = false;
          fpHitWall = Math.abs(_sentryWallHit.z - njGateZ) <= 2.2;
        }
      }

      // Check exact ground plane intersection (y = 0.02) so bullets aimed downward hit the exact crosshair spot
      if (fpAimDirY < -0.001) {
        const tGround = (0.02 - chiangEyeY) / fpAimDirY;
        if (tGround > 0.25 && tGround < fpHitT) {
          fpHitT = tGround;
          fpHitKind = 'none';
          fpHitIdx = -1;
          fpHitHeadshot = false;
          fpHitWall = false;
        }
      }
    }
    chiangCrosshairOnEnemy = chiangShooterAim && fpHitKind !== 'none';

    const spawnChiangImpactSpark = (x: number, y: number, z: number, isEnemy: boolean) => {
      const sp = chiang.impactSparks[chiangNextSparkIdx % chiang.impactSparks.length];
      chiangNextSparkIdx += 1;
      sp.mesh.position.set(x, y, z);
      sp.mesh.scale.setScalar(isEnemy ? 1.25 : 0.9);
      sp.mat.color.setHex(isEnemy ? 0xff5a36 : 0xffe488);
      sp.mat.opacity = 0.96;
      sp.startTime = elapsedSec;
      sp.active = true;
      sp.isEnemyHit = isEnemy;
      sp.mesh.visible = true;
    };

    // Fire continuously while player holds trigger (fireHeld) or completes a single tap / auto-defend shot
    const chiangShotInterval = chiangIsHuochong
      ? 0.85
      : chiangIsPpsh
        ? 0.045
        : chiangIsGlock
          ? 0.056
          : chiangIsSten
            ? 0.072
            : chiangIsAk
              ? 0.078
              : chiangIsSovietAk
                ? 0.098
                : chiangIsMp40
                  ? 0.105
                  : chiangIsType73
                    ? 0.108
                    : chiangIsBenelliM4
                      ? 0.135
                      : chiangIsDeagle
                        ? 0.36
                        : 0.14;
    let chiangSubShots = 0;
    while (!chiangReloading && (chiangFireHeld || chiangBurstLeft > 0) && elapsedSec >= chiangNextShotTime && chiangSubShots < 2) {
      chiangSubShots += 1;
      if (!chiangFireHeld && chiangBurstLeft > 0) {
        chiangBurstLeft -= 1;
      }
      chiangShotSeq += 1;
      chiangBoltCycle = 1.0;
      chiangBoltHoldTimer = chiangIsHuochong
        ? 0.06
        : chiangIsBenelliM4
          ? 0.022
          : chiangIsDeagle
            ? 0.055
            : chiangIsPpsh
              ? 0.011
              : chiangIsGlock
                ? 0.02
                : chiangIsSten || chiangIsMp40
                  ? 0.028
                  : chiangIsSovietAk
                    ? 0.038
                    : chiangIsAk
                      ? 0.03
                      : chiangIsType73
                        ? 0.036
                        : 0.045;
      // Preserve sub-frame cadence so 60fps rounding never drags down high-RPM SMGs like the PPSh-41
      chiangNextShotTime = Math.max(elapsedSec - chiangShotInterval, chiangNextShotTime) + chiangShotInterval;
      chiangFlashTimer = chiangIsHuochong
        ? 0.18
        : chiangIsBenelliM4
          ? 0.065
          : chiangIsDeagle
            ? 0.12
            : chiangIsPpsh
              ? 0.032
              : chiangIsGlock
                ? 0.044
                : chiangIsMp40
                  ? 0.058
                  : chiangIsSten
                    ? 0.056
                    : chiangIsSovietAk
                      ? 0.068
                      : chiangIsAk
                        ? 0.06
                        : chiangIsType73
                          ? 0.072
                          : 0.085;

      const defaultRange = chiangIsType73
        ? 52
        : chiangIsSovietAk
          ? 50
          : chiangIsAk
            ? 46
            : chiangIsDeagle
              ? 44
              : chiangIsPpsh
                ? 40
                : chiangIsMp40
                  ? 39
                  : chiangIsSten
                    ? 38
                    : chiangIsHuochong
                      ? 34
                      : chiangIsGlock
                        ? 32
                        : chiangIsBenelliM4
                          ? 28
                          : 28;
      let shotTargetX = chiangX + Math.sin(chiangYaw) * defaultRange;
      let shotTargetY = 1.12;
      let shotTargetZ = chiangZ + Math.cos(chiangYaw) * defaultRange;
      let shotKind: EnemyTargetKind = 'none';
      let shotIdx = -1;
      let shotHeadshot = false;
      let shotDist = defaultRange;

      if (chiangShooterAim) {
        // Bullet lands DEAD-CENTER on the exact 3D crosshair ray intersection point in both 1P & 3P!
        shotDist = fpHitT;
        shotTargetX = chiangX + fpAimDirX * fpHitT;
        shotTargetY = chiangEyeY + fpAimDirY * fpHitT;
        shotTargetZ = chiangZ + fpAimDirZ * fpHitT;
        shotKind = fpHitKind;
        shotIdx = fpHitIdx;
        shotHeadshot = fpHitHeadshot;
        if (fpHitWall) {
          nanjingFortress.registerWallImpact(shotTargetX, shotTargetY, false);
        }
      } else {
        const aimEnemy = findNearestLivingEnemy(chiangX, chiangZ, true);
        if (
          aimEnemy &&
          aimEnemy.dist <
            (chiangIsType73
              ? 54
              : chiangIsAk
                ? 48
                : chiangIsMp40
                  ? 43
                  : chiangIsPpsh
                    ? 42
                    : chiangIsSten
                      ? 40
                      : chiangIsGlock
                        ? 36
                        : 34)
        ) {
          shotTargetX = aimEnemy.unit.curX;
          shotTargetY = aimEnemy.unit.curY > 1.5 ? aimEnemy.unit.curY : 1.12;
          shotTargetZ = aimEnemy.unit.curZ;
          shotKind = aimEnemy.kind;
          shotIdx = aimEnemy.idx;
          shotDist = aimEnemy.dist;
          chiangYaw = Math.atan2(shotTargetX - chiangX, shotTargetZ - chiangZ);
        }
        if (
          raycastWorldWalls(
            chiangX,
            chiangY + 1.22,
            chiangZ,
            shotTargetX,
            shotTargetY,
            shotTargetZ,
            worldColliders,
            worldColliderCount,
            _sentryWallHit,
          )
        ) {
          shotTargetX = _sentryWallHit.x;
          shotTargetY = _sentryWallHit.y;
          shotTargetZ = _sentryWallHit.z;
          shotDist = Math.hypot(shotTargetX - chiangX, shotTargetZ - chiangZ);
          shotKind = 'none';
          shotIdx = -1;
        }
      }

      const boltSlot = chiangNextBoltIdx % chiang.tracerBolts.length;
      const rayOriginY = chiangShooterAim ? chiangEyeY : chiangY + 1.22;
      if (findFriendlyHitOnRay(chiangX, rayOriginY, chiangZ, shotTargetX, shotTargetY, shotTargetZ, shotDist)) {
        shotDist = _ffRayHit.t;
        shotTargetX = _ffRayHit.x;
        shotTargetY = _ffRayHit.y;
        shotTargetZ = _ffRayHit.z;
        shotKind = 'none';
        shotIdx = -1;
        shotHeadshot = false;
        chiangBoltFriendlyIdx[boltSlot] = _ffRayHit.idx;
        chiangBoltFriendlyHeadshot[boltSlot] = _ffRayHit.isHead ? 1 : 0;
      } else {
        chiangBoltFriendlyIdx[boltSlot] = -1;
        chiangBoltFriendlyHeadshot[boltSlot] = 0;
      }

      const bolt = chiang.tracerBolts[boltSlot];
      chiangNextBoltIdx += 1;
      if (chiangFp) {
        // Launch tracer from exact FP weapon barrel tip (centered when ADS, lower-right when hip-firing)
        // and converge straight onto the exact center-crosshair impact point!
        const camRightX = -Math.cos(chiangAimYaw);
        const camRightZ = Math.sin(chiangAimYaw);
        const camUpX = -Math.sin(chiangAimYaw) * Math.sin(chiangAimPitch);
        const camUpY = Math.cos(chiangAimPitch);
        const camUpZ = -Math.cos(chiangAimYaw) * Math.sin(chiangAimPitch);
        const fwdOff = Math.min(
          shotDist * 0.4,
          chiangAiming
            ? 0.56
            : chiangIsType73
              ? 0.92
              : chiangIsAk
                ? 0.78
                : chiangIsPpsh
                  ? 0.72
                  : chiangIsSten || chiangIsMp40
                    ? 0.7
                    : chiangIsGlock
                      ? 0.62
                      : 0.64,
        );
        const rightOff = chiangAiming ? 0.0 : chiangIsTwoHanded ? 0.16 : 0.19;
        const upOff = chiangAiming ? -0.055 : -0.15;
        bolt.startPos.set(
          chiangX + camRightX * rightOff + camUpX * upOff + fpAimDirX * fwdOff,
          chiangEyeY + camUpY * upOff + fpAimDirY * fwdOff,
          chiangZ + camRightZ * rightOff + camUpZ * upOff + fpAimDirZ * fwdOff,
        );
      } else {
        chiang.rig.root.position.set(chiangX, chiangY, chiangZ);
        chiang.rig.root.rotation.set(0, chiangYaw, 0);
        chiang.rig.root.updateMatrixWorld(true);
        const activeMuzzleAnchor = chiangIsHuochong
          ? chiang.huochongMuzzleAnchor
          : chiangIsBenelliM4
            ? chiang.benelliM4MuzzleAnchor
            : chiangIsDeagle
              ? chiang.deagleMuzzleAnchor
              : chiangIsType73
                ? chiang.type73MuzzleAnchor
                : chiangIsSovietAk
                  ? chiang.sovietAk47MuzzleAnchor
                  : chiangIsAk
                    ? chiang.ak47MuzzleAnchor
                    : chiangIsPpsh
                      ? chiang.ppshMuzzleAnchor
                      : chiangIsMp40
                        ? chiang.mp40MuzzleAnchor
                        : chiangIsSten
                          ? chiang.stenMuzzleAnchor
                          : chiangIsGlock
                            ? chiang.glock18MuzzleAnchor
                            : chiang.pistolMuzzleAnchor;
        activeMuzzleAnchor.getWorldPosition(bolt.startPos);

        // Eject a gleaming world-space shell casing from Chiang's active 3rd-person weapon breech!
        const activeEjectAnchor = chiangIsHuochong
          ? chiang.huochongEjectAnchor
          : chiangIsBenelliM4
            ? chiang.benelliM4EjectAnchor
            : chiangIsDeagle
              ? chiang.deagleEjectAnchor
              : chiangIsType73
                ? chiang.type73EjectAnchor
                : chiangIsSovietAk
                  ? chiang.sovietAk47EjectAnchor
                  : chiangIsAk
                    ? chiang.ak47EjectAnchor
                    : chiangIsPpsh
                      ? chiang.ppshEjectAnchor
                      : chiangIsMp40
                        ? chiang.mp40EjectAnchor
                        : chiangIsSten
                          ? chiang.stenEjectAnchor
                          : chiangIsGlock
                            ? chiang.glock18EjectAnchor
                            : chiang.c96EjectAnchor;
        activeEjectAnchor.getWorldPosition(_ejectWorldPos);
        const rightX = -Math.cos(chiangYaw);
        const rightZ = Math.sin(chiangYaw);
        const fwdX = Math.sin(chiangYaw);
        const fwdZ = Math.cos(chiangYaw);
        const j = Math.sin(chiangShotSeq * 4.7);
        if (chiangIsHuochong) {
          // Ming hand-cannon fires muzzle-loaded black powder (no brass casing eject)
        } else if (chiangIsBenelliM4) {
          spawnWorldShellCasing(
            _ejectWorldPos.x,
            _ejectWorldPos.y,
            _ejectWorldPos.z,
            rightX * (3.25 + j * 0.45) + fwdX * 0.25,
            2.15 + j * 0.3,
            rightZ * (3.25 + j * 0.45) + fwdZ * 0.25,
            1.65,
          );
        } else if (chiangIsDeagle) {
          spawnWorldShellCasing(
            _ejectWorldPos.x,
            _ejectWorldPos.y,
            _ejectWorldPos.z,
            rightX * (2.9 + j * 0.45) + fwdX * 0.25,
            2.35 + j * 0.3,
            rightZ * (2.9 + j * 0.45) + fwdZ * 0.25,
            1.38,
          );
        } else if (chiangIsType73) {
          spawnWorldShellCasing(
            _ejectWorldPos.x,
            _ejectWorldPos.y,
            _ejectWorldPos.z,
            rightX * (2.85 + j * 0.5) + fwdX * 0.25,
            1.85 + j * 0.3,
            rightZ * (2.85 + j * 0.5) + fwdZ * 0.25,
            1.48,
          );
        } else if (chiangIsSovietAk || chiangIsAk) {
          spawnWorldShellCasing(
            _ejectWorldPos.x,
            _ejectWorldPos.y,
            _ejectWorldPos.z,
            rightX * (2.6 + j * 0.5) + fwdX * 0.35,
            2.1 + j * 0.35,
            rightZ * (2.6 + j * 0.5) + fwdZ * 0.35,
            chiangIsSovietAk ? 1.44 : 1.3,
          );
        } else if (chiangIsPpsh) {
          spawnWorldShellCasing(
            _ejectWorldPos.x,
            _ejectWorldPos.y,
            _ejectWorldPos.z,
            rightX * (1.85 + j * 0.45) - fwdX * 0.2,
            2.45 + j * 0.35,
            rightZ * (1.85 + j * 0.45) - fwdZ * 0.2,
            0.94,
          );
        } else if (chiangIsMp40) {
          spawnWorldShellCasing(
            _ejectWorldPos.x,
            _ejectWorldPos.y,
            _ejectWorldPos.z,
            rightX * (2.05 + j * 0.42) - fwdX * 0.22,
            1.9 + j * 0.3,
            rightZ * (2.05 + j * 0.42) - fwdZ * 0.22,
            0.88,
          );
        } else if (chiangIsSten) {
          spawnWorldShellCasing(
            _ejectWorldPos.x,
            _ejectWorldPos.y,
            _ejectWorldPos.z,
            rightX * (2.25 + j * 0.45) - fwdX * 0.25,
            1.75 + j * 0.3,
            rightZ * (2.25 + j * 0.45) - fwdZ * 0.25,
            0.9,
          );
        } else if (chiangIsGlock) {
          // Glock 18 kicks 9mm brass crisply up-and-right out of the boxy slide
          spawnWorldShellCasing(
            _ejectWorldPos.x,
            _ejectWorldPos.y,
            _ejectWorldPos.z,
            rightX * (1.85 + j * 0.42) - fwdX * 0.28,
            2.45 + j * 0.36,
            rightZ * (1.85 + j * 0.42) - fwdZ * 0.28,
            0.84,
          );
        } else {
          // Mauser C96 top-ejects upward and slightly right
          spawnWorldShellCasing(
            _ejectWorldPos.x,
            _ejectWorldPos.y,
            _ejectWorldPos.z,
            rightX * (0.95 + j * 0.35) - fwdX * 0.35,
            3.15 + j * 0.4,
            rightZ * (0.95 + j * 0.35) - fwdZ * 0.35,
            1.0,
          );
        }
      }
      bolt.endPos.set(shotTargetX, shotTargetY, shotTargetZ);
      bolt.startTime = elapsedSec;
      bolt.flightDur = chiangFp
        ? THREE.MathUtils.clamp(shotDist / 165, 0.025, 0.088)
        : chiangIsTwoHanded || chiangIsGlock
          ? 0.11
          : 0.13;
      bolt.active = true;
      bolt.hitApplied = false;
      bolt.isHeadshot = shotHeadshot;
      bolt.targetKind = shotKind;
      bolt.targetIdx = shotIdx;
      bolt.mesh.visible = true;

      // Benelli M4 Super 90 12-gauge 6 extra buckshot spread pellets (7 total per blast!)
      if (chiangIsBenelliM4) {
        const originX = bolt.startPos.x;
        const originY = bolt.startPos.y;
        const originZ = bolt.startPos.z;
        const bdx = shotTargetX - originX;
        const bdy = shotTargetY - originY;
        const bdz = shotTargetZ - originZ;
        const bLen = Math.max(0.5, Math.hypot(bdx, bdy, bdz));
        const ndx = bdx / bLen;
        const ndy = bdy / bLen;
        const ndz = bdz / bLen;
        // Orthonormal spread basis perpendicular to shot direction
        const rx = -ndz;
        const rz = ndx;
        const rLen = Math.max(0.001, Math.hypot(rx, rz));
        const rightBX = rx / rLen;
        const rightBZ = rz / rLen;
        const spreadAngle = chiangAiming ? 0.032 : 0.052;
        const pelletRange = Math.min(28, bLen + 2);
        for (let p = 0; p < 6; p++) {
          const theta = (p / 6) * Math.PI * 2 + chiangShotSeq * 0.7;
          const ringScale = p % 2 === 0 ? 1.0 : 0.62;
          const sx = Math.cos(theta) * spreadAngle * ringScale;
          const sy = Math.sin(theta) * spreadAngle * ringScale;
          const ptx = originX + (ndx + rightBX * sx) * pelletRange;
          const pty = Math.max(0.1, originY + (ndy + sy) * pelletRange);
          const ptz = originZ + (ndz + rightBZ * sx) * pelletRange;
          const pb = chiang.tracerBolts[chiangNextBoltIdx % chiang.tracerBolts.length];
          chiangNextBoltIdx += 1;
          pb.startPos.set(originX, originY, originZ);
          pb.endPos.set(ptx, pty, ptz);
          pb.startTime = elapsedSec;
          pb.flightDur = chiangFp ? 0.052 : 0.095;
          pb.active = true;
          pb.hitApplied = false;
          pb.isHeadshot = false;
          pb.targetKind = shotKind;
          pb.targetIdx = shotIdx;
          pb.mesh.visible = true;
        }
        // Real buckshot cone damage splash hits other enemies standing beside the target!
        for (let ri = 0; ri < intruders.length; ri++) {
          const eu = intruders[ri];
          if (eu.state !== 'alive') continue;
          if (shotKind === 'raider' && shotIdx === ri) continue;
          const ex = eu.curX - originX;
          const ez = eu.curZ - originZ;
          const proj = ex * ndx + ez * ndz;
          if (proj < 0.8 || proj > 26) continue;
          const lat = Math.abs(ex * rightBX + ez * rightBZ);
          if (lat <= proj * spreadAngle + 0.85) {
            damageEnemy('raider', ri, 58, ex, ez);
          }
        }
        for (let gi = 0; gi < campGuards.length; gi++) {
          const eu = campGuards[gi];
          if (eu.state !== 'alive') continue;
          if (shotKind === 'guard' && shotIdx === gi) continue;
          const ex = eu.curX - originX;
          const ez = eu.curZ - originZ;
          const proj = ex * ndx + ez * ndz;
          if (proj < 0.8 || proj > 26) continue;
          const lat = Math.abs(ex * rightBX + ez * rightBZ);
          if (lat <= proj * spreadAngle + 0.85) {
            damageEnemy('guard', gi, 58, ex, ez);
          }
        }
        for (let li = 0; li < enemyLmgGunners.length; li++) {
          const eu = enemyLmgGunners[li];
          if (eu.state !== 'alive') continue;
          if (shotKind === 'lmg' && shotIdx === li) continue;
          const ex = eu.curX - originX;
          const ez = eu.curZ - originZ;
          const proj = ex * ndx + ez * ndz;
          if (proj < 0.8 || proj > 26) continue;
          const lat = Math.abs(ex * rightBX + ez * rightBZ);
          if (lat <= proj * spreadAngle + 0.85) {
            damageEnemy('lmg', li, 58, ex, ez);
          }
        }
        for (let ci = 0; ci < enemyArtCrew.length; ci++) {
          const eu = enemyArtCrew[ci];
          if (eu.state !== 'alive') continue;
          if (shotKind === 'artcrew' && shotIdx === ci) continue;
          const ex = eu.curX - originX;
          const ez = eu.curZ - originZ;
          const proj = ex * ndx + ez * ndz;
          if (proj < 0.8 || proj > 26) continue;
          const lat = Math.abs(ex * rightBX + ez * rightBZ);
          if (lat <= proj * spreadAngle + 0.85) {
            damageEnemy('artcrew', ci, 58, ex, ez);
          }
        }
        const ijaList = ijaEliteCompany.getUnitInfos();
        for (let ii = 0; ii < ijaList.length; ii++) {
          const iu = ijaList[ii];
          if (!iu.alive) continue;
          if (shotKind === 'ija' && shotIdx === ii) continue;
          const ex = iu.x - originX;
          const ez = iu.z - originZ;
          const proj = ex * ndx + ez * ndz;
          if (proj < 0.8 || proj > 26) continue;
          const lat = Math.abs(ex * rightBX + ez * rightBZ);
          if (lat <= proj * spreadAngle + 0.85) {
            damageEnemy('ija', ii, 58, ex, ez);
          }
        }
        // Realistic buckshot cone friendly-fire hazard for allies standing right in front of the muzzle!
        let buckHitAlly = false;
        for (let fi = 0; fi < regularTroops.length; fi++) {
          const s = regularTroops[fi];
          if (s.state !== 'alive') continue;
          if (chiangBoltFriendlyIdx[boltSlot] === fi) continue;
          const ex = s.curX - originX;
          const ez = s.curZ - originZ;
          const proj = ex * ndx + ez * ndz;
          if (proj < 0.8 || proj > 22) continue;
          const lat = Math.abs(ex * rightBX + ez * rightBZ);
          if (lat <= proj * spreadAngle + 0.65) {
            damageRegular(fi, 24, ex, ez);
            buckHitAlly = true;
          }
        }
        if (buckHitAlly) {
          chiangFfSeq += 1;
        }
      }

      if (onChiangShot) {
        onChiangShot(chiangWeapon);
      } else {
        onRifleShot?.(chiangIsTwoHanded || chiangIsGlock);
      }
    }

    // Animate Chiang's 3rd-person mechanical reciprocating gun bolts & Glock 18 slide (blowback along -Z then snap forward)
    if (chiangBoltHoldTimer > 0) {
      chiangBoltHoldTimer = Math.max(0, chiangBoltHoldTimer - dt);
    } else if (chiangBoltCycle > 0) {
      chiangBoltCycle = Math.max(
        0,
        chiangBoltCycle -
          dt *
            (chiangIsPpsh
              ? 48
              : chiangIsGlock
                ? 32
                : chiangIsSten || chiangIsMp40
                  ? 24
                  : chiangIsAk
                    ? 21
                    : chiangIsType73
                      ? 19
                      : 17),
      );
    }
    const relP = chiangReloading ? chiangReloadProgress : 0;
    const relSS = (a: number, b: number, v: number) => {
      const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const relBolt3p = chiangReloading
      ? relSS(0.7, 0.78, relP) * (1 - relSS(0.81, 0.87, relP))
      : 0;
    const effBolt3p = Math.max(chiangBoltCycle, relBolt3p);

    chiang.c96Bolt.position.z = 0.045 - (chiangWeapon === 'c96' ? effBolt3p * 0.072 : 0);
    chiang.deagleSlide.position.z = 0.012 - (chiangIsDeagle ? effBolt3p * 0.072 : 0);
    chiang.benelliM4Bolt.position.z = 0.098 - (chiangIsBenelliM4 ? effBolt3p * 0.084 : 0);
    chiang.ak47Bolt.position.z = 0.11 - (chiangIsAk ? effBolt3p * 0.088 : 0);
    chiang.sovietAk47Bolt.position.z = 0.095 - (chiangIsSovietAk ? effBolt3p * 0.094 : 0);
    chiang.stenBolt.position.z = 0.05 - (chiangIsSten ? effBolt3p * 0.078 : 0);
    chiang.glock18Slide.position.z = 0.078 - (chiangIsGlock ? effBolt3p * 0.062 : 0);
    chiang.ppshBolt.position.z = 0.12 - (chiangIsPpsh ? effBolt3p * 0.072 : 0);
    chiang.mp40Bolt.position.z = 0.048 - (chiangIsMp40 ? effBolt3p * 0.075 : 0);
    chiang.type73Bolt.position.z = 0.02 - (chiangIsType73 ? effBolt3p * 0.086 : 0);

    // Rock-and-lock 3rd-person Soviet AK-47 magazine, drop/insert Desert Eagle mag, & thumb-feed Benelli M4 shell!
    if (chiangReloading && chiangIsSovietAk) {
      const mUnload = relSS(0.12, 0.28, relP);
      const mGone = relSS(0.26, 0.42, relP);
      const mReturn = relSS(0.48, 0.63, relP);
      const mLock = relSS(0.61, 0.7, relP);
      const mOut = mUnload * (1 - mLock);
      const mDrop = mGone * (1 - mReturn);
      chiang.sovietAk47Mag.position.set(0, -0.01 - 0.22 * mDrop - 0.04 * mOut, 0.152 + 0.03 * mDrop);
      chiang.sovietAk47Mag.rotation.set(-0.56 * mOut, 0, 0);
    } else {
      chiang.sovietAk47Mag.position.set(0, -0.01, 0.152);
      chiang.sovietAk47Mag.rotation.set(0, 0, 0);
    }
    if (chiangReloading && chiangIsDeagle) {
      const mDrop = relSS(0.22, 0.4, relP) * (1 - relSS(0.5, 0.68, relP));
      chiang.deagleMag.position.set(0, -0.098 - 0.2 * mDrop, -0.03 + 0.05 * mDrop);
    } else {
      chiang.deagleMag.position.set(0, -0.098, -0.03);
    }
    if (chiangReloading && chiangIsBenelliM4 && relP > 0.12 && relP < 0.72) {
      const feedCycle = ((relP - 0.12) / 0.3) % 1;
      const lift = Math.sin(feedCycle * Math.PI);
      chiang.benelliM4ReloadShell.visible = true;
      chiang.benelliM4ReloadShell.position.set(0, -0.088 + lift * 0.072, 0.065 + lift * 0.055);
    } else {
      chiang.benelliM4ReloadShell.visible = false;
    }

    // Update Chiang's active weapon muzzle flash & golden tracer bolts
    chiang.pistolMuzzleFlash.visible = !chiangFp && chiangWeapon === 'c96' && chiangFlashTimer > 0;
    chiang.deagleMuzzleFlash.visible = !chiangFp && chiangIsDeagle && chiangFlashTimer > 0;
    chiang.benelliM4MuzzleFlash.visible = !chiangFp && chiangIsBenelliM4 && chiangFlashTimer > 0;
    chiang.ak47MuzzleFlash.visible = !chiangFp && chiangIsAk && chiangFlashTimer > 0;
    chiang.sovietAk47MuzzleFlash.visible = !chiangFp && chiangIsSovietAk && chiangFlashTimer > 0;
    chiang.huochongMuzzleFlash.visible = !chiangFp && chiangIsHuochong && chiangFlashTimer > 0;
    chiang.stenMuzzleFlash.visible = !chiangFp && chiangIsSten && chiangFlashTimer > 0;
    chiang.glock18MuzzleFlash.visible = !chiangFp && chiangIsGlock && chiangFlashTimer > 0;
    chiang.ppshMuzzleFlash.visible = !chiangFp && chiangIsPpsh && chiangFlashTimer > 0;
    chiang.mp40MuzzleFlash.visible = !chiangFp && chiangIsMp40 && chiangFlashTimer > 0;
    chiang.type73MuzzleFlash.visible = !chiangFp && chiangIsType73 && chiangFlashTimer > 0;
    if (chiangFlashTimer > 0) {
      if (!chiangFp) {
        const maxF = chiangIsHuochong
          ? 0.18
          : chiangIsBenelliM4
            ? 0.13
            : chiangIsDeagle
              ? 0.12
              : chiangIsPpsh
                ? 0.032
                : chiangIsGlock
                  ? 0.044
                  : chiangIsMp40
                    ? 0.058
                    : chiangIsSten
                      ? 0.056
                      : chiangIsSovietAk
                        ? 0.068
                        : chiangIsAk
                          ? 0.068
                          : chiangIsType73
                            ? 0.072
                            : 0.085;
        const fs =
          (chiangIsHuochong
            ? 1.48
            : chiangIsBenelliM4
              ? 1.44
              : chiangIsDeagle
                ? 1.32
                : chiangIsType73
                  ? 1.06
                  : chiangIsSovietAk
                    ? 1.04
                    : chiangIsAk
                      ? 0.95
                      : chiangIsPpsh
                        ? 0.9
                        : chiangIsSten || chiangIsMp40
                          ? 0.88
                          : chiangIsGlock
                            ? 0.82
                            : 0.85) +
          (chiangFlashTimer / maxF) * 0.45;
        const activeFlash = chiangIsHuochong
          ? chiang.huochongMuzzleFlash
          : chiangIsBenelliM4
            ? chiang.benelliM4MuzzleFlash
            : chiangIsDeagle
              ? chiang.deagleMuzzleFlash
              : chiangIsType73
                ? chiang.type73MuzzleFlash
                : chiangIsSovietAk
                  ? chiang.sovietAk47MuzzleFlash
                  : chiangIsAk
                    ? chiang.ak47MuzzleFlash
                    : chiangIsPpsh
                      ? chiang.ppshMuzzleFlash
                      : chiangIsMp40
                        ? chiang.mp40MuzzleFlash
                        : chiangIsSten
                          ? chiang.stenMuzzleFlash
                          : chiangIsGlock
                            ? chiang.glock18MuzzleFlash
                            : chiang.pistolMuzzleFlash;
        activeFlash.scale.set(fs, fs, fs);
        const activeAnchor = chiangIsHuochong
          ? chiang.huochongMuzzleAnchor
          : chiangIsBenelliM4
            ? chiang.benelliM4MuzzleAnchor
            : chiangIsDeagle
              ? chiang.deagleMuzzleAnchor
              : chiangIsType73
                ? chiang.type73MuzzleAnchor
                : chiangIsSovietAk
                  ? chiang.sovietAk47MuzzleAnchor
                  : chiangIsAk
                    ? chiang.ak47MuzzleAnchor
                    : chiangIsPpsh
                      ? chiang.ppshMuzzleAnchor
                      : chiangIsMp40
                        ? chiang.mp40MuzzleAnchor
                        : chiangIsSten
                          ? chiang.stenMuzzleAnchor
                          : chiangIsGlock
                            ? chiang.glock18MuzzleAnchor
                            : chiang.pistolMuzzleAnchor;
        activeAnchor.getWorldPosition(muzzleWorld);
      } else {
        const fpFlashFwd = chiangIsType73
          ? 1.04
          : chiangIsBenelliM4
            ? 0.96
            : chiangIsSovietAk || chiangIsAk
              ? 0.92
              : chiangIsPpsh
                ? 0.86
                : chiangIsMp40
                  ? 0.84
                  : chiangIsSten
                    ? 0.82
                    : chiangIsHuochong
                      ? 0.88
                      : chiangIsDeagle
                        ? 0.78
                        : chiangIsGlock
                          ? 0.72
                          : 0.75;
        muzzleWorld.set(
          chiangX + fpAimDirX * fpFlashFwd,
          chiangEyeY - 0.12 + fpAimDirY * fpFlashFwd,
          chiangZ + fpAimDirZ * fpFlashFwd,
        );
      }
      const flashInt = chiangIsHuochong
        ? 26.0
        : chiangIsBenelliM4
          ? 23.0
          : chiangIsDeagle
            ? 20.5
            : chiangIsType73
              ? 17.5
              : chiangIsSovietAk
                ? 16.5
                : chiangIsAk
                  ? 15.0
                  : chiangIsPpsh
                    ? 14.0
                    : chiangIsSten || chiangIsMp40
                      ? 13.5
                      : chiangIsGlock
                        ? 12.5
                        : 12.0;
      if (flashInt > bestFlashIntensity) {
        bestFlashIntensity = flashInt;
        bestFlashX = muzzleWorld.x;
        bestFlashY = muzzleWorld.y;
        bestFlashZ = muzzleWorld.z;
      }
    }

    const chiangShotDmg = chiangIsHuochong
      ? 240
      : chiangIsDeagle
        ? 165
        : chiangIsBenelliM4
          ? 36
          : chiangIsSovietAk
            ? 92
            : chiangIsType73
              ? 86
              : chiangIsAk
                ? 78
                : chiangIsMp40
                  ? 58
                  : chiangIsPpsh
                    ? 44
                    : chiangIsSten
                      ? 52
                      : chiangIsGlock
                        ? 46
                        : 62;
    for (let cb = 0; cb < chiang.tracerBolts.length; cb++) {
      const bolt = chiang.tracerBolts[cb];
      if (!bolt.active) continue;
      const age = elapsedSec - bolt.startTime;
      const dur = bolt.flightDur;
      if (age >= dur * 0.76 && !bolt.hitApplied) {
        bolt.hitApplied = true;
        const ffIdx = chiangBoltFriendlyIdx[cb];
        if (ffIdx >= 0) {
          const isFfHead = chiangBoltFriendlyHeadshot[cb] === 1;
          chiangBoltFriendlyIdx[cb] = -1;
          chiangBoltFriendlyHeadshot[cb] = 0;
          const s = ffIdx < regularTroops.length ? regularTroops[ffIdx] : null;
          if (s && s.state === 'alive') {
            const ffDmg = Math.round(chiangShotDmg * (isFfHead ? 2.2 : 0.9));
            damageRegular(ffIdx, ffDmg, s.curX - chiangX, s.curZ - chiangZ);
            chiangFfSeq += 1;
          }
          spawnChiangImpactSpark(bolt.endPos.x, bolt.endPos.y, bolt.endPos.z, true);
        } else if (bolt.targetKind !== 'none') {
          const u = getEnemyUnit(bolt.targetKind, bolt.targetIdx);
          if (u && u.state === 'alive') {
            const isInfantry =
              bolt.targetKind === 'raider' ||
              bolt.targetKind === 'guard' ||
              bolt.targetKind === 'lmg' ||
              bolt.targetKind === 'artcrew' ||
              bolt.targetKind === 'ija';
            const finalDmg =
              bolt.isHeadshot && isInfantry
                ? 9999
                : bolt.isHeadshot
                  ? Math.round(chiangShotDmg * 1.85)
                  : chiangShotDmg;
            damageEnemy(
              bolt.targetKind,
              bolt.targetIdx,
              finalDmg,
              u.curX - chiangX,
              u.curZ - chiangZ,
              0,
              bolt.isHeadshot && isInfantry,
              true,
            );
            chiangHitSeq += 1;
            chiangLastHeadshot = bolt.isHeadshot;
          }
          spawnChiangImpactSpark(bolt.endPos.x, bolt.endPos.y, bolt.endPos.z, true);
        } else if (bolt.endPos.y < 14) {
          spawnChiangImpactSpark(bolt.endPos.x, bolt.endPos.y, bolt.endPos.z, false);
        }
        // 大明青銅火銃 explosive black-powder 3.8m AoE blast shockwave!
        if (chiangIsHuochong) {
          const blastSq = 3.8 * 3.8;
          const bx = bolt.endPos.x;
          const bz = bolt.endPos.z;
          for (let ri = 0; ri < intruders.length; ri++) {
            const eu = intruders[ri];
            if (eu.state !== 'alive') continue;
            if (bolt.targetKind === 'raider' && bolt.targetIdx === ri) continue;
            const dx = eu.curX - bx;
            const dz = eu.curZ - bz;
            const dSq = dx * dx + dz * dz;
            if (dSq <= blastSq) {
              const falloff = 1 - Math.sqrt(dSq) / 4.2;
              damageEnemy('raider', ri, Math.round(180 * Math.max(0.35, falloff)), dx, dz);
            }
          }
          for (let gi = 0; gi < campGuards.length; gi++) {
            const eu = campGuards[gi];
            if (eu.state !== 'alive') continue;
            if (bolt.targetKind === 'guard' && bolt.targetIdx === gi) continue;
            const dx = eu.curX - bx;
            const dz = eu.curZ - bz;
            const dSq = dx * dx + dz * dz;
            if (dSq <= blastSq) {
              const falloff = 1 - Math.sqrt(dSq) / 4.2;
              damageEnemy('guard', gi, Math.round(180 * Math.max(0.35, falloff)), dx, dz);
            }
          }
          for (let li = 0; li < enemyLmgGunners.length; li++) {
            const eu = enemyLmgGunners[li];
            if (eu.state !== 'alive') continue;
            if (bolt.targetKind === 'lmg' && bolt.targetIdx === li) continue;
            const dx = eu.curX - bx;
            const dz = eu.curZ - bz;
            const dSq = dx * dx + dz * dz;
            if (dSq <= blastSq) {
              const falloff = 1 - Math.sqrt(dSq) / 4.2;
              damageEnemy('lmg', li, Math.round(180 * Math.max(0.35, falloff)), dx, dz);
            }
          }
          for (let ci = 0; ci < enemyArtCrew.length; ci++) {
            const eu = enemyArtCrew[ci];
            if (eu.state !== 'alive') continue;
            if (bolt.targetKind === 'artcrew' && bolt.targetIdx === ci) continue;
            const dx = eu.curX - bx;
            const dz = eu.curZ - bz;
            const dSq = dx * dx + dz * dz;
            if (dSq <= blastSq) {
              const falloff = 1 - Math.sqrt(dSq) / 4.2;
              damageEnemy('artcrew', ci, Math.round(180 * Math.max(0.35, falloff)), dx, dz);
            }
          }
          const ijaList = ijaEliteCompany.getUnitInfos();
          for (let ii = 0; ii < ijaList.length; ii++) {
            const iu = ijaList[ii];
            if (!iu.alive) continue;
            if (bolt.targetKind === 'ija' && bolt.targetIdx === ii) continue;
            const dx = iu.x - bx;
            const dz = iu.z - bz;
            const dSq = dx * dx + dz * dz;
            if (dSq <= blastSq) {
              const falloff = 1 - Math.sqrt(dSq) / 4.2;
              damageEnemy('ija', ii, Math.round(180 * Math.max(0.35, falloff)), dx, dz);
            }
          }
          const tankList = enemyTankCompany.getTankUnits();
          for (let ti = 0; ti < tankList.length; ti++) {
            const tu = tankList[ti];
            if (!tu.alive) continue;
            if (bolt.targetKind === 'tank' && bolt.targetIdx === ti) continue;
            const dx = tu.x - bx;
            const dz = tu.z - bz;
            const dSq = dx * dx + dz * dz;
            if (dSq <= (3.8 + 1.8) * (3.8 + 1.8)) {
              const falloff = 1 - Math.sqrt(dSq) / 6.0;
              damageEnemy('tank', ti, Math.round(180 * Math.max(0.35, falloff)), dx, dz);
            }
          }
          // Friendly fire splash inside the 3.8m black-powder blast radius
          let blastHitAlly = false;
          for (let fi = 0; fi < regularTroops.length; fi++) {
            const s = regularTroops[fi];
            if (s.state !== 'alive') continue;
            const dx = s.curX - bx;
            const dz = s.curZ - bz;
            const dSq = dx * dx + dz * dz;
            if (dSq <= blastSq) {
              const falloff = 1 - Math.sqrt(dSq) / 4.2;
              damageRegular(fi, Math.round(95 * Math.max(0.3, falloff)), dx, dz);
              blastHitAlly = true;
            }
          }
          if (blastHitAlly) {
            chiangFfSeq += 1;
          }
          spawnChiangImpactSpark(bx, bolt.endPos.y + 0.3, bz, true);
        }
      }
      if (age >= 0 && age < dur) {
        bolt.mesh.visible = true;
        bolt.mesh.position.lerpVectors(bolt.startPos, bolt.endPos, age / dur);
        dirScratch.subVectors(bolt.endPos, bolt.startPos);
        if (dirScratch.lengthSq() > 1e-6) {
          dirScratch.normalize();
          bolt.mesh.lookAt(
            bolt.mesh.position.x + dirScratch.x,
            bolt.mesh.position.y + dirScratch.y,
            bolt.mesh.position.z + dirScratch.z,
          );
        }
      } else {
        bolt.active = false;
        bolt.mesh.visible = false;
      }
    }

    // Animate pooled crosshair impact sparks (expand briefly & fade out cleanly)
    for (let cs = 0; cs < chiang.impactSparks.length; cs++) {
      const sp = chiang.impactSparks[cs];
      if (!sp.active) continue;
      const sAge = elapsedSec - sp.startTime;
      if (sAge >= 0.16) {
        sp.active = false;
        sp.mesh.visible = false;
      } else {
        const u = sAge / 0.16;
        const baseScale = sp.isEnemyHit ? 1.45 : 0.95;
        sp.mesh.scale.setScalar(baseScale * (0.65 + u * 1.35));
        sp.mesh.rotation.y += dt * 16;
        sp.mesh.rotation.x += dt * 12;
        sp.mat.opacity = 0.95 * (1 - u);
      }
    }

    // Update expanding golden-blue Rally Shockwave Ring (舉劍號令光波)
    if (chiangRallyWaveAge < 1.2) {
      chiangRallyWaveAge += dt;
      const u = Math.min(1, chiangRallyWaveAge / 1.2);
      chiang.rallyWaveRing.visible = true;
      chiang.rallyWaveRing.position.set(chiangX, chiangGroundY + 0.07, chiangZ);
      chiang.rallyWaveRing.scale.setScalar(0.8 + u * 15.5);
      chiang.rallyWaveMat.opacity = 0.9 * (1 - u);
    } else {
      chiang.rallyWaveRing.visible = false;
    }

    // Animate Chiang Kai-shek articulated posture, jump tuck, limbs & billowing military cape
    const chiangAirborne = chiangY > chiangGroundY + 0.08;
    chiang.rig.root.position.set(chiangX, chiangY, chiangZ);
    chiang.rig.root.rotation.set(0, chiangYaw, 0);
    // Keep ground command aura ring anchored on the floor/stair/wall surface beneath Chiang while he leaps
    chiang.auraGroup.position.y = chiangGroundY - chiangY;

    if (chiangAirborne) {
      const jumpLift = THREE.MathUtils.clamp((chiangY - chiangGroundY) / 1.4, 0, 1);
      chiang.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(chiang.rig.leftLeg.rotation.x, -0.42 - jumpLift * 0.16, 1 - Math.exp(-14 * dt));
      chiang.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(chiang.rig.rightLeg.rotation.x, 0.34 + jumpLift * 0.12, 1 - Math.exp(-14 * dt));
      chiang.rig.torso.rotation.x = THREE.MathUtils.lerp(chiang.rig.torso.rotation.x, 0.14, 1 - Math.exp(-12 * dt));
      chiang.rig.hips.position.y = 0.85;
      chiang.capePivot.rotation.x = THREE.MathUtils.clamp(0.45 - chiangVelY * 0.06, 0.16, 0.95);
    } else if (chiangMoving) {
      chiangWalkPhase += dt * (chiangSprinting ? 12.5 : 8.2);
      const stride = Math.sin(chiangWalkPhase) * (chiangSprinting ? 0.62 : 0.44);
      chiang.rig.leftLeg.rotation.x = stride;
      chiang.rig.rightLeg.rotation.x = -stride;
      chiang.rig.torso.rotation.x = chiangSprinting ? 0.16 : 0.07;
      chiang.rig.hips.position.y = 0.85 + Math.abs(Math.cos(chiangWalkPhase)) * 0.045;
      chiang.capePivot.rotation.x = 0.28 + (chiangSprinting ? 0.34 : 0.16) + Math.sin(chiangWalkPhase * 2) * 0.08;
    } else {
      chiang.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(chiang.rig.leftLeg.rotation.x, -0.06, 1 - Math.exp(-10 * dt));
      chiang.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(chiang.rig.rightLeg.rotation.x, 0.06, 1 - Math.exp(-10 * dt));
      chiang.rig.torso.rotation.x = THREE.MathUtils.lerp(chiang.rig.torso.rotation.x, 0.02, 1 - Math.exp(-10 * dt));
      chiang.rig.hips.position.y = 0.85;
      chiang.capePivot.rotation.x = 0.08 + Math.sin(elapsedSec * 2.4) * 0.05;
    }

    // Track real world velocity & drive 國民革命軍旗 pole sway + apparent-headwind XPBD cloth so it streams back vividly whenever Chiang moves!
    const invDtSafe = dt > 0.001 ? 1 / dt : 60;
    const rawVx = THREE.MathUtils.clamp((chiangX - chiangPrevX) * invDtSafe, -14, 14);
    const rawVy = THREE.MathUtils.clamp((chiangY - chiangPrevY) * invDtSafe, -12, 12);
    const rawVz = THREE.MathUtils.clamp((chiangZ - chiangPrevZ) * invDtSafe, -14, 14);
    chiangPrevX = chiangX;
    chiangPrevY = chiangY;
    chiangPrevZ = chiangZ;
    const velSmooth = 1 - Math.exp(-12 * dt);
    chiangVelX += (rawVx - chiangVelX) * velSmooth;
    chiangVelYActual += (rawVy - chiangVelYActual) * velSmooth;
    chiangVelZ += (rawVz - chiangVelZ) * velSmooth;
    chiangMoveSpeed = Math.hypot(chiangVelX, chiangVelZ);

    if (chiang.nraFlagGroup.visible) {
      const speedNorm = Math.min(1.4, chiangMoveSpeed / 6.2);
      const stepBob = chiangMoving ? Math.abs(Math.cos(chiangWalkPhase)) * (chiangSprinting ? 0.065 : 0.038) : 0;
      const stepSwayPitch = chiangMoving ? Math.sin(chiangWalkPhase) * (chiangSprinting ? 0.11 : 0.065) : 0;
      const stepSwayRoll = chiangMoving ? Math.cos(chiangWalkPhase) * (chiangSprinting ? 0.095 : 0.055) : 0;

      if (chiangIsTwoHanded || chiangRallyAnimTimer > 0 || chiangStrikeAnimTimer > 0) {
        chiang.nraFlagGroup.position.set(0.36, 0.22 + stepBob, -0.06);
        chiang.nraFlagGroup.rotation.set(
          -0.14 - speedNorm * 0.22 + stepSwayPitch * 0.65,
          0,
          -0.12 + stepSwayRoll * 0.55,
        );
      } else {
        chiang.nraFlagGroup.position.set(0.34, 0.14 + stepBob, 0.18);
        chiang.nraFlagGroup.rotation.set(
          0.06 - speedNorm * 0.28 + stepSwayPitch,
          0,
          -0.06 + stepSwayRoll,
        );
      }

      // Compute combined apparent wind (global wind - Chiang's world velocity) in Chiang's local frame
      const gw = getGlobalWindState();
      const windWorldSpd = gw.strength * 5.8 + gw.typhoonLevel * 12.0 + gw.stormLevel * 4.5;
      const appWx = gw.dirX * windWorldSpd - chiangVelX;
      const appWz = gw.dirZ * windWorldSpd - chiangVelZ;
      const cosCy = Math.cos(chiangYaw);
      const sinCy = Math.sin(chiangYaw);
      const localAppWx = appWx * cosCy - appWz * sinCy;
      const localAppWz = appWx * sinCy + appWz * cosCy;
      const localAppMag = Math.hypot(localAppWx, localAppWz);
      if (localAppMag > 0.35) {
        const targetFlagYaw = Math.atan2(-localAppWz, localAppWx);
        chiangFlagLocalYaw = lerpAngle(
          chiangFlagLocalYaw,
          targetFlagYaw,
          1 - Math.exp(-Math.min(22, 4.5 + chiangMoveSpeed * 1.9 + gw.typhoonLevel * 8.0) * dt),
        );
      } else if (chiangMoveSpeed < 0.2) {
        chiangFlagLocalYaw = lerpAngle(chiangFlagLocalYaw, Math.PI / 2, 1 - Math.exp(-1.5 * dt));
      }

      // Synchronize typhoon gust pole-whip so Chiang's hand-held flag surges violently with every gust!
      const gustPulse =
        gw.typhoonLevel *
        (0.55 +
          0.45 *
            Math.max(
              0,
              Math.sin(elapsedSec * 5.0) * 0.65 + Math.sin(elapsedSec * 9.8 + 0.7) * 0.35,
            ));
      const poleWhipPitch =
        gw.typhoonLevel * 0.24 * Math.sin(elapsedSec * 7.2 + 0.4) + gustPulse * 0.14;
      const poleWhipRoll =
        gw.typhoonLevel * 0.28 * Math.cos(elapsedSec * 8.5 + 1.1) + gustPulse * 0.16;
      chiang.nraFlagGroup.rotation.x += poleWhipPitch;
      chiang.nraFlagGroup.rotation.z += poleWhipRoll;

      // Inject ONLY Chiang's own motion headwind into cloth local coordinates (global wind handled inside XPBD)
      const motLocalWx = -chiangVelX * cosCy + chiangVelZ * sinCy;
      const motLocalWz = -chiangVelX * sinCy - chiangVelZ * cosCy;
      const cosFy = Math.cos(chiangFlagLocalYaw);
      const sinFy = Math.sin(chiangFlagLocalYaw);
      const clothVx = motLocalWx * cosFy - motLocalWz * sinFy;
      const clothVz = motLocalWx * sinFy + motLocalWz * cosFy;

      updateHoistedFlagWave(chiang.nraFlagMesh, chiang.nraFlagCloth, elapsedSec, 4.1, {
        dt,
        baseYaw: chiangFlagLocalYaw,
        windSpeed:
          5.8 +
          gw.typhoonLevel * 22.0 +
          gw.stormLevel * 7.5 +
          gw.gustiness * 9.0 +
          Math.min(10, chiangMoveSpeed * 1.4),
        amplitude: 0.145 + gw.typhoonLevel * 0.32 + gw.gustiness * 0.14,
        swayAmp:
          (chiangSprinting ? 0.22 : chiangMoving ? 0.15 : 0.095) +
          gw.typhoonLevel * 0.36 +
          gw.gustiness * 0.16,
        carrySpeed: chiangMoveSpeed,
        carryLocalVx: clothVx * 1.35,
        carryLocalVy: -chiangVelYActual * 0.85,
        carryLocalVz: clothVz * 1.35,
      });
    }

    // Tactical combat stances: bladed torso, cheek weld, forward C-clamp support grip, low-ready patrol, high-port sprint carry & Weaver/compressed pistol grip
    const shotKick3p =
      chiangBoltCycle *
      (chiangIsType73
        ? 0.24
        : chiangIsAk
          ? 0.22
          : chiangIsGlock
            ? 0.2
            : chiangIsPpsh
              ? 0.15
              : chiangIsMp40
                ? 0.14
                : chiangIsSten
                  ? 0.13
                  : 0.25);
    const chiangAimHeld = Boolean(chiangControl?.aiming);
    const chiangEngaged =
      chiangAimHeld ||
      chiangFireHeld ||
      chiangFlashTimer > 0 ||
      chiangBurstLeft > 0 ||
      shotKick3p > 0.01;
    const armSmooth = 1 - Math.exp(-14 * dt);
    const breathSway = Math.sin(elapsedSec * 2.1) * 0.018;
    const strideBob = chiangMoving ? Math.sin(chiangWalkPhase) : 0;
    const strideBounce = chiangMoving ? Math.abs(Math.cos(chiangWalkPhase)) : 0;

    let tTorsoY = 0;
    let tTorsoZ = 0;
    let tHeadX = 0.02;
    let tHeadY = 0;
    let tHeadZ = 0;
    let rArmX = -1.04;
    let rArmY = 0.14;
    let rArmZ = -0.06;
    let rForeX = -0.44;
    let lArmX = -0.92;
    let lArmY = 0.12;
    let lArmZ = 0.14;
    let lForeX = -0.42;

    if (chiangIsTwoHanded) {
      // Straight, level shoulder-welded two-handed stance (zero sideways cant on weapon!)
      if (chiangEngaged) {
        tTorsoY = -0.18;
        tTorsoZ = 0;
        tHeadX = 0.06 - shotKick3p * 0.18;
        tHeadY = 0.18;
        tHeadZ = 0;
        rArmX = -1.04 - shotKick3p * 0.42;
        rArmY = 0.18;
        rArmZ = 0.02;
        rForeX = -0.44 - shotKick3p * 0.3;
        lArmX = -1.18 - shotKick3p * 0.34;
        lArmY = 0.42;
        lArmZ = -0.28;
        lForeX = -0.18;
        chiang.rig.torso.rotation.x -= shotKick3p * 0.12;
      } else if (chiangSprinting && chiangMoving) {
        // Upright high-retention sprint carry with gun held straight & level
        tTorsoY = -0.12;
        tTorsoZ = 0;
        tHeadX = -0.04;
        tHeadY = 0.12;
        rArmX = -0.84 + strideBob * 0.06;
        rArmY = 0.12;
        rArmZ = 0.04;
        rForeX = -0.34 - strideBounce * 0.04;
        lArmX = -1.12 + strideBob * 0.06;
        lArmY = 0.24;
        lArmZ = -0.22;
        lForeX = -0.2;
      } else {
        // Level low-ready patrol stance (upright barrel, straight downrange)
        tTorsoY = -0.14;
        tTorsoZ = 0;
        tHeadX = 0.03;
        tHeadY = 0.14;
        tHeadZ = 0;
        rArmX = -0.92 + breathSway + strideBob * 0.04;
        rArmY = 0.14;
        rArmZ = 0.02;
        rForeX = -0.42 - strideBounce * 0.03;
        lArmX = -1.12 + breathSway * 0.75 + strideBob * 0.04;
        lArmY = 0.32;
        lArmZ = -0.26;
        lForeX = -0.18;
      }
    } else if (chiangEngaged) {
      // Straight upright handgun Weaver / Isosceles stance (zero sideways roll!)
      const oneHandFlag = chiangHoldFlag;
      tTorsoY = oneHandFlag ? -0.12 : -0.1;
      tHeadX = 0.05 - shotKick3p * 0.18;
      tHeadY = oneHandFlag ? 0.12 : 0.1;
      tHeadZ = 0;
      rArmX = (oneHandFlag ? -1.36 : -1.04) - shotKick3p * 0.78;
      rArmY = oneHandFlag ? 0.12 : 0.1;
      rArmZ = 0.0;
      rForeX = (oneHandFlag ? -0.12 : -0.44) - shotKick3p * 0.34;
      chiang.rig.torso.rotation.x -= shotKick3p * 0.12;
      if (oneHandFlag) {
        lArmX = -0.94 + strideBob * 0.05;
        lArmY = 0.12;
        lArmZ = 0.14;
        lForeX = -0.44;
      } else {
        lArmX = -1.24 - shotKick3p * 0.6;
        lArmY = 0.28;
        lArmZ = -0.42;
        lForeX = -0.2;
      }
    } else if (chiangSprinting && chiangMoving) {
      // Upright tactical retention sprint carry (gun stays level & straight)
      tTorsoY = -0.08;
      tHeadX = -0.03;
      tHeadY = 0.08;
      rArmX = -0.94 + strideBob * 0.08;
      rArmY = 0.08;
      rArmZ = 0.0;
      rForeX = -0.58 - strideBounce * 0.05;
      if (chiangHoldFlag) {
        lArmX = -0.92 + strideBob * 0.06;
        lArmY = 0.12;
        lArmZ = 0.14;
        lForeX = -0.42;
      } else {
        lArmX = -1.06 + strideBob * 0.06;
        lArmY = 0.22;
        lArmZ = -0.38;
        lForeX = -0.3;
      }
    } else {
      // Upright compressed tactical ready (muzzle dead-straight forward)
      tTorsoY = -0.08;
      tHeadX = 0.03;
      tHeadY = 0.08;
      rArmX = -0.94 + breathSway + strideBob * 0.04;
      rArmY = 0.08;
      rArmZ = 0.0;
      rForeX = -0.52;
      if (chiangHoldFlag) {
        lArmX = -0.92 + strideBob * 0.05;
        lArmY = 0.12;
        lArmZ = 0.14;
        lForeX = -0.42;
      } else {
        lArmX = -1.1 + breathSway * 0.75 + strideBob * 0.04;
        lArmY = 0.22;
        lArmZ = -0.42;
        lForeX = -0.24;
      }
    }

    // Override arms during active reload so 3rd-person Chiang visibly swaps magazines & racks the bolt!
    if (chiangReloading) {
      const rp3 = chiangReloadProgress;
      const cantIn = relSS(0.0, 0.16, rp3) * (1 - relSS(0.84, 1.0, rp3));
      const dropMag = relSS(0.16, 0.36, rp3) * (1 - relSS(0.5, 0.68, rp3));
      const rackAct = relSS(0.68, 0.78, rp3) * (1 - relSS(0.82, 0.94, rp3));
      tTorsoY = THREE.MathUtils.lerp(tTorsoY, -0.22, cantIn);
      rArmX = THREE.MathUtils.lerp(rArmX, -0.78, cantIn);
      rArmZ = THREE.MathUtils.lerp(rArmZ, 0.42, cantIn);
      rForeX = THREE.MathUtils.lerp(rForeX, -0.58, cantIn);
      lArmX = THREE.MathUtils.lerp(lArmX, -0.55 - 0.65 * rackAct, cantIn) + 0.35 * dropMag;
      lArmY = THREE.MathUtils.lerp(lArmY, 0.22 + 0.25 * rackAct, cantIn);
      lArmZ = THREE.MathUtils.lerp(lArmZ, -0.32 - 0.28 * rackAct, cantIn);
      lForeX = THREE.MathUtils.lerp(lForeX, -0.88 + 0.45 * dropMag, cantIn);
    }

    // Override left arm for heroic 中正劍 rally / strike gestures while keeping torso natural
    if (chiangRallyAnimTimer > 0) {
      tTorsoY = 0.12;
      tHeadY = -0.08;
      tHeadX = -0.06;
      lArmX = -2.75;
      lArmY = 0;
      lArmZ = -0.22;
      lForeX = -0.1;
    } else if (chiangStrikeAnimTimer > 0) {
      tTorsoY = 0.18;
      tHeadY = -0.12;
      lArmX = -1.55;
      lArmY = 0;
      lArmZ = -0.08;
      lForeX = -0.05;
    }

    chiang.rig.torso.rotation.y = THREE.MathUtils.lerp(chiang.rig.torso.rotation.y, tTorsoY, armSmooth);
    chiang.rig.torso.rotation.z = THREE.MathUtils.lerp(chiang.rig.torso.rotation.z, tTorsoZ, armSmooth);
    chiang.rig.head.rotation.x = THREE.MathUtils.lerp(chiang.rig.head.rotation.x, tHeadX, armSmooth);
    chiang.rig.head.rotation.y = THREE.MathUtils.lerp(chiang.rig.head.rotation.y, tHeadY, armSmooth);
    chiang.rig.head.rotation.z = THREE.MathUtils.lerp(chiang.rig.head.rotation.z, tHeadZ, armSmooth);

    chiang.rig.rightArm.rotation.set(
      THREE.MathUtils.lerp(chiang.rig.rightArm.rotation.x, rArmX, armSmooth),
      THREE.MathUtils.lerp(chiang.rig.rightArm.rotation.y, rArmY, armSmooth),
      THREE.MathUtils.lerp(chiang.rig.rightArm.rotation.z, rArmZ, armSmooth),
    );
    chiang.rig.rightForearm.rotation.x = THREE.MathUtils.lerp(chiang.rig.rightForearm.rotation.x, rForeX, armSmooth);

    chiang.rig.leftArm.rotation.set(
      THREE.MathUtils.lerp(chiang.rig.leftArm.rotation.x, lArmX, armSmooth),
      THREE.MathUtils.lerp(chiang.rig.leftArm.rotation.y, lArmY, armSmooth),
      THREE.MathUtils.lerp(chiang.rig.leftArm.rotation.z, lArmZ, armSmooth),
    );
    chiang.rig.leftForearm.rotation.x = THREE.MathUtils.lerp(chiang.rig.leftForearm.rotation.x, lForeX, armSmooth);

    // Helper: advance dying/dead collapse physics for any CombatEnemyUnit
    const stepEnemyCorpse = (u: CombatEnemyUnit, respawnSec: number, resetPosOnRespawn: boolean) => {
      u.corpseTimer += dt;
      if (u.muzzleMesh) u.muzzleMesh.visible = false;

      if (u.curY > 0.16 || u.velY > 0) {
        u.velY -= 16.8 * dt;
        u.curX += u.velX * dt;
        u.curY += u.velY * dt;
        u.curZ += u.velZ * dt;
        if (u.curY <= 0.16) {
          u.curY = 0.16;
          u.velY = 0;
          u.velX *= 0.25;
          u.velZ *= 0.25;
          if (u.poolIdx < 0) {
            u.poolIdx = spawnBloodPool(u.curX, u.curZ);
          }
        }
      } else {
        u.velX *= Math.max(0, 1 - 9 * dt);
        u.velZ *= Math.max(0, 1 - 9 * dt);
        u.curX += u.velX * dt;
        u.curZ += u.velZ * dt;
        if (u.poolIdx < 0) {
          u.poolIdx = spawnBloodPool(u.curX, u.curZ);
        }
      }

      if (u.ragdoll && u.ragdoll.active) {
        u.curYaw = stepEnemyRagdoll(
          u.ragdoll,
          u.rig,
          dt,
          u.curX,
          u.curY,
          u.curZ,
          u.curYaw,
        );
      } else {
        const ft = u.fallT * u.fallT * (3 - 2 * u.fallT);
        u.fallT = Math.min(1, u.fallT + dt * 3.6);
        u.rig.root.position.set(u.curX, u.curY, u.curZ);
        u.rig.root.rotation.set(
          u.fallDir * ft * Math.PI * 0.48,
          u.curYaw + u.fallSpin * ft,
          u.fallRoll * ft,
        );
      }

      if (u.poolIdx >= 0 && u.corpseTimer > respawnSec - 0.85) {
        bloodPools[u.poolIdx].fading = true;
      }

      if (u.corpseTimer >= respawnSec) {
        u.state = 'alive';
        u.hp = u.maxHp;
        u.corpseTimer = 0;
        u.velX = 0;
        u.velY = 0;
        u.velZ = 0;
        u.fallT = 0;
        u.deathKind = undefined;
        u.staggerTimer = 0;
        u.woundStage = 0;
        u.curY = 0.02;
        if (resetPosOnRespawn) {
          u.curX = u.spawnX;
          u.curZ = u.spawnZ;
        }
        u.curYaw = Math.PI;
        u.lastShotCycle = -1;
        u.shotDealt = false;
        u.poolIdx = -1;
        if (u.ragdoll) {
          resetEnemyRagdoll(u.ragdoll, u.rig, u.curYaw);
        } else {
          u.rig.hips.position.y = 0.84;
          u.rig.head.rotation.set(0, 0, 0);
          u.rig.torso.rotation.x = 0;
          u.rig.root.rotation.set(0, u.curYaw, 0);
          u.rig.leftArm.rotation.set(0, 0, 0);
          u.rig.rightArm.rotation.set(0, 0, 0);
        }
        if (u.rig.root.children[0]) u.rig.root.children[0].visible = true;
      }
    };

    let anyEnemyTracer = false;
    let enemyTracerDirty = false;
    let enemyTracerSlot = 0;
    const hideEnemyTracer = (slot: number) => {
      if (enemyTracerParked[slot]) return;
      enemyTracerParked[slot] = 1;
      enemyTracerDirty = true;
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      enemyTracerInst.setMatrixAt(slot, _dummy.matrix);
    };
    let tracerDirty = false;
    const parkFriendTracer = (slot: number) => {
      if (tracerParked[slot]) return;
      tracerParked[slot] = 1;
      tracerDirty = true;
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      tracerInst.setMatrixAt(slot, _dummy.matrix);
    };

    const effectiveOrder: ArmyOrder =
      activeDefense && (armyOrder === 'patrol' || armyOrder === 'drill') ? 'hold' : armyOrder;
    const lmgSupportFire =
      !isOnFire &&
      (activeDefense ||
        armyOrder === 'charge' ||
        enemyArtilleryActive ||
        armyVolleyTimer > 0 ||
        (armyDirectActive && armyFireAllowed));

    const exp8dt = 1 - Math.exp(-8 * dt);
    const exp10dt = 1 - Math.exp(-10 * dt);
    const exp12dt = 1 - Math.exp(-12 * dt);

    // 0. Always-visible Enemy Camp Guards (Patrol camp in peace, fire back during defense, die for real on shots/mortar)
    for (let g = 0; g < campGuards.length; g++) {
      const cg = campGuards[g];
      cg.staggerTimer = Math.max(0, (cg.staggerTimer ?? 0) - dt);
      cg.hitFlinch = Math.max(0, cg.hitFlinch - dt * 2.6);

      if (cg.state === 'dead') {
        cg.rig.root.visible = true;
        cg.flashlightGroup.visible = false;
        stepEnemyCorpse(cg, 10.5, true);
        hideEnemyTracer(enemyTracerSlot++);
        continue;
      }

      cg.rig.root.visible = true;
      cg.flashlightGroup.visible = flashlightActive;
      if (!activeDefense) {
        if (cg.muzzleMesh) cg.muzzleMesh.visible = false;
        cg.lastShotCycle = -1;
        if (cg.patrolSpanX > 0.1) {
          const w = Math.sin(elapsedSec * 0.55 + cg.phaseOffset);
          const dir = Math.cos(elapsedSec * 0.55 + cg.phaseOffset) >= 0 ? 1 : -1;
          cg.curX = cg.spawnX + w * cg.patrolSpanX * 0.5;
          cg.curZ = cg.spawnZ;
          cg.curYaw = dir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
          cg.rig.root.position.set(cg.curX, 0.02, cg.curZ);
          cg.rig.root.rotation.set(0, cg.curYaw, 0);
          const step = Math.sin(elapsedSec * 4.4 + cg.phaseOffset) * 0.42;
          cg.rig.leftLeg.rotation.x = step;
          cg.rig.rightLeg.rotation.x = -step;
          if (flashlightActive) {
            cg.rig.leftArm.rotation.set(
              -0.96,
              Math.sin(elapsedSec * 1.45 + cg.phaseOffset) * 0.36,
              0,
            );
            cg.rig.leftForearm.rotation.x = -0.32;
          } else {
            cg.rig.leftArm.rotation.set(-step * 0.45, 0, 0);
            cg.rig.leftForearm.rotation.x = -0.18;
          }
          cg.rig.rightArm.rotation.set(-0.55, 0, 0);
          cg.rig.torso.rotation.x = 0.02;
        } else {
          cg.curX = cg.spawnX;
          cg.curZ = cg.spawnZ;
          cg.curYaw = Math.PI + Math.sin(elapsedSec * 0.6 + cg.phaseOffset) * 0.25;
          cg.rig.root.position.set(cg.curX, 0.02, cg.curZ);
          cg.rig.root.rotation.set(0, cg.curYaw, 0);
          cg.rig.leftLeg.rotation.x = 0;
          cg.rig.rightLeg.rotation.x = 0;
          cg.rig.rightArm.rotation.set(-0.55, 0, 0);
          if (flashlightActive) {
            cg.rig.leftArm.rotation.set(
              -0.96,
              Math.sin(elapsedSec * 1.45 + cg.phaseOffset) * 0.4,
              0,
            );
            cg.rig.leftForearm.rotation.x = -0.32;
          } else {
            cg.rig.leftArm.rotation.set(-0.4, 0, 0);
            cg.rig.leftForearm.rotation.x = -0.18;
          }
          cg.rig.torso.rotation.x = 0;
        }
        hideEnemyTracer(enemyTracerSlot++);
        continue;
      }

      // Active defense: camp guards aim & return long-range rifle fire north
      let cgRegIdx = cgTargetIdx[g];
      let cgRegUnit = cgRegIdx >= 0 ? regularTroops[cgRegIdx] : undefined;
      cgRetargetTimer[g] -= dt;
      if (
        !cgRegUnit ||
        !cgRegUnit.rig.root.visible ||
        cgRegUnit.state !== 'alive' ||
        cgRetargetTimer[g] <= 0
      ) {
        const foundCg = findNearestLivingRegular(cg.curX, cg.curZ);
        if (foundCg) {
          cgRegIdx = foundCg.idx;
          cgRegUnit = foundCg.unit;
        } else {
          cgRegIdx = -1;
          cgRegUnit = undefined;
        }
        cgTargetIdx[g] = cgRegIdx;
        cgRetargetTimer[g] = 0.14 + (g % 5) * 0.025;
      }
      const hasCgTarget = Boolean(cgRegUnit && cgRegIdx >= 0);
      const targX = cgRegUnit ? cgRegUnit.curX : 6.4;
      const targZ = cgRegUnit ? cgRegUnit.curZ : 20.0;
      cg.curYaw = lerpAngle(cg.curYaw, Math.atan2(targX - cg.curX, targZ - cg.curZ), exp8dt);
      cg.rig.root.position.set(cg.curX, 0.02, cg.curZ);
      const cgWound = cg.woundStage ?? 0;
      const cgStagger = (cg.staggerTimer ?? 0) > 0 ? Math.min(1, (cg.staggerTimer ?? 0) / 0.55) : 0;
      const cgWobble = cgWound > 0 ? Math.sin(elapsedSec * (3.2 + cgWound * 1.4) + cg.phaseOffset) * (0.045 * cgWound) : 0;
      cg.rig.hips.position.y = 0.84 - cgWound * 0.085 - cgStagger * 0.04;
      cg.rig.root.rotation.set(-cg.hitFlinch * 0.36 + cgWound * 0.08, cg.curYaw, cgStagger * 0.11 + cgWobble);
      cg.rig.leftLeg.rotation.x = -0.22 - cgWound * 0.14;
      cg.rig.rightLeg.rotation.x = 0.24 - cgWound * 0.08;
      cg.rig.torso.rotation.x = 0.14 + cgWound * 0.15 + cgStagger * 0.16 - cg.hitFlinch * 0.28;
      cg.rig.head.rotation.x = -cg.hitFlinch * 0.24 + cgWound * 0.1;
      cg.rig.rightArm.rotation.set(-1.24, 0, 0);
      cg.rig.rightForearm.rotation.x = -0.35;
      cg.rig.leftArm.rotation.set(-1.3, 0, 0);
      cg.rig.leftForearm.rotation.x = -0.22;

      const cadence = 2.05;
      const ft = elapsedSec + g * 0.47;
      const cycle = Math.floor(ft / cadence);
      const phase = (ft % cadence) / cadence;

      const cgTargetY = cgRegUnit ? Math.max(1.08, cgRegUnit.curY + 1.05) : 1.08;
      if (cycle !== cg.lastShotCycle) {
        cg.lastShotCycle = cycle;
        cg.shotDealt = false;
        const cgBlocked =
          hasCgTarget &&
          raycastWorldWalls(
            cg.curX,
            1.25,
            cg.curZ,
            targX,
            cgTargetY,
            targZ,
            worldColliders,
            worldColliderCount,
            _sentryWallHit,
          );
        cg.shotBlocked = cgBlocked;
        if (cgBlocked) {
          cg.shotEndX = _sentryWallHit.x;
          cg.shotEndY = _sentryWallHit.y;
          cg.shotEndZ = _sentryWallHit.z;
          cg.shotTargetRegIdx = -1;
        } else {
          cg.shotEndX = targX;
          cg.shotEndY = cgTargetY;
          cg.shotEndZ = targZ;
          cg.shotTargetRegIdx = cgRegIdx;
          if (phase < 0.24 && g % 2 === 0 && hasCgTarget) {
            onEnemyShot?.();
          }
        }
      }
      if (cg.muzzleMesh) cg.muzzleMesh.visible = phase < 0.1 && hasCgTarget;

      if (phase >= 0.18 && !cg.shotDealt && cg.shotTargetRegIdx >= 0) {
        cg.shotDealt = true;
        const tReg = regularTroops[cg.shotTargetRegIdx];
        if (tReg && tReg.state === 'alive') {
          const behindSandbag = !rallyPoint && effectiveOrder === 'hold';
          const dmg = behindSandbag ? 5 : 10;
          damageRegular(cg.shotTargetRegIdx, dmg, tReg.curX - cg.curX, tReg.curZ - cg.curZ);
        }
      }

      if (phase < 0.22 && cg.muzzleAnchor && hasCgTarget) {
        anyEnemyTracer = true;
        muzzleWorld.set(
          cg.curX + Math.sin(cg.curYaw) * 0.72,
          1.24,
          cg.curZ + Math.cos(cg.curYaw) * 0.72,
        );
        if (cg.shotBlocked && cg.shotEndX !== undefined) {
          targetWorld.set(cg.shotEndX, cg.shotEndY ?? 1.15, cg.shotEndZ ?? targZ);
        } else {
          targetWorld.set(targX, cgTargetY, targZ);
        }
        _dummy.position.lerpVectors(muzzleWorld, targetWorld, phase / 0.22);
        dirScratch.subVectors(targetWorld, muzzleWorld).normalize();
        _dummy.lookAt(
          _dummy.position.x + dirScratch.x,
          _dummy.position.y + dirScratch.y,
          _dummy.position.z + dirScratch.z,
        );
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        const cgSlot = enemyTracerSlot++;
        enemyTracerParked[cgSlot] = 0;
        enemyTracerDirty = true;
        enemyTracerInst.setMatrixAt(cgSlot, _dummy.matrix);
      } else {
        hideEnemyTracer(enemyTracerSlot++);
      }
    }

    // 1. Update 18 Raiders + 24 North Korean KPA Soldiers (Assault / Flank / Surge / Ground Target + Collision Physics + Satchel Gate Siege)
    const raiderRespawnSec = enemyOrder === 'surge' ? 0.72 : 1.45;
    const njGateLocked = nanjingProgress >= 0.35 && !nanjingFortress.isGateOpen();
    for (let i = 0; i < intruders.length; i++) {
      const intr = intruders[i];
      intr.staggerTimer = Math.max(0, (intr.staggerTimer ?? 0) - dt);
      intr.hitFlinch = Math.max(0, intr.hitFlinch - dt * 2.6);
      intr.meleeCooldown = Math.max(0, intr.meleeCooldown - dt);
      if (intr.flagMesh && intr.flagCloth) {
        const iSpd = intr.state === 'alive' ? Math.hypot(intr.velX, intr.velZ) : 0;
        updateHoistedFlagWave(intr.flagMesh, intr.flagCloth, elapsedSec, intr.phaseOffset, {
          dt,
          windSpeed: 6.0 + Math.min(5.0, iSpd * 0.9),
          amplitude: 0.135,
          swayAmp: 0.1 + Math.min(0.1, iSpd * 0.02),
          carrySpeed: iSpd,
          carryLocalVx: iSpd * 0.8,
        });
      }

      if (!activeDefense) {
        if ((intr.isKpa || intr.isManchukuo || enemyOrder === 'surge') && !isOnFire) {
          intrPeaceResetDone[i] = 0;
          // 24 KPA + 24 Manchukuo soldiers stand visibly on the opposite line even at peace — and stay killable!
          intr.rig.root.visible = true;
          if (intr.muzzleMesh) intr.muzzleMesh.visible = false;
          if (intr.state === 'dead') {
            intr.flashlightGroup.visible = false;
            stepEnemyCorpse(intr, raiderRespawnSec, true);
            hideEnemyTracer(enemyTracerSlot++);
            continue;
          }
          const isFrontLineRegular = Boolean(intr.isKpa || intr.isManchukuo);
          const musterX = isFrontLineRegular
            ? intr.spawnX + Math.sin(elapsedSec * 0.55 + intr.phaseOffset) * 0.45
            : -10.2 + (i % 9) * 2.55;
          const musterZ = isFrontLineRegular ? intr.spawnZ : 34.4 + Math.floor(i / 9) * 2.1;
          const mdx = musterX - intr.curX;
          const mdz = musterZ - intr.curZ;
          const mDist = Math.hypot(mdx, mdz);
          const mMoving = intr.wasMoving ? mDist > 0.08 : mDist > 0.2;
          intr.wasMoving = mMoving;
          if (mMoving) {
            const mStep = Math.min(mDist, (isFrontLineRegular ? 2.4 : 4.4) * dt);
            intr.curX += (mdx / mDist) * mStep;
            intr.curZ += (mdz / mDist) * mStep;
            intr.curYaw = lerpAngle(intr.curYaw, Math.atan2(mdx, mdz), exp8dt);
            intr.walkPhase += dt * 6.5;
            const mWalk = Math.sin(intr.walkPhase) * 0.36;
            intr.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(intr.rig.leftLeg.rotation.x, mWalk, exp12dt);
            intr.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(intr.rig.rightLeg.rotation.x, -mWalk, exp12dt);
          } else {
            intr.curX = THREE.MathUtils.lerp(intr.curX, musterX, exp10dt);
            intr.curZ = THREE.MathUtils.lerp(intr.curZ, musterZ, exp10dt);
            intr.curYaw = lerpAngle(intr.curYaw, Math.PI, exp8dt);
            intr.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(intr.rig.leftLeg.rotation.x, 0, exp12dt);
            intr.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(intr.rig.rightLeg.rotation.x, 0, exp12dt);
          }
          resolveCircleVsWorld(intr.curX, 0.02, intr.curZ, 0.36, worldColliders, worldColliderCount, _colOut);
          intr.curX = _colOut.x;
          intr.curZ = _colOut.z;
          intr.curY = 0.02;
          intr.rig.torso.rotation.x = 0.02;
          intr.rig.rightArm.rotation.set(-0.55, 0, 0);
          intr.flashlightGroup.visible = flashlightActive;
          if (intr.flagMesh) {
            intr.rig.leftArm.rotation.set(-0.85, 0, 0);
            intr.rig.leftForearm.rotation.x = -0.35;
          } else if (flashlightActive) {
            intr.rig.leftArm.rotation.set(
              -0.96,
              Math.sin(elapsedSec * 1.5 + intr.phaseOffset) * 0.34,
              0,
            );
            intr.rig.leftForearm.rotation.x = -0.32;
          } else {
            intr.rig.leftArm.rotation.set(-0.35, 0, 0);
            intr.rig.leftForearm.rotation.x = -0.18;
          }
          intr.rig.root.position.set(intr.curX, intr.curY, intr.curZ);
          intr.rig.root.rotation.set(0, intr.curYaw, 0);
          intr.lastShotCycle = -1;
          hideEnemyTracer(enemyTracerSlot++);
          continue;
        }
        if (!intrPeaceResetDone[i]) {
          intrPeaceResetDone[i] = 1;
          intr.rig.root.visible = false;
          intr.flashlightGroup.visible = false;
          if (intr.muzzleMesh) intr.muzzleMesh.visible = false;
          intr.state = 'alive';
          intr.hp = intr.maxHp;
          intr.curX = intr.spawnX;
          intr.curY = 0.02;
          intr.curZ = intr.spawnZ;
          intr.curYaw = Math.PI;
          intr.corpseTimer = 0;
          intr.fallT = 0;
          intr.velX = 0;
          intr.velY = 0;
          intr.velZ = 0;
          intr.lastShotCycle = -1;
          if (intr.poolIdx >= 0) {
            bloodPools[intr.poolIdx].active = false;
            intr.poolIdx = -1;
          }
          intr.rig.root.rotation.set(0, Math.PI, 0);
          if (intr.rig.root.children[0]) intr.rig.root.children[0].visible = true;
        }
        hideEnemyTracer(enemyTracerSlot++);
        continue;
      }

      intrPeaceResetDone[i] = 0;
      intr.rig.root.visible = true;

      if (intr.state === 'dead') {
        intr.flashlightGroup.visible = false;
        stepEnemyCorpse(intr, raiderRespawnSec, true);
        hideEnemyTracer(enemyTracerSlot++);
        continue;
      }
      intr.flashlightGroup.visible = flashlightActive;

      // Living Raider & KPA AI: follow player invasion target, South Small City defense, or assault
      let cachedIntrIdx = intrTargetIdx[i];
      let cachedIntrUnit = cachedIntrIdx >= 0 ? regularTroops[cachedIntrIdx] : undefined;
      intrRetargetTimer[i] -= dt;
      if (
        !cachedIntrUnit ||
        !cachedIntrUnit.rig.root.visible ||
        cachedIntrUnit.state !== 'alive' ||
        intrRetargetTimer[i] <= 0
      ) {
        const foundIntrReg = findNearestLivingRegular(intr.curX, intr.curZ);
        if (foundIntrReg) {
          cachedIntrIdx = foundIntrReg.idx;
          cachedIntrUnit = foundIntrReg.unit;
        } else {
          cachedIntrIdx = -1;
          cachedIntrUnit = undefined;
        }
        intrTargetIdx[i] = cachedIntrIdx;
        intrRetargetTimer[i] = 0.14 + (i % 6) * 0.022;
      }
      const nearestReg =
        cachedIntrUnit && cachedIntrIdx >= 0
          ? {
              unit: cachedIntrUnit,
              idx: cachedIntrIdx,
              dist: Math.hypot(cachedIntrUnit.curX - intr.curX, cachedIntrUnit.curZ - intr.curZ),
            }
          : null;
      let goalX = nearestReg ? nearestReg.unit.curX + ((i % 3) - 1) * 1.15 : intr.targetX;
      let goalZ = nearestReg ? nearestReg.unit.curZ : intr.targetZ;
      let wallDefenderY = 0;

      if (enemyTargetPoint) {
        const spreadAngle = (i / intruders.length) * Math.PI * 2;
        const spreadR = 0.85 + (i % 3) * 0.95;
        goalX = enemyTargetPoint.x + Math.cos(spreadAngle) * spreadR;
        goalZ = enemyTargetPoint.z + Math.sin(spreadAngle) * spreadR;
      } else if (enemyOrder === 'defense') {
        // Enemy City Defense (敵軍城防): garrison South Small City (南關小城) North Gatehouse, Curtain Walls, & Corner Bastions
        if (i < 4) {
          // 4 marksmen atop South Small City North Gatehouse Watchtower Deck (南關小城城門樓上)
          const gateSlots = [-4.45, -2.65, -0.35, 1.45];
          goalX = gateSlots[i];
          goalZ = 39.32;
          wallDefenderY = 4.40;
        } else if (i < 14) {
          // 10 wall-top marksmen along South Small City North Curtain Walls & Corner Bastions
          const wi = i - 4;
          const isWestWall = wi % 2 === 0;
          const slot = Math.floor(wi / 2); // 0..4
          if (slot === 0) {
            goalX = isWestWall ? -13.4 : 10.4;
            goalZ = 40.4;
            wallDefenderY = 4.27;
          } else {
            goalX = isWestWall ? -12.0 + (slot - 1) * 1.65 : 2.35 + (slot - 1) * 1.65;
            goalZ = 40.4;
            wallDefenderY = 3.77;
          }
        } else if (i < 24) {
          // 10 outer gate & front wall sandbag defenders right outside South Small City North Wall
          const k = i - 14;
          goalX = k < 4 ? -3.1 + k * 1.1 : k < 7 ? -10.5 + (k - 4) * 2.2 : 3.2 + (k - 7) * 2.2;
          goalZ = 38.6 + (k % 2) * 0.7;
        } else {
          // Inner city gatehouse plaza reserve defenders
          const k = i - 24;
          goalX = -5.5 + (k % 5) * 2.0;
          goalZ = 42.6 + Math.floor(k / 5) * 1.9;
        }
      }

      // Gate-aware waypoint steering so raiders/KPA funnel cleanly around walls unless wall-mounted
      if (wallDefenderY > 0) {
        _wpOut.x = goalX;
        _wpOut.z = goalZ;
      } else {
        computeNanjingGateWaypoint(
          intr.curX,
          intr.curZ,
          goalX,
          goalZ,
          njGateZ,
          nanjingProgress,
          _wpOut,
          !nanjingForward,
        );
      }
      const dx = _wpOut.x - intr.curX;
      const dz = _wpOut.z - intr.curZ;
      const dist = Math.hypot(dx, dz);
      const directDist = Math.hypot(goalX - intr.curX, goalZ - intr.curZ);
      const desiredStopDist =
        wallDefenderY > 0 || enemyOrder === 'defense'
          ? 0.25
          : enemyTargetPoint
            ? 1.6
            : intr.isSmg
              ? 6.6
              : 9.2;
      const moveYaw =
        wallDefenderY > 0 && directDist <= desiredStopDist
          ? nearestReg
            ? Math.atan2(nearestReg.unit.curX - intr.curX, nearestReg.unit.curZ - intr.curZ)
            : Math.PI
          : Math.atan2(dx, dz);
      intr.curYaw = lerpAngle(intr.curYaw, moveYaw, exp8dt);

      const intrMoving = intr.wasMoving
        ? directDist > desiredStopDist - 0.12 && dist > 0.08
        : directDist > desiredStopDist + 0.08 && dist > 0.2;
      intr.wasMoving = intrMoving;
      if (intrMoving) {
        const speedBoost = enemyOrder === 'surge' ? 1.28 : enemyOrder === 'defense' ? 1.25 : 1.12;
        const intrWoundSpd = intr.woundStage === 1 ? 0.68 : intr.woundStage === 2 ? 0.42 : (intr.woundStage ?? 0) >= 3 ? 0.18 : 1.0;
        const moveSpd = (intr.isSmg ? 4.4 : 3.6) * speedBoost * intrWoundSpd;
        const stepDist = Math.min(dist, moveSpd * dt);
        intr.curX += (dx / Math.max(0.01, dist)) * stepDist;
        intr.curZ += (dz / Math.max(0.01, dist)) * stepDist;

        intr.walkPhase += dt * (intr.isSmg ? 8.6 : 7.2);
        const stride = Math.sin(intr.walkPhase) * 0.52;
        intr.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(intr.rig.leftLeg.rotation.x, stride, exp12dt);
        intr.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(intr.rig.rightLeg.rotation.x, -stride, exp12dt);
        intr.rig.torso.rotation.x = THREE.MathUtils.lerp(intr.rig.torso.rotation.x, 0.22, exp12dt);
        intr.rig.leftArm.rotation.x = THREE.MathUtils.lerp(intr.rig.leftArm.rotation.x, intr.flagMesh ? -0.88 : -0.98, exp12dt);
        intr.rig.leftArm.rotation.y = 0;
        intr.rig.leftArm.rotation.z = 0;
        intr.rig.rightArm.rotation.x = THREE.MathUtils.lerp(intr.rig.rightArm.rotation.x, -0.98, exp12dt);
        intr.rig.rightArm.rotation.y = 0;
        intr.rig.rightArm.rotation.z = 0;
        intr.rig.leftForearm.rotation.x = THREE.MathUtils.lerp(intr.rig.leftForearm.rotation.x, -0.25, exp12dt);
        intr.rig.rightForearm.rotation.x = THREE.MathUtils.lerp(intr.rig.rightForearm.rotation.x, -0.35, exp12dt);
      } else {
        // Aiming rifle / assault SMG firing stance
        intr.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(intr.rig.leftLeg.rotation.x, -0.22, exp12dt);
        intr.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(intr.rig.rightLeg.rotation.x, 0.24, exp12dt);
        intr.rig.torso.rotation.x = THREE.MathUtils.lerp(intr.rig.torso.rotation.x, 0.14, exp12dt);
        intr.rig.rightArm.rotation.x = THREE.MathUtils.lerp(intr.rig.rightArm.rotation.x, intr.isSmg ? -1.16 : -1.24, exp12dt);
        intr.rig.rightArm.rotation.y = 0;
        intr.rig.rightArm.rotation.z = 0;
        intr.rig.rightForearm.rotation.x = THREE.MathUtils.lerp(intr.rig.rightForearm.rotation.x, -0.35, exp12dt);
        intr.rig.leftArm.rotation.x = THREE.MathUtils.lerp(intr.rig.leftArm.rotation.x, intr.flagMesh ? -0.88 : intr.isSmg ? -1.18 : -1.3, exp12dt);
        intr.rig.leftArm.rotation.y = 0;
        intr.rig.leftArm.rotation.z = 0;
        intr.rig.leftForearm.rotation.x = THREE.MathUtils.lerp(intr.rig.leftForearm.rotation.x, -0.22, exp12dt);
      }

      // Wall-top city defenders climb cleanly onto the South Small City ramparts; ground troops collide against walls
      if (wallDefenderY > 0 && directDist < 2.6) {
        intr.curY = THREE.MathUtils.damp(intr.curY, wallDefenderY, 7.5, dt);
      } else {
        resolveCircleVsWorld(intr.curX, 0.02, intr.curZ, 0.36, worldColliders, worldColliderCount, _colOut);
        intr.curX = _colOut.x;
        intr.curZ = _colOut.z;
        intr.curY = THREE.MathUtils.damp(intr.curY, sampleMoatBridgeFloorY(intr.curX, intr.curZ), 9.0, dt);
      }

      // Close-quarters buttstock strike OR assault satchel/grenade siege charge on Zhonghua Gate & defender clusters
      if (intr.isSmg && nearestReg && nearestReg.dist < 2.1 && intr.meleeCooldown <= 0) {
        intr.meleeCooldown = 1.0;
        const behindSandbag = !rallyPoint && effectiveOrder === 'hold';
        damageRegular(
          nearestReg.idx,
          behindSandbag ? 11 : 18,
          nearestReg.unit.curX - intr.curX,
          nearestReg.unit.curZ - intr.curZ,
        );
      } else if (i % 3 === 0 && intr.meleeCooldown <= 0) {
        const atClosedGate =
          njGateLocked &&
          Math.abs(intr.curX - -1.5) < 5.6 &&
          intr.curZ > njGateZ + 0.4 &&
          intr.curZ < njGateZ + 11.5;
        const canHurlGrenade = Boolean(nearestReg && nearestReg.dist < 11.2);
        if (atClosedGate || canHurlGrenade) {
          intr.meleeCooldown = enemyOrder === 'surge' ? 3.2 : 4.6;
          const gx = atClosedGate ? -1.5 + Math.sin(elapsedSec * 4.1 + i) * 1.6 : nearestReg!.unit.curX;
          const gz = atClosedGate ? njGateZ + 1.2 : nearestReg!.unit.curZ;
          const bSlot = mortarBlasts[nextBlastSlot % MAX_BLAST_SLOTS];
          nextBlastSlot += 1;
          bSlot.active = true;
          bSlot.startTime = elapsedSec;
          bSlot.root.position.set(gx, 0.25, gz);
          bSlot.root.visible = true;

          const grSq = 3.4 * 3.4;
          for (let r = 0; r < regularTroops.length; r++) {
            const s = regularTroops[r];
            if (!s.rig.root.visible || s.state !== 'alive') continue;
            const ddx = s.curX - gx;
            const ddz = s.curZ - gz;
            if (ddx * ddx + ddz * ddz <= grSq) {
              const wallScale = s.curY >= 4.0 ? 0.35 : 1.0;
              damageRegular(r, Math.round(28 * wallScale), ddx || 0.2, ddz || -0.4);
            }
          }
          policeCompany.damageUnitsInRadius(gx, gz, 3.4, 26);
          if (nanjingProgress >= 0.25 && gz <= njGateZ + 6.5 && Math.abs(gx - -1.5) < 19.5) {
            nanjingFortress.registerWallImpact(gx, 1.8, true);
            if (Math.abs(gx - -1.5) < 4.5) {
              nanjingFortress.registerGateSiegeDamage(0.14);
            }
          }
          onMortarImpact?.();
        }
      }

      const intrWound = intr.woundStage ?? 0;
      const intrStagger = (intr.staggerTimer ?? 0) > 0 ? Math.min(1, (intr.staggerTimer ?? 0) / 0.55) : 0;
      const intrWobble = intrWound > 0 ? Math.sin(elapsedSec * (3.1 + intrWound * 1.5) + intr.phaseOffset) * (0.055 * intrWound) : 0;
      intr.rig.hips.position.y = 0.84 - intrWound * 0.085 - intrStagger * 0.04;
      intr.rig.root.position.set(intr.curX, intr.curY, intr.curZ);
      intr.rig.root.rotation.set(-intr.hitFlinch * 0.36 + intrWound * 0.09, intr.curYaw, intrStagger * 0.12 + intrWobble);
      intr.rig.torso.rotation.x = 0.08 + intrWound * 0.16 + intrStagger * 0.16 - intr.hitFlinch * 0.28;
      intr.rig.head.rotation.x = -intr.hitFlinch * 0.24 + intrWound * 0.1;

      // Rifle Raiders fire precision shots within 18m (28m when defending South Small City); SMG Raiders within 16m (24m in defense)
      const maxFireDist =
        enemyOrder === 'defense'
          ? intr.isSmg
            ? 24.0
            : 28.0
          : intr.isSmg
            ? 16.0
            : 18.0;
      const shootDist = nearestReg ? nearestReg.dist : 999;
      if (shootDist <= maxFireDist && nearestReg) {
        const regAimY = Math.max(1.06, nearestReg.unit.curY + 1.02);
        if (intr.isSmg) {
          const burstWindow = 1.9;
          const burstActiveSec = 0.78;
          const localBt = (elapsedSec + intr.phaseOffset) % burstWindow;
          const inBurst = localBt < burstActiveSec;
          const shotInterval = 0.21;
          const cycle = inBurst
            ? Math.floor((elapsedSec + intr.phaseOffset) / shotInterval)
            : -1;
          const phase = inBurst ? (localBt % shotInterval) / shotInterval : 1;

          if (inBurst && cycle !== intr.lastShotCycle) {
            intr.lastShotCycle = cycle;
            intr.shotDealt = false;
            const intrBlocked = raycastWorldWalls(
              intr.curX,
              1.22,
              intr.curZ,
              nearestReg.unit.curX,
              regAimY,
              nearestReg.unit.curZ,
              worldColliders,
              worldColliderCount,
              _sentryWallHit,
            );
            intr.shotBlocked = intrBlocked;
            if (intrBlocked) {
              intr.shotEndX = _sentryWallHit.x;
              intr.shotEndY = _sentryWallHit.y;
              intr.shotEndZ = _sentryWallHit.z;
              intr.shotTargetRegIdx = -1;
            } else {
              intr.shotTargetRegIdx = nearestReg.idx;
              onEnemyShot?.(true);
            }
            if (nearestReg.unit.curZ <= njGateZ + 4.5 || (cycle % 4 === 0 && nanjingProgress >= 0.25)) {
              const wallHitY = nearestReg.unit.curY > 2.5 ? 4.4 + (cycle % 3) * 0.45 : 1.3 + (cycle % 4) * 0.7;
              nanjingFortress.registerWallImpact(nearestReg.unit.curX, wallHitY, false);
            }
          } else if (!inBurst) {
            intr.lastShotCycle = -1;
          }

          if (intr.muzzleMesh) intr.muzzleMesh.visible = inBurst && phase < 0.36;

          if (inBurst && phase >= 0.45 && !intr.shotDealt && intr.shotTargetRegIdx >= 0) {
            intr.shotDealt = true;
            const tReg = regularTroops[intr.shotTargetRegIdx];
            if (tReg && tReg.state === 'alive') {
              const behindSandbag = !rallyPoint && effectiveOrder === 'hold';
              const dmg = behindSandbag ? 4 : 8;
              damageRegular(
                intr.shotTargetRegIdx,
                dmg,
                tReg.curX - intr.curX,
                tReg.curZ - intr.curZ,
              );
            }
          }

          if (inBurst && phase < 0.62 && intr.muzzleAnchor) {
            anyEnemyTracer = true;
            muzzleWorld.set(
              intr.curX + Math.sin(intr.curYaw) * 0.58,
              intr.curY + 1.22,
              intr.curZ + Math.cos(intr.curYaw) * 0.58,
            );
            if (intr.shotBlocked && intr.shotEndX !== undefined) {
              targetWorld.set(intr.shotEndX, intr.shotEndY ?? 1.15, intr.shotEndZ ?? nearestReg.unit.curZ);
            } else {
              targetWorld.set(
                nearestReg.unit.curX + Math.sin(cycle * 2.1) * 0.22,
                regAimY + Math.cos(cycle * 1.7) * 0.12,
                nearestReg.unit.curZ,
              );
            }
            _dummy.position.lerpVectors(muzzleWorld, targetWorld, phase / 0.62);
            dirScratch.subVectors(targetWorld, muzzleWorld).normalize();
            _dummy.lookAt(
              _dummy.position.x + dirScratch.x,
              _dummy.position.y + dirScratch.y,
              _dummy.position.z + dirScratch.z,
            );
            _dummy.scale.set(0.95, 0.95, 1.15);
            _dummy.updateMatrix();
            const flSlot = enemyTracerSlot++;
            enemyTracerParked[flSlot] = 0;
            enemyTracerDirty = true;
            enemyTracerInst.setMatrixAt(flSlot, _dummy.matrix);
          } else {
            hideEnemyTracer(enemyTracerSlot++);
          }
        } else {
          const cadence = 1.65;
          const ft = elapsedSec + intr.phaseOffset;
          const cycle = Math.floor(ft / cadence);
          const phase = (ft % cadence) / cadence;

          if (cycle !== intr.lastShotCycle) {
            intr.lastShotCycle = cycle;
            intr.shotDealt = false;
            const intrBlocked = raycastWorldWalls(
              intr.curX,
              1.22,
              intr.curZ,
              nearestReg.unit.curX,
              regAimY,
              nearestReg.unit.curZ,
              worldColliders,
              worldColliderCount,
              _sentryWallHit,
            );
            intr.shotBlocked = intrBlocked;
            if (intrBlocked) {
              intr.shotEndX = _sentryWallHit.x;
              intr.shotEndY = _sentryWallHit.y;
              intr.shotEndZ = _sentryWallHit.z;
              intr.shotTargetRegIdx = -1;
            } else {
              intr.shotTargetRegIdx = nearestReg.idx;
              if (phase < 0.24 && i % 2 === 0) {
                onEnemyShot?.(false);
              }
            }
          }

          if (intr.muzzleMesh) intr.muzzleMesh.visible = phase < 0.1;

          if (phase >= 0.18 && !intr.shotDealt && intr.shotTargetRegIdx >= 0) {
            intr.shotDealt = true;
            const tReg = regularTroops[intr.shotTargetRegIdx];
            if (tReg && tReg.state === 'alive') {
              const behindSandbag = !rallyPoint && effectiveOrder === 'hold';
              const dmg = behindSandbag ? 6 : 12;
              damageRegular(
                intr.shotTargetRegIdx,
                dmg,
                tReg.curX - intr.curX,
                tReg.curZ - intr.curZ,
              );
            }
          }

          if (phase < 0.22 && intr.muzzleAnchor) {
            anyEnemyTracer = true;
            muzzleWorld.set(
              intr.curX + Math.sin(intr.curYaw) * 0.72,
              intr.curY + 1.22,
              intr.curZ + Math.cos(intr.curYaw) * 0.72,
            );
            if (intr.shotBlocked && intr.shotEndX !== undefined) {
              targetWorld.set(intr.shotEndX, intr.shotEndY ?? 1.15, intr.shotEndZ ?? nearestReg.unit.curZ);
            } else {
              targetWorld.set(nearestReg.unit.curX, regAimY, nearestReg.unit.curZ);
            }
            _dummy.position.lerpVectors(muzzleWorld, targetWorld, phase / 0.22);
            dirScratch.subVectors(targetWorld, muzzleWorld).normalize();
            _dummy.lookAt(
              _dummy.position.x + dirScratch.x,
              _dummy.position.y + dirScratch.y,
              _dummy.position.z + dirScratch.z,
            );
            _dummy.scale.set(1, 1, 1);
            _dummy.updateMatrix();
            const intrSlot = enemyTracerSlot++;
            enemyTracerParked[intrSlot] = 0;
            enemyTracerDirty = true;
            enemyTracerInst.setMatrixAt(intrSlot, _dummy.matrix);
          } else {
            hideEnemyTracer(enemyTracerSlot++);
          }
        }
      } else {
        if (intr.muzzleMesh) intr.muzzleMesh.visible = false;
        intr.lastShotCycle = -1;
        hideEnemyTracer(enemyTracerSlot++);
      }
    }

    // 1B. Row of 5 Armored Enemy Machine Gun Bunkers (Killable gunners; stop firing when down, respawn after 14s)
    for (let n = 0; n < enemyLmgNests.length; n++) {
      const nest = enemyLmgNests[n];
      const gRig = nest.gunnerRig;
      const gu = nest.gunnerUnit;
      gu.staggerTimer = Math.max(0, (gu.staggerTimer ?? 0) - dt);
      gu.hitFlinch = Math.max(0, gu.hitFlinch - dt * 2.6);

      if (gu.state === 'dead') {
        gRig.root.visible = true;
        nest.muzzleMesh.visible = false;
        nest.lastShot = -1;
        nest.gun.position.z = 0;
        stepEnemyCorpse(gu, 14.0, true);
        for (let t = 0; t < ENEMY_LMG_SLOTS; t++) {
          nest.slots[t].startTime = -10;
          nest.slots[t].hitApplied = true;
          hideEnemyTracer(enemyTracerSlot++);
        }
        continue;
      }
      gRig.root.visible = true;

      const enemyLmgHot = activeDefense || armyOrder === 'charge' || enemyArtilleryActive;
      const lmgRegTarget = enemyLmgHot ? findNearestLivingRegular(nest.x, nest.z) : null;
      const hasSuppressTarget = Boolean(lmgRegTarget || (enemyLmgHot && enemyTargetPoint));

      if (!enemyLmgHot || !hasSuppressTarget) {
        nest.muzzleMesh.visible = false;
        nest.lastShot = -1;
        const idleYaw = Math.PI + Math.sin(elapsedSec * 0.45 + 0.6 + n * 1.1) * 0.2;
        nest.yaw = lerpAngle(nest.yaw, idleYaw, 1 - Math.exp(-5 * dt));
        nest.pitch = THREE.MathUtils.lerp(nest.pitch, 0.02, 1 - Math.exp(-5 * dt));
        nest.pivot.rotation.set(nest.pitch, nest.yaw, 0);
        nest.gun.position.z = 0;

        gRig.root.position.set(nest.x, 0.02, nest.z + 0.52);
        gRig.root.rotation.set(0, nest.yaw, 0);
        gRig.hips.position.y = 0.62;
        gRig.torso.rotation.x = 0.24;
        gRig.leftLeg.rotation.x = -0.65;
        gRig.rightLeg.rotation.x = 0.42;
        gRig.leftArm.rotation.set(-1.12, 0, 0);
        gRig.rightArm.rotation.set(-1.12, 0, 0);
        gRig.leftForearm.rotation.x = -0.25;
        gRig.rightForearm.rotation.x = -0.25;

        for (let t = 0; t < ENEMY_LMG_SLOTS; t++) {
          nest.slots[t].startTime = -10;
          nest.slots[t].hitApplied = true;
          hideEnemyTracer(enemyTracerSlot++);
        }
        continue;
      }

      const tx = lmgRegTarget ? lmgRegTarget.unit.curX : enemyTargetPoint!.x;
      const tz = lmgRegTarget ? lmgRegTarget.unit.curZ : enemyTargetPoint!.z;
      const dxL = tx - nest.x;
      const dzL = tz - (nest.z - 0.38);
      const hDist = Math.max(0.5, Math.hypot(dxL, dzL));
      const goalYaw = Math.atan2(dxL, dzL);
      const goalPitch = Math.atan2(-(1.05 - 0.68), hDist);
      nest.yaw = lerpAngle(nest.yaw, goalYaw, 1 - Math.exp(-8 * dt));
      nest.pitch = THREE.MathUtils.lerp(nest.pitch, goalPitch, 1 - Math.exp(-8 * dt));

      gRig.root.position.set(nest.x, 0.02, nest.z + 0.52);
      gRig.root.rotation.set(0, nest.yaw, 0);
      gRig.hips.position.y = 0.62;
      gRig.torso.rotation.x = 0.26;
      gRig.leftLeg.rotation.x = -0.65;
      gRig.rightLeg.rotation.x = 0.42;
      gRig.leftArm.rotation.set(-1.18, 0, 0);
      gRig.rightArm.rotation.set(-1.18, 0, 0);

      const ft = elapsedSec + nest.phase;
      const globalShotId = Math.floor(ft / ENEMY_LMG_INTERVAL);
      const subPhase = (ft % ENEMY_LMG_INTERVAL) / ENEMY_LMG_INTERVAL;

      if (globalShotId !== nest.lastShot) {
        nest.lastShot = globalShotId;
        if (n % 2 === 0) onEnemyShot?.(true);

        const slot = nest.slots[globalShotId % ENEMY_LMG_SLOTS];
        nest.muzzleAnchor.getWorldPosition(slot.startPos);
        const targetOnNanjingWall = Boolean(lmgRegTarget && lmgRegTarget.unit.curZ <= njGateZ + 4.5);
        const slotTargetY = targetOnNanjingWall && lmgRegTarget!.unit.curY > 2.5
          ? 5.35 + Math.cos(globalShotId * 1.61 + n) * 0.45
          : 1.05 + Math.cos(globalShotId * 1.61 + n) * 0.16;
        const endX = tx + Math.sin(globalShotId * 2.17 + n) * 0.28;
        if (
          raycastWorldWalls(
            slot.startPos.x,
            slot.startPos.y,
            slot.startPos.z,
            endX,
            slotTargetY,
            tz,
            worldColliders,
            worldColliderCount,
            _sentryWallHit,
          )
        ) {
          slot.endPos.set(_sentryWallHit.x, _sentryWallHit.y, _sentryWallHit.z);
          slot.targetRegIdx = -1;
        } else {
          slot.endPos.set(endX, slotTargetY, tz);
          slot.targetRegIdx = lmgRegTarget ? lmgRegTarget.idx : -1;
        }
        slot.startTime = elapsedSec;
        slot.hitApplied = false;

        // Enemy LMG suppressive bursts visibly chip bullet holes across the Nanjing City Wall!
        if (nanjingProgress >= 0.2 && (targetOnNanjingWall || globalShotId % 3 === 0)) {
          const hitX = targetOnNanjingWall ? tx : -1.5 + Math.sin(globalShotId * 1.9 + n * 1.7) * 16.5;
          const hitY = targetOnNanjingWall
            ? lmgRegTarget!.unit.curY > 2.5
              ? 4.2 + Math.abs(Math.sin(globalShotId * 2.7 + n)) * 1.55
              : 1.0 + Math.abs(Math.cos(globalShotId * 2.3 + n)) * 2.9
            : 1.2 + Math.abs(Math.sin(globalShotId * 3.1 + n)) * 4.2;
          nanjingFortress.registerWallImpact(hitX, hitY, false);
        }
      }

      const firingNow = subPhase < 0.52;
      nest.muzzleMesh.visible = firingNow;
      if (firingNow) {
        const st = 0.88 + (globalShotId % 2) * 0.34;
        nest.muzzleMesh.scale.set(st, st, st);
      }

      const kick = Math.sin(subPhase * Math.PI) * 0.045;
      nest.gun.position.z = -kick;
      nest.pivot.rotation.set(
        nest.pitch - kick * 0.45,
        nest.yaw + Math.sin(elapsedSec * 48 + n) * 0.008,
        0,
      );

      for (let t = 0; t < ENEMY_LMG_SLOTS; t++) {
        const slot = nest.slots[t];
        const age = elapsedSec - slot.startTime;
        if (age >= ENEMY_LMG_FLIGHT * 0.82 && !slot.hitApplied && slot.targetRegIdx >= 0) {
          slot.hitApplied = true;
          const tReg = regularTroops[slot.targetRegIdx];
          if (tReg && tReg.state === 'alive') {
            const behindSandbag = !rallyPoint && effectiveOrder === 'hold';
            const dmg = behindSandbag ? 10 : 16;
            damageRegular(slot.targetRegIdx, dmg, tReg.curX - nest.x, tReg.curZ - nest.z);
          }
          // Suppressive crossfire also hits Police Company units operating in the open
          if (t % 3 === 0) {
            policeCompany.damageUnitsInRadius(slot.endPos.x, slot.endPos.z, 3.4, 14);
          }
        }
        if (age >= 0 && age < ENEMY_LMG_FLIGHT) {
          anyEnemyTracer = true;
          _dummy.position.lerpVectors(slot.startPos, slot.endPos, age / ENEMY_LMG_FLIGHT);
          dirScratch.subVectors(slot.endPos, slot.startPos).normalize();
          _dummy.lookAt(
            _dummy.position.x + dirScratch.x,
            _dummy.position.y + dirScratch.y,
            _dummy.position.z + dirScratch.z,
          );
          _dummy.scale.set(1.15, 1.15, 1.35);
          _dummy.updateMatrix();
          const lmgSlot = enemyTracerSlot++;
          enemyTracerParked[lmgSlot] = 0;
          enemyTracerDirty = true;
          enemyTracerInst.setMatrixAt(lmgSlot, _dummy.matrix);
        } else {
          hideEnemyTracer(enemyTracerSlot++);
        }
      }
    }

    enemyTracerInst.visible = anyEnemyTracer;
    if (enemyTracerDirty) {
      enemyTracerInst.instanceMatrix.needsUpdate = true;
    }

    // 1C. 2 Enemy Field Artillery Howitzers Bombarding Nanjing Gate, Ramparts & Siheyuan Halls
    const shouldFireEnemyArtillery =
      (enemyArtilleryActive || enemyOrder === 'surge' || enemyOrder === 'assault') && !isOnFire;
    for (let g = 0; g < enemyFieldGuns.length; g++) {
      const gun = enemyFieldGuns[g];
      gun.recoil = Math.max(0, gun.recoil - dt * 2.4);
      gun.flashAge += dt;
      gun.barrelGroup.position.z = -gun.recoil * 0.44;
      gun.muzzleFlash.visible = gun.flashAge < 0.16;

      if (gun.flashAge < 0.16) {
        const fs = 1.0 + (gun.flashAge / 0.16) * 0.65;
        gun.muzzleFlash.scale.set(fs, fs, fs);
        gun.muzzleAnchor.getWorldPosition(muzzleWorld);
        const fInt = 16.0 * (1 - gun.flashAge / 0.16);
        if (fInt > bestFlashIntensity) {
          bestFlashIntensity = fInt;
          bestFlashX = muzzleWorld.x;
          bestFlashY = muzzleWorld.y;
          bestFlashZ = muzzleWorld.z;
        }
      }

      // Sync shootable artillery crewmen in world space (or step ragdoll collapse when killed!)
      const cosGunY = Math.cos(gun.yaw);
      const sinGunY = Math.sin(gun.yaw);
      const syncCrew = (cu: CombatEnemyUnit, localX: number, localZ: number, yawOff: number) => {
        cu.staggerTimer = Math.max(0, (cu.staggerTimer ?? 0) - dt);
        cu.hitFlinch = Math.max(0, cu.hitFlinch - dt * 2.6);
        const wx = gun.x + localX * cosGunY + localZ * sinGunY;
        const wz = gun.z - localX * sinGunY + localZ * cosGunY;
        cu.spawnX = wx;
        cu.spawnZ = wz;
        if (cu.state === 'dead') {
          cu.rig.root.visible = true;
          stepEnemyCorpse(cu, 15.0, true);
          return false;
        }
        cu.rig.root.visible = true;
        cu.curX = wx;
        cu.curY = 0.02;
        cu.curZ = wz;
        cu.curYaw = gun.yaw + yawOff;
        cu.rig.root.position.set(wx, 0.02, wz);
        cu.rig.root.rotation.set(0, cu.curYaw, 0);
        return true;
      };
      const gunnerAlive = syncCrew(gun.gunnerUnit, -0.72, -0.78, 0.28);
      const loaderAlive = syncCrew(gun.loaderUnit, 0.72, -0.78, -0.32);

      stepSpentArtCasing(gun.spentCasing, dt);

      const crewCount = (gunnerAlive ? 1 : 0) + (loaderAlive ? 1 : 0);
      if (!gun.loaded && crewCount > 0) {
        gun.reloadDur = crewCount === 2 ? (enemyOrder === 'surge' ? 2.1 : 2.6) : 4.6;
        gun.reloadTimer = Math.min(gun.reloadDur, gun.reloadTimer + dt);
        if (gun.reloadTimer >= gun.reloadDur) {
          gun.loaded = true;
          gun.reloadTimer = 0;
        }
      }

      const eReloading = !gun.loaded && crewCount > 0;
      const eRelP = eReloading ? THREE.MathUtils.clamp(gun.reloadTimer / gun.reloadDur, 0, 1) : 1;

      // Update enemy cannon reload progress bar facing the camera
      if (eReloading) {
        gun.reloadBar.root.visible = true;
        gun.reloadBar.root.position.set(gun.x, 1.92, gun.z);
        gun.reloadBar.root.rotation.y = cameraYaw;
        const fillS = Math.max(0.02, eRelP);
        gun.reloadBar.fill.scale.set(fillS, 1, 1);
        gun.reloadBar.fill.position.x = -0.43 * (1 - fillS);
      } else {
        gun.reloadBar.root.visible = false;
      }

      // Reset shell props before animating the active loader phase
      gun.loaderShell.visible = false;
      gun.gunnerShell.visible = false;

      // Crew 4-phase field artillery reload animation:
      // 0.00-0.20 open breech/eject -> 0.20-0.48 fetch shell -> 0.48-0.84 ram shell in -> 0.84-1.00 close & ready
      const applyCrewReloadPose = (
        rig: CraftsmanRig,
        shellMesh: THREE.Group,
        isLoaderSide: boolean,
        flinch: number,
        p: number,
        activeRel: boolean,
      ) => {
        if (!activeRel) {
          const lw = Math.sin(elapsedSec * 2.5 + g) * 0.1;
          rig.torso.rotation.x = 0.16 - flinch * 0.25;
          rig.torso.rotation.y = 0;
          if (isLoaderSide) {
            rig.leftArm.rotation.set(-0.78 - lw, 0, 0);
            rig.rightArm.rotation.set(-0.45, 0, 0);
            rig.leftForearm.rotation.x = -0.25;
            rig.rightForearm.rotation.x = -0.2;
          } else {
            rig.rightArm.rotation.set(-1.05 + lw, 0, 0);
            rig.leftArm.rotation.set(-0.75, 0, 0);
            rig.rightForearm.rotation.x = -0.28;
            rig.leftForearm.rotation.x = -0.2;
          }
          return;
        }
        const sideSign = isLoaderSide ? 1 : -1;
        if (p < 0.2) {
          // Recoil & crack open breech handle
          const t = p / 0.2;
          rig.torso.rotation.x = 0.28 + Math.sin(t * Math.PI) * 0.12 - flinch * 0.25;
          rig.torso.rotation.y = -sideSign * 0.35 * t;
          rig.leftArm.rotation.set(-1.25, 0, 0);
          rig.rightArm.rotation.set(-1.35, 0, 0);
          rig.leftForearm.rotation.x = -0.35;
          rig.rightForearm.rotation.x = -0.35;
        } else if (p < 0.48) {
          // Turn outward toward ammo crate, stoop down, pick up gleaming brass shell
          const t = (p - 0.2) / 0.28;
          const bend = Math.sin(t * Math.PI);
          rig.torso.rotation.x = 0.22 + bend * 0.52 - flinch * 0.25;
          rig.torso.rotation.y = sideSign * (0.68 * Math.sin(t * Math.PI * 0.85));
          rig.leftArm.rotation.set(-0.9 - bend * 0.45, 0, 0);
          rig.rightArm.rotation.set(-0.9 - bend * 0.45, 0, 0);
          rig.leftForearm.rotation.x = -0.4;
          rig.rightForearm.rotation.x = -0.4;
          if (p >= 0.32) {
            shellMesh.visible = true;
            shellMesh.position.set(0, 0.22 + (1 - bend) * 0.08, 0.42);
          }
        } else if (p < 0.84) {
          // Pivot inward onto breech, hold brass shell level, ram it home into the chamber!
          const t = (p - 0.48) / 0.36;
          const ram = Math.sin(Math.min(1, t * 1.25) * Math.PI);
          rig.torso.rotation.x = 0.22 + ram * 0.28 - flinch * 0.25;
          rig.torso.rotation.y = -sideSign * (0.35 + ram * 0.25);
          rig.leftArm.rotation.set(-1.38 - ram * 0.16, -sideSign * 0.18, 0);
          rig.rightArm.rotation.set(-1.38 - ram * 0.16, sideSign * 0.18, 0);
          rig.leftForearm.rotation.x = -0.22 + ram * 0.15;
          rig.rightForearm.rotation.x = -0.22 + ram * 0.15;
          if (p < 0.78) {
            shellMesh.visible = true;
            shellMesh.position.set(0, 0.3, 0.42 + t * 0.28);
          }
        } else {
          // Step back, latch breech shut & grip firing lanyard ready!
          const t = (p - 0.84) / 0.16;
          rig.torso.rotation.x = 0.26 * (1 - t) + 0.16 * t - flinch * 0.25;
          rig.torso.rotation.y = -sideSign * 0.25 * (1 - t);
          rig.leftArm.rotation.set(-1.1 * (1 - t) - 0.75 * t, 0, 0);
          rig.rightArm.rotation.set(-1.2 * (1 - t) - 0.85 * t, 0, 0);
          rig.leftForearm.rotation.x = -0.25;
          rig.rightForearm.rotation.x = -0.25;
        }
      };

      if (loaderAlive) {
        applyCrewReloadPose(gun.loader, gun.loaderShell, true, gun.loaderUnit.hitFlinch, eRelP, eReloading);
        if (gunnerAlive) {
          // Gunner watches & adjusts elevation wheel during reload, pulls lanyard at end
          gun.gunner.torso.rotation.x = eReloading && eRelP > 0.84 ? 0.24 : 0.18 - gun.gunnerUnit.hitFlinch * 0.25;
          gun.gunner.torso.rotation.y = eReloading && eRelP > 0.74 && eRelP < 0.9 ? -0.3 : 0;
          gun.gunner.rightArm.rotation.x =
            gun.recoil > 0.12 ? -1.35 : eReloading && eRelP > 0.82 ? -1.15 : -0.95 + Math.sin(elapsedSec * 3.0 + g) * 0.12;
          gun.gunner.leftArm.rotation.x =
            eReloading && eRelP > 0.74 && eRelP < 0.9 ? -1.28 : -0.78;
        }
      } else if (gunnerAlive) {
        // Solo surviving gunner performs loading steps alone (slower reload!)
        applyCrewReloadPose(gun.gunner, gun.gunnerShell, false, gun.gunnerUnit.hitFlinch, eRelP, eReloading);
      }

      if (shouldFireEnemyArtillery && crewCount > 0) {
        const hasBldgs = buildingStates.length > 0;
        const bTarget = hasBldgs
          ? buildingStates[gun.targetBldgIdx % buildingStates.length].target
          : null;
        const aimX = nanjingProgress >= 0.35 && gun.salvoCount % 2 === 0 ? -1.5 : bTarget ? bTarget.centerX : -1.5;
        const aimZ = nanjingProgress >= 0.35 && gun.salvoCount % 2 === 0 ? njGateZ + 0.5 : bTarget ? bTarget.centerZ : 0;
        const aimYaw = Math.atan2(aimX - gun.x, aimZ - gun.z);
        gun.yaw = lerpAngle(gun.yaw, aimYaw, 1 - Math.exp(-3.5 * dt));
        gun.root.rotation.y = gun.yaw;
        // Depress barrel slightly during breech loading (0.18..0.82), re-elevate when locked!
        const loadingPitch = eReloading && eRelP > 0.16 && eRelP < 0.84 ? -0.14 : -0.44;
        gun.pitch = THREE.MathUtils.lerp(gun.pitch, loadingPitch, 1 - Math.exp(-6.5 * dt));
        gun.elevPivot.rotation.x = gun.pitch - gun.recoil * 0.08;

        if (gun.loaded && elapsedSec >= gun.nextFireTime) {
          // Find a free shell slot in this howitzer's flight pool
          let freeSlotIdx = -1;
          for (let s = 0; s < gun.shells.length; s++) {
            if (!gun.shells[s].active) {
              freeSlotIdx = s;
              break;
            }
          }
          if (freeSlotIdx >= 0) {
            const sh = gun.shells[freeSlotIdx];
            let pickIdx = hasBldgs ? (gun.targetBldgIdx + 1) % buildingStates.length : -1;
            if (hasBldgs) {
              for (let k = 0; k < buildingStates.length; k++) {
                const cand = (gun.targetBldgIdx + k) % buildingStates.length;
                if (buildingStates[cand].damage < 0.85) {
                  pickIdx = cand;
                  break;
                }
              }
              gun.targetBldgIdx = pickIdx;
            }
            gun.salvoCount += 1;
            const siegeGatePass =
              nanjingProgress >= 0.25 &&
              (gun.salvoCount % 2 === 0 ||
                nanjingForward ||
                (pickIdx >= 0 && buildingStates[pickIdx].damage >= 0.88));

            gun.muzzleAnchor.getWorldPosition(sh.startPos);
            if (siegeGatePass) {
              const sectorPick = (gun.salvoCount + g + freeSlotIdx) % 4;
              const defNear = findNearestLivingRegular(-1.5, njGateZ);
              let tx = -1.5;
              let tz = njGateZ - 0.4;
              if (sectorPick === 1 && defNear) {
                tx = defNear.unit.curX;
                tz = defNear.unit.curZ;
              } else if (sectorPick === 2) {
                // Sweep West or East City Walls & Bastions
                tx = -1.5 + (g % 2 === 0 ? -10.5 : 10.5) + Math.sin(elapsedSec * 2.5 + g) * 3.6;
                tz = njGateZ - 0.8 + Math.cos(elapsedSec * 2.1) * 1.4;
              } else if (sectorPick === 3) {
                // Shell inner Supreme HQ Compound & courtyard behind the gate!
                tx = -1.5 + Math.sin(elapsedSec * 2.3 + freeSlotIdx) * 4.8;
                tz = njGateZ - 11.8 + Math.cos(elapsedSec * 1.7) * 2.2;
              } else {
                tx = -1.5 + Math.sin(elapsedSec * 2.9 + g) * 3.8;
                tz = njGateZ - 0.3 + Math.cos(elapsedSec * 2.1) * 1.5;
              }
              sh.endPos.set(tx, 1.4, tz);
              sh.targetBldgIdx = -1;
            } else if (pickIdx >= 0) {
              const bState = buildingStates[pickIdx];
              sh.endPos.set(
                bState.target.centerX + Math.sin(elapsedSec * 3.1 + g + freeSlotIdx) * bState.target.spanX * 0.28,
                bState.target.roofY * 0.65,
                bState.target.centerZ + Math.cos(elapsedSec * 2.3 + g + freeSlotIdx) * bState.target.spanZ * 0.24,
              );
              sh.targetBldgIdx = pickIdx;
            } else {
              sh.endPos.set(-1.5, 1.0, 2.0);
              sh.targetBldgIdx = -1;
            }
            sh.startTime = elapsedSec;
            sh.flightDur = 1.65;
            sh.peakExtra = 10.8;
            sh.active = true;
            sh.mesh.visible = true;
            gun.recoil = 1.0;
            gun.flashAge = 0;
            gun.loaded = false;
            gun.reloadTimer = 0;
            gun.nextFireTime = elapsedSec + 0.25;
            spawnSpentArtCasing(gun.spentCasing, gun.x, 0.02, gun.z, gun.yaw, gun.salvoCount + g * 7);
            onEnemyCannonFire?.();
          }
        }
      } else {
        gun.yaw = lerpAngle(gun.yaw, Math.PI, 1 - Math.exp(-3 * dt));
        gun.root.rotation.y = gun.yaw;
        gun.pitch = THREE.MathUtils.lerp(gun.pitch, eReloading && eRelP < 0.84 ? -0.14 : -0.22, 1 - Math.exp(-5 * dt));
        gun.elevPivot.rotation.x = gun.pitch;
        if (gun.nextFireTime < elapsedSec + 0.5) {
          gun.nextFireTime = elapsedSec + 0.5 + g * 0.45;
        }
      }

      // Advance enemy artillery shells flight, defender splash & gate/building impact
      for (let s = 0; s < gun.shells.length; s++) {
        const sh = gun.shells[s];
        if (!sh.active) continue;
        const u = (elapsedSec - sh.startTime) / sh.flightDur;
        if (u >= 1.0) {
          sh.active = false;
          sh.mesh.visible = false;

          const bSlot = mortarBlasts[nextBlastSlot % MAX_BLAST_SLOTS];
          nextBlastSlot += 1;
          bSlot.active = true;
          bSlot.startTime = elapsedSec;
          bSlot.root.position.set(sh.endPos.x, Math.max(0.4, sh.endPos.y * 0.5), sh.endPos.z);
          bSlot.root.visible = true;

          if (sh.targetBldgIdx >= 0) {
            const hitBldg = buildingStates[sh.targetBldgIdx];
            if (hitBldg) {
              const bldgDmg = 0.48 * (1 - fortifyProgress * 0.45);
              hitBldg.damage = Math.min(1, hitBldg.damage + bldgDmg);
              hitBldg.fireIntensity = 1.0;
            }
          }
          const artR2 = 4.8 * 4.8;
          for (let r = 0; r < regularTroops.length; r++) {
            const reg = regularTroops[r];
            if (!reg.rig.root.visible || reg.state !== 'alive') continue;
            const ddx = reg.curX - sh.endPos.x;
            const ddz = reg.curZ - sh.endPos.z;
            if (ddx * ddx + ddz * ddz <= artR2) {
              const wallScale = reg.curY >= 4.0 ? 0.45 : 1.0;
              damageRegular(r, Math.round(55 * wallScale), ddx || 0.2, ddz || -0.5);
            }
          }
          policeCompany.damageUnitsInRadius(sh.endPos.x, sh.endPos.z, 4.8, 50);

          if (nanjingProgress >= 0.18) {
            nanjingFortress.registerBombImpact(sh.endPos.x, sh.endPos.z, 6.2, 0.24, true);
            nanjingFortress.registerWallImpact(
              sh.endPos.x,
              2.2 + Math.abs(Math.sin(elapsedSec * 3.7 + g + s)) * 2.8,
              true,
            );
            if (Math.abs(sh.endPos.x - -1.5) < 5.2 && sh.endPos.z <= njGateZ + 7.5) {
              nanjingFortress.registerGateSiegeDamage(0.26);
            }
          }
          onMortarImpact?.();
        } else {
          const px = THREE.MathUtils.lerp(sh.startPos.x, sh.endPos.x, u);
          const pz = THREE.MathUtils.lerp(sh.startPos.z, sh.endPos.z, u);
          const py =
            THREE.MathUtils.lerp(sh.startPos.y, sh.endPos.y, u) +
            4 * sh.peakExtra * u * (1 - u);
          sh.mesh.position.set(px, py, pz);
          const dxdt = sh.endPos.x - sh.startPos.x;
          const dzdt = sh.endPos.z - sh.startPos.z;
          const dydt = sh.endPos.y - sh.startPos.y + 4 * sh.peakExtra * (1 - 2 * u);
          mortarTanScratch.set(dxdt, dydt, dzdt).normalize();
          sh.mesh.lookAt(
            px + mortarTanScratch.x,
            py + mortarTanScratch.y,
            pz + mortarTanScratch.z,
          );
        }
      }
    }

    // 1C2. 2 Player-Controllable Friendly Field Artillery Howitzers
    // (Can deploy at Hutong Market OR march north along flanks into Nanjing City bastions!)
    const fArtEnabled = friendlyArtControl
      ? friendlyArtControl.enabled && !isOnFire
      : (activeDefense || enemyArtilleryActive) && !isOnFire;
    const fArtAutoTarget = friendlyArtControl ? friendlyArtControl.autoTarget : true;
    const fArtShowReticle = Boolean(friendlyArtControl?.showReticle) && !isOnFire;
    const fArtToNanjing = Boolean(friendlyArtControl?.deployToNanjing);

    let fArtRetX = friendlyArtControl ? friendlyArtControl.targetX : -1.6;
    let fArtRetZ = friendlyArtControl ? friendlyArtControl.targetZ : 38.5;
    if (chiangStrikeOverrideTimer > 0) {
      fArtRetX = chiangStrikeTargetX;
      fArtRetZ = chiangStrikeTargetZ;
    } else if (fArtAutoTarget) {
      const sampleZ = fArtToNanjing ? njGateZ + 0.6 : 22.8;
      const autoSample = findNearestLivingEnemy(-1.6, sampleZ, true);
      if (autoSample) {
        fArtRetX = autoSample.unit.curX;
        fArtRetZ = autoSample.unit.curZ;
      }
    }

    if (fArtShowReticle) {
      friendlyArtReticle.visible = true;
      friendlyArtReticle.position.set(fArtRetX, 0.03, fArtRetZ);
      fArtOuter.rotation.z = -elapsedSec * 1.25;
      const fp = 0.94 + Math.sin(elapsedSec * 4.8) * 0.07;
      friendlyArtReticle.scale.set(fp, 1, fp);
    } else {
      friendlyArtReticle.visible = false;
    }

    for (let g = 0; g < friendlyFieldGuns.length; g++) {
      const gun = friendlyFieldGuns[g];
      gun.recoil = Math.max(0, gun.recoil - dt * 2.5);
      gun.flashAge += dt;
      gun.barrelGroup.position.z = -gun.recoil * 0.44;
      gun.muzzleFlash.visible = gun.flashAge < 0.16;

      // Waypoint-guided artillery march between Hutong Market & Nanjing City (avoids Siheyuan walls when visible!)
      const wallReady = nanjingProgress >= 0.38;
      const njGunWallZ = gun.nanjingZ + njShiftZ;
      const njGunPlazaZ = gun.nanjingPlazaZ + njShiftZ;
      const finalX = fArtToNanjing
        ? wallReady
          ? gun.nanjingX
          : gun.nanjingPlazaX
        : gun.homeX;
      const finalZ = fArtToNanjing
        ? wallReady
          ? njGunWallZ
          : njGunPlazaZ
        : gun.homeZ;
      const finalY = fArtToNanjing && wallReady ? 5.22 : 0.02;

      let stepGoalX = finalX;
      let stepGoalZ = finalZ;
      const ridingWithNanjingShift =
        fArtToNanjing && Math.abs(gun.x - finalX) < 0.85 && Math.abs(gun.z - finalZ) > 0.18 && njShiftZ > 0.05 && njShiftZ < 31.95;

      if (!nanjingForward && !ridingWithNanjingShift) {
        if (fArtToNanjing) {
          if (gun.z > njGateZ + 4.8 && Math.abs(gun.x - gun.flankX) > 1.4) {
            // Step 1: Roll laterally out from Hutong Market to outer flank avenue
            stepGoalX = gun.flankX;
            stepGoalZ = gun.z;
          } else if (gun.z > finalZ + 0.4) {
            // Step 2: March north along outer flank avenue past the Siheyuan
            stepGoalX = gun.flankX;
            stepGoalZ = finalZ;
          }
        } else {
          if (gun.z < 19.5 && Math.abs(gun.x - gun.flankX) > 1.4) {
            // Step 1: Roll out from Nanjing City to outer flank avenue
            stepGoalX = gun.flankX;
            stepGoalZ = gun.z;
          } else if (gun.z < 21.5) {
            // Step 2: March south back along flank avenue to Hutong Market road
            stepGoalX = gun.flankX;
            stepGoalZ = gun.homeZ;
          }
        }
      }

      const gDx = stepGoalX - gun.x;
      const gDz = stepGoalZ - gun.z;
      const gDist = Math.hypot(gDx, gDz);
      const gunMoving = gDist > 0.18 && !ridingWithNanjingShift;

      if (ridingWithNanjingShift) {
        // Ride smoothly right on top of the Nanjing City bastions while the fortress slides forward/back
        gun.x = THREE.MathUtils.damp(gun.x, finalX, 8.0, dt);
        gun.z = THREE.MathUtils.damp(gun.z, finalZ, 8.0, dt);
        gun.emplacementGroup.visible = true;
      } else if (gunMoving) {
        const marchSpd = 6.8;
        const gStep = Math.min(gDist, marchSpd * dt);
        gun.x += (gDx / gDist) * gStep;
        gun.z += (gDz / gDist) * gStep;
        const marchYaw = Math.atan2(gDx, gDz);
        gun.yaw = lerpAngle(gun.yaw, marchYaw, 1 - Math.exp(-8.0 * dt));
        gun.root.rotation.y = gun.yaw;
        gun.elevPivot.rotation.x = -0.14;
        gun.emplacementGroup.visible = false;

        // Crew marching stride pushing/guiding the wheeled howitzer carriage
        const cWalk = Math.sin(elapsedSec * 8.5 + g * 1.4) * 0.48;
        gun.gunner.leftLeg.rotation.x = cWalk;
        gun.gunner.rightLeg.rotation.x = -cWalk;
        gun.loader.leftLeg.rotation.x = -cWalk;
        gun.loader.rightLeg.rotation.x = cWalk;
        gun.gunner.torso.rotation.x = 0.24;
        gun.loader.torso.rotation.x = 0.24;
        gun.gunner.rightArm.rotation.x = -0.95;
        gun.gunner.leftArm.rotation.x = -0.95;
        gun.loader.rightArm.rotation.x = -0.95;
        gun.loader.leftArm.rotation.x = -0.95;
      } else {
        gun.x = finalX;
        gun.z = finalZ;
        gun.emplacementGroup.visible = true;
        gun.gunner.leftLeg.rotation.x = 0;
        gun.gunner.rightLeg.rotation.x = 0;
        gun.loader.leftLeg.rotation.x = 0;
        gun.loader.rightLeg.rotation.x = 0;
      }

      const nearNjBastion = Math.abs(gun.z - njGunWallZ) < 2.8;
      const wantGunY = fArtToNanjing && wallReady && nearNjBastion && !gunMoving ? finalY : 0.02;
      gun.y = THREE.MathUtils.damp(gun.y, wantGunY, 5.5, dt);
      gun.root.position.set(gun.x, gun.y, gun.z);

      if (gun.flashAge < 0.16) {
        const fs = 1.0 + (gun.flashAge / 0.16) * 0.65;
        gun.muzzleFlash.scale.set(fs, fs, fs);
        gun.muzzleAnchor.getWorldPosition(muzzleWorld);
        const fInt = 15.0 * (1 - gun.flashAge / 0.16);
        if (fInt > bestFlashIntensity) {
          bestFlashIntensity = fInt;
          bestFlashX = muzzleWorld.x;
          bestFlashY = muzzleWorld.y;
          bestFlashZ = muzzleWorld.z;
        }
      }

      stepSpentArtCasing(gun.spentCasing, dt);

      if (triggerFriendlySalvo && !gun.loaded) {
        gun.queuedFire = true;
      }

      if (!gunMoving && !gun.loaded) {
        gun.reloadTimer = Math.min(gun.reloadDur, gun.reloadTimer + dt);
        if (gun.reloadTimer >= gun.reloadDur) {
          gun.loaded = true;
          gun.reloadTimer = 0;
        }
      }

      const fReloading = !gunMoving && !gun.loaded;
      const fRelP = fReloading ? THREE.MathUtils.clamp(gun.reloadTimer / gun.reloadDur, 0, 1) : 1;

      if (fReloading) {
        gun.reloadBar.root.visible = true;
        gun.reloadBar.root.position.set(gun.x, gun.y + 1.9, gun.z);
        gun.reloadBar.root.rotation.y = cameraYaw;
        const fillS = Math.max(0.02, fRelP);
        gun.reloadBar.fill.scale.set(fillS, 1, 1);
        gun.reloadBar.fill.position.x = -0.43 * (1 - fillS);
      } else {
        gun.reloadBar.root.visible = false;
      }

      gun.loaderShell.visible = false;

      if (!gunMoving) {
        if (!fReloading) {
          // Loaded & ready on firing lanyard
          const lw = Math.sin(elapsedSec * 2.6 + g * 1.3) * 0.1;
          gun.gunner.torso.rotation.x = 0.18;
          gun.gunner.torso.rotation.y = 0;
          gun.gunner.rightArm.rotation.set(-1.05 + lw, 0, 0);
          gun.gunner.leftArm.rotation.set(-0.78, 0, 0);
          gun.loader.torso.rotation.x = 0.16;
          gun.loader.torso.rotation.y = 0;
          gun.loader.leftArm.rotation.set(-0.78 - lw, 0, 0);
          gun.loader.rightArm.rotation.set(-0.45, 0, 0);
          gun.loader.leftForearm.rotation.x = -0.25;
          gun.loader.rightForearm.rotation.x = -0.2;
        } else if (fRelP < 0.2) {
          // Phase 1: Recoil absorption & crack open breech block to eject spent casing
          const t = fRelP / 0.2;
          gun.gunner.torso.rotation.x = 0.34 * (1 - t) + 0.22 * t;
          gun.gunner.torso.rotation.y = 0;
          gun.gunner.rightArm.rotation.set(-1.42, 0, 0);
          gun.gunner.leftArm.rotation.set(-1.1, 0, 0);
          gun.loader.torso.rotation.x = 0.24 + Math.sin(t * Math.PI) * 0.14;
          gun.loader.torso.rotation.y = -0.32 * t;
          gun.loader.leftArm.rotation.set(-1.35, 0, 0);
          gun.loader.rightArm.rotation.set(-1.25, 0, 0);
          gun.loader.leftForearm.rotation.x = -0.35;
          gun.loader.rightForearm.rotation.x = -0.35;
        } else if (fRelP < 0.48) {
          // Phase 2: Turn outward toward crate, stoop down & lift fresh gleaming brass shell
          const t = (fRelP - 0.2) / 0.28;
          const bend = Math.sin(t * Math.PI);
          gun.gunner.torso.rotation.x = 0.2;
          gun.gunner.rightArm.rotation.set(-1.0 + Math.sin(elapsedSec * 4 + g) * 0.1, 0, 0);
          gun.gunner.leftArm.rotation.set(-0.88, 0, 0);
          gun.loader.torso.rotation.x = 0.22 + bend * 0.54;
          gun.loader.torso.rotation.y = 0.72 * Math.sin(t * Math.PI * 0.85);
          gun.loader.leftArm.rotation.set(-0.9 - bend * 0.45, 0, 0);
          gun.loader.rightArm.rotation.set(-0.9 - bend * 0.45, 0, 0);
          gun.loader.leftForearm.rotation.x = -0.4;
          gun.loader.rightForearm.rotation.x = -0.4;
          if (fRelP >= 0.32) {
            gun.loaderShell.visible = true;
            gun.loaderShell.position.set(0, 0.22 + (1 - bend) * 0.08, 0.42);
          }
        } else if (fRelP < 0.84) {
          // Phase 3: Carry brass shell inward to breech & ram cleanly inside chamber
          const t = (fRelP - 0.48) / 0.36;
          const ram = Math.sin(Math.min(1, t * 1.25) * Math.PI);
          gun.gunner.torso.rotation.x = 0.18;
          gun.gunner.torso.rotation.y = t > 0.72 ? 0.28 : 0;
          gun.gunner.leftArm.rotation.set(t > 0.72 ? -1.3 : -0.82, 0, 0);
          gun.loader.torso.rotation.x = 0.22 + ram * 0.28;
          gun.loader.torso.rotation.y = -(0.36 + ram * 0.24);
          gun.loader.leftArm.rotation.set(-1.38 - ram * 0.16, -0.18, 0);
          gun.loader.rightArm.rotation.set(-1.38 - ram * 0.16, 0.18, 0);
          gun.loader.leftForearm.rotation.x = -0.22 + ram * 0.15;
          gun.loader.rightForearm.rotation.x = -0.22 + ram * 0.15;
          if (fRelP < 0.78) {
            gun.loaderShell.visible = true;
            gun.loaderShell.position.set(0, 0.3, 0.42 + t * 0.28);
          }
        } else {
          // Phase 4: Latch breech block shut, step back & standby lanyard
          const t = (fRelP - 0.84) / 0.16;
          gun.gunner.torso.rotation.x = 0.24 * (1 - t) + 0.18 * t;
          gun.gunner.torso.rotation.y = 0.24 * (1 - t);
          gun.gunner.rightArm.rotation.set(-1.18, 0, 0);
          gun.gunner.leftArm.rotation.set(-1.2 * (1 - t) - 0.78 * t, 0, 0);
          gun.loader.torso.rotation.x = 0.26 * (1 - t) + 0.16 * t;
          gun.loader.torso.rotation.y = -0.25 * (1 - t);
          gun.loader.leftArm.rotation.set(-1.05 * (1 - t) - 0.78 * t, 0, 0);
          gun.loader.rightArm.rotation.set(-1.1 * (1 - t) - 0.45 * t, 0, 0);
          gun.loader.leftForearm.rotation.x = -0.25;
          gun.loader.rightForearm.rotation.x = -0.2;
        }
      } else {
        gun.loader.torso.rotation.y = 0;
        gun.gunner.torso.rotation.y = 0;
      }

      let aimX = fArtRetX;
      let aimZ = fArtRetZ;
      if (chiangStrikeOverrideTimer > 0) {
        aimX = chiangStrikeTargetX + ((g % 3) - 1) * 1.4;
        aimZ = chiangStrikeTargetZ;
      } else if (friendlyArtControl?.bombardEnemyCity) {
        const cityTarget = southEnemyCity.getBombardmentTarget(g + Math.floor(elapsedSec * 0.65));
        aimX = cityTarget.x;
        aimZ = cityTarget.z;
      } else if (fArtAutoTarget) {
        const nearestTarget = findNearestLivingEnemy(gun.x, gun.z, true);
        if (nearestTarget) {
          aimX = nearestTarget.unit.curX;
          aimZ = nearestTarget.unit.curZ;
        } else {
          const cityTarget = southEnemyCity.getBombardmentTarget(g + Math.floor(elapsedSec * 0.45));
          aimX = cityTarget.x;
          aimZ = cityTarget.z;
        }
      } else {
        aimX = (friendlyArtControl?.targetX ?? -1.6) + ((g % 3) - 1) * 0.9;
        aimZ = friendlyArtControl?.targetZ ?? 40.4;
      }

      const shouldTrack = !gunMoving && (fArtEnabled || triggerFriendlySalvo || gun.queuedFire || fArtShowReticle);
      if (shouldTrack) {
        const aimYaw = Math.atan2(aimX - gun.x, aimZ - gun.z);
        gun.yaw = lerpAngle(gun.yaw, aimYaw, 1 - Math.exp(-5.0 * dt));
        gun.root.rotation.y = gun.yaw;
        const targetPitch = fReloading && fRelP > 0.16 && fRelP < 0.84 ? -0.14 : fArtToNanjing ? -0.44 : -0.34;
        gun.pitch = THREE.MathUtils.lerp(gun.pitch, targetPitch, 1 - Math.exp(-6.5 * dt));
        gun.elevPivot.rotation.x = gun.pitch - gun.recoil * 0.08;

        const readyToFire =
          !isOnFire &&
          !gun.shell.active &&
          gun.loaded &&
          (triggerFriendlySalvo || gun.queuedFire || (fArtEnabled && elapsedSec >= gun.nextFireTime));
        if (readyToFire) {
          gun.muzzleAnchor.getWorldPosition(gun.shell.startPos);
          gun.shell.endPos.set(
            aimX + Math.sin(elapsedSec * 2.7 + g) * 0.75,
            0.12,
            aimZ + Math.cos(elapsedSec * 2.1 + g) * 0.75,
          );
          const distShell = Math.hypot(
            gun.shell.endPos.x - gun.shell.startPos.x,
            gun.shell.endPos.z - gun.shell.startPos.z,
          );
          gun.shell.startTime = elapsedSec;
          gun.shell.flightDur = THREE.MathUtils.clamp(0.75 + distShell * 0.028, 0.75, 2.35);
          gun.shell.peakExtra = THREE.MathUtils.clamp(4.2 + distShell * 0.21, 4.2, 16.5);
          gun.shell.active = true;
          gun.shell.mesh.visible = true;
          gun.recoil = 1.0;
          gun.flashAge = 0;
          gun.loaded = false;
          gun.reloadTimer = 0;
          gun.queuedFire = false;
          gun.nextFireTime = elapsedSec + 0.4 + g * 0.35;
          spawnSpentArtCasing(gun.spentCasing, gun.x, gun.y, gun.z, gun.yaw, elapsedSec * 10 + g * 5);
          onEnemyCannonFire?.();
        }
      } else if (!gunMoving) {
        gun.yaw = lerpAngle(gun.yaw, 0, 1 - Math.exp(-3 * dt));
        gun.root.rotation.y = gun.yaw;
        gun.pitch = THREE.MathUtils.lerp(gun.pitch, fReloading && fRelP < 0.84 ? -0.14 : -0.18, 1 - Math.exp(-5 * dt));
        gun.elevPivot.rotation.x = gun.pitch;
        if (gun.nextFireTime < elapsedSec + 0.6) {
          gun.nextFireTime = elapsedSec + 0.5 + g * 0.4;
        }
      }

      if (gun.shell.active) {
        const u = (elapsedSec - gun.shell.startTime) / gun.shell.flightDur;
        if (u >= 1.0) {
          gun.shell.active = false;
          gun.shell.mesh.visible = false;

          const bSlot = mortarBlasts[nextBlastSlot % MAX_BLAST_SLOTS];
          nextBlastSlot += 1;
          bSlot.active = true;
          bSlot.startTime = elapsedSec;
          bSlot.root.position.set(gun.shell.endPos.x, 0.06, gun.shell.endPos.z);
          bSlot.root.visible = true;

          // Lethal 6.0m artillery splash against all enemy ground units & crews
          const ART_R = 6.0;
          for (let r = 0; r < intruders.length; r++) {
            const e = intruders[r];
            if (!e.rig.root.visible || e.state !== 'alive') continue;
            const bdx = e.curX - gun.shell.endPos.x;
            const bdz = e.curZ - gun.shell.endPos.z;
            const d = Math.hypot(bdx, bdz);
            if (d < ART_R) {
              const pwr = 1 - d / (ART_R + 0.6);
              damageEnemy('raider', r, Math.round(140 * pwr), bdx || 0.2, bdz || 0.5, pwr);
            }
          }
          for (let cgIdx = 0; cgIdx < campGuards.length; cgIdx++) {
            const e = campGuards[cgIdx];
            if (!e.rig.root.visible || e.state !== 'alive') continue;
            const bdx = e.curX - gun.shell.endPos.x;
            const bdz = e.curZ - gun.shell.endPos.z;
            const d = Math.hypot(bdx, bdz);
            if (d < ART_R) {
              const pwr = 1 - d / (ART_R + 0.6);
              damageEnemy('guard', cgIdx, Math.round(140 * pwr), bdx || 0.2, bdz || 0.5, pwr);
            }
          }
          for (let l = 0; l < enemyLmgGunners.length; l++) {
            const e = enemyLmgGunners[l];
            if (!e.rig.root.visible || e.state !== 'alive') continue;
            const bdx = e.curX - gun.shell.endPos.x;
            const bdz = e.curZ - gun.shell.endPos.z;
            const d = Math.hypot(bdx, bdz);
            if (d < ART_R) {
              const pwr = 1 - d / (ART_R + 0.6);
              damageEnemy('lmg', l, Math.round(140 * pwr), bdx || 0.2, bdz || 0.5, pwr);
            }
          }
          for (let c = 0; c < enemyArtCrew.length; c++) {
            const e = enemyArtCrew[c];
            if (!e.rig.root.visible || e.state !== 'alive') continue;
            const bdx = e.curX - gun.shell.endPos.x;
            const bdz = e.curZ - gun.shell.endPos.z;
            const d = Math.hypot(bdx, bdz);
            if (d < ART_R) {
              const pwr = 1 - d / (ART_R + 0.6);
              damageEnemy('artcrew', c, Math.round(140 * pwr), bdx || 0.2, bdz || 0.5, pwr);
            }
          }
          enemyKills += enemyTankCompany.damageTanksInRadius(
            gun.shell.endPos.x,
            gun.shell.endPos.z,
            ART_R + 1.0,
            135,
          );
          enemyKills += ijaEliteCompany.damageUnitsInRadius(
            gun.shell.endPos.x,
            gun.shell.endPos.z,
            ART_R + 0.7,
            140,
            1.2,
          );
          enemyKills += enemyAirNavySystem.damageShipsInRadius(
            gun.shell.endPos.x,
            gun.shell.endPos.z,
            ART_R + 2.6,
            155,
          );
          southEnemyCity.registerBombImpact(gun.shell.endPos.x, gun.shell.endPos.z, ART_R + 1.5, 0.26, true);
          onMortarImpact?.();
        } else {
          const px = THREE.MathUtils.lerp(gun.shell.startPos.x, gun.shell.endPos.x, u);
          const pz = THREE.MathUtils.lerp(gun.shell.startPos.z, gun.shell.endPos.z, u);
          const py =
            THREE.MathUtils.lerp(gun.shell.startPos.y, gun.shell.endPos.y, u) +
            4 * gun.shell.peakExtra * u * (1 - u);
          gun.shell.mesh.position.set(px, py, pz);
          const dxdt = gun.shell.endPos.x - gun.shell.startPos.x;
          const dzdt = gun.shell.endPos.z - gun.shell.startPos.z;
          const dydt = gun.shell.endPos.y - gun.shell.startPos.y + 4 * gun.shell.peakExtra * (1 - 2 * u);
          mortarTanScratch.set(dxdt, dydt, dzdt).normalize();
          gun.shell.mesh.lookAt(
            px + mortarTanScratch.x,
            py + mortarTanScratch.y,
            pz + mortarTanScratch.z,
          );
        }
      }
    }

    // 1D. Siheyuan Building Collapse, Fire, Rising Smoke, Charred Rubble & 6 Repair Craftsmen
    let anyFlame = false;
    let anySmoke = false;
    let anyRubble = false;
    let hottestFire = 0;
    let hottestX = 0;
    let hottestY = 4;
    let hottestZ = 0;
    let flameSlot = 0;
    let smokeSlot = 0;
    let rubbleSlot = 0;

    const damagedIndices: number[] = [];
    for (let b = 0; b < buildingStates.length; b++) {
      const bs = buildingStates[b];
      const t = bs.target;
      const d = bs.damage;

      // Collapse sink + roof tilt deformation (only update world matrix when damage changed)
      if (Math.abs(d - bs.prevDamage) > 1e-5) {
        bs.prevDamage = d;
        t.group.position.y = t.baseY - d * 1.15;
        t.group.scale.y = 1 - d * 0.24;
        t.group.rotation.set(bs.tiltSignX * d * 0.14, t.baseRotY, bs.tiltSignZ * d * 0.11);
        t.group.updateMatrixWorld(true);
      }

      if (bs.fireIntensity > 0.01 || d > 0.01) {
        damagedIndices.push(b);
      }
      if (bs.fireIntensity > hottestFire) {
        hottestFire = bs.fireIntensity;
        hottestX = t.centerX;
        hottestY = t.roofY + 0.8;
        hottestZ = t.centerZ;
      }

      // Instanced leaping flames
      if (bs.fireIntensity > 0.02) {
        anyFlame = true;
        for (let f = 0; f < FLAMES_PER_BLDG; f++) {
          const fx = t.centerX + Math.sin(f * 2.1 + b) * t.spanX * 0.42;
          const fz = t.centerZ + Math.cos(f * 1.7 + b) * t.spanZ * 0.36;
          const flicker = 0.72 + Math.sin(elapsedSec * 14.0 + f * 1.9 + b) * 0.32;
          const fScale = bs.fireIntensity * flicker * (0.75 + (f % 3) * 0.24);
          _dummy.position.set(fx, Math.max(0.8, t.roofY - d * 1.35 - (f % 2) * 0.8), fz);
          _dummy.rotation.set(0, elapsedSec * 2.2 + f, Math.sin(elapsedSec * 11 + f) * 0.16);
          _dummy.scale.set(fScale * 0.85, fScale * 1.25, fScale * 0.85);
          _dummy.updateMatrix();
          bldgFlameInst.setMatrixAt(flameSlot++, _dummy.matrix);
        }
      }

      // Instanced rising dark smoke
      const smokeLevel = Math.max(bs.fireIntensity, d * 0.65);
      if (smokeLevel > 0.08) {
        anySmoke = true;
        for (let s = 0; s < SMOKES_PER_BLDG; s++) {
          const cycle = (elapsedSec * 0.42 + s / SMOKES_PER_BLDG + b * 0.23) % 1;
          const sx =
            t.centerX +
            Math.sin(s * 2.5 + b) * t.spanX * 0.34 +
            Math.sin(elapsedSec * 1.2 + s) * cycle * 1.1;
          const sz = t.centerZ + Math.cos(s * 1.9 + b) * t.spanZ * 0.28;
          const sy = Math.max(1.2, t.roofY - d * 1.1) + cycle * 6.8;
          const sc = (0.45 + cycle * 1.45) * smokeLevel * (1 - cycle * 0.55);
          _dummy.position.set(sx, sy, sz);
          _dummy.rotation.set(0, elapsedSec * 0.6 + s, 0);
          _dummy.scale.setScalar(Math.max(0.01, sc));
          _dummy.updateMatrix();
          bldgSmokeInst.setMatrixAt(smokeSlot++, _dummy.matrix);
        }
      }

      // Instanced charred collapse rubble around damaged hall perimeter
      if (d > 0.06) {
        anyRubble = true;
        for (let r = 0; r < RUBBLE_PER_BLDG; r++) {
          const ang = (r / RUBBLE_PER_BLDG) * Math.PI * 2 + b * 0.7;
          const rx = t.centerX + Math.cos(ang) * (t.spanX * 0.45 + (r % 2) * 0.45);
          const rz = t.centerZ + Math.sin(ang) * (t.spanZ * 0.45 + ((r + 1) % 2) * 0.45);
          const rs = d * (0.65 + (r % 3) * 0.32);
          _dummy.position.set(rx, 0.14 * rs, rz);
          _dummy.rotation.set(r * 0.6, r * 1.1, b * 0.5);
          _dummy.scale.set(rs * 1.25, rs * 0.7, rs * 1.1);
          _dummy.updateMatrix();
          bldgRubbleInst.setMatrixAt(rubbleSlot++, _dummy.matrix);
        }
      }
    }

    if (flameSlot < prevBldgFlame || smokeSlot < prevBldgSmoke || rubbleSlot < prevBldgRubble) {
      _dummy.position.set(0, -100, 0);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      for (let i = flameSlot; i < prevBldgFlame; i++) bldgFlameInst.setMatrixAt(i, _dummy.matrix);
      for (let i = smokeSlot; i < prevBldgSmoke; i++) bldgSmokeInst.setMatrixAt(i, _dummy.matrix);
      for (let i = rubbleSlot; i < prevBldgRubble; i++) bldgRubbleInst.setMatrixAt(i, _dummy.matrix);
    }

    bldgFlameInst.visible = anyFlame;
    if (anyFlame || prevBldgFlame > 0) bldgFlameInst.instanceMatrix.needsUpdate = true;
    bldgSmokeInst.visible = anySmoke;
    if (anySmoke || prevBldgSmoke > 0) bldgSmokeInst.instanceMatrix.needsUpdate = true;
    bldgRubbleInst.visible = anyRubble;
    if (anyRubble || prevBldgRubble > 0) bldgRubbleInst.instanceMatrix.needsUpdate = true;
    prevBldgFlame = flameSlot;
    prevBldgSmoke = smokeSlot;
    prevBldgRubble = rubbleSlot;

    if (hottestFire > 0.02) {
      bldgFireX = hottestX;
      bldgFireY = hottestY;
      bldgFireZ = hottestZ;
      bldgFireIntensity = hottestFire * (10.5 + Math.sin(elapsedSec * 19.0) * 3.2);
    } else {
      bldgFireIntensity = 0;
    }

    // 6 Repair Craftsmen rush to burning/collapsed Siheyuan halls, douse flames, and slowly rebuild
    const speedMult = repairBoostTimer > 0 ? 2.2 : 1.0;
    const anyRepairNeeded = damagedIndices.length > 0;
    for (let c = 0; c < repairCrew.length; c++) {
      const cr = repairCrew[c];
      if (!anyRepairNeeded) {
        const dxS = cr.standbyX - cr.curX;
        const dzS = cr.standbyZ - cr.curZ;
        const dS = Math.hypot(dxS, dzS);
        if (dS > 0.25) {
          cr.rig.root.visible = true;
          const step = Math.min(dS, 3.8 * dt);
          cr.curX += (dxS / dS) * step;
          cr.curZ += (dzS / dS) * step;
          cr.curYaw = lerpAngle(cr.curYaw, Math.atan2(dxS, dzS), 1 - Math.exp(-8 * dt));
          const stride = Math.sin(elapsedSec * 7.2 + cr.phase) * 0.45;
          cr.rig.leftLeg.rotation.x = stride;
          cr.rig.rightLeg.rotation.x = -stride;
          cr.rig.rightArm.rotation.x = -stride * 0.5;
          cr.rig.leftArm.rotation.x = stride * 0.5;
          cr.rig.torso.rotation.x = 0.08;
          cr.rig.root.position.set(cr.curX, 0.02, cr.curZ);
          cr.rig.root.rotation.set(0, cr.curYaw, 0);
        } else {
          cr.rig.root.visible = false;
        }
        continue;
      }

      cr.rig.root.visible = true;
      const bIdx = damagedIndices[c % damagedIndices.length];
      const bs = buildingStates[bIdx];
      const spreadSlot = Math.floor(c / damagedIndices.length);
      const goalX = bs.target.repairX + (spreadSlot - 0.5) * 1.65;
      const goalZ = bs.target.repairZ + ((c % 2) - 0.5) * 0.85;
      const dxR = goalX - cr.curX;
      const dzR = goalZ - cr.curZ;
      const distR = Math.hypot(dxR, dzR);

      if (distR > 1.2) {
        const runSpd = 4.6 * (repairBoostTimer > 0 ? 1.35 : 1.0);
        const step = Math.min(distR - 0.8, runSpd * dt);
        cr.curX += (dxR / Math.max(0.01, distR)) * step;
        cr.curZ += (dzR / Math.max(0.01, distR)) * step;
        cr.curYaw = lerpAngle(cr.curYaw, Math.atan2(dxR, dzR), 1 - Math.exp(-9 * dt));
        const stride = Math.sin(elapsedSec * 9.2 + cr.phase) * 0.56;
        cr.rig.leftLeg.rotation.x = stride;
        cr.rig.rightLeg.rotation.x = -stride;
        cr.rig.leftArm.rotation.x = -stride * 0.6;
        cr.rig.rightArm.rotation.x = -0.65;
        cr.rig.torso.rotation.x = 0.22;
      } else {
        // Face damaged building & perform extinguishing / slow hammering repair!
        const faceYaw = Math.atan2(bs.target.centerX - cr.curX, bs.target.centerZ - cr.curZ);
        cr.curYaw = lerpAngle(cr.curYaw, faceYaw, 1 - Math.exp(-8 * dt));
        cr.rig.leftLeg.rotation.x = -0.18;
        cr.rig.rightLeg.rotation.x = 0.2;

        if (bs.fireIntensity > 0.01) {
          // Dousing flames
          const splash = Math.sin(elapsedSec * 10.5 + cr.phase);
          cr.rig.torso.rotation.x = 0.24 + splash * 0.1;
          cr.rig.rightArm.rotation.x = -1.1 + splash * 0.55;
          cr.rig.leftArm.rotation.x = -1.1 - splash * 0.45;
          bs.fireIntensity = Math.max(0, bs.fireIntensity - 0.13 * speedMult * dt);
        } else if (bs.damage > 0) {
          // Slowly hammering & propping collapsed timber back upright
          const hammer = Math.sin(elapsedSec * 12.5 + cr.phase);
          cr.rig.torso.rotation.x = 0.2 + Math.max(0, hammer) * 0.12;
          cr.rig.rightArm.rotation.x = -1.45 + hammer * 0.72;
          cr.rig.rightForearm.rotation.x = -0.45 + hammer * 0.35;
          cr.rig.leftArm.rotation.x = -0.85;
          bs.damage = Math.max(0, bs.damage - 0.025 * speedMult * dt);
        }
      }

      cr.rig.root.position.set(cr.curX, 0.02, cr.curZ);
      cr.rig.root.rotation.set(0, cr.curYaw, 0);
    }

    // Anchor center (either user rallyPoint or default Guangliang Gate garrison)
    const anchorX = rallyPoint ? rallyPoint.x : 6.45;
    const anchorZ = rallyPoint ? rallyPoint.z : 20.1;

    // 2. Officer Goal & Smooth Locomotion (including Open-Air Field Kitchen Mess Mode & Barracks Rest Inspection)
    const isMealMode = Boolean(mealTimeActive) && !armyDirectActive && !isOnFire;
    const isRestMode = Boolean(barracksRestActive) && !armyDirectActive && !isOnFire && !isMealMode;
    const marchCycle = elapsedSec * 0.32;
    const patrolOffsetX = Math.sin(marchCycle) * (rallyPoint ? 2.6 : 4.5);
    const patrolDir = Math.cos(marchCycle) >= 0 ? 1 : -1;

    let offGoalX = anchorX;
    let offGoalY = 0.02;
    let offGoalZ = anchorZ - 1.25;
    let offGoalYaw = 0;
    let offSpeed = 3.2;

    if (isMealMode) {
      offGoalX = NANJING_CENTER_X - 9.6;
      offGoalY = 0.02;
      offGoalZ = njGateZ - 10.85;
      offGoalYaw = -Math.PI * 0.52;
      offSpeed = Math.max(5.8, Math.hypot(offGoalX - officerCurX, offGoalZ - officerCurZ) * 4.6);
    } else if (isRestMode) {
      // Officer stands sharp inspection watch at Barracks Boulevard Entrance alongside the Guard Booth
      offGoalX = NANJING_CENTER_X + 2.35;
      offGoalY = 0.02;
      offGoalZ = njGateZ - 17.65;
      offGoalYaw = Math.sin(elapsedSec * 0.9) * 0.32;
      offSpeed = Math.max(5.8, Math.hypot(offGoalX - officerCurX, offGoalZ - officerCurZ) * 4.4);
    } else if (armyDirectActive) {
      // Officer leads right at the head of the player-controlled army formation
      const fwdX = Math.sin(squadCtrlYaw);
      const fwdZ = Math.cos(squadCtrlYaw);
      offGoalX = squadCtrlX + fwdX * 1.45;
      offGoalZ = squadCtrlZ + fwdZ * 1.45;
      offGoalY =
        offGoalZ < njGateZ + 3.8 && offGoalZ > njGateZ - 1.5 && nanjingProgress >= 0.42
          ? 5.22
          : 0.02;
      offGoalYaw = squadCtrlYaw;
      offSpeed = 6.8;
    } else if (effectiveOrder === 'nanjing') {
      // Officer retreats cleanly inside Nanjing City central courtyard (clear of sandtable & HQ steps)
      offGoalX = NANJING_CENTER_X;
      offGoalY = 0.02;
      offGoalZ = njGateZ - 4.15;
      offGoalYaw = Math.sin(elapsedSec * 1.1) * 0.2;
      offSpeed = Math.max(5.8, Math.hypot(offGoalX - officerCurX, offGoalZ - officerCurZ) * 4.8);
    } else if (effectiveOrder === 'patrol') {
      const patrolCenterX = rallyPoint ? rallyPoint.x : 3.2;
      const patrolCenterZ = rallyPoint ? rallyPoint.z : 22.15;
      offGoalX = patrolCenterX + patrolOffsetX;
      offGoalZ = patrolCenterZ;
      offGoalYaw = patrolDir > 0 ? Math.PI / 2 : -Math.PI / 2;
      offSpeed = 3.4;
    } else if (effectiveOrder === 'drill' || effectiveOrder === 'surge') {
      offGoalX = anchorX;
      offGoalZ = anchorZ + 1.45;
      offGoalYaw = effectiveOrder === 'drill' ? Math.PI : 0;
      offSpeed = 3.8;
    } else if (effectiveOrder === 'hold') {
      offGoalX = anchorX;
      offGoalZ = anchorZ - 1.25;
      offGoalYaw = Math.sin(elapsedSec * 1.1) * 0.22;
      offSpeed = 4.2;
    } else {
      offGoalX = anchorX;
      offGoalZ = rallyPoint ? anchorZ + 1.2 : 22.9;
      offGoalYaw = 0;
      offSpeed = 5.4;
    }

    computeNanjingGateWaypoint(officerCurX, officerCurZ, offGoalX, offGoalZ, njGateZ, nanjingProgress, _wpOut, !nanjingForward, !njGateSealed);
    const offDx = _wpOut.x - officerCurX;
    const offDz = _wpOut.z - officerCurZ;
    const offDist = Math.hypot(offDx, offDz);
    let officerEatingNow = false;
    if (offDist > 0.08) {
      const stepDist = Math.min(offDist, offSpeed * dt);
      officerCurX += (offDx / offDist) * stepDist;
      officerCurZ += (offDz / offDist) * stepDist;
      const moveYaw = Math.atan2(offDx, offDz);
      officerCurYaw = lerpAngle(officerCurYaw, moveYaw, 1 - Math.exp(-10 * dt));

      const stride = Math.sin(elapsedSec * (effectiveOrder === 'charge' || isMealMode ? 8.2 : 5.2)) * 0.45;
      officer.leftLeg.rotation.set(stride, 0, 0);
      officer.rightLeg.rotation.set(-stride, 0, 0);
      officer.leftArm.rotation.set(-stride * 0.5, 0, 0);
      officer.rightArm.rotation.set(
        isMealMode ? stride * 0.45 : effectiveOrder === 'charge' ? -1.45 : -0.35,
        0,
        0,
      );
      officer.rightForearm.rotation.set(isMealMode ? -0.18 : -0.25, 0, 0);
      officer.leftForearm.rotation.set(-0.18, 0, 0);
      officer.torso.rotation.set(effectiveOrder === 'charge' ? 0.14 : 0.04, 0, 0);
      officer.head.rotation.set(0, 0, 0);
      officerBowl.rotation.set(0, 0, 0);
      officerChopsticks.rotation.set(Math.PI * 0.44, 0, 0);
    } else {
      officerCurX = offGoalX;
      officerCurZ = offGoalZ;
      officerCurYaw = lerpAngle(officerCurYaw, offGoalYaw, 1 - Math.exp(-9 * dt));

      if (isMealMode) {
        officerEatingNow = true;
        const mealCycle = (elapsedSec % 11.4) / 11.4;
        const chewBeat = Math.max(0, Math.sin(elapsedSec * 7.8));
        officer.leftLeg.rotation.set(-0.92, 0.12, 0.12);
        officer.rightLeg.rotation.set(-0.84, -0.1, -0.1);
        if (mealCycle < 0.44) {
          // Phase 1: Eating rice with steady chopsticks & nodding
          const bite = Math.max(0, Math.sin(elapsedSec * 6.4));
          officer.torso.rotation.set(0.32 + bite * 0.05, Math.sin(elapsedSec * 0.9) * 0.08, 0);
          officer.head.rotation.set(0.22 + bite * 0.1, Math.sin(elapsedSec * 1.1) * 0.14, 0);
          officer.leftArm.rotation.set(-1.02, 0.14, -0.06);
          officer.leftForearm.rotation.set(-0.82, 0, 0);
          officer.rightArm.rotation.set(-1.06 - bite * 0.3, 0.12, -0.08);
          officer.rightForearm.rotation.set(-0.86 - bite * 0.44, 0, 0);
          officerBowl.rotation.set(0, 0, 0);
          officerChopsticks.rotation.set(Math.PI * 0.44 + bite * 0.14, 0, 0);
        } else if (mealCycle < 0.72) {
          // Phase 2: Checking on soldiers left & right while chewing
          const scan = Math.sin(((mealCycle - 0.44) / 0.28) * Math.PI * 2);
          officer.torso.rotation.set(0.22, scan * 0.26, 0);
          officer.head.rotation.set(0.06 + chewBeat * 0.03, scan * 0.46, scan * 0.05);
          officer.leftArm.rotation.set(-0.86, 0.05, 0);
          officer.leftForearm.rotation.set(-0.7, 0, 0);
          officer.rightArm.rotation.set(-0.82, -0.15, -0.14);
          officer.rightForearm.rotation.set(-0.65, 0, 0);
          officerBowl.rotation.set(0, 0, 0);
          officerChopsticks.rotation.set(Math.PI * 0.36, 0, 0);
        } else {
          // Phase 3: Two-handed warm broth sip tilting head slightly back
          const sipEnv = Math.sin(((mealCycle - 0.72) / 0.28) * Math.PI);
          officer.torso.rotation.set(0.26 - sipEnv * 0.12, 0, 0);
          officer.head.rotation.set(0.14 - sipEnv * 0.26, 0, 0);
          officer.leftArm.rotation.set(-1.08 - sipEnv * 0.28, 0.2, -0.12);
          officer.leftForearm.rotation.set(-0.82 - sipEnv * 0.16, 0, 0);
          officer.rightArm.rotation.set(-0.96 - sipEnv * 0.24, 0.18, 0.1);
          officer.rightForearm.rotation.set(-0.72 - sipEnv * 0.2, 0, 0);
          officerBowl.rotation.set(-sipEnv * 0.42, 0, 0);
          officerChopsticks.rotation.set(Math.PI * 0.48, 0, 0);
        }
      } else if (effectiveOrder === 'patrol') {
        const stride = Math.sin(elapsedSec * 4.8) * 0.42;
        officer.leftLeg.rotation.set(stride, 0, 0);
        officer.rightLeg.rotation.set(-stride, 0, 0);
        officer.leftArm.rotation.set(-stride * 0.5, 0, 0);
        officer.rightArm.rotation.set(-0.35, 0, 0);
        officer.rightForearm.rotation.set(-0.25, 0, 0);
        officer.leftForearm.rotation.set(-0.15, 0, 0);
        officer.torso.rotation.set(0.04, 0, 0);
        officer.head.rotation.set(0, 0, 0);
        officerBowl.rotation.set(0, 0, 0);
        officerChopsticks.rotation.set(Math.PI * 0.44, 0, 0);
      } else if (effectiveOrder === 'drill') {
        officer.leftLeg.rotation.set(0, 0, 0);
        officer.rightLeg.rotation.set(0, 0, 0);
        officer.leftArm.rotation.set(-0.15, 0, 0);
        officer.rightArm.rotation.set(-1.35 + Math.sin(elapsedSec * 2.2) * 0.25, 0, 0);
        officer.rightForearm.rotation.set(-0.3, 0, 0);
        officer.leftForearm.rotation.set(-0.15, 0, 0);
        officer.torso.rotation.set(0, 0, 0);
        officer.head.rotation.set(0, 0, 0);
        officerBowl.rotation.set(0, 0, 0);
        officerChopsticks.rotation.set(Math.PI * 0.44, 0, 0);
      } else {
        officer.leftLeg.rotation.set(-0.15, 0, 0);
        officer.rightLeg.rotation.set(0.15, 0, 0);
        officer.torso.rotation.set(0.08, 0, 0);
        officer.rightArm.rotation.set(-1.55 + Math.sin(elapsedSec * 3.5) * 0.16, 0, 0);
        officer.rightForearm.rotation.set(-0.1, 0, 0);
        officer.leftArm.rotation.set(-0.5, 0, 0);
        officer.leftForearm.rotation.set(-0.15, 0, 0);
        officer.head.rotation.set(0, 0, 0);
        officerBowl.rotation.set(0, 0, 0);
        officerChopsticks.rotation.set(Math.PI * 0.44, 0, 0);
      }
    }
    saber.visible = !isMealMode && !officerEatingNow;
    officerBowl.visible = officerEatingNow;
    officerChopsticks.visible = officerEatingNow;
    officerBandage.visible = officerEatingNow;
    officerFlashlight.visible = flashlightActive;
    if (flashlightActive && !officerEatingNow) {
      officer.leftArm.rotation.set(-0.96, Math.sin(elapsedSec * 1.65) * 0.36, 0);
      officer.leftForearm.rotation.x = -0.32;
    } else if (!officerEatingNow) {
      officer.leftArm.rotation.y = 0;
    }
    resolveCircleVsWorld(officerCurX, officerCurY, officerCurZ, 0.42, worldColliders, worldColliderCount, _colOut);
    officerCurX = _colOut.x;
    officerCurZ = _colOut.z;
    officerCurY = THREE.MathUtils.damp(
      officerCurY,
      sampleMoatBridgeFloorY(officerCurX, officerCurZ),
      10.0,
      dt,
    );
    officer.root.position.set(officerCurX, officerEatingNow ? officerCurY - 0.18 : officerCurY, officerCurZ);
    officer.root.rotation.y = officerCurYaw;

    // 3. Update 2 Watchtower Sentries & 56 Commandable Allied Army Troops (12 ROC + 20 ROK + 24 Wave)
    let anyTracerVisible = false;

    for (let sIdx = 0; sIdx < shooters.length; sIdx++) {
      const s = shooters[sIdx];
      s.hitFlinch = Math.max(0, s.hitFlinch - dt * 5.0);
      s.bayonetCooldown = Math.max(0, s.bayonetCooldown - dt);
      if (s.flagMesh && s.flagCloth) {
        const sSpd = s.state === 'alive' ? s.moveBlend * 4.8 : 0;
        updateHoistedFlagWave(s.flagMesh, s.flagCloth, elapsedSec, sIdx * 0.7, {
          dt,
          windSpeed: 6.0 + Math.min(5.0, sSpd * 0.9),
          amplitude: 0.135,
          swayAmp: 0.1 + Math.min(0.1, sSpd * 0.02),
          carrySpeed: sSpd,
          carryLocalVx: sSpd * 0.85,
        });
      }

      if (s.kind === 'sentry') {
        // When ordered to garrison Nanjing City, the 2 Watchtower Sentries man the twin elevated Corner Watch Bastions (Y=5.66m)!
        const sentryInNanjing = !armyDirectActive && effectiveOrder === 'nanjing';
        const sBaseX = sentryInNanjing ? (sIdx === 0 ? NANJING_CENTER_X - 18.2 : NANJING_CENTER_X + 18.2) : s.baseX;
        const sBaseY = sentryInNanjing ? (nanjingProgress >= 0.4 ? 5.66 : 0.02) : s.baseY;
        const sBaseZ = sentryInNanjing ? (nanjingProgress >= 0.4 ? njGateZ + 1.15 : njGateZ - 2.9) : s.baseZ;
        s.maxHp = sBaseY >= 4.0 ? s.baseMaxHp * 2 : s.baseMaxHp;
        s.hp = s.maxHp;
        const sCombatX = sentryInNanjing ? sBaseX : s.combatX;
        const sCombatZ = sentryInNanjing ? sBaseZ : s.combatZ;

        const towerTarget = activeDefense ? findNearestLivingEnemy(sCombatX, sCombatZ, true) : null;
        if (!activeDefense || !towerTarget) {
          s.muzzleMesh.visible = false;
          s.lastShotCycle = -1;

          const wave = Math.sin(elapsedSec * 0.45 + sIdx * 2.1);
          const spanX = sentryInNanjing ? 1.2 : s.patrolSpanX;
          const px = sBaseX + wave * spanX * 0.5;
          s.rig.root.position.set(px, sBaseY, sBaseZ);
          const pDir = Math.cos(elapsedSec * 0.45 + sIdx * 2.1);
          s.rig.root.rotation.y =
            spanX > 0.5
              ? pDir >= 0
                ? Math.PI * 0.35
                : -Math.PI * 0.35
              : Math.sin(elapsedSec * 0.35) * 0.35;

          const walkAmp = spanX > 0.5 ? 0.28 : 0.0;
          const step = Math.sin(elapsedSec * 2.8 + sIdx) * walkAmp;
          s.rig.leftLeg.rotation.x = step;
          s.rig.rightLeg.rotation.x = -step;
          s.rig.torso.rotation.x = 0.02;
          s.rig.rightArm.rotation.x = -0.62;
          s.rig.rightForearm.rotation.x = -0.55;
          s.flashlightGroup.visible = flashlightActive;
          if (flashlightActive) {
            s.rig.leftArm.rotation.set(
              -0.92,
              Math.sin(elapsedSec * 1.35 + sIdx * 2.1) * 0.42,
              0,
            );
            s.rig.leftForearm.rotation.x = -0.3;
          } else {
            s.rig.leftArm.rotation.set(-0.55, 0, 0);
            s.rig.leftForearm.rotation.x = -0.4;
          }
          s.rifle.rotation.set(Math.PI * 0.38, 0.2, 0);
          parkFriendTracer(sIdx);
          continue;
        }

        const targX = towerTarget.unit.curX;
        const targZ = towerTarget.unit.curZ;
        s.rig.root.position.set(sCombatX, sBaseY, sCombatZ);
        s.rig.root.rotation.y = Math.atan2(targX - sCombatX, targZ - sCombatZ);

        s.rig.leftLeg.rotation.x = -0.25;
        s.rig.rightLeg.rotation.x = 0.28;
        s.rig.torso.rotation.x = 0.12;
        s.rig.rightArm.rotation.x = -1.25;
        s.rig.rightForearm.rotation.x = -0.35;
        s.rig.leftArm.rotation.set(-1.32, 0, 0);
        s.rig.leftForearm.rotation.x = -0.22;
        s.flashlightGroup.visible = flashlightActive;
        s.rifle.rotation.set(Math.PI * 0.48, 0, 0);

        const fireCadence = 1.25;
        const fireTime = elapsedSec + sIdx * 0.37;
        const shotCycle = Math.floor(fireTime / fireCadence);
        const shotPhase = (fireTime % fireCadence) / fireCadence;

        const targY = towerTarget.unit.curY > 1.5 ? towerTarget.unit.curY : 1.08;
        if (shotCycle !== s.lastShotCycle) {
          s.lastShotCycle = shotCycle;
          s.shotHitDealt = false;
          s.shotTargetKind = towerTarget.kind;
          s.shotTargetIdx = towerTarget.idx;
          const tHit = rollFriendlyHit(shotCycle * 7.31 + sIdx * 19.1, towerTarget.dist, 0.52, false);
          s.shotWillHit = tHit;
          if (!tHit) {
            const ms = Math.sin(shotCycle * 4.17 + sIdx * 2.9);
            const mc = Math.cos(shotCycle * 3.11 + sIdx * 1.7);
            s.shotMissX = (ms >= 0 ? 1 : -1) * (0.95 + Math.abs(mc) * 1.15);
            s.shotMissY = mc * 0.65 + 0.18;
            s.shotMissZ = ms * 0.6;
          } else {
            s.shotMissX = 0;
            s.shotMissY = 0;
            s.shotMissZ = 0;
          }
          if (shotPhase < 0.22) {
            onRifleShot?.();
          }
        }

        if (shotPhase >= 0.18 && !s.shotHitDealt && s.shotTargetKind !== 'none') {
          s.shotHitDealt = true;
          if (s.shotWillHit) {
            const u = getEnemyUnit(s.shotTargetKind, s.shotTargetIdx);
            if (u && u.state === 'alive') {
              damageEnemy(s.shotTargetKind, s.shotTargetIdx, 34, u.curX - sCombatX, u.curZ - sCombatZ);
            }
          }
        }

        const firingNow = shotPhase < 0.11;
        s.muzzleMesh.visible = firingNow;

        const sYaw = s.rig.root.rotation.y;
        const sMuzX = sCombatX + Math.sin(sYaw) * 0.72;
        const sMuzY = sBaseY + 1.24;
        const sMuzZ = sCombatZ + Math.cos(sYaw) * 0.72;

        if (firingNow) {
          s.rig.rightArm.rotation.x -= 0.12;
          const flashI = 13.0 * (1 - shotPhase / 0.11);
          if (flashI > bestFlashIntensity) {
            bestFlashIntensity = flashI;
            bestFlashX = sMuzX;
            bestFlashY = sMuzY;
            bestFlashZ = sMuzZ;
          }
        }

        if (shotPhase < 0.22) {
          anyTracerVisible = true;
          muzzleWorld.set(sMuzX, sMuzY, sMuzZ);
          targetWorld.set(targX + s.shotMissX, Math.max(0.08, targY + s.shotMissY), targZ + s.shotMissZ);
          _dummy.position.lerpVectors(muzzleWorld, targetWorld, shotPhase / 0.22);
          dirScratch.subVectors(targetWorld, muzzleWorld).normalize();
          _dummy.lookAt(
            _dummy.position.x + dirScratch.x,
            _dummy.position.y + dirScratch.y,
            _dummy.position.z + dirScratch.z,
          );
          _dummy.scale.set(1, 1, 1);
          _dummy.updateMatrix();
          tracerParked[sIdx] = 0;
          tracerDirty = true;
          tracerInst.setMatrixAt(sIdx, _dummy.matrix);
        } else {
          parkFriendTracer(sIdx);
        }
        continue;
      }

      // =====================================================================
      // 56 ALLIED REGULAR ARMY TROOPS (12 ROC + 20 ROK + 24 Continuous Wave!)
      // =====================================================================
      const regIdx = sIdx - 2; // 0..55
      const isWaveTroop = regIdx >= REGULAR_GARRISON_COUNT;
      if (isWaveTroop && !friendlySurgeActive) {
        if (!waveResetDone[sIdx]) {
          waveResetDone[sIdx] = 1;
          s.rig.root.visible = false;
          s.flashlightGroup.visible = false;
          s.muzzleMesh.visible = false;
          s.rifle.visible = true;
          if (s.slungRifle) s.slungRifle.visible = false;
          if (s.eatBowl) s.eatBowl.visible = false;
          if (s.eatChopsticks) s.eatChopsticks.visible = false;
          if (s.eatBandage) s.eatBandage.visible = false;
          if (s.helmMesh) s.helmMesh.rotation.set(0, 0, 0);
          s.rig.torso.rotation.set(0, 0, 0);
          s.rig.head.rotation.set(0, 0, 0);
          s.rig.leftLeg.rotation.set(0, 0, 0);
          s.rig.rightLeg.rotation.set(0, 0, 0);
          s.rig.leftArm.rotation.set(0, 0, 0);
          s.rig.rightArm.rotation.set(0, 0, 0);
          s.rig.leftForearm.rotation.set(0, 0, 0);
          s.rig.rightForearm.rotation.set(0, 0, 0);
          if (s.eatBowl) s.eatBowl.rotation.set(0, 0, 0);
          if (s.eatChopsticks) s.eatChopsticks.rotation.set(Math.PI * 0.44, 0, 0);
          s.state = 'alive';
          s.maxHp = s.baseMaxHp;
          s.hp = s.maxHp;
          s.deathTimer = 0;
          s.fallT = 0;
          s.curX = s.baseX;
          s.curY = s.baseY;
          s.curZ = s.baseZ;
          s.lastShotCycle = -1;
          regCollideInit[regIdx] = 0;
          if (s.poolIdx >= 0) {
            bloodPools[s.poolIdx].active = false;
            s.poolIdx = -1;
          }
        }
        parkFriendTracer(sIdx);
        continue;
      }
      waveResetDone[sIdx] = 0;
      if (!s.rig.root.visible) {
        parkFriendTracer(sIdx);
        continue;
      }

      const regularRespawnSec = friendlySurgeActive ? 3.5 : 14.0;
      if (s.state === 'dead') {
        s.flashlightGroup.visible = false;
        s.rifle.visible = true;
        if (s.slungRifle) s.slungRifle.visible = false;
        if (s.eatBowl) s.eatBowl.visible = false;
        if (s.eatChopsticks) s.eatChopsticks.visible = false;
        if (s.eatBandage) s.eatBandage.visible = false;
        if (s.helmMesh) s.helmMesh.rotation.set(0, 0, 0);
        s.rig.torso.rotation.set(0, 0, 0);
        s.rig.head.rotation.set(0, 0, 0);
        s.rig.leftForearm.rotation.set(0, 0, 0);
        s.rig.rightForearm.rotation.set(0, 0, 0);
        if (s.eatBowl) s.eatBowl.rotation.set(0, 0, 0);
        if (s.eatChopsticks) s.eatChopsticks.rotation.set(Math.PI * 0.44, 0, 0);
        if (s.beingEvacuated) {
          s.rig.root.visible = false;
          s.muzzleMesh.visible = false;
          parkFriendTracer(sIdx);
          continue;
        }
        s.deathTimer += dt;
        s.muzzleMesh.visible = false;
        s.lastShotCycle = -1;
        s.fallT = Math.min(1, s.fallT + dt * 3.8);
        const ft = s.fallT * s.fallT * (3 - 2 * s.fallT);
        s.rig.root.position.set(s.curX, s.curY + 0.14, s.curZ);
        s.rig.root.rotation.set(s.fallDir * ft * Math.PI * 0.48, s.curYaw, s.fallRoll * ft);
        s.rig.leftArm.rotation.set(-0.25 * ft, 0, -0.55 * ft);
        s.rig.rightArm.rotation.set(-0.3 * ft, 0, 0.55 * ft);
        s.rig.leftLeg.rotation.x = 0.15 * ft;
        s.rig.rightLeg.rotation.x = -0.18 * ft;

        if (s.poolIdx >= 0 && s.deathTimer > Math.max(0.35, regularRespawnSec - 0.6)) {
          bloodPools[s.poolIdx].fading = true;
        }

        const shouldReinforce = !activeDefense || s.deathTimer >= regularRespawnSec;
        if (shouldReinforce) {
          const reinforceFromHq = effectiveOrder === 'nanjing' || !njGateSealed;
          resolveFriendlySpawnPos(regIdx, reinforceFromHq, njGateZ, _spawnPosOut);
          s.state = 'alive';
          s.beingEvacuated = false;
          s.maxHp = s.baseMaxHp;
          s.hp = s.maxHp;
          s.deathTimer = 0;
          s.fallT = 0;
          s.curX = _spawnPosOut.x;
          s.curY = reinforceFromHq ? 0.28 : s.baseY;
          s.curZ = _spawnPosOut.z;
          s.curYaw = 0;
          s.poolIdx = -1;
          regCollideInit[regIdx] = 0;
          s.rig.root.position.set(s.curX, s.curY, s.curZ);
          s.rig.root.rotation.set(0, 0, 0);
          s.rig.leftArm.rotation.set(0, 0, 0);
          s.rig.rightArm.rotation.set(0, 0, 0);
          if (s.rig.root.children[0]) s.rig.root.children[0].visible = true;
        }

        parkFriendTracer(sIdx);
        continue;
      }

      const rank = Math.floor(regIdx / 16);
      const file = regIdx % 16;
      const isNanjingDef = !armyDirectActive && effectiveOrder === 'nanjing';
      // NOTE: Frantic spawning ('surge' / continuous spawn) does NOT force attacking or firing!
      // Only explicit 'charge' order makes soldiers charge into melee/firefight automatically.
      const isChargeOrder = !armyDirectActive && !isNanjingDef && effectiveOrder === 'charge';
      const wantsTarget = activeDefense || isChargeOrder || armyVolleyTimer > 0;
      let nearestEnemy: { kind: EnemyTargetKind; idx: number; dist: number; unit: EnemyTargetProxy } | null = null;
      if (wantsTarget) {
        s.retargetTimer -= dt;
        let cachedAlive = false;
        if (s.nearestEnemyCache.valid && s.retargetTimer > 0) {
          const cu = getEnemyUnit(s.nearestEnemyCache.kind, s.nearestEnemyCache.idx);
          if (cu && cu.state === 'alive') {
            cachedAlive = true;
            s.nearestEnemyCache.x = cu.curX;
            s.nearestEnemyCache.y = cu.curY;
            s.nearestEnemyCache.z = cu.curZ;
            s.nearestEnemyCache.dist = Math.hypot(cu.curX - s.curX, cu.curZ - s.curZ);
          }
        }
        if (!cachedAlive || s.retargetTimer <= 0) {
          const fresh = findNearestLivingEnemy(s.curX, s.curZ, true);
          s.retargetTimer = 0.14 + (regIdx % 6) * 0.015;
          if (fresh) {
            s.nearestEnemyCache.valid = true;
            s.nearestEnemyCache.kind = fresh.kind;
            s.nearestEnemyCache.idx = fresh.idx;
            s.nearestEnemyCache.dist = fresh.dist;
            s.nearestEnemyCache.x = fresh.unit.curX;
            s.nearestEnemyCache.y = fresh.unit.curY;
            s.nearestEnemyCache.z = fresh.unit.curZ;
          } else {
            s.nearestEnemyCache.valid = false;
            s.nearestEnemyCache.kind = 'none';
            s.nearestEnemyCache.idx = -1;
          }
        }
        if (s.nearestEnemyCache.valid) {
          _nearestEnemyProxy.curX = s.nearestEnemyCache.x;
          _nearestEnemyProxy.curY = s.nearestEnemyCache.y;
          _nearestEnemyProxy.curZ = s.nearestEnemyCache.z;
          _nearestEnemyProxy.state = 'alive';
          nearestEnemy = {
            kind: s.nearestEnemyCache.kind,
            idx: s.nearestEnemyCache.idx,
            dist: s.nearestEnemyCache.dist,
            unit: _nearestEnemyProxy,
          };
        }
      }

      let goalX = anchorX;
      let goalY = s.baseY;
      let goalZ = anchorZ;
      let goalYaw = 0;
      let moveSpeed = 3.8;
      let restSlotMode: 'none' | 'alert' | 'bunk' | 'porch' = 'none';
      let restBunkHouseSide = -1;
      let restBunkYaw = 0;

      if (isMealMode) {
        // Open-Air Makeshift Tarp Mess Shed beside Supreme HQ + East Courtyard & Boulevard overflow (up to 204 troops!)
        const njX = NANJING_CENTER_X;
        if (regIdx < 6) {
          goalX = njX - 14.4 + regIdx * 0.8;
          goalZ = njGateZ - 10.65;
          goalYaw = Math.PI;
        } else if (regIdx < 12) {
          goalX = njX - 14.4 + (regIdx - 6) * 0.8;
          goalZ = njGateZ - 12.32;
          goalYaw = 0;
        } else if (regIdx < 18) {
          goalX = njX - 14.4 + (regIdx - 12) * 0.8;
          goalZ = njGateZ - 13.14;
          goalYaw = Math.PI;
        } else if (regIdx < 24) {
          goalX = njX - 14.4 + (regIdx - 18) * 0.8;
          goalZ = njGateZ - 14.75;
          goalYaw = 0;
        } else if (regIdx < 32) {
          goalX = njX - 15.4 + (regIdx - 24) * 0.82;
          goalZ = njGateZ - 9.75;
          goalYaw = Math.PI;
        } else if (regIdx < 40) {
          goalX = njX - 15.4 + (regIdx - 32) * 0.82;
          goalZ = njGateZ - 15.6;
          goalYaw = 0;
        } else if (regIdx < 46) {
          goalX = njX - 15.55;
          goalZ = njGateZ - 14.75 + (regIdx - 40) * 0.82;
          goalYaw = Math.PI * 0.5;
        } else if (regIdx < 56) {
          goalX = njX - 15.4 + (regIdx - 46) * 0.88;
          goalZ = njGateZ - 16.65;
          goalYaw = 0.25;
        } else if (regIdx < 116) {
          const eIdx = regIdx - 56; // 60 seats in East Courtyard
          goalX = njX + 1.4 + (eIdx % 12) * 0.92;
          goalZ = njGateZ - 10.4 - Math.floor(eIdx / 12) * 0.95;
          goalYaw = (eIdx % 2) === 0 ? 0.15 : Math.PI - 0.15;
        } else {
          const bIdx = regIdx - 116; // Remaining overflow in open Central Boulevard
          goalX = njX - 5.0 + (bIdx % 12) * 0.9;
          goalZ = njGateZ - 19.2 - Math.floor(bIdx / 12) * 0.94;
          goalYaw = (Math.floor(bIdx / 12) % 2) === 0 ? 0 : Math.PI;
        }
        goalY = 0.02;
        moveSpeed = Math.min(10.5, Math.max(6.2, Math.hypot(goalX - s.curX, goalZ - s.curZ) * 2.2));
      } else if (isRestMode) {
        // Barracks Rest Mode: 48 troops inside 4 Soldier Barracks Houses, surplus bivouac on Central Boulevard,
        // while 8 sentries + Officer + Guard Booth Policeman maintain perimeter vigilance!
        const njX = NANJING_CENTER_X;
        const alertIdx =
          regIdx === 0
            ? 0
            : regIdx === 1
              ? 1
              : regIdx === 2
                ? 2
                : regIdx === 3
                  ? 3
                  : regIdx === 12
                    ? 4
                    : regIdx === 13
                      ? 5
                      : regIdx === 44
                        ? 6
                        : regIdx === 45
                          ? 7
                          : -1;
        if (alertIdx >= 0) {
          restSlotMode = 'alert';
          const wallOk = nanjingProgress >= 0.35;
          if (alertIdx === 0) {
            goalX = njX - 7.2;
            goalZ = njGateZ + 2.25;
            goalY = wallOk ? 5.22 : 0.02;
            goalYaw = 0;
          } else if (alertIdx === 1) {
            goalX = njX + 7.2;
            goalZ = njGateZ + 2.25;
            goalY = wallOk ? 5.22 : 0.02;
            goalYaw = 0;
          } else if (alertIdx === 2) {
            goalX = njX - 10.75;
            goalZ = njGateZ - 3.35;
            goalY = 0.02;
            goalYaw = Math.PI * 0.12;
          } else if (alertIdx === 3) {
            goalX = njX + 10.75;
            goalZ = njGateZ - 3.35;
            goalY = 0.02;
            goalYaw = -Math.PI * 0.12;
          } else if (alertIdx === 4) {
            goalX = njX - 4.1;
            goalZ = njGateZ - 5.2;
            goalY = 0.02;
            goalYaw = 0.15;
          } else if (alertIdx === 5) {
            goalX = njX + 4.1;
            goalZ = njGateZ - 5.2;
            goalY = 0.02;
            goalYaw = -0.15;
          } else if (alertIdx === 6) {
            goalX = njX + 3.2;
            goalZ = njGateZ - 24.8 + Math.sin(elapsedSec * 0.55) * 1.4;
            goalY = 0.02;
            goalYaw = -Math.PI * 0.45;
          } else {
            goalX = njX - 1.9 + Math.sin(elapsedSec * 0.48) * 1.6;
            goalZ = njGateZ - 32.8;
            goalY = 0.02;
            goalYaw = Math.PI;
          }
          if (armyFireAllowed && nearestEnemy && activeDefense) {
            goalYaw = Math.atan2(nearestEnemy.unit.curX - goalX, nearestEnemy.unit.curZ - goalZ);
          }
          moveSpeed = Math.min(9.5, Math.max(5.4, Math.hypot(goalX - s.curX, goalZ - s.curZ) * 1.9));
        } else {
          const sleepIdx =
            regIdx -
            (regIdx > 45
              ? 8
              : regIdx > 44
                ? 7
                : regIdx > 13
                  ? 6
                  : regIdx > 12
                    ? 5
                    : 4);
          if (sleepIdx < 48) {
            // Map first 48 non-alert troops deterministically to 4 Barracks Houses x 12 slots
            const houseIdx = sleepIdx % 4;
            const slotInHouse = Math.floor(sleepIdx / 4); // 0..11
            const hSpecX = houseIdx % 2 === 0 ? -10.6 : 10.6;
            const hSpecZ = houseIdx < 2 ? -21.6 : -29.2;
            const hSide = houseIdx % 2 === 0 ? -1 : 1;
            restBunkHouseSide = hSide;

            let targetWorldX: number;
            let targetWorldZ: number;
            let targetWorldY: number;
            let targetYaw: number;

            if (slotInHouse < 8) {
              restSlotMode = 'bunk';
              const bx = slotInHouse % 2 === 0 ? -1.7 : 1.7;
              const bz = Math.floor(slotInHouse / 2) % 2 === 0 ? -0.12 : -1.35;
              const isUpper = slotInHouse >= 4;
              const by = isUpper ? 1.46 : 0.64;
              const pillowSide = isUpper ? 1 : -1;
              const bedCenterX = njX + hSpecX + (hSide < 0 ? bz : -bz);
              const bedCenterZ = njGateZ + hSpecZ + (hSide < 0 ? -bx : bx);
              const pillowDirZ = hSide < 0 ? -pillowSide : pillowSide;
              restBunkYaw = pillowDirZ < 0 ? 0 : Math.PI;
              targetWorldX = bedCenterX;
              targetWorldZ = bedCenterZ - pillowDirZ * 0.8;
              targetWorldY = 0.1 + by + 0.14 + 0.08;
              targetYaw = restBunkYaw;
            } else {
              restSlotMode = 'porch';
              const pSlot = slotInHouse - 8; // 0..3
              const lx = pSlot === 0 ? -2.18 : pSlot === 1 ? -1.32 : pSlot === 2 ? -0.45 : 0.45;
              const lz = pSlot < 2 ? 2.08 : 2.92;
              targetWorldX = njX + hSpecX + (hSide < 0 ? lz : -lz);
              targetWorldZ = njGateZ + hSpecZ + (hSide < 0 ? -lx : lx);
              targetWorldY = pSlot < 2 ? 0.22 : 0.14;
              targetYaw = hSide < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
            }

            const apronWorldX = njX + hSide * 6.25;
            const houseWorldZ = njGateZ + hSpecZ;
            const readyToEnter =
              (Math.abs(s.curZ - houseWorldZ) <= 3.1 &&
                (hSide < 0 ? s.curX <= njX - 5.2 && s.curX >= njX - 13.6 : s.curX >= njX + 5.2 && s.curX <= njX + 13.6)) ||
              Math.hypot(targetWorldX - s.curX, targetWorldZ - s.curZ) < 1.25;
            if (!readyToEnter) {
              goalX = apronWorldX;
              goalZ = targetWorldZ;
              goalY = 0.02;
              goalYaw = hSide < 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
            } else {
              goalX = targetWorldX;
              goalZ = targetWorldZ;
              goalY = targetWorldY;
              goalYaw = targetYaw;
            }
          } else {
            // Remaining resters bivouac cleanly along Central Barracks Boulevard & Courtyard
            restSlotMode = 'porch';
            const overIdx = sleepIdx - 48;
            goalX = njX - 4.8 + (overIdx % 12) * 0.88;
            goalZ = njGateZ - 19.2 - Math.floor(overIdx / 12) * 0.92;
            goalY = 0.02;
            goalYaw = (overIdx % 2) === 0 ? 0.15 : -0.15;
          }
          moveSpeed = Math.min(10.0, Math.max(5.8, Math.hypot(goalX - s.curX, goalZ - s.curZ) * 2.1));
        }
      } else if (armyDirectActive) {
        // Direct player control of ALL living soldiers (up to 204) in synchronized formation!
        const fwdX = Math.sin(squadCtrlYaw);
        const fwdZ = Math.cos(squadCtrlYaw);
        const rightX = Math.cos(squadCtrlYaw);
        const rightZ = -Math.sin(squadCtrlYaw);

        let localRight = 0;
        let localBack = 0;
        if (armyFormation === 'line') {
          const lCol = regIdx % 20;
          const lRow = Math.floor(regIdx / 20);
          localRight = (lCol - 9.5) * 0.88;
          localBack = lRow * 1.0;
        } else if (armyFormation === 'wedge') {
          const wRank = Math.floor((Math.sqrt(1 + 8 * regIdx) - 1) / 2);
          const wStart = (wRank * (wRank + 1)) / 2;
          const wPos = regIdx - wStart;
          localRight = (wPos - wRank * 0.5) * 0.98;
          localBack = wRank * 0.9;
        } else {
          // Crisp 16-wide infantry phalanx square
          localRight = (file - 7.5) * 0.9;
          localBack = rank * 0.95;
        }

        goalX = THREE.MathUtils.clamp(squadCtrlX + rightX * localRight - fwdX * localBack, -35, 35);
        goalZ = THREE.MathUtils.clamp(squadCtrlZ + rightZ * localRight - fwdZ * localBack, -84, 44);
        goalY = s.baseY;
        goalYaw =
          armyFireAllowed && nearestEnemy && (activeDefense || armyVolleyTimer > 0)
            ? Math.atan2(nearestEnemy.unit.curX - goalX, nearestEnemy.unit.curZ - goalZ)
            : squadCtrlYaw;
        moveSpeed = 6.6;
      } else if (isNanjingDef) {
        // Balanced Nanjing City Defense for 204 troops
        const njX = NANJING_CENTER_X;
        const wallReady = nanjingProgress >= 0.35;
        if (regIdx < 6 && wallReady) {
          const eastWallLocalX = [5.6, 6.8, 8.0, 9.15, 11.45, 12.6];
          goalX = njX + eastWallLocalX[regIdx];
          goalZ = njGateZ + 2.25;
          goalY = 5.22;
        } else if (regIdx < 12) {
          const col = regIdx % 6;
          const row = !wallReady && regIdx < 6 ? 1 : 0;
          goalX = njX + 0.75 + col * 1.12;
          goalZ = njGateZ - 2.85 - row * 1.05;
          goalY = s.baseY;
        } else if (regIdx < 18 && wallReady) {
          const westWallLocalX = [-5.6, -6.8, -8.0, -9.15, -11.45, -12.6];
          goalX = njX + westWallLocalX[regIdx - 12];
          goalZ = njGateZ + 2.25;
          goalY = 5.22;
        } else if (regIdx < 32) {
          const rokGroundIdx = wallReady ? regIdx - 18 : regIdx - 12;
          const row = Math.floor(rokGroundIdx / 5);
          const col = rokGroundIdx % 5;
          goalX = njX - 6.2 + col * 1.1;
          goalZ = njGateZ - 2.45 - row * 1.0;
          goalY = s.baseY;
        } else if (regIdx < 56) {
          const w = regIdx - 32;
          const row = Math.floor(w / 6);
          const col = w % 6;
          goalX = njX + 0.75 + col * 1.05;
          goalZ = njGateZ - 4.25 - row * 0.95;
          goalY = s.baseY;
        } else if (regIdx < 136) {
          // Central Boulevard Phalanx (80 troops in 10x8 open avenue between barracks)
          const b = regIdx - 56;
          const bCol = b % 10;
          const bRow = Math.floor(b / 10);
          goalX = njX - 4.3 + bCol * 0.94;
          goalZ = njGateZ - 19.0 - bRow * 0.95;
          goalY = s.baseY;
        } else {
          // East Courtyard & North Plaza reserves (up to 68 troops)
          const r = regIdx - 136;
          const rCol = r % 12;
          const rRow = Math.floor(r / 12);
          goalX = njX - 5.4 + rCol * 0.98;
          goalZ = njGateZ - 27.2 - rRow * 0.95;
          goalY = s.baseY;
        }
        goalYaw =
          armyFireAllowed && nearestEnemy
            ? Math.atan2(nearestEnemy.unit.curX - goalX, nearestEnemy.unit.curZ - goalZ)
            : 0;
        moveSpeed = Math.min(10.5, Math.max(6.2, Math.hypot(goalX - s.curX, goalZ - s.curZ) * 2.2));
      } else if (effectiveOrder === 'patrol') {
        const patrolCenterX = rallyPoint ? rallyPoint.x : 3.2;
        const patrolCenterZ = rallyPoint ? rallyPoint.z : 22.15;
        const col = Math.floor(regIdx / 6);
        const row = regIdx % 6;
        const spacingBack = (col + 1) * 0.85;
        goalX = patrolCenterX + patrolOffsetX - patrolDir * spacingBack;
        goalZ = patrolCenterZ - 1.45 + row * 0.68;
        goalYaw = patrolDir > 0 ? Math.PI / 2 : -Math.PI / 2;
        moveSpeed = 4.2;
      } else if (effectiveOrder === 'drill') {
        goalX = anchorX + (file - 7.5) * 0.88;
        goalZ = anchorZ - 0.25 - rank * 0.88;
        goalYaw = 0;
        moveSpeed = 4.2;
      } else if (effectiveOrder === 'hold' || effectiveOrder === 'surge') {
        if (!rallyPoint && regIdx < REGULAR_GARRISON_COUNT) {
          goalX = s.combatX;
          goalZ = s.combatZ;
        } else {
          const wideFile = regIdx % 24;
          const wideRank = Math.floor(regIdx / 24);
          goalX = (rallyPoint ? anchorX : 0.0) + (wideFile - 11.5) * 0.96;
          goalZ = (rallyPoint ? anchorZ : 21.6) - wideRank * 0.85;
        }
        goalYaw =
          armyFireAllowed && nearestEnemy && activeDefense
            ? Math.atan2(nearestEnemy.unit.curX - goalX, nearestEnemy.unit.curZ - goalZ)
            : 0;
        moveSpeed = 4.8;
      } else {
        const wideLaneX = rallyPoint
          ? rallyPoint.x + (file - 7.5) * 0.98
          : -16.5 + ((regIdx % 32) / 31) * 33.0;
        if (nearestEnemy) {
          const targX = nearestEnemy.unit.curX;
          const targZ = nearestEnemy.unit.curZ;
          const surge = Math.sin(elapsedSec * 2.4 + regIdx * 0.45) * 0.65;
          goalX = THREE.MathUtils.lerp(wideLaneX, targX, 0.52) + surge * 0.25;
          goalZ =
            Math.min(targZ - 1.6, Math.max(anchorZ + 4.8, targZ - 2.8)) -
            (rank % 2) * 1.15 +
            surge;
          goalYaw = Math.atan2(targX - goalX, targZ - goalZ);
        } else {
          const surge = Math.sin(elapsedSec * 2.2 + regIdx * 0.4) * 0.55;
          goalX = wideLaneX;
          goalZ = (rallyPoint ? anchorZ + 2.4 : 31.6) + (rank % 2) * 1.1 + surge;
          goalYaw = 0;
        }
        moveSpeed = 5.9;
      }

      // Unified Nanjing Gate, Moat Bridge, Siheyuan-Flank, Sandtable, Staircase-Bypass & Stone-Ramp navigation
      computeNanjingRampStep(
        s.curX,
        s.curY,
        s.curZ,
        goalX,
        goalY,
        goalZ,
        njGateZ,
        nanjingProgress,
        _rampOut,
        !nanjingForward,
        !njGateSealed,
      );
      const dx = _rampOut.x - s.curX;
      const dz = _rampOut.z - s.curZ;
      const dist = Math.hypot(dx, dz);
      const directDist = Math.hypot(goalX - s.curX, goalZ - s.curZ);
      const rampDeltaY = Math.abs(_rampOut.y - s.curY);
      const isMoving = s.wasMoving
        ? dist > 0.06 && (directDist > 0.09 || rampDeltaY > 0.25)
        : dist > 0.16 && (directDist > 0.24 || rampDeltaY > 0.25);
      s.wasMoving = isMoving;
      let isEatingNow = false;
      let isSleepingInBunk = false;
      let isSittingRest = false;
      let eatDropY = 0;

      if (isMoving) {
        const stepDist = Math.min(dist, moveSpeed * dt);
        s.curX += (dx / dist) * stepDist;
        s.curZ += (dz / dist) * stepDist;
        const moveYaw = Math.atan2(dx, dz);
        s.curYaw = lerpAngle(s.curYaw, moveYaw, exp10dt);

        const cadence = isChargeOrder || isNanjingDef || isMealMode || isRestMode || armyDirectActive ? 8.8 : 5.2;
        s.walkPhase += dt * cadence;
        s.moveBlend = THREE.MathUtils.lerp(s.moveBlend, 1, exp12dt);
        const step = Math.sin(s.walkPhase) * 0.46 * s.moveBlend;
        s.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(s.rig.leftLeg.rotation.x, step, exp12dt);
        s.rig.leftLeg.rotation.y = THREE.MathUtils.lerp(s.rig.leftLeg.rotation.y, 0, exp12dt);
        s.rig.leftLeg.rotation.z = THREE.MathUtils.lerp(s.rig.leftLeg.rotation.z, 0, exp12dt);
        s.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(s.rig.rightLeg.rotation.x, -step, exp12dt);
        s.rig.rightLeg.rotation.y = THREE.MathUtils.lerp(s.rig.rightLeg.rotation.y, 0, exp12dt);
        s.rig.rightLeg.rotation.z = THREE.MathUtils.lerp(s.rig.rightLeg.rotation.z, 0, exp12dt);
        s.rig.torso.rotation.x = THREE.MathUtils.lerp(s.rig.torso.rotation.x, isChargeOrder ? 0.16 : 0.04, exp12dt);
        s.rig.torso.rotation.y = THREE.MathUtils.lerp(s.rig.torso.rotation.y, 0, exp12dt);
        s.rig.torso.rotation.z = THREE.MathUtils.lerp(s.rig.torso.rotation.z, 0, exp12dt);
        s.rig.head.rotation.x = THREE.MathUtils.lerp(s.rig.head.rotation.x, 0, exp12dt);
        s.rig.head.rotation.y = THREE.MathUtils.lerp(s.rig.head.rotation.y, 0, exp12dt);
        s.rig.head.rotation.z = THREE.MathUtils.lerp(s.rig.head.rotation.z, 0, exp12dt);
        if (s.helmMesh) s.helmMesh.rotation.set(0, 0, 0);
        if (s.eatBowl) s.eatBowl.rotation.set(0, 0, 0);
        if (s.eatChopsticks) s.eatChopsticks.rotation.set(Math.PI * 0.44, 0, 0);

        if (isMealMode || (isRestMode && restSlotMode !== 'alert')) {
          s.rig.rightArm.rotation.x = THREE.MathUtils.lerp(s.rig.rightArm.rotation.x, -step * 0.45, exp12dt);
          s.rig.rightArm.rotation.y = 0;
          s.rig.rightArm.rotation.z = 0;
          s.rig.rightForearm.rotation.x = THREE.MathUtils.lerp(s.rig.rightForearm.rotation.x, -0.2, exp12dt);
          s.rig.leftArm.rotation.x = THREE.MathUtils.lerp(s.rig.leftArm.rotation.x, s.flagMesh ? -0.85 : step * 0.45, exp12dt);
          s.rig.leftArm.rotation.y = 0;
          s.rig.leftArm.rotation.z = 0;
          s.rig.leftForearm.rotation.x = THREE.MathUtils.lerp(s.rig.leftForearm.rotation.x, -0.2, exp12dt);
        } else if (isChargeOrder || isNanjingDef || (armyDirectActive && armyFireAllowed)) {
          s.rig.rightArm.rotation.x = THREE.MathUtils.lerp(s.rig.rightArm.rotation.x, -0.95, exp12dt);
          s.rig.rightArm.rotation.y = 0;
          s.rig.rightArm.rotation.z = 0;
          s.rig.rightForearm.rotation.x = THREE.MathUtils.lerp(s.rig.rightForearm.rotation.x, -0.45, exp12dt);
          s.rig.leftArm.rotation.x = THREE.MathUtils.lerp(s.rig.leftArm.rotation.x, s.flagMesh ? -0.88 : -1.05, exp12dt);
          s.rig.leftArm.rotation.y = 0;
          s.rig.leftArm.rotation.z = 0;
          s.rig.leftForearm.rotation.x = THREE.MathUtils.lerp(s.rig.leftForearm.rotation.x, -0.3, exp12dt);
          s.rifle.rotation.set(Math.PI * 0.44, 0.12, 0);
        } else {
          s.rig.rightArm.rotation.x = THREE.MathUtils.lerp(s.rig.rightArm.rotation.x, -0.52, exp12dt);
          s.rig.rightArm.rotation.y = 0;
          s.rig.rightArm.rotation.z = 0;
          s.rig.rightForearm.rotation.x = THREE.MathUtils.lerp(s.rig.rightForearm.rotation.x, -0.82, exp12dt);
          s.rig.leftArm.rotation.x = THREE.MathUtils.lerp(s.rig.leftArm.rotation.x, s.flagMesh ? -0.85 : step * 0.4, exp12dt);
          s.rig.leftArm.rotation.y = 0;
          s.rig.leftArm.rotation.z = 0;
          s.rig.leftForearm.rotation.x = THREE.MathUtils.lerp(s.rig.leftForearm.rotation.x, -0.2, exp12dt);
          s.rifle.rotation.set(0.12, 0, 0);
        }
      } else {
        // Smooth damped settle instead of hard teleport snap
        s.curX = THREE.MathUtils.lerp(s.curX, goalX, exp10dt);
        s.curZ = THREE.MathUtils.lerp(s.curZ, goalZ, exp10dt);
        s.curYaw = lerpAngle(s.curYaw, goalYaw, exp10dt);
        s.moveBlend = THREE.MathUtils.lerp(s.moveBlend, 0, exp12dt);

        if (isRestMode && restSlotMode === 'bunk' && Math.abs(_rampOut.y - s.curY) < 0.35) {
          isSleepingInBunk = true;
          const breath = Math.sin(elapsedSec * 1.45 + regIdx * 0.9);
          s.rig.leftLeg.rotation.set(0.03, 0.04, 0.04);
          s.rig.rightLeg.rotation.set(-0.02, -0.04, -0.04);
          s.rig.torso.rotation.set(breath * 0.025, 0, 0);
          s.rig.head.rotation.set(-0.08, Math.sin(elapsedSec * 0.38 + regIdx) * 0.12, 0);
          if (s.helmMesh) s.helmMesh.rotation.set(0, 0, 0);
          // Relaxed arms resting across chest/stomach while sleeping on bunk quilt
          s.rig.leftArm.rotation.set(s.flagMesh ? -0.88 : -0.36, 0.24, -0.22);
          s.rig.leftForearm.rotation.set(-1.12 + breath * 0.04, 0, 0);
          s.rig.rightArm.rotation.set(-0.34, -0.24, 0.22);
          s.rig.rightForearm.rotation.set(-1.05 - breath * 0.04, 0, 0);
        } else if (isRestMode && restSlotMode === 'porch' && Math.abs(_rampOut.y - s.curY) < 0.35) {
          isSittingRest = true;
          const sway = Math.sin(elapsedSec * 0.85 + regIdx * 1.3);
          s.rig.leftLeg.rotation.set(-1.28, 0.08, 0.06);
          s.rig.rightLeg.rotation.set(-1.24, -0.08, -0.06);
          s.rig.torso.rotation.set(0.08 + sway * 0.03, sway * 0.1, 0);
          s.rig.head.rotation.set(0.06, Math.sin(elapsedSec * 0.65 + regIdx) * 0.28, 0);
          if (s.helmMesh) s.helmMesh.rotation.set(0, 0, 0);
          s.rig.leftArm.rotation.set(s.flagMesh ? -0.88 : -0.45, 0.12, 0.1);
          s.rig.leftForearm.rotation.set(-0.62, 0, 0);
          s.rig.rightArm.rotation.set(-0.45, -0.12, -0.1);
          s.rig.rightForearm.rotation.set(-0.58, 0, 0);
        } else if (isMealMode && Math.abs(_rampOut.y - s.curY) < 0.35) {
          isEatingNow = true;
          const h1 = s.eatH1;
          const h2 = s.eatH2;
          const h3 = s.eatH3;
          const styleIdx = s.eatStyleIdx;
          const t = elapsedSec * s.eatSpd + s.eatPh;
          const yawBias = s.eatYawBias;
          const leanBias = s.eatLeanBias;
          const helmTiltY = s.eatHelmTiltY;
          const helmTiltZ = s.eatHelmTiltZ;
          const helmPitch = s.eatHelmPitch;

          if (styleIdx === 0) {
            // Style 0: Rapid bowl-to-mouth wolfing (蹲坐大口扒飯)
            eatDropY = 0.33 + h2 * 0.03;
            const rush = Math.sin(t * 1.15);
            const burst = rush > -0.35 ? Math.max(0, Math.sin(t * 8.4)) : 0.12;
            const chew = rush <= -0.35 ? Math.abs(Math.sin(t * 11.2)) * 0.08 : 0;
            s.rig.leftLeg.rotation.set(-1.3, 0.14, 0.16);
            s.rig.rightLeg.rotation.set(-1.22, -0.14, -0.16);
            s.rig.torso.rotation.set(0.46 + burst * 0.07 + leanBias, yawBias, 0);
            s.rig.head.rotation.set(0.28 + burst * 0.12 + chew, yawBias * 0.8, 0);
            s.rig.leftArm.rotation.set(s.flagMesh ? -0.88 : -1.28, 0.22, -0.16);
            s.rig.leftForearm.rotation.set(-0.92, 0, 0);
            s.rig.rightArm.rotation.set(-1.12 - burst * 0.34, 0.18, -0.06);
            s.rig.rightForearm.rotation.set(-0.88 - burst * 0.46, 0, 0);
            if (s.eatBowl) s.eatBowl.rotation.set(-0.22, 0, 0);
            if (s.eatChopsticks) s.eatChopsticks.rotation.set(Math.PI * 0.46 + burst * 0.22, 0, 0);
          } else if (styleIdx === 1) {
            // Style 1: Two-handed hot soup sipping (雙手捧碗喝湯仰頭)
            eatDropY = 0.2 + h1 * 0.03;
            const sipWave = Math.max(0, Math.sin(t * 1.6));
            const sip = sipWave * sipWave * (3 - 2 * sipWave);
            s.rig.leftLeg.rotation.set(-0.94, 0.08, 0.08);
            s.rig.rightLeg.rotation.set(-0.88, -0.08, -0.08);
            s.rig.torso.rotation.set(0.28 - sip * 0.16 + leanBias, yawBias, 0);
            s.rig.head.rotation.set(0.18 - sip * 0.34, yawBias * 0.6, 0);
            s.rig.leftArm.rotation.set(s.flagMesh ? -0.88 : -1.04 - sip * 0.32, 0.24, -0.14);
            s.rig.leftForearm.rotation.set(-0.82 - sip * 0.18, 0, 0);
            s.rig.rightArm.rotation.set(-0.96 - sip * 0.28, 0.22, 0.12);
            s.rig.rightForearm.rotation.set(-0.78 - sip * 0.2, 0, 0);
            if (s.eatBowl) s.eatBowl.rotation.set(-sip * 0.48, 0, 0);
            if (s.eatChopsticks) s.eatChopsticks.rotation.set(Math.PI * 0.5, 0, 0);
          } else if (styleIdx === 2) {
            // Style 2: Slow deliberate chopstick pick & chew (細嚼慢嚥夾菜)
            eatDropY = 0.19 + h3 * 0.03;
            const cyc = ((t * 0.28) % 1 + 1) % 1;
            const pick = cyc < 0.35 ? Math.sin((cyc / 0.35) * Math.PI) : 0;
            const lift = cyc >= 0.35 && cyc < 0.62 ? Math.sin(((cyc - 0.35) / 0.27) * Math.PI) : 0;
            const chew = cyc >= 0.62 ? Math.abs(Math.sin(t * 9.5)) * 0.07 : 0;
            s.rig.leftLeg.rotation.set(-0.9, 0.04, 0.05);
            s.rig.rightLeg.rotation.set(-0.82, -0.06, -0.06);
            s.rig.torso.rotation.set(0.3 + pick * 0.08 + leanBias, yawBias, 0);
            s.rig.head.rotation.set(0.18 + lift * 0.1 + chew, yawBias + pick * 0.12, 0.06 * lift);
            s.rig.leftArm.rotation.set(s.flagMesh ? -0.88 : -0.92, 0.14, 0);
            s.rig.leftForearm.rotation.set(-0.74, 0, 0);
            s.rig.rightArm.rotation.set(-0.92 - lift * 0.34 - pick * 0.08, 0.28 * pick, -0.08);
            s.rig.rightForearm.rotation.set(-0.72 - lift * 0.42 + pick * 0.12, 0, 0);
            if (s.eatBowl) s.eatBowl.rotation.set(0, 0, 0);
            if (s.eatChopsticks) s.eatChopsticks.rotation.set(Math.PI * 0.44 - pick * 0.18, 0, pick * 0.15);
          } else if (styleIdx === 3) {
            // Style 3: Blowing steam off hot food before biting (呼呼吹涼熱飯菜)
            eatDropY = 0.29 + h1 * 0.03;
            const cyc = ((t * 0.31) % 1 + 1) % 1;
            const holdHot = cyc < 0.55 ? 1 : 0;
            const blowPulse = holdHot ? Math.sin(t * 10.5) * 0.05 : 0;
            const bite = cyc >= 0.55 ? Math.sin(((cyc - 0.55) / 0.45) * Math.PI) : 0;
            s.rig.leftLeg.rotation.set(-1.22, 0.1, 0.12);
            s.rig.rightLeg.rotation.set(-1.14, -0.1, -0.12);
            s.rig.torso.rotation.set(0.38 + blowPulse + bite * 0.07 + leanBias, yawBias, 0);
            s.rig.head.rotation.set(0.24 + blowPulse * 1.4 + bite * 0.12, yawBias * 0.7, 0);
            s.rig.leftArm.rotation.set(s.flagMesh ? -0.88 : -1.06, 0.16, -0.06);
            s.rig.leftForearm.rotation.set(-0.82, 0, 0);
            s.rig.rightArm.rotation.set(-1.18 - bite * 0.22, 0.14, -0.05);
            s.rig.rightForearm.rotation.set(-0.95 - bite * 0.24, 0, 0);
            if (s.eatBowl) s.eatBowl.rotation.set(-0.1, 0, 0);
            if (s.eatChopsticks) s.eatChopsticks.rotation.set(Math.PI * 0.42, 0, 0);
          } else if (styleIdx === 4) {
            // Style 4: Conversing & gesturing sideways with neighboring squadmates (邊吃邊轉頭聊天)
            eatDropY = 0.2 + h2 * 0.03;
            const chat = Math.sin(t * 1.35);
            const bite = Math.max(0, Math.sin(t * 4.4));
            s.rig.leftLeg.rotation.set(-0.94, 0.06, 0.08);
            s.rig.rightLeg.rotation.set(-0.86, -0.06, -0.08);
            s.rig.torso.rotation.set(0.28 + bite * 0.04 + leanBias, chat * 0.28 + yawBias, chat * 0.05);
            s.rig.head.rotation.set(0.1 + bite * 0.08, chat * 0.46 + yawBias * 0.5, chat * 0.07);
            s.rig.leftArm.rotation.set(s.flagMesh ? -0.88 : -0.78, -0.06, 0.08);
            s.rig.leftForearm.rotation.set(-0.62, 0, 0);
            s.rig.rightArm.rotation.set(-0.88 - bite * 0.34, chat * 0.24, -0.18 - Math.abs(chat) * 0.14);
            s.rig.rightForearm.rotation.set(-0.72 - bite * 0.36, 0, 0);
            if (s.eatBowl) s.eatBowl.rotation.set(0, 0, 0);
            if (s.eatChopsticks) s.eatChopsticks.rotation.set(Math.PI * 0.38, chat * 0.16, 0);
          } else if (styleIdx === 5) {
            // Style 5: Exhausted crouched soldier wiping sweat off brow between slow bites (疲憊伏膝擦汗)
            eatDropY = 0.35 + h3 * 0.02;
            const cyc = ((t * 0.24) % 1 + 1) % 1;
            const wipe = cyc > 0.62 ? Math.sin(((cyc - 0.62) / 0.38) * Math.PI) : 0;
            const bite = cyc <= 0.62 ? Math.max(0, Math.sin(t * 4.8)) : 0;
            s.rig.leftLeg.rotation.set(-1.34, 0.12, 0.14);
            s.rig.rightLeg.rotation.set(-1.26, -0.12, -0.14);
            s.rig.torso.rotation.set(0.54 - wipe * 0.14 + leanBias, yawBias, wipe * 0.06);
            s.rig.head.rotation.set(0.3 - wipe * 0.18 + bite * 0.08, yawBias * 0.5, wipe * 0.14);
            s.rig.leftArm.rotation.set(s.flagMesh ? -0.88 : -0.86 + wipe * 0.16, 0.1, 0.06);
            s.rig.leftForearm.rotation.set(-0.72 + wipe * 0.14, 0, 0);
            s.rig.rightArm.rotation.set(-1.02 - bite * 0.26 - wipe * 0.48, 0.1, -0.06 - wipe * 0.16);
            s.rig.rightForearm.rotation.set(-0.82 - bite * 0.36 - wipe * 0.34, 0, 0);
            if (s.eatBowl) s.eatBowl.rotation.set(0, 0, 0);
            if (s.eatChopsticks) s.eatChopsticks.rotation.set(Math.PI * 0.44, 0, 0);
          } else if (styleIdx === 6) {
            // Style 6: Relaxed wide cross-legged sway with rhythmic chewing (盤腿側身搖晃吃飯)
            eatDropY = 0.28 + h1 * 0.03;
            const sway = Math.sin(t * 1.9);
            const bite = Math.max(0, Math.sin(t * 5.6));
            s.rig.leftLeg.rotation.set(-1.14, 0.26, 0.24);
            s.rig.rightLeg.rotation.set(-0.92, -0.22, -0.22);
            s.rig.torso.rotation.set(0.32 + leanBias, yawBias + sway * 0.12, sway * 0.11);
            s.rig.head.rotation.set(0.16 + bite * 0.1, yawBias * 0.7 - sway * 0.08, -sway * 0.06);
            s.rig.leftArm.rotation.set(s.flagMesh ? -0.88 : -0.96, 0.18, -0.08 + sway * 0.06);
            s.rig.leftForearm.rotation.set(-0.76, 0, 0);
            s.rig.rightArm.rotation.set(-1.0 - bite * 0.3, 0.14, -0.1);
            s.rig.rightForearm.rotation.set(-0.8 - bite * 0.4, 0, 0);
            if (s.eatBowl) s.eatBowl.rotation.set(0, 0, sway * 0.08);
            if (s.eatChopsticks) s.eatChopsticks.rotation.set(Math.PI * 0.45, 0, sway * 0.12);
          } else {
            // Style 7: Cheerful toast/raise chopsticks to comrades & hearty bite (舉箸致意豪邁扒飯)
            eatDropY = 0.21 + h2 * 0.03;
            const cyc = ((t * 0.29) % 1 + 1) % 1;
            const cheer = cyc > 0.65 ? Math.sin(((cyc - 0.65) / 0.35) * Math.PI) : 0;
            const bite = cyc <= 0.65 ? Math.max(0, Math.sin(t * 6.8)) : 0;
            s.rig.leftLeg.rotation.set(-0.96, 0.08, 0.1);
            s.rig.rightLeg.rotation.set(-0.86, -0.1, -0.1);
            s.rig.torso.rotation.set(0.34 - cheer * 0.16 + leanBias, yawBias + cheer * 0.14, 0);
            s.rig.head.rotation.set(0.2 - cheer * 0.32 + bite * 0.09, yawBias + cheer * 0.18, 0);
            s.rig.leftArm.rotation.set(s.flagMesh ? -0.88 : -1.0 - cheer * 0.14, 0.14, -0.06);
            s.rig.leftForearm.rotation.set(-0.78, 0, 0);
            s.rig.rightArm.rotation.set(-1.04 - bite * 0.28 - cheer * 0.46, 0.12 - cheer * 0.26, -0.06 - cheer * 0.22);
            s.rig.rightForearm.rotation.set(-0.84 - bite * 0.4 + cheer * 0.32, 0, 0);
            if (s.eatBowl) s.eatBowl.rotation.set(-cheer * 0.14, 0, 0);
            if (s.eatChopsticks) s.eatChopsticks.rotation.set(Math.PI * 0.44 - cheer * 0.24, 0, 0);
          }

          if (s.helmMesh) {
            s.helmMesh.rotation.set(helmPitch, helmTiltY, helmTiltZ);
          }
        } else if (!armyDirectActive && effectiveOrder === 'patrol') {
          s.walkPhase += dt * 4.8;
          const step = Math.sin(s.walkPhase) * 0.44;
          s.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(s.rig.leftLeg.rotation.x, step, exp12dt);
          s.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(s.rig.rightLeg.rotation.x, -step, exp12dt);
          s.rig.torso.rotation.x = THREE.MathUtils.lerp(s.rig.torso.rotation.x, 0.02, exp12dt);
          s.rig.head.rotation.set(0, 0, 0);
          if (s.helmMesh) s.helmMesh.rotation.set(0, 0, 0);
          if (s.eatBowl) s.eatBowl.rotation.set(0, 0, 0);
          if (s.eatChopsticks) s.eatChopsticks.rotation.set(Math.PI * 0.44, 0, 0);
          s.rig.rightArm.rotation.x = THREE.MathUtils.lerp(s.rig.rightArm.rotation.x, -0.52, exp12dt);
          s.rig.rightForearm.rotation.x = THREE.MathUtils.lerp(s.rig.rightForearm.rotation.x, -0.82, exp12dt);
          s.rig.leftArm.rotation.x = THREE.MathUtils.lerp(s.rig.leftArm.rotation.x, s.flagMesh ? -0.85 : step * 0.4, exp12dt);
          s.rig.leftForearm.rotation.x = THREE.MathUtils.lerp(s.rig.leftForearm.rotation.x, -0.2, exp12dt);
          s.rifle.rotation.set(0.12, 0, 0);
        } else if (!armyDirectActive && effectiveOrder === 'drill') {
          const saluteWave = Math.sin(elapsedSec * 1.4);
          const present = THREE.MathUtils.smoothstep(saluteWave, -0.2, 0.35);
          s.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(s.rig.leftLeg.rotation.x, 0, exp12dt);
          s.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(s.rig.rightLeg.rotation.x, 0, exp12dt);
          s.rig.torso.rotation.x = THREE.MathUtils.lerp(s.rig.torso.rotation.x, 0, exp12dt);
          s.rig.head.rotation.set(0, 0, 0);
          if (s.helmMesh) s.helmMesh.rotation.set(0, 0, 0);
          if (s.eatBowl) s.eatBowl.rotation.set(0, 0, 0);
          if (s.eatChopsticks) s.eatChopsticks.rotation.set(Math.PI * 0.44, 0, 0);
          s.rig.rightArm.rotation.x = THREE.MathUtils.lerp(s.rig.rightArm.rotation.x, THREE.MathUtils.lerp(-0.52, -1.05, present), exp12dt);
          s.rig.rightForearm.rotation.x = THREE.MathUtils.lerp(s.rig.rightForearm.rotation.x, THREE.MathUtils.lerp(-0.82, -0.45, present), exp12dt);
          s.rig.leftArm.rotation.x = THREE.MathUtils.lerp(s.rig.leftArm.rotation.x, s.flagMesh ? -0.85 : THREE.MathUtils.lerp(-0.08, -1.0, present), exp12dt);
          s.rig.leftForearm.rotation.x = THREE.MathUtils.lerp(s.rig.leftForearm.rotation.x, THREE.MathUtils.lerp(-0.15, -0.35, present), exp12dt);
          s.rifle.rotation.set(THREE.MathUtils.lerp(0.12, 0.05, present), 0, 0);
        } else if (!armyFireAllowed && armyVolleyTimer <= 0) {
          // Disciplined standby / at-ease posture when Ceasefire (停火) is active
          s.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(s.rig.leftLeg.rotation.x, 0, exp12dt);
          s.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(s.rig.rightLeg.rotation.x, 0, exp12dt);
          s.rig.torso.rotation.x = THREE.MathUtils.lerp(s.rig.torso.rotation.x, 0.02, exp12dt);
          s.rig.head.rotation.set(0, 0, 0);
          if (s.helmMesh) s.helmMesh.rotation.set(0, 0, 0);
          if (s.eatBowl) s.eatBowl.rotation.set(0, 0, 0);
          if (s.eatChopsticks) s.eatChopsticks.rotation.set(Math.PI * 0.44, 0, 0);
          s.rig.rightArm.rotation.x = THREE.MathUtils.lerp(s.rig.rightArm.rotation.x, -0.52, exp12dt);
          s.rig.rightForearm.rotation.x = THREE.MathUtils.lerp(s.rig.rightForearm.rotation.x, -0.82, exp12dt);
          s.rig.leftArm.rotation.x = THREE.MathUtils.lerp(s.rig.leftArm.rotation.x, s.flagMesh ? -0.85 : -0.08, exp12dt);
          s.rig.leftForearm.rotation.x = THREE.MathUtils.lerp(s.rig.leftForearm.rotation.x, -0.15, exp12dt);
          s.rifle.rotation.set(0.12, 0, 0);
        } else {
          s.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(s.rig.leftLeg.rotation.x, -0.25, exp12dt);
          s.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(s.rig.rightLeg.rotation.x, 0.28, exp12dt);
          s.rig.torso.rotation.x = THREE.MathUtils.lerp(s.rig.torso.rotation.x, isChargeOrder ? 0.16 : 0.12, exp12dt);
          s.rig.head.rotation.set(0, 0, 0);
          if (s.helmMesh) s.helmMesh.rotation.set(0, 0, 0);
          if (s.eatBowl) s.eatBowl.rotation.set(0, 0, 0);
          if (s.eatChopsticks) s.eatChopsticks.rotation.set(Math.PI * 0.44, 0, 0);
          s.rig.rightArm.rotation.x = THREE.MathUtils.lerp(s.rig.rightArm.rotation.x, -1.25, exp12dt);
          s.rig.rightForearm.rotation.x = THREE.MathUtils.lerp(s.rig.rightForearm.rotation.x, -0.35, exp12dt);
          s.rig.leftArm.rotation.x = THREE.MathUtils.lerp(s.rig.leftArm.rotation.x, s.flagMesh ? -0.88 : -1.32, exp12dt);
          s.rig.leftForearm.rotation.x = THREE.MathUtils.lerp(s.rig.leftForearm.rotation.x, -0.22, exp12dt);
          s.rifle.rotation.set(Math.PI * 0.48, 0, 0);
        }
      }

      const inBarracksBay =
        isRestMode &&
        restSlotMode !== 'alert' &&
        (restSlotMode === 'bunk' || restSlotMode === 'porch') &&
        (restBunkHouseSide < 0 ? s.curX <= NANJING_CENTER_X - 6.8 : s.curX >= NANJING_CENTER_X + 6.8) &&
        s.curZ <= njGateZ - 18.0 &&
        s.curZ >= njGateZ - 33.2;

      const isRestingNoWeapon =
        isSleepingInBunk ||
        isSittingRest ||
        (isRestMode && restSlotMode !== 'alert' && inBarracksBay);

      // Weapons leaned against the wall (mealtime) or racked in barracks: hands remain strictly gun-free!
      s.rifle.visible = !isMealMode && !isEatingNow && !isRestingNoWeapon;
      if (s.slungRifle) s.slungRifle.visible = false;
      if (!s.rifle.visible) s.muzzleMesh.visible = false;
      if (s.eatBowl) s.eatBowl.visible = isEatingNow;
      if (s.eatChopsticks) s.eatChopsticks.visible = isEatingNow;
      if (s.eatBandage) s.eatBandage.visible = isEatingNow && Boolean(s.hasRaggedBandage);
      if (isEatingNow && s.state === 'alive' && s.hp < s.maxHp) {
        s.hp = Math.min(s.maxHp, s.hp + (grainStock > 0 ? 7.5 : 2.0) * dt);
      }
      if (isRestingNoWeapon && s.state === 'alive' && s.hp < s.maxHp) {
        s.hp = Math.min(s.maxHp, s.hp + 9.5 * dt);
      }

      const showTorch = flashlightActive && !isRestingNoWeapon;
      s.flashlightGroup.visible = showTorch;
      if (
        !isEatingNow &&
        !isRestingNoWeapon &&
        !s.flagMesh &&
        showTorch &&
        !isChargeOrder &&
        !isNanjingDef &&
        (!activeDefense || !armyFireAllowed)
      ) {
        s.rig.leftArm.rotation.set(
          -0.96,
          Math.sin(elapsedSec * 1.55 + regIdx * 0.63) * 0.36,
          0,
        );
        s.rig.leftForearm.rotation.x = -0.32;
      } else if (!isEatingNow && !isRestingNoWeapon) {
        s.rig.leftArm.rotation.y = 0;
      }

      // Smooth ramp/bridge height + solid 3D wall/building/moat collision physics
      const desiredSoldierY =
        _rampOut.y < 1.0
          ? Math.max(_rampOut.y, sampleMoatBridgeFloorY(s.curX, s.curZ))
          : _rampOut.y;
      s.curY = THREE.MathUtils.damp(s.curY, desiredSoldierY, desiredSoldierY > 1.0 ? 22 : 12, dt);
      // Soldiers stationed atop the Nanjing City wall gain 2x Max HP & fortified cover recovery (城上士兵兩倍血量＋城垛掩體防護)
      const onCityWall = s.curY >= 4.0;
      const desiredMaxHp = onCityWall ? s.baseMaxHp * 2 : s.baseMaxHp;
      if (s.maxHp !== desiredMaxHp) {
        const hpRatio = s.maxHp > 0 ? s.hp / s.maxHp : 1;
        s.maxHp = desiredMaxHp;
        s.hp = Math.max(1, Math.min(s.maxHp, Math.round(s.maxHp * hpRatio)));
      }
      if (onCityWall && s.hp < s.maxHp) {
        s.hp = Math.min(s.maxHp, s.hp + 7.5 * dt);
      }
      if (s.curY > 4.6 && s.curZ > njGateZ - 1.2) {
        s.curZ = THREE.MathUtils.clamp(s.curZ, njGateZ - 0.85, njGateZ + 0.78);
      } else if (!inBarracksBay && (isMoving || regPushedFlags[regIdx] !== 0 || regCollideInit[regIdx] === 0)) {
        regCollideInit[regIdx] = 1;
        resolveCircleVsWorld(s.curX, s.curY, s.curZ, 0.36, worldColliders, worldColliderCount, _colOut);
        s.curX = _colOut.x;
        s.curZ = _colOut.z;
      }
      s.rig.root.position.set(s.curX, Math.max(0.02 - 0.32, s.curY - eatDropY), s.curZ);
      if (isSleepingInBunk) {
        s.rig.root.rotation.order = 'YXZ';
        s.rig.root.rotation.set(-Math.PI / 2, restBunkYaw, 0);
      } else {
        s.rig.root.rotation.order = 'XYZ';
        s.rig.root.rotation.set(-s.hitFlinch * 0.15, s.curYaw, 0);
      }

      // Fixed Bayonet Close-Quarters Kill only when combat/fire is authorized (disabled when weapons are leaned on wall/racked)
      if (!isMealMode && !isEatingNow && !isRestingNoWeapon && armyFireAllowed && (activeDefense || isChargeOrder) && nearestEnemy && nearestEnemy.dist < 2.25 && s.curY < 0.8 && s.bayonetCooldown <= 0) {
        s.bayonetCooldown = 0.85;
        damageEnemy(
          nearestEnemy.kind,
          nearestEnemy.idx,
          65,
          nearestEnemy.unit.curX - s.curX,
          nearestEnemy.unit.curZ - s.curZ,
        );
      }

      // Mobile Type 73 LMG Gunners lay down continuous 4-round suppressive bursts BOTH while braced AND while advancing!
      const canFireWhileMoving =
        s.isLmg &&
        (activeDefense || isChargeOrder || armyDirectActive || armyVolleyTimer > 0 || enemyArtilleryActive);
      const shouldFire =
        !isOnFire &&
        !isMealMode &&
        !isEatingNow &&
        !isRestingNoWeapon &&
        (!isMoving || canFireWhileMoving) &&
        (armyVolleyTimer > 0 ||
          (armyFireAllowed &&
            (((effectiveOrder === 'hold' ||
              effectiveOrder === 'surge' ||
              isNanjingDef ||
              (isRestMode && restSlotMode === 'alert') ||
              armyDirectActive ||
              s.isLmg) &&
              (activeDefense || enemyArtilleryActive) &&
              Boolean(nearestEnemy) &&
              (nearestEnemy?.dist ?? 999) < (s.isLmg ? 88 : 74)) ||
              isChargeOrder)));

      if (!shouldFire) {
        s.muzzleMesh.visible = false;
        s.lastShotCycle = -1;
        s.lmgFlashTimer = 0;
        s.lmgTracerTimer = 0;
        parkFriendTracer(sIdx);
        continue;
      }

      // === MOBILE TYPE 73 LIGHT MACHINE GUNNER RAPID 4-ROUND AUTOMATIC BURSTS ===
      if (s.isLmg) {
        // Keep barrel aimed squarely at enemy target even while marching/repositioning!
        if (nearestEnemy) {
          const aimYaw = Math.atan2(nearestEnemy.unit.curX - s.curX, nearestEnemy.unit.curZ - s.curZ);
          s.curYaw = lerpAngle(s.curYaw, aimYaw, exp12dt);
          s.rig.root.rotation.set(-s.hitFlinch * 0.15, s.curYaw, 0);
        }
        s.rig.rightArm.rotation.x = -1.2;
        s.rig.rightForearm.rotation.x = -0.35;
        s.rig.leftArm.rotation.x = -1.26;
        s.rig.leftForearm.rotation.x = -0.24;
        s.rifle.rotation.set(Math.PI * 0.47, 0, 0);

        s.lmgCooldown -= dt;
        s.lmgFlashTimer = Math.max(0, s.lmgFlashTimer - dt);
        s.lmgTracerTimer = Math.max(0, s.lmgTracerTimer - dt);

        if (s.lmgCooldown <= 0) {
          const lmgMuzX = s.curX + Math.sin(s.curYaw) * 0.85;
          const lmgMuzY = s.curY + 1.22;
          const lmgMuzZ = s.curZ + Math.cos(s.curYaw) * 0.85;
          const spreadX = Math.sin(elapsedSec * 33 + regIdx * 2.7) * 0.28;
          const spreadZ = Math.cos(elapsedSec * 29 + regIdx * 1.9) * 0.28;
          let tx = s.curX + Math.sin(s.curYaw) * 18;
          let ty = 1.06;
          let tz = s.curZ + Math.cos(s.curYaw) * 18;
          if (nearestEnemy) {
            const lmgHit = rollFriendlyHit(
              elapsedSec * 53 + regIdx * 17.3 + s.lmgBurstLeft * 5.9,
              nearestEnemy.dist,
              0.36,
              isMoving,
            );
            const scatterMul = lmgHit ? 1.0 : 4.6;
            tx = nearestEnemy.unit.curX + spreadX * scatterMul;
            ty = Math.max(
              0.08,
              (nearestEnemy.unit.curY > 1.5 ? nearestEnemy.unit.curY : 1.06) +
                (lmgHit ? 0 : Math.sin(elapsedSec * 41 + regIdx) * 0.72),
            );
            tz = nearestEnemy.unit.curZ + spreadZ * scatterMul;
            if (lmgHit) {
              damageEnemy(
                nearestEnemy.kind,
                nearestEnemy.idx,
                21,
                nearestEnemy.unit.curX - s.curX,
                nearestEnemy.unit.curZ - s.curZ,
              );
            }
          }
          s.lmgTracerStartX = lmgMuzX;
          s.lmgTracerStartY = lmgMuzY;
          s.lmgTracerStartZ = lmgMuzZ;
          s.lmgTracerEndX = tx;
          s.lmgTracerEndY = ty;
          s.lmgTracerEndZ = tz;
          s.lmgTracerTimer = 0.18;
          s.lmgFlashTimer = 0.085;

          if (regIdx % 2 === 0) {
            onRifleShot?.(true);
            const rYaw = s.rig.root.rotation.y;
            spawnWorldShellCasing(
              s.curX - Math.cos(rYaw) * 0.25,
              s.curY + 1.18,
              s.curZ + Math.sin(rYaw) * 0.25,
              -Math.cos(rYaw) * 2.1,
              1.95,
              Math.sin(rYaw) * 2.1,
              1.15,
            );
          }
          if (s.lmgBurstLeft > 0) {
            s.lmgBurstLeft -= 1;
            s.lmgCooldown = isMoving ? 0.12 : 0.095;
          } else {
            s.lmgBurstLeft = 3;
            s.lmgCooldown = armyVolleyTimer > 0 ? 0.45 : isMoving ? 0.85 : 0.68;
          }
        }

        const lmgFlashOn = s.lmgFlashTimer > 0;
        s.muzzleMesh.visible = lmgFlashOn;
        if (lmgFlashOn) {
          const strobe = 0.95 + (Math.floor(elapsedSec * 28) % 2) * 0.4;
          s.muzzleMesh.scale.set(strobe, strobe, strobe);
          s.rig.rightArm.rotation.x -= 0.14;
          if (14.2 > bestFlashIntensity) {
            bestFlashIntensity = 14.2;
            bestFlashX = s.curX + Math.sin(s.curYaw) * 0.85;
            bestFlashY = s.curY + 1.22;
            bestFlashZ = s.curZ + Math.cos(s.curYaw) * 0.85;
          }
        }

        if (s.lmgTracerTimer > 0) {
          anyTracerVisible = true;
          const u = 1 - s.lmgTracerTimer / 0.18;
          muzzleWorld.set(s.lmgTracerStartX, s.lmgTracerStartY, s.lmgTracerStartZ);
          targetWorld.set(s.lmgTracerEndX, s.lmgTracerEndY, s.lmgTracerEndZ);
          _dummy.position.lerpVectors(muzzleWorld, targetWorld, u);
          dirScratch.subVectors(targetWorld, muzzleWorld).normalize();
          _dummy.lookAt(
            _dummy.position.x + dirScratch.x,
            _dummy.position.y + dirScratch.y,
            _dummy.position.z + dirScratch.z,
          );
          _dummy.scale.set(1.35, 1.35, 1.85);
          _dummy.updateMatrix();
          tracerParked[sIdx] = 0;
          tracerDirty = true;
          tracerInst.setMatrixAt(sIdx, _dummy.matrix);
        } else {
          parkFriendTracer(sIdx);
        }
        continue;
      }

      const fireCadence =
        armyVolleyTimer > 0
          ? 0.65
          : isChargeOrder
            ? 0.92
            : isNanjingDef
              ? 0.98
              : 1.1;
      const fireTime = elapsedSec + sIdx * 0.31;
      const shotCycle = Math.floor(fireTime / fireCadence);
      const shotPhase = (fireTime % fireCadence) / fireCadence;

      if (shotCycle !== s.lastShotCycle) {
        s.lastShotCycle = shotCycle;
        s.shotHitDealt = false;
        s.shotBlocked = false;
        if (nearestEnemy) {
          s.shotTargetKind = nearestEnemy.kind;
          s.shotTargetIdx = nearestEnemy.idx;
          const rHit = rollFriendlyHit(
            shotCycle * 9.17 + sIdx * 11.3,
            nearestEnemy.dist,
            armyVolleyTimer > 0 ? 0.38 : 0.42,
            isMoving,
          );
          s.shotWillHit = rHit;
          if (!rHit) {
            const ms = Math.sin(shotCycle * 5.13 + sIdx * 3.7);
            const mc = Math.cos(shotCycle * 2.89 + sIdx * 2.1);
            s.shotMissX = (ms >= 0 ? 1 : -1) * (1.0 + Math.abs(mc) * 1.35);
            s.shotMissY = mc * 0.7 + 0.14;
            s.shotMissZ = ms * 0.7;
          } else {
            s.shotMissX = 0;
            s.shotMissY = 0;
            s.shotMissZ = 0;
          }
        } else {
          s.shotTargetKind = 'none';
          s.shotTargetIdx = -1;
          s.shotWillHit = false;
        }
        if (shotPhase < 0.22 && regIdx % 4 === 0) {
          onRifleShot?.();
          const rYaw = s.rig.root.rotation.y;
          spawnWorldShellCasing(
            s.curX - Math.cos(rYaw) * 0.22,
            s.curY + 1.24,
            s.curZ + Math.sin(rYaw) * 0.22,
            -Math.cos(rYaw) * 1.85,
            2.15,
            Math.sin(rYaw) * 1.85,
            1.05,
          );
        }
      }

      if (shotPhase >= 0.18 && !s.shotHitDealt && s.shotTargetKind !== 'none') {
        s.shotHitDealt = true;
        if (s.shotWillHit) {
          const u = getEnemyUnit(s.shotTargetKind, s.shotTargetIdx);
          if (u && u.state === 'alive') {
            damageEnemy(s.shotTargetKind, s.shotTargetIdx, 30, u.curX - s.curX, u.curZ - s.curZ);
          }
        }
      }

      const firingNow = shotPhase < 0.11;
      s.muzzleMesh.visible = firingNow;

      const rifleMuzX = s.curX + Math.sin(s.curYaw) * 0.72;
      const rifleMuzY = s.curY + 1.22;
      const rifleMuzZ = s.curZ + Math.cos(s.curYaw) * 0.72;

      if (firingNow) {
        s.rig.rightArm.rotation.x -= 0.12;
        const flashI = 13.0 * (1 - shotPhase / 0.11);
        if (flashI > bestFlashIntensity) {
          bestFlashIntensity = flashI;
          bestFlashX = rifleMuzX;
          bestFlashY = rifleMuzY;
          bestFlashZ = rifleMuzZ;
        }
      }

      if (shotPhase < 0.22) {
        anyTracerVisible = true;
        muzzleWorld.set(rifleMuzX, rifleMuzY, rifleMuzZ);
        const activeTarget = getEnemyUnit(s.shotTargetKind, s.shotTargetIdx);
        if (activeDefense && activeTarget) {
          targetWorld.set(
            activeTarget.curX + s.shotMissX,
            Math.max(0.08, (activeTarget.curY > 1.5 ? activeTarget.curY : 1.05) + s.shotMissY),
            activeTarget.curZ + s.shotMissZ,
          );
        } else {
          targetWorld.set(
            s.curX + Math.sin(s.curYaw) * 14,
            s.curY + 1.15,
            s.curZ + Math.cos(s.curYaw) * 14,
          );
        }
        _dummy.position.lerpVectors(muzzleWorld, targetWorld, shotPhase / 0.22);
        dirScratch.subVectors(targetWorld, muzzleWorld).normalize();
        _dummy.lookAt(
          _dummy.position.x + dirScratch.x,
          _dummy.position.y + dirScratch.y,
          _dummy.position.z + dirScratch.z,
        );
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        tracerParked[sIdx] = 0;
        tracerDirty = true;
        tracerInst.setMatrixAt(sIdx, _dummy.matrix);
      } else {
        parkFriendTracer(sIdx);
      }
    }

    // =====================================================================
    // 3A2. DEDICATED GUARD BOOTH DUTY POLICEMAN (營區警衛亭執勤警察)
    //      Patrols Barracks Boulevard normally; marches straight into the Guard Booth
    //      to stand sharp alert watch whenever soldiers go back to rest (回房休息)!
    // =====================================================================
    {
      const njX = NANJING_CENTER_X;
      const inRestShift = isRestMode && !isOnFire;
      const dpGoalX = inRestShift ? njX - 4.2 : njX - 3.35 + Math.sin(elapsedSec * 0.38) * 0.55;
      const dpGoalZ = inRestShift ? njGateZ - 17.6 : njGateZ - 20.4 + Math.sin(elapsedSec * 0.24) * 3.1;
      const dpGoalY = inRestShift ? 0.24 : 0.02;
      computeNanjingGateWaypoint(dpCurX, dpCurZ, dpGoalX, dpGoalZ, njGateZ, nanjingProgress, _wpOut, !nanjingForward, !njGateSealed);
      const dpx = _wpOut.x - dpCurX;
      const dpz = _wpOut.z - dpCurZ;
      const dpDist = Math.hypot(dpx, dpz);
      const dpDirect = Math.hypot(dpGoalX - dpCurX, dpGoalZ - dpCurZ);
      const dpMoving = dpWasMoving ? dpDist > 0.06 && dpDirect > 0.09 : dpDist > 0.16 && dpDirect > 0.24;
      dpWasMoving = dpMoving;
      const dpEnemy = activeDefense && !isOnFire ? findNearestLivingEnemy(dpCurX, dpCurZ, true) : null;
      const dpShouldFire = Boolean(dpEnemy && dpEnemy.dist < 68 && !dpMoving && !isOnFire);

      if (dpMoving) {
        const dpSpd = inRestShift ? 6.4 : 2.9;
        const dpStep = Math.min(dpDist, dpSpd * dt);
        dpCurX += (dpx / dpDist) * dpStep;
        dpCurZ += (dpz / dpDist) * dpStep;
        dpCurYaw = lerpAngle(dpCurYaw, Math.atan2(dpx, dpz), exp10dt);
        dpWalkPhase += dt * (inRestShift ? 8.2 : 5.2);
        const stride = Math.sin(dpWalkPhase) * 0.44;
        dutyPoliceRig.leftLeg.rotation.x = THREE.MathUtils.lerp(dutyPoliceRig.leftLeg.rotation.x, stride, exp12dt);
        dutyPoliceRig.rightLeg.rotation.x = THREE.MathUtils.lerp(dutyPoliceRig.rightLeg.rotation.x, -stride, exp12dt);
        dutyPoliceRig.torso.rotation.x = THREE.MathUtils.lerp(dutyPoliceRig.torso.rotation.x, 0.04, exp12dt);
        dutyPoliceRig.head.rotation.set(0, 0, 0);
        dutyPoliceRig.rightArm.rotation.x = THREE.MathUtils.lerp(dutyPoliceRig.rightArm.rotation.x, -0.56, exp12dt);
        dutyPoliceRig.rightForearm.rotation.x = THREE.MathUtils.lerp(dutyPoliceRig.rightForearm.rotation.x, -0.78, exp12dt);
        dutyPoliceRig.leftArm.rotation.x = THREE.MathUtils.lerp(dutyPoliceRig.leftArm.rotation.x, stride * 0.35, exp12dt);
        dutyPoliceRig.leftForearm.rotation.x = THREE.MathUtils.lerp(dutyPoliceRig.leftForearm.rotation.x, -0.22, exp12dt);
        dpCarbine.rotation.set(0.16, 0, 0);
      } else {
        dpCurX = THREE.MathUtils.lerp(dpCurX, dpGoalX, exp10dt);
        dpCurZ = THREE.MathUtils.lerp(dpCurZ, dpGoalZ, exp10dt);
        const scanYaw = inRestShift
          ? Math.PI * 0.38 + Math.sin(elapsedSec * 0.72) * 0.32
          : Math.sin(elapsedSec * 0.55) * 0.42;
        const wantYaw =
          dpEnemy && dpEnemy.dist < 68
            ? Math.atan2(dpEnemy.unit.curX - dpCurX, dpEnemy.unit.curZ - dpCurZ)
            : scanYaw;
        dpCurYaw = lerpAngle(dpCurYaw, wantYaw, exp8dt);
        dutyPoliceRig.leftLeg.rotation.x = THREE.MathUtils.lerp(dutyPoliceRig.leftLeg.rotation.x, 0, exp12dt);
        dutyPoliceRig.rightLeg.rotation.x = THREE.MathUtils.lerp(dutyPoliceRig.rightLeg.rotation.x, 0, exp12dt);
        dutyPoliceRig.torso.rotation.x = THREE.MathUtils.lerp(dutyPoliceRig.torso.rotation.x, dpShouldFire ? 0.1 : 0.02, exp12dt);
        dutyPoliceRig.head.rotation.set(0, inRestShift ? Math.sin(elapsedSec * 1.15) * 0.34 : 0, 0);
        if (dpShouldFire) {
          dutyPoliceRig.rightArm.rotation.x = THREE.MathUtils.lerp(dutyPoliceRig.rightArm.rotation.x, -1.24, exp12dt);
          dutyPoliceRig.rightForearm.rotation.x = THREE.MathUtils.lerp(dutyPoliceRig.rightForearm.rotation.x, -0.34, exp12dt);
          dutyPoliceRig.leftArm.rotation.x = THREE.MathUtils.lerp(dutyPoliceRig.leftArm.rotation.x, -1.3, exp12dt);
          dutyPoliceRig.leftForearm.rotation.x = THREE.MathUtils.lerp(dutyPoliceRig.leftForearm.rotation.x, -0.22, exp12dt);
          dpCarbine.rotation.set(Math.PI * 0.48, 0, 0);
        } else {
          dutyPoliceRig.rightArm.rotation.x = THREE.MathUtils.lerp(dutyPoliceRig.rightArm.rotation.x, -0.52, exp12dt);
          dutyPoliceRig.rightForearm.rotation.x = THREE.MathUtils.lerp(dutyPoliceRig.rightForearm.rotation.x, -0.8, exp12dt);
          dutyPoliceRig.leftArm.rotation.x = THREE.MathUtils.lerp(dutyPoliceRig.leftArm.rotation.x, -0.1, exp12dt);
          dutyPoliceRig.leftForearm.rotation.x = THREE.MathUtils.lerp(dutyPoliceRig.leftForearm.rotation.x, -0.18, exp12dt);
          dpCarbine.rotation.set(0.14, 0, 0);
        }
      }

      dutyPoliceFlashlight.visible = flashlightActive;
      if (flashlightActive && !dpShouldFire) {
        dutyPoliceRig.leftArm.rotation.set(-0.96, Math.sin(elapsedSec * 1.45 + 0.8) * 0.38, 0);
        dutyPoliceRig.leftForearm.rotation.x = -0.32;
      } else if (!dpShouldFire) {
        dutyPoliceRig.leftArm.rotation.y = 0;
      }

      dpCurY = THREE.MathUtils.damp(dpCurY, dpGoalY, 12, dt);
      dutyPoliceRig.root.position.set(dpCurX, dpCurY, dpCurZ);
      dutyPoliceRig.root.rotation.y = dpCurYaw;

      const dpTracerSlotIdx = shooters.length + LMG_TRACER_SLOTS;
      if (dpShouldFire && dpEnemy) {
        const dpCycleTime = elapsedSec % 0.88;
        const dpShotCycle = Math.floor(elapsedSec / 0.88);
        const dpAimY = dpEnemy.unit.curY > 1.5 ? dpEnemy.unit.curY : 1.08;
        if (dpShotCycle !== dpLastShotCycle) {
          dpLastShotCycle = dpShotCycle;
          dpShotHitDealt = false;
          dpShotWillHit = rollFriendlyHit(dpShotCycle * 8.13 + 5.7, dpEnemy.dist, 0.44, false);
          dpTracerStart.set(
            dpCurX + Math.sin(dpCurYaw) * 0.75,
            dpCurY + 1.22,
            dpCurZ + Math.cos(dpCurYaw) * 0.75,
          );
          if (dpShotWillHit) {
            dpTracerEnd.set(dpEnemy.unit.curX, dpAimY, dpEnemy.unit.curZ);
          } else {
            const ms = Math.sin(dpShotCycle * 4.31);
            dpTracerEnd.set(
              dpEnemy.unit.curX + (ms >= 0 ? 1 : -1) * (1.1 + Math.abs(ms) * 0.8),
              Math.max(0.1, dpAimY + Math.cos(dpShotCycle * 2.71) * 0.55),
              dpEnemy.unit.curZ + ms * 0.5,
            );
          }
          onRifleShot?.(false);
          spawnWorldShellCasing(
            dpCurX,
            dpCurY + 1.15,
            dpCurZ,
            Math.cos(dpCurYaw) * 1.5,
            1.6,
            -Math.sin(dpCurYaw) * 1.5,
            0.35,
          );
        }
        const dpMuzzleOn = dpCycleTime < 0.085;
        dpMuzzleMesh.visible = dpMuzzleOn;
        if (dpMuzzleOn) {
          if (9.0 > bestFlashIntensity) {
            bestFlashIntensity = 9.0;
            bestFlashX = dpCurX + Math.sin(dpCurYaw) * 0.75;
            bestFlashY = dpCurY + 1.22;
            bestFlashZ = dpCurZ + Math.cos(dpCurYaw) * 0.75;
          }
        }
        if (dpCycleTime >= 0.14 && !dpShotHitDealt) {
          dpShotHitDealt = true;
          if (dpShotWillHit) {
            damageEnemy(
              dpEnemy.kind,
              dpEnemy.idx,
              24,
              dpEnemy.unit.curX - dpCurX,
              dpEnemy.unit.curZ - dpCurZ,
            );
          }
        }
        if (dpCycleTime < 0.22) {
          anyTracerVisible = true;
          _dummy.position.lerpVectors(dpTracerStart, dpTracerEnd, dpCycleTime / 0.22);
          dirScratch.subVectors(dpTracerEnd, dpTracerStart).normalize();
          _dummy.lookAt(
            _dummy.position.x + dirScratch.x,
            _dummy.position.y + dirScratch.y,
            _dummy.position.z + dirScratch.z,
          );
          _dummy.scale.set(1, 1, 1);
          _dummy.updateMatrix();
          tracerParked[dpTracerSlotIdx] = 0;
          tracerDirty = true;
          tracerInst.setMatrixAt(dpTracerSlotIdx, _dummy.matrix);
        } else {
          parkFriendTracer(dpTracerSlotIdx);
        }
      } else {
        dpMuzzleMesh.visible = false;
        dpLastShotCycle = -1;
        parkFriendTracer(dpTracerSlotIdx);
      }
    }

    // =====================================================================
    // 3B. SOLID MODEL-TO-MODEL COLLISION SEPARATION PHYSICS (Zero-GC O(N) Spatial Hash Grid)
    // =====================================================================
    regPushedFlags.fill(0);
    intrPushedFlags.fill(0);
    const unitMinDist = 0.66;
    const unitMinDistSq = unitMinDist * unitMinDist;
    const clashMinDist = 0.72;
    const clashMinDistSq = clashMinDist * clashMinDist;

    let regTouchedCount = 0;
    for (let i = 0; i < regularTroops.length; i++) {
      const a = regularTroops[i];
      if (!a.rig.root.visible || a.state !== 'alive') {
        regRestSkip[i] = 1;
        continue;
      }
      regRestSkip[i] =
        isRestMode && a.curZ <= njGateZ - 18.0 && Math.abs(a.curX - NANJING_CENTER_X) >= 6.8 ? 1 : 0;
      const gx = Math.max(0, Math.min(SEP_GRID_DIM - 1, Math.floor(a.curX + SEP_GRID_HALF)));
      const gz = Math.max(0, Math.min(SEP_GRID_DIM - 1, Math.floor(a.curZ + SEP_GRID_HALF)));
      const cell = gz * SEP_GRID_DIM + gx;
      if (regGridHead[cell] === -1) {
        regTouchedCells[regTouchedCount++] = cell;
      }
      regGridNext[i] = regGridHead[cell];
      regGridHead[cell] = i;
    }

    let intrTouchedCount = 0;
    for (let i = 0; i < intruders.length; i++) {
      const b = intruders[i];
      if (!b.rig.root.visible || b.state !== 'alive') continue;
      const gx = Math.max(0, Math.min(SEP_GRID_DIM - 1, Math.floor(b.curX + SEP_GRID_HALF)));
      const gz = Math.max(0, Math.min(SEP_GRID_DIM - 1, Math.floor(b.curZ + SEP_GRID_HALF)));
      const cell = gz * SEP_GRID_DIM + gx;
      if (intrGridHead[cell] === -1) {
        intrTouchedCells[intrTouchedCount++] = cell;
      }
      intrGridNext[i] = intrGridHead[cell];
      intrGridHead[cell] = i;
    }

    // Regular/ROK vs Regular/ROK separation
    for (let i = 0; i < regularTroops.length; i++) {
      if (regRestSkip[i] !== 0) continue;
      const a = regularTroops[i];
      const gx = Math.max(0, Math.min(SEP_GRID_DIM - 1, Math.floor(a.curX + SEP_GRID_HALF)));
      const gz = Math.max(0, Math.min(SEP_GRID_DIM - 1, Math.floor(a.curZ + SEP_GRID_HALF)));
      const minX = Math.max(0, gx - 1);
      const maxX = Math.min(SEP_GRID_DIM - 1, gx + 1);
      const minZ = Math.max(0, gz - 1);
      const maxZ = Math.min(SEP_GRID_DIM - 1, gz + 1);
      for (let cz = minZ; cz <= maxZ; cz++) {
        const rowOff = cz * SEP_GRID_DIM;
        for (let cx = minX; cx <= maxX; cx++) {
          let j = regGridHead[rowOff + cx];
          while (j !== -1) {
            if (j > i && regRestSkip[j] === 0) {
              const b = regularTroops[j];
              if (Math.abs(a.curY - b.curY) <= 1.2) {
                const dx = b.curX - a.curX;
                const dz = b.curZ - a.curZ;
                const d2 = dx * dx + dz * dz;
                if (d2 < unitMinDistSq) {
                  const d = d2 > 1e-6 ? Math.sqrt(d2) : 0.001;
                  const push = (unitMinDist - d) * 0.32;
                  const nx = d2 > 1e-6 ? dx / d : 1;
                  const nz = d2 > 1e-6 ? dz / d : 0;
                  a.curX -= nx * push;
                  a.curZ -= nz * push;
                  b.curX += nx * push;
                  b.curZ += nz * push;
                  regPushedFlags[i] = 1;
                  regPushedFlags[j] = 1;
                }
              }
            }
            j = regGridNext[j];
          }
        }
      }
    }

    // Raiders/KPA vs Raiders/KPA separation & Friendly vs Enemy clash separation
    for (let i = 0; i < intruders.length; i++) {
      const a = intruders[i];
      if (!a.rig.root.visible || a.state !== 'alive') continue;
      const gx = Math.max(0, Math.min(SEP_GRID_DIM - 1, Math.floor(a.curX + SEP_GRID_HALF)));
      const gz = Math.max(0, Math.min(SEP_GRID_DIM - 1, Math.floor(a.curZ + SEP_GRID_HALF)));
      const minX = Math.max(0, gx - 1);
      const maxX = Math.min(SEP_GRID_DIM - 1, gx + 1);
      const minZ = Math.max(0, gz - 1);
      const maxZ = Math.min(SEP_GRID_DIM - 1, gz + 1);
      for (let cz = minZ; cz <= maxZ; cz++) {
        const rowOff = cz * SEP_GRID_DIM;
        for (let cx = minX; cx <= maxX; cx++) {
          let j = intrGridHead[rowOff + cx];
          while (j !== -1) {
            if (j > i) {
              const b = intruders[j];
              const dx = b.curX - a.curX;
              const dz = b.curZ - a.curZ;
              const d2 = dx * dx + dz * dz;
              if (d2 < unitMinDistSq) {
                const d = d2 > 1e-6 ? Math.sqrt(d2) : 0.001;
                const push = (unitMinDist - d) * 0.32;
                const nx = d2 > 1e-6 ? dx / d : 1;
                const nz = d2 > 1e-6 ? dz / d : 0;
                a.curX -= nx * push;
                a.curZ -= nz * push;
                b.curX += nx * push;
                b.curZ += nz * push;
                intrPushedFlags[i] = 1;
                intrPushedFlags[j] = 1;
              }
            }
            j = intrGridNext[j];
          }
          let r = regGridHead[rowOff + cx];
          while (r !== -1) {
            const reg = regularTroops[r];
            const dx = a.curX - reg.curX;
            const dz = a.curZ - reg.curZ;
            const d2 = dx * dx + dz * dz;
            if (d2 < clashMinDistSq) {
              const d = d2 > 1e-6 ? Math.sqrt(d2) : 0.001;
              const push = (clashMinDist - d) * 0.32;
              const nx = d2 > 1e-6 ? dx / d : 1;
              const nz = d2 > 1e-6 ? dz / d : 0;
              reg.curX -= nx * push;
              reg.curZ -= nz * push;
              a.curX += nx * push;
              a.curZ += nz * push;
              regPushedFlags[r] = 1;
              intrPushedFlags[i] = 1;
            }
            r = regGridNext[r];
          }
        }
      }
    }

    // Push nearby soldiers cleanly away from Chiang Kai-shek (3x3 cell query)
    {
      const cgx = Math.max(0, Math.min(SEP_GRID_DIM - 1, Math.floor(chiangX + SEP_GRID_HALF)));
      const cgz = Math.max(0, Math.min(SEP_GRID_DIM - 1, Math.floor(chiangZ + SEP_GRID_HALF)));
      const minX = Math.max(0, cgx - 1);
      const maxX = Math.min(SEP_GRID_DIM - 1, cgx + 1);
      const minZ = Math.max(0, cgz - 1);
      const maxZ = Math.min(SEP_GRID_DIM - 1, cgz + 1);
      for (let cz = minZ; cz <= maxZ; cz++) {
        const rowOff = cz * SEP_GRID_DIM;
        for (let cx = minX; cx <= maxX; cx++) {
          let r = regGridHead[rowOff + cx];
          while (r !== -1) {
            const a = regularTroops[r];
            const cdx = a.curX - chiangX;
            const cdz = a.curZ - chiangZ;
            const cd2 = cdx * cdx + cdz * cdz;
            if (cd2 < 0.64) {
              const d = cd2 > 1e-6 ? Math.sqrt(cd2) : 0.001;
              const push = 0.8 - d;
              a.curX += (cd2 > 1e-6 ? cdx / d : 1) * push;
              a.curZ += (cd2 > 1e-6 ? cdz / d : 0) * push;
              regPushedFlags[r] = 1;
            }
            r = regGridNext[r];
          }
        }
      }
    }

    for (let k = 0; k < regTouchedCount; k++) regGridHead[regTouchedCells[k]] = -1;
    for (let k = 0; k < intrTouchedCount; k++) intrGridHead[intrTouchedCells[k]] = -1;

    // Final world collider clamp & root position sync only for soldiers pushed by separation (first pass already clamped!)
    for (let i = 0; i < regularTroops.length; i++) {
      if (regPushedFlags[i] === 0) continue;
      const s = regularTroops[i];
      if (!s.rig.root.visible || s.state !== 'alive') continue;
      const insideBarracksRest =
        isRestMode &&
        s.curZ <= njGateZ - 18.0 &&
        s.curZ >= njGateZ - 33.2 &&
        Math.abs(s.curX - NANJING_CENTER_X) >= 6.8;
      if (insideBarracksRest) {
        continue;
      }
      if (s.curY > 4.6 && s.curZ > njGateZ - 1.2) {
        s.curZ = THREE.MathUtils.clamp(s.curZ, njGateZ - 0.85, njGateZ + 0.78);
      } else {
        resolveCircleVsWorld(s.curX, s.curY, s.curZ, 0.36, worldColliders, worldColliderCount, _colOut);
        s.curX = _colOut.x;
        s.curZ = _colOut.z;
      }
      s.rig.root.position.x = s.curX;
      s.rig.root.position.z = s.curZ;
    }
    for (let i = 0; i < intruders.length; i++) {
      if (intrPushedFlags[i] === 0) continue;
      const intr = intruders[i];
      if (!intr.rig.root.visible || intr.state !== 'alive') continue;
      if (intr.curY < 2.5) {
        resolveCircleVsWorld(intr.curX, 0.02, intr.curZ, 0.36, worldColliders, worldColliderCount, _colOut);
        intr.curX = _colOut.x;
        intr.curZ = _colOut.z;
        intr.curY = sampleMoatBridgeFloorY(intr.curX, intr.curZ);
      }
      intr.rig.root.position.set(intr.curX, intr.curY, intr.curZ);
    }

    // =====================================================================
    // 4. ROOF PRONE TYPE 73 LMG SENTRY (Full-Auto Continuous 4-Tracer Stream + Real Lethal Hits!)
    // =====================================================================
    const lmgTarget = lmgSupportFire ? findNearestLivingEnemy(-2.0, 16.32, true) : null;
    roofGunnerFlashlight.visible = flashlightActive;
    roofGunnerFlashlight.rotation.y =
      flashlightActive && (!lmgSupportFire || !lmgTarget)
        ? Math.sin(elapsedSec * 1.3) * 0.28
        : 0;
    if (!lmgSupportFire || !lmgTarget) {
      lmgMuzzleMesh.visible = false;
      roofLmgLastShot = -1;
      const scanYaw = Math.sin(elapsedSec * 0.42 + 0.9) * 0.36;
      roofLmgYaw = lerpAngle(roofLmgYaw, scanYaw, 1 - Math.exp(-5 * dt));
      roofLmgPitch = THREE.MathUtils.lerp(roofLmgPitch, 0.24, 1 - Math.exp(-5 * dt));
      roofLmgPivot.rotation.set(roofLmgPitch, roofLmgYaw, 0);
      roofLmg.position.z = 0;

      roofMount.rotation.y = roofLmgYaw * 0.65;
      roofGunner.head.rotation.y = roofLmgYaw * 0.35;

      for (let t = 0; t < LMG_TRACER_SLOTS; t++) {
        lmgTracerSlots[t].startTime = -10;
        lmgTracerSlots[t].hitApplied = true;
        parkFriendTracer(shooters.length + t);
      }
    } else {
      const targX = lmgTarget.unit.curX;
      const targZ = lmgTarget.unit.curZ;

      const aimDx = targX - -2.0;
      const aimDz = targZ - 16.32;
      const aimDy = 1.05 - 4.44;
      const aimDistHoriz = Math.max(0.5, Math.hypot(aimDx, aimDz));
      const targetYaw = Math.atan2(aimDx, aimDz);
      const targetPitch = Math.atan2(-aimDy, aimDistHoriz);

      roofLmgYaw = lerpAngle(roofLmgYaw, targetYaw, 1 - Math.exp(-9 * dt));
      roofLmgPitch = THREE.MathUtils.lerp(roofLmgPitch, targetPitch, 1 - Math.exp(-9 * dt));
      roofMount.rotation.y = roofLmgYaw * 0.65;
      roofGunner.head.rotation.y = roofLmgYaw * 0.35;

      const globalShotId = Math.floor(elapsedSec / LMG_SHOT_INTERVAL);
      const shotSubPhase = (elapsedSec % LMG_SHOT_INTERVAL) / LMG_SHOT_INTERVAL;

      if (globalShotId !== roofLmgLastShot) {
        roofLmgLastShot = globalShotId;
        onRifleShot?.(true);
        spawnWorldShellCasing(
          -2.0 - Math.cos(roofLmgYaw) * 0.16,
          4.48,
          16.32 + Math.sin(roofLmgYaw) * 0.16,
          -Math.cos(roofLmgYaw) * 2.4,
          1.85,
          Math.sin(roofLmgYaw) * 2.4,
          1.25,
        );

        const slot = lmgTracerSlots[globalShotId % LMG_TRACER_SLOTS];
        lmgMuzzleAnchor.getWorldPosition(slot.startPos);
        const rLmgHit = rollFriendlyHit(globalShotId * 6.47 + 2.3, lmgTarget.dist, 0.34, false);
        const rMul = rLmgHit ? 1.0 : 5.8;
        const spreadX = Math.sin(globalShotId * 2.31) * 0.18 * rMul;
        const spreadY = Math.cos(globalShotId * 1.73) * 0.12 * rMul;
        const rTargY = Math.max(0.08, (lmgTarget.unit.curY > 1.5 ? lmgTarget.unit.curY : 1.08) + spreadY);
        slot.endPos.set(targX + spreadX, rTargY, targZ);
        slot.targetKind = lmgTarget.kind;
        slot.targetIdx = lmgTarget.idx;
        slot.startTime = elapsedSec;
        slot.hitApplied = false;
        slot.willHit = rLmgHit;
      }

      const lmgFiringNow = shotSubPhase < 0.52;
      lmgMuzzleMesh.visible = lmgFiringNow;
      if (lmgFiringNow) {
        const strobeScale = 0.88 + (globalShotId % 2) * 0.35;
        lmgMuzzleMesh.scale.set(strobeScale, strobeScale, strobeScale);
        lmgMuzzleAnchor.getWorldPosition(muzzleWorld);
        const flashI = 14.0 * (1 - shotSubPhase / 0.52);
        if (flashI > bestFlashIntensity) {
          bestFlashIntensity = flashI;
          bestFlashX = muzzleWorld.x;
          bestFlashY = muzzleWorld.y;
          bestFlashZ = muzzleWorld.z;
        }
      }

      const recoilKick = Math.sin(shotSubPhase * Math.PI) * 0.05;
      roofLmg.position.z = -recoilKick;
      roofLmgPivot.rotation.set(
        roofLmgPitch - recoilKick * 0.55,
        roofLmgYaw + Math.sin(elapsedSec * 52) * 0.006,
        0,
      );

      for (let t = 0; t < LMG_TRACER_SLOTS; t++) {
        const slot = lmgTracerSlots[t];
        const age = elapsedSec - slot.startTime;
        if (age >= LMG_FLIGHT_TIME * 0.82 && !slot.hitApplied && slot.targetKind !== 'none') {
          slot.hitApplied = true;
          if (slot.willHit) {
            const u = getEnemyUnit(slot.targetKind, slot.targetIdx);
            if (u && u.state === 'alive') {
              damageEnemy(slot.targetKind, slot.targetIdx, 18, u.curX - -2.0, u.curZ - 16.32);
            }
          }
        }
        if (age >= 0 && age < LMG_FLIGHT_TIME) {
          anyTracerVisible = true;
          _dummy.position.lerpVectors(slot.startPos, slot.endPos, age / LMG_FLIGHT_TIME);
          dirScratch.subVectors(slot.endPos, slot.startPos).normalize();
          _dummy.lookAt(
            _dummy.position.x + dirScratch.x,
            _dummy.position.y + dirScratch.y,
            _dummy.position.z + dirScratch.z,
          );
          _dummy.scale.set(1.15, 1.15, 1.35);
          _dummy.updateMatrix();
          const lSlot = shooters.length + t;
          tracerParked[lSlot] = 0;
          tracerDirty = true;
          tracerInst.setMatrixAt(lSlot, _dummy.matrix);
        } else {
          parkFriendTracer(shooters.length + t);
        }
      }
    }

    // =====================================================================
    // 4B. TWO MOUNTED TYPE 73 LIGHT MACHINE GUNS ATOP THE NANJING CITY GATE
    //     (南京城門上兩挺 73 式輕機槍 — once >= 62% built, fire over the Siheyuan!)
    // =====================================================================
    const gateLmgsOnline = nanjingFortress.areGateLmgsOnline();
    for (let nIdx = 0; nIdx < nanjingFortress.gateLmgNests.length; nIdx++) {
      const nest = nanjingFortress.gateLmgNests[nIdx];
      const nestTarget =
        gateLmgsOnline && lmgSupportFire
          ? findNearestLivingEnemy(nest.x, nest.z, true)
          : null;

      if (!gateLmgsOnline || !lmgSupportFire || !nestTarget || nestTarget.dist > 100) {
        nest.muzzleMesh.visible = false;
        nest.lastShot = -1;
        const scanYaw = Math.sin(elapsedSec * 0.48 + nIdx * 1.8) * 0.34;
        nest.yaw = lerpAngle(nest.yaw, scanYaw, 1 - Math.exp(-5 * dt));
        nest.pitch = THREE.MathUtils.lerp(nest.pitch, 0.14, 1 - Math.exp(-5 * dt));
        nest.pivot.rotation.set(nest.pitch, nest.yaw, 0);
        nest.gun.position.z = 0;
        nest.gunnerRig.head.rotation.y = nest.yaw * 0.45;
        nest.gunnerRig.torso.rotation.y = nest.yaw * 0.35;
        for (let t = 0; t < nest.slots.length; t++) {
          nest.slots[t].mesh.visible = false;
          nest.slots[t].startTime = -10;
          nest.slots[t].hitApplied = true;
        }
        continue;
      }

      const targX = nestTarget.unit.curX;
      const targZ = nestTarget.unit.curZ;
      const aimDx = targX - nest.x;
      const aimDz = targZ - nest.z;
      const aimDy = 1.08 - nest.y;
      const aimDistHoriz = Math.max(0.5, Math.hypot(aimDx, aimDz));
      const targetYaw = Math.atan2(aimDx, aimDz);
      const targetPitch = Math.atan2(-aimDy, aimDistHoriz);

      nest.yaw = lerpAngle(nest.yaw, targetYaw, 1 - Math.exp(-9 * dt));
      nest.pitch = THREE.MathUtils.lerp(nest.pitch, targetPitch, 1 - Math.exp(-9 * dt));
      nest.gunnerRig.head.rotation.y = THREE.MathUtils.clamp(nest.yaw * 0.45, -0.55, 0.55);
      nest.gunnerRig.torso.rotation.y = THREE.MathUtils.clamp(nest.yaw * 0.3, -0.4, 0.4);

      const nestInterval = nest.isMaxim ? 0.115 : LMG_SHOT_INTERVAL;
      const gateFireTime = elapsedSec + nIdx * 0.07;
      const gateShotId = Math.floor(gateFireTime / nestInterval);
      const gateSubPhase = (gateFireTime % nestInterval) / nestInterval;

      if (gateShotId !== nest.lastShot) {
        nest.lastShot = gateShotId;
        if (nest.isMaxim || nIdx === 0 || gateShotId % 2 === 0) {
          onRifleShot?.(true);
        }
        const slot = nest.slots[gateShotId % nest.slots.length];
        nest.muzzleAnchor.getWorldPosition(slot.startPos);
        const gLmgHit = rollFriendlyHit(
          gateShotId * 5.93 + nIdx * 17.1,
          nestTarget.dist,
          nest.isMaxim ? 0.4 : 0.32,
          false,
        );
        const gMul = gLmgHit ? 1.0 : 5.4;
        const spreadX = Math.sin(gateShotId * 2.17 + nIdx) * 0.24 * gMul;
        const spreadY = Math.cos(gateShotId * 1.63 + nIdx) * 0.14 * gMul;
        const gTargY = Math.max(0.08, (nestTarget.unit.curY > 1.5 ? nestTarget.unit.curY : 1.08) + spreadY);
        slot.endPos.set(targX + spreadX, gTargY, targZ);
        slot.targetKind = nestTarget.kind;
        slot.targetIdx = nestTarget.idx;
        slot.startTime = elapsedSec;
        slot.hitApplied = false;
        slot.willHit = gLmgHit;
      }

      const gateFiringNow = gateSubPhase < 0.52;
      nest.muzzleMesh.visible = gateFiringNow;
      if (gateFiringNow) {
        const strobeScale = (nest.isMaxim ? 1.18 : 0.9) + (gateShotId % 2) * 0.34;
        nest.muzzleMesh.scale.set(strobeScale, strobeScale, strobeScale);
        nest.muzzleAnchor.getWorldPosition(muzzleWorld);
        const flashI = (nest.isMaxim ? 18.5 : 14.5) * (1 - gateSubPhase / 0.52);
        if (flashI > bestFlashIntensity) {
          bestFlashIntensity = flashI;
          bestFlashX = muzzleWorld.x;
          bestFlashY = muzzleWorld.y;
          bestFlashZ = muzzleWorld.z;
        }
      }

      const recoilKick = Math.sin(gateSubPhase * Math.PI) * (nest.isMaxim ? 0.042 : 0.055);
      nest.gun.position.z = -recoilKick;
      nest.pivot.rotation.set(
        nest.pitch - recoilKick * 0.5,
        nest.yaw + Math.sin(elapsedSec * 56 + nIdx) * 0.006,
        0,
      );

      const GATE_LMG_FLIGHT = 0.24;
      for (let t = 0; t < nest.slots.length; t++) {
        const slot = nest.slots[t];
        const age = elapsedSec - slot.startTime;
        if (age >= GATE_LMG_FLIGHT * 0.82 && !slot.hitApplied && slot.targetKind !== 'none') {
          slot.hitApplied = true;
          if (slot.willHit !== false) {
            const u = getEnemyUnit(slot.targetKind, slot.targetIdx);
            if (u && u.state === 'alive') {
              damageEnemy(slot.targetKind, slot.targetIdx, 18, u.curX - nest.x, u.curZ - nest.z);
            }
          }
        }
        if (age >= 0 && age < GATE_LMG_FLIGHT) {
          slot.mesh.visible = true;
          slot.mesh.position.lerpVectors(slot.startPos, slot.endPos, age / GATE_LMG_FLIGHT);
          dirScratch.subVectors(slot.endPos, slot.startPos).normalize();
          slot.mesh.lookAt(
            slot.mesh.position.x + dirScratch.x,
            slot.mesh.position.y + dirScratch.y,
            slot.mesh.position.z + dirScratch.z,
          );
        } else {
          slot.mesh.visible = false;
        }
      }
    }

    // =====================================================================
    // 5. CONTROLLABLE 82mm MORTAR BATTERY, BALLISTIC SHELLS & LETHAL BLASTS
    // =====================================================================
    // 82mm Mortar fires automatically alongside Field Artillery OR during active defense!
    const mAutoTrack = Boolean(mortarControl?.autoFire && (friendlyArtControl?.enabled || activeDefense));
    let mTargetX = mortarControl ? mortarControl.targetX : -2.5;
    let mTargetZ = mortarControl ? mortarControl.targetZ : 31.5;

    if (chiangStrikeOverrideTimer > 0) {
      mTargetX = chiangStrikeTargetX;
      mTargetZ = chiangStrikeTargetZ;
    } else if (friendlyArtControl?.bombardEnemyCity && friendlyArtControl?.enabled) {
      const cityTgt = southEnemyCity.getBombardmentTarget(Math.floor(elapsedSec * 0.75) + 2);
      mTargetX = cityTgt.x;
      mTargetZ = cityTgt.z;
    } else if (mAutoTrack) {
      const mLive = findNearestLivingEnemy(MORTAR_X, MORTAR_Z, true);
      if (mLive) {
        mTargetX = mLive.unit.curX;
        mTargetZ = mLive.unit.curZ;
      } else if (friendlyArtControl?.enabled) {
        const cityTgt = southEnemyCity.getBombardmentTarget(Math.floor(elapsedSec * 0.6) + 1);
        mTargetX = cityTgt.x;
        mTargetZ = cityTgt.z;
      }
    }

    const mShowReticle = Boolean(mortarControl?.showReticle) && !isOnFire;
    if (mShowReticle) {
      mortarReticle.visible = true;
      mortarReticle.position.set(mTargetX, 0.03, mTargetZ);
      retOuter.rotation.z = elapsedSec * 1.4;
      const rPulse = 0.94 + Math.sin(elapsedSec * 5.0) * 0.08;
      mortarReticle.scale.set(rPulse, 1, rPulse);
    } else {
      mortarReticle.visible = false;
    }

    const mDx = mTargetX - MORTAR_X;
    const mDz = mTargetZ - MORTAR_Z;
    const mGoalYaw = Math.atan2(mDx, mDz);
    const elevDeg = mortarControl ? THREE.MathUtils.clamp(mortarControl.elevationDeg, 45, 78) : 60;
    const mGoalPitch = Math.PI / 2 - (elevDeg * Math.PI) / 180;

    mortarYaw = lerpAngle(mortarYaw, mGoalYaw, 1 - Math.exp(-8 * dt));
    mortarPitch = THREE.MathUtils.lerp(mortarPitch, mGoalPitch, 1 - Math.exp(-8 * dt));

    mortarRecoil = Math.max(0, mortarRecoil - dt * 0.45);
    mortarTurret.rotation.y = mortarYaw;
    mortarElevPivot.rotation.x = mortarPitch - mortarRecoil * 0.14;
    mortarTube.position.y = 0.66 - mortarRecoil * 0.12;

    if (mortarControl && mortarControl.fireNonce > lastSeenFireNonce) {
      const deltaShots = Math.min(3, mortarControl.fireNonce - lastSeenFireNonce);
      lastSeenFireNonce = mortarControl.fireNonce;
      if (!isOnFire) {
        queuedSalvoCount = Math.min(3, queuedSalvoCount + deltaShots);
        if (nextMortarFireTime < elapsedSec) {
          nextMortarFireTime = elapsedSec;
        }
      }
    }

    if (mAutoTrack && queuedSalvoCount === 0 && elapsedSec >= nextAutoBarrageTime) {
      queuedSalvoCount = 1;
      nextMortarFireTime = elapsedSec;
      nextAutoBarrageTime = elapsedSec + 2.35;
    }

    if (queuedSalvoCount > 0 && elapsedSec >= nextMortarFireTime && !isOnFire) {
      queuedSalvoCount -= 1;
      nextMortarFireTime = elapsedSec + 0.28;
      mortarRecoil = 1.0;
      mortarMuzzleBlastAge = 0;

      const sSlot = mortarShells[nextShellSlot % MAX_MORTAR_SHELLS];
      nextShellSlot += 1;
      mortarMuzzleAnchor.getWorldPosition(sSlot.startPos);
      const jitterX = queuedSalvoCount > 0 ? Math.sin(elapsedSec * 19) * 0.75 : 0;
      const jitterZ = queuedSalvoCount > 0 ? Math.cos(elapsedSec * 23) * 0.75 : 0;
      sSlot.endPos.set(mTargetX + jitterX, 0.08, mTargetZ + jitterZ);

      const hDist = Math.hypot(sSlot.endPos.x - sSlot.startPos.x, sSlot.endPos.z - sSlot.startPos.z);
      const elevNorm = (elevDeg - 45) / 33;
      sSlot.flightDur = THREE.MathUtils.clamp(0.95 + hDist * 0.036 + elevNorm * 0.45, 0.95, 2.35);
      sSlot.peakExtra = 5.8 + hDist * 0.24 + elevNorm * 4.5;
      sSlot.startTime = elapsedSec;
      sSlot.active = true;
      sSlot.mesh.visible = true;

      onMortarFire?.();
    }

    mortarMuzzleBlastAge += dt;
    mortarBlastMesh.visible = mortarMuzzleBlastAge < 0.14;
    if (mortarBlastMesh.visible) {
      const bScale = 1.25 - (mortarMuzzleBlastAge / 0.14) * 0.7;
      mortarBlastMesh.scale.set(bScale, bScale, bScale);
      mortarMuzzleAnchor.getWorldPosition(mortarMuzzleWorld);
      const mFlashI = 14.0 * (1 - mortarMuzzleBlastAge / 0.14);
      if (mFlashI > bestFlashIntensity) {
        bestFlashIntensity = mFlashI;
        bestFlashX = mortarMuzzleWorld.x;
        bestFlashY = mortarMuzzleWorld.y;
        bestFlashZ = mortarMuzzleWorld.z;
      }
    }

    if (mortarRecoil > 0.1) {
      mortarLoader.leftArm.rotation.x = -1.65;
      mortarLoader.leftForearm.rotation.x = -0.8;
      mortarLoader.torso.rotation.x = 0.34;
      mortarGunner.torso.rotation.x = 0.38;
    } else {
      const loadWave = Math.sin(elapsedSec * 2.8) * 0.12;
      mortarLoader.leftArm.rotation.x = -0.95 + loadWave;
      mortarLoader.leftForearm.rotation.x = -0.55;
      mortarLoader.torso.rotation.x = 0.18;
      mortarGunner.torso.rotation.x = 0.25;
    }

    for (let i = 0; i < MAX_MORTAR_SHELLS; i++) {
      const sh = mortarShells[i];
      if (!sh.active) continue;
      const age = elapsedSec - sh.startTime;
      const u = age / sh.flightDur;
      if (u >= 1.0) {
        sh.active = false;
        sh.mesh.visible = false;

        const bSlot = mortarBlasts[nextBlastSlot % MAX_BLAST_SLOTS];
        nextBlastSlot += 1;
        bSlot.active = true;
        bSlot.startTime = elapsedSec;
        bSlot.root.position.set(sh.endPos.x, 0.04, sh.endPos.z);
        bSlot.root.visible = true;

        // LETHAL 6.4m MORTAR BLAST RADIUS: Balanced parity against raiders, camp guards, tanks & IJA elite
        const BLAST_R = 6.4;
        for (let r = 0; r < intruders.length; r++) {
          const e = intruders[r];
          if (!e.rig.root.visible || e.state !== 'alive') continue;
          const bdx = e.curX - sh.endPos.x;
          const bdz = e.curZ - sh.endPos.z;
          const d = Math.hypot(bdx, bdz);
          if (d < BLAST_R) {
            const pwr = 1 - d / (BLAST_R + 0.6);
            damageEnemy('raider', r, Math.round(135 * pwr), bdx || 0.2, bdz || 0.5, pwr);
          }
        }
        for (let g = 0; g < campGuards.length; g++) {
          const e = campGuards[g];
          if (!e.rig.root.visible || e.state !== 'alive') continue;
          const bdx = e.curX - sh.endPos.x;
          const bdz = e.curZ - sh.endPos.z;
          const d = Math.hypot(bdx, bdz);
          if (d < BLAST_R) {
            const pwr = 1 - d / (BLAST_R + 0.6);
            damageEnemy('guard', g, Math.round(135 * pwr), bdx || 0.2, bdz || 0.5, pwr);
          }
        }
        for (let l = 0; l < enemyLmgGunners.length; l++) {
          const e = enemyLmgGunners[l];
          if (!e.rig.root.visible || e.state !== 'alive') continue;
          const bdx = e.curX - sh.endPos.x;
          const bdz = e.curZ - sh.endPos.z;
          const d = Math.hypot(bdx, bdz);
          if (d < BLAST_R) {
            const pwr = 1 - d / (BLAST_R + 0.6);
            damageEnemy('lmg', l, Math.round(135 * pwr), bdx || 0.2, bdz || 0.5, pwr);
          }
        }
        for (let c = 0; c < enemyArtCrew.length; c++) {
          const e = enemyArtCrew[c];
          if (!e.rig.root.visible || e.state !== 'alive') continue;
          const bdx = e.curX - sh.endPos.x;
          const bdz = e.curZ - sh.endPos.z;
          const d = Math.hypot(bdx, bdz);
          if (d < BLAST_R) {
            const pwr = 1 - d / (BLAST_R + 0.6);
            damageEnemy('artcrew', c, Math.round(135 * pwr), bdx || 0.2, bdz || 0.5, pwr);
          }
        }
        enemyKills += enemyTankCompany.damageTanksInRadius(
          sh.endPos.x,
          sh.endPos.z,
          BLAST_R + 1.0,
          130,
        );
        enemyKills += ijaEliteCompany.damageUnitsInRadius(
          sh.endPos.x,
          sh.endPos.z,
          BLAST_R + 0.6,
          135,
          1.3,
        );
        enemyKills += enemyAirNavySystem.damageShipsInRadius(
          sh.endPos.x,
          sh.endPos.z,
          BLAST_R + 2.6,
          155,
        );
        if (sh.endPos.z <= njGateZ + 7.5 && Math.abs(sh.endPos.x - -1.5) <= 23.0) {
          nanjingFortress.registerBombImpact(sh.endPos.x, sh.endPos.z, BLAST_R, 0.14, true);
        }
        southEnemyCity.registerBombImpact(sh.endPos.x, sh.endPos.z, BLAST_R + 1.2, 0.22, true);

        onMortarImpact?.();
        continue;
      }

      const px = THREE.MathUtils.lerp(sh.startPos.x, sh.endPos.x, u);
      const pz = THREE.MathUtils.lerp(sh.startPos.z, sh.endPos.z, u);
      const py =
        THREE.MathUtils.lerp(sh.startPos.y, sh.endPos.y, u) + 4 * sh.peakExtra * u * (1 - u);
      sh.mesh.position.set(px, py, pz);

      const dxdt = sh.endPos.x - sh.startPos.x;
      const dzdt = sh.endPos.z - sh.startPos.z;
      const dydt = sh.endPos.y - sh.startPos.y + 4 * sh.peakExtra * (1 - 2 * u);
      mortarTanScratch.set(dxdt, dydt, dzdt).normalize();
      sh.mesh.lookAt(
        px + mortarTanScratch.x,
        py + mortarTanScratch.y,
        pz + mortarTanScratch.z,
      );
    }

    for (let i = 0; i < MAX_BLAST_SLOTS; i++) {
      const bl = mortarBlasts[i];
      if (!bl.active) continue;
      const age = elapsedSec - bl.startTime;
      if (age >= 1.1) {
        bl.active = false;
        bl.root.visible = false;
        continue;
      }

      if (age < 0.48) {
        bl.fireball.visible = true;
        const fu = age / 0.48;
        const fScale = 0.4 + Math.sin(fu * Math.PI * 0.65) * 1.9;
        bl.fireball.scale.setScalar(fScale);
        bl.fireMat.opacity = Math.max(0, 0.95 * (1 - fu));

        if (age < 0.22) {
          const eFlash = 18.0 * (1 - age / 0.22);
          if (eFlash > bestFlashIntensity) {
            bestFlashIntensity = eFlash;
            bestFlashX = bl.root.position.x;
            bestFlashY = 1.4;
            bestFlashZ = bl.root.position.z;
          }
        }
      } else {
        bl.fireball.visible = false;
      }

      if (age < 0.55) {
        bl.shockRing.visible = true;
        const su = age / 0.55;
        bl.shockRing.scale.setScalar(0.5 + su * 3.4);
        bl.shockMat.opacity = 0.85 * (1 - su);
      } else {
        bl.shockRing.visible = false;
      }

      const smU = age / 1.1;
      bl.smokeMat.opacity = 0.68 * (1 - smU * smU);
      for (let p = 0; p < bl.smokePuffs.length; p++) {
        const puff = bl.smokePuffs[p];
        puff.position.y = 0.6 + p * 0.3 + smU * (2.6 + p * 0.55);
        puff.scale.setScalar(0.75 + smU * 1.65);
      }
    }

    // 6. Update Flying Blood Droplets (zero GC; skip already-parked inactive slots)
    let anyBloodDrops = false;
    let bloodDropsDirty = false;
    for (let i = 0; i < MAX_BLOOD_DROPS; i++) {
      const bd = bloodDrops[i];
      if (!bd.active) {
        if (!bd.parked) {
          _dummy.position.set(0, -100, 0);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          bloodBurstInst.setMatrixAt(i, _dummy.matrix);
          bd.parked = true;
          bloodDropsDirty = true;
        }
        continue;
      }
      bd.age += dt;
      if (bd.age >= bd.maxAge || bd.y < 0.02) {
        bd.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        bloodBurstInst.setMatrixAt(i, _dummy.matrix);
        bd.parked = true;
        bloodDropsDirty = true;
        continue;
      }
      bd.parked = false;
      anyBloodDrops = true;
      bloodDropsDirty = true;
      bd.vy -= 12.2 * dt;
      bd.x += bd.vx * dt;
      bd.y += bd.vy * dt;
      bd.z += bd.vz * dt;
      const s = 1 - bd.age / bd.maxAge;
      _dummy.position.set(bd.x, bd.y, bd.z);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.setScalar(Math.max(0.25, s));
      _dummy.updateMatrix();
      bloodBurstInst.setMatrixAt(i, _dummy.matrix);
    }
    bloodBurstInst.visible = anyBloodDrops;
    if (bloodDropsDirty) {
      bloodBurstInst.instanceMatrix.needsUpdate = true;
    }

    // 7. Update Ground Blood Pools (zero GC; skip already-parked inactive slots)
    let anyBloodPools = false;
    let bloodPoolsDirty = false;
    for (let i = 0; i < MAX_BLOOD_POOLS; i++) {
      const bp = bloodPools[i];
      if (!bp.active) {
        if (!bp.parked) {
          _dummy.position.set(0, -100, 0);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          bloodPoolInst.setMatrixAt(i, _dummy.matrix);
          bp.parked = true;
          bloodPoolsDirty = true;
        }
        continue;
      }
      bp.age += dt;
      if (bp.fading) {
        bp.fadeT += dt * 1.3;
        if (bp.fadeT >= 1) {
          bp.active = false;
          _dummy.position.set(0, -100, 0);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          bloodPoolInst.setMatrixAt(i, _dummy.matrix);
          bp.parked = true;
          bloodPoolsDirty = true;
          continue;
        }
      }
      bp.parked = false;
      anyBloodPools = true;
      bloodPoolsDirty = true;
      const grow = Math.min(1, bp.age / 1.1);
      const shrink = bp.fading ? Math.max(0.01, 1 - bp.fadeT) : 1;
      const sc = (0.28 + grow * 0.85) * shrink;
      _dummy.position.set(bp.x, 0.034, bp.z);
      _dummy.rotation.set(0, i * 1.1, 0);
      _dummy.scale.set(sc, 1, sc * 0.86);
      _dummy.updateMatrix();
      bloodPoolInst.setMatrixAt(i, _dummy.matrix);
    }
    bloodPoolInst.visible = anyBloodPools;
    if (bloodPoolsDirty) {
      bloodPoolInst.instanceMatrix.needsUpdate = true;
    }

    // 8. Update Floating Mini Health Bars ONLY for wounded living units
    let barSlot = 0;
    const pushHpBar = (
      x: number,
      y: number,
      z: number,
      hpFrac: number,
      isFriendly: boolean,
      widthScale = 1.0,
    ) => {
      if (barSlot >= MAX_HP_BARS) return;
      const f = THREE.MathUtils.clamp(hpFrac, 0.04, 1);
      _dummy.position.set(x, y + 2.08, z);
      _dummy.rotation.set(0, cameraYaw, 0);
      _dummy.scale.set(widthScale, 1, 1);
      _dummy.updateMatrix();
      hpBgInst.setMatrixAt(barSlot, _dummy.matrix);

      const shift = (f - 1) * 0.28 * widthScale;
      _dummy.position.set(
        x + Math.cos(cameraYaw) * shift,
        y + 2.08,
        z - Math.sin(cameraYaw) * shift,
      );
      _dummy.rotation.set(0, cameraYaw, 0);
      _dummy.scale.set(f * widthScale, 1, 1);
      _dummy.updateMatrix();
      hpFillInst.setMatrixAt(barSlot, _dummy.matrix);
      hpFillInst.setColorAt(barSlot, isFriendly ? _hpFriendlyColor : _hpEnemyColor);
      barSlot += 1;
    };

    let enemiesAlive = 0;
    for (let i = 0; i < intruders.length; i++) {
      const e = intruders[i];
      if (e.rig.root.visible && e.state === 'alive') {
        enemiesAlive += 1;
        if (e.hp < e.maxHp) pushHpBar(e.curX, e.curY, e.curZ, e.hp / e.maxHp, false);
      }
    }
    for (let g = 0; g < campGuards.length; g++) {
      const e = campGuards[g];
      if (e.rig.root.visible && e.state === 'alive') {
        enemiesAlive += 1;
        if (e.hp < e.maxHp) pushHpBar(e.curX, e.curY, e.curZ, e.hp / e.maxHp, false);
      }
    }
    for (let l = 0; l < enemyLmgGunners.length; l++) {
      const e = enemyLmgGunners[l];
      if (e.rig.root.visible && e.state === 'alive') {
        enemiesAlive += 1;
        if (e.hp < e.maxHp) pushHpBar(e.curX, e.curY - 0.14, e.curZ, e.hp / e.maxHp, false);
      }
    }
    for (let c = 0; c < enemyArtCrew.length; c++) {
      const e = enemyArtCrew[c];
      if (e.rig.root.visible && e.state === 'alive') {
        enemiesAlive += 1;
        if (e.hp < e.maxHp) pushHpBar(e.curX, e.curY, e.curZ, e.hp / e.maxHp, false);
      }
    }
    enemiesAlive += enemyTanksAlive + ijaAlive;
    const tankUnits = enemyTankCompany.getTankUnits();
    for (let tk = 0; tk < tankUnits.length; tk++) {
      const tu = tankUnits[tk];
      if (tu.alive && tu.hp < tu.maxHp) {
        pushHpBar(tu.x, tu.y + 0.55, tu.z, tu.hp / tu.maxHp, false);
      }
    }
    const ijaHpUnits = ijaEliteCompany.getUnitInfos();
    for (let ij = 0; ij < ijaHpUnits.length; ij++) {
      const iu = ijaHpUnits[ij];
      if (iu.alive && iu.hp < iu.maxHp) {
        pushHpBar(iu.x, iu.y, iu.z, iu.hp / iu.maxHp, false);
      }
    }
    let regularsAlive = 0;
    for (let r = 0; r < regularTroops.length; r++) {
      const s = regularTroops[r];
      if (s.rig.root.visible && s.state === 'alive') {
        regularsAlive += 1;
        if (s.hp < s.maxHp) pushHpBar(s.curX, s.curY, s.curZ, s.hp / s.maxHp, true, s.curY >= 4.0 ? 1.35 : 1.0);
      }
    }
    const policeHpUnits = policeCompany.getUnitInfos();
    for (let p = 0; p < policeHpUnits.length; p++) {
      const pu = policeHpUnits[p];
      if (pu.alive && pu.hp < pu.maxHp) {
        pushHpBar(pu.x, pu.y, pu.z, pu.hp / pu.maxHp, true, pu.y >= 4.0 ? 1.35 : 1.0);
      }
    }

    const anyHpBars = barSlot > 0;
    hpBgInst.visible = anyHpBars;
    hpFillInst.visible = anyHpBars;
    if (barSlot < prevHpBarSlot) {
      _dummy.position.set(0, -100, 0);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      for (let b = barSlot; b < prevHpBarSlot; b++) {
        hpBgInst.setMatrixAt(b, _dummy.matrix);
        hpFillInst.setMatrixAt(b, _dummy.matrix);
      }
    }
    if (anyHpBars || prevHpBarSlot > 0) {
      hpBgInst.instanceMatrix.needsUpdate = true;
      hpFillInst.instanceMatrix.needsUpdate = true;
      if (anyHpBars && hpFillInst.instanceColor) hpFillInst.instanceColor.needsUpdate = true;
    }
    prevHpBarSlot = barSlot;

    if (onCombatStats && elapsedSec - lastStatsReportTime >= 0.28) {
      let damagedBuildings = 0;
      let totalIntegrity = 0;
      for (let b = 0; b < buildingStates.length; b++) {
        const bs = buildingStates[b];
        if (bs.damage > 0.02 || bs.fireIntensity > 0.02) damagedBuildings += 1;
        totalIntegrity += Math.max(0, 1 - bs.damage);
      }
      const buildingIntegrityPct =
        buildingStates.length > 0
          ? Math.round((totalIntegrity / buildingStates.length) * 100)
          : 100;
      const repairingActive = damagedBuildings > 0;
      const fortifyPct = Math.round(fortifyProgress * 100);
      const armedMines = landmineSystem.getArmedCount();
      const totalMines = landmineSystem.getTotalCount();
      const nanjingPct = Math.round(nanjingProgress * 100);
      const nanjingIntegrityPct = Math.round(nanjingFortress.getCityIntegrity() * 100);
      const nanjingRuinedZones = nanjingFortress.getRuinedZoneCount();
      const southCityIntegrityPct = Math.round(southEnemyCity.getCityIntegrity() * 100);
      const southCityRuinedZones = southEnemyCity.getRuinedSectorCount();
      const airbasePct = Math.round(airbaseProgress * 100);
      const hospStatus = fieldHospital.getHospitalStatus();
      const key = `${enemyKills}|${friendlyLosses}|${enemiesAlive}|${regularsAlive}|${damagedBuildings}|${buildingIntegrityPct}|${repairingActive ? 1 : 0}|${fortifyPct}|${armedMines}|${nanjingPct}|${nanjingIntegrityPct}|${nanjingRuinedZones}|${southCityIntegrityPct}|${southCityRuinedZones}|${gateLmgsOnline ? 1 : 0}|${airbasePct}|${bombersReady ? 1 : 0}|${bombersAirborne}|${enemyTanksAlive}|${policeAlive}|${ijaAlive}|${hospitalRescues}|${hospStatus.activeMedics}|${hospStatus.carryingCount}|${hospStatus.treatingCount}|${hospStatus.revivalCount}|${nanjingCivilians}|${enemyShipsAlive}|${enemyPlanesActive}`;
      if (key !== lastReportedKey) {
        lastReportedKey = key;
        lastStatsReportTime = elapsedSec;
        onCombatStats({
          enemyKills,
          friendlyLosses,
          enemiesAlive,
          regularsAlive,
          damagedBuildings,
          buildingIntegrityPct,
          repairingActive,
          fortifyPct,
          nanjingPct,
          nanjingIntegrityPct,
          nanjingRuinedZones,
          southCityIntegrityPct,
          southCityRuinedZones,
          gateLmgsOnline,
          airbasePct,
          bombersReady,
          bombersAirborne,
          enemyTanksAlive,
          policeAlive,
          ijaAlive,
          hospitalRescues,
          hospitalActiveMedics: hospStatus.activeMedics,
          hospitalCarrying: hospStatus.carryingCount,
          hospitalTreating: hospStatus.treatingCount,
          hospitalRevivals: hospStatus.revivalCount,
          nanjingCivilians,
          plantedLadders: ijaEliteCompany.getPlantedLadderCount(),
          armedMines,
          totalMines,
          enemyShipsAlive,
          enemyPlanesActive,
        });
      }
    }

    // Advance world-space spinning brass shell casings with gravity & realistic ground bounce!
    for (let ws = 0; ws < MAX_WORLD_SHELLS; ws++) {
      const sh = worldShells[ws];
      if (!sh.active) continue;
      sh.age += dt;
      if (sh.age >= sh.maxAge) {
        sh.active = false;
        sh.mesh.visible = false;
        continue;
      }
      if (!sh.bounced || sh.mesh.position.y > 0.032 || Math.abs(sh.vy) > 0.08) {
        sh.vy -= 12.8 * dt;
        sh.mesh.position.x += sh.vx * dt;
        sh.mesh.position.y += sh.vy * dt;
        sh.mesh.position.z += sh.vz * dt;
        sh.mesh.rotation.x += sh.rx * dt;
        sh.mesh.rotation.y += sh.ry * dt;
        sh.mesh.rotation.z += sh.rz * dt;
        if (sh.mesh.position.y <= 0.03) {
          sh.mesh.position.y = 0.03;
          sh.bounced = true;
          sh.vy = Math.abs(sh.vy) > 0.55 ? -sh.vy * 0.42 : 0;
          sh.vx *= 0.45;
          sh.vz *= 0.45;
          sh.rx *= 0.4;
          sh.ry *= 0.4;
          sh.rz *= 0.4;
        }
      }
    }

    lastBestFlashIntensity = bestFlashIntensity;
    tracerInst.visible = anyTracerVisible;
    if (tracerDirty) {
      tracerInst.instanceMatrix.needsUpdate = true;
    }
  };

  return {
    group,
    update,
    applyHarvestSupply: (yieldJin: number) => {
      const healAmt = Math.max(18, Math.round(yieldJin * 0.45));
      for (let i = 0; i < shooters.length; i++) {
        const s = shooters[i];
        if (s.state === 'alive' && s.rig.root.visible) {
          s.hp = Math.min(s.maxHp, s.hp + healAmt);
        }
      }
      for (let p = 0; p < 36; p++) {
        policeCompany.healUnit(p, healAmt, false);
      }
      chiangAuraBuffTimer = Math.max(chiangAuraBuffTimer, 6.0);
    },
    getChiangPosition: (out: THREE.Vector3) => {
      out.set(chiangX, chiangY, chiangZ);
    },
    getChiangPose: (out) => {
      out.x = chiangX;
      out.y = chiangY;
      out.z = chiangZ;
      out.yaw = chiangYaw;
      out.moving = chiangLastMoving;
      out.sprinting = chiangLastSprinting;
      out.firing = chiangFlashTimer > 0;
      out.rallying = chiangRallyAnimTimer > 0;
      out.shotSeq = chiangShotSeq;
      nanjingFortress.getShoeShopWorldPos(targetWorld);
      const dsx = chiangX - targetWorld.x;
      const dsz = chiangZ - targetWorld.z;
      out.nearShoeShop = chiangY < 1.8 && dsx * dsx + dsz * dsz <= 3.8 * 3.8;
      nanjingFortress.getWeaponShopWorldPos(targetWorld);
      const dwx = chiangX - targetWorld.x;
      const dwz = chiangZ - targetWorld.z;
      out.nearWeaponShop = chiangY < 1.8 && dwx * dwx + dwz * dwz <= 3.8 * 3.8;
    },
    getChiangCrosshairState: (out) => {
      out.onEnemy = chiangCrosshairOnEnemy;
      out.hitSeq = chiangHitSeq;
      out.headshot = chiangLastHeadshot;
      out.friendlyFireSeq = chiangFfSeq;
    },
    getArmySquadPosition: (out: THREE.Vector3) => {
      out.set(squadCtrlX, 0.02, squadCtrlZ);
    },
    getPoliceCompanyPosition: (out: THREE.Vector3) => {
      policeCompany.getCompanyPosition(out);
    },
    getNanjingGateTargets: () => nanjingFortress.gateDoorTargets,
    findNearestMarketEnemy: (fromX: number, fromZ: number) => {
      const found = findNearestLivingEnemy(fromX, fromZ, true);
      if (!found || found.kind === 'none') return null;
      return {
        kind: found.kind,
        idx: found.idx,
        x: found.unit.curX,
        y: found.unit.curY,
        z: found.unit.curZ,
        dist: found.dist,
      };
    },
    damageEnemySupport: (kind, idx, dmg, dirX, dirZ) => {
      damageEnemy(kind, idx, dmg, dirX, dirZ);
    },
    getWorldColliders: () => worldColliders,
    getWorldColliderCount: () => latestWorldColliderCount,
    getFxLight: (out: FxLightOut) => {
      nanjingFortress.getFxLight(_njFxScratch);
      let bestInt = lastBestFlashIntensity;
      let bx = bestFlashX;
      let by = bestFlashY;
      let bz = bestFlashZ;
      let bColor = 0xffb84d;
      let bDist = 22;
      if (bldgFireIntensity > bestInt) {
        bestInt = bldgFireIntensity;
        bx = bldgFireX;
        by = bldgFireY;
        bz = bldgFireZ;
        bColor = 0xff6b1a;
        bDist = 28;
      }
      if (_njFxScratch.active && _njFxScratch.intensity > bestInt) {
        bestInt = _njFxScratch.intensity;
        bx = _njFxScratch.x;
        by = _njFxScratch.y;
        bz = _njFxScratch.z;
        bColor = _njFxScratch.color;
        bDist = _njFxScratch.distance;
      }
      out.active = bestInt > 0.01;
      out.intensity = bestInt;
      out.x = bx;
      out.y = by;
      out.z = bz;
      out.color = bColor;
      out.distance = bDist;
    },
    postOptimizeMerge: () => {
      for (let t = 0; t < watchTowerGroups.length; t++) {
        mergeStaticMeshesByMaterial(watchTowerGroups[t], {
          freezeMatrices: true,
          bakeFlatColors: true,
          trackGeo,
        });
      }
      mergeStaticMeshesByMaterial(garrison, {
        skip: new Set<THREE.Object3D>([flagMesh, nraFlagMesh]),
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(roofNest, {
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(roofLmg, {
        skip: new Set<THREE.Object3D>([lmgMuzzleAnchor, lmgMuzzleMesh]),
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(mortarElevPivot, {
        skip: new Set<THREE.Object3D>([mortarMuzzleAnchor, mortarBlastMesh]),
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(mortarTurret, {
        skip: new Set<THREE.Object3D>([mortarElevPivot, mortarGunner.root, mortarLoader.root]),
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(mortarPit, {
        skip: new Set<THREE.Object3D>([mortarTurret]),
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      for (let n = 0; n < enemyLmgNests.length; n++) {
        const nest = enemyLmgNests[n];
        const nestParent = nest.pivot.parent;
        mergeStaticMeshesByMaterial(nest.pivot, {
          skip: new Set<THREE.Object3D>([nest.muzzleAnchor, nest.muzzleMesh]),
          freezeMatrices: true,
          bakeFlatColors: true,
          trackGeo,
        });
        if (nestParent) {
          mergeStaticMeshesByMaterial(nestParent, {
            skip: new Set<THREE.Object3D>([nest.pivot]),
            freezeMatrices: true,
            bakeFlatColors: true,
            trackGeo,
          });
        }
      }
      for (let g = 0; g < enemyFieldGuns.length; g++) {
        const gun = enemyFieldGuns[g];
        const barrelGroup = gun.muzzleFlash.parent;
        mergeStaticMeshesByMaterial(gun.root, {
          skip: new Set<THREE.Object3D>([gun.elevPivot, gun.gunner.root, gun.loader.root]),
          bakeFlatColors: true,
          trackGeo,
        });
        if (barrelGroup) {
          mergeStaticMeshesByMaterial(barrelGroup, {
            skip: new Set<THREE.Object3D>([gun.muzzleFlash]),
            bakeFlatColors: true,
            trackGeo,
          });
        }
      }
      for (let g = 0; g < friendlyFieldGuns.length; g++) {
        const gun = friendlyFieldGuns[g];
        mergeStaticMeshesByMaterial(gun.root, {
          skip: new Set<THREE.Object3D>([gun.elevPivot, gun.emplacementGroup, gun.gunner.root, gun.loader.root]),
          bakeFlatColors: true,
          trackGeo,
        });
        mergeStaticMeshesByMaterial(gun.emplacementGroup, {
          bakeFlatColors: true,
          trackGeo,
        });
        mergeStaticMeshesByMaterial(gun.barrelGroup, {
          skip: new Set<THREE.Object3D>([gun.muzzleFlash]),
          bakeFlatColors: true,
          trackGeo,
        });
      }
      nanjingFortress.postOptimizeMerge();
      southEnemyCity.postOptimizeMerge();
      enemyTankCompany.postOptimizeMerge();
      enemyAirNavySystem.postOptimizeMerge();
      navyAndWhampoa.postOptimizeMerge();
      fieldHospital.postOptimizeMerge();
      airbaseSystem.postOptimizeMerge();
      landmineSystem.postOptimizeMerge();
    },
    syncDynamicMatrices: () => {
      if (chiang.rallyWaveRing.visible) {
        chiang.rallyWaveRing.updateMatrixWorld(false);
      }
      for (let cb = 0; cb < chiang.tracerBolts.length; cb++) {
        if (chiang.tracerBolts[cb].active) {
          chiang.tracerBolts[cb].mesh.updateMatrixWorld(false);
        }
      }
      for (let cs = 0; cs < chiang.impactSparks.length; cs++) {
        if (chiang.impactSparks[cs].active) {
          chiang.impactSparks[cs].mesh.updateMatrixWorld(false);
        }
      }
      for (let ws = 0; ws < MAX_WORLD_SHELLS; ws++) {
        if (worldShells[ws].active) {
          worldShells[ws].mesh.updateMatrixWorld(false);
        }
      }
      for (let mb = 0; mb < MAX_MOLOTOV_BOTTLES; mb++) {
        const bottle = molotovProjectiles[mb];
        if (!bottle.active) continue;
        bottle.root.updateMatrixWorld(true);
        for (let t = 0; t < bottle.trailMeshes.length; t++) {
          if (bottle.trailMeshes[t].visible) {
            bottle.trailMeshes[t].updateMatrixWorld(false);
          }
        }
      }
      for (let mp = 0; mp < MAX_MOLOTOV_POOLS; mp++) {
        if (molotovPools[mp].active) {
          molotovPools[mp].root.updateMatrixWorld(true);
        }
      }
      roofLmgPivot.updateMatrixWorld(true);
      mortarTurret.updateMatrixWorld(false);
      mortarElevPivot.updateMatrixWorld(true);
      if (mortarReticle.visible) mortarReticle.updateMatrixWorld(true);
      if (friendlyArtReticle.visible) friendlyArtReticle.updateMatrixWorld(true);
      for (let i = 0; i < MAX_MORTAR_SHELLS; i++) {
        if (mortarShells[i].active) mortarShells[i].mesh.updateMatrixWorld(false);
      }
      for (let i = 0; i < MAX_BLAST_SLOTS; i++) {
        if (mortarBlasts[i].active) mortarBlasts[i].root.updateMatrixWorld(true);
      }
      if (rallyMarker.visible) rallyMarker.updateMatrixWorld(true);
      if (enemyTargetMarker.visible) enemyTargetMarker.updateMatrixWorld(true);
      flagMesh.updateMatrixWorld(false);
      nraFlagMesh.updateMatrixWorld(false);
      for (let n = 0; n < enemyLmgNests.length; n++) {
        enemyLmgNests[n].pivot.updateMatrixWorld(true);
      }
      for (let g = 0; g < enemyFieldGuns.length; g++) {
        const gun = enemyFieldGuns[g];
        gun.root.updateMatrixWorld(false);
        gun.elevPivot.updateMatrixWorld(true);
        for (let s = 0; s < gun.shells.length; s++) {
          if (gun.shells[s].active) gun.shells[s].mesh.updateMatrixWorld(false);
        }
      }
      for (let g = 0; g < friendlyFieldGuns.length; g++) {
        const gun = friendlyFieldGuns[g];
        gun.root.updateMatrixWorld(false);
        gun.elevPivot.updateMatrixWorld(true);
        gun.emplacementGroup.updateMatrixWorld(false);
        if (gun.shell.active) gun.shell.mesh.updateMatrixWorld(false);
      }

      nanjingFortress.syncDynamicMatrices();
      southEnemyCity.syncDynamicMatrices();
      landmineSystem.syncDynamicMatrices();
      airbaseSystem.syncDynamicMatrices();
      policeCompany.syncDynamicMatrices();
      ijaEliteCompany.syncDynamicMatrices();
      fieldHospital.syncDynamicMatrices();
      navyAndWhampoa.syncDynamicMatrices();
      enemyTankCompany.syncDynamicMatrices();
      enemyAirNavySystem.syncDynamicMatrices();
    },
    dispose: () => {
      nanjingFortress.dispose();
      southEnemyCity.dispose();
      landmineSystem.dispose();
      navyAndWhampoa.dispose();
      airbaseSystem.dispose();
      enemyTankCompany.dispose();
      enemyAirNavySystem.dispose();
      policeCompany.dispose();
      ijaEliteCompany.dispose();
      fieldHospital.dispose();
      customTextures.forEach((t) => t.dispose());
      geometries.forEach((g) => g.dispose());
      customMaterials.forEach((m) => m.dispose());
    },
  };
}
