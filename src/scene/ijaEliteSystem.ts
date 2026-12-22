import * as THREE from 'three';
import {
  BulletRaycastHit,
  computeMoatBridgeWaypoint,
  raycastWorldWalls,
  resolveCircleVsWorld,
  sampleMoatBridgeFloorY,
  WorldColliderBox,
  XZOut,
} from './collisionPhysics';
import { CraftsmanRig, createCraftsman } from './constructionCrew';
import { attachPatrolFlashlight } from './flashlightHelper';
import { SiheyuanMaterials } from './materials';
import { mergeStaticMeshesByMaterial, optimizeCraftsmanRig } from './meshOptimizer';
import {
  createEnemyRagdollState,
  type EnemyRagdollState,
  initEnemyRagdoll,
  resetEnemyRagdoll,
  stepEnemyRagdoll,
} from './ragdollPhysics';

export type IjaEnemyOrder = 'standby' | 'assault' | 'defense' | 'surge';
export type IjaRole =
  | 'officer'
  | 'lmg'
  | 'mortar'
  | 'rifle'
  | 'german_officer'
  | 'german_mg42'
  | 'german_rocket'
  | 'german_storm'
  | 'italian_officer'
  | 'italian_bersaglieri'
  | 'italian_breda'
  | 'italian_rifle';

export interface IjaUnitRenderInfo {
  x: number;
  y: number;
  z: number;
  hp: number;
  maxHp: number;
  alive: boolean;
}

export interface IjaTargetHit {
  kind: 'regular' | 'police';
  idx: number;
  x: number;
  z: number;
  dist: number;
}

export interface IjaNearestAlive {
  idx: number;
  x: number;
  z: number;
  dist: number;
}

export interface IjaEliteCompanyHandle {
  group: THREE.Group;
  getAliveCount: () => number;
  getTotalCount: () => number;
  getUnitInfos: () => IjaUnitRenderInfo[];
  findNearestAliveUnit: (fromX: number, fromZ: number) => IjaNearestAlive | null;
  damageUnit: (
    idx: number,
    dmg: number,
    dirX: number,
    dirZ: number,
    blastPower?: number,
    isHeadshot?: boolean,
  ) => boolean;
  damageUnitsInRadius: (
    impactX: number,
    impactZ: number,
    radius: number,
    baseDamage: number,
    blastPower?: number,
  ) => number;
  respawnAll: () => void;
  syncDynamicMatrices: () => void;
  update: (
    elapsedSec: number,
    deltaSec: number,
    activeDefense: boolean,
    enemyOrder: IjaEnemyOrder,
    ijaAttack: boolean,
    enemyTargetPoint: { x: number; z: number } | null,
    isOnFire: boolean,
    findNearestFriendly: (fromX: number, fromZ: number) => IjaTargetHit | null,
    onDealDirectDamage: (
      kind: 'regular' | 'police',
      idx: number,
      dmg: number,
      dirX: number,
      dirZ: number,
    ) => void,
    onGrenadeImpact: (impactX: number, impactZ: number, blastRadius: number, dmg: number) => void,
    onEnemyShot?: (isAuto?: boolean) => void,
    onMortarBlast?: () => void,
    nightFlashlightOn?: boolean,
    nanjingGateZ?: number,
    nanjingProgress?: number,
    worldColliders?: WorldColliderBox[],
    worldColliderCount?: number,
    onGateSiegeHit?: (dmg: number) => void,
  ) => void;
  getPlantedLadderCount: () => number;
  dispose: () => void;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/**
 * Procedural regimental ensign texture (white field, crimson rising-sun disc + 16 rays + gold fringe)
 */
function createIjaRegimentalFlagTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 176;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f3efe4';
    ctx.fillRect(0, 0, 256, 176);

    const cx = 112;
    const cy = 88;

    // 16 crimson rays radiating from sun disc
    ctx.fillStyle = '#b91c22';
    for (let i = 0; i < 16; i++) {
      const a0 = (i * Math.PI) / 8 - 0.095;
      const a1 = (i * Math.PI) / 8 + 0.095;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a0) * 260, cy + Math.sin(a0) * 260);
      ctx.lineTo(cx + Math.cos(a1) * 260, cy + Math.sin(a1) * 260);
      ctx.closePath();
      ctx.fill();
    }

    // Center crimson disc
    ctx.beginPath();
    ctx.arc(cx, cy, 38, 0, Math.PI * 2);
    ctx.fill();

    // Gold braided trim on outer borders
    ctx.strokeStyle = '#d4a63c';
    ctx.lineWidth = 7;
    ctx.strokeRect(4, 4, 248, 168);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural Super-Elite German Feldgrau Tactical Iron-Cross Pennant Texture (德軍精銳突擊軍旗)
 */
function createGermanEliteBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 176;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Authentic WWII German Wehrmacht Crimson-White-Black War Flag (Reichskriegsflagge-inspired historical wargame banner)
    ctx.fillStyle = '#a8141c';
    ctx.fillRect(0, 0, 256, 176);

    // Bold black-and-white Nordic/Wehrmacht cross beams extending across the crimson field
    const crossX = 112;
    const crossY = 88;
    ctx.fillStyle = '#f3efe6';
    ctx.fillRect(crossX - 18, 0, 36, 176);
    ctx.fillRect(0, crossY - 18, 256, 36);
    ctx.fillStyle = '#121518';
    ctx.fillRect(crossX - 11, 0, 22, 176);
    ctx.fillRect(0, crossY - 11, 256, 22);

    // Crisp white central circular medallion with double black rim
    ctx.beginPath();
    ctx.arc(crossX, crossY, 44, 0, Math.PI * 2);
    ctx.fillStyle = '#f3efe6';
    ctx.fill();
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = '#121518';
    ctx.stroke();

    // Bold WWII German Balkenkreuz / Iron Cross (二戰德軍鐵十字徽章) centered inside medallion
    ctx.fillStyle = '#121518';
    ctx.fillRect(crossX - 10, crossY - 30, 20, 60);
    ctx.fillRect(crossX - 30, crossY - 10, 60, 20);
    ctx.fillStyle = '#f3efe6';
    ctx.fillRect(crossX - 6, crossY - 24, 12, 48);
    ctx.fillRect(crossX - 24, crossY - 6, 48, 12);
    ctx.fillStyle = '#121518';
    ctx.fillRect(crossX - 3.5, crossY - 20, 7, 40);
    ctx.fillRect(crossX - 20, crossY - 3.5, 40, 7);

    // Corner Iron Cross canton detail (upper hoist)
    ctx.fillStyle = '#121518';
    ctx.fillRect(26, 18, 8, 28);
    ctx.fillRect(16, 28, 28, 8);
    ctx.strokeStyle = '#f3efe6';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(26, 18, 8, 28);
    ctx.strokeRect(16, 28, 28, 8);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural WWII Kingdom of Italy Royal Army War Banner Texture (義大利王國三色薩伏依盾徽戰旗)
 */
function createItalianBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 176;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Classic vertical Italian Tricolore: Savoy Green | Ivory White | Crimson Red
    ctx.fillStyle = '#1e7838';
    ctx.fillRect(0, 0, 86, 176);
    ctx.fillStyle = '#f3efe6';
    ctx.fillRect(86, 0, 84, 176);
    ctx.fillStyle = '#c41e26';
    ctx.fillRect(170, 0, 86, 176);

    // Royal Savoy Shield in center (blue-bordered crimson shield + bold white cross + gold crown)
    const cx = 128;
    const cy = 92;
    ctx.fillStyle = '#1b4785';
    ctx.fillRect(cx - 24, cy - 30, 48, 56);
    ctx.fillStyle = '#c41e26';
    ctx.fillRect(cx - 19, cy - 25, 38, 46);
    ctx.fillStyle = '#f5f2ea';
    ctx.fillRect(cx - 5, cy - 23, 10, 42);
    ctx.fillRect(cx - 17, cy - 6, 34, 10);

    // Gold royal crown motif above shield
    ctx.fillStyle = '#d9ae3e';
    ctx.fillRect(cx - 18, cy - 42, 36, 9);
    ctx.fillRect(cx - 15, cy - 49, 7, 8);
    ctx.fillRect(cx - 3, cy - 52, 7, 11);
    ctx.fillRect(cx + 9, cy - 49, 7, 8);

    ctx.strokeStyle = '#d9ae3e';
    ctx.lineWidth = 5;
    ctx.strokeRect(3, 3, 250, 170);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface IjaSoldierUnit {
  rig: CraftsmanRig;
  role: IjaRole;
  muzzleAnchor: THREE.Object3D | null;
  muzzleMesh: THREE.Mesh | null;
  flagMesh: THREE.Mesh | null;
  flashlightGroup: THREE.Group;
  spawnX: number;
  spawnZ: number;
  curX: number;
  curY: number;
  curZ: number;
  curYaw: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  deathTimer: number;
  velX: number;
  velY: number;
  velZ: number;
  fallT: number;
  fallDir: number;
  fallRoll: number;
  deathKind?: 'body' | 'headshot' | 'blast';
  ragdoll?: EnemyRagdollState;
  hitFlinch: number;
  staggerTimer?: number;
  woundStage?: number;
  fireCooldown: number;
  burstLeft: number;
  muzzleFlashAge: number;
  phase: number;
  walkPhase: number;
  moveBlend: number;
  wasMoving: boolean;
  retargetTimer: number;
  cachedTarget: IjaTargetHit | null;
  siegeLadderIdx: number;
  siegeRole: 'none' | 'bearer_front' | 'bearer_rear' | 'climber' | 'rampart';
  climbT: number;
}

interface IjaTracer {
  active: boolean;
  startX: number;
  startY: number;
  startZ: number;
  endX: number;
  endY: number;
  endZ: number;
  age: number;
  duration: number;
}

interface IjaKneeGrenade {
  active: boolean;
  mesh: THREE.Mesh;
  startX: number;
  startY: number;
  startZ: number;
  endX: number;
  endZ: number;
  peakHeight: number;
  age: number;
  flightDur: number;
  dmg: number;
  blastRadius: number;
}

interface IjaGrenadeBlast {
  active: boolean;
  fireball: THREE.Mesh;
  ring: THREE.Mesh;
  smoke: THREE.Mesh;
  age: number;
  duration: number;
}

