import * as THREE from 'three';
import { SiheyuanMaterials } from './materials';
import {
  createHoistedFlagGeometry,
  getGlobalWindState,
  type HoistedFlagCloth,
  updateHoistedFlagWave,
} from './flagAnimation';
import { mergeStaticMeshesByMaterial } from './meshOptimizer';
import { NANJING_CENTER_X } from './nanjingCitySystem';

function createCalligraphyPlaque(
  text: string,
  bgColor: string,
  textColor: string,
  borderColor: string,
  fontSize: number,
  width = 512,
  height = 140,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, width - 16, height - 16);

  ctx.fillStyle = textColor;
  ctx.font = `bold ${fontSize}px "Noto Serif TC", "Songti TC", "DFKai-SB", serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, width / 2, height / 2 + 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export type NavyFleetStance = 'anchor' | 'patrol' | 'advance';

export interface NavyControlState {
  enabled: boolean;
  autoTarget: boolean;
  targetX: number;
  targetZ: number;
  stance: NavyFleetStance;
  salvoNonce: number;
  showReticle: boolean;
}

export interface NavyAndWhampoaSystem {
  group: THREE.Group;
  update: (
    elapsedSec: number,
    dt: number,
    activeDefense: boolean,
    isOnFire: boolean,
    njGateZ: number,
    nanjingProgress: number,
    findEnemyTarget?: (fromX: number, fromZ: number) => { x: number; z: number } | null,
    onNavalShellImpact?: (impactX: number, impactZ: number, radius: number, dmg: number) => void,
    onNavalCannonFire?: () => void,
    navyControl?: NavyControlState,
  ) => void;
  postOptimizeMerge: () => void;
  syncDynamicMatrices: () => void;
  dispose: () => void;
}

interface WarshipInstance {
  root: THREE.Group;
  turret: THREE.Group;
  muzzleFlash: THREE.Mesh;
  flagMesh: THREE.Mesh;
  flagCloth: HoistedFlagCloth;
  wakeMesh: THREE.Mesh;
  baseLocalX: number;
  baseLocalZ: number;
  curLocalX: number;
  curLocalZ: number;
  phase: number;
  fireCooldown: number;
  flashTimer: number;
  recoilTimer: number;
  queuedSalvoShots: number;
  queuedSalvoDelay: number;
}

interface NavalShell {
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

/**
 * Replaces both old red side barracks inside Nanjing City:
 * - East Flank (localX = +12.8): Whampoa Military Academy (黃埔軍校 · 陸軍軍官學校 + 親愛精誠碑 + 大禮堂 + 軍校官生)
 * - West Flank (localX = -13.0): ROC Navy River Fleet Base (中華民國海軍 · 長江港池 + 中山艦 & 永豐艦 + 艦砲火力支援 + 海軍水兵)
 * Uses strictly lightweight MeshLambertMaterial / MeshPhongMaterial for high FPS!
 */
export function buildNavyAndWhampoaSystem(
  mats: SiheyuanMaterials,
): NavyAndWhampoaSystem {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const customMats: THREE.Material[] = [];
  const customTextures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    customMats.push(m);
    return m;
  };

  // Shared ultra-fast Lambert & Phong materials
  const whitePlasterMat = trackMat(new THREE.MeshLambertMaterial({ color: 0xede8dc }));
  const creamWallMat = trackMat(new THREE.MeshLambertMaterial({ color: 0xe2dac8 }));
  const warmGraniteMat = trackMat(new THREE.MeshLambertMaterial({ color: 0xbcb8ae }));
  const darkRoofMat = trackMat(new THREE.MeshLambertMaterial({ color: 0x3b424c }));
  const windowGlassMat = trackMat(
    new THREE.MeshPhongMaterial({ color: 0x1d334a, specular: 0x88b4d8, shininess: 65 }),
  );
  const navySteelMat = trackMat(
    new THREE.MeshPhongMaterial({ color: 0x697785, specular: 0xb8c7d4, shininess: 48 }),
  );
  const navyDarkSteelMat = trackMat(
    new THREE.MeshPhongMaterial({ color: 0x3f4a56, specular: 0x8ea0b2, shininess: 42 }),
  );
  const hullRedMat = trackMat(new THREE.MeshLambertMaterial({ color: 0x8e2c26 }));
  const deckWoodMat = trackMat(new THREE.MeshLambertMaterial({ color: 0x9b7f58 }));
  const navyWhiteUniformMat = trackMat(new THREE.MeshLambertMaterial({ color: 0xf4f6f9 }));
  const navyCollarMat = trackMat(new THREE.MeshLambertMaterial({ color: 0x183463 }));
  const cadetKhakiMat = trackMat(new THREE.MeshLambertMaterial({ color: 0x7e764e }));
  const leatherMat = trackMat(new THREE.MeshLambertMaterial({ color: 0x3e2a1b }));
  const harborWaterMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0x1d5878,
      specular: 0x93d4f0,
      shininess: 92,
      transparent: true,
      opacity: 0.9,
    }),
  );
  const wakeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xdff5ff,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  const flashMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffc857,
      transparent: true,
      opacity: 0.95,
    }),
  );
  const shellMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffae33 }));

  const makeNavFlag = (draw: (ctx: CanvasRenderingContext2D) => void) => {
    const c = document.createElement('canvas');
    c.width = 192;
    c.height = 128;
    const ctx = c.getContext('2d');
    if (ctx) draw(ctx);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    customTextures.push(t);
    return trackMat(new THREE.MeshLambertMaterial({ map: t, side: THREE.DoubleSide }));
  };
  const usNavyFlagMat = makeNavFlag((ctx) => {
    for (let s = 0; s < 13; s++) {
      ctx.fillStyle = s % 2 === 0 ? '#b22234' : '#f7f8fa';
      ctx.fillRect(0, (s * 128) / 13, 192, 128 / 13 + 0.5);
    }
    ctx.fillStyle = '#253c78';
    ctx.fillRect(0, 0, 82, 69);
    ctx.fillStyle = '#ffffff';
    for (let r = 0; r < 4; r++) {
      for (let col = 0; col < 5; col++) {
        ctx.fillRect(8 + col * 15, 8 + r * 15, 4, 4);
      }
    }
  });
  const ukNavyFlagMat = makeNavFlag((ctx) => {
    // Royal Navy White Ensign
    ctx.fillStyle = '#f8f9fc';
    ctx.fillRect(0, 0, 192, 128);
    ctx.fillStyle = '#cf142b';
    ctx.fillRect(88, 0, 16, 128);
    ctx.fillRect(0, 56, 192, 16);
    // Canton Union Jack
    ctx.fillStyle = '#012169';
    ctx.fillRect(0, 0, 88, 56);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(88, 56);
    ctx.moveTo(88, 0);
    ctx.lineTo(0, 56);
    ctx.stroke();
    ctx.fillStyle = '#cf142b';
    ctx.fillRect(38, 0, 12, 56);
    ctx.fillRect(0, 22, 88, 12);
  });
  const ussrNavyFlagMat = makeNavFlag((ctx) => {
    ctx.fillStyle = '#cc141c';
    ctx.fillRect(0, 0, 192, 128);
    ctx.fillStyle = '#ffd633';
    ctx.beginPath();
    ctx.arc(44, 44, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#cc141c';
    ctx.beginPath();
    ctx.arc(48, 41, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd633';
    ctx.fillRect(34, 24, 18, 5);
  });
  const frNavyFlagMat = makeNavFlag((ctx) => {
    ctx.fillStyle = '#002395';
    ctx.fillRect(0, 0, 64, 128);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(64, 0, 64, 128);
    ctx.fillStyle = '#ed2939';
    ctx.fillRect(128, 0, 64, 128);
  });

  const whampoaPlaqueTex = createCalligraphyPlaque(
    '陸 軍 軍 官 學 校',
    '#7a1c16',
    '#f6d379',
    '#d9a94e',
    52,
    512,
    128,
  );
  const mottoTex = createCalligraphyPlaque(
    '親 愛 精 誠',
    '#e8e2d4',
    '#1b2b48',
    '#7c7669',
    62,
    512,
    132,
  );
  const navyPlaqueTex = createCalligraphyPlaque(
    '中 華 民 國 海 軍',
    '#0f2952',
    '#f6d87a',
    '#e6c25b',
    52,
    512,
    128,
  );
  customTextures.push(whampoaPlaqueTex, mottoTex, navyPlaqueTex);

  const whampoaPlaqueMat = trackMat(new THREE.MeshLambertMaterial({ map: whampoaPlaqueTex }));
  const mottoMat = trackMat(new THREE.MeshLambertMaterial({ map: mottoTex }));
  const navyPlaqueMat = trackMat(new THREE.MeshLambertMaterial({ map: navyPlaqueTex }));

  // =========================================================================
  // 1. EAST FLANK: WHAMPOA MILITARY ACADEMY (黃埔軍校 · 陸軍軍官學校)
  // Positioned cleanly in Nanjing City East Precinct: localX = +12.8, localZ = -11.4
  // =========================================================================
  const whampoaStatic = new THREE.Group();
  group.add(whampoaStatic);

  const acX = 12.85;

  // Academy parade ground stone paving (trimmed at Z = -8.1 to leave East-South plaza clear for Inner-City Field Hospital)
  const acPaving = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(7.2, 0.06, 9.2)),
    warmGraniteMat,
  );
  acPaving.position.set(acX, 0.05, -12.7);
  acPaving.receiveShadow = true;
  whampoaStatic.add(acPaving);

  // Open parade forecourt in front of Whampoa Military Academy (front archway removed for unobstructed march-out)

  // 「親愛精誠」Motto Monument Stele in Academy Forecourt (localZ = -8.7)
  const mottoBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.35, 0.34, 0.65)),
    warmGraniteMat,
  );
  mottoBase.position.set(acX, 0.24, -8.7);
  whampoaStatic.add(mottoBase);

  const mottoWall = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.1, 1.15, 0.32)),
    whitePlasterMat,
  );
  mottoWall.position.set(acX, 0.98, -8.7);
  whampoaStatic.add(mottoWall);

  const mottoFace = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(1.92, 0.56)),
    mottoMat,
  );
  mottoFace.position.set(acX, 1.02, -8.53);
  whampoaStatic.add(mottoFace);

  // Two-story Republican Colonnade Whampoa Main Hall (黃埔軍校本部大禮堂) at localZ = -14.1
  const hallZ = -14.1;
  const hallPlinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(6.9, 0.42, 4.7)),
    warmGraniteMat,
  );
  hallPlinth.position.set(acX, 0.26, hallZ);
  whampoaStatic.add(hallPlinth);

  const hallBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(6.4, 4.15, 4.1)),
    creamWallMat,
  );
  hallBody.position.set(acX, 0.47 + 2.075, hallZ);
  hallBody.castShadow = true;
  hallBody.receiveShadow = true;
  whampoaStatic.add(hallBody);

  // Mid-floor belt cornice + upper eave cornice
  const midBelt = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(6.65, 0.16, 4.35)),
    whitePlasterMat,
  );
  midBelt.position.set(acX, 2.52, hallZ);
  whampoaStatic.add(midBelt);

  // Front classical colonnade columns (4 columns) + arched windows
  for (let c = 0; c < 4; c++) {
    const cx = acX - 2.35 + c * 1.56;
    const col = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.14, 0.16, 4.05, 8)),
      whitePlasterMat,
    );
    col.position.set(cx, 2.5, hallZ + 2.18);
    whampoaStatic.add(col);
  }
  for (let w = 0; w < 3; w++) {
    const wx = acX - 1.56 + w * 1.56;
    for (let fl = 0; fl < 2; fl++) {
      const win = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(0.82, 1.05)),
        windowGlassMat,
      );
      win.position.set(wx, 1.48 + fl * 1.98, hallZ + 2.07);
      whampoaStatic.add(win);
    }
  }

  // 「陸軍軍官學校」Plaque & KMT Crest mounted cleanly on the Whampoa Main Hall front entablature
  const hallPlaque = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(2.75, 0.68)),
    whampoaPlaqueMat,
  );
  hallPlaque.position.set(acX, 4.24, hallZ + 2.09);
  whampoaStatic.add(hallPlaque);

  const hallCrest = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(0.28, 16)),
    mats.kmtEmblem,
  );
  hallCrest.position.set(acX, 4.92, hallZ + 2.12);
  whampoaStatic.add(hallCrest);

  // Pitched dark tile hip roof
  const hallRoof = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(4.85, 1.85, 4)),
    darkRoofMat,
  );
  hallRoof.rotation.y = Math.PI / 4;
  hallRoof.scale.set(1.06, 1, 0.72);
  hallRoof.position.set(acX, 4.62 + 0.92, hallZ);
  hallRoof.castShadow = true;
  whampoaStatic.add(hallRoof);

  // Flagpole beside Whampoa Main Hall
  const whampoaPole = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.045, 0.06, 6.4, 6)),
    warmGraniteMat,
  );
  whampoaPole.position.set(acX - 2.85, 3.28, -9.2);
  whampoaStatic.add(whampoaPole);

  const whampoaFlagCloth = createHoistedFlagGeometry(1.55, 1.0, 14, 8);
  trackGeo(whampoaFlagCloth.geometry);
  const whampoaFlag = new THREE.Mesh(
    whampoaFlagCloth.geometry,
    mats.kmtFlag,
  );
  whampoaFlag.position.set(acX - 2.82, 5.9, -9.2);
  whampoaFlag.castShadow = true;
  group.add(whampoaFlag);

  // 4 Whampoa Cadets standing at attention in academy forecourt
  const addUniformFigure = (
    parent: THREE.Group,
    fx: number,
    fz: number,
    yaw: number,
    tunicMat: THREE.Material,
    pantsMat: THREE.Material,
    hatMat: THREE.Material,
  ) => {
    const fg = new THREE.Group();
    fg.position.set(fx, 0.08, fz);
    fg.rotation.y = yaw;
    const legs = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.68, 0.2)), pantsMat);
    legs.position.y = 0.34;
    fg.add(legs);
    const torso = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.38, 0.56, 0.22)), tunicMat);
    torso.position.y = 0.96;
    fg.add(torso);
    const head = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.22, 0.24, 0.22)), mats.skinTone);
    head.position.y = 1.38;
    fg.add(head);
    const hat = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.13, 0.1, 8)), hatMat);
    hat.position.y = 1.54;
    fg.add(hat);
    const rifle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.05, 1.05, 0.06)), leatherMat);
    rifle.position.set(0.24, 0.85, 0.08);
    fg.add(rifle);
    parent.add(fg);
  };

  for (let c = 0; c < 4; c++) {
    addUniformFigure(
      whampoaStatic,
      acX - 1.65 + c * 1.1,
      -10.35,
      0,
      cadetKhakiMat,
      cadetKhakiMat,
      cadetKhakiMat,
    );
  }

  mergeStaticMeshesByMaterial(whampoaStatic, { freezeMatrices: true, trackGeo });
  const whampoaContainer = new THREE.Group();
  whampoaContainer.add(whampoaStatic);
  group.add(whampoaContainer);
  // Move whampoaFlag into whampoaContainer in update visibility check (flag already in group)

  // =========================================================================
  // 2. OUTSIDE WEST CITY WALL: OPEN SEA & ROC NAVY FLEET (城外大海 · 中華民國海軍艦隊)
  // Vast deep-blue ocean stretching west of Nanjing City Wall (localX = -22 to -78)
  // =========================================================================
  const navyOceanGroup = new THREE.Group();
  group.add(navyOceanGroup);

  const navyStatic = new THREE.Group();
  navyOceanGroup.add(navyStatic);

  const oceanDeepMat = trackMat(
    new THREE.MeshPhongMaterial({
      color: 0x0d3b66,
      emissive: 0x061b33,
      emissiveIntensity: 0.35,
      specular: 0x9bd4ff,
      shininess: 92,
    }),
  );
  const oceanFoamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xdff4ff,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      userData: { dynamicMaterial: true },
    }),
  );

  // Coastal granite breakwater seawall & naval pier right outside the West city wall (localX = -21.6 to -25.2)
  const seawallPier = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.8, 0.72, 58.0)),
    warmGraniteMat,
  );
  seawallPier.position.set(-23.2, 0.36, -14.5);
  seawallPier.receiveShadow = true;
  navyStatic.add(seawallPier);

  // Extended finger jetty jutting out into the open sea toward 中山艦
  const navalJetty = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(6.2, 0.56, 3.0)),
    warmGraniteMat,
  );
  navalJetty.position.set(-27.8, 0.28, -9.0);
  navyStatic.add(navalJetty);

  // Mooring bollards along the coastal naval pier
  for (let b = 0; b < 12; b++) {
    const bollard = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.13, 0.15, 0.4, 8)),
      navyDarkSteelMat,
    );
    bollard.position.set(-24.8, 0.88, -39.2 + b * 4.4);
    navyStatic.add(bollard);
  }

  // Coastal Naval Command Lighthouse & Signal Tower (中華民國海軍司令訊號台) on the seawall pier
  const nvX = -23.3;
  const nvZ = -18.5;
  const towerBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.2, 3.6, 5.2)),
    whitePlasterMat,
  );
  towerBody.position.set(nvX, 2.45, nvZ);
  towerBody.castShadow = true;
  navyStatic.add(towerBody);

  const towerBridge = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.4, 1.35, 3.2)),
    navySteelMat,
  );
  towerBridge.position.set(nvX, 4.92, nvZ);
  navyStatic.add(towerBridge);

  const towerWindow = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(2.6, 0.55)),
    windowGlassMat,
  );
  towerWindow.rotation.y = -Math.PI / 2;
  towerWindow.position.set(nvX - 1.22, 4.98, nvZ);
  navyStatic.add(towerWindow);

  const navyPlaque = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(4.4, 0.98)),
    navyPlaqueMat,
  );
  navyPlaque.rotation.y = -Math.PI / 2;
  navyPlaque.position.set(nvX - 1.63, 3.15, nvZ);
  navyStatic.add(navyPlaque);

  // Second plaque facing east/south so players viewing from the city wall also see 中華民國海軍
  const navyPlaqueSouth = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(3.1, 0.72)),
    navyPlaqueMat,
  );
  navyPlaqueSouth.position.set(nvX, 3.15, nvZ + 2.63);
  navyStatic.add(navyPlaqueSouth);

  // 5 ROC Navy Sailors in crisp white uniforms standing guard along the coastal seawall & jetty
  for (let s = 0; s < 5; s++) {
    addUniformFigure(
      navyStatic,
      -24.1,
      -14.5 + s * 3.8,
      -Math.PI / 2,
      navyWhiteUniformMat,
      navyWhiteUniformMat,
      navyCollarMat,
    );
  }

  mergeStaticMeshesByMaterial(navyStatic, { freezeMatrices: true, trackGeo });

  // Vast Open Sea (城外大海) stretching far west & along the entire northern + southern battlefield coastline
  const openSeaSurface = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(76, 152)),
    oceanDeepMat,
  );
  openSeaSurface.rotation.x = -Math.PI / 2;
  openSeaSurface.position.set(-61.2, 0.08, 12.0);
  navyOceanGroup.add(openSeaSurface);

  // Animated nearshore shallow turquoise shelf + foaming surf strips along the coastal breakwater
  const harborWater = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(14, 132)),
    harborWaterMat,
  );
  harborWater.rotation.x = -Math.PI / 2;
  harborWater.position.set(-31.8, 0.13, 10.0);
  navyOceanGroup.add(harborWater);

  const surfStrip = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(1.6, 124)),
    oceanFoamMat,
  );
  surfStrip.rotation.x = -Math.PI / 2;
  surfStrip.position.set(-25.4, 0.16, 10.0);
  navyOceanGroup.add(surfStrip);

  // Rotating naval radar array atop coastal signal tower
  const radarPivot = new THREE.Group();
  radarPivot.position.set(nvX, 6.05, nvZ);
  const radarMast = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.07, 0.09, 0.9, 6)),
    navyDarkSteelMat,
  );
  radarMast.position.y = -0.15;
  radarPivot.add(radarMast);
  const radarBar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.9, 0.28, 0.14)),
    whitePlasterMat,
  );
  radarBar.position.y = 0.34;
  radarPivot.add(radarBar);
  navyOceanGroup.add(radarPivot);

  // Build 12 Ocean-Going Allied Coalition Warships anchored in the Open Sea outside West City Wall (>2.4x enemy fleet):
  // 6 ROC Cruisers/Destroyers + 2 US Navy + 2 UK Royal Navy + 1 USSR + 1 Free France
  const warships: WarshipInstance[] = [];
  const shipSpecs = [
    { x: -32.8, z: -18.0, phase: 0.0, scale: 1.32, flagMat: mats.kmtFlag },
    { x: -33.2, z: -5.5, phase: 0.7, scale: 1.28, flagMat: mats.kmtFlag },
    { x: -34.0, z: 7.0, phase: 1.3, scale: 1.24, flagMat: ukNavyFlagMat },
    { x: -35.2, z: 19.5, phase: 2.0, scale: 1.2, flagMat: mats.kmtFlag },
    { x: -45.2, z: -24.5, phase: 2.7, scale: 1.28, flagMat: usNavyFlagMat },
    { x: -45.8, z: -11.5, phase: 3.3, scale: 1.22, flagMat: mats.kmtFlag },
    { x: -46.4, z: 1.5, phase: 3.9, scale: 1.24, flagMat: usNavyFlagMat },
    { x: -47.0, z: 14.5, phase: 4.5, scale: 1.2, flagMat: frNavyFlagMat },
    { x: -58.0, z: -19.5, phase: 5.1, scale: 1.22, flagMat: mats.kmtFlag },
    { x: -58.8, z: -6.5, phase: 5.7, scale: 1.24, flagMat: ukNavyFlagMat },
    { x: -59.4, z: 6.5, phase: 6.2, scale: 1.2, flagMat: ussrNavyFlagMat },
    { x: -60.2, z: 20.0, phase: 6.8, scale: 1.18, flagMat: mats.kmtFlag },
  ];

  for (let i = 0; i < shipSpecs.length; i++) {
    const spec = shipSpecs[i];
    const shipRoot = new THREE.Group();
    shipRoot.position.set(spec.x, 0.22, spec.z);
    shipRoot.scale.setScalar(spec.scale);

    // Tapered warship hull + red waterline keel + bow
    const hullLower = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.85, 0.42, 7.6)),
      hullRedMat,
    );
    hullLower.position.y = 0.05;
    shipRoot.add(hullLower);

    const hullMain = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.98, 0.72, 8.2)),
      navySteelMat,
    );
    hullMain.position.y = 0.56;
    hullMain.castShadow = true;
    shipRoot.add(hullMain);

    const bowCone = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(1.12, 2.05, 4)),
      navySteelMat,
    );
    bowCone.rotation.x = Math.PI / 2;
    bowCone.rotation.y = Math.PI / 4;
    bowCone.scale.set(0.88, 1.0, 0.48);
    bowCone.position.set(0, 0.58, 5.05);
    shipRoot.add(bowCone);

    const deck = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.82, 0.08, 7.8)),
      deckWoodMat,
    );
    deck.position.y = 0.94;
    shipRoot.add(deck);

    // Armored Bridge & Superstructure
    const bridgeLower = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.38, 0.95, 2.55)),
      navySteelMat,
    );
    bridgeLower.position.set(0, 1.44, -0.4);
    shipRoot.add(bridgeLower);

    const bridgeTop = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.12, 0.68, 1.45)),
      whitePlasterMat,
    );
    bridgeTop.position.set(0, 2.22, -0.15);
    shipRoot.add(bridgeTop);

    const bridgeGlass = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.16, 0.26, 0.3)),
      windowGlassMat,
    );
    bridgeGlass.position.set(0, 2.28, 0.48);
    shipRoot.add(bridgeGlass);

    // Twin smokestacks
    for (let f = 0; f < 2; f++) {
      const funnel = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.22, 0.25, 1.15, 8)),
        navyDarkSteelMat,
      );
      funnel.position.set(0, 2.25, -1.35 - f * 0.85);
      shipRoot.add(funnel);
    }

    // Mast & ROC Naval Ensign Flag
    const mast = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.04, 0.06, 2.3, 6)),
      navyDarkSteelMat,
    );
    mast.position.set(0, 3.45, -0.45);
    shipRoot.add(mast);

    const flagCloth = createHoistedFlagGeometry(1.08, 0.7, 10, 6);
    trackGeo(flagCloth.geometry);
    const flagMesh = new THREE.Mesh(
      flagCloth.geometry,
      spec.flagMat,
    );
    flagMesh.position.set(0.03, 4.18, -0.45);
    shipRoot.add(flagMesh);

    // Water wake ring around hull
    const wake = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(2.45, 9.8)),
      wakeMat,
    );
    wake.rotation.x = -Math.PI / 2;
    wake.position.set(0, -0.05, 0.3);
    shipRoot.add(wake);

    // Forward Rotating Twin-Barrel Naval Deck Gun Turret (120mm 主砲塔)
    const turret = new THREE.Group();
    turret.position.set(0, 1.06, 2.45);

    const turretHouse = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.92, 0.56, 1.08)),
      navyDarkSteelMat,
    );
    turretHouse.position.y = 0.28;
    turret.add(turretHouse);

    for (const bx of [-0.18, 0.18]) {
      const barrel = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.06, 0.08, 1.95, 6)),
        navyDarkSteelMat,
      );
      barrel.rotation.x = Math.PI / 2 - 0.18;
      barrel.position.set(bx, 0.44, 1.22);
      turret.add(barrel);
    }

    const muzzleFlash = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.42, 7, 6)),
      flashMat,
    );
    muzzleFlash.position.set(0, 0.62, 2.28);
    muzzleFlash.visible = false;
    turret.add(muzzleFlash);

    shipRoot.add(turret);
    mergeStaticMeshesByMaterial(shipRoot, {
      skip: new Set<THREE.Object3D>([turret, flagMesh, wake]),
      trackGeo,
    });
    mergeStaticMeshesByMaterial(turret, {
      skip: new Set<THREE.Object3D>([muzzleFlash]),
      trackGeo,
    });
    navyOceanGroup.add(shipRoot);

    warships.push({
      root: shipRoot,
      turret,
      muzzleFlash,
      flagMesh,
      flagCloth,
      wakeMesh: wake,
      baseLocalX: spec.x,
      baseLocalZ: spec.z,
      curLocalX: spec.x,
      curLocalZ: spec.z,
      phase: spec.phase,
      fireCooldown: 1.8 + i * 2.1,
      flashTimer: 0,
      recoilTimer: 0,
      queuedSalvoShots: 0,
      queuedSalvoDelay: 0,
    });
  }

  // Glowing 3D Cyan-Gold Naval Bombardment Target Reticle (海軍艦砲落彈準星)
  const navalReticle = new THREE.Group();
  navalReticle.visible = false;
  group.add(navalReticle);
  const reticleCyanMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const reticleGoldMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const rOuterGeo = trackGeo(new THREE.RingGeometry(2.55, 2.95, 32));
  rOuterGeo.rotateX(-Math.PI / 2);
  navalReticle.add(new THREE.Mesh(rOuterGeo, reticleCyanMat));
  const rInnerGeo = trackGeo(new THREE.RingGeometry(0.9, 1.12, 24));
  rInnerGeo.rotateX(-Math.PI / 2);
  navalReticle.add(new THREE.Mesh(rInnerGeo, reticleGoldMat));
  const rBarX = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.4, 0.04, 0.14)), reticleCyanMat);
  rBarX.position.y = 0.03;
  navalReticle.add(rBarX);
  const rBarZ = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.04, 6.4)), reticleCyanMat);
  rBarZ.position.y = 0.03;
  navalReticle.add(rBarZ);

  // Pooled arcing heavy 120mm naval artillery shells (40 slots for full 12-ship broadsides, zero GC!)
  const shellGeo = trackGeo(new THREE.SphereGeometry(0.22, 6, 5));
  const shells: NavalShell[] = Array.from({ length: 40 }, () => {
    const mesh = new THREE.Mesh(shellGeo, shellMat);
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
      duration: 1.35,
      radius: 5.4,
      dmg: 110,
    };
  });
  let nextShellIdx = 0;
  let lastSalvoNonce = 0;

  const fireWarshipShell = (
    ship: WarshipInstance,
    shipIdx: number,
    targetWorldX: number,
    targetWorldZ: number,
    njGateZ: number,
    elapsedSec: number,
    isSalvo: boolean,
    onNavalCannonFire?: () => void,
  ) => {
    ship.flashTimer = isSalvo ? 0.24 : 0.18;
    ship.recoilTimer = 0.26;
    ship.muzzleFlash.visible = true;
    onNavalCannonFire?.();

    const sh = shells[nextShellIdx];
    nextShellIdx = (nextShellIdx + 1) % shells.length;
    sh.active = true;
    sh.startX = ship.curLocalX;
    sh.startY = 2.05;
    sh.startZ = ship.curLocalZ + 3.8;
    const spread = isSalvo ? 1.8 : 1.25;
    sh.endX =
      targetWorldX - NANJING_CENTER_X + Math.sin(elapsedSec * 11.3 + shipIdx * 2.1 + nextShellIdx) * spread;
    sh.endZ =
      targetWorldZ - njGateZ + Math.cos(elapsedSec * 9.7 + shipIdx * 1.9 + nextShellIdx) * spread;
    sh.age = 0;
    sh.duration = isSalvo ? 1.28 + shipIdx * 0.08 : 1.35;
    sh.radius = isSalvo ? 5.8 : 5.2;
    sh.dmg = isSalvo ? 128 : 108;
    sh.mesh.scale.setScalar(isSalvo ? 1.32 : 1.05);
    sh.mesh.visible = true;
  };

  const update = (
    elapsedSec: number,
    dt: number,
    activeDefense: boolean,
    isOnFire: boolean,
    njGateZ: number,
    nanjingProgress: number,
    findEnemyTarget?: (fromX: number, fromZ: number) => { x: number; z: number } | null,
    onNavalShellImpact?: (impactX: number, impactZ: number, radius: number, dmg: number) => void,
    onNavalCannonFire?: () => void,
    navyControl?: NavyControlState,
  ) => {
    // Whampoa Military Academy appears inside Nanjing East Flank once city reaches 42%;
    // Open Sea & ROC Navy Fleet outside the West wall are ALWAYS anchored & combat-ready!
    const whampoaVisible = nanjingProgress >= 0.42;
    whampoaContainer.visible = whampoaVisible;
    whampoaFlag.visible = whampoaVisible;
    group.visible = true;
    group.position.set(NANJING_CENTER_X, 0, njGateZ);

    const navyEnabled = navyControl ? navyControl.enabled && !isOnFire : true;
    const navyAutoTarget = navyControl ? navyControl.autoTarget : true;
    const navyStance: NavyFleetStance = navyControl ? navyControl.stance : 'anchor';
    const manualTargetX = navyControl ? navyControl.targetX : 0;
    const manualTargetZ = navyControl ? navyControl.targetZ : 36;

    // Trigger instant 3-ship 6-shell heavy 120mm broadside salvo when player presses 三艦齊射!
    if (navyControl && navyControl.salvoNonce > lastSalvoNonce) {
      lastSalvoNonce = navyControl.salvoNonce;
      for (let i = 0; i < warships.length; i++) {
        warships[i].queuedSalvoShots = 2;
        warships[i].queuedSalvoDelay = i * 0.14;
      }
    }

    // Show/animate 3D cyan-gold naval bombardment reticle on ground when player is aiming/targeting
    if (navyControl?.showReticle && !isOnFire) {
      navalReticle.visible = true;
      navalReticle.position.set(manualTargetX - NANJING_CENTER_X, 0.06, manualTargetZ - njGateZ);
      navalReticle.rotation.y = elapsedSec * 0.85;
      const pulse = 1.0 + Math.sin(elapsedSec * 6.5) * 0.06;
      navalReticle.scale.set(pulse, 1, pulse);
    } else {
      navalReticle.visible = false;
    }

    // Animate Whampoa Academy flag (Verlet cloth), Coastal Naval Radar, and rolling Open Sea swells & surf
    updateHoistedFlagWave(whampoaFlag, whampoaFlagCloth, elapsedSec, 0.1, {
      dt,
      windSpeed: 5.7,
      amplitude: 0.13,
      swayAmp: 0.09,
    });
    const globalWind = getGlobalWindState();
    const stormWaveAmp = 1 + globalWind.stormLevel * 0.65 + globalWind.typhoonLevel * 1.95;
    const waveSpeedMul = 1 + globalWind.typhoonLevel * 0.65;
    radarPivot.rotation.y = elapsedSec * (1.45 + globalWind.typhoonLevel * 0.45);
    harborWater.position.y = 0.13 + Math.sin(elapsedSec * 1.9 * waveSpeedMul) * 0.035 * stormWaveAmp;
    surfStrip.position.x = -25.4 + Math.sin(elapsedSec * 2.1 * waveSpeedMul) * (0.35 + globalWind.typhoonLevel * 0.55);
    oceanFoamMat.opacity = Math.min(0.92, 0.42 + globalWind.typhoonLevel * 0.28 + Math.sin(elapsedSec * 2.1 * waveSpeedMul) * 0.16);

    // Animate all 3 ocean-going ROC Navy warships (maneuvering + broadside salvos + auto fire!)
    for (let i = 0; i < warships.length; i++) {
      const ship = warships[i];

      // Fleet maneuvering across the open sea according to player stance
      let goalX = ship.baseLocalX;
      let goalZ = ship.baseLocalZ;
      if (navyStance === 'patrol') {
        goalX = ship.baseLocalX - 1.8 + Math.cos(elapsedSec * 0.22 + ship.phase) * 2.2;
        goalZ = ship.baseLocalZ + Math.sin(elapsedSec * 0.32 + ship.phase) * 11.5;
      } else if (navyStance === 'advance') {
        // Sail forward southward along the open sea to bring all 3 warships closer to the frontline!
        goalX = ship.baseLocalX + 2.8;
        goalZ = ship.baseLocalZ + 22.0;
      }
      const prevX = ship.curLocalX;
      const prevZ = ship.curLocalZ;
      ship.curLocalX = THREE.MathUtils.damp(ship.curLocalX, goalX, 1.8, dt);
      ship.curLocalZ = THREE.MathUtils.damp(ship.curLocalZ, goalZ, 1.8, dt);
      const speedSq = (ship.curLocalX - prevX) ** 2 + (ship.curLocalZ - prevZ) ** 2;
      const isSteaming = speedSq > 1e-6 || navyStance === 'patrol';

      ship.root.position.set(
        ship.curLocalX,
        0.24 + Math.sin(elapsedSec * 1.7 * waveSpeedMul + ship.phase) * 0.11 * stormWaveAmp,
        ship.curLocalZ,
      );
      ship.root.rotation.z = Math.sin(elapsedSec * 1.3 * waveSpeedMul + ship.phase) * 0.042 * stormWaveAmp;
      ship.root.rotation.x =
        Math.cos(elapsedSec * 1.05 * waveSpeedMul + ship.phase) * 0.022 * stormWaveAmp +
        (isSteaming ? -0.018 : 0);
      updateHoistedFlagWave(ship.flagMesh, ship.flagCloth, elapsedSec, ship.phase, {
        dt,
        windSpeed: 6.4,
        amplitude: 0.135,
        swayAmp: 0.1,
      });
      ship.wakeMesh.scale.set(
        isSteaming ? 1.18 + Math.sin(elapsedSec * 5 + i) * 0.08 : 0.92,
        isSteaming ? 1.32 : 0.95,
        1,
      );

      if (ship.flashTimer > 0) {
        ship.flashTimer = Math.max(0, ship.flashTimer - dt);
        ship.muzzleFlash.visible = ship.flashTimer > 0;
        const sc = 0.75 + ship.flashTimer * 4.8;
        ship.muzzleFlash.scale.setScalar(sc);
      } else {
        ship.muzzleFlash.visible = false;
      }
      if (ship.recoilTimer > 0) {
        ship.recoilTimer = Math.max(0, ship.recoilTimer - dt);
      }
      ship.turret.position.z = 2.45 - Math.sin((ship.recoilTimer / 0.26) * Math.PI) * 0.24;

      const shipWorldX = NANJING_CENTER_X + ship.curLocalX;
      const shipWorldZ = njGateZ + ship.curLocalZ + 2.45;

      // Resolve current firing target (Manual coordinate vs Auto-enemy vs Fallback enemy camp for Salvos)
      let resolvedTarget: { x: number; z: number } | null = null;
      if (!navyAutoTarget) {
        resolvedTarget = { x: manualTargetX, z: manualTargetZ };
      } else if (findEnemyTarget) {
        resolvedTarget = findEnemyTarget(shipWorldX, shipWorldZ);
      }

      // Handle player-ordered immediate 3-ship broadside salvo (works ANYTIME even before enemies charge!)
      if (ship.queuedSalvoShots > 0 && !isOnFire) {
        ship.queuedSalvoDelay -= dt;
        const salvoTgt = resolvedTarget ?? { x: manualTargetX, z: manualTargetZ };
        const aimYaw = Math.atan2(salvoTgt.x - shipWorldX, salvoTgt.z - shipWorldZ);
        ship.turret.rotation.y = THREE.MathUtils.clamp(aimYaw, -1.45, 1.45);
        if (ship.queuedSalvoDelay <= 0) {
          ship.queuedSalvoShots -= 1;
          ship.queuedSalvoDelay = 0.28;
          fireWarshipShell(
            ship,
            i,
            salvoTgt.x,
            salvoTgt.z,
            njGateZ,
            elapsedSec,
            true,
            onNavalCannonFire,
          );
        }
        continue;
      }

      const shouldAutoFire =
        navyEnabled &&
        !isOnFire &&
        resolvedTarget !== null;

      if (shouldAutoFire && resolvedTarget) {
        const aimYaw = Math.atan2(resolvedTarget.x - shipWorldX, resolvedTarget.z - shipWorldZ);
        ship.turret.rotation.y = THREE.MathUtils.damp(
          ship.turret.rotation.y,
          THREE.MathUtils.clamp(aimYaw, -1.45, 1.45),
          6.5,
          dt,
        );

        ship.fireCooldown -= dt;
        if (ship.fireCooldown <= 0) {
          ship.fireCooldown = navyStance === 'advance' ? 3.2 + i * 0.7 : 4.1 + i * 0.85;
          fireWarshipShell(
            ship,
            i,
            resolvedTarget.x,
            resolvedTarget.z,
            njGateZ,
            elapsedSec,
            false,
            onNavalCannonFire,
          );
        }
      } else {
        ship.turret.rotation.y = THREE.MathUtils.damp(ship.turret.rotation.y, 0, 4, dt);
      }
    }

    // Advance airborne heavy 120mm naval shells
    for (let s = 0; s < shells.length; s++) {
      const sh = shells[s];
      if (!sh.active) continue;
      sh.age += dt;
      const t = sh.age / sh.duration;
      if (t >= 1) {
        sh.active = false;
        sh.mesh.visible = false;
        onNavalShellImpact?.(NANJING_CENTER_X + sh.endX, njGateZ + sh.endZ, sh.radius, sh.dmg);
      } else {
        const px = THREE.MathUtils.lerp(sh.startX, sh.endX, t);
        const pz = THREE.MathUtils.lerp(sh.startZ, sh.endZ, t);
        const arcY = THREE.MathUtils.lerp(sh.startY, 0.35, t) + Math.sin(t * Math.PI) * 17.5;
        sh.mesh.position.set(px, arcY, pz);
      }
    }
  };

  let lastSyncedGroupZ = Number.NaN;

  return {
    group,
    postOptimizeMerge: () => {
      mergeStaticMeshesByMaterial(whampoaStatic, {
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(navyStatic, {
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      for (let i = 0; i < warships.length; i++) {
        const ship = warships[i];
        mergeStaticMeshesByMaterial(ship.root, {
          skip: new Set<THREE.Object3D>([ship.turret, ship.flagMesh, ship.wakeMesh]),
          bakeFlatColors: true,
          trackGeo,
        });
        mergeStaticMeshesByMaterial(ship.turret, {
          skip: new Set<THREE.Object3D>([ship.muzzleFlash]),
          bakeFlatColors: true,
          trackGeo,
        });
      }
    },
    syncDynamicMatrices: () => {
      if (group.position.z !== lastSyncedGroupZ) {
        lastSyncedGroupZ = group.position.z;
        group.updateMatrixWorld(true);
      } else {
        whampoaFlag.updateMatrixWorld(false);
        radarPivot.updateMatrixWorld(true);
        harborWater.updateMatrixWorld(false);
        surfStrip.updateMatrixWorld(false);
        if (navalReticle.visible) navalReticle.updateMatrixWorld(true);
        for (let i = 0; i < warships.length; i++) {
          warships[i].root.updateMatrixWorld(true);
        }
        for (let s = 0; s < shells.length; s++) {
          if (shells[s].active) shells[s].mesh.updateMatrixWorld(false);
        }
      }
    },
    update,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      customMats.forEach((m) => m.dispose());
      customTextures.forEach((t) => t.dispose());
    },
  };
}
