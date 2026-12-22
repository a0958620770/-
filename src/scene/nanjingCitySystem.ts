import * as THREE from 'three';
import { CraftsmanRig, createCraftsman } from './constructionCrew';
import type { FxLightOut } from './dayNightSystem';
import { attachPatrolFlashlight } from './flashlightHelper';
import { SiheyuanMaterials } from './materials';
import { createHoistedFlagGeometry, type HoistedFlagCloth, updateHoistedFlagWave } from './flagAnimation';
import { createDestructibleFlag, createFlagScrapSystem, type DestructibleFlagInstance } from './flagDamage';
import { mergeStaticMeshesByMaterial, optimizeCraftsmanRig } from './meshOptimizer';

export interface NanjingGateLmgNest {
  x: number;
  y: number;
  z: number;
  isMaxim?: boolean;
  pivot: THREE.Group;
  gun: THREE.Group;
  muzzleAnchor: THREE.Object3D;
  muzzleMesh: THREE.Mesh;
  gunnerRig: CraftsmanRig;
  yaw: number;
  pitch: number;
  lastShot: number;
  slots: Array<{
    mesh: THREE.Mesh;
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    startTime: number;
    hitApplied: boolean;
    willHit?: boolean;
    targetKind: 'none' | 'raider' | 'guard' | 'lmg' | 'artcrew' | 'ija' | 'tank' | 'plane' | 'ship';
    targetIdx: number;
  }>;
}

export const NANJING_CENTER_X = -1.5;
export const NANJING_BASE_GATE_Z = -22.0;
export const NANJING_FORWARD_SHIFT_Z = 32.0;
export const NANJING_HQ_LOCAL_Z = -4.9;

export interface NanjingFortressHandle {
  group: THREE.Group;
  gateDoorTargets: THREE.Object3D[];
  gateLmgNests: NanjingGateLmgNest[];
  getFortifyProgress: () => number;
  getNanjingProgress: () => number;
  getCurrentShiftZ: () => number;
  getHqForecourtWorldZ: () => number;
  getShoeShopWorldPos: (out: THREE.Vector3) => void;
  getWeaponShopWorldPos: (out: THREE.Vector3) => void;
  isBoostActive: () => boolean;
  areGateLmgsOnline: () => boolean;
  isGateOpen: () => boolean;
  getGateOpenFactor: () => number;
  getCivilianCount: () => number;
  registerWallImpact: (worldX: number, worldY?: number, isHeavy?: boolean) => void;
  registerGateSiegeDamage: (dmg: number) => void;
  registerBombImpact: (
    worldX: number,
    worldZ: number,
    blastRadius?: number,
    rawDamage?: number,
    isHeavy?: boolean,
  ) => void;
  boostCityRepair: () => void;
  getCityIntegrity: () => number;
  getRuinedZoneCount: () => number;
  getGateIntegrity: () => number;
  getWallHitCount: () => number;
  getFxLight: (out: FxLightOut) => void;
  postOptimizeMerge: () => void;
  syncDynamicMatrices: () => void;
  update: (
    elapsedSec: number,
    deltaSec: number,
    fortifyActive: boolean,
    nanjingBuildActive: boolean,
    nanjingBoostNonce: number,
    isOnFire: boolean,
    nanjingForward?: boolean,
    gateOpen?: boolean,
    combatAlert?: boolean,
    nightFlashlightOn?: boolean,
    mealTimeActive?: boolean,
  ) => void;
  dispose: () => void;
}

function createNanjingPlaqueTexture(
  text: string,
  bgHex = '#5c1410',
  fontSize = 92,
  width = 512,
  height = 192,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = '#e8b948';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, width - 20, height - 20);
    ctx.lineWidth = 3;
    ctx.strokeRect(22, 22, width - 44, height - 44);

    ctx.fillStyle = '#fae07e';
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

function createVerticalImperialPlaqueTexture(
  chars: [string, string, string] = ['南', '京', '城'],
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#c89b2b';
    ctx.fillRect(0, 0, 256, 512);
    ctx.fillStyle = '#183d5d';
    ctx.fillRect(16, 16, 224, 480);
    ctx.strokeStyle = '#f2cc59';
    ctx.lineWidth = 6;
    ctx.strokeRect(28, 28, 200, 456);
    ctx.fillStyle = '#101d2e';
    ctx.fillRect(34, 34, 188, 444);
    ctx.fillStyle = '#d9ae3c';
    for (const [rx, ry] of [
      [48, 48],
      [208, 48],
      [48, 464],
      [208, 464],
    ]) {
      ctx.beginPath();
      ctx.arc(rx, ry, 8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#f7d86e';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.7)';
    ctx.shadowBlur = 4;
    ctx.font = 'bold 92px "Noto Serif TC", "Songti TC", "PMingLiU", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(chars[0], 128, 132);
    ctx.fillText(chars[1], 128, 258);
    ctx.fillText(chars[2], 128, 384);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function finalizeProceduralTex(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  srgb: boolean,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createTiananmenTileTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const cMap = document.createElement('canvas');
  cMap.width = 512;
  cMap.height = 512;
  const ctx = cMap.getContext('2d')!;

  const cBump = document.createElement('canvas');
  cBump.width = 512;
  cBump.height = 512;
  const bCtx = cBump.getContext('2d')!;

  const cRough = document.createElement('canvas');
  cRough.width = 512;
  cRough.height = 512;
  const rCtx = cRough.getContext('2d')!;

  ctx.fillStyle = '#cf8f14';
  ctx.fillRect(0, 0, 512, 512);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 512, 512);
  rCtx.fillStyle = '#484848';
  rCtx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 16; i++) {
    const x = i * 32;
    const v = ((i * 19) % 11) - 5;
    const gCol = ctx.createLinearGradient(x, 0, x + 32, 0);
    gCol.addColorStop(0, `rgb(${145 + v}, ${92 + v}, 8)`);
    gCol.addColorStop(0.25, `rgb(${216 + v}, ${152 + v}, 26)`);
    gCol.addColorStop(0.5, `rgb(${244 + v}, ${194 + v}, 66)`);
    gCol.addColorStop(0.75, `rgb(${212 + v}, ${148 + v}, 24)`);
    gCol.addColorStop(1, `rgb(${132 + v}, ${84 + v}, 7)`);
    ctx.fillStyle = gCol;
    ctx.fillRect(x, 0, 32, 512);

    const gBump = bCtx.createLinearGradient(x, 0, x + 32, 0);
    gBump.addColorStop(0, '#1e1e1e');
    gBump.addColorStop(0.25, '#a4a4a4');
    gBump.addColorStop(0.5, '#ffffff');
    gBump.addColorStop(0.75, '#a4a4a4');
    gBump.addColorStop(1, '#1e1e1e');
    bCtx.fillStyle = gBump;
    bCtx.fillRect(x, 0, 32, 512);

    const gRough = rCtx.createLinearGradient(x, 0, x + 32, 0);
    gRough.addColorStop(0, '#858585');
    gRough.addColorStop(0.3, '#444444');
    gRough.addColorStop(0.5, '#2c2c2c');
    gRough.addColorStop(0.7, '#444444');
    gRough.addColorStop(1, '#858585');
    rCtx.fillStyle = gRough;
    rCtx.fillRect(x, 0, 32, 512);
  }
  for (let row = 0; row < 14; row++) {
    const y = row * (512 / 14);
    ctx.fillStyle = 'rgba(65, 36, 4, 0.28)';
    ctx.fillRect(0, y, 512, 3.5);
    ctx.fillStyle = 'rgba(255, 234, 156, 0.16)';
    ctx.fillRect(0, y + 3.5, 512, 2);
    bCtx.fillStyle = 'rgba(0, 0, 0, 0.65)';
    bCtx.fillRect(0, y, 512, 3.5);
    rCtx.fillStyle = 'rgba(190, 190, 190, 0.55)';
    rCtx.fillRect(0, y, 512, 4);
  }
  return {
    map: finalizeProceduralTex(cMap, 6, 3, true),
    bumpMap: finalizeProceduralTex(cBump, 6, 3, false),
    roughnessMap: finalizeProceduralTex(cRough, 6, 3, false),
  };
}

function createTiananmenWallTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const cMap = document.createElement('canvas');
  cMap.width = 512;
  cMap.height = 512;
  const ctx = cMap.getContext('2d')!;

  const cBump = document.createElement('canvas');
  cBump.width = 512;
  cBump.height = 512;
  const bCtx = cBump.getContext('2d')!;

  ctx.fillStyle = '#87221b';
  ctx.fillRect(0, 0, 512, 512);
  bCtx.fillStyle = '#b4b4b4';
  bCtx.fillRect(0, 0, 512, 512);

  for (let row = 0; row < 16; row++) {
    const offset = (row % 2) * 32;
    for (let col = -1; col <= 8; col++) {
      const v = ((row * 17 + col * 31) % 15) - 7;
      ctx.fillStyle = `rgb(${136 + v}, ${34 + Math.floor(v * 0.4)}, ${27 + Math.floor(v * 0.3)})`;
      ctx.fillRect(col * 64 + offset + 1, row * 32 + 1, 62, 30);
      bCtx.fillStyle = `rgb(${205 + v * 2}, ${205 + v * 2}, ${205 + v * 2})`;
      bCtx.fillRect(col * 64 + offset + 1, row * 32 + 1, 62, 30);
    }
    ctx.fillStyle = 'rgba(56, 14, 10, 0.28)';
    ctx.fillRect(0, row * 32, 512, 1.5);
    bCtx.fillStyle = '#505050';
    bCtx.fillRect(0, row * 32, 512, 2);
  }
  for (let i = 0; i < 900; i++) {
    const sx = (i * 197) % 512;
    const sy = (i * 313) % 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(40, 8, 6, 0.08)' : 'rgba(210, 95, 78, 0.06)';
    ctx.fillRect(sx, sy, 2, 2);
  }
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, 'rgba(25, 6, 4, 0.18)');
  grad.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
  grad.addColorStop(1, 'rgba(24, 6, 4, 0.28)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  return {
    map: finalizeProceduralTex(cMap, 5, 2, true),
    bumpMap: finalizeProceduralTex(cBump, 5, 2, false),
  };
}

function createTiananmenCaihuaTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#14436b';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#d9ac38';
  ctx.fillRect(0, 0, 512, 10);
  ctx.fillRect(0, 118, 512, 10);
  ctx.fillStyle = '#175e4a';
  ctx.fillRect(0, 24, 512, 80);
  for (let i = 0; i < 8; i++) {
    const cx = 32 + i * 64;
    ctx.strokeStyle = '#e8c156';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, 64, 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#a1251d';
    ctx.beginPath();
    ctx.arc(cx, 64, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f2d36b';
    ctx.beginPath();
    ctx.arc(cx, 64, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#48a885';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx + 32, 64, 10, 0, Math.PI * 2);
    ctx.stroke();
  }
  return finalizeProceduralTex(c, 4, 1, true);
}

function createTiananmenLatticeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#24110c';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#9b221a';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 242, 242);
  ctx.strokeStyle = '#d2a23b';
  ctx.lineWidth = 3.2;
  for (let p = 0; p <= 256; p += 32) {
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(256, p);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 256);
    ctx.stroke();
  }
  for (let d = -256; d <= 256; d += 32) {
    ctx.beginPath();
    ctx.moveTo(d, 0);
    ctx.lineTo(d + 256, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(d + 256, 0);
    ctx.lineTo(d, 256);
    ctx.stroke();
  }
  ctx.fillStyle = '#e7be55';
  for (let y = 16; y < 256; y += 32) {
    for (let x = 16; x < 256; x += 32) {
      ctx.beginPath();
      ctx.arc(x, y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return finalizeProceduralTex(c, 2, 2, true);
}

function createTiananmenMarbleTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const cMap = document.createElement('canvas');
  cMap.width = 512;
  cMap.height = 512;
  const ctx = cMap.getContext('2d')!;

  const cBump = document.createElement('canvas');
  cBump.width = 512;
  cBump.height = 512;
  const bCtx = cBump.getContext('2d')!;

  ctx.fillStyle = '#ebe5da';
  ctx.fillRect(0, 0, 512, 512);
  bCtx.fillStyle = '#c8c8c8';
  bCtx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 64; i++) {
    const cx = (i * 97) % 512;
    const cy = (i * 151) % 512;
    const rad = 30 + ((i * 23) % 45);
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, rad);
    g.addColorStop(0, 'rgba(192, 184, 170, 0.24)');
    g.addColorStop(1, 'rgba(235, 229, 218, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }
  ctx.strokeStyle = 'rgba(168, 160, 146, 0.28)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 12; i++) {
    ctx.beginPath();
    let vx = (i * 53) % 512;
    let vy = 0;
    ctx.moveTo(vx, vy);
    for (let s = 1; s <= 8; s++) {
      vx += Math.sin(i * 2 + s) * 24;
      vy = s * 64;
      ctx.lineTo(vx, vy);
    }
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(130, 122, 110, 0.2)';
  ctx.lineWidth = 2;
  bCtx.strokeStyle = '#686868';
  bCtx.lineWidth = 3;
  for (let y = 0; y < 512; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
    bCtx.beginPath();
    bCtx.moveTo(0, y);
    bCtx.lineTo(512, y);
    bCtx.stroke();
  }
  for (let x = 0; x < 512; x += 256) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
    bCtx.beginPath();
    bCtx.moveTo(x, 0);
    bCtx.lineTo(x, 512);
    bCtx.stroke();
  }
  return {
    map: finalizeProceduralTex(cMap, 2, 2, true),
    bumpMap: finalizeProceduralTex(cBump, 2, 2, false),
  };
}

function createCurvedRoofSlope(opts: {
  topHalfWidth: number;
  bottomHalfWidth: number;
  depth: number;
  height: number;
  cornerLift: number;
  cornerFlare: number;
  sag?: number;
  thickness?: number;
  segU?: number;
  segV?: number;
}): THREE.BufferGeometry {
  const {
    topHalfWidth,
    bottomHalfWidth,
    depth,
    height,
    cornerLift,
    cornerFlare,
    sag = 0.24,
    thickness = 0.26,
    segU = 28,
    segV = 12,
  } = opts;
  const cols = segU + 1;
  const rows = segV + 1;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const evalPt = (uNorm: number, v: number, yOff: number): [number, number, number] => {
    const absU = Math.abs(uNorm);
    const xSpan = THREE.MathUtils.lerp(topHalfWidth, bottomHalfWidth, v) + absU ** 2.4 * v ** 1.8 * cornerFlare;
    const y = height * (1 - v) ** (1.38 + sag) + absU ** 2.2 * v ** 2 * cornerLift + yOff;
    const z = v * depth + absU ** 2.4 * v ** 1.8 * cornerFlare;
    return [uNorm * xSpan, y, z];
  };

  for (let r = 0; r < rows; r++) {
    const v = r / segV;
    for (let c = 0; c < cols; c++) {
      const u = c / segU;
      const [px, py, pz] = evalPt(u * 2 - 1, v, 0);
      pos.push(px, py, pz);
      uv.push(u * 2, v);
    }
  }
  const backOffset = cols * rows;
  for (let r = 0; r < rows; r++) {
    const v = r / segV;
    for (let c = 0; c < cols; c++) {
      const u = c / segU;
      const [px, py, pz] = evalPt(u * 2 - 1, v, -thickness);
      pos.push(px, py, pz);
      uv.push(u * 2, v);
    }
  }

  for (let r = 0; r < segV; r++) {
    for (let c = 0; c < segU; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  for (let r = 0; r < segV; r++) {
    for (let c = 0; c < segU; c++) {
      const a = backOffset + r * cols + c;
      const b = a + 1;
      const d = backOffset + (r + 1) * cols + c;
      const e = d + 1;
      idx.push(a, b, d, b, e, d);
    }
  }
  for (let c = 0; c < segU; c++) {
    const a = segV * cols + c;
    const b = a + 1;
    const d = backOffset + segV * cols + c;
    const e = d + 1;
    idx.push(a, d, b, b, d, e);
  }
  for (let r = 0; r < segV; r++) {
    const a = r * cols;
    const b = (r + 1) * cols;
    const d = backOffset + a;
    const e = backOffset + b;
    idx.push(a, d, b, b, d, e);

    const ra = r * cols + segU;
    const rb = (r + 1) * cols + segU;
    const rd = backOffset + ra;
    const re = backOffset + rb;
    idx.push(ra, rb, rd, rb, re, rd);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function createChengtaiBody(opts: {
  bottomWidth: number;
  topWidth: number;
  bottomDepth: number;
  topDepth: number;
  height: number;
  arches: Array<{ x: number; width: number; height: number }>;
}): THREE.BufferGeometry {
  const { bottomWidth, topWidth, bottomDepth, topDepth, height, arches } = opts;
  const halfB = bottomWidth / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-halfB, 0);
  const sorted = [...arches].sort((a, b) => a.x - b.x);
  for (const arch of sorted) {
    const hw = arch.width / 2;
    const springY = arch.height - hw;
    shape.lineTo(arch.x - hw, 0);
    shape.lineTo(arch.x - hw, springY);
    shape.absarc(arch.x, springY, hw, Math.PI, 0, true);
    shape.lineTo(arch.x + hw, 0);
  }
  shape.lineTo(halfB, 0);
  shape.lineTo(topWidth / 2, height);
  shape.lineTo(-topWidth / 2, height);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: bottomDepth,
    bevelEnabled: false,
    curveSegments: 20,
    steps: 4,
  });
  geo.translate(0, 0, -bottomDepth / 2);

  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const py = pos.getY(i);
    const t = THREE.MathUtils.clamp(py / height, 0, 1);
    const zScale = THREE.MathUtils.lerp(1, topDepth / bottomDepth, t);
    pos.setZ(i, pos.getZ(i) * zScale);
    uv.setXY(i, (pos.getX(i) + pos.getZ(i)) * 0.14, py * 0.14);
  }
  pos.needsUpdate = true;
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function createWarMapTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Antique military parchment map base
    ctx.fillStyle = '#dfd1ad';
    ctx.fillRect(0, 0, 512, 320);

    // Tactical grid lines
    ctx.strokeStyle = 'rgba(72, 58, 38, 0.24)';
    ctx.lineWidth = 1.5;
    for (let x = 32; x < 512; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 320);
      ctx.stroke();
    }
    for (let y = 32; y < 320; y += 48) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }

    // Yangtze River ribbon curving across the north edge
    ctx.strokeStyle = '#4e7ea6';
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.moveTo(0, 62);
    ctx.bezierCurveTo(150, 26, 330, 88, 512, 46);
    ctx.stroke();

    // Nanjing fortress perimeter rectangle (blue defense lines)
    ctx.strokeStyle = '#1b4a8c';
    ctx.lineWidth = 5;
    ctx.strokeRect(166, 98, 180, 108);

    // Blue friendly defense arcs & arrows
    ctx.strokeStyle = '#1c56a8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(256, 206, 62, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();

    // Red enemy assault arrows from south
    ctx.strokeStyle = '#b32824';
    ctx.fillStyle = '#b32824';
    ctx.lineWidth = 4;
    for (const ax of [175, 256, 338]) {
      ctx.beginPath();
      ctx.moveTo(ax, 304);
      ctx.lineTo(ax, 238);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ax, 224);
      ctx.lineTo(ax - 9, 244);
      ctx.lineTo(ax + 9, 244);
      ctx.closePath();
      ctx.fill();
    }

    // Center HQ red star marker
    ctx.fillStyle = '#8b1e1a';
    ctx.beginPath();
    ctx.arc(256, 152, 10, 0, Math.PI * 2);
    ctx.fill();

    // Dark timber map border
    ctx.strokeStyle = '#4e3722';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 502, 310);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createWallImpactTexture(heavy: boolean): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size * 0.5;
    const cy = size * 0.5;
    ctx.clearRect(0, 0, size, size);

    // Outer scorch / gunpowder soot halo
    const sootGrad = ctx.createRadialGradient(cx, cy, size * 0.08, cx, cy, size * (heavy ? 0.48 : 0.44));
    sootGrad.addColorStop(0, heavy ? 'rgba(18, 15, 13, 0.92)' : 'rgba(28, 25, 22, 0.72)');
    sootGrad.addColorStop(0.45, heavy ? 'rgba(42, 36, 30, 0.58)' : 'rgba(65, 58, 50, 0.34)');
    sootGrad.addColorStop(1, 'rgba(30, 26, 22, 0)');
    ctx.fillStyle = sootGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.48, 0, Math.PI * 2);
    ctx.fill();

    // Jagged radial masonry cracks
    const crackCount = heavy ? 11 : 7;
    ctx.strokeStyle = 'rgba(22, 20, 18, 0.85)';
    ctx.lineCap = 'round';
    for (let i = 0; i < crackCount; i++) {
      const a = (i / crackCount) * Math.PI * 2 + (i % 2 === 0 ? 0.17 : -0.11);
      const len = size * (heavy ? 0.26 + (i % 3) * 0.08 : 0.21 + (i % 3) * 0.06);
      ctx.lineWidth = heavy ? 3.2 : 2.1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * size * 0.07, cy + Math.sin(a) * size * 0.07);
      const midA = a + (i % 2 === 0 ? 0.14 : -0.14);
      ctx.lineTo(cx + Math.cos(midA) * len * 0.58, cy + Math.sin(midA) * len * 0.58);
      ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
      ctx.stroke();
    }

    // Pale chipped stone / pulverized brick spall rim (high contrast against grey city wall)
    const rimPoints = heavy ? 18 : 13;
    ctx.fillStyle = heavy ? 'rgba(156, 146, 132, 0.86)' : 'rgba(186, 178, 162, 0.92)';
    ctx.beginPath();
    for (let i = 0; i <= rimPoints; i++) {
      const a = (i / rimPoints) * Math.PI * 2;
      const r = size * (heavy ? 0.25 : 0.22) * (0.82 + Math.sin(i * 3.7 + 1.1) * 0.18);
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();

    // Inner recessed bevel shadow
    const holeGrad = ctx.createRadialGradient(
      cx - size * 0.03,
      cy - size * 0.03,
      size * 0.02,
      cx,
      cy,
      size * (heavy ? 0.18 : 0.145),
    );
    holeGrad.addColorStop(0, 'rgba(6, 5, 5, 0.98)');
    holeGrad.addColorStop(0.68, 'rgba(18, 16, 15, 0.96)');
    holeGrad.addColorStop(1, 'rgba(54, 48, 42, 0.88)');
    ctx.fillStyle = holeGrad;
    ctx.beginPath();
    for (let i = 0; i <= rimPoints; i++) {
      const a = (i / rimPoints) * Math.PI * 2;
      const r = size * (heavy ? 0.17 : 0.135) * (0.85 + Math.cos(i * 4.3) * 0.15);
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createBombCraterTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size * 0.5;
    const cy = size * 0.5;
    ctx.clearRect(0, 0, size, size);

    // Outer scorched soot blast halo with radial blast streaks
    const sootGrad = ctx.createRadialGradient(cx, cy, size * 0.14, cx, cy, size * 0.49);
    sootGrad.addColorStop(0, 'rgba(12, 10, 9, 0.96)');
    sootGrad.addColorStop(0.5, 'rgba(32, 26, 21, 0.72)');
    sootGrad.addColorStop(0.8, 'rgba(48, 40, 34, 0.28)');
    sootGrad.addColorStop(1, 'rgba(28, 24, 20, 0)');
    ctx.fillStyle = sootGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.49, 0, Math.PI * 2);
    ctx.fill();

    // Radial fracture cracks across stone flags
    ctx.strokeStyle = 'rgba(14, 12, 10, 0.88)';
    ctx.lineCap = 'round';
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + (i % 2 === 0 ? 0.12 : -0.09);
      const len = size * (0.28 + (i % 4) * 0.05);
      ctx.lineWidth = i % 2 === 0 ? 2.8 : 1.7;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * size * 0.1, cy + Math.sin(a) * size * 0.1);
      ctx.lineTo(
        cx + Math.cos(a + 0.08) * len * 0.62,
        cy + Math.sin(a + 0.08) * len * 0.62,
      );
      ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
      ctx.stroke();
    }

    // Pulverized stone/ash inner rim
    const rimPts = 20;
    ctx.fillStyle = 'rgba(124, 114, 102, 0.78)';
    ctx.beginPath();
    for (let i = 0; i <= rimPts; i++) {
      const a = (i / rimPts) * Math.PI * 2;
      const r = size * 0.28 * (0.84 + Math.sin(i * 4.1) * 0.16);
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();

    // Deep charred blast bowl center
    const pitGrad = ctx.createRadialGradient(cx, cy, size * 0.03, cx, cy, size * 0.22);
    pitGrad.addColorStop(0, 'rgba(6, 5, 5, 0.99)');
    pitGrad.addColorStop(0.65, 'rgba(18, 15, 14, 0.96)');
    pitGrad.addColorStop(1, 'rgba(54, 45, 38, 0.85)');
    ctx.fillStyle = pitGrad;
    ctx.beginPath();
    for (let i = 0; i <= rimPts; i++) {
      const a = (i / rimPts) * Math.PI * 2;
      const r = size * 0.21 * (0.86 + Math.cos(i * 3.7) * 0.14);
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Progressive 3D Nanjing City Fortress (位於三合院後方的南京城 · 中華門)
 * + Siheyuan Perimeter Defense Fortification (工匠加固防禦工事)
 * + Two Mounted Type 73 Light Machine Guns atop the Nanjing City Gate (城門上兩挺 73 式輕機槍)
 */
export function buildNanjingCityFortress(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  buildType73LMG: (
    m: SiheyuanMaterials,
    tg: <T extends THREE.BufferGeometry>(g: T) => T,
  ) => THREE.Group,
  armyUniformMat: THREE.Material,
  guardHelmetMat: THREE.Material,
  muzzleMat: THREE.Material,
  tracerMat: THREE.Material,
  attachKmtEmblems: (rig: CraftsmanRig, isPeakedCap?: boolean) => void,
): NanjingFortressHandle {
  const group = new THREE.Group();
  const customTextures: THREE.Texture[] = [];

  // Shared materials for Nanjing fortress stone/brick & fortifications (cloned so charring never affects Siheyuan!)
  const cityBrickMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0xe6e8e4,
      map: mats.greyBrick.map,
    }),
  );
  const darkCityStoneMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0xa4a8a4,
    }),
  );
  const njPlazaMat = trackMat(mats.stonePlinth.clone());
  const njRoofTileMat = trackMat(mats.roofTile.clone());
  const njVermilionMat = trackMat(mats.vermilionWood.clone());
  const njTimberMat = trackMat(mats.darkTimber.clone());
  const njGoldMat = trackMat(mats.deityGold.clone());
  const njFlagMat = trackMat(mats.kmtFlag.clone());
  const njKmtPartyFlagMat = trackMat(mats.kmtPartyFlag.clone());
  const njNraFlagMat = trackMat(mats.nraArmyFlag.clone());
  const njFlagTargets: Array<{
    dmg: DestructibleFlagInstance;
    lx: number;
    ly: number;
    lz: number;
  }> = [];
  const njFlagScraps = createFlagScrapSystem(trackGeo, trackMat, 56);

  for (const dynMat of [
    cityBrickMat,
    darkCityStoneMat,
    njPlazaMat,
    njRoofTileMat,
    njVermilionMat,
    njTimberMat,
    njGoldMat,
  ]) {
    dynMat.userData = { ...dynMat.userData, dynamicMaterial: true };
  }

  const scaffoldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb68d58,
      roughness: 0.86,
      metalness: 0.02,
    }),
  );
  const craftsmanCoatMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4c6b53,
      roughness: 0.84,
      metalness: 0.03,
    }),
  );

  const plaqueTex = createNanjingPlaqueTexture('南 京 城');
  customTextures.push(plaqueTex);
  const plaqueMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: plaqueTex,
      emissiveMap: plaqueTex,
      emissive: new THREE.Color(0x5a4018),
      emissiveIntensity: 0.45,
      roughness: 0.38,
      metalness: 0.22,
    }),
  );

  const subPlaqueTex = createNanjingPlaqueTexture('中 華 門');
  customTextures.push(subPlaqueTex);
  const subPlaqueMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: subPlaqueTex,
      emissiveMap: subPlaqueTex,
      emissive: new THREE.Color(0x523a16),
      emissiveIntensity: 0.4,
      roughness: 0.42,
      metalness: 0.2,
    }),
  );

  // Tiananmen-style Imperial Architectural Materials (tracked + dynamicMaterial for war-torn charring)
  const tmTileTex = createTiananmenTileTextures();
  const tmWallTex = createTiananmenWallTextures();
  const tmMarbleTex = createTiananmenMarbleTextures();
  const tmCaihuaTex = createTiananmenCaihuaTexture();
  const tmLatticeTex = createTiananmenLatticeTexture();
  const tmVertPlaqueTex = createVerticalImperialPlaqueTexture(['南', '京', '城']);
  customTextures.push(
    tmTileTex.map,
    tmTileTex.bumpMap,
    tmTileTex.roughnessMap,
    tmWallTex.map,
    tmWallTex.bumpMap,
    tmMarbleTex.map,
    tmMarbleTex.bumpMap,
    tmCaihuaTex,
    tmLatticeTex,
    tmVertPlaqueTex,
  );

  const tmRoofTileMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: tmTileTex.map,
      bumpMap: tmTileTex.bumpMap,
      bumpScale: 0.11,
      roughnessMap: tmTileTex.roughnessMap,
      color: new THREE.Color('#f7c84d'),
      roughness: 0.34,
      metalness: 0.06,
      clearcoat: 0.78,
      clearcoatRoughness: 0.14,
      side: THREE.DoubleSide,
    }),
  );
  const tmRidgeGoldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#e5b437'),
      roughness: 0.24,
      metalness: 0.84,
    }),
  );
  const tmVermilionWallMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: tmWallTex.map,
      bumpMap: tmWallTex.bumpMap,
      bumpScale: 0.055,
      color: new THREE.Color('#b6352b'),
      roughness: 0.84,
      metalness: 0.02,
    }),
  );
  const tmVermilionColMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#9e231c'),
      roughness: 0.34,
      metalness: 0.04,
      clearcoat: 0.45,
      clearcoatRoughness: 0.25,
    }),
  );
  const tmMarbleMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: tmMarbleTex.map,
      bumpMap: tmMarbleTex.bumpMap,
      bumpScale: 0.035,
      color: new THREE.Color('#f2ede2'),
      roughness: 0.58,
      metalness: 0.03,
    }),
  );
  const tmMarbleCarvedMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: tmMarbleTex.map,
      bumpMap: tmMarbleTex.bumpMap,
      bumpScale: 0.05,
      color: new THREE.Color('#ded8cb'),
      roughness: 0.66,
      metalness: 0.02,
    }),
  );
  const tmCaihuaMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: tmCaihuaTex,
      color: new THREE.Color('#ffffff'),
      roughness: 0.44,
      metalness: 0.14,
    }),
  );
  const tmDougongGoldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#1d5e4c'),
      roughness: 0.45,
      metalness: 0.12,
    }),
  );
  const tmDoorCrimsonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#7f1814'),
      roughness: 0.46,
      metalness: 0.06,
    }),
  );
  const tmBrassStudMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#e6bc47'),
      roughness: 0.2,
      metalness: 0.86,
    }),
  );
  const tmLatticeGoldMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: tmLatticeTex,
      color: new THREE.Color('#f0d8a8'),
      roughness: 0.42,
      metalness: 0.35,
    }),
  );
  const tmVertPlaqueMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: tmVertPlaqueTex,
      emissiveMap: tmVertPlaqueTex,
      emissive: new THREE.Color('#3b2c10'),
      emissiveIntensity: 0.32,
      roughness: 0.32,
      metalness: 0.25,
    }),
  );
  const tmLanternSilkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#c82218'),
      emissive: new THREE.Color('#ff4d1a'),
      emissiveIntensity: 0.55,
      roughness: 0.55,
      metalness: 0,
    }),
  );
  const tmLanternGoldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#e0b13b'),
      roughness: 0.28,
      metalness: 0.85,
    }),
  );

  for (const dynMat of [
    tmRoofTileMat,
    tmRidgeGoldMat,
    tmVermilionWallMat,
    tmVermilionColMat,
    tmMarbleMat,
    tmMarbleCarvedMat,
    tmCaihuaMat,
    tmDougongGoldMat,
    tmDoorCrimsonMat,
    tmBrassStudMat,
    tmLatticeGoldMat,
  ]) {
    dynMat.userData = { ...dynMat.userData, dynamicMaterial: true };
  }

  // =========================================================================
  // PART A: SIHEYUAN PERIMETER DEFENSE FORTIFICATIONS (工匠加固防禦工事)
  // Built progressively along Z = 20.8 .. 22.3 when player enables 工匠加固防禦
  // =========================================================================
  const fortifyRoot = new THREE.Group();
  group.add(fortifyRoot);

  const fTier1 = new THREE.Group(); // Heavy sandbag bunkers & log parapets (0% -> 40%)
  const fTier2 = new THREE.Group(); // Spiked timber chevaux-de-frise barricades (35% -> 75%)
  const fTier3 = new THREE.Group(); // Twin brick-stone defensive pillbox shields (65% -> 100%)
  fortifyRoot.add(fTier1, fTier2, fTier3);

  const bagGeo = trackGeo(new THREE.CapsuleGeometry(0.145, 0.36, 4, 7));
  bagGeo.rotateZ(Math.PI / 2);

  // Tier 1: Extended Reinforced Sandbag Line & Timber Breastworks along Siheyuan Front
  const sandbagSegments = [
    { startX: -10.8, endX: -5.4, z: 21.1 },
    { startX: -1.4, endX: 3.4, z: 21.1 },
    { startX: 8.8, endX: 11.4, z: 21.1 },
  ];
  for (const seg of sandbagSegments) {
    const count = Math.max(3, Math.floor((seg.endX - seg.startX) / 0.56));
    for (let row = 0; row < 3; row++) {
      for (let c = 0; c < count - (row === 2 ? 1 : 0); c++) {
        const bx = seg.startX + c * 0.56 + (row % 2) * 0.25;
        const bag = new THREE.Mesh(bagGeo, mats.scrollPaper);
        bag.position.set(bx, 0.14 + row * 0.24, seg.z);
        bag.receiveShadow = true;
        fTier1.add(bag);
      }
    }
    const logGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.085, seg.endX - seg.startX, 7));
    logGeo.rotateZ(Math.PI / 2);
    const topLog = new THREE.Mesh(logGeo, mats.darkTimber);
    topLog.position.set((seg.startX + seg.endX) / 2, 0.84, seg.z + 0.05);
    fTier1.add(topLog);
  }

  // Tier 2: Spiked Anti-Assault Chevaux-de-Frise Barricades (加固拒馬木柵)
  const stakeGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.044, 1.38, 6));
  const barBeamGeo = trackGeo(new THREE.BoxGeometry(2.15, 0.09, 0.09));
  for (const [bx, bz] of [
    [-9.6, 22.15],
    [-6.2, 22.15],
    [3.8, 22.05],
    [7.2, 22.05],
    [10.2, 21.95],
  ]) {
    const bar = new THREE.Group();
    bar.position.set(bx, 0.02, bz);
    const beam = new THREE.Mesh(barBeamGeo, mats.darkTimber);
    beam.position.y = 0.52;
    bar.add(beam);
    for (const sx of [-0.75, 0, 0.75]) {
      const s1 = new THREE.Mesh(stakeGeo, mats.rawPineTimber);
      s1.position.set(sx, 0.52, 0);
      s1.rotation.x = 0.6;
      bar.add(s1);
      const s2 = new THREE.Mesh(stakeGeo, mats.rawPineTimber);
      s2.position.set(sx, 0.52, 0);
      s2.rotation.x = -0.6;
      bar.add(s2);
    }
    fTier2.add(bar);
  }

  // Tier 3: Twin Reinforced Grey-Brick Defensive Pillbox Shields (磚石掩體碉堡)
  const pillWallGeo = trackGeo(new THREE.BoxGeometry(2.2, 1.48, 0.42));
  const pillRoofGeo = trackGeo(new THREE.BoxGeometry(2.45, 0.18, 1.55));
  const pillSideGeo = trackGeo(new THREE.BoxGeometry(0.36, 1.48, 1.35));
  const pillBadgeGeo = trackGeo(new THREE.CircleGeometry(0.24, 16));
  for (const [px, pz] of [
    [3.2, 20.65],
    [9.4, 20.65],
    [-11.2, 20.65],
  ]) {
    const pill = new THREE.Group();
    pill.position.set(px, 0.02, pz);
    const front = new THREE.Mesh(pillWallGeo, cityBrickMat);
    front.position.set(0, 0.74, 0.55);
    front.castShadow = true;
    front.receiveShadow = true;
    pill.add(front);
    for (const sx of [-0.94, 0.94]) {
      const sideW = new THREE.Mesh(pillSideGeo, cityBrickMat);
      sideW.position.set(sx, 0.74, 0);
      pill.add(sideW);
    }
    const roof = new THREE.Mesh(pillRoofGeo, darkCityStoneMat);
    roof.position.set(0, 1.56, 0.05);
    pill.add(roof);

    const kmtShield = new THREE.Mesh(pillBadgeGeo, mats.kmtEmblem);
    kmtShield.position.set(0, 0.82, 0.77);
    pill.add(kmtShield);
    fTier3.add(pill);
  }

  mergeStaticMeshesByMaterial(fTier1, { freezeMatrices: true, trackGeo });
  mergeStaticMeshesByMaterial(fTier2, { freezeMatrices: true, trackGeo });
  mergeStaticMeshesByMaterial(fTier3, { freezeMatrices: true, trackGeo });

  // 3 Fortification Craftsmen (防禦加固工匠) hammering along the Siheyuan front line
  const malletHandleGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 6));
  const malletHeadGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.09, 0.09));
  const buildWorker = (x: number, z: number, yaw: number, phase: number) => {
    const rig = createCraftsman(mats, trackGeo, craftsmanCoatMat, 'headband', false);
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
    rig.root.position.set(x, 0.02, z);
    rig.root.rotation.y = yaw;
    optimizeCraftsmanRig(rig, undefined, trackGeo);
    group.add(rig.root);
    return { rig, baseX: x, baseZ: z, yaw, phase };
  };

  const fortifyWorkers = [
    buildWorker(-8.0, 20.5, 0, 0.2),
    buildWorker(3.2, 19.9, 0, 1.5),
    buildWorker(9.4, 19.9, 0, 2.8),
  ];

  // =========================================================================
  // PART B: NANJING CITY FORTRESS BEHIND SIHEYUAN (位於三合院後方的南京城)
  // Centered at X = -1.5, Front Gate Wall at Z = -22.0, Interior Z = -23 .. -42
  // =========================================================================
  const NJ_X = NANJING_CENTER_X;
  const NJ_GATE_Z = NANJING_BASE_GATE_Z;

  const nanjingRoot = new THREE.Group();
  nanjingRoot.position.set(NJ_X, 0.02, NJ_GATE_Z);
  group.add(nanjingRoot);
  nanjingRoot.add(njFlagScraps.mesh);

  const njStage1Walls = new THREE.Group();     // Foundation & Ming Grey-Brick Fortress Walls (0% -> 35%)
  const njStage2Battlements = new THREE.Group(); // Crenellations, Archway, Bastions, Red City Gates (25% -> 62%)
  const njStage3TowerAndCity = new THREE.Group(); // Double-eave 南京城樓, Plaque, KMT Flag & Flanking Barracks (50% -> 92%)
  const njStage4GateLmgs = new THREE.Group();  // TWO Type 73 LMGs mounted atop the Nanjing City Gate (55% -> 100%)
  const njHqCompound = new THREE.Group();      // SUPREME HEADQUARTERS INSIDE NANJING CITY (城內總司令部 — always established!)
  const njScaffolding = new THREE.Group();     // Active Timber Scaffolding (auto-hides at 98%)
  nanjingRoot.add(
    njStage1Walls,
    njStage2Battlements,
    njStage3TowerAndCity,
    njStage4GateLmgs,
    njHqCompound,
    njScaffolding,
  );

  // --- Stage 1: Tiananmen Chengtai Foundation + Tapered Vermilion Rampart + Enclosure Walls (38.4m x 35.4m, Y: 0 -> 5.2m) ---
  // Expanded Paved City Plaza Courtyard inside Nanjing City (Z = +0.1 .. -34.9)
  const plazaGeo = trackGeo(new THREE.BoxGeometry(37.6, 0.08, 35.0));
  const plaza = new THREE.Mesh(plazaGeo, njPlazaMat);
  plaza.position.set(0, 0.04, -17.4);
  plaza.receiveShadow = true;
  njStage1Walls.add(plaza);

  // Approach Flagstone Road connecting front plaza to Tiananmen Central Archway
  const roadGeo = trackGeo(new THREE.BoxGeometry(5.6, 0.06, 7.6));
  const approachRoad = new THREE.Mesh(roadGeo, njPlazaMat);
  approachRoad.position.set(0, 0.03, 3.6);
  approachRoad.receiveShadow = true;
  njStage1Walls.add(approachRoad);

  // Tiananmen Hanbaiyu Marble Xumi Pedestal (漢白玉須彌座, Y: 0 -> 0.56m, centered Z = +1.15)
  const CHENGTAI_Z = 1.15;
  const CHENGTAI_H = 4.30;
  const CHENGTAI_BASE_Y = 0.56;
  const CHENGTAI_BOT_D = 5.10;
  const CHENGTAI_TOP_D = 4.45;
  const CHENGTAI_ARCHES: Array<{ x: number; width: number; height: number }> = [
    { x: -10.4, width: 2.15, height: 2.75 },
    { x: -5.2, width: 2.35, height: 2.95 },
    { x: 0, width: 4.15, height: 3.35 },
    { x: 5.2, width: 2.35, height: 2.95 },
    { x: 10.4, width: 2.15, height: 2.75 },
  ];

  const xumiTier1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(38.8, 0.28, 5.55)), tmMarbleMat);
  xumiTier1.position.set(0, 0.14, CHENGTAI_Z);
  xumiTier1.receiveShadow = true;
  njStage1Walls.add(xumiTier1);

  const xumiTier2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(38.2, 0.16, 5.25)), tmMarbleCarvedMat);
  xumiTier2.position.set(0, 0.36, CHENGTAI_Z);
  xumiTier2.receiveShadow = true;
  njStage1Walls.add(xumiTier2);

  const xumiTier3 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(38.5, 0.12, 5.40)), tmMarbleMat);
  xumiTier3.position.set(0, 0.50, CHENGTAI_Z);
  xumiTier3.receiveShadow = true;
  njStage1Walls.add(xumiTier3);

  // Tapered Vermilion Brick Chengtai Wall with 5 Vaulted Arches (朱紅梯形五券門城台)
  const chengtaiGeo = trackGeo(
    createChengtaiBody({
      bottomWidth: 37.6,
      topWidth: 36.2,
      bottomDepth: CHENGTAI_BOT_D,
      topDepth: CHENGTAI_TOP_D,
      height: CHENGTAI_H,
      arches: CHENGTAI_ARCHES,
    }),
  );
  const chengtaiBody = new THREE.Mesh(chengtaiGeo, tmVermilionWallMat);
  chengtaiBody.position.set(0, CHENGTAI_BASE_Y, CHENGTAI_Z);
  chengtaiBody.castShadow = true;
  chengtaiBody.receiveShadow = true;
  njStage1Walls.add(chengtaiBody);

  // Hanbaiyu Marble Cornice & Rampart Stone Deck (Y: 4.86 -> 5.20m)
  const topCornice = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(36.8, 0.18, 4.72)), tmMarbleMat);
  topCornice.position.set(0, 4.95, CHENGTAI_Z);
  topCornice.receiveShadow = true;
  njStage1Walls.add(topCornice);

  const rampartDeck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(36.4, 0.16, 4.62)), njPlazaMat);
  rampartDeck.position.set(0, 5.12, CHENGTAI_Z);
  rampartDeck.receiveShadow = true;
  njStage1Walls.add(rampartDeck);

  // Expanded West & East Side City Enclosure Curtain Walls (Z = -0.2 -> -35.2)
  const sideCurtainGeo = trackGeo(new THREE.BoxGeometry(2.3, 4.9, 35.0));
  for (const side of [-1, 1]) {
    const curtain = new THREE.Mesh(sideCurtainGeo, cityBrickMat);
    curtain.position.set(side * 18.2, 2.45, -17.7);
    curtain.castShadow = true;
    curtain.receiveShadow = true;
    njStage1Walls.add(curtain);

    const sideCoping = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2.46, 0.18, 35.1)),
      darkCityStoneMat,
    );
    sideCoping.position.set(side * 18.2, 4.94, -17.7);
    njStage1Walls.add(sideCoping);
  }

  // Expanded Rear North City Wall (Z = -34.8) with Central Arched Airfield Passage Gate (X = -2.8 .. +2.8)
  const rearWallWingGeo = trackGeo(new THREE.BoxGeometry(16.2, 4.9, 2.1));
  for (const side of [-1, 1]) {
    const rw = new THREE.Mesh(rearWallWingGeo, cityBrickMat);
    rw.position.set(side * 11.1, 2.45, -34.8);
    rw.receiveShadow = true;
    njStage1Walls.add(rw);

    const rearArchPillar = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.55, 3.65, 2.3)),
      darkCityStoneMat,
    );
    rearArchPillar.position.set(side * 2.9, 1.825, -34.8);
    njStage1Walls.add(rearArchPillar);
  }
  const rearGateLintel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(6.0, 1.5, 2.1)),
    cityBrickMat,
  );
  rearGateLintel.position.set(0, 4.15, -34.8);
  njStage1Walls.add(rearGateLintel);

  // Rear North Wall Battlement Merlons (北城牆垛口女牆) along Z = -35.58
  const rearMerlonGeo = trackGeo(new THREE.BoxGeometry(0.84, 0.72, 0.38));
  for (let rm = 0; rm < 26; rm++) {
    const rmx = -17.5 + rm * 1.4;
    const rMerlon = new THREE.Mesh(rearMerlonGeo, cityBrickMat);
    rMerlon.position.set(rmx, 5.26, -35.58);
    njStage1Walls.add(rMerlon);
  }
  mergeStaticMeshesByMaterial(njStage1Walls, { freezeMatrices: true, trackGeo });

  // --- Stage 2: Tiananmen 5 Vaulted Marble Arches, Destructible Vermilion Merlons, Hanbaiyu Balustrades & Twin Ming Staircases ---
  const merlonGeo = trackGeo(new THREE.BoxGeometry(0.82, 0.84, 0.36));
  const copingGeo = trackGeo(new THREE.BoxGeometry(0.9, 0.14, 0.44));
  const merlonSlots: Array<{
    mx: number;
    my: number;
    mz: number;
    damage: number;
    tiltSeed: number;
  }> = [];
  for (let i = 0; i < 28; i++) {
    const mx = -17.8 + i * 1.32;
    // Leave wide clear openings directly in front of the two Type 73 LMG gunners (-3.45 & +3.45) so gunners & guns are 100% visible!
    if (Math.abs(mx + 3.45) < 1.55 || Math.abs(mx - 3.45) < 1.55) continue;
    merlonSlots.push({
      mx,
      my: 5.62,
      mz: 3.30,
      damage: 0,
      tiltSeed: (i % 2 === 0 ? 1 : -1) * (0.65 + (i % 5) * 0.14),
    });
  }
  const merlonInst = new THREE.InstancedMesh(merlonGeo, tmVermilionWallMat, merlonSlots.length);
  merlonInst.frustumCulled = false;
  merlonInst.castShadow = true;
  merlonInst.receiveShadow = true;
  njStage2Battlements.add(merlonInst);

  const copingInst = new THREE.InstancedMesh(copingGeo, tmMarbleMat, merlonSlots.length);
  copingInst.frustumCulled = false;
  njStage2Battlements.add(copingInst);

  // Hanbaiyu Marble Drainage Gargoyles (螭首) protruding below the front cornice
  const gargoyleGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.16, 0.62));
  for (let gi = 0; gi < 9; gi++) {
    const gx = -15.6 + gi * 3.9;
    const gargoyle = new THREE.Mesh(gargoyleGeo, tmMarbleMat);
    gargoyle.position.set(gx, 4.92, 3.68);
    njStage2Battlements.add(gargoyle);
  }

  // Carved Hanbaiyu White Marble Balustrades (望柱與欄板) along front & rear Chengtai deck
  const balPostGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.72, 0.16));
  const balBallGeo = trackGeo(new THREE.SphereGeometry(0.10, 8, 7));
  const balPanelGeo = trackGeo(new THREE.BoxGeometry(1.52, 0.44, 0.08));
  for (const [railZ, skipFn] of [
    [2.98, (x: number) => Math.abs(x + 3.45) < 1.55 || Math.abs(x - 3.45) < 1.55],
    [-1.02, (x: number) => Math.abs(x + 8.35) < 1.45 || Math.abs(x - 8.35) < 1.45],
  ] as Array<[number, (x: number) => boolean]>) {
    const balCount = 20;
    for (let bi = 0; bi <= balCount; bi++) {
      const bx = THREE.MathUtils.lerp(-16.2, 16.2, bi / balCount);
      if (skipFn(bx)) continue;
      const post = new THREE.Mesh(balPostGeo, tmMarbleMat);
      post.position.set(bx, 5.56, railZ);
      njStage2Battlements.add(post);
      const ball = new THREE.Mesh(balBallGeo, tmMarbleMat);
      ball.position.set(bx, 5.98, railZ);
      njStage2Battlements.add(ball);
      if (bi < balCount) {
        const nextBx = THREE.MathUtils.lerp(-16.2, 16.2, (bi + 1) / balCount);
        const midBx = (bx + nextBx) * 0.5;
        if (!skipFn(nextBx) && !skipFn(midBx)) {
          const panel = new THREE.Mesh(balPanelGeo, tmMarbleCarvedMat);
          panel.scale.x = (nextBx - bx) / 1.62;
          panel.position.set(midBx, 5.52, railZ);
          njStage2Battlements.add(panel);
        }
      }
    }
  }

  // Protruding Vermilion & Hanbaiyu Bastions (四角大敵台 + 城台垛墩)
  const innerBastionGeo = trackGeo(new THREE.BoxGeometry(2.8, 4.86, 0.42));
  const cornerBastionGeo = trackGeo(new THREE.BoxGeometry(3.8, 5.65, 5.1));
  const wallBastions: Array<{ mesh: THREE.Mesh; side: number; baseY: number; isCorner: boolean }> = [];
  for (const side of [-1, 1]) {
    const innerB = new THREE.Mesh(innerBastionGeo, tmVermilionWallMat);
    innerB.position.set(side * 13.6, 2.43, 3.65);
    innerB.castShadow = true;
    njStage2Battlements.add(innerB);
    wallBastions.push({ mesh: innerB, side, baseY: 2.43, isCorner: false });

    const cornerB = new THREE.Mesh(cornerBastionGeo, tmVermilionWallMat);
    cornerB.position.set(side * 18.2, 2.825, CHENGTAI_Z);
    cornerB.castShadow = true;
    njStage2Battlements.add(cornerB);
    wallBastions.push({ mesh: cornerB, side, baseY: 2.825, isCorner: true });

    const cornerCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.0, 0.16, 5.25)), tmMarbleMat);
    cornerCap.position.set(side * 18.2, 5.60, CHENGTAI_Z);
    njStage2Battlements.add(cornerCap);
  }

  // Twin Ceremonial National Revolutionary Army Military Flags (國民革命軍軍旗) flanking front Tiananmen bastions
  const njBastionFlagPivots: Array<{
    pivot: THREE.Group;
    mesh: THREE.Mesh;
    cloth: HoistedFlagCloth;
    side: number;
    dmg: DestructibleFlagInstance;
  }> = [];
  const bastionPoleGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.046, 4.1, 8));
  const bastionFinialGeo = trackGeo(new THREE.SphereGeometry(0.095, 8, 6));
  const bastionBaseGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.24, 0.46));
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 14.5, 4.86, 3.65);
    const fBase = new THREE.Mesh(bastionBaseGeo, tmMarbleMat);
    fBase.position.y = 0.12;
    pivot.add(fBase);
    const pole = new THREE.Mesh(bastionPoleGeo, njTimberMat);
    pole.position.y = 2.15;
    pole.castShadow = true;
    pivot.add(pole);
    const fin = new THREE.Mesh(bastionFinialGeo, tmRidgeGoldMat);
    fin.position.y = 4.24;
    pivot.add(fin);
    const flDmg = createDestructibleFlag({
      width: 256,
      height: 164,
      seed: 31.2 + side * 7.5,
      sourceTexture: mats.nraArmyFlag.map,
      baseMaterial: njNraFlagMat,
      scrapColors: [0xb81f24, 0x1e3f8a, 0xf2f0eb, 0x1c1816],
    });
    njFlagTargets.push({ dmg: flDmg, lx: side * 14.5, ly: 8.31, lz: 3.65 });
    const flCloth = createHoistedFlagGeometry(1.68, 1.08, 12, 7);
    trackGeo(flCloth.geometry);
    const flMesh = new THREE.Mesh(flCloth.geometry, flDmg.material);
    flMesh.position.set(0.03, 3.45, 0);
    flMesh.castShadow = true;
    pivot.add(flMesh);
    njStage2Battlements.add(pivot);
    njBastionFlagPivots.push({ pivot, mesh: flMesh, cloth: flCloth, side, dmg: flDmg });
  }

  // Ceremonial Angled Kuomintang Party Flags (城牆斜插青天白日國民黨旗) mounted on bronze wall brackets
  const njWallAngledFlags: Array<{
    mount: THREE.Group;
    mesh: THREE.Mesh;
    cloth: HoistedFlagCloth;
    side: number;
    baseY: number;
    baseYaw: number;
    dmg: DestructibleFlagInstance;
  }> = [];
  const wallBracketPlateGeo = trackGeo(new THREE.BoxGeometry(0.34, 0.42, 0.08));
  const wallBracketCollarGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.078, 0.46, 10));
  const wallAngledPoleGeo = trackGeo(new THREE.CylinderGeometry(0.028, 0.04, 2.55, 8));
  const wallAngledFinialGeo = trackGeo(new THREE.SphereGeometry(0.075, 8, 6));
  const wallBracketRivetGeo = trackGeo(new THREE.SphereGeometry(0.022, 6, 5));
  const WALL_FLAG_TILT = 0.77; // ~44 deg angled outward from city wall
  const WALL_FLAG_W = 1.42;
  const WALL_FLAG_H = 0.94;
  const WALL_FLAG_ATTACH_DIST = 2.42;
  const frontWallZAt = (y: number) =>
    CHENGTAI_Z +
    THREE.MathUtils.lerp(
      CHENGTAI_BOT_D * 0.5,
      CHENGTAI_TOP_D * 0.5,
      (y - CHENGTAI_BASE_Y) / CHENGTAI_H,
    );
  const wallFlagSpecs: Array<{
    x: number;
    y: number;
    z: number;
    outYaw: number;
    side: number;
    baseYaw: number;
  }> = [
    // Front Tiananmen Chengtai masonry piers (between flanking arches, clear of LMG nests & plaque)
    { x: -7.8, y: 4.18, z: frontWallZAt(4.18), outYaw: 0, side: -1, baseYaw: 0 },
    { x: 7.8, y: 4.18, z: frontWallZAt(4.18), outYaw: 0, side: 1, baseYaw: 0 },
    // Front faces of the inner protruding bastions (tiered below the tall NRA bastion flags)
    { x: -13.6, y: 3.86, z: 3.86, outYaw: 0, side: -1, baseYaw: 0 },
    { x: 13.6, y: 3.86, z: 3.86, outYaw: 0, side: 1, baseYaw: 0 },
    // Front faces of the two grand corner bastions
    { x: -18.2, y: 4.25, z: 3.7, outYaw: 0, side: -1, baseYaw: 0 },
    { x: 18.2, y: 4.25, z: 3.7, outYaw: 0, side: 1, baseYaw: 0 },
    // Outer west & east city curtain walls
    { x: -19.35, y: 4.18, z: -9.5, outYaw: -Math.PI * 0.5, side: -1, baseYaw: 0 },
    { x: -19.35, y: 4.18, z: -24.5, outYaw: -Math.PI * 0.5, side: -1, baseYaw: 0 },
    { x: 19.35, y: 4.18, z: -9.5, outYaw: Math.PI * 0.5, side: 1, baseYaw: 0 },
    { x: 19.35, y: 4.18, z: -24.5, outYaw: Math.PI * 0.5, side: 1, baseYaw: 0 },
  ];
  for (let wf = 0; wf < wallFlagSpecs.length; wf++) {
    const spec = wallFlagSpecs[wf];
    const mount = new THREE.Group();
    mount.position.set(spec.x, spec.y, spec.z);
    mount.rotation.y = spec.outYaw;

    // Bronze wall plate + 4 corner rivets seated flush on the brick masonry
    const plate = new THREE.Mesh(wallBracketPlateGeo, tmRidgeGoldMat);
    plate.position.set(0, 0, 0.02);
    mount.add(plate);
    for (const rx of [-0.11, 0.11]) {
      for (const ry of [-0.14, 0.14]) {
        const rivet = new THREE.Mesh(wallBracketRivetGeo, darkCityStoneMat);
        rivet.position.set(rx, ry, 0.065);
        mount.add(rivet);
      }
    }

    // Angled socket collar & slanted dark-timber flagpole sticking out diagonally at 44°
    const collar = new THREE.Mesh(wallBracketCollarGeo, tmRidgeGoldMat);
    collar.rotation.x = WALL_FLAG_TILT;
    collar.position.set(0, Math.cos(WALL_FLAG_TILT) * 0.22, Math.sin(WALL_FLAG_TILT) * 0.22 + 0.03);
    mount.add(collar);

    const pole = new THREE.Mesh(wallAngledPoleGeo, njTimberMat);
    pole.rotation.x = WALL_FLAG_TILT;
    pole.position.set(0, Math.cos(WALL_FLAG_TILT) * 1.275, Math.sin(WALL_FLAG_TILT) * 1.275 + 0.03);
    pole.castShadow = true;
    mount.add(pole);

    const fin = new THREE.Mesh(wallAngledFinialGeo, tmRidgeGoldMat);
    fin.position.set(0, Math.cos(WALL_FLAG_TILT) * 2.61, Math.sin(WALL_FLAG_TILT) * 2.61 + 0.03);
    mount.add(fin);

    // Tilt the cloth to align 100% flush with the slanted flagpole + add brass hoist lashing rings
    const poleAttachCenter = WALL_FLAG_ATTACH_DIST - WALL_FLAG_H * 0.5;
    const flDmg = createDestructibleFlag({
      width: 256,
      height: 168,
      seed: 53.7 + wf * 6.3,
      sourceTexture: mats.kmtPartyFlag.map,
      baseMaterial: njKmtPartyFlagMat,
      scrapColors: [0x1c4598, 0xf2f0eb, 0x1e1a18],
    });
    njFlagTargets.push({
      dmg: flDmg,
      lx: spec.x,
      ly: spec.y + Math.cos(WALL_FLAG_TILT) * poleAttachCenter,
      lz: spec.z,
    });
    const flCloth = createHoistedFlagGeometry(WALL_FLAG_W, WALL_FLAG_H, 14, 9);
    trackGeo(flCloth.geometry);
    const flMesh = new THREE.Mesh(flCloth.geometry, flDmg.material);
    flMesh.rotation.x = WALL_FLAG_TILT;
    flMesh.position.set(
      0,
      Math.cos(WALL_FLAG_TILT) * poleAttachCenter,
      Math.sin(WALL_FLAG_TILT) * poleAttachCenter + 0.03,
    );
    flMesh.castShadow = true;
    mount.add(flMesh);

    // Brass lashing rings clamping top & bottom of the flag hoist firmly onto the diagonal pole
    const ringGeo = trackGeo(new THREE.TorusGeometry(0.044, 0.011, 6, 12));
    for (const ringDist of [WALL_FLAG_ATTACH_DIST - 0.04, WALL_FLAG_ATTACH_DIST - WALL_FLAG_H + 0.04]) {
      const ring = new THREE.Mesh(ringGeo, tmRidgeGoldMat);
      ring.rotation.x = WALL_FLAG_TILT + Math.PI * 0.5;
      ring.position.set(0, Math.cos(WALL_FLAG_TILT) * ringDist, Math.sin(WALL_FLAG_TILT) * ringDist + 0.03);
      mount.add(ring);
    }

    njStage2Battlements.add(mount);
    njWallAngledFlags.push({
      mount,
      mesh: flMesh,
      cloth: flCloth,
      side: spec.side,
      baseY: spec.y,
      baseYaw: spec.baseYaw,
      dmg: flDmg,
    });
  }

  // 5 Vaulted Hanbaiyu Marble Archway Frames + Recessed Crimson Studded Doors on Flanking Arches
  const slopeTilt = Math.atan2((CHENGTAI_BOT_D - CHENGTAI_TOP_D) * 0.5, CHENGTAI_H);
  const archStudGeo = trackGeo(new THREE.SphereGeometry(0.036, 6, 5));
  for (const arch of CHENGTAI_ARCHES) {
    const hw = arch.width / 2;
    const springWorldY = CHENGTAI_BASE_Y + arch.height - hw;
    const jambH = springWorldY - CHENGTAI_BASE_Y;
    const jambMidT = (jambH * 0.5) / CHENGTAI_H;
    const jambHalfD = THREE.MathUtils.lerp(CHENGTAI_BOT_D * 0.5, CHENGTAI_TOP_D * 0.5, jambMidT);
    const crownT = (springWorldY - CHENGTAI_BASE_Y) / CHENGTAI_H;
    const crownHalfD = THREE.MathUtils.lerp(CHENGTAI_BOT_D * 0.5, CHENGTAI_TOP_D * 0.5, crownT);

    const archRingGeo = trackGeo(new THREE.RingGeometry(hw - 0.02, hw + 0.24, 22, 1, 0, Math.PI));
    const jambGeo = trackGeo(new THREE.BoxGeometry(0.28, jambH, 0.22));
    for (const faceSign of [-1, 1]) {
      const ring = new THREE.Mesh(archRingGeo, tmMarbleCarvedMat);
      ring.position.set(arch.x, springWorldY, CHENGTAI_Z + faceSign * (crownHalfD + 0.04));
      ring.rotation.x = faceSign * -slopeTilt;
      if (faceSign < 0) ring.rotation.y = Math.PI;
      njStage2Battlements.add(ring);

      for (const jSide of [-1, 1]) {
        const jamb = new THREE.Mesh(jambGeo, tmMarbleCarvedMat);
        jamb.position.set(
          arch.x + jSide * (hw + 0.12),
          CHENGTAI_BASE_Y + jambH * 0.5,
          CHENGTAI_Z + faceSign * (jambHalfD + 0.03),
        );
        jamb.rotation.x = faceSign * -slopeTilt;
        njStage2Battlements.add(jamb);
      }
    }

    if (arch.x !== 0) {
      // Flanking Arches: Marble threshold + closed brass-studded crimson double doors inside arch
      const sill = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(arch.width + 0.22, 0.56, CHENGTAI_BOT_D + 0.12)),
        tmMarbleMat,
      );
      sill.position.set(arch.x, 0.28, CHENGTAI_Z);
      njStage2Battlements.add(sill);

      const leafW = hw - 0.06;
      const leafH = jambH + hw * 0.85;
      const flPanelGeo = trackGeo(new THREE.BoxGeometry(leafW, leafH, 0.28));
      for (const lSide of [-1, 1]) {
        const doorLeaf = new THREE.Mesh(flPanelGeo, tmDoorCrimsonMat);
        doorLeaf.position.set(arch.x + lSide * (leafW * 0.5), CHENGTAI_BASE_Y + leafH * 0.5, CHENGTAI_Z);
        njStage2Battlements.add(doorLeaf);
        for (let r = 0; r < 5; r++) {
          for (let c = 0; c < 4; c++) {
            const stud = new THREE.Mesh(archStudGeo, tmBrassStudMat);
            stud.position.set(
              arch.x + lSide * (0.18 + (c / 3) * (leafW - 0.34)),
              CHENGTAI_BASE_Y + 0.36 + r * 0.42,
              CHENGTAI_Z + 0.16,
            );
            njStage2Battlements.add(stud);
          }
        }
      }
      // Solid upper arch tympanum fill inside closed flanking doors
      const tymp = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(hw - 0.02, hw - 0.02, 0.26, 16, 1, false, 0, Math.PI)),
        tmDoorCrimsonMat,
      );
      tymp.rotation.z = Math.PI / 2;
      tymp.rotation.y = Math.PI / 2;
      tymp.position.set(arch.x, springWorldY, CHENGTAI_Z);
      njStage2Battlements.add(tymp);
    }
  }

  // "中華門" Golden-Framed Stone Gate Inscription Plaque mounted proudly above the central arch on the south Chengtai slope
  const subPlaqueZ = CHENGTAI_Z + THREE.MathUtils.lerp(CHENGTAI_BOT_D * 0.5, CHENGTAI_TOP_D * 0.5, (4.35 - CHENGTAI_BASE_Y) / CHENGTAI_H) + 0.07;
  const subPlaque = new THREE.Group();
  subPlaque.position.set(0, 4.35, subPlaqueZ);
  subPlaque.rotation.x = -slopeTilt;
  const subPlaqueGoldFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.68, 0.84, 0.12)), tmRidgeGoldMat);
  subPlaque.add(subPlaqueGoldFrame);
  const subPlaqueFace = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.50, 0.68, 0.14)), subPlaqueMat);
  subPlaqueFace.position.z = 0.015;
  subPlaque.add(subPlaqueFace);
  njStage2Battlements.add(subPlaque);

  // Heavy Iron-Studded Vermilion Central City Gate Leaves (Operable Open / Close + Timber Crossbar Latch!)
  const gateLeafGeo = trackGeo(new THREE.BoxGeometry(1.94, 3.32, 0.2));
  const studGeo = trackGeo(new THREE.SphereGeometry(0.045, 6, 5));
  const gateRingGeo = trackGeo(new THREE.TorusGeometry(0.11, 0.022, 6, 12));
  const gateLeaves: Array<{ leaf: THREE.Group; side: number }> = [];
  for (const side of [-1, 1]) {
    const leaf = new THREE.Group();
    leaf.position.set(side * 1.94, 1.66, 0.65);
    leaf.rotation.y = -side * 1.28; // Default open inward into central Tiananmen archway
    const panel = new THREE.Mesh(gateLeafGeo, tmDoorCrimsonMat);
    panel.position.x = side * -0.96;
    panel.castShadow = true;
    leaf.add(panel);
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 4; c++) {
        const stud = new THREE.Mesh(studGeo, tmBrassStudMat);
        stud.position.set(side * (-0.30 - c * 0.44), -1.1 + r * 0.56, 0.115);
        leaf.add(stud);
      }
    }
    for (const faceZ of [0.125, -0.125]) {
      const ring = new THREE.Mesh(gateRingGeo, tmBrassStudMat);
      ring.position.set(side * -1.62, -0.05, faceZ);
      leaf.add(ring);
    }
    mergeStaticMeshesByMaterial(leaf, { trackGeo });
    njStage2Battlements.add(leaf);
    gateLeaves.push({ leaf, side });
  }

  // Heavy Timber Locking Crossbar (城門大門閂) that bolts across the inner gate when closed
  const gateLockBar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(4.18, 0.18, 0.18)),
    njTimberMat,
  );
  gateLockBar.position.set(0, 1.55, 0.35);
  gateLockBar.visible = false;
  njStage2Battlements.add(gateLockBar);

  // Grand Twin Ming-Style Stepped Stone Staircases (城內明代青石登城階梯) at localX = ±8.35
  // Aligned bit-for-bit with collisionPhysics.ts (foot Z=-7.65, top landing Z=-1.65 -> wall walkway Y=5.22m)
  const STAIR_STEPS = 24;
  const STAIR_WIDTH = 2.38;
  const STAIR_FOOT_Z = -7.65;
  const STAIR_TOP_Z = -1.65;
  const STAIR_TOP_Y = 5.18;
  const stepDepth = (STAIR_TOP_Z - STAIR_FOOT_Z) / STAIR_STEPS;
  const stepRise = STAIR_TOP_Y / STAIR_STEPS;

  const stairTreadGeo = trackGeo(new THREE.BoxGeometry(STAIR_WIDTH, 0.085, stepDepth + 0.055));
  const stairRiserBaseGeo = trackGeo(new THREE.BoxGeometry(STAIR_WIDTH - 0.06, 1.0, stepDepth + 0.02));
  const stairLandingGeo = trackGeo(new THREE.BoxGeometry(STAIR_WIDTH + 0.24, 0.24, 1.15));
  const stairLandingSupportGeo = trackGeo(new THREE.BoxGeometry(STAIR_WIDTH + 0.14, 5.02, 0.96));
  const stairRailWallGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.88, 7.75));
  const stairRailCapGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.11, 7.82));
  const stairNewelGeo = trackGeo(new THREE.BoxGeometry(0.34, 1.18, 0.34));
  const stairFinialGeo = trackGeo(new THREE.SphereGeometry(0.15, 8, 7));

  for (const side of [-1, 1]) {
    const sx = side * 8.35;

    for (let st = 0; st < STAIR_STEPS; st++) {
      const topY = (st + 1) * stepRise;
      const sz = STAIR_FOOT_Z + (st + 0.5) * stepDepth;

      const brickH = Math.max(0.12, topY - 0.06);
      const riser = new THREE.Mesh(stairRiserBaseGeo, tmVermilionWallMat);
      riser.scale.y = brickH;
      riser.position.set(sx, brickH * 0.5, sz);
      riser.receiveShadow = true;
      njStage2Battlements.add(riser);

      const tread = new THREE.Mesh(stairTreadGeo, tmMarbleCarvedMat);
      tread.position.set(sx, topY - 0.03, sz);
      tread.castShadow = true;
      tread.receiveShadow = true;
      njStage2Battlements.add(tread);
    }

    const landingSupport = new THREE.Mesh(stairLandingSupportGeo, tmVermilionWallMat);
    landingSupport.position.set(sx, 2.51, -1.42);
    njStage2Battlements.add(landingSupport);

    const landing = new THREE.Mesh(stairLandingGeo, tmMarbleMat);
    landing.position.set(sx, 5.1, -1.36);
    landing.receiveShadow = true;
    njStage2Battlements.add(landing);

    const slopeAngle = Math.atan2(STAIR_TOP_Y, STAIR_TOP_Z - STAIR_FOOT_Z);
    const midZ = (STAIR_FOOT_Z + STAIR_TOP_Z) * 0.5;
    const midY = STAIR_TOP_Y * 0.5 + 0.42;
    for (const railSide of [-1, 1]) {
      const rx = sx + railSide * (STAIR_WIDTH * 0.5 + 0.08);
      const railWall = new THREE.Mesh(stairRailWallGeo, tmVermilionWallMat);
      railWall.position.set(rx, midY, midZ);
      railWall.rotation.x = -slopeAngle;
      njStage2Battlements.add(railWall);

      const railCap = new THREE.Mesh(stairRailCapGeo, tmMarbleMat);
      railCap.position.set(rx, midY + 0.46, midZ);
      railCap.rotation.x = -slopeAngle;
      njStage2Battlements.add(railCap);

      for (const [ny, nz] of [
        [0.58, STAIR_FOOT_Z - 0.14],
        [5.64, STAIR_TOP_Z + 0.22],
      ]) {
        const post = new THREE.Mesh(stairNewelGeo, tmMarbleMat);
        post.position.set(rx, ny, nz);
        njStage2Battlements.add(post);

        const finial = new THREE.Mesh(stairFinialGeo, tmMarbleMat);
        finial.position.set(rx, ny + 0.68, nz);
        njStage2Battlements.add(finial);
      }
    }
  }
  mergeStaticMeshesByMaterial(njStage2Battlements, {
    skip: new Set<THREE.Object3D>([
      gateLockBar,
      subPlaque,
      ...wallBastions.map((b) => b.mesh),
      ...njBastionFlagPivots.map((b) => b.pivot),
      ...njWallAngledFlags.map((w) => w.mount),
      ...gateLeaves.map((g) => g.leaf),
    ]),
    freezeMatrices: true,
    trackGeo,
  });

  // --- Wall-Top Fortress Lamps & Corner Beacon Lanterns (城上宮燈與鐵柱壁燈 · 全城四面環繞) ---
  const wallLampPositions: Array<{ x: number; y: number; z: number; grand?: boolean }> = [
    // Front South Chengtai promenade (8 lamps flanking LMG nests & merlon openings)
    { x: -15.4, y: 5.2, z: 2.84 },
    { x: -11.4, y: 5.2, z: 2.84 },
    { x: -7.4, y: 5.2, z: 2.84 },
    { x: -1.8, y: 5.2, z: 2.84 },
    { x: 1.8, y: 5.2, z: 2.84 },
    { x: 7.4, y: 5.2, z: 2.84 },
    { x: 11.4, y: 5.2, z: 2.84 },
    { x: 15.4, y: 5.2, z: 2.84 },
    // Rear South Chengtai walkway (6 lamps clear of twin staircases at ±8.35)
    { x: -14.8, y: 5.2, z: -0.82 },
    { x: -10.8, y: 5.2, z: -0.82 },
    { x: -5.2, y: 5.2, z: -0.82 },
    { x: 5.2, y: 5.2, z: -0.82 },
    { x: 10.8, y: 5.2, z: -0.82 },
    { x: 14.8, y: 5.2, z: -0.82 },
    // Grand Front Corner Bastion Beacon Lanterns (左右角臺大型宮燈)
    { x: -18.2, y: 5.68, z: CHENGTAI_Z, grand: true },
    { x: 18.2, y: 5.68, z: CHENGTAI_Z, grand: true },
    // West & East Flank Curtain Walls (4 lamps per side = 8 total)
    { x: -18.2, y: 5.03, z: -5.5 },
    { x: -18.2, y: 5.03, z: -13.5 },
    { x: -18.2, y: 5.03, z: -21.5 },
    { x: -18.2, y: 5.03, z: -29.5 },
    { x: 18.2, y: 5.03, z: -5.5 },
    { x: 18.2, y: 5.03, z: -13.5 },
    { x: 18.2, y: 5.03, z: -21.5 },
    { x: 18.2, y: 5.03, z: -29.5 },
    // Rear North City Wall flanking Airfield Gate (6 lamps)
    { x: -15.0, y: 5.03, z: -34.8 },
    { x: -9.8, y: 5.03, z: -34.8 },
    { x: -4.6, y: 5.03, z: -34.8 },
    { x: 4.6, y: 5.03, z: -34.8 },
    { x: 9.8, y: 5.03, z: -34.8 },
    { x: 15.0, y: 5.03, z: -34.8 },
  ];

  const wallLampIronMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x262422, roughness: 0.56, metalness: 0.68 }),
  );
  const wallLampBulbMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffebb8,
      emissive: new THREE.Color(0xffab3b),
      emissiveIntensity: 1.0,
      roughness: 0.25,
      metalness: 0.02,
    }),
  );
  const wallLampGlowTex = (() => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
      grad.addColorStop(0, 'rgba(255, 224, 148, 0.95)');
      grad.addColorStop(0.28, 'rgba(255, 178, 74, 0.55)');
      grad.addColorStop(0.65, 'rgba(255, 138, 38, 0.16)');
      grad.addColorStop(1, 'rgba(255, 110, 20, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    customTextures.push(t);
    return t;
  })();
  const wallLampHaloMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: wallLampGlowTex,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const wallLampPoolMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: wallLampGlowTex,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );

  const wlCount = wallLampPositions.length;
  const wlBaseGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.18, 0.16, 6));
  const wlPostGeo = trackGeo(new THREE.CylinderGeometry(0.042, 0.056, 1.55, 6));
  const wlCapGeo = trackGeo(new THREE.ConeGeometry(0.26, 0.2, 6));
  const wlBulbGeo = trackGeo(new THREE.CylinderGeometry(0.135, 0.11, 0.28, 6));
  const wlPoolGeo = trackGeo(new THREE.PlaneGeometry(3.4, 3.4));
  wlPoolGeo.rotateX(-Math.PI / 2);
  const wlHaloGeo = trackGeo(new THREE.PlaneGeometry(1.45, 1.45));

  const wlBaseInst = new THREE.InstancedMesh(wlBaseGeo, darkCityStoneMat, wlCount);
  const wlPostInst = new THREE.InstancedMesh(wlPostGeo, wallLampIronMat, wlCount);
  const wlCapInst = new THREE.InstancedMesh(wlCapGeo, wallLampIronMat, wlCount);
  const wlBulbInst = new THREE.InstancedMesh(wlBulbGeo, wallLampBulbMat, wlCount);
  const wlPoolInst = new THREE.InstancedMesh(wlPoolGeo, wallLampPoolMat, wlCount);
  const wlHaloInst = new THREE.InstancedMesh(wlHaloGeo, wallLampHaloMat, wlCount * 2);

  const wlDummy = new THREE.Object3D();
  for (let i = 0; i < wlCount; i++) {
    const lp = wallLampPositions[i];
    const s = lp.grand ? 1.42 : 1.0;
    const postH = 1.55 * s;

    wlDummy.rotation.set(0, 0, 0);
    wlDummy.scale.set(s, s, s);
    wlDummy.position.set(lp.x, lp.y + 0.08 * s, lp.z);
    wlDummy.updateMatrix();
    wlBaseInst.setMatrixAt(i, wlDummy.matrix);

    wlDummy.position.set(lp.x, lp.y + 0.16 * s + postH * 0.5, lp.z);
    wlDummy.updateMatrix();
    wlPostInst.setMatrixAt(i, wlDummy.matrix);

    const bulbY = lp.y + 0.16 * s + postH + 0.13 * s;
    wlDummy.position.set(lp.x, bulbY, lp.z);
    wlDummy.updateMatrix();
    wlBulbInst.setMatrixAt(i, wlDummy.matrix);

    wlDummy.position.set(lp.x, bulbY + 0.22 * s, lp.z);
    wlDummy.updateMatrix();
    wlCapInst.setMatrixAt(i, wlDummy.matrix);

    wlDummy.position.set(lp.x, lp.y + 0.03, lp.z);
    wlDummy.scale.setScalar(lp.grand ? 1.45 : 1.0);
    wlDummy.updateMatrix();
    wlPoolInst.setMatrixAt(i, wlDummy.matrix);

    // Crossed soft additive glow planes around each lamp lantern
    wlDummy.scale.setScalar(lp.grand ? 1.55 : 1.0);
    wlDummy.position.set(lp.x, bulbY, lp.z);
    wlDummy.rotation.set(0, 0, 0);
    wlDummy.updateMatrix();
    wlHaloInst.setMatrixAt(i * 2, wlDummy.matrix);
    wlDummy.rotation.set(0, Math.PI * 0.5, 0);
    wlDummy.updateMatrix();
    wlHaloInst.setMatrixAt(i * 2 + 1, wlDummy.matrix);
  }
  wlBaseInst.instanceMatrix.needsUpdate = true;
  wlPostInst.instanceMatrix.needsUpdate = true;
  wlCapInst.instanceMatrix.needsUpdate = true;
  wlBulbInst.instanceMatrix.needsUpdate = true;
  wlPoolInst.instanceMatrix.needsUpdate = true;
  wlHaloInst.instanceMatrix.needsUpdate = true;
  njStage2Battlements.add(wlBaseInst, wlPostInst, wlCapInst, wlBulbInst, wlPoolInst, wlHaloInst);

  // Two lightweight non-shadow warm PointLights for real rampart bounce light at dusk/night
  const wallPointLights: THREE.PointLight[] = [];
  for (const lx of [-6.0, 6.0]) {
    const pl = new THREE.PointLight(0xffb454, 0, 26, 1.5);
    pl.position.set(lx, 7.6, 2.2);
    pl.castShadow = false;
    njStage2Battlements.add(pl);
    wallPointLights.push(pl);
  }
  let wallLampNightBlend = 0;

  // --- Stage 3: Grand Tiananmen Double-Eave Xieshan Gatehouse Tower (重簷歇山黃琉璃瓦天安門城樓) + KMT Flag + Inner City ---
  const roofHoleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x161412,
      roughness: 0.96,
      metalness: 0.04,
      emissive: new THREE.Color(0x2a0c04),
      emissiveIntensity: 0.35,
    }),
  );

  const towerBase = new THREE.Group();
  towerBase.position.set(0, 5.2, 0.28);
  njStage3TowerAndCity.add(towerBase);

  const towerStaticGroup = new THREE.Group();
  towerBase.add(towerStaticGroup);

  const towerPillars: Array<{
    mesh: THREE.Mesh;
    baseX: number;
    baseY: number;
    baseZ: number;
    isUpper: boolean;
    sideSign: number;
  }> = [];

  // 1. Hanbaiyu Marble Gatehouse Terrace Podium (24.0 x 0.30 x 2.55)
  const towerTerrace = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(24.0, 0.30, 2.55)), tmMarbleMat);
  towerTerrace.position.set(0, 0.15, 0);
  towerTerrace.receiveShadow = true;
  towerStaticGroup.add(towerTerrace);

  // 2. Lower Story 9x4 Bay Vermilion Colonnade + Crimson Core Hall + Golden Lattice Doors
  const colXs = [-10.8, -8.9, -6.7, -4.4, -1.75, 1.75, 4.4, 6.7, 8.9, 10.8];
  const colZs = [-1.05, -0.42, 0.42, 1.05];
  const tPillarBaseGeo = trackGeo(new THREE.CylinderGeometry(0.20, 0.24, 0.16, 10));
  const tPillarGeo = trackGeo(new THREE.CylinderGeometry(0.145, 0.165, 3.05, 12));
  for (let qi = 0; qi < colXs.length; qi++) {
    for (let oi = 0; oi < colZs.length; oi++) {
      const isPerimeter = qi === 0 || qi === colXs.length - 1 || oi === 0 || oi === colZs.length - 1;
      const isInnerBay = (oi === 1 || oi === 2) && qi >= 1 && qi <= colXs.length - 2;
      if (!isPerimeter && !isInnerBay) continue;
      const px = colXs[qi];
      const pz = colZs[oi];
      const pBase = new THREE.Mesh(tPillarBaseGeo, tmMarbleMat);
      pBase.position.set(px, 0.38, pz);
      towerStaticGroup.add(pBase);

      const pil = new THREE.Mesh(tPillarGeo, tmVermilionColMat);
      pil.position.set(px, 1.98, pz);
      pil.castShadow = true;
      towerBase.add(pil);
      towerPillars.push({ mesh: pil, baseX: px, baseY: 1.98, baseZ: pz, isUpper: false, sideSign: px < 0 ? -1 : 1 });
    }
  }

  // Crimson Core Hall + Golden Sanjiao-Liuguan Lattice Doors & Mullions
  const coreHall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(18.0, 3.02, 0.96)), tmDoorCrimsonMat);
  coreHall.position.set(0, 1.81, 0);
  coreHall.castShadow = true;
  towerStaticGroup.add(coreHall);

  const mullionGeo = trackGeo(new THREE.BoxGeometry(0.055, 2.72, 0.10));
  for (let qi = 1; qi < colXs.length - 2; qi++) {
    const bayW = colXs[qi + 1] - colXs[qi] - 0.36;
    const bayMid = (colXs[qi] + colXs[qi + 1]) * 0.5;
    const latGeo = trackGeo(new THREE.BoxGeometry(bayW, 1.96, 0.08));
    for (const fz of [-1, 1]) {
      const zPos = fz * 0.50;
      const lat = new THREE.Mesh(latGeo, tmLatticeGoldMat);
      lat.position.set(bayMid, 2.15, zPos);
      towerStaticGroup.add(lat);
      for (let m = -1; m <= 1; m++) {
        const mull = new THREE.Mesh(mullionGeo, tmVermilionColMat);
        mull.position.set(bayMid + bayW * 0.28 * m, 1.72, zPos);
        towerStaticGroup.add(mull);
      }
    }
  }

  // 3. Lower Blue-Green-Gold Caihua Architrave Beam + Instanced Dou-Gong Bracket Ring + 8 Swaying Palace Lanterns
  const lowerCaihuaBeam = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(22.2, 0.46, 2.34)),
    [tmCaihuaMat, tmCaihuaMat, njTimberMat, njTimberMat, tmCaihuaMat, tmCaihuaMat],
  );
  lowerCaihuaBeam.position.set(0, 3.50, 0);
  towerStaticGroup.add(lowerCaihuaBeam);

  const buildDougongRing = (
    parent: THREE.Group,
    halfW: number,
    halfD: number,
    yPos: number,
    countX: number,
    countZ: number,
  ) => {
    const dgMainGeo = trackGeo(new THREE.BoxGeometry(0.36, 0.16, 0.40));
    const dgCapGeo = trackGeo(new THREE.BoxGeometry(0.26, 0.14, 0.54));
    const total = (countX + 1) * 2 + Math.max(0, countZ - 1) * 2;
    const mainInst = new THREE.InstancedMesh(dgMainGeo, tmDougongGoldMat, total);
    const capInst = new THREE.InstancedMesh(dgCapGeo, tmRidgeGoldMat, total);
    mainInst.frustumCulled = false;
    capInst.frustumCulled = false;
    const dummy = new THREE.Object3D();
    let idx = 0;
    const placeBracket = (bx: number, bz: number, rotY: number) => {
      dummy.position.set(bx, yPos, bz);
      dummy.rotation.set(0, rotY, 0);
      dummy.updateMatrix();
      mainInst.setMatrixAt(idx, dummy.matrix);
      dummy.position.set(bx, yPos + 0.12, bz);
      dummy.updateMatrix();
      capInst.setMatrixAt(idx, dummy.matrix);
      idx += 1;
    };
    for (let u = 0; u <= countX; u++) {
      const bx = THREE.MathUtils.lerp(-halfW + 0.4, halfW - 0.4, u / countX);
      placeBracket(bx, halfD, 0);
      placeBracket(bx, -halfD, Math.PI);
    }
    for (let v = 1; v < countZ; v++) {
      const bz = THREE.MathUtils.lerp(-halfD + 0.35, halfD - 0.35, v / countZ);
      placeBracket(halfW, bz, Math.PI / 2);
      placeBracket(-halfW, bz, -Math.PI / 2);
    }
    mainInst.instanceMatrix.needsUpdate = true;
    capInst.instanceMatrix.needsUpdate = true;
    mainInst.computeBoundingSphere();
    capInst.computeBoundingSphere();
    parent.add(mainInst, capInst);
  };
  buildDougongRing(towerStaticGroup, 11.0, 1.15, 3.74, 20, 4);

  const palaceLanterns: THREE.Group[] = [];
  const lantCordGeo = trackGeo(new THREE.CylinderGeometry(0.015, 0.015, 0.24, 6));
  const lantCapGeo = trackGeo(new THREE.CylinderGeometry(0.12, 0.17, 0.09, 8));
  const lantBodyGeo = trackGeo(new THREE.SphereGeometry(0.22, 10, 8));
  const lantBaseGeo = trackGeo(new THREE.CylinderGeometry(0.15, 0.10, 0.08, 8));
  const lantTasselGeo = trackGeo(new THREE.ConeGeometry(0.045, 0.22, 6));
  for (const lx of [-8.0, -5.6, -3.1, -0.95, 0.95, 3.1, 5.6, 8.0]) {
    const lant = new THREE.Group();
    lant.position.set(lx, 3.30, 1.18);
    const cord = new THREE.Mesh(lantCordGeo, tmLanternGoldMat);
    cord.position.y = -0.12;
    const cap = new THREE.Mesh(lantCapGeo, tmLanternGoldMat);
    cap.position.y = -0.26;
    const body = new THREE.Mesh(lantBodyGeo, tmLanternSilkMat);
    body.scale.set(1, 1.14, 1);
    body.position.y = -0.50;
    const base = new THREE.Mesh(lantBaseGeo, tmLanternGoldMat);
    base.position.y = -0.74;
    const tassel = new THREE.Mesh(lantTasselGeo, tmLanternSilkMat);
    tassel.position.y = -0.89;
    lant.add(cord, cap, body, base, tassel);
    towerBase.add(lant);
    palaceLanterns.push(lant);
  }

  // Helper to build Tiananmen curved sweeping glazed skirt roof with eave end-tiles & corner ridge beasts
  const buildSkirtRoof = (opts: {
    parent: THREE.Group;
    yBase: number;
    innerHalfW: number;
    innerHalfD: number;
    overhang: number;
    height: number;
    cornerLift: number;
    cornerFlare: number;
    beastsPerCorner: number;
  }) => {
    const { parent, yBase, innerHalfW, innerHalfD, overhang, height, cornerLift, cornerFlare, beastsPerCorner } = opts;
    const fbSlopeGeo = trackGeo(
      createCurvedRoofSlope({
        topHalfWidth: innerHalfW,
        bottomHalfWidth: innerHalfW + overhang,
        depth: overhang,
        height,
        cornerLift,
        cornerFlare,
        sag: 0.25,
        thickness: 0.16,
      }),
    );
    const lrSlopeGeo = trackGeo(
      createCurvedRoofSlope({
        topHalfWidth: innerHalfD,
        bottomHalfWidth: innerHalfD + overhang,
        depth: overhang,
        height,
        cornerLift,
        cornerFlare,
        sag: 0.25,
        thickness: 0.16,
      }),
    );

    const frontSlope = new THREE.Mesh(fbSlopeGeo, tmRoofTileMat);
    frontSlope.position.set(0, yBase, innerHalfD);
    frontSlope.castShadow = true;
    parent.add(frontSlope);

    const backSlope = new THREE.Mesh(fbSlopeGeo, tmRoofTileMat);
    backSlope.rotation.y = Math.PI;
    backSlope.position.set(0, yBase, -innerHalfD);
    backSlope.castShadow = true;
    parent.add(backSlope);

    const rightSlope = new THREE.Mesh(lrSlopeGeo, tmRoofTileMat);
    rightSlope.rotation.y = Math.PI / 2;
    rightSlope.position.set(innerHalfW, yBase, 0);
    rightSlope.castShadow = true;
    parent.add(rightSlope);

    const leftSlope = new THREE.Mesh(lrSlopeGeo, tmRoofTileMat);
    leftSlope.rotation.y = -Math.PI / 2;
    leftSlope.position.set(-innerHalfW, yBase, 0);
    leftSlope.castShadow = true;
    parent.add(leftSlope);

    // Instanced golden eave drip tiles (瓦當) along front & rear eaves
    const eaveCount = Math.floor((innerHalfW + overhang) * 3.4);
    const eaveTileGeo = trackGeo(new THREE.CylinderGeometry(0.065, 0.065, 0.14, 8));
    eaveTileGeo.rotateX(Math.PI / 2);
    const eaveTileInst = new THREE.InstancedMesh(eaveTileGeo, tmRidgeGoldMat, eaveCount * 2);
    eaveTileInst.frustumCulled = false;
    const dummy = new THREE.Object3D();
    let eIdx = 0;
    const eaveSpan = innerHalfW + overhang * 0.92;
    const eaveZ = innerHalfD + overhang;
    for (let i = 0; i < eaveCount; i++) {
      const t = i / (eaveCount - 1);
      const ex = THREE.MathUtils.lerp(-eaveSpan, eaveSpan, t);
      const uNorm = Math.abs(t * 2 - 1);
      const liftY = cornerLift * (Math.max(0, uNorm - 0.35) / 0.65) ** 2;
      const flareZ = cornerFlare * (Math.max(0, uNorm - 0.55) / 0.45) ** 2;
      for (const fSign of [-1, 1]) {
        dummy.position.set(ex, yBase + liftY - 0.02, fSign * (eaveZ + flareZ));
        dummy.rotation.set(fSign * 0.22, 0, 0);
        dummy.updateMatrix();
        eaveTileInst.setMatrixAt(eIdx++, dummy.matrix);
      }
    }
    eaveTileInst.instanceMatrix.needsUpdate = true;
    eaveTileInst.computeBoundingSphere();
    parent.add(eaveTileInst);

    // 4 Corner Hip Ridges & Imperial Ridge Beasts (垂脊走獸與仙人)
    const immortalGeo = trackGeo(new THREE.ConeGeometry(0.10, 0.30, 6));
    const beastGeo = trackGeo(new THREE.ConeGeometry(0.08, 0.16, 6));
    for (const [sx, sz] of [
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ]) {
      const pTop = new THREE.Vector3(sx * innerHalfW, yBase + height + 0.08, sz * innerHalfD);
      const pTip = new THREE.Vector3(
        sx * (innerHalfW + overhang + cornerFlare * 0.92),
        yBase + cornerLift + 0.08,
        sz * (innerHalfD + overhang + cornerFlare * 0.92),
      );
      const diff = pTip.clone().sub(pTop);
      const ridge = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.16, 0.16, diff.length())),
        tmRoofTileMat,
      );
      ridge.position.copy(pTop).addScaledVector(diff, 0.5);
      ridge.lookAt(pTip);
      parent.add(ridge);

      const totalBeasts = beastsPerCorner + 1;
      for (let bi = 0; bi < totalBeasts; bi++) {
        const u = 0.96 - bi * 0.068;
        const bp = pTop.clone().lerp(pTip, u);
        bp.y += (1 - u) * (1 - u) * 0.08 + 0.12;
        const isImmortal = bi === 0;
        const beast = new THREE.Mesh(isImmortal ? immortalGeo : beastGeo, tmRidgeGoldMat);
        beast.position.copy(bp);
        parent.add(beast);
      }
    }
  };

  // 4. Lower Sweeping Glazed Skirt Roof (重簷下簷黃琉璃瓦頂, yBase = 3.92 -> 5.55m above deck)
  const lowerRoofGroup = new THREE.Group();
  towerBase.add(lowerRoofGroup);
  buildSkirtRoof({
    parent: lowerRoofGroup,
    yBase: 3.92,
    innerHalfW: 10.1,
    innerHalfD: 0.96,
    overhang: 2.15,
    height: 1.62,
    cornerLift: 0.58,
    cornerFlare: 0.68,
    beastsPerCorner: 7,
  });

  // 5. Upper Clerestory Story (上層明間紅牆、金格花窗、彩畫斗拱、豎匾「南京城」)
  const upperCore = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(17.6, 1.56, 1.52)), tmVermilionColMat);
  upperCore.position.set(0, 6.24, 0);
  upperCore.castShadow = true;
  towerStaticGroup.add(upperCore);

  const upperLatGeo = trackGeo(new THREE.BoxGeometry(1.95, 0.94, 0.10));
  for (let uq = -3; uq <= 3; uq++) {
    for (const uz of [-1, 1]) {
      const uLat = new THREE.Mesh(upperLatGeo, tmLatticeGoldMat);
      uLat.position.set(uq * 2.42, 6.18, uz * 0.78);
      towerStaticGroup.add(uLat);
    }
  }
  const upperCaihuaBeam = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(18.1, 0.40, 1.66)),
    [tmCaihuaMat, tmCaihuaMat, njTimberMat, njTimberMat, tmCaihuaMat, tmCaihuaMat],
  );
  upperCaihuaBeam.position.set(0, 7.12, 0);
  towerStaticGroup.add(upperCaihuaBeam);
  buildDougongRing(towerStaticGroup, 9.0, 0.83, 7.34, 16, 3);

  // Tilted Vertical Imperial "南 京 城" Golden-Rimmed Navy Plaque at upper eave center
  const mainPlaque = new THREE.Group();
  mainPlaque.position.set(0, 6.48, 1.06);
  mainPlaque.rotation.x = 0.12;
  const mainPlaqueGold = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.16, 2.16, 0.12)), tmRidgeGoldMat);
  mainPlaque.add(mainPlaqueGold);
  const mainPlaqueFace = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.04, 2.02)), tmVertPlaqueMat);
  mainPlaqueFace.position.z = 0.07;
  mainPlaque.add(mainPlaqueFace);
  towerBase.add(mainPlaque);

  // 6. Upper Double-Eave Xieshan Roof (重簷上簷歇山黃琉璃瓦頂 + 彩畫山花 + 垂脊走獸 + 正脊螭吻)
  const upperRoofGroup = new THREE.Group();
  towerBase.add(upperRoofGroup);
  buildSkirtRoof({
    parent: upperRoofGroup,
    yBase: 7.46,
    innerHalfW: 8.15,
    innerHalfD: 0.68,
    overhang: 2.35,
    height: 1.72,
    cornerLift: 0.68,
    cornerFlare: 0.78,
    beastsPerCorner: 9,
  });

  const UPPER_SLOPE_Y = 9.16;
  const mainSlopeGeo = trackGeo(
    createCurvedRoofSlope({
      topHalfWidth: 8.2,
      bottomHalfWidth: 8.2,
      depth: 1.68,
      height: 2.25,
      cornerLift: 0.08,
      cornerFlare: 0,
      sag: 0.18,
      thickness: 0.16,
      segU: 20,
      segV: 10,
    }),
  );
  const mainFrontSlope = new THREE.Mesh(mainSlopeGeo, tmRoofTileMat);
  mainFrontSlope.position.set(0, UPPER_SLOPE_Y, 0);
  mainFrontSlope.castShadow = true;
  upperRoofGroup.add(mainFrontSlope);

  const mainBackSlope = new THREE.Mesh(mainSlopeGeo, tmRoofTileMat);
  mainBackSlope.rotation.y = Math.PI;
  mainBackSlope.position.set(0, UPPER_SLOPE_Y, 0);
  mainBackSlope.castShadow = true;
  upperRoofGroup.add(mainBackSlope);

  // Xieshan Gable Pediments (歇山山花彩畫), Verge Tiles & Golden Gable Pendants
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-1.62, 0);
  gableShape.lineTo(1.62, 0);
  gableShape.lineTo(0, 2.22);
  gableShape.closePath();
  const gableGeo = trackGeo(
    new THREE.ExtrudeGeometry(gableShape, {
      depth: 0.24,
      bevelEnabled: true,
      bevelSize: 0.04,
      bevelThickness: 0.04,
      bevelSegments: 2,
    }),
  );
  gableGeo.rotateY(Math.PI / 2);

  const vergeGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.20, 2.75));
  const pendantGeo = trackGeo(new THREE.ConeGeometry(0.18, 0.62, 6));
  for (const gxSign of [-1, 1]) {
    const gable = new THREE.Mesh(gableGeo, tmCaihuaMat);
    gable.position.set(gxSign * 8.05 - 0.12, UPPER_SLOPE_Y, 0);
    upperRoofGroup.add(gable);
    for (const wz of [-1, 1]) {
      const verge = new THREE.Mesh(vergeGeo, tmRoofTileMat);
      verge.position.set(gxSign * 8.22, UPPER_SLOPE_Y + 1.12, wz * 0.84);
      verge.rotation.x = wz * 0.88;
      upperRoofGroup.add(verge);
    }
    const pendant = new THREE.Mesh(pendantGeo, tmRidgeGoldMat);
    pendant.rotation.z = Math.PI;
    pendant.position.set(gxSign * 8.28, UPPER_SLOPE_Y + 1.75, 0);
    upperRoofGroup.add(pendant);
  }

  // 7. Glazed Main Ridge, Central Finial & Chiwen Dragon Finials (正脊與兩端螭吻)
  const ridgeGroup = new THREE.Group();
  towerBase.add(ridgeGroup);
  const ridgeTileBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(16.6, 0.42, 0.34)), tmRoofTileMat);
  ridgeTileBar.position.set(0, 11.46, 0);
  ridgeGroup.add(ridgeTileBar);

  const ridgeBeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(16.75, 0.14, 0.38)), tmRidgeGoldMat);
  ridgeBeam.position.set(0, 11.72, 0);
  ridgeGroup.add(ridgeBeam);

  const ridgeCentralFinial = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.20, 0.30, 0.60, 8)),
    tmRidgeGoldMat,
  );
  ridgeCentralFinial.position.set(0, 12.02, 0);
  ridgeGroup.add(ridgeCentralFinial);

  const cwBaseGeo = trackGeo(new THREE.BoxGeometry(0.54, 0.48, 0.40));
  const cwNeckGeo = trackGeo(new THREE.BoxGeometry(0.40, 0.76, 0.34));
  const cwTailGeo = trackGeo(new THREE.ConeGeometry(0.22, 0.66, 6));
  for (const cSide of [-1, 1]) {
    const cw = new THREE.Group();
    cw.position.set(cSide * 8.25, 11.54, 0);
    const cwBase = new THREE.Mesh(cwBaseGeo, tmRidgeGoldMat);
    cwBase.position.y = 0.24;
    const cwNeck = new THREE.Mesh(cwNeckGeo, tmRoofTileMat);
    cwNeck.position.set(cSide * -0.05, 0.74, 0);
    cwNeck.rotation.z = cSide * -0.22;
    const cwTail = new THREE.Mesh(cwTailGeo, tmRidgeGoldMat);
    cwTail.position.set(cSide * -0.18, 1.18, 0);
    cwTail.rotation.z = cSide * 0.45;
    cw.add(cwBase, cwNeck, cwTail);
    ridgeGroup.add(cw);
  }

  // Jagged Roof Shell-Breach Holes on Tiananmen Gatehouse Double Eaves (城樓屋瓦炸洞)
  const roofBreachGeo = trackGeo(new THREE.DodecahedronGeometry(0.75, 0));
  const towerRoofBreaches: Array<{ mesh: THREE.Mesh; threshold: number }> = [];
  for (const [bx, by, bz, rx, rz, sx, sz, threshold] of [
    [-4.8, 4.75, 1.85, 0.42, 0.14, 1.55, 1.15, 0.24],
    [4.6, 4.72, 1.78, 0.42, -0.16, 1.62, 1.18, 0.44],
    [-3.2, 9.85, 1.32, 0.52, 0.14, 1.48, 1.05, 0.62],
    [3.4, 9.75, -1.18, -0.52, -0.16, 1.52, 1.08, 0.78],
  ] as const) {
    const hole = new THREE.Mesh(roofBreachGeo, roofHoleMat);
    hole.position.set(bx, by, bz);
    hole.rotation.set(rx, 0.35, rz);
    hole.scale.set(sx, 0.30, sz);
    hole.visible = false;
    towerBase.add(hole);
    towerRoofBreaches.push({ mesh: hole, threshold });
  }

  // Flanking Kuomintang Blue Sky White Sun Emblem Shields on the Gatehouse Terrace Ends
  const towerEmblemGeo = trackGeo(new THREE.CircleGeometry(0.46, 20));
  for (const side of [-1, 1]) {
    const emb = new THREE.Mesh(towerEmblemGeo, mats.kmtEmblem);
    emb.position.set(side * 12.15, 5.95, 1.48);
    njStage3TowerAndCity.add(emb);
  }

  // Tall Regimental Flagpole atop Tiananmen Gatehouse Ridge flying the KMT Flag
  const njFlagpolePivot = new THREE.Group();
  njFlagpolePivot.position.set(0, 11.6, 0);
  towerBase.add(njFlagpolePivot);

  const njPole = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.045, 0.055, 4.2, 8)),
    njTimberMat,
  );
  njPole.position.set(0, 2.1, 0);
  njFlagpolePivot.add(njPole);
  const njFinial = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.12, 8, 6)), tmRidgeGoldMat);
  njFinial.position.set(0, 4.25, 0);
  njFlagpolePivot.add(njFinial);
  const njFlagDmg = createDestructibleFlag({
    width: 256,
    height: 164,
    seed: 91.4,
    sourceTexture: mats.kmtFlag.map,
    baseMaterial: njFlagMat,
    scrapColors: [0xc8232c, 0x1c4598, 0xf2f0eb, 0x1e1a18],
  });
  njFlagTargets.push({ dmg: njFlagDmg, lx: 0, ly: 15.0, lz: 0 });
  const njFlagCloth = createHoistedFlagGeometry(2.2, 1.4, 16, 9);
  trackGeo(njFlagCloth.geometry);
  const njFlagMesh = new THREE.Mesh(njFlagCloth.geometry, njFlagDmg.material);
  njFlagMesh.position.set(0.03, 3.4, 0);
  njFlagMesh.castShadow = true;
  njFlagpolePivot.add(njFlagMesh);

  mergeStaticMeshesByMaterial(towerStaticGroup, { trackGeo });

  mergeStaticMeshesByMaterial(njStage3TowerAndCity, {
    skip: new Set<THREE.Object3D>([towerBase, njFlagMesh]),
    freezeMatrices: true,
    trackGeo,
  });

  // =========================================================================
  // PART B2: NORTHERN SOLDIER LIVING QUARTERS / BARRACKS COMPOUND (北城士兵營房住宅區)
  // Four full architectural soldier dormitory halls with bunk beds, olive quilts,
  // pillows, open-air porches, rifle racks, benches & warm glowing dormitory windows
  // lining the wide Northern Boulevard inside expanded Nanjing City (Z = -18.5 .. -32.2)
  // =========================================================================
  const barracksQuarter = new THREE.Group();
  njStage3TowerAndCity.add(barracksQuarter);

  const barracksPlasterMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xded9cb, roughness: 0.85, metalness: 0.03 }),
  );
  const barracksQuiltMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x526243, roughness: 0.92, metalness: 0.02 }),
  );
  const barracksPillowMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf0ece0, roughness: 0.88, metalness: 0.01 }),
  );
  const barracksBedWoodMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x7a5634, roughness: 0.84, metalness: 0.03 }),
  );
  const barracksWinGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffdea0,
      emissive: new THREE.Color(0xffad42),
      emissiveIntensity: 0.9,
      roughness: 0.3,
    }),
  );

  // North Central Avenue flagstone boulevard & street lanterns leading to North Airfield Gate
  const northBoulevard = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(6.8, 0.09, 17.6)),
    njPlazaMat,
  );
  northBoulevard.position.set(0, 0.055, -25.8);
  northBoulevard.receiveShadow = true;
  barracksQuarter.add(northBoulevard);

  const streetPostGeo = trackGeo(new THREE.CylinderGeometry(0.05, 0.065, 2.75, 6));
  const streetLampGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 0.24, 7));
  for (const lz of [-19.4, -25.4, -31.4]) {
    for (const side of [-1, 1]) {
      const lp = new THREE.Mesh(streetPostGeo, njTimberMat);
      lp.position.set(side * 4.5, 1.42, lz);
      barracksQuarter.add(lp);
      const lHead = new THREE.Mesh(streetLampGeo, barracksWinGlowMat);
      lHead.position.set(side * 4.5, 2.86, lz);
      barracksQuarter.add(lHead);
    }
  }

  // Shared Barracks component geometries
  const barPlinthGeo = trackGeo(new THREE.BoxGeometry(6.1, 0.32, 5.8));
  const barBackWallGeo = trackGeo(new THREE.BoxGeometry(5.6, 2.75, 0.28));
  const barSideWallGeo = trackGeo(new THREE.BoxGeometry(0.28, 2.75, 4.3));
  const barPillarGeo = trackGeo(new THREE.CylinderGeometry(0.09, 0.105, 2.65, 8));
  const barRoofGeo = trackGeo(new THREE.ConeGeometry(4.55, 1.42, 4));
  barRoofGeo.rotateY(Math.PI / 4);
  const barRidgeGeo = trackGeo(new THREE.BoxGeometry(5.2, 0.16, 0.18));
  const barBedFrameGeo = trackGeo(new THREE.BoxGeometry(1.75, 0.08, 0.84));
  const barBedPostGeo = trackGeo(new THREE.BoxGeometry(0.075, 1.52, 0.075));
  const barQuiltGeo = trackGeo(new THREE.BoxGeometry(1.38, 0.14, 0.72));
  const barPillowGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.11, 0.56));
  const barBenchGeo = trackGeo(new THREE.BoxGeometry(1.85, 0.07, 0.34));
  const barBenchLegGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.42, 0.28));
  const barBasinGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.13, 0.09, 10));
  const barRackPostGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.038, 1.15, 6));
  const barRackBarGeo = trackGeo(new THREE.BoxGeometry(0.95, 0.06, 0.07));
  const barRifleGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.024, 1.1, 6));

  interface BarracksHouseMeta {
    group: THREE.Group;
    roof: THREE.Mesh;
    ridge: THREE.Mesh;
    baseX: number;
    baseZ: number;
    side: number;
  }
  const soldierBarracksHouses: BarracksHouseMeta[] = [];
  const barracksStaticParts: THREE.Group[] = [];

  const barracksSpecs: Array<{
    title: string;
    x: number;
    z: number;
    side: -1 | 1; // -1 = West side facing East, +1 = East side facing West
  }> = [
    { title: '第一連士兵營房', x: -10.6, z: -21.6, side: -1 },
    { title: '第二連士兵宿舍', x: 10.6, z: -21.6, side: 1 },
    { title: '忠 勇 營 舍', x: -10.6, z: -29.2, side: -1 },
    { title: '戍 衛 營 房', x: 10.6, z: -29.2, side: 1 },
  ];

  for (const spec of barracksSpecs) {
    const house = new THREE.Group();
    house.position.set(spec.x, 0.08, spec.z);
    // Rotate so local +Z front porch & dormitory bays face toward the central North Boulevard (X = 0)
    house.rotation.y = spec.side < 0 ? Math.PI / 2 : -Math.PI / 2;
    barracksQuarter.add(house);

    const staticParts = new THREE.Group();
    house.add(staticParts);

    // Granite plinth foundation + front stone steps facing avenue
    const plinth = new THREE.Mesh(barPlinthGeo, darkCityStoneMat);
    plinth.position.set(0, 0.16, 0.12);
    plinth.receiveShadow = true;
    staticParts.add(plinth);

    const stepMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.1, 0.16, 0.42)), njPlazaMat);
    stepMesh.position.set(0, 0.08, 3.16);
    staticParts.add(stepMesh);

    // Warm glowing dormitory floor interior + Rear & Side Masonry/Plaster Walls
    const floorBoard = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(5.5, 0.05, 4.05)),
      barracksBedWoodMat,
    );
    floorBoard.position.set(0, 0.34, -0.58);
    staticParts.add(floorBoard);

    const backWall = new THREE.Mesh(barBackWallGeo, barracksPlasterMat);
    backWall.position.set(0, 1.7, -2.55);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    staticParts.add(backWall);

    for (const sx of [-2.72, 2.72]) {
      const sw = new THREE.Mesh(barSideWallGeo, cityBrickMat);
      sw.position.set(sx, 1.7, -0.54);
      sw.castShadow = true;
      sw.receiveShadow = true;
      staticParts.add(sw);
    }

    // Front Dormitory Low Masonry Wainscot + Upper Lintels (leaving WIDE open viewing bays for beds!)
    const frontBeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.65, 0.46, 0.24)), barracksPlasterMat);
    frontBeam.position.set(0, 2.86, 1.54);
    staticParts.add(frontBeam);

    for (const wx of [-1.72, 1.72]) {
      const wainscot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.75, 0.62, 0.24)), cityBrickMat);
      wainscot.position.set(wx, 0.63, 1.54);
      staticParts.add(wainscot);

      // Warm dormitory window mullion glow strip along side/rear upper wall
      const backWinGlow = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.35, 0.72)), barracksWinGlowMat);
      backWinGlow.position.set(wx, 1.88, -2.4);
      staticParts.add(backWinGlow);
    }

    // Front Open Veranda Vermilion Columns & Door Frame Posts
    for (const px of [-2.68, -0.92, 0.92, 2.68]) {
      const porchCol = new THREE.Mesh(barPillarGeo, njVermilionMat);
      porchCol.position.set(px, 1.65, 2.52);
      porchCol.castShadow = true;
      staticParts.add(porchCol);

      const wallCol = new THREE.Mesh(barPillarGeo, njTimberMat);
      wallCol.position.set(px, 1.65, 1.54);
      staticParts.add(wallCol);
    }

    // Warm Interior Dormitory Glow Panels inside ceiling soffit so bunks glow cozily day & night
    for (const lx of [-1.55, 1.55]) {
      const ceilingLamp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.45, 0.08, 0.28)), barracksWinGlowMat);
      ceilingLamp.position.set(lx, 2.84, 0.15);
      staticParts.add(ceilingLamp);
    }

    // 4 Double-Deck Wooden Soldier Bunk Beds (軍用木雙層大通鋪床) clearly visible inside bays!
    for (const bx of [-1.7, 1.7]) {
      for (const bz of [-0.12, -1.35]) {
        // 4 vertical corner bunk posts
        for (const px of [-0.82, 0.82]) {
          for (const pz of [-0.38, 0.38]) {
            const post = new THREE.Mesh(barBedPostGeo, barracksBedWoodMat);
            post.position.set(bx + px, 1.1, bz + pz);
            staticParts.add(post);
          }
        }
        // Lower & Upper Bunk Decks + Olive Military Quilts + White Pillows
        for (const [by, pillowSide] of [
          [0.64, -1],
          [1.46, 1],
        ] as const) {
          const deck = new THREE.Mesh(barBedFrameGeo, barracksBedWoodMat);
          deck.position.set(bx, by, bz);
          staticParts.add(deck);

          const quilt = new THREE.Mesh(barQuiltGeo, barracksQuiltMat);
          quilt.position.set(bx - pillowSide * 0.14, by + 0.1, bz);
          staticParts.add(quilt);

          const pillow = new THREE.Mesh(barPillowGeo, barracksPillowMat);
          pillow.position.set(bx + pillowSide * 0.66, by + 0.09, bz);
          staticParts.add(pillow);
        }
      }
    }

    // Exterior Covered Porch Soldier Life Props: Wooden Bench, Upright Rifle Rack, Washbasin Stand & Lanterns
    const bench = new THREE.Mesh(barBenchGeo, barracksBedWoodMat);
    bench.position.set(-1.75, 0.74, 2.08);
    staticParts.add(bench);
    for (const blx of [-2.42, -1.08]) {
      const leg = new THREE.Mesh(barBenchLegGeo, njTimberMat);
      leg.position.set(blx, 0.53, 2.08);
      staticParts.add(leg);
    }

    // Soldier Rifle Rack (軍營步槍架) on right porch
    for (const rpx of [1.22, 2.08]) {
      const rp = new THREE.Mesh(barRackPostGeo, njTimberMat);
      rp.position.set(rpx, 0.9, 2.04);
      staticParts.add(rp);
    }
    const rBar = new THREE.Mesh(barRackBarGeo, njTimberMat);
    rBar.position.set(1.65, 1.38, 2.04);
    staticParts.add(rBar);
    for (let rf = 0; rf < 3; rf++) {
      const gun = new THREE.Mesh(barRifleGeo, mats.darkTimber);
      gun.position.set(1.4 + rf * 0.25, 0.88, 2.1);
      gun.rotation.x = -0.14;
      staticParts.add(gun);
    }

    // Tin Washbasin on low stand beside doorway
    const basin = new THREE.Mesh(barBasinGeo, barracksPillowMat);
    basin.position.set(-0.75, 0.78, 2.12);
    staticParts.add(basin);

    // Front Porch Oil Lanterns
    for (const plx of [-1.8, 1.8]) {
      const plamp = new THREE.Mesh(streetLampGeo, barracksWinGlowMat);
      plamp.position.set(plx, 2.66, 2.52);
      staticParts.add(plamp);
    }

    // Calligraphy Barracks Plaque + Kuomintang Blue Sky White Sun Emblem under front eaves
    const plaqueTex = createNanjingPlaqueTexture(spec.title, '#1a3668', 68, 512, 144);
    customTextures.push(plaqueTex);
    const barPlaqueMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: plaqueTex,
        emissiveMap: plaqueTex,
        emissive: new THREE.Color(0x1e3866),
        emissiveIntensity: 0.4,
        roughness: 0.4,
      }),
    );
    const barPlaque = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.35, 0.62, 0.1)), barPlaqueMat);
    barPlaque.position.set(0, 2.98, 2.68);
    house.add(barPlaque);

    const kmtCrest = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.24, 16)), mats.kmtEmblem);
    kmtCrest.position.set(-1.55, 2.98, 2.66);
    house.add(kmtCrest);

    // Sweeping Grey-Tile Pitched Barracks Roof + Ridge Beam
    const bRoof = new THREE.Mesh(barRoofGeo, njRoofTileMat);
    bRoof.position.set(0, 3.68, 0.08);
    bRoof.scale.set(1.12, 1, 0.94);
    bRoof.castShadow = true;
    house.add(bRoof);

    const bRidge = new THREE.Mesh(barRidgeGeo, darkCityStoneMat);
    bRidge.position.set(0, 4.38, 0.08);
    house.add(bRidge);

    mergeStaticMeshesByMaterial(staticParts, { freezeMatrices: true, trackGeo });
    barracksStaticParts.push(staticParts);
    soldierBarracksHouses.push({
      group: house,
      roof: bRoof,
      ridge: bRidge,
      baseX: spec.x,
      baseZ: spec.z,
      side: spec.side,
    });
  }
  mergeStaticMeshesByMaterial(barracksQuarter, {
    skip: new Set<THREE.Object3D>(soldierBarracksHouses.map((b) => b.group)),
    freezeMatrices: true,
    trackGeo,
  });

  // =========================================================================
  // PART B2: FIRST COMPANY BARRACKS REAR KITCHEN (第一連士兵房後側高細節炊事大廚房)
  // Nestled cleanly behind 第一連士兵營房 (local X = -15.25, Z = -21.6), clear of West Curtain Wall
  // =========================================================================
  const rearKitchenGroup = new THREE.Group();
  rearKitchenGroup.position.set(-15.25, 0.08, -21.6);
  njStage3TowerAndCity.add(rearKitchenGroup);

  const rearKitchenStatic = new THREE.Group();
  rearKitchenGroup.add(rearKitchenStatic);

  const rkIronMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x202226, roughness: 0.58, metalness: 0.62 }),
  );
  const rkCopperMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb96a35, roughness: 0.36, metalness: 0.72 }),
  );
  const rkCeramicMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b4d3f, roughness: 0.38, metalness: 0.14 }),
  );
  const rkWaterMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3f7c8c, roughness: 0.16, metalness: 0.25 }),
  );
  const rkBraiseMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x8b3e1b, roughness: 0.45, metalness: 0.06 }),
  );
  const rkCuredMeatMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x7b281c, roughness: 0.66, metalness: 0.04 }),
  );
  const rkDoughMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf4efe1, roughness: 0.88, metalness: 0.01 }),
  );
  const rkVegGreenMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4b7f36, roughness: 0.82, metalness: 0.02 }),
  );
  const rkCarrotMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd96b27, roughness: 0.8, metalness: 0.02 }),
  );
  const rkEmberMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0xff6b1c,
      emissive: 0xe64500,
      emissiveIntensity: 1.45,
    }),
  );
  rkEmberMat.userData.dynamicMaterial = true;
  const rkSteamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf3f5f7,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
  );

  // 1. Flagstone Kitchen Hearth Floor + Timber Lean-to Eaves Shelter + Plaque
  const rkPlinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.05, 0.14, 5.75)),
    darkCityStoneMat,
  );
  rkPlinth.position.set(0, 0.07, 0);
  rkPlinth.receiveShadow = true;
  rearKitchenStatic.add(rkPlinth);

  const rkPostGeo = trackGeo(new THREE.CylinderGeometry(0.052, 0.064, 2.75, 7));
  for (const [px, pz, hScale] of [
    [1.36, -2.65, 1.04],
    [1.36, 0.0, 1.04],
    [1.36, 2.65, 1.04],
    [-1.36, -2.65, 0.86],
    [-1.36, 0.0, 0.86],
    [-1.36, 2.65, 0.86],
  ] as const) {
    const post = new THREE.Mesh(rkPostGeo, njVermilionMat);
    post.scale.y = hScale;
    post.position.set(px, 0.14 + 1.375 * hScale, pz);
    post.castShadow = true;
    rearKitchenStatic.add(post);
  }

  // Timber roof rafters + sloped grey-tile lean-to canopy (leaves North/South/West wide open for full view!)
  const rkRoof = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.38, 0.1, 6.18)),
    njRoofTileMat,
  );
  rkRoof.position.set(0, 2.86, 0);
  rkRoof.rotation.z = 0.18;
  rkRoof.castShadow = true;
  rkRoof.receiveShadow = true;
  rearKitchenStatic.add(rkRoof);

  const rkEaveBeamGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.13, 5.95));
  for (const [bx, by] of [
    [1.36, 3.0],
    [-1.36, 2.5],
  ] as const) {
    const beam = new THREE.Mesh(rkEaveBeamGeo, njTimberMat);
    beam.position.set(bx, by, 0);
    rearKitchenStatic.add(beam);
  }
  const rkCrossBeamGeo = trackGeo(new THREE.BoxGeometry(2.85, 0.1, 0.1));
  for (const bz of [-2.65, 0.0, 2.65]) {
    const cb = new THREE.Mesh(rkCrossBeamGeo, njTimberMat);
    cb.position.set(0, 2.68, bz);
    rearKitchenStatic.add(cb);
  }

  const rkPlaqueTex = createNanjingPlaqueTexture('第一連炊事房', '#1b3a6e', 64, 512, 144);
  customTextures.push(rkPlaqueTex);
  const rkPlaqueMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: rkPlaqueTex,
      emissiveMap: rkPlaqueTex,
      emissive: new THREE.Color(0x213b6a),
      emissiveIntensity: 0.38,
      roughness: 0.42,
    }),
  );
  for (const [pz, rotY] of [
    [2.78, 0],
    [-2.78, Math.PI],
  ] as const) {
    const rkPlaque = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.85, 0.46, 0.08)), rkPlaqueMat);
    rkPlaque.position.set(0, 2.52, pz);
    rkPlaque.rotation.y = rotY;
    rearKitchenGroup.add(rkPlaque);
  }

  // 2. Double Masonry Brick Hearth Stove (雙口青磚大灶・紅燒燉肉大鐵鍋・三層竹蒸籠・銅燒水壺・雙煙囪)
  const rkHearthX = 0.88;
  const rkHearthZ = 1.15;
  const rkStoveBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.06, 0.84, 2.38)),
    cityBrickMat,
  );
  rkStoveBase.position.set(rkHearthX, 0.56, rkHearthZ);
  rkStoveBase.castShadow = true;
  rkStoveBase.receiveShadow = true;
  rearKitchenStatic.add(rkStoveBase);

  const rkHearthSlab = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.12, 0.07, 2.44)),
    darkCityStoneMat,
  );
  rkHearthSlab.position.set(rkHearthX, 0.99, rkHearthZ);
  rearKitchenStatic.add(rkHearthSlab);

  // Twin arched firebox openings + glowing coal embers + kindling storage nook
  for (const fz of [rkHearthZ - 0.62, rkHearthZ + 0.56]) {
    const fDoor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 0.34, 0.44)), rkIronMat);
    fDoor.position.set(rkHearthX - 0.49, 0.34, fz);
    rearKitchenStatic.add(fDoor);

    const fEmber = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.2, 0.12, 0.34)), rkEmberMat);
    fEmber.position.set(rkHearthX - 0.44, 0.24, fz);
    rearKitchenGroup.add(fEmber);
  }

  // Big Wok #1 (South Pot): Braised pork, tofu & cabbage stew
  const rkWok = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.39, 0.24, 0.2, 12)),
    rkIronMat,
  );
  rkWok.position.set(rkHearthX - 0.06, 1.05, rkHearthZ + 0.58);
  rearKitchenStatic.add(rkWok);

  const rkBraiseBroth = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.34, 0.34, 0.04, 12)),
    rkBraiseMat,
  );
  rkBraiseBroth.position.set(rkHearthX - 0.06, 1.12, rkHearthZ + 0.58);
  rearKitchenStatic.add(rkBraiseBroth);

  const rkChunkGeo = trackGeo(new THREE.DodecahedronGeometry(0.065, 0));
  for (let ch = 0; ch < 6; ch++) {
    const ang = (ch / 6) * Math.PI * 2;
    const chunk = new THREE.Mesh(rkChunkGeo, ch % 2 === 0 ? rkCuredMeatMat : rkVegGreenMat);
    chunk.position.set(
      rkHearthX - 0.06 + Math.cos(ang) * 0.16,
      1.15,
      rkHearthZ + 0.58 + Math.sin(ang) * 0.16,
    );
    rearKitchenStatic.add(chunk);
  }

  // Pot #2 (North Pot): Cauldron + 3-Tier Bamboo Steamer stuffed with white mantou buns
  const rkCauldron = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.35, 0.26, 0.22, 12)),
    rkIronMat,
  );
  rkCauldron.position.set(rkHearthX - 0.06, 1.06, rkHearthZ - 0.58);
  rearKitchenStatic.add(rkCauldron);

  const rkSteamerTierGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.14, 12));
  const rkSteamerRimGeo = trackGeo(new THREE.TorusGeometry(0.32, 0.015, 6, 14));
  rkSteamerRimGeo.rotateX(Math.PI / 2);
  for (let tier = 0; tier < 3; tier++) {
    const ty = 1.2 + tier * 0.145;
    const basket = new THREE.Mesh(rkSteamerTierGeo, mats.bambooPole);
    basket.position.set(rkHearthX - 0.06, ty, rkHearthZ - 0.58);
    rearKitchenStatic.add(basket);
    const rim = new THREE.Mesh(rkSteamerRimGeo, mats.darkTimber);
    rim.position.set(rkHearthX - 0.06, ty + 0.065, rkHearthZ - 0.58);
    rearKitchenStatic.add(rim);
  }
  const rkBunGeo = trackGeo(new THREE.SphereGeometry(0.062, 7, 5));
  for (let mb = 0; mb < 5; mb++) {
    const ang = (mb / 4) * Math.PI * 2;
    const rx = mb === 4 ? 0 : Math.cos(ang) * 0.15;
    const rz = mb === 4 ? 0 : Math.sin(ang) * 0.15;
    const bun = new THREE.Mesh(rkBunGeo, rkDoughMat);
    bun.scale.set(1, 0.72, 1);
    bun.position.set(rkHearthX - 0.06 + rx, 1.58, rkHearthZ - 0.58 + rz);
    rearKitchenStatic.add(bun);
  }
  const rkSteamerLid = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(0.34, 0.11, 12)),
    mats.bambooPole,
  );
  rkSteamerLid.position.set(rkHearthX - 0.06, 1.66, rkHearthZ - 0.58);
  rkSteamerLid.rotation.z = -0.22;
  rkSteamerLid.position.x += 0.14;
  rearKitchenStatic.add(rkSteamerLid);

  // Polished Copper Kettle resting between the two burners + Twin Tall Chimneys with Rain Caps
  const rkKettleBody = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.14, 0.17, 0.22, 10)),
    rkCopperMat,
  );
  rkKettleBody.position.set(rkHearthX - 0.12, 1.12, rkHearthZ);
  rearKitchenStatic.add(rkKettleBody);
  const rkKettleSpout = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.018, 0.028, 0.16, 6)),
    rkCopperMat,
  );
  rkKettleSpout.position.set(rkHearthX - 0.26, 1.15, rkHearthZ);
  rkKettleSpout.rotation.z = 0.75;
  rearKitchenStatic.add(rkKettleSpout);

  const rkChimneyGeo = trackGeo(new THREE.CylinderGeometry(0.085, 0.105, 2.85, 8));
  const rkChimneyCapGeo = trackGeo(new THREE.ConeGeometry(0.16, 0.1, 8));
  for (const cz of [rkHearthZ - 0.78, rkHearthZ + 0.78]) {
    const chPipe = new THREE.Mesh(rkChimneyGeo, rkIronMat);
    chPipe.position.set(rkHearthX + 0.36, 2.38, cz);
    rearKitchenStatic.add(chPipe);
    const chCap = new THREE.Mesh(rkChimneyCapGeo, rkIronMat);
    chCap.position.set(rkHearthX + 0.36, 3.88, cz);
    rearKitchenStatic.add(chCap);
  }

  // 3. Overhead Hanging Provision Rack (懸掛臘肉・香腸・銅漏勺・平底鐵鍋・雙油燈)
  const rkHangRail = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.025, 0.025, 3.4, 7)),
    mats.darkTimber,
  );
  rkHangRail.rotation.x = Math.PI / 2;
  rkHangRail.position.set(-0.05, 2.32, 0.2);
  rearKitchenStatic.add(rkHangRail);

  const rkHookGeo = trackGeo(new THREE.CylinderGeometry(0.008, 0.008, 0.18, 5));
  const rkBaconGeo = trackGeo(new THREE.BoxGeometry(0.09, 0.34, 0.055));
  for (let bIdx = 0; bIdx < 4; bIdx++) {
    const hz = -0.95 + bIdx * 0.42;
    const hook = new THREE.Mesh(rkHookGeo, rkIronMat);
    hook.position.set(-0.05, 2.23, hz);
    rearKitchenStatic.add(hook);
    const bacon = new THREE.Mesh(rkBaconGeo, bIdx % 2 === 0 ? rkCuredMeatMat : mats.koiOrange);
    bacon.position.set(-0.05, 1.98, hz);
    bacon.rotation.y = bIdx * 0.25;
    rearKitchenStatic.add(bacon);
  }

  // Hanging copper colander + iron skillet
  const rkColander = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.14, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.5)),
    rkCopperMat,
  );
  rkColander.position.set(-0.05, 2.04, 0.92);
  rkColander.rotation.x = Math.PI / 2;
  rearKitchenStatic.add(rkColander);

  const rkSkillet = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.17, 0.15, 0.04, 10)),
    rkIronMat,
  );
  rkSkillet.position.set(-0.05, 2.02, 1.38);
  rkSkillet.rotation.z = Math.PI / 2;
  rearKitchenStatic.add(rkSkillet);

  // Two glowing amber kitchen lanterns suspended beneath rafters
  for (const lz of [-1.4, 1.4]) {
    const klCap = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(0.11, 0.06, 7)),
      rkIronMat,
    );
    klCap.position.set(-0.25, 2.48, lz);
    rearKitchenStatic.add(klCap);

    const klBody = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.065, 0.08, 0.16, 7)),
      rkEmberMat,
    );
    klBody.position.set(-0.25, 2.38, lz);
    rearKitchenStatic.add(klBody);
  }

  // 4. Solid-Timber Butcher & Dough Prep Counter (長條實木調理桌・圓砧板菜刀・麵案擀麵杖生包子・調料罈・青花碗疊・瀝水架)
  const rkPrepX = -0.82;
  const rkPrepZ = 0.55;
  const rkCounterTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.78, 0.075, 2.85)),
    mats.rawPineTimber,
  );
  rkCounterTop.position.set(rkPrepX, 0.92, rkPrepZ);
  rkCounterTop.castShadow = true;
  rkCounterTop.receiveShadow = true;
  rearKitchenStatic.add(rkCounterTop);

  const rkCounterShelf = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.68, 0.05, 2.65)),
    mats.darkTimber,
  );
  rkCounterShelf.position.set(rkPrepX, 0.42, rkPrepZ);
  rearKitchenStatic.add(rkCounterShelf);

  const rkLegGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.78, 0.08));
  for (const lx of [rkPrepX - 0.3, rkPrepX + 0.3]) {
    for (const lz of [rkPrepZ - 1.25, rkPrepZ, rkPrepZ + 1.25]) {
      const leg = new THREE.Mesh(rkLegGeo, mats.darkTimber);
      leg.position.set(lx, 0.53, lz);
      rearKitchenStatic.add(leg);
    }
  }

  // Heavy Round Chopping Block + Steel Cleaver + Sliced Meat/Scallions
  const rkChopBlock = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.24, 0.25, 0.1, 12)),
    mats.rawPineTimber,
  );
  rkChopBlock.position.set(rkPrepX + 0.06, 1.0, rkPrepZ + 0.85);
  rearKitchenStatic.add(rkChopBlock);

  const rkCleaverBlade = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.015, 0.1, 0.2)),
    mats.steelBlade,
  );
  rkCleaverBlade.position.set(rkPrepX + 0.08, 1.09, rkPrepZ + 0.86);
  rkCleaverBlade.rotation.set(0.32, 0.25, 0.15);
  rearKitchenStatic.add(rkCleaverBlade);
  const rkCleaverHandle = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.016, 0.018, 0.12, 6)),
    mats.darkTimber,
  );
  rkCleaverHandle.position.set(rkPrepX + 0.05, 1.14, rkPrepZ + 0.73);
  rkCleaverHandle.rotation.x = Math.PI / 2 - 0.3;
  rearKitchenStatic.add(rkCleaverHandle);

  // Scallion stalks & sliced pork bits on the chopping board
  const rkScallionGeo = trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.18, 5));
  rkScallionGeo.rotateX(Math.PI / 2);
  for (let sc = 0; sc < 3; sc++) {
    const s = new THREE.Mesh(rkScallionGeo, rkVegGreenMat);
    s.position.set(rkPrepX - 0.02 + sc * 0.03, 1.06, rkPrepZ + 0.94);
    s.rotation.y = sc * 0.2;
    rearKitchenStatic.add(s);
  }

  // Flour-dusted Pastry Board + Rolling Pin + Hand-Folded Raw Buns
  const rkPastryBoard = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.56, 0.03, 0.74)),
    mats.scrollPaper,
  );
  rkPastryBoard.position.set(rkPrepX, 0.97, rkPrepZ - 0.02);
  rearKitchenStatic.add(rkPastryBoard);

  const rkRollingPin = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.42, 8)),
    mats.rawPineTimber,
  );
  rkRollingPin.rotation.z = Math.PI / 2;
  rkRollingPin.rotation.y = 0.28;
  rkRollingPin.position.set(rkPrepX + 0.08, 1.01, rkPrepZ + 0.18);
  rearKitchenStatic.add(rkRollingPin);

  for (let d = 0; d < 6; d++) {
    const bun = new THREE.Mesh(rkBunGeo, rkDoughMat);
    bun.scale.set(0.85, 0.58, 0.85);
    bun.position.set(
      rkPrepX - 0.12 + (d % 2) * 0.16,
      1.01,
      rkPrepZ - 0.24 + Math.floor(d / 2) * 0.15,
    );
    rearKitchenStatic.add(bun);
  }

  // Soy Sauce, Vinegar & Red-Cloth-Sealed Wine Jars + Stacked Porcelain Bowls + Plate Drying Rack
  const rkJarGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.11, 0.26, 9));
  const rkJarCapGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.07, 0.05, 8));
  for (const [jx, jz, isWine] of [
    [rkPrepX - 0.16, rkPrepZ - 0.68, false],
    [rkPrepX + 0.12, rkPrepZ - 0.74, false],
    [rkPrepX - 0.02, rkPrepZ - 0.96, true],
  ] as const) {
    const jar = new THREE.Mesh(rkJarGeo, isWine ? rkBraiseMat : rkCeramicMat);
    jar.position.set(jx, 1.09, jz);
    rearKitchenStatic.add(jar);
    const cap = new THREE.Mesh(rkJarCapGeo, isWine ? mats.crimsonCloth : mats.darkTimber);
    cap.position.set(jx, 1.24, jz);
    rearKitchenStatic.add(cap);
  }

  const rkBowlGeo = trackGeo(new THREE.CylinderGeometry(0.085, 0.055, 0.055, 9));
  for (let bw = 0; bw < 5; bw++) {
    const bowl = new THREE.Mesh(rkBowlGeo, mats.porcelainWhite);
    bowl.position.set(rkPrepX + 0.16, 0.99 + bw * 0.038, rkPrepZ - 1.18);
    rearKitchenStatic.add(bowl);
  }

  // Dish drying rack holding vertical porcelain plates
  const rkRackBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.32, 0.04, 0.36)),
    mats.darkTimber,
  );
  rkRackBase.position.set(rkPrepX - 0.12, 0.98, rkPrepZ - 1.22);
  rearKitchenStatic.add(rkRackBase);
  const rkPlateGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.018, 10));
  rkPlateGeo.rotateZ(Math.PI / 2);
  for (let pl = 0; pl < 4; pl++) {
    const plate = new THREE.Mesh(rkPlateGeo, mats.porcelainWhite);
    plate.position.set(rkPrepX - 0.12, 1.09, rkPrepZ - 1.34 + pl * 0.075);
    plate.rotation.y = Math.PI / 2;
    rearKitchenStatic.add(plate);
  }

  // Iron Stockpot & Spare Brass Skillets stored on lower shelf under prep counter
  for (const sz of [rkPrepZ - 0.7, rkPrepZ + 0.25]) {
    const pot = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.2, 0.18, 0.22, 10)),
      rkIronMat,
    );
    pot.position.set(rkPrepX, 0.56, sz);
    rearKitchenStatic.add(pot);
  }

  // 5. North Scullery & Pantry Corner (雙青瓷大水缸・木水瓢・洗菜大白菜木盆・白米麻袋・煤球桶・劈柴堆)
  const rkVatBodyGeo = trackGeo(new THREE.CylinderGeometry(0.34, 0.26, 0.62, 11));
  const rkVatWaterGeo = trackGeo(new THREE.CircleGeometry(0.3, 11));
  rkVatWaterGeo.rotateX(-Math.PI / 2);
  for (const [vx, vz] of [
    [-0.92, -1.78],
    [-0.92, -2.42],
  ] as const) {
    const vat = new THREE.Mesh(rkVatBodyGeo, rkCeramicMat);
    vat.position.set(vx, 0.45, vz);
    vat.castShadow = true;
    rearKitchenStatic.add(vat);
    const water = new THREE.Mesh(rkVatWaterGeo, rkWaterMat);
    water.position.set(vx, 0.74, vz);
    rearKitchenStatic.add(water);
  }
  // Floating wooden water dipper in front vat
  const rkDipperCup = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.065, 0.05, 0.06, 8)),
    mats.rawPineTimber,
  );
  rkDipperCup.position.set(-0.9, 0.76, -1.76);
  rearKitchenStatic.add(rkDipperCup);
  const rkDipperHandle = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.012, 0.014, 0.28, 6)),
    mats.rawPineTimber,
  );
  rkDipperHandle.position.set(-0.82, 0.8, -1.72);
  rkDipperHandle.rotation.z = 1.2;
  rearKitchenStatic.add(rkDipperHandle);

  // Wooden Wash Tub overflowing with fresh cabbage, carrots & white radishes
  const rkWashTub = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.38, 0.3, 0.26, 11)),
    mats.rawPineTimber,
  );
  rkWashTub.position.set(0.08, 0.27, -2.02);
  rearKitchenStatic.add(rkWashTub);
  const rkCabbageGeo = trackGeo(new THREE.SphereGeometry(0.11, 8, 6));
  for (let cb = 0; cb < 4; cb++) {
    const cab = new THREE.Mesh(rkCabbageGeo, rkVegGreenMat);
    cab.position.set(-0.04 + (cb % 2) * 0.2, 0.41, -2.1 + Math.floor(cb / 2) * 0.18);
    rearKitchenStatic.add(cab);
  }
  const rkCarrotGeo = trackGeo(new THREE.ConeGeometry(0.032, 0.16, 6));
  for (let cr = 0; cr < 3; cr++) {
    const car = new THREE.Mesh(rkCarrotGeo, cr === 2 ? rkDoughMat : rkCarrotMat);
    car.position.set(0.18, 0.43, -2.12 + cr * 0.1);
    car.rotation.z = 1.25;
    rearKitchenStatic.add(car);
  }

  // Stacked Rice Grain Sacks + Split Firewood Pile + Cast-Iron Coal Bucket
  const rkSackGeo = trackGeo(new THREE.CapsuleGeometry(0.2, 0.36, 6, 9));
  rkSackGeo.rotateZ(Math.PI / 2);
  for (const [sx, sy, sz, rotY] of [
    [0.92, 0.34, -1.85, 0.12],
    [0.92, 0.34, -2.32, -0.08],
    [0.92, 0.66, -2.08, 0.18],
  ] as const) {
    const sack = new THREE.Mesh(rkSackGeo, mats.scrollPaper);
    sack.position.set(sx, sy, sz);
    sack.rotation.y = rotY;
    sack.castShadow = true;
    rearKitchenStatic.add(sack);
  }

  // Split firewood neatly stacked next to South stove end + iron coal bucket
  const rkLogGeo = trackGeo(new THREE.CylinderGeometry(0.042, 0.048, 0.52, 6));
  rkLogGeo.rotateZ(Math.PI / 2);
  for (let lf = 0; lf < 7; lf++) {
    const row = Math.floor(lf / 4);
    const col = lf % 4;
    const fLog = new THREE.Mesh(rkLogGeo, mats.darkTimber);
    fLog.position.set(0.86, 0.2 + row * 0.085, 2.52 + col * 0.095);
    rearKitchenStatic.add(fLog);
  }
  const rkCoalBucket = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.19, 0.15, 0.3, 9)),
    rkIronMat,
  );
  rkCoalBucket.position.set(0.18, 0.29, 2.58);
  rearKitchenStatic.add(rkCoalBucket);

  mergeStaticMeshesByMaterial(rearKitchenStatic, { freezeMatrices: true, trackGeo });

  // 6. Animated Barracks Rear Kitchen Cook (第一連炊事兵) & Rising Steam Puffs
  const rkChefRig = createCraftsman(mats, trackGeo, armyUniformMat, 'cap', true);
  const rkApron = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.34, 0.62, 0.05)),
    mats.porcelainWhite,
  );
  rkApron.position.set(0, 0.12, 0.145);
  rkChefRig.torso.add(rkApron);
  const rkSpoonShaft = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.014, 0.015, 0.54, 6)),
    mats.darkTimber,
  );
  rkSpoonShaft.position.set(0, -0.02, 0.2);
  rkSpoonShaft.rotation.x = Math.PI * 0.42;
  rkChefRig.rightForearm.add(rkSpoonShaft);
  const rkSpoonCup = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.065, 0.05, 0.04, 7)),
    mats.steelBlade,
  );
  rkSpoonCup.position.set(0, -0.04, 0.46);
  rkChefRig.rightForearm.add(rkSpoonCup);
  optimizeCraftsmanRig(rkChefRig, undefined, trackGeo);
  rkChefRig.root.position.set(0.06, 0.14, rkHearthZ + 0.28);
  rkChefRig.root.rotation.y = Math.PI / 2;
  rearKitchenGroup.add(rkChefRig.root);

  const MAX_RK_STEAM = 12;
  const rkSteamInst = new THREE.InstancedMesh(
    trackGeo(new THREE.SphereGeometry(0.2, 7, 5)),
    rkSteamMat,
    MAX_RK_STEAM,
  );
  rkSteamInst.frustumCulled = false;
  rearKitchenGroup.add(rkSteamInst);
  const _rkSteamDummy = new THREE.Object3D();

  // =========================================================================
  // PART C: SUPREME HEADQUARTERS INSIDE NANJING CITY (城內國民革命軍總司令部)
  // Centered at local (0, 0.08, -12.6) with forecourt sandtable at Z = -6.7,
  // twin ceremonial flagpoles, honor guards, staff officers & radio comms tower
  // =========================================================================
  const hqPlaqueTex = createNanjingPlaqueTexture('總 司 令 部', '#681410', 98, 512, 180);
  const hqBannerTex = createNanjingPlaqueTexture('國民革命軍總司令部', '#152e5c', 64, 768, 160);
  const warMapTex = createWarMapTexture();
  customTextures.push(hqPlaqueTex, hqBannerTex, warMapTex);

  const hqPlaqueMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: hqPlaqueTex,
      roughness: 0.36,
      metalness: 0.24,
      emissive: new THREE.Color(0x2e0f06),
      emissiveIntensity: 0.35,
    }),
  );
  const hqBannerMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: hqBannerTex,
      roughness: 0.38,
      metalness: 0.22,
      emissive: new THREE.Color(0x0b1a36),
      emissiveIntensity: 0.45,
    }),
  );
  const hqStoneWallMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0xd7d1c3,
    }),
  );
  hqStoneWallMat.userData.dynamicMaterial = true;
  const hqTrimMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0x8f241e,
    }),
  );
  hqTrimMat.userData.dynamicMaterial = true;
  const hqWindowGlowMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0xffe4a0,
      emissive: new THREE.Color(0xffb84d),
      emissiveIntensity: 1.05,
    }),
  );
  hqWindowGlowMat.userData.dynamicMaterial = true;
  const hqSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c646d,
      roughness: 0.45,
      metalness: 0.65,
    }),
  );
  const hqBeaconMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0xff3b2f,
      emissive: new THREE.Color(0xff2a1f),
      emissiveIntensity: 1.8,
    }),
  );
  hqBeaconMat.userData.dynamicMaterial = true;
  const warMapMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: warMapTex,
      roughness: 0.72,
      metalness: 0.04,
    }),
  );
  const hqRedPinMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xc92a2a, roughness: 0.4 }));
  const hqBluePinMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e56a8, roughness: 0.4 }));

  // Ceremonial Paved Forecourt Pad under the Supreme HQ (always visible inside the city)
  const hqForecourtPad = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(17.6, 0.1, 13.8)),
    njPlazaMat,
  );
  hqForecourtPad.position.set(0, 0.05, -10.2);
  hqForecourtPad.receiveShadow = true;
  njHqCompound.add(hqForecourtPad);

  // Grand Two-Story Supreme Headquarters Palace Building at local (0, 0.08, -12.6)
  const hqBuilding = new THREE.Group();
  hqBuilding.position.set(0, 0.08, -12.6);
  njHqCompound.add(hqBuilding);

  // 3-Tier Elevated Granite Terrace + Wide Front Ceremonial Steps
  const hqTerrace = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(12.2, 0.56, 5.8)),
    njPlazaMat,
  );
  hqTerrace.position.set(0, 0.28, 0);
  hqTerrace.receiveShadow = true;
  hqBuilding.add(hqTerrace);

  for (let st = 0; st < 3; st++) {
    const stepMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(4.2, 0.18, 0.42)),
      njPlazaMat,
    );
    stepMesh.position.set(0, 0.09 + st * 0.18, 3.65 - st * 0.34);
    hqBuilding.add(stepMesh);
  }

  // Main Two-Story Republic-Era Limestone/Granite Structure (11.2m W x 4.6m H x 4.4m D)
  const hqBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(11.2, 4.6, 4.4)),
    hqStoneWallMat,
  );
  hqBody.position.set(0, 0.56 + 2.3, -0.3);
  hqBody.castShadow = true;
  hqBody.receiveShadow = true;
  hqBuilding.add(hqBody);

  // Mid-story & upper vermilion cornice molding bands
  for (const cy of [2.88, 5.08]) {
    const band = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(11.55, 0.2, 4.75)),
      hqTrimMat,
    );
    band.position.set(0, cy, -0.3);
    hqBuilding.add(band);
  }

  // 6 Stately Front Colonnade Pillars + 2F Ceremonial Balcony Porch (總司令閱兵陽台)
  const hqPillars: Array<{ mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number }> = [];
  const hqColGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.18, 4.45, 10));
  const hqColBaseGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.22, 0.46));
  for (const cx of [-4.6, -2.76, -0.92, 0.92, 2.76, 4.6]) {
    const cb = new THREE.Mesh(hqColBaseGeo, darkCityStoneMat);
    cb.position.set(cx, 0.67, 2.48);
    hqBuilding.add(cb);

    const col = new THREE.Mesh(hqColGeo, njVermilionMat);
    col.position.set(cx, 0.56 + 2.24, 2.48);
    col.castShadow = true;
    hqBuilding.add(col);
    hqPillars.push({ mesh: col, baseX: cx, baseY: 0.56 + 2.24, baseZ: 2.48 });
  }

  // 2F Balcony Floor Slab & Balustrade Railings
  const balconySlab = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(11.4, 0.22, 1.35)),
    njPlazaMat,
  );
  balconySlab.position.set(0, 2.86, 2.08);
  hqBuilding.add(balconySlab);

  const balconyRail = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(10.8, 0.46, 0.14)),
    hqStoneWallMat,
  );
  balconyRail.position.set(0, 3.2, 2.68);
  hqBuilding.add(balconyRail);

  // Central Grand Entrance Double Doorway + Glowing Multi-Pane Command Windows (1F & 2F)
  const hqDoorFrame = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.1, 2.25, 0.18)),
    njTimberMat,
  );
  hqDoorFrame.position.set(0, 1.68, 1.94);
  hqBuilding.add(hqDoorFrame);

  const hqDoorGlow = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(1.75, 1.95)),
    hqWindowGlowMat,
  );
  hqDoorGlow.position.set(0, 1.66, 2.04);
  hqBuilding.add(hqDoorGlow);

  const hqWinGeo = trackGeo(new THREE.PlaneGeometry(1.02, 1.15));
  const hqWinFrameGeo = trackGeo(new THREE.BoxGeometry(1.16, 1.28, 0.1));
  for (const wx of [-3.7, -1.85, 1.85, 3.7]) {
    for (const wy of [1.72, 3.96]) {
      const wf = new THREE.Mesh(hqWinFrameGeo, njTimberMat);
      wf.position.set(wx, wy, 1.92);
      hqBuilding.add(wf);
      const wg = new THREE.Mesh(hqWinGeo, hqWindowGlowMat);
      wg.position.set(wx, wy, 1.98);
      hqBuilding.add(wg);
    }
  }
  // Center 2F grand command hall window
  const centerWf = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.5, 1.32, 0.1)), njTimberMat);
  centerWf.position.set(0, 3.96, 1.92);
  hqBuilding.add(centerWf);
  const centerWg = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.32, 1.16)), hqWindowGlowMat);
  centerWg.position.set(0, 3.96, 1.98);
  hqBuilding.add(centerWg);

  // Double-Eave Republic Palace Glazed-Tile Roof + Golden Ridge Beam
  const hqLowerRoofGeo = trackGeo(new THREE.ConeGeometry(8.5, 1.55, 4));
  hqLowerRoofGeo.rotateY(Math.PI / 4);
  const hqLowerRoof = new THREE.Mesh(hqLowerRoofGeo, njRoofTileMat);
  hqLowerRoof.position.set(0, 5.72, 0.12);
  hqLowerRoof.scale.set(1.06, 1, 0.64);
  hqLowerRoof.castShadow = true;
  hqBuilding.add(hqLowerRoof);

  const hqUpperRoofGeo = trackGeo(new THREE.ConeGeometry(6.2, 1.65, 4));
  hqUpperRoofGeo.rotateY(Math.PI / 4);
  const hqUpperRoof = new THREE.Mesh(hqUpperRoofGeo, njRoofTileMat);
  hqUpperRoof.position.set(0, 6.72, -0.15);
  hqUpperRoof.scale.set(1.04, 1, 0.56);
  hqUpperRoof.castShadow = true;
  hqBuilding.add(hqUpperRoof);

  const hqRidge = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(5.6, 0.22, 0.24)),
    njGoldMat,
  );
  hqRidge.position.set(0, 7.52, -0.15);
  hqBuilding.add(hqRidge);

  // Jagged Roof Shell-Breach Holes on Supreme HQ Double-Eave Palace Roof (總司令部屋頂炸洞)
  const hqRoofBreaches: Array<{ mesh: THREE.Mesh; threshold: number }> = [];
  for (const [bx, by, bz, rx, rz, sx, sz, threshold] of [
    [-2.8, 5.78, 1.55, 0.34, 0.16, 1.45, 1.05, 0.22],
    [2.6, 5.72, 1.35, 0.34, -0.2, 1.52, 1.08, 0.42],
    [-1.5, 6.76, 0.85, 0.42, 0.14, 1.35, 0.95, 0.6],
    [1.75, 6.72, -0.82, -0.4, -0.18, 1.42, 0.98, 0.78],
  ] as const) {
    const hole = new THREE.Mesh(roofBreachGeo, roofHoleMat);
    hole.position.set(bx, by, bz);
    hole.rotation.set(rx, -0.35, rz);
    hole.scale.set(sx, 0.3, sz);
    hole.visible = false;
    hqBuilding.add(hole);
    hqRoofBreaches.push({ mesh: hole, threshold });
  }

  // Prominent Crimson-Gold Plaque "總 司 令 部" centered cleanly on the 2F Ceremonial Balcony Parapet (strictly below lower roof eave)
  const hqMainPlaque = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.5, 0.96, 0.16)),
    hqPlaqueMat,
  );
  hqMainPlaque.position.set(0, 3.52, 2.82);
  hqBuilding.add(hqMainPlaque);

  // Navy-Gold Palace Rooftop Signboard "國民革命軍總司令部" mounted atop lower roof shelf strictly clear of both roofs
  const hqTopBanner = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(6.2, 1.04, 0.16)),
    hqBannerMat,
  );
  hqTopBanner.position.set(0, 5.86, 3.24);
  hqBuilding.add(hqTopBanner);

  const bannerPostGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.56, 0.14));
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(bannerPostGeo, njVermilionMat);
    post.position.set(side * 2.15, 5.34, 3.24);
    hqBuilding.add(post);
  }

  // Kuomintang Blue Sky White Sun Emblem Crest flanking 2F HQ entrance balcony cleanly below lower eave
  const hqEmblemGeo = trackGeo(new THREE.CircleGeometry(0.4, 20));
  for (const side of [-1, 1]) {
    const emb = new THREE.Mesh(hqEmblemGeo, mats.kmtEmblem);
    emb.position.set(side * 2.55, 3.52, 2.82);
    hqBuilding.add(emb);
  }

  // Twin Ceremonial Flagpoles flanking the HQ Grand Steps (local X = ±4.7, Z = -8.1)
  const hqFlagMeshes: THREE.Mesh[] = [];
  const hqFlagCloths: HoistedFlagCloth[] = [];
  const hqFlagDmgs: DestructibleFlagInstance[] = [];
  const hqPoleGeo = trackGeo(new THREE.CylinderGeometry(0.04, 0.052, 5.6, 8));
  const hqPolePlinthGeo = trackGeo(new THREE.BoxGeometry(0.55, 0.42, 0.55));
  const hqFinialGeo = trackGeo(new THREE.SphereGeometry(0.11, 8, 6));
  for (const side of [-1, 1]) {
    const fBase = new THREE.Mesh(hqPolePlinthGeo, njPlazaMat);
    fBase.position.set(side * 4.7, 0.21, -8.1);
    njHqCompound.add(fBase);

    const pole = new THREE.Mesh(hqPoleGeo, njTimberMat);
    pole.position.set(side * 4.7, 3.0, -8.1);
    njHqCompound.add(pole);

    const fin = new THREE.Mesh(hqFinialGeo, njGoldMat);
    fin.position.set(side * 4.7, 5.84, -8.1);
    njHqCompound.add(fin);

    const flDmg = createDestructibleFlag({
      width: 256,
      height: 164,
      seed: 121.5 + side * 9.1,
      sourceTexture: side === 1 ? mats.nraArmyFlag.map : mats.kmtFlag.map,
      baseMaterial: side === 1 ? njNraFlagMat : njFlagMat,
      scrapColors: [0xc8232c, 0x1c4598, 0xf2f0eb, 0x1e1a18],
    });
    njFlagTargets.push({
      dmg: flDmg,
      lx: side * 4.7,
      ly: 5.2,
      lz: NANJING_HQ_LOCAL_Z - 8.1,
    });
    const flCloth = createHoistedFlagGeometry(1.75, 1.12, 12, 7);
    trackGeo(flCloth.geometry);
    const fl = new THREE.Mesh(flCloth.geometry, flDmg.material);
    fl.position.set(side * 4.7 + 0.03, 5.18, -8.1);
    fl.castShadow = true;
    njHqCompound.add(fl);
    hqFlagMeshes.push(fl);
    hqFlagCloths.push(flCloth);
    hqFlagDmgs.push(flDmg);
  }

  // Outdoor Tactical War-Map Sandtable (總司令部前庭作戰沙盤指揮台) at local (0, 0.08, -6.7)
  const sandTableGroup = new THREE.Group();
  sandTableGroup.position.set(0, 0.08, -6.7);
  njHqCompound.add(sandTableGroup);

  const tableTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.55, 0.16, 1.65)),
    njTimberMat,
  );
  tableTop.position.y = 0.88;
  tableTop.castShadow = true;
  sandTableGroup.add(tableTop);

  const mapSurface = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(2.36, 1.48)),
    warMapMat,
  );
  mapSurface.rotation.x = -Math.PI / 2;
  mapSurface.position.y = 0.968;
  sandTableGroup.add(mapSurface);

  // Miniature 3D unit pins (Blue KMT army markers & Red enemy markers) atop the war sandtable
  const pinGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.08, 0.07));
  for (const [px, pz, isFriendly] of [
    [-0.45, -0.1, true],
    [0.0, -0.05, true],
    [0.45, -0.1, true],
    [-0.25, 0.12, true],
    [0.25, 0.12, true],
    [-0.55, 0.45, false],
    [0.0, 0.48, false],
    [0.55, 0.45, false],
  ] as const) {
    const pin = new THREE.Mesh(pinGeo, isFriendly ? hqBluePinMat : hqRedPinMat);
    pin.position.set(px, 1.01, pz);
    sandTableGroup.add(pin);
  }

  const tableLegGeo = trackGeo(new THREE.BoxGeometry(0.1, 0.88, 0.1));
  for (const lx of [-1.12, 1.12]) {
    for (const lz of [-0.68, 0.68]) {
      const leg = new THREE.Mesh(tableLegGeo, njTimberMat);
      leg.position.set(lx, 0.44, lz);
      sandTableGroup.add(leg);
    }
  }

  // Two Staff Officers (參謀軍官) conferring beside the tactical sandtable
  const nanjingFlashlights: THREE.Group[] = [];
  const hqStaffOfficers: Array<{ rig: CraftsmanRig; side: number }> = [];
  const staffVisorGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.03, 10, 1, false, -0.9, 1.8));
  for (const side of [-1, 1]) {
    const staff = createCraftsman(mats, trackGeo, armyUniformMat, 'cap', false);
    const sVisor = new THREE.Mesh(staffVisorGeo, njTimberMat);
    sVisor.position.set(0, 0.21, 0.04);
    staff.head.add(sVisor);
    attachKmtEmblems(staff, true);
    const flStaff = attachPatrolFlashlight(staff, 'army', 'chest');
    nanjingFlashlights.push(flStaff);
    optimizeCraftsmanRig(staff, new Set<THREE.Object3D>([flStaff]), trackGeo);
    staff.root.position.set(side * 1.58, 0.08, -6.7);
    staff.root.rotation.y = side * -Math.PI / 2;
    njHqCompound.add(staff.root);
    hqStaffOfficers.push({ rig: staff, side });
  }

  // Two Standing HQ Honor Guards (總司令部衛兵) flanking the Grand Steps at attention
  const hqHonorHelmGeo = trackGeo(new THREE.SphereGeometry(0.15, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58));
  const hqRifleShaftGeo = trackGeo(new THREE.CylinderGeometry(0.02, 0.024, 1.32, 6));
  const hqHonorGuards: CraftsmanRig[] = [];
  for (const side of [-1, 1]) {
    const guard = createCraftsman(mats, trackGeo, armyUniformMat, 'cap', false);
    const gh = new THREE.Mesh(hqHonorHelmGeo, guardHelmetMat);
    gh.position.set(0, 0.175, 0);
    guard.head.add(gh);
    attachKmtEmblems(guard, false);
    const flGuard = attachPatrolFlashlight(guard, 'army', 'leftHand');
    nanjingFlashlights.push(flGuard);
    optimizeCraftsmanRig(guard, new Set<THREE.Object3D>([flGuard]), trackGeo);
    // Upright grounded rifle beside right shoulder
    const gRifle = new THREE.Mesh(hqRifleShaftGeo, mats.darkTimber);
    gRifle.position.set(0.24, 0.68, 0.14);
    guard.root.add(gRifle);
    guard.rightArm.rotation.x = -0.25;
    guard.leftArm.rotation.x = 0;
    guard.root.position.set(side * 2.48, 0.08, -8.45);
    guard.root.rotation.y = 0;
    njHqCompound.add(guard.root);
    hqHonorGuards.push(guard);
  }

  // Military Radio Communications Mast (總司令部軍用無線電電台塔) on East Flank (local X = 7.4, Z = -12.2)
  const radioTower = new THREE.Group();
  radioTower.position.set(7.4, 0.08, -12.2);
  njHqCompound.add(radioTower);

  const radioBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.9, 0.45, 1.9)),
    darkCityStoneMat,
  );
  radioBase.position.y = 0.225;
  radioTower.add(radioBase);

  const mastLegGeo = trackGeo(new THREE.CylinderGeometry(0.04, 0.06, 8.6, 6));
  for (const [mx, mz, rx, rz] of [
    [-0.48, -0.48, 0.055, -0.055],
    [0.48, -0.48, 0.055, 0.055],
    [-0.48, 0.48, -0.055, -0.055],
    [0.48, 0.48, -0.055, 0.055],
  ]) {
    const mLeg = new THREE.Mesh(mastLegGeo, hqSteelMat);
    mLeg.position.set(mx, 4.5, mz);
    mLeg.rotation.set(rx, 0, rz);
    radioTower.add(mLeg);
  }
  for (const cy of [2.2, 4.2, 6.2, 7.8]) {
    const w = 1.45 - cy * 0.11;
    const cross = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 0.07, w)), hqSteelMat);
    cross.position.y = cy;
    radioTower.add(cross);
  }
  // Twin radio dipole cross-arms at top
  const dipoleGeo = trackGeo(new THREE.CylinderGeometry(0.025, 0.025, 2.8, 6));
  dipoleGeo.rotateZ(Math.PI / 2);
  const dipole1 = new THREE.Mesh(dipoleGeo, hqSteelMat);
  dipole1.position.y = 8.45;
  radioTower.add(dipole1);
  const dipole2 = new THREE.Mesh(dipoleGeo, hqSteelMat);
  dipole2.position.y = 7.9;
  dipole2.rotation.y = Math.PI / 2;
  radioTower.add(dipole2);

  const hqRadioBeacon = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.16, 10, 8)),
    hqBeaconMat,
  );
  hqRadioBeacon.position.y = 8.92;
  radioTower.add(hqRadioBeacon);
  mergeStaticMeshesByMaterial(radioTower, {
    skip: new Set<THREE.Object3D>([hqRadioBeacon]),
    freezeMatrices: true,
    trackGeo,
  });

  // Twin Protective Sentry Checkpoints flanking Outer Gatehouse Curtain Wall (local X = ±10.75, Z = -2.18, clear of all ranks & staircases)
  const sentryBoxGeo = trackGeo(new THREE.BoxGeometry(1.0, 2.02, 1.0));
  const sentryRoofGeo = trackGeo(new THREE.ConeGeometry(0.86, 0.5, 4));
  sentryRoofGeo.rotateY(Math.PI / 4);
  for (const side of [-1, 1]) {
    const sBox = new THREE.Mesh(sentryBoxGeo, cityBrickMat);
    sBox.position.set(side * 10.75, 1.09, -2.18);
    njHqCompound.add(sBox);
    const sRoof = new THREE.Mesh(sentryRoofGeo, njRoofTileMat);
    sRoof.position.set(side * 10.75, 2.35, -2.18);
    njHqCompound.add(sRoof);
    for (let sb = 0; sb < 3; sb++) {
      const sBag = new THREE.Mesh(bagGeo, mats.scrollPaper);
      sBag.position.set(side * (10.3 + sb * 0.45), 0.22, -2.88);
      njHqCompound.add(sBag);
    }
  }
  // =========================================================================
  // REPUBLIC-ERA SHOE & TALL BOOT SHOP: 中正皮靴莊 (local X = 23.6, Z = -13.6)
  // Positioned in the wide open avenue just outside Nanjing City's East Wall
  // (between the East Curtain Wall lamps/flags and the two grey-roofed hutong
  // neighbor blocks), facing East toward the open street — clear of Hospital & HQ.
  // =========================================================================
  const SHOE_SHOP_LOCAL_X = 23.6;
  const SHOE_SHOP_LOCAL_Z = -13.6;
  const SHOE_SHOP_MAT_LOCAL_X = SHOE_SHOP_LOCAL_X + 2.6;
  const SHOE_SHOP_MAT_LOCAL_Z = SHOE_SHOP_LOCAL_Z;

  const shoeShopGroup = new THREE.Group();
  shoeShopGroup.position.set(SHOE_SHOP_LOCAL_X, 0.08, SHOE_SHOP_LOCAL_Z);
  shoeShopGroup.rotation.y = Math.PI / 2;
  njHqCompound.add(shoeShopGroup);

  const shopPlaqueTex = createNanjingPlaqueTexture('中 正 皮 靴 莊', '#6a1510', 84, 512, 168);
  const shopSideLeftTex = createNanjingPlaqueTexture('專營長靴', '#18345e', 56, 160, 420);
  const shopSideRightTex = createNanjingPlaqueTexture('軍官皮鞋', '#18345e', 56, 160, 420);
  customTextures.push(shopPlaqueTex, shopSideLeftTex, shopSideRightTex);

  const shopPlaqueMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: shopPlaqueTex,
      roughness: 0.34,
      metalness: 0.25,
      emissive: new THREE.Color(0x3a1406),
      emissiveIntensity: 0.42,
    }),
  );
  const shopSideLeftMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: shopSideLeftTex,
      roughness: 0.38,
      metalness: 0.2,
      emissive: new THREE.Color(0x0c1e3c),
      emissiveIntensity: 0.35,
    }),
  );
  const shopSideRightMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: shopSideRightTex,
      roughness: 0.38,
      metalness: 0.2,
      emissive: new THREE.Color(0x0c1e3c),
      emissiveIntensity: 0.35,
    }),
  );
  const shopPillarMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8f2419,
      roughness: 0.56,
      metalness: 0.08,
    }),
  );
  const shopWoodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x613a1f,
      roughness: 0.78,
      metalness: 0.05,
    }),
  );
  const shopCounterTopMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8a562d,
      roughness: 0.42,
      metalness: 0.08,
    }),
  );
  const shopGoldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe6be4c,
      roughness: 0.28,
      metalness: 0.8,
      emissive: new THREE.Color(0x4f3506),
      emissiveIntensity: 0.22,
    }),
  );
  const shopLanternMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffc66e,
      emissive: new THREE.Color(0xff9a2e),
      emissiveIntensity: 1.45,
      roughness: 0.4,
      metalness: 0.04,
    }),
  );
  const shopMatRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf4c553,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );

  // Raised stone plinth & front entry step
  const shopPlinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(5.6, 0.24, 3.6)),
    darkCityStoneMat,
  );
  shopPlinth.position.set(0, 0.12, 0);
  shoeShopGroup.add(shopPlinth);

  const shopStep = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.2, 0.12, 0.75)),
    darkCityStoneMat,
  );
  shopStep.position.set(0, 0.06, 2.02);
  shoeShopGroup.add(shopStep);

  // Back wall, side walls, and warm timber floor trim
  const shopBackWall = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(5.2, 2.95, 0.24)),
    cityBrickMat,
  );
  shopBackWall.position.set(0, 1.71, -1.48);
  shoeShopGroup.add(shopBackWall);

  const shopSideWallGeo = trackGeo(new THREE.BoxGeometry(0.24, 2.95, 3.0));
  for (const sx of [-2.48, 2.48]) {
    const sw = new THREE.Mesh(shopSideWallGeo, cityBrickMat);
    sw.position.set(sx, 1.71, -0.1);
    shoeShopGroup.add(sw);
  }

  // Vermilion front columns & upper beam
  const shopColGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.125, 2.98, 10));
  for (const cx of [-2.36, -1.15, 1.15, 2.36]) {
    const col = new THREE.Mesh(shopColGeo, shopPillarMat);
    col.position.set(cx, 1.73, 1.48);
    shoeShopGroup.add(col);
  }
  const shopBeam = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(5.6, 0.34, 0.38)),
    shopPillarMat,
  );
  shopBeam.position.set(0, 3.12, 1.48);
  shoeShopGroup.add(shopBeam);

  // Traditional curved dark-tile gable roof & golden ridge bar
  const shopRoof = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(6.35, 0.24, 4.35)),
    njRoofTileMat,
  );
  shopRoof.position.set(0, 3.68, 0.08);
  shopRoof.rotation.x = 0.06;
  shoeShopGroup.add(shopRoof);

  const shopUpperRoofGeo = trackGeo(new THREE.CylinderGeometry(0.05, 3.8, 1.25, 4));
  shopUpperRoofGeo.rotateY(Math.PI / 4);
  const shopUpperRoof = new THREE.Mesh(shopUpperRoofGeo, njRoofTileMat);
  shopUpperRoof.scale.set(1.22, 0.88, 0.85);
  shopUpperRoof.position.set(0, 4.22, 0.02);
  shoeShopGroup.add(shopUpperRoof);

  const shopRidge = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(4.4, 0.14, 0.18)),
    shopGoldMat,
  );
  shopRidge.position.set(0, 4.74, 0.02);
  shoeShopGroup.add(shopRidge);

  // Grand golden plaque & vertical side shop signs
  const shopPlaque = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.85, 0.82, 0.12)),
    shopPlaqueMat,
  );
  shopPlaque.position.set(0, 3.24, 1.72);
  shoeShopGroup.add(shopPlaque);

  const sideSignGeo = trackGeo(new THREE.BoxGeometry(0.42, 1.18, 0.08));
  const leftSign = new THREE.Mesh(sideSignGeo, shopSideLeftMat);
  leftSign.position.set(-2.36, 2.08, 1.66);
  shoeShopGroup.add(leftSign);

  const rightSign = new THREE.Mesh(sideSignGeo, shopSideRightMat);
  rightSign.position.set(2.36, 2.08, 1.66);
  shoeShopGroup.add(rightSign);

  // Warm hanging lanterns flanking the open front
  const shopLanternGeo = trackGeo(new THREE.SphereGeometry(0.21, 10, 8));
  const shopLanternCapGeo = trackGeo(new THREE.CylinderGeometry(0.09, 0.11, 0.08, 8));
  const shopLanternMeshes: THREE.Mesh[] = [];
  for (const lx of [-1.72, 1.72]) {
    const lantern = new THREE.Mesh(shopLanternGeo, shopLanternMat);
    lantern.scale.set(0.92, 1.18, 0.92);
    lantern.position.set(lx, 2.66, 1.82);
    shoeShopGroup.add(lantern);
    shopLanternMeshes.push(lantern);

    const cap = new THREE.Mesh(shopLanternCapGeo, shopGoldMat);
    cap.position.set(lx, 2.91, 1.82);
    shoeShopGroup.add(cap);
  }

  // Timber open-front service counter & interior wooden shelves
  const shopCounterBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.8, 0.88, 0.72)),
    shopWoodMat,
  );
  shopCounterBase.position.set(0, 0.68, 0.68);
  shoeShopGroup.add(shopCounterBase);

  const shopCounterTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(4.02, 0.08, 0.86)),
    shopCounterTopMat,
  );
  shopCounterTop.position.set(0, 1.15, 0.68);
  shoeShopGroup.add(shopCounterTop);

  // Rear display rack shelving holding 3D miniature tall boots & dress shoes
  for (const sy of [1.22, 1.92, 2.52]) {
    const shelf = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(4.4, 0.07, 0.42)),
      shopCounterTopMat,
    );
    shelf.position.set(0, sy, -1.16);
    shoeShopGroup.add(shelf);
  }

  // Decorative 3D miniature footwear samples matching the catalog
  const miniBootSpecs: Array<{
    x: number;
    y: number;
    z: number;
    h: number;
    color: number;
    trim?: number;
  }> = [
    // Counter showcase: 3 hero tall boots right in front
    { x: -1.15, y: 1.2, z: 0.7, h: 0.42, color: 0x1a1918 }, // 德式黑亮高筒馬靴
    { x: -0.68, y: 1.2, z: 0.7, h: 0.46, color: 0x6b3e1f, trim: 0xd9b14e }, // 棕革騎士長靴
    { x: 0.72, y: 1.2, z: 0.7, h: 0.5, color: 0x151216, trim: 0xe6be4c }, // 委員長儀仗長靴
    { x: 1.22, y: 1.2, z: 0.7, h: 0.45, color: 0x4b2e1b, trim: 0xf4f0e8 }, // 白領雪地保暖長靴
    // Shelf 1 (low dress shoes & straw sandals)
    { x: -1.5, y: 1.26, z: -1.14, h: 0.14, color: 0x8b4c24 },
    { x: -0.75, y: 1.26, z: -1.14, h: 0.13, color: 0x101013 },
    { x: 0.75, y: 1.26, z: -1.14, h: 0.12, color: 0xc8a962 },
    { x: 1.5, y: 1.26, z: -1.14, h: 0.34, color: 0x7c3b20, trim: 0xe3d2b0 },
    // Shelf 2 (signature tall boot lineup)
    { x: -1.6, y: 1.96, z: -1.14, h: 0.44, color: 0x3b4d38 }, // 軍綠防雨膠靴
    { x: -0.82, y: 1.96, z: -1.14, h: 0.46, color: 0x6b3e1f, trim: 0xd9b14e },
    { x: 0.0, y: 1.96, z: -1.14, h: 0.52, color: 0x151216, trim: 0xe6be4c },
    { x: 0.82, y: 1.96, z: -1.14, h: 0.46, color: 0x4b2e1b, trim: 0xf4f0e8 },
    { x: 1.6, y: 1.96, z: -1.14, h: 0.42, color: 0x1a1918 },
  ];
  const miniShaftGeo = trackGeo(new THREE.CylinderGeometry(0.056, 0.048, 1, 8));
  const miniFootGeo = trackGeo(new THREE.BoxGeometry(0.095, 0.068, 0.165));
  const miniTrimGeo = trackGeo(new THREE.CylinderGeometry(0.064, 0.058, 0.055, 8));
  const miniBootMatCache = new Map<number, THREE.MeshStandardMaterial>();
  const miniTrimMatCache = new Map<number, THREE.MeshStandardMaterial>();
  for (let ms = 0; ms < miniBootSpecs.length; ms++) {
    const spec = miniBootSpecs[ms];
    let bMat = miniBootMatCache.get(spec.color);
    if (!bMat) {
      bMat = trackMat(
        new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.3, metalness: 0.2 }),
      );
      miniBootMatCache.set(spec.color, bMat);
    }
    const pairOffset = 0.12;
    for (const side of [-1, 1]) {
      const bx = spec.x + side * pairOffset;
      const foot = new THREE.Mesh(miniFootGeo, bMat);
      foot.position.set(bx, spec.y + 0.034, spec.z + 0.038);
      shoeShopGroup.add(foot);
      const shaft = new THREE.Mesh(miniShaftGeo, bMat);
      shaft.scale.set(1, spec.h, 1);
      shaft.position.set(bx, spec.y + spec.h * 0.5, spec.z);
      shoeShopGroup.add(shaft);
      if (spec.trim !== undefined) {
        let tMat = miniTrimMatCache.get(spec.trim);
        if (!tMat) {
          tMat = trackMat(
            new THREE.MeshStandardMaterial({ color: spec.trim, roughness: 0.45, metalness: 0.35 }),
          );
          miniTrimMatCache.set(spec.trim, tMat);
        }
        const trim = new THREE.Mesh(miniTrimGeo, tMat);
        trim.position.set(bx, spec.y + spec.h - 0.02, spec.z);
        shoeShopGroup.add(trim);
      }
    }
  }

  // Animated Republic-era Master Cobbler / Shopkeeper standing behind the counter
  const shopkeeperCoatMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b4958, roughness: 0.84, metalness: 0.04 }),
  );
  const shoeShopkeeper = createCraftsman(mats, trackGeo, shopkeeperCoatMat, 'cap', false);
  optimizeCraftsmanRig(shoeShopkeeper, undefined, trackGeo);
  shoeShopkeeper.root.position.set(0, 0.24, -0.22);
  shoeShopkeeper.root.rotation.y = 0;
  shoeShopGroup.add(shoeShopkeeper.root);

  // Subtle glowing golden welcome mat ring in front of the counter (local Z = +2.6 -> compound X = 9.0, Z = -5.4)
  const shopWelcomeMat = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(0.95, 1.28, 28)),
    shopMatRingMat,
  );
  shopWelcomeMat.rotation.x = -Math.PI / 2;
  shopWelcomeMat.position.set(0, 0.03, 2.6);
  shoeShopGroup.add(shopWelcomeMat);

  // =========================================================================
  // 中正軍械莊 (Weapon Shop selling 大明青銅火銃 & Soviet AK-47) on East Wall avenue
  // Placed cleanly south of 中正皮靴莊 facing East (+X) along the same avenue!
  // =========================================================================
  const WEAPON_SHOP_LOCAL_X = 23.6;
  const WEAPON_SHOP_LOCAL_Z = -6.0;
  const WEAPON_SHOP_MAT_LOCAL_X = WEAPON_SHOP_LOCAL_X + 2.6;
  const WEAPON_SHOP_MAT_LOCAL_Z = WEAPON_SHOP_LOCAL_Z;

  const weaponShopGroup = new THREE.Group();
  weaponShopGroup.position.set(WEAPON_SHOP_LOCAL_X, 0.08, WEAPON_SHOP_LOCAL_Z);
  weaponShopGroup.rotation.y = Math.PI / 2;
  njHqCompound.add(weaponShopGroup);

  const wpPlaqueTex = createNanjingPlaqueTexture('中 正 軍 械 莊', '#3c140e', 84, 512, 168);
  const wpSideLeftTex = createNanjingPlaqueTexture('專售火銃', '#4a1d0b', 56, 160, 420);
  const wpSideRightTex = createNanjingPlaqueTexture('蘇聯步槍', '#4a1d0b', 56, 160, 420);
  customTextures.push(wpPlaqueTex, wpSideLeftTex, wpSideRightTex);

  const wpPlaqueMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: wpPlaqueTex,
      roughness: 0.34,
      metalness: 0.25,
      emissive: new THREE.Color(0x4a1606),
      emissiveIntensity: 0.45,
    }),
  );
  const wpSideLeftMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: wpSideLeftTex,
      roughness: 0.38,
      metalness: 0.2,
      emissive: new THREE.Color(0x3a1406),
      emissiveIntensity: 0.35,
    }),
  );
  const wpSideRightMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: wpSideRightTex,
      roughness: 0.38,
      metalness: 0.2,
      emissive: new THREE.Color(0x3a1406),
      emissiveIntensity: 0.35,
    }),
  );
  const wpBronzeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8b6c39,
      roughness: 0.34,
      metalness: 0.78,
    }),
  );
  const wpIronMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x262a2f,
      roughness: 0.36,
      metalness: 0.84,
    }),
  );

  // Raised stone plinth & entry step
  const wpPlinth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.8, 0.24, 3.6)), darkCityStoneMat);
  wpPlinth.position.set(0, 0.12, 0);
  weaponShopGroup.add(wpPlinth);
  const wpStep = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.2, 0.12, 0.72)), darkCityStoneMat);
  wpStep.position.set(0, 0.06, 2.04);
  weaponShopGroup.add(wpStep);

  // Back & side walls
  const wpBackWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.4, 2.95, 0.28)), shopWoodMat);
  wpBackWall.position.set(0, 1.72, -1.55);
  weaponShopGroup.add(wpBackWall);
  for (const side of [-1, 1]) {
    const sw = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 2.95, 3.2)), shopWoodMat);
    sw.position.set(side * 2.58, 1.72, -0.05);
    weaponShopGroup.add(sw);
    const col = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.16, 2.95, 10)), shopPillarMat);
    col.position.set(side * 2.48, 1.72, 1.52);
    weaponShopGroup.add(col);
  }
  const wpBeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.6, 0.28, 0.32)), shopPillarMat);
  wpBeam.position.set(0, 3.16, 1.52);
  weaponShopGroup.add(wpBeam);

  // Double-tiered tiled Chinese shop eaves
  const wpRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.4, 0.26, 4.4)), darkCityStoneMat);
  wpRoof.position.set(0, 3.4, 0.05);
  weaponShopGroup.add(wpRoof);
  const wpUpperRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.4, 0.34, 3.0)), shopPillarMat);
  wpUpperRoof.position.set(0, 3.74, -0.08);
  weaponShopGroup.add(wpUpperRoof);
  const wpRidge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.6, 0.14, 0.22)), shopGoldMat);
  wpRidge.position.set(0, 3.96, -0.08);
  weaponShopGroup.add(wpRidge);

  // Plaque & side banners
  const wpPlaque = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.65, 0.82, 0.12)), wpPlaqueMat);
  wpPlaque.position.set(0, 3.12, 1.78);
  weaponShopGroup.add(wpPlaque);
  const wpLeftSign = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 1.38, 0.08)), wpSideLeftMat);
  wpLeftSign.position.set(-2.48, 2.05, 1.74);
  weaponShopGroup.add(wpLeftSign);
  const wpRightSign = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 1.38, 0.08)), wpSideRightMat);
  wpRightSign.position.set(2.48, 2.05, 1.74);
  weaponShopGroup.add(wpRightSign);

  // Warm amber hanging lanterns
  for (const side of [-1, 1]) {
    const lantern = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.22, 10, 10)), shopLanternMat);
    lantern.scale.set(1, 1.25, 1);
    lantern.position.set(side * 1.9, 2.72, 1.92);
    weaponShopGroup.add(lantern);
  }

  // Front armory counter & rear weapon display shelf
  const wpCounterBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.2, 0.92, 0.72)), shopWoodMat);
  wpCounterBase.position.set(0, 0.7, 0.68);
  weaponShopGroup.add(wpCounterBase);
  const wpCounterTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.4, 0.1, 0.86)), shopCounterTopMat);
  wpCounterTop.position.set(0, 1.2, 0.68);
  weaponShopGroup.add(wpCounterTop);

  // Display 3 miniature bronze 大明青銅火銃 (hand-cannons) on the counter!
  for (const cx of [-1.2, 0, 1.2]) {
    const tiller = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 0.09, 0.42)), shopWoodMat);
    tiller.position.set(cx, 1.31, 0.62);
    tiller.rotation.y = 0.28;
    weaponShopGroup.add(tiller);
    const barrel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.075, 0.055, 0.56, 10)), wpBronzeMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(cx + 0.08, 1.35, 0.84);
    barrel.rotation.z = -0.28;
    weaponShopGroup.add(barrel);
    const bell = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.115, 0.07, 0.16, 10)), shopGoldMat);
    bell.rotation.x = Math.PI / 2;
    bell.position.set(cx + 0.16, 1.35, 1.12);
    bell.rotation.z = -0.28;
    weaponShopGroup.add(bell);
  }

  // Rear weapon rack showing 4 upright Soviet rifles & gilded stand
  const wpRack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.0, 0.12, 0.36)), shopWoodMat);
  wpRack.position.set(0, 1.25, -1.16);
  weaponShopGroup.add(wpRack);
  for (const rx of [-1.35, -0.45, 0.45, 1.35]) {
    const wStock = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 0.62, 0.1)), shopCounterTopMat);
    wStock.position.set(rx, 1.56, -1.16);
    weaponShopGroup.add(wStock);
    const wSteel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.028, 0.028, 0.72, 6)), wpIronMat);
    wSteel.position.set(rx, 2.08, -1.16);
    weaponShopGroup.add(wSteel);
  }

  // Animated Master Armorer Shopkeeper behind the counter
  const armorerCoatMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4c2b1e, roughness: 0.82, metalness: 0.06 }),
  );
  const weaponShopkeeper = createCraftsman(mats, trackGeo, armorerCoatMat, 'cap', false);
  optimizeCraftsmanRig(weaponShopkeeper, undefined, trackGeo);
  weaponShopkeeper.root.position.set(0, 0.24, -0.22);
  weaponShopkeeper.root.rotation.y = 0;
  weaponShopGroup.add(weaponShopkeeper.root);

  const wpWelcomeMat = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(0.95, 1.28, 28)),
    shopMatRingMat,
  );
  wpWelcomeMat.rotation.x = -Math.PI / 2;
  wpWelcomeMat.position.set(0, 0.03, 2.6);
  weaponShopGroup.add(wpWelcomeMat);

  mergeStaticMeshesByMaterial(shoeShopGroup, {
    skip: new Set<THREE.Object3D>([shoeShopkeeper.root, shopWelcomeMat]),
    freezeMatrices: true,
    trackGeo,
  });
  mergeStaticMeshesByMaterial(weaponShopGroup, {
    skip: new Set<THREE.Object3D>([weaponShopkeeper.root, wpWelcomeMat]),
    freezeMatrices: true,
    trackGeo,
  });

  mergeStaticMeshesByMaterial(hqBuilding, {
    skip: new Set<THREE.Object3D>([
      hqLowerRoof,
      hqUpperRoof,
      hqRidge,
      hqMainPlaque,
      hqTopBanner,
      ...hqPillars.map((p) => p.mesh),
      ...hqRoofBreaches.map((b) => b.mesh),
    ]),
    trackGeo,
  });
  mergeStaticMeshesByMaterial(njHqCompound, {
    skip: new Set<THREE.Object3D>([
      hqBuilding,
      radioTower,
      hqRadioBeacon,
      shoeShopGroup,
      weaponShopGroup,
      ...hqFlagMeshes,
      ...hqStaffOfficers.map((s) => s.rig.root),
      ...hqHonorGuards.map((g) => g.root),
      ...nanjingFlashlights,
    ]),
    freezeMatrices: true,
    trackGeo,
  });

  // =========================================================================
  // FIELD KITCHEN & MAKESHIFT OPEN-AIR MESS SHED (司令部旁露天伙房炊事棚與廚師)
  // Strictly open-air (露天無牆), crooked bamboo/timber poles, patched sagging tarp,
  // earthen brick stove + iron wok, cooking chef, makeshift plank tables & rice/soup tubs.
  // =========================================================================
  const fieldMessGroup = new THREE.Group();
  fieldMessGroup.position.set(0, 0.08, 0);
  njHqCompound.add(fieldMessGroup);

  const messCanvasMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x67634b,
      roughness: 0.94,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
  );
  const messPatchMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8d7e60,
      roughness: 0.95,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
  );
  const messBambooMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x9b824e, roughness: 0.88 }),
  );
  const messCrateMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4f553b, roughness: 0.9 }),
  );
  const messStoveBrickMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x57524c, roughness: 0.96 }),
  );
  const messCastIronMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x222325, roughness: 0.62, metalness: 0.55 }),
  );
  const messCookMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x596249, roughness: 0.9 }),
  );
  const messApronMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd5cebf, roughness: 0.92 }),
  );
  const messRiceMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf4efe3, roughness: 0.88 }),
  );
  const messVegMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4b7936, roughness: 0.85 }),
  );
  const messSoupMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xa46b34, roughness: 0.52 }),
  );
  const messEmberMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0xff6b1c,
      emissive: 0xe64500,
      emissiveIntensity: 1.5,
    }),
  );
  messEmberMat.userData.dynamicMaterial = true;
  const messSteamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf1f3f5,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
  );

  // 1. Earthen Brick Field Stove & Cast-Iron Wok + Bamboo Steamer (土磚大灶台・大鐵鍋・竹蒸籠・煙囪)
  const messStatic = new THREE.Group();
  fieldMessGroup.add(messStatic);

  const stoveX = -8.22;
  const stoveZ = -11.4;
  const stove2Z = -14.22;
  const stoveBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.52, 0.88, 1.38)),
    messStoveBrickMat,
  );
  stoveBody.position.set(stoveX, 0.44, stoveZ);
  stoveBody.castShadow = true;
  stoveBody.receiveShadow = true;
  messStatic.add(stoveBody);

  // Dark arched firebox & glowing embers facing the chef on West face
  const fireboxBack = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.14, 0.42, 0.56)),
    messCastIronMat,
  );
  fireboxBack.position.set(stoveX - 0.72, 0.24, stoveZ + 0.22);
  messStatic.add(fireboxBack);

  const stoveEmbers = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.24, 0.14, 0.46)),
    messEmberMat,
  );
  stoveEmbers.position.set(stoveX - 0.64, 0.14, stoveZ + 0.22);
  fieldMessGroup.add(stoveEmbers);

  const stoveGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff8a30,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      userData: { dynamicMaterial: true },
    }),
  );
  const stoveGlowHalo = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.48, 8, 6)),
    stoveGlowMat,
  );
  stoveGlowHalo.position.set(stoveX - 0.78, 0.24, stoveZ + 0.22);
  fieldMessGroup.add(stoveGlowHalo);

  // Big Cast-Iron Wok filled with cooked cabbage/meat/rice stir-fry
  const wokRim = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.42, 0.26, 0.22, 12)),
    messCastIronMat,
  );
  wokRim.position.set(stoveX - 0.12, 0.92, stoveZ + 0.24);
  messStatic.add(wokRim);

  const wokDish = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.36, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.48)),
    messVegMat,
  );
  wokDish.position.set(stoveX - 0.12, 0.96, stoveZ + 0.24);
  wokDish.scale.set(1, 0.35, 1);
  messStatic.add(wokDish);

  const wokRiceBits = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.22, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.48)),
    messRiceMat,
  );
  wokRiceBits.position.set(stoveX - 0.08, 0.98, stoveZ + 0.26);
  wokRiceBits.scale.set(1, 0.38, 1);
  messStatic.add(wokRiceBits);

  // Secondary Steaming Rice Pot + 2-Tier Bamboo Steamer
  const riceCauldron = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.32, 0.24, 0.24, 10)),
    messCastIronMat,
  );
  riceCauldron.position.set(stoveX - 0.06, 0.94, stoveZ - 0.38);
  messStatic.add(riceCauldron);

  const bambooSteamer = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.31, 0.31, 0.34, 10)),
    messBambooMat,
  );
  bambooSteamer.position.set(stoveX - 0.06, 1.18, stoveZ - 0.38);
  messStatic.add(bambooSteamer);

  const steamerLid = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(0.33, 0.14, 10)),
    messBambooMat,
  );
  steamerLid.position.set(stoveX - 0.06, 1.41, stoveZ - 0.38);
  messStatic.add(steamerLid);

  // Crooked Iron Chimney Stovepipe (Stove 1)
  const chimney = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.085, 0.105, 2.25, 8)),
    messCastIronMat,
  );
  chimney.position.set(stoveX + 0.56, 1.88, stoveZ - 0.44);
  chimney.rotation.z = -0.05;
  messStatic.add(chimney);

  // Second Brick Soup & Braised Stew Stove (北側燉湯大灶) for Chef 3
  const stove2Body = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.38, 0.84, 1.24)),
    messStoveBrickMat,
  );
  stove2Body.position.set(stoveX, 0.42, stove2Z);
  stove2Body.castShadow = true;
  stove2Body.receiveShadow = true;
  messStatic.add(stove2Body);

  const firebox2Back = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.14, 0.38, 0.52)),
    messCastIronMat,
  );
  firebox2Back.position.set(stoveX - 0.65, 0.22, stove2Z);
  messStatic.add(firebox2Back);

  const stove2Embers = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.22, 0.13, 0.42)),
    messEmberMat,
  );
  stove2Embers.position.set(stoveX - 0.57, 0.13, stove2Z);
  fieldMessGroup.add(stove2Embers);

  const stove2GlowHalo = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.42, 8, 6)),
    stoveGlowMat,
  );
  stove2GlowHalo.position.set(stoveX - 0.72, 0.22, stove2Z);
  fieldMessGroup.add(stove2GlowHalo);

  const soupCauldron = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.44, 0.3, 0.28, 12)),
    messCastIronMat,
  );
  soupCauldron.position.set(stoveX - 0.08, 0.9, stove2Z);
  messStatic.add(soupCauldron);

  const soupCauldronBroth = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(0.39, 12)),
    messSoupMat,
  );
  soupCauldronBroth.rotation.x = -Math.PI / 2;
  soupCauldronBroth.position.set(stoveX - 0.08, 0.98, stove2Z);
  messStatic.add(soupCauldronBroth);

  const soupVegChunk = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.15, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.45)),
    messVegMat,
  );
  soupVegChunk.position.set(stoveX - 0.12, 0.98, stove2Z + 0.08);
  soupVegChunk.scale.set(1.1, 0.4, 1.1);
  messStatic.add(soupVegChunk);

  const chimney2 = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.08, 0.095, 2.08, 8)),
    messCastIronMat,
  );
  chimney2.position.set(stoveX + 0.48, 1.78, stove2Z - 0.36);
  chimney2.rotation.z = 0.04;
  messStatic.add(chimney2);

  // Expanded Bustling Chopping Prep Table between Stove 1 & Stove 2 (菜籃・砧板・醬料罈・碗疊)
  const prepTable = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.18, 0.68, 1.08)),
    mats.darkTimber,
  );
  prepTable.position.set(stoveX - 0.05, 0.34, stoveZ - 1.42);
  messStatic.add(prepTable);

  const chopBlock = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.24, 0.26, 0.09, 10)),
    messBambooMat,
  );
  chopBlock.position.set(stoveX - 0.24, 0.72, stoveZ - 1.38);
  messStatic.add(chopBlock);

  const choppedVegPile = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.11, 0.14, 0.06, 8)),
    messVegMat,
  );
  choppedVegPile.position.set(stoveX - 0.22, 0.78, stoveZ - 1.38);
  messStatic.add(choppedVegPile);

  const vegBasket = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.22, 0.16, 0.2, 9)),
    messBambooMat,
  );
  vegBasket.position.set(stoveX + 0.24, 0.78, stoveZ - 1.12);
  messStatic.add(vegBasket);
  const vegBasketMound = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.19, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55)),
    messVegMat,
  );
  vegBasketMound.position.set(stoveX + 0.24, 0.86, stoveZ - 1.12);
  messStatic.add(vegBasketMound);

  const soyJar = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.13, 0.17, 0.38, 8)),
    messStoveBrickMat,
  );
  soyJar.position.set(stoveX + 0.28, 0.87, stoveZ - 1.68);
  messStatic.add(soyJar);

  // Stack of spare porcelain eating bowls ready on the corner of the prep table
  const spareBowlGeo = trackGeo(new THREE.CylinderGeometry(0.09, 0.06, 0.06, 8));
  for (let sb = 0; sb < 3; sb++) {
    const bowl = new THREE.Mesh(spareBowlGeo, messApronMat);
    bowl.position.set(stoveX - 0.18, 0.71 + sb * 0.045, stoveZ - 1.76);
    messStatic.add(bowl);
  }

  // Overhead bamboo pole & 2 warm festooned kitchen oil lanterns lighting the bustling cookline
  const cookRackPostGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.042, 2.35, 6));
  for (const rZ of [stoveZ + 0.62, stove2Z - 0.58]) {
    const post = new THREE.Mesh(cookRackPostGeo, messBambooMat);
    post.position.set(stoveX - 0.42, 1.175, rZ);
    messStatic.add(post);
  }
  const cookRackBarGeo = trackGeo(new THREE.CylinderGeometry(0.028, 0.028, 4.15, 6));
  cookRackBarGeo.rotateX(Math.PI / 2);
  const cookRackBar = new THREE.Mesh(cookRackBarGeo, messBambooMat);
  cookRackBar.position.set(stoveX - 0.42, 2.32, (stoveZ + stove2Z) * 0.5);
  messStatic.add(cookRackBar);
  for (const lZ of [stoveZ - 0.2, stove2Z + 0.2]) {
    const kLantern = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.075, 0.095, 0.2, 7)),
      messEmberMat,
    );
    kLantern.position.set(stoveX - 0.42, 2.12, lZ);
    fieldMessGroup.add(kLantern);
  }

  const firewoodGeo = trackGeo(new THREE.CylinderGeometry(0.045, 0.05, 0.56, 6));
  firewoodGeo.rotateX(Math.PI / 2);
  for (let fw = 0; fw < 6; fw++) {
    const log = new THREE.Mesh(firewoodGeo, mats.darkTimber);
    log.position.set(stoveX + (fw % 3) * 0.11 - 0.12, 0.06 + Math.floor(fw / 3) * 0.08, stoveZ + 0.94);
    log.rotation.y = (fw - 2) * 0.08;
    messStatic.add(log);
  }

  // 2. Open-Air Makeshift Tarp Mess Shed (露天無牆簡陋帆布棚 + 克難飯桌與大飯桶)
  const messShedGroup = new THREE.Group();
  messShedGroup.position.set(-12.35, 0, -12.75);
  fieldMessGroup.add(messShedGroup);

  const messShedStatic = new THREE.Group();
  messShedGroup.add(messShedStatic);

  // Six crooked bamboo/timber support poles (ZERO walls — completely open-air 露天)
  const poleH = 2.48;
  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.045, 0.058, poleH, 6));
  const poleSpecs: Array<[number, number, number, number]> = [
    [-2.75, -2.05, 0.06, -0.07],
    [0.05, -2.12, -0.04, 0.05],
    [2.65, -2.0, 0.05, 0.06],
    [-2.78, 2.08, -0.05, -0.06],
    [-0.08, 2.05, 0.04, -0.04],
    [2.68, 2.04, -0.06, 0.07],
  ];
  for (const [px, pz, rx, rz] of poleSpecs) {
    const p = new THREE.Mesh(poleGeo, messBambooMat);
    p.position.set(px, poleH * 0.5 - 0.04, pz);
    p.rotation.set(rx, 0, rz);
    p.castShadow = true;
    messShedStatic.add(p);
  }

  // Thin sagging bamboo ridge & cross rafters
  const ridgePoleGeo = trackGeo(new THREE.CylinderGeometry(0.038, 0.042, 5.95, 6));
  ridgePoleGeo.rotateZ(Math.PI / 2);
  const ridgePole = new THREE.Mesh(ridgePoleGeo, messBambooMat);
  ridgePole.position.set(-0.04, 2.42, 0.02);
  ridgePole.rotation.z = -0.025;
  messShedStatic.add(ridgePole);

  const sideEavePoleGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.036, 5.9, 6));
  sideEavePoleGeo.rotateZ(Math.PI / 2);
  for (const ez of [-2.05, 2.05]) {
    const ep = new THREE.Mesh(sideEavePoleGeo, messBambooMat);
    ep.position.set(-0.04, 2.02, ez);
    ep.rotation.z = ez < 0 ? 0.022 : -0.02;
    messShedStatic.add(ep);
  }

  // Patched, sagging, uneven canvas tarp panels (makeshift & bedraggled roof)
  const mainTarpA = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.45, 0.035, 2.38)),
    messCanvasMat,
  );
  mainTarpA.position.set(-1.32, 2.24, -1.04);
  mainTarpA.rotation.set(0.2, 0.02, -0.03);
  mainTarpA.castShadow = true;
  messShedStatic.add(mainTarpA);

  const mainTarpB = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.38, 0.035, 2.38)),
    messCanvasMat,
  );
  mainTarpB.position.set(-1.3, 2.24, 1.04);
  mainTarpB.rotation.set(-0.19, -0.015, -0.025);
  mainTarpB.castShadow = true;
  messShedStatic.add(mainTarpB);

  const patchTarpC = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.92, 0.038, 4.35)),
    messPatchMat,
  );
  patchTarpC.position.set(1.42, 2.22, 0.02);
  patchTarpC.rotation.set(0.04, 0.025, 0.055);
  patchTarpC.castShadow = true;
  messShedStatic.add(patchTarpC);

  // Dangling frayed tarp flaps hanging along eaves
  const flapGeo = trackGeo(new THREE.PlaneGeometry(0.95, 0.36));
  for (const [fx, fz, ry, mat] of [
    [-2.05, 2.15, 0.04, messCanvasMat],
    [0.55, 2.16, -0.06, messPatchMat],
    [2.05, -2.14, Math.PI, messPatchMat],
    [-1.4, -2.14, Math.PI + 0.05, messCanvasMat],
  ] as const) {
    const fl = new THREE.Mesh(flapGeo, mat);
    fl.position.set(fx, 1.86, fz);
    fl.rotation.set(0.18, ry, 0.06);
    messShedStatic.add(fl);
  }

  // Dim field oil lantern hanging under the ridge pole
  const shedLantern = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.08, 0.1, 0.22, 7)),
    messEmberMat,
  );
  shedLantern.position.set(0.35, 2.08, 0.04);
  messShedGroup.add(shedLantern);

  // Two Makeshift Timber Plank Mess Tables resting on upturned ammo crates & bricks
  // Relative to messShedGroup (-12.35, -12.75): offsets z = +1.22 (-11.53) and z = -1.18 (-13.93)
  const plankGeo = trackGeo(new THREE.BoxGeometry(3.85, 0.075, 0.56));
  const crateLegGeo = trackGeo(new THREE.BoxGeometry(0.48, 0.44, 0.38));
  const bowlOuterGeo = trackGeo(new THREE.CylinderGeometry(0.1, 0.065, 0.075, 8));
  const bowlRiceGeo = trackGeo(new THREE.SphereGeometry(0.085, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.5));
  for (const tz of [-1.18, 1.22]) {
    const plank = new THREE.Mesh(plankGeo, mats.darkTimber);
    plank.position.set(-0.02, 0.47, tz);
    plank.rotation.y = tz < 0 ? 0.02 : -0.025;
    plank.castShadow = true;
    plank.receiveShadow = true;
    messShedStatic.add(plank);

    for (const cx of [-1.45, 1.42]) {
      const legCrate = new THREE.Mesh(crateLegGeo, messCrateMat);
      legCrate.position.set(cx, 0.22, tz);
      legCrate.rotation.y = (cx + tz) * 0.12;
      messShedStatic.add(legCrate);
    }

    // Scattered tin bowls & leftover rice along the makeshift planks
    for (let bi = 0; bi < 4; bi++) {
      const bx = -1.35 + bi * 0.92;
      const bz = tz + (bi % 2 === 0 ? 0.12 : -0.11);
      const bShell = new THREE.Mesh(bowlOuterGeo, messApronMat);
      bShell.position.set(bx, 0.54, bz);
      messShedStatic.add(bShell);
      const bRice = new THREE.Mesh(bowlRiceGeo, messRiceMat);
      bRice.position.set(bx, 0.57, bz);
      messShedStatic.add(bRice);
    }
  }

  // Scattered upturned ammo crates, sandbags & rough wooden stools for hunched/sitting soldiers
  const stoolTopGeo = trackGeo(new THREE.BoxGeometry(0.36, 0.06, 0.26));
  const crateSeatGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.28, 0.34));
  for (const [sx, sz, rotY, isCrate] of [
    [-1.4, 1.82, 0.18, true],
    [-0.1, 1.85, -0.22, false],
    [1.15, 1.8, 0.08, true],
    [-1.3, 0.45, -0.14, true],
    [0.2, 0.48, 0.3, false],
    [1.25, 0.42, -0.12, true],
    [-1.45, -0.52, 0.25, false],
    [0.15, -0.48, -0.1, true],
    [1.35, -0.55, 0.16, true],
    [-1.1, -1.82, -0.28, true],
    [0.35, -1.8, 0.14, false],
    [1.55, -1.78, -0.15, true],
  ] as const) {
    const seat = new THREE.Mesh(isCrate ? crateSeatGeo : stoolTopGeo, isCrate ? messCrateMat : mats.darkTimber);
    seat.position.set(sx, isCrate ? 0.14 : 0.24, sz);
    seat.rotation.y = rotY;
    messShedStatic.add(seat);
  }

  // Wooden Steamed-Rice Bucket (大木飯桶) & Iron Soup Cauldron (菜湯大桶) near stove entrance
  const riceTub = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.34, 0.28, 0.46, 10)),
    mats.darkTimber,
  );
  riceTub.position.set(2.42, 0.36, 0.28);
  messShedStatic.add(riceTub);
  const tubCrate = new THREE.Mesh(crateSeatGeo, messCrateMat);
  tubCrate.position.set(2.42, 0.12, 0.28);
  messShedStatic.add(tubCrate);
  const tubRice = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.3, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.5)),
    messRiceMat,
  );
  tubRice.position.set(2.42, 0.56, 0.28);
  tubRice.scale.set(1, 0.42, 1);
  messShedStatic.add(tubRice);

  const soupTub = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.3, 0.25, 0.42, 10)),
    messCastIronMat,
  );
  soupTub.position.set(2.42, 0.34, -0.45);
  messShedStatic.add(soupTub);
  const soupCrate = new THREE.Mesh(crateSeatGeo, messCrateMat);
  soupCrate.position.set(2.42, 0.12, -0.45);
  messShedStatic.add(soupCrate);
  const soupLiquid = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(0.27, 10)),
    messSoupMat,
  );
  soupLiquid.rotation.x = -Math.PI / 2;
  soupLiquid.position.set(2.42, 0.54, -0.45);
  messShedStatic.add(soupLiquid);

  mergeStaticMeshesByMaterial(messStatic, { freezeMatrices: true, trackGeo });
  mergeStaticMeshesByMaterial(messShedStatic, { freezeMatrices: true, trackGeo });

  // 3. Three Animated Bustling Field Chefs (三位熱鬧忙活的伙房廚師：顛鍋主廚＋快刀剁菜二廚＋舀湯盛飯跑堂三廚)
  const buildChefRig = (tunicTint: THREE.Material, hatTall: boolean) => {
    const chef = createCraftsman(mats, trackGeo, tunicTint, 'cap', false);
    const apron = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.34, 0.62, 0.05)),
      messApronMat,
    );
    apron.position.set(0, 0.12, 0.145);
    chef.torso.add(apron);
    const capTop = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(hatTall ? 0.138 : 0.128, 0.14, hatTall ? 0.115 : 0.065, 10)),
      messApronMat,
    );
    capTop.position.set(0, hatTall ? 0.235 : 0.21, 0);
    chef.head.add(capTop);
    return chef;
  };

  // Chef 1 (Head Wok Master 掌勺大廚) at Stove 1 with iron spatula + wok-toss pan handle
  const fieldChefRig = buildChefRig(messCookMat, true);
  const spatulaGroup = new THREE.Group();
  const spatShaft = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.014, 0.016, 0.56, 6)),
    mats.darkTimber,
  );
  spatShaft.position.set(0, 0.24, 0.08);
  spatShaft.rotation.x = 0.72;
  spatulaGroup.add(spatShaft);
  const spatBlade = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.11, 0.015, 0.14)),
    mats.steelBlade,
  );
  spatBlade.position.set(0, 0.45, 0.29);
  spatBlade.rotation.x = 0.65;
  spatulaGroup.add(spatBlade);
  spatulaGroup.position.set(0, -0.26, 0.04);
  fieldChefRig.rightForearm.add(spatulaGroup);
  optimizeCraftsmanRig(fieldChefRig, new Set<THREE.Object3D>([spatulaGroup]), trackGeo);
  fieldChefRig.root.position.set(stoveX - 0.88, 0.0, stoveZ + 0.18);
  fieldChefRig.root.rotation.y = Math.PI / 2;
  fieldMessGroup.add(fieldChefRig.root);

  // Chef 2 (Rapid Chopping Prep Chef 砧板快刀二廚) at Chopping Table with bright steel cleaver
  const messCookAltMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x626b50, roughness: 0.88 }),
  );
  const prepChefRig = buildChefRig(messCookAltMat, false);
  const cleaverHoldGroup = new THREE.Group();
  const cHandle = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.016, 0.018, 0.14, 6)),
    mats.darkTimber,
  );
  cHandle.position.set(0, 0.04, 0.04);
  cHandle.rotation.x = 0.9;
  cleaverHoldGroup.add(cHandle);
  const cBlade = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.018, 0.11, 0.21)),
    mats.steelBlade,
  );
  cBlade.position.set(0, 0.09, 0.18);
  cBlade.rotation.x = 0.35;
  cleaverHoldGroup.add(cBlade);
  cleaverHoldGroup.position.set(0, -0.25, 0.04);
  prepChefRig.rightForearm.add(cleaverHoldGroup);
  optimizeCraftsmanRig(prepChefRig, new Set<THREE.Object3D>([cleaverHoldGroup]), trackGeo);
  prepChefRig.root.position.set(stoveX - 0.88, 0.0, stoveZ - 1.38);
  prepChefRig.root.rotation.y = Math.PI / 2;
  fieldMessGroup.add(prepChefRig.root);

  // Chef 3 (Bustling Soup Ladler & Rice Server 盛飯舀湯三廚) shuttling between Stove 2 & Shed Rice/Soup Tubs
  const serverChefRig = buildChefRig(messCookMat, false);
  const ladleGroup = new THREE.Group();
  const ladleShaft = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.013, 0.014, 0.54, 6)),
    messBambooMat,
  );
  ladleShaft.position.set(0, 0.22, 0.08);
  ladleShaft.rotation.x = 0.78;
  ladleGroup.add(ladleShaft);
  const ladleCup = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.075, 0.055, 0.07, 8)),
    messCastIronMat,
  );
  ladleCup.position.set(0, 0.4, 0.3);
  ladleGroup.add(ladleCup);
  ladleGroup.position.set(0, -0.26, 0.04);
  serverChefRig.rightForearm.add(ladleGroup);
  const carryBowlGroup = new THREE.Group();
  const carryBowl = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.11, 0.07, 0.085, 8)),
    messApronMat,
  );
  const carryRice = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.095, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.5)),
    messRiceMat,
  );
  carryRice.position.y = 0.03;
  carryBowlGroup.add(carryBowl, carryRice);
  carryBowlGroup.position.set(0, -0.24, 0.08);
  serverChefRig.leftForearm.add(carryBowlGroup);
  optimizeCraftsmanRig(
    serverChefRig,
    new Set<THREE.Object3D>([ladleGroup, carryBowlGroup]),
    trackGeo,
  );
  serverChefRig.root.position.set(stoveX - 0.9, 0.0, stove2Z);
  serverChefRig.root.rotation.y = Math.PI / 2;
  fieldMessGroup.add(serverChefRig.root);

  // 4. Rising Cooking Steam, Chimney Smoke Puffs & Sizzling Wok Sparks (zero-GC InstancedMeshes)
  const MAX_STEAM_PUFFS = 30;
  const steamGeo = trackGeo(new THREE.SphereGeometry(0.24, 7, 5));
  const steamInst = new THREE.InstancedMesh(steamGeo, messSteamMat, MAX_STEAM_PUFFS);
  steamInst.frustumCulled = false;
  fieldMessGroup.add(steamInst);
  const _steamDummy = new THREE.Object3D();

  const MAX_COOK_SPARKS = 18;
  const cookSparkMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffb844,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const cookSparkGeo = trackGeo(new THREE.SphereGeometry(0.045, 5, 4));
  const cookSparkInst = new THREE.InstancedMesh(cookSparkGeo, cookSparkMat, MAX_COOK_SPARKS);
  cookSparkInst.frustumCulled = false;
  fieldMessGroup.add(cookSparkInst);

  // 5. Slanted Stacked Rifles & Officer Saber Leaning Against Inner West Curtain Wall During Meal Time
  // West Curtain Wall inner face sits at local X = -17.05; butts rest cleanly on plaza X = -16.78 & lean ~15deg against the wall!
  const mealWallRiflesGroup = new THREE.Group();
  mealWallRiflesGroup.position.set(0, 0.08, 0);
  mealWallRiflesGroup.visible = false;
  njHqCompound.add(mealWallRiflesGroup);

  const wallRifleStockGeo = trackGeo(new THREE.BoxGeometry(0.055, 0.78, 0.068));
  const wallRifleBarrelGeo = trackGeo(new THREE.CylinderGeometry(0.014, 0.017, 0.62, 6));
  const wallBayonetGeo = trackGeo(new THREE.BoxGeometry(0.012, 0.24, 0.024));
  for (let wr = 0; wr < 28; wr++) {
    const rSlot = new THREE.Group();
    const wStock = new THREE.Mesh(wallRifleStockGeo, mats.darkTimber);
    wStock.position.y = 0.39;
    const wBarrel = new THREE.Mesh(wallRifleBarrelGeo, messCastIronMat);
    wBarrel.position.set(-0.008, 0.86, 0);
    const wBayo = new THREE.Mesh(wallBayonetGeo, mats.steelBlade);
    wBayo.position.set(-0.014, 1.12, 0.014);
    rSlot.add(wStock, wBarrel, wBayo);

    const gz = -9.65 - wr * 0.265;
    const jitter = ((wr * 37) % 5 - 2) * 0.012;
    rSlot.position.set(-16.77 + Math.abs(jitter) * 0.6, 0, gz);
    // +Z tilt leans the upper barrel toward -X (inner West Curtain Wall face X = -17.05)
    rSlot.rotation.set(jitter * 1.4, (wr % 3 - 1) * 0.05, 0.245 + jitter * 0.5);
    mealWallRiflesGroup.add(rSlot);
  }
  // Officer's Ceremonial Saber leaning cleanly at the south end of the rifle line
  const wallSaberGroup = new THREE.Group();
  const wSaberScabbard = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.024, 0.86, 0.045)),
    mats.steelBlade,
  );
  wSaberScabbard.position.y = 0.43;
  const wSaberGuard = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.08, 0.03, 0.09)),
    mats.lanternCapGold,
  );
  wSaberGuard.position.y = 0.87;
  const wSaberGrip = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.018, 0.02, 0.14, 6)),
    mats.darkTimber,
  );
  wSaberGrip.position.y = 0.95;
  wallSaberGroup.add(wSaberScabbard, wSaberGuard, wSaberGrip);
  wallSaberGroup.position.set(-16.75, 0, -9.28);
  wallSaberGroup.rotation.set(-0.04, 0.06, 0.24);
  mealWallRiflesGroup.add(wallSaberGroup);
  mergeStaticMeshesByMaterial(mealWallRiflesGroup, { freezeMatrices: true, trackGeo });

  // =========================================================================
  // BARRACKS ENTRANCE GUARD BOOTH (營區警衛亭 — local X = -4.2, Z = -17.6)
  // Prominent open-bay concrete/timber sentry box with blue-white stripe,
  // logbook desk, glowing ceiling lamp, sweeping roof, KMT emblem & checkpoint bar.
  // =========================================================================
  const guardBoothGroup = new THREE.Group();
  guardBoothGroup.position.set(-4.2, 0.08, -17.6);
  njHqCompound.add(guardBoothGroup);

  const guardBoothStatic = new THREE.Group();
  guardBoothGroup.add(guardBoothStatic);

  const gbNavyMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x16294b, roughness: 0.72, metalness: 0.1 }),
  );
  const gbWhiteMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xeeece4, roughness: 0.78, metalness: 0.04 }),
  );
  const gbRedStripeMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb82824, roughness: 0.72, metalness: 0.06 }),
  );
  const gbLampGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffe4aa,
      emissive: new THREE.Color(0xffb446),
      emissiveIntensity: 1.25,
      roughness: 0.25,
    }),
  );

  // Granite floor plinth (1.96m x 1.96m, open East side facing Boulevard so Policeman walks right inside!)
  const gbPlinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.96, 0.16, 1.96)),
    darkCityStoneMat,
  );
  gbPlinth.position.set(0, 0.08, 0);
  gbPlinth.receiveShadow = true;
  guardBoothStatic.add(gbPlinth);

  const gbStep = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.42, 0.08, 1.35)),
    njPlazaMat,
  );
  gbStep.position.set(1.16, 0.04, 0);
  guardBoothStatic.add(gbStep);

  // Lower Navy-Blue & White Security Wainscot Walls (West, North, South; East left completely open!)
  const gbWestWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.88, 1.8)), gbNavyMat);
  gbWestWall.position.set(-0.83, 0.6, 0);
  gbWestWall.castShadow = true;
  guardBoothStatic.add(gbWestWall);

  const gbWestStripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.16, 1.82)), gbWhiteMat);
  gbWestStripe.position.set(-0.83, 0.96, 0);
  guardBoothStatic.add(gbWestStripe);

  for (const sz of [-0.83, 0.83]) {
    const sWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.76, 0.88, 0.14)), gbNavyMat);
    sWall.position.set(0, 0.6, sz);
    sWall.castShadow = true;
    guardBoothStatic.add(sWall);

    const sStripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.78, 0.16, 0.16)), gbWhiteMat);
    sStripe.position.set(0, 0.96, sz);
    guardBoothStatic.add(sStripe);
  }

  // Four Painted Guard Corner Posts + Upper Fascia Header (wide open viewing bays!)
  const gbPostGeo = trackGeo(new THREE.BoxGeometry(0.13, 2.28, 0.13));
  for (const px of [-0.83, 0.83]) {
    for (const pz of [-0.83, 0.83]) {
      const post = new THREE.Mesh(gbPostGeo, gbWhiteMat);
      post.position.set(px, 1.3, pz);
      post.castShadow = true;
      guardBoothStatic.add(post);
    }
  }
  const gbHeaderBox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.88, 0.34, 1.88)), gbNavyMat);
  gbHeaderBox.position.set(0, 2.38, 0);
  guardBoothStatic.add(gbHeaderBox);

  // Interior Duty Counter Desk, Ledger Book & Field Telephone
  const gbDesk = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.36, 0.07, 0.36)), mats.darkTimber);
  gbDesk.position.set(-0.08, 1.0, 0.62);
  guardBoothStatic.add(gbDesk);
  const gbLedger = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.04, 0.22)), gbWhiteMat);
  gbLedger.position.set(0.15, 1.055, 0.62);
  guardBoothStatic.add(gbLedger);
  const gbPhone = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.12, 0.16)), messCastIronMat);
  gbPhone.position.set(-0.32, 1.09, 0.62);
  guardBoothStatic.add(gbPhone);

  // Overhead Glowing Sentry Booth Lamp
  const gbCeilingLamp = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.13, 8, 6)),
    gbLampGlowMat,
  );
  gbCeilingLamp.position.set(0, 2.16, 0);
  guardBoothGroup.add(gbCeilingLamp);

  // Sweeping Grey-Tile Pagoda Sentry Roof + Gold Finial
  const gbRoof = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(1.76, 0.82, 4)),
    njRoofTileMat,
  );
  gbRoof.rotation.y = Math.PI / 4;
  gbRoof.position.set(0, 2.94, 0);
  gbRoof.castShadow = true;
  guardBoothStatic.add(gbRoof);

  const gbFinial = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.11, 8, 6)),
    mats.lanternCapGold,
  );
  gbFinial.position.set(0, 3.4, 0);
  guardBoothStatic.add(gbFinial);

  // Striped Checkpoint Barrier Post & Drop-Arm Extending Into Boulevard Verge (+X/+Z corner)
  const gbGatePost = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.16, 1.05, 0.16)),
    gbNavyMat,
  );
  gbGatePost.position.set(1.12, 0.525, 0.98);
  guardBoothStatic.add(gbGatePost);
  for (let seg = 0; seg < 6; seg++) {
    const barSeg = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.32, 0.075, 0.075)),
      seg % 2 === 0 ? gbRedStripeMat : gbWhiteMat,
    );
    barSeg.position.set(1.26 + seg * 0.32, 0.92, 0.98);
    guardBoothStatic.add(barSeg);
  }

  // Protective Front-Corner Sandbags
  for (let sb = 0; sb < 3; sb++) {
    const bag = new THREE.Mesh(bagGeo, mats.scrollPaper);
    bag.position.set(-0.55 + sb * 0.45, 0.14, 1.08);
    guardBoothStatic.add(bag);
  }

  // Signage Plaque ("營 區 警 衛 亭") + Kuomintang Emblem on East & South Facades
  const gbPlaqueTex = createNanjingPlaqueTexture('警 衛 亭', '#142c57', 86, 384, 136);
  customTextures.push(gbPlaqueTex);
  const gbPlaqueMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: gbPlaqueTex,
      emissiveMap: gbPlaqueTex,
      emissive: new THREE.Color(0x1b3668),
      emissiveIntensity: 0.42,
      roughness: 0.36,
    }),
  );
  const gbPlaqueEast = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.38, 1.05)), gbPlaqueMat);
  gbPlaqueEast.position.set(0.96, 2.38, 0);
  guardBoothGroup.add(gbPlaqueEast);

  const gbPlaqueSouth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.05, 0.38, 0.06)), gbPlaqueMat);
  gbPlaqueSouth.position.set(0, 2.38, 0.96);
  guardBoothGroup.add(gbPlaqueSouth);

  const gbCrestEast = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.18, 14)), mats.kmtEmblem);
  gbCrestEast.rotation.y = Math.PI / 2;
  gbCrestEast.position.set(0.97, 2.38, -0.72);
  guardBoothGroup.add(gbCrestEast);

  const gbCrestSouth = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.18, 14)), mats.kmtEmblem);
  gbCrestSouth.position.set(-0.72, 2.38, 0.97);
  guardBoothGroup.add(gbCrestSouth);

  mergeStaticMeshesByMaterial(guardBoothStatic, { freezeMatrices: true, trackGeo });

  // --- Stage 4: CENTER TYPE 24 7.92mm MAXIM HEAVY MACHINE GUN (寧造二四式七九馬克沁重機槍) + TWIN TYPE 73 LMGs ---
  // Mounted forward on elevated firing steps behind low waist-high sandbags inside wide parapet cutouts!
  const lmgTracerGeo = trackGeo(new THREE.BoxGeometry(0.055, 0.055, 1.3));
  const maximTracerGeo = trackGeo(new THREE.BoxGeometry(0.075, 0.075, 1.65));
  const helmGeo = trackGeo(new THREE.SphereGeometry(0.155, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58));
  const ammoBoxGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.24, 0.26));
  const firingStepGeo = trackGeo(new THREE.BoxGeometry(1.55, 0.22, 1.05));
  const tripodLegGeo = trackGeo(new THREE.CylinderGeometry(0.025, 0.03, 1.08, 6));

  // Shared PBR materials for the iconic Jinling Arsenal Type 24 7.92mm Maxim Heavy Machine Gun
  const maximSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x262d34, roughness: 0.42, metalness: 0.72 }),
  );
  const maximJacketMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3a433e, roughness: 0.48, metalness: 0.56 }),
  );
  const maximBrassMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xc99c42, roughness: 0.32, metalness: 0.84 }),
  );
  const maximShieldMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4b5342, roughness: 0.62, metalness: 0.42 }),
  );
  const maximCanMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3e4736, roughness: 0.68, metalness: 0.34 }),
  );
  const maximGripMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4a2f1a, roughness: 0.72, metalness: 0.06 }),
  );

  const buildType24MaximHMG = (): THREE.Group => {
    const gun = new THREE.Group();

    // 1. Heavy rectangular steel Maxim receiver box + riveted top cover + side feed block
    const receiver = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.17, 0.44)), maximSteelMat);
    receiver.position.set(0, 0.04, -0.02);
    gun.add(receiver);

    const feedCover = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.2, 0.035, 0.28)), maximSteelMat);
    feedCover.position.set(0, 0.135, 0.05);
    gun.add(feedCover);

    // Side brass feed block & protruding cartridge chute (right side)
    const feedBlock = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.065, 0.085, 0.14)), maximBrassMat);
    feedBlock.position.set(0.115, 0.06, 0.1);
    gun.add(feedBlock);

    // Iconic Maxim side toggle crank handle (拉機柄) + brass knob
    const crankArm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.025, 0.032, 0.16)), maximSteelMat);
    crankArm.position.set(0.108, 0.03, -0.08);
    gun.add(crankArm);
    const crankKnob = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.055, 8)), maximBrassMat);
    crankKnob.rotation.z = Math.PI / 2;
    crankKnob.position.set(0.138, 0.03, -0.15);
    gun.add(crankKnob);

    // Tall flip-up tangent rear leaf sight (表尺)
    const rearSight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.042, 0.12, 0.02)), maximBrassMat);
    rearSight.position.set(0, 0.19, -0.09);
    gun.add(rearSight);

    // 2. Iconic fat cylindrical water-cooled barrel jacket (水冷套筒) + fluted cooling rings + brass caps
    const jacketGeo = trackGeo(new THREE.CylinderGeometry(0.088, 0.088, 0.72, 16));
    jacketGeo.rotateX(Math.PI / 2);
    const jacket = new THREE.Mesh(jacketGeo, maximJacketMat);
    jacket.position.set(0, 0.05, 0.54);
    gun.add(jacket);

    // Rear & front oxidized brass end-caps and raised filler plug
    const capGeo = trackGeo(new THREE.CylinderGeometry(0.095, 0.095, 0.048, 16));
    capGeo.rotateX(Math.PI / 2);
    const rearCap = new THREE.Mesh(capGeo, maximBrassMat);
    rearCap.position.set(0, 0.05, 0.21);
    gun.add(rearCap);
    const frontCap = new THREE.Mesh(capGeo, maximBrassMat);
    frontCap.position.set(0, 0.05, 0.89);
    gun.add(frontCap);

    // Fluted circumferential strengthening rings along water jacket
    const ringGeo = trackGeo(new THREE.TorusGeometry(0.091, 0.009, 6, 16));
    for (const rz of [0.34, 0.48, 0.62, 0.76]) {
      const ring = new THREE.Mesh(ringGeo, maximSteelMat);
      ring.position.set(0, 0.05, rz);
      gun.add(ring);
    }

    // Water filler cap on top + drain cock + steam outlet stub
    const fillerPlug = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.022, 0.026, 0.042, 8)), maximBrassMat);
    fillerPlug.position.set(0, 0.145, 0.34);
    gun.add(fillerPlug);
    const drainStub = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.015, 0.015, 0.055, 6)), maximBrassMat);
    drainStub.position.set(0.02, -0.052, 0.82);
    gun.add(drainStub);

    // Front 7.92mm barrel muzzle + conical recoil booster (助退器)
    const barrelGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.028, 0.18, 10));
    barrelGeo.rotateX(Math.PI / 2);
    const barrel = new THREE.Mesh(barrelGeo, maximSteelMat);
    barrel.position.set(0, 0.05, 0.96);
    gun.add(barrel);
    const boosterGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.048, 0.09, 12));
    boosterGeo.rotateX(Math.PI / 2);
    const booster = new THREE.Mesh(boosterGeo, maximSteelMat);
    booster.position.set(0, 0.05, 1.03);
    gun.add(booster);

    // Front blade sight tower
    const frontSight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.02, 0.072, 0.028)), maximSteelMat);
    frontSight.position.set(0, 0.155, 0.88);
    gun.add(frontSight);

    // 3. Signature beveled steel armored gun shield (裝甲防盾) with upper sighting cutout & bolts
    const shieldMain = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, 0.44, 0.024)), maximShieldMat);
    shieldMain.position.set(0, 0.12, 0.25);
    shieldMain.rotation.x = -0.14;
    gun.add(shieldMain);

    const shieldWingGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.34, 0.022));
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(shieldWingGeo, maximShieldMat);
      wing.position.set(side * 0.39, 0.1, 0.21);
      wing.rotation.y = side * -0.45;
      wing.rotation.x = -0.12;
      gun.add(wing);
    }

    // Dark recessed upper aiming aperture + brass rivets along shield edges
    const viewSlot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 0.065, 0.032)), maximSteelMat);
    viewSlot.position.set(-0.08, 0.24, 0.235);
    gun.add(viewSlot);
    const rivetGeo = trackGeo(new THREE.SphereGeometry(0.014, 6, 5));
    for (const rx of [-0.28, -0.14, 0.14, 0.28]) {
      const rTop = new THREE.Mesh(rivetGeo, maximBrassMat);
      rTop.position.set(rx, 0.3, 0.225);
      gun.add(rTop);
    }

    // 4. Rear double spade grips (雙握把) & brass thumb butterfly trigger (壓板式扳機)
    const backPlate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.22, 0.14, 0.036)), maximSteelMat);
    backPlate.position.set(0, 0.03, -0.255);
    gun.add(backPlate);
    const gripGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.15, 8));
    for (const gx of [-0.085, 0.085]) {
      const grip = new THREE.Mesh(gripGeo, maximGripMat);
      grip.position.set(gx, 0.025, -0.32);
      gun.add(grip);
    }
    const triggerBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 0.048, 0.028)), maximBrassMat);
    triggerBar.position.set(0, 0.03, -0.315);
    gun.add(triggerBar);

    // 5. Heavy brass pintle cradle underneath receiver & drooping brass-linked 7.92mm belt
    const cradle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.065, 0.078, 0.18, 10)), maximBrassMat);
    cradle.position.set(0, -0.095, 0.04);
    gun.add(cradle);

    const beltLinkGeo = trackGeo(new THREE.BoxGeometry(0.036, 0.032, 0.068));
    for (let bi = 0; bi < 6; bi++) {
      const link = new THREE.Mesh(beltLinkGeo, maximBrassMat);
      link.position.set(0.155 + bi * 0.032, 0.045 - bi * bi * 0.011, 0.1);
      link.rotation.z = -0.32 - bi * 0.14;
      gun.add(link);
    }

    return gun;
  };

  const gateLmgConfigs: Array<{ localX: number; isMaxim: boolean }> = [
    { localX: -3.45, isMaxim: false },
    { localX: 0, isMaxim: true },
    { localX: 3.45, isMaxim: false },
  ];

  const gateLmgNests: NanjingGateLmgNest[] = gateLmgConfigs.map(({ localX, isMaxim }) => {
    const nestGroup = new THREE.Group();
    nestGroup.position.set(localX, 5.2, 2.78);
    njStage4GateLmgs.add(nestGroup);

    // Raised Wooden Combat Firing Step so the gunner stands tall and clearly visible above the Chengtai parapet!
    const step = new THREE.Mesh(firingStepGeo, mats.darkTimber);
    if (isMaxim) step.scale.set(1.28, 1.0, 1.15);
    step.position.set(0, 0.11, -0.18);
    nestGroup.add(step);

    // Low single-row sandbag parapet at shin/knee height (protects without hiding the gunner or MG!)
    const bagCount = isMaxim ? 7 : 5;
    for (let b = 0; b < bagCount; b++) {
      const a = (b - (bagCount - 1) * 0.5) * (isMaxim ? 0.28 : 0.34);
      const bag1 = new THREE.Mesh(bagGeo, mats.scrollPaper);
      bag1.position.set(Math.sin(a) * (isMaxim ? 1.18 : 0.96), 0.14, 0.28 + Math.cos(a) * 0.42);
      bag1.rotation.y = -a;
      nestGroup.add(bag1);
    }

    const ammo = new THREE.Mesh(ammoBoxGeo, armyUniformMat);
    ammo.position.set(isMaxim ? 0.72 : 0.76, isMaxim ? 0.36 : 0.34, isMaxim ? 0.32 : -0.05);
    nestGroup.add(ammo);

    if (isMaxim) {
      // Cylindrical olive cooling-water can (冷卻水桶) + curved brass condenser hose
      const waterCan = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.145, 0.155, 0.38, 12)),
        maximCanMat,
      );
      waterCan.position.set(-0.56, 0.28, 0.36);
      nestGroup.add(waterCan);
      const canLid = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 8)),
        maximBrassMat,
      );
      canLid.position.set(-0.56, 0.49, 0.36);
      nestGroup.add(canLid);

      // Curved hose connecting water jacket front drain to water can
      const hoseCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.02, 0.98, 1.02),
        new THREE.Vector3(-0.32, 0.72, 0.96),
        new THREE.Vector3(-0.54, 0.5, 0.62),
        new THREE.Vector3(-0.56, 0.44, 0.36),
      ]);
      const hoseMesh = new THREE.Mesh(
        trackGeo(new THREE.TubeGeometry(hoseCurve, 12, 0.018, 6, false)),
        maximCanMat,
      );
      nestGroup.add(hoseMesh);

      // Extra reserve 250-round ammo box stacked beside the water-cooled Maxim
      const ammo2 = new THREE.Mesh(ammoBoxGeo, armyUniformMat);
      ammo2.position.set(0.72, 0.6, 0.3);
      ammo2.rotation.y = 0.18;
      nestGroup.add(ammo2);
    }

    // Tall Steel Tripod Mount elevating the MG boldly over the front edge of the Chengtai parapet
    const legSpanX = isMaxim ? 0.44 : 0.28;
    const frontLegZ = isMaxim ? 0.74 : 0.62;
    for (const [tx, tz, rx, rz] of [
      [0, frontLegZ, isMaxim ? -0.32 : -0.22, 0],
      [-legSpanX, 0.18, 0.22, isMaxim ? 0.34 : 0.26],
      [legSpanX, 0.18, 0.22, isMaxim ? -0.34 : -0.26],
    ]) {
      const leg = new THREE.Mesh(tripodLegGeo, isMaxim ? maximSteelMat : darkCityStoneMat);
      if (isMaxim) leg.scale.set(1.38, 1.04, 1.38);
      leg.position.set(tx, 0.56, tz);
      leg.rotation.set(rx, 0, rz);
      nestGroup.add(leg);
    }
    if (isMaxim) {
      // Heavy steel elevating screw handwheel hub & tripod saddle
      const saddle = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.11, 0.14, 0.14, 10)),
        maximSteelMat,
      );
      saddle.position.set(0, 0.96, 0.44);
      nestGroup.add(saddle);
      const wheel = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(0.08, 0.015, 6, 12)),
        maximBrassMat,
      );
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(0, 0.88, 0.22);
      nestGroup.add(wheel);
    }

    const pivot = new THREE.Group();
    pivot.position.set(0, isMaxim ? 1.18 : 1.14, 0.44);
    nestGroup.add(pivot);

    const gun = isMaxim ? buildType24MaximHMG() : buildType73LMG(mats, trackGeo);
    gun.scale.setScalar(isMaxim ? 1.32 : 1.26);
    mergeStaticMeshesByMaterial(gun, { freezeMatrices: true, trackGeo });
    pivot.add(gun);

    const muzzleAnchor = new THREE.Object3D();
    muzzleAnchor.position.set(0, isMaxim ? 0.05 : 0.036, isMaxim ? 1.1 : 0.98);
    gun.add(muzzleAnchor);

    const muzzleGeo = trackGeo(
      new THREE.ConeGeometry(isMaxim ? 0.18 : 0.14, isMaxim ? 0.72 : 0.54, 6),
    );
    muzzleGeo.rotateX(Math.PI / 2);
    const muzzleMesh = new THREE.Mesh(muzzleGeo, muzzleMat);
    muzzleMesh.position.set(0, isMaxim ? 0.05 : 0.036, isMaxim ? 1.42 : 1.24);
    muzzleMesh.visible = false;
    gun.add(muzzleMesh);

    // Standing Hero-Visibility KMT Regular Army Machine Gunner atop Chengtai Promenade!
    const gunnerRig = createCraftsman(mats, trackGeo, armyUniformMat, 'cap', false);
    const gHelm = new THREE.Mesh(helmGeo, guardHelmetMat);
    gHelm.position.set(0, 0.175, 0);
    gunnerRig.head.add(gHelm);
    attachKmtEmblems(gunnerRig, false);
    const flGunner = attachPatrolFlashlight(gunnerRig, 'army', 'chest');
    nanjingFlashlights.push(flGunner);
    optimizeCraftsmanRig(gunnerRig, new Set<THREE.Object3D>([flGunner]), trackGeo);
    gunnerRig.root.scale.setScalar(isMaxim ? 1.14 : 1.12);
    gunnerRig.hips.position.y = isMaxim ? 0.84 : 0.88;
    gunnerRig.leftLeg.rotation.x = -0.18;
    gunnerRig.rightLeg.rotation.x = 0.22;
    gunnerRig.torso.rotation.x = isMaxim ? 0.18 : 0.14;
    gunnerRig.rightArm.rotation.set(isMaxim ? -1.04 : -1.12, isMaxim ? -0.1 : 0, 0);
    gunnerRig.leftArm.rotation.set(isMaxim ? -1.04 : -1.12, isMaxim ? 0.1 : 0, 0);
    gunnerRig.rightForearm.rotation.x = -0.24;
    gunnerRig.leftForearm.rotation.x = -0.24;
    gunnerRig.root.position.set(0, 0.22, isMaxim ? -0.34 : -0.22);
    nestGroup.add(gunnerRig.root);

    const slots = Array.from({ length: isMaxim ? 5 : 4 }, () => {
      const mesh = new THREE.Mesh(isMaxim ? maximTracerGeo : lmgTracerGeo, tracerMat);
      mesh.visible = false;
      group.add(mesh);
      return {
        mesh,
        startPos: new THREE.Vector3(),
        endPos: new THREE.Vector3(),
        startTime: -10,
        hitApplied: true,
        targetKind: 'none' as 'none' | 'raider' | 'guard' | 'lmg' | 'artcrew' | 'ija' | 'tank' | 'plane' | 'ship',
        targetIdx: -1,
      };
    });

    return {
      x: NJ_X + localX,
      y: isMaxim ? 6.42 : 6.38,
      z: NJ_GATE_Z + 3.22,
      isMaxim,
      pivot,
      gun,
      muzzleAnchor,
      muzzleMesh,
      gunnerRig,
      yaw: 0,
      pitch: 0.16,
      lastShot: -1,
      slots,
    };
  });

  // --- Construction Scaffolding around Expanded Nanjing City Chengtai Front (auto-hides once built) ---
  const scafPoleGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.06, 6.8, 6));
  const scafBarGeo = trackGeo(new THREE.BoxGeometry(5.8, 0.08, 0.08));
  for (const sx of [-14.8, -7.2, 7.2, 14.8]) {
    for (const dx of [-2.4, 2.4]) {
      const pole = new THREE.Mesh(scafPoleGeo, scaffoldMat);
      pole.position.set(sx + dx, 3.4, 4.35);
      njScaffolding.add(pole);
    }
    for (const sy of [1.6, 3.3, 5.0]) {
      const bar = new THREE.Mesh(scafBarGeo, scaffoldMat);
      bar.position.set(sx, sy, 4.35);
      njScaffolding.add(bar);
    }
  }
  mergeStaticMeshesByMaterial(njScaffolding, { freezeMatrices: true, trackGeo });

  // 6 Nanjing City Master Craftsmen (築城工匠) working along the expanded Nanjing City construction site
  const nanjingWorkers = [
    buildWorker(NJ_X - 14.5, NJ_GATE_Z + 4.75, Math.PI, 0.1),
    buildWorker(NJ_X - 8.4, NJ_GATE_Z + 4.75, Math.PI, 1.1),
    buildWorker(NJ_X - 3.2, NJ_GATE_Z + 4.85, Math.PI, 2.2),
    buildWorker(NJ_X + 3.2, NJ_GATE_Z + 4.85, Math.PI, 3.3),
    buildWorker(NJ_X + 8.4, NJ_GATE_Z + 4.75, Math.PI, 4.4),
    buildWorker(NJ_X + 14.5, NJ_GATE_Z + 4.75, Math.PI, 5.5),
  ];

  // =========================================================================
  // PART D: NANJING INNER-CITY MARKET STALL & 18 REPUBLIC-ERA CIVILIANS (南京城內老百姓)
  // Mounted inside nanjingRoot so civilians stay inside the city walls even when Nanjing shifts forward!
  // =========================================================================
  const njCiviliansGroup = new THREE.Group();
  nanjingRoot.add(njCiviliansGroup);

  // Inner-City Tea & Noodle Market Stall cleanly on West Inner Plaza (local X = -13.4, Z = -6.2, clear of stairs & police apron)
  const stallAwningMat = trackMat(
    new THREE.MeshLambertMaterial({ color: 0x9c2b24 }),
  );
  stallAwningMat.userData.dynamicMaterial = true;
  const stallGroup = new THREE.Group();
  stallGroup.position.set(-13.4, 0.08, -6.2);
  const stallPostGeo = trackGeo(new THREE.CylinderGeometry(0.045, 0.05, 2.2, 6));
  for (const sx of [-1.25, 1.25]) {
    for (const sz of [-0.65, 0.65]) {
      const sp = new THREE.Mesh(stallPostGeo, njTimberMat);
      sp.position.set(sx, 1.1, sz);
      stallGroup.add(sp);
    }
  }
  const stallRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.85, 0.1, 1.65)), stallAwningMat);
  stallRoof.position.set(0, 2.22, 0);
  stallRoof.rotation.x = 0.14;
  stallGroup.add(stallRoof);
  const stallCounter = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.35, 0.85, 0.62)),
    njTimberMat,
  );
  stallCounter.position.set(0, 0.425, 0.18);
  stallGroup.add(stallCounter);
  const teaUrn = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.14, 0.17, 0.34, 8)),
    njGoldMat,
  );
  teaUrn.position.set(-0.65, 1.02, 0.18);
  stallGroup.add(teaUrn);
  const stallLantern = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.15, 8, 6)),
    hqWindowGlowMat,
  );
  stallLantern.position.set(0.95, 1.88, 0.68);
  stallGroup.add(stallLantern);
  njCiviliansGroup.add(stallGroup);

  // Republic-Era Civilian Wardrobe Materials (長衫青灰、旗袍靛青／絳紅／月白、粗布褐衣)
  const civPalette = [
    trackMat(new THREE.MeshStandardMaterial({ color: 0x2f4868, roughness: 0.88 })), // Indigo scholar changshan
    trackMat(new THREE.MeshStandardMaterial({ color: 0x4b5c6b, roughness: 0.88 })), // Slate grey long gown
    trackMat(new THREE.MeshStandardMaterial({ color: 0x2d6a6a, roughness: 0.85 })), // Jade-teal qipao/blouse
    trackMat(new THREE.MeshStandardMaterial({ color: 0x8f3442, roughness: 0.85 })), // Plum-crimson ladies tunic
    trackMat(new THREE.MeshStandardMaterial({ color: 0x7c6a52, roughness: 0.9 })),  // Hemp merchant jacket
    trackMat(new THREE.MeshStandardMaterial({ color: 0x9e8c72, roughness: 0.9 })),  // Warm oatmeal elder robe
    trackMat(new THREE.MeshStandardMaterial({ color: 0x5c3e32, roughness: 0.88 })), // Chestnut autumn coat
  ];
  const civHatMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x262422, roughness: 0.78 }));
  const civBasketMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xb89456, roughness: 0.88 }));

  const civPoleGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 1.38, 6));
  civPoleGeo.rotateZ(Math.PI / 2);
  const civBasketGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.12, 0.22, 8));
  const civStaffGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.02, 1.15, 6));
  const civFedoraGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.2, 0.04, 10));
  const civBunGeo = trackGeo(new THREE.SphereGeometry(0.075, 7, 6));
  const civSkirtGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.22, 0.44, 8));

  type CivRole = 'scholar' | 'lady' | 'merchant' | 'elder' | 'child';
  interface NanjingCivilian {
    rig: CraftsmanRig;
    role: CivRole;
    homeX: number;
    homeZ: number;
    shelterX: number;
    shelterZ: number;
    patrolAxis: 'x' | 'z';
    patrolSpan: number;
    curX: number;
    curZ: number;
    curYaw: number;
    phase: number;
    speed: number;
  }

  const civilianSpecs: Array<{
    role: CivRole;
    x: number;
    z: number;
    sx: number;
    sz: number;
    axis: 'x' | 'z';
    span: number;
    matIdx: number;
    phase: number;
  }> = [
    // Inner Main Street & Tea Stall Square (West & East avenues, strictly clear of stairs & tea counter)
    { role: 'merchant', x: -12.8, z: -4.6, sx: -12.6, sz: -10.2, axis: 'x', span: 1.6, matIdx: 4, phase: 0.2 },
    { role: 'lady', x: -5.2, z: -3.2, sx: -10.4, sz: -11.4, axis: 'x', span: 1.6, matIdx: 2, phase: 0.9 },
    { role: 'child', x: -4.8, z: -3.5, sx: -10.2, sz: -11.6, axis: 'x', span: 1.5, matIdx: 3, phase: 1.1 },
    { role: 'scholar', x: -3.4, z: -2.9, sx: -10.6, sz: -11.2, axis: 'x', span: 1.8, matIdx: 0, phase: 1.8 },
    { role: 'elder', x: -11.2, z: -6.2, sx: -11.6, sz: -10.6, axis: 'z', span: 1.4, matIdx: 5, phase: 2.4 },
    { role: 'lady', x: 4.4, z: -2.9, sx: 10.6, sz: -10.8, axis: 'x', span: 1.8, matIdx: 3, phase: 0.5 },
    { role: 'scholar', x: 5.2, z: -3.4, sx: 10.8, sz: -11.2, axis: 'x', span: 1.6, matIdx: 1, phase: 1.5 },
    { role: 'merchant', x: 5.4, z: -2.6, sx: 11.2, sz: -10.4, axis: 'x', span: 1.4, matIdx: 4, phase: 2.7 },
    { role: 'child', x: 4.8, z: -3.8, sx: 10.4, sz: -11.5, axis: 'x', span: 1.6, matIdx: 2, phase: 3.1 },
    // Mid-City Lanes flanking Supreme HQ Plaza (kept south/north clear of the West Flank Field Kitchen & Tarp Shed)
    { role: 'scholar', x: -10.6, z: -7.8, sx: -10.8, sz: -8.6, axis: 'x', span: 1.5, matIdx: 0, phase: 0.7 },
    { role: 'lady', x: -15.4, z: -8.2, sx: -15.6, sz: -8.8, axis: 'z', span: 1.4, matIdx: 2, phase: 1.9 },
    { role: 'elder', x: -15.2, z: -16.8, sx: -15.6, sz: -17.2, axis: 'x', span: 1.6, matIdx: 5, phase: 3.6 },
    { role: 'merchant', x: 10.1, z: -10.4, sx: 10.2, sz: -12.0, axis: 'z', span: 1.6, matIdx: 6, phase: 1.2 },
    { role: 'lady', x: 10.5, z: -13.8, sx: 10.2, sz: -14.8, axis: 'z', span: 1.8, matIdx: 3, phase: 2.3 },
    { role: 'child', x: 10.8, z: -16.4, sx: 10.4, sz: -16.8, axis: 'x', span: 1.5, matIdx: 5, phase: 4.1 },
    // Rear Courtyard & Northern Avenue Civilians
    { role: 'scholar', x: -5.4, z: -17.2, sx: -7.2, sz: -17.4, axis: 'x', span: 3.0, matIdx: 1, phase: 0.4 },
    { role: 'lady', x: 4.8, z: -17.1, sx: 7.0, sz: -17.4, axis: 'x', span: 3.0, matIdx: 2, phase: 2.1 },
    { role: 'elder', x: 0.4, z: -17.4, sx: -4.2, sz: -17.6, axis: 'x', span: 2.4, matIdx: 6, phase: 3.9 },
  ];

  const nanjingCivilians: NanjingCivilian[] = civilianSpecs.map((spec) => {
    const rig = createCraftsman(
      mats,
      trackGeo,
      civPalette[spec.matIdx % civPalette.length],
      spec.role === 'lady' || spec.role === 'child' ? 'none' : 'cap',
      false,
    );

    if (spec.role === 'child') {
      rig.root.scale.setScalar(0.68);
    } else if (spec.role === 'scholar') {
      const brim = new THREE.Mesh(civFedoraGeo, civHatMat);
      brim.position.set(0, 0.2, 0);
      rig.head.add(brim);
      const gown = new THREE.Mesh(civSkirtGeo, civPalette[spec.matIdx % civPalette.length]);
      gown.position.set(0, -0.18, 0);
      rig.hips.add(gown);
    } else if (spec.role === 'lady') {
      const bun = new THREE.Mesh(civBunGeo, civHatMat);
      bun.position.set(0, 0.14, -0.14);
      rig.head.add(bun);
      const skirt = new THREE.Mesh(civSkirtGeo, civPalette[spec.matIdx % civPalette.length]);
      skirt.position.set(0, -0.18, 0);
      rig.hips.add(skirt);
    } else if (spec.role === 'merchant') {
      // Shoulder carrying pole + twin hanging market baskets (挑擔商販)
      const pole = new THREE.Mesh(civPoleGeo, civBasketMat);
      pole.position.set(0, 0.46, 0);
      rig.torso.add(pole);
      for (const side of [-1, 1]) {
        const basket = new THREE.Mesh(civBasketGeo, civBasketMat);
        basket.position.set(side * 0.62, 0.18, 0);
        rig.torso.add(basket);
      }
    } else if (spec.role === 'elder') {
      const staff = new THREE.Mesh(civStaffGeo, mats.darkTimber);
      staff.position.set(0, -0.32, 0.12);
      rig.rightForearm.add(staff);
    }

    optimizeCraftsmanRig(rig, undefined, trackGeo);
    rig.root.position.set(spec.x, 0.08, spec.z);
    njCiviliansGroup.add(rig.root);

    return {
      rig,
      role: spec.role,
      homeX: spec.x,
      homeZ: spec.z,
      shelterX: spec.sx,
      shelterZ: spec.sz,
      patrolAxis: spec.axis,
      patrolSpan: spec.span,
      curX: spec.x,
      curZ: spec.z,
      curYaw: 0,
      phase: spec.phase,
      speed: spec.role === 'child' ? 1.85 : spec.role === 'elder' ? 1.05 : 1.45,
    };
  });

  // =========================================================================
  // PART E: NANJING CITY WALL BULLET HOLES, SHELL SCARS & STONE-DUST PUFFS
  // Mounted directly inside nanjingRoot so all bullet holes move seamlessly
  // whenever Nanjing City shifts forward/back! Zero-GC InstancedMesh pools.
  // =========================================================================
  const MAX_WALL_BULLET_HOLES = 200;
  const MAX_WALL_HEAVY_SCARS = 32;
  const MAX_WALL_DUST_PUFFS = 14;

  const bulletHoleTex = createWallImpactTexture(false);
  const heavyScarTex = createWallImpactTexture(true);
  customTextures.push(bulletHoleTex, heavyScarTex);

  const bulletHoleMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: bulletHoleTex,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const heavyScarMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: heavyScarTex,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );

  const holePlaneGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
  const bulletHoleInst = new THREE.InstancedMesh(holePlaneGeo, bulletHoleMat, MAX_WALL_BULLET_HOLES);
  bulletHoleInst.frustumCulled = false;
  bulletHoleInst.renderOrder = 2;
  nanjingRoot.add(bulletHoleInst);

  const heavyScarInst = new THREE.InstancedMesh(holePlaneGeo, heavyScarMat, MAX_WALL_HEAVY_SCARS);
  heavyScarInst.frustumCulled = false;
  heavyScarInst.renderOrder = 3;
  nanjingRoot.add(heavyScarInst);

  const _holeDummy = new THREE.Object3D();
  _holeDummy.position.set(0, -100, 0);
  _holeDummy.scale.setScalar(0.001);
  _holeDummy.updateMatrix();
  for (let i = 0; i < MAX_WALL_BULLET_HOLES; i++) {
    bulletHoleInst.setMatrixAt(i, _holeDummy.matrix);
  }
  bulletHoleInst.instanceMatrix.needsUpdate = true;
  for (let i = 0; i < MAX_WALL_HEAVY_SCARS; i++) {
    heavyScarInst.setMatrixAt(i, _holeDummy.matrix);
  }
  heavyScarInst.instanceMatrix.needsUpdate = true;

  // Live stone-chip dust & impact spark bursts on fresh wall hits
  const dustPuffGeo = trackGeo(new THREE.DodecahedronGeometry(0.18, 0));
  const dustPuffMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xd6cfc0,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    }),
  );
  const sparkPuffGeo = trackGeo(new THREE.OctahedronGeometry(0.09, 0));
  const sparkPuffMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffd268,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const wallDustPuffs = Array.from({ length: MAX_WALL_DUST_PUFFS }, () => {
    const pGroup = new THREE.Group();
    const dust = new THREE.Mesh(dustPuffGeo, dustPuffMat);
    const spark = new THREE.Mesh(sparkPuffGeo, sparkPuffMat);
    pGroup.add(dust, spark);
    pGroup.visible = false;
    nanjingRoot.add(pGroup);
    return {
      group: pGroup,
      dust,
      spark,
      age: 99,
      dur: 0.4,
      heavy: false,
      baseX: 0,
      baseY: 0,
      baseZ: 0,
    };
  });

  let nextBulletHoleIdx = 0;
  let nextHeavyScarIdx = 0;
  let nextDustPuffIdx = 0;
  let totalWallHits = 0;
  let impactSeed = 1;

  // Progressive construction state (starts at 18% Nanjing foundation so craftsmen are visibly building!)
  let fortifyProgress = 0;
  let nanjingProgress = 0.18;
  let currentShiftZ = 0;
  let initialShiftApplied = false;
  let lastBoostNonce = 0;
  let nanjingBoostTimer = 0;
  let gateOpenFactor = 1.0;
  let lastGateOpenCommand = true;
  let effectiveGateOpenState = true;
  let gateIntegrity = 1.0;
  let lastGateHitAge = 99;
  let gateBreachedTimer = 0;

  const registerWallImpact = (worldX: number, worldY?: number, isHeavy = false) => {
    // Only stamp bullet holes once the brick wall has visibly begun rising
    if (nanjingProgress < 0.14) return;
    impactSeed += 1;

    const stage1T = THREE.MathUtils.clamp(nanjingProgress / 0.35, 0, 1);
    const stage2T = THREE.MathUtils.clamp((nanjingProgress - 0.25) / 0.37, 0, 1);
    const builtWallHeight = 5.2 * (stage1T * stage1T * (3 - 2 * stage1T));
    const battlementsBuilt = stage2T > 0.55;
    if (builtWallHeight < 0.75) return;

    const jitterX = Math.sin(impactSeed * 12.9898) * (isHeavy ? 0.55 : 0.75);
    let localX = THREE.MathUtils.clamp(worldX - NJ_X + jitterX, -19.5, 19.5);
    const maxImpactY = battlementsBuilt ? 5.82 : Math.max(0.85, builtWallHeight - 0.22);
    let localY =
      typeof worldY === 'number'
        ? THREE.MathUtils.clamp(worldY, 0.72, maxImpactY)
        : 0.85 + Math.abs(Math.sin(impactSeed * 78.233)) * Math.max(0.4, maxImpactY - 0.9);

    // Avoid stamping holes in empty air inside the open central archway tunnel
    if (Math.abs(localX) < 1.98 && localY < 3.68) {
      if (gateOpenFactor > 0.32) {
        if (impactSeed % 3 === 0 && builtWallHeight > 4.2) {
          localY = 4.02 + Math.abs(Math.cos(impactSeed * 3.1)) * 0.72;
        } else {
          localX =
            localX < 0
              ? -2.28 - Math.abs(Math.sin(impactSeed * 2.3)) * 1.4
              : 2.28 + Math.abs(Math.sin(impactSeed * 2.3)) * 1.4;
        }
      }
    }

    // Determine exact outer sloped Chengtai masonry face Z
    const absX = Math.abs(localX);
    const slopeT = THREE.MathUtils.clamp((localY - 0.56) / 4.3, 0, 1);
    let faceZ = CHENGTAI_Z + THREE.MathUtils.lerp(CHENGTAI_BOT_D * 0.5, CHENGTAI_TOP_D * 0.5, slopeT);
    if (localY <= 0.56) {
      faceZ = CHENGTAI_Z + 2.78; // Hanbaiyu Xumi plinth front face
    } else if (battlementsBuilt && absX >= 16.25 && absX <= 20.1 && localY <= 5.55) {
      faceZ = CHENGTAI_Z + 2.56; // Corner watch bastion front face
    } else if (battlementsBuilt && Math.abs(absX - 13.6) <= 1.42 && localY <= 4.86) {
      faceZ = 3.86; // Front buttress bastion face
    } else if (absX < 1.92 && localY < 3.35 && gateOpenFactor <= 0.32) {
      faceZ = 0.77; // Closed central vermilion city gate leaves
    } else if (
      (Math.abs(absX - 5.2) < 1.1 && localY < 2.95) ||
      (Math.abs(absX - 10.4) < 1.0 && localY < 2.75)
    ) {
      faceZ = CHENGTAI_Z + 0.16; // Flanking closed crimson arch doors
    } else if (absX <= 1.38 && localY >= 3.92 && localY <= 4.8) {
      faceZ = subPlaqueZ + 0.09; // Around the Zhonghua Gate plaque
    } else if (localY > 5.18) {
      if (Math.abs(absX - 3.45) < 1.55) {
        localY = 4.65 - Math.abs(Math.sin(impactSeed * 4.7)) * 0.8;
        const s2 = THREE.MathUtils.clamp((localY - 0.56) / 4.3, 0, 1);
        faceZ = CHENGTAI_Z + THREE.MathUtils.lerp(CHENGTAI_BOT_D * 0.5, CHENGTAI_TOP_D * 0.5, s2);
      } else {
        faceZ = 3.48; // Front vermilion battlements face
      }
    }

    totalWallHits += 1;
    const rotZ = (impactSeed * 2.39996) % (Math.PI * 2);

    if (isHeavy) {
      const idx = nextHeavyScarIdx % MAX_WALL_HEAVY_SCARS;
      nextHeavyScarIdx += 1;
      const scale = 0.72 + Math.abs(Math.sin(impactSeed * 5.13)) * 0.56;
      _holeDummy.position.set(localX, localY, faceZ + 0.012 + (idx % 6) * 0.0025);
      _holeDummy.rotation.set(0, 0, rotZ);
      _holeDummy.scale.set(scale, scale, 1);
      _holeDummy.updateMatrix();
      heavyScarInst.setMatrixAt(idx, _holeDummy.matrix);
      heavyScarInst.instanceMatrix.needsUpdate = true;
    } else {
      const idx = nextBulletHoleIdx % MAX_WALL_BULLET_HOLES;
      nextBulletHoleIdx += 1;
      const scale = 0.22 + Math.abs(Math.sin(impactSeed * 6.71)) * 0.16;
      _holeDummy.position.set(localX, localY, faceZ + 0.008 + (idx % 8) * 0.002);
      _holeDummy.rotation.set(0, 0, rotZ);
      _holeDummy.scale.set(scale, scale, 1);
      _holeDummy.updateMatrix();
      bulletHoleInst.setMatrixAt(idx, _holeDummy.matrix);
      bulletHoleInst.instanceMatrix.needsUpdate = true;
    }

    // Trigger a brief masonry dust puff & spark on the wall face
    const puff = wallDustPuffs[nextDustPuffIdx % MAX_WALL_DUST_PUFFS];
    nextDustPuffIdx += 1;
    puff.age = 0;
    puff.dur = isHeavy ? 0.58 : 0.34;
    puff.heavy = isHeavy;
    puff.baseX = localX;
    puff.baseY = localY;
    puff.baseZ = faceZ + 0.05;
    puff.group.position.set(localX, localY, faceZ + 0.05);
    puff.group.visible = true;
  };

  const registerGateSiegeDamage = (dmg: number) => {
    if (nanjingProgress < 0.35 || dmg <= 0) return;
    lastGateHitAge = 0;
    if (lastGateOpenCommand || gateBreachedTimer > 0) return;
    gateIntegrity = Math.max(0, gateIntegrity - dmg);
    registerWallImpact(NJ_X + Math.sin(impactSeed * 3.1) * 1.15, 1.3 + (impactSeed % 3) * 0.55, true);
    if (gateIntegrity <= 0) {
      // Zhonghua Gate crossbar shattered under heavy siege fire — swing gate leaves wide open!
      gateBreachedTimer = 15.0;
      for (let k = -1; k <= 1; k++) {
        registerWallImpact(NJ_X + k * 0.95, 1.6 + Math.abs(k) * 0.6, true);
      }
    }
  };

  // =========================================================================
  // PART F: PROGRESSIVE WAR-TORN BOMBARDMENT DAMAGE (南京城越炸越破爛系統)
  // 6 Structural Sectors, 48 Plaza/Road/Wall-top Craters, 22 Jagged Masonry
  // Breaches, 120 Shattered Rubble Blocks, 64 Live Flames & 56 Rising Smoke Plumes
  // =========================================================================
  type BombSectorKey =
    | 'westWall'
    | 'eastWall'
    | 'gateTower'
    | 'hqPalace'
    | 'westQuarter'
    | 'eastQuarter';

  const SECTOR_CENTERS: Record<BombSectorKey, [number, number]> = {
    westWall: [-11.8, 0.0],
    eastWall: [11.8, 0.0],
    gateTower: [0.0, -0.2],
    hqPalace: [0.0, -12.4],
    westQuarter: [-11.2, -16.5],
    eastQuarter: [11.2, -16.5],
  };

  const sectorDamage: Record<BombSectorKey, number> = {
    westWall: 0,
    eastWall: 0,
    gateTower: 0,
    hqPalace: 0,
    westQuarter: 0,
    eastQuarter: 0,
  };

  const MAX_PLAZA_CRATERS = 48;
  const MAX_WALL_BREACHES = 22;
  const MAX_RUIN_RUBBLE = 120;
  const MAX_NJ_FLAMES = 64;
  const MAX_NJ_SMOKE = 56;
  const MAX_FIRE_SITES = 24;

  const plazaCraterTex = createBombCraterTexture();
  customTextures.push(plazaCraterTex);

  const plazaCraterMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: plazaCraterTex,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
  );
  const craterPlaneGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
  craterPlaneGeo.rotateX(-Math.PI / 2);
  const plazaCraterInst = new THREE.InstancedMesh(craterPlaneGeo, plazaCraterMat, MAX_PLAZA_CRATERS);
  plazaCraterInst.frustumCulled = false;
  plazaCraterInst.renderOrder = 3;
  nanjingRoot.add(plazaCraterInst);

  const breachChunkGeo = trackGeo(new THREE.DodecahedronGeometry(0.68, 0));
  const breachMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x181513,
      roughness: 0.96,
      metalness: 0.04,
    }),
  );
  const wallBreachInst = new THREE.InstancedMesh(breachChunkGeo, breachMat, MAX_WALL_BREACHES);
  wallBreachInst.frustumCulled = false;
  wallBreachInst.castShadow = true;
  nanjingRoot.add(wallBreachInst);

  const rubbleGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.32, 0.44));
  const rubbleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4b4742,
      roughness: 0.94,
      metalness: 0.03,
    }),
  );
  const ruinRubbleInst = new THREE.InstancedMesh(rubbleGeo, rubbleMat, MAX_RUIN_RUBBLE);
  ruinRubbleInst.frustumCulled = false;
  ruinRubbleInst.castShadow = true;
  ruinRubbleInst.receiveShadow = true;
  nanjingRoot.add(ruinRubbleInst);

  const njFlameGeo = trackGeo(new THREE.ConeGeometry(0.34, 1.02, 5));
  const njFlameMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff7a22,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const njFlameInst = new THREE.InstancedMesh(njFlameGeo, njFlameMat, MAX_NJ_FLAMES);
  njFlameInst.frustumCulled = false;
  nanjingRoot.add(njFlameInst);

  const njSmokeGeo = trackGeo(new THREE.DodecahedronGeometry(0.56, 0));
  const njSmokeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x24211f,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    }),
  );
  const njSmokeInst = new THREE.InstancedMesh(njSmokeGeo, njSmokeMat, MAX_NJ_SMOKE);
  njSmokeInst.frustumCulled = false;
  nanjingRoot.add(njSmokeInst);

  let njFireLightIntensity = 0;
  let njFireLocalX = 0;
  let njFireLocalY = 5.2;
  let njFireLocalZ = -5.0;

  const MAX_HIST_BRICKS = 96;
  const MAX_HIST_TILES = 84;
  const MAX_HIST_TIMBERS = 44;
  const MAX_HIST_DRIFT_DEBRIS = 110;

  const histBrickGeo = trackGeo(new THREE.DodecahedronGeometry(0.27, 0));
  const histBrickMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x676158,
      roughness: 0.96,
      metalness: 0.02,
    }),
  );
  const histBrickInst = new THREE.InstancedMesh(histBrickGeo, histBrickMat, MAX_HIST_BRICKS);
  histBrickInst.frustumCulled = false;
  histBrickInst.castShadow = true;
  histBrickInst.receiveShadow = true;
  histBrickInst.visible = false;
  nanjingRoot.add(histBrickInst);

  const histTileGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.08, 0.34));
  const histTileMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x353e48,
      roughness: 0.88,
      metalness: 0.06,
    }),
  );
  const histTileInst = new THREE.InstancedMesh(histTileGeo, histTileMat, MAX_HIST_TILES);
  histTileInst.frustumCulled = false;
  histTileInst.castShadow = true;
  histTileInst.receiveShadow = true;
  histTileInst.visible = false;
  nanjingRoot.add(histTileInst);

  const histTimberGeo = trackGeo(new THREE.BoxGeometry(1.12, 0.14, 0.16));
  const histTimberMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2c1e15,
      roughness: 0.95,
      metalness: 0.02,
    }),
  );
  const histTimberInst = new THREE.InstancedMesh(histTimberGeo, histTimberMat, MAX_HIST_TIMBERS);
  histTimberInst.frustumCulled = false;
  histTimberInst.castShadow = true;
  histTimberInst.receiveShadow = true;
  histTimberInst.visible = false;
  nanjingRoot.add(histTimberInst);

  const histDriftGeo = trackGeo(new THREE.OctahedronGeometry(0.11, 0));
  const histDriftMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x8d8376,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    }),
  );
  const histDriftInst = new THREE.InstancedMesh(histDriftGeo, histDriftMat, MAX_HIST_DRIFT_DEBRIS);
  histDriftInst.frustumCulled = false;
  histDriftInst.visible = false;
  nanjingRoot.add(histDriftInst);

  const _ruinDummy = new THREE.Object3D();
  const _merlonDummy = new THREE.Object3D();
  const _flameDummy = new THREE.Object3D();
  const _smokeDummy = new THREE.Object3D();
  const _debrisDummy = new THREE.Object3D();
  const _tmpBaseCol = new THREE.Color();
  const _tmpSootCol = new THREE.Color();

  const hidePoolInstances = (inst: THREE.InstancedMesh, count: number) => {
    _ruinDummy.position.set(0, -140, 0);
    _ruinDummy.rotation.set(0, 0, 0);
    _ruinDummy.scale.setScalar(0.0001);
    _ruinDummy.updateMatrix();
    for (let i = 0; i < count; i++) {
      inst.setMatrixAt(i, _ruinDummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
  };
  hidePoolInstances(plazaCraterInst, MAX_PLAZA_CRATERS);
  hidePoolInstances(wallBreachInst, MAX_WALL_BREACHES);
  hidePoolInstances(ruinRubbleInst, MAX_RUIN_RUBBLE);
  hidePoolInstances(njFlameInst, MAX_NJ_FLAMES);
  hidePoolInstances(njSmokeInst, MAX_NJ_SMOKE);
  hidePoolInstances(histBrickInst, MAX_HIST_BRICKS);
  hidePoolInstances(histTileInst, MAX_HIST_TILES);
  hidePoolInstances(histTimberInst, MAX_HIST_TIMBERS);
  hidePoolInstances(histDriftInst, MAX_HIST_DRIFT_DEBRIS);

  interface HistDebrisParticle {
    x: number;
    y: number;
    z: number;
    fallRate: number;
    swayAmp: number;
    phase: number;
    spinSpeed: number;
    scale: number;
  }
  const histDriftParticles: HistDebrisParticle[] = [];
  let histDebrisSeed = 1;
  let lastHistIntegrityStep = -1;
  let wasBelowFiftyPct = false;
  const pickWeightedDamagedSector = (randVal: number): BombSectorKey => {
    const keys: BombSectorKey[] = [
      'westWall',
      'eastWall',
      'gateTower',
      'hqPalace',
      'westQuarter',
      'eastQuarter',
    ];
    let total = 0;
    for (let k = 0; k < keys.length; k++) {
      total += 0.12 + sectorDamage[keys[k]] * 1.4;
    }
    let acc = randVal * total;
    for (let k = 0; k < keys.length; k++) {
      acc -= 0.12 + sectorDamage[keys[k]] * 1.4;
      if (acc <= 0) return keys[k];
    }
    return 'gateTower';
  };
  const rebuildHistoricalDebrisField = (severity: number) => {
    let seed = (histDebrisSeed * 2654435761) >>> 0;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const activeBricks = Math.max(28, Math.round(MAX_HIST_BRICKS * (0.45 + severity * 0.55)));
    for (let i = 0; i < MAX_HIST_BRICKS; i++) {
      if (i >= activeBricks) {
        _debrisDummy.position.set(0, -140, 0);
        _debrisDummy.scale.setScalar(0.0001);
        _debrisDummy.updateMatrix();
        histBrickInst.setMatrixAt(i, _debrisDummy.matrix);
        continue;
      }
      const sec = pickWeightedDamagedSector(nextRand());
      const [cx, cz] = SECTOR_CENTERS[sec];
      const spreadX = sec === 'westWall' || sec === 'eastWall' ? 7.2 : 6.4;
      const spreadZ = sec === 'westWall' || sec === 'eastWall' ? 2.8 : 5.2;
      const rx = THREE.MathUtils.clamp(cx + (nextRand() * 2 - 1) * spreadX, -19.2, 19.2);
      const rz = THREE.MathUtils.clamp(cz + (nextRand() * 2 - 1) * spreadZ, -34.2, 4.8);
      const onWall = Math.abs(rz) < 1.35 && Math.abs(rx) > 2.25;
      const onHqTerrace = Math.abs(rx) <= 6.2 && rz <= -9.6 && rz >= -15.6;
      const ry = onWall ? 5.24 : onHqTerrace ? 0.68 : 0.14;
      _debrisDummy.position.set(rx, ry + nextRand() * 0.08, rz);
      _debrisDummy.rotation.set(nextRand() * 3.1, nextRand() * 6.28, nextRand() * 3.1);
      const s = 0.55 + nextRand() * 0.95;
      _debrisDummy.scale.set(s * (0.9 + nextRand() * 0.6), s * 0.68, s * (0.85 + nextRand() * 0.5));
      _debrisDummy.updateMatrix();
      histBrickInst.setMatrixAt(i, _debrisDummy.matrix);
    }
    histBrickInst.instanceMatrix.needsUpdate = true;

    const activeTiles = Math.max(24, Math.round(MAX_HIST_TILES * (0.45 + severity * 0.55)));
    for (let i = 0; i < MAX_HIST_TILES; i++) {
      if (i >= activeTiles) {
        _debrisDummy.position.set(0, -140, 0);
        _debrisDummy.scale.setScalar(0.0001);
        _debrisDummy.updateMatrix();
        histTileInst.setMatrixAt(i, _debrisDummy.matrix);
        continue;
      }
      const sec = nextRand() < 0.65 ? (nextRand() < 0.5 ? 'gateTower' : 'hqPalace') : pickWeightedDamagedSector(nextRand());
      const [cx, cz] = SECTOR_CENTERS[sec];
      const rx = THREE.MathUtils.clamp(cx + (nextRand() * 2 - 1) * 6.8, -19.0, 19.0);
      const rz = THREE.MathUtils.clamp(cz + (nextRand() * 2 - 1) * 6.5, -33.8, 4.4);
      const onWall = Math.abs(rz) < 1.35 && Math.abs(rx) > 2.25;
      const onHqTerrace = Math.abs(rx) <= 6.2 && rz <= -9.6 && rz >= -15.6;
      const ry = onWall ? 5.23 : onHqTerrace ? 0.66 : 0.12;
      _debrisDummy.position.set(rx, ry + nextRand() * 0.05, rz);
      _debrisDummy.rotation.set((nextRand() - 0.5) * 0.48, nextRand() * 6.28, (nextRand() - 0.5) * 0.48);
      const s = 0.72 + nextRand() * 0.85;
      _debrisDummy.scale.set(s, 0.8 + nextRand() * 0.5, s * (0.85 + nextRand() * 0.4));
      _debrisDummy.updateMatrix();
      histTileInst.setMatrixAt(i, _debrisDummy.matrix);
    }
    histTileInst.instanceMatrix.needsUpdate = true;

    const activeTimbers = Math.max(12, Math.round(MAX_HIST_TIMBERS * (0.42 + severity * 0.58)));
    for (let i = 0; i < MAX_HIST_TIMBERS; i++) {
      if (i >= activeTimbers) {
        _debrisDummy.position.set(0, -140, 0);
        _debrisDummy.scale.setScalar(0.0001);
        _debrisDummy.updateMatrix();
        histTimberInst.setMatrixAt(i, _debrisDummy.matrix);
        continue;
      }
      const sec = pickWeightedDamagedSector(nextRand());
      const [cx, cz] = SECTOR_CENTERS[sec];
      const rx = THREE.MathUtils.clamp(cx + (nextRand() * 2 - 1) * 6.5, -18.5, 18.5);
      const rz = THREE.MathUtils.clamp(cz + (nextRand() * 2 - 1) * 6.2, -33.5, 3.8);
      const onWall = Math.abs(rz) < 1.35 && Math.abs(rx) > 2.4;
      const onHqTerrace = Math.abs(rx) <= 6.2 && rz <= -9.6 && rz >= -15.6;
      const ry = onWall ? 5.34 : onHqTerrace ? 0.76 : 0.22;
      _debrisDummy.position.set(rx, ry + nextRand() * 0.16, rz);
      _debrisDummy.rotation.set((nextRand() - 0.5) * 0.85, nextRand() * 6.28, (nextRand() - 0.5) * 0.72);
      const lenScale = 0.65 + nextRand() * 0.85;
      _debrisDummy.scale.set(lenScale, 0.75 + nextRand() * 0.45, 0.75 + nextRand() * 0.45);
      _debrisDummy.updateMatrix();
      histTimberInst.setMatrixAt(i, _debrisDummy.matrix);
    }
    histTimberInst.instanceMatrix.needsUpdate = true;

    histDriftParticles.length = 0;
    for (let i = 0; i < MAX_HIST_DRIFT_DEBRIS; i++) {
      const sec = pickWeightedDamagedSector(nextRand());
      const [cx, cz] = SECTOR_CENTERS[sec];
      histDriftParticles.push({
        x: THREE.MathUtils.clamp(cx + (nextRand() * 2 - 1) * 7.8, -19.2, 19.2),
        y: 1.4 + nextRand() * 7.8,
        z: THREE.MathUtils.clamp(cz + (nextRand() * 2 - 1) * 7.2, -34.2, 4.8),
        fallRate: 0.45 + nextRand() * 1.15,
        swayAmp: 0.35 + nextRand() * 0.85,
        phase: nextRand() * Math.PI * 2,
        spinSpeed: 0.9 + nextRand() * 2.4,
        scale: 0.45 + nextRand() * 0.95,
      });
    }
  };

  const fireSites: Array<{
    x: number;
    y: number;
    z: number;
    intensity: number;
    phase: number;
    sector: BombSectorKey;
  }> = [];
  let njDmgVisualInit = false;
  const lastSectorDmg = [0, 0, 0, 0, 0, 0];

  // Record base colors of Nanjing's cloned materials so soot-charring is smooth and reversible
  const njCityBrickBase = cityBrickMat.color.clone();
  const njDarkStoneBase = darkCityStoneMat.color.clone();
  const njPlazaBase = njPlazaMat.color.clone();
  const njRoofBase = njRoofTileMat.color.clone();
  const njVermilionBase = njVermilionMat.color.clone();
  const njTimberBase = njTimberMat.color.clone();
  const njGoldBase = njGoldMat.color.clone();
  const njHqStoneBase = hqStoneWallMat.color.clone();
  const njHqTrimBase = hqTrimMat.color.clone();
  const njStallBase = stallAwningMat.color.clone();
  const tmRoofBase = tmRoofTileMat.color.clone();
  const tmRidgeGoldBase = tmRidgeGoldMat.color.clone();
  const tmVermWallBase = tmVermilionWallMat.color.clone();
  const tmVermColBase = tmVermilionColMat.color.clone();
  const tmMarbleBase = tmMarbleMat.color.clone();
  const tmMarbleCarvedBase = tmMarbleCarvedMat.color.clone();
  const tmCaihuaBase = tmCaihuaMat.color.clone();
  const tmDougongBase = tmDougongGoldMat.color.clone();
  const tmDoorCrimsonBase = tmDoorCrimsonMat.color.clone();
  const tmLatticeGoldBase = tmLatticeGoldMat.color.clone();

  let nextCraterIdx = 0;
  let nextBreachIdx = 0;
  let nextRubbleIdx = 0;
  let lastBombardAge = 99;
  let repairBoostTimer = 0;
  let merlonsDirty = true;
  let hadActiveFires = false;

  const getAverageDamage = () =>
    (sectorDamage.westWall +
      sectorDamage.eastWall +
      sectorDamage.gateTower +
      sectorDamage.hqPalace +
      sectorDamage.westQuarter +
      sectorDamage.eastQuarter) /
    6;

  const getCityIntegrity = () => Math.max(0, 1 - getAverageDamage());

  const getRuinedZoneCount = () => {
    let count = 0;
    if (sectorDamage.westWall >= 0.42) count += 1;
    if (sectorDamage.eastWall >= 0.42) count += 1;
    if (sectorDamage.gateTower >= 0.42) count += 1;
    if (sectorDamage.hqPalace >= 0.42) count += 1;
    if (sectorDamage.westQuarter >= 0.42) count += 1;
    if (sectorDamage.eastQuarter >= 0.42) count += 1;
    return count;
  };

  const registerBombImpact = (
    worldX: number,
    worldZ: number,
    blastRadius = 6.5,
    rawDamage = 0.24,
    isHeavy = true,
  ) => {
    if (nanjingProgress < 0.14) return;
    impactSeed += 1;

    const njWorldZ = NJ_GATE_Z + currentShiftZ;
    const lx = worldX - NJ_X;
    const lz = worldZ - njWorldZ;

    // Ignore distant hits outside Expanded Nanjing fortress footprint + approach road
    if (Math.abs(lx) > 25.5 || lz > 7.5 || lz < -39.5) return;

    lastBombardAge = 0;
    const clampedX = THREE.MathUtils.clamp(lx, -19.2, 19.2);
    const clampedZ = THREE.MathUtils.clamp(lz, -34.5, 5.2);

    // 1. Stamp persistent scorched crater on plaza, approach road, terrace, or Chengtai deck
    let craterY = 0.105;
    if (clampedZ >= -1.55 && clampedZ <= 3.65) {
      craterY = Math.abs(clampedX) < 2.1 ? 0.105 : 5.23; // Chengtai wall-top or central archway floor
    } else if (clampedZ > 3.65) {
      craterY = 0.085; // Approach flagstone road
    } else if (Math.abs(clampedX) <= 6.2 && clampedZ <= -9.6 && clampedZ >= -15.6) {
      craterY = 0.66; // Supreme HQ elevated terrace
    } else if (clampedZ <= -7.0 && clampedZ >= -17.0 && Math.abs(clampedX) <= 8.8) {
      craterY = 0.12; // HQ forecourt pad
    }
    const craterScale = (isHeavy ? 2.3 : 1.35) + Math.abs(Math.sin(impactSeed * 4.37)) * (isHeavy ? 1.85 : 0.9);
    const cIdx = nextCraterIdx % MAX_PLAZA_CRATERS;
    nextCraterIdx += 1;
    _ruinDummy.position.set(clampedX, craterY + (cIdx % 5) * 0.004, clampedZ);
    _ruinDummy.rotation.set(0, (impactSeed * 1.73) % (Math.PI * 2), 0);
    _ruinDummy.scale.set(craterScale, 1, craterScale);
    _ruinDummy.updateMatrix();
    plazaCraterInst.setMatrixAt(cIdx, _ruinDummy.matrix);
    plazaCraterInst.instanceMatrix.needsUpdate = true;

    // 2. Accumulate structural damage across the 6 Nanjing City sectors weighted by blast distance
    const sectors: BombSectorKey[] = [
      'westWall',
      'eastWall',
      'gateTower',
      'hqPalace',
      'westQuarter',
      'eastQuarter',
    ];
    let hitSector: BombSectorKey = 'gateTower';
    let bestWeight = 0;
    for (let s = 0; s < sectors.length; s++) {
      const key = sectors[s];
      const [sx, sz] = SECTOR_CENTERS[key];
      const dist = Math.hypot(clampedX - sx, clampedZ - sz);
      const effRange =
        key === 'westQuarter' || key === 'eastQuarter'
          ? Math.max(blastRadius + 11.5, 16.5)
          : Math.max(blastRadius + 5.5, 9.5);
      if (dist <= effRange) {
        const w = Math.max(0.15, 1 - dist / effRange);
        sectorDamage[key] = Math.min(1, sectorDamage[key] + rawDamage * w);
        if (w > bestWeight) {
          bestWeight = w;
          hitSector = key;
        }
      }
    }

    // 3. Shatter nearby front battlements (merlons) along the main curtain wall
    if (Math.abs(clampedZ) <= 5.5) {
      for (let m = 0; m < merlonSlots.length; m++) {
        const ms = merlonSlots[m];
        const mDist = Math.hypot(clampedX - ms.mx, clampedZ - ms.mz);
        if (mDist < blastRadius * 0.85) {
          const mDmg = rawDamage * (1.25 - mDist / (blastRadius * 0.95));
          if (mDmg > 0) {
            ms.damage = Math.min(1, ms.damage + mDmg);
            merlonsDirty = true;
          }
        }
      }
      registerWallImpact(worldX, 2.2 + Math.abs(Math.sin(impactSeed * 2.9)) * 3.1, isHeavy);
      if (Math.abs(clampedX) < 3.6) {
        registerGateSiegeDamage(rawDamage * 0.75);
      }
    }

    // 4. Add jagged dark parapet/masonry breach chunks when strikes hit walls or bastions
    if (isHeavy && (Math.abs(clampedZ - 1.15) <= 3.6 || clampedZ <= -32.8 || Math.abs(clampedX) >= 16.2)) {
      const bCount = 2;
      for (let b = 0; b < bCount; b++) {
        const bIdx = nextBreachIdx % MAX_WALL_BREACHES;
        nextBreachIdx += 1;
        const bx = THREE.MathUtils.clamp(
          clampedX + Math.sin(impactSeed * 3.1 + b * 2.4) * 1.4,
          -19.2,
          19.2,
        );
        const bz = Math.abs(clampedZ - 1.15) <= 3.6 ? 3.25 : clampedZ;
        const by = 4.92 + (b % 2) * 0.35;
        _ruinDummy.position.set(bx, by, bz);
        _ruinDummy.rotation.set(
          Math.sin(impactSeed + b) * 0.8,
          (impactSeed * 1.3 + b) % 6.28,
          Math.cos(impactSeed + b) * 0.8,
        );
        const bs = 0.75 + Math.abs(Math.cos(impactSeed * 2.7 + b)) * 0.65;
        _ruinDummy.scale.set(bs * 1.25, bs * 0.78, bs);
        _ruinDummy.updateMatrix();
        wallBreachInst.setMatrixAt(bIdx, _ruinDummy.matrix);
      }
      wallBreachInst.instanceMatrix.needsUpdate = true;
    }

    // 5. Scatter shattered brick & charred timber rubble piles around impact site
    const rubCount = isHeavy ? 6 : 3;
    for (let r = 0; r < rubCount; r++) {
      const rIdx = nextRubbleIdx % MAX_RUIN_RUBBLE;
      nextRubbleIdx += 1;
      const ang = (impactSeed * 2.39996 + r * 1.17) % (Math.PI * 2);
      const dist = 0.55 + ((r + (impactSeed % 3)) * 0.62);
      const rx = THREE.MathUtils.clamp(clampedX + Math.cos(ang) * dist, -19.2, 19.2);
      const rz = THREE.MathUtils.clamp(clampedZ + Math.sin(ang) * dist, -34.4, 4.8);
      const ry = rz >= -1.35 && rz <= 3.55 && Math.abs(rx) > 2.2 ? 5.26 : 0.16;
      _ruinDummy.position.set(rx, ry, rz);
      _ruinDummy.rotation.set(
        Math.sin(ang * 2.1) * 0.65,
        ang,
        Math.cos(ang * 1.7) * 0.65,
      );
      const rs = (isHeavy ? 0.85 : 0.6) + Math.abs(Math.sin(impactSeed + r * 1.9)) * 0.9;
      _ruinDummy.scale.set(rs * 1.1, rs * 0.85, rs);
      _ruinDummy.updateMatrix();
      ruinRubbleInst.setMatrixAt(rIdx, _ruinDummy.matrix);
    }
    ruinRubbleInst.instanceMatrix.needsUpdate = true;

    // 6. Ignite persistent smoldering fires & rising smoke columns at the impact site
    const fireY =
      clampedZ >= -1.45 && clampedZ <= 3.6 && Math.abs(clampedX) > 2.1
        ? 5.35
        : hitSector === 'hqPalace' && Math.abs(clampedX) < 5.4 && clampedZ < -10.0
          ? 5.2
          : hitSector === 'gateTower' && Math.abs(clampedX) < 9.5
            ? 8.5
            : 0.25;
    if (fireSites.length < MAX_FIRE_SITES) {
      fireSites.push({
        x: clampedX,
        y: fireY,
        z: clampedZ,
        intensity: isHeavy ? 1.0 : 0.72,
        phase: impactSeed * 1.37,
        sector: hitSector,
      });
    } else {
      const slot = fireSites[impactSeed % MAX_FIRE_SITES];
      slot.x = clampedX;
      slot.y = fireY;
      slot.z = clampedZ;
      slot.intensity = Math.max(slot.intensity, isHeavy ? 1.0 : 0.75);
      slot.sector = hitSector;
    }

    // Gently fray, pepper & weather nearby Nanjing City flags under artillery blast
    const njFlagEffRange = Math.max(blastRadius + 2.5, 7.6);
    for (let ft = 0; ft < njFlagTargets.length; ft++) {
      const target = njFlagTargets[ft];
      const fDist = Math.hypot(clampedX - target.lx, clampedZ - target.lz);
      if (fDist <= njFlagEffRange) {
        const w = Math.max(0.18, 1 - fDist / njFlagEffRange);
        const added = target.dmg.applyBlastDamage(rawDamage * (isHeavy ? 0.56 : 0.34) * w);
        if (added > 0.035) {
          njFlagScraps.spawnBurst(
            target.lx + 0.65,
            target.ly,
            target.lz,
            target.dmg.scrapColors,
            isHeavy ? 5 : 3,
          );
        }
      }
    }
  };

  const boostCityRepair = () => {
    repairBoostTimer = 18.0;
    nanjingBoostTimer = Math.max(nanjingBoostTimer, 14.0);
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
    fortifyActive: boolean,
    nanjingBuildActive: boolean,
    nanjingBoostNonce: number,
    isOnFire: boolean,
    nanjingForward = false,
    gateOpen = true,
    combatAlert = false,
    nightFlashlightOn = false,
    mealTimeActive = false,
  ) => {
    const dt = Math.min(Math.max(deltaSec, 0.001), 0.05);
    lastGateOpenCommand = gateOpen;
    lastGateHitAge += dt;
    lastBombardAge += dt;

    if (repairBoostTimer > 0) {
      repairBoostTimer = Math.max(0, repairBoostTimer - dt);
    }

    if (gateBreachedTimer > 0) {
      gateBreachedTimer = Math.max(0, gateBreachedTimer - dt);
      if (gateBreachedTimer === 0) {
        gateIntegrity = 0.65;
      }
    } else if (!gateOpen && lastGateHitAge > 4.0 && gateIntegrity < 1.0) {
      gateIntegrity = Math.min(1.0, gateIntegrity + dt * 0.025);
    }
    effectiveGateOpenState = gateOpen || gateBreachedTimer > 0;

    // Toggle & sweep night patrol flashlights on Nanjing Gate gunners, HQ guards & staff
    for (let f = 0; f < nanjingFlashlights.length; f++) {
      const fl = nanjingFlashlights[f];
      fl.visible = nightFlashlightOn;
      if (nightFlashlightOn) {
        fl.rotation.y = Math.sin(elapsedSec * 1.4 + f * 1.25) * 0.36;
      }
    }
    for (let g = 0; g < hqHonorGuards.length; g++) {
      const guard = hqHonorGuards[g];
      if (nightFlashlightOn) {
        guard.leftArm.rotation.x = -0.96;
        guard.leftArm.rotation.y = Math.sin(elapsedSec * 1.35 + g * 2.1) * 0.38;
        guard.leftForearm.rotation.x = -0.32;
      } else {
        guard.leftArm.rotation.x = 0;
        guard.leftArm.rotation.y = 0;
        guard.leftForearm.rotation.x = 0;
      }
    }

    // Smoothly drive Nanjing City wall-top fortress lamps & beacon lanterns (warm amber day glow -> bright flickering night rampart illumination)
    wallLampNightBlend = THREE.MathUtils.damp(wallLampNightBlend, nightFlashlightOn ? 1.0 : 0.0, 4.2, dt);
    const wlFlicker = 0.94 + Math.sin(elapsedSec * 5.8) * 0.04 + Math.sin(elapsedSec * 11.3 + 1.4) * 0.02;
    wallLampBulbMat.emissiveIntensity = THREE.MathUtils.lerp(0.95, 2.65, wallLampNightBlend) * wlFlicker;
    wallLampHaloMat.opacity = THREE.MathUtils.lerp(0.1, 0.58, wallLampNightBlend) * wlFlicker;
    wallLampPoolMat.opacity = THREE.MathUtils.lerp(0.0, 0.36, wallLampNightBlend) * wlFlicker;
    const wlPoolVisible = wallLampNightBlend > 0.02;
    wlPoolInst.visible = wlPoolVisible;
    const plIntensity = (wallLampNightBlend * 14.0) * wlFlicker;
    for (let pli = 0; pli < wallPointLights.length; pli++) {
      wallPointLights[pli].intensity = plIntensity;
    }

    // Smoothly swing Zhonghua City Gate leaves open (1.0) or closed (0.0) with timber crossbar latch
    const targetGateOpen = effectiveGateOpenState ? 1.0 : 0.0;
    gateOpenFactor = THREE.MathUtils.damp(gateOpenFactor, targetGateOpen, 4.8, dt);
    if (Math.abs(gateOpenFactor - targetGateOpen) < 0.004) {
      gateOpenFactor = targetGateOpen;
    }
    for (let g = 0; g < gateLeaves.length; g++) {
      const gl = gateLeaves[g];
      gl.leaf.rotation.y = -gl.side * (1.28 * gateOpenFactor);
    }
    const barLocked = gateOpenFactor < 0.18;
    gateLockBar.visible = barLocked;
    if (barLocked) {
      const barDrop = 1 - gateOpenFactor / 0.18;
      const shudder = lastGateHitAge < 0.28 ? Math.sin(elapsedSec * 55) * 0.05 : 0;
      gateLockBar.position.set(shudder, 1.55 + (1 - barDrop) * 0.45, 0.35);
    }

    // Smoothly shift Nanjing City forward into the cleared courtyard footprint when Siheyuan is hidden
    const targetShiftZ = nanjingForward ? NANJING_FORWARD_SHIFT_Z : 0;
    const prevShiftZ = currentShiftZ;
    if (!initialShiftApplied) {
      initialShiftApplied = true;
      currentShiftZ = targetShiftZ;
    } else if (Math.abs(targetShiftZ - currentShiftZ) > 0.005) {
      currentShiftZ = THREE.MathUtils.damp(currentShiftZ, targetShiftZ, 4.4, dt);
    } else {
      currentShiftZ = targetShiftZ;
    }
    nanjingRoot.position.z = NJ_GATE_Z + currentShiftZ;
    if (Math.abs(currentShiftZ - prevShiftZ) > 1e-6) {
      nanjingRoot.updateMatrixWorld(true);
    }
    for (let nIdx = 0; nIdx < gateLmgNests.length; nIdx++) {
      gateLmgNests[nIdx].z = NJ_GATE_Z + currentShiftZ + 3.22;
    }

    // Gentle sway on Tiananmen Gatehouse Palace Lanterns
    for (let li = 0; li < palaceLanterns.length; li++) {
      palaceLanterns[li].rotation.z = Math.sin(elapsedSec * 1.8 + li * 0.7) * 0.045;
      palaceLanterns[li].rotation.x = Math.cos(elapsedSec * 1.45 + li) * 0.03;
    }

    if (nanjingBoostNonce > lastBoostNonce) {
      lastBoostNonce = nanjingBoostNonce;
      nanjingBoostTimer = 14.0;
      repairBoostTimer = Math.max(repairBoostTimer, 14.0);
    }
    if (nanjingBoostTimer > 0) {
      nanjingBoostTimer = Math.max(0, nanjingBoostTimer - dt);
    }

    // 1. Advance Perimeter Defense Fortification (工匠加固防禦)
    if (fortifyActive && !isOnFire && fortifyProgress < 1) {
      fortifyProgress = Math.min(1, fortifyProgress + dt * 0.058); // ~17s full fortification
    }
    applyStageReveal(fTier1, fortifyProgress, 0.0, 0.4);
    applyStageReveal(fTier2, fortifyProgress, 0.35, 0.75);
    applyStageReveal(fTier3, fortifyProgress, 0.65, 1.0);

    const fortifyWorking = fortifyActive && !isOnFire && fortifyProgress < 1;
    for (let i = 0; i < fortifyWorkers.length; i++) {
      const w = fortifyWorkers[i];
      w.rig.root.visible = fortifyWorking;
      if (!fortifyWorking) continue;
      const sway = Math.sin(elapsedSec * 2.2 + w.phase) * 0.65;
      w.rig.root.position.set(w.baseX + sway, 0.02, w.baseZ);
      const hammer = Math.sin(elapsedSec * 8.5 + w.phase);
      w.rig.rightArm.rotation.x = -1.25 + hammer * 0.55;
      w.rig.rightForearm.rotation.x = -0.35 + hammer * 0.25;
      w.rig.leftArm.rotation.x = -0.55;
      w.rig.torso.rotation.x = 0.16 + Math.max(0, hammer) * 0.12;
      w.rig.leftLeg.rotation.x = -0.18;
      w.rig.rightLeg.rotation.x = 0.18;
    }

    // 2. Advance Progressive Construction of Nanjing City (慢慢修建南京城)
    if (nanjingBuildActive && !isOnFire && nanjingProgress < 1) {
      const buildRate = nanjingBoostTimer > 0 ? 0.14 : 0.024; // ~40s organic build, or ~7s when boosted!
      nanjingProgress = Math.min(1, nanjingProgress + dt * buildRate);
    }

    applyStageReveal(njStage1Walls, nanjingProgress, 0.0, 0.35);
    applyStageReveal(njStage2Battlements, nanjingProgress, 0.25, 0.62);
    applyStageReveal(njStage3TowerAndCity, nanjingProgress, 0.48, 0.92);

    // Mount the TWO Type 73 LMGs cleanly atop the city gate once walls reach 55%
    const lmgsBuilt = nanjingProgress >= 0.55;
    njStage4GateLmgs.visible = lmgsBuilt;
    if (lmgsBuilt) {
      const lmgT = THREE.MathUtils.clamp((nanjingProgress - 0.55) / 0.15, 0, 1);
      njStage4GateLmgs.scale.setScalar(0.4 + lmgT * 0.6);
    }

    // Hide timber construction scaffolding once Nanjing City is nearly complete
    njScaffolding.visible = nanjingProgress > 0.02 && nanjingProgress < 0.97;

    // 3. Sector Repair & Progressive Structural War-Torn Ruin State (南京城越炸越破爛)
    const repairSpeed =
      repairBoostTimer > 0
        ? 0.048
        : !combatAlert && lastBombardAge > 9.0
          ? 0.012
          : 0;
    if (repairSpeed > 0) {
      const keys: BombSectorKey[] = [
        'westWall',
        'eastWall',
        'gateTower',
        'hqPalace',
        'westQuarter',
        'eastQuarter',
      ];
      for (let k = 0; k < keys.length; k++) {
        const key = keys[k];
        if (sectorDamage[key] > 0) {
          sectorDamage[key] = Math.max(0, sectorDamage[key] - dt * repairSpeed);
        }
      }
      for (let m = 0; m < merlonSlots.length; m++) {
        if (merlonSlots[m].damage > 0) {
          merlonSlots[m].damage = Math.max(0, merlonSlots[m].damage - dt * repairSpeed * 1.25);
          merlonsDirty = true;
        }
      }
      for (let fs = fireSites.length - 1; fs >= 0; fs--) {
        fireSites[fs].intensity -= dt * repairSpeed * 1.8;
        if (fireSites[fs].intensity <= 0.04) {
          fireSites.splice(fs, 1);
        }
      }
    }

    const avgDmg = getAverageDamage();
    const towerDmg = sectorDamage.gateTower;
    const hqDmg = sectorDamage.hqPalace;
    const westWallDmg = sectorDamage.westWall;
    const eastWallDmg = sectorDamage.eastWall;
    const westQtrDmg = sectorDamage.westQuarter;
    const eastQtrDmg = sectorDamage.eastQuarter;

    const dmgChanged =
      !njDmgVisualInit ||
      Math.abs(westWallDmg - lastSectorDmg[0]) > 1e-4 ||
      Math.abs(eastWallDmg - lastSectorDmg[1]) > 1e-4 ||
      Math.abs(towerDmg - lastSectorDmg[2]) > 1e-4 ||
      Math.abs(hqDmg - lastSectorDmg[3]) > 1e-4 ||
      Math.abs(westQtrDmg - lastSectorDmg[4]) > 1e-4 ||
      Math.abs(eastQtrDmg - lastSectorDmg[5]) > 1e-4;

    if (dmgChanged) {
      njDmgVisualInit = true;
      lastSectorDmg[0] = westWallDmg;
      lastSectorDmg[1] = eastWallDmg;
      lastSectorDmg[2] = towerDmg;
      lastSectorDmg[3] = hqDmg;
      lastSectorDmg[4] = westQtrDmg;
      lastSectorDmg[5] = eastQtrDmg;

      // Char & scorch Nanjing masonry, glazed tiles, timber, and marble proportionally to accumulated bomb damage
      const sootWall = Math.min(0.76, avgDmg * 0.85);
      const sootWood = Math.min(0.82, avgDmg * 0.9);
      const charMat = (mat: { color: THREE.Color }, base: THREE.Color, targetHex: number, amt: number) => {
        _tmpBaseCol.copy(base);
        _tmpSootCol.setHex(targetHex);
        mat.color.copy(_tmpBaseCol).lerp(_tmpSootCol, amt);
      };
      charMat(cityBrickMat, njCityBrickBase, 0x1e1b18, sootWall);
      charMat(darkCityStoneMat, njDarkStoneBase, 0x161412, sootWall);
      charMat(njPlazaMat, njPlazaBase, 0x26221e, sootWall * 0.85);
      charMat(njRoofTileMat, njRoofBase, 0x181716, Math.min(0.82, (towerDmg + hqDmg) * 0.48));
      charMat(njVermilionMat, njVermilionBase, 0x2a120d, sootWood);
      charMat(njTimberMat, njTimberBase, 0x171310, sootWood);
      charMat(njGoldMat, njGoldBase, 0x4b3b1c, sootWall * 0.72);
      charMat(hqStoneWallMat, njHqStoneBase, 0x2f2b27, Math.min(0.78, hqDmg * 0.85));
      charMat(hqTrimMat, njHqTrimBase, 0x28120e, Math.min(0.8, hqDmg * 0.88));
      charMat(stallAwningMat, njStallBase, 0x231715, Math.min(0.82, westQtrDmg * 0.9));
      charMat(tmRoofTileMat, tmRoofBase, 0x3b2c10, Math.min(0.78, towerDmg * 0.82));
      charMat(tmRidgeGoldMat, tmRidgeGoldBase, 0x4a3914, Math.min(0.72, towerDmg * 0.74));
      charMat(tmVermilionWallMat, tmVermWallBase, 0x28100c, sootWall * 0.82);
      charMat(tmVermilionColMat, tmVermColBase, 0x260e0a, Math.min(0.82, towerDmg * 0.85));
      charMat(tmMarbleMat, tmMarbleBase, 0x5c5850, sootWall * 0.76);
      charMat(tmMarbleCarvedMat, tmMarbleCarvedBase, 0x4f4b44, sootWall * 0.78);
      charMat(tmCaihuaMat, tmCaihuaBase, 0x2a2724, Math.min(0.78, towerDmg * 0.82));
      charMat(tmDougongGoldMat, tmDougongBase, 0x14201c, Math.min(0.76, towerDmg * 0.8));
      charMat(tmDoorCrimsonMat, tmDoorCrimsonBase, 0x200a08, sootWood * 0.75);
      charMat(tmLatticeGoldMat, tmLatticeGoldBase, 0x3d3324, Math.min(0.78, towerDmg * 0.8));
    }

    // Update destructible merlon battlements & copings (tilt, crack, or shatter cleanly under shelling)
    if (merlonsDirty) {
      merlonsDirty = false;
      for (let m = 0; m < merlonSlots.length; m++) {
        const ms = merlonSlots[m];
        if (ms.damage >= 0.82) {
          _merlonDummy.position.set(ms.mx, -40, ms.mz);
          _merlonDummy.scale.setScalar(0.001);
          _merlonDummy.updateMatrix();
          merlonInst.setMatrixAt(m, _merlonDummy.matrix);
          copingInst.setMatrixAt(m, _merlonDummy.matrix);
        } else {
          const drop = ms.damage * 0.34;
          const tiltZ = ms.damage * ms.tiltSeed * 0.32;
          const tiltX = ms.damage * (ms.tiltSeed > 0 ? 0.28 : -0.22);
          _merlonDummy.position.set(ms.mx, ms.my - drop, ms.mz);
          _merlonDummy.rotation.set(tiltX, 0, tiltZ);
          _merlonDummy.scale.set(1, Math.max(0.42, 1 - ms.damage * 0.58), 1);
          _merlonDummy.updateMatrix();
          merlonInst.setMatrixAt(m, _merlonDummy.matrix);

          if (ms.damage > 0.55) {
            _merlonDummy.position.set(ms.mx, -40, ms.mz);
            _merlonDummy.scale.setScalar(0.001);
          } else {
            _merlonDummy.position.set(ms.mx, 6.1 - drop, ms.mz);
            _merlonDummy.rotation.set(tiltX * 1.15, 0, tiltZ * 1.2);
            _merlonDummy.scale.setScalar(1);
          }
          _merlonDummy.updateMatrix();
          copingInst.setMatrixAt(m, _merlonDummy.matrix);
        }
      }
      merlonInst.instanceMatrix.needsUpdate = true;
      copingInst.instanceMatrix.needsUpdate = true;
    }

    // Deform & sink structural ruin transforms only when sectorDamage changed
    if (dmgChanged) {
      for (let b = 0; b < wallBastions.length; b++) {
        const wb = wallBastions[b];
        const wDmg = wb.side < 0 ? westWallDmg : eastWallDmg;
        const bScaleY = Math.max(0.68, 1 - wDmg * (wb.isCorner ? 0.28 : 0.22));
        wb.mesh.scale.set(1, bScaleY, 1);
        wb.mesh.position.y = wb.baseY * bScaleY;
        wb.mesh.rotation.z = wb.side * -wDmg * (wb.isCorner ? 0.085 : 0.06);
        wb.mesh.rotation.x = wDmg * 0.045;
      }
      for (let bf = 0; bf < njBastionFlagPivots.length; bf++) {
        const bfp = njBastionFlagPivots[bf];
        const wDmg = bfp.side < 0 ? westWallDmg : eastWallDmg;
        const bScaleY = Math.max(0.68, 1 - wDmg * 0.22);
        bfp.pivot.position.y = 4.86 * bScaleY;
        bfp.pivot.rotation.z = bfp.side * -wDmg * 0.08;
        bfp.pivot.rotation.x = wDmg * 0.06;
      }
      for (let wf = 0; wf < njWallAngledFlags.length; wf++) {
        const wfp = njWallAngledFlags[wf];
        const wDmg = wfp.side < 0 ? westWallDmg : eastWallDmg;
        const bScaleY = Math.max(0.68, 1 - wDmg * 0.22);
        wfp.mount.position.y = wfp.baseY * bScaleY;
        wfp.mount.rotation.z = wfp.side * -wDmg * 0.07;
      }

      // Progressively wreck Tiananmen-style Gatehouse Pavilion (城樓傾頹、重簷琉璃瓦頂歪斜、屋瓦炸洞、牌匾傾斜、紅柱折斷、旗桿彎折)
      towerBase.position.set(towerDmg * 0.16, 5.2 - towerDmg * 0.48, 0.28 - towerDmg * 0.08);
      towerBase.rotation.set(towerDmg * 0.065, 0, -towerDmg * 0.075);
      lowerRoofGroup.position.set(0, -towerDmg * 0.36, 0);
      lowerRoofGroup.rotation.set(towerDmg * 0.11, 0, towerDmg * 0.085);
      upperRoofGroup.position.set(towerDmg * 0.12, -towerDmg * 0.56, 0);
      upperRoofGroup.rotation.set(-towerDmg * 0.09, 0, -towerDmg * 0.11);
      ridgeGroup.position.set(towerDmg * 0.14, -towerDmg * 0.62, 0);
      ridgeGroup.rotation.set(0, 0, -towerDmg * 0.12);
      mainPlaque.position.set(towerDmg * 0.08, 6.48 - towerDmg * 0.28, 1.06);
      mainPlaque.rotation.set(0.12 + towerDmg * 0.14, 0, towerDmg * 0.24);
      subPlaque.position.set(0, 4.35 - towerDmg * 0.22, subPlaqueZ);
      subPlaque.rotation.set(-slopeTilt + towerDmg * 0.09, 0, -towerDmg * 0.19);
      njFlagpolePivot.position.set(0, 11.6 - towerDmg * 0.45, 0);
      njFlagpolePivot.rotation.set(towerDmg * 0.26, 0, -towerDmg * 0.34);

      for (let i = 0; i < towerRoofBreaches.length; i++) {
        const br = towerRoofBreaches[i];
        br.mesh.visible = towerDmg >= br.threshold;
      }
      for (let i = 0; i < towerPillars.length; i++) {
        const p = towerPillars[i];
        const thresh = 0.28 + (i % 6) * 0.12;
        if (towerDmg > thresh) {
          const snap = Math.min(1, (towerDmg - thresh) / 0.45);
          p.mesh.rotation.z = p.sideSign * snap * 0.24;
          p.mesh.rotation.x = ((i % 2 === 0 ? 1 : -1) * snap) * 0.16;
          p.mesh.scale.y = Math.max(0.55, 1 - snap * 0.38);
          p.mesh.position.y = p.baseY - snap * (p.isUpper ? 0.22 : 0.42);
        } else {
          p.mesh.rotation.set(0, 0, 0);
          p.mesh.scale.y = 1;
          p.mesh.position.y = p.baseY;
        }
      }

      // Progressively batter Supreme Headquarters Palace & Radio Mast (總司令部中彈傾毀、窗戶熄滅、無線電塔彎折)
      hqBuilding.position.set(-hqDmg * 0.15, 0.08 - hqDmg * 0.35, -12.6);
      hqBuilding.rotation.set(hqDmg * 0.045, 0, hqDmg * 0.055);
      hqLowerRoof.position.set(0, 5.72 - hqDmg * 0.52, 0.12);
      hqLowerRoof.rotation.set(hqDmg * 0.12, 0, -hqDmg * 0.11);
      hqUpperRoof.position.set(-hqDmg * 0.15, 6.72 - hqDmg * 0.75, -0.15);
      hqUpperRoof.rotation.set(-hqDmg * 0.1, 0, hqDmg * 0.16);
      hqRidge.position.set(-hqDmg * 0.15, 7.52 - hqDmg * 0.82, -0.15);
      hqRidge.rotation.set(0, 0, hqDmg * 0.18);
      hqMainPlaque.position.set(0, 3.52 - hqDmg * 0.24, 2.82);
      hqMainPlaque.rotation.set(hqDmg * 0.12, 0, -hqDmg * 0.22);
      hqTopBanner.position.set(0, 5.86 - hqDmg * 0.48, 3.24);
      hqTopBanner.rotation.set(hqDmg * 0.22, 0, hqDmg * 0.17);
      radioTower.rotation.set(hqDmg * 0.18, 0, -hqDmg * 0.42);
      radioTower.position.y = 0.08 - hqDmg * 0.22;

      for (let i = 0; i < hqRoofBreaches.length; i++) {
        const br = hqRoofBreaches[i];
        br.mesh.visible = hqDmg >= br.threshold;
      }
      for (let i = 0; i < hqPillars.length; i++) {
        const p = hqPillars[i];
        const thresh = 0.26 + (i % 3) * 0.16;
        if (hqDmg > thresh) {
          const snap = Math.min(1, (hqDmg - thresh) / 0.45);
          p.mesh.rotation.z = (p.baseX < 0 ? -1 : 1) * snap * 0.22;
          p.mesh.rotation.x = snap * 0.15;
          p.mesh.scale.y = Math.max(0.58, 1 - snap * 0.35);
          p.mesh.position.y = p.baseY - snap * 0.38;
        } else {
          p.mesh.rotation.set(0, 0, 0);
          p.mesh.scale.y = 1;
          p.mesh.position.y = p.baseY;
        }
      }

      // Collapse inner-city Tea & Noodle Stall, Outdoor Field Kitchen Shed & Soldier Barracks under sector bombing
      stallGroup.position.set(-13.4, 0.08 - westQtrDmg * 0.32, -6.2);
      stallGroup.rotation.set(westQtrDmg * 0.24, 0, -westQtrDmg * 0.36);
      messShedGroup.position.set(-12.35, -westQtrDmg * 0.28, -12.75);
      messShedGroup.rotation.set(westQtrDmg * 0.14, 0, -westQtrDmg * 0.22);
      for (let bIdx = 0; bIdx < soldierBarracksHouses.length; bIdx++) {
        const bh = soldierBarracksHouses[bIdx];
        const qDmg = bh.side < 0 ? westQtrDmg : eastQtrDmg;
        bh.group.position.set(bh.baseX, 0.08 - qDmg * 0.18, bh.baseZ);
        bh.roof.position.set(0, 3.68 - qDmg * 0.24, 0.08);
        bh.roof.rotation.set(qDmg * 0.08, 0, bh.side * -qDmg * 0.12);
        bh.ridge.position.set(0, 4.38 - qDmg * 0.26, 0.08);
        bh.ridge.rotation.z = bh.side * -qDmg * 0.13;
      }
      guardBoothGroup.position.set(-4.2, 0.08 - westQtrDmg * 0.14, -17.6);
    }

    // Dim & sputter Supreme HQ window lights as palace takes heavy damage
    if (dmgChanged || hqDmg > 0.35) {
      const winFlicker = hqDmg > 0.35 ? 0.55 + Math.sin(elapsedSec * 19.0) * 0.45 : 1;
      hqWindowGlowMat.emissiveIntensity = Math.max(0.05, (1.05 - hqDmg * 0.95) * winFlicker);
    }

    // Animate 3 Bustling Outdoor Field Chefs actively stir-frying, chopping, ladling soup & serving rice
    const cookingActive = !isOnFire && westQtrDmg < 0.78;
    mealWallRiflesGroup.visible = mealTimeActive && !isOnFire && westQtrDmg < 0.85;
    fieldChefRig.root.visible = cookingActive;
    prepChefRig.root.visible = cookingActive;
    serverChefRig.root.visible = cookingActive;
    steamInst.visible = cookingActive;
    cookSparkInst.visible = cookingActive;
    stoveGlowHalo.visible = cookingActive;
    stove2GlowHalo.visible = cookingActive;
    stoveGlowMat.opacity = cookingActive ? 0.38 + Math.sin(elapsedSec * 13.4) * 0.14 : 0;
    messEmberMat.emissiveIntensity = cookingActive ? 1.35 + Math.sin(elapsedSec * 11.8) * 0.38 : 0.1;
    if (cookingActive) {
      // Chef 1: Vigorous Wok Toss & Banter with Neighbors
      const stir = Math.sin(elapsedSec * 6.4);
      const scoop = Math.cos(elapsedSec * 6.4);
      const wokHop = Math.max(0, Math.sin(elapsedSec * 3.1));
      fieldChefRig.torso.rotation.x = 0.2 + stir * 0.06;
      fieldChefRig.torso.rotation.y = Math.sin(elapsedSec * 1.4) * 0.14;
      fieldChefRig.head.rotation.set(0.22 + Math.sin(elapsedSec * 1.9) * 0.08, Math.sin(elapsedSec * 0.9) * 0.22, 0);
      fieldChefRig.rightArm.rotation.set(-1.14 + stir * 0.24, -0.15 + scoop * 0.24, -0.14);
      fieldChefRig.rightForearm.rotation.set(-0.58 + scoop * 0.28, 0, 0);
      fieldChefRig.leftArm.rotation.set(-0.82 - wokHop * 0.22, 0.18, 0.12);
      fieldChefRig.leftForearm.rotation.x = -0.54 - wokHop * 0.18;

      // Chef 2: Crisp Rhythmic Vegetable/Meat Cleaver Chopping + Calling Out
      const chopFast = Math.sin(elapsedSec * 13.5);
      const chopBounce = Math.abs(Math.sin(elapsedSec * 6.75));
      prepChefRig.torso.rotation.x = 0.24 + chopBounce * 0.05;
      prepChefRig.torso.rotation.y = Math.sin(elapsedSec * 1.1 + 1.2) * 0.12;
      prepChefRig.head.rotation.set(0.26 + Math.sin(elapsedSec * 2.4) * 0.07, Math.sin(elapsedSec * 1.3 + 2.0) * 0.28, 0);
      prepChefRig.rightArm.rotation.set(-0.88 + chopFast * 0.34, -0.06, -0.08);
      prepChefRig.rightForearm.rotation.set(-0.56 + chopFast * 0.38, 0, 0);
      prepChefRig.leftArm.rotation.set(-0.74, 0.22, 0.15);
      prepChefRig.leftForearm.rotation.x = -0.48;

      // Chef 3: Shuttling back and forth between Stove 2 (Soup Pot) & Mess Shed Rice/Soup Tubs!
      const shuttleCycle = (elapsedSec * 0.22) % 1;
      let sx = stoveX - 0.9;
      let sz = stove2Z;
      let syaw = Math.PI / 2;
      let sWalking = false;
      if (shuttleCycle < 0.28) {
        // Simmering & stirring big broth cauldron at Stove 2
        sx = stoveX - 0.9;
        sz = stove2Z;
        syaw = Math.PI / 2;
      } else if (shuttleCycle < 0.48) {
        // Hurrying over to the open-air shed rice & soup tubs
        const u = (shuttleCycle - 0.28) / 0.2;
        const sm = u * u * (3 - 2 * u);
        sx = THREE.MathUtils.lerp(stoveX - 0.9, -9.4, sm);
        sz = THREE.MathUtils.lerp(stove2Z, -12.85, sm);
        syaw = Math.atan2(-9.4 - (stoveX - 0.9), -12.85 - stove2Z);
        sWalking = true;
      } else if (shuttleCycle < 0.78) {
        // Bustling around rice/soup tubs, ladling & calling soldiers to eat
        sx = -9.4;
        sz = -12.85 + Math.sin(elapsedSec * 2.4) * 0.35;
        syaw = -Math.PI * 0.55 + Math.sin(elapsedSec * 1.7) * 0.25;
      } else {
        // Hurrying back to Stove 2 for another pot check
        const u = (shuttleCycle - 0.78) / 0.22;
        const sm = u * u * (3 - 2 * u);
        sx = THREE.MathUtils.lerp(-9.4, stoveX - 0.9, sm);
        sz = THREE.MathUtils.lerp(-12.85, stove2Z, sm);
        syaw = Math.atan2((stoveX - 0.9) - -9.4, stove2Z - -12.85);
        sWalking = true;
      }
      serverChefRig.root.position.set(sx, 0, sz);
      serverChefRig.root.rotation.y = syaw;
      if (sWalking) {
        const step = Math.sin(elapsedSec * 8.4) * 0.44;
        serverChefRig.leftLeg.rotation.x = step;
        serverChefRig.rightLeg.rotation.x = -step;
        serverChefRig.hips.position.y = 0.84 + Math.abs(Math.sin(elapsedSec * 8.4)) * 0.03;
        serverChefRig.torso.rotation.x = 0.09;
        serverChefRig.rightArm.rotation.set(-0.62, -0.1, -0.08);
        serverChefRig.leftArm.rotation.set(-0.76, 0.14, 0.1);
      } else {
        const ladleStir = Math.sin(elapsedSec * 5.1);
        serverChefRig.leftLeg.rotation.x = 0;
        serverChefRig.rightLeg.rotation.x = 0;
        serverChefRig.hips.position.y = 0.84;
        serverChefRig.torso.rotation.x = 0.2 + ladleStir * 0.05;
        serverChefRig.head.rotation.set(0.14, Math.sin(elapsedSec * 2.2) * 0.26, 0);
        serverChefRig.rightArm.rotation.set(-1.05 + ladleStir * 0.24, Math.cos(elapsedSec * 5.1) * 0.22, -0.12);
        serverChefRig.rightForearm.rotation.x = -0.52 + Math.cos(elapsedSec * 5.1) * 0.2;
        serverChefRig.leftArm.rotation.set(-0.84, 0.18, 0.12);
      }

      // Update rich billowing steam across Wok, Steamer, Soup Cauldron, Rice/Soup Tubs & both Chimneys
      for (let si = 0; si < MAX_STEAM_PUFFS; si++) {
        const src = si % 6; // 0: Wok, 1: Steamer, 2: Stove2 Soup Pot, 3: Shed Tubs, 4: Chimney1, 5: Chimney2
        const cyc = (elapsedSec * (0.36 + (si % 3) * 0.08) + si * 0.13) % 1;
        let bx = stoveX - 0.12;
        let by = 1.05;
        let bz = stoveZ + 0.24;
        let rise = 1.75;
        if (src === 1) {
          bx = stoveX - 0.06;
          by = 1.48;
          bz = stoveZ - 0.38;
          rise = 1.6;
        } else if (src === 2) {
          bx = stoveX - 0.08;
          by = 1.02;
          bz = stove2Z;
          rise = 1.85;
        } else if (src === 3) {
          bx = -9.93;
          by = 0.62;
          bz = si % 2 === 0 ? -12.47 : -13.2;
          rise = 1.25;
        } else if (src === 4) {
          bx = stoveX + 0.62;
          by = 3.05;
          bz = stoveZ - 0.44;
          rise = 2.6;
        } else if (src === 5) {
          bx = stoveX + 0.48;
          by = 2.86;
          bz = stove2Z - 0.36;
          rise = 2.4;
        }
        const driftX = Math.sin(elapsedSec * 1.15 + si * 1.4) * (0.12 + cyc * 0.38);
        const driftZ = Math.cos(elapsedSec * 0.95 + si * 1.1) * (0.09 + cyc * 0.3);
        const pScale = (0.48 + cyc * 1.2) * (1 - cyc * 0.65);
        _steamDummy.position.set(bx + driftX, by + cyc * rise, bz + driftZ);
        _steamDummy.scale.setScalar(Math.max(0.02, pScale));
        _steamDummy.updateMatrix();
        steamInst.setMatrixAt(si, _steamDummy.matrix);
      }
      steamInst.instanceMatrix.needsUpdate = true;

      // Update sizzling wok-fire sparks & floating embers from both brick stoves
      for (let ki = 0; ki < MAX_COOK_SPARKS; ki++) {
        const kCyc = (elapsedSec * (0.95 + (ki % 4) * 0.24) + ki * 0.19) % 1;
        const onStove2 = ki % 3 === 0;
        const sx = (ki % 2 === 0 ? stoveX - 0.12 : stoveX - 0.66) + Math.sin(ki * 2.7 + elapsedSec * 4.5) * 0.24;
        const sz = (onStove2 ? stove2Z : stoveZ + 0.22) + Math.cos(ki * 3.1 + elapsedSec * 3.8) * 0.24;
        const sy = (ki % 2 === 0 ? 0.98 : 0.22) + kCyc * 1.15;
        const spScale = Math.max(0.01, (1 - kCyc) * 0.95);
        _steamDummy.position.set(sx, sy, sz);
        _steamDummy.scale.setScalar(spScale);
        _steamDummy.updateMatrix();
        cookSparkInst.setMatrixAt(ki, _steamDummy.matrix);
      }
      cookSparkInst.instanceMatrix.needsUpdate = true;
    }

    // Animate 1st Company Barracks Rear Kitchen cook & billowing cooking steam
    const rkActive = !isOnFire && westQtrDmg < 0.8 && nanjingProgress >= 0.48;
    rkChefRig.root.visible = rkActive;
    rkSteamInst.visible = rkActive;
    rkEmberMat.emissiveIntensity = rkActive ? 1.38 + Math.sin(elapsedSec * 12.2) * 0.36 : 0.1;
    if (rkActive) {
      const rkStir = Math.sin(elapsedSec * 5.8 + 0.7);
      const rkTurn = Math.sin(elapsedSec * 0.65);
      rkChefRig.root.rotation.y = rkTurn > -0.35 ? Math.PI / 2 + rkTurn * 0.2 : -Math.PI / 2;
      rkChefRig.torso.rotation.x = 0.18 + rkStir * 0.05;
      rkChefRig.head.rotation.set(0.18, Math.sin(elapsedSec * 1.4) * 0.22, 0);
      rkChefRig.rightArm.rotation.set(-1.12 + rkStir * 0.22, Math.cos(elapsedSec * 5.8) * 0.18, -0.1);
      rkChefRig.rightForearm.rotation.x = -0.52 + Math.cos(elapsedSec * 5.8) * 0.22;
      rkChefRig.leftArm.rotation.set(-0.78, 0.16, 0.12);
      rkChefRig.leftForearm.rotation.x = -0.45;

      for (let rsi = 0; rsi < MAX_RK_STEAM; rsi++) {
        const rSrc = rsi % 4; // 0: Wok, 1: 3-tier Steamer, 2: Chimney N, 3: Chimney S
        const cyc = (elapsedSec * (0.4 + (rsi % 3) * 0.07) + rsi * 0.17) % 1;
        let rx = rkHearthX - 0.06;
        let ry = 1.24;
        let rz = rkHearthZ + 0.58;
        let rise = 1.55;
        if (rSrc === 1) {
          ry = 1.72;
          rz = rkHearthZ - 0.58;
          rise = 1.5;
        } else if (rSrc === 2) {
          rx = rkHearthX + 0.36;
          ry = 3.92;
          rz = rkHearthZ - 0.78;
          rise = 2.1;
        } else if (rSrc === 3) {
          rx = rkHearthX + 0.36;
          ry = 3.92;
          rz = rkHearthZ + 0.78;
          rise = 2.1;
        }
        const dX = Math.sin(elapsedSec * 1.05 + rsi * 1.5) * (0.09 + cyc * 0.3);
        const dZ = Math.cos(elapsedSec * 0.88 + rsi * 1.2) * (0.07 + cyc * 0.26);
        const sc = (0.42 + cyc * 1.05) * (1 - cyc * 0.62);
        _rkSteamDummy.position.set(rx + dX, ry + cyc * rise, rz + dZ);
        _rkSteamDummy.scale.setScalar(Math.max(0.02, sc));
        _rkSteamDummy.updateMatrix();
        rkSteamInst.setMatrixAt(rsi, _rkSteamDummy.matrix);
      }
      rkSteamInst.instanceMatrix.needsUpdate = true;
    }

    // Verlet Cloth physics on Nanjing City Gatehouse & Supreme Headquarters KMT Flags (pinned cleanly to flagpoles)
    const njFlagMendRate = lastBombardAge > 3.0 ? 0.01 : 0.001;
    for (let ft = 0; ft < njFlagTargets.length; ft++) {
      njFlagTargets[ft].dmg.heal(njFlagMendRate * dt);
      njFlagTargets[ft].dmg.stepImpulse(dt);
    }
    const njMainDmg = njFlagDmg.getDamage();
    const njMainImp = njFlagDmg.getRipImpulse();
    updateHoistedFlagWave(njFlagMesh, njFlagCloth, elapsedSec, 0.6, {
      dt,
      windSpeed: 5.8 + njMainDmg * 1.1 + njMainImp * 4.2,
      amplitude: 0.135 + njMainDmg * 0.025 + njMainImp * 0.06,
      swayAmp: 0.1 + towerDmg * 0.05 + njMainDmg * 0.025 + njMainImp * 0.05,
      droop: Math.max(towerDmg * 0.24, njMainDmg * 0.16),
    });
    for (let bf = 0; bf < njBastionFlagPivots.length; bf++) {
      const bfp = njBastionFlagPivots[bf];
      const wDmg = bfp.side < 0 ? westWallDmg : eastWallDmg;
      const bTear = bfp.dmg.getDamage();
      const bImp = bfp.dmg.getRipImpulse();
      updateHoistedFlagWave(bfp.mesh, bfp.cloth, elapsedSec, 1.3 + bf * 0.9, {
        dt,
        windSpeed: 5.6 + bTear * 1.1 + bImp * 4.0,
        amplitude: 0.13 + bTear * 0.025 + bImp * 0.055,
        swayAmp: 0.095 + bTear * 0.025 + bImp * 0.05,
        droop: Math.max(wDmg * 0.22, bTear * 0.16),
      });
    }
    for (let wf = 0; wf < njWallAngledFlags.length; wf++) {
      const wfp = njWallAngledFlags[wf];
      const wDmg = wfp.side < 0 ? westWallDmg : eastWallDmg;
      const wfTear = wfp.dmg.getDamage();
      const wfImp = wfp.dmg.getRipImpulse();
      updateHoistedFlagWave(wfp.mesh, wfp.cloth, elapsedSec, 2.2 + wf * 0.67, {
        dt,
        baseYaw: wfp.baseYaw,
        poleTilt: WALL_FLAG_TILT,
        windSpeed: 5.5 + wfTear * 1.1 + wfImp * 4.0,
        amplitude: 0.13 + wfTear * 0.025 + wfImp * 0.055,
        swayAmp: 0.09 + wfTear * 0.025 + wfImp * 0.05,
        droop: Math.max(wDmg * 0.2, wfTear * 0.16),
      });
    }
    for (let f = 0; f < hqFlagMeshes.length; f++) {
      const hTear = hqFlagDmgs[f].getDamage();
      const hImp = hqFlagDmgs[f].getRipImpulse();
      updateHoistedFlagWave(hqFlagMeshes[f], hqFlagCloths[f], elapsedSec, f * 1.1, {
        dt,
        windSpeed: 5.3 + hTear * 1.0 + hImp * 3.8,
        amplitude: 0.125 + hTear * 0.025 + hImp * 0.055,
        swayAmp: 0.09 + hTear * 0.022 + hImp * 0.045,
        droop: Math.max(hqDmg * 0.22, hTear * 0.16),
      });
      hqFlagMeshes[f].rotation.z = -hqDmg * 0.18 - hTear * 0.06;
    }
    njFlagScraps.update(dt, elapsedSec);

    // Pulse Supreme HQ Military Radio Tower Beacon (sputtering when HQ is heavily damaged)
    const beaconAlive = hqDmg < 0.78 || Math.sin(elapsedSec * 23) > 0.55;
    hqBeaconMat.emissiveIntensity = beaconAlive
      ? (0.8 + Math.max(0, Math.sin(elapsedSec * 4.2)) * 2.2) * (1 - hqDmg * 0.55)
      : 0.05;

    for (let so = 0; so < hqStaffOfficers.length; so++) {
      const st = hqStaffOfficers[so];
      const gesture = Math.sin(elapsedSec * 2.2 + so * 2.1);
      st.rig.torso.rotation.x = 0.2 + gesture * 0.06;
      st.rig.rightArm.rotation.x = -0.95 + Math.max(0, gesture) * 0.32;
      st.rig.rightForearm.rotation.x = -0.35;
      st.rig.leftArm.rotation.x = -0.55;
      st.rig.head.rotation.y = Math.sin(elapsedSec * 1.1 + so * 1.6) * 0.22;
    }

    // Animate 中正皮靴莊 shopkeeper politely greeting & polishing boots + gentle welcome mat pulse
    shoeShopkeeper.head.rotation.y = Math.sin(elapsedSec * 1.1) * 0.26;
    shoeShopkeeper.rightArm.rotation.x = -0.92 + Math.sin(elapsedSec * 3.1) * 0.18;
    shoeShopkeeper.rightForearm.rotation.x = -0.45 + Math.cos(elapsedSec * 3.1) * 0.2;
    shoeShopkeeper.leftArm.rotation.x = -0.62;
    shoeShopkeeper.leftForearm.rotation.x = -0.35;
    shoeShopkeeper.torso.rotation.x = 0.08 + Math.sin(elapsedSec * 1.8) * 0.04;
    const matPulse = 0.94 + Math.sin(elapsedSec * 2.8) * 0.06;
    shopWelcomeMat.scale.setScalar(matPulse);
    wpWelcomeMat.scale.setScalar(matPulse);
    weaponShopkeeper.head.rotation.y = Math.sin(elapsedSec * 1.25 + 1.1) * 0.28;
    weaponShopkeeper.rightArm.rotation.x = -0.88 + Math.cos(elapsedSec * 2.6) * 0.16;
    weaponShopkeeper.rightForearm.rotation.x = -0.42 + Math.sin(elapsedSec * 2.6) * 0.18;
    weaponShopkeeper.leftArm.rotation.x = -0.58;
    weaponShopkeeper.torso.rotation.x = 0.06 + Math.cos(elapsedSec * 1.7) * 0.04;
    shopMatRingMat.opacity = (nightFlashlightOn ? 0.62 : 0.36) + Math.sin(elapsedSec * 2.8) * 0.12;
    shopLanternMat.emissiveIntensity = (nightFlashlightOn ? 2.1 : 1.25) * (0.95 + Math.sin(elapsedSec * 4.5) * 0.05);

    // Animate 6 Nanjing City Master Craftsmen actively building or repairing the fortress
    const njWorking = (nanjingBuildActive && !isOnFire && nanjingProgress < 0.995) || repairBoostTimer > 0;
    for (let i = 0; i < nanjingWorkers.length; i++) {
      const w = nanjingWorkers[i];
      w.rig.root.visible = njWorking;
      if (!njWorking) continue;
      const pace = Math.sin(elapsedSec * 1.8 + w.phase) * 1.1;
      w.rig.root.position.set(w.baseX + pace, 0.02, w.baseZ + currentShiftZ);
      const hammer = Math.sin(elapsedSec * (nanjingBoostTimer > 0 ? 12.0 : 7.8) + w.phase);
      w.rig.rightArm.rotation.x = -1.35 + hammer * 0.62;
      w.rig.rightForearm.rotation.x = -0.35 + hammer * 0.25;
      w.rig.leftArm.rotation.x = -0.7 + Math.cos(elapsedSec * 3.5 + w.phase) * 0.25;
      w.rig.torso.rotation.x = 0.18 + Math.max(0, hammer) * 0.12;
      w.rig.leftLeg.rotation.x = Math.sin(elapsedSec * 3.6 + w.phase) * 0.22;
      w.rig.rightLeg.rotation.x = -Math.sin(elapsedSec * 3.6 + w.phase) * 0.22;
    }

    // Animate 18 Republic-Era Nanjing Inner-City Civilians (城內老百姓)
    // Stroll peacefully along inner-city plaza & tea stall; hustle deeper into shelter during combat or heavy bombing!
    const civiliansVisible = !isOnFire && avgDmg < 0.85;
    njCiviliansGroup.visible = civiliansVisible;
    if (civiliansVisible) {
      const seekingShelter = combatAlert || !gateOpen || lastBombardAge < 12.0 || avgDmg > 0.2;
      for (let ci = 0; ci < nanjingCivilians.length; ci++) {
        const civ = nanjingCivilians[ci];
        let goalX = civ.homeX;
        let goalZ = civ.homeZ;
        if (seekingShelter) {
          goalX = civ.shelterX + Math.sin(elapsedSec * 0.55 + civ.phase) * 0.45;
          goalZ = civ.shelterZ + Math.cos(elapsedSec * 0.5 + civ.phase) * 0.45;
        } else {
          const wave = Math.sin(elapsedSec * (0.42 + (ci % 4) * 0.08) + civ.phase);
          if (civ.patrolAxis === 'x') {
            goalX = civ.homeX + wave * civ.patrolSpan;
          } else {
            goalZ = civ.homeZ + wave * civ.patrolSpan;
          }
        }
        const cdx = goalX - civ.curX;
        const cdz = goalZ - civ.curZ;
        const cDist = Math.hypot(cdx, cdz);
        const moveSpd = seekingShelter ? civ.speed * 1.95 : civ.speed;
        const walking = cDist > 0.12;
        if (walking) {
          const step = Math.min(cDist, moveSpd * dt);
          civ.curX += (cdx / cDist) * step;
          civ.curZ += (cdz / cDist) * step;
          const wantYaw = Math.atan2(cdx, cdz);
          let diff = wantYaw - civ.curYaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          civ.curYaw += diff * (1 - Math.exp(-7 * dt));
        }

        const stride = walking
          ? Math.sin(elapsedSec * (seekingShelter ? 10.5 : 5.8) + civ.phase)
          : 0;
        const bob = walking ? Math.abs(stride) * 0.035 : 0;
        civ.rig.root.position.set(civ.curX, 0.08 + bob, civ.curZ);
        civ.rig.root.rotation.set(0, civ.curYaw, 0);
        civ.rig.leftLeg.rotation.x = stride * 0.46;
        civ.rig.rightLeg.rotation.x = -stride * 0.46;
        civ.rig.torso.rotation.x = seekingShelter && !walking ? 0.24 : walking ? 0.06 : 0.02;
        if (civ.role === 'merchant') {
          civ.rig.rightArm.rotation.x = -0.85;
          civ.rig.leftArm.rotation.x = -0.85;
        } else if (civ.role === 'elder') {
          civ.rig.rightArm.rotation.x = -0.45 + stride * 0.18;
          civ.rig.leftArm.rotation.x = -stride * 0.25;
        } else {
          civ.rig.rightArm.rotation.x = -stride * 0.35;
          civ.rig.leftArm.rotation.x = stride * 0.35;
        }
      }
    }

    // Animate persistent bomb fires & rising thick smoke plumes across battered Nanjing sectors (zero-GC)
    const activeSites = fireSites.length;
    if (activeSites > 0) {
      hadActiveFires = true;
      let flameSum = 0;
      let fireAvgX = 0;
      let fireAvgY = 0;
      let fireAvgZ = 0;
      for (let i = 0; i < MAX_NJ_FLAMES; i++) {
        const site = fireSites[i % activeSites];
        const flicker = Math.sin(elapsedSec * 14.5 + i * 2.1 + site.phase);
        const tongueH = (0.75 + site.intensity * 1.15) * (0.78 + flicker * 0.28);
        const tongueW = (0.65 + site.intensity * 0.65) * (0.85 + Math.cos(elapsedSec * 11 + i) * 0.18);
        const ox = Math.sin(i * 3.7 + site.phase) * 0.72;
        const oz = Math.cos(i * 2.9 + site.phase) * 0.72;
        _flameDummy.position.set(site.x + ox, site.y + tongueH * 0.42, site.z + oz);
        _flameDummy.rotation.set(flicker * 0.14, i * 0.9, Math.cos(elapsedSec * 9 + i) * 0.14);
        _flameDummy.scale.set(tongueW, tongueH, tongueW);
        _flameDummy.updateMatrix();
        njFlameInst.setMatrixAt(i, _flameDummy.matrix);
        flameSum += site.intensity;
        if (i < activeSites) {
          fireAvgX += site.x;
          fireAvgY += site.y + 1.8;
          fireAvgZ += site.z;
        }
      }
      njFlameInst.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < MAX_NJ_SMOKE; i++) {
        const site = fireSites[i % activeSites];
        const cycle = ((elapsedSec * (0.28 + (i % 4) * 0.05) + i * 0.13 + site.phase * 0.17) % 1);
        const riseH = cycle * (5.2 + site.intensity * 4.5);
        const driftX = Math.sin(elapsedSec * 0.7 + i) * (0.4 + cycle * 1.4);
        const driftZ = -cycle * 1.1;
        const puffScale = (0.65 + cycle * 1.95) * (0.7 + site.intensity * 0.55) * (1 - cycle * 0.25);
        _smokeDummy.position.set(site.x + driftX, site.y + 0.8 + riseH, site.z + driftZ);
        _smokeDummy.rotation.set(elapsedSec * 0.5 + i, elapsedSec * 0.35 + i, 0);
        _smokeDummy.scale.setScalar(Math.max(0.05, puffScale));
        _smokeDummy.updateMatrix();
        njSmokeInst.setMatrixAt(i, _smokeDummy.matrix);
      }
      njSmokeInst.instanceMatrix.needsUpdate = true;

      njFireLocalX = fireAvgX / activeSites;
      njFireLocalY = fireAvgY / activeSites;
      njFireLocalZ = fireAvgZ / activeSites;
      njFireLightIntensity =
        Math.min(4.2, (flameSum / MAX_NJ_FLAMES) * 3.8) *
        (0.82 + Math.sin(elapsedSec * 16.0) * 0.18);
    } else {
      if (hadActiveFires) {
        hadActiveFires = false;
        hidePoolInstances(njFlameInst, MAX_NJ_FLAMES);
        hidePoolInstances(njSmokeInst, MAX_NJ_SMOKE);
      }
      njFireLightIntensity = 0;
    }

    // Animate masonry stone-dust & spark puffs from fresh bullet/shell hits on the Nanjing City Wall
    for (let dp = 0; dp < wallDustPuffs.length; dp++) {
      const p = wallDustPuffs[dp];
      if (p.age >= p.dur) {
        p.group.visible = false;
        continue;
      }
      p.age += dt;
      const u = Math.min(1, p.age / p.dur);
      p.group.visible = u < 1;
      const grow = (p.heavy ? 2.6 : 1.0) * (0.45 + u * 1.45);
      p.group.position.set(p.baseX, p.baseY + u * (p.heavy ? 0.42 : 0.2), p.baseZ + u * (p.heavy ? 0.55 : 0.28));
      p.dust.scale.setScalar(grow * (1 - u * 0.35));
      p.dust.rotation.set(u * 2.2, u * 3.1, 0);
      p.spark.visible = u < 0.32;
      if (p.spark.visible) {
        p.spark.scale.setScalar((p.heavy ? 2.4 : 1.05) * (1 - u / 0.32));
      }
    }

    // 4. Historical Ruin Debris FX when combatStats Nanjing integrity < 50%
    const integrityPct = Math.round(getCityIntegrity() * 100);
    const belowFiftyPct = integrityPct < 50 && nanjingProgress >= 0.14;
    if (belowFiftyPct) {
      const severity = Math.min(1, Math.max(0.08, (50 - integrityPct) / 48));
      const stepBucket = Math.floor((50 - integrityPct) / 6);
      if (!wasBelowFiftyPct || stepBucket !== lastHistIntegrityStep) {
        wasBelowFiftyPct = true;
        lastHistIntegrityStep = stepBucket;
        histDebrisSeed += 1 + Math.floor(impactSeed % 7);
        rebuildHistoricalDebrisField(severity);
      }
      histBrickInst.visible = true;
      histTileInst.visible = true;
      histTimberInst.visible = true;
      histDriftInst.visible = true;

      const activeDrift = Math.max(36, Math.round(MAX_HIST_DRIFT_DEBRIS * (0.45 + severity * 0.55)));
      for (let i = 0; i < MAX_HIST_DRIFT_DEBRIS; i++) {
        if (i >= activeDrift || i >= histDriftParticles.length) {
          _debrisDummy.position.set(0, -140, 0);
          _debrisDummy.scale.setScalar(0.0001);
          _debrisDummy.updateMatrix();
          histDriftInst.setMatrixAt(i, _debrisDummy.matrix);
          continue;
        }
        const dp = histDriftParticles[i];
        const cycleH = 8.4;
        const fallOffset = (elapsedSec * dp.fallRate + dp.phase * 1.9) % cycleH;
        const curY = 0.25 + ((dp.y + cycleH - fallOffset) % cycleH);
        const curX = dp.x + Math.sin(elapsedSec * 0.72 + dp.phase) * dp.swayAmp;
        const curZ = dp.z + Math.cos(elapsedSec * 0.54 + dp.phase * 1.3) * dp.swayAmp * 0.7;
        _debrisDummy.position.set(curX, curY, curZ);
        _debrisDummy.rotation.set(
          elapsedSec * dp.spinSpeed + dp.phase,
          elapsedSec * dp.spinSpeed * 0.8,
          dp.phase,
        );
        const fadeScale = dp.scale * (curY < 0.7 ? curY / 0.7 : 1);
        _debrisDummy.scale.setScalar(Math.max(0.05, fadeScale));
        _debrisDummy.updateMatrix();
        histDriftInst.setMatrixAt(i, _debrisDummy.matrix);
      }
      histDriftInst.instanceMatrix.needsUpdate = true;
    } else if (wasBelowFiftyPct) {
      wasBelowFiftyPct = false;
      lastHistIntegrityStep = -1;
      histBrickInst.visible = false;
      histTileInst.visible = false;
      histTimberInst.visible = false;
      histDriftInst.visible = false;
      hidePoolInstances(histBrickInst, MAX_HIST_BRICKS);
      hidePoolInstances(histTileInst, MAX_HIST_TILES);
      hidePoolInstances(histTimberInst, MAX_HIST_TIMBERS);
      hidePoolInstances(histDriftInst, MAX_HIST_DRIFT_DEBRIS);
    }
  };

  return {
    group,
    gateDoorTargets: [...gateLeaves.map((g) => g.leaf), gateLockBar, subPlaque],
    gateLmgNests,
    getFortifyProgress: () => fortifyProgress,
    getNanjingProgress: () => nanjingProgress,
    getCurrentShiftZ: () => currentShiftZ,
    getHqForecourtWorldZ: () => NJ_GATE_Z + currentShiftZ + NANJING_HQ_LOCAL_Z,
    getShoeShopWorldPos: (out: THREE.Vector3) => {
      out.set(NJ_X + SHOE_SHOP_MAT_LOCAL_X, 0.08, NJ_GATE_Z + currentShiftZ + SHOE_SHOP_MAT_LOCAL_Z);
    },
    getWeaponShopWorldPos: (out: THREE.Vector3) => {
      out.set(NJ_X + WEAPON_SHOP_MAT_LOCAL_X, 0.08, NJ_GATE_Z + currentShiftZ + WEAPON_SHOP_MAT_LOCAL_Z);
    },
    isBoostActive: () => nanjingBoostTimer > 0,
    areGateLmgsOnline: () => nanjingProgress >= 0.55,
    isGateOpen: () => effectiveGateOpenState && gateOpenFactor > 0.45,
    getGateOpenFactor: () => gateOpenFactor,
    getCivilianCount: () => nanjingCivilians.length,
    registerWallImpact,
    registerGateSiegeDamage,
    registerBombImpact,
    boostCityRepair,
    getCityIntegrity,
    getRuinedZoneCount,
    getGateIntegrity: () => gateIntegrity,
    getWallHitCount: () => totalWallHits,
    getFxLight: (out: FxLightOut) => {
      out.active = njFireLightIntensity > 0.01;
      out.intensity = njFireLightIntensity;
      out.x = NJ_X + njFireLocalX;
      out.y = 0.02 + njFireLocalY;
      out.z = NJ_GATE_Z + currentShiftZ + njFireLocalZ;
      out.color = 0xff6b24;
      out.distance = 34;
    },
    postOptimizeMerge: () => {
      mergeStaticMeshesByMaterial(fTier1, { freezeMatrices: true, bakeFlatColors: true, trackGeo });
      mergeStaticMeshesByMaterial(fTier2, { freezeMatrices: true, bakeFlatColors: true, trackGeo });
      mergeStaticMeshesByMaterial(fTier3, { freezeMatrices: true, bakeFlatColors: true, trackGeo });
      mergeStaticMeshesByMaterial(njStage1Walls, { freezeMatrices: true, bakeFlatColors: true, trackGeo });
      for (let g = 0; g < gateLeaves.length; g++) {
        mergeStaticMeshesByMaterial(gateLeaves[g].leaf, { bakeFlatColors: true, trackGeo });
      }
      mergeStaticMeshesByMaterial(njStage2Battlements, {
        skip: new Set<THREE.Object3D>([
          gateLockBar,
          subPlaque,
          ...wallBastions.map((b) => b.mesh),
          ...njBastionFlagPivots.map((b) => b.pivot),
          ...njWallAngledFlags.map((w) => w.mount),
          ...gateLeaves.map((g) => g.leaf),
        ]),
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(towerStaticGroup, {
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(njStage3TowerAndCity, {
        skip: new Set<THREE.Object3D>([
          towerBase,
          njFlagMesh,
          barracksQuarter,
          rearKitchenGroup,
        ]),
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      for (let i = 0; i < barracksStaticParts.length; i++) {
        mergeStaticMeshesByMaterial(barracksStaticParts[i], {
          freezeMatrices: true,
          bakeFlatColors: true,
          trackGeo,
        });
      }
      mergeStaticMeshesByMaterial(barracksQuarter, {
        skip: new Set<THREE.Object3D>(soldierBarracksHouses.map((b) => b.group)),
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(rearKitchenStatic, {
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(radioTower, {
        skip: new Set<THREE.Object3D>([hqRadioBeacon]),
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(hqBuilding, {
        skip: new Set<THREE.Object3D>([
          hqLowerRoof,
          hqUpperRoof,
          hqRidge,
          hqMainPlaque,
          hqTopBanner,
          ...hqPillars.map((p) => p.mesh),
          ...hqRoofBreaches.map((b) => b.mesh),
        ]),
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(njHqCompound, {
        skip: new Set<THREE.Object3D>([
          hqBuilding,
          radioTower,
          hqRadioBeacon,
          fieldMessGroup,
          mealWallRiflesGroup,
          guardBoothGroup,
          shoeShopGroup,
          ...hqFlagMeshes,
          ...hqStaffOfficers.map((s) => s.rig.root),
          ...hqHonorGuards.map((g) => g.root),
          ...nanjingFlashlights,
        ]),
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(messStatic, { freezeMatrices: true, bakeFlatColors: true, trackGeo });
      mergeStaticMeshesByMaterial(messShedStatic, { freezeMatrices: true, bakeFlatColors: true, trackGeo });
      mergeStaticMeshesByMaterial(mealWallRiflesGroup, { freezeMatrices: true, bakeFlatColors: true, trackGeo });
      mergeStaticMeshesByMaterial(guardBoothStatic, { freezeMatrices: true, bakeFlatColors: true, trackGeo });
      for (let n = 0; n < gateLmgNests.length; n++) {
        const nest = gateLmgNests[n];
        mergeStaticMeshesByMaterial(nest.gun, {
          skip: new Set<THREE.Object3D>([nest.muzzleAnchor, nest.muzzleMesh]),
          freezeMatrices: true,
          bakeFlatColors: true,
          trackGeo,
        });
      }
      mergeStaticMeshesByMaterial(njScaffolding, { freezeMatrices: true, bakeFlatColors: true, trackGeo });
    },
    syncDynamicMatrices: (() => {
      let prevRootZ = Number.NaN;
      let prevFort = Number.NaN;
      let prevNjProg = Number.NaN;
      let prevGateOpen = Number.NaN;
      let prevVisMask = -1;
      let shopSyncParity = 0;
      return () => {
        const curVisMask =
          (fTier1.visible ? 1 : 0) |
          (fTier2.visible ? 2 : 0) |
          (fTier3.visible ? 4 : 0) |
          (njStage1Walls.visible ? 8 : 0) |
          (njStage2Battlements.visible ? 16 : 0) |
          (njStage3TowerAndCity.visible ? 32 : 0) |
          (njStage4GateLmgs.visible ? 64 : 0) |
          (gateLockBar.visible ? 128 : 0);
        const structDirty =
          prevRootZ !== nanjingRoot.position.z ||
          prevFort !== fortifyProgress ||
          prevNjProg !== nanjingProgress ||
          prevVisMask !== curVisMask;
        const gateDirty = structDirty || prevGateOpen !== gateOpenFactor;

        if (structDirty) {
          prevRootZ = nanjingRoot.position.z;
          prevFort = fortifyProgress;
          prevNjProg = nanjingProgress;
          prevVisMask = curVisMask;
          nanjingRoot.updateMatrixWorld(false);
          if (fTier1.visible) fTier1.updateMatrixWorld(false);
          if (fTier2.visible) fTier2.updateMatrixWorld(false);
          if (fTier3.visible) fTier3.updateMatrixWorld(false);
          if (njStage1Walls.visible) njStage1Walls.updateMatrixWorld(false);
          if (njStage2Battlements.visible) njStage2Battlements.updateMatrixWorld(false);
          if (njStage3TowerAndCity.visible) njStage3TowerAndCity.updateMatrixWorld(false);
          if (njStage4GateLmgs.visible) njStage4GateLmgs.updateMatrixWorld(false);
        }
        if (gateDirty) {
          prevGateOpen = gateOpenFactor;
          for (let g = 0; g < gateLeaves.length; g++) {
            gateLeaves[g].leaf.updateMatrixWorld(true);
          }
          if (gateLockBar.visible) {
            gateLockBar.updateMatrixWorld(false);
          }
        }
        njFlagMesh.updateMatrixWorld(false);
        shopSyncParity = (shopSyncParity + 1) & 1;
        if (shopSyncParity === 0) {
          shoeShopkeeper.root.updateMatrixWorld(true);
        } else {
          weaponShopkeeper.root.updateMatrixWorld(true);
        }
        shopWelcomeMat.updateMatrixWorld(false);
        wpWelcomeMat.updateMatrixWorld(false);
        for (let bf = 0; bf < njBastionFlagPivots.length; bf++) {
          njBastionFlagPivots[bf].mesh.updateMatrixWorld(false);
        }
        for (let wf = 0; wf < njWallAngledFlags.length; wf++) {
          njWallAngledFlags[wf].mesh.updateMatrixWorld(false);
        }
        for (let f = 0; f < hqFlagMeshes.length; f++) {
          hqFlagMeshes[f].updateMatrixWorld(false);
        }
        for (let nIdx = 0; nIdx < gateLmgNests.length; nIdx++) {
          const nest = gateLmgNests[nIdx];
          nest.pivot.updateMatrixWorld(true);
          for (let t = 0; t < nest.slots.length; t++) {
            if (nest.slots[t].mesh.visible) {
              nest.slots[t].mesh.updateMatrixWorld(false);
            }
          }
        }
        for (let dp = 0; dp < wallDustPuffs.length; dp++) {
          if (wallDustPuffs[dp].group.visible) {
            wallDustPuffs[dp].group.updateMatrixWorld(true);
          }
        }
      };
    })(),
    update,
    dispose: () => {
      customTextures.forEach((t) => t.dispose());
      for (let ft = 0; ft < njFlagTargets.length; ft++) {
        njFlagTargets[ft].dmg.dispose();
      }
    },
  };
}
