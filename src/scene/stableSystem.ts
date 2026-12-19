import * as THREE from 'three';
import { buildSiteWorkLantern, createCraftsman } from './constructionCrew';
import { SiheyuanMaterials } from './materials';
import { mergeStaticMeshesByMaterial, optimizeCraftsmanRig } from './meshOptimizer';

export interface StableSystemHandle {
  group: THREE.Group;
  postOptimizeMerge: () => void;
  update: (
    elapsedSec: number,
    deltaSec: number,
    timeCurrent: number,
    isRaining?: boolean,
    isOnFire?: boolean,
  ) => void;
  dispose: () => void;
}

interface HorseRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  neckPivot: THREE.Group;
  tailPivot: THREE.Group;
  frontLeftLeg: THREE.Group;
  frontRightLeg: THREE.Group;
  backLeftLeg: THREE.Group;
  backRightLeg: THREE.Group;
}

/**
 * Composite 3D Horse (駿馬) grounded at Y=0 facing +Z.
 */
function buildHorse(
  coatMat: THREE.Material,
  maneMat: THREE.Material,
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): HorseRig {
  const root = new THREE.Group();

  // Contact shadow
  const csGeo = trackGeo(new THREE.PlaneGeometry(1.15, 2.05));
  csGeo.rotateX(-Math.PI / 2);
  const cs = new THREE.Mesh(csGeo, mats.contactShadow);
  cs.position.y = 0.02;
  root.add(cs);

  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = 1.04;
  root.add(bodyGroup);

  // Sleek barrel torso
  const torsoGeo = trackGeo(new THREE.CapsuleGeometry(0.28, 0.88, 6, 12));
  torsoGeo.rotateX(Math.PI / 2);
  torsoGeo.scale(0.88, 1.02, 1.0);
  const torso = new THREE.Mesh(torsoGeo, coatMat);
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyGroup.add(torso);

  // Traditional leather saddle blanket & wooden saddle pommel
  const blanketGeo = trackGeo(new THREE.BoxGeometry(0.52, 0.08, 0.52));
  const blanket = new THREE.Mesh(blanketGeo, mats.lanternSilk);
  blanket.position.set(0, 0.25, 0.02);
  bodyGroup.add(blanket);

  const saddleGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.09, 0.36));
  const saddle = new THREE.Mesh(saddleGeo, mats.darkTimber);
  saddle.position.set(0, 0.3, 0.02);
  bodyGroup.add(saddle);

  // Arched Neck & Head Pivot
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, 0.14, 0.52);
  bodyGroup.add(neckPivot);

  const neckGeo = trackGeo(new THREE.CylinderGeometry(0.12, 0.2, 0.58, 9));
  neckGeo.rotateX(Math.PI * 0.24);
  const neck = new THREE.Mesh(neckGeo, coatMat);
  neck.position.set(0, 0.22, 0.14);
  neck.castShadow = true;
  neckPivot.add(neck);

  // Flowing neck mane ridge
  const maneGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.48, 0.12));
  maneGeo.rotateX(Math.PI * 0.24);
  const mane = new THREE.Mesh(maneGeo, maneMat);
  mane.position.set(0, 0.28, 0.05);
  neckPivot.add(mane);

  // Tapered Horse Head & Muzzle
  const headGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.2, 0.36));
  const head = new THREE.Mesh(headGeo, coatMat);
  head.position.set(0, 0.46, 0.36);
  head.rotation.x = 0.45;
  head.castShadow = true;
  neckPivot.add(head);

  const muzzleGeo = trackGeo(new THREE.BoxGeometry(0.13, 0.13, 0.18));
  const muzzle = new THREE.Mesh(muzzleGeo, coatMat);
  muzzle.position.set(0, 0.36, 0.54);
  muzzle.rotation.x = 0.45;
  neckPivot.add(muzzle);

  // Upright Pointed Ears
  const earGeo = trackGeo(new THREE.ConeGeometry(0.032, 0.12, 5));
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(earGeo, coatMat);
    ear.position.set(sx * 0.065, 0.6, 0.26);
    ear.rotation.x = 0.18;
    neckPivot.add(ear);
  }

  // 4 Articulated Legs
  const upperLegGeo = trackGeo(new THREE.CylinderGeometry(0.065, 0.052, 0.46, 7));
  const lowerLegGeo = trackGeo(new THREE.CylinderGeometry(0.048, 0.04, 0.44, 7));
  const hoofGeo = trackGeo(new THREE.CylinderGeometry(0.048, 0.056, 0.08, 7));

  const makeHorseLeg = (lx: number, lz: number): THREE.Group => {
    const legPivot = new THREE.Group();
    legPivot.position.set(lx, 0.92, lz);

    const upper = new THREE.Mesh(upperLegGeo, coatMat);
    upper.position.y = -0.22;
    upper.castShadow = true;
    legPivot.add(upper);

    const lower = new THREE.Mesh(lowerLegGeo, coatMat);
    lower.position.y = -0.64;
    lower.castShadow = true;
    legPivot.add(lower);

    const hoof = new THREE.Mesh(hoofGeo, mats.oxHoof);
    hoof.position.y = -0.88;
    legPivot.add(hoof);

    root.add(legPivot);
    return legPivot;
  };

  const frontLeftLeg = makeHorseLeg(-0.16, 0.46);
  const frontRightLeg = makeHorseLeg(0.16, 0.46);
  const backLeftLeg = makeHorseLeg(-0.16, -0.46);
  const backRightLeg = makeHorseLeg(0.16, -0.46);

  // Flowing Tail Pivot
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.14, -0.62);
  bodyGroup.add(tailPivot);

  const tailGeo = trackGeo(new THREE.ConeGeometry(0.075, 0.72, 7));
  const tail = new THREE.Mesh(tailGeo, maneMat);
  tail.position.set(0, -0.34, -0.06);
  tail.rotation.x = Math.PI - 0.16;
  tailPivot.add(tail);

  return {
    root,
    bodyGroup,
    neckPivot,
    tailPivot,
    frontLeftLeg,
    frontRightLeg,
    backLeftLeg,
    backRightLeg,
  };
}

