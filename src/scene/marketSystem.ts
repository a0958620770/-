import * as THREE from 'three';
import { WorldColliderBox } from './collisionPhysics';
import { buildSiteWorkLantern, CraftsmanRig, createCraftsman } from './constructionCrew';
import { SiheyuanMaterials } from './materials';
import { mergeStaticMeshesByMaterial, optimizeCraftsmanRig } from './meshOptimizer';

export type MarketEnemyKind = 'raider' | 'guard' | 'lmg' | 'artcrew' | 'ija' | 'tank' | 'plane' | 'ship';

export interface MarketEnemyQuery {
  kind: MarketEnemyKind;
  idx: number;
  x: number;
  y: number;
  z: number;
  dist: number;
}

export interface MarketSystemHandle {
  group: THREE.Group;
  postOptimizeMerge: () => void;
  update: (
    elapsedSec: number,
    deltaSec: number,
    timeCurrent: number,
    badWeather?: boolean,
    isOnFire?: boolean,
    combatActive?: boolean,
    findNearestEnemy?: (fromX: number, fromZ: number) => MarketEnemyQuery | null,
    onDealDamage?: (
      kind: MarketEnemyKind,
      idx: number,
      dmg: number,
      dirX: number,
      dirZ: number,
    ) => void,
    onRifleShot?: () => void,
    worldColliders?: WorldColliderBox[],
    worldColliderCount?: number,
  ) => void;
  dispose: () => void;
}

interface MarketActor {
  rig: CraftsmanRig;
  rifle: THREE.Group | null;
  muzzleAnchor: THREE.Object3D | null;
  muzzleMesh: THREE.Mesh | null;
  lastShotCycle: number;
  shotHitDealt: boolean;
  shotBlocked: boolean;
  tracerStart: THREE.Vector3;
  tracerEnd: THREE.Vector3;
  tracerTgtKind: MarketEnemyKind | 'none';
  tracerTgtIdx: number;
  tracerDirX: number;
  tracerDirZ: number;
  workX: number;
  workZ: number;
  workYaw: number;
  homeX: number;
  homeZ: number;
  phase: number;
  role: 'vendor' | 'browser';
}

function buildZhongzhengRifle(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const rifle = new THREE.Group();

  // Full-length oiled walnut stock, wrist grip & buttplate (中正式步槍)
  const stock = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.044, 0.088, 0.56)), mats.darkTimber);
  stock.position.set(0, -0.01, -0.03);
  rifle.add(stock);

  const forend = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.036, 0.058, 0.44)),
    mats.rawPineTimber,
  );
  forend.position.set(0, 0.012, 0.44);
  rifle.add(forend);

  // Blued steel receiver, bolt knob & tangent rear sight
  const receiver = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.038, 0.046, 0.2)),
    mats.steelBlade,
  );
  receiver.position.set(0, 0.032, 0.14);
  rifle.add(receiver);

  const boltKnob = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.034, 0.012, 0.016)),
    mats.steelBlade,
  );
  boltKnob.position.set(0.03, 0.036, 0.11);
  rifle.add(boltKnob);

  const rearSight = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.022, 0.022, 0.042)),
    mats.steelBlade,
  );
  rearSight.position.set(0, 0.06, 0.25);
  rifle.add(rearSight);

  // Barrel band & long Mauser 7.92mm steel barrel + front sight blade + bayonet lug
  const barrelGeo = trackGeo(new THREE.CylinderGeometry(0.013, 0.016, 0.62, 8));
  barrelGeo.rotateX(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, mats.steelBlade);
  barrel.position.set(0, 0.04, 0.52);
  rifle.add(barrel);

  const frontBand = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.04, 0.064, 0.03)),
    mats.steelBlade,
  );
  frontBand.position.set(0, 0.022, 0.62);
  rifle.add(frontBand);

  const frontSight = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.01, 0.024, 0.018)),
    mats.steelBlade,
  );
  frontSight.position.set(0, 0.062, 0.8);
  rifle.add(frontSight);

  return rifle;
}

