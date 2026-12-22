import * as THREE from 'three';
import { CraftsmanRig, createCraftsman } from './constructionCrew';
import { enhanceClothMaterial, SiheyuanMaterials } from './materials';
import { createHoistedFlagGeometry, updateHoistedFlagWave } from './flagAnimation';
import { createDestructibleFlag, createFlagScrapSystem, type DestructibleFlagInstance } from './flagDamage';
import { mergeStaticMeshesByMaterial, optimizeCraftsmanRig } from './meshOptimizer';

export const SOUTH_CITY_CENTER_X = -1.5;
export const SOUTH_CITY_NORTH_WALL_Z = 40.4;
export const SOUTH_CITY_SOUTH_WALL_Z = 56.8;
export const SOUTH_CITY_HALF_W = 11.9; // Spans world X in [-13.4, +10.4]

export type SouthCitySectorKey =
  | 'northGateTower'
  | 'northWalls'
  | 'westQuarter'
  | 'eastQuarter'
  | 'southWalls';

export interface SouthEnemyCityHandle {
  group: THREE.Group;
  registerBombImpact: (
    worldX: number,
    worldZ: number,
    blastRadius?: number,
    rawDamage?: number,
    isHeavy?: boolean,
  ) => void;
  getCityIntegrity: () => number;
  getRuinedSectorCount: () => number;
  getBombardmentTarget: (seedIdx?: number) => { x: number; z: number };
  postOptimizeMerge: () => void;
  syncDynamicMatrices: () => void;
  update: (elapsedSec: number, dt: number, isNightOrFog?: boolean) => void;
  dispose: () => void;
}