export function buildIjaEliteSystem(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  enemyMuzzleMat: THREE.MeshBasicMaterial,
): IjaEliteCompanyHandle {
  const group = new THREE.Group();
  group.name = 'IjaEliteDetachment';

  const localTextures: THREE.Texture[] = [];

  // Authentic WWII Imperial Japanese Army Type 98 mustard-khaki uniform & precision gear materials
  const ijaUniformMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7a7043, // Iconic IJA yellow-olive khaki (昭五式／九八式軍服)
      roughness: 0.84,
      metalness: 0.04,
    }),
  );
  const ijaHelmetMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c5838, // Type 90 matte olive-brown steel helmet (九〇式鋼盔)
      roughness: 0.56,
      metalness: 0.36,
    }),
  );
  const ijaFlapMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8b8052, // Khaki cloth sun neck-flaps (帽垂布)
      roughness: 0.9,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
  );
  const ijaLeatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4b2c1a, // Russet leather ammo pouches, belt & harness
      roughness: 0.62,
      metalness: 0.12,
    }),
  );
  const ijaPackMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6b6040, // Canvas field pack + wool greatcoat roll
      roughness: 0.88,
      metalness: 0.04,
    }),
  );
  const ijaGoldStarMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe8c14b,
      emissive: 0x5a4208,
      emissiveIntensity: 0.35,
      roughness: 0.3,
      metalness: 0.82,
    }),
  );
  const ijaRedCollarMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb62328, // Infantry scarlet collar tabs (赤色襟章)
      roughness: 0.55,
      metalness: 0.08,
    }),
  );
  const gunWoodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5d371e,
      roughness: 0.66,
      metalness: 0.08,
    }),
  );
  const gunSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x26292e,
      roughness: 0.36,
      metalness: 0.78,
    }),
  );
  const bayonetSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdce4ec,
      roughness: 0.2,
      metalness: 0.92,
    }),
  );
  const flagTex = createIjaRegimentalFlagTexture();
  const germanBannerTex = createGermanEliteBannerTexture();
  const italianBannerTex = createItalianBannerTexture();
  localTextures.push(flagTex, germanBannerTex, italianBannerTex);
  const ijaFlagMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: flagTex,
      roughness: 0.72,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
  );

  // WWII Kingdom of Italy Regio Esercito / Bersaglieri Materials (義軍灰綠制服 + M33 鋼盔 + 黑羽飾 + 紅領焰章)
  const italianUniformMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6a7058, // Grigio-Verde greenish-grey wool
      roughness: 0.84,
      metalness: 0.05,
    }),
  );
  const italianHelmMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x525846, // M33 Italian steel helmet
      roughness: 0.48,
      metalness: 0.42,
    }),
  );
  const italianPlumeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x17181a, // Glossy black Bersaglieri capercaillie feather cascade
      roughness: 0.76,
      metalness: 0.08,
    }),
  );
  const italianCrimsonFlameMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc22229, // Fiamme cremisi crimson collar tabs & command sash
      roughness: 0.56,
      metalness: 0.08,
    }),
  );
  const italianWebbingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c4b37, // Olive-brown Italian cartridge pouches & straps
      roughness: 0.72,
      metalness: 0.08,
    }),
  );
  const italianFlagMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: italianBannerTex,
      roughness: 0.7,
      metalness: 0.05,
      side: THREE.DoubleSide,
    }),
  );

  // Super-Elite German Panzergrenadier Materials (德軍原野灰制服 + 深鋼鐵 M35 鋼盔 + 銀白領章肩章)
  const germanUniformMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4b574f, // Authentic Feldgrau field grey
      roughness: 0.84,
      metalness: 0.06,
    }),
  );
  const germanHelmMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2d3330, // Dark slate M35 Stahlhelm
      roughness: 0.42,
      metalness: 0.56,
    }),
  );
  const germanWebbingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1b1d1f, // Black combat leather Y-straps & belt
      roughness: 0.52,
      metalness: 0.14,
    }),
  );
  const germanSilverMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd9e1e8, // Silver officer braid, collar litzen & shoulder boards
      roughness: 0.28,
      metalness: 0.78,
    }),
  );
  const germanCanisterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b443e, // Fluted cylindrical steel gas-mask canister
      roughness: 0.46,
      metalness: 0.52,
    }),
  );
  const germanFlagMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: germanBannerTex,
      roughness: 0.68,
      metalness: 0.06,
      side: THREE.DoubleSide,
    }),
  );
  const germanOfficerCoatMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e2124, // Charcoal-black WWII German elite officer leather/wool tunic
      roughness: 0.54,
      metalness: 0.16,
    }),
  );
  const germanCrimsonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb0161e, // WWII German crimson command band & tricolor shield accent
      roughness: 0.56,
      metalness: 0.06,
    }),
  );
  const germanWhiteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf0ece2,
      roughness: 0.64,
      metalness: 0.04,
    }),
  );
  const germanCollarMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x222c26, // Authentic M36 dark bottle-green collar
      roughness: 0.8,
      metalness: 0.06,
    }),
  );

  // Shared equipment geometries
  const helmDomeGeo = trackGeo(
    new THREE.SphereGeometry(0.158, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.58),
  );
  const helmBrimGeo = trackGeo(new THREE.CylinderGeometry(0.168, 0.175, 0.025, 12));
  const helmStarGeo = trackGeo(new THREE.OctahedronGeometry(0.032, 0));
  const neckFlapGeo = trackGeo(new THREE.BoxGeometry(0.068, 0.15, 0.012));
  const packGeo = trackGeo(new THREE.BoxGeometry(0.27, 0.31, 0.14));
  const rollGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 0.34, 8));
  rollGeo.rotateZ(Math.PI / 2);
  const pouchGeo = trackGeo(new THREE.BoxGeometry(0.085, 0.095, 0.055));
  const beltGeo = trackGeo(new THREE.BoxGeometry(0.35, 0.055, 0.23));
  const strapGeo = trackGeo(new THREE.BoxGeometry(0.045, 0.44, 0.22));
  const collarTabGeo = trackGeo(new THREE.BoxGeometry(0.055, 0.024, 0.02));

  // Shared weapon geometries (allocated once for all 42 IJA elite soldiers — optimal GPU memory!)
  const arisakaStockGeo = trackGeo(new THREE.BoxGeometry(0.052, 0.088, 0.78));
  const arisakaBarrelGeo = trackGeo(new THREE.CylinderGeometry(0.015, 0.018, 0.72, 6));
  arisakaBarrelGeo.rotateX(Math.PI / 2);
  const bayonetBladeGeo = trackGeo(new THREE.BoxGeometry(0.014, 0.032, 0.42));
  const bayonetGuardGeo = trackGeo(new THREE.BoxGeometry(0.024, 0.082, 0.022));
  const rifleFlashGeo = trackGeo(new THREE.ConeGeometry(0.095, 0.32, 6));
  rifleFlashGeo.rotateX(Math.PI / 2);

  const lmgBodyGeo = trackGeo(new THREE.BoxGeometry(0.082, 0.11, 0.56));
  const lmgStockGeo = trackGeo(new THREE.BoxGeometry(0.064, 0.1, 0.34));
  const lmgBarrelGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.026, 0.68, 7));
  lmgBarrelGeo.rotateX(Math.PI / 2);
  const lmgHiderGeo = trackGeo(new THREE.ConeGeometry(0.038, 0.12, 7));
  lmgHiderGeo.rotateX(-Math.PI / 2);
  const lmgTopMagGeo = trackGeo(new THREE.BoxGeometry(0.042, 0.24, 0.08));
  const lmgBipodGeo = trackGeo(new THREE.CylinderGeometry(0.01, 0.01, 0.34, 5));
  const lmgFlashGeo = trackGeo(new THREE.ConeGeometry(0.13, 0.42, 6));
  lmgFlashGeo.rotateX(Math.PI / 2);

  const mortarTubeGeo = trackGeo(new THREE.CylinderGeometry(0.044, 0.048, 0.54, 8));
  const mortarBaseGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.04, 0.18));
  const mortarFlashGeo = trackGeo(new THREE.ConeGeometry(0.14, 0.34, 6));
  mortarFlashGeo.rotateX(Math.PI * 0.25);

  const katanaHiltGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.02, 0.24, 6));
  katanaHiltGeo.rotateX(Math.PI / 2);
  const katanaTsubaGeo = trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.016, 10));
  katanaTsubaGeo.rotateX(Math.PI / 2);
  const katanaBladeGeo = trackGeo(new THREE.BoxGeometry(0.014, 0.036, 0.86));
  const officerBinoGeo = trackGeo(new THREE.BoxGeometry(0.13, 0.08, 0.07));
  const officerStaffGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.022, 2.35, 6));
  const officerFlagGeo = trackGeo(new THREE.PlaneGeometry(0.92, 0.6, 4, 2));

  // Shared high-detail weapon sub-part geometries (zero extra per-unit geometry allocation)
  const arisakaButtPlateGeo = trackGeo(new THREE.BoxGeometry(0.052, 0.11, 0.014));
  const arisakaRecGeo = trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.22, 8));
  arisakaRecGeo.rotateX(Math.PI / 2);
  const arisakaBoltGeo = trackGeo(new THREE.CylinderGeometry(0.007, 0.007, 0.055, 6));
  arisakaBoltGeo.rotateZ(Math.PI / 2);
  const arisakaBoltKnobGeo = trackGeo(new THREE.SphereGeometry(0.012, 7, 6));
  const arisakaBandGeo = trackGeo(new THREE.BoxGeometry(0.052, 0.062, 0.024));
  const arisakaTgGeo = trackGeo(new THREE.BoxGeometry(0.015, 0.006, 0.085));
  const arisakaRearSightGeo = trackGeo(new THREE.BoxGeometry(0.022, 0.022, 0.05));
  const arisakaFrontSightGeo = trackGeo(new THREE.BoxGeometry(0.01, 0.026, 0.016));
  const weaponGripGeo = trackGeo(new THREE.BoxGeometry(0.036, 0.11, 0.048));
  const coolingFinGeo = trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.012, 8));
  coolingFinGeo.rotateX(Math.PI / 2);
  const carryHandleGeo = trackGeo(new THREE.BoxGeometry(0.018, 0.052, 0.11));
  const mg42VentBandGeo = trackGeo(new THREE.BoxGeometry(0.072, 0.028, 0.042));
  const mg42BoosterGeo = trackGeo(new THREE.CylinderGeometry(0.026, 0.018, 0.11, 8));
  mg42BoosterGeo.rotateX(Math.PI / 2);
  const stgGasTubeGeo = trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.36, 7));
  stgGasTubeGeo.rotateX(Math.PI / 2);
  const stgFrontSightGeo = trackGeo(new THREE.TorusGeometry(0.014, 0.003, 5, 8));

  // Weapon builders (High-Detail Arisaka Type 38 + Bayonet, Type 99 LMG, Type 89 Knee Mortar, Officer Katana)
  const buildArisakaWithBayonet = (): {
    weapon: THREE.Group;
    muzzleAnchor: THREE.Object3D;
    muzzleMesh: THREE.Mesh;
  } => {
    const g = new THREE.Group();
    const stock = new THREE.Mesh(arisakaStockGeo, gunWoodMat);
    stock.position.set(0, 0, 0.14);
    g.add(stock);
    const buttPlate = new THREE.Mesh(arisakaButtPlateGeo, gunSteelMat);
    buttPlate.position.set(0, -0.01, -0.22);
    g.add(buttPlate);
    const receiver = new THREE.Mesh(arisakaRecGeo, gunSteelMat);
    receiver.position.set(0, 0.036, 0.08);
    g.add(receiver);
    const bolt = new THREE.Mesh(arisakaBoltGeo, bayonetSteelMat);
    bolt.position.set(-0.032, 0.038, 0.02);
    g.add(bolt);
    const boltKnob = new THREE.Mesh(arisakaBoltKnobGeo, bayonetSteelMat);
    boltKnob.position.set(-0.058, 0.038, 0.02);
    g.add(boltKnob);
    const tg = new THREE.Mesh(arisakaTgGeo, gunSteelMat);
    tg.position.set(0, -0.048, 0.04);
    g.add(tg);
    const rearSight = new THREE.Mesh(arisakaRearSightGeo, gunSteelMat);
    rearSight.position.set(0, 0.058, 0.22);
    g.add(rearSight);

    const barrel = new THREE.Mesh(arisakaBarrelGeo, gunSteelMat);
    barrel.position.set(0, 0.032, 0.58);
    g.add(barrel);
    for (const bz of [0.34, 0.56]) {
      const band = new THREE.Mesh(arisakaBandGeo, gunSteelMat);
      band.position.set(0, 0.018, bz);
      g.add(band);
    }
    const fSight = new THREE.Mesh(arisakaFrontSightGeo, gunSteelMat);
    fSight.position.set(0, 0.054, 0.92);
    g.add(fSight);

    // Fixed Type 30 gleaming long steel bayonet (三十年式刺刀) + wooden hilt & hooked crossguard
    const bayonetHilt = new THREE.Mesh(arisakaBandGeo, gunWoodMat);
    bayonetHilt.scale.set(0.55, 0.55, 3.8);
    bayonetHilt.position.set(0, -0.008, 0.76);
    g.add(bayonetHilt);
    const bayonetBlade = new THREE.Mesh(bayonetBladeGeo, bayonetSteelMat);
    bayonetBlade.position.set(0, -0.008, 1.02);
    g.add(bayonetBlade);
    const bayonetGuard = new THREE.Mesh(bayonetGuardGeo, gunSteelMat);
    bayonetGuard.position.set(0, 0.006, 0.82);
    g.add(bayonetGuard);

    const muzzleAnchor = new THREE.Object3D();
    muzzleAnchor.position.set(0, 0.032, 0.96);
    g.add(muzzleAnchor);

    const muzzleMesh = new THREE.Mesh(rifleFlashGeo, enemyMuzzleMat);
    muzzleMesh.position.set(0, 0.032, 1.1);
    muzzleMesh.visible = false;
    g.add(muzzleMesh);

    return { weapon: g, muzzleAnchor, muzzleMesh };
  };

  const buildType99Lmg = (): {
    weapon: THREE.Group;
    muzzleAnchor: THREE.Object3D;
    muzzleMesh: THREE.Mesh;
  } => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(lmgBodyGeo, gunSteelMat);
    body.position.set(0, 0.015, 0.24);
    g.add(body);

    const stock = new THREE.Mesh(lmgStockGeo, gunWoodMat);
    stock.position.set(0, -0.01, -0.14);
    g.add(stock);
    const buttPlate = new THREE.Mesh(arisakaButtPlateGeo, gunSteelMat);
    buttPlate.position.set(0, -0.018, -0.32);
    g.add(buttPlate);
    const grip = new THREE.Mesh(weaponGripGeo, gunWoodMat);
    grip.position.set(0, -0.072, -0.01);
    grip.rotation.x = -0.26;
    g.add(grip);
    const tg = new THREE.Mesh(arisakaTgGeo, gunSteelMat);
    tg.position.set(0, -0.056, 0.06);
    g.add(tg);
    const carry = new THREE.Mesh(carryHandleGeo, gunWoodMat);
    carry.position.set(0.04, 0.078, 0.42);
    g.add(carry);

    const barrel = new THREE.Mesh(lmgBarrelGeo, gunSteelMat);
    barrel.position.set(0, 0.034, 0.72);
    g.add(barrel);
    // Signature Type 99 finned cooling radiator rings
    for (let fi = 0; fi < 5; fi++) {
      const fin = new THREE.Mesh(coolingFinGeo, gunSteelMat);
      fin.position.set(0, 0.034, 0.5 + fi * 0.036);
      g.add(fin);
    }

    const hider = new THREE.Mesh(lmgHiderGeo, gunSteelMat);
    hider.position.set(0, 0.034, 1.08);
    g.add(hider);

    const topMag = new THREE.Mesh(lmgTopMagGeo, gunSteelMat);
    topMag.position.set(0, 0.18, 0.28);
    topMag.rotation.x = 0.24;
    g.add(topMag);

    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(lmgBipodGeo, gunSteelMat);
      leg.position.set(side * 0.07, -0.11, 0.74);
      leg.rotation.z = side * 0.28;
      g.add(leg);
    }

    const muzzleAnchor = new THREE.Object3D();
    muzzleAnchor.position.set(0, 0.034, 1.14);
    g.add(muzzleAnchor);

    const muzzleMesh = new THREE.Mesh(lmgFlashGeo, enemyMuzzleMat);
    muzzleMesh.position.set(0, 0.034, 1.32);
    muzzleMesh.visible = false;
    g.add(muzzleMesh);

    return { weapon: g, muzzleAnchor, muzzleMesh };
  };

  const buildType89KneeMortar = (): {
    weapon: THREE.Group;
    muzzleAnchor: THREE.Object3D;
    muzzleMesh: THREE.Mesh;
  } => {
    const g = new THREE.Group();
    const tube = new THREE.Mesh(mortarTubeGeo, gunSteelMat);
    tube.rotation.x = Math.PI * 0.25;
    tube.position.set(0, 0.12, 0.26);
    g.add(tube);

    const basePlate = new THREE.Mesh(mortarBaseGeo, gunSteelMat);
    basePlate.position.set(0, -0.06, 0.08);
    g.add(basePlate);

    const muzzleAnchor = new THREE.Object3D();
    muzzleAnchor.position.set(0, 0.32, 0.46);
    g.add(muzzleAnchor);

    const muzzleMesh = new THREE.Mesh(mortarFlashGeo, enemyMuzzleMat);
    muzzleMesh.position.set(0, 0.38, 0.52);
    muzzleMesh.visible = false;
    g.add(muzzleMesh);

    return { weapon: g, muzzleAnchor, muzzleMesh };
  };

  const buildOfficerKatana = (): THREE.Group => {
    const g = new THREE.Group();
    const hilt = new THREE.Mesh(katanaHiltGeo, ijaLeatherMat);
    hilt.position.set(0, 0, 0.08);
    g.add(hilt);

    const tsuba = new THREE.Mesh(katanaTsubaGeo, ijaGoldStarMat);
    tsuba.position.set(0, 0, 0.21);
    g.add(tsuba);

    const blade = new THREE.Mesh(katanaBladeGeo, bayonetSteelMat);
    blade.position.set(0, 0.01, 0.64);
    g.add(blade);
    return g;
  };

  // Shared German Super-Elite Weapon & M35 Equipment Geometries
  const m35SkirtGeo = trackGeo(new THREE.CylinderGeometry(0.155, 0.184, 0.088, 12));
  const gasCanisterGeo = trackGeo(new THREE.CylinderGeometry(0.056, 0.056, 0.28, 8));
  gasCanisterGeo.rotateZ(Math.PI * 0.35);
  const epauletGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.022, 0.052));
  const mg42ShroudGeo = trackGeo(new THREE.BoxGeometry(0.068, 0.082, 0.94));
  const mg42DrumGeo = trackGeo(new THREE.CylinderGeometry(0.086, 0.086, 0.075, 10));
  mg42DrumGeo.rotateZ(Math.PI / 2);
  const stgBodyGeo = trackGeo(new THREE.BoxGeometry(0.056, 0.095, 0.62));
  const stgMagGeo = trackGeo(new THREE.BoxGeometry(0.036, 0.22, 0.064));
  const rocketTubeGeo = trackGeo(new THREE.CylinderGeometry(0.048, 0.048, 1.38, 8));
  rocketTubeGeo.rotateX(Math.PI / 2);
  const rocketShieldGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.32, 0.02));
  const gerCrownGeo = trackGeo(new THREE.CylinderGeometry(0.165, 0.142, 0.125, 10));
  const gerCapBandGeo = trackGeo(new THREE.CylinderGeometry(0.146, 0.146, 0.055, 10));
  const gerDecalRedGeo = trackGeo(new THREE.BoxGeometry(0.014, 0.05, 0.044));
  const gerDecalWhiteGeo = trackGeo(new THREE.BoxGeometry(0.016, 0.022, 0.046));
  const gerCollarGeo = trackGeo(new THREE.CylinderGeometry(0.125, 0.132, 0.075, 8));
  const gerArmBandGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.068, 0.095, 8));
  const gerDiscGeo = trackGeo(new THREE.BoxGeometry(0.018, 0.064, 0.064));
  const gerCrossBarGeo = trackGeo(new THREE.BoxGeometry(0.022, 0.042, 0.016));
  const gerRkGeo = trackGeo(new THREE.BoxGeometry(0.046, 0.046, 0.016));

  const buildGermanMg42 = (): {
    weapon: THREE.Group;
    muzzleAnchor: THREE.Object3D;
    muzzleMesh: THREE.Mesh;
  } => {
    const g = new THREE.Group();
    const stock = new THREE.Mesh(lmgStockGeo, gunWoodMat);
    stock.position.set(0, -0.01, -0.14);
    g.add(stock);
    const buttPlate = new THREE.Mesh(arisakaButtPlateGeo, gunSteelMat);
    buttPlate.position.set(0, -0.015, -0.32);
    g.add(buttPlate);
    const grip = new THREE.Mesh(weaponGripGeo, ijaLeatherMat);
    grip.position.set(0, -0.068, 0.04);
    grip.rotation.x = -0.24;
    g.add(grip);
    const shroud = new THREE.Mesh(mg42ShroudGeo, gunSteelMat);
    shroud.position.set(0, 0.028, 0.48);
    g.add(shroud);
    // Iconic stamped MG42 square barrel jacket cooling slot cutouts & conical recoil booster!
    for (let sl = 0; sl < 5; sl++) {
      const slot = new THREE.Mesh(mg42VentBandGeo, ijaLeatherMat);
      slot.position.set(0, 0.034, 0.44 + sl * 0.095);
      g.add(slot);
    }
    const booster = new THREE.Mesh(mg42BoosterGeo, gunSteelMat);
    booster.position.set(0, 0.028, 0.99);
    g.add(booster);
    const fSight = new THREE.Mesh(arisakaFrontSightGeo, gunSteelMat);
    fSight.position.set(0, 0.082, 0.9);
    g.add(fSight);
    // Iconic side-mounted 50-round steel assault drum (Gurttrommel)
    const drum = new THREE.Mesh(mg42DrumGeo, germanCanisterMat);
    drum.position.set(-0.085, 0.01, 0.24);
    g.add(drum);
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(lmgBipodGeo, gunSteelMat);
      leg.position.set(side * 0.075, -0.11, 0.78);
      leg.rotation.z = side * 0.28;
      g.add(leg);
    }
    const muzzleAnchor = new THREE.Object3D();
    muzzleAnchor.position.set(0, 0.03, 1.05);
    g.add(muzzleAnchor);
    const muzzleMesh = new THREE.Mesh(lmgFlashGeo, enemyMuzzleMat);
    muzzleMesh.position.set(0, 0.03, 1.24);
    muzzleMesh.visible = false;
    g.add(muzzleMesh);
    return { weapon: g, muzzleAnchor, muzzleMesh };
  };

  const buildGermanStg44 = (): {
    weapon: THREE.Group;
    muzzleAnchor: THREE.Object3D;
    muzzleMesh: THREE.Mesh;
  } => {
    const g = new THREE.Group();
    const stock = new THREE.Mesh(lmgStockGeo, gunWoodMat);
    stock.scale.set(0.85, 0.85, 0.85);
    stock.position.set(0, -0.01, -0.12);
    g.add(stock);
    const buttPlate = new THREE.Mesh(arisakaButtPlateGeo, gunSteelMat);
    buttPlate.position.set(0, -0.016, -0.27);
    g.add(buttPlate);
    const grip = new THREE.Mesh(weaponGripGeo, ijaLeatherMat);
    grip.position.set(0, -0.068, 0.05);
    grip.rotation.x = -0.32;
    g.add(grip);
    const tg = new THREE.Mesh(arisakaTgGeo, gunSteelMat);
    tg.position.set(0, -0.052, 0.13);
    g.add(tg);
    const body = new THREE.Mesh(stgBodyGeo, gunSteelMat);
    body.position.set(0, 0.02, 0.28);
    g.add(body);
    const gasTube = new THREE.Mesh(stgGasTubeGeo, gunSteelMat);
    gasTube.position.set(0, 0.065, 0.52);
    g.add(gasTube);
    const barrel = new THREE.Mesh(arisakaBarrelGeo, gunSteelMat);
    barrel.scale.set(1, 1, 0.55);
    barrel.position.set(0, 0.03, 0.72);
    g.add(barrel);
    const frontHood = new THREE.Mesh(stgFrontSightGeo, gunSteelMat);
    frontHood.position.set(0, 0.072, 0.84);
    g.add(frontHood);
    // Signature curved downward 30-round assault magazine
    const mag = new THREE.Mesh(stgMagGeo, gunSteelMat);
    mag.position.set(0, -0.11, 0.34);
    mag.rotation.x = 0.28;
    g.add(mag);
    const muzzleAnchor = new THREE.Object3D();
    muzzleAnchor.position.set(0, 0.03, 0.92);
    g.add(muzzleAnchor);
    const muzzleMesh = new THREE.Mesh(rifleFlashGeo, enemyMuzzleMat);
    muzzleMesh.position.set(0, 0.03, 1.08);
    muzzleMesh.visible = false;
    g.add(muzzleMesh);
    return { weapon: g, muzzleAnchor, muzzleMesh };
  };

  const buildGermanPanzerschreck = (): {
    weapon: THREE.Group;
    muzzleAnchor: THREE.Object3D;
    muzzleMesh: THREE.Mesh;
  } => {
    const g = new THREE.Group();
    const tube = new THREE.Mesh(rocketTubeGeo, germanCanisterMat);
    tube.position.set(0.05, 0.14, 0.24);
    g.add(tube);
    const shield = new THREE.Mesh(rocketShieldGeo, germanHelmMat);
    shield.position.set(0.05, 0.16, 0.62);
    g.add(shield);
    const muzzleAnchor = new THREE.Object3D();
    muzzleAnchor.position.set(0.05, 0.14, 0.96);
    g.add(muzzleAnchor);
    const muzzleMesh = new THREE.Mesh(lmgFlashGeo, enemyMuzzleMat);
    muzzleMesh.position.set(0.05, 0.14, 1.12);
    muzzleMesh.visible = false;
    g.add(muzzleMesh);
    return { weapon: g, muzzleAnchor, muzzleMesh };
  };

  // Italian Weapon Builders & Headgear Geometries (Beretta MAB 38 SMG + Breda 30 LMG + Bersaglieri Feather Plume)
  const bersPlumeMainGeo = trackGeo(new THREE.ConeGeometry(0.055, 0.28, 7));
  const bersPlumeTuftGeo = trackGeo(new THREE.ConeGeometry(0.042, 0.21, 6));
  const berettaShroudGeo = trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.48, 8));
  berettaShroudGeo.rotateX(Math.PI / 2);
  const bredaSideMagGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.045, 0.085));

  const buildItalianBerettaM38 = (): {
    weapon: THREE.Group;
    muzzleAnchor: THREE.Object3D;
    muzzleMesh: THREE.Mesh;
  } => {
    const g = new THREE.Group();
    const stock = new THREE.Mesh(lmgStockGeo, gunWoodMat);
    stock.scale.set(0.82, 0.84, 1.05);
    stock.position.set(0, -0.01, -0.08);
    g.add(stock);
    const shroud = new THREE.Mesh(berettaShroudGeo, gunSteelMat);
    shroud.position.set(0, 0.028, 0.42);
    g.add(shroud);
    const mag = new THREE.Mesh(stgMagGeo, gunSteelMat);
    mag.position.set(0, -0.1, 0.34);
    mag.rotation.x = 0.08;
    g.add(mag);
    const muzzleAnchor = new THREE.Object3D();
    muzzleAnchor.position.set(0, 0.028, 0.72);
    g.add(muzzleAnchor);
    const muzzleMesh = new THREE.Mesh(rifleFlashGeo, enemyMuzzleMat);
    muzzleMesh.position.set(0, 0.028, 0.88);
    muzzleMesh.visible = false;
    g.add(muzzleMesh);
    return { weapon: g, muzzleAnchor, muzzleMesh };
  };

  const buildItalianBreda30 = (): {
    weapon: THREE.Group;
    muzzleAnchor: THREE.Object3D;
    muzzleMesh: THREE.Mesh;
  } => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(lmgBodyGeo, gunSteelMat);
    body.position.set(0, 0.015, 0.24);
    g.add(body);
    const stock = new THREE.Mesh(lmgStockGeo, gunWoodMat);
    stock.position.set(0, -0.01, -0.14);
    g.add(stock);
    const barrel = new THREE.Mesh(lmgBarrelGeo, gunSteelMat);
    barrel.position.set(0, 0.032, 0.7);
    g.add(barrel);
    // Signature Breda 30 fixed side-hinged magazine protruding on right side
    const sideMag = new THREE.Mesh(bredaSideMagGeo, gunSteelMat);
    sideMag.position.set(-0.1, 0.024, 0.28);
    g.add(sideMag);
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(lmgBipodGeo, gunSteelMat);
      leg.position.set(side * 0.07, -0.11, 0.74);
      leg.rotation.z = side * 0.28;
      g.add(leg);
    }
    const muzzleAnchor = new THREE.Object3D();
    muzzleAnchor.position.set(0, 0.032, 1.08);
    g.add(muzzleAnchor);
    const muzzleMesh = new THREE.Mesh(lmgFlashGeo, enemyMuzzleMat);
    muzzleMesh.position.set(0, 0.032, 1.26);
    muzzleMesh.visible = false;
    g.add(muzzleMesh);
    return { weapon: g, muzzleAnchor, muzzleMesh };
  };

  // Equip a soldier rig with IJA Type 90 Kit, German M35 Feldgrau Kit, OR Italian M33 Grigio-Verde Kit
  const dressEliteSoldier = (rig: CraftsmanRig, role: IjaRole) => {
    const isGerman = role.startsWith('german_');
    const isItalian = role.startsWith('italian_');

    if (isItalian) {
      // M33 Italian Steel Helmet + Iconic Black Bersaglieri Feather Plume for Officers & Bersaglieri
      const dome = new THREE.Mesh(helmDomeGeo, italianHelmMat);
      dome.position.set(0, 0.168, 0);
      rig.head.add(dome);
      const brim = new THREE.Mesh(helmBrimGeo, italianHelmMat);
      brim.position.set(0, 0.144, 0);
      brim.scale.set(0.98, 1, 1.02);
      rig.head.add(brim);

      if (role === 'italian_officer' || role === 'italian_bersaglieri') {
        const plumeMain = new THREE.Mesh(bersPlumeMainGeo, italianPlumeMat);
        plumeMain.position.set(-0.155, 0.15, -0.045);
        plumeMain.rotation.z = 2.42;
        plumeMain.rotation.x = 0.24;
        rig.head.add(plumeMain);
        const plumeTuft = new THREE.Mesh(bersPlumeTuftGeo, italianPlumeMat);
        plumeTuft.position.set(-0.175, 0.105, -0.075);
        plumeTuft.rotation.z = 2.65;
        plumeTuft.rotation.x = 0.35;
        rig.head.add(plumeTuft);
      }

      // Crimson Fiamme Collar Tabs + Savoy Gold Star
      for (const side of [-1, 1]) {
        const flame = new THREE.Mesh(collarTabGeo, italianCrimsonFlameMat);
        flame.position.set(side * 0.068, 0.442, 0.118);
        rig.torso.add(flame);
      }
      const belt = new THREE.Mesh(beltGeo, italianWebbingMat);
      belt.position.set(0, 0.06, 0);
      rig.torso.add(belt);
      for (const side of [-1, 1]) {
        const pouch = new THREE.Mesh(pouchGeo, italianWebbingMat);
        pouch.position.set(side * 0.11, 0.078, 0.125);
        rig.torso.add(pouch);
      }
      const strap = new THREE.Mesh(strapGeo, italianWebbingMat);
      strap.position.set(0, 0.26, 0);
      strap.rotation.z = role === 'italian_officer' ? -0.46 : 0.46;
      rig.torso.add(strap);

      if (role === 'italian_officer') {
        const bino = new THREE.Mesh(officerBinoGeo, gunSteelMat);
        bino.position.set(0, 0.29, 0.145);
        rig.torso.add(bino);
      } else {
        const pack = new THREE.Mesh(packGeo, italianWebbingMat);
        pack.position.set(0, 0.27, -0.165);
        rig.torso.add(pack);
      }
      return;
    }

    if (isGerman) {
      if (role === 'german_officer') {
        // Iconic WWII German Officer High-Crowned Peaked Visor Cap (Schirmmütze) + Silver Braid
        const crown = new THREE.Mesh(gerCrownGeo, germanOfficerCoatMat);
        crown.position.set(0, 0.24, -0.01);
        rig.head.add(crown);
        const capBand = new THREE.Mesh(gerCapBandGeo, germanCrimsonMat);
        capBand.position.set(0, 0.185, 0);
        rig.head.add(capBand);
        const visor = new THREE.Mesh(helmBrimGeo, germanWebbingMat);
        visor.position.set(0, 0.168, 0.06);
        visor.scale.set(0.95, 1, 1.05);
        rig.head.add(visor);
        const silverCrest = new THREE.Mesh(helmStarGeo, germanSilverMat);
        silverCrest.position.set(0, 0.255, 0.155);
        silverCrest.scale.set(1.5, 0.75, 0.35);
        rig.head.add(silverCrest);
      } else {
        // M35 Stahlhelm with deep flared coal-scuttle skirt + black-white-red tricolor side decal
        const dome = new THREE.Mesh(helmDomeGeo, germanHelmMat);
        dome.position.set(0, 0.17, 0);
        rig.head.add(dome);
        const skirt = new THREE.Mesh(m35SkirtGeo, germanHelmMat);
        skirt.position.set(0, 0.125, -0.015);
        rig.head.add(skirt);
        const decalRed = new THREE.Mesh(gerDecalRedGeo, germanCrimsonMat);
        decalRed.position.set(0.156, 0.148, 0.035);
        rig.head.add(decalRed);
        const decalWhite = new THREE.Mesh(gerDecalWhiteGeo, germanWhiteMat);
        decalWhite.position.set(0.157, 0.152, 0.035);
        rig.head.add(decalWhite);
      }

      // Dark M36 Bottle-Green Collar + Silver Collar Litzen & Shoulder Epaulettes
      const collar = new THREE.Mesh(gerCollarGeo, germanCollarMat);
      collar.position.set(0, 0.455, 0);
      rig.torso.add(collar);
      for (const side of [-1, 1]) {
        const litz = new THREE.Mesh(collarTabGeo, germanSilverMat);
        litz.position.set(side * 0.072, 0.445, 0.122);
        rig.torso.add(litz);
        const ep = new THREE.Mesh(epauletGeo, germanSilverMat);
        ep.position.set(side * 0.19, 0.48, 0);
        rig.torso.add(ep);
      }

      // Crimson Left-Arm Command Band with White Disc + Iron Cross Bar (distinctive WWII German elite insignia)
      const armBand = new THREE.Mesh(gerArmBandGeo, germanCrimsonMat);
      armBand.position.set(0, -0.075, 0);
      rig.leftArm.add(armBand);
      const disc = new THREE.Mesh(gerDiscGeo, germanWhiteMat);
      disc.position.set(-0.064, -0.075, 0);
      rig.leftArm.add(disc);
      const crossBar = new THREE.Mesh(gerCrossBarGeo, germanWebbingMat);
      crossBar.position.set(-0.066, -0.075, 0);
      rig.leftArm.add(crossBar);

      // Black Leather Combat Belt, Twin Magazine Pouches & Y-Straps
      const belt = new THREE.Mesh(beltGeo, germanWebbingMat);
      belt.position.set(0, 0.06, 0);
      rig.torso.add(belt);
      for (const side of [-1, 1]) {
        const pouch = new THREE.Mesh(pouchGeo, germanWebbingMat);
        pouch.position.set(side * 0.115, 0.08, 0.125);
        rig.torso.add(pouch);
      }
      const strapL = new THREE.Mesh(strapGeo, germanWebbingMat);
      strapL.position.set(-0.08, 0.27, 0);
      strapL.rotation.z = 0.12;
      rig.torso.add(strapL);
      const strapR = new THREE.Mesh(strapGeo, germanWebbingMat);
      strapR.position.set(0.08, 0.27, 0);
      strapR.rotation.z = -0.12;
      rig.torso.add(strapR);

      if (role === 'german_officer') {
        // Knight's Cross (Ritterkreuz) medal at throat + field binoculars
        const rk = new THREE.Mesh(gerRkGeo, germanSilverMat);
        rk.position.set(0, 0.425, 0.128);
        rig.torso.add(rk);
        const bino = new THREE.Mesh(officerBinoGeo, gunSteelMat);
        bino.position.set(0, 0.29, 0.145);
        rig.torso.add(bino);
      } else {
        // Fluted cylindrical steel gas-mask canister strapped diagonally across back
        const canister = new THREE.Mesh(gasCanisterGeo, germanCanisterMat);
        canister.position.set(0, 0.24, -0.165);
        rig.torso.add(canister);
      }
      return;
    }

    // Type 90 Steel Helmet + Brass Star + 3 Khaki Neck Flaps (垂布)
    const dome = new THREE.Mesh(helmDomeGeo, ijaHelmetMat);
    dome.position.set(0, 0.165, 0);
    rig.head.add(dome);

    const brim = new THREE.Mesh(helmBrimGeo, ijaHelmetMat);
    brim.position.set(0, 0.142, 0);
    rig.head.add(brim);

    const star = new THREE.Mesh(helmStarGeo, ijaGoldStarMat);
    star.position.set(0, 0.205, 0.152);
    star.scale.set(1.0, 1.0, 0.35);
    rig.head.add(star);

    // Three trailing sun-shield cloth flaps at rear & sides of helmet
    for (const [fx, fz, ry] of [
      [-0.125, -0.055, -0.95],
      [0, -0.145, 0],
      [0.125, -0.055, 0.95],
    ]) {
      const flap = new THREE.Mesh(neckFlapGeo, ijaFlapMat);
      flap.position.set(fx, 0.065, fz);
      flap.rotation.y = ry;
      rig.head.add(flap);
    }

    // Scarlet Infantry Collar Tabs (赤色襟章)
    for (const side of [-1, 1]) {
      const tab = new THREE.Mesh(collarTabGeo, ijaRedCollarMat);
      tab.position.set(side * 0.068, 0.44, 0.118);
      rig.torso.add(tab);
    }

    // Russet leather belt & twin front ammunition boxes (彈藥盒)
    const belt = new THREE.Mesh(beltGeo, ijaLeatherMat);
    belt.position.set(0, 0.06, 0);
    rig.torso.add(belt);

    for (const side of [-1, 1]) {
      const pouch = new THREE.Mesh(pouchGeo, ijaLeatherMat);
      pouch.position.set(side * 0.11, 0.075, 0.125);
      rig.torso.add(pouch);
    }

    // Crossed leather webbing strap
    const strap = new THREE.Mesh(strapGeo, ijaLeatherMat);
    strap.position.set(0, 0.26, 0);
    strap.rotation.z = 0.46;
    rig.torso.add(strap);

    if (role === 'officer') {
      // Field binoculars hanging on officer chest
      const bino = new THREE.Mesh(officerBinoGeo, gunSteelMat);
      bino.position.set(0, 0.29, 0.145);
      rig.torso.add(bino);
    } else {
      // Full canvas field backpack + rolled blanket on back
      const pack = new THREE.Mesh(packGeo, ijaPackMat);
      pack.position.set(0, 0.27, -0.165);
      rig.torso.add(pack);

      const roll = new THREE.Mesh(rollGeo, ijaFlapMat);
      roll.position.set(0, 0.45, -0.155);
      rig.torso.add(roll);
    }
  };

  // =========================================================================
  // 1. IJA EAST-FLANK FIELD POST (日軍精銳前哨陣地 · X = +13.5 .. +23.0, Z = 35.5 .. 40.5)
  // =========================================================================
  const postGroup = new THREE.Group();
  group.add(postGroup);

  const sandbagGeo = trackGeo(new THREE.BoxGeometry(0.54, 0.24, 0.34));
  const ammoBoxGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.36, 0.42));

  // Sandbag fire-step wall facing North (-Z)
  for (let b = 0; b < 14; b++) {
    const bx = 13.6 + b * 0.68;
    const bag1 = new THREE.Mesh(sandbagGeo, mats.scrollPaper);
    bag1.position.set(bx, 0.14, 35.15);
    bag1.receiveShadow = true;
    postGroup.add(bag1);
    if (b >= 1 && b <= 12) {
      const bag2 = new THREE.Mesh(sandbagGeo, mats.scrollPaper);
      bag2.position.set(bx + 0.06, 0.36, 35.18);
      postGroup.add(bag2);
    }
  }

  // Stacked green/wood heavy munitions crates
  for (const [cx, cz, ry] of [
    [15.4, 38.6, 0.14],
    [16.2, 38.9, -0.22],
    [20.6, 38.4, 0.32],
  ]) {
    const crate = new THREE.Mesh(ammoBoxGeo, ijaPackMat);
    crate.position.set(cx, 0.2, cz);
    crate.rotation.y = ry;
    postGroup.add(crate);
  }

  // Upright IJA Regimental Standard Flagpole at field post
  const postPole = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.036, 0.044, 4.1, 7)),
    mats.darkTimber,
  );
  postPole.position.set(17.9, 2.05, 39.2);
  postGroup.add(postPole);

  const postFinial = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.075, 8, 6)),
    ijaGoldStarMat,
  );
  postFinial.position.set(17.9, 4.14, 39.2);
  postGroup.add(postFinial);

  const postBannerMesh = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(1.45, 0.96, 5, 2)),
    ijaFlagMat,
  );
  postBannerMesh.position.set(18.64, 3.55, 39.2);
  postGroup.add(postBannerMesh);

  // West-Flank IJA Staging Breastwork + Second Regimental Flag (西翼日軍突擊陣地)
  for (let b = 0; b < 12; b++) {
    const bx = -22.2 + b * 0.72;
    const bag1 = new THREE.Mesh(sandbagGeo, mats.scrollPaper);
    bag1.position.set(bx, 0.14, 35.65);
    postGroup.add(bag1);
    if (b >= 1 && b <= 10) {
      const bag2 = new THREE.Mesh(sandbagGeo, mats.scrollPaper);
      bag2.position.set(bx + 0.05, 0.36, 35.68);
      postGroup.add(bag2);
    }
  }
  const westPole = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.036, 0.044, 4.1, 7)),
    mats.darkTimber,
  );
  westPole.position.set(-18.2, 2.05, 39.8);
  postGroup.add(westPole);
  const westBannerMesh = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(1.45, 0.96, 5, 2)),
    ijaFlagMat,
  );
  westBannerMesh.position.set(-17.46, 3.55, 39.8);
  postGroup.add(westBannerMesh);

  // Central-South Super-Elite WWII German Vanguard Fortified Town Square Post (進駐對岸小城廣場 · X = -4.5 .. +1.5, Z = 42.6 .. 44.8)
  for (const [startX, count] of [
    [-4.3, 3],
    [0.2, 3],
  ] as const) {
    for (let b = 0; b < count; b++) {
      const bx = startX + b * 0.68;
      const bag1 = new THREE.Mesh(sandbagGeo, germanCanisterMat);
      bag1.position.set(bx, 0.14, 42.65);
      postGroup.add(bag1);
      const bag2 = new THREE.Mesh(sandbagGeo, germanCanisterMat);
      bag2.position.set(bx + 0.04, 0.36, 42.68);
      postGroup.add(bag2);
    }
  }
  // Twin Steel Anti-Tank Czech Hedgehogs flanking Town Boulevard entrance
  const hedgehogBeamGeo = trackGeo(new THREE.BoxGeometry(0.08, 1.15, 0.08));
  for (const hx of [-4.4, 1.6]) {
    const hh = new THREE.Group();
    hh.position.set(hx, 0.45, 42.75);
    for (const [rx, ry, rz] of [
      [0.55, 0, 0.55],
      [-0.55, 0.7, 0.55],
      [0.55, -0.7, -0.55],
    ]) {
      const bm = new THREE.Mesh(hedgehogBeamGeo, gunSteelMat);
      bm.rotation.set(rx, ry, rz);
      hh.add(bm);
    }
    postGroup.add(hh);
  }
  const gerPole = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.038, 0.046, 4.45, 7)),
    gunSteelMat,
  );
  gerPole.position.set(-4.2, 2.22, 44.5);
  postGroup.add(gerPole);
  const gerBannerMesh = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(1.65, 1.08, 5, 2)),
    germanFlagMat,
  );
  gerBannerMesh.position.set(-3.38, 3.82, 44.5);
  postGroup.add(gerBannerMesh);
  // Secondary flanking WWII German War Standard on East side of Town Square
  const gerPole2 = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.034, 0.042, 4.15, 7)),
    gunSteelMat,
  );
  gerPole2.position.set(1.4, 2.08, 44.5);
  postGroup.add(gerPole2);
  const gerBannerMesh2 = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(1.38, 0.92, 5, 2)),
    germanFlagMat,
  );
  gerBannerMesh2.position.set(2.1, 3.55, 44.5);
  postGroup.add(gerBannerMesh2);

  // West-Center Kingdom of Italy Field Post & Tricolore-Savoy Banner (義大利王國遠征軍前哨 · X = -11.5 .. -5.5, Z = 35.6 .. 39.2)
  for (let b = 0; b < 9; b++) {
    const bx = -11.4 + b * 0.68;
    const bag1 = new THREE.Mesh(sandbagGeo, mats.scrollPaper);
    bag1.position.set(bx, 0.14, 35.65);
    postGroup.add(bag1);
    if (b >= 1 && b <= 7) {
      const bag2 = new THREE.Mesh(sandbagGeo, mats.scrollPaper);
      bag2.position.set(bx + 0.04, 0.36, 35.68);
      postGroup.add(bag2);
    }
  }
  for (const [cx, cz, ry] of [
    [-10.4, 38.6, 0.22],
    [-6.8, 38.8, -0.18],
  ]) {
    const crate = new THREE.Mesh(ammoBoxGeo, italianWebbingMat);
    crate.position.set(cx, 0.2, cz);
    crate.rotation.y = ry;
    postGroup.add(crate);
  }
  const itaPole = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.036, 0.044, 4.1, 7)),
    mats.darkTimber,
  );
  itaPole.position.set(-8.5, 2.05, 39.2);
  postGroup.add(itaPole);
  const itaFinial = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.075, 8, 6)),
    ijaGoldStarMat,
  );
  itaFinial.position.set(-8.5, 4.14, 39.2);
  postGroup.add(itaFinial);
  const itaBannerMesh = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(1.45, 0.96, 5, 2)),
    italianFlagMat,
  );
  itaBannerMesh.position.set(-7.76, 3.55, 39.2);
  postGroup.add(itaBannerMesh);

  // Batch all static sandbags, crates, hedgehogs & flagpoles into ~6 draw calls (skip animated flags)
  mergeStaticMeshesByMaterial(postGroup, {
    skip: new Set<THREE.Object3D>([
      postBannerMesh,
      westBannerMesh,
      gerBannerMesh,
      gerBannerMesh2,
      itaBannerMesh,
    ]),
    freezeMatrices: true,
    trackGeo,
  });

  // =========================================================================
  // 2. FULL AXIS COALITION GROUND FORCES: 42 IJA + 12 GERMAN + 12 ITALIAN (66 TOTAL!)
  //    IJA (42): 3 Officers + 9 Type 99 LMGs + 6 Knee Mortars + 24 Arisaka Bayonet Riflemen
  //    German Super-Elite (12): 1 Officer + 4 MG42 + 2 Panzerschreck Rockets + 5 StG44 Stormtroopers
  //    Kingdom of Italy (12): 1 Bersaglieri Officer + 3 Breda 30 LMGs + 4 Bersaglieri SMGs + 4 Carcano Riflemen
  // =========================================================================
  const squadLayout: Array<{ role: IjaRole; x: number; z: number; phase: number }> = [
    // --- PLATOON 1: East Main Elite Platoon (14 IJA troops, X = +14.0 .. +23.5) ---
    { role: 'lmg', x: 14.4, z: 36.0, phase: 0.1 },
    { role: 'rifle', x: 15.8, z: 36.2, phase: 0.7 },
    { role: 'rifle', x: 17.1, z: 36.1, phase: 1.3 },
    { role: 'lmg', x: 18.4, z: 36.0, phase: 1.9 },
    { role: 'rifle', x: 19.7, z: 36.1, phase: 2.5 },
    { role: 'rifle', x: 21.0, z: 36.2, phase: 3.1 },
    { role: 'lmg', x: 22.3, z: 36.0, phase: 3.7 },
    { role: 'officer', x: 18.2, z: 37.8, phase: 0.4 },
    { role: 'mortar', x: 16.0, z: 38.2, phase: 1.1 },
    { role: 'mortar', x: 20.5, z: 38.2, phase: 2.3 },
    { role: 'rifle', x: 14.2, z: 38.6, phase: 0.9 },
    { role: 'rifle', x: 17.0, z: 39.2, phase: 1.8 },
    { role: 'rifle', x: 19.4, z: 39.2, phase: 2.7 },
    { role: 'rifle', x: 22.2, z: 38.6, phase: 3.5 },

    // --- PLATOON 2: Center-East Assault Platoon (14 IJA troops, X = +6.8 .. +24.8) ---
    { role: 'lmg', x: 7.4, z: 37.2, phase: 0.3 },
    { role: 'rifle', x: 8.7, z: 37.3, phase: 0.8 },
    { role: 'rifle', x: 9.9, z: 37.1, phase: 1.4 },
    { role: 'lmg', x: 11.2, z: 37.2, phase: 2.0 },
    { role: 'rifle', x: 12.5, z: 37.3, phase: 2.6 },
    { role: 'rifle', x: 23.6, z: 37.4, phase: 3.2 },
    { role: 'lmg', x: 24.8, z: 37.2, phase: 3.9 },
    { role: 'officer', x: 12.2, z: 38.4, phase: 0.6 },
    { role: 'mortar', x: 8.6, z: 38.4, phase: 1.5 },
    { role: 'mortar', x: 13.8, z: 38.8, phase: 2.8 },
    { role: 'rifle', x: 15.2, z: 40.6, phase: 1.0 },
    { role: 'rifle', x: 17.8, z: 40.8, phase: 2.1 },
    { role: 'rifle', x: 20.4, z: 40.8, phase: 3.0 },
    { role: 'rifle', x: 23.2, z: 40.4, phase: 4.1 },

    // --- PLATOON 3: West Flank Pincer Assault Platoon (14 IJA troops, clear of West City Wall) ---
    { role: 'lmg', x: -21.8, z: 36.4, phase: 0.2 },
    { role: 'rifle', x: -20.4, z: 36.6, phase: 0.9 },
    { role: 'rifle', x: -19.1, z: 36.5, phase: 1.5 },
    { role: 'lmg', x: -17.8, z: 36.4, phase: 2.2 },
    { role: 'rifle', x: -16.5, z: 36.5, phase: 2.9 },
    { role: 'rifle', x: -15.2, z: 36.6, phase: 3.4 },
    { role: 'lmg', x: -13.9, z: 36.4, phase: 4.0 },
    { role: 'officer', x: -17.8, z: 38.2, phase: 0.5 },
    { role: 'mortar', x: -20.0, z: 38.4, phase: 1.6 },
    { role: 'mortar', x: -15.6, z: 38.2, phase: 2.4 },
    { role: 'rifle', x: -21.6, z: 39.8, phase: 1.2 },
    { role: 'rifle', x: -19.2, z: 39.8, phase: 2.0 },
    { role: 'rifle', x: -17.2, z: 39.0, phase: 3.1 },
    { role: 'rifle', x: -15.4, z: 38.6, phase: 3.8 },

    // --- VANGUARD DETACHMENT: 12 SUPER-ELITE GERMAN PANZERGRENADIER TROOPS (鎮守南城廣場) ---
    { role: 'german_mg42', x: -4.2, z: 42.1, phase: 0.15 },
    { role: 'german_storm', x: -3.2, z: 42.2, phase: 0.85 },
    { role: 'german_mg42', x: -2.1, z: 42.0, phase: 1.55 },
    { role: 'german_storm', x: -0.9, z: 42.2, phase: 2.15 },
    { role: 'german_mg42', x: 0.2, z: 42.0, phase: 2.75 },
    { role: 'german_storm', x: 1.2, z: 42.2, phase: 3.35 },
    { role: 'german_mg42', x: -3.9, z: 43.3, phase: 3.95 },
    { role: 'german_officer', x: -1.5, z: 43.4, phase: 0.45 },
    { role: 'german_rocket', x: -3.1, z: 44.1, phase: 1.35 },
    { role: 'german_rocket', x: 0.4, z: 44.1, phase: 2.45 },
    { role: 'german_storm', x: 1.1, z: 43.3, phase: 1.9 },
    { role: 'german_storm', x: -0.3, z: 44.4, phase: 3.1 },

    // --- ITALIAN EXPEDITIONARY DETACHMENT: 12 KINGDOM OF ITALY BERSAGLIERI & INFANTRY (進駐西中翼 · X = -11.2 .. -6.0) ---
    { role: 'italian_breda', x: -11.2, z: 36.3, phase: 0.25 },
    { role: 'italian_bersaglieri', x: -9.9, z: 36.2, phase: 0.95 },
    { role: 'italian_rifle', x: -8.6, z: 36.3, phase: 1.65 },
    { role: 'italian_breda', x: -7.3, z: 36.2, phase: 2.25 },
    { role: 'italian_bersaglieri', x: -6.0, z: 36.3, phase: 2.95 },
    { role: 'italian_officer', x: -8.5, z: 37.9, phase: 0.55 },
    { role: 'italian_breda', x: -10.2, z: 37.2, phase: 1.25 },
    { role: 'italian_rifle', x: -6.6, z: 37.2, phase: 2.05 },
    { role: 'italian_rifle', x: -10.8, z: 38.3, phase: 1.5 },
    { role: 'italian_bersaglieri', x: -9.6, z: 38.6, phase: 2.6 },
    { role: 'italian_rifle', x: -7.4, z: 38.6, phase: 3.25 },
    { role: 'italian_bersaglieri', x: -6.2, z: 38.3, phase: 3.9 },
  ];

  const soldiers: IjaSoldierUnit[] = squadLayout.map((cfg, idx) => {
    const isGerman = cfg.role.startsWith('german_');
    const isItalian = cfg.role.startsWith('italian_');
    const rig = createCraftsman(
      mats,
      trackGeo,
      cfg.role === 'german_officer'
        ? germanOfficerCoatMat
        : isGerman
          ? germanUniformMat
          : isItalian
            ? italianUniformMat
            : ijaUniformMat,
      'cap',
      false,
    );
    dressEliteSoldier(rig, cfg.role);

    let muzzleAnchor: THREE.Object3D | null = null;
    let muzzleMesh: THREE.Mesh | null = null;
    let flagMesh: THREE.Mesh | null = null;

    if (cfg.role === 'officer') {
      const katana = buildOfficerKatana();
      katana.position.set(-0.02, -0.18, 0.12);
      katana.rotation.x = Math.PI * 0.34;
      rig.rightForearm.add(katana);

      const staff = new THREE.Mesh(officerStaffGeo, mats.darkTimber);
      staff.position.set(0.02, 0.68, 0.06);
      rig.leftForearm.add(staff);

      const fMesh = new THREE.Mesh(officerFlagGeo, ijaFlagMat);
      fMesh.position.set(0.48, 1.54, 0.06);
      rig.leftForearm.add(fMesh);
      flagMesh = fMesh;
    } else if (cfg.role === 'german_officer') {
      const built = buildGermanStg44();
      built.weapon.position.set(-0.04, -0.18, 0.16);
      built.weapon.rotation.x = Math.PI * 0.46;
      rig.rightForearm.add(built.weapon);
      muzzleAnchor = built.muzzleAnchor;
      muzzleMesh = built.muzzleMesh;

      const staff = new THREE.Mesh(officerStaffGeo, gunSteelMat);
      staff.position.set(0.02, 0.68, 0.06);
      rig.leftForearm.add(staff);
      const fMesh = new THREE.Mesh(officerFlagGeo, germanFlagMat);
      fMesh.position.set(0.48, 1.54, 0.06);
      rig.leftForearm.add(fMesh);
      flagMesh = fMesh;
    } else if (cfg.role === 'german_mg42') {
      const built = buildGermanMg42();
      built.weapon.position.set(-0.04, -0.18, 0.16);
      built.weapon.rotation.x = Math.PI * 0.47;
      rig.rightForearm.add(built.weapon);
      muzzleAnchor = built.muzzleAnchor;
      muzzleMesh = built.muzzleMesh;
    } else if (cfg.role === 'german_rocket') {
      const built = buildGermanPanzerschreck();
      built.weapon.position.set(0.02, -0.12, 0.08);
      built.weapon.rotation.x = Math.PI * 0.42;
      rig.rightForearm.add(built.weapon);
      muzzleAnchor = built.muzzleAnchor;
      muzzleMesh = built.muzzleMesh;
    } else if (cfg.role === 'german_storm') {
      const built = buildGermanStg44();
      built.weapon.position.set(-0.04, -0.18, 0.16);
      built.weapon.rotation.x = Math.PI * 0.46;
      rig.rightForearm.add(built.weapon);
      muzzleAnchor = built.muzzleAnchor;
      muzzleMesh = built.muzzleMesh;
    } else if (cfg.role === 'lmg') {
      const built = buildType99Lmg();
      built.weapon.position.set(-0.04, -0.18, 0.16);
      built.weapon.rotation.x = Math.PI * 0.47;
      rig.rightForearm.add(built.weapon);
      muzzleAnchor = built.muzzleAnchor;
      muzzleMesh = built.muzzleMesh;
    } else if (cfg.role === 'mortar') {
      const built = buildType89KneeMortar();
      built.weapon.position.set(-0.02, -0.22, 0.12);
      built.weapon.rotation.x = Math.PI * 0.18;
      rig.rightForearm.add(built.weapon);
      muzzleAnchor = built.muzzleAnchor;
      muzzleMesh = built.muzzleMesh;
    } else if (cfg.role === 'italian_officer') {
      const built = buildItalianBerettaM38();
      built.weapon.position.set(-0.04, -0.18, 0.16);
      built.weapon.rotation.x = Math.PI * 0.46;
      rig.rightForearm.add(built.weapon);
      muzzleAnchor = built.muzzleAnchor;
      muzzleMesh = built.muzzleMesh;

      const staff = new THREE.Mesh(officerStaffGeo, mats.darkTimber);
      staff.position.set(0.02, 0.68, 0.06);
      rig.leftForearm.add(staff);
      const fMesh = new THREE.Mesh(officerFlagGeo, italianFlagMat);
      fMesh.position.set(0.48, 1.54, 0.06);
      rig.leftForearm.add(fMesh);
      flagMesh = fMesh;
    } else if (cfg.role === 'italian_bersaglieri') {
      const built = buildItalianBerettaM38();
      built.weapon.position.set(-0.04, -0.18, 0.16);
      built.weapon.rotation.x = Math.PI * 0.46;
      rig.rightForearm.add(built.weapon);
      muzzleAnchor = built.muzzleAnchor;
      muzzleMesh = built.muzzleMesh;
    } else if (cfg.role === 'italian_breda') {
      const built = buildItalianBreda30();
      built.weapon.position.set(-0.04, -0.18, 0.16);
      built.weapon.rotation.x = Math.PI * 0.47;
      rig.rightForearm.add(built.weapon);
      muzzleAnchor = built.muzzleAnchor;
      muzzleMesh = built.muzzleMesh;
    } else {
      const built = buildArisakaWithBayonet();
      built.weapon.position.set(-0.04, -0.18, 0.18);
      built.weapon.rotation.x = Math.PI * 0.46;
      rig.rightForearm.add(built.weapon);
      muzzleAnchor = built.muzzleAnchor;
      muzzleMesh = built.muzzleMesh;
    }

    // Attach patrol flashlight (chest-mounted on banner officers, left-hand on troops)
    const flashlightGroup = attachPatrolFlashlight(
      rig,
      'axis',
      cfg.role === 'officer' || cfg.role === 'german_officer' || cfg.role === 'italian_officer'
        ? 'chest'
        : 'leftHand',
    );

    // Merge static same-material sub-meshes inside each rigid soldier bone (slashing ~1,000+ draw calls)
    const rigSkip = new Set<THREE.Object3D>([flashlightGroup]);
    if (muzzleAnchor) rigSkip.add(muzzleAnchor);
    if (muzzleMesh) rigSkip.add(muzzleMesh);
    if (flagMesh) rigSkip.add(flagMesh);
    optimizeCraftsmanRig(rig, rigSkip, trackGeo);

    rig.root.position.set(cfg.x, 0.02, cfg.z);
    rig.root.rotation.y = Math.PI; // Facing North (-Z) toward our defenders
    group.add(rig.root);

    // Super-Elite Germans carry heavy M35 armor & stamina (200-240 HP); Italians (135-200 HP); IJA (115-180 HP)
    const maxHp =
      cfg.role === 'german_officer'
        ? 240
        : cfg.role === 'german_mg42'
          ? 220
          : cfg.role === 'german_rocket' || cfg.role === 'german_storm' || cfg.role === 'italian_officer'
            ? 200
            : cfg.role === 'officer'
              ? 180
              : cfg.role === 'italian_breda' || cfg.role === 'italian_bersaglieri'
                ? 155
                : cfg.role === 'lmg'
                  ? 140
                  : cfg.role === 'italian_rifle'
                    ? 135
                    : cfg.role === 'mortar'
                      ? 125
                      : 115;

    return {
      rig,
      role: cfg.role,
      muzzleAnchor,
      muzzleMesh,
      flagMesh,
      flashlightGroup,
      spawnX: cfg.x,
      spawnZ: cfg.z,
      curX: cfg.x,
      curY: 0.02,
      curZ: cfg.z,
      curYaw: Math.PI,
      hp: maxHp,
      maxHp,
      alive: true,
      deathTimer: 0,
      velX: 0,
      velY: 0,
      velZ: 0,
      fallT: 0,
      fallDir: idx % 2 === 0 ? -1 : 1,
      fallRoll: ((idx % 3) - 1) * 0.25,
      hitFlinch: 0,
      fireCooldown: 0.25 + (idx % 5) * 0.16,
      burstLeft: cfg.role === 'german_mg42' ? 5 : cfg.role === 'lmg' ? 3 : 0,
      muzzleFlashAge: 99,
      phase: cfg.phase,
      walkPhase: cfg.phase,
      moveBlend: 0,
      wasMoving: false,
      retargetTimer: (idx % 9) * 0.025,
      cachedTarget: null,
      siegeLadderIdx: -1,
      siegeRole: 'none',
      climbT: 0,
    };
  });

  // =========================================================================
  // 4. SIEGE SCALING LADDERS (攻城爬梯 · 4架重型雲梯，隨日德攻城部隊推進、架梯、攀登南京城牆!)
  // =========================================================================
  const LADDER_LEN = 5.75;
  const LADDER_PLANTED_PITCH = -0.295; // Leans North (-Z) by ~1.67m, reaching Y=5.50m over the 5.22m wall
  const LADDER_CARRY_PITCH = -Math.PI * 0.5;

  const ladderWoodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6f4d2c,
      roughness: 0.88,
      metalness: 0.04,
    }),
  );
  const ladderIronMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x26292e,
      roughness: 0.48,
      metalness: 0.68,
    }),
  );
  const ladderRailGeo = trackGeo(new THREE.BoxGeometry(0.072, LADDER_LEN, 0.088));
  const ladderRungGeo = trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.64, 6));
  ladderRungGeo.rotateZ(Math.PI / 2);
  const ladderHookArmGeo = trackGeo(new THREE.BoxGeometry(0.056, 0.056, 0.36));
  const ladderHookTipGeo = trackGeo(new THREE.BoxGeometry(0.056, 0.28, 0.056));
  const ladderFootGeo = trackGeo(new THREE.ConeGeometry(0.046, 0.16, 6));
  ladderFootGeo.rotateX(Math.PI);
  const ladderBraceGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.042, 0.036));
  const ladderStripGeo = trackGeo(new THREE.BoxGeometry(0.082, 0.24, 0.098));

  interface SiegeLadderUnit {
    group: THREE.Group;
    wallX: number;
    corridorX: number;
    stowX: number;
    stowZ: number;
    isGerman: boolean;
    curX: number;
    curY: number;
    curZ: number;
    curPitch: number;
    curYaw: number;
    state: 'stowed' | 'carrying' | 'raising' | 'planted';
    raiseT: number;
    frontBearerIdx: number;
    rearBearerIdx: number;
    climberIdxs: number[];
  }

  const ladderSpecs = [
    { wallX: -8.7, corridorX: -15.4, stowX: -7.2, stowZ: 38.2, isGerman: true },
    { wallX: 5.7, corridorX: 13.0, stowX: 4.4, stowZ: 38.2, isGerman: false },
    { wallX: -16.3, corridorX: -16.8, stowX: -16.4, stowZ: 38.8, isGerman: false },
    { wallX: 13.3, corridorX: 13.6, stowX: 14.0, stowZ: 38.8, isGerman: true },
  ];

  const siegeLadders: SiegeLadderUnit[] = ladderSpecs.map((spec) => {
    const lg = new THREE.Group();
    const accentMat = spec.isGerman ? germanCrimsonMat : ijaGoldStarMat;

    // Twin heavy vertical timber side rails
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(ladderRailGeo, ladderWoodMat);
      rail.position.set(side * 0.31, LADDER_LEN * 0.5, 0);
      rail.castShadow = true;
      lg.add(rail);

      // Spiked iron ground shoes at ladder base
      const foot = new THREE.Mesh(ladderFootGeo, ladderIronMat);
      foot.position.set(side * 0.31, 0.04, 0);
      lg.add(foot);

      // Forged iron grappling hook at ladder top (bites over the Nanjing wall parapet!)
      const hookArm = new THREE.Mesh(ladderHookArmGeo, ladderIronMat);
      hookArm.position.set(side * 0.31, LADDER_LEN - 0.03, -0.18);
      lg.add(hookArm);

      const hookTip = new THREE.Mesh(ladderHookTipGeo, ladderIronMat);
      hookTip.position.set(side * 0.31, LADDER_LEN - 0.16, -0.34);
      lg.add(hookTip);

      // Faction cloth/paint identification band near top & mid rail
      const band = new THREE.Mesh(ladderStripGeo, accentMat);
      band.position.set(side * 0.31, LADDER_LEN * 0.72, 0);
      lg.add(band);
    }

    // 14 sturdy timber rungs
    for (let r = 0; r < 14; r++) {
      const rung = new THREE.Mesh(ladderRungGeo, ladderWoodMat);
      rung.position.set(0, 0.34 + r * 0.385, 0);
      lg.add(rung);
    }

    // Iron reinforcement cross-braces
    for (const by of [0.95, 2.85, 4.75]) {
      const brace = new THREE.Mesh(ladderBraceGeo, ladderIronMat);
      brace.position.set(0, by, 0.045);
      lg.add(brace);
    }

    mergeStaticMeshesByMaterial(lg, { trackGeo });
    lg.position.set(spec.stowX, 0.24, spec.stowZ);
    lg.rotation.set(LADDER_CARRY_PITCH, 0, 0);
    group.add(lg);

    return {
      group: lg,
      wallX: spec.wallX,
      corridorX: spec.corridorX,
      stowX: spec.stowX,
      stowZ: spec.stowZ,
      isGerman: spec.isGerman,
      curX: spec.stowX,
      curY: 0.24,
      curZ: spec.stowZ,
      curPitch: LADDER_CARRY_PITCH,
      curYaw: 0,
      state: 'stowed',
      raiseT: 0,
      frontBearerIdx: -1,
      rearBearerIdx: -1,
      climberIdxs: [],
    };
  });

  const releaseSoldierFromSiege = (u: IjaSoldierUnit, idx: number) => {
    if (u.siegeLadderIdx >= 0 && u.siegeLadderIdx < siegeLadders.length) {
      const ld = siegeLadders[u.siegeLadderIdx];
      if (ld.frontBearerIdx === idx) ld.frontBearerIdx = -1;
      if (ld.rearBearerIdx === idx) ld.rearBearerIdx = -1;
      const ci = ld.climberIdxs.indexOf(idx);
      if (ci >= 0) ld.climberIdxs.splice(ci, 1);
    }
    u.siegeLadderIdx = -1;
    u.siegeRole = 'none';
    u.climbT = 0;
  };

  const pickAvailableSiegeSoldier = (
    ladderX: number,
    ladderZ: number,
    preferGerman: boolean,
  ): number => {
    let bestIdx = -1;
    let bestScore = Infinity;
    for (let s = 0; s < soldiers.length; s++) {
      const cand = soldiers[s];
      if (!cand.alive || cand.siegeLadderIdx >= 0) continue;
      if (
        cand.role !== 'rifle' &&
        cand.role !== 'german_storm' &&
        cand.role !== 'italian_rifle' &&
        cand.role !== 'italian_bersaglieri'
      ) {
        continue;
      }
      const dist = Math.hypot(cand.curX - ladderX, cand.curZ - ladderZ);
      const factionBonus =
        (preferGerman && (cand.role === 'german_storm' || cand.role === 'italian_bersaglieri')) ||
        (!preferGerman && (cand.role === 'rifle' || cand.role === 'italian_rifle'))
          ? -8.0
          : 0;
      const score = dist + factionBonus;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = s;
      }
    }
    return bestIdx;
  };

  // =========================================================================
  // 3. POOLED TRACERS (InstancedMesh), TYPE 89 KNEE-MORTAR GRENADES & BLASTS
  // =========================================================================
  const MAX_TRACERS = 96;
  const tracerGeo = trackGeo(new THREE.BoxGeometry(0.048, 0.048, 1.05));
  const tracerMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff6b2b,
      transparent: true,
      opacity: 0.94,
    }),
  );
  const tracerInst = new THREE.InstancedMesh(tracerGeo, tracerMat, MAX_TRACERS);
  tracerInst.frustumCulled = false;
  tracerInst.visible = false;
  group.add(tracerInst);

  const tracers: IjaTracer[] = Array.from({ length: MAX_TRACERS }, () => ({
    active: false,
    startX: 0,
    startY: 0,
    startZ: 0,
    endX: 0,
    endY: 0,
    endZ: 0,
    age: 0,
    duration: 0.24,
  }));
  let nextTracerIdx = 0;
  let activeTracerCount = 0;

  const MAX_GRENADES = 24;
  const grenadeGeo = trackGeo(new THREE.CapsuleGeometry(0.065, 0.16, 4, 6));
  const grenadeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffb347,
      emissive: 0xff4514,
      emissiveIntensity: 1.25,
      roughness: 0.35,
      metalness: 0.4,
    }),
  );
  const grenades: IjaKneeGrenade[] = Array.from({ length: MAX_GRENADES }, () => {
    const mesh = new THREE.Mesh(grenadeGeo, grenadeMat);
    mesh.visible = false;
    group.add(mesh);
    return {
      active: false,
      mesh,
      startX: 0,
      startY: 0,
      startZ: 0,
      endX: 0,
      endZ: 0,
      peakHeight: 7.5,
      age: 0,
      flightDur: 1.25,
      dmg: 38,
      blastRadius: 3.8,
    };
  });
  let nextGrenadeIdx = 0;

  const MAX_BLASTS = 16;
  const blastFireGeo = trackGeo(new THREE.SphereGeometry(0.65, 8, 6));
  const blastRingGeo = trackGeo(new THREE.RingGeometry(0.35, 0.72, 16));
  blastRingGeo.rotateX(-Math.PI / 2);
  const blastSmokeGeo = trackGeo(new THREE.DodecahedronGeometry(0.62, 0));

  const blasts: IjaGrenadeBlast[] = Array.from({ length: MAX_BLASTS }, () => {
    const fMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff8c2b,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        userData: { dynamicMaterial: true },
      }),
    );
    const rMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffd27a,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
        userData: { dynamicMaterial: true },
      }),
    );
    const sMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x35322e,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
        userData: { dynamicMaterial: true },
      }),
    );
    const fireball = new THREE.Mesh(blastFireGeo, fMat);
    const ring = new THREE.Mesh(blastRingGeo, rMat);
    const smoke = new THREE.Mesh(blastSmokeGeo, sMat);
    fireball.visible = false;
    ring.visible = false;
    smoke.visible = false;
    group.add(fireball, ring, smoke);
    return { active: false, fireball, ring, smoke, age: 0, duration: 0.95 };
  });
  let nextBlastIdx = 0;

  // Zero-GC scratch objects & pre-allocated render info buffer
  const _dummy = new THREE.Object3D();
  const _muzzleWorld = new THREE.Vector3();
  const _lookVec = new THREE.Vector3();
  const _nearestScratch: IjaNearestAlive = { idx: 0, x: 0, z: 0, dist: 0 };
  const _unitInfoBuffer: IjaUnitRenderInfo[] = soldiers.map((s) => ({
    x: s.curX,
    y: s.curY,
    z: s.curZ,
    hp: s.hp,
    maxHp: s.maxHp,
    alive: true,
  }));

  const spawnTracer = (
    sx: number,
    sy: number,
    sz: number,
    ex: number,
    ey: number,
    ez: number,
  ) => {
    const tr = tracers[nextTracerIdx % MAX_TRACERS];
    nextTracerIdx += 1;
    if (!tr.active) activeTracerCount += 1;
    tr.active = true;
    tr.startX = sx;
    tr.startY = sy;
    tr.startZ = sz;
    tr.endX = ex;
    tr.endY = ey;
    tr.endZ = ez;
    tr.age = 0;
    const dist = Math.hypot(ex - sx, ez - sz);
    tr.duration = THREE.MathUtils.clamp(dist / 58, 0.14, 0.36);
  };

  const spawnBlast = (x: number, z: number) => {
    const bl = blasts[nextBlastIdx % MAX_BLASTS];
    nextBlastIdx += 1;
    bl.active = true;
    bl.age = 0;
    bl.fireball.position.set(x, 0.45, z);
    bl.ring.position.set(x, 0.06, z);
    bl.smoke.position.set(x, 0.65, z);
    bl.fireball.visible = true;
    bl.ring.visible = true;
    bl.smoke.visible = true;
  };

  const respawnSoldier = (u: IjaSoldierUnit) => {
    u.alive = true;
    u.hp = u.maxHp;
    u.deathTimer = 0;
    u.fallT = 0;
    u.velX = 0;
    u.velY = 0;
    u.velZ = 0;
    u.hitFlinch = 0;
    u.curX = u.spawnX;
    u.curY = 0.02;
    u.curZ = u.spawnZ;
    u.curYaw = Math.PI;
    u.rig.root.position.set(u.curX, u.curY, u.curZ);
    u.rig.root.rotation.set(0, Math.PI, 0);
    u.deathKind = undefined;
    u.staggerTimer = 0;
    u.woundStage = 0;
    if (u.ragdoll) {
      resetEnemyRagdoll(u.ragdoll, u.rig, Math.PI);
    } else {
      u.rig.hips.position.y = 0.84;
      u.rig.torso.rotation.x = 0;
      u.rig.head.rotation.set(0, 0, 0);
    }
    u.rig.root.visible = true;
    if (u.rig.root.children[0]) u.rig.root.children[0].visible = true;
  };

  const damageUnit = (
    idx: number,
    dmg: number,
    dirX: number,
    dirZ: number,
    blastPower = 0,
    isHeadshot = false,
  ): boolean => {
    if (idx < 0 || idx >= soldiers.length) return false;
    const u = soldiers[idx];
    if (!u.alive) return false;

    // German M35 heavy combat kit grants 30% mitigation; Italian M33 & IJA Type 90 steel helmets grant 20%/15%
    const armorMult = u.role.startsWith('german_')
      ? 0.7
      : u.role.startsWith('italian_')
        ? 0.8
        : 0.85;
    const effective = isHeadshot ? 9999 : Math.max(4, dmg * armorMult);
    u.hp = Math.max(0, u.hp - effective);
    u.hitFlinch = 1.0;

    if (u.hp > 0) {
      u.woundStage = Math.min(3, (u.woundStage ?? 0) + 1);
      u.staggerTimer = Math.max(u.staggerTimer ?? 0, 0.65 + u.woundStage * 0.22);
      return false;
    }

    u.alive = false;
    u.deathTimer = 0;
    u.fallT = 0;
    const dKind = blastPower > 0 ? 'blast' : isHeadshot ? 'headshot' : 'body';
    u.deathKind = dKind;
    if (isHeadshot) {
      u.fallDir = -1;
    }
    releaseSoldierFromSiege(u, idx);
    if (u.muzzleMesh) u.muzzleMesh.visible = false;
    if (u.rig.root.children[0]) u.rig.root.children[0].visible = false;

    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    if (blastPower > 0) {
      u.velX = nx * (3.4 + blastPower * 5.2);
      u.velZ = nz * (3.4 + blastPower * 5.2);
      u.velY = 3.8 + blastPower * 4.2;
      u.curY = Math.max(u.curY, 0.25);
    } else if (isHeadshot) {
      u.velX = nx * 1.9;
      u.velZ = nz * 1.9;
      u.velY = 0;
    } else {
      u.velX = nx * 0.78;
      u.velZ = nz * 0.78;
      u.velY = 0;
    }

    if (!u.ragdoll) u.ragdoll = createEnemyRagdollState();
    initEnemyRagdoll(
      u.ragdoll,
      u.rig,
      u.curYaw,
      nx,
      nz,
      dKind,
      idx * 19.1 + u.curX * 2.3 + u.curZ * 1.7,
      blastPower,
    );
    return true;
  };

  const damageUnitsInRadius = (
    impactX: number,
    impactZ: number,
    radius: number,
    baseDamage: number,
    blastPower = 1.1,
  ): number => {
    let kills = 0;
    const rSq = radius * radius;
    for (let i = 0; i < soldiers.length; i++) {
      const u = soldiers[i];
      if (!u.alive) continue;
      const dx = u.curX - impactX;
      const dz = u.curZ - impactZ;
      const d2 = dx * dx + dz * dz;
      if (d2 <= rSq) {
        const dist = Math.sqrt(d2);
        const falloff = Math.max(0.35, 1 - dist / (radius + 0.5));
        if (damageUnit(i, baseDamage * falloff, dx || 0.2, dz || 0.5, blastPower * falloff)) {
          kills += 1;
        }
      }
    }
    return kills;
  };

  const findNearestAliveUnit = (fromX: number, fromZ: number): IjaNearestAlive | null => {
    let bestIdx = -1;
    let bestD2 = Infinity;
    for (let i = 0; i < soldiers.length; i++) {
      const u = soldiers[i];
      if (!u.alive) continue;
      const dx = u.curX - fromX;
      const dz = u.curZ - fromZ;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) return null;
    const best = soldiers[bestIdx];
    _nearestScratch.idx = bestIdx;
    _nearestScratch.x = best.curX;
    _nearestScratch.z = best.curZ;
    _nearestScratch.dist = Math.sqrt(bestD2);
    return _nearestScratch;
  };

  const _ijaPushedFlags = new Uint8Array(soldiers.length);

  const respawnAll = () => {
    for (let i = 0; i < soldiers.length; i++) {
      if (!soldiers[i].alive) {
        respawnSoldier(soldiers[i]);
      } else {
        soldiers[i].hp = soldiers[i].maxHp;
      }
    }
  };

  const _colOut: XZOut = { x: 0, z: 0 };
  const _wallHit: BulletRaycastHit = { hit: false, t: 1, x: 0, y: 0, z: 0 };

  const update = (
    elapsedSec: number,
    deltaSec: number,
    activeDefense: boolean,
    enemyOrder: IjaEnemyOrder,
    ijaAttack: boolean,
    enemyTargetPoint: { x: number; z: number } | null,
    isOnFire: boolean,
    findNearestFriendly: (fromX: number, fromZ: number) => IjaTargetHit | null,
    onDealDirectDamage: (
      kind: 'regular' | 'police',
      idx: number,
      dmg: number,
      dirX: number,
      dirZ: number,
    ) => void,
    onGrenadeImpact: (impactX: number, impactZ: number, blastRadius: number, dmg: number) => void,
    onEnemyShot?: (isAuto?: boolean) => void,
    onMortarBlast?: () => void,
    nightFlashlightOn = false,
    nanjingGateZ = -22.0,
    nanjingProgress = 0.0,
    worldColliders?: WorldColliderBox[],
    worldColliderCount = 0,
    onGateSiegeHit?: (dmg: number) => void,
  ) => {
    const dt = Math.min(Math.max(deltaSec, 0.001), 0.05);

    // Gentle wind wave on East IJA, West IJA, German Super-Elite & Kingdom of Italy banners
    postBannerMesh.rotation.y = Math.sin(elapsedSec * 3.3 + 0.6) * 0.16;
    westBannerMesh.rotation.y = Math.sin(elapsedSec * 3.1 + 1.8) * 0.16;
    gerBannerMesh.rotation.y = Math.sin(elapsedSec * 3.45 + 1.1) * 0.17;
    gerBannerMesh2.rotation.y = Math.sin(elapsedSec * 3.35 + 2.4) * 0.17;
    itaBannerMesh.rotation.y = Math.sin(elapsedSec * 3.25 + 0.9) * 0.17;

    const attacking =
      !isOnFire && (ijaAttack || enemyOrder === 'assault' || enemyOrder === 'surge');
    const defendingCity = !isOnFire && !attacking && enemyOrder === 'defense';
    const weaponsHot = !isOnFire && (attacking || activeDefense || defendingCity);
    const sieging =
      !isOnFire &&
      nanjingProgress >= 0.22 &&
      (ijaAttack || activeDefense || enemyOrder === 'assault' || enemyOrder === 'surge');
    const wallFaceZ = nanjingGateZ + 1.4;
    const ladderFootZ = wallFaceZ + 1.75;
    const siheyuanInMiddle = nanjingGateZ < 0;

    // Advance the 4 Siege Scaling Ladders (stowed -> carrying -> raising -> planted against Nanjing Wall)
    for (let li = 0; li < siegeLadders.length; li++) {
      const ld = siegeLadders[li];
      if (!sieging) {
        if (ld.frontBearerIdx >= 0) {
          releaseSoldierFromSiege(soldiers[ld.frontBearerIdx], ld.frontBearerIdx);
        }
        if (ld.rearBearerIdx >= 0) {
          releaseSoldierFromSiege(soldiers[ld.rearBearerIdx], ld.rearBearerIdx);
        }
        while (ld.climberIdxs.length > 0) {
          const ci = ld.climberIdxs[ld.climberIdxs.length - 1];
          soldiers[ci].curY = 0.02;
          releaseSoldierFromSiege(soldiers[ci], ci);
        }
        ld.state = 'stowed';
        ld.raiseT = 0;
        const returnAlpha = 1 - Math.exp(-3.2 * dt);
        ld.curX = THREE.MathUtils.lerp(ld.curX, ld.stowX, returnAlpha);
        ld.curY = THREE.MathUtils.lerp(ld.curY, 0.24, returnAlpha);
        ld.curZ = THREE.MathUtils.lerp(ld.curZ, ld.stowZ, returnAlpha);
        ld.curPitch = THREE.MathUtils.lerp(ld.curPitch, LADDER_CARRY_PITCH, returnAlpha);
        ld.curYaw = lerpAngle(ld.curYaw, 0, returnAlpha);
        ld.group.position.set(ld.curX, ld.curY, ld.curZ);
        ld.group.rotation.set(ld.curPitch, ld.curYaw, 0);
        continue;
      }

      if (ld.state === 'stowed') {
        ld.state = 'carrying';
        ld.raiseT = 0;
      }

      if (ld.state === 'carrying') {
        // Ensure living front & rear ladder bearers are assigned
        if (ld.frontBearerIdx < 0 || !soldiers[ld.frontBearerIdx].alive) {
          const picked = pickAvailableSiegeSoldier(ld.curX, ld.curZ - 3.6, ld.isGerman);
          if (picked >= 0) {
            ld.frontBearerIdx = picked;
            soldiers[picked].siegeLadderIdx = li;
            soldiers[picked].siegeRole = 'bearer_front';
          }
        }
        if (ld.rearBearerIdx < 0 || !soldiers[ld.rearBearerIdx].alive) {
          const picked = pickAvailableSiegeSoldier(ld.curX, ld.curZ - 0.8, ld.isGerman);
          if (picked >= 0) {
            ld.rearBearerIdx = picked;
            soldiers[picked].siegeLadderIdx = li;
            soldiers[picked].siegeRole = 'bearer_rear';
          }
        }

        const hasFront = ld.frontBearerIdx >= 0 && soldiers[ld.frontBearerIdx].alive;
        const hasRear = ld.rearBearerIdx >= 0 && soldiers[ld.rearBearerIdx].alive;
        const sinL = Math.sin(ld.curYaw);
        const cosL = Math.cos(ld.curYaw);
        const frontAnchorX = ld.curX - sinL * 4.35 - cosL * 0.36;
        const frontAnchorZ = ld.curZ - cosL * 4.35 + sinL * 0.36;
        const rearAnchorX = ld.curX - sinL * 0.72 - cosL * 0.36;
        const rearAnchorZ = ld.curZ - cosL * 0.72 + sinL * 0.36;
        const bearersReady =
          (hasFront && Math.hypot(soldiers[ld.frontBearerIdx].curX - frontAnchorX, soldiers[ld.frontBearerIdx].curZ - frontAnchorZ) < 3.6) ||
          (hasRear && Math.hypot(soldiers[ld.rearBearerIdx].curX - rearAnchorX, soldiers[ld.rearBearerIdx].curZ - rearAnchorZ) < 3.6);

        // Route around Siheyuan outer walls when Nanjing sits behind the Siheyuan
        const targetX = siheyuanInMiddle && ld.curZ > -14.8 ? ld.corridorX : ld.wallX;
        const targetZ = ladderFootZ;
        const ldx = targetX - ld.curX;
        const ldz = targetZ - ld.curZ;
        const distWall = Math.hypot(ldx, ldz);

        if (bearersReady && distWall > 0.35) {
          const carrySpeed = hasFront && hasRear ? 6.4 : 4.2;
          const step = Math.min(distWall, carrySpeed * dt);
          ld.curX += (ldx / distWall) * step;
          ld.curZ += (ldz / distWall) * step;
          ld.curY = THREE.MathUtils.lerp(
            ld.curY,
            1.36 + Math.abs(Math.sin(elapsedSec * 9.5 + li)) * 0.06,
            1 - Math.exp(-10 * dt),
          );
          // Point ladder forward along march direction (yaw=0 points -Z when pitch=-PI/2)
          const marchYaw = Math.atan2(-ldx, -ldz);
          ld.curYaw = lerpAngle(ld.curYaw, marchYaw, 1 - Math.exp(-6.5 * dt));
          ld.curPitch = THREE.MathUtils.lerp(ld.curPitch, LADDER_CARRY_PITCH, 1 - Math.exp(-8 * dt));
        } else if (!bearersReady) {
          // Rest ladder on the ground while bearers sprint over to hoist it
          ld.curY = THREE.MathUtils.lerp(ld.curY, 0.16, 1 - Math.exp(-7 * dt));
          ld.curPitch = THREE.MathUtils.lerp(ld.curPitch, LADDER_CARRY_PITCH, 1 - Math.exp(-8 * dt));
        }

        if (Math.abs(ld.curZ - ladderFootZ) < 0.95 && Math.abs(ld.curX - ld.wallX) < 1.3) {
          ld.state = 'raising';
          ld.raiseT = 0;
        }
      } else if (ld.state === 'raising') {
        ld.raiseT = Math.min(1, ld.raiseT + dt * 1.45);
        const ease = 1 - Math.pow(1 - ld.raiseT, 3);
        ld.curX = THREE.MathUtils.lerp(ld.curX, ld.wallX, 1 - Math.exp(-9 * dt));
        ld.curZ = THREE.MathUtils.lerp(ld.curZ, ladderFootZ, 1 - Math.exp(-9 * dt));
        ld.curY = THREE.MathUtils.lerp(1.28, 0.02, ease);
        ld.curPitch = THREE.MathUtils.lerp(LADDER_CARRY_PITCH, LADDER_PLANTED_PITCH, ease);
        ld.curYaw = lerpAngle(ld.curYaw, 0, 1 - Math.exp(-10 * dt));
        if (ld.raiseT >= 1) {
          ld.state = 'planted';
          // Bearers immediately become the first climbers up the newly planted ladder!
          const bFront = ld.frontBearerIdx;
          const bRear = ld.rearBearerIdx;
          ld.frontBearerIdx = -1;
          ld.rearBearerIdx = -1;
          for (const bi of [bFront, bRear]) {
            if (bi >= 0 && soldiers[bi].alive) {
              soldiers[bi].siegeRole = 'climber';
              soldiers[bi].climbT = 0;
              if (!ld.climberIdxs.includes(bi)) ld.climberIdxs.push(bi);
            }
          }
        }
      } else if (ld.state === 'planted') {
        // Track Nanjing wall smoothly even if user toggles 隱藏四合院 mid-siege
        ld.curX = ld.wallX;
        ld.curY = 0.02;
        ld.curZ = THREE.MathUtils.lerp(ld.curZ, ladderFootZ, 1 - Math.exp(-10 * dt));
        ld.curPitch = LADDER_PLANTED_PITCH;
        ld.curYaw = 0;

        // Clean dead climbers & maintain up to 4 active climbers/rampart stormers per ladder
        for (let k = ld.climberIdxs.length - 1; k >= 0; k--) {
          const ci = ld.climberIdxs[k];
          if (!soldiers[ci].alive || soldiers[ci].siegeLadderIdx !== li) {
            ld.climberIdxs.splice(k, 1);
          }
        }
        if (ld.climberIdxs.length < 4) {
          const nextClimber = pickAvailableSiegeSoldier(ld.curX, ld.curZ + 1.2, ld.isGerman);
          if (nextClimber >= 0) {
            soldiers[nextClimber].siegeLadderIdx = li;
            soldiers[nextClimber].siegeRole = 'climber';
            soldiers[nextClimber].climbT = 0;
            ld.climberIdxs.push(nextClimber);
          }
        }
      }

      ld.group.position.set(ld.curX, ld.curY, ld.curZ);
      ld.group.rotation.set(ld.curPitch, ld.curYaw, 0);
    }

    // Living Officers (IJA, German, or Italian) inspire the combined Axis coalition force (+24% faster fire discipline)
    let officerAlive = false;
    for (let k = 0; k < soldiers.length; k++) {
      const r = soldiers[k].role;
      if (
        (r === 'officer' || r === 'german_officer' || r === 'italian_officer') &&
        soldiers[k].alive
      ) {
        officerAlive = true;
        break;
      }
    }
    const cadenceMult = officerAlive ? 0.76 : 1.0;
    const respawnSec = enemyOrder === 'surge' ? 6.5 : 10.0;

    // Update each elite soldier
    for (let i = 0; i < soldiers.length; i++) {
      const u = soldiers[i];
      const info = _unitInfoBuffer[i];

      if (!u.alive) {
        u.deathTimer += dt;
        const kind = u.deathKind ?? 'blast';
        const fallSpeed = kind === 'headshot' ? 7.8 : kind === 'body' ? 0.78 : 3.2;
        u.fallT = Math.min(1, u.fallT + dt * fallSpeed);
        if (u.curY > 0.02 || u.velY !== 0) {
          u.velY -= 14.5 * dt;
          u.curX += u.velX * dt;
          u.curY += u.velY * dt;
          u.curZ += u.velZ * dt;
          if (u.curY <= 0.02) {
            u.curY = 0.02;
            u.velX *= 0.2;
            u.velZ *= 0.2;
            u.velY = 0;
          }
        } else {
          u.curX += u.velX * dt;
          u.curZ += u.velZ * dt;
          u.velX *= Math.exp(-6 * dt);
          u.velZ *= Math.exp(-6 * dt);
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
          u.rig.hips.position.y = 0.84;
          u.rig.root.position.set(u.curX, u.curY + (1 - u.fallT) * 0.05, u.curZ);
          u.rig.root.rotation.set(
            u.fallT * (Math.PI * 0.48) * u.fallDir,
            u.curYaw,
            u.fallT * u.fallRoll,
          );
        }
        if (u.muzzleMesh) u.muzzleMesh.visible = false;
        u.flashlightGroup.visible = false;

        // Fresh elite reinforcement returns (9.5s during enemy surge, 13.5s standard)
        if (u.deathTimer >= respawnSec) {
          respawnSoldier(u);
        }
        info.x = u.curX;
        info.y = u.curY;
        info.z = u.curZ;
        info.hp = 0;
        info.alive = false;
        continue;
      }

      if ((u.staggerTimer ?? 0) > 0) {
        u.staggerTimer = Math.max(0, (u.staggerTimer ?? 0) - dt);
      }
      if (u.hitFlinch > 0) {
        u.hitFlinch = Math.max(0, u.hitFlinch - dt * 2.8);
      }

      // Compute tactical goal coordinates (3 wide pincer assault lanes across East, Center-East & West)
      let goalX = u.spawnX;
      let goalZ = u.spawnZ;

      // Staggered target re-acquisition (every ~0.22s or right before firing) to cut CPU scan load by ~12x
      u.retargetTimer -= dt;
      if (!weaponsHot) {
        u.cachedTarget = null;
      } else if (u.retargetTimer <= 0 || u.fireCooldown <= 0.02 || !u.cachedTarget) {
        const fresh = findNearestFriendly(u.curX, u.curZ);
        u.cachedTarget = fresh ? { ...fresh } : null;
        u.retargetTimer = 0.22;
      }
      const target = u.cachedTarget;

      // Siege Ladder Bearers, Wall Climbers & Rampart Stormtroopers override standard ground lane
      const assignedLadder =
        u.siegeLadderIdx >= 0 && u.siegeLadderIdx < siegeLadders.length
          ? siegeLadders[u.siegeLadderIdx]
          : null;
      let isClimbingRungs = false;
      let isCarryingLadder = false;
      let isRaisingLadder = false;
      let cityWallY = 0;

      if (assignedLadder && sieging && u.siegeRole !== 'none') {
        if (u.siegeRole === 'bearer_front' || u.siegeRole === 'bearer_rear') {
          const offsetAlong = u.siegeRole === 'bearer_front' ? 4.35 : 0.72;
          const sinY = Math.sin(assignedLadder.curYaw);
          const cosY = Math.cos(assignedLadder.curYaw);
          goalX = assignedLadder.curX - sinY * offsetAlong - cosY * 0.36;
          goalZ = assignedLadder.curZ - cosY * offsetAlong + sinY * 0.36;
          isCarryingLadder = assignedLadder.state === 'carrying';
          isRaisingLadder = assignedLadder.state === 'raising';
        } else if (u.siegeRole === 'climber' && assignedLadder.state === 'planted') {
          const footDist = Math.hypot(
            assignedLadder.curX - u.curX,
            assignedLadder.curZ + 0.35 - u.curZ,
          );
          if (u.climbT > 0 || footDist < 0.85) {
            isClimbingRungs = true;
            u.climbT = Math.min(1, u.climbT + dt * 0.4);
            const railDist = u.climbT * 5.38;
            u.curX = assignedLadder.curX;
            u.curY = 0.02 + railDist * Math.cos(Math.abs(LADDER_PLANTED_PITCH));
            u.curZ = assignedLadder.curZ - railDist * Math.sin(Math.abs(LADDER_PLANTED_PITCH)) + 0.24;
            u.curYaw = Math.PI;
            if (u.climbT >= 1) {
              u.siegeRole = 'rampart';
              u.curY = 5.22;
              u.curZ = nanjingGateZ + 0.52;
            }
          } else {
            // Sprint around Siheyuan flank if needed to reach the planted ladder foot
            goalX =
              siheyuanInMiddle && u.curZ > -14.8 ? assignedLadder.corridorX : assignedLadder.curX;
            goalZ = assignedLadder.curZ + 0.35;
          }
        } else if (u.siegeRole === 'rampart') {
          // Fighting atop the Nanjing City Wall battlements — surge inward toward Zhonghua Gate!
          const towardCenter = assignedLadder.wallX < -1.5 ? 7.8 : -7.8;
          goalX = THREE.MathUtils.clamp(
            assignedLadder.wallX + towardCenter + Math.sin(elapsedSec * 0.95 + u.phase) * 1.8,
            -18.8,
            15.8,
          );
          goalZ = nanjingGateZ + 0.52;
          u.curY = 5.22;
        }
      } else if (attacking) {
        const isGerman = u.role.startsWith('german_');
        const isItalian = u.role.startsWith('italian_');
        const isWestPlatoon = !isGerman && !isItalian && u.spawnX < 0;
        const defaultShiftX = isGerman ? 0.0 : isItalian ? 1.5 : isWestPlatoon ? 4.8 : -5.6;
        const anchorX = enemyTargetPoint
          ? THREE.MathUtils.clamp(
              enemyTargetPoint.x +
                (isGerman
                  ? u.spawnX + 1.5
                  : isItalian
                    ? u.spawnX + 8.5
                    : isWestPlatoon
                      ? u.spawnX + 17.8
                      : u.spawnX - 15.8) *
                  0.72,
              -26,
              27,
            )
          : THREE.MathUtils.clamp(u.spawnX + defaultShiftX, -25, 26);
        const advanceZ =
          isGerman
            ? u.role === 'german_rocket'
              ? 33.4
              : u.role === 'german_mg42'
                ? 31.8
                : 31.0 + (i % 2) * 0.7
            : isItalian
              ? u.role === 'italian_breda'
                ? 32.5
                : u.role === 'italian_officer'
                  ? 31.8
                  : 31.1 + (i % 2) * 0.65
              : u.role === 'mortar'
                ? 35.2
                : u.role === 'lmg'
                  ? 32.8
                  : u.role === 'officer'
                    ? 31.8
                    : 31.1 + (i % 3) * 0.65;
        const anchorZ = enemyTargetPoint
          ? THREE.MathUtils.clamp(
              enemyTargetPoint.z +
                (u.role === 'mortar' || u.role === 'german_rocket'
                  ? 8.5
                  : u.role === 'lmg' || u.role === 'german_mg42' || u.role === 'italian_breda'
                    ? 5.5
                    : 3.2),
              16,
              38,
            )
          : advanceZ;

        // Disciplined tactical weave so the 66-soldier Axis coalition assault stays dynamic
        goalX = anchorX + Math.sin(elapsedSec * 0.65 + u.phase) * 0.85;
        goalZ = anchorZ + Math.cos(elapsedSec * 0.55 + u.phase) * 0.65;
      } else if (defendingCity) {
        // City Defense (敵軍城防): garrison South Small City North Gatehouse & Curtain Walls + ground outer breastwork
        const isGerman = u.role.startsWith('german_');
        const isItalian = u.role.startsWith('italian_');
        if (isGerman && (u.role === 'german_mg42' || i % 3 === 0)) {
          // Station German MG42 & grenadiers atop the North Gatehouse Deck (城門樓上)
          const deckSlots = [-4.6, -2.85, -0.15, 1.6];
          goalX = deckSlots[i % deckSlots.length];
          goalZ = 39.42;
          cityWallY = 4.40;
        } else if (isItalian && (u.role === 'italian_breda' || i % 4 === 0)) {
          // Station Italian Breda LMGs & Bersaglieri atop the West-Center Curtain Wall
          const itaDeckSlots = [-11.8, -9.8, -7.8, -5.8];
          goalX = itaDeckSlots[i % itaDeckSlots.length];
          goalZ = 40.4;
          cityWallY = 3.77;
        } else if (!isGerman && !isItalian && (u.role === 'lmg' || i % 5 === 0)) {
          // Station IJA LMGs & marksmen atop West/East North Curtain Walls & Corner Bastions
          const isWest = u.spawnX < 0;
          const slot = i % 4;
          goalX = isWest ? -12.4 + slot * 2.0 : 2.1 + slot * 2.0;
          goalZ = 40.4;
          cityWallY = slot === 0 && isWest ? 4.27 : slot === 3 && !isWest ? 4.27 : 3.77;
        } else {
          const defX = isGerman
            ? -1.5 + ((i % 4) - 1.5) * 1.35
            : isItalian
              ? -11.0 + (i % 4) * 1.75
              : u.spawnX < 0
                ? -13.6 + (i % 5) * 1.9
                : 2.2 + (i % 5) * 1.95;
          const defZ =
            u.role === 'mortar' || u.role === 'german_rocket'
              ? 43.2
              : u.role === 'lmg' || u.role === 'german_mg42' || u.role === 'italian_breda'
                ? 38.4
                : 38.8 + (i % 3) * 1.1;
          goalX = defX + Math.sin(elapsedSec * 0.4 + u.phase) * 0.35;
          goalZ = defZ;
        }
      } else if (nightFlashlightOn) {
        // Active night perimeter patrol pacing along post line when flashlights are enabled
        goalX = u.spawnX + Math.sin(elapsedSec * 0.45 + u.phase) * 0.72;
        goalZ = u.spawnZ + Math.cos(elapsedSec * 0.38 + u.phase) * 0.42;
      }

      // Route around Horizontal Moat water via the Center Bridge (X = 0) or dry flanks (|X| >= 15.1)
      let steerX = goalX;
      let steerZ = goalZ;
      if (!isClimbingRungs && u.siegeRole !== 'rampart' && cityWallY === 0) {
        computeMoatBridgeWaypoint(u.curX, u.curZ, goalX, goalZ, _colOut);
        steerX = _colOut.x;
        steerZ = _colOut.z;
      }

      const dx = steerX - u.curX;
      const dz = steerZ - u.curZ;
      const moveDist = isClimbingRungs ? 0 : Math.hypot(dx, dz);
      const isMoving = !isClimbingRungs && (u.wasMoving ? moveDist > 0.16 : moveDist > 0.34);
      u.wasMoving = isMoving;

      if (isMoving) {
        const isGerman = u.role.startsWith('german_');
        const isItalian = u.role.startsWith('italian_');
        const baseSpeed = isGerman
          ? u.role === 'german_mg42' || u.role === 'german_rocket'
            ? 3.85
            : 4.55
          : isItalian
            ? u.role === 'italian_bersaglieri' || u.role === 'italian_officer'
              ? 4.45
              : u.role === 'italian_breda'
                ? 3.65
                : 4.05
            : u.role === 'officer'
              ? 4.35
              : u.role === 'rifle'
                ? 4.05
                : 3.35;
        const woundMult = u.woundStage === 1 ? 0.68 : u.woundStage === 2 ? 0.42 : (u.woundStage ?? 0) >= 3 ? 0.18 : 1.0;
        const speed = (isCarryingLadder || u.siegeRole === 'climber' ? Math.max(baseSpeed, 5.2) : baseSpeed) * woundMult;
        const step = Math.min(moveDist, speed * dt);
        u.curX += (dx / moveDist) * step;
        u.curZ += (dz / moveDist) * step;
      }

      if (
        !isClimbingRungs &&
        u.siegeRole !== 'rampart' &&
        cityWallY === 0 &&
        worldColliders &&
        worldColliderCount > 0
      ) {
        resolveCircleVsWorld(u.curX, u.curY, u.curZ, 0.38, worldColliders, worldColliderCount, _colOut);
        u.curX = _colOut.x;
        u.curZ = _colOut.z;
      }

      if (!isClimbingRungs && u.siegeRole !== 'rampart') {
        const targetY =
          cityWallY > 0 && Math.hypot(goalX - u.curX, goalZ - u.curZ) < 2.6
            ? cityWallY
            : sampleMoatBridgeFloorY(u.curX, u.curZ);
        u.curY = THREE.MathUtils.damp(u.curY, targetY, 8.5, dt);
      }

      // Facing yaw: aim at nearest enemy when weaponsHot, otherwise face movement or north
      if (!isClimbingRungs) {
        let desiredYaw = Math.PI;
        if (isCarryingLadder || isRaisingLadder) {
          desiredYaw = isRaisingLadder ? Math.PI : isMoving ? Math.atan2(dx, dz) : Math.PI;
        } else if (target && (target.dist < 38 || !isMoving)) {
          desiredYaw = Math.atan2(target.x - u.curX, target.z - u.curZ);
        } else if (isMoving) {
          desiredYaw = Math.atan2(dx, dz);
        }
        u.curYaw = lerpAngle(u.curYaw, desiredYaw, 1 - Math.exp(-8.5 * dt));
      }

      // Limb & posture animation (continuous walk phase + smooth moveBlend damping eliminates start/stop snapping)
      const poseAlpha = 1 - Math.exp(-12 * dt);
      if (isMoving) {
        u.walkPhase += dt * 9.5;
      }
      u.moveBlend = THREE.MathUtils.lerp(u.moveBlend, isMoving ? 1 : 0, poseAlpha);
      const stride = Math.sin(u.walkPhase) * u.moveBlend;
      const bob = isClimbingRungs
        ? 0
        : THREE.MathUtils.lerp(
            Math.sin(elapsedSec * 2.2 + u.phase) * 0.012,
            Math.abs(Math.sin(u.walkPhase)) * 0.055,
            u.moveBlend,
          );

      const uWound = u.woundStage ?? 0;
      const uStagger = (u.staggerTimer ?? 0) > 0 ? Math.min(1, (u.staggerTimer ?? 0) / 0.55) : 0;
      const uWobble = uWound > 0 ? Math.sin(elapsedSec * (3.1 + uWound * 1.4) + u.phase) * (0.055 * uWound) : 0;
      u.rig.hips.position.y = 0.84 - uWound * 0.085 - uStagger * 0.04;
      u.rig.root.position.set(u.curX, u.curY + bob, u.curZ);
      u.rig.root.rotation.set(
        -u.hitFlinch * 0.34 + uWound * 0.08,
        u.curYaw,
        uStagger * 0.11 + uWobble,
      );
      u.rig.head.rotation.x = -u.hitFlinch * 0.22 + uWound * 0.1;

      if (isClimbingRungs) {
        // Hand-over-hand & leg-stepping climbing animation along the inclined siege ladder!
        const cPhase = elapsedSec * 9.6 + u.phase;
        u.rig.torso.rotation.x = THREE.MathUtils.lerp(u.rig.torso.rotation.x, -0.18, poseAlpha);
        u.rig.leftArm.rotation.x = -2.32 + Math.sin(cPhase) * 0.52;
        u.rig.rightArm.rotation.x = -2.32 - Math.sin(cPhase) * 0.52;
        u.rig.leftForearm.rotation.x = -0.45;
        u.rig.rightForearm.rotation.x = -0.45;
        u.rig.leftLeg.rotation.x = Math.sin(cPhase) * 0.62 - 0.24;
        u.rig.rightLeg.rotation.x = -Math.sin(cPhase) * 0.62 - 0.24;
      } else if (isCarryingLadder || isRaisingLadder) {
        u.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(u.rig.leftLeg.rotation.x, stride * 0.62, poseAlpha);
        u.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(u.rig.rightLeg.rotation.x, -stride * 0.62, poseAlpha);
        u.rig.torso.rotation.x = THREE.MathUtils.lerp(u.rig.torso.rotation.x, isRaisingLadder ? -0.18 : 0.16, poseAlpha);
        u.rig.rightArm.rotation.x = THREE.MathUtils.lerp(u.rig.rightArm.rotation.x, isRaisingLadder ? -2.35 : -1.72, poseAlpha);
        u.rig.rightForearm.rotation.x = THREE.MathUtils.lerp(u.rig.rightForearm.rotation.x, -0.42, poseAlpha);
        u.rig.leftArm.rotation.x = THREE.MathUtils.lerp(u.rig.leftArm.rotation.x, isRaisingLadder ? -2.25 : -1.58, poseAlpha);
        u.rig.leftForearm.rotation.x = THREE.MathUtils.lerp(u.rig.leftForearm.rotation.x, -0.48, poseAlpha);
      } else {
        u.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(u.rig.leftLeg.rotation.x, stride * 0.58, poseAlpha);
        u.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(u.rig.rightLeg.rotation.x, -stride * 0.58, poseAlpha);
        u.rig.torso.rotation.x = THREE.MathUtils.lerp(
          u.rig.torso.rotation.x,
          isMoving ? 0.14 : u.hitFlinch * -0.18,
          poseAlpha,
        );

        if (u.role === 'officer') {
          // IJA Officer brandishes katana forward when charging, waves war flag in left hand
          u.rig.rightArm.rotation.x = attacking
            ? -1.65 + Math.sin(elapsedSec * 5.2) * 0.22
            : -0.65 + Math.sin(elapsedSec * 1.8) * 0.08;
          u.rig.rightForearm.rotation.x = -0.35;
          u.rig.leftArm.rotation.x = -0.85;
          u.rig.leftForearm.rotation.x = -0.45;
          if (u.flagMesh) {
            u.flagMesh.rotation.y = Math.sin(elapsedSec * 5.5 + u.phase) * 0.26;
          }
        } else if (u.role === 'german_officer' || u.role === 'italian_officer') {
          // Axis Banner Officer fires SMG/assault rifle one-handed while holding regimental war banner
          const aiming = Boolean(target && target.dist < 42);
          u.rig.rightArm.rotation.x = aiming ? -1.32 : -0.78 + stride * 0.15;
          u.rig.rightForearm.rotation.x = aiming ? -0.22 : -0.35;
          u.rig.leftArm.rotation.x = -0.88;
          u.rig.leftForearm.rotation.x = -0.42;
          if (u.flagMesh) {
            u.flagMesh.rotation.y = Math.sin(elapsedSec * 5.8 + u.phase) * 0.26;
          }
        } else if (u.role === 'mortar') {
          u.rig.rightArm.rotation.x = -0.65;
          u.rig.rightForearm.rotation.x = -0.42;
          u.rig.leftArm.rotation.x = -0.72;
          u.rig.leftForearm.rotation.x = -0.48;
        } else if (u.role === 'german_rocket') {
          // Shoulder-fired Panzerschreck rocket posture
          u.rig.rightArm.rotation.x = -1.45;
          u.rig.rightForearm.rotation.x = -0.52;
          u.rig.leftArm.rotation.x = -1.25;
          u.rig.leftForearm.rotation.x = -0.42;
        } else {
          // Aiming rifle / Type 99 LMG / MG42 / StG44 / Beretta M38 / Breda 30
          const aiming = Boolean(target && target.dist < 44);
          u.rig.rightArm.rotation.x = aiming ? -1.36 : -0.78 + stride * 0.15;
          u.rig.rightForearm.rotation.x = aiming ? -0.22 : -0.35;
          u.rig.leftArm.rotation.x = aiming ? -1.28 : -0.72 - stride * 0.12;
          u.rig.leftForearm.rotation.x = aiming ? -0.48 : -0.42;
        }
      }

      // Night Patrol Flashlight visibility & left-hand sweep
      u.flashlightGroup.visible = nightFlashlightOn;
      if (nightFlashlightOn) {
        const sweep = Math.sin(elapsedSec * 1.45 + u.phase * 1.3) * 0.38;
        if (u.role === 'officer' || u.role === 'german_officer' || u.role === 'italian_officer') {
          u.flashlightGroup.rotation.y = sweep;
        } else if (!attacking && !(target && target.dist < 44)) {
          u.rig.leftArm.rotation.x = -0.96;
          u.rig.leftArm.rotation.y = sweep;
          u.rig.leftForearm.rotation.x = -0.32;
        } else {
          u.rig.leftArm.rotation.y = 0;
        }
      } else {
        u.rig.leftArm.rotation.y = 0;
        if (u.role === 'officer' || u.role === 'german_officer' || u.role === 'italian_officer') {
          u.flashlightGroup.rotation.y = 0;
        }
      }

      // Muzzle flash decay
      u.muzzleFlashAge += dt;
      if (u.muzzleMesh) {
        u.muzzleMesh.visible = u.muzzleFlashAge < 0.075;
      }

      // Firing & Close-Quarters Combat logic (hold fire while hands are busy carrying/raising/climbing ladder)
      u.fireCooldown -= dt;
      const handsBusyWithLadder = isClimbingRungs || isCarryingLadder || isRaisingLadder;
      if (weaponsHot && !handsBusyWithLadder && target && u.role === 'officer' && target.dist <= 2.8 && u.fireCooldown <= 0) {
        onDealDirectDamage(
          target.kind,
          target.idx,
          38,
          target.x - u.curX,
          target.z - u.curZ,
        );
        u.fireCooldown = 1.1;
      } else if (weaponsHot && !handsBusyWithLadder && target && u.role !== 'officer' && u.fireCooldown <= 0 && u.muzzleAnchor) {
        const muzFwd =
          u.role === 'german_rocket'
            ? 0.75
            : u.role === 'lmg' || u.role === 'german_mg42' || u.role === 'italian_breda'
              ? 0.88
              : 0.72;
        const muzUp = u.role === 'mortar' || u.role === 'german_rocket' ? 1.38 : 1.22;
        const setAnalyticalMuzzle = () => {
          _muzzleWorld.set(
            u.curX + Math.sin(u.curYaw) * muzFwd,
            u.curY + muzUp,
            u.curZ + Math.cos(u.curYaw) * muzFwd,
          );
        };
        if ((u.role === 'mortar' || u.role === 'german_rocket') && target.dist >= 7.0 && target.dist <= 54.0) {
          const isRocket = u.role === 'german_rocket';
          setAnalyticalMuzzle();
          const gr = grenades[nextGrenadeIdx % MAX_GRENADES];
          nextGrenadeIdx += 1;
          gr.active = true;
          gr.startX = _muzzleWorld.x;
          gr.startY = _muzzleWorld.y;
          gr.startZ = _muzzleWorld.z;
          gr.endX = target.x + Math.sin(elapsedSec * 11 + i) * (isRocket ? 0.55 : 0.95);
          gr.endZ = target.z + Math.cos(elapsedSec * 13 + i) * (isRocket ? 0.55 : 0.95);
          gr.peakHeight = isRocket ? 2.4 + target.dist * 0.08 : 6.2 + target.dist * 0.18;
          gr.flightDur = isRocket
            ? THREE.MathUtils.clamp(0.42 + target.dist * 0.015, 0.42, 1.05)
            : THREE.MathUtils.clamp(0.92 + target.dist * 0.024, 0.92, 1.75);
          gr.dmg = isRocket ? 64 : 48;
          gr.blastRadius = isRocket ? 5.0 : 4.2;
          gr.age = 0;
          gr.mesh.visible = true;
          u.muzzleFlashAge = 0;
          u.fireCooldown = (isRocket ? 2.45 : 2.95 + (i % 3) * 0.45) * cadenceMult;
          if (target.z <= nanjingGateZ + 7.0 && Math.abs(target.x - (-1.5)) < 6.5) {
            onGateSiegeHit?.(isRocket ? 0.22 : 0.14);
          }
          if (isRocket || i % 2 === 0) onEnemyShot?.(false);
        } else if (u.role === 'german_mg42' && target.dist <= 58.0) {
          // Super-Elite MG42 "Buzzsaw": blistering 8-round high-ROF burst!
          setAnalyticalMuzzle();
          const spreadX = Math.sin(elapsedSec * 37 + i * 3) * 0.34;
          const spreadZ = Math.cos(elapsedSec * 31 + i * 2) * 0.34;
          const blocked = raycastWorldWalls(
            u.curX,
            _muzzleWorld.y,
            u.curZ,
            target.x + spreadX,
            1.05,
            target.z + spreadZ,
            worldColliders,
            worldColliderCount,
            _wallHit,
          );
          spawnTracer(_muzzleWorld.x, _muzzleWorld.y, _muzzleWorld.z, _wallHit.x, _wallHit.y, _wallHit.z);
          u.muzzleFlashAge = 0;
          if (!blocked) {
            onDealDirectDamage(
              target.kind,
              target.idx,
              19,
              target.x - u.curX,
              target.z - u.curZ,
            );
          }
          if (i % 2 === 0) onEnemyShot?.(true);
          if (u.burstLeft > 0) {
            u.burstLeft -= 1;
            u.fireCooldown = 0.075;
          } else {
            u.burstLeft = 7;
            u.fireCooldown = (0.82 + (i % 2) * 0.14) * cadenceMult;
          }
        } else if ((u.role === 'german_storm' || u.role === 'german_officer') && target.dist <= 50.0) {
          // Super-Elite German StG44 / MP40 precision 3-round assault bursts
          setAnalyticalMuzzle();
          const spreadX = Math.sin(elapsedSec * 27 + i * 4) * 0.24;
          const spreadZ = Math.cos(elapsedSec * 21 + i * 3) * 0.24;
          const blocked = raycastWorldWalls(
            u.curX,
            _muzzleWorld.y,
            u.curZ,
            target.x + spreadX,
            1.08,
            target.z + spreadZ,
            worldColliders,
            worldColliderCount,
            _wallHit,
          );
          spawnTracer(_muzzleWorld.x, _muzzleWorld.y, _muzzleWorld.z, _wallHit.x, _wallHit.y, _wallHit.z);
          u.muzzleFlashAge = 0;
          if (!blocked) {
            onDealDirectDamage(
              target.kind,
              target.idx,
              u.role === 'german_officer' ? 28 : 24,
              target.x - u.curX,
              target.z - u.curZ,
            );
          }
          if (i % 2 === 0) onEnemyShot?.(true);
          if (u.burstLeft > 0) {
            u.burstLeft -= 1;
            u.fireCooldown = 0.13;
          } else {
            u.burstLeft = 2;
            u.fireCooldown = (0.85 + (i % 3) * 0.12) * cadenceMult;
          }
        } else if ((u.role === 'lmg' || u.role === 'italian_breda') && target.dist <= 54.0) {
          setAnalyticalMuzzle();
          const spreadX = Math.sin(elapsedSec * 29 + i * 3) * 0.42;
          const spreadZ = Math.cos(elapsedSec * 23 + i * 2) * 0.42;
          const blocked = raycastWorldWalls(
            u.curX,
            _muzzleWorld.y,
            u.curZ,
            target.x + spreadX,
            1.05,
            target.z + spreadZ,
            worldColliders,
            worldColliderCount,
            _wallHit,
          );
          spawnTracer(_muzzleWorld.x, _muzzleWorld.y, _muzzleWorld.z, _wallHit.x, _wallHit.y, _wallHit.z);
          u.muzzleFlashAge = 0;
          if (!blocked) {
            onDealDirectDamage(
              target.kind,
              target.idx,
              u.role === 'italian_breda' ? 15 : 13,
              target.x - u.curX,
              target.z - u.curZ,
            );
          }
          if (i % 3 === 0) onEnemyShot?.(true);
          if (u.burstLeft > 0) {
            u.burstLeft -= 1;
            u.fireCooldown = 0.13;
          } else {
            u.burstLeft = 3;
            u.fireCooldown = (1.2 + (i % 3) * 0.2) * cadenceMult;
          }
        } else if ((u.role === 'italian_bersaglieri' || u.role === 'italian_officer') && target.dist <= 47.0) {
          // Beretta MAB 38 3-round submachine gun burst
          setAnalyticalMuzzle();
          const spreadX = Math.sin(elapsedSec * 25 + i * 3) * 0.28;
          const spreadZ = Math.cos(elapsedSec * 21 + i * 2) * 0.28;
          const blocked = raycastWorldWalls(
            u.curX,
            _muzzleWorld.y,
            u.curZ,
            target.x + spreadX,
            1.08,
            target.z + spreadZ,
            worldColliders,
            worldColliderCount,
            _wallHit,
          );
          spawnTracer(_muzzleWorld.x, _muzzleWorld.y, _muzzleWorld.z, _wallHit.x, _wallHit.y, _wallHit.z);
          u.muzzleFlashAge = 0;
          if (!blocked) {
            onDealDirectDamage(
              target.kind,
              target.idx,
              u.role === 'italian_officer' ? 23 : 19,
              target.x - u.curX,
              target.z - u.curZ,
            );
          }
          if (i % 2 === 0) onEnemyShot?.(true);
          if (u.burstLeft > 0) {
            u.burstLeft -= 1;
            u.fireCooldown = 0.12;
          } else {
            u.burstLeft = 2;
            u.fireCooldown = (0.95 + (i % 3) * 0.15) * cadenceMult;
          }
        } else if ((u.role === 'rifle' || u.role === 'italian_rifle') && target.dist <= 41.0) {
          setAnalyticalMuzzle();
          const spreadX = Math.sin(elapsedSec * 19 + i * 5) * 0.3;
          const spreadZ = Math.cos(elapsedSec * 17 + i * 4) * 0.3;
          const blocked = raycastWorldWalls(
            u.curX,
            _muzzleWorld.y,
            u.curZ,
            target.x + spreadX,
            1.1,
            target.z + spreadZ,
            worldColliders,
            worldColliderCount,
            _wallHit,
          );
          spawnTracer(_muzzleWorld.x, _muzzleWorld.y, _muzzleWorld.z, _wallHit.x, _wallHit.y, _wallHit.z);
          u.muzzleFlashAge = 0;
          if (!blocked) {
            onDealDirectDamage(
              target.kind,
              target.idx,
              22,
              target.x - u.curX,
              target.z - u.curZ,
            );
          }
          if (i % 4 === 0) onEnemyShot?.(false);
          u.fireCooldown = (1.35 + (i % 4) * 0.22) * cadenceMult;
        }
      }

      info.x = u.curX;
      info.y = u.curY;
      info.z = u.curZ;
      info.hp = u.hp;
      info.alive = true;
    }

    // Pairwise solid body separation among ground elite soldiers + final world wall clamp
    const sepMin = 0.68;
    const sepMinSq = sepMin * sepMin;
    _ijaPushedFlags.fill(0);
    for (let i = 0; i < soldiers.length; i++) {
      const a = soldiers[i];
      if (!a.alive || a.siegeRole === 'climber' || a.siegeRole === 'rampart') continue;
      for (let j = i + 1; j < soldiers.length; j++) {
        const b = soldiers[j];
        if (!b.alive || b.siegeRole === 'climber' || b.siegeRole === 'rampart') continue;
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
          _ijaPushedFlags[i] = 1;
          _ijaPushedFlags[j] = 1;
        }
      }
    }
    for (let i = 0; i < soldiers.length; i++) {
      if (_ijaPushedFlags[i] === 0) continue;
      const u = soldiers[i];
      if (!u.alive || u.siegeRole === 'climber' || u.siegeRole === 'rampart') continue;
      if (worldColliders && worldColliderCount > 0) {
        resolveCircleVsWorld(u.curX, u.curY, u.curZ, 0.38, worldColliders, worldColliderCount, _colOut);
        u.curX = _colOut.x;
        u.curZ = _colOut.z;
      }
      u.rig.root.position.x = u.curX;
      u.rig.root.position.z = u.curZ;
      _unitInfoBuffer[i].x = u.curX;
      _unitInfoBuffer[i].z = u.curZ;
    }

    // Update pooled tracers (zero GC, completely skipped when idle)
    if (activeTracerCount > 0 || tracerInst.visible) {
      let anyTracer = false;
      for (let t = 0; t < MAX_TRACERS; t++) {
        const tr = tracers[t];
        if (!tr.active) {
          _dummy.position.set(0, -100, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          tracerInst.setMatrixAt(t, _dummy.matrix);
          continue;
        }
        tr.age += dt;
        const u = tr.age / tr.duration;
        if (u >= 1.0) {
          tr.active = false;
          activeTracerCount = Math.max(0, activeTracerCount - 1);
          _dummy.position.set(0, -100, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          tracerInst.setMatrixAt(t, _dummy.matrix);
          continue;
        }
        anyTracer = true;
        const px = THREE.MathUtils.lerp(tr.startX, tr.endX, u);
        const py = THREE.MathUtils.lerp(tr.startY, tr.endY, u);
        const pz = THREE.MathUtils.lerp(tr.startZ, tr.endZ, u);
        _dummy.position.set(px, py, pz);
        _lookVec.set(tr.endX, tr.endY, tr.endZ);
        _dummy.lookAt(_lookVec);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        tracerInst.setMatrixAt(t, _dummy.matrix);
      }
      tracerInst.visible = anyTracer;
      if (anyTracer) {
        tracerInst.instanceMatrix.needsUpdate = true;
      }
    }

    // Update arcing Type 89 knee-mortar grenades
    for (let g = 0; g < MAX_GRENADES; g++) {
      const gr = grenades[g];
      if (!gr.active) continue;
      gr.age += dt;
      const u = gr.age / gr.flightDur;
      if (u >= 1.0) {
        gr.active = false;
        gr.mesh.visible = false;
        spawnBlast(gr.endX, gr.endZ);
        onGrenadeImpact(gr.endX, gr.endZ, gr.blastRadius, gr.dmg);
        onMortarBlast?.();
        continue;
      }
      const gx = THREE.MathUtils.lerp(gr.startX, gr.endX, u);
      const gz = THREE.MathUtils.lerp(gr.startZ, gr.endZ, u);
      const gy = THREE.MathUtils.lerp(gr.startY, 0.1, u) + 4 * gr.peakHeight * u * (1 - u);
      gr.mesh.position.set(gx, gy, gz);
      gr.mesh.rotation.x += dt * 9;
    }

    // Update grenade blast visuals
    for (let b = 0; b < MAX_BLASTS; b++) {
      const bl = blasts[b];
      if (!bl.active) continue;
      bl.age += dt;
      const u = bl.age / bl.duration;
      if (u >= 1.0) {
        bl.active = false;
        bl.fireball.visible = false;
        bl.ring.visible = false;
        bl.smoke.visible = false;
        continue;
      }
      const fMat = bl.fireball.material as THREE.MeshBasicMaterial;
      const rMat = bl.ring.material as THREE.MeshBasicMaterial;
      const sMat = bl.smoke.material as THREE.MeshBasicMaterial;

      if (u < 0.45) {
        const fu = u / 0.45;
        bl.fireball.visible = true;
        bl.fireball.scale.setScalar(0.5 + Math.sin(fu * Math.PI * 0.7) * 1.45);
        fMat.opacity = 0.9 * (1 - fu);
      } else {
        bl.fireball.visible = false;
      }

      if (u < 0.55) {
        const ru = u / 0.55;
        bl.ring.visible = true;
        bl.ring.scale.setScalar(0.6 + ru * 3.1);
        rMat.opacity = 0.85 * (1 - ru);
      } else {
        bl.ring.visible = false;
      }

      bl.smoke.position.y = 0.65 + u * 2.4;
      bl.smoke.scale.setScalar(0.75 + u * 1.65);
      sMat.opacity = 0.56 * (1 - u * u);
    }
  };

  return {
    group,
    getAliveCount: () => {
      let n = 0;
      for (let i = 0; i < soldiers.length; i++) {
        if (soldiers[i].alive) n += 1;
      }
      return n;
    },
    getTotalCount: () => soldiers.length,
    getUnitInfos: () => _unitInfoBuffer,
    findNearestAliveUnit,
    damageUnit,
    damageUnitsInRadius,
    respawnAll,
    syncDynamicMatrices: () => {
      postBannerMesh.updateMatrixWorld(false);
      westBannerMesh.updateMatrixWorld(false);
      gerBannerMesh.updateMatrixWorld(false);
      gerBannerMesh2.updateMatrixWorld(false);
      itaBannerMesh.updateMatrixWorld(false);
      for (let l = 0; l < siegeLadders.length; l++) {
        if (siegeLadders[l].group.visible) {
          siegeLadders[l].group.updateMatrixWorld(true);
        }
      }
      for (let g = 0; g < grenades.length; g++) {
        if (grenades[g].active) {
          grenades[g].mesh.updateMatrixWorld(false);
        }
      }
      for (let b = 0; b < blasts.length; b++) {
        const bl = blasts[b];
        if (!bl.active) continue;
        if (bl.fireball.visible) bl.fireball.updateMatrixWorld(false);
        if (bl.ring.visible) bl.ring.updateMatrixWorld(false);
        if (bl.smoke.visible) bl.smoke.updateMatrixWorld(false);
      }
    },
    update,
    getPlantedLadderCount: () => {
      let c = 0;
      for (let i = 0; i < siegeLadders.length; i++) {
        if (siegeLadders[i].state === 'planted') c += 1;
      }
      return c;
    },
    dispose: () => {
      localTextures.forEach((t) => t.dispose());
    },
  };
}
