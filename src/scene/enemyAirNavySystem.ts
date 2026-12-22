import * as THREE from 'three';
import {
  createHoistedFlagGeometry,
  getGlobalWindState,
  type HoistedFlagCloth,
  updateHoistedFlagWave,
} from './flagAnimation';
import { mergeStaticMeshesByMaterial } from './meshOptimizer';
import type { EnemyOrder, RallyPoint } from './sentrySystem';

export interface EnemyShipInfo {
  idx: number;
  x: number;
  y: number;
  z: number;
  hp: number;
  maxHp: number;
  alive: boolean;
}

export interface EnemyPlaneTarget {
  idx: number;
  x: number;
  y: number;
  z: number;
}

export interface EnemyAirNavyHandle {
  group: THREE.Group;
  getAliveShipCount: () => number;
  getActivePlaneCount: () => number;
  getShipInfos: () => EnemyShipInfo[];
  getAirbornePlanes: () => EnemyPlaneTarget[];
  damagePlane: (idx: number, dmg: number, ignoreSpawnGrace?: boolean) => boolean;
  damageShip: (idx: number, dmg: number) => boolean;
  findNearestAliveShip: (fromX: number, fromZ: number) => { idx: number; x: number; z: number; dist: number } | null;
  damageShipsInRadius: (impactX: number, impactZ: number, radius: number, dmg: number) => number;
  update: (
    elapsedSec: number,
    deltaSec: number,
    enemyOrder: EnemyOrder,
    enemyAirAttack: boolean,
    enemyNavyAttack: boolean,
    enemyTargetPoint: RallyPoint | null,
    isOnFire: boolean,
    findFriendlyTarget: (fromX: number, fromZ: number) => { x: number; z: number },
    onAirBombImpact: (impactX: number, impactZ: number, blastRadius: number, dmg: number) => void,
    onNavalShellImpact: (impactX: number, impactZ: number, blastRadius: number, dmg: number) => void,
    onEnemyCannonFire?: () => void,
    onEnemyStrafeFire?: () => void,
    findFriendlyAirTarget?: (
      fromX: number,
      fromY: number,
      fromZ: number,
    ) => { idx: number; x: number; y: number; z: number; dist: number } | null,
    onHitFriendlyPlane?: (idx: number, dmg: number) => void,
    onAirCrashExplosion?: () => void,
    nanjingBombZone?: { centerX: number; gateZ: number; progress: number },
  ) => void;
  postOptimizeMerge: () => void;
  syncDynamicMatrices: () => void;
  dispose: () => void;
}

