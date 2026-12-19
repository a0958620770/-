import * as THREE from 'three';
import {
  BulletRaycastHit,
  raycastWorldWalls,
  resolveCircleVsWorld,
  sanitizeGoalOutsideMoat,
  WorldColliderBox,
  XZOut,
} from './collisionPhysics';
import { SiheyuanMaterials } from './materials';
import { createHoistedFlagGeometry, type HoistedFlagCloth, updateHoistedFlagWave } from './flagAnimation';
import { mergeStaticMeshesByMaterial } from './meshOptimizer';

export type TankEnemyOrder = 'standby' | 'assault' | 'defense' | 'surge';

export interface EnemyTankUnitInfo {
  x: number;
  y: number;
  z: number;
  hp: number;
  maxHp: number;
  alive: boolean;
}

export interface EnemyTankCompanyHandle {
  group: THREE.Group;
  getAliveCount: () => number;
  getTotalCount: () => number;
  getTankUnits: () => EnemyTankUnitInfo[];
  findNearestAliveTank: (x: number, z: number) => { idx: number; x: number; z: number; dist: number } | null;
  damageTank: (idx: number, dmg: number) => boolean;
  damageTanksInRadius: (
    impactX: number,
    impactZ: number,
    radius: number,
    baseDamage: number,
  ) => number;
  update: (
    elapsedSec: number,
    deltaSec: number,
    activeDefense: boolean,
    enemyOrder: TankEnemyOrder,
    enemyTanksAttack: boolean,
    enemyTargetPoint: { x: number; z: number } | null,
    isOnFire: boolean,
    findFriendlyTarget: (fromX: number, fromZ: number) => { x: number; z: number },
    onShellImpact: (impactX: number, impactZ: number, blastRadius: number) => void,
    onCannonFire?: () => void,
    worldColliders?: WorldColliderBox[],
    worldColliderCount?: number,
    onCoaxHit?: (impactX: number, impactZ: number, dmg: number) => void,
  ) => void;
  postOptimizeMerge: () => void;
  syncDynamicMatrices: () => void;
  dispose: () => void;
}

type AxisTankNation = 'GER' | 'IJA' | 'ITA';