export function buildMarketSystem(
  mats: SiheyuanMaterials,
  _isSoftwareGl: boolean,
): MarketSystemHandle {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  // Market Cobblestone Strip south of compound wall (X: -8.0..+4.8, Z: 19.6)
  const plazaGeo = trackGeo(new THREE.BoxGeometry(12.6, 0.032, 2.8));
  const plaza = new THREE.Mesh(plazaGeo, mats.flagstone);
  plaza.position.set(-1.6, 0.016, 19.6);
  plaza.receiveShadow = true;
  group.add(plaza);

  const buildStallFrame = (
    cx: number,
    cz: number,
    canopyMat: THREE.Material,
    counterMat: THREE.Material,
  ): THREE.Group => {
    const stall = new THREE.Group();
    stall.position.set(cx, 0.02, cz);

    // 4 Timber Corner Posts
    const postGeo = trackGeo(new THREE.CylinderGeometry(0.05, 0.06, 2.25, 7));
    for (const [px, pz, hScale] of [
      [-1.15, -0.65, 1.05],
      [1.15, -0.65, 1.05],
      [-1.15, 0.65, 0.88],
      [1.15, 0.65, 0.88],
    ]) {
      const post = new THREE.Mesh(postGeo, mats.rawPineTimber);
      post.scale.y = hScale;
      post.position.set(px, 1.125 * hScale, pz);
      post.castShadow = true;
      stall.add(post);
    }

    // Sloped Cloth/Bamboo Awning
    const roofGeo = trackGeo(new THREE.BoxGeometry(2.65, 0.06, 1.78));
    const roof = new THREE.Mesh(roofGeo, canopyMat);
    roof.position.set(0, 2.18, 0.05);
    roof.rotation.x = 0.2;
    roof.castShadow = true;
    roof.receiveShadow = true;
    stall.add(roof);

    // Wooden Display Counter & Apron Cloth
    const topGeo = trackGeo(new THREE.BoxGeometry(2.15, 0.08, 0.82));
    const top = new THREE.Mesh(topGeo, mats.rawPineTimber);
    top.position.set(0, 0.82, 0.2);
    top.castShadow = true;
    top.receiveShadow = true;
    stall.add(top);

    const legGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.8, 0.08));
    for (const lx of [-0.95, 0.95]) {
      for (const lz of [-0.14, 0.54]) {
        const leg = new THREE.Mesh(legGeo, mats.darkTimber);
        leg.position.set(lx, 0.4, lz);
        stall.add(leg);
      }
    }

    const skirtGeo = trackGeo(new THREE.BoxGeometry(2.02, 0.62, 0.04));
    const skirt = new THREE.Mesh(skirtGeo, counterMat);
    skirt.position.set(0, 0.44, 0.58);
    stall.add(skirt);

    // Hanging Work Lantern on eave
    const lantern = buildSiteWorkLantern(mats, trackGeo);
    lantern.position.set(0.98, 1.88, 0.72);
    stall.add(lantern);

    group.add(stall);
    return stall;
  };

  // =========================================================================
  // STALL 1 (X = -5.8): Candied Hawthorn (冰糖葫蘆) & Steamed Pastry Stall
  // =========================================================================
  const stall1 = buildStallFrame(-5.8, 19.5, mats.hayStraw, mats.crimsonCloth);

  // Woven Pastry Baskets + Golden Steamed Buns
  const basketGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.2, 0.12, 10));
  const bunGeo = trackGeo(new THREE.SphereGeometry(0.06, 8, 6));
  for (const bx of [-0.55, 0.05]) {
    const basket = new THREE.Mesh(basketGeo, mats.bambooPole);
    basket.position.set(bx, 0.92, 0.22);
    stall1.add(basket);
    for (let k = 0; k < 5; k++) {
      const ang = (k / 5) * Math.PI * 2;
      const r = k === 4 ? 0 : 0.095;
      const bun = new THREE.Mesh(bunGeo, mats.scrollPaper);
      bun.scale.set(1, 0.72, 1);
      bun.position.set(bx + Math.cos(ang) * r, 0.99, 0.22 + Math.sin(ang) * r);
      stall1.add(bun);
    }
  }

  // Straw Target Pole studded with Red Tanghulu Skewers
  const thStandGeo = trackGeo(new THREE.CylinderGeometry(0.03, 0.035, 1.25, 7));
  const thStand = new THREE.Mesh(thStandGeo, mats.rawPineTimber);
  thStand.position.set(0.75, 1.44, 0.22);
  stall1.add(thStand);

  const thHeadGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 0.34, 10));
  const thHead = new THREE.Mesh(thHeadGeo, mats.hayStraw);
  thHead.position.set(0.75, 1.95, 0.22);
  stall1.add(thHead);

  const skewerStickGeo = trackGeo(new THREE.CylinderGeometry(0.008, 0.008, 0.36, 5));
  const hawGeo = trackGeo(new THREE.SphereGeometry(0.032, 7, 6));
  for (let s = 0; s < 6; s++) {
    const ang = (s / 6) * Math.PI * 2;
    const skewer = new THREE.Group();
    skewer.position.set(0.75 + Math.cos(ang) * 0.1, 2.02, 0.22 + Math.sin(ang) * 0.1);
    skewer.rotation.z = -Math.cos(ang) * 0.55;
    skewer.rotation.x = Math.sin(ang) * 0.55;
    const stick = new THREE.Mesh(skewerStickGeo, mats.bambooPole);
    stick.position.y = 0.16;
    skewer.add(stick);
    for (let h = 0; h < 3; h++) {
      const haw = new THREE.Mesh(hawGeo, mats.koiOrange);
      haw.position.y = 0.16 + h * 0.068;
      skewer.add(haw);
    }
    stall1.add(skewer);
  }

  // =========================================================================
  // STALL 2 (X = -1.8): Porcelain Tea Ware & Silk Bolts Stall (瓷器布匹攤)
  // =========================================================================
  const stall2 = buildStallFrame(-1.8, 19.5, mats.marketAwning, mats.clothIndigo);

  // Hanging Calligraphy Shop Pennant
  const bannerPoleGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.02, 1.15, 6));
  const bPole = new THREE.Mesh(bannerPoleGeo, mats.bambooPole);
  bPole.position.set(-1.18, 1.95, 0.72);
  bPole.rotation.z = 0.35;
  stall2.add(bPole);

  const bannerGeo = trackGeo(new THREE.PlaneGeometry(0.36, 0.72));
  const banner = new THREE.Mesh(bannerGeo, mats.marketBanner);
  banner.position.set(-1.38, 1.88, 0.72);
  stall2.add(banner);

  // Porcelain Vases & Bowls
  const vaseGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.09, 0.24, 10));
  for (const [vx, mat] of [
    [-0.65, mats.porcelainWhite],
    [-0.42, mats.ceramicVat],
    [-0.18, mats.jadeGreen],
  ] as Array<[number, THREE.Material]>) {
    const vase = new THREE.Mesh(vaseGeo, mat);
    vase.position.set(vx, 0.98, 0.22);
    vase.castShadow = true;
    stall2.add(vase);
  }

  // Stacked Silk Fabric Bolts
  const boltGeo = trackGeo(new THREE.CylinderGeometry(0.075, 0.075, 0.44, 10));
  boltGeo.rotateZ(Math.PI / 2);
  for (const [bx, by, mat] of [
    [0.36, 0.93, mats.crimsonCloth],
    [0.36, 1.07, mats.clothOchre],
    [0.64, 0.93, mats.clothIndigo],
    [0.64, 1.07, mats.jadeGreen],
  ] as Array<[number, number, THREE.Material]>) {
    const bolt = new THREE.Mesh(boltGeo, mat);
    bolt.position.set(bx, by, 0.22);
    bolt.castShadow = true;
    stall2.add(bolt);
  }

  // =========================================================================
  // STALL 3 (X = +2.2): Fresh Produce, Gourds & Grain Scale Stall (鮮蔬糧油攤)
  // =========================================================================
  const stall3 = buildStallFrame(2.2, 19.5, mats.hayStraw, mats.clothOchre);

  // Grain Sacks & Melon/Produce Baskets
  const crateGeo = trackGeo(new THREE.BoxGeometry(0.55, 0.22, 0.45));
  const cabbageGeo = trackGeo(new THREE.SphereGeometry(0.085, 8, 7));
  const gourdGeo = trackGeo(new THREE.CapsuleGeometry(0.055, 0.08, 5, 8));
  for (const cx of [-0.55, 0.1]) {
    const crate = new THREE.Mesh(crateGeo, mats.rawPineTimber);
    crate.position.set(cx, 0.96, 0.22);
    stall3.add(crate);
    for (let m = 0; m < 4; m++) {
      const item = new THREE.Mesh(cx < 0 ? cabbageGeo : gourdGeo, cx < 0 ? mats.lilyPad : mats.koiGold);
      item.position.set(cx - 0.14 + (m % 2) * 0.24, 1.09, 0.12 + Math.floor(m / 2) * 0.18);
      stall3.add(item);
    }
  }

  // Grain Sack leaning beside Stall 3
  const sackGeo = trackGeo(new THREE.CapsuleGeometry(0.18, 0.28, 6, 10));
  const sack = new THREE.Mesh(sackGeo, mats.scrollPaper);
  sack.position.set(0.85, 0.3, 0.45);
  sack.castShadow = true;
  stall3.add(sack);

  // Hanging Steelyard Balance Beam (桿秤)
  const scaleRodGeo = trackGeo(new THREE.CylinderGeometry(0.012, 0.014, 0.56, 6));
  scaleRodGeo.rotateZ(Math.PI / 2);
  const scaleRod = new THREE.Mesh(scaleRodGeo, mats.darkTimber);
  scaleRod.position.set(0.65, 1.52, 0.25);
  stall3.add(scaleRod);

  // =========================================================================
  // MARKET VENDORS & HUTONG BROWSER
  // =========================================================================
  const actorSpecs: Array<{
    workX: number;
    workZ: number;
    workYaw: number;
    homeX: number;
    homeZ: number;
    cloth: THREE.Material;
    hat: 'straw' | 'headband' | 'none';
    phase: number;
    role: 'vendor' | 'browser';
  }> = [
    {
      workX: -5.8,
      workZ: 18.85,
      workYaw: 0,
      homeX: 8.8,
      homeZ: 13.6,
      cloth: mats.clothOchre,
      hat: 'straw',
      phase: 0.2,
      role: 'vendor',
    },
    {
      workX: -1.8,
      workZ: 18.85,
      workYaw: 0,
      homeX: 9.8,
      homeZ: 13.4,
      cloth: mats.clothIndigo,
      hat: 'headband',
      phase: 1.5,
      role: 'vendor',
    },
    {
      workX: 2.2,
      workZ: 18.85,
      workYaw: 0,
      homeX: 10.6,
      homeZ: 13.8,
      cloth: mats.clothSlate,
      hat: 'straw',
      phase: 2.7,
      role: 'vendor',
    },
    {
      workX: -1.5,
      workZ: 20.65,
      workYaw: Math.PI,
      homeX: 8.2,
      homeZ: 14.2,
      cloth: mats.clothIndigo,
      hat: 'none',
      phase: 3.9,
      role: 'browser',
    },
  ];

  const muzzleMat = new THREE.MeshBasicMaterial({
    color: 0xffd269,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const muzzleGeo = trackGeo(new THREE.SphereGeometry(0.085, 6, 5));
  const tracerGeo = trackGeo(new THREE.BoxGeometry(0.042, 0.042, 1.05));
  const tracerMat = new THREE.MeshBasicMaterial({
    color: 0xffdd78,
    transparent: true,
    opacity: 0.94,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const tracerMeshes: THREE.Mesh[] = [];

  const actors: MarketActor[] = actorSpecs.map((spec) => {
    const rig = createCraftsman(mats, trackGeo, spec.cloth, spec.hat);
    rig.root.position.set(spec.workX, 0.03, spec.workZ);
    optimizeCraftsmanRig(rig, undefined, trackGeo);

    let rifle: THREE.Group | null = null;
    let muzzleAnchor: THREE.Object3D | null = null;
    let muzzleMesh: THREE.Mesh | null = null;
    if (spec.role === 'vendor') {
      rifle = buildZhongzhengRifle(mats, trackGeo);
      rifle.position.set(-0.04, -0.18, 0.18);
      rifle.rotation.x = Math.PI * 0.46;
      rifle.visible = false;
      rig.rightForearm.add(rifle);

      muzzleAnchor = new THREE.Object3D();
      muzzleAnchor.position.set(0, 0.042, 0.84);
      rifle.add(muzzleAnchor);

      muzzleMesh = new THREE.Mesh(muzzleGeo, muzzleMat);
      muzzleMesh.position.set(0, 0.042, 0.96);
      muzzleMesh.visible = false;
      rifle.add(muzzleMesh);

      mergeStaticMeshesByMaterial(rifle, {
        skip: new Set<THREE.Object3D>([muzzleAnchor, muzzleMesh]),
        freezeMatrices: false,
        trackGeo,
      });
    }

    const tracer = new THREE.Mesh(tracerGeo, tracerMat);
    tracer.visible = false;
    tracer.frustumCulled = false;
    group.add(tracer);
    tracerMeshes.push(tracer);

    group.add(rig.root);
    return {
      rig,
      rifle,
      muzzleAnchor,
      muzzleMesh,
      lastShotCycle: -1,
      shotHitDealt: false,
      shotBlocked: false,
      tracerStart: new THREE.Vector3(),
      tracerEnd: new THREE.Vector3(),
      tracerTgtKind: 'none',
      tracerTgtIdx: -1,
      tracerDirX: 0,
      tracerDirZ: 1,
      workX: spec.workX,
      workZ: spec.workZ,
      workYaw: spec.workYaw,
      homeX: spec.homeX,
      homeZ: spec.homeZ,
      phase: spec.phase,
      role: spec.role,
    };
  });

  mergeStaticMeshesByMaterial(group, {
    skip: new Set<THREE.Object3D>([...actors.map((a) => a.rig.root), ...tracerMeshes]),
    freezeMatrices: true,
    trackGeo,
  });

  let activeBlend = 1.0;
  const _muzzleWorld = new THREE.Vector3();
  const _lookVec = new THREE.Vector3();

  const update = (
    elapsedSec: number,
    deltaSec: number,
    timeCurrent: number,
    badWeather = false,
    isOnFire = false,
    combatActive = false,
    findNearestEnemy?: (fromX: number, fromZ: number) => MarketEnemyQuery | null,
    onDealDamage?: (
      kind: MarketEnemyKind,
      idx: number,
      dmg: number,
      dirX: number,
      dirZ: number,
    ) => void,
    onRifleShot?: () => void,
    worldColliders?: WorldColliderBox[],
    worldColliderCount = 0,
  ) => {
    const dt = Math.min(deltaSec, 0.1);
    const isNightOrDusk = timeCurrent >= 0.48;
    const peaceAtMarket = !isNightOrDusk && !badWeather && !isOnFire;
    const combatDefendStalls = combatActive && !isOnFire;
    const goal = peaceAtMarket || combatDefendStalls ? 1 : 0;

    if (goal === 1) {
      activeBlend = Math.min(1, activeBlend + dt * (combatDefendStalls ? 1.4 : 0.25));
    } else {
      activeBlend = Math.max(0, activeBlend - dt * 0.28);
    }
    const moving = Math.abs(goal - activeBlend) > 0.01;

    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      const tracer = tracerMeshes[i];

      // During battle, the shopper shelters safely indoors while all 3 stall owners defend from behind their shop counters!
      if (a.role === 'browser' && combatDefendStalls) {
        a.rig.root.position.set(a.homeX, 0.03, a.homeZ);
        a.rig.root.rotation.set(0, Math.PI, 0);
        a.rig.torso.rotation.x = 0.22;
        a.rig.leftLeg.rotation.x = -0.35;
        a.rig.rightLeg.rotation.x = -0.35;
        a.rig.leftArm.rotation.x = -0.3;
        a.rig.rightArm.rotation.x = -0.3;
        a.rig.head.rotation.x = 0;
        tracer.visible = false;
        continue;
      }

      let targetX = a.workX;
      let targetZ = a.workZ;
      if (a.role === 'browser' && activeBlend > 0.95) {
        // Stroll gently between the 3 market stalls
        targetX = -1.8 + Math.sin(elapsedSec * 0.38 + a.phase) * 3.6;
        targetZ = 20.7 + Math.cos(elapsedSec * 0.76 + a.phase) * 0.22;
      }

      const x = THREE.MathUtils.lerp(a.homeX, targetX, activeBlend);
      const z = THREE.MathUtils.lerp(a.homeZ, targetZ, activeBlend);
      a.rig.root.position.set(x, 0.03, z);

      if (combatDefendStalls && a.role === 'vendor' && a.rifle) {
        a.rifle.visible = true;
        const enemy = findNearestEnemy ? findNearestEnemy(x, z) : null;
        const inRange = enemy !== null && enemy.dist <= 64;

        // Crouching behind the 0.86m wooden market counter as cover, peeking up periodically to fire Zhongzheng rifle
        const shotPeriod = 1.65;
        const cycleTime = (elapsedSec + a.phase * 0.55) % shotPeriod;
        const shotCycle = Math.floor((elapsedSec + a.phase * 0.55) / shotPeriod);
        const isPeeking = inRange && cycleTime >= 0.22 && cycleTime <= 0.96;

        let aimYaw = a.workYaw;
        if (inRange && enemy) {
          aimYaw = Math.atan2(enemy.x - x, enemy.z - z);
        } else {
          aimYaw = Math.sin(elapsedSec * 0.85 + a.phase) * 0.28;
        }
        a.rig.root.rotation.set(0, aimYaw, 0);

        if (isPeeking) {
          // Peek just over the shop display counter to aim & shoot
          a.rig.root.position.y = 0.03 - 0.16;
          a.rig.torso.rotation.x = 0.14;
          a.rig.head.rotation.x = -0.06;
          a.rig.leftLeg.rotation.x = -0.68;
          a.rig.rightLeg.rotation.x = -0.52;
          a.rig.rightArm.rotation.x = -1.48;
          a.rig.rightForearm.rotation.x = -0.18;
          a.rig.leftArm.rotation.x = -1.26;
          a.rig.leftForearm.rotation.x = -0.45;
        } else {
          // Duck low behind the shop counter & apron skirt as cover!
          a.rig.root.position.y = 0.03 - 0.44;
          a.rig.torso.rotation.x = 0.36;
          a.rig.head.rotation.x = -0.18;
          a.rig.leftLeg.rotation.x = -1.16;
          a.rig.rightLeg.rotation.x = -0.94;
          a.rig.rightArm.rotation.x = -0.95;
          a.rig.rightForearm.rotation.x = -0.42;
          a.rig.leftArm.rotation.x = -0.88;
          a.rig.leftForearm.rotation.x = -0.55;
        }

        if (inRange && enemy && cycleTime >= 0.38 && shotCycle !== a.lastShotCycle) {
          a.lastShotCycle = shotCycle;
          a.shotHitDealt = false;
          const ry = a.rig.root.position.y + 1.18;
          a.tracerStart.set(x + Math.sin(aimYaw) * 0.72, ry, z + Math.cos(aimYaw) * 0.72);
          a.tracerEnd.set(enemy.x, Math.max(0.85, enemy.y), enemy.z);
          a.tracerTgtKind = enemy.kind;
          a.tracerTgtIdx = enemy.idx;
          a.tracerDirX = enemy.x - x;
          a.tracerDirZ = enemy.z - z;
          a.shotBlocked = false;
          onRifleShot?.();
        }

        const fireAge = cycleTime - 0.38;
        const shotActive = inRange && a.lastShotCycle === shotCycle && fireAge >= 0;
        if (a.muzzleMesh) {
          a.muzzleMesh.visible = shotActive && fireAge < 0.085 && !a.shotBlocked;
        }
        if (shotActive && !a.shotBlocked && !a.shotHitDealt && fireAge >= 0.09) {
          a.shotHitDealt = true;
          onDealDamage?.(a.tracerTgtKind as MarketEnemyKind, a.tracerTgtIdx, 34, a.tracerDirX, a.tracerDirZ);
        }
        if (shotActive && fireAge < 0.22) {
          const frac = fireAge / 0.22;
          tracer.position.lerpVectors(a.tracerStart, a.tracerEnd, frac);
          _lookVec.copy(a.tracerEnd).sub(a.tracerStart);
          if (_lookVec.lengthSq() > 1e-4) {
            _lookVec.normalize().add(tracer.position);
            tracer.lookAt(_lookVec);
          }
          tracer.visible = true;
        } else {
          tracer.visible = false;
        }
        continue;
      }

      if (a.rifle) a.rifle.visible = false;
      if (a.muzzleMesh) a.muzzleMesh.visible = false;
      tracer.visible = false;
      a.lastShotCycle = -1;
      a.rig.torso.rotation.x = 0;
      a.rig.head.rotation.x = 0;
      a.rig.leftForearm.rotation.x = -0.25;
      a.rig.rightForearm.rotation.x = -0.25;

      if (moving) {
        const dx = (goal === 1 ? targetX - a.homeX : a.homeX - targetX);
        const dz = (goal === 1 ? targetZ - a.homeZ : a.homeZ - targetZ);
        a.rig.root.rotation.y = Math.atan2(dx, dz);
        const step = Math.sin(elapsedSec * 5.2 + a.phase) * 0.45;
        a.rig.leftLeg.rotation.x = step;
        a.rig.rightLeg.rotation.x = -step;
        a.rig.leftArm.rotation.x = -step * 0.5;
        a.rig.rightArm.rotation.x = step * 0.5;
      } else if (activeBlend > 0.95) {
        if (a.role === 'browser') {
          const vx = Math.cos(elapsedSec * 0.38 + a.phase);
          a.rig.root.rotation.y = vx > 0 ? Math.PI * 0.72 : -Math.PI * 0.72;
          const step = Math.sin(elapsedSec * 3.8 + a.phase) * 0.32;
          a.rig.leftLeg.rotation.x = step;
          a.rig.rightLeg.rotation.x = -step;
          a.rig.leftArm.rotation.x = -step * 0.35;
          a.rig.rightArm.rotation.x = step * 0.35;
        } else {
          a.rig.root.rotation.y = a.workYaw + Math.sin(elapsedSec * 0.9 + a.phase) * 0.14;
          a.rig.leftLeg.rotation.x = 0;
          a.rig.rightLeg.rotation.x = 0;
          const gesture = Math.sin(elapsedSec * 2.4 + a.phase);
          a.rig.rightArm.rotation.x = -0.55 + gesture * 0.22;
          a.rig.leftArm.rotation.x = -0.3 + Math.cos(elapsedSec * 1.9 + a.phase) * 0.14;
        }
      } else {
        // Sheltered calmly indoors
        a.rig.root.rotation.y = Math.PI;
        a.rig.leftLeg.rotation.x = 0;
        a.rig.rightLeg.rotation.x = 0;
        a.rig.leftArm.rotation.x = -0.15;
        a.rig.rightArm.rotation.x = -0.15;
      }
    }
  };

  return {
    group,
    postOptimizeMerge: () => {
      mergeStaticMeshesByMaterial(group, {
        skip: new Set<THREE.Object3D>([...actors.map((a) => a.rig.root), ...tracerMeshes]),
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
    },
    update,
    dispose: () => {
      muzzleMat.dispose();
      tracerMat.dispose();
      geometries.forEach((g) => g.dispose());
    },
  };
}
