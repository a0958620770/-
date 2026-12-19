import * as THREE from 'three';
import { buildSiteWorkLantern, createCraftsman, CraftsmanRig } from './constructionCrew';
import { getGlobalWindState } from './flagAnimation';
import { SiheyuanMaterials } from './materials';
import { mergeStaticMeshesByMaterial, optimizeCraftsmanRig } from './meshOptimizer';

export interface FarmlandHarvestEvent {
  harvestCount: number;
  yieldJin: number;
  totalGrainHarvested: number;
}

export interface FarmlandStatusSnapshot {
  cropGrowthPct: number;
  isHarvesting: boolean;
  harvestCount: number;
  totalGrainHarvested: number;
}

export interface FarmlandSystemHandle {
  group: THREE.Group;
  update: (
    elapsedSec: number,
    deltaSec: number,
    timeCurrent: number,
    isRaining?: boolean,
    isOnFire?: boolean,
    combatActive?: boolean,
    onTrenchBlast?: () => void,
    harvestBoostNonce?: number,
  ) => void;
  getStatus: () => FarmlandStatusSnapshot;
  postOptimizeMerge: () => void;
  syncDynamicMatrices: () => void;
  dispose: () => void;
}

interface OxRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headPivot: THREE.Group;
  tailPivot: THREE.Group;
  frontLeftLeg: THREE.Group;
  frontRightLeg: THREE.Group;
  backLeftLeg: THREE.Group;
  backRightLeg: THREE.Group;
  noseAnchor: THREE.Object3D;
  plowAnchor: THREE.Object3D;
}

interface Waypoint {
  x: number;
  y: number;
  z: number;
}

// Pre-allocated scratch helpers (zero GC in render loop)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();

/**
 * Builds a composite 3D Chinese Yellow Ox (耕牛 / 黃牛) grounded at Y=0 facing +Z.
 */
function buildOx(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): OxRig {
  const root = new THREE.Group();

  // Soft radial contact shadow
  const csGeo = trackGeo(new THREE.PlaneGeometry(1.45, 2.2));
  csGeo.rotateX(-Math.PI / 2);
  const cs = new THREE.Mesh(csGeo, mats.contactShadow);
  cs.position.y = 0.02;
  root.add(cs);

  // Main body group suspended above legs
  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = 0.92;
  root.add(bodyGroup);

  // Barrel torso
  const torsoGeo = trackGeo(new THREE.CapsuleGeometry(0.36, 0.84, 6, 12));
  torsoGeo.rotateX(Math.PI / 2);
  torsoGeo.scale(0.92, 1.05, 1.0);
  const torso = new THREE.Mesh(torsoGeo, mats.oxHide);
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyGroup.add(torso);

  // Characteristic shoulder hump (肩峰)
  const humpGeo = trackGeo(new THREE.SphereGeometry(0.24, 10, 8));
  humpGeo.scale(0.75, 0.95, 1.05);
  const hump = new THREE.Mesh(humpGeo, mats.oxHide);
  hump.position.set(0, 0.28, 0.36);
  hump.castShadow = true;
  bodyGroup.add(hump);

  // Wooden neck yoke (牛軛)
  const yokeGeo = trackGeo(new THREE.TorusGeometry(0.24, 0.045, 6, 12, Math.PI * 1.15));
  const yoke = new THREE.Mesh(yokeGeo, mats.rawPineTimber);
  yoke.position.set(0, 0.14, 0.48);
  yoke.rotation.x = 0.25;
  yoke.rotation.z = -0.075 * Math.PI;
  bodyGroup.add(yoke);

  // Neck & Head pivot
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.12, 0.56);
  bodyGroup.add(headPivot);

  const neckGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.26, 0.42, 10));
  neckGeo.rotateX(Math.PI * 0.36);
  const neck = new THREE.Mesh(neckGeo, mats.oxHide);
  neck.position.set(0, 0.04, 0.16);
  neck.castShadow = true;
  headPivot.add(neck);

  const skullGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.26, 0.36));
  const skull = new THREE.Mesh(skullGeo, mats.oxHide);
  skull.position.set(0, 0.08, 0.38);
  skull.rotation.x = 0.25;
  skull.castShadow = true;
  headPivot.add(skull);

  // Pale muzzle + nostrils
  const muzzleGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.17, 0.18));
  const muzzle = new THREE.Mesh(muzzleGeo, mats.oxMuzzle);
  muzzle.position.set(0, -0.01, 0.56);
  muzzle.rotation.x = 0.25;
  headPivot.add(muzzle);

  // Brass nose ring (銅鼻環) + rope anchor
  const ringGeo = trackGeo(new THREE.TorusGeometry(0.036, 0.008, 6, 12));
  const noseRing = new THREE.Mesh(ringGeo, mats.bronzeHardware);
  noseRing.position.set(0, -0.08, 0.63);
  noseRing.rotation.x = Math.PI * 0.3;
  headPivot.add(noseRing);

  const noseAnchor = new THREE.Object3D();
  noseAnchor.position.set(0, -0.1, 0.64);
  headPivot.add(noseAnchor);

  // Dark eyes
  const eyeGeo = trackGeo(new THREE.SphereGeometry(0.025, 6, 6));
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeo, mats.oxHoof);
    eye.position.set(sx * 0.135, 0.13, 0.44);
    headPivot.add(eye);
  }

  // Curved Horns & Drooping Ears
  const hornGeo = trackGeo(new THREE.ConeGeometry(0.035, 0.26, 8));
  const earGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.04, 0.08));
  for (const sx of [-1, 1]) {
    const horn = new THREE.Mesh(hornGeo, mats.oxHorn);
    horn.position.set(sx * 0.16, 0.26, 0.34);
    horn.rotation.z = sx * -0.75;
    horn.rotation.x = 0.35;
    headPivot.add(horn);

    const ear = new THREE.Mesh(earGeo, mats.oxHide);
    ear.position.set(sx * 0.19, 0.14, 0.34);
    ear.rotation.z = sx * -0.4;
    headPivot.add(ear);
  }

  // Articulated 4 Legs (pivoted at shoulder/hip Y = 0.72 so hooves rest at Y = 0)
  const upperLegGeo = trackGeo(new THREE.CylinderGeometry(0.085, 0.068, 0.42, 8));
  const lowerLegGeo = trackGeo(new THREE.CylinderGeometry(0.062, 0.052, 0.32, 8));
  const hoofGeo = trackGeo(new THREE.CylinderGeometry(0.058, 0.066, 0.08, 8));

  const makeOxLeg = (x: number, z: number): THREE.Group => {
    const legPivot = new THREE.Group();
    legPivot.position.set(x, 0.74, z);

    const upper = new THREE.Mesh(upperLegGeo, mats.oxHide);
    upper.position.y = -0.21;
    upper.castShadow = true;
    legPivot.add(upper);

    const lower = new THREE.Mesh(lowerLegGeo, mats.oxHide);
    lower.position.y = -0.53;
    lower.castShadow = true;
    legPivot.add(lower);

    const hoof = new THREE.Mesh(hoofGeo, mats.oxHoof);
    hoof.position.y = -0.7;
    legPivot.add(hoof);

    root.add(legPivot);
    return legPivot;
  };

  const frontLeftLeg = makeOxLeg(-0.21, 0.44);
  const frontRightLeg = makeOxLeg(0.21, 0.44);
  const backLeftLeg = makeOxLeg(-0.21, -0.44);
  const backRightLeg = makeOxLeg(0.21, -0.44);

  // Tail pivot at rump (-Z)
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.14, -0.68);
  bodyGroup.add(tailPivot);

  const tailStemGeo = trackGeo(new THREE.CylinderGeometry(0.02, 0.015, 0.56, 6));
  const tailStem = new THREE.Mesh(tailStemGeo, mats.oxHide);
  tailStem.position.y = -0.28;
  tailStem.rotation.x = -0.15;
  tailPivot.add(tailStem);

  const tuftGeo = trackGeo(new THREE.ConeGeometry(0.042, 0.14, 6));
  const tuft = new THREE.Mesh(tuftGeo, mats.oxHoof);
  tuft.position.set(0, -0.58, -0.05);
  tuft.rotation.x = Math.PI - 0.15;
  tailPivot.add(tuft);

  const plowAnchor = new THREE.Object3D();
  plowAnchor.position.set(0, 0.75, -0.5);
  root.add(plowAnchor);

  return {
    root,
    bodyGroup,
    headPivot,
    tailPivot,
    frontLeftLeg,
    frontRightLeg,
    backLeftLeg,
    backRightLeg,
    noseAnchor,
    plowAnchor,
  };
}

/**
 * Builds a traditional Chinese Wooden Plow (曲轅犁) grounded at Y=0 facing +Z.
 */
function buildWoodenPlow(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const group = new THREE.Group();

  // Plow sole / runner (犁底)
  const soleGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.08, 0.85));
  const sole = new THREE.Mesh(soleGeo, mats.darkTimber);
  sole.position.set(0, 0.06, 0);
  sole.castShadow = true;
  group.add(sole);

  // Forged steel plowshare blade (鐵犁鏵)
  const shareGeo = trackGeo(new THREE.ConeGeometry(0.14, 0.34, 4));
  shareGeo.scale(1.1, 1.0, 0.45);
  shareGeo.rotateX(Math.PI / 2);
  const share = new THREE.Mesh(shareGeo, mats.steelBlade);
  share.position.set(0, 0.08, 0.46);
  group.add(share);

  // Curved plow beam (犁轅) extending forward toward ox yoke
  const beamCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.42, -0.28),
    new THREE.Vector3(0, 0.64, 0.25),
    new THREE.Vector3(0, 0.78, 0.85),
  ]);
  const beamGeo = trackGeo(new THREE.TubeGeometry(beamCurve, 10, 0.042, 6, false));
  const beam = new THREE.Mesh(beamGeo, mats.rawPineTimber);
  beam.castShadow = true;
  group.add(beam);

  // Upright strut (犁箭)
  const strutGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.56, 0.08));
  const strut = new THREE.Mesh(strutGeo, mats.rawPineTimber);
  strut.position.set(0, 0.34, 0.14);
  group.add(strut);

  // Angled handle post (犁梢) & crossbar grip
  const handlePostGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.044, 0.98, 7));
  const handlePost = new THREE.Mesh(handlePostGeo, mats.rawPineTimber);
  handlePost.position.set(0, 0.52, -0.34);
  handlePost.rotation.x = -0.35;
  handlePost.castShadow = true;
  group.add(handlePost);

  const gripGeo = trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.42, 6));
  gripGeo.rotateZ(Math.PI / 2);
  const grip = new THREE.Mesh(gripGeo, mats.darkTimber);
  grip.position.set(0, 0.96, -0.51);
  group.add(grip);

  return group;
}