function createTankInsigniaTexture(hullCode: string, nation: AxisTankNation): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle =
      nation === 'GER' ? '#3d4246' : nation === 'ITA' ? '#7b6a48' : '#4a432e';
    ctx.fillRect(0, 0, 256, 128);

    if (nation === 'GER') {
      // WWII German Balkenkreuz (白邊黑十字)
      ctx.fillStyle = '#f3efe4';
      ctx.fillRect(42, 24, 22, 80);
      ctx.fillRect(14, 52, 78, 24);
      ctx.fillStyle = '#151719';
      ctx.fillRect(47, 29, 12, 70);
      ctx.fillRect(19, 57, 68, 14);
    } else if (nation === 'ITA') {
      // Kingdom of Italy Tricolore Armored Shield (綠白紅)
      ctx.fillStyle = '#1d7637';
      ctx.fillRect(16, 22, 24, 84);
      ctx.fillStyle = '#f3efe4';
      ctx.fillRect(40, 22, 24, 84);
      ctx.fillStyle = '#c11e25';
      ctx.fillRect(64, 22, 24, 84);
    } else {
      // Imperial Japanese Army Rising Sun Emblem (紅日徽章)
      ctx.fillStyle = '#e7dec6';
      ctx.fillRect(12, 20, 82, 88);
      ctx.fillStyle = '#b91f24';
      ctx.beginPath();
      ctx.arc(53, 64, 24, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#f2eee4';
    ctx.font = 'bold 58px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(hullCode, 178, 66);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

interface TankShell {
  active: boolean;
  mesh: THREE.Mesh;
  startX: number;
  startY: number;
  startZ: number;
  endX: number;
  endZ: number;
  age: number;
  flightTime: number;
}

interface TankBlast {
  active: boolean;
  fireball: THREE.Mesh;
  ring: THREE.Mesh;
  smoke: THREE.Mesh;
  x: number;
  z: number;
  age: number;
  duration: number;
}

interface TankEntity {
  id: number;
  platoon: 0 | 1; // 0 = Forward Armored Spearhead, 1 = Rear Support Platoon
  root: THREE.Group;
  hullGroup: THREE.Group;
  turretPivot: THREE.Group;
  gunPivot: THREE.Group;
  barrelGroup: THREE.Group;
  muzzleAnchor: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
  wheelInst: THREE.InstancedMesh;
  wheelPos: Float32Array;
  wheelScale: Float32Array;
  pennant: THREE.Mesh | null;
  pennantCloth: HoistedFlagCloth | null;
  wreckSmoke: THREE.Mesh;
  baseX: number;
  baseZ: number;
  curX: number;
  curZ: number;
  hullYaw: number;
  turretYaw: number; // local yaw relative to hull
  wheelAngle: number;
  barrelRecoil: number;
  flashTimer: number;
  reloadTimer: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  wreckTimer: number;
  respawnDelay: number;
  phase: number;
}

const _wheelDummy = new THREE.Object3D();
function updateTankWheelInstances(
  wheelInst: THREE.InstancedMesh,
  wheelPos: Float32Array,
  wheelScale: Float32Array,
  wheelAngle: number,
): void {
  for (let w = 0; w < 12; w++) {
    const o = w * 3;
    _wheelDummy.position.set(wheelPos[o], wheelPos[o + 1], wheelPos[o + 2]);
    _wheelDummy.rotation.set(wheelAngle, 0, 0);
    _wheelDummy.scale.set(wheelScale[o], wheelScale[o + 1], wheelScale[o + 2]);
    _wheelDummy.updateMatrix();
    wheelInst.setMatrixAt(w, _wheelDummy.matrix);
  }
  wheelInst.instanceMatrix.needsUpdate = true;
}

interface CoaxTracer {
  active: boolean;
  mesh: THREE.Mesh;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  age: number;
  dur: number;
}

/**
 * 3D Enemy Armored Tank Company (對面敵軍裝甲坦克連 · 6輛中型戰車)
 * 2 Armored Platoons (3 Forward Spearhead Tanks + 3 Rear Heavy Support Tanks)
 * featuring rotating 360° turrets, recoiling 75mm cannons, spinning road wheels,
 * tactical movement, pooled AP/HE shells & explosions, and full destructible/respawn loop.
 */
export function buildEnemyTankCompany(
  _mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
): EnemyTankCompanyHandle {
  const group = new THREE.Group();
  const customTextures: THREE.Texture[] = [];

  // Shared PBR Materials for Multi-Nation Axis Armored Vehicles (德軍裝甲灰／日軍土黃／義軍沙漠褐)
  const germanArmorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4b5156, // Panzergrau
      roughness: 0.56,
      metalness: 0.46,
    }),
  );
  const ijaArmorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5d5438, // IJA Khaki-Olive
      roughness: 0.62,
      metalness: 0.4,
    }),
  );
  const italianArmorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x988459, // Regio Esercito Desert Ochre
      roughness: 0.64,
      metalness: 0.36,
    }),
  );
  const armorDarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x262a27,
      roughness: 0.56,
      metalness: 0.54,
    }),
  );
  const trackRubberMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1b1c1d,
      roughness: 0.88,
      metalness: 0.18,
    }),
  );
  const gunSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2d3236,
      roughness: 0.4,
      metalness: 0.72,
    }),
  );
  const headlightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff3cc,
      emissive: new THREE.Color(0xffc966),
      emissiveIntensity: 0.85,
      roughness: 0.25,
    }),
  );
  const pennantGerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1f2226,
      roughness: 0.7,
      metalness: 0.1,
      side: THREE.DoubleSide,
    }),
  );
  const pennantIjaMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xa61c18,
      roughness: 0.72,
      metalness: 0.05,
      side: THREE.DoubleSide,
    }),
  );
  const pennantItaMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e7838,
      roughness: 0.72,
      metalness: 0.05,
      side: THREE.DoubleSide,
    }),
  );
  const muzzleFlashMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffd26a,
      transparent: true,
      opacity: 0.94,
    }),
  );
  const shellTracerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffb347,
      emissive: new THREE.Color(0xff4c12),
      emissiveIntensity: 1.85,
      roughness: 0.2,
    }),
  );
  const blastFireMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff8c2b,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
  );
  const blastRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffe49e,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const smokeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2b2928,
      roughness: 0.95,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    }),
  );

  // Shared Geometries (instanced across all 6 tanks for minimal draw/memory overhead)
  const lowerHullGeo = trackGeo(new THREE.BoxGeometry(1.78, 0.56, 3.62));
  const upperHullGeo = trackGeo(new THREE.BoxGeometry(2.18, 0.42, 3.32));
  const glacisGeo = trackGeo(new THREE.BoxGeometry(2.12, 0.36, 0.92));
  const rearDeckGeo = trackGeo(new THREE.BoxGeometry(1.88, 0.12, 1.05));
  const skirtGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.34, 3.55));
  const trackHousingGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.62, 3.74));
  const wheelGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 0.48, 10));
  wheelGeo.rotateZ(Math.PI / 2);
  const sprocketGeo = trackGeo(new THREE.CylinderGeometry(0.27, 0.27, 0.5, 10));
  sprocketGeo.rotateZ(Math.PI / 2);
  const exhaustGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 0.75, 7));
  exhaustGeo.rotateZ(Math.PI / 2);

  const turretBaseGeo = trackGeo(new THREE.CylinderGeometry(0.84, 0.98, 0.58, 6));
  turretBaseGeo.rotateY(Math.PI / 6);
  const turretBustleGeo = trackGeo(new THREE.BoxGeometry(1.18, 0.46, 0.85));
  const cupolaGeo = trackGeo(new THREE.CylinderGeometry(0.26, 0.3, 0.22, 10));
  const antennaGeo = trackGeo(new THREE.CylinderGeometry(0.012, 0.018, 1.95, 5));
  const insigniaGeo = trackGeo(new THREE.PlaneGeometry(0.76, 0.38));

  const mantletGeo = trackGeo(new THREE.BoxGeometry(0.74, 0.38, 0.36));
  const barrelBaseGeo = trackGeo(new THREE.CylinderGeometry(0.095, 0.115, 0.95, 8));
  barrelBaseGeo.rotateX(Math.PI / 2);
  const barrelTubeGeo = trackGeo(new THREE.CylinderGeometry(0.062, 0.082, 1.75, 8));
  barrelTubeGeo.rotateX(Math.PI / 2);
  const muzzleBrakeGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.16, 0.34));
  const coaxGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.026, 0.55, 6));
  coaxGeo.rotateX(Math.PI / 2);
  const muzzleFlashGeo = trackGeo(new THREE.ConeGeometry(0.32, 1.15, 7));
  muzzleFlashGeo.rotateX(Math.PI / 2);
  const wreckSmokeGeo = trackGeo(new THREE.DodecahedronGeometry(0.78, 0));

  // 9-Tank Axis Armored Company (軸心聯軍裝甲坦克連: 3 輛德軍四號戰車 + 3 輛日軍九七式戰車 + 3 輛義軍 M13/40 戰車)
  const tankConfigs: Array<{
    code: string;
    nation: AxisTankNation;
    platoon: 0 | 1;
    x: number;
    z: number;
    isCommand: boolean;
    phase: number;
  }> = [
    // Platoon 1: Forward Spearhead Line across no-man's-land (Z = 32.6 .. 34.0)
    { code: 'G01', nation: 'GER', platoon: 0, x: -1.6, z: 32.6, isCommand: true, phase: 0.2 },
    { code: 'G03', nation: 'GER', platoon: 0, x: 4.8, z: 33.2, isCommand: false, phase: 0.9 },
    { code: 'J01', nation: 'IJA', platoon: 0, x: 11.4, z: 33.0, isCommand: true, phase: 1.6 },
    { code: 'J03', nation: 'IJA', platoon: 0, x: 19.0, z: 34.0, isCommand: false, phase: 2.3 },
    { code: 'I01', nation: 'ITA', platoon: 0, x: -10.8, z: 33.0, isCommand: true, phase: 2.9 },
    { code: 'I03', nation: 'ITA', platoon: 0, x: -18.4, z: 34.0, isCommand: false, phase: 3.6 },
    // Platoon 2: Heavy Rear Support Line (West flank, South Town Boulevard center reserve, East flank)
    { code: 'I02', nation: 'ITA', platoon: 1, x: -17.6, z: 45.6, isCommand: false, phase: 1.1 },
    { code: 'G02', nation: 'GER', platoon: 1, x: -1.5, z: 46.8, isCommand: false, phase: 2.1 },
    { code: 'J02', nation: 'IJA', platoon: 1, x: 14.6, z: 45.6, isCommand: false, phase: 3.4 },
  ];

  const tanks: TankEntity[] = tankConfigs.map((cfg, idx) => {
    const armorHullMat =
      cfg.nation === 'GER'
        ? germanArmorMat
        : cfg.nation === 'ITA'
          ? italianArmorMat
          : ijaArmorMat;
    const nationPennantMat =
      cfg.nation === 'GER'
        ? pennantGerMat
        : cfg.nation === 'ITA'
          ? pennantItaMat
          : pennantIjaMat;
    const root = new THREE.Group();
    root.position.set(cfg.x, 0.02, cfg.z);
    root.rotation.y = Math.PI; // Facing North (-Z) toward our Siheyuan & Nanjing City!
    group.add(root);

    const hullGroup = new THREE.Group();
    root.add(hullGroup);

    // Lower armored tub + upper sloped superstructure
    const lowerHull = new THREE.Mesh(lowerHullGeo, armorDarkMat);
    lowerHull.position.set(0, 0.56, 0);
    lowerHull.castShadow = true;
    lowerHull.receiveShadow = true;
    hullGroup.add(lowerHull);

    const upperHull = new THREE.Mesh(upperHullGeo, armorHullMat);
    upperHull.position.set(0, 0.98, -0.06);
    upperHull.castShadow = true;
    upperHull.receiveShadow = true;
    hullGroup.add(upperHull);

    // Angled front glacis armor plate (facing local +Z)
    const glacis = new THREE.Mesh(glacisGeo, armorHullMat);
    glacis.position.set(0, 0.84, 1.55);
    glacis.rotation.x = 0.58;
    hullGroup.add(glacis);

    // Rear louvered engine deck & exhaust muffler
    const rearDeck = new THREE.Mesh(rearDeckGeo, armorDarkMat);
    rearDeck.position.set(0, 1.22, -1.02);
    hullGroup.add(rearDeck);

    const exhaust = new THREE.Mesh(exhaustGeo, gunSteelMat);
    exhaust.position.set(0, 0.92, -1.78);
    hullGroup.add(exhaust);

    // Front armored headlight on left mudguard
    const lamp = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.08, 0.09, 0.14, 8)), headlightMat);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(-0.78, 1.12, 1.58);
    hullGroup.add(lamp);

    // Left & Right Armored Track Assemblies + 12 Instanced Spinning Road/Sprocket Wheels (1 draw call per tank)
    const wheelInst = new THREE.InstancedMesh(wheelGeo, armorDarkMat, 12);
    wheelInst.castShadow = false;
    wheelInst.receiveShadow = false;
    const wheelPos = new Float32Array(36);
    const wheelScale = new Float32Array(36);
    let wIdx = 0;
    for (const side of [-1, 1]) {
      const trackBox = new THREE.Mesh(trackHousingGeo, trackRubberMat);
      trackBox.position.set(side * 1.05, 0.36, 0);
      trackBox.castShadow = true;
      hullGroup.add(trackBox);

      const skirt = new THREE.Mesh(skirtGeo, armorHullMat);
      skirt.position.set(side * 1.26, 0.72, 0);
      hullGroup.add(skirt);

      // Front drive sprocket & rear idler wheel (1.125 radius ratio vs road wheels)
      for (const wz of [1.62, -1.62]) {
        const o = wIdx * 3;
        wheelPos[o] = side * 1.06;
        wheelPos[o + 1] = 0.44;
        wheelPos[o + 2] = wz;
        wheelScale[o] = 1.077;
        wheelScale[o + 1] = 1.125;
        wheelScale[o + 2] = 1.125;
        wIdx += 1;
      }
      // 4 Mid road wheels
      for (let w = 0; w < 4; w++) {
        const o = wIdx * 3;
        wheelPos[o] = side * 1.06;
        wheelPos[o + 1] = 0.28;
        wheelPos[o + 2] = -1.02 + w * 0.68;
        wheelScale[o] = 1;
        wheelScale[o + 1] = 1;
        wheelScale[o + 2] = 1;
        wIdx += 1;
      }
    }
    updateTankWheelInstances(wheelInst, wheelPos, wheelScale, 0);
    hullGroup.add(wheelInst);

    // 360° Rotating Chamfered Turret Assembly
    const turretPivot = new THREE.Group();
    turretPivot.position.set(0, 1.2, 0.12);
    hullGroup.add(turretPivot);

    const turretBody = new THREE.Mesh(turretBaseGeo, armorHullMat);
    turretBody.position.set(0, 0.3, 0);
    turretBody.scale.set(1.06, 1, 1.14);
    turretBody.castShadow = true;
    turretPivot.add(turretBody);

    const bustle = new THREE.Mesh(turretBustleGeo, armorDarkMat);
    bustle.position.set(0, 0.32, -0.82);
    turretPivot.add(bustle);

    // Commander's Cupola Hatch
    const cupola = new THREE.Mesh(cupolaGeo, armorDarkMat);
    cupola.position.set(-0.28, 0.68, -0.22);
    turretPivot.add(cupola);

    // Whip Radio Antenna (+ Crimson Command Pennant for Company Commander Tank #101)
    const ant = new THREE.Mesh(antennaGeo, gunSteelMat);
    ant.position.set(0.46, 1.38, -0.68);
    turretPivot.add(ant);

    let pennant: THREE.Mesh | null = null;
    let pennantCloth: HoistedFlagCloth | null = null;
    if (cfg.isCommand) {
      pennantCloth = createHoistedFlagGeometry(0.86, 0.44, 10, 5);
      trackGeo(pennantCloth.geometry);
      pennant = new THREE.Mesh(
        pennantCloth.geometry,
        nationPennantMat,
      );
      pennant.position.set(0.46, 2.02, -0.68);
      pennant.rotation.y = Math.PI / 2;
      turretPivot.add(pennant);
    }

    // Painted National Insignia & Tactical Hull Code on Both Turret Sides
    const insTex = createTankInsigniaTexture(cfg.code, cfg.nation);
    customTextures.push(insTex);
    const insMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: insTex,
        roughness: 0.65,
        metalness: 0.25,
      }),
    );
    for (const side of [-1, 1]) {
      const plate = new THREE.Mesh(insigniaGeo, insMat);
      plate.position.set(side * 0.94, 0.32, -0.05);
      plate.rotation.y = side * (Math.PI / 2);
      turretPivot.add(plate);
    }

    // Elevating 75mm Main Tank Cannon with Recoil Group & Muzzle Brake
    const gunPivot = new THREE.Group();
    gunPivot.position.set(0, 0.32, 0.86);
    turretPivot.add(gunPivot);

    const mantlet = new THREE.Mesh(mantletGeo, armorDarkMat);
    gunPivot.add(mantlet);

    const coax = new THREE.Mesh(coaxGeo, gunSteelMat);
    coax.position.set(0.24, 0, 0.35);
    gunPivot.add(coax);

    const barrelGroup = new THREE.Group();
    gunPivot.add(barrelGroup);

    const bBase = new THREE.Mesh(barrelBaseGeo, gunSteelMat);
    bBase.position.set(0, 0, 0.48);
    barrelGroup.add(bBase);

    const bTube = new THREE.Mesh(barrelTubeGeo, gunSteelMat);
    bTube.position.set(0, 0, 1.62);
    bTube.castShadow = true;
    barrelGroup.add(bTube);

    const mBrake = new THREE.Mesh(muzzleBrakeGeo, armorDarkMat);
    mBrake.position.set(0, 0, 2.52);
    barrelGroup.add(mBrake);

    const muzzleAnchor = new THREE.Object3D();
    muzzleAnchor.position.set(0, 0, 2.68);
    barrelGroup.add(muzzleAnchor);

    const muzzleFlash = new THREE.Mesh(muzzleFlashGeo, muzzleFlashMat);
    muzzleFlash.position.set(0, 0, 3.18);
    muzzleFlash.visible = false;
    barrelGroup.add(muzzleFlash);

    // Rising dark smoke column shown when this tank is knocked out
    const wreckSmoke = new THREE.Mesh(wreckSmokeGeo, smokeMat);
    wreckSmoke.position.set(0, 2.1, 0);
    wreckSmoke.visible = false;
    root.add(wreckSmoke);

    // Merge static armor assemblies per articulated node (slashing ~22 draw calls/tank down to ~7)
    mergeStaticMeshesByMaterial(hullGroup, {
      skip: new Set<THREE.Object3D>([turretPivot, wheelInst]),
      trackGeo,
    });
    const turretSkip = new Set<THREE.Object3D>([gunPivot]);
    if (pennant) turretSkip.add(pennant);
    mergeStaticMeshesByMaterial(turretPivot, {
      skip: turretSkip,
      trackGeo,
    });
    mergeStaticMeshesByMaterial(gunPivot, {
      skip: new Set<THREE.Object3D>([barrelGroup]),
      trackGeo,
    });
    mergeStaticMeshesByMaterial(barrelGroup, {
      skip: new Set<THREE.Object3D>([muzzleAnchor, muzzleFlash]),
      trackGeo,
    });

    return {
      id: idx,
      platoon: cfg.platoon,
      root,
      hullGroup,
      turretPivot,
      gunPivot,
      barrelGroup,
      muzzleAnchor,
      muzzleFlash,
      wheelInst,
      wheelPos,
      wheelScale,
      pennant,
      pennantCloth,
      wreckSmoke,
      baseX: cfg.x,
      baseZ: cfg.z,
      curX: cfg.x,
      curZ: cfg.z,
      hullYaw: Math.PI,
      turretYaw: 0,
      wheelAngle: 0,
      barrelRecoil: 0,
      flashTimer: 0,
      reloadTimer: 1.4 + idx * 0.72,
      hp: 520,
      maxHp: 520,
      alive: true,
      wreckTimer: 0,
      respawnDelay: 12.0,
      phase: cfg.phase,
    };
  });

  // Pooled Tank AP/HE Shells & Ground Impact Blasts (zero per-frame GC)
  const shellGeo = trackGeo(new THREE.ConeGeometry(0.11, 0.56, 7));
  shellGeo.rotateX(Math.PI / 2);
  const shells: TankShell[] = Array.from({ length: 18 }, () => {
    const mesh = new THREE.Mesh(shellGeo, shellTracerMat);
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
      flightTime: 0.65,
    };
  });
  let nextShellIdx = 0;

  const fireballGeo = trackGeo(new THREE.SphereGeometry(0.95, 10, 8));
  const ringGeo = trackGeo(new THREE.RingGeometry(0.45, 0.92, 18));
  ringGeo.rotateX(-Math.PI / 2);
  const blastSmokeGeo = trackGeo(new THREE.DodecahedronGeometry(0.85, 0));

  const blasts: TankBlast[] = Array.from({ length: 14 }, () => {
    const fireball = new THREE.Mesh(fireballGeo, blastFireMat);
    const ring = new THREE.Mesh(ringGeo, blastRingMat);
    const smoke = new THREE.Mesh(blastSmokeGeo, smokeMat);
    fireball.visible = false;
    ring.visible = false;
    smoke.visible = false;
    group.add(fireball, ring, smoke);
    return {
      active: false,
      fireball,
      ring,
      smoke,
      x: 0,
      z: 0,
      age: 0,
      duration: 1.35,
    };
  });
  let nextBlastIdx = 0;

  const spawnBlast = (x: number, z: number, duration = 1.35) => {
    const bl = blasts[nextBlastIdx % blasts.length];
    nextBlastIdx += 1;
    bl.active = true;
    bl.x = x;
    bl.z = z;
    bl.age = 0;
    bl.duration = duration;
    bl.fireball.position.set(x, 0.55, z);
    bl.ring.position.set(x, 0.08, z);
    bl.smoke.position.set(x, 0.65, z);
    bl.fireball.visible = true;
    bl.ring.visible = true;
    bl.smoke.visible = true;
  };

  // Scratch vectors (zero GC)
  const _muzzleWorld = new THREE.Vector3();
  const _shellPos = new THREE.Vector3();
  const _shellNext = new THREE.Vector3();
  const _unitInfoBuffer: EnemyTankUnitInfo[] = tanks.map((t) => ({
    x: t.curX,
    y: 0.02,
    z: t.curZ,
    hp: t.hp,
    maxHp: t.maxHp,
    alive: t.alive,
  }));

  const damageTank = (idx: number, dmg: number): boolean => {
    const t = tanks[idx];
    if (!t || !t.alive) return false;
    t.hp = Math.max(0, t.hp - dmg);
    if (t.hp <= 0) {
      t.alive = false;
      t.wreckTimer = 0;
      t.muzzleFlash.visible = false;
      t.hullGroup.rotation.z = (idx % 2 === 0 ? 1 : -1) * 0.14;
      t.hullGroup.rotation.x = 0.08;
      t.wreckSmoke.visible = true;
      spawnBlast(t.curX, t.curZ, 1.85);
      return true;
    }
    return false;
  };

  const damageTanksInRadius = (
    impactX: number,
    impactZ: number,
    radius: number,
    baseDamage: number,
  ): number => {
    let killed = 0;
    const rSq = radius * radius;
    for (let i = 0; i < tanks.length; i++) {
      const t = tanks[i];
      if (!t.alive) continue;
      const dx = t.curX - impactX;
      const dz = t.curZ - impactZ;
      const dSq = dx * dx + dz * dz;
      if (dSq <= rSq) {
        const falloff = 1 - Math.sqrt(dSq) / (radius * 1.15);
        const dmg = Math.max(25, Math.round(baseDamage * Math.max(0.35, falloff)));
        if (damageTank(i, dmg)) {
          killed += 1;
        }
      }
    }
    return killed;
  };

  const findNearestAliveTank = (x: number, z: number) => {
    let bestIdx = -1;
    let bestDistSq = Infinity;
    for (let i = 0; i < tanks.length; i++) {
      const t = tanks[i];
      if (!t.alive) continue;
      const dx = t.curX - x;
      const dz = t.curZ - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) return null;
    const bt = tanks[bestIdx];
    return { idx: bestIdx, x: bt.curX, z: bt.curZ, dist: Math.sqrt(bestDistSq) };
  };

  // Pooled hull coaxial MG tracers for suppressing defenders & battering gates
  const coaxTracerGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.08, 0.95));
  const coaxMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff6b2b,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const coaxTracers: CoaxTracer[] = Array.from({ length: 27 }, () => {
    const mesh = new THREE.Mesh(coaxTracerGeo, coaxMat);
    mesh.visible = false;
    group.add(mesh);
    return {
      active: false,
      mesh,
      startPos: new THREE.Vector3(),
      endPos: new THREE.Vector3(),
      age: 0,
      dur: 0.2,
    };
  });
  let nextCoaxIdx = 0;

  // Ensure existing tanks have coax timers initialized dynamically via lookup
  const tankCoaxState = tanks.map((_, idx) => ({
    cooldown: 0.6 + idx * 0.22,
    burstLeft: 0,
  }));

  const _colOut: XZOut = { x: 0, z: 0 };
  const _wallHit: BulletRaycastHit = { hit: false, t: 1, x: 0, y: 0, z: 0 };

  const update = (
    elapsedSec: number,
    deltaSec: number,
    activeDefense: boolean,
    enemyOrder: TankEnemyOrder,
    enemyTanksAttack: boolean,
    enemyTargetPoint: { x: number; z: number } | null,
    isOnFire: boolean,
    findFriendlyTarget: (fromX: number, fromZ: number) => { x: number; z: number },
    onShellImpact: (impactX: number, impactZ: number, blastRadius: number) => void,
    onCannonFire?: () => void,
    worldColliders?: WorldColliderBox[],
    worldColliderCount = 0,
    onCoaxHit?: (impactX: number, impactZ: number, dmg: number) => void,
  ) => {
    const dt = Math.min(Math.max(deltaSec, 0.001), 0.05);
    const tanksAdvancing =
      !isOnFire &&
      (enemyTanksAttack ||
        enemyOrder === 'assault' ||
        enemyOrder === 'surge');
    const tanksDefendingCity = !isOnFire && !tanksAdvancing && enemyOrder === 'defense';
    const tanksFiring = !isOnFire && (tanksAdvancing || activeDefense || tanksDefendingCity);
    const respawnTime = enemyOrder === 'surge' ? 6.5 : 10.0;

    for (let i = 0; i < tanks.length; i++) {
      const t = tanks[i];
      if (t.pennant && t.pennantCloth) {
        updateHoistedFlagWave(t.pennant, t.pennantCloth, elapsedSec, t.phase, {
          dt,
          baseYaw: Math.PI / 2,
          windSpeed: 6.5,
          amplitude: 0.135,
          swayAmp: 0.09,
        });
      }

      if (!t.alive) {
        t.wreckTimer += dt;
        t.wreckSmoke.visible = true;
        const puff = (elapsedSec * 1.4 + t.phase) % 1;
        t.wreckSmoke.position.set(
          Math.sin(elapsedSec * 1.8 + t.phase) * 0.35,
          1.4 + puff * 3.1,
          Math.cos(elapsedSec * 1.5 + t.phase) * 0.28,
        );
        t.wreckSmoke.scale.setScalar(0.6 + puff * 1.35);

        if (t.wreckTimer >= respawnTime) {
          // Fresh replacement tank rolls up from southern armored reserve
          t.alive = true;
          t.hp = t.maxHp;
          t.curX = t.baseX;
          t.curZ = 56.5 + t.platoon * 4.0;
          t.hullYaw = Math.PI;
          t.turretYaw = 0;
          t.hullGroup.rotation.set(0, 0, 0);
          t.wreckSmoke.visible = false;
          t.reloadTimer = 2.0;
        }
        continue;
      }

      // Compute tactical destination goal for this tank
      let goalX = t.baseX;
      let goalZ = t.baseZ;

      if (tanksAdvancing) {
        if (enemyTargetPoint) {
          // Roll aggressively toward player-designated enemy target point while staying cleanly outside moat
          const spreadX = ((i % 3) - 1) * 5.0;
          const rankZ = t.platoon === 0 ? 5.6 : 11.4;
          goalX = THREE.MathUtils.clamp(enemyTargetPoint.x + spreadX, -22, 20);
          goalZ = THREE.MathUtils.clamp(enemyTargetPoint.z + rankZ, 23.0, 46.0);
        } else {
          // Spearhead platoon closes up to firing line across moat; rear platoon covers in close support
          goalX = t.baseX + Math.sin(elapsedSec * 0.28 + t.phase) * 1.1;
          goalZ = t.platoon === 0 ? 28.4 : 35.8;
        }
        sanitizeGoalOutsideMoat(goalX, goalZ, _colOut);
        goalX = _colOut.x;
        goalZ = _colOut.z;
      } else if (tanksDefendingCity) {
        // City Defense (敵軍城防): guard South Small City North Gate and East/West wall corners
        if (t.platoon === 1 && t.baseX > -3.0 && t.baseX < 0.0) {
          goalX = -1.5;
          goalZ = 38.4; // Central reserve Panzer IV holding right in front of South City North Gate
        } else {
          const isWest = t.baseX < -2.0;
          goalX = isWest ? -17.4 + (i % 3) * 2.4 : 10.6 + (i % 3) * 2.6;
          goalZ = t.platoon === 0 ? 37.6 : 42.4;
        }
        sanitizeGoalOutsideMoat(goalX, goalZ, _colOut);
        goalX = _colOut.x;
        goalZ = _colOut.z;
      }

      // Funnel reserve Tank #105 cleanly out the 6.2m South Small City North Gate (X = -1.5, Z = 40.4) before fanning out
      if (t.curZ > 40.6 && t.curZ < 57.2 && t.curX > -4.8 && t.curX < 1.8 && goalZ < 39.8) {
        goalX = -1.5;
        goalZ = 38.8;
      }

      const dxG = goalX - t.curX;
      const dzG = goalZ - t.curZ;
      const distG = Math.hypot(dxG, dzG);
      let speedNow = 0;

      if (distG > 0.35) {
        const moveSpd =
          enemyOrder === 'surge' ? 4.25 : tanksAdvancing ? 3.35 : 2.35;
        const desiredHullYaw = Math.atan2(dxG, dzG);
        t.hullYaw = lerpAngle(t.hullYaw, desiredHullYaw, 1 - Math.exp(-2.8 * dt));
        const step = Math.min(distG, moveSpd * dt);
        t.curX += (dxG / distG) * step;
        t.curZ += (dzG / distG) * step;
        speedNow = step / dt;
      } else {
        // Hold armored formation facing North (-Z) toward friendly defenses
        t.hullYaw = lerpAngle(t.hullYaw, Math.PI, 1 - Math.exp(-2.6 * dt));
      }

      if (worldColliders && worldColliderCount > 0) {
        resolveCircleVsWorld(t.curX, 0.02, t.curZ, 2.05, worldColliders, worldColliderCount, _colOut);
        t.curX = _colOut.x;
        t.curZ = _colOut.z;
      }

      t.root.position.set(t.curX, 0.02, t.curZ);
      t.root.rotation.y = t.hullYaw;

      // Spin road wheels & subtle diesel hull suspension pitch while driving
      if (speedNow > 0.05) {
        t.wheelAngle += speedNow * dt * 3.8;
        updateTankWheelInstances(t.wheelInst, t.wheelPos, t.wheelScale, t.wheelAngle);
        t.hullGroup.position.y = Math.abs(Math.sin(elapsedSec * 14 + t.phase)) * 0.028;
        t.hullGroup.rotation.x = Math.sin(elapsedSec * 7 + t.phase) * 0.018;
      } else {
        // Diesel engine idle rumble
        t.hullGroup.position.y = Math.sin(elapsedSec * 22 + t.phase) * 0.008;
        t.hullGroup.rotation.x = THREE.MathUtils.damp(t.hullGroup.rotation.x, 0, 6, dt);
      }

      // Target acquisition & 360° Turret tracking
      const target =
        enemyTargetPoint && tanksAdvancing
          ? {
              x: enemyTargetPoint.x + ((i % 3) - 1) * 1.8,
              z: enemyTargetPoint.z,
            }
          : findFriendlyTarget(t.curX, t.curZ);

      const desiredWorldYaw = tanksFiring
        ? Math.atan2(target.x - t.curX, target.z - t.curZ)
        : Math.PI + Math.sin(elapsedSec * 0.45 + t.phase) * 0.34;
      const desiredLocalTurretYaw = desiredWorldYaw - t.hullYaw;
      t.turretYaw = lerpAngle(t.turretYaw, desiredLocalTurretYaw, 1 - Math.exp(-3.4 * dt));
      t.turretPivot.rotation.y = t.turretYaw;

      // Gun recoil spring recovery & muzzle flash timer
      t.barrelRecoil = THREE.MathUtils.damp(t.barrelRecoil, 0, 7.5, dt);
      t.barrelGroup.position.z = -t.barrelRecoil;
      t.flashTimer = Math.max(0, t.flashTimer - dt);
      t.muzzleFlash.visible = t.flashTimer > 0;
      if (t.muzzleFlash.visible) {
        t.muzzleFlash.scale.setScalar(0.85 + Math.random() * 0.35);
      }

      // Main 75mm Tank Cannon + Coaxial Machine-Gun Firing Loop
      if (tanksFiring) {
        t.reloadTimer -= dt;
        const yawAlignErr = Math.abs(
          ((desiredLocalTurretYaw - t.turretYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI,
        );
        if (t.reloadTimer <= 0 && yawAlignErr < 0.24) {
          t.reloadTimer = (enemyOrder === 'surge' ? 1.95 : 2.75) + ((i * 0.41) % 0.95);
          t.barrelRecoil = 0.42;
          t.flashTimer = 0.14;
          t.gunPivot.rotation.x = -0.09;

          t.muzzleAnchor.getWorldPosition(_muzzleWorld);
          const sh = shells[nextShellIdx % shells.length];
          nextShellIdx += 1;
          const jitterX = (Math.sin(elapsedSec * 19.3 + i * 3.1) * 1.25);
          const jitterZ = (Math.cos(elapsedSec * 13.7 + i * 2.3) * 1.25);
          const rawEndX = target.x + jitterX;
          const rawEndZ = target.z + jitterZ;
          raycastWorldWalls(
            t.curX,
            1.32,
            t.curZ,
            rawEndX,
            0.95,
            rawEndZ,
            worldColliders,
            worldColliderCount,
            _wallHit,
          );
          const endX = _wallHit.x;
          const endZ = _wallHit.z;
          const shotDist = Math.hypot(endX - _muzzleWorld.x, endZ - _muzzleWorld.z);

          sh.active = true;
          sh.startX = _muzzleWorld.x;
          sh.startY = _muzzleWorld.y;
          sh.startZ = _muzzleWorld.z;
          sh.endX = endX;
          sh.endZ = endZ;
          sh.age = 0;
          sh.flightTime = THREE.MathUtils.clamp(shotDist / 40.0, 0.25, 1.05);
          sh.mesh.position.copy(_muzzleWorld);
          sh.mesh.visible = true;
          onCannonFire?.();
        }

        // Coaxial 7.92mm turret machine-gun bursts suppressing infantry & walls
        const cx = tankCoaxState[i];
        cx.cooldown -= dt;
        const distToTarget = Math.hypot(target.x - t.curX, target.z - t.curZ);
        if (cx.cooldown <= 0 && yawAlignErr < 0.28 && distToTarget < 46.0) {
          t.muzzleAnchor.getWorldPosition(_muzzleWorld);
          const tr = coaxTracers[nextCoaxIdx % coaxTracers.length];
          nextCoaxIdx += 1;
          const tx = target.x + Math.sin(elapsedSec * 29 + i) * 0.65;
          const tz = target.z + Math.cos(elapsedSec * 23 + i) * 0.65;
          const coaxBlocked = raycastWorldWalls(
            t.curX,
            _muzzleWorld.y - 0.08,
            t.curZ,
            tx,
            1.15,
            tz,
            worldColliders,
            worldColliderCount,
            _wallHit,
          );
          tr.active = true;
          tr.age = 0;
          tr.dur = 0.22;
          tr.startPos.set(_muzzleWorld.x, _muzzleWorld.y - 0.08, _muzzleWorld.z);
          tr.endPos.set(_wallHit.x, _wallHit.y, _wallHit.z);
          tr.mesh.position.copy(tr.startPos);
          tr.mesh.lookAt(tr.endPos);
          tr.mesh.visible = true;
          if (!coaxBlocked) {
            onCoaxHit?.(tx, tz, 14);
          }
          if (cx.burstLeft > 0) {
            cx.burstLeft -= 1;
            cx.cooldown = 0.11;
          } else {
            cx.burstLeft = 3;
            cx.cooldown = enemyOrder === 'surge' ? 1.05 : 1.45;
          }
        }
      }
      t.gunPivot.rotation.x = THREE.MathUtils.damp(t.gunPivot.rotation.x, -0.02, 5.5, dt);
    }

    // Solid tank-to-tank hull collision separation + final wall clamp
    const tankMinDist = 4.15;
    const tankMinDistSq = tankMinDist * tankMinDist;
    for (let i = 0; i < tanks.length; i++) {
      const a = tanks[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < tanks.length; j++) {
        const b = tanks[j];
        if (!b.alive) continue;
        const dx = b.curX - a.curX;
        const dz = b.curZ - a.curZ;
        const d2 = dx * dx + dz * dz;
        if (d2 < tankMinDistSq) {
          const d = d2 > 1e-6 ? Math.sqrt(d2) : 0.001;
          const push = (tankMinDist - d) * 0.5;
          const nx = d2 > 1e-6 ? dx / d : 1;
          const nz = d2 > 1e-6 ? dz / d : 0;
          a.curX -= nx * push;
          a.curZ -= nz * push;
          b.curX += nx * push;
          b.curZ += nz * push;
        }
      }
    }
    for (let i = 0; i < tanks.length; i++) {
      const t = tanks[i];
      if (!t.alive) continue;
      if (worldColliders && worldColliderCount > 0) {
        resolveCircleVsWorld(t.curX, 0.02, t.curZ, 2.05, worldColliders, worldColliderCount, _colOut);
        t.curX = _colOut.x;
        t.curZ = _colOut.z;
      }
      t.root.position.x = t.curX;
      t.root.position.z = t.curZ;
    }

    // Update Pooled Coaxial MG Tracers
    for (let c = 0; c < coaxTracers.length; c++) {
      const tr = coaxTracers[c];
      if (!tr.active) continue;
      tr.age += dt;
      const cu = tr.age / tr.dur;
      if (cu >= 1) {
        tr.active = false;
        tr.mesh.visible = false;
      } else {
        tr.mesh.position.lerpVectors(tr.startPos, tr.endPos, cu);
        tr.mesh.lookAt(tr.endPos);
      }
    }

    // Update Pooled High-Velocity Tank Shells
    for (let s = 0; s < shells.length; s++) {
      const sh = shells[s];
      if (!sh.active) continue;
      sh.age += dt;
      const u = sh.age / sh.flightTime;
      if (u >= 1) {
        sh.active = false;
        sh.mesh.visible = false;
        spawnBlast(sh.endX, sh.endZ, 1.42);
        onShellImpact(sh.endX, sh.endZ, 4.6);
        continue;
      }
      const arcH = 1.65;
      const curY = THREE.MathUtils.lerp(sh.startY, 0.35, u) + Math.sin(u * Math.PI) * arcH;
      const curX = THREE.MathUtils.lerp(sh.startX, sh.endX, u);
      const curZ = THREE.MathUtils.lerp(sh.startZ, sh.endZ, u);
      _shellPos.set(curX, curY, curZ);

      const uNext = Math.min(1, u + 0.05);
      const nextY = THREE.MathUtils.lerp(sh.startY, 0.35, uNext) + Math.sin(uNext * Math.PI) * arcH;
      _shellNext.set(
        THREE.MathUtils.lerp(sh.startX, sh.endX, uNext),
        nextY,
        THREE.MathUtils.lerp(sh.startZ, sh.endZ, uNext),
      );
      sh.mesh.position.copy(_shellPos);
      sh.mesh.lookAt(_shellNext);
    }

    // Update Pooled Tank Shell & Destruction Explosions
    for (let b = 0; b < blasts.length; b++) {
      const bl = blasts[b];
      if (!bl.active) continue;
      bl.age += dt;
      const u = bl.age / bl.duration;
      if (u >= 1) {
        bl.active = false;
        bl.fireball.visible = false;
        bl.ring.visible = false;
        bl.smoke.visible = false;
        continue;
      }
      const fireScale = u < 0.25 ? 0.5 + (u / 0.25) * 1.9 : Math.max(0.01, 2.4 * (1 - (u - 0.25) / 0.75));
      bl.fireball.scale.setScalar(fireScale);
      bl.fireball.position.y = 0.45 + u * 1.4;

      const ringScale = 0.6 + u * 4.4;
      bl.ring.scale.setScalar(ringScale);
      bl.ring.visible = u < 0.68;

      bl.smoke.scale.setScalar(0.65 + u * 2.1);
      bl.smoke.position.y = 0.6 + u * 3.2;
    }

    // Sync lightweight unit info buffer (zero GC)
    for (let i = 0; i < tanks.length; i++) {
      const t = tanks[i];
      const info = _unitInfoBuffer[i];
      info.x = t.curX;
      info.y = 0.02;
      info.z = t.curZ;
      info.hp = t.hp;
      info.maxHp = t.maxHp;
      info.alive = t.alive;
    }
  };

  return {
    group,
    getAliveCount: () => {
      let c = 0;
      for (let i = 0; i < tanks.length; i++) {
        if (tanks[i].alive) c += 1;
      }
      return c;
    },
    getTotalCount: () => tanks.length,
    getTankUnits: () => _unitInfoBuffer,
    findNearestAliveTank,
    damageTank,
    damageTanksInRadius,
    postOptimizeMerge: () => {
      for (let i = 0; i < tanks.length; i++) {
        const t = tanks[i];
        mergeStaticMeshesByMaterial(t.hullGroup, {
          skip: new Set<THREE.Object3D>([t.turretPivot, t.wheelInst]),
          bakeFlatColors: true,
          trackGeo,
        });
        const turretSkip = new Set<THREE.Object3D>([t.gunPivot]);
        if (t.pennant) turretSkip.add(t.pennant);
        mergeStaticMeshesByMaterial(t.turretPivot, {
          skip: turretSkip,
          bakeFlatColors: true,
          trackGeo,
        });
        mergeStaticMeshesByMaterial(t.gunPivot, {
          skip: new Set<THREE.Object3D>([t.barrelGroup]),
          bakeFlatColors: true,
          trackGeo,
        });
        mergeStaticMeshesByMaterial(t.barrelGroup, {
          skip: new Set<THREE.Object3D>([t.muzzleAnchor, t.muzzleFlash]),
          bakeFlatColors: true,
          trackGeo,
        });
      }
    },
    syncDynamicMatrices: () => {
      for (let i = 0; i < tanks.length; i++) {
        if (tanks[i].root.visible) {
          tanks[i].root.updateMatrixWorld(true);
        }
      }
      for (let c = 0; c < coaxTracers.length; c++) {
        if (coaxTracers[c].active) coaxTracers[c].mesh.updateMatrixWorld(false);
      }
      for (let s = 0; s < shells.length; s++) {
        if (shells[s].active) shells[s].mesh.updateMatrixWorld(false);
      }
      for (let b = 0; b < blasts.length; b++) {
        const bl = blasts[b];
        if (!bl.active) continue;
        if (bl.fireball.visible) bl.fireball.updateMatrixWorld(false);
        if (bl.ring.visible) bl.ring.updateMatrixWorld(false);
        bl.smoke.updateMatrixWorld(false);
      }
    },
    update,
    dispose: () => {
      customTextures.forEach((t) => t.dispose());
    },
  };
}
