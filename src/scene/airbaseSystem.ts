import * as THREE from 'three';
import { CraftsmanRig, createCraftsman } from './constructionCrew';
import { SiheyuanMaterials } from './materials';
import { mergeStaticMeshesByMaterial, optimizeCraftsmanRig } from './meshOptimizer';
import { NANJING_BASE_GATE_Z } from './nanjingCitySystem';

export interface AirbaseControlState {
  takeoff: boolean;
  bombing: boolean;
  bombardEnemyCity?: boolean;
}

export interface AirbaseAircraftTarget {
  idx: number;
  x: number;
  y: number;
  z: number;
}

export interface AirbaseHandle {
  group: THREE.Group;
  postOptimizeMerge: () => void;
  getAirbaseProgress: () => number;
  areBombersReady: () => boolean;
  getAirborneCount: () => number;
  getAirborneAircraft: () => AirbaseAircraftTarget[];
  damageAircraft: (idx: number, dmg: number) => boolean;
  syncDynamicMatrices: () => void;
  update: (
    elapsedSec: number,
    deltaSec: number,
    nanjingProgress: number,
    nanjingShiftZ: number,
    buildActive: boolean,
    boostActive: boolean,
    isOnFire: boolean,
    airbaseControl: AirbaseControlState,
    findBombTarget: () => { x: number; z: number } | null,
    onBombImpact: (impactX: number, impactZ: number, blastRadius: number) => void,
    enemyAirActive?: boolean,
    findEnemyAirTarget?: (
      fromX: number,
      fromY: number,
      fromZ: number,
    ) => { idx: number; x: number; y: number; z: number; dist: number } | null,
    onHitEnemyPlane?: (idx: number, dmg: number) => void,
    onAirGunFire?: () => void,
  ) => void;
  dispose: () => void;
}

function createAirbasePlaqueTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#152d4f';
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = '#f2d06b';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 496, 144);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 76px "Noto Serif TC", "Songti TC", "PMingLiU", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 82);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createAlliedRoundelTexture(
  faction: 'us' | 'uk' | 'ussr' | 'france',
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 128);
    if (faction === 'us') {
      // USAAF Blue Circle + White 5-Point Star
      ctx.fillStyle = '#1b3b6f';
      ctx.beginPath();
      ctx.arc(64, 64, 58, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f5f5f5';
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 50 : 20;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const x = 64 + Math.cos(a) * r;
        const y = 64 + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    } else if (faction === 'uk') {
      // RAF Type A1/C1 Concentric Roundel (Blue-White-Red)
      ctx.fillStyle = '#1b3668';
      ctx.beginPath();
      ctx.arc(64, 64, 58, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f4f4f0';
      ctx.beginPath();
      ctx.arc(64, 64, 38, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#b91c22';
      ctx.beginPath();
      ctx.arc(64, 64, 20, 0, Math.PI * 2);
      ctx.fill();
    } else if (faction === 'ussr') {
      // USSR VVS Crimson Five-Pointed Star
      ctx.fillStyle = '#c81d25';
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 56 : 22;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const x = 64 + Math.cos(a) * r;
        const y = 64 + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffd15c';
      ctx.lineWidth = 4;
      ctx.stroke();
    } else {
      // Free France Tricolore Roundel (Blue-White-Red)
      ctx.fillStyle = '#c92329';
      ctx.beginPath();
      ctx.arc(64, 64, 58, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f5f5f5';
      ctx.beginPath();
      ctx.arc(64, 64, 38, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1c4488';
      ctx.beginPath();
      ctx.arc(64, 64, 20, 0, Math.PI * 2);
      ctx.fill();
    }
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

type BomberFlightPhase =
  | 'parked'
  | 'taxi_to_runway'
  | 'takeoff_roll'
  | 'climb'
  | 'orbit'
  | 'approach'
  | 'landing_roll'
  | 'taxi_to_pad';

interface BomberUnit {
  root: THREE.Group;
  airframe: THREE.Group;
  propLeft: THREE.Group;
  propRight: THREE.Group;
  landingGear: THREE.Group;
  muzzleFlash: THREE.Mesh;
  damageSmoke: THREE.Mesh;
  padLocalX: number;
  padLocalZ: number;
  cruiseY: number;
  orbitPhaseOffset: number;
  takeoffDelay: number;
  phase: BomberFlightPhase;
  phaseTimer: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  speed: number;
  yaw: number;
  pitch: number;
  roll: number;
  orbitAngle: number;
  bombCooldown: number;
  stickRemaining: number;
  stickTimer: number;
  lastAirbaseZ: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  crashing: boolean;
  crashVy: number;
  respawnTimer: number;
  gunCooldown: number;
  burstLeft: number;
  muzzleFlashTimer: number;
}

interface AirTracerSlot {
  active: boolean;
  mesh: THREE.Mesh;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  age: number;
  dur: number;
}

interface AerialBombSlot {
  active: boolean;
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

interface BombBlastSlot {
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
 * Progressive 3D Nanjing Air Force Base (南京城後方空軍基地) +
 * Two KMT Nationalist Air Force Twin-Engine Heavy Bombers (雙引擎重型轟炸機)
 * with realistic runway takeoff, patrol orbit, player-controlled carpet bombing & runway landing.
 */
export function buildNanjingAirbaseSystem(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
): AirbaseHandle {
  const group = new THREE.Group();
  const customTextures: THREE.Texture[] = [];

  const AB_X = -1.5;
  const AB_OFFSET_BEHIND_NJ = -37.2; // Sits directly behind Expanded Nanjing City's North Wall (local -34.8)

  const airbaseRoot = new THREE.Group();
  airbaseRoot.position.set(AB_X, 0.02, NANJING_BASE_GATE_Z + AB_OFFSET_BEHIND_NJ);
  group.add(airbaseRoot);

  // Airbase materials
  const tarmacMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b3f44,
      roughness: 0.92,
      metalness: 0.04,
    }),
  );
  const concreteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x76797c,
      roughness: 0.88,
      metalness: 0.05,
    }),
  );
  const runwayMarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf0ede4,
      roughness: 0.65,
      metalness: 0.02,
    }),
  );
  const hangarSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x525b56,
      roughness: 0.62,
      metalness: 0.42,
    }),
  );
  const hangarDarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1b1e20,
      roughness: 0.9,
      metalness: 0.1,
    }),
  );
  const towerGlassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6ea6c9,
      roughness: 0.18,
      metalness: 0.55,
      emissive: new THREE.Color(0x1f4b6e),
      emissiveIntensity: 0.35,
    }),
  );
  const beaconAmberMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffc857,
      emissive: new THREE.Color(0xff9c24),
      emissiveIntensity: 1.4,
      roughness: 0.3,
    }),
  );
  const bomberOliveMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0x4b5842,
    }),
  );
  const usBomberMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0x5c6448,
    }),
  );
  const ukBomberMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0x5a5038,
    }),
  );
  const ussrBomberMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0x465d3c,
    }),
  );
  const frBomberMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0x49534e,
    }),
  );
  const makeRoundelMat = (faction: 'us' | 'uk' | 'ussr' | 'france') => {
    const tex = createAlliedRoundelTexture(faction);
    customTextures.push(tex);
    return trackMat(
      new THREE.MeshLambertMaterial({
        map: tex,
      }),
    );
  };
  const usRoundelMat = makeRoundelMat('us');
  const ukRoundelMat = makeRoundelMat('uk');
  const ussrRoundelMat = makeRoundelMat('ussr');
  const frRoundelMat = makeRoundelMat('france');
  const bomberBellyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9aa4a8,
      roughness: 0.42,
      metalness: 0.38,
    }),
  );
  const propDiscMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xd8dce0,
      transparent: true,
      opacity: 0.38,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const bombSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2c322b,
      roughness: 0.4,
      metalness: 0.55,
    }),
  );
  const bombFireMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff8a24,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    }),
  );
  const bombRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffe49a,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const bombSmokeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x262422,
      roughness: 0.96,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    }),
  );
  const workerCoatMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b5875,
      roughness: 0.82,
      metalness: 0.04,
    }),
  );

  const plaqueTex = createAirbasePlaqueTexture('南 京 空 軍 基 地');
  customTextures.push(plaqueTex);
  const airbasePlaqueMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: plaqueTex,
      roughness: 0.4,
      metalness: 0.25,
    }),
  );

  // Progressive build stages mounted under airbaseRoot
  const abStage1Runway = new THREE.Group(); // Runway, tarmac apron, markings & beacon lights (0% -> 35%)
  const abStage2Hangars = new THREE.Group(); // Twin Bomber Hangars, Control Tower, Radar & Fuel Depot (32% -> 75%)
  const abScaffolding = new THREE.Group(); // Active airfield construction scaffolding (auto-hides at 96%)
  airbaseRoot.add(abStage1Runway, abStage2Hangars, abScaffolding);

  // =========================================================================
  // STAGE 1: EXTRA-LONG 150M REINFORCED RUNWAY, COASTAL CAUSEWAY & APRONS
  // =========================================================================
  const RUNWAY_LOCAL_Z = -14.2;

  // Elevated coastal concrete seawall sub-base so the 150m strip rises above harbor water cleanly
  const runwayEmbankment = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(156.0, 0.2, 13.8)),
    concreteMat,
  );
  runwayEmbankment.position.set(0, 0.1, RUNWAY_LOCAL_Z);
  runwayEmbankment.receiveShadow = true;
  abStage1Runway.add(runwayEmbankment);

  // Base compacted airfield perimeter pad
  const padMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(66.0, 0.14, 30.0)), concreteMat);
  padMesh.position.set(0, 0.07, -12.4);
  padMesh.receiveShadow = true;
  abStage1Runway.add(padMesh);

  // Main East-West Asphalt Super-Runway (150m long x 8.2m wide at local Z = -14.2)
  const runwayMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(150.0, 0.08, 8.2)), tarmacMat);
  runwayMesh.position.set(0, 0.2, RUNWAY_LOCAL_Z);
  runwayMesh.receiveShadow = true;
  abStage1Runway.add(runwayMesh);

  // Crisp white runway shoulder edge stripes running the full 148m strip
  const edgeStripeGeo = trackGeo(new THREE.BoxGeometry(148.0, 0.015, 0.18));
  for (const ez of [-3.85, 3.85]) {
    const es = new THREE.Mesh(edgeStripeGeo, runwayMarkMat);
    es.position.set(0, 0.246, RUNWAY_LOCAL_Z + ez);
    abStage1Runway.add(es);
  }

  // White dashed runway centerline markings along the entire 150m strip
  const dashGeo = trackGeo(new THREE.BoxGeometry(2.6, 0.02, 0.26));
  for (let i = 0; i < 33; i++) {
    const dash = new THREE.Mesh(dashGeo, runwayMarkMat);
    dash.position.set(-62.4 + i * 3.9, 0.248, RUNWAY_LOCAL_Z);
    abStage1Runway.add(dash);
  }
  // Touchdown zone aiming bars at West (-54) and East (+54)
  const tdzGeo = trackGeo(new THREE.BoxGeometry(4.4, 0.02, 0.55));
  for (const tx of [-54.0, 54.0]) {
    for (const tz of [-1.75, 1.75]) {
      const tdz = new THREE.Mesh(tdzGeo, runwayMarkMat);
      tdz.position.set(tx, 0.248, RUNWAY_LOCAL_Z + tz);
      abStage1Runway.add(tdz);
    }
  }
  // Piano-key runway threshold stripes at West (-70.5) and East (+70.5) ends
  const stripeGeo = trackGeo(new THREE.BoxGeometry(2.8, 0.02, 0.44));
  for (const endX of [-70.5, 70.5]) {
    for (let s = -3; s <= 3; s++) {
      if (s === 0) continue;
      const st = new THREE.Mesh(stripeGeo, runwayMarkMat);
      st.position.set(endX, 0.248, RUNWAY_LOCAL_Z + s * 0.98);
      abStage1Runway.add(st);
    }
  }

  // South Bomber Apron & North Dispersal Apron flanking the runway (14 parking bays total!)
  const apronMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(62.0, 0.09, 8.6)), tarmacMat);
  apronMesh.position.set(0, 0.165, -5.6);
  apronMesh.receiveShadow = true;
  abStage1Runway.add(apronMesh);

  const northApronMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(60.0, 0.09, 7.6)), tarmacMat);
  northApronMesh.position.set(0, 0.165, -21.8);
  northApronMesh.receiveShadow = true;
  abStage1Runway.add(northApronMesh);

  // Parallel West/East Runway Turnoff Taxiways connecting outer thresholds back to main apron
  const outerApronLink = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(132.0, 0.09, 4.2)),
    tarmacMat,
  );
  outerApronLink.position.set(0, 0.165, -8.4);
  outerApronLink.receiveShadow = true;
  abStage1Runway.add(outerApronLink);

  const taxiGeo = trackGeo(new THREE.BoxGeometry(4.4, 0.09, 8.6));
  for (const tx of [-62.5, -26.0, 0, 26.0, 62.5]) {
    const tw = new THREE.Mesh(taxiGeo, tarmacMat);
    tw.position.set(tx, 0.165, -13.0);
    tw.receiveShadow = true;
    abStage1Runway.add(tw);
  }

  // Connecting road from Nanjing City North Gate (local Z = +2.2) into Airbase apron
  const northRoad = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.6, 0.12, 5.4)), concreteMat);
  northRoad.position.set(0, 0.08, 0.4);
  northRoad.receiveShadow = true;
  abStage1Runway.add(northRoad);

  // Runway Edge Amber Beacons spanning full 150m length + End Threshold Beacons
  const lampPostGeo = trackGeo(new THREE.CylinderGeometry(0.05, 0.06, 0.34, 6));
  const lampBulbGeo = trackGeo(new THREE.SphereGeometry(0.11, 7, 6));
  for (let i = 0; i < 29; i++) {
    const lx = -67.2 + i * 4.8;
    for (const lz of [RUNWAY_LOCAL_Z - 4.45, RUNWAY_LOCAL_Z + 4.45]) {
      const lp = new THREE.Mesh(lampPostGeo, hangarDarkMat);
      lp.position.set(lx, 0.34, lz);
      abStage1Runway.add(lp);
      const lb = new THREE.Mesh(lampBulbGeo, beaconAmberMat);
      lb.position.set(lx, 0.54, lz);
      abStage1Runway.add(lb);
    }
  }

  // =========================================================================
  // STAGE 2: TWIN ARCHED BOMBER HANGARS, CONTROL TOWER, RADAR & FUEL DEPOT
  // =========================================================================
  const buildHangar = (hx: number, hz: number) => {
    const hg = new THREE.Group();
    hg.position.set(hx, 0.08, hz);

    // Side walls
    const sideGeo = trackGeo(new THREE.BoxGeometry(0.55, 2.8, 7.6));
    for (const sx of [-4.2, 4.2]) {
      const sw = new THREE.Mesh(sideGeo, concreteMat);
      sw.position.set(sx, 1.4, 0);
      sw.castShadow = true;
      sw.receiveShadow = true;
      hg.add(sw);
    }
    // Rear wall
    const backWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.9, 4.4, 0.45)), concreteMat);
    backWall.position.set(0, 2.2, 3.6);
    hg.add(backWall);

    // Arched corrugated steel vault roof
    const archGeo = trackGeo(new THREE.CylinderGeometry(4.55, 4.55, 7.8, 10, 1, false, 0, Math.PI));
    archGeo.rotateZ(Math.PI / 2);
    archGeo.rotateY(Math.PI / 2);
    const archRoof = new THREE.Mesh(archGeo, hangarSteelMat);
    archRoof.position.set(0, 2.55, 0);
    archRoof.scale.set(1, 0.62, 1);
    archRoof.castShadow = true;
    hg.add(archRoof);

    // Dark recessed hangar bay interior
    const bayVoid = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.7, 3.4, 6.8)), hangarDarkMat);
    bayVoid.position.set(0, 1.72, 0.15);
    hg.add(bayVoid);

    // KMT Air Force Emblem above hangar entrance facing the runway (-Z)
    const hEmblem = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.62, 12)), mats.kmtEmblem);
    hEmblem.position.set(0, 4.45, -3.95);
    hEmblem.rotation.y = Math.PI;
    hg.add(hEmblem);

    abStage2Hangars.add(hg);
  };

  buildHangar(-14.8, -4.4);
  buildHangar(14.8, -4.4);

  // Central Air Force Control Tower (空軍指揮塔台) at X = 0, Z = -2.2
  const tower = new THREE.Group();
  tower.position.set(0, 0.08, -1.8);
  abStage2Hangars.add(tower);

  const tShaft = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.8, 5.4, 3.4)), concreteMat);
  tShaft.position.y = 2.7;
  tShaft.castShadow = true;
  tower.add(tShaft);

  const tDeck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.1, 0.28, 4.6)), hangarSteelMat);
  tDeck.position.y = 5.54;
  tower.add(tDeck);

  const tCab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.4, 1.65, 3.9)), towerGlassMat);
  tCab.position.y = 6.5;
  tower.add(tCab);

  const tRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.0, 0.26, 4.5)), hangarSteelMat);
  tRoof.position.y = 7.45;
  tower.add(tRoof);

  // "南京空軍基地" Plaque on both South (facing Nanjing City) & North (facing Runway) sides of Control Tower
  const plaqueGeo = trackGeo(new THREE.BoxGeometry(3.6, 1.05, 0.14));
  const plaqueSouth = new THREE.Mesh(plaqueGeo, airbasePlaqueMat);
  plaqueSouth.position.set(0, 4.15, 1.78);
  tower.add(plaqueSouth);
  const plaqueNorth = new THREE.Mesh(plaqueGeo, airbasePlaqueMat);
  plaqueNorth.position.set(0, 4.15, -1.78);
  plaqueNorth.rotation.y = Math.PI;
  tower.add(plaqueNorth);

  // Rotating Air-Defense Radar Dish atop Control Tower
  const radarPivot = new THREE.Group();
  radarPivot.position.set(0, 7.65, 0);
  tower.add(radarPivot);
  const radarMast = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.1, 0.14, 1.1, 6)), hangarSteelMat);
  radarMast.position.y = 0.55;
  radarPivot.add(radarMast);
  const radarBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.4, 0.42, 0.14)), runwayMarkMat);
  radarBar.position.y = 1.15;
  radarPivot.add(radarBar);

  // Fuel Drums & Aerial Bomb Racks flanking the Control Tower
  const drumGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.82, 7));
  for (const fx of [-4.2, -3.55, 3.55, 4.2]) {
    const drum = new THREE.Mesh(drumGeo, bomberOliveMat);
    drum.position.set(fx, 0.49, -2.5);
    abStage2Hangars.add(drum);
  }

  // Airfield Construction Scaffolding (auto-hides at 96%)
  const scafPoleGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.06, 6.2, 6));
  const scafBarGeo = trackGeo(new THREE.BoxGeometry(5.6, 0.08, 0.08));
  for (const sx of [-14.8, 0, 14.8]) {
    for (const dx of [-2.4, 2.4]) {
      const p = new THREE.Mesh(scafPoleGeo, mats.rawPineTimber);
      p.position.set(sx + dx, 3.1, -8.8);
      abScaffolding.add(p);
    }
    for (const sy of [1.8, 3.8, 5.4]) {
      const b = new THREE.Mesh(scafBarGeo, mats.rawPineTimber);
      b.position.set(sx, sy, -8.8);
      abScaffolding.add(b);
    }
  }

  // 4 Airbase Engineering Craftsmen (基地工程工匠) active while airbase builds (after Nanjing City finishes!)
  const malletGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.09, 0.09));
  const airbaseWorkers: Array<{ rig: CraftsmanRig; localX: number; localZ: number; phase: number }> = [
    { localX: -12.0, localZ: -9.5, phase: 0.4 },
    { localX: -3.5, localZ: -8.5, phase: 1.7 },
    { localX: 3.5, localZ: -8.5, phase: 3.0 },
    { localX: 12.0, localZ: -9.5, phase: 4.3 },
  ].map((cfg) => {
    const rig = createCraftsman(mats, trackGeo, workerCoatMat, 'headband', false);
    const tool = new THREE.Mesh(malletGeo, mats.darkTimber);
    tool.position.set(0, -0.35, 0.08);
    rig.rightForearm.add(tool);
    rig.root.position.set(cfg.localX, 0.08, cfg.localZ);
    rig.root.visible = false;
    airbaseRoot.add(rig.root);
    optimizeCraftsmanRig(rig, undefined, trackGeo);
    return { rig, ...cfg };
  });

  mergeStaticMeshesByMaterial(abStage1Runway, { freezeMatrices: true, trackGeo });
  mergeStaticMeshesByMaterial(radarPivot, { trackGeo });
  mergeStaticMeshesByMaterial(abStage2Hangars, {
    skip: new Set<THREE.Object3D>([radarPivot]),
    freezeMatrices: true,
    trackGeo,
  });
  mergeStaticMeshesByMaterial(abScaffolding, { freezeMatrices: true, trackGeo });

  // =========================================================================
  // STAGE 3: FOURTEEN ALLIED COALITION TWIN-ENGINE BOMBERS & STRIKE WING (>2.3x Axis Air Wing)
  // (中華民國 ROC x6 / 美國 USAAF x2 / 英國 RAF x2 / 蘇聯 VVS x2 / 自由法國 Free France x2)
  // =========================================================================
  const buildBomberUnit = (
    padLocalX: number,
    padLocalZ: number,
    cruiseY: number,
    orbitPhaseOffset: number,
    takeoffDelay: number,
    hullMat: THREE.Material,
    roundelMat: THREE.Material,
  ): BomberUnit => {
    const root = new THREE.Group();
    const airframe = new THREE.Group();
    airframe.scale.setScalar(0.84);
    root.add(airframe);

    // Fuselage (+Z is nose forward!)
    const fuseGeo = trackGeo(new THREE.CylinderGeometry(0.46, 0.34, 5.2, 8));
    fuseGeo.rotateX(Math.PI / 2);
    const fuselage = new THREE.Mesh(fuseGeo, hullMat);
    fuselage.position.set(0, 1.08, 0);
    fuselage.castShadow = true;
    airframe.add(fuselage);

    // Glazed Nose Bombardier Canopy
    const noseGeo = trackGeo(new THREE.SphereGeometry(0.46, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.55));
    noseGeo.rotateX(Math.PI / 2);
    const noseCone = new THREE.Mesh(noseGeo, towerGlassMat);
    noseCone.position.set(0, 1.08, 2.55);
    airframe.add(noseCone);

    // Raised Pilot Cockpit Canopy + Dorsal Gun Turret
    const cockpit = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, 0.34, 1.25)), towerGlassMat);
    cockpit.position.set(0, 1.54, 1.15);
    airframe.add(cockpit);

    const turret = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.28, 6, 5)), towerGlassMat);
    turret.position.set(0, 1.52, -0.65);
    airframe.add(turret);

    // Belly Bomb-Bay Fairing
    const belly = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, 0.24, 2.2)), bomberBellyMat);
    belly.position.set(0, 0.72, 0.2);
    airframe.add(belly);

    // Swept Main Wings (span = 7.8m)
    const wingGeo = trackGeo(new THREE.BoxGeometry(7.8, 0.14, 1.48));
    const wings = new THREE.Mesh(wingGeo, hullMat);
    wings.position.set(0, 1.12, 0.35);
    wings.castShadow = true;
    airframe.add(wings);

    // Prominent Allied Coalition Roundels on both upper & lower wings!
    const roundelGeo = trackGeo(new THREE.CircleGeometry(0.56, 10));
    for (const rx of [-2.75, 2.75]) {
      const topR = new THREE.Mesh(roundelGeo, roundelMat);
      topR.rotation.x = -Math.PI / 2;
      topR.position.set(rx, 1.21, 0.35);
      airframe.add(topR);

      const botR = new THREE.Mesh(roundelGeo, roundelMat);
      botR.rotation.x = Math.PI / 2;
      botR.position.set(rx, 1.03, 0.35);
      airframe.add(botR);
    }

    // Twin Wing-Mounted Engine Nacelles + Spinning 3-Blade Propellers
    const nacelleGeo = trackGeo(new THREE.CylinderGeometry(0.26, 0.22, 1.65, 6));
    nacelleGeo.rotateX(Math.PI / 2);
    const bladeGeo = trackGeo(new THREE.BoxGeometry(0.11, 1.38, 0.03));
    const discGeo = trackGeo(new THREE.CircleGeometry(0.72, 10));

    const makeEngine = (ex: number): THREE.Group => {
      const nac = new THREE.Mesh(nacelleGeo, hangarDarkMat);
      nac.position.set(ex, 1.04, 0.85);
      airframe.add(nac);

      const propGroup = new THREE.Group();
      propGroup.position.set(ex, 1.04, 1.72);
      const hub = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.13, 0.32, 6)), runwayMarkMat);
      hub.rotation.x = Math.PI / 2;
      propGroup.add(hub);
      for (let b = 0; b < 3; b++) {
        const blade = new THREE.Mesh(bladeGeo, hangarDarkMat);
        blade.rotation.z = (b * Math.PI) / 3;
        propGroup.add(blade);
      }
      const blurDisc = new THREE.Mesh(discGeo, propDiscMat);
      blurDisc.position.z = 0.02;
      propGroup.add(blurDisc);
      airframe.add(propGroup);
      return propGroup;
    };

    const propLeft = makeEngine(-1.45);
    const propRight = makeEngine(1.45);

    // Iconic Twin H-Tail Stabilizer & Dual Vertical Rudders (B-25 Mitchell style)
    const hTail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.75, 0.1, 0.72)), hullMat);
    hTail.position.set(0, 1.24, -2.55);
    airframe.add(hTail);

    const vFinGeo = trackGeo(new THREE.BoxGeometry(0.1, 1.15, 0.85));
    for (const fx of [-1.34, 1.34]) {
      const vFin = new THREE.Mesh(vFinGeo, hullMat);
      vFin.position.set(fx, 1.48, -2.55);
      airframe.add(vFin);
    }

    // Retractable Tricycle Landing Gear (folds up cleanly once airborne!)
    const landingGear = new THREE.Group();
    const strutGeo = trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.78, 5));
    const wheelGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.14, 6));
    wheelGeo.rotateZ(Math.PI / 2);
    for (const [gx, gz] of [
      [0, 1.85],
      [-1.45, 0.32],
      [1.45, 0.32],
    ]) {
      const strut = new THREE.Mesh(strutGeo, hangarSteelMat);
      strut.position.set(gx, 0.56, gz);
      landingGear.add(strut);
      const wheel = new THREE.Mesh(wheelGeo, hangarDarkMat);
      wheel.position.set(gx, 0.22, gz);
      landingGear.add(wheel);
    }
    airframe.add(landingGear);

    // Air-to-air nose/turret muzzle flash & damage smoke plume
    const gunFlashMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffe680,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const muzzleFlash = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.32, 7, 6)), gunFlashMat);
    muzzleFlash.position.set(0, 1.56, 1.95);
    muzzleFlash.visible = false;
    airframe.add(muzzleFlash);

    const damageSmoke = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(0.68, 0)), bombSmokeMat);
    damageSmoke.position.set(0, 1.48, -0.35);
    damageSmoke.visible = false;
    airframe.add(damageSmoke);

    const initAirbaseZ = NANJING_BASE_GATE_Z + AB_OFFSET_BEHIND_NJ;
    root.position.set(AB_X + padLocalX, 0.21, initAirbaseZ + padLocalZ);
    root.visible = false;

    mergeStaticMeshesByMaterial(propLeft, { trackGeo });
    mergeStaticMeshesByMaterial(propRight, { trackGeo });
    mergeStaticMeshesByMaterial(landingGear, { trackGeo });
    mergeStaticMeshesByMaterial(airframe, {
      skip: new Set<THREE.Object3D>([propLeft, propRight, landingGear, muzzleFlash, damageSmoke]),
      trackGeo,
    });

    group.add(root);

    return {
      root,
      airframe,
      propLeft,
      propRight,
      landingGear,
      muzzleFlash,
      damageSmoke,
      padLocalX,
      padLocalZ,
      cruiseY,
      orbitPhaseOffset,
      takeoffDelay,
      phase: 'parked',
      phaseTimer: 0,
      x: AB_X + padLocalX,
      y: 0.21,
      z: initAirbaseZ + padLocalZ,
      vx: 0,
      vz: 0,
      speed: 0,
      yaw: Math.PI, // Facing North (-Z) toward the runway while parked on apron
      pitch: 0,
      roll: 0,
      orbitAngle: orbitPhaseOffset,
      bombCooldown: 2.0,
      stickRemaining: 0,
      stickTimer: 0,
      lastAirbaseZ: initAirbaseZ,
      hp: 260,
      maxHp: 260,
      alive: true,
      crashing: false,
      crashVy: 0,
      respawnTimer: 0,
      gunCooldown: 0.6,
      burstLeft: 0,
      muzzleFlashTimer: 0,
    };
  };

  const bombers: BomberUnit[] = [
    // South Hangars & Main Apron Wing (7 aircraft)
    buildBomberUnit(-24.8, -5.8, 16.0, 0.0, 0.0, bomberOliveMat, mats.kmtEmblem),
    buildBomberUnit(-14.8, -5.6, 17.4, 0.45, 0.6, bomberOliveMat, mats.kmtEmblem),
    buildBomberUnit(-6.6, -5.8, 18.8, 0.9, 1.2, usBomberMat, usRoundelMat),
    buildBomberUnit(0.0, -8.2, 20.2, 1.35, 1.8, ukBomberMat, ukRoundelMat),
    buildBomberUnit(6.6, -5.8, 17.0, 1.8, 2.4, ussrBomberMat, ussrRoundelMat),
    buildBomberUnit(14.8, -5.6, 19.6, 2.25, 3.0, bomberOliveMat, mats.kmtEmblem),
    buildBomberUnit(24.8, -5.8, 21.2, 2.7, 3.6, frBomberMat, frRoundelMat),
    // North Dispersal Apron Wing (7 aircraft)
    buildBomberUnit(-24.0, -21.8, 16.6, 3.15, 0.4, bomberOliveMat, mats.kmtEmblem),
    buildBomberUnit(-16.0, -21.8, 18.2, 3.6, 1.0, usBomberMat, usRoundelMat),
    buildBomberUnit(-8.0, -21.8, 19.8, 4.05, 1.6, ukBomberMat, ukRoundelMat),
    buildBomberUnit(0.0, -21.8, 21.4, 4.5, 2.2, bomberOliveMat, mats.kmtEmblem),
    buildBomberUnit(8.0, -21.8, 17.6, 4.95, 2.8, ussrBomberMat, ussrRoundelMat),
    buildBomberUnit(16.0, -21.8, 20.4, 5.4, 3.4, frBomberMat, frRoundelMat),
    buildBomberUnit(24.0, -21.8, 22.0, 5.85, 4.0, bomberOliveMat, mats.kmtEmblem),
  ];

  // =========================================================================
  // POOLED AERIAL BOMBS & LARGE EXPLOSION BLASTS (ZERO-GC)
  // =========================================================================
  const bombBodyGeo = trackGeo(new THREE.CapsuleGeometry(0.14, 0.58, 5, 8));
  bombBodyGeo.rotateX(Math.PI / 2);
  const bombFinGeo = trackGeo(new THREE.BoxGeometry(0.36, 0.04, 0.28));

  const aerialBombs: AerialBombSlot[] = Array.from({ length: 42 }, () => {
    const bg = new THREE.Group();
    const body = new THREE.Mesh(bombBodyGeo, bombSteelMat);
    bg.add(body);
    const fin1 = new THREE.Mesh(bombFinGeo, runwayMarkMat);
    fin1.position.z = -0.36;
    bg.add(fin1);
    const fin2 = new THREE.Mesh(bombFinGeo, runwayMarkMat);
    fin2.position.z = -0.36;
    fin2.rotation.z = Math.PI / 2;
    bg.add(fin2);
    mergeStaticMeshesByMaterial(bg, { trackGeo });
    bg.visible = false;
    group.add(bg);
    return {
      active: false,
      mesh: bg,
      x: 0,
      y: -100,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
    };
  });

  const blastFireGeo = trackGeo(new THREE.SphereGeometry(1.0, 10, 8));
  const blastRingGeo = trackGeo(new THREE.RingGeometry(0.65, 1.0, 20));
  blastRingGeo.rotateX(-Math.PI / 2);
  const blastSmokeGeo = trackGeo(new THREE.SphereGeometry(1.0, 9, 7));

  const bombBlasts: BombBlastSlot[] = Array.from({ length: 28 }, () => {
    const fireball = new THREE.Mesh(blastFireGeo, bombFireMat);
    fireball.visible = false;
    group.add(fireball);
    const shockRing = new THREE.Mesh(blastRingGeo, bombRingMat);
    shockRing.visible = false;
    group.add(shockRing);
    const smokeCol = new THREE.Mesh(blastSmokeGeo, bombSmokeMat);
    smokeCol.visible = false;
    group.add(smokeCol);
    return {
      active: false,
      age: 99,
      x: 0,
      y: 0.08,
      z: 0,
      fireball,
      shockRing,
      smokeCol,
    };
  });

  // Pooled air-to-air golden-amber tracer bolts (zero-GC)
  const airTracerGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.11, 1.55));
  const airTracerMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffdf68,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const airTracers: AirTracerSlot[] = Array.from({ length: 96 }, () => {
    const mesh = new THREE.Mesh(airTracerGeo, airTracerMat);
    mesh.visible = false;
    group.add(mesh);
    return {
      active: false,
      mesh,
      startPos: new THREE.Vector3(),
      endPos: new THREE.Vector3(),
      age: 0,
      dur: 0.18,
    };
  });
  let nextAirTracerIdx = 0;

  let nextBombIdx = 0;
  let nextBlastIdx = 0;
  let airbaseProgress = 0;

  const spawnAerialBomb = (bx: number, by: number, bz: number, vx: number, vz: number) => {
    const slot = aerialBombs[nextBombIdx % aerialBombs.length];
    nextBombIdx += 1;
    slot.active = true;
    slot.x = bx;
    slot.y = by;
    slot.z = bz;
    slot.vx = vx * 0.42;
    slot.vy = -1.5;
    slot.vz = vz * 0.42;
    slot.mesh.visible = true;
    slot.mesh.position.set(bx, by, bz);
  };

  const spawnBombBlast = (x: number, z: number, y = 0.08) => {
    const b = bombBlasts[nextBlastIdx % bombBlasts.length];
    nextBlastIdx += 1;
    b.active = true;
    b.age = 0;
    b.x = x;
    b.y = y;
    b.z = z;
    b.fireball.visible = true;
    b.shockRing.visible = y < 1.2;
    b.smokeCol.visible = true;
  };

  const airborneScratch: AirbaseAircraftTarget[] = [];

  const damageAircraft = (idx: number, dmg: number): boolean => {
    const b = bombers[idx];
    if (!b || !b.alive || b.crashing) return false;
    if (b.phase === 'parked' || b.phase === 'taxi_to_pad') return false;
    b.hp = Math.max(0, b.hp - dmg);
    if (b.hp <= 0) {
      b.alive = false;
      b.crashing = true;
      b.crashVy = -2.2;
      b.respawnTimer = 12.5;
      b.stickRemaining = 0;
      b.muzzleFlash.visible = false;
      spawnBombBlast(b.x, b.z, b.y);
      return true;
    }
    return false;
  };

  const applyStageReveal = (obj: THREE.Group, progress: number, startP: number, endP: number) => {
    const t = THREE.MathUtils.clamp((progress - startP) / (endP - startP), 0, 1);
    obj.visible = t > 0.01;
    if (obj.visible) {
      const eased = t * t * (3 - 2 * t);
      obj.scale.set(1, Math.max(0.02, eased), 1);
    }
  };

  const update = (
    elapsedSec: number,
    deltaSec: number,
    nanjingProgress: number,
    nanjingShiftZ: number,
    buildActive: boolean,
    boostActive: boolean,
    isOnFire: boolean,
    airbaseControl: AirbaseControlState,
    findBombTarget: () => { x: number; z: number } | null,
    onBombImpact: (impactX: number, impactZ: number, blastRadius: number) => void,
    enemyAirActive = false,
    findEnemyAirTarget?: (
      fromX: number,
      fromY: number,
      fromZ: number,
    ) => { idx: number; x: number; y: number; z: number; dist: number } | null,
    onHitEnemyPlane?: (idx: number, dmg: number) => void,
    onAirGunFire?: () => void,
  ) => {
    const dt = Math.min(Math.max(deltaSec, 0.001), 0.05);
    const airbaseWorldZ = NANJING_BASE_GATE_Z + nanjingShiftZ + AB_OFFSET_BEHIND_NJ;
    if (Math.abs(airbaseRoot.position.z - airbaseWorldZ) > 1e-6) {
      airbaseRoot.position.z = airbaseWorldZ;
      airbaseRoot.updateMatrixWorld(true);
    }

    // 1. Progressive Airbase Construction AFTER Nanjing City reaches 100%!
    const nanjingDone = nanjingProgress >= 0.995;
    if (nanjingDone && buildActive && !isOnFire && airbaseProgress < 1) {
      const rate = boostActive ? 0.16 : 0.042; // ~24s natural build, or ~6s when boosted!
      airbaseProgress = Math.min(1, airbaseProgress + dt * rate);
    }

    applyStageReveal(abStage1Runway, airbaseProgress, 0.0, 0.35);
    applyStageReveal(abStage2Hangars, airbaseProgress, 0.3, 0.74);
    abScaffolding.visible = airbaseProgress > 0.02 && airbaseProgress < 0.96;

    // Rotate Control Tower radar dish continuously once built
    if (airbaseProgress >= 0.65) {
      radarPivot.rotation.y = elapsedSec * 1.45;
    }

    // Animate 4 Airbase Engineering Craftsmen while constructing
    const abWorking = nanjingDone && buildActive && !isOnFire && airbaseProgress < 0.995;
    for (let i = 0; i < airbaseWorkers.length; i++) {
      const w = airbaseWorkers[i];
      w.rig.root.visible = abWorking;
      if (!abWorking) continue;
      const sway = Math.sin(elapsedSec * 2.1 + w.phase) * 1.15;
      w.rig.root.position.set(w.localX + sway, 0.08, w.localZ);
      const hammer = Math.sin(elapsedSec * (boostActive ? 11.5 : 7.5) + w.phase);
      w.rig.rightArm.rotation.x = -1.3 + hammer * 0.58;
      w.rig.rightForearm.rotation.x = -0.35 + hammer * 0.22;
      w.rig.torso.rotation.x = 0.16 + Math.max(0, hammer) * 0.1;
    }

    // 2. Twin-Engine Bombers Visibility, Runway Takeoff, Combat Orbit, Bombing & Runway Landing
    const bombersBuilt = airbaseProgress >= 0.74;
    const bombersReady = airbaseProgress >= 0.88;
    const runwayWorldZ = airbaseWorldZ + RUNWAY_LOCAL_Z;

    for (let bIdx = 0; bIdx < bombers.length; bIdx++) {
      const b = bombers[bIdx];
      const deltaAirbaseZ = airbaseWorldZ - b.lastAirbaseZ;
      b.lastAirbaseZ = airbaseWorldZ;

      const padWorldX = AB_X + b.padLocalX;
      const padWorldZ = airbaseWorldZ + b.padLocalZ;

      if (!bombersBuilt) {
        b.root.visible = false;
        continue;
      }

      // Handle shot-down crash spiral & fresh replacement bomber on airbase apron
      if (!b.alive) {
        b.respawnTimer -= dt;
        if (b.crashing) {
          b.crashVy -= 10.8 * dt;
          b.x += b.vx * 0.72 * dt;
          b.z += b.vz * 0.72 * dt;
          b.y += b.crashVy * dt;
          b.roll += 4.6 * dt * (bIdx % 2 === 0 ? 1 : -1);
          b.pitch = THREE.MathUtils.damp(b.pitch, 0.58, 3.2, dt);
          b.damageSmoke.visible = true;
          b.damageSmoke.rotation.y += dt * 4.0;
          b.damageSmoke.scale.setScalar(1.1 + Math.sin(elapsedSec * 9 + bIdx) * 0.25);
          b.root.visible = true;
          b.root.position.set(b.x, Math.max(0.15, b.y), b.z);
          b.root.rotation.y = b.yaw;
          b.airframe.rotation.set(b.pitch, 0, b.roll);
          if (b.y <= 0.45) {
            b.crashing = false;
            b.root.visible = false;
            b.damageSmoke.visible = false;
            spawnBombBlast(b.x, b.z, 0.12);
          }
        } else {
          b.root.visible = false;
        }
        if (b.respawnTimer <= 0) {
          b.alive = true;
          b.crashing = false;
          b.hp = b.maxHp;
          b.phase = 'parked';
          b.phaseTimer = 0;
          b.x = padWorldX;
          b.y = 0.21;
          b.z = padWorldZ;
          b.vx = 0;
          b.vz = 0;
          b.speed = 0;
          b.yaw = Math.PI;
          b.pitch = 0;
          b.roll = 0;
          b.damageSmoke.visible = false;
        }
        continue;
      }

      b.root.visible = true;
      const revealScale = THREE.MathUtils.clamp((airbaseProgress - 0.74) / 0.16, 0.25, 1);
      b.root.scale.setScalar(revealScale);

      // Keep grounded bombers smoothly anchored to the airbase when Nanjing shifts forward/back
      if (
        b.phase === 'parked' ||
        b.phase === 'taxi_to_runway' ||
        b.phase === 'takeoff_roll' ||
        b.phase === 'landing_roll' ||
        b.phase === 'taxi_to_pad'
      ) {
        b.z += deltaAirbaseZ;
      }

      const wantTakeoff = bombersReady && !isOnFire && (airbaseControl.takeoff || enemyAirActive);
      b.phaseTimer += dt;
      b.bombCooldown = Math.max(0, b.bombCooldown - dt);
      b.gunCooldown = Math.max(0, b.gunCooldown - dt);
      b.muzzleFlashTimer = Math.max(0, b.muzzleFlashTimer - dt);
      b.muzzleFlash.visible = b.muzzleFlashTimer > 0;

      const damagedSmokeOn = b.hp < b.maxHp * 0.65;
      b.damageSmoke.visible = damagedSmokeOn;
      if (damagedSmokeOn) {
        b.damageSmoke.rotation.y += dt * 3.0;
        b.damageSmoke.scale.setScalar(0.75 + Math.sin(elapsedSec * 7.5 + bIdx) * 0.22);
      }

      const runwayWestX = AB_X - 66.0;
      const runwayEastX = AB_X + 64.0;
      const taxiLaneZ = airbaseWorldZ - 8.4;

      let propRpm = 0;

      if (b.phase === 'parked') {
        b.x = THREE.MathUtils.damp(b.x, padWorldX, 6.0, dt);
        b.z = THREE.MathUtils.damp(b.z, padWorldZ, 6.0, dt);
        b.y = 0.21;
        b.speed = 0;
        b.pitch = THREE.MathUtils.damp(b.pitch, 0, 5, dt);
        b.roll = THREE.MathUtils.damp(b.roll, 0, 5, dt);
        b.yaw = lerpAngle(b.yaw, Math.PI, 1 - Math.exp(-5 * dt));
        propRpm = bombersReady ? 4.5 : 0;

        if (wantTakeoff && b.phaseTimer >= b.takeoffDelay) {
          b.phase = 'taxi_to_runway';
          b.phaseTimer = 0;
        }
      } else if (b.phase === 'taxi_to_runway') {
        propRpm = 18.0;
        if (!wantTakeoff) {
          b.phase = 'taxi_to_pad';
          b.phaseTimer = 0;
        } else {
          // Taxi onto parallel outer apron lane then out to the far West 150m runway threshold!
          const needLaneAlign = Math.abs(b.x - runwayWestX) > 3.5 && Math.abs(b.z - runwayWorldZ) > 1.8;
          const gx = needLaneAlign && Math.abs(b.z - taxiLaneZ) > 1.6 ? b.x : runwayWestX;
          const gz = needLaneAlign ? taxiLaneZ : runwayWorldZ;
          const dx = gx - b.x;
          const dz = gz - b.z;
          const dist = Math.hypot(dx, dz);
          const taxiSpd = 11.5;
          if (dist > 0.55) {
            const step = Math.min(dist, taxiSpd * dt);
            b.x += (dx / dist) * step;
            b.z += (dz / dist) * step;
            b.yaw = lerpAngle(b.yaw, Math.atan2(dx, dz), 1 - Math.exp(-6.5 * dt));
          } else {
            // Aligned at West runway threshold facing East (+X -> yaw = +PI/2)
            b.x = runwayWestX;
            b.z = runwayWorldZ;
            b.yaw = lerpAngle(b.yaw, Math.PI / 2, 1 - Math.exp(-8 * dt));
            if (Math.abs(b.yaw - Math.PI / 2) < 0.14) {
              b.phase = 'takeoff_roll';
              b.phaseTimer = 0;
              b.speed = 4.2;
            }
          }
          b.y = 0.23;
          b.pitch = 0;
          b.roll = 0;
        }
      } else if (b.phase === 'takeoff_roll') {
        propRpm = 46.0;
        b.speed = Math.min(31.5, b.speed + 10.4 * dt);
        b.x += b.speed * dt;
        b.z = THREE.MathUtils.damp(b.z, runwayWorldZ, 6, dt);
        b.yaw = lerpAngle(b.yaw, Math.PI / 2, 1 - Math.exp(-9 * dt));
        b.roll = 0;

        // Long realistic takeoff roll down the 150m runway before rotating nose up near the East end!
        if (b.x > AB_X + 26.0) {
          b.pitch = THREE.MathUtils.damp(b.pitch, -0.22, 4.5, dt);
          b.y += 5.4 * dt;
          if (b.y > 2.4) {
            b.phase = 'climb';
            b.phaseTimer = 0;
          }
        } else {
          b.y = 0.24;
          b.pitch = 0;
        }
      } else if (b.phase === 'climb') {
        propRpm = 42.0;
        b.speed = THREE.MathUtils.damp(b.speed, 22.0, 2.5, dt);
        // Sweeping climbing turn toward the combat orbit over Nanjing & Enemy Camp
        const targetX = AB_X + 68.0;
        const targetZ = airbaseWorldZ + 22.0;
        const dx = targetX - b.x;
        const dz = targetZ - b.z;
        const desiredYaw = Math.atan2(dx, dz);
        const prevYaw = b.yaw;
        b.yaw = lerpAngle(b.yaw, desiredYaw, 1 - Math.exp(-1.8 * dt));
        const yawRate = (b.yaw - prevYaw) / dt;

        b.vx = Math.sin(b.yaw) * b.speed;
        b.vz = Math.cos(b.yaw) * b.speed;
        b.x += b.vx * dt;
        b.z += b.vz * dt;
        b.y = THREE.MathUtils.damp(b.y, b.cruiseY, 1.4, dt);
        b.pitch = THREE.MathUtils.damp(b.pitch, b.y < b.cruiseY - 1.2 ? -0.18 : 0, 3.5, dt);
        b.roll = THREE.MathUtils.damp(b.roll, THREE.MathUtils.clamp(-yawRate * 0.45, -0.42, 0.42), 4.5, dt);

        if (!wantTakeoff) {
          b.phase = 'approach';
          b.phaseTimer = 0;
        } else if (b.y >= b.cruiseY - 1.4 && b.phaseTimer > 2.0) {
          b.phase = 'orbit';
          b.phaseTimer = 0;
          b.orbitAngle = b.orbitPhaseOffset;
        }
      } else if (b.phase === 'orbit') {
        propRpm = 40.0;
        if (!wantTakeoff) {
          b.phase = 'approach';
          b.phaseTimer = 0;
          b.stickRemaining = 0;
        } else {
          // Wide battlefield racetrack oval sweeping from Airbase over Nanjing City right across South Small City (Z = +40..54)!
          const southSweepZ = airbaseControl.bombardEnemyCity ? 48.5 : 42.5;
          const orbitCenterZ = (airbaseWorldZ + southSweepZ) * 0.5;
          const orbitRadZ = Math.max(29.5, (southSweepZ - airbaseWorldZ) * 0.54);
          const orbitRadX = 22.0 + bIdx * 3.5;

          b.orbitAngle += 0.46 * dt;
          const goalX = AB_X + Math.sin(b.orbitAngle) * orbitRadX;
          const goalZ = orbitCenterZ + Math.cos(b.orbitAngle) * orbitRadZ;

          const dx = goalX - b.x;
          const dz = goalZ - b.z;
          const desiredYaw = Math.atan2(dx, dz);
          const prevYaw = b.yaw;
          b.yaw = lerpAngle(b.yaw, desiredYaw, 1 - Math.exp(-3.2 * dt));
          let dYaw = b.yaw - prevYaw;
          if (dYaw > Math.PI) dYaw -= Math.PI * 2;
          if (dYaw < -Math.PI) dYaw += Math.PI * 2;
          const yawRate = dYaw / dt;

          b.speed = THREE.MathUtils.damp(b.speed, 21.5, 2.5, dt);
          b.vx = Math.sin(b.yaw) * b.speed;
          b.vz = Math.cos(b.yaw) * b.speed;
          b.x += b.vx * dt;
          b.z += b.vz * dt;
          b.y = THREE.MathUtils.damp(b.y, b.cruiseY + Math.sin(elapsedSec * 1.1 + bIdx) * 0.65, 2.5, dt);
          b.pitch = THREE.MathUtils.damp(b.pitch, 0, 4.0, dt);
          b.roll = THREE.MathUtils.damp(b.roll, THREE.MathUtils.clamp(-yawRate * 0.45, -0.45, 0.45), 4.5, dt);

          // Optional Carpet Bombing ONLY when player explicitly enabled bombersBombing!
          if (airbaseControl.bombing && b.stickRemaining <= 0 && b.bombCooldown <= 0) {
            const target = findBombTarget();
            const targX = target ? target.x : -1.5;
            const targZ = target ? target.z : 38.5;
            const distToTarget = Math.hypot(b.x - targX, b.z - targZ);
            if (distToTarget < 19.5) {
              b.stickRemaining = 3;
              b.stickTimer = 0;
              b.bombCooldown = 5.4;
            }
          }

          if (b.stickRemaining > 0) {
            if (!airbaseControl.bombing) {
              b.stickRemaining = 0;
            } else {
              b.stickTimer -= dt;
              if (b.stickTimer <= 0) {
                b.stickRemaining -= 1;
                b.stickTimer = 0.24;
                spawnAerialBomb(b.x, b.y - 0.6, b.z, b.vx, b.vz);
              }
            }
          }
        }
      } else if (b.phase === 'approach') {
        propRpm = 30.0;
        if (wantTakeoff) {
          b.phase = 'orbit';
          b.phaseTimer = 0;
        } else {
          // Fly to far West 150m runway final approach entry (X = AB_X - 88), then glide down onto West touchdown zone
          const onFinal = b.x < AB_X - 58.0 && Math.abs(b.z - runwayWorldZ) < 6.5;
          const goalX = onFinal ? AB_X - 50.0 : AB_X - 88.0;
          const goalZ = runwayWorldZ;
          const goalY = onFinal ? 0.72 : 9.2;

          const dx = goalX - b.x;
          const dz = goalZ - b.z;
          const dist = Math.hypot(dx, dz);
          const desiredYaw = Math.atan2(dx, dz);
          const prevYaw = b.yaw;
          b.yaw = lerpAngle(b.yaw, desiredYaw, 1 - Math.exp(-3.4 * dt));
          let dYaw = b.yaw - prevYaw;
          if (dYaw > Math.PI) dYaw -= Math.PI * 2;
          if (dYaw < -Math.PI) dYaw += Math.PI * 2;
          const yawRate = dYaw / dt;

          b.speed = THREE.MathUtils.damp(b.speed, onFinal ? 18.0 : 22.0, 2.2, dt);
          b.vx = Math.sin(b.yaw) * b.speed;
          b.vz = Math.cos(b.yaw) * b.speed;
          b.x += b.vx * dt;
          b.z += b.vz * dt;
          b.y = THREE.MathUtils.damp(b.y, goalY, onFinal ? 2.4 : 1.6, dt);
          b.pitch = THREE.MathUtils.damp(b.pitch, onFinal ? 0.08 : 0.05, 4, dt);
          b.roll = THREE.MathUtils.damp(b.roll, THREE.MathUtils.clamp(-yawRate * 0.4, -0.35, 0.35), 4.5, dt);

          if (onFinal && dist < 8.5 && b.y < 1.9) {
            b.phase = 'landing_roll';
            b.phaseTimer = 0;
          }
        }
      } else if (b.phase === 'landing_roll') {
        propRpm = 16.0;
        b.y = THREE.MathUtils.damp(b.y, 0.24, 7.5, dt);
        b.z = THREE.MathUtils.damp(b.z, runwayWorldZ, 6.0, dt);
        b.yaw = lerpAngle(b.yaw, Math.PI / 2, 1 - Math.exp(-8 * dt));
        b.pitch = THREE.MathUtils.damp(b.pitch, 0, 6, dt);
        b.roll = THREE.MathUtils.damp(b.roll, 0, 6, dt);
        b.speed = Math.max(7.5, b.speed - 4.2 * dt);
        b.x += b.speed * dt;
        if (b.x >= runwayEastX - 3.0) {
          b.phase = 'taxi_to_pad';
          b.phaseTimer = 0;
        }
      } else if (b.phase === 'taxi_to_pad') {
        propRpm = 12.0;
        b.y = 0.21;
        b.pitch = 0;
        b.roll = 0;
        const dx = padWorldX - b.x;
        const dz = padWorldZ - b.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.45) {
          const step = Math.min(dist, 9.5 * dt);
          b.x += (dx / dist) * step;
          b.z += (dz / dist) * step;
          b.yaw = lerpAngle(b.yaw, Math.atan2(dx, dz), 1 - Math.exp(-6 * dt));
        } else {
          b.x = padWorldX;
          b.z = padWorldZ;
          b.phase = 'parked';
          b.phaseTimer = 0;
        }
      }

      // Air-to-air dogfighting turret & forward gun engagement while airborne!
      const isAirborneNow = b.phase === 'climb' || b.phase === 'orbit' || b.phase === 'approach';
      if (isAirborneNow && !isOnFire && findEnemyAirTarget) {
        const eAir = findEnemyAirTarget(b.x, b.y, b.z);
        if (eAir && eAir.dist <= 52.0) {
          // Gentle combat weave toward enemy aircraft when cruising in orbit
          if (b.phase === 'orbit') {
            const interceptYaw = Math.atan2(eAir.x - b.x, eAir.z - b.z);
            b.yaw = lerpAngle(b.yaw, interceptYaw, 1 - Math.exp(-1.15 * dt));
          }
          if (b.gunCooldown <= 0) {
            const tr = airTracers[nextAirTracerIdx % airTracers.length];
            nextAirTracerIdx += 1;
            tr.active = true;
            tr.age = 0;
            tr.dur = THREE.MathUtils.clamp(eAir.dist / 120.0, 0.12, 0.34);
            tr.startPos.set(
              b.x + Math.sin(b.yaw) * 1.4,
              b.y + 1.55,
              b.z + Math.cos(b.yaw) * 1.4,
            );
            const spread = 0.75 + eAir.dist * 0.03;
            tr.endPos.set(
              eAir.x + Math.sin(elapsedSec * 23 + bIdx) * spread,
              eAir.y + Math.cos(elapsedSec * 19 + bIdx) * (spread * 0.7),
              eAir.z + Math.cos(elapsedSec * 21 + bIdx) * spread,
            );
            tr.mesh.position.copy(tr.startPos);
            tr.mesh.lookAt(tr.endPos);
            tr.mesh.visible = true;
            b.muzzleFlashTimer = 0.065;
            b.muzzleFlash.visible = true;
            const rangeFactor = THREE.MathUtils.clamp(1.0 - (eAir.dist - 12) / 56, 0.28, 1.0);
            const hitRoll = Math.abs(Math.sin(elapsedSec * 37.3 + bIdx * 11.7 + nextAirTracerIdx * 3.1));
            if (hitRoll < 0.42 * rangeFactor) {
              onHitEnemyPlane?.(eAir.idx, 13);
            }
            if (b.burstLeft % 2 === 0) onAirGunFire?.();
            if (b.burstLeft > 0) {
              b.burstLeft -= 1;
              b.gunCooldown = 0.16;
            } else {
              b.burstLeft = 2;
              b.gunCooldown = 1.35 + bIdx * 0.25;
            }
          }
        }
      }

      // Retract landing gear smoothly when airborne above 2.4m
      const gearTargetY = b.y > 2.4 && b.phase !== 'approach' ? 0.55 : 0;
      b.landingGear.position.y = THREE.MathUtils.damp(b.landingGear.position.y, gearTargetY, 5.5, dt);
      b.landingGear.visible = b.landingGear.position.y < 0.48;

      // Spin propellers
      b.propLeft.rotation.z += propRpm * dt;
      b.propRight.rotation.z -= propRpm * dt;

      // Apply transform cleanly
      b.root.position.set(b.x, b.y, b.z);
      b.root.rotation.y = b.yaw;
      b.airframe.rotation.set(b.pitch, 0, b.roll);
    }

    // 2B. Advance Air-to-Air Golden Tracers
    for (let t = 0; t < airTracers.length; t++) {
      const tr = airTracers[t];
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

    // 3. Advance Falling Aerial Bombs & Ground Explosions
    for (let i = 0; i < aerialBombs.length; i++) {
      const bm = aerialBombs[i];
      if (!bm.active) continue;
      bm.vy -= 24.0 * dt;
      bm.x += bm.vx * dt;
      bm.y += bm.vy * dt;
      bm.z += bm.vz * dt;
      bm.mesh.position.set(bm.x, bm.y, bm.z);
      const horizSpd = Math.max(0.1, Math.hypot(bm.vx, bm.vz));
      bm.mesh.rotation.set(Math.atan2(-bm.vy, horizSpd), Math.atan2(bm.vx, bm.vz), 0);

      if (bm.y <= 0.12) {
        bm.active = false;
        bm.mesh.visible = false;
        spawnBombBlast(bm.x, bm.z, 0.08);
        onBombImpact(bm.x, bm.z, 7.2);
      }
    }

    for (let i = 0; i < bombBlasts.length; i++) {
      const bl = bombBlasts[i];
      if (!bl.active) continue;
      bl.age += dt;
      if (bl.age > 2.2) {
        bl.active = false;
        bl.fireball.visible = false;
        bl.shockRing.visible = false;
        bl.smokeCol.visible = false;
        continue;
      }

      const fireT = THREE.MathUtils.clamp(bl.age / 0.65, 0, 1);
      bl.fireball.visible = bl.age < 0.65;
      if (bl.fireball.visible) {
        const fs = 0.6 + Math.sin(fireT * Math.PI) * 3.1;
        bl.fireball.position.set(bl.x, bl.y + 0.45 + fireT * 2.2, bl.z);
        bl.fireball.scale.setScalar(fs);
      }

      const ringT = THREE.MathUtils.clamp(bl.age / 0.55, 0, 1);
      bl.shockRing.visible = bl.y < 1.2 && bl.age < 0.55;
      if (bl.shockRing.visible) {
        bl.shockRing.position.set(bl.x, 0.08, bl.z);
        bl.shockRing.scale.setScalar(0.8 + ringT * 6.8);
      }

      const smokeT = THREE.MathUtils.clamp(bl.age / 2.2, 0, 1);
      bl.smokeCol.position.set(bl.x, bl.y + 0.75 + smokeT * 6.0, bl.z);
      const ss = 1.0 + smokeT * 2.8;
      bl.smokeCol.scale.set(ss, ss * 1.25, ss);
    }
  };

  return {
    group,
    postOptimizeMerge: () => {
      mergeStaticMeshesByMaterial(abStage1Runway, {
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(radarPivot, { bakeFlatColors: true, trackGeo });
      mergeStaticMeshesByMaterial(abStage2Hangars, {
        skip: new Set<THREE.Object3D>([radarPivot]),
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(abScaffolding, {
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      for (let i = 0; i < bombers.length; i++) {
        const b = bombers[i];
        mergeStaticMeshesByMaterial(b.propLeft, { bakeFlatColors: true, trackGeo });
        mergeStaticMeshesByMaterial(b.propRight, { bakeFlatColors: true, trackGeo });
        mergeStaticMeshesByMaterial(b.landingGear, { bakeFlatColors: true, trackGeo });
        mergeStaticMeshesByMaterial(b.airframe, {
          skip: new Set<THREE.Object3D>([
            b.propLeft,
            b.propRight,
            b.landingGear,
            b.muzzleFlash,
            b.damageSmoke,
          ]),
          bakeFlatColors: true,
          trackGeo,
        });
      }
    },
    getAirbaseProgress: () => airbaseProgress,
    areBombersReady: () => airbaseProgress >= 0.88,
    getAirborneCount: () =>
      bombers.filter(
        (b) =>
          b.alive &&
          (b.phase === 'takeoff_roll' ||
            b.phase === 'climb' ||
            b.phase === 'orbit' ||
            b.phase === 'approach'),
      ).length,
    getAirborneAircraft: () => {
      airborneScratch.length = 0;
      for (let i = 0; i < bombers.length; i++) {
        const b = bombers[i];
        if (b.alive && (b.phase === 'climb' || b.phase === 'orbit' || b.phase === 'approach')) {
          airborneScratch.push({ idx: i, x: b.x, y: b.y + 1.1, z: b.z });
        }
      }
      return airborneScratch;
    },
    damageAircraft,
    syncDynamicMatrices: () => {
      if (abStage1Runway.visible) abStage1Runway.updateMatrixWorld(false);
      if (abStage2Hangars.visible) {
        abStage2Hangars.updateMatrixWorld(false);
        if (airbaseProgress >= 0.65) {
          radarPivot.updateMatrixWorld(true);
        }
      }
      for (let i = 0; i < bombers.length; i++) {
        const b = bombers[i];
        if (b.root.visible) {
          b.root.updateMatrixWorld(true);
        }
      }
      for (let t = 0; t < airTracers.length; t++) {
        if (airTracers[t].active) airTracers[t].mesh.updateMatrixWorld(false);
      }
      for (let i = 0; i < aerialBombs.length; i++) {
        if (aerialBombs[i].active) aerialBombs[i].mesh.updateMatrixWorld(false);
      }
      for (let i = 0; i < bombBlasts.length; i++) {
        const bl = bombBlasts[i];
        if (!bl.active) continue;
        if (bl.fireball.visible) bl.fireball.updateMatrixWorld(false);
        if (bl.shockRing.visible) bl.shockRing.updateMatrixWorld(false);
        if (bl.smokeCol.visible) bl.smokeCol.updateMatrixWorld(false);
      }
    },
    update,
    dispose: () => {
      customTextures.forEach((t) => t.dispose());
    },
  };
}