function createSouthCityPlaqueTexture(
  text: string,
  bgHex = '#2a1c17',
  borderHex = '#d8b058',
  textHex = '#f5dfb0',
  fontSize = 86,
  width = 512,
  height = 176,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = borderHex;
    ctx.lineWidth = 9;
    ctx.strokeRect(10, 10, width - 20, height - 20);
    ctx.lineWidth = 3;
    ctx.strokeRect(22, 22, width - 44, height - 44);

    ctx.fillStyle = textHex;
    ctx.font = `bold ${fontSize}px "Noto Serif TC", "Songti TC", "PMingLiU", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, width / 2, height / 2 + 4);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createScorchCraterTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size * 0.5;
    const cy = size * 0.5;
    const grad = ctx.createRadialGradient(cx, cy, size * 0.05, cx, cy, size * 0.49);
    grad.addColorStop(0, 'rgba(12, 10, 9, 0.96)');
    grad.addColorStop(0.46, 'rgba(32, 26, 22, 0.72)');
    grad.addColorStop(0.84, 'rgba(54, 44, 36, 0.28)');
    grad.addColorStop(1, 'rgba(28, 24, 20, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.49, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const SOUTH_SECTOR_CENTERS: Record<SouthCitySectorKey, [number, number]> = {
  northGateTower: [0, 40.4],
  northWalls: [-0.2, 40.8],
  westQuarter: [-7.6, 49.5],
  eastQuarter: [7.6, 49.5],
  southWalls: [0, 56.6],
};

/**
 * 3D Walled South Small City (對岸古城 / 南關小城) — Fully Destructible Edition:
 * - Stone-paved central avenue & cross street (leaving 6.0m central road unobstructed)
 * - Independently destructible North Gatehouse & Watchtower ("南關小城"), NW/NE Watch Bastions & Curtain Walls,
 *   West/East Interior Quarters (鎮守署 / 同興號 / 軍需庫 / 城南民居與鐘樓), South Rear Walls, Flagpole & Merlons
 * - Progressive battle degradation from 100% intact down to 0% blackened ruins:
 *   scorch craters, soot-charring, shattered merlons, jagged wall breach chunks, collapsed roofs & sagging towers,
 *   accumulating brick/tile/charred-timber rubble mounds, drifting ash particles, and persistent roaring fires & smoke.
 */
export function buildSouthEnemyCity(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
): SouthEnemyCityHandle {
  const group = new THREE.Group();
  group.name = 'SouthEnemyWalledCity';
  group.position.set(SOUTH_CITY_CENTER_X, 0.02, 0);

  const pavementRoot = new THREE.Group();
  group.add(pavementRoot);

  const localTextures: THREE.Texture[] = [];

  // Cloned per-city structural materials so soot-charring ONLY blackens South Small City (never Nanjing or Siheyuan!)
  const cityBrickMat = trackMat(mats.greyBrick.clone());
  const cityStonePlinthMat = trackMat(mats.stonePlinth.clone());
  const cityCarvedStoneMat = trackMat(mats.carvedStone.clone());
  const cityRoofMat = trackMat(mats.roofTile.clone());
  const cityRoofRidgeMat = trackMat(mats.roofRidge.clone());
  const cityDarkTimberMat = trackMat(mats.darkTimber.clone());
  const cityVermilionMat = trackMat(mats.vermilionWood.clone());
  const cityFlagstoneMat = trackMat(mats.flagstone.clone());
  const cityWindowMat = trackMat(mats.latticeWindow.clone());
  const cityAwningMat = trackMat(mats.marketAwning.clone());

  const slateRoadMat = trackMat(
    new THREE.MeshLambertMaterial({
      map: mats.flagstone.map ?? null,
      color: 0x6c6e72,
    }),
  );
  const plasterWallMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0xb9b09f,
    }),
  );
  const darkPlasterMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0x877e6f,
    }),
  );
  const ironGateMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2a2320,
      roughness: 0.72,
      metalness: 0.35,
    }),
  );
  const crateMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0x5c4b34,
    }),
  );
  const enemyFlagTex = (() => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 160;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#1e1b1d';
    ctx.fillRect(0, 0, 256, 160);
    ctx.strokeStyle = '#4a1b1f';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 250, 154);
    ctx.fillStyle = '#a61d24';
    ctx.fillRect(36, 60, 184, 40);
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    for (let x = 14; x < 256; x += 4) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 160);
      ctx.stroke();
    }
    ctx.fillStyle = '#d4cab8';
    ctx.fillRect(0, 0, 10, 160);
    for (const gy of [24, 136]) {
      ctx.fillStyle = '#8b6a21';
      ctx.beginPath();
      ctx.arc(5, gy, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#dfc16c';
      ctx.beginPath();
      ctx.arc(5, gy, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    localTextures.push(tex);
    return tex;
  })();
  const enemyFlagMat = trackMat(
    enhanceClothMaterial(
      new THREE.MeshPhysicalMaterial({
        map: enemyFlagTex,
        normalMap: mats.kmtFlag.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: mats.kmtFlag.roughnessMap,
        roughness: 1.0,
        metalness: 0.0,
        sheen: 0.54,
        sheenRoughness: 0.74,
        sheenColor: new THREE.Color(0xead9d0),
        side: THREE.DoubleSide,
      }),
    ),
  );
  // Historic Five-Color Manchukuo Flag (滿洲國五色旗): bright saffron yellow field + upper-left red/blue/white/black canton
  const manchukuoFlagTex = (() => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 156;
    const ctx = c.getContext('2d')!;
    // Saffron-gold main field
    ctx.fillStyle = '#f2c21a';
    ctx.fillRect(0, 0, 256, 156);
    // Upper-left 4-stripe canton (top to bottom: red, blue, white, black)
    const cw = 128;
    const ch = 78;
    const sh = ch / 4;
    ctx.fillStyle = '#c8232c';
    ctx.fillRect(0, 0, cw, sh);
    ctx.fillStyle = '#1b4b9c';
    ctx.fillRect(0, sh, cw, sh);
    ctx.fillStyle = '#f5f4f0';
    ctx.fillRect(0, sh * 2, cw, sh);
    ctx.fillStyle = '#18181b';
    ctx.fillRect(0, sh * 3, cw, sh);
    // Subtle vertical cloth weave grain
    ctx.strokeStyle = 'rgba(62, 42, 6, 0.055)';
    ctx.lineWidth = 1;
    for (let x = 14; x < 256; x += 4) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 156);
      ctx.stroke();
    }
    // Crisp dark-gold cloth edge border
    ctx.strokeStyle = 'rgba(90, 58, 8, 0.28)';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 152);
    // White hoist sleeve + brass grommets
    ctx.fillStyle = '#e7dfd0';
    ctx.fillRect(0, 0, 9, 156);
    for (const gy of [22, 134]) {
      ctx.fillStyle = '#8b6a21';
      ctx.beginPath();
      ctx.arc(4.5, gy, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ecd27a';
      ctx.beginPath();
      ctx.arc(4.5, gy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    localTextures.push(tex);
    return tex;
  })();
  const manchukuoFlagMat = trackMat(
    enhanceClothMaterial(
      new THREE.MeshPhysicalMaterial({
        map: manchukuoFlagTex,
        normalMap: mats.kmtFlag.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: mats.kmtFlag.roughnessMap,
        roughness: 1.0,
        metalness: 0.0,
        sheen: 0.62,
        sheenRoughness: 0.68,
        sheenColor: new THREE.Color(0xfff0b0),
        side: THREE.DoubleSide,
      }),
    ),
  );
  const flagBrassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd9b04a,
      roughness: 0.34,
      metalness: 0.82,
    }),
  );
  const emberMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0xff7020,
      emissive: 0xd93800,
      emissiveIntensity: 1.35,
    }),
  );

  for (const dynMat of [
    cityBrickMat,
    cityStonePlinthMat,
    cityCarvedStoneMat,
    cityRoofMat,
    plasterWallMat,
    darkPlasterMat,
    cityFlagstoneMat,
    slateRoadMat,
    cityDarkTimberMat,
    cityVermilionMat,
    emberMat,
  ]) {
    dynMat.userData = { ...dynMat.userData, dynamicMaterial: true };
  }

  // Record base colors for smooth reversible/progressive soot charring
  const baseCityBrick = cityBrickMat.color.clone();
  const baseCityStone = cityCarvedStoneMat.color.clone();
  const baseCityPlinth = cityStonePlinthMat.color.clone();
  const baseCityRoof = cityRoofMat.color.clone();
  const baseCityPlaster = plasterWallMat.color.clone();
  const baseCityDarkPlaster = darkPlasterMat.color.clone();
  const baseCityFlagstone = cityFlagstoneMat.color.clone();
  const baseSlateRoad = slateRoadMat.color.clone();
  const baseTimber = cityDarkTimberMat.color.clone();
  const baseVermilion = cityVermilionMat.color.clone();
  const charBlackColor = new THREE.Color(0x161412);

  // =========================================================================
  // 1. TOWN PAVEMENT, CENTRAL BOULEVARD & CROSS-STREET (Static Ground)
  // =========================================================================
  const townPad = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(25.8, 0.08, 18.6)),
    cityFlagstoneMat,
  );
  townPad.position.set(0, 0.02, 48.6);
  townPad.receiveShadow = true;
  pavementRoot.add(townPad);

  const mainStreet = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(5.8, 0.03, 20.4)),
    slateRoadMat,
  );
  mainStreet.position.set(0, 0.065, 48.4);
  mainStreet.receiveShadow = true;
  pavementRoot.add(mainStreet);

  const crossStreet = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(21.4, 0.028, 2.4)),
    slateRoadMat,
  );
  crossStreet.position.set(0, 0.064, 49.7);
  crossStreet.receiveShadow = true;
  pavementRoot.add(crossStreet);

  mergeStaticMeshesByMaterial(pavementRoot, {
    freezeMatrices: true,
    trackGeo,
  });

  // =========================================================================
  // 2. DESTRUCTIBLE PERIMETER WALLS, NORTH GATEHOUSE & 4 CORNER BASTIONS
  // =========================================================================
  const wallH = 3.55;
  const plinthH = 0.52;
  const wallThick = 1.24;

  const addWallSegmentTo = (
    targetGroup: THREE.Group,
    cx: number,
    cz: number,
    spanX: number,
    spanZ: number,
    height = wallH,
  ) => {
    const pMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(spanX + 0.14, plinthH, spanZ + 0.14)),
      cityStonePlinthMat,
    );
    pMesh.position.set(cx, plinthH * 0.5 + 0.04, cz);
    pMesh.receiveShadow = true;
    targetGroup.add(pMesh);

    const bMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(spanX, height - plinthH, spanZ)),
      cityBrickMat,
    );
    bMesh.position.set(cx, plinthH + (height - plinthH) * 0.5 + 0.04, cz);
    bMesh.castShadow = true;
    bMesh.receiveShadow = true;
    targetGroup.add(bMesh);

    const cMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(spanX + 0.12, 0.2, spanZ + 0.12)),
      cityCarvedStoneMat,
    );
    cMesh.position.set(cx, height + 0.12, cz);
    cMesh.receiveShadow = true;
    targetGroup.add(cMesh);
  };

  interface DestructibleStruct {
    group: THREE.Group;
    sector: SouthCitySectorKey;
    localX: number;
    localZ: number;
    baseY: number;
    pivotX: number;
    pivotZ: number;
    maxDropY: number;
    maxMinScaleY: number;
    tiltX: number;
    tiltZ: number;
  }
  const destructibleStructs: DestructibleStruct[] = [];

  const registerStructGroup = (
    pivotX: number,
    pivotZ: number,
    sector: SouthCitySectorKey,
    maxDropY: number,
    maxMinScaleY: number,
    tiltX: number,
    tiltZ: number,
    buildFn: (g: THREE.Group) => void,
    merge = true,
  ): THREE.Group => {
    const sg = new THREE.Group();
    sg.position.set(pivotX, 0, pivotZ);
    group.add(sg);
    buildFn(sg);
    if (merge) {
      mergeStaticMeshesByMaterial(sg, {
        freezeMatrices: true,
        trackGeo,
      });
    }
    destructibleStructs.push({
      group: sg,
      sector,
      localX: pivotX,
      localZ: pivotZ,
      baseY: 0,
      pivotX,
      pivotZ,
      maxDropY,
      maxMinScaleY,
      tiltX,
      tiltZ,
    });
    return sg;
  };

  const gateZ = SOUTH_CITY_NORTH_WALL_Z;

  // --- A. North-West & North-East Curtain Wall Wings ---
  registerStructGroup(-7.5, gateZ, 'northWalls', 1.65, 0.36, 0.16, -0.11, (g) => {
    addWallSegmentTo(g, 0, 0, 8.8, wallThick);
  });
  registerStructGroup(7.5, gateZ, 'northWalls', 1.65, 0.36, -0.15, 0.12, (g) => {
    addWallSegmentTo(g, 0, 0, 8.8, wallThick);
  });

  // --- B. West & East Side Curtain Walls ---
  registerStructGroup(-SOUTH_CITY_HALF_W, 48.6, 'westQuarter', 1.55, 0.38, 0.08, -0.18, (g) => {
    addWallSegmentTo(g, 0, 0, wallThick, 15.2, wallH - 0.15);
  });
  registerStructGroup(SOUTH_CITY_HALF_W, 48.6, 'eastQuarter', 1.55, 0.38, -0.09, 0.18, (g) => {
    addWallSegmentTo(g, 0, 0, wallThick, 15.2, wallH - 0.15);
  });

  // --- C. South Rear Curtain Walls + Rear Arch ---
  registerStructGroup(-7.5, SOUTH_CITY_SOUTH_WALL_Z, 'southWalls', 1.6, 0.38, -0.14, -0.1, (g) => {
    addWallSegmentTo(g, 0, 0, 8.8, wallThick);
  });
  registerStructGroup(7.5, SOUTH_CITY_SOUTH_WALL_Z, 'southWalls', 1.6, 0.38, -0.14, 0.1, (g) => {
    addWallSegmentTo(g, 0, 0, 8.8, wallThick);
  });
  registerStructGroup(0, SOUTH_CITY_SOUTH_WALL_Z, 'southWalls', 1.75, 0.38, -0.16, 0.09, (g) => {
    addWallSegmentTo(g, -3.45, 0, 0.9, 1.5, 3.85);
    addWallSegmentTo(g, 3.45, 0, 0.9, 1.5, 3.85);
    const rearArch = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(7.8, 0.78, 1.48)),
      cityBrickMat,
    );
    rearArch.position.set(0, 3.55, 0);
    g.add(rearArch);
  });

  // --- D. 4 Corner Bastions + Front Corner Watch Pavilions ---
  const cornerColGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.09, 1.85, 7));
  const cornerRoofGeo = trackGeo(new THREE.ConeGeometry(2.05, 1.28, 4));
  cornerRoofGeo.rotateY(Math.PI / 4);

  const cornerSpecs: Array<{
    x: number;
    z: number;
    isFront: boolean;
    sector: SouthCitySectorKey;
    tiltZ: number;
  }> = [
    { x: -SOUTH_CITY_HALF_W, z: SOUTH_CITY_NORTH_WALL_Z, isFront: true, sector: 'northWalls', tiltZ: -0.22 },
    { x: SOUTH_CITY_HALF_W, z: SOUTH_CITY_NORTH_WALL_Z, isFront: true, sector: 'northWalls', tiltZ: 0.22 },
    { x: -SOUTH_CITY_HALF_W, z: SOUTH_CITY_SOUTH_WALL_Z, isFront: false, sector: 'southWalls', tiltZ: -0.18 },
    { x: SOUTH_CITY_HALF_W, z: SOUTH_CITY_SOUTH_WALL_Z, isFront: false, sector: 'southWalls', tiltZ: 0.18 },
  ];

  const frontPavilionTops: Array<{ group: THREE.Group; baseY: number; tiltSign: number }> = [];
  for (const c of cornerSpecs) {
    registerStructGroup(c.x, c.z, c.sector, 1.85, 0.35, c.isFront ? 0.18 : -0.18, c.tiltZ, (g) => {
      addWallSegmentTo(g, 0, 0, 2.35, 2.35, 4.05);
    });
    if (c.isFront) {
      const pavTop = new THREE.Group();
      pavTop.position.set(c.x, 4.25, c.z);
      group.add(pavTop);
      for (const sx of [-0.78, 0.78]) {
        for (const sz of [-0.78, 0.78]) {
          const col = new THREE.Mesh(cornerColGeo, cityDarkTimberMat);
          col.position.set(sx, 0.92, sz);
          pavTop.add(col);
        }
      }
      const roof = new THREE.Mesh(cornerRoofGeo, cityRoofMat);
      roof.position.set(0, 2.38, 0);
      roof.castShadow = true;
      pavTop.add(roof);

      const finial = new THREE.Mesh(
        trackGeo(new THREE.SphereGeometry(0.14, 8, 6)),
        cityRoofRidgeMat,
      );
      finial.position.set(0, 3.04, 0);
      pavTop.add(finial);
      mergeStaticMeshesByMaterial(pavTop, { freezeMatrices: true, trackGeo });
      frontPavilionTops.push({ group: pavTop, baseY: 4.25, tiltSign: Math.sign(c.x) });
    }
  }

  // --- E. North Central Arched Gatehouse + Double-Eaved Gate Tower (南關北城門與城樓) ---
  registerStructGroup(0, gateZ, 'northGateTower', 1.65, 0.42, 0.14, 0.08, (g) => {
    addWallSegmentTo(g, -3.45, 0, 0.9, 1.7, 4.0);
    addWallSegmentTo(g, 3.45, 0, 0.9, 1.7, 4.0);

    const archSpan = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(7.8, 0.95, 1.65)),
      cityBrickMat,
    );
    archSpan.position.set(0, 3.72, 0);
    archSpan.castShadow = true;
    g.add(archSpan);

    const archKeystone = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(6.2, 0.36, 1.72)),
      cityCarvedStoneMat,
    );
    archKeystone.position.set(0, 3.38, 0);
    g.add(archKeystone);

    for (const side of [-1, 1]) {
      const leaf = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.16, 2.9, 1.38)),
        ironGateMat,
      );
      leaf.position.set(side * 2.88, 1.5, 0.85);
      leaf.rotation.y = side * 0.14;
      g.add(leaf);
    }
  });

  // Gatehouse Stone Plaque ("南 關 小 城") — skews & chars under bombardment
  const northPlaqueTex = createSouthCityPlaqueTexture('南 關 小 城');
  localTextures.push(northPlaqueTex);
  const northPlaqueMat = trackMat(
    new THREE.MeshLambertMaterial({
      map: northPlaqueTex,
      emissiveMap: northPlaqueTex,
      emissive: new THREE.Color(0x4a3414),
      emissiveIntensity: 0.38,
    }),
  );
  northPlaqueMat.userData.dynamicMaterial = true;
  const basePlaqueColor = northPlaqueMat.color.clone();
  const plaqueMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.65, 0.88, 0.12)),
    northPlaqueMat,
  );
  plaqueMesh.position.set(0, 3.74, gateZ - 0.92);
  plaqueMesh.rotation.y = Math.PI;
  group.add(plaqueMesh);

  // Gatehouse Upper Watchtower Hall + Collapsing Roof Assembly
  const gateTowerHallGroup = new THREE.Group();
  gateTowerHallGroup.position.set(0, 4.26, gateZ);
  group.add(gateTowerHallGroup);

  const towerDeck = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(7.2, 0.24, 2.55)),
    cityCarvedStoneMat,
  );
  towerDeck.position.set(0, 0, 0);
  gateTowerHallGroup.add(towerDeck);

  const towerHall = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(5.1, 1.68, 1.85)),
    plasterWallMat,
  );
  towerHall.position.set(0, 0.94, 0);
  towerHall.castShadow = true;
  gateTowerHallGroup.add(towerHall);

  for (const cx of [-2.45, -1.22, 1.22, 2.45]) {
    for (const cz of [-0.94, 0.94]) {
      const tCol = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.07, 0.08, 1.72, 6)),
        cityVermilionMat,
      );
      tCol.position.set(cx, 0.96, cz);
      gateTowerHallGroup.add(tCol);
    }
  }
  for (const wx of [-1.75, 0, 1.75]) {
    const win = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.76, 0.72, 0.08)),
      cityWindowMat,
    );
    win.position.set(wx, 1.0, -0.94);
    gateTowerHallGroup.add(win);
  }
  mergeStaticMeshesByMaterial(gateTowerHallGroup, { freezeMatrices: true, trackGeo });

  const gateTowerRoofGroup = new THREE.Group();
  gateTowerRoofGroup.position.set(0, 6.08, gateZ);
  group.add(gateTowerRoofGroup);

  const towerRoofGeo = trackGeo(new THREE.ConeGeometry(4.2, 1.45, 4));
  towerRoofGeo.rotateY(Math.PI / 4);
  const towerRoof = new THREE.Mesh(towerRoofGeo, cityRoofMat);
  towerRoof.position.set(0, 0.54, 0);
  towerRoof.scale.set(1.22, 1.0, 0.56);
  towerRoof.castShadow = true;
  gateTowerRoofGroup.add(towerRoof);

  const towerRidge = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(4.45, 0.16, 0.2)),
    cityRoofRidgeMat,
  );
  towerRidge.position.set(0, 1.2, 0);
  gateTowerRoofGroup.add(towerRidge);
  mergeStaticMeshesByMaterial(gateTowerRoofGroup, { freezeMatrices: true, trackGeo });

  // =========================================================================
  // 3. DESTRUCTIBLE INSTANCED MERLONS ALONG ALL CITY WALLS (Shatter & Break!)
  // =========================================================================
  interface MerlonSlot {
    mx: number;
    my: number;
    mz: number;
    ry: number;
    damage: number;
    tiltSign: number;
  }
  const merlonSlots: MerlonSlot[] = [];
  const parapetY = wallH + 0.42;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      merlonSlots.push({
        mx: side * (4.3 + i * 1.32),
        my: parapetY,
        mz: gateZ - 0.46,
        ry: 0,
        damage: 0,
        tiltSign: ((i + (side > 0 ? 1 : 0)) % 2 === 0 ? 1 : -1),
      });
      merlonSlots.push({
        mx: side * (4.3 + i * 1.32),
        my: parapetY,
        mz: SOUTH_CITY_SOUTH_WALL_Z + 0.46,
        ry: 0,
        damage: 0,
        tiltSign: ((i + (side > 0 ? 0 : 1)) % 2 === 0 ? 1 : -1),
      });
    }
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 10; i++) {
      merlonSlots.push({
        mx: side * (SOUTH_CITY_HALF_W + 0.46),
        my: parapetY - 0.15,
        mz: 42.2 + i * 1.42,
        ry: Math.PI / 2,
        damage: 0,
        tiltSign: (i % 2 === 0 ? 1 : -1),
      });
    }
  }

  const merlonGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.56, 0.24));
  const merlonInst = new THREE.InstancedMesh(merlonGeo, cityBrickMat, merlonSlots.length);
  merlonInst.castShadow = true;
  merlonInst.receiveShadow = true;
  const _merlonDummy = new THREE.Object3D();

  const syncMerlons = () => {
    for (let m = 0; m < merlonSlots.length; m++) {
      const mp = merlonSlots[m];
      if (mp.damage >= 0.85) {
        _merlonDummy.position.set(0, -140, 0);
        _merlonDummy.scale.setScalar(0.0001);
      } else {
        const drop = mp.damage * 0.46;
        const scaleY = Math.max(0.24, 1 - mp.damage * 0.72);
        const skew = mp.damage * 0.55 * mp.tiltSign;
        _merlonDummy.position.set(mp.mx, mp.my - drop, mp.mz);
        _merlonDummy.rotation.set(skew * 0.6, mp.ry + skew * 0.4, skew);
        _merlonDummy.scale.set(1 - mp.damage * 0.25, scaleY, 1);
      }
      _merlonDummy.updateMatrix();
      merlonInst.setMatrixAt(m, _merlonDummy.matrix);
    }
    merlonInst.instanceMatrix.needsUpdate = true;
  };
  syncMerlons();
  group.add(merlonInst);

  // =========================================================================
  // 4. INTERIOR TOWN QUARTERS (4 MULTI-PART COMPOSITE BUILDINGS WITH COLLAPSIBLE ROOFS)
  // =========================================================================
  interface TownBuildingSector {
    group: THREE.Group;
    roofGroup: THREE.Group;
    roofBaseY: number;
    centerX: number;
    centerZ: number;
    baseY: number;
    roofY: number;
    damage: number;
    fireIntensity: number;
    tiltSignX: number;
    tiltSignZ: number;
  }
  const buildingSectors: TownBuildingSector[] = [];

  const buildTownHallBuilding = (opts: {
    cx: number;
    cz: number;
    w: number;
    d: number;
    h: number;
    faceDir: 1 | -1;
    twoStory?: boolean;
    hasAwning?: boolean;
    hasBellTower?: boolean;
    plaqueText?: string;
    plaqueBg?: string;
  }) => {
    const bGroup = new THREE.Group();
    bGroup.position.set(opts.cx, 0.06, opts.cz);
    group.add(bGroup);

    const basePlinth = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(opts.w + 0.35, 0.34, opts.d + 0.35)),
      cityStonePlinthMat,
    );
    basePlinth.position.y = 0.17;
    basePlinth.receiveShadow = true;
    bGroup.add(basePlinth);

    const lowerH = opts.twoStory ? opts.h * 0.56 : opts.h;
    const lowerWall = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(opts.w, lowerH, opts.d)),
      cityBrickMat,
    );
    lowerWall.position.y = 0.34 + lowerH * 0.5;
    lowerWall.castShadow = true;
    lowerWall.receiveShadow = true;
    bGroup.add(lowerWall);

    let topWallY = 0.34 + lowerH;

    if (opts.twoStory) {
      const upperH = opts.h * 0.44;
      const upperWall = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(opts.w - 0.18, upperH, opts.d - 0.18)),
        plasterWallMat,
      );
      upperWall.position.y = topWallY + upperH * 0.5;
      upperWall.castShadow = true;
      upperWall.receiveShadow = true;
      bGroup.add(upperWall);

      const midEave = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(opts.w + 0.42, 0.16, opts.d + 0.42)),
        cityDarkTimberMat,
      );
      midEave.position.y = topWallY;
      bGroup.add(midEave);

      topWallY += upperH;
    }

    const frontX = opts.faceDir * (opts.w * 0.5 + 0.04);
    const doorMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.1, 1.55, 1.15)),
      cityDarkTimberMat,
    );
    doorMesh.position.set(frontX, 0.34 + 0.78, 0);
    bGroup.add(doorMesh);

    for (const wz of [-opts.d * 0.29, opts.d * 0.29]) {
      const win = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.08, 0.85, 0.85)),
        cityWindowMat,
      );
      win.position.set(frontX, 0.34 + lowerH * 0.54, wz);
      bGroup.add(win);

      const col = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.07, 0.08, lowerH, 6)),
        cityVermilionMat,
      );
      col.position.set(frontX + opts.faceDir * 0.28, 0.34 + lowerH * 0.5, wz * 1.18);
      bGroup.add(col);
    }

    if (opts.hasAwning) {
      const awning = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.92, 0.08, opts.d * 0.88)),
        cityAwningMat,
      );
      awning.position.set(frontX + opts.faceDir * 0.42, 0.34 + lowerH * 0.8, 0);
      awning.rotation.z = -opts.faceDir * 0.26;
      bGroup.add(awning);
    }

    if (opts.plaqueText) {
      const pTex = createSouthCityPlaqueTexture(
        opts.plaqueText,
        opts.plaqueBg ?? '#4c1812',
        '#e2b54c',
        '#fce6a6',
        96,
        384,
        144,
      );
      localTextures.push(pTex);
      const pMat = trackMat(
        new THREE.MeshStandardMaterial({
          map: pTex,
          roughness: 0.42,
          metalness: 0.22,
        }),
      );
      const sign = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.08, 0.46, 1.48)),
        pMat,
      );
      sign.position.set(frontX + opts.faceDir * 0.14, 0.34 + lowerH * 0.86, 0);
      bGroup.add(sign);
    }

    mergeStaticMeshesByMaterial(bGroup, {
      freezeMatrices: true,
      trackGeo,
    });

    // Separate Roof + Bell Tower assembly so roofs cave inward & buckle independently when bombed!
    const roofGroup = new THREE.Group();
    roofGroup.position.set(0, topWallY, 0);
    bGroup.add(roofGroup);

    const roofGeo = trackGeo(new THREE.ConeGeometry(Math.max(opts.w, opts.d) * 0.78, 1.55, 4));
    roofGeo.rotateY(Math.PI / 4);
    const roof = new THREE.Mesh(roofGeo, cityRoofMat);
    roof.position.y = 0.72;
    roof.scale.set((opts.w + 0.85) / Math.max(opts.w, opts.d), 1.0, (opts.d + 0.85) / Math.max(opts.w, opts.d));
    roof.castShadow = true;
    roofGroup.add(roof);

    const ridge = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.2, 0.16, opts.d * 0.74)),
      cityRoofRidgeMat,
    );
    ridge.position.y = 1.46;
    roofGroup.add(ridge);

    if (opts.hasBellTower) {
      const bTowerBase = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(2.1, 2.2, 2.1)),
        darkPlasterMat,
      );
      bTowerBase.position.set(0.65, 1.1, 0.65);
      bTowerBase.castShadow = true;
      roofGroup.add(bTowerBase);

      const bRoofGeo = trackGeo(new THREE.ConeGeometry(1.82, 1.25, 4));
      bRoofGeo.rotateY(Math.PI / 4);
      const bRoof = new THREE.Mesh(bRoofGeo, cityRoofMat);
      bRoof.position.set(0.65, 2.75, 0.65);
      bRoof.castShadow = true;
      roofGroup.add(bRoof);
    }

    mergeStaticMeshesByMaterial(roofGroup, {
      freezeMatrices: true,
      trackGeo,
    });

    buildingSectors.push({
      group: bGroup,
      roofGroup,
      roofBaseY: topWallY,
      centerX: opts.cx,
      centerZ: opts.cz,
      baseY: 0.06,
      roofY: topWallY + (opts.hasBellTower ? 2.8 : 1.5),
      damage: 0,
      fireIntensity: 0,
      tiltSignX: opts.cx < 0 ? 1 : -1,
      tiltSignZ: opts.cz < 50 ? 1 : -1,
    });
  };

  buildTownHallBuilding({
    cx: -7.6,
    cz: 46.2,
    w: 4.5,
    d: 4.2,
    h: 3.15,
    faceDir: 1,
    twoStory: true,
    plaqueText: '鎮 守 署',
    plaqueBg: '#2e1615',
  });

  buildTownHallBuilding({
    cx: 7.6,
    cz: 46.2,
    w: 4.5,
    d: 4.2,
    h: 3.05,
    faceDir: -1,
    twoStory: true,
    hasAwning: true,
    plaqueText: '同 興 號',
    plaqueBg: '#5a1e12',
  });

  buildTownHallBuilding({
    cx: -7.6,
    cz: 52.8,
    w: 4.7,
    d: 4.2,
    h: 2.6,
    faceDir: 1,
    twoStory: false,
    plaqueText: '軍 需 庫',
    plaqueBg: '#222629',
  });

  buildTownHallBuilding({
    cx: 7.6,
    cz: 52.8,
    w: 4.7,
    d: 4.2,
    h: 2.75,
    faceDir: -1,
    twoStory: false,
    hasBellTower: true,
  });

  // =========================================================================
  // 5. TOWN PLAZA PROPS, GARRISON FLAGPOLE (TILTS UNDER DAMAGE), STREET LANTERNS
  // =========================================================================
  const flagAssembly = new THREE.Group();
  flagAssembly.position.set(-3.8, 0.04, 43.2);
  group.add(flagAssembly);

  const flagPole = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.036, 0.048, 4.1, 7)),
    cityDarkTimberMat,
  );
  flagPole.position.set(0, 2.04, 0);
  flagPole.castShadow = true;
  flagAssembly.add(flagPole);

  const flagFinial = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(0.07, 0.22, 6)),
    mats.steelBlade,
  );
  flagFinial.position.set(0, 4.14, 0);
  flagAssembly.add(flagFinial);

  const warFlagCloth = createHoistedFlagGeometry(1.32, 0.78, 12, 7);
  trackGeo(warFlagCloth.geometry);
  const warFlagDmg: DestructibleFlagInstance = createDestructibleFlag({
    width: 256,
    height: 160,
    seed: 1.7,
    sourceTexture: enemyFlagTex,
    baseMaterial: enemyFlagMat,
    scrapColors: [0x1e1b1d, 0xa61d24, 0xd4cab8, 0x3b1f18],
    severity: 'heavy',
  });
  const warFlagMesh = new THREE.Mesh(
    warFlagCloth.geometry,
    warFlagDmg.material,
  );
  warFlagMesh.position.set(0.03, 3.6, 0);
  warFlagMesh.castShadow = true;
  flagAssembly.add(warFlagMesh);

  // =========================================================================
  // 5B. MANCHUKUO FIVE-COLOR FLAGS ATOP CITY WALLS, GATE TOWER & BASTIONS (城上滿洲五色旗)
  // =========================================================================
  interface WallFlagEntry {
    assembly: THREE.Group;
    cloth: ReturnType<typeof createHoistedFlagGeometry>;
    mesh: THREE.Mesh;
    dmg: DestructibleFlagInstance;
    flagCenterOffsetY: number;
    baseX: number;
    baseY: number;
    baseZ: number;
    phase: number;
    anchorType: 'gateRoof' | 'northWall' | 'pavilion' | 'southCorner';
    tiltSign: number;
    pavIndex?: number;
  }
  const wallFlagSpecs: Array<{
    x: number;
    y: number;
    z: number;
    poleH: number;
    flagW: number;
    flagH: number;
    phase: number;
    anchorType: WallFlagEntry['anchorType'];
    tiltSign: number;
    pavIndex?: number;
    hasSocketBase?: boolean;
  }> = [
    // Center Gatehouse Roof Ridge — giant flagship Five-Color Banner above "南 關 小 城"
    { x: 0, y: 7.22, z: gateZ, poleH: 3.55, flagW: 2.38, flagH: 1.44, phase: 0.4, anchorType: 'gateRoof', tiltSign: -1, hasSocketBase: true },
    // North Curtain Wall Wings — bold left & right flags flanking the gate tower
    { x: -6.8, y: 3.74, z: gateZ - 0.14, poleH: 3.15, flagW: 1.82, flagH: 1.1, phase: 1.35, anchorType: 'northWall', tiltSign: -1, hasSocketBase: true },
    { x: 6.8, y: 3.74, z: gateZ - 0.14, poleH: 3.15, flagW: 1.82, flagH: 1.1, phase: 2.25, anchorType: 'northWall', tiltSign: 1, hasSocketBase: true },
    // Front NW & NE Corner Watch Pavilion Peaks
    { x: -SOUTH_CITY_HALF_W, y: 7.22, z: gateZ, poleH: 2.85, flagW: 1.68, flagH: 1.02, phase: 3.1, anchorType: 'pavilion', tiltSign: -1, pavIndex: 0 },
    { x: SOUTH_CITY_HALF_W, y: 7.22, z: gateZ, poleH: 2.85, flagW: 1.68, flagH: 1.02, phase: 4.05, anchorType: 'pavilion', tiltSign: 1, pavIndex: 1 },
    // Rear SW & SE Corner Bastions (visible from flank & aerial angles)
    { x: -SOUTH_CITY_HALF_W, y: 4.18, z: SOUTH_CITY_SOUTH_WALL_Z, poleH: 2.95, flagW: 1.65, flagH: 1.0, phase: 4.95, anchorType: 'southCorner', tiltSign: -1, hasSocketBase: true },
    { x: SOUTH_CITY_HALF_W, y: 4.18, z: SOUTH_CITY_SOUTH_WALL_Z, poleH: 2.95, flagW: 1.65, flagH: 1.0, phase: 5.7, anchorType: 'southCorner', tiltSign: 1, hasSocketBase: true },
  ];
  const wallFlagFinialBallGeo = trackGeo(new THREE.SphereGeometry(0.068, 8, 6));
  const wallFlagFinialTipGeo = trackGeo(new THREE.ConeGeometry(0.056, 0.22, 6));
  const wallFlagSocketGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.15, 0.22, 8));
  const flagScraps = createFlagScrapSystem(trackGeo, trackMat, 56);
  group.add(flagScraps.mesh);
  const manchuWallFlags: WallFlagEntry[] = wallFlagSpecs.map((spec, wfIdx) => {
    const asm = new THREE.Group();
    asm.position.set(spec.x, spec.y, spec.z);
    group.add(asm);

    if (spec.hasSocketBase) {
      const sock = new THREE.Mesh(wallFlagSocketGeo, ironGateMat);
      sock.position.set(0, 0.1, 0);
      sock.castShadow = true;
      asm.add(sock);
    }

    const pole = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.032, 0.044, spec.poleH, 7)),
      cityDarkTimberMat,
    );
    pole.position.set(0, spec.poleH * 0.5, 0);
    pole.castShadow = true;
    asm.add(pole);

    const fBall = new THREE.Mesh(wallFlagFinialBallGeo, flagBrassMat);
    fBall.position.set(0, spec.poleH + 0.04, 0);
    asm.add(fBall);

    const fTip = new THREE.Mesh(wallFlagFinialTipGeo, flagBrassMat);
    fTip.position.set(0, spec.poleH + 0.19, 0);
    asm.add(fTip);

    const dmg = createDestructibleFlag({
      width: 256,
      height: 156,
      seed: 11.3 + wfIdx * 7.9,
      sourceTexture: manchukuoFlagTex,
      baseMaterial: manchukuoFlagMat,
      scrapColors: [0xf2c21a, 0xc8232c, 0x1b4b9c, 0xf5f4f0, 0x1c1816],
      severity: 'heavy',
    });
    const cloth = createHoistedFlagGeometry(spec.flagW, spec.flagH, 12, 7);
    trackGeo(cloth.geometry);
    const flagCenterOffsetY = spec.poleH - spec.flagH * 0.5 - 0.08;
    const mesh = new THREE.Mesh(cloth.geometry, dmg.material);
    mesh.position.set(0.034, flagCenterOffsetY, 0);
    mesh.castShadow = true;
    asm.add(mesh);

    return {
      assembly: asm,
      cloth,
      mesh,
      dmg,
      flagCenterOffsetY,
      baseX: spec.x,
      baseY: spec.y,
      baseZ: spec.z,
      phase: spec.phase,
      anchorType: spec.anchorType,
      tiltSign: spec.tiltSign,
      pavIndex: spec.pavIndex,
    };
  });

  const propsGroup = new THREE.Group();
  group.add(propsGroup);
  const crateGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.42, 0.48));
  for (const [cx, cz, ry] of [
    [-4.85, 45.1, 0.18],
    [-4.45, 45.65, -0.25],
    [-4.8, 51.4, 0.12],
    [4.8, 45.2, -0.15],
  ]) {
    const cr = new THREE.Mesh(crateGeo, crateMat);
    cr.position.set(cx, 0.26, cz);
    cr.rotation.y = ry;
    propsGroup.add(cr);
  }

  const lampPostGeo = trackGeo(new THREE.CylinderGeometry(0.04, 0.055, 2.55, 6));
  const lanternBulbGeo = trackGeo(new THREE.SphereGeometry(0.16, 8, 6));
  const emberMeshes: THREE.Mesh[] = [];
  for (const [lx, lz] of [
    [-3.4, 43.8],
    [3.4, 43.8],
    [-3.4, 51.0],
    [3.4, 51.0],
  ]) {
    const post = new THREE.Mesh(lampPostGeo, cityDarkTimberMat);
    post.position.set(lx, 1.3, lz);
    propsGroup.add(post);

    const arm = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.42, 0.06, 0.06)),
      cityDarkTimberMat,
    );
    arm.position.set(lx + (lx < 0 ? 0.18 : -0.18), 2.52, lz);
    propsGroup.add(arm);

    const bulb = new THREE.Mesh(lanternBulbGeo, emberMat);
    bulb.position.set(lx + (lx < 0 ? 0.34 : -0.34), 2.34, lz);
    group.add(bulb);
    emberMeshes.push(bulb);
  }

  const brazierRing = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.32, 0.24, 0.24, 8)),
    ironGateMat,
  );
  brazierRing.position.set(-4.35, 0.18, 44.3);
  propsGroup.add(brazierRing);
  const brazierEmber = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.24, 7, 5)),
    emberMat,
  );
  brazierEmber.position.set(-4.35, 0.3, 44.3);
  brazierEmber.scale.set(1.1, 0.55, 1.1);
  group.add(brazierEmber);
  emberMeshes.push(brazierEmber);

  mergeStaticMeshesByMaterial(propsGroup, { freezeMatrices: true, trackGeo });

  // =========================================================================
  // 6. PROGRESSIVE DESTRUCTION: CRATERS, WALL BREACHES, RUBBLE, TILE SHARDS, TIMBERS, ASH & FIRES
  // =========================================================================
  const MAX_CRATERS = 36;
  const scorchTex = createScorchCraterTexture();
  localTextures.push(scorchTex);
  const craterMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: scorchTex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      userData: { dynamicMaterial: true },
    }),
  );
  const craterGeo = trackGeo(new THREE.PlaneGeometry(1.0, 1.0));
  craterGeo.rotateX(-Math.PI / 2);
  const craterInst = new THREE.InstancedMesh(craterGeo, craterMat, MAX_CRATERS);
  craterInst.frustumCulled = false;

  const MAX_WALL_BREACHES = 48;
  const breachMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0x1d1a18,
    }),
  );
  const breachGeo = trackGeo(new THREE.DodecahedronGeometry(0.56, 0));
  const wallBreachInst = new THREE.InstancedMesh(breachGeo, breachMat, MAX_WALL_BREACHES);
  wallBreachInst.castShadow = true;
  wallBreachInst.frustumCulled = false;

  const MAX_RUBBLE_BRICKS = 120;
  const rubbleMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0x524c47,
    }),
  );
  const rubbleGeo = trackGeo(new THREE.DodecahedronGeometry(0.32, 0));
  const rubbleInst = new THREE.InstancedMesh(rubbleGeo, rubbleMat, MAX_RUBBLE_BRICKS);
  rubbleInst.castShadow = true;
  rubbleInst.receiveShadow = true;
  rubbleInst.frustumCulled = false;

  const MAX_TILE_SHARDS = 96;
  const tileShardMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0x2c2f34,
    }),
  );
  const tileShardGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.06, 0.34));
  const tileShardInst = new THREE.InstancedMesh(tileShardGeo, tileShardMat, MAX_TILE_SHARDS);
  tileShardInst.castShadow = true;
  tileShardInst.frustumCulled = false;

  const MAX_TIMBER_SPLINTERS = 54;
  const timberMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0x2b1d15,
    }),
  );
  const timberGeo = trackGeo(new THREE.BoxGeometry(1.15, 0.14, 0.16));
  const timberInst = new THREE.InstancedMesh(timberGeo, timberMat, MAX_TIMBER_SPLINTERS);
  timberInst.castShadow = true;
  timberInst.frustumCulled = false;

  const MAX_ASH_DRIFT = 96;
  const ashMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x3b3530,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      userData: { dynamicMaterial: true },
    }),
  );
  const ashGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.08, 0.14));
  const ashDriftInst = new THREE.InstancedMesh(ashGeo, ashMat, MAX_ASH_DRIFT);
  ashDriftInst.frustumCulled = false;
  ashDriftInst.visible = false;

  const _fxDummy = new THREE.Object3D();
  const hidePool = (inst: THREE.InstancedMesh, count: number) => {
    for (let i = 0; i < count; i++) {
      _fxDummy.position.set(0, -140, 0);
      _fxDummy.scale.setScalar(0.0001);
      _fxDummy.updateMatrix();
      inst.setMatrixAt(i, _fxDummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
  };
  hidePool(craterInst, MAX_CRATERS);
  hidePool(wallBreachInst, MAX_WALL_BREACHES);
  hidePool(rubbleInst, MAX_RUBBLE_BRICKS);
  hidePool(tileShardInst, MAX_TILE_SHARDS);
  hidePool(timberInst, MAX_TIMBER_SPLINTERS);
  hidePool(ashDriftInst, MAX_ASH_DRIFT);

  group.add(craterInst);
  group.add(wallBreachInst);
  group.add(rubbleInst);
  group.add(tileShardInst);
  group.add(timberInst);
  group.add(ashDriftInst);

  interface AshParticle {
    x: number;
    y: number;
    z: number;
    riseRate: number;
    sway: number;
    phase: number;
    spin: number;
    scale: number;
  }
  const ashParticles: AshParticle[] = [];

  const MAX_FIRE_SITES = 28;
  const fireSites: Array<{
    x: number;
    y: number;
    z: number;
    intensity: number;
    phase: number;
  }> = [];

  const flameGeo = trackGeo(new THREE.ConeGeometry(0.48, 2.0, 6));
  flameGeo.translate(0, 0.9, 0);
  const flameMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff7b1c,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const flameInst = new THREE.InstancedMesh(flameGeo, flameMat, MAX_FIRE_SITES);
  flameInst.frustumCulled = false;
  flameInst.visible = false;
  group.add(flameInst);

  const MAX_SMOKE_PUFFS = MAX_FIRE_SITES * 2;
  const smokeGeo = trackGeo(new THREE.SphereGeometry(0.88, 7, 6));
  const smokeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x221e1c,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    }),
  );
  const smokeInst = new THREE.InstancedMesh(smokeGeo, smokeMat, MAX_SMOKE_PUFFS);
  smokeInst.frustumCulled = false;
  smokeInst.visible = false;
  group.add(smokeInst);

  const repairWorkerMat = trackMat(new THREE.MeshLambertMaterial({ color: 0x45423d }));
  const enemyRepairWorkers: Array<{ rig: CraftsmanRig; bx: number; bz: number; yaw: number; phase: number }> = [
    { bx: -2.4, bz: gateZ - 1.4, yaw: 0, phase: 0.4 },
    { bx: -4.9, bz: 46.2, yaw: -Math.PI / 2, phase: 2.1 },
    { bx: 4.9, bz: 46.2, yaw: Math.PI / 2, phase: 3.8 },
  ].map((spec) => {
    const rig = createCraftsman(mats, trackGeo, repairWorkerMat, 'cap', false);
    optimizeCraftsmanRig(rig, undefined, trackGeo);
    rig.root.position.set(spec.bx, 0.08, spec.bz);
    rig.root.rotation.y = spec.yaw;
    rig.root.visible = false;
    group.add(rig.root);
    return { rig, ...spec };
  });

  const sectorDamage: Record<SouthCitySectorKey, number> = {
    northGateTower: 0,
    northWalls: 0,
    westQuarter: 0,
    eastQuarter: 0,
    southWalls: 0,
  };

  let nextCraterIdx = 0;
  let nextBreachIdx = 0;
  let nextRubbleIdx = 0;
  let nextTileIdx = 0;
  let nextTimberIdx = 0;
  let impactSeed = 1;
  let merlonsDirty = false;
  let totalImpacts = 0;
  let lastBombardAge = 99;

  const getAverageDamage = () =>
    (sectorDamage.northGateTower +
      sectorDamage.northWalls +
      sectorDamage.westQuarter +
      sectorDamage.eastQuarter +
      sectorDamage.southWalls) /
    5;

  const getCityIntegrity = () => Math.max(0, 1 - getAverageDamage());

  const getRuinedSectorCount = () => {
    let count = 0;
    if (sectorDamage.northGateTower >= 0.45) count += 1;
    if (sectorDamage.northWalls >= 0.45) count += 1;
    if (sectorDamage.westQuarter >= 0.45) count += 1;
    if (sectorDamage.eastQuarter >= 0.45) count += 1;
    if (sectorDamage.southWalls >= 0.45) count += 1;
    return count;
  };

  const TARGET_ZONES: Array<{ sector: SouthCitySectorKey; x: number; z: number }> = [
    { sector: 'northGateTower', x: SOUTH_CITY_CENTER_X, z: 40.4 },
    { sector: 'westQuarter', x: SOUTH_CITY_CENTER_X - 7.6, z: 46.2 },
    { sector: 'eastQuarter', x: SOUTH_CITY_CENTER_X + 7.6, z: 46.2 },
    { sector: 'northWalls', x: SOUTH_CITY_CENTER_X - 7.8, z: 40.4 },
    { sector: 'northWalls', x: SOUTH_CITY_CENTER_X + 7.8, z: 40.4 },
    { sector: 'westQuarter', x: SOUTH_CITY_CENTER_X - 7.6, z: 52.8 },
    { sector: 'eastQuarter', x: SOUTH_CITY_CENTER_X + 7.6, z: 52.8 },
    { sector: 'southWalls', x: SOUTH_CITY_CENTER_X, z: 56.6 },
  ];

  const getBombardmentTarget = (seedIdx = 0) => {
    // Prefer targets in sectors that still have standing structures (< 95% damaged), cycling smoothly
    const standing = TARGET_ZONES.filter((tz) => sectorDamage[tz.sector] < 0.95);
    const pool = standing.length > 0 ? standing : TARGET_ZONES;
    const picked = pool[Math.abs(seedIdx) % pool.length];
    return { x: picked.x, z: picked.z };
  };

  const registerBombImpact = (
    worldX: number,
    worldZ: number,
    blastRadius = 6.2,
    rawDamage = 0.22,
    isHeavy = true,
  ) => {
    const lx = worldX - SOUTH_CITY_CENTER_X;
    const lz = worldZ;
    // Wide South Small City & approach ramp footprint
    if (Math.abs(lx) > 17.5 || lz < 37.0 || lz > 61.5) return;

    impactSeed += 1;
    totalImpacts += 1;
    lastBombardAge = 0;

    const cx = THREE.MathUtils.clamp(lx, -12.8, 12.8);
    const cz = THREE.MathUtils.clamp(lz, 38.6, 58.2);

    // 1. Stamp persistent scorched crater on road, plaza, wall-top, or gatehouse deck
    const onNorthWallTop = Math.abs(cz - gateZ) < 1.35 && Math.abs(cx) > 3.1;
    const onSideWallTop =
      Math.abs(Math.abs(cx) - SOUTH_CITY_HALF_W) < 1.15 && cz >= gateZ && cz <= SOUTH_CITY_SOUTH_WALL_Z;
    const craterY = onNorthWallTop || onSideWallTop ? 3.74 : 0.088 + (nextCraterIdx % 5) * 0.003;
    const cIdx = nextCraterIdx % MAX_CRATERS;
    nextCraterIdx += 1;
    const cScale = (isHeavy ? 2.4 : 1.55) + Math.abs(Math.sin(impactSeed * 3.7)) * 1.65;
    _fxDummy.position.set(cx, craterY, cz);
    _fxDummy.rotation.set(0, (impactSeed * 1.9) % (Math.PI * 2), 0);
    _fxDummy.scale.set(cScale, 1, cScale);
    _fxDummy.updateMatrix();
    craterInst.setMatrixAt(cIdx, _fxDummy.matrix);
    craterInst.instanceMatrix.needsUpdate = true;

    // 2. Accumulate structural damage across the 5 South City sectors (NO 0.85 cap — levels all the way to 100% ruin!)
    const sectorKeys: SouthCitySectorKey[] = [
      'northGateTower',
      'northWalls',
      'westQuarter',
      'eastQuarter',
      'southWalls',
    ];
    for (let s = 0; s < sectorKeys.length; s++) {
      const key = sectorKeys[s];
      let sx = SOUTH_SECTOR_CENTERS[key][0];
      const sz = SOUTH_SECTOR_CENTERS[key][1];
      if (key === 'northWalls') {
        sx = cx < 0 ? -7.5 : 7.5;
      }
      const dist = Math.hypot(cx - sx, cz - sz);
      const effRange = Math.max(blastRadius + 5.0, 9.2);
      if (dist <= effRange) {
        const w = Math.max(0.18, 1 - dist / effRange);
        sectorDamage[key] = Math.min(1.0, sectorDamage[key] + rawDamage * w);
      }
    }

    // Also update individual town building slumping & local fires
    for (let b = 0; b < buildingSectors.length; b++) {
      const sec = buildingSectors[b];
      const dist = Math.hypot(cx - sec.centerX, cz - sec.centerZ);
      const effRange = Math.max(blastRadius + 4.8, 9.0);
      if (dist <= effRange) {
        const w = Math.max(0.18, 1 - dist / effRange);
        sec.damage = Math.min(1.0, sec.damage + rawDamage * 1.15 * w);
        sec.fireIntensity = Math.min(1.0, sec.fireIntensity + (0.55 + rawDamage * 1.5) * w);
      }
    }

    // 3. Shatter nearby perimeter battlements (merlons)
    for (let m = 0; m < merlonSlots.length; m++) {
      const ms = merlonSlots[m];
      const mDist = Math.hypot(cx - ms.mx, cz - ms.mz);
      if (mDist <= blastRadius * 0.92) {
        const mDmg = rawDamage * 1.45 * (1 - mDist / (blastRadius * 1.05));
        if (mDmg > 0) {
          ms.damage = Math.min(1.0, ms.damage + mDmg);
          merlonsDirty = true;
        }
      }
    }

    // 4. Add jagged masonry wall breach chunks around walls, gatehouse & bastions
    if (
      Math.abs(cz - gateZ) < 4.5 ||
      Math.abs(cz - SOUTH_CITY_SOUTH_WALL_Z) < 4.5 ||
      Math.abs(cx) > 8.2
    ) {
      const bCount = isHeavy ? 2 : 1;
      for (let bi = 0; bi < bCount; bi++) {
        const bIdx = nextBreachIdx % MAX_WALL_BREACHES;
        nextBreachIdx += 1;
        const bx = THREE.MathUtils.clamp(cx + Math.sin(impactSeed * 2.9 + bi * 2.3) * 1.2, -12.6, 12.6);
        const bz = THREE.MathUtils.clamp(cz + Math.cos(impactSeed * 3.1 + bi * 1.9) * 0.9, 39.4, 57.6);
        const by = 1.6 + Math.abs(Math.sin(impactSeed * 1.7 + bi)) * 2.2;
        _fxDummy.position.set(bx, by, bz);
        _fxDummy.rotation.set(
          Math.sin(impactSeed + bi) * 0.9,
          (impactSeed * 1.4 + bi) % 6.28,
          Math.cos(impactSeed + bi) * 0.9,
        );
        const bs = 0.7 + Math.abs(Math.cos(impactSeed * 2.1 + bi)) * 0.72;
        _fxDummy.scale.set(bs * 1.2, bs * 0.85, bs);
        _fxDummy.updateMatrix();
        wallBreachInst.setMatrixAt(bIdx, _fxDummy.matrix);
      }
      wallBreachInst.instanceMatrix.needsUpdate = true;
    }

    // 5. Scatter broken brick rubble piles, shattered roof tile shards & charred timber beams
    const brickCount = isHeavy ? 6 : 4;
    for (let r = 0; r < brickCount; r++) {
      const rIdx = nextRubbleIdx % MAX_RUBBLE_BRICKS;
      nextRubbleIdx += 1;
      const ang = (impactSeed * 2.39996 + r * 1.09) % (Math.PI * 2);
      const dist = 0.45 + ((r + (impactSeed % 3)) * 0.65);
      const rx = THREE.MathUtils.clamp(cx + Math.cos(ang) * dist, -13.2, 13.2);
      const rz = THREE.MathUtils.clamp(cz + Math.sin(ang) * dist, 38.5, 58.2);
      _fxDummy.position.set(rx, 0.14 + Math.abs(Math.sin(ang * 2)) * 0.12, rz);
      _fxDummy.rotation.set(Math.sin(ang * 2.1) * 0.8, ang, Math.cos(ang * 1.7) * 0.8);
      const rs = (isHeavy ? 0.95 : 0.7) + Math.abs(Math.sin(impactSeed + r * 1.7)) * 0.95;
      _fxDummy.scale.set(rs * 1.15, rs * 0.8, rs);
      _fxDummy.updateMatrix();
      rubbleInst.setMatrixAt(rIdx, _fxDummy.matrix);
    }
    rubbleInst.instanceMatrix.needsUpdate = true;

    const tileCount = isHeavy ? 5 : 3;
    for (let t = 0; t < tileCount; t++) {
      const tIdx = nextTileIdx % MAX_TILE_SHARDS;
      nextTileIdx += 1;
      const ang = (impactSeed * 1.73 + t * 1.41) % (Math.PI * 2);
      const dist = 0.65 + t * 0.72;
      const tx = THREE.MathUtils.clamp(cx + Math.cos(ang) * dist, -13.2, 13.2);
      const tz = THREE.MathUtils.clamp(cz + Math.sin(ang) * dist, 38.5, 58.2);
      _fxDummy.position.set(tx, 0.11 + (t % 2) * 0.04, tz);
      _fxDummy.rotation.set((t - 1) * 0.25, ang, Math.sin(ang) * 0.32);
      const ts = 0.75 + Math.abs(Math.cos(impactSeed + t * 2.1)) * 0.8;
      _fxDummy.scale.set(ts, 0.85, ts * 0.9);
      _fxDummy.updateMatrix();
      tileShardInst.setMatrixAt(tIdx, _fxDummy.matrix);
    }
    tileShardInst.instanceMatrix.needsUpdate = true;

    const timberCount = isHeavy ? 3 : 2;
    for (let w = 0; w < timberCount; w++) {
      const wIdx = nextTimberIdx % MAX_TIMBER_SPLINTERS;
      nextTimberIdx += 1;
      const ang = (impactSeed * 3.11 + w * 2.09) % (Math.PI * 2);
      const dist = 0.8 + w * 0.95;
      const wx = THREE.MathUtils.clamp(cx + Math.cos(ang) * dist, -12.8, 12.8);
      const wz = THREE.MathUtils.clamp(cz + Math.sin(ang) * dist, 38.8, 58.0);
      _fxDummy.position.set(wx, 0.2 + w * 0.05, wz);
      _fxDummy.rotation.set(Math.sin(ang) * 0.45, ang, Math.cos(ang * 1.3) * 0.48);
      const ws = 0.72 + Math.abs(Math.sin(impactSeed * 2.3 + w)) * 0.85;
      _fxDummy.scale.set(ws, 0.85, 0.85);
      _fxDummy.updateMatrix();
      timberInst.setMatrixAt(wIdx, _fxDummy.matrix);
    }
    timberInst.instanceMatrix.needsUpdate = true;

    // 6. Seed drifting ash/cinder dust particles around impact
    for (let a = 0; a < 4; a++) {
      const item: AshParticle = {
        x: THREE.MathUtils.clamp(cx + (Math.sin(impactSeed * 3.3 + a) * 2.4), -13.0, 13.0),
        y: 0.8 + (a % 3) * 1.4,
        z: THREE.MathUtils.clamp(cz + (Math.cos(impactSeed * 2.7 + a) * 2.4), 38.6, 58.0),
        riseRate: 0.7 + ((impactSeed + a) % 5) * 0.22,
        sway: 0.4 + ((impactSeed + a) % 4) * 0.25,
        phase: impactSeed * 0.9 + a * 1.5,
        spin: 1.2 + (a % 3) * 0.9,
        scale: 0.65 + ((impactSeed + a) % 4) * 0.35,
      };
      if (ashParticles.length < MAX_ASH_DRIFT) {
        ashParticles.push(item);
      } else {
        ashParticles[(totalImpacts * 4 + a) % MAX_ASH_DRIFT] = item;
      }
    }

    // 7. Ignite persistent fire & smoke site right where the shell landed
    const fireY =
      Math.abs(cz - gateZ) < 1.8 && Math.abs(cx) < 3.6
        ? 4.35
        : Math.abs(cx) > 4.2 && cz > 43.0 && cz < 55.5
          ? 2.8
          : 0.28;
    const fireObj = {
      x: cx,
      y: fireY,
      z: cz,
      intensity: isHeavy ? 1.0 : 0.78,
      phase: impactSeed * 1.37,
    };
    if (fireSites.length < MAX_FIRE_SITES) {
      fireSites.push(fireObj);
    } else {
      fireSites[impactSeed % MAX_FIRE_SITES] = fireObj;
    }

    // 8. Heavily shred, scorch & blast holes through nearby enemy city flags and scatter torn cloth scraps
    const flagEffRange = Math.max(blastRadius + 7.5, 13.0);
    const plazaDist = Math.hypot(cx - flagAssembly.position.x, cz - flagAssembly.position.z);
    if (plazaDist <= flagEffRange) {
      const w = Math.max(0.28, 1 - plazaDist / flagEffRange);
      const added = warFlagDmg.applyBlastDamage(rawDamage * (isHeavy ? 2.6 : 1.65) * w);
      if (added > 0.035) {
        flagScraps.spawnBurst(
          flagAssembly.position.x + 0.6,
          flagAssembly.position.y + 3.6,
          flagAssembly.position.z,
          warFlagDmg.scrapColors,
          isHeavy ? 12 : 7,
        );
      }
    }
    for (let wfIdx = 0; wfIdx < manchuWallFlags.length; wfIdx++) {
      const wf = manchuWallFlags[wfIdx];
      const fDist = Math.hypot(cx - wf.baseX, cz - wf.baseZ);
      if (fDist <= flagEffRange) {
        const w = Math.max(0.28, 1 - fDist / flagEffRange);
        const added = wf.dmg.applyBlastDamage(rawDamage * (isHeavy ? 2.8 : 1.75) * w);
        if (added > 0.03) {
          flagScraps.spawnBurst(
            wf.assembly.position.x + 0.85,
            wf.assembly.position.y + wf.flagCenterOffsetY,
            wf.assembly.position.z,
            wf.dmg.scrapColors,
            isHeavy ? 14 : 8,
          );
        }
      }
    }
  };

  const update = (elapsedSec: number, dt: number, isNightOrFog = false) => {
    lastBombardAge += dt;

    // Gradual automatic reconstruction of South Small City (敵方城自動慢慢修)
    const preRepairAvg = getAverageDamage();
    if (preRepairAvg > 0) {
      // Repairs noticeably faster once shelling pauses (>2.5s), while still creeping up slowly under light fire
      const repairRate = lastBombardAge > 2.5 ? 0.013 : 0.0022;
      const keys: SouthCitySectorKey[] = [
        'northGateTower',
        'northWalls',
        'westQuarter',
        'eastQuarter',
        'southWalls',
      ];
      for (let k = 0; k < keys.length; k++) {
        const key = keys[k];
        if (sectorDamage[key] > 0) {
          sectorDamage[key] = Math.max(0, sectorDamage[key] - repairRate * dt);
        }
      }
      for (let b = 0; b < buildingSectors.length; b++) {
        const bs = buildingSectors[b];
        if (bs.damage > 0) {
          bs.damage = Math.max(0, bs.damage - repairRate * 1.15 * dt);
        }
      }
      for (let m = 0; m < merlonSlots.length; m++) {
        if (merlonSlots[m].damage > 0) {
          merlonSlots[m].damage = Math.max(0, merlonSlots[m].damage - repairRate * 1.45 * dt);
          merlonsDirty = true;
        }
      }
    }

    const avgDmg = getAverageDamage();
    const gateDmg = sectorDamage.northGateTower;
    const nwWallDmg = sectorDamage.northWalls;

    // If completely repaired back to pristine (< 0.005), purge leftover rubble, craters, breach chunks & ash
    if (avgDmg <= 0.004 && (nextCraterIdx > 0 || nextRubbleIdx > 0 || fireSites.length > 0)) {
      nextCraterIdx = 0;
      nextBreachIdx = 0;
      nextRubbleIdx = 0;
      nextTileIdx = 0;
      nextTimberIdx = 0;
      ashParticles.length = 0;
      fireSites.length = 0;
      hidePool(craterInst, MAX_CRATERS);
      hidePool(wallBreachInst, MAX_WALL_BREACHES);
      hidePool(rubbleInst, MAX_RUBBLE_BRICKS);
      hidePool(tileShardInst, MAX_TILE_SHARDS);
      hidePool(timberInst, MAX_TIMBER_SPLINTERS);
      hidePool(ashDriftInst, MAX_ASH_DRIFT);
      hidePool(flameInst, MAX_FIRE_SITES);
      hidePool(smokeInst, MAX_SMOKE_PUFFS);
      warFlagDmg.reset();
      for (let wfIdx = 0; wfIdx < manchuWallFlags.length; wfIdx++) {
        manchuWallFlags[wfIdx].dmg.reset();
      }
      flagScraps.clear();
    }

    // Smoothly fade craters & debris visibility as structures heal back up
    const fxVis = avgDmg > 0.012;
    craterInst.visible = fxVis;
    wallBreachInst.visible = avgDmg > 0.03;
    rubbleInst.visible = fxVis;
    tileShardInst.visible = fxVis;
    timberInst.visible = fxVis;
    craterMat.opacity = 0.9 * Math.min(1, avgDmg * 4.5);
    ashMat.opacity = 0.62 * Math.min(1, avgDmg * 4.2);

    // Animate 3 enemy city repair workers actively hammering walls & gatehouse back into shape
    const workersActive = avgDmg > 0.012 && lastBombardAge > 1.6;
    for (let wi = 0; wi < enemyRepairWorkers.length; wi++) {
      const rw = enemyRepairWorkers[wi];
      rw.rig.root.visible = workersActive;
      if (!workersActive) continue;
      const sway = Math.sin(elapsedSec * 1.9 + rw.phase) * 0.45;
      rw.rig.root.position.set(rw.bx + (wi === 0 ? sway : 0), 0.08, rw.bz + (wi > 0 ? sway : 0));
      const hammer = Math.sin(elapsedSec * 9.5 + rw.phase);
      rw.rig.rightArm.rotation.x = -1.35 + hammer * 0.62;
      rw.rig.rightForearm.rotation.x = -0.35 + hammer * 0.25;
      rw.rig.leftArm.rotation.x = -0.75;
      rw.rig.torso.rotation.x = 0.18 + Math.max(0, hammer) * 0.1;
      rw.rig.leftLeg.rotation.x = -0.14;
      rw.rig.rightLeg.rotation.x = 0.14;
    }

    if (merlonsDirty) {
      merlonsDirty = false;
      syncMerlons();
    }

    // Verlet cloth physics & damage-induced tilt on garrison standard flagpole
    const flagMendRate = lastBombardAge > 2.5 ? 0.011 : 0.0012;
    warFlagDmg.heal(flagMendRate * dt);
    warFlagDmg.stepImpulse(dt);
    const warDmgVal = warFlagDmg.getDamage();
    const warImp = warFlagDmg.getRipImpulse();
    flagAssembly.rotation.set(avgDmg * 0.32, 0, -avgDmg * 0.44);
    updateHoistedFlagWave(warFlagMesh, warFlagCloth, elapsedSec, 0.3, {
      dt,
      windSpeed: 5.8 + warDmgVal * 2.8 + warImp * 7.8,
      amplitude: 0.135 + warDmgVal * 0.065 + warImp * 0.12,
      swayAmp: 0.1 + warDmgVal * 0.06 + warImp * 0.1,
      droop: Math.max(avgDmg * 0.34, warDmgVal * 0.44),
    });
    warFlagMesh.rotation.z = -avgDmg * 0.28 - warDmgVal * 0.18;

    // Animate 7 Manchukuo Five-Color flags perched atop city walls, gate tower & corner bastions
    const swWallDmg = sectorDamage.southWalls;
    for (let wfIdx = 0; wfIdx < manchuWallFlags.length; wfIdx++) {
      const wf = manchuWallFlags[wfIdx];
      wf.dmg.heal(flagMendRate * dt);
      wf.dmg.stepImpulse(dt);
      const tearDmg = wf.dmg.getDamage();
      const ripImp = wf.dmg.getRipImpulse();
      let d = 0;
      if (wf.anchorType === 'gateRoof') {
        d = gateDmg;
        if (gateDmg > 0.002) {
          const rScaleY = gateTowerRoofGroup.scale.y;
          wf.assembly.position.set(
            gateTowerRoofGroup.position.x,
            gateTowerRoofGroup.position.y + 1.14 * rScaleY,
            gateTowerRoofGroup.position.z,
          );
          wf.assembly.rotation.set(gateDmg * 0.34, 0, -gateDmg * 0.38);
        } else {
          wf.assembly.position.set(wf.baseX, wf.baseY, wf.baseZ);
          wf.assembly.rotation.set(0, 0, 0);
        }
      } else if (wf.anchorType === 'pavilion' && wf.pavIndex !== undefined) {
        d = nwWallDmg;
        const pt = frontPavilionTops[wf.pavIndex];
        if (nwWallDmg > 0.002 && pt) {
          wf.assembly.position.set(
            wf.baseX,
            pt.group.position.y + 2.97 * pt.group.scale.y,
            wf.baseZ,
          );
          wf.assembly.rotation.set(nwWallDmg * 0.28, 0, pt.tiltSign * nwWallDmg * 0.34);
        } else {
          wf.assembly.position.set(wf.baseX, wf.baseY, wf.baseZ);
          wf.assembly.rotation.set(0, 0, 0);
        }
      } else if (wf.anchorType === 'northWall') {
        d = nwWallDmg;
        if (nwWallDmg > 0.002) {
          wf.assembly.position.set(wf.baseX, wf.baseY - nwWallDmg * 1.65, wf.baseZ);
          wf.assembly.rotation.set(nwWallDmg * 0.16, 0, wf.tiltSign * nwWallDmg * 0.24);
        } else {
          wf.assembly.position.set(wf.baseX, wf.baseY, wf.baseZ);
          wf.assembly.rotation.set(0, 0, 0);
        }
      } else {
        d = swWallDmg;
        if (swWallDmg > 0.002) {
          wf.assembly.position.set(wf.baseX, wf.baseY - swWallDmg * 1.85, wf.baseZ);
          wf.assembly.rotation.set(-swWallDmg * 0.18, 0, wf.tiltSign * swWallDmg * 0.26);
        } else {
          wf.assembly.position.set(wf.baseX, wf.baseY, wf.baseZ);
          wf.assembly.rotation.set(0, 0, 0);
        }
      }
      updateHoistedFlagWave(wf.mesh, wf.cloth, elapsedSec, wf.phase, {
        dt,
        windSpeed: 6.4 + tearDmg * 3.1 + ripImp * 8.4,
        amplitude: 0.155 + tearDmg * 0.07 + ripImp * 0.13,
        swayAmp: 0.11 + tearDmg * 0.065 + ripImp * 0.11,
        droop: Math.max(d * 0.3, tearDmg * 0.42),
      });
    }
    flagScraps.update(dt, elapsedSec);

    // Lantern & brazier flicker (dims as city collapses)
    const lanternFade = Math.max(0.18, 1 - avgDmg * 0.82);
    const glow = ((isNightOrFog ? 1.85 : 0.95) + Math.sin(elapsedSec * 9.5) * 0.24) * lanternFade;
    emberMat.emissiveIntensity = glow;
    for (let e = 0; e < emberMeshes.length; e++) {
      const sc = (1 + Math.sin(elapsedSec * 12 + e * 1.7) * 0.06) * Math.max(0.35, lanternFade);
      emberMeshes[e].scale.setScalar(sc);
    }

    // Progressive soot charring on South City masonry, plaster, tiles & plaques
    const charRatio = THREE.MathUtils.clamp(avgDmg * 0.76, 0, 0.76);
    cityBrickMat.color.copy(baseCityBrick).lerp(charBlackColor, charRatio);
    cityCarvedStoneMat.color.copy(baseCityStone).lerp(charBlackColor, charRatio * 0.85);
    cityStonePlinthMat.color.copy(baseCityPlinth).lerp(charBlackColor, charRatio * 0.72);
    cityRoofMat.color.copy(baseCityRoof).lerp(charBlackColor, charRatio * 0.88);
    plasterWallMat.color.copy(baseCityPlaster).lerp(charBlackColor, charRatio * 0.92);
    darkPlasterMat.color.copy(baseCityDarkPlaster).lerp(charBlackColor, charRatio * 0.88);
    cityFlagstoneMat.color.copy(baseCityFlagstone).lerp(charBlackColor, charRatio * 0.55);
    slateRoadMat.color.copy(baseSlateRoad).lerp(charBlackColor, charRatio * 0.52);
    cityDarkTimberMat.color.copy(baseTimber).lerp(charBlackColor, charRatio * 0.85);
    cityVermilionMat.color.copy(baseVermilion).lerp(charBlackColor, charRatio * 0.88);
    northPlaqueMat.color.copy(basePlaqueColor).lerp(charBlackColor, Math.min(0.85, gateDmg * 0.85));
    northPlaqueMat.emissiveIntensity = 0.38 * Math.max(0.05, 1 - gateDmg);

    // Apply dramatic progressive slumping & tilting (and smooth restoration when repairing!)
    for (let i = 0; i < destructibleStructs.length; i++) {
      const st = destructibleStructs[i];
      const d = sectorDamage[st.sector];
      if (d > 0.002) {
        const sy = Math.max(st.maxMinScaleY, 1 - d * (1 - st.maxMinScaleY));
        st.group.position.set(st.pivotX, st.baseY - d * st.maxDropY, st.pivotZ);
        st.group.scale.set(1, sy, 1);
        st.group.rotation.set(st.tiltX * d, 0, st.tiltZ * d);
      } else {
        st.group.position.set(st.pivotX, st.baseY, st.pivotZ);
        st.group.scale.set(1, 1, 1);
        st.group.rotation.set(0, 0, 0);
      }
    }

    // North Gatehouse Watchtower Hall + Roof separate dramatic collapse / restoration
    if (gateDmg > 0.002) {
      const hallScaleY = Math.max(0.26, 1 - gateDmg * 0.74);
      gateTowerHallGroup.position.set(0, 4.26 - gateDmg * 2.1, gateZ);
      gateTowerHallGroup.scale.set(1, hallScaleY, 1);
      gateTowerHallGroup.rotation.set(gateDmg * 0.22, gateDmg * 0.08, -gateDmg * 0.24);

      const roofCave = Math.max(0, gateDmg - 0.15) / 0.85;
      gateTowerRoofGroup.position.set(
        gateDmg * 0.35,
        6.08 - gateDmg * 3.1 - roofCave * 0.55,
        gateZ + gateDmg * 0.28,
      );
      gateTowerRoofGroup.scale.set(1, Math.max(0.32, 1 - gateDmg * 0.65), 1);
      gateTowerRoofGroup.rotation.set(gateDmg * 0.34, 0, -gateDmg * 0.38);
    } else {
      gateTowerHallGroup.position.set(0, 4.26, gateZ);
      gateTowerHallGroup.scale.set(1, 1, 1);
      gateTowerHallGroup.rotation.set(0, 0, 0);
      gateTowerRoofGroup.position.set(0, 6.08, gateZ);
      gateTowerRoofGroup.scale.set(1, 1, 1);
      gateTowerRoofGroup.rotation.set(0, 0, 0);
    }

    // NE & NW Corner Watch Pavilions topple & cave downward / restore upward
    for (let p = 0; p < frontPavilionTops.length; p++) {
      const pt = frontPavilionTops[p];
      if (nwWallDmg > 0.002) {
        pt.group.position.y = pt.baseY - nwWallDmg * 2.35;
        pt.group.scale.y = Math.max(0.3, 1 - nwWallDmg * 0.68);
        pt.group.rotation.set(nwWallDmg * 0.28, 0, pt.tiltSign * nwWallDmg * 0.34);
      } else {
        pt.group.position.y = pt.baseY;
        pt.group.scale.y = 1;
        pt.group.rotation.set(0, 0, 0);
      }
    }

    // 4 Interior Town Quarter Buildings (roof collapses deeper than walls, restores smoothly)
    for (let b = 0; b < buildingSectors.length; b++) {
      const bs = buildingSectors[b];
      if (bs.fireIntensity > 0) {
        // Fires keep smoldering if heavily ruined (> 50%), decaying faster once actively repairing
        const floorFire = bs.damage > 0.5 ? Math.min(0.55, (bs.damage - 0.35) * 0.85) : 0;
        const coolRate = lastBombardAge > 2.5 ? 0.048 : 0.022;
        bs.fireIntensity = Math.max(floorFire, bs.fireIntensity - dt * coolRate);
      }
      const d = bs.damage;
      if (d > 0.002) {
        bs.group.position.y = bs.baseY - d * 1.45;
        bs.group.scale.y = Math.max(0.36, 1 - d * 0.64);
        bs.group.rotation.set(bs.tiltSignX * d * 0.22, 0, bs.tiltSignZ * d * 0.24);

        const roofCave = Math.max(0, d - 0.18) / 0.82;
        bs.roofGroup.position.y = bs.roofBaseY - roofCave * 1.35;
        bs.roofGroup.scale.y = Math.max(0.38, 1 - roofCave * 0.58);
        bs.roofGroup.rotation.set(bs.tiltSignX * roofCave * 0.32, 0, bs.tiltSignZ * roofCave * 0.28);
      } else {
        bs.group.position.y = bs.baseY;
        bs.group.scale.y = 1;
        bs.group.rotation.set(0, 0, 0);
        bs.roofGroup.position.y = bs.roofBaseY;
        bs.roofGroup.scale.y = 1;
        bs.roofGroup.rotation.set(0, 0, 0);
      }
    }

    // Animate persistent fire sites & billowing smoke columns (gradually quenched as enemy repairs)
    let anyFlame = false;
    let anySmoke = false;
    const smokeCoolRate = lastBombardAge > 2.5 ? 0.036 : 0.014;
    for (let fi = 0; fi < MAX_FIRE_SITES; fi++) {
      if (fi < fireSites.length) {
        const fs = fireSites[fi];
        // Persistent smolder keeps burning as long as the city has heavy damage
        const targetMin = Math.max(0, (avgDmg - 0.28) * 0.68);
        fs.intensity = Math.max(targetMin, fs.intensity - dt * smokeCoolRate);
        if (fs.intensity > 0.04) {
          anyFlame = true;
          const flick = 0.75 + Math.sin(elapsedSec * 14.2 + fs.phase) * 0.26;
          const sc = fs.intensity * flick * (0.8 + (fi % 3) * 0.22);
          _fxDummy.position.set(fs.x, Math.max(0.18, fs.y - avgDmg * 1.2), fs.z);
          _fxDummy.rotation.set(0, elapsedSec * 2.2 + fs.phase, Math.sin(elapsedSec * 11 + fs.phase) * 0.16);
          _fxDummy.scale.set(sc * 0.9, sc * 1.25, sc * 0.9);
          _fxDummy.updateMatrix();
          flameInst.setMatrixAt(fi, _fxDummy.matrix);
        } else {
          _fxDummy.position.set(0, -140, 0);
          _fxDummy.scale.setScalar(0.0001);
          _fxDummy.updateMatrix();
          flameInst.setMatrixAt(fi, _fxDummy.matrix);
        }

        const smokeLvl = Math.max(fs.intensity, avgDmg * 0.75);
        for (let k = 0; k < 2; k++) {
          const sSlot = fi * 2 + k;
          if (smokeLvl > 0.06) {
            anySmoke = true;
            const cyc = (elapsedSec * 0.36 + k * 0.5 + fs.phase * 0.17) % 1;
            const sx = fs.x + Math.sin(elapsedSec * 0.9 + fs.phase + k) * cyc * 1.2;
            const sz = fs.z + Math.cos(elapsedSec * 0.8 + fs.phase) * cyc * 0.95;
            const sy = Math.max(0.7, fs.y - avgDmg * 1.1) + cyc * 7.2;
            const sc = (0.55 + cyc * 1.65) * smokeLvl * (1 - cyc * 0.45);
            _fxDummy.position.set(sx, sy, sz);
            _fxDummy.rotation.set(0, elapsedSec * 0.5 + sSlot, 0);
            _fxDummy.scale.setScalar(Math.max(0.01, sc));
            _fxDummy.updateMatrix();
            smokeInst.setMatrixAt(sSlot, _fxDummy.matrix);
          } else {
            _fxDummy.position.set(0, -140, 0);
            _fxDummy.scale.setScalar(0.0001);
            _fxDummy.updateMatrix();
            smokeInst.setMatrixAt(sSlot, _fxDummy.matrix);
          }
        }
      } else {
        _fxDummy.position.set(0, -140, 0);
        _fxDummy.scale.setScalar(0.0001);
        _fxDummy.updateMatrix();
        flameInst.setMatrixAt(fi, _fxDummy.matrix);
        smokeInst.setMatrixAt(fi * 2, _fxDummy.matrix);
        smokeInst.setMatrixAt(fi * 2 + 1, _fxDummy.matrix);
      }
    }
    flameInst.visible = anyFlame;
    if (anyFlame) flameInst.instanceMatrix.needsUpdate = true;
    smokeInst.visible = anySmoke;
    if (anySmoke) smokeInst.instanceMatrix.needsUpdate = true;

    // Animate drifting ash & debris flecks over damaged city
    if (ashParticles.length > 0 && avgDmg > 0.02) {
      ashDriftInst.visible = true;
      for (let i = 0; i < MAX_ASH_DRIFT; i++) {
        if (i < ashParticles.length) {
          const ap = ashParticles[i];
          const cyc = (elapsedSec * ap.riseRate * 0.22 + ap.phase) % 1;
          const ay = 0.6 + cyc * 8.4;
          const ax = ap.x + Math.sin(elapsedSec * 1.1 + ap.phase) * ap.sway;
          const az = ap.z + Math.cos(elapsedSec * 0.9 + ap.phase) * ap.sway;
          _fxDummy.position.set(ax, ay, az);
          _fxDummy.rotation.set(elapsedSec * ap.spin, elapsedSec * ap.spin * 0.7, ap.phase);
          _fxDummy.scale.setScalar(ap.scale * (1 - cyc * 0.4));
        } else {
          _fxDummy.position.set(0, -140, 0);
          _fxDummy.scale.setScalar(0.0001);
        }
        _fxDummy.updateMatrix();
        ashDriftInst.setMatrixAt(i, _fxDummy.matrix);
      }
      ashDriftInst.instanceMatrix.needsUpdate = true;
    } else {
      ashDriftInst.visible = false;
    }
  };

  const dispose = () => {
    localTextures.forEach((t) => t.dispose());
    warFlagDmg.dispose();
    for (let wfIdx = 0; wfIdx < manchuWallFlags.length; wfIdx++) {
      manchuWallFlags[wfIdx].dmg.dispose();
    }
  };

  return {
    group,
    registerBombImpact,
    getCityIntegrity,
    getRuinedSectorCount,
    getBombardmentTarget,
    postOptimizeMerge: () => {
      mergeStaticMeshesByMaterial(pavementRoot, {
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      for (let s = 0; s < destructibleStructs.length; s++) {
        mergeStaticMeshesByMaterial(destructibleStructs[s].group, {
          freezeMatrices: true,
          bakeFlatColors: true,
          trackGeo,
        });
      }
      for (let p = 0; p < frontPavilionTops.length; p++) {
        mergeStaticMeshesByMaterial(frontPavilionTops[p].group, {
          freezeMatrices: true,
          bakeFlatColors: true,
          trackGeo,
        });
      }
      mergeStaticMeshesByMaterial(gateTowerHallGroup, {
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(gateTowerRoofGroup, {
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      for (let b = 0; b < buildingSectors.length; b++) {
        const sec = buildingSectors[b];
        mergeStaticMeshesByMaterial(sec.group, {
          skip: new Set<THREE.Object3D>([sec.roofGroup]),
          freezeMatrices: true,
          bakeFlatColors: true,
          trackGeo,
        });
        mergeStaticMeshesByMaterial(sec.roofGroup, {
          freezeMatrices: true,
          bakeFlatColors: true,
          trackGeo,
        });
      }
      mergeStaticMeshesByMaterial(propsGroup, {
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
    },
    syncDynamicMatrices: () => {
      flagAssembly.updateMatrixWorld(true);
      for (let wfIdx = 0; wfIdx < manchuWallFlags.length; wfIdx++) {
        manchuWallFlags[wfIdx].assembly.updateMatrixWorld(true);
      }
      for (let e = 0; e < emberMeshes.length; e++) {
        emberMeshes[e].updateMatrixWorld(false);
      }
      if (getCityIntegrity() < 0.998) {
        for (let i = 0; i < destructibleStructs.length; i++) {
          destructibleStructs[i].group.updateMatrixWorld(true);
        }
        gateTowerHallGroup.updateMatrixWorld(true);
        gateTowerRoofGroup.updateMatrixWorld(true);
        for (let p = 0; p < frontPavilionTops.length; p++) {
          frontPavilionTops[p].group.updateMatrixWorld(true);
        }
        for (let b = 0; b < buildingSectors.length; b++) {
          buildingSectors[b].group.updateMatrixWorld(true);
          buildingSectors[b].roofGroup.updateMatrixWorld(true);
        }
      }
    },
    update,
    dispose,
  };
}