export function buildStableSystem(
  mats: SiheyuanMaterials,
  _isSoftwareGl: boolean,
): StableSystemHandle {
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

  // Coat & mane materials for 3 distinct horses
  const chestnutCoat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x7d3a20, roughness: 0.68, metalness: 0.04 }),
  );
  const whiteCoat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xe6e0d4, roughness: 0.66, metalness: 0.02 }),
  );
  const bayCoat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x2c221d, roughness: 0.62, metalness: 0.05 }),
  );
  const darkMane = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 0.9, metalness: 0 }),
  );
  const silverMane = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xc9c2b6, roughness: 0.86, metalness: 0 }),
  );

  // =========================================================================
  // 1. EXTERIOR HORSE STABLE & PADDOCK (門外東側馬廄與跑馬圍欄, X=21.6, Z=29.2)
  // =========================================================================
  const stableCompound = new THREE.Group();
  stableCompound.position.set(21.6, 0, 29.2);
  group.add(stableCompound);

  // Gravel paddock ground pad
  const padGeo = trackGeo(new THREE.BoxGeometry(7.6, 0.05, 6.8));
  const pad = new THREE.Mesh(padGeo, mats.hutongGround);
  pad.position.set(-1.3, 0.025, 0);
  pad.receiveShadow = true;
  stableCompound.add(pad);

  // Connecting lane spur from Plot B corner toward paddock gate
  const spurGeo = trackGeo(new THREE.BoxGeometry(2.0, 0.032, 4.6));
  const spur = new THREE.Mesh(spurGeo, mats.flagstone);
  spur.position.set(17.1, 0.015, 25.0);
  spur.rotation.y = -0.35;
  spur.receiveShadow = true;
  group.add(spur);

  // 3-Stall Open-Front Timber Barn facing West (-X) along X = +1.0
  const barnGroup = new THREE.Group();
  barnGroup.position.set(1.1, 0.04, 0);
  stableCompound.add(barnGroup);

  // Timber deck floor + straw bedding
  const deckGeo = trackGeo(new THREE.BoxGeometry(2.8, 0.08, 6.2));
  const deck = new THREE.Mesh(deckGeo, mats.darkTimber);
  deck.position.y = 0.04;
  deck.receiveShadow = true;
  barnGroup.add(deck);

  const strawBedGeo = trackGeo(new THREE.BoxGeometry(2.2, 0.06, 1.55));
  for (const sz of [-1.95, 0, 1.95]) {
    const bed = new THREE.Mesh(strawBedGeo, mats.hayStraw);
    bed.position.set(0.1, 0.1, sz);
    barnGroup.add(bed);
  }

  // Brick back wall (East side) & gable end walls
  const backWallGeo = trackGeo(new THREE.BoxGeometry(0.24, 2.55, 6.2));
  const backWall = new THREE.Mesh(backWallGeo, mats.greyBrick);
  backWall.position.set(1.28, 1.32, 0);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  barnGroup.add(backWall);

  const endWallGeo = trackGeo(new THREE.BoxGeometry(2.6, 2.55, 0.24));
  for (const ez of [-2.98, 2.98]) {
    const ew = new THREE.Mesh(endWallGeo, mats.greyBrick);
    ew.position.set(0, 1.32, ez);
    ew.castShadow = true;
    ew.receiveShadow = true;
    barnGroup.add(ew);
  }

  // Front Vermilion / Pine Stall Pillars & Interior Stall Dividers
  const postGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.09, 2.65, 8));
  for (const pz of [-2.95, -0.98, 0.98, 2.95]) {
    const post = new THREE.Mesh(postGeo, mats.rawPineTimber);
    post.position.set(-1.25, 1.36, pz);
    post.castShadow = true;
    barnGroup.add(post);
  }

  const divGeo = trackGeo(new THREE.BoxGeometry(1.9, 1.15, 0.09));
  for (const dz of [-0.98, 0.98]) {
    const div = new THREE.Mesh(divGeo, mats.darkTimber);
    div.position.set(0.18, 0.65, dz);
    div.castShadow = true;
    barnGroup.add(div);
  }

  // Front Eave Beam
  const beamGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.18, 6.2));
  const frontBeam = new THREE.Mesh(beamGeo, mats.darkTimber);
  frontBeam.position.set(-1.25, 2.68, 0);
  barnGroup.add(frontBeam);

  // Sloped Grey-Tile Stable Roof (單坡挑檐灰瓦頂)
  const roofGeo = trackGeo(new THREE.BoxGeometry(3.45, 0.14, 6.6));
  const roof = new THREE.Mesh(roofGeo, mats.roofTile);
  roof.position.set(0.05, 2.92, 0);
  roof.rotation.z = 0.22;
  roof.castShadow = true;
  roof.receiveShadow = true;
  barnGroup.add(roof);

  const ridgeGeo = trackGeo(new THREE.BoxGeometry(0.2, 0.16, 6.65));
  const ridge = new THREE.Mesh(ridgeGeo, mats.roofRidge);
  ridge.position.set(1.42, 3.3, 0);
  barnGroup.add(ridge);

  // Stable Hanging Lantern
  const stableLantern = buildSiteWorkLantern(mats, trackGeo);
  stableLantern.position.set(-1.35, 2.42, 0);
  barnGroup.add(stableLantern);

  // Hay Loft Bales beside barn
  const baleGeo = trackGeo(new THREE.BoxGeometry(0.85, 0.52, 0.62));
  for (let i = 0; i < 3; i++) {
    const bale = new THREE.Mesh(baleGeo, mats.hayStraw);
    bale.position.set(-0.75, 0.34 + (i === 2 ? 0.5 : 0), -2.55 + (i % 2) * 0.64);
    bale.castShadow = true;
    barnGroup.add(bale);
  }

  // Split-Rail Paddock Fence enclosing West/North/South courtyard
  const fPostGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.065, 1.05, 6));
  const fRailGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.08, 1.0));
  const addFenceSegment = (x1: number, z1: number, x2: number, z2: number) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    const steps = Math.max(1, Math.round(len / 1.4));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const fp = new THREE.Mesh(fPostGeo, mats.rawPineTimber);
      fp.position.set(THREE.MathUtils.lerp(x1, x2, t), 0.52, THREE.MathUtils.lerp(z1, z2, t));
      fp.castShadow = true;
      stableCompound.add(fp);
    }
    for (const ry of [0.42, 0.82]) {
      const rail = new THREE.Mesh(fRailGeo, mats.rawPineTimber);
      rail.position.set((x1 + x2) / 2, ry, (z1 + z2) / 2);
      rail.rotation.y = yaw;
      rail.scale.z = len;
      rail.castShadow = true;
      stableCompound.add(rail);
    }
  };

  addFenceSegment(-4.8, -3.1, -0.2, -3.1); // North fence
  addFenceSegment(-4.8, 3.1, -0.2, 3.1); // South fence
  addFenceSegment(-4.8, 3.1, -4.8, -1.2); // West fence (leaving gate open at North-West)

  // Wooden Water Trough in paddock
  const wtBoxGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.44, 1.55));
  const wtBox = new THREE.Mesh(wtBoxGeo, mats.darkTimber);
  wtBox.position.set(-3.9, 0.24, 1.85);
  wtBox.castShadow = true;
  stableCompound.add(wtBox);

  const wtWaterGeo = trackGeo(new THREE.PlaneGeometry(0.52, 1.38));
  wtWaterGeo.rotateX(-Math.PI / 2);
  const wtWater = new THREE.Mesh(wtWaterGeo, mats.waterChannel);
  wtWater.position.set(-3.9, 0.47, 1.85);
  stableCompound.add(wtWater);

  // =========================================================================
  // 2. THREE COMPOSITE 3D HORSES + STABLE GROOM
  // =========================================================================
  const chestnutHorse = buildHorse(chestnutCoat, darkMane, mats, trackGeo);
  stableCompound.add(chestnutHorse.root);

  const whiteHorse = buildHorse(whiteCoat, silverMane, mats, trackGeo);
  stableCompound.add(whiteHorse.root);

  const bayHorse = buildHorse(bayCoat, darkMane, mats, trackGeo);
  bayHorse.root.position.set(1.1, 0.1, 1.95);
  bayHorse.root.rotation.y = -Math.PI * 0.5;
  stableCompound.add(bayHorse.root);

  // Stable Groom tending horses by day, sheltering under barn eave by night/rain
  const groom = createCraftsman(mats, trackGeo, mats.clothOchre, 'straw');
  stableCompound.add(groom.root);

  const rakeHandleGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.02, 1.45, 6));
  const rake = new THREE.Mesh(rakeHandleGeo, mats.rawPineTimber);
  rake.position.set(0, -0.18, 0.12);
  rake.rotation.x = 0.25;
  groom.rightForearm.add(rake);
  optimizeCraftsmanRig(groom, undefined, trackGeo);

  for (const horse of [chestnutHorse, whiteHorse, bayHorse]) {
    mergeStaticMeshesByMaterial(horse.neckPivot, { trackGeo });
    mergeStaticMeshesByMaterial(horse.bodyGroup, {
      skip: new Set<THREE.Object3D>([horse.neckPivot, horse.tailPivot]),
      trackGeo,
    });
  }

  mergeStaticMeshesByMaterial(group, {
    skip: new Set<THREE.Object3D>([
      chestnutHorse.root,
      whiteHorse.root,
      bayHorse.root,
      groom.root,
    ]),
    freezeMatrices: true,
    trackGeo,
  });

  let paddockBlend = 0.85; // 1 = out in paddock, 0 = sheltered inside stable stalls

  const update = (
    elapsedSec: number,
    deltaSec: number,
    timeCurrent: number,
    isRaining = false,
    _isOnFire = false,
  ) => {
    const dt = Math.min(deltaSec, 0.1);
    const isNightOrDusk = timeCurrent >= 0.45;
    const stayInStall = isNightOrDusk || isRaining;
    const goal = stayInStall ? 0 : 1;

    if (goal === 1) {
      paddockBlend = Math.min(1, paddockBlend + dt * 0.28);
    } else {
      paddockBlend = Math.max(0, paddockBlend - dt * 0.28);
    }
    const moving = Math.abs(goal - paddockBlend) > 0.01;

    // 1. Chestnut Horse: Stall 1 (1.1, -1.95) <-> Paddock Trotting Circle (-2.5, -0.5)
    const trotAng = elapsedSec * 0.55;
    const padX1 = -2.4 + Math.cos(trotAng) * 1.1;
    const padZ1 = -0.75 + Math.sin(trotAng) * 1.15;
    const h1X = THREE.MathUtils.lerp(1.1, padX1, paddockBlend);
    const h1Z = THREE.MathUtils.lerp(-1.95, padZ1, paddockBlend);
    chestnutHorse.root.position.set(h1X, moving || paddockBlend > 0.05 ? 0.05 : 0.1, h1Z);

    if (moving) {
      chestnutHorse.root.rotation.y = goal === 1 ? -Math.PI * 0.35 : Math.PI * 0.65;
    } else if (paddockBlend > 0.95) {
      chestnutHorse.root.rotation.y = Math.atan2(-Math.sin(trotAng), Math.cos(trotAng));
    } else {
      chestnutHorse.root.rotation.y = -Math.PI * 0.5;
    }

    if (paddockBlend > 0.05) {
      const g = elapsedSec * 5.6;
      const sA = Math.sin(g) * 0.38;
      chestnutHorse.frontLeftLeg.rotation.x = sA;
      chestnutHorse.backRightLeg.rotation.x = sA * 0.9;
      chestnutHorse.frontRightLeg.rotation.x = -sA;
      chestnutHorse.backLeftLeg.rotation.x = -sA * 0.9;
      chestnutHorse.bodyGroup.position.y = 1.04 + Math.abs(Math.sin(g)) * 0.035;
      chestnutHorse.neckPivot.rotation.x = Math.sin(elapsedSec * 2.8) * 0.08;
    } else {
      chestnutHorse.frontLeftLeg.rotation.x = 0;
      chestnutHorse.frontRightLeg.rotation.x = 0;
      chestnutHorse.backLeftLeg.rotation.x = 0;
      chestnutHorse.backRightLeg.rotation.x = 0;
      chestnutHorse.bodyGroup.position.y = 1.04;
      chestnutHorse.neckPivot.rotation.x = 0.25 + Math.sin(elapsedSec * 1.6) * 0.06;
    }
    chestnutHorse.tailPivot.rotation.z = Math.sin(elapsedSec * 3.1) * 0.22;

    // 2. White Horse: Stall 2 (1.1, 0) <-> Paddock Water Trough (-2.9, 1.7)
    const h2X = THREE.MathUtils.lerp(1.1, -2.9, paddockBlend);
    const h2Z = THREE.MathUtils.lerp(0, 1.75, paddockBlend);
    whiteHorse.root.position.set(h2X, paddockBlend < 0.05 ? 0.1 : 0.05, h2Z);
    whiteHorse.root.rotation.y = moving
      ? goal === 1
        ? -Math.PI * 0.65
        : Math.PI * 0.35
      : -Math.PI * 0.5;

    if (moving) {
      const g2 = elapsedSec * 4.8;
      const s2 = Math.sin(g2) * 0.36;
      whiteHorse.frontLeftLeg.rotation.x = s2;
      whiteHorse.backRightLeg.rotation.x = s2;
      whiteHorse.frontRightLeg.rotation.x = -s2;
      whiteHorse.backLeftLeg.rotation.x = -s2;
      whiteHorse.neckPivot.rotation.x = Math.sin(g2) * 0.06;
    } else {
      whiteHorse.frontLeftLeg.rotation.x = 0;
      whiteHorse.frontRightLeg.rotation.x = 0;
      whiteHorse.backLeftLeg.rotation.x = 0;
      whiteHorse.backRightLeg.rotation.x = 0;
      // Lower head to sip water / munch hay
      whiteHorse.neckPivot.rotation.x = 0.45 + Math.sin(elapsedSec * 1.9) * 0.08;
    }
    whiteHorse.tailPivot.rotation.z = Math.sin(elapsedSec * 2.5 + 1.2) * 0.2;

    // 3. Dark Bay Horse stays comfortably in Stall 3 munching hay
    bayHorse.neckPivot.rotation.x = 0.35 + Math.sin(elapsedSec * 2.2 + 0.7) * 0.09;
    bayHorse.tailPivot.rotation.z = Math.sin(elapsedSec * 2.1 + 2.0) * 0.18;

    // 4. Stable Groom tends paddock or shelters under barn roof
    const gx = THREE.MathUtils.lerp(-0.2, -1.65, paddockBlend);
    const gz = THREE.MathUtils.lerp(-1.1, 0.45, paddockBlend);
    groom.root.position.set(gx, 0.05, gz);
    groom.root.rotation.y = moving ? (goal === 1 ? -Math.PI * 0.25 : Math.PI * 0.75) : -Math.PI * 0.45;
    if (moving) {
      const gs = Math.sin(elapsedSec * 5.0) * 0.42;
      groom.leftLeg.rotation.x = gs;
      groom.rightLeg.rotation.x = -gs;
      groom.torso.rotation.x = 0.08;
    } else if (paddockBlend > 0.95) {
      groom.leftLeg.rotation.x = 0;
      groom.rightLeg.rotation.x = 0;
      const rakeWave = Math.sin(elapsedSec * 2.6);
      groom.torso.rotation.x = 0.22 + rakeWave * 0.1;
      groom.rightArm.rotation.x = -0.75 + rakeWave * 0.25;
      groom.leftArm.rotation.x = -0.65 + rakeWave * 0.2;
    } else {
      groom.leftLeg.rotation.x = 0;
      groom.rightLeg.rotation.x = 0;
      groom.torso.rotation.x = 0.04;
      groom.rightArm.rotation.x = -0.25;
      groom.leftArm.rotation.x = -0.15;
    }
  };

  return {
    group,
    postOptimizeMerge: () => {
      for (const horse of [chestnutHorse, whiteHorse, bayHorse]) {
        mergeStaticMeshesByMaterial(horse.neckPivot, { bakeFlatColors: true, trackGeo });
        mergeStaticMeshesByMaterial(horse.bodyGroup, {
          skip: new Set<THREE.Object3D>([horse.neckPivot, horse.tailPivot]),
          bakeFlatColors: true,
          trackGeo,
        });
      }
      mergeStaticMeshesByMaterial(group, {
        skip: new Set<THREE.Object3D>([
          chestnutHorse.root,
          whiteHorse.root,
          bayHorse.root,
          groom.root,
        ]),
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
    },
    update,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      customMaterials.forEach((m) => m.dispose());
    },
  };
}