/**
 * Computes cumulative arc-length table for smooth polyline sampling.
 */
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

  return (
    u: number,
    outPos: THREE.Vector3,
    outTan: THREE.Vector3,
  ) => {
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

export function buildFarmlandSystem(
  mats: SiheyuanMaterials,
  _isSoftwareGl: boolean,
  onHarvest?: (ev: FarmlandHarvestEvent) => void,
): FarmlandSystemHandle {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const localMaterials: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    localMaterials.push(m);
    return m;
  };

  // =========================================================================
  // 1. COURTYARD OX SHED & FEED TROUGH (外院牛棚與草料槽, X=12.1, Z=12.4)
  // =========================================================================
  const shedGroup = new THREE.Group();
  shedGroup.position.set(12.2, 0.08, 12.4);
  group.add(shedGroup);

  const postGeo = trackGeo(new THREE.CylinderGeometry(0.065, 0.075, 2.25, 7));
  for (const [px, pz] of [
    [-0.95, -1.05],
    [-0.95, 1.05],
    [0.95, -1.05],
    [0.95, 1.05],
  ]) {
    const post = new THREE.Mesh(postGeo, mats.rawPineTimber);
    post.position.set(px, 1.125, pz);
    post.castShadow = true;
    shedGroup.add(post);
  }

  const shedRoofGeo = trackGeo(new THREE.BoxGeometry(2.35, 0.14, 2.65));
  const shedRoof = new THREE.Mesh(shedRoofGeo, mats.hayStraw);
  shedRoof.position.set(0, 2.28, 0);
  shedRoof.rotation.z = -0.14;
  shedRoof.castShadow = true;
  shedRoof.receiveShadow = true;
  shedGroup.add(shedRoof);

  // Wooden Feed Trough filled with hay
  const troughBoxGeo = trackGeo(new THREE.BoxGeometry(0.55, 0.36, 1.25));
  const troughBox = new THREE.Mesh(troughBoxGeo, mats.darkTimber);
  troughBox.position.set(0.55, 0.24, 0);
  troughBox.castShadow = true;
  shedGroup.add(troughBox);

  const troughHayGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.16, 1.1));
  const troughHay = new THREE.Mesh(troughHayGeo, mats.hayStraw);
  troughHay.position.set(0.55, 0.44, 0);
  shedGroup.add(troughHay);

  // Hitching Post & Shed Lantern
  const hitchGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.07, 1.05, 7));
  const hitchPost = new THREE.Mesh(hitchGeo, mats.rawPineTimber);
  hitchPost.position.set(-0.95, 0.525, 0);
  shedGroup.add(hitchPost);

  const shedLantern = buildSiteWorkLantern(mats, trackGeo);
  shedLantern.position.set(-0.95, 1.98, 0.9);
  shedGroup.add(shedLantern);

  // =========================================================================
  // 2. COUNTRY LANE, IRRIGATION CANAL & WOODEN FOOTBRIDGE
  // =========================================================================
  // Earth path leading out from Guangliang Gate (X=9.6, Z=18.2 -> Z=23.6)
  const laneGeo1 = trackGeo(new THREE.BoxGeometry(2.4, 0.04, 5.4));
  const lane1 = new THREE.Mesh(laneGeo1, mats.flagstone);
  lane1.position.set(9.2, 0.015, 20.6);
  lane1.rotation.y = 0.22;
  lane1.receiveShadow = true;
  group.add(lane1);

  const laneGeo2 = trackGeo(new THREE.BoxGeometry(24.0, 0.03, 1.75));
  const lane2 = new THREE.Mesh(laneGeo2, mats.flagstone);
  lane2.position.set(1.0, 0.014, 22.3);
  lane2.receiveShadow = true;
  group.add(lane2);

  // Irrigation water ditch running E-W along Z = 23.6
  const ditchBedGeo = trackGeo(new THREE.BoxGeometry(30.5, 0.04, 0.95));
  const ditchBed = new THREE.Mesh(ditchBedGeo, mats.plowedSoil);
  ditchBed.position.set(2.5, 0.012, 23.6);
  group.add(ditchBed);

  const ditchWaterGeo = trackGeo(new THREE.BoxGeometry(30.2, 0.02, 0.72));
  const ditchWater = new THREE.Mesh(ditchWaterGeo, mats.waterChannel);
  ditchWater.position.set(2.5, 0.036, 23.6);
  group.add(ditchWater);

  // Center Wooden Plank Footbridge across the ditch aligned squarely with the Center Moat Bridge (X = 0.0)
  const bridgePlankGeo = trackGeo(new THREE.BoxGeometry(3.2, 0.08, 1.35));
  const bridgeRailGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.28, 1.35));
  for (const bx of [0.0]) {
    const bridge = new THREE.Group();
    bridge.position.set(bx, 0.06, 23.6);
    const plank = new THREE.Mesh(bridgePlankGeo, mats.rawPineTimber);
    plank.castShadow = true;
    plank.receiveShadow = true;
    bridge.add(plank);
    for (const sx of [-1.52, 1.52]) {
      const rail = new THREE.Mesh(bridgeRailGeo, mats.darkTimber);
      rail.position.set(sx, 0.14, 0);
      bridge.add(rail);
    }
    group.add(bridge);
  }

  // =========================================================================
  // 3. HALF MOAT (西半農田改建護城河) + HALF CULTIVATED FARMLAND (東半門前農田)
  // =========================================================================
  const buildFieldPlot = (cx: number, cz: number, w: number, d: number) => {
    // Raised grassy field border dike (田埂)
    const dikeGeo = trackGeo(new THREE.BoxGeometry(w + 0.9, 0.09, d + 0.9));
    const dike = new THREE.Mesh(dikeGeo, mats.fieldGrass);
    dike.position.set(cx, 0.035, cz);
    dike.receiveShadow = true;
    group.add(dike);

    // Rich dark tilled soil surface (田壟)
    const soilGeo = trackGeo(new THREE.BoxGeometry(w, 0.11, d));
    const soil = new THREE.Mesh(soilGeo, mats.plowedSoil);
    soil.position.set(cx, 0.055, cz);
    soil.receiveShadow = true;
    group.add(soil);
  };

  // --- NORTH HALF (X in [-13.8, +13.8], Z in [24.2, 29.8]): HORIZONTAL FORTIFIED MOAT (橫向護城河) + CENTER BRIDGE (正中央戰橋) ---
  const moatGroup = new THREE.Group();
  group.add(moatGroup);

  const moatStoneMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0x7b7870,
    }),
  );
  const moatDarkBedMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0x0b2630,
    }),
  );
  const moatWaterMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0x165e73,
      emissive: 0x072633,
      emissiveIntensity: 0.42,
      specular: 0xa8e6ff,
      shininess: 96,
      transparent: true,
      opacity: 0.88,
    }),
  );
  const moatRippleMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xcff4ff,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      userData: { dynamicMaterial: true },
    }),
  );

  const moatCx = 0.0;
  const moatCz = 27.0;
  const moatW = 27.6;
  const moatD = 5.6;

  // Deep dark horizontal moat channel floor
  const moatBed = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(moatW - 0.6, moatD - 0.6)),
    moatDarkBedMat,
  );
  moatBed.rotation.x = -Math.PI / 2;
  moatBed.position.set(moatCx, 0.025, moatCz);
  moatGroup.add(moatBed);

  // Shimmering deep emerald-blue horizontal moat water surface
  const moatWater = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(moatW - 0.55, moatD - 0.55)),
    moatWaterMat,
  );
  moatWater.rotation.x = -Math.PI / 2;
  moatWater.position.set(moatCx, 0.14, moatCz);
  moatWater.receiveShadow = true;
  moatGroup.add(moatWater);

  // Animated horizontal water ripple highlight strips drifting across the East-West moat
  const moatRippleGeo = trackGeo(new THREE.PlaneGeometry(3.2, 0.16));
  moatRippleGeo.rotateX(-Math.PI / 2);
  const moatRipples: Array<{ mesh: THREE.Mesh; baseX: number; baseZ: number; phase: number }> = [];
  for (let r = 0; r < 14; r++) {
    const rx = moatCx - 11.4 + (r % 7) * 3.8 + (r >= 7 ? 1.1 : 0);
    const rz = moatCz - 1.35 + Math.floor(r / 7) * 2.7 + ((r % 2) - 0.5) * 0.45;
    const rMesh = new THREE.Mesh(moatRippleGeo, moatRippleMat);
    rMesh.position.set(rx, 0.155, rz);
    moatGroup.add(rMesh);
    moatRipples.push({ mesh: rMesh, baseX: rx, baseZ: rz, phase: r * 1.15 });
  }

  // Dressed grey granite stone embankment walls framing all 4 sides of the horizontal moat (橫向護城河石砌堤岸)
  const bankH = 0.36;
  const bankThick = 0.62;
  const northBank = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(moatW + 0.6, bankH, bankThick)),
    moatStoneMat,
  );
  northBank.position.set(moatCx, bankH * 0.5, moatCz - moatD * 0.5);
  northBank.receiveShadow = true;
  moatGroup.add(northBank);

  const southBank = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(moatW + 0.6, bankH, bankThick)),
    moatStoneMat,
  );
  southBank.position.set(moatCx, bankH * 0.5, moatCz + moatD * 0.5);
  southBank.receiveShadow = true;
  moatGroup.add(southBank);

  const westBank = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(bankThick, bankH, moatD + 0.6)),
    moatStoneMat,
  );
  westBank.position.set(moatCx - moatW * 0.5, bankH * 0.5, moatCz);
  westBank.receiveShadow = true;
  moatGroup.add(westBank);

  const eastBank = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(bankThick, bankH, moatD + 0.6)),
    moatStoneMat,
  );
  eastBank.position.set(moatCx + moatW * 0.5, bankH * 0.5, moatCz);
  eastBank.receiveShadow = true;
  moatGroup.add(eastBank);

  // Corner & bridgehead stone parapet bollards + defensive angled wooden stakes along the north inner moat bank
  const bollardGeo = trackGeo(new THREE.BoxGeometry(0.78, 0.68, 0.78));
  for (const [bx, bz] of [
    [moatCx - moatW * 0.5, moatCz - moatD * 0.5],
    [moatCx + moatW * 0.5, moatCz - moatD * 0.5],
    [moatCx - moatW * 0.5, moatCz + moatD * 0.5],
    [moatCx + moatW * 0.5, moatCz + moatD * 0.5],
    [-2.05, moatCz - moatD * 0.5],
    [2.05, moatCz - moatD * 0.5],
    [-2.05, moatCz + moatD * 0.5],
    [2.05, moatCz + moatD * 0.5],
  ]) {
    const bol = new THREE.Mesh(bollardGeo, moatStoneMat);
    bol.position.set(bx, 0.34, bz);
    moatGroup.add(bol);
  }

  const moatStakeGeo = trackGeo(new THREE.ConeGeometry(0.055, 0.85, 5));
  for (let s = 0; s < 26; s++) {
    const sx = moatCx - moatW * 0.46 + s * 1.02;
    if (Math.abs(sx) < 2.35) continue; // Leave grand center bridgehead completely clear!
    const stake = new THREE.Mesh(moatStakeGeo, mats.darkTimber);
    stake.position.set(sx, 0.42, moatCz - moatD * 0.5 + 0.34);
    stake.rotation.x = 0.48;
    moatGroup.add(stake);
  }

  // Grand Center Fortified Timber-and-Stone Moat Bridge (護城河正中央大橋) squarely at X = 0.0!
  const moatBridge = new THREE.Group();
  moatBridge.position.set(0.0, 0, moatCz);
  moatGroup.add(moatBridge);

  const bridgeDeck = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.45, 0.16, moatD + 1.15)),
    mats.rawPineTimber,
  );
  bridgeDeck.position.set(0, 0.46, 0);
  bridgeDeck.castShadow = true;
  bridgeDeck.receiveShadow = true;
  moatBridge.add(bridgeDeck);

  // Stone approach ramps at north and south ends of the center bridge
  const rampGeo = trackGeo(new THREE.BoxGeometry(3.55, 0.36, 1.35));
  for (const rz of [-(moatD * 0.5 + 0.82), moatD * 0.5 + 0.82]) {
    const ramp = new THREE.Mesh(rampGeo, moatStoneMat);
    ramp.position.set(0, 0.2, rz);
    ramp.rotation.x = rz < 0 ? 0.24 : -0.24;
    moatBridge.add(ramp);
  }

  // Twin dressed stone bridge piers standing firmly in the moat water
  const pierGeo = trackGeo(new THREE.BoxGeometry(3.62, 0.52, 0.68));
  for (const pz of [-1.45, 1.45]) {
    const pier = new THREE.Mesh(pierGeo, moatStoneMat);
    pier.position.set(0, 0.22, pz);
    moatBridge.add(pier);
  }

  // Heavy timber bridge railings & posts framing both flanks of the center bridge
  const railBeamGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.11, moatD + 1.1));
  const railPostGeo = trackGeo(new THREE.BoxGeometry(0.15, 0.74, 0.15));
  for (const sx of [-1.64, 1.64]) {
    const topRail = new THREE.Mesh(railBeamGeo, mats.darkTimber);
    topRail.position.set(sx, 0.94, 0);
    moatBridge.add(topRail);
    const midRail = new THREE.Mesh(railBeamGeo, mats.darkTimber);
    midRail.position.set(sx, 0.69, 0);
    moatBridge.add(midRail);
    for (const pz of [-3.1, -1.55, 0, 1.55, 3.1]) {
      const post = new THREE.Mesh(railPostGeo, mats.darkTimber);
      post.position.set(sx, 0.77, pz);
      moatBridge.add(post);
    }
  }

  const moatSkip = new Set<THREE.Object3D>([moatWater, ...moatRipples.map((r) => r.mesh)]);
  mergeStaticMeshesByMaterial(moatGroup, {
    skip: moatSkip,
    freezeMatrices: true,
    trackGeo,
  });

  // --- SOUTH HALF (Remaining Cultivated Farmland + Ox Plowing + Trench): X in [-13.4, +13.4], Z in [30.7, 36.3] ---
  buildFieldPlot(0.0, 33.5, 26.8, 5.6);

  // Instanced Lush Crop Shoots (青苗 / 麥壟) across the South Farmland Half
  const cropBladeGeo = trackGeo(new THREE.ConeGeometry(0.11, 0.36, 5));
  cropBladeGeo.translate(0, 0.18, 0);
  const cropPositions: Array<[number, number, number]> = [];

  let cropSeed = 551;
  const cRand = () => {
    cropSeed = (cropSeed * 16807) % 2147483647;
    return (cropSeed - 1) / 2147483646;
  };

  // Zig-zag trench centerline nodes running cleanly East-West across the South Farmland (clear of Horizontal Moat!)
  const trenchNodes: Array<[number, number]> = [
    [-11.2, 34.7],
    [-6.5, 34.1],
    [-1.8, 34.8],
    [3.0, 34.1],
    [7.8, 34.8],
    [11.8, 34.2],
  ];
  const sampleTrenchZ = (x: number): number => {
    for (let s = 0; s < trenchNodes.length - 1; s++) {
      const [x0, z0] = trenchNodes[s];
      const [x1, z1] = trenchNodes[s + 1];
      if (x >= x0 - 0.4 && x <= x1 + 0.4) {
        const t = THREE.MathUtils.clamp((x - x0) / (x1 - x0), 0, 1);
        return THREE.MathUtils.lerp(z0, z1, t);
      }
    }
    return 34.5;
  };

  // South Farmland crop rows (north & south of the zig-zag trench, leaving central bridge exit clear)
  for (let r = 0; r < 2; r++) {
    const z = 31.35 + r * 0.95;
    for (let c = 0; c < 36; c++) {
      const x = -12.4 + c * 0.7 + (cRand() - 0.5) * 0.12;
      if (Math.abs(x) < 1.9) continue; // Keep center bridge road clear
      const cz = z + (cRand() - 0.5) * 0.14;
      if (Math.abs(cz - sampleTrenchZ(x)) < 1.25) continue;
      cropPositions.push([x, 0.1, cz]);
    }
  }
  for (let r = 0; r < 1; r++) {
    const z = 35.85 + r * 0.45;
    for (let c = 0; c < 36; c++) {
      const x = -12.4 + c * 0.7 + (cRand() - 0.5) * 0.12;
      const cz = z + (cRand() - 0.5) * 0.1;
      if (Math.abs(cz - sampleTrenchZ(x)) < 1.2) continue;
      cropPositions.push([x, 0.1, cz]);
    }
  }

  const cropInst = new THREE.InstancedMesh(
    cropBladeGeo,
    mats.cropGreen,
    cropPositions.length,
  );
  cropInst.receiveShadow = true;
  cropInst.matrixAutoUpdate = false;
  cropInst.updateMatrix();
  group.add(cropInst);

  // Golden grain ears (金黃稻麥穗) atop stalks once crops reach >=45% maturity
  const grainEarGeo = trackGeo(new THREE.CapsuleGeometry(0.052, 0.13, 4, 6));
  const grainEarMat = trackMat(
    new THREE.MeshLambertMaterial({ color: 0xf4d66c }),
  );
  const grainEarInst = new THREE.InstancedMesh(
    grainEarGeo,
    grainEarMat,
    cropPositions.length,
  );
  grainEarInst.frustumCulled = false;
  grainEarInst.matrixAutoUpdate = false;
  grainEarInst.updateMatrix();
  group.add(grainEarInst);

  const cropTiltX: number[] = [];
  const cropRotY: number[] = [];
  const cropTiltZ: number[] = [];
  const cropBaseScale: number[] = [];
  const cropHeightScale: number[] = [];
  const cropColorShift: number[] = [];
  for (let i = 0; i < cropPositions.length; i++) {
    cropTiltX.push((cRand() - 0.5) * 0.25);
    cropRotY.push(cRand() * Math.PI * 2);
    cropTiltZ.push((cRand() - 0.5) * 0.25);
    cropBaseScale.push(0.85 + cRand() * 0.35);
    cropHeightScale.push(0.9 + cRand() * 0.3);
    cropColorShift.push((cRand() - 0.5) * 0.04);
  }

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  const earTint = new THREE.Color();

  // Haystack (草垛) & Wooden Irrigation Buckets beside South Farmland East Bank
  const haystackGroup = new THREE.Group();
  haystackGroup.position.set(15.2, 0, 32.8);
  const hayBaseGeo = trackGeo(new THREE.CylinderGeometry(0.95, 1.05, 0.85, 10));
  const hayBase = new THREE.Mesh(hayBaseGeo, mats.hayStraw);
  hayBase.position.y = 0.425;
  hayBase.castShadow = true;
  haystackGroup.add(hayBase);

  const hayTopGeo = trackGeo(new THREE.ConeGeometry(1.05, 0.95, 10));
  const hayTop = new THREE.Mesh(hayTopGeo, mats.hayStraw);
  hayTop.position.y = 1.3;
  hayTop.castShadow = true;
  haystackGroup.add(hayTop);
  group.add(haystackGroup);

  const bucketGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.13, 0.32, 8));
  for (const bx of [-0.55, 0.55]) {
    const bk = new THREE.Mesh(bucketGeo, mats.rawPineTimber);
    bk.position.set(3.2 + bx, 0.16, 30.8);
    group.add(bk);
  }

  // =========================================================================
  // 3A. FIELD-SIDE HARVEST DEPOT (田邊曬穀場與麻布糧袋堆, X=14.9, Z=30.8)
  // =========================================================================
  const harvestDepotGroup = new THREE.Group();
  harvestDepotGroup.position.set(14.9, 0.02, 30.8);
  group.add(harvestDepotGroup);

  const burlapMat = trackMat(
    new THREE.MeshLambertMaterial({ color: 0xb89660 }),
  );
  const goldenGrainMat = trackMat(
    new THREE.MeshLambertMaterial({ color: 0xe6be4c }),
  );
  const harvestGreenMat = trackMat(
    new THREE.MeshLambertMaterial({ color: 0x3b7d38 }),
  );

  // Two bamboo sun-drying trays (曬穀竹匾) on timber low stands
  const trayRimGeo = trackGeo(new THREE.CylinderGeometry(0.68, 0.62, 0.09, 14));
  const trayGrainGeo = trackGeo(new THREE.ConeGeometry(0.58, 0.18, 12));
  const sunTrayGrainMeshes: THREE.Mesh[] = [];
  for (const tz of [-0.82, 0.78]) {
    const tray = new THREE.Mesh(trayRimGeo, mats.strawHat);
    tray.position.set(-0.52, 0.06, tz);
    harvestDepotGroup.add(tray);

    const mound = new THREE.Mesh(trayGrainGeo, goldenGrainMat);
    mound.position.set(-0.52, 0.14, tz);
    mound.scale.set(0.85, 0.45, 0.85);
    harvestDepotGroup.add(mound);
    sunTrayGrainMeshes.push(mound);
  }

  // 12 progressively revealed Burlap Grain Sacks (麻布糧袋)
  const sackGeo = trackGeo(new THREE.CapsuleGeometry(0.18, 0.28, 4, 8));
  const grainSacks: THREE.Mesh[] = [];
  const sackPositions: Array<[number, number, number, number]> = [
    [0.55, 0.2, -0.55, 0.2],
    [0.98, 0.2, -0.52, -0.1],
    [0.55, 0.2, -0.05, 0.05],
    [0.98, 0.2, -0.02, 0.3],
    [0.76, 0.48, -0.32, 1.35],
    [0.56, 0.2, 0.48, -0.25],
    [1.0, 0.2, 0.5, 0.15],
    [0.78, 0.48, 0.24, 1.6],
    [0.77, 0.74, -0.04, 0.4],
    [1.42, 0.2, -0.28, 0.1],
    [1.42, 0.2, 0.24, -0.2],
    [1.42, 0.48, -0.02, 1.45],
  ];
  for (let i = 0; i < sackPositions.length; i++) {
    const [sx, sy, sz, rotY] = sackPositions[i];
    const sack = new THREE.Mesh(sackGeo, burlapMat);
    sack.position.set(sx, sy, sz);
    sack.rotation.set(Math.PI * 0.46, rotY, 0);
    sack.visible = i < 2; // Start with 2 reserve grain sacks, grow with every harvest!
    harvestDepotGroup.add(sack);
    grainSacks.push(sack);
  }

  // 4 Harvest Produce Baskets (鮮蔬豐收竹筐)
  const depotBasketGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.17, 0.28, 10));
  const vegMoundGeo = trackGeo(new THREE.SphereGeometry(0.21, 8, 6));
  const harvestBaskets: THREE.Group[] = [];
  for (let b = 0; b < 4; b++) {
    const bg = new THREE.Group();
    bg.position.set(-1.32, 0.14, -0.68 + b * 0.48);
    const body = new THREE.Mesh(depotBasketGeo, mats.strawHat);
    bg.add(body);
    const fill = new THREE.Mesh(vegMoundGeo, b % 2 === 0 ? goldenGrainMat : harvestGreenMat);
    fill.position.y = 0.11;
    fill.scale.set(1, 0.6, 1);
    bg.add(fill);
    bg.visible = false;
    harvestDepotGroup.add(bg);
    harvestBaskets.push(bg);
  }

  // 16 Golden Harvest Sparkle Particles rising briefly on harvest completion
  const sparkGeo = trackGeo(new THREE.OctahedronGeometry(0.085, 0));
  const sparkMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0.92,
      userData: { dynamicMaterial: true },
    }),
  );
  const HARVEST_SPARK_COUNT = 16;
  const harvestSparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, HARVEST_SPARK_COUNT);
  harvestSparkInst.frustumCulled = false;
  harvestSparkInst.visible = false;
  harvestDepotGroup.add(harvestSparkInst);

  const harvestDepotSkip = new Set<THREE.Object3D>([
    ...sunTrayGrainMeshes,
    ...grainSacks,
    ...harvestBaskets,
    harvestSparkInst,
  ]);
  mergeStaticMeshesByMaterial(harvestDepotGroup, {
    skip: harvestDepotSkip,
    trackGeo,
  });

  // =========================================================================
  // 3B. PROGRESSIVELY BOMBARDED MID-FARMLAND TRENCH NETWORK (農田中央被慢慢轟炸到破爛不堪的戰壕)
  // =========================================================================
  const trenchRoot = new THREE.Group();
  group.add(trenchRoot);

  const trenchBedMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x261d15, roughness: 0.96, metalness: 0.02 }),
  );
  const trenchMudWaterMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b3528, roughness: 0.25, metalness: 0.18 }),
  );
  const earthBermMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x56422e, roughness: 0.95, metalness: 0.01 }),
  );
  const sandbagMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xa89268, roughness: 0.92, metalness: 0.02 }),
  );
  const tornSandbagMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x62533c, roughness: 0.96, metalness: 0.01 }),
  );
  const trenchTimberMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x6b4c2e, roughness: 0.88, metalness: 0.03 }),
  );
  const charredWoodMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e1916, roughness: 0.94, metalness: 0.04 }),
  );
  const craterRimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b2c1f, roughness: 0.96, metalness: 0.02 }),
  );
  const craterPitMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x14110f, roughness: 0.98, metalness: 0.02 }),
  );
  const wireSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3a3e44, roughness: 0.55, metalness: 0.65 }),
  );
  const emberMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff5a1f,
      transparent: true,
      opacity: 0.85,
      userData: { dynamicMaterial: true },
    }),
  );

  // Shared trench component geometries
  const sandbagGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.19, 0.26));
  const stakeGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.042, 0.72, 6));
  const revetPlankGeo = trackGeo(new THREE.BoxGeometry(1.15, 0.24, 0.055));
  const duckboardGeo = trackGeo(new THREE.BoxGeometry(0.76, 0.045, 0.62));
  const wirePostGeo = trackGeo(new THREE.CylinderGeometry(0.028, 0.032, 0.76, 5));
  const wireCoilGeo = trackGeo(new THREE.TorusGeometry(0.22, 0.016, 5, 10));
  const crateGeo = trackGeo(new THREE.BoxGeometry(0.48, 0.3, 0.32));
  const craterRimGeo = trackGeo(new THREE.TorusGeometry(0.88, 0.26, 7, 14));
  craterRimGeo.rotateX(Math.PI / 2);
  const craterPitGeo = trackGeo(new THREE.CircleGeometry(0.84, 14));
  craterPitGeo.rotateX(-Math.PI / 2);
  const emberGeo = trackGeo(new THREE.DodecahedronGeometry(0.14, 0));
  const splinterGeo = trackGeo(new THREE.BoxGeometry(0.075, 0.78, 0.065));
  const rubbleClodGeo = trackGeo(new THREE.DodecahedronGeometry(0.22, 0));

  interface DestructiblePiece {
    mesh: THREE.Object3D;
    basePos: THREE.Vector3;
    baseRot: THREE.Euler;
    threshold: number;
    scatterX: number;
    scatterY: number;
    scatterZ: number;
    tiltX: number;
    tiltZ: number;
    vanishAfter: number;
  }

  interface TrenchSegment {
    group: THREE.Group;
    midX: number;
    midZ: number;
    yaw: number;
    length: number;
    damage: number;
    targetDamage: number;
    southBerm: THREE.Mesh;
    northBerm: THREE.Mesh;
    intactProxy: THREE.Group;
    piecesGroup: THREE.Group;
    pieces: DestructiblePiece[];
    craters: Array<{
      group: THREE.Group;
      threshold: number;
      maxScale: number;
      ember: THREE.Mesh;
    }>;
    wreckage: Array<{
      mesh: THREE.Object3D;
      threshold: number;
      targetScale: number;
    }>;
  }

  let trSeed = 9173;
  const tRand = () => {
    trSeed = (trSeed * 16807) % 2147483647;
    return (trSeed - 1) / 2147483646;
  };

  const trenchSegments: TrenchSegment[] = [];

  for (let s = 0; s < trenchNodes.length - 1; s++) {
    const [x0, z0] = trenchNodes[s];
    const [x1, z1] = trenchNodes[s + 1];
    const midX = (x0 + x1) * 0.5;
    const midZ = (z0 + z1) * 0.5;
    const segDx = x1 - x0;
    const segDz = z1 - z0;
    const len = Math.hypot(segDx, segDz);
    const yaw = -Math.atan2(segDz, segDx);

    const sg = new THREE.Group();
    sg.position.set(midX, 0.09, midZ);
    sg.rotation.y = yaw;
    trenchRoot.add(sg);

    // Recessed dark muddy trench floor + glistening rainwater mud strip
    const bedMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(len + 0.45, 0.045, 1.18)),
      trenchBedMat,
    );
    bedMesh.position.set(0, 0.02, 0);
    bedMesh.receiveShadow = true;
    sg.add(bedMesh);

    const puddleMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(len * 0.72, 0.02, 0.48)),
      trenchMudWaterMat,
    );
    puddleMesh.position.set((tRand() - 0.5) * 0.4, 0.036, 0.04);
    sg.add(puddleMesh);

    // Raised earth parapet berms (South front parapet facing enemy, North parados behind)
    const bermGeo = trackGeo(new THREE.BoxGeometry(len + 0.2, 0.44, 0.62));
    const southBerm = new THREE.Mesh(bermGeo, earthBermMat);
    southBerm.position.set(0, 0.22, 0.82);
    southBerm.castShadow = true;
    southBerm.receiveShadow = true;
    sg.add(southBerm);

    const northBerm = new THREE.Mesh(bermGeo, earthBermMat);
    northBerm.position.set(0, 0.19, -0.82);
    northBerm.scale.set(1, 0.86, 0.92);
    northBerm.castShadow = true;
    northBerm.receiveShadow = true;
    sg.add(northBerm);

    const piecesGroup = new THREE.Group();
    piecesGroup.visible = false;
    sg.add(piecesGroup);
    const pieces: DestructiblePiece[] = [];
    const registerPiece = (
      mesh: THREE.Object3D,
      threshold: number,
      vanishAfter = 1.4,
    ) => {
      pieces.push({
        mesh,
        basePos: mesh.position.clone(),
        baseRot: mesh.rotation.clone(),
        threshold,
        scatterX: (tRand() - 0.5) * 0.68,
        scatterY: -0.08 - tRand() * 0.14,
        scatterZ: (tRand() - 0.5) * 0.65,
        tiltX: (tRand() - 0.5) * 1.45,
        tiltZ: (tRand() - 0.5) * 1.45,
        vanishAfter,
      });
    };

    // Stacked Burlap Sandbag Parapets along the south firing lip (2 courses x 6 clusters)
    for (let b = 0; b < 6; b++) {
      const bx = -len * 0.42 + (b / 5) * (len * 0.84);
      for (let tier = 0; tier < 2; tier++) {
        const bag = new THREE.Mesh(sandbagGeo, tier === 0 ? sandbagMat : tornSandbagMat);
        bag.position.set(bx + tier * 0.12, 0.48 + tier * 0.17, 0.74 - tier * 0.04);
        bag.rotation.y = (tRand() - 0.5) * 0.22;
        bag.castShadow = true;
        piecesGroup.add(bag);
        registerPiece(
          bag,
          0.12 + (b * 0.11 + tier * 0.08) % 0.68,
          tier === 1 ? 0.78 + tRand() * 0.25 : 1.35,
        );
      }
    }

    // Timber Revetment Posts & Wall Planks lining inner trench walls
    for (let p = 0; p < 4; p++) {
      const px = -len * 0.38 + (p / 3) * (len * 0.76);
      for (const side of [-1, 1]) {
        const stake = new THREE.Mesh(stakeGeo, trenchTimberMat);
        stake.position.set(px, 0.34, side * 0.54);
        stake.castShadow = true;
        piecesGroup.add(stake);
        registerPiece(stake, 0.18 + p * 0.14 + (side > 0 ? 0.04 : 0.1), 1.35);
      }
      if (p < 3) {
        const plank = new THREE.Mesh(revetPlankGeo, trenchTimberMat);
        plank.position.set(px + len * 0.12, 0.26, 0.51);
        piecesGroup.add(plank);
        registerPiece(plank, 0.22 + p * 0.18, 0.92 + tRand() * 0.2);
      }
    }

    // Wooden Duckboards along trench bottom
    for (let d = 0; d < 4; d++) {
      const dx = -len * 0.36 + (d / 3) * (len * 0.72);
      const db = new THREE.Mesh(duckboardGeo, trenchTimberMat);
      db.position.set(dx, 0.068, 0);
      piecesGroup.add(db);
      registerPiece(db, 0.25 + d * 0.15, 1.35);
    }

    // Ammo Crate inside firing bay
    const crate = new THREE.Mesh(crateGeo, mats.rawPineTimber);
    crate.position.set((tRand() - 0.5) * 0.9, 0.2, -0.22);
    crate.rotation.y = 0.25;
    piecesGroup.add(crate);
    registerPiece(crate, 0.35 + tRand() * 0.25, 1.35);

    // Front Barbed-Wire X-Stake Obstacles (鐵絲網拒馬) south of the trench
    for (const wx of [-len * 0.26, len * 0.26]) {
      const wireGroup = new THREE.Group();
      wireGroup.position.set(wx, 0.26, 1.48);
      for (const tilt of [-0.62, 0.62]) {
        const wp = new THREE.Mesh(wirePostGeo, trenchTimberMat);
        wp.rotation.z = tilt;
        wireGroup.add(wp);
      }
      for (const cx of [-0.24, 0, 0.24]) {
        const coil = new THREE.Mesh(wireCoilGeo, wireSteelMat);
        coil.position.set(cx, 0.08, 0);
        coil.rotation.y = 0.55;
        wireGroup.add(coil);
      }
      mergeStaticMeshesByMaterial(wireGroup, { freezeMatrices: true, trackGeo });
      piecesGroup.add(wireGroup);
      registerPiece(wireGroup, 0.2 + tRand() * 0.35, 1.35);
    }

    // Static batched proxy for intact state (renders all sandbags/stakes/wires in 5 draw calls until damaged)
    const intactProxy = piecesGroup.clone();
    intactProxy.visible = true;
    sg.add(intactProxy);
    mergeStaticMeshesByMaterial(intactProxy, { freezeMatrices: true, trackGeo });

    // 2 Progressive Shell Craters per segment (grow in size as shells pulverize the trench)
    const craters: TrenchSegment['craters'] = [];
    for (let c = 0; c < 2; c++) {
      const cg = new THREE.Group();
      const cx = (c === 0 ? -0.26 : 0.28) * len + (tRand() - 0.5) * 0.3;
      const cz = (c === 0 ? 0.34 : -0.18) + (tRand() - 0.5) * 0.25;
      cg.position.set(cx, 0.05, cz);
      cg.scale.setScalar(0.001);
      cg.visible = false;

      const rim = new THREE.Mesh(craterRimGeo, craterRimMat);
      rim.scale.set(1.0 + tRand() * 0.25, 0.65, 0.95 + tRand() * 0.25);
      rim.position.y = 0.08;
      cg.add(rim);

      const pit = new THREE.Mesh(craterPitGeo, craterPitMat);
      pit.position.y = 0.03;
      cg.add(pit);

      const ember = new THREE.Mesh(emberGeo, emberMat);
      ember.position.set((tRand() - 0.5) * 0.25, 0.08, (tRand() - 0.5) * 0.25);
      cg.add(ember);

      sg.add(cg);
      craters.push({
        group: cg,
        threshold: c === 0 ? 0.18 : 0.52,
        maxScale: 0.92 + tRand() * 0.38,
        ember,
      });
    }

    // Jagged Charred Timber Splinters & Ruined Rubble Clods (emerge as segment turns battered & tattered)
    const wreckage: TrenchSegment['wreckage'] = [];
    for (let w = 0; w < 6; w++) {
      const isSplinter = w < 4;
      const wm = new THREE.Mesh(
        isSplinter ? splinterGeo : rubbleClodGeo,
        isSplinter ? charredWoodMat : craterRimMat,
      );
      wm.position.set(
        (tRand() - 0.5) * (len * 0.85),
        isSplinter ? 0.24 : 0.14,
        (tRand() - 0.5) * 1.45,
      );
      wm.rotation.set(
        (tRand() - 0.5) * 1.7,
        tRand() * Math.PI * 2,
        (tRand() - 0.5) * 1.7,
      );
      wm.visible = false;
      wm.scale.setScalar(0.001);
      sg.add(wm);
      wreckage.push({
        mesh: wm,
        threshold: 0.34 + w * 0.1,
        targetScale: isSplinter ? 0.85 + tRand() * 0.55 : 0.8 + tRand() * 0.65,
      });
    }

    trenchSegments.push({
      group: sg,
      midX,
      midZ,
      yaw,
      length: len,
      damage: 0.04,
      targetDamage: 0.04,
      southBerm,
      northBerm,
      intactProxy,
      piecesGroup,
      pieces,
      craters,
      wreckage,
    });
  }

  // Short North-South communication trench spur behind center bridgehead connecting to the southern trench
  const spurBed = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.05, 0.04, 2.2)),
    trenchBedMat,
  );
  spurBed.position.set(3.0, 0.1, 32.8);
  trenchRoot.add(spurBed);
  for (const sx of [-0.72, 0.72]) {
    const spurBerm = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.45, 0.32, 2.1)),
      earthBermMat,
    );
    spurBerm.position.set(3.0 + sx, 0.22, 32.8);
    trenchRoot.add(spurBerm);
  }

  // Pooled Incoming Artillery Shells, Explosion Blasts, Flying Dirt/Wood Debris & Persistent Battle Smoke
  const shellGeo = trackGeo(new THREE.CapsuleGeometry(0.08, 0.34, 4, 6));
  const shellMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xffaa3b }),
  );
  const blastFireGeo = trackGeo(new THREE.SphereGeometry(0.82, 8, 6));
  const blastRingGeo = trackGeo(new THREE.RingGeometry(0.35, 0.85, 16));
  blastRingGeo.rotateX(-Math.PI / 2);
  const blastSmokeGeo = trackGeo(new THREE.DodecahedronGeometry(0.68, 0));
  const debrisGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.12, 0.24));

  const trenchShells = Array.from({ length: 2 }, () => {
    const mesh = new THREE.Mesh(shellGeo, shellMat);
    mesh.visible = false;
    trenchRoot.add(mesh);
    return {
      active: false,
      mesh,
      startX: 0,
      startY: 2.2,
      startZ: 45,
      endX: 0,
      endZ: 30.4,
      peakY: 10.0,
      age: 0,
      dur: 1.45,
      segIdx: 0,
    };
  });

  const trenchBlasts = Array.from({ length: 2 }, () => {
    const fMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff8424,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        userData: { dynamicMaterial: true },
      }),
    );
    const rMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xd8b17b,
        transparent: true,
        opacity: 0.82,
        side: THREE.DoubleSide,
        depthWrite: false,
        userData: { dynamicMaterial: true },
      }),
    );
    const sMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x2a2521,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
        userData: { dynamicMaterial: true },
      }),
    );
    const fire = new THREE.Mesh(blastFireGeo, fMat);
    const ring = new THREE.Mesh(blastRingGeo, rMat);
    const smoke = new THREE.Mesh(blastSmokeGeo, sMat);
    fire.visible = false;
    ring.visible = false;
    smoke.visible = false;
    trenchRoot.add(fire, ring, smoke);
    return { active: false, fire, ring, smoke, age: 0, dur: 1.15 };
  });

  const trenchDebris = Array.from({ length: 20 }, (_, di) => {
    const mesh = new THREE.Mesh(
      debrisGeo,
      di % 2 === 0 ? craterRimMat : charredWoodMat,
    );
    mesh.visible = false;
    trenchRoot.add(mesh);
    return {
      active: false,
      mesh,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      rz: 0,
      age: 0,
      dur: 1.2,
    };
  });

  const trenchSmokeWisps = Array.from({ length: 12 }, (_, wi) => {
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        color: wi % 2 === 0 ? 0x3b3835 : 0x524c46,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        userData: { dynamicMaterial: true },
      }),
    );
    const mesh = new THREE.Mesh(blastSmokeGeo, mat);
    mesh.visible = false;
    trenchRoot.add(mesh);
    return {
      mesh,
      mat,
      segIdx: wi % trenchSegments.length,
      phase: (wi / 12) + (wi % 3) * 0.13,
      offX: ((wi % 3) - 1) * 0.95,
      offZ: ((wi % 2) - 0.5) * 0.55,
    };
  });

  let nextShellTimer = 1.6;
  let nextBlastIdx = 0;
  let nextDebrisIdx = 0;

  const triggerTrenchExplosion = (x: number, z: number, segIdx: number) => {
    const bl = trenchBlasts[nextBlastIdx % trenchBlasts.length];
    nextBlastIdx += 1;
    bl.active = true;
    bl.age = 0;
    bl.fire.position.set(x, 0.45, z);
    bl.ring.position.set(x, 0.12, z);
    bl.smoke.position.set(x, 0.65, z);
    bl.fire.visible = true;
    bl.ring.visible = true;
    bl.smoke.visible = true;

    // Launch 8 mud clods & timber splinters upward in a dramatic soil geyser
    for (let k = 0; k < 8; k++) {
      const db = trenchDebris[nextDebrisIdx % trenchDebris.length];
      nextDebrisIdx += 1;
      const ang = (k / 8) * Math.PI * 2 + (tRand() - 0.5) * 0.55;
      const spd = 1.4 + tRand() * 2.8;
      db.active = true;
      db.x = x + (tRand() - 0.5) * 0.35;
      db.y = 0.25;
      db.z = z + (tRand() - 0.5) * 0.35;
      db.vx = Math.cos(ang) * spd;
      db.vy = 4.6 + tRand() * 3.8;
      db.vz = Math.sin(ang) * spd;
      db.rx = (tRand() - 0.5) * 11;
      db.rz = (tRand() - 0.5) * 11;
      db.age = 0;
      db.dur = 1.05 + tRand() * 0.35;
      db.mesh.visible = true;
      db.mesh.scale.setScalar(0.65 + tRand() * 0.85);
    }

    // Incrementally pulverize the struck trench segment (and splash neighbor slightly)
    const seg = trenchSegments[segIdx];
    if (seg) {
      seg.targetDamage = Math.min(1.0, seg.targetDamage + 0.19 + tRand() * 0.08);
    }
    if (segIdx > 0) {
      trenchSegments[segIdx - 1].targetDamage = Math.min(
        1.0,
        trenchSegments[segIdx - 1].targetDamage + 0.05,
      );
    }
    if (segIdx < trenchSegments.length - 1) {
      trenchSegments[segIdx + 1].targetDamage = Math.min(
        1.0,
        trenchSegments[segIdx + 1].targetDamage + 0.05,
      );
    }
  };

  // =========================================================================
  // 4. COMPOSITE OX + WOODEN PLOW + LEAD ROPE + HERDING FARMER
  // =========================================================================
  const ox = buildOx(mats, trackGeo);
  mergeStaticMeshesByMaterial(ox.headPivot, { trackGeo });
  mergeStaticMeshesByMaterial(ox.bodyGroup, {
    skip: new Set<THREE.Object3D>([ox.headPivot, ox.tailPivot]),
    trackGeo,
  });
  group.add(ox.root);

  const woodenPlow = buildWoodenPlow(mats, trackGeo);
  mergeStaticMeshesByMaterial(woodenPlow, { trackGeo });
  group.add(woodenPlow);

  // Lead rope cylinder dynamically oriented between farmer's hand & ox nose ring
  const ropeGeo = trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 1, 6));
  const leadRope = new THREE.Mesh(ropeGeo, mats.ropeLashing);
  group.add(leadRope);

  // Farmer leading the ox & plowing (with bamboo hat + hand lantern for night return)
  const oxFarmer: CraftsmanRig = createCraftsman(mats, trackGeo, mats.clothIndigo, 'straw');
  group.add(oxFarmer.root);

  const farmerHandAnchor = new THREE.Object3D();
  farmerHandAnchor.position.set(0, -0.25, 0.05);
  oxFarmer.rightForearm.add(farmerHandAnchor);

  // Farmer's handheld lantern (visible & glowing at dusk/night)
  const farmerLantern = buildSiteWorkLantern(mats, trackGeo);
  farmerLantern.position.set(0, -0.27, 0.1);
  farmerLantern.scale.setScalar(0.85);
  mergeStaticMeshesByMaterial(farmerLantern, { trackGeo });
  oxFarmer.leftForearm.add(farmerLantern);
  optimizeCraftsmanRig(oxFarmer, new Set<THREE.Object3D>([farmerLantern]), trackGeo);

  // =========================================================================
  // 5. TWO ADDITIONAL FARMLAND WORKERS (Plot A daytime workers -> return at night)
  // =========================================================================
  const hoeWorker = createCraftsman(mats, trackGeo, mats.clothOchre, 'straw');
  group.add(hoeWorker.root);

  const hoeGroup = new THREE.Group();
  hoeGroup.position.set(0, -0.24, 0.06);
  const hoeHandleGeo = trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 1.15, 6));
  hoeHandleGeo.rotateX(Math.PI / 2);
  const hoeHandle = new THREE.Mesh(hoeHandleGeo, mats.rawPineTimber);
  hoeHandle.position.z = 0.35;
  hoeGroup.add(hoeHandle);
  const hoeHeadGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.02, 0.12));
  const hoeHead = new THREE.Mesh(hoeHeadGeo, mats.steelBlade);
  hoeHead.position.set(0, -0.06, 0.9);
  hoeHead.rotation.x = 0.45;
  hoeGroup.add(hoeHead);
  hoeWorker.rightForearm.add(hoeGroup);

  // Harvest Sickle (鐮刀) held by hoeWorker when crops ripen & reap!
  const sickleGroup = new THREE.Group();
  sickleGroup.position.set(0, -0.24, 0.06);
  const sHandle = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.28, 6)),
    mats.rawPineTimber,
  );
  sHandle.rotation.x = Math.PI / 2;
  sHandle.position.z = 0.1;
  sickleGroup.add(sHandle);
  const sBlade = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.16, 0.016, 5, 10, Math.PI * 0.9)),
    mats.steelBlade,
  );
  sBlade.rotation.x = Math.PI / 2;
  sBlade.position.set(-0.08, 0, 0.25);
  sickleGroup.add(sBlade);
  sickleGroup.visible = false;
  hoeWorker.rightForearm.add(sickleGroup);

  optimizeCraftsmanRig(hoeWorker, new Set<THREE.Object3D>([hoeGroup, sickleGroup]), trackGeo);

  const tendWorker = createCraftsman(mats, trackGeo, mats.clothSlate, 'headband');
  group.add(tendWorker.root);

  const basketGeo = trackGeo(new THREE.CylinderGeometry(0.2, 0.14, 0.24, 8));
  const basket = new THREE.Mesh(basketGeo, mats.strawHat);
  basket.position.set(0, -0.26, 0.06);
  tendWorker.leftForearm.add(basket);

  // Harvested golden grain mound inside tendWorker's basket during harvest
  const basketGrainMesh = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.18, 8, 6)),
    goldenGrainMat,
  );
  basketGrainMesh.position.set(0, -0.15, 0.06);
  basketGrainMesh.scale.set(1, 0.55, 1);
  basketGrainMesh.visible = false;
  tendWorker.leftForearm.add(basketGrainMesh);

  optimizeCraftsmanRig(tendWorker, new Set<THREE.Object3D>([basketGrainMesh]), trackGeo);

  const farmlandGroupSkip = new Set<THREE.Object3D>([
    moatGroup,
    cropInst,
    grainEarInst,
    harvestDepotGroup,
    trenchRoot,
    ox.root,
    woodenPlow,
    leadRope,
    oxFarmer.root,
    hoeWorker.root,
    tendWorker.root,
  ]);
  mergeStaticMeshesByMaterial(group, {
    skip: farmlandGroupSkip,
    freezeMatrices: true,
    trackGeo,
  });

  // =========================================================================
  // 6. PATH WAYPOINTS & STATE MACHINE (Morning Gate -> Field, Night -> Siheyuan)
  // =========================================================================
  const oxWaypoints: Waypoint[] = [
    { x: 11.1, y: 0.08, z: 12.6 }, // Inside courtyard hitching shed
    { x: 9.6, y: 0.08, z: 13.1 },  // Behind Guangliang Gate
    { x: 9.6, y: 0.56, z: 15.4 },  // Guangliang Gate threshold
    { x: 9.6, y: 0.02, z: 18.7 },  // Foot of gate stone stairs
    { x: 3.4, y: 0.02, z: 21.8 },  // Country lane heading to center bridge
    { x: 0.0, y: 0.09, z: 23.4 },  // Center ditch footbridge & north ramp foot
    { x: 0.0, y: 0.54, z: 24.4 },  // North end of Center Moat Bridge deck
    { x: 0.0, y: 0.54, z: 29.6 },  // South end of Center Moat Bridge deck
    { x: 0.0, y: 0.06, z: 31.1 },  // South bridgehead entry to farmland
    { x: -7.5, y: 0.09, z: 31.6 }, // Entry to South farmland furrow
  ];
  const sampleOxPath = buildPathSampler(oxWaypoints);

  const hoeWaypoints: Waypoint[] = [
    { x: 3.4, y: 0.08, z: 13.7 },
    { x: 9.4, y: 0.08, z: 13.5 },
    { x: 9.6, y: 0.56, z: 15.4 },
    { x: 6.2, y: 0.02, z: 20.4 },
    { x: 0.0, y: 0.09, z: 23.4 },
    { x: 0.0, y: 0.54, z: 24.4 }, // North end of Center Moat Bridge
    { x: 0.0, y: 0.54, z: 29.6 }, // South end of Center Moat Bridge
    { x: 0.0, y: 0.06, z: 31.1 }, // South bridgehead (clear of water before turning west!)
    { x: -6.8, y: 0.08, z: 32.8 },
  ];
  const sampleHoePath = buildPathSampler(hoeWaypoints);

  const tendWaypoints: Waypoint[] = [
    { x: 4.5, y: 0.08, z: 13.6 },
    { x: 9.4, y: 0.08, z: 13.5 },
    { x: 9.6, y: 0.56, z: 15.4 },
    { x: 5.8, y: 0.02, z: 20.6 },
    { x: 0.0, y: 0.09, z: 23.4 },
    { x: 0.0, y: 0.54, z: 24.4 }, // North end of Center Moat Bridge
    { x: 0.0, y: 0.54, z: 29.6 }, // South end of Center Moat Bridge
    { x: 0.0, y: 0.06, z: 31.1 }, // South bridgehead (clear of water before turning east!)
    { x: 8.6, y: 0.08, z: 32.6 },
  ];
  const sampleTendPath = buildPathSampler(tendWaypoints);

  // Journey state: 0 = home inside Siheyuan, 1 = out at farmland
  // Start slightly out the gate in morning so user sees ox & farmer walking out immediately!
  let oxJourney = 0.28;
  let plowBlend = 0.0;
  let plowClock = 0.0;
  let leadSideSign = 1.0; // +1 walking out, -1 leading back inside
  let workersJourney = 0.72;

  // Dynamic Crop Growth & Harvest State Machine (starts lush at 72% so first harvest arrives ~7s in)
  let cropGrowth = 0.72;
  let isHarvesting = false;
  let harvestProgress = 0.0;
  let harvestCount = 0;
  let totalGrainHarvested = 0;
  let lastBoostNonce = 0;
  let lastVisualGrowth = -1;
  let harvestSparkTimer = 0;

  const refreshCropVisuals = (growthVal: number, reapingNow: boolean, reapProg: number) => {
    const g = THREE.MathUtils.clamp(growthVal, 0.06, 1.0);
    const ripeBlend = THREE.MathUtils.smoothstep(g, 0.45, 0.96);
    for (let idx = 0; idx < cropPositions.length; idx++) {
      const [cx, cy, cz] = cropPositions[idx];
      const uX = THREE.MathUtils.clamp((cx + 12.4) / 24.8, 0, 1);
      const reaped = reapingNow && reapProg >= uX;
      const stalkScaleY = reaped
        ? 0.24
        : (0.28 + g * 1.15) * cropBaseScale[idx] * cropHeightScale[idx];
      const stalkScaleXZ = (0.72 + g * 0.42) * cropBaseScale[idx];

      dummy.position.set(cx, cy, cz);
      dummy.rotation.set(cropTiltX[idx], cropRotY[idx], cropTiltZ[idx]);
      dummy.scale.set(stalkScaleXZ, stalkScaleY, stalkScaleXZ);
      dummy.updateMatrix();
      cropInst.setMatrixAt(idx, dummy.matrix);

      if (reaped) {
        tint.setHSL(0.11, 0.48, 0.38);
      } else {
        // Transitions naturally from tender sprout green -> rich leafy green -> ripe harvest gold
        const hue = THREE.MathUtils.lerp(0.28, 0.125, ripeBlend) + cropColorShift[idx];
        const sat = THREE.MathUtils.lerp(0.54, 0.72, ripeBlend);
        const lit = THREE.MathUtils.lerp(0.32, 0.46, ripeBlend);
        tint.setHSL(hue, sat, lit);
      }
      cropInst.setColorAt(idx, tint);

      if (reaped || g < 0.44) {
        dummy.position.set(0, -50, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        grainEarInst.setMatrixAt(idx, dummy.matrix);
      } else {
        const earProgress = THREE.MathUtils.clamp((g - 0.44) / 0.56, 0.08, 1.0);
        const stalkTopY = cy + 0.36 * stalkScaleY;
        dummy.position.set(cx, stalkTopY, cz);
        dummy.rotation.set(cropTiltX[idx] * 0.8 + 0.22, cropRotY[idx], cropTiltZ[idx] * 0.8);
        dummy.scale.set(
          0.65 + earProgress * 0.55,
          0.6 + earProgress * 0.65,
          0.65 + earProgress * 0.55,
        );
        dummy.updateMatrix();
        grainEarInst.setMatrixAt(idx, dummy.matrix);

        earTint.setHSL(
          THREE.MathUtils.lerp(0.2, 0.125, earProgress),
          0.72,
          THREE.MathUtils.lerp(0.5, 0.56, earProgress),
        );
        grainEarInst.setColorAt(idx, earTint);
      }
    }
    cropInst.instanceMatrix.needsUpdate = true;
    if (cropInst.instanceColor) cropInst.instanceColor.needsUpdate = true;
    grainEarInst.instanceMatrix.needsUpdate = true;
    if (grainEarInst.instanceColor) grainEarInst.instanceColor.needsUpdate = true;
  };

  refreshCropVisuals(cropGrowth, false, 0);
  let leadRopeInit = false;

  const update = (
    elapsedSec: number,
    deltaSec: number,
    timeCurrent: number,
    isRaining = false,
    isOnFire = false,
    combatActive = false,
    onTrenchBlast?: () => void,
    harvestBoostNonce = 0,
  ) => {
    const dt = Math.min(deltaSec, 0.1);
    const isNightOrDusk = timeCurrent >= 0.45;

    // Animate fortified Moat water shimmer & storm-driven swells
    const gw = getGlobalWindState();
    const moatWaveAmp = 1 + gw.stormLevel * 0.8 + gw.typhoonLevel * 2.4;
    const moatFreq = 1 + gw.typhoonLevel * 0.85;
    moatWater.position.y = 0.14 + Math.sin(elapsedSec * 2.1 * moatFreq) * 0.015 * moatWaveAmp;
    moatRippleMat.opacity = Math.min(0.68, 0.24 + gw.typhoonLevel * 0.24 + Math.sin(elapsedSec * 2.4 * moatFreq) * 0.12);
    for (let r = 0; r < moatRipples.length; r++) {
      const rp = moatRipples[r];
      rp.mesh.position.x = rp.baseX + Math.sin(elapsedSec * 0.9 * moatFreq + rp.phase) * (0.55 + gw.typhoonLevel * 0.45);
      rp.mesh.position.z = rp.baseZ + Math.cos(elapsedSec * 0.7 * moatFreq + rp.phase) * (0.25 + gw.typhoonLevel * 0.25);
      rp.mesh.scale.x = 0.8 + gw.typhoonLevel * 0.35 + Math.sin(elapsedSec * 2.2 * moatFreq + rp.phase) * 0.25;
    }

    // Shelter inside Siheyuan shed at night/rain, unless compound is on fire (stay safely outside!)
    const shouldShelterAtHome = (isNightOrDusk || isRaining) && !isOnFire;
    const goal = shouldShelterAtHome ? 0 : 1;

    // Smoothly show farmer's handheld lantern when dusk/night or heavy overcast rain approaches
    farmerLantern.visible = timeCurrent > 0.25 || isRaining;

    // ---------------------------------------------------------------------
    // A. OX + FARMER JOURNEY & PLOWING STATE MACHINE
    // ---------------------------------------------------------------------
    const speedJourney = 0.095; // ~10.5s full walk from courtyard shed to farmland
    if (goal === 1) {
      // Morning/Day: lead ox out to farmland and plow!
      leadSideSign = THREE.MathUtils.damp(leadSideSign, 1.0, 4.0, dt);
      if (oxJourney < 1) {
        oxJourney = Math.min(1, oxJourney + speedJourney * dt);
        plowBlend = THREE.MathUtils.damp(plowBlend, 0, 5.0, dt);
      } else {
        plowBlend = THREE.MathUtils.damp(plowBlend, 1, 2.2, dt);
        plowClock += dt;
      }
    } else {
      // Night/Dusk: finish furrow smoothly, unhitch plow, lead ox back into Siheyuan!
      leadSideSign = THREE.MathUtils.damp(leadSideSign, -1.0, 4.0, dt);
      if (plowBlend > 0.02) {
        plowBlend = THREE.MathUtils.damp(plowBlend, 0, 2.6, dt);
      } else {
        plowBlend = 0;
        if (oxJourney > 0) {
          oxJourney = Math.max(0, oxJourney - speedJourney * dt);
        }
      }
    }

    // Compute ox & farmer positions/orientations
    sampleOxPath(oxJourney, _vA, _dir);

    let oxWalking = false;
    let farmerPosX = _vA.x;
    let farmerPosY = _vA.y;
    let farmerPosZ = _vA.z;
    let farmerYaw = Math.atan2(_dir.x, _dir.z);

    if (oxJourney >= 0.999 && plowBlend > 0.01) {
      // Active East-West plowing across furrows in the South Farmland (X: -8.6 <-> +9.6, Z: 31.4 / 32.15 / 32.9)
      const passTime = 8.4;
      const cycle = plowClock / passTime;
      const passIndex = Math.floor(cycle) % 3;
      const frac = cycle - Math.floor(cycle);
      const goingEast = Math.floor(cycle) % 2 === 0;
      const smoothFrac = THREE.MathUtils.smoothstep(frac, 0.05, 0.95);
      const fieldX = goingEast
        ? THREE.MathUtils.lerp(-8.6, 9.6, smoothFrac)
        : THREE.MathUtils.lerp(9.6, -8.6, smoothFrac);
      const fieldZ = 31.4 + passIndex * 0.72;
      const fieldYaw = goingEast ? Math.PI / 2 : -Math.PI / 2;

      ox.root.position.set(
        THREE.MathUtils.lerp(_vA.x, fieldX, plowBlend),
        0.09,
        THREE.MathUtils.lerp(_vA.z, fieldZ, plowBlend),
      );
      ox.root.rotation.y = fieldYaw;
      oxWalking = frac > 0.04 && frac < 0.96;

      // Wooden plow trails 1.25m behind ox along -forward
      const fx = Math.sin(fieldYaw);
      const fz = Math.cos(fieldYaw);
      woodenPlow.position.set(
        ox.root.position.x - fx * 1.25,
        0.09,
        ox.root.position.z - fz * 1.25,
      );
      woodenPlow.rotation.y = fieldYaw;

      // Farmer walks right behind the wooden plow holding the grip
      farmerPosX = ox.root.position.x - fx * 2.08;
      farmerPosY = 0.09;
      farmerPosZ = ox.root.position.z - fz * 2.08;
      farmerYaw = fieldYaw;

      oxFarmer.leftArm.rotation.x = -0.82;
      oxFarmer.rightArm.rotation.x = -0.82;
      oxFarmer.leftForearm.rotation.x = -0.35;
      oxFarmer.rightForearm.rotation.x = -0.35;
      oxFarmer.torso.rotation.x = 0.22;
      leadRope.visible = false;
    } else {
      // Walking along path (either leading out in morning or leading home at night!)
      ox.root.position.copy(_vA);
      const travelDir = goal === 1 ? 1 : -1;
      const targetOxYaw =
        oxJourney <= 0.002
          ? Math.PI * 0.5 // Resting facing hay trough in courtyard shed!
          : Math.atan2(_dir.x * travelDir, _dir.z * travelDir);
      ox.root.rotation.y = targetOxYaw;
      oxWalking = Math.abs(goal - oxJourney) > 0.002;

      // Keep wooden plow parked neatly at the South farmland furrow entry (-8.8, 0.09, 31.6)
      woodenPlow.position.set(-8.8, 0.09, 31.6);
      woodenPlow.rotation.y = Math.PI * 0.5;

      if (oxJourney <= 0.002) {
        // Resting at home inside Siheyuan hitching shed
        farmerPosX = 10.65;
        farmerPosY = 0.08;
        farmerPosZ = 11.75;
        farmerYaw = 0.35;

        // Ox lowers head gently to munch hay in trough
        ox.headPivot.rotation.x = 0.42 + Math.sin(elapsedSec * 2.1) * 0.09;
        ox.headPivot.rotation.y = Math.sin(elapsedSec * 0.9) * 0.08;
        leadRope.visible = false;

        oxFarmer.torso.rotation.x = 0.04;
        oxFarmer.rightArm.rotation.x = -0.3;
        oxFarmer.leftArm.rotation.x = -0.55;
        oxFarmer.leftForearm.rotation.x = -0.45;
      } else {
        // Farmer walks ~1.35m ahead of ox holding lead rope
        const farmerU = THREE.MathUtils.clamp(oxJourney + leadSideSign * 0.075, 0, 1);
        sampleOxPath(farmerU, _vB, _dir);
        farmerPosX = _vB.x + 0.22;
        farmerPosY = _vB.y;
        farmerPosZ = _vB.z;
        farmerYaw = Math.atan2(_dir.x * travelDir, _dir.z * travelDir);

        ox.headPivot.rotation.x = Math.sin(elapsedSec * 2.6) * 0.06;
        ox.headPivot.rotation.y = 0;

        // Farmer holds lead rope behind with right arm, lantern forward with left arm
        oxFarmer.torso.rotation.x = 0.08;
        oxFarmer.rightArm.rotation.x = 0.32;
        oxFarmer.rightArm.rotation.z = -0.18;
        oxFarmer.rightForearm.rotation.x = -0.45;
        oxFarmer.leftArm.rotation.x = -0.68;
        oxFarmer.leftForearm.rotation.x = -0.35;
        leadRope.visible = true;
      }
    }

    oxFarmer.root.position.set(farmerPosX, farmerPosY, farmerPosZ);
    oxFarmer.root.rotation.y = farmerYaw;

    // Ox & Farmer stride animations
    if (oxWalking) {
      const stride = elapsedSec * 4.4;
      const sA = Math.sin(stride) * 0.42;
      const sB = Math.sin(stride + Math.PI) * 0.42;
      ox.frontLeftLeg.rotation.x = sA;
      ox.backRightLeg.rotation.x = sA * 0.92;
      ox.frontRightLeg.rotation.x = sB;
      ox.backLeftLeg.rotation.x = sB * 0.92;
      ox.bodyGroup.position.y = 0.92 + Math.abs(Math.sin(stride)) * 0.025;

      const fStride = elapsedSec * 4.6;
      const fStep = Math.sin(fStride) * 0.48;
      oxFarmer.leftLeg.rotation.x = fStep;
      oxFarmer.rightLeg.rotation.x = -fStep;
      oxFarmer.hips.position.y = 0.84 + Math.abs(Math.sin(fStride)) * 0.03;
    } else {
      ox.frontLeftLeg.rotation.x = 0;
      ox.frontRightLeg.rotation.x = 0;
      ox.backLeftLeg.rotation.x = 0;
      ox.backRightLeg.rotation.x = 0;
      ox.bodyGroup.position.y = 0.92;
      oxFarmer.leftLeg.rotation.x = 0;
      oxFarmer.rightLeg.rotation.x = 0;
      oxFarmer.hips.position.y = 0.84;
    }
    ox.tailPivot.rotation.z = Math.sin(elapsedSec * 2.4) * 0.24;

    // Update dynamic lead rope mesh between farmer right hand & ox nose ring
    if (leadRope.visible && (oxWalking || !leadRopeInit)) {
      leadRopeInit = true;
      ox.root.updateMatrixWorld(true);
      oxFarmer.root.updateMatrixWorld(true);
      ox.noseAnchor.getWorldPosition(_vA);
      farmerHandAnchor.getWorldPosition(_vB);
      _mid.addVectors(_vA, _vB).multiplyScalar(0.5);
      _dir.subVectors(_vB, _vA);
      const len = _dir.length();
      if (len > 0.02) {
        _dir.divideScalar(len);
        _quat.setFromUnitVectors(_up, _dir);
        leadRope.position.copy(_mid);
        leadRope.quaternion.copy(_quat);
        leadRope.scale.set(1, len, 1);
      }
    }

    // ---------------------------------------------------------------------
    // B. TWO ADDITIONAL FIELD WORKERS (Daytime Plot A <-> Night Siheyuan)
    // ---------------------------------------------------------------------
    const workerSpeed = 0.11;
    if (goal === 1) {
      workersJourney = Math.min(1, workersJourney + workerSpeed * dt);
    } else {
      workersJourney = Math.max(0, workersJourney - workerSpeed * dt);
    }
    const workersWalking = Math.abs(goal - workersJourney) > 0.002;
    const wDirSign = goal === 1 ? 1 : -1;

    // ---------------------------------------------------------------------
    // B2. CROP GROWTH, GOLDEN RIPENING & REAPING HARVEST LOOP
    // ---------------------------------------------------------------------
    if (harvestBoostNonce > lastBoostNonce) {
      lastBoostNonce = harvestBoostNonce;
      cropGrowth = 1.0;
      if (!isHarvesting) {
        isHarvesting = true;
        harvestProgress = 0;
      }
    }

    if (goal === 1) {
      if (!isHarvesting) {
        const growthRate = workersJourney > 0.65 || oxJourney > 0.65 ? 0.045 : 0.016;
        cropGrowth = Math.min(1.0, cropGrowth + dt * growthRate);
        if (cropGrowth >= 1.0) {
          isHarvesting = true;
          harvestProgress = 0;
        }
      } else {
        harvestProgress = Math.min(1.0, harvestProgress + dt / 5.2);
        if (harvestProgress >= 1.0) {
          isHarvesting = false;
          cropGrowth = 0.12;
          harvestProgress = 0;
          harvestCount += 1;
          const yieldJin = 120 + ((harvestCount * 17) % 36);
          totalGrainHarvested += yieldJin;

          const visibleSacks = Math.min(grainSacks.length, 2 + harvestCount * 2);
          for (let si = 0; si < grainSacks.length; si++) {
            grainSacks[si].visible = si < visibleSacks;
          }
          const visibleBaskets = Math.min(harvestBaskets.length, harvestCount);
          for (let bi = 0; bi < harvestBaskets.length; bi++) {
            harvestBaskets[bi].visible = bi < visibleBaskets;
          }
          const trayScale = Math.min(1.45, 0.45 + harvestCount * 0.22);
          for (let ti = 0; ti < sunTrayGrainMeshes.length; ti++) {
            sunTrayGrainMeshes[ti].scale.set(
              Math.min(1.12, 0.85 + harvestCount * 0.06),
              trayScale,
              Math.min(1.12, 0.85 + harvestCount * 0.06),
            );
          }
          harvestSparkTimer = 1.65;
          onHarvest?.({ harvestCount, yieldJin, totalGrainHarvested });
        }
      }
    }

    if (isHarvesting || Math.abs(cropGrowth - lastVisualGrowth) >= 0.015) {
      lastVisualGrowth = cropGrowth;
      refreshCropVisuals(cropGrowth, isHarvesting, harvestProgress);
    }

    // Update celebration harvest sparkles above the grain sacks
    if (harvestSparkTimer > 0) {
      harvestSparkTimer = Math.max(0, harvestSparkTimer - dt);
      harvestSparkInst.visible = harvestSparkTimer > 0.01;
      if (harvestSparkInst.visible) {
        const u = 1 - harvestSparkTimer / 1.65;
        sparkMat.opacity = 0.92 * Math.sin(u * Math.PI);
        for (let p = 0; p < HARVEST_SPARK_COUNT; p++) {
          const ang = (p / HARVEST_SPARK_COUNT) * Math.PI * 2 + u * 2.2;
          const rad = 0.45 + u * 1.15;
          dummy.position.set(
            0.35 + Math.cos(ang) * rad,
            0.35 + u * 1.9 + (p % 3) * 0.22,
            Math.sin(ang) * rad,
          );
          dummy.rotation.set(u * 4 + p, u * 3, 0);
          dummy.scale.setScalar(1.1 - u * 0.6);
          dummy.updateMatrix();
          harvestSparkInst.setMatrixAt(p, dummy.matrix);
        }
        harvestSparkInst.instanceMatrix.needsUpdate = true;
      }
    } else if (harvestSparkInst.visible) {
      harvestSparkInst.visible = false;
    }

    hoeGroup.visible = !isHarvesting;
    sickleGroup.visible = isHarvesting;
    basketGrainMesh.visible = isHarvesting;

    // Worker 1: Hoeing OR Reaping with sickle in South Farmland
    sampleHoePath(workersJourney, _vA, _dir);
    if (isHarvesting && workersJourney >= 0.999) {
      const sweepX = THREE.MathUtils.lerp(-10.5, 10.5, harvestProgress);
      hoeWorker.root.position.set(sweepX, 0.08, 32.3);
      hoeWorker.root.rotation.y = Math.PI * 0.5;
      const reapWave = Math.sin(elapsedSec * 5.2);
      hoeWorker.leftLeg.rotation.x = Math.sin(elapsedSec * 3.6) * 0.28;
      hoeWorker.rightLeg.rotation.x = -Math.sin(elapsedSec * 3.6) * 0.28;
      hoeWorker.torso.rotation.x = 0.42 + reapWave * 0.14;
      hoeWorker.rightArm.rotation.x = -0.92 + reapWave * 0.52;
      hoeWorker.leftArm.rotation.x = -0.78;
    } else {
      hoeWorker.root.position.copy(_vA);
      if (workersWalking) {
        hoeWorker.root.rotation.y = Math.atan2(_dir.x * wDirSign, _dir.z * wDirSign);
        const wStep = Math.sin(elapsedSec * 4.8) * 0.45;
        hoeWorker.leftLeg.rotation.x = wStep;
        hoeWorker.rightLeg.rotation.x = -wStep;
        hoeWorker.hips.position.y = 0.84 + Math.abs(Math.sin(elapsedSec * 4.8)) * 0.03;
        hoeWorker.torso.rotation.x = 0.08;
        hoeWorker.rightArm.rotation.x = -0.35;
        hoeWorker.leftArm.rotation.x = 0.25 * Math.sin(elapsedSec * 4.8);
      } else if (workersJourney >= 0.999) {
        // Actively hoeing soil rows!
        hoeWorker.root.rotation.y = 0.4;
        hoeWorker.leftLeg.rotation.x = -0.15;
        hoeWorker.rightLeg.rotation.x = 0.15;
        const hoeWave = Math.sin(elapsedSec * 3.2);
        hoeWorker.torso.rotation.x = 0.34 + hoeWave * 0.18;
        hoeWorker.rightArm.rotation.x = -0.85 + hoeWave * 0.48;
        hoeWorker.leftArm.rotation.x = -0.75 + hoeWave * 0.42;
      } else {
        // Resting inside outer courtyard at night
        hoeWorker.root.rotation.y = Math.PI * 0.15;
        hoeWorker.leftLeg.rotation.x = 0;
        hoeWorker.rightLeg.rotation.x = 0;
        hoeWorker.torso.rotation.x = 0.04;
        hoeWorker.rightArm.rotation.x = -0.15;
        hoeWorker.leftArm.rotation.x = -0.15;
      }
    }

    // Worker 2: Tending green crops OR Hauling harvested grain sheaves toward depot
    sampleTendPath(workersJourney, _vA, _dir);
    if (isHarvesting && workersJourney >= 0.999) {
      const haulX = THREE.MathUtils.lerp(4.0, 12.6, Math.sin(harvestProgress * Math.PI * 0.5));
      tendWorker.root.position.set(haulX, 0.08, 31.35);
      tendWorker.root.rotation.y = Math.PI * 0.5;
      const wStep = Math.sin(elapsedSec * 5.2) * 0.42;
      tendWorker.leftLeg.rotation.x = wStep;
      tendWorker.rightLeg.rotation.x = -wStep;
      tendWorker.hips.position.y = 0.84 + Math.abs(Math.sin(elapsedSec * 5.2)) * 0.03;
      tendWorker.torso.rotation.x = 0.14;
      tendWorker.leftArm.rotation.x = -0.75;
      tendWorker.rightArm.rotation.x = -0.58;
    } else {
      tendWorker.root.position.copy(_vA);
      if (workersWalking) {
        tendWorker.root.rotation.y = Math.atan2(_dir.x * wDirSign, _dir.z * wDirSign);
        const wStep = Math.sin(elapsedSec * 4.6 + 0.8) * 0.44;
        tendWorker.leftLeg.rotation.x = wStep;
        tendWorker.rightLeg.rotation.x = -wStep;
        tendWorker.hips.position.y = 0.84 + Math.abs(Math.sin(elapsedSec * 4.6 + 0.8)) * 0.03;
        tendWorker.torso.rotation.x = 0.06;
        tendWorker.leftArm.rotation.x = -0.45;
        tendWorker.rightArm.rotation.x = 0.22 * Math.sin(elapsedSec * 4.6);
      } else if (workersJourney >= 0.999) {
        tendWorker.root.rotation.y = -0.6;
        tendWorker.leftLeg.rotation.x = 0;
        tendWorker.rightLeg.rotation.x = 0;
        const tendWave = Math.sin(elapsedSec * 2.4);
        tendWorker.torso.rotation.x = 0.38 + tendWave * 0.12;
        tendWorker.rightArm.rotation.x = -0.92 + tendWave * 0.26;
        tendWorker.leftArm.rotation.x = -0.58;
      } else {
        tendWorker.root.rotation.y = -Math.PI * 0.2;
        tendWorker.leftLeg.rotation.x = 0;
        tendWorker.rightLeg.rotation.x = 0;
        tendWorker.torso.rotation.x = 0.02;
        tendWorker.rightArm.rotation.x = -0.12;
        tendWorker.leftArm.rotation.x = -0.35;
      }
    }

    // ---------------------------------------------------------------------
    // C. PROGRESSIVE ARTILLERY BOMBARDMENT OF THE MID-FARMLAND TRENCH
    // Slowly shells the 6 zig-zag trench segments from intact -> tattered ruin!
    // ---------------------------------------------------------------------
    let totalDamage = 0;
    for (let s = 0; s < trenchSegments.length; s++) {
      totalDamage += trenchSegments[s].targetDamage;
    }
    const allRuined = totalDamage >= trenchSegments.length * 0.98;

    nextShellTimer -= dt;
    if (nextShellTimer <= 0) {
      // Launch an arcing shell from the south enemy lines into the least-damaged trench segment
      let freeShell: (typeof trenchShells)[number] | null = null;
      for (let i = 0; i < trenchShells.length; i++) {
        if (!trenchShells[i].active) {
          freeShell = trenchShells[i];
          break;
        }
      }
      if (freeShell) {
        let pickIdx = Math.floor(tRand() * trenchSegments.length);
        if (!allRuined) {
          // Prefer segments not yet completely battered so the whole trench gets chewed apart evenly
          let lowest = 2;
          for (let s = 0; s < trenchSegments.length; s++) {
            const jittered = trenchSegments[s].targetDamage + tRand() * 0.22;
            if (jittered < lowest) {
              lowest = jittered;
              pickIdx = s;
            }
          }
        }
        const seg = trenchSegments[pickIdx];
        freeShell.active = true;
        freeShell.age = 0;
        freeShell.dur = 1.28 + tRand() * 0.36;
        freeShell.startX = seg.midX + (tRand() - 0.5) * 9.0;
        freeShell.startY = 2.4;
        freeShell.startZ = 45.5 + tRand() * 3.0;
        freeShell.endX = seg.midX + (tRand() - 0.5) * (seg.length * 0.62);
        freeShell.endZ = seg.midZ + (tRand() - 0.5) * 1.1;
        freeShell.peakY = 8.4 + tRand() * 2.8;
        freeShell.segIdx = pickIdx;
        freeShell.mesh.visible = true;
      }
      nextShellTimer = combatActive
        ? 1.9 + tRand() * 1.3
        : allRuined
          ? 6.2 + tRand() * 2.8
          : 3.6 + tRand() * 1.8;
    }

    // Advance incoming shells along parabolic trajectory
    for (let i = 0; i < trenchShells.length; i++) {
      const sh = trenchShells[i];
      if (!sh.active) continue;
      sh.age += dt;
      const u = sh.age / sh.dur;
      if (u >= 1) {
        sh.active = false;
        sh.mesh.visible = false;
        triggerTrenchExplosion(sh.endX, sh.endZ, sh.segIdx);
        if (combatActive) {
          onTrenchBlast?.();
        }
        continue;
      }
      const x = THREE.MathUtils.lerp(sh.startX, sh.endX, u);
      const z = THREE.MathUtils.lerp(sh.startZ, sh.endZ, u);
      const y = THREE.MathUtils.lerp(sh.startY, 0.14, u) + 4 * sh.peakY * u * (1 - u);
      sh.mesh.position.set(x, y, z);
      const slopeY = (0.14 - sh.startY) + 4 * sh.peakY * (1 - 2 * u);
      sh.mesh.rotation.x = Math.atan2(sh.endZ - sh.startZ, slopeY);
    }

    // Advance explosion fireballs, shockwave rings & blast clouds
    for (let i = 0; i < trenchBlasts.length; i++) {
      const bl = trenchBlasts[i];
      if (!bl.active) continue;
      bl.age += dt;
      const u = bl.age / bl.dur;
      if (u >= 1) {
        bl.active = false;
        bl.fire.visible = false;
        bl.ring.visible = false;
        bl.smoke.visible = false;
        continue;
      }
      const fMat = bl.fire.material as THREE.MeshBasicMaterial;
      const rMat = bl.ring.material as THREE.MeshBasicMaterial;
      const sMat = bl.smoke.material as THREE.MeshBasicMaterial;
      if (u < 0.42) {
        const fu = u / 0.42;
        bl.fire.visible = true;
        bl.fire.scale.setScalar(0.55 + Math.sin(fu * Math.PI * 0.72) * 1.55);
        fMat.opacity = 0.92 * (1 - fu);
      } else {
        bl.fire.visible = false;
      }
      if (u < 0.56) {
        const ru = u / 0.56;
        bl.ring.visible = true;
        bl.ring.scale.setScalar(0.65 + ru * 3.1);
        rMat.opacity = 0.82 * (1 - ru);
      } else {
        bl.ring.visible = false;
      }
      bl.smoke.position.y = 0.65 + u * 2.9;
      bl.smoke.scale.setScalar(0.85 + u * 1.95);
      sMat.opacity = 0.62 * (1 - u * u);
    }

    // Advance flying dirt clods & wood splinters
    for (let i = 0; i < trenchDebris.length; i++) {
      const db = trenchDebris[i];
      if (!db.active) continue;
      db.age += dt;
      if (db.age >= db.dur) {
        db.active = false;
        db.mesh.visible = false;
        continue;
      }
      db.vy -= 14.5 * dt;
      db.x += db.vx * dt;
      db.y += db.vy * dt;
      db.z += db.vz * dt;
      if (db.y < 0.12) {
        db.y = 0.12;
        db.vx *= 0.45;
        db.vz *= 0.45;
        db.vy = 0;
      }
      db.mesh.position.set(db.x, db.y, db.z);
      db.mesh.rotation.x += db.rx * dt;
      db.mesh.rotation.z += db.rz * dt;
    }

    // Smoothly deform each trench segment according to its progressive bombardment damage (0 -> 1)
    const emberPulse = 0.72 + Math.sin(elapsedSec * 5.2) * 0.25;
    emberMat.opacity = emberPulse;
    for (let s = 0; s < trenchSegments.length; s++) {
      const seg = trenchSegments[s];
      if (Math.abs(seg.targetDamage - seg.damage) > 0.0005) {
        seg.damage = THREE.MathUtils.damp(seg.damage, seg.targetDamage, 3.2, dt);
      } else {
        seg.damage = seg.targetDamage;
      }
      const d = seg.damage;

      // Collapse & flatten earth berms as craters chew through the parapets
      seg.southBerm.scale.set(1, Math.max(0.36, 1 - d * 0.62), 1 + d * 0.35);
      seg.southBerm.position.y = 0.22 * seg.southBerm.scale.y;
      seg.northBerm.scale.set(1, Math.max(0.38, 0.86 - d * 0.48), 0.92 + d * 0.28);
      seg.northBerm.position.y = 0.22 * seg.northBerm.scale.y;

      // Swap intact batched proxy for per-piece destruction meshes once shell damage exceeds 0.11
      const showBrokenPieces = d >= 0.11;
      seg.intactProxy.visible = !showBrokenPieces;
      seg.piecesGroup.visible = showBrokenPieces;
      if (showBrokenPieces) {
        // Tilt, scatter & shatter sandbags, revetment timber, duckboards & barbed wire
        for (let p = 0; p < seg.pieces.length; p++) {
          const pc = seg.pieces[p];
          if (d >= pc.vanishAfter) {
            pc.mesh.visible = false;
            continue;
          }
          pc.mesh.visible = true;
          const localDmg = THREE.MathUtils.clamp((d - pc.threshold) / 0.42, 0, 1);
          pc.mesh.position.set(
            pc.basePos.x + pc.scatterX * localDmg,
            Math.max(0.06, pc.basePos.y + pc.scatterY * localDmg),
            pc.basePos.z + pc.scatterZ * localDmg,
          );
          pc.mesh.rotation.set(
            pc.baseRot.x + pc.tiltX * localDmg,
            pc.baseRot.y + pc.scatterX * localDmg,
            pc.baseRot.z + pc.tiltZ * localDmg,
          );
        }
      }

      // Grow jagged blackened craters + smoldering embers
      for (let c = 0; c < seg.craters.length; c++) {
        const cr = seg.craters[c];
        const cAmt = THREE.MathUtils.clamp((d - cr.threshold) / 0.32, 0, 1);
        if (cAmt <= 0.01) {
          cr.group.visible = false;
        } else {
          cr.group.visible = true;
          cr.group.scale.setScalar(cAmt * cr.maxScale);
          cr.ember.visible = d > cr.threshold + 0.1;
          cr.ember.scale.setScalar(0.75 + Math.sin(elapsedSec * 4.5 + s + c) * 0.25);
        }
      }

      // Reveal splintered charred beams & collapsed mud rubble
      for (let w = 0; w < seg.wreckage.length; w++) {
        const wk = seg.wreckage[w];
        const wAmt = THREE.MathUtils.clamp((d - wk.threshold) / 0.28, 0, 1);
        if (wAmt <= 0.01) {
          wk.mesh.visible = false;
        } else {
          wk.mesh.visible = true;
          wk.mesh.scale.setScalar(wAmt * wk.targetScale);
        }
      }
    }

    // Persistent drifting battle smoke rising lazily from battered trench craters
    for (let w = 0; w < trenchSmokeWisps.length; w++) {
      const sw = trenchSmokeWisps[w];
      const seg = trenchSegments[sw.segIdx];
      if (!seg || seg.damage < 0.28) {
        sw.mesh.visible = false;
        continue;
      }
      const smokeStrength = THREE.MathUtils.clamp((seg.damage - 0.28) / 0.55, 0, 1);
      const cycle = (elapsedSec * 0.24 + sw.phase) % 1;
      sw.mesh.visible = true;
      sw.mesh.position.set(
        seg.midX + sw.offX + Math.sin(elapsedSec * 0.8 + w) * 0.35 + cycle * 0.65,
        0.28 + cycle * 2.65,
        seg.midZ + sw.offZ + Math.cos(elapsedSec * 0.7 + w) * 0.25,
      );
      sw.mesh.scale.setScalar(0.32 + cycle * 1.15);
      sw.mat.opacity = smokeStrength * 0.34 * Math.sin(cycle * Math.PI);
    }
  };

  return {
    group,
    update,
    getStatus: () => ({
      cropGrowthPct: Math.round(THREE.MathUtils.clamp(cropGrowth, 0, 1) * 100),
      isHarvesting,
      harvestCount,
      totalGrainHarvested,
    }),
    postOptimizeMerge: () => {
      mergeStaticMeshesByMaterial(moatGroup, {
        skip: moatSkip,
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(harvestDepotGroup, {
        skip: harvestDepotSkip,
        bakeFlatColors: true,
        trackGeo,
      });
      for (let s = 0; s < trenchSegments.length; s++) {
        mergeStaticMeshesByMaterial(trenchSegments[s].intactProxy, {
          freezeMatrices: true,
          bakeFlatColors: true,
          trackGeo,
        });
      }
      mergeStaticMeshesByMaterial(group, {
        skip: farmlandGroupSkip,
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
    },
    syncDynamicMatrices: () => {
      ox.root.updateMatrixWorld(true);
      oxFarmer.root.updateMatrixWorld(true);
      hoeWorker.root.updateMatrixWorld(true);
      tendWorker.root.updateMatrixWorld(true);
      woodenPlow.updateMatrixWorld(false);
      if (leadRope.visible) leadRope.updateMatrixWorld(false);
      for (let r = 0; r < moatRipples.length; r++) {
        moatRipples[r].mesh.updateMatrixWorld(false);
      }
      if (harvestSparkInst.visible) {
        harvestSparkInst.updateMatrixWorld(false);
      }
      for (let i = 0; i < sunTrayGrainMeshes.length; i++) {
        sunTrayGrainMeshes[i].updateMatrixWorld(false);
      }
      for (let i = 0; i < grainSacks.length; i++) {
        if (grainSacks[i].visible) grainSacks[i].updateMatrixWorld(false);
      }
      for (let i = 0; i < harvestBaskets.length; i++) {
        if (harvestBaskets[i].visible) harvestBaskets[i].updateMatrixWorld(true);
      }
      for (let i = 0; i < trenchShells.length; i++) {
        if (trenchShells[i].active) trenchShells[i].mesh.updateMatrixWorld(false);
      }
      for (let i = 0; i < trenchBlasts.length; i++) {
        const bl = trenchBlasts[i];
        if (!bl.active) continue;
        if (bl.fire.visible) bl.fire.updateMatrixWorld(false);
        if (bl.ring.visible) bl.ring.updateMatrixWorld(false);
        bl.smoke.updateMatrixWorld(false);
      }
      for (let i = 0; i < trenchDebris.length; i++) {
        if (trenchDebris[i].active) trenchDebris[i].mesh.updateMatrixWorld(false);
      }
      for (let i = 0; i < trenchSmokeWisps.length; i++) {
        if (trenchSmokeWisps[i].mesh.visible) trenchSmokeWisps[i].mesh.updateMatrixWorld(false);
      }
      for (let s = 0; s < trenchSegments.length; s++) {
        const seg = trenchSegments[s];
        if (seg.damage > 0.05) {
          seg.southBerm.updateMatrixWorld(false);
          seg.northBerm.updateMatrixWorld(false);
          seg.piecesGroup.updateMatrixWorld(true);
          for (let c = 0; c < seg.craters.length; c++) {
            if (seg.craters[c].group.visible) seg.craters[c].group.updateMatrixWorld(true);
          }
          for (let w = 0; w < seg.wreckage.length; w++) {
            if (seg.wreckage[w].mesh.visible) seg.wreckage[w].mesh.updateMatrixWorld(false);
          }
        }
      }
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      localMaterials.forEach((m) => m.dispose());
    },
  };
}