function createHinomaruFlagTex(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 104;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f5f2e8';
    ctx.fillRect(0, 0, 160, 104);
    // Rising Sun rays
    ctx.fillStyle = '#c41e22';
    const cx = 64;
    const cy = 52;
    for (let i = 0; i < 16; i++) {
      const a0 = (i / 16) * Math.PI * 2;
      const a1 = a0 + (Math.PI * 2) / 32;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a0) * 180, cy + Math.sin(a0) * 180);
      ctx.lineTo(cx + Math.cos(a1) * 180, cy + Math.sin(a1) * 180);
      ctx.closePath();
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, 22, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createGermanNavalFlagTex(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 104;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#a8141c';
    ctx.fillRect(0, 0, 160, 104);
    ctx.fillStyle = '#f3efe6';
    ctx.fillRect(58, 0, 22, 104);
    ctx.fillRect(0, 41, 160, 22);
    ctx.fillStyle = '#121518';
    ctx.fillRect(62, 0, 14, 104);
    ctx.fillRect(0, 45, 160, 14);
    ctx.beginPath();
    ctx.arc(69, 52, 24, 0, Math.PI * 2);
    ctx.fillStyle = '#f3efe6';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#121518';
    ctx.stroke();
    // Balkenkreuz Iron Cross in center
    ctx.fillStyle = '#121518';
    ctx.fillRect(64, 34, 10, 36);
    ctx.fillRect(51, 47, 36, 10);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createItalianNavalFlagTex(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 104;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#1d7637';
    ctx.fillRect(0, 0, 54, 104);
    ctx.fillStyle = '#f3efe6';
    ctx.fillRect(54, 0, 52, 104);
    ctx.fillStyle = '#c11e25';
    ctx.fillRect(106, 0, 54, 104);
    ctx.fillStyle = '#1b4785';
    ctx.fillRect(64, 32, 32, 40);
    ctx.fillStyle = '#c11e25';
    ctx.fillRect(68, 36, 24, 32);
    ctx.fillStyle = '#f3efe6';
    ctx.fillRect(77, 38, 6, 28);
    ctx.fillRect(70, 49, 20, 6);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

interface EnemyWarship {
  root: THREE.Group;
  hullGroup: THREE.Group;
  turretBow: THREE.Group;
  turretStern: THREE.Group;
  muzzleFlash: THREE.Mesh;
  flagMesh: THREE.Mesh;
  flagCloth: HoistedFlagCloth;
  wakeMesh: THREE.Mesh;
  smokeMesh: THREE.Mesh;
  baseX: number;
  baseZ: number;
  curX: number;
  curZ: number;
  phase: number;
  scale: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  sinkingAge: number;
  respawnTimer: number;
  fireCooldown: number;
  flashTimer: number;
  recoilTimer: number;
}

interface EnemyWarplane {
  root: THREE.Group;
  airframe: THREE.Group;
  propLeft: THREE.Group;
  propRight: THREE.Group | null;
  damageSmoke: THREE.Mesh;
  isBomber: boolean;
  phaseOffset: number;
  cruiseAlt: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  roll: number;
  pitch: number;
  orbitAngle: number;
  bombCooldown: number;
  strafeCooldown: number;
  muzzleFlash: THREE.Mesh;
  muzzleFlashTimer: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  crashing: boolean;
  crashVy: number;
  respawnTimer: number;
  spawnGrace: number;
  airGunCooldown: number;
  airBurstLeft: number;
}

interface FallingEnemyBomb {
  active: boolean;
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  dmg: number;
}

interface SeaShell {
  active: boolean;
  mesh: THREE.Mesh;
  startX: number;
  startY: number;
  startZ: number;
  endX: number;
  endZ: number;
  age: number;
  duration: number;
  radius: number;
  dmg: number;
}

interface StrafeTracer {
  active: boolean;
  mesh: THREE.Mesh;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  age: number;
  dur: number;
}

interface EnemyBlastSlot {
  active: boolean;
  age: number;
  x: number;
  y: number;
  z: number;
  fireball: THREE.Mesh;
  shockRing: THREE.Mesh;
  smokeCol: THREE.Mesh;
}

/**
 * Enemy Air Force (敵方空軍：1架九七式雙引擎重轟炸機 + 2架零式戰鬥轟炸機)
 * & Enemy Navy Fleet (敵方海軍：3艘驅逐艦／砲艦於城外南側海域機動砲擊作戰)
 */
export function buildEnemyAirNavySystem(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
): EnemyAirNavyHandle {
  const group = new THREE.Group();
  const customTextures: THREE.Texture[] = [];

  const hinomaruTex = createHinomaruFlagTex();
  const germanNavalTex = createGermanNavalFlagTex();
  const italianNavalTex = createItalianNavalFlagTex();
  customTextures.push(hinomaruTex, germanNavalTex, italianNavalTex);

  // Shared materials
  const ijnHullMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b4149,
      roughness: 0.62,
      metalness: 0.45,
    }),
  );
  const kriegsHullMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4b535c, // Kriegsmarine North Sea steel grey
      roughness: 0.56,
      metalness: 0.52,
    }),
  );
  const regiaHullMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7b848c, // Regia Marina Mediterranean pale cruiser grey
      roughness: 0.58,
      metalness: 0.42,
    }),
  );
  const ijnDarkSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x22262b,
      roughness: 0.48,
      metalness: 0.65,
    }),
  );
  const ijnDeckMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c4b37,
      roughness: 0.85,
      metalness: 0.06,
    }),
  );
  const ijnKeelRedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6f211c,
      roughness: 0.7,
      metalness: 0.14,
    }),
  );
  const ijnFlagMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: hinomaruTex,
      side: THREE.DoubleSide,
    }),
  );
  const germanFlagMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: germanNavalTex,
      side: THREE.DoubleSide,
    }),
  );
  const italianFlagMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: italianNavalTex,
      side: THREE.DoubleSide,
    }),
  );
  const hinomaruRoundelMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xc81e22,
      side: THREE.DoubleSide,
    }),
  );
  const luftwaffeCrossMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x16191d,
      side: THREE.DoubleSide,
    }),
  );
  const axisWhiteTrimMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf4f0e6,
      side: THREE.DoubleSide,
    }),
  );
  const regiaGreenMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x1d7637,
      side: THREE.DoubleSide,
    }),
  );
  const wakeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xe6f4ff,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const ijaPlaneOliveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3e4b36,
      roughness: 0.48,
      metalness: 0.3,
    }),
  );
  const luftPlaneSlateMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x424c52, // Luftwaffe RLM-71/74 slate grey
      roughness: 0.45,
      metalness: 0.36,
    }),
  );
  const luftYellowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe0b434, // Luftwaffe Eastern/Channel front yellow nose & rudder accent
      roughness: 0.5,
      metalness: 0.2,
    }),
  );
  const regiaPlaneTanMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9b8457, // Regia Aeronautica Mediterranean sand-ochre
      roughness: 0.5,
      metalness: 0.24,
    }),
  );
  const ijaPlaneGreyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8d9699,
      roughness: 0.42,
      metalness: 0.36,
    }),
  );
  const canopyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c8aa8,
      roughness: 0.2,
      metalness: 0.5,
      emissive: new THREE.Color(0x132c3d),
      emissiveIntensity: 0.3,
    }),
  );
  const propDiscMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xd8dce2,
      transparent: true,
      opacity: 0.38,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const flashMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffaa33,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const shellGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff6e2b,
    }),
  );
  const strafeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff5a28,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const bombSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x26292d,
      roughness: 0.4,
      metalness: 0.6,
    }),
  );
  const fireMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff7722,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
  );
  const ringMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffcf7a,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const smokeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x242220,
      roughness: 0.95,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    }),
  );

  // =========================================================================
  // 1. AXIS COMBINED NAVY FLEET (軸心海軍聯合艦隊 — 日IJN＋德Kriegsmarine＋義Regia Marina 共 5 艘主力艦與驅逐艦)
  // =========================================================================
  const warships: EnemyWarship[] = [];
  const shipSpecs: Array<{
    nation: 'IJA' | 'GER' | 'ITA';
    x: number;
    z: number;
    phase: number;
    scale: number;
    hp: number;
  }> = [
    { nation: 'IJA', x: -36.5, z: 24.5, phase: 0.4, scale: 1.28, hp: 520 }, // IJN Flagship Destroyer
    { nation: 'GER', x: -47.5, z: 31.0, phase: 1.7, scale: 1.34, hp: 560 }, // Kriegsmarine Pocket Battleship
    { nation: 'ITA', x: -35.2, z: 40.5, phase: 3.1, scale: 1.2, hp: 460 }, // Regia Marina Heavy Cruiser
    { nation: 'IJA', x: -46.8, z: 46.0, phase: 4.3, scale: 1.1, hp: 380 }, // IJN Escort Destroyer
    { nation: 'GER', x: -55.8, z: 24.0, phase: 5.2, scale: 1.12, hp: 400 }, // Kriegsmarine Zerstörer Escort
  ];

  const makeTwinTurret = (hullMat: THREE.Material): THREE.Group => {
    const t = new THREE.Group();
    const housing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, 0.36, 0.84)), hullMat);
    t.add(housing);
    const barGeo = trackGeo(new THREE.CylinderGeometry(0.052, 0.064, 1.32, 7));
    barGeo.rotateX(Math.PI / 2);
    for (const bx of [-0.15, 0.15]) {
      const bar = new THREE.Mesh(barGeo, ijnDarkSteelMat);
      bar.position.set(bx, 0.04, 0.74);
      t.add(bar);
    }
    return t;
  };

  for (let i = 0; i < shipSpecs.length; i++) {
    const sp = shipSpecs[i];
    const shipHullMat =
      sp.nation === 'GER' ? kriegsHullMat : sp.nation === 'ITA' ? regiaHullMat : ijnHullMat;
    const shipFlagMat =
      sp.nation === 'GER' ? germanFlagMat : sp.nation === 'ITA' ? italianFlagMat : ijnFlagMat;
    const shipRoot = new THREE.Group();
    shipRoot.position.set(sp.x, 0.22, sp.z);
    shipRoot.scale.setScalar(sp.scale);
    // Point ships north/northeast toward ROC Navy & Siheyuan coastline
    shipRoot.rotation.y = Math.PI * 0.92;

    const hullGroup = new THREE.Group();
    shipRoot.add(hullGroup);

    const keel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.9, 0.42, 7.8)), ijnKeelRedMat);
    keel.position.y = 0.05;
    hullGroup.add(keel);

    const hull = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.04, 0.74, 8.4)), shipHullMat);
    hull.position.y = 0.56;
    hull.castShadow = true;
    hullGroup.add(hull);

    const deck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.86, 0.08, 8.0)), ijnDeckMat);
    deck.position.y = 0.96;
    hullGroup.add(deck);

    // Regia Marina distinctive red-white diagonal recognition stripes on bow forecastle!
    if (sp.nation === 'ITA') {
      for (let rs = 0; rs < 3; rs++) {
        const stripe = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(1.42, 0.03, 0.26)),
          rs % 2 === 0 ? hinomaruRoundelMat : axisWhiteTrimMat,
        );
        stripe.position.set(0, 1.01, 3.35 + rs * 0.34);
        hullGroup.add(stripe);
      }
    } else if (sp.nation === 'GER') {
      // Kriegsmarine Baltic white-and-black hull camouflage bands
      const band = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(2.08, 0.32, 0.65)),
        axisWhiteTrimMat,
      );
      band.position.set(0, 0.62, 2.2);
      hullGroup.add(band);
    }

    const bow = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.12, 2.25, 4)), shipHullMat);
    bow.rotation.x = Math.PI / 2;
    bow.rotation.y = Math.PI / 4;
    bow.scale.set(0.88, 1.0, 0.48);
    bow.position.set(0, 0.58, 5.2);
    hullGroup.add(bow);

    // Stepped naval bridge + raked twin funnels
    const bridgeBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.42, 0.92, 2.15)), shipHullMat);
    bridgeBase.position.set(0, 1.44, 0.75);
    hullGroup.add(bridgeBase);

    const pagodaUpper = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.02, 0.68, 1.12)), ijnDarkSteelMat);
    pagodaUpper.position.set(0, 2.2, 0.92);
    hullGroup.add(pagodaUpper);

    const mastPole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.05, 0.08, 1.9, 6)), ijnDarkSteelMat);
    mastPole.position.set(0, 3.2, 0.85);
    hullGroup.add(mastPole);

    const crossYard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 0.06, 0.08)), ijnDarkSteelMat);
    crossYard.position.set(0, 3.65, 0.85);
    hullGroup.add(crossYard);

    for (const fz of [-0.6, -1.75]) {
      const funnel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.26, 0.32, 1.15, 8)), ijnDarkSteelMat);
      funnel.position.set(0, 1.56, fz);
      funnel.rotation.x = -0.14;
      hullGroup.add(funnel);
    }

    // Bow & Stern Dual Gun Turrets
    const turretBow = makeTwinTurret(shipHullMat);
    turretBow.position.set(0, 1.16, 2.55);
    hullGroup.add(turretBow);

    const turretStern = makeTwinTurret(shipHullMat);
    turretStern.position.set(0, 1.16, -2.85);
    hullGroup.add(turretStern);

    const flashGeo = trackGeo(new THREE.SphereGeometry(0.45, 7, 6));
    const muzzleFlash = new THREE.Mesh(flashGeo, flashMat);
    muzzleFlash.position.set(0, 0.05, 1.52);
    muzzleFlash.visible = false;
    turretBow.add(muzzleFlash);

    const flagCloth = createHoistedFlagGeometry(1.35, 0.88, 10, 6);
    trackGeo(flagCloth.geometry);
    const flagMesh = new THREE.Mesh(flagCloth.geometry, shipFlagMat);
    flagMesh.position.set(0.03, 3.72, 0.85);
    hullGroup.add(flagMesh);

    // Stern wake foam V-strip
    const wakeMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.3, 4.6)), wakeMat);
    wakeMesh.rotation.x = -Math.PI / 2;
    wakeMesh.position.set(0, -0.02, -5.8);
    shipRoot.add(wakeMesh);

    // Damage/sinking dark smoke puff above funnels
    const smokeMesh = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(0.85, 0)), smokeMat);
    smokeMesh.position.set(0, 2.5, -0.8);
    smokeMesh.visible = false;
    shipRoot.add(smokeMesh);

    mergeStaticMeshesByMaterial(turretBow, {
      skip: new Set<THREE.Object3D>([muzzleFlash]),
      trackGeo,
    });
    mergeStaticMeshesByMaterial(turretStern, { trackGeo });
    mergeStaticMeshesByMaterial(hullGroup, {
      skip: new Set<THREE.Object3D>([turretBow, turretStern, flagMesh]),
      trackGeo,
    });

    group.add(shipRoot);

    warships.push({
      root: shipRoot,
      hullGroup,
      turretBow,
      turretStern,
      muzzleFlash,
      flagMesh,
      flagCloth,
      wakeMesh,
      smokeMesh,
      baseX: sp.x,
      baseZ: sp.z,
      curX: sp.x,
      curZ: sp.z,
      phase: sp.phase,
      scale: sp.scale,
      hp: sp.hp,
      maxHp: sp.hp,
      alive: true,
      sinkingAge: 0,
      respawnTimer: 0,
      fireCooldown: 2.0 + i * 0.9,
      flashTimer: 0,
      recoilTimer: 0,
    });
  }

  const shipInfoScratch: EnemyShipInfo[] = warships.map((s, idx) => ({
    idx,
    x: s.curX,
    y: 0.3,
    z: s.curZ,
    hp: s.hp,
    maxHp: s.maxHp,
    alive: s.alive,
  }));

  // =========================================================================
  // 2. AXIS COMBINED AIR FORCE (軸心空軍聯合機群 — 日／德／義三國轟炸機＋戰鬥機共 6 架)
  // =========================================================================
  const planes: EnemyWarplane[] = [];

  const buildEnemyAircraft = (isBomber: boolean, nation: 'IJA' | 'GER' | 'ITA'): {
    root: THREE.Group;
    airframe: THREE.Group;
    propLeft: THREE.Group;
    propRight: THREE.Group | null;
    muzzleFlash: THREE.Mesh;
    damageSmoke: THREE.Mesh;
  } => {
    const root = new THREE.Group();
    const airframe = new THREE.Group();
    root.add(airframe);

    const sc = isBomber ? 1.18 : 0.92;
    airframe.scale.setScalar(sc);

    const bodyMat =
      nation === 'GER'
        ? luftPlaneSlateMat
        : nation === 'ITA'
          ? regiaPlaneTanMat
          : ijaPlaneOliveMat;

    // Fuselage + tapered nose + tail cone
    const fuseLen = isBomber ? 4.4 : 3.25;
    const fuseGeo = trackGeo(new THREE.CylinderGeometry(isBomber ? 0.38 : 0.28, isBomber ? 0.3 : 0.2, fuseLen, 10));
    fuseGeo.rotateX(Math.PI / 2);
    const fuse = new THREE.Mesh(fuseGeo, bodyMat);
    airframe.add(fuse);

    const bellyGeo = trackGeo(new THREE.BoxGeometry(isBomber ? 0.56 : 0.4, 0.24, fuseLen * 0.72));
    const belly = new THREE.Mesh(bellyGeo, ijaPlaneGreyMat);
    belly.position.y = -0.14;
    airframe.add(belly);

    const canopy = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(isBomber ? 0.44 : 0.28, 0.28, isBomber ? 1.15 : 0.82)),
      canopyMat,
    );
    canopy.position.set(0, isBomber ? 0.32 : 0.24, isBomber ? 0.92 : 0.15);
    airframe.add(canopy);

    // Swept main wings + National Air Force Insignia (Hinomaru / Balkenkreuz / Tricolore)
    const span = isBomber ? 6.6 : 4.5;
    const wing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(span, 0.09, isBomber ? 1.12 : 0.82)), bodyMat);
    wing.position.set(0, -0.02, 0.25);
    airframe.add(wing);

    const wingUnder = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(span * 0.96, 0.04, isBomber ? 1.05 : 0.78)),
      ijaPlaneGreyMat,
    );
    wingUnder.position.set(0, -0.06, 0.25);
    airframe.add(wingUnder);

    const roundelGeo = trackGeo(new THREE.CircleGeometry(isBomber ? 0.38 : 0.28, 12));
    roundelGeo.rotateX(-Math.PI / 2);
    for (const wx of [span * 0.34, -span * 0.34]) {
      if (nation === 'GER') {
        const wArmA = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.48, 0.18)), axisWhiteTrimMat);
        wArmA.rotation.x = -Math.PI / 2;
        wArmA.position.set(wx, 0.032, 0.25);
        const wArmB = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.18, 0.48)), axisWhiteTrimMat);
        wArmB.rotation.x = -Math.PI / 2;
        wArmB.position.set(wx, 0.032, 0.25);
        const bArmA = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.44, 0.11)), luftwaffeCrossMat);
        bArmA.rotation.x = -Math.PI / 2;
        bArmA.position.set(wx, 0.036, 0.25);
        const bArmB = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.11, 0.44)), luftwaffeCrossMat);
        bArmB.rotation.x = -Math.PI / 2;
        bArmB.position.set(wx, 0.036, 0.25);
        airframe.add(wArmA, wArmB, bArmA, bArmB);
      } else if (nation === 'ITA') {
        const outerR = new THREE.Mesh(roundelGeo, regiaGreenMat);
        outerR.position.set(wx, 0.032, 0.25);
        const midR = new THREE.Mesh(roundelGeo, axisWhiteTrimMat);
        midR.scale.setScalar(0.68);
        midR.position.set(wx, 0.034, 0.25);
        const innerR = new THREE.Mesh(roundelGeo, hinomaruRoundelMat);
        innerR.scale.setScalar(0.36);
        innerR.position.set(wx, 0.036, 0.25);
        airframe.add(outerR, midR, innerR);
      } else {
        const rTop = new THREE.Mesh(roundelGeo, hinomaruRoundelMat);
        rTop.position.set(wx, 0.032, 0.25);
        airframe.add(rTop);
      }
    }

    const tailPlane = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(isBomber ? 2.1 : 1.5, 0.07, 0.52)), bodyMat);
    tailPlane.position.set(0, 0.08, -fuseLen * 0.46);
    airframe.add(tailPlane);

    const vFin = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.08, isBomber ? 0.92 : 0.68, 0.62)),
      nation === 'ITA' ? axisWhiteTrimMat : bodyMat,
    );
    vFin.position.set(0, isBomber ? 0.5 : 0.36, -fuseLen * 0.45);
    airframe.add(vFin);

    const makeProp = (): THREE.Group => {
      const pg = new THREE.Group();
      const hub = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.11, 0.24, 8)), ijnDarkSteelMat);
      hub.rotation.x = Math.PI / 2;
      pg.add(hub);
      const bladeGeo = trackGeo(new THREE.BoxGeometry(0.95, 0.09, 0.03));
      const b1 = new THREE.Mesh(bladeGeo, ijnDarkSteelMat);
      const b2 = new THREE.Mesh(bladeGeo, ijnDarkSteelMat);
      b2.rotation.z = Math.PI / 2;
      const disc = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.52, 14)), propDiscMat);
      pg.add(b1, b2, disc);
      return pg;
    };

    let propLeft: THREE.Group;
    let propRight: THREE.Group | null = null;
    const cowlMat = nation === 'GER' ? luftYellowMat : ijnDarkSteelMat;
    if (isBomber) {
      const cowlGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.26, 0.65, 10));
      cowlGeo.rotateX(Math.PI / 2);
      const cowlL = new THREE.Mesh(cowlGeo, cowlMat);
      cowlL.position.set(-1.35, -0.02, 0.85);
      const cowlR = new THREE.Mesh(cowlGeo, cowlMat);
      cowlR.position.set(1.35, -0.02, 0.85);
      airframe.add(cowlL, cowlR);

      propLeft = makeProp();
      propLeft.position.set(-1.35, -0.02, 1.24);
      propRight = makeProp();
      propRight.position.set(1.35, -0.02, 1.24);
      airframe.add(propLeft, propRight);
    } else {
      const noseCowl = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.26, 0.28, 0.52, 10)), cowlMat);
      noseCowl.rotation.x = Math.PI / 2;
      noseCowl.position.set(0, 0, fuseLen * 0.5 + 0.16);
      airframe.add(noseCowl);

      propLeft = makeProp();
      propLeft.position.set(0, 0, fuseLen * 0.5 + 0.45);
      airframe.add(propLeft);
    }

    const muzzleFlash = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.28, 6, 6)), flashMat);
    muzzleFlash.position.set(0, 0.05, fuseLen * 0.5 + 0.35);
    muzzleFlash.visible = false;
    airframe.add(muzzleFlash);

    const damageSmoke = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(0.62, 0)), smokeMat);
    damageSmoke.position.set(0, 0.38, -0.2);
    damageSmoke.visible = false;
    airframe.add(damageSmoke);

    mergeStaticMeshesByMaterial(propLeft, { trackGeo });
    if (propRight) mergeStaticMeshesByMaterial(propRight, { trackGeo });
    mergeStaticMeshesByMaterial(airframe, {
      skip: new Set<THREE.Object3D>([
        propLeft,
        ...(propRight ? [propRight] : []),
        muzzleFlash,
        damageSmoke,
      ]),
      trackGeo,
    });

    return { root, airframe, propLeft, propRight, muzzleFlash, damageSmoke };
  };

  const planeSpecs: Array<{
    nation: 'IJA' | 'GER' | 'ITA';
    isBomber: boolean;
    phase: number;
    cruiseAlt: number;
    orbitAngle: number;
  }> = [
    { nation: 'IJA', isBomber: true, phase: 0.0, cruiseAlt: 20.5, orbitAngle: -Math.PI * 0.5 },
    { nation: 'IJA', isBomber: false, phase: 1.1, cruiseAlt: 17.5, orbitAngle: 0.25 },
    { nation: 'GER', isBomber: true, phase: 2.1, cruiseAlt: 21.8, orbitAngle: 1.25 },
    { nation: 'GER', isBomber: false, phase: 3.1, cruiseAlt: 16.5, orbitAngle: 2.35 },
    { nation: 'ITA', isBomber: true, phase: 4.2, cruiseAlt: 19.2, orbitAngle: -2.25 },
    { nation: 'ITA', isBomber: false, phase: 5.2, cruiseAlt: 15.8, orbitAngle: -1.35 },
  ];

  for (let p = 0; p < planeSpecs.length; p++) {
    const ps = planeSpecs[p];
    const built = buildEnemyAircraft(ps.isBomber, ps.nation);
    built.root.position.set(0, ps.cruiseAlt, 64);
    group.add(built.root);
    const maxPlaneHp = ps.isBomber ? 560 : 360;
    planes.push({
      root: built.root,
      airframe: built.airframe,
      propLeft: built.propLeft,
      propRight: built.propRight,
      muzzleFlash: built.muzzleFlash,
      damageSmoke: built.damageSmoke,
      isBomber: ps.isBomber,
      phaseOffset: ps.phase,
      cruiseAlt: ps.cruiseAlt,
      x: 0,
      y: ps.cruiseAlt,
      z: 64,
      yaw: Math.PI,
      roll: 0,
      pitch: 0,
      orbitAngle: ps.orbitAngle,
      bombCooldown: 1.5 + p * 1.1,
      strafeCooldown: 0.8 + p * 0.55,
      muzzleFlashTimer: 0,
      hp: maxPlaneHp,
      maxHp: maxPlaneHp,
      alive: true,
      crashing: false,
      crashVy: 0,
      respawnTimer: 0,
      spawnGrace: 3.5,
      airGunCooldown: 0.5 + p * 0.2,
      airBurstLeft: 0,
    });
  }

  // =========================================================================
  // 3. POOLED SHELLS, AERIAL BOMBS, STRAFING TRACERS & EXPLOSION BLASTS
  // =========================================================================
  const shellGeo = trackGeo(new THREE.SphereGeometry(0.19, 6, 6));
  const seaShells: SeaShell[] = Array.from({ length: 20 }, () => {
    const mesh = new THREE.Mesh(shellGeo, shellGlowMat);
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
      age: 0,
      duration: 1.8,
      radius: 4.4,
      dmg: 46,
    };
  });
  let nextSeaShell = 0;

  const bombBodyGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.14, 0.66, 8));
  bombBodyGeo.rotateX(Math.PI / 2);
  const enemyBombs: FallingEnemyBomb[] = Array.from({ length: 18 }, () => {
    const g = new THREE.Group();
    const b = new THREE.Mesh(bombBodyGeo, bombSteelMat);
    const fins = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.28, 0.14)), ijnKeelRedMat);
    fins.position.z = -0.28;
    g.add(b, fins);
    mergeStaticMeshesByMaterial(g, { trackGeo });
    g.visible = false;
    group.add(g);
    return {
      active: false,
      mesh: g,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      radius: 4.6,
      dmg: 48,
    };
  });
  let nextBombIdx = 0;

  const strafeGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.12, 1.35));
  const strafeTracers: StrafeTracer[] = Array.from({ length: 56 }, () => {
    const mesh = new THREE.Mesh(strafeGeo, strafeMat);
    mesh.visible = false;
    group.add(mesh);
    return {
      active: false,
      mesh,
      startPos: new THREE.Vector3(),
      endPos: new THREE.Vector3(),
      age: 0,
      dur: 0.24,
    };
  });
  let nextStrafeIdx = 0;

  const fireballGeo = trackGeo(new THREE.IcosahedronGeometry(1.1, 1));
  const ringGeo = trackGeo(new THREE.RingGeometry(0.6, 1.0, 20));
  ringGeo.rotateX(-Math.PI / 2);
  const smokeGeo = trackGeo(new THREE.DodecahedronGeometry(0.95, 0));
  const blasts: EnemyBlastSlot[] = Array.from({ length: 20 }, () => {
    const fireball = new THREE.Mesh(fireballGeo, fireMat);
    const shockRing = new THREE.Mesh(ringGeo, ringMat);
    const smokeCol = new THREE.Mesh(smokeGeo, smokeMat);
    fireball.visible = false;
    shockRing.visible = false;
    smokeCol.visible = false;
    group.add(fireball, shockRing, smokeCol);
    return { active: false, age: 0, x: 0, y: 0.1, z: 0, fireball, shockRing, smokeCol };
  });
  let nextBlast = 0;

  const spawnBlast = (x: number, y: number, z: number) => {
    const b = blasts[nextBlast % blasts.length];
    nextBlast += 1;
    b.active = true;
    b.age = 0;
    b.x = x;
    b.y = y;
    b.z = z;
    b.fireball.position.set(x, y + 0.6, z);
    b.shockRing.position.set(x, y + 0.08, z);
    b.smokeCol.position.set(x, y + 1.0, z);
    b.fireball.visible = true;
    b.shockRing.visible = y < 1.2;
    b.smokeCol.visible = true;
  };

  const _lookVec = new THREE.Vector3();
  const planeTargetScratch: EnemyPlaneTarget[] = [];

  const damagePlane = (idx: number, dmg: number, ignoreSpawnGrace = false): boolean => {
    const pl = planes[idx];
    if (!pl || !pl.alive || pl.crashing || (!ignoreSpawnGrace && pl.spawnGrace > 0)) return false;
    pl.hp = Math.max(0, pl.hp - dmg);
    if (pl.hp <= 0) {
      pl.alive = false;
      pl.crashing = true;
      pl.crashVy = -2.4;
      pl.respawnTimer = 14.0;
      pl.muzzleFlash.visible = false;
      spawnBlast(pl.x, pl.y, pl.z);
      return true;
    }
    return false;
  };

  const damageShip = (idx: number, dmg: number): boolean => {
    const s = warships[idx];
    if (!s || !s.alive) return false;
    s.hp = Math.max(0, s.hp - dmg);
    if (s.hp <= 0) {
      s.alive = false;
      s.sinkingAge = 0;
      s.respawnTimer = 14.0;
      spawnBlast(s.curX, 0.8, s.curZ);
      return true;
    }
    return false;
  };

  const update = (
    elapsedSec: number,
    deltaSec: number,
    enemyOrder: EnemyOrder,
    enemyAirAttack: boolean,
    enemyNavyAttack: boolean,
    enemyTargetPoint: RallyPoint | null,
    isOnFire: boolean,
    findFriendlyTarget: (fromX: number, fromZ: number) => { x: number; z: number },
    onAirBombImpact: (impactX: number, impactZ: number, blastRadius: number, dmg: number) => void,
    onNavalShellImpact: (impactX: number, impactZ: number, blastRadius: number, dmg: number) => void,
    onEnemyCannonFire?: () => void,
    onEnemyStrafeFire?: () => void,
    findFriendlyAirTarget?: (
      fromX: number,
      fromY: number,
      fromZ: number,
    ) => { idx: number; x: number; y: number; z: number; dist: number } | null,
    onHitFriendlyPlane?: (idx: number, dmg: number) => void,
    onAirCrashExplosion?: () => void,
    nanjingBombZone?: { centerX: number; gateZ: number; progress: number },
  ) => {
    const dt = Math.min(Math.max(deltaSec, 0.001), 0.05);
    const surgeOrder = enemyOrder === 'assault' || enemyOrder === 'surge';
    const navyHot = !isOnFire && (enemyNavyAttack || surgeOrder);
    const airHot = !isOnFire && (enemyAirAttack || surgeOrder);

    // ---------------------------------------------------------------------
    // A. ENEMY NAVY FLEET UPDATE
    // ---------------------------------------------------------------------
    for (let i = 0; i < warships.length; i++) {
      const sh = warships[i];

      if (!sh.alive) {
        sh.sinkingAge += dt;
        sh.respawnTimer -= dt;
        const sinkP = Math.min(1, sh.sinkingAge / 3.8);
        sh.root.position.y = 0.22 - sinkP * 3.4;
        sh.root.rotation.z = sinkP * 0.45 * (i % 2 === 0 ? 1 : -1);
        sh.root.rotation.x = sinkP * 0.26;
        sh.smokeMesh.visible = sinkP < 0.9;
        sh.smokeMesh.position.y = 2.4 + sinkP * 2.8;
        sh.muzzleFlash.visible = false;
        if (sh.respawnTimer <= 0) {
          sh.alive = true;
          sh.hp = sh.maxHp;
          sh.curX = sh.baseX;
          sh.curZ = sh.baseZ + 12;
          sh.sinkingAge = 0;
          sh.root.rotation.set(0, Math.PI * 0.92, 0);
        }
        shipInfoScratch[i].alive = false;
        shipInfoScratch[i].hp = 0;
        continue;
      }

      const goalX = sh.baseX + (navyHot ? Math.sin(elapsedSec * 0.28 + sh.phase) * 2.4 : Math.sin(elapsedSec * 0.16 + sh.phase) * 1.1);
      const goalZ = sh.baseZ + (navyHot ? -4.2 + Math.cos(elapsedSec * 0.3 + sh.phase) * 4.5 : Math.cos(elapsedSec * 0.18 + sh.phase) * 2.0);
      sh.curX = THREE.MathUtils.damp(sh.curX, goalX, 1.5, dt);
      sh.curZ = THREE.MathUtils.damp(sh.curZ, goalZ, 1.5, dt);

      const gw = getGlobalWindState();
      const waveAmp = 1 + gw.stormLevel * 0.65 + gw.typhoonLevel * 1.95;
      const waveFreq = 1 + gw.typhoonLevel * 0.6;
      sh.root.position.set(
        sh.curX,
        0.22 + Math.sin(elapsedSec * 1.85 * waveFreq + sh.phase) * 0.11 * waveAmp,
        sh.curZ,
      );
      sh.hullGroup.rotation.z = Math.sin(elapsedSec * 1.35 * waveFreq + sh.phase) * 0.042 * waveAmp;
      sh.hullGroup.rotation.x = Math.cos(elapsedSec * 1.1 * waveFreq + sh.phase) * 0.022 * waveAmp;
      updateHoistedFlagWave(sh.flagMesh, sh.flagCloth, elapsedSec, sh.phase, {
        dt,
        windSpeed: 6.4,
        amplitude: 0.14,
        swayAmp: 0.1,
      });
      sh.wakeMesh.scale.set(navyHot ? 1.24 : 0.92, navyHot ? 1.35 : 0.95, 1);

      const damaged = sh.hp < sh.maxHp * 0.55;
      sh.smokeMesh.visible = damaged;
      if (damaged) {
        sh.smokeMesh.position.y = 2.4 + Math.sin(elapsedSec * 4.5 + i) * 0.35;
        sh.smokeMesh.rotation.y += dt * 1.8;
      }

      if (sh.flashTimer > 0) {
        sh.flashTimer = Math.max(0, sh.flashTimer - dt);
        sh.muzzleFlash.visible = sh.flashTimer > 0;
        sh.muzzleFlash.scale.setScalar(0.85 + sh.flashTimer * 4.5);
      } else {
        sh.muzzleFlash.visible = false;
      }
      if (sh.recoilTimer > 0) sh.recoilTimer = Math.max(0, sh.recoilTimer - dt);
      const rec = Math.sin((sh.recoilTimer / 0.24) * Math.PI) * 0.22;
      sh.turretBow.position.z = 2.55 - rec;

      if (navyHot) {
        const njReady = Boolean(nanjingBombZone && nanjingBombZone.progress >= 0.18);
        const shellNanjing = njReady && !enemyTargetPoint && (i === 1 || Math.sin(elapsedSec * 0.55 + i * 1.9) > 0.05);
        const tgt = enemyTargetPoint ?? findFriendlyTarget(sh.curX, sh.curZ);
        let aimTgtX = tgt.x;
        let aimTgtZ = tgt.z;
        if (shellNanjing && nanjingBombZone) {
          const zoneIdx = (Math.floor(elapsedSec * 0.4) + i) % 4;
          if (zoneIdx === 0) {
            aimTgtX = nanjingBombZone.centerX;
            aimTgtZ = nanjingBombZone.gateZ - 0.5; // Gatehouse tower
          } else if (zoneIdx === 1) {
            aimTgtX = nanjingBombZone.centerX - 11.2;
            aimTgtZ = nanjingBombZone.gateZ - 1.2; // West wall / bastion
          } else if (zoneIdx === 2) {
            aimTgtX = nanjingBombZone.centerX + 11.2;
            aimTgtZ = nanjingBombZone.gateZ - 1.2; // East wall / bastion
          } else {
            aimTgtX = nanjingBombZone.centerX + Math.sin(elapsedSec * 1.3 + i) * 5.5;
            aimTgtZ = nanjingBombZone.gateZ - 11.8; // Supreme HQ palace
          }
        }
        const worldHeading = sh.root.rotation.y;
        const absAim = Math.atan2(aimTgtX - sh.curX, aimTgtZ - sh.curZ);
        const relAim = lerpAngle(sh.turretBow.rotation.y, absAim - worldHeading, 1 - Math.exp(-5.0 * dt));
        sh.turretBow.rotation.y = THREE.MathUtils.clamp(relAim, -1.65, 1.65);
        sh.turretStern.rotation.y = THREE.MathUtils.clamp(relAim, -1.65, 1.65);

        sh.fireCooldown -= dt;
        if (sh.fireCooldown <= 0) {
          sh.fireCooldown = (surgeOrder ? 2.15 : 2.85) + i * 0.55 + Math.abs(Math.sin(elapsedSec * 1.9 + i)) * 0.65;
          sh.flashTimer = 0.18;
          sh.recoilTimer = 0.24;
          const salvoShells = i === 0 || surgeOrder ? 2 : 1;
          for (let bs = 0; bs < salvoShells; bs++) {
            const slot = seaShells[nextSeaShell % seaShells.length];
            nextSeaShell += 1;
            slot.active = true;
            slot.startX = sh.curX + (bs - 0.5) * 0.85;
            slot.startY = 1.65;
            slot.startZ = sh.curZ;
            slot.endX = aimTgtX + Math.sin(elapsedSec * 5.7 + i * 2.1 + bs * 1.9) * 2.8;
            slot.endZ = aimTgtZ + Math.cos(elapsedSec * 4.3 + i * 1.7 + bs * 1.4) * 2.8;
            slot.age = -bs * 0.14;
            slot.duration = 1.75;
            slot.radius = i === 0 ? 5.8 : 4.8;
            slot.dmg = i === 0 ? 64 : 50;
            slot.mesh.position.set(slot.startX, slot.startY, slot.startZ);
            slot.mesh.visible = true;
          }
          onEnemyCannonFire?.();
        }
      } else {
        sh.turretBow.rotation.y = THREE.MathUtils.damp(sh.turretBow.rotation.y, 0, 4, dt);
        sh.turretStern.rotation.y = THREE.MathUtils.damp(sh.turretStern.rotation.y, 0, 4, dt);
      }

      shipInfoScratch[i].x = sh.curX;
      shipInfoScratch[i].y = sh.root.position.y;
      shipInfoScratch[i].z = sh.curZ;
      shipInfoScratch[i].hp = sh.hp;
      shipInfoScratch[i].alive = sh.alive;
    }

    // Advance airborne IJN naval shells
    for (let s = 0; s < seaShells.length; s++) {
      const sh = seaShells[s];
      if (!sh.active) continue;
      sh.age += dt;
      if (sh.age < 0) {
        sh.mesh.visible = false;
        continue;
      }
      sh.mesh.visible = true;
      const u = sh.age / sh.duration;
      if (u >= 1) {
        sh.active = false;
        sh.mesh.visible = false;
        spawnBlast(sh.endX, 0.06, sh.endZ);
        onNavalShellImpact(sh.endX, sh.endZ, sh.radius, sh.dmg);
      } else {
        const px = THREE.MathUtils.lerp(sh.startX, sh.endX, u);
        const pz = THREE.MathUtils.lerp(sh.startZ, sh.endZ, u);
        const arcY = THREE.MathUtils.lerp(sh.startY, 0.35, u) + Math.sin(u * Math.PI) * 16.5;
        sh.mesh.position.set(px, arcY, pz);
      }
    }

    // ---------------------------------------------------------------------
    // B. ENEMY AIR FORCE UPDATE (Kiln/Siheyuan & Nanjing Sky Combat + Dogfighting)
    // ---------------------------------------------------------------------
    for (let p = 0; p < planes.length; p++) {
      const pl = planes[p];

      if (!pl.alive) {
        pl.respawnTimer -= dt;
        if (pl.crashing) {
          pl.crashVy -= 11.2 * dt;
          const spd = pl.isBomber ? 11.0 : 14.0;
          pl.x += Math.sin(pl.yaw) * spd * dt;
          pl.z += Math.cos(pl.yaw) * spd * dt;
          pl.y += pl.crashVy * dt;
          pl.roll += 4.8 * dt * (p % 2 === 0 ? 1 : -1);
          pl.pitch = THREE.MathUtils.damp(pl.pitch, 0.62, 3.0, dt);
          pl.damageSmoke.visible = true;
          pl.damageSmoke.rotation.y += dt * 4.0;
          pl.damageSmoke.scale.setScalar(1.15 + Math.sin(elapsedSec * 9.0 + p) * 0.25);
          pl.root.visible = true;
          pl.root.position.set(pl.x, Math.max(0.15, pl.y), pl.z);
          pl.root.rotation.set(0, pl.yaw, 0);
          pl.airframe.rotation.set(pl.pitch, 0, pl.roll);
          if (pl.y <= 0.45) {
            pl.crashing = false;
            pl.root.visible = false;
            pl.damageSmoke.visible = false;
            spawnBlast(pl.x, 0.12, pl.z);
            onAirCrashExplosion?.();
          }
        } else {
          pl.root.visible = false;
        }
        if (pl.respawnTimer <= 0) {
          pl.alive = true;
          pl.crashing = false;
          pl.hp = pl.maxHp;
          pl.x = Math.cos(pl.orbitAngle) * 24.0;
          pl.y = pl.cruiseAlt + 4.0;
          pl.z = 68.0;
          pl.yaw = Math.PI;
          pl.roll = 0;
          pl.pitch = 0;
          pl.damageSmoke.visible = false;
          pl.root.visible = true;
          pl.spawnGrace = 3.5;
        }
        continue;
      }

      if (pl.spawnGrace > 0) {
        pl.spawnGrace = Math.max(0, pl.spawnGrace - dt);
      }
      pl.root.visible = true;
      const propSpin = dt * 42;
      pl.propLeft.rotation.z += propSpin;
      if (pl.propRight) pl.propRight.rotation.z -= propSpin;

      pl.airGunCooldown = Math.max(0, pl.airGunCooldown - dt);
      pl.muzzleFlashTimer = Math.max(0, pl.muzzleFlashTimer - dt);
      const smokeOn = pl.hp < pl.maxHp * 0.62;
      pl.damageSmoke.visible = smokeOn;
      if (smokeOn) {
        pl.damageSmoke.rotation.y += dt * 3.0;
        pl.damageSmoke.scale.setScalar(0.75 + Math.sin(elapsedSec * 7.2 + p) * 0.22);
      }

      const fAir = !isOnFire && findFriendlyAirTarget ? findFriendlyAirTarget(pl.x, pl.y, pl.z) : null;
      const interceptEngaged = Boolean(fAir && (airHot || fAir.dist < 62.0));

      if (airHot || interceptEngaged) {
        let targetX = 0;
        let targetY = pl.cruiseAlt;
        let targetZ = 10.0;

        if (!pl.isBomber && fAir && (fAir.dist < 84.0 || !airHot)) {
          // Zero fighter breaks into a tight dogfight pursuit arc onto the friendly bomber's tail!
          const leadAngle = elapsedSec * (1.25 + p * 0.35) + pl.phaseOffset;
          const tailOffset = 7.5;
          targetX = fAir.x + Math.sin(leadAngle) * tailOffset;
          targetY = fAir.y + 0.9 + Math.cos(leadAngle * 1.3) * 1.4;
          targetZ = fAir.z + Math.cos(leadAngle) * tailOffset;
        } else {
          // Swooping attack figure-8 / racetrack loop over battlefield & Nanjing City
          const angularSpeed = pl.isBomber ? 0.58 : 0.82;
          pl.orbitAngle += angularSpeed * dt;
          const rx = pl.isBomber ? 22.5 : 26.0;
          const rz = pl.isBomber ? 36.5 : 38.0;
          const centerZ = nanjingBombZone && nanjingBombZone.progress >= 0.18 ? 4.0 : 10.0;
          targetX = Math.cos(pl.orbitAngle) * rx + (enemyTargetPoint ? enemyTargetPoint.x * 0.25 : 0);
          targetZ = centerZ + Math.sin(pl.orbitAngle) * rz + Math.sin(pl.orbitAngle * 2) * 5.0;
          targetY = pl.cruiseAlt - 2.2 + Math.sin(pl.orbitAngle * 2 + pl.phaseOffset) * 2.2;
        }

        const dx = targetX - pl.x;
        const dz = targetZ - pl.z;
        const dy = targetY - pl.y;
        const nextYaw = Math.atan2(dx, dz);
        let dYaw = ((nextYaw - pl.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
        if (dYaw < -Math.PI) dYaw += Math.PI * 2;
        pl.yaw = lerpAngle(pl.yaw, nextYaw, 1 - Math.exp(-4.8 * dt));
        pl.roll = THREE.MathUtils.damp(pl.roll, THREE.MathUtils.clamp(-dYaw * 2.5, -0.66, 0.66), 5.0, dt);
        pl.pitch = THREE.MathUtils.damp(pl.pitch, THREE.MathUtils.clamp(-dy * 0.1, -0.28, 0.28), 5.0, dt);

        pl.x = THREE.MathUtils.damp(pl.x, targetX, 2.35, dt);
        pl.y = THREE.MathUtils.damp(pl.y, targetY, 2.5, dt);
        pl.z = THREE.MathUtils.damp(pl.z, targetZ, 2.35, dt);

        // Air-to-Air Dogfight Cannon Bursts against Airborne Friendly Bombers!
        if (fAir && fAir.dist <= (pl.isBomber ? 56.0 : 80.0) && pl.airGunCooldown <= 0) {
          const tr = strafeTracers[nextStrafeIdx % strafeTracers.length];
          nextStrafeIdx += 1;
          tr.active = true;
          tr.age = 0;
          tr.dur = THREE.MathUtils.clamp(fAir.dist / 120.0, 0.12, 0.34);
          tr.startPos.set(pl.x, pl.y + 0.1, pl.z);
          tr.endPos.set(
            fAir.x + Math.sin(elapsedSec * 25 + p) * 0.72,
            fAir.y + Math.cos(elapsedSec * 21 + p) * 0.55,
            fAir.z + Math.cos(elapsedSec * 23 + p) * 0.72,
          );
          tr.mesh.position.copy(tr.startPos);
          tr.mesh.lookAt(tr.endPos);
          tr.mesh.visible = true;
          pl.muzzleFlashTimer = 0.07;
          onHitFriendlyPlane?.(fAir.idx, pl.isBomber ? 14 : 18);
          if (pl.airBurstLeft % 2 === 0) onEnemyStrafeFire?.();
          if (pl.airBurstLeft > 0) {
            pl.airBurstLeft -= 1;
            pl.airGunCooldown = pl.isBomber ? 0.15 : 0.105;
          } else {
            pl.airBurstLeft = pl.isBomber ? 2 : 3;
            pl.airGunCooldown = (pl.isBomber ? 1.1 : 0.78) + p * 0.12;
          }
        }

        // Heavy Siege Bombing run over friendly lines & expanded Nanjing City (Z between -62 and +30)
        pl.bombCooldown -= dt;
        if (airHot && pl.z > -62 && pl.z < 30 && pl.bombCooldown <= 0) {
          pl.bombCooldown = pl.isBomber ? 2.3 : 3.45 + p * 0.55;
          const dropCount = pl.isBomber ? 2 : 1;
          const tgt = enemyTargetPoint ?? findFriendlyTarget(pl.x, pl.z);
          const njBombReady = Boolean(nanjingBombZone && nanjingBombZone.progress >= 0.18 && !enemyTargetPoint);
          for (let d = 0; d < dropCount; d++) {
            const bSlot = enemyBombs[nextBombIdx % enemyBombs.length];
            nextBombIdx += 1;
            let dropX = tgt.x;
            let dropZ = tgt.z;
            if (njBombReady && nanjingBombZone && (d === 0 || pl.isBomber || p % 2 === 1)) {
              const sector = (Math.floor(elapsedSec * 0.8) + p + d * 2) % 6;
              if (sector === 0) {
                dropX = nanjingBombZone.centerX;
                dropZ = nanjingBombZone.gateZ - 0.3; // Zhonghua Gatehouse
              } else if (sector === 1) {
                dropX = nanjingBombZone.centerX - 11.8;
                dropZ = nanjingBombZone.gateZ - 1.5; // West Wall & Bastion
              } else if (sector === 2) {
                dropX = nanjingBombZone.centerX + 11.8;
                dropZ = nanjingBombZone.gateZ - 1.5; // East Wall & Bastion
              } else if (sector === 3) {
                dropX = nanjingBombZone.centerX + Math.sin(elapsedSec * 2.1 + d) * 3.8;
                dropZ = nanjingBombZone.gateZ - 12.4; // Supreme HQ Palace
              } else if (sector === 4) {
                dropX = nanjingBombZone.centerX + (p % 2 === 0 ? -10.5 : 10.5);
                dropZ = nanjingBombZone.gateZ - 6.8; // Inner City Quarters & Tea Stall
              } else {
                dropX = nanjingBombZone.centerX + (p % 2 === 0 ? -10.6 : 10.6);
                dropZ = nanjingBombZone.gateZ - 25.0; // Northern Soldier Barracks Compound
              }
            }
            const airT = Math.sqrt(Math.max(0.5, (2 * pl.y) / 14.5));
            bSlot.active = true;
            bSlot.x = pl.x + (d - 0.5) * 1.4;
            bSlot.y = pl.y - 0.65;
            bSlot.z = pl.z;
            bSlot.vx = THREE.MathUtils.clamp((dropX - pl.x + Math.sin(elapsedSec * 4.3 + p + d * 2.2) * 2.4) / airT, -16, 16);
            bSlot.vz = THREE.MathUtils.clamp((dropZ - pl.z + Math.cos(elapsedSec * 3.7 + p + d * 1.8) * 2.4) / airT, -16, 16);
            bSlot.vy = -1.5 - d * 0.4;
            bSlot.radius = pl.isBomber ? 6.4 : 4.8;
            bSlot.dmg = pl.isBomber ? 68 : 48;
            bSlot.mesh.position.set(bSlot.x, bSlot.y, bSlot.z);
            bSlot.mesh.visible = true;
          }
        }

        // Fighter-bomber downward strafing bursts (when not busy dogfighting overhead)
        pl.strafeCooldown -= dt;
        if (airHot && !pl.isBomber && !fAir && pl.z > -26 && pl.z < 28 && pl.strafeCooldown <= 0) {
          pl.strafeCooldown = 0.36;
          const tgt = enemyTargetPoint ?? findFriendlyTarget(pl.x, pl.z);
          const tr = strafeTracers[nextStrafeIdx % strafeTracers.length];
          nextStrafeIdx += 1;
          tr.active = true;
          tr.age = 0;
          tr.dur = 0.24;
          tr.startPos.set(pl.x, pl.y - 0.4, pl.z);
          tr.endPos.set(
            tgt.x + Math.sin(elapsedSec * 19 + p) * 2.2,
            0.35,
            tgt.z + Math.cos(elapsedSec * 17 + p) * 2.2,
          );
          tr.mesh.position.copy(tr.startPos);
          tr.mesh.visible = true;
          pl.muzzleFlashTimer = 0.08;
          onEnemyStrafeFire?.();
        }
        pl.muzzleFlash.visible = pl.muzzleFlashTimer > 0;
      } else {
        // Holding patrol high above distant southern skyline
        pl.muzzleFlash.visible = false;
        pl.orbitAngle += 0.32 * dt;
        const holdX = Math.cos(pl.orbitAngle + pl.phaseOffset) * 26.0;
        const holdZ = 66.0 + Math.sin(pl.orbitAngle + pl.phaseOffset) * 14.0;
        const holdY = pl.cruiseAlt + 5.5 + Math.sin(elapsedSec * 0.9 + pl.phaseOffset) * 1.1;
        const dx = holdX - pl.x;
        const dz = holdZ - pl.z;
        pl.yaw = lerpAngle(pl.yaw, Math.atan2(dx, dz), 1 - Math.exp(-3.0 * dt));
        pl.roll = THREE.MathUtils.damp(pl.roll, 0.2, 3.0, dt);
        pl.pitch = THREE.MathUtils.damp(pl.pitch, 0, 3.0, dt);
        pl.x = THREE.MathUtils.damp(pl.x, holdX, 1.8, dt);
        pl.y = THREE.MathUtils.damp(pl.y, holdY, 1.8, dt);
        pl.z = THREE.MathUtils.damp(pl.z, holdZ, 1.8, dt);
      }

      pl.root.position.set(pl.x, pl.y, pl.z);
      pl.root.rotation.set(0, pl.yaw, 0);
      pl.airframe.rotation.set(pl.pitch, 0, pl.roll);
    }

    // Advance falling aerial bombs
    for (let b = 0; b < enemyBombs.length; b++) {
      const bm = enemyBombs[b];
      if (!bm.active) continue;
      bm.vy -= 14.5 * dt;
      bm.x += bm.vx * dt;
      bm.y += bm.vy * dt;
      bm.z += bm.vz * dt;
      bm.mesh.position.set(bm.x, bm.y, bm.z);
      _lookVec.set(bm.x + bm.vx, bm.y + bm.vy, bm.z + bm.vz);
      bm.mesh.lookAt(_lookVec);
      if (bm.y <= 0.15) {
        bm.active = false;
        bm.mesh.visible = false;
        spawnBlast(bm.x, 0.08, bm.z);
        onAirBombImpact(bm.x, bm.z, bm.radius, bm.dmg);
      }
    }

    // Advance fighter strafing tracers
    for (let t = 0; t < strafeTracers.length; t++) {
      const tr = strafeTracers[t];
      if (!tr.active) continue;
      tr.age += dt;
      const u = tr.age / tr.dur;
      if (u >= 1) {
        tr.active = false;
        tr.mesh.visible = false;
      } else {
        tr.mesh.position.lerpVectors(tr.startPos, tr.endPos, u);
        tr.mesh.lookAt(tr.endPos);
      }
    }

    // Advance pooled explosion blasts
    for (let k = 0; k < blasts.length; k++) {
      const bl = blasts[k];
      if (!bl.active) continue;
      bl.age += dt;
      const dur = 1.25;
      if (bl.age >= dur) {
        bl.active = false;
        bl.fireball.visible = false;
        bl.shockRing.visible = false;
        bl.smokeCol.visible = false;
        continue;
      }
      const u = bl.age / dur;
      const fbScale = u < 0.25 ? 0.5 + (u / 0.25) * 2.4 : 2.9 * (1 - (u - 0.25) / 0.75);
      bl.fireball.scale.setScalar(Math.max(0.05, fbScale));
      bl.fireball.visible = u < 0.65;
      const ringScale = 0.8 + u * 6.5;
      bl.shockRing.scale.set(ringScale, ringScale, 1);
      bl.shockRing.visible = u < 0.55;
      bl.smokeCol.position.y = bl.y + 0.8 + u * 5.2;
      bl.smokeCol.scale.setScalar(1.0 + u * 2.2);
    }
  };

  return {
    group,
    getAliveShipCount: () => {
      let c = 0;
      for (let i = 0; i < warships.length; i++) if (warships[i].alive) c += 1;
      return c;
    },
    getActivePlaneCount: () => {
      let c = 0;
      for (let i = 0; i < planes.length; i++) if (planes[i].alive) c += 1;
      return c;
    },
    getAirbornePlanes: () => {
      planeTargetScratch.length = 0;
      for (let i = 0; i < planes.length; i++) {
        const pl = planes[i];
        if (pl.alive) {
          planeTargetScratch.push({ idx: i, x: pl.x, y: pl.y, z: pl.z });
        }
      }
      return planeTargetScratch;
    },
    damagePlane,
    damageShip,
    getShipInfos: () => shipInfoScratch,
    findNearestAliveShip: (fromX, fromZ) => {
      let bestIdx = -1;
      let bestD2 = Infinity;
      for (let i = 0; i < warships.length; i++) {
        const s = warships[i];
        if (!s.alive) continue;
        const d2 = (s.curX - fromX) ** 2 + (s.curZ - fromZ) ** 2;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestIdx = i;
        }
      }
      if (bestIdx < 0) return null;
      const w = warships[bestIdx];
      return { idx: bestIdx, x: w.curX, z: w.curZ, dist: Math.sqrt(bestD2) };
    },
    damageShipsInRadius: (impactX, impactZ, radius, dmg) => {
      let sunk = 0;
      const rSq = (radius + 3.2) * (radius + 3.2);
      for (let i = 0; i < warships.length; i++) {
        const s = warships[i];
        if (!s.alive) continue;
        const d2 = (s.curX - impactX) ** 2 + (s.curZ - impactZ) ** 2;
        if (d2 <= rSq) {
          s.hp = Math.max(0, s.hp - dmg);
          if (s.hp <= 0) {
            s.alive = false;
            s.sinkingAge = 0;
            s.respawnTimer = 14.0;
            spawnBlast(s.curX, 0.8, s.curZ);
            sunk += 1;
          }
        }
      }
      return sunk;
    },
    postOptimizeMerge: () => {
      for (let i = 0; i < warships.length; i++) {
        const w = warships[i];
        mergeStaticMeshesByMaterial(w.turretBow, {
          skip: new Set<THREE.Object3D>([w.muzzleFlash]),
          bakeFlatColors: true,
          trackGeo,
        });
        mergeStaticMeshesByMaterial(w.turretStern, {
          bakeFlatColors: true,
          trackGeo,
        });
        mergeStaticMeshesByMaterial(w.hullGroup, {
          skip: new Set<THREE.Object3D>([w.turretBow, w.turretStern, w.flagMesh]),
          bakeFlatColors: true,
          trackGeo,
        });
      }
      for (let p = 0; p < planes.length; p++) {
        const pl = planes[p];
        mergeStaticMeshesByMaterial(pl.propLeft, {
          bakeFlatColors: true,
          trackGeo,
        });
        if (pl.propRight) {
          mergeStaticMeshesByMaterial(pl.propRight, {
            bakeFlatColors: true,
            trackGeo,
          });
        }
        mergeStaticMeshesByMaterial(pl.airframe, {
          skip: new Set<THREE.Object3D>([
            pl.propLeft,
            ...(pl.propRight ? [pl.propRight] : []),
            pl.muzzleFlash,
            pl.damageSmoke,
          ]),
          bakeFlatColors: true,
          trackGeo,
        });
      }
      for (let b = 0; b < enemyBombs.length; b++) {
        mergeStaticMeshesByMaterial(enemyBombs[b].mesh, {
          bakeFlatColors: true,
          trackGeo,
        });
      }
    },
    syncDynamicMatrices: () => {
      for (let i = 0; i < warships.length; i++) {
        if (warships[i].root.visible) warships[i].root.updateMatrixWorld(true);
      }
      for (let p = 0; p < planes.length; p++) {
        if (planes[p].root.visible) planes[p].root.updateMatrixWorld(true);
      }
      for (let s = 0; s < seaShells.length; s++) {
        if (seaShells[s].active) seaShells[s].mesh.updateMatrixWorld(false);
      }
      for (let b = 0; b < enemyBombs.length; b++) {
        if (enemyBombs[b].active) enemyBombs[b].mesh.updateMatrixWorld(true);
      }
      for (let t = 0; t < strafeTracers.length; t++) {
        if (strafeTracers[t].active) strafeTracers[t].mesh.updateMatrixWorld(false);
      }
      for (let k = 0; k < blasts.length; k++) {
        const bl = blasts[k];
        if (!bl.active) continue;
        if (bl.fireball.visible) bl.fireball.updateMatrixWorld(false);
        if (bl.shockRing.visible) bl.shockRing.updateMatrixWorld(false);
        bl.smokeCol.updateMatrixWorld(false);
      }
    },
    update,
    dispose: () => {
      customTextures.forEach((t) => t.dispose());
    },
  };
}
