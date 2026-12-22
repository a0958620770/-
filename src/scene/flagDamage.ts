import * as THREE from 'three';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface DestructibleFlagSpec {
  width?: number;
  height?: number;
  seed: number;
  scrapColors?: number[];
  /** Either a custom canvas drawer OR an existing Texture / HTMLCanvasElement / HTMLImageElement to copy as the pristine banner. */
  drawBase?: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  sourceTexture?: THREE.Texture | null;
  baseMaterial: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
  /** 'subtle' keeps ~75%+ intact (friendly banners); 'heavy' shreds deeply into charred tatters (enemy banners). */
  severity?: 'subtle' | 'heavy';
}

export interface DestructibleFlagInstance {
  material: THREE.Material;
  texture: THREE.CanvasTexture;
  getDamage: () => number;
  getRipImpulse: () => number;
  applyBlastDamage: (amount: number) => number;
  heal: (amount: number) => void;
  reset: () => void;
  stepImpulse: (dt: number) => void;
  scrapColors: number[];
  dispose: () => void;
}

function drawJaggedPolygon(
  ctx: CanvasRenderingContext2D,
  pts: Array<[number, number]>,
): void {
  if (pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
}

/**
 * Creates a battle-destructible flag material backed by a dedicated CanvasTexture.
 * As damage climbs 0 -> 1, the cloth progressively:
 *  - darkens with radial soot & powder scorching
 *  - receives jagged punched-out shrapnel holes with charred rims
 *  - tears inward from the right fly edge into ragged ribbons & deep V-notches
 *  - uses alphaTest cutouts so sunlight shines through gaps and torn shadows project cleanly
 */
export function createDestructibleFlag(
  spec: DestructibleFlagSpec,
): DestructibleFlagInstance {
  const w = spec.width ?? 256;
  const h = spec.height ?? 156;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  const mat = spec.baseMaterial.clone();
  mat.map = texture;
  mat.alphaTest = 0.42;
  mat.transparent = false;
  mat.side = THREE.DoubleSide;
  mat.userData = { ...mat.userData, dynamicMaterial: true };
  mat.needsUpdate = true;

  const seedInt = Math.floor(Math.abs(spec.seed) * 9973) + 131;

  // Snapshot pristine source image once if provided via texture
  let baseSnapshot: HTMLCanvasElement | null = null;
  const ensureBaseDraw = () => {
    ctx.clearRect(0, 0, w, h);
    if (spec.drawBase) {
      spec.drawBase(ctx, w, h);
      return;
    }
    const img = spec.sourceTexture?.image as
      | CanvasImageSource
      | { width?: number; height?: number }
      | undefined;
    if (!baseSnapshot && img) {
      baseSnapshot = document.createElement('canvas');
      baseSnapshot.width = w;
      baseSnapshot.height = h;
      const bCtx = baseSnapshot.getContext('2d');
      if (bCtx) {
        try {
          bCtx.drawImage(img as CanvasImageSource, 0, 0, w, h);
        } catch {
          bCtx.fillStyle = '#c8a858';
          bCtx.fillRect(0, 0, w, h);
        }
      }
    }
    if (baseSnapshot) {
      ctx.drawImage(baseSnapshot, 0, 0, w, h);
    } else {
      ctx.fillStyle = '#c8a858';
      ctx.fillRect(0, 0, w, h);
    }
  };

  let damage = 0;
  let lastRenderedDmg = -1;
  let ripImpulse = 0;

  const isHeavyProfile = spec.severity === 'heavy';

  // Pre-roll deterministic tear layout (friendly: light wear; enemy: heavily shredded tatters)
  const rngInit = mulberry32(seedInt);
  const flyNotches: Array<{
    yCenter: number;
    halfSpan: number;
    depthBase: number;
    jitter: number[];
    startsAt: number;
  }> = [];
  const notchCount = isHeavyProfile ? 6 : 3;
  for (let i = 0; i < notchCount; i++) {
    const jitter: number[] = [];
    for (let j = 0; j < 7; j++) jitter.push(rngInit() - 0.5);
    flyNotches.push({
      yCenter: isHeavyProfile
        ? h * (0.09 + (i / (notchCount - 1)) * 0.82 + (rngInit() - 0.5) * 0.08)
        : h * (0.2 + (i / (notchCount - 1)) * 0.6 + (rngInit() - 0.5) * 0.08),
      halfSpan: isHeavyProfile
        ? h * (0.068 + rngInit() * 0.092)
        : h * (0.036 + rngInit() * 0.032),
      depthBase: isHeavyProfile
        ? w * (0.34 + rngInit() * 0.44)
        : w * (0.09 + rngInit() * 0.11),
      jitter,
      startsAt: isHeavyProfile ? 0.04 + i * 0.075 : 0.2 + i * 0.18,
    });
  }

  const shrapnelHoles: Array<{
    cx: number;
    cy: number;
    rx: number;
    ry: number;
    angles: number[];
    startsAt: number;
  }> = [];
  const holeCount = isHeavyProfile ? 22 : 6;
  for (let i = 0; i < holeCount; i++) {
    const u = isHeavyProfile ? 0.14 + rngInit() * 0.78 : 0.34 + rngInit() * 0.56;
    const v = isHeavyProfile ? 0.08 + rngInit() * 0.84 : 0.14 + rngInit() * 0.72;
    const baseR = isHeavyProfile ? 5.2 + rngInit() * 12.5 : 2.2 + rngInit() * 3.4;
    const angles: number[] = [];
    for (let k = 0; k < 8; k++) angles.push((isHeavyProfile ? 0.5 : 0.62) + rngInit() * (isHeavyProfile ? 0.78 : 0.52));
    shrapnelHoles.push({
      cx: u * w,
      cy: v * h,
      rx: baseR * (0.88 + rngInit() * (isHeavyProfile ? 0.72 : 0.45)),
      ry: baseR * (0.68 + rngInit() * (isHeavyProfile ? 0.56 : 0.4)),
      angles,
      startsAt: isHeavyProfile ? 0.06 + (i / holeCount) * 0.62 : 0.18 + (i / holeCount) * 0.62,
    });
  }

  const sootSpots: Array<{
    cx: number;
    cy: number;
    rad: number;
    alpha: number;
  }> = [];
  const sootCount = isHeavyProfile ? 11 : 5;
  for (let i = 0; i < sootCount; i++) {
    sootSpots.push({
      cx: w * ((isHeavyProfile ? 0.18 : 0.42) + rngInit() * (isHeavyProfile ? 0.84 : 0.58)),
      cy: h * rngInit(),
      rad: w * ((isHeavyProfile ? 0.14 : 0.09) + rngInit() * (isHeavyProfile ? 0.24 : 0.14)),
      alpha: isHeavyProfile ? 0.22 + rngInit() * 0.34 : 0.08 + rngInit() * 0.12,
    });
  }

  const cornerShearUpper = rngInit() > 0.45;

  const redraw = (dmg: number) => {
    ensureBaseDraw();

    if (dmg <= (isHeavyProfile ? 0.025 : 0.04)) {
      texture.needsUpdate = true;
      lastRenderedDmg = dmg;
      return;
    }

    const d = Math.min(1, dmg);

    // 1. Smoke & soot scorching wash (clipped strictly to existing opaque cloth)
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    for (let i = 0; i < sootSpots.length; i++) {
      const s = sootSpots[i];
      const maxA = isHeavyProfile ? 0.84 : 0.28;
      const a = Math.min(maxA, s.alpha * (isHeavyProfile ? d * 1.18 : d));
      if (a <= 0.01) continue;
      const g = ctx.createRadialGradient(s.cx, s.cy, s.rad * 0.1, s.cx, s.cy, s.rad);
      g.addColorStop(0, `rgba(${isHeavyProfile ? '16, 12, 9' : '28, 20, 14'}, ${a.toFixed(3)})`);
      g.addColorStop(0.56, `rgba(48, 32, 18, ${(a * (isHeavyProfile ? 0.58 : 0.48)).toFixed(3)})`);
      g.addColorStop(1, 'rgba(30, 22, 16, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(s.cx, s.cy, s.rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    const hoistSafeX = isHeavyProfile ? Math.max(16, w * 0.065) : Math.max(w * 0.62, 140);

    // Helper: stamp a singed/charred rim (source-atop) and cut the crisp torn hole (destination-out)
    const carveWithBurnedEdge = (pts: Array<[number, number]>, burnWidth: number) => {
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      drawJaggedPolygon(ctx, pts);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = isHeavyProfile ? 'rgba(36, 20, 10, 0.8)' : 'rgba(54, 32, 16, 0.5)';
      ctx.lineWidth = burnWidth * (isHeavyProfile ? 2.1 : 1.65);
      ctx.stroke();
      ctx.strokeStyle = isHeavyProfile ? 'rgba(12, 9, 7, 0.95)' : 'rgba(20, 15, 11, 0.72)';
      ctx.lineWidth = burnWidth * (isHeavyProfile ? 1.15 : 0.9);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      drawJaggedPolygon(ctx, pts);
      ctx.fillStyle = '#000';
      ctx.fill();
      ctx.restore();
    };

    // 2. Jagged horizontal rips & V-notches torn inward from the fly edge (right side)
    for (let i = 0; i < flyNotches.length; i++) {
      const n = flyNotches[i];
      if (d < n.startsAt) continue;
      const prog = Math.min(1, (d - n.startsAt) / Math.max(0.22, (isHeavyProfile ? 0.88 : 0.95) - n.startsAt));
      const depth = Math.min(w - hoistSafeX, n.depthBase * (isHeavyProfile ? 0.34 + prog * 0.88 : 0.35 + prog * 0.72));
      const span = n.halfSpan * (isHeavyProfile ? 0.62 + prog * 0.98 : 0.65 + prog * 0.55);
      const xTip = Math.max(hoistSafeX, w - depth);
      const jitMul = isHeavyProfile ? 16 : 6;
      const pts: Array<[number, number]> = [
        [w + 8, n.yCenter - span],
        [w - depth * 0.34, n.yCenter - span * 0.56 + n.jitter[0] * jitMul],
        [w - depth * 0.68, n.yCenter - span * 0.24 + n.jitter[1] * jitMul],
        [xTip, n.yCenter + n.jitter[2] * (isHeavyProfile ? 13 : 5)],
        [w - depth * 0.64, n.yCenter + span * 0.26 + n.jitter[3] * jitMul],
        [w - depth * 0.32, n.yCenter + span * 0.6 + n.jitter[4] * jitMul],
        [w + 8, n.yCenter + span * 1.04],
      ];
      carveWithBurnedEdge(pts, isHeavyProfile ? 4.4 + prog * 4.2 : 1.5 + prog * 1.2);
    }

    // 3. Punched-out irregular shrapnel & bullet holes
    for (let i = 0; i < shrapnelHoles.length; i++) {
      const sh = shrapnelHoles[i];
      if (d < sh.startsAt) continue;
      const prog = Math.min(1, (d - sh.startsAt) / (isHeavyProfile ? 0.32 : 0.4));
      const scale = isHeavyProfile ? 0.64 + prog * 0.78 : 0.65 + prog * 0.45;
      if (isHeavyProfile && sh.cx - sh.rx * scale < hoistSafeX) continue;
      const pts: Array<[number, number]> = [];
      for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * Math.PI * 2;
        const rr = sh.angles[k] * scale;
        pts.push([
          sh.cx + Math.cos(ang) * sh.rx * rr,
          sh.cy + Math.sin(ang) * sh.ry * rr,
        ]);
      }
      carveWithBurnedEdge(pts, isHeavyProfile ? 2.8 + prog * 2.5 : 1.2 + prog * 0.8);
    }

    // 4. Corner shear (enemy: deep shredded diagonal tear; friendly: subtle outer tip nick only at heavy shelling)
    if (isHeavyProfile && d > 0.42) {
      const sProg = Math.min(1, (d - 0.42) / 0.55);
      const cutX = Math.max(hoistSafeX + 12, w * (0.68 - sProg * 0.46));
      if (cornerShearUpper) {
        carveWithBurnedEdge(
          [
            [cutX, -6],
            [w + 8, -6],
            [w + 8, h * (0.38 + sProg * 0.28)],
            [cutX + (w - cutX) * 0.4, h * (0.26 + sProg * 0.22)],
            [cutX + 14, h * (0.14 + sProg * 0.14)],
          ],
          6.8,
        );
      } else {
        carveWithBurnedEdge(
          [
            [cutX, h + 6],
            [w + 8, h + 6],
            [w + 8, h * (0.62 - sProg * 0.28)],
            [cutX + (w - cutX) * 0.4, h * (0.76 - sProg * 0.22)],
            [cutX + 14, h * (0.86 - sProg * 0.14)],
          ],
          6.8,
        );
      }
    } else if (!isHeavyProfile && d > 0.72) {
      const sProg = Math.min(1, (d - 0.72) / 0.28);
      const cutX = w * (0.9 - sProg * 0.08);
      if (cornerShearUpper) {
        carveWithBurnedEdge(
          [
            [cutX, -4],
            [w + 4, -4],
            [w + 4, h * (0.14 + sProg * 0.1)],
            [cutX + (w - cutX) * 0.45, h * (0.1 + sProg * 0.06)],
          ],
          1.9,
        );
      } else {
        carveWithBurnedEdge(
          [
            [cutX, h + 4],
            [w + 4, h + 4],
            [w + 4, h * (0.86 - sProg * 0.1)],
            [cutX + (w - cutX) * 0.45, h * (0.9 - sProg * 0.06)],
          ],
          1.9,
        );
      }
    }

    // 5. Charred/weathered dark gradient along the right fly edge
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    const edgeStart = isHeavyProfile ? w * 0.56 : w * 0.78;
    const edgeGrad = ctx.createLinearGradient(edgeStart, 0, w, 0);
    edgeGrad.addColorStop(0, 'rgba(20, 14, 10, 0)');
    edgeGrad.addColorStop(
      1,
      `rgba(18, 12, 8, ${(isHeavyProfile ? 0.34 + d * 0.5 : 0.08 + d * 0.18).toFixed(3)})`,
    );
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(edgeStart, 0, w - edgeStart, h);
    ctx.restore();

    texture.needsUpdate = true;
    lastRenderedDmg = dmg;
  };

  redraw(0);

  return {
    material: mat,
    texture,
    getDamage: () => damage,
    getRipImpulse: () => ripImpulse,
    applyBlastDamage: (amount: number) => {
      if (amount <= 0) return 0;
      const prev = damage;
      damage = Math.min(1, damage + amount);
      const added = damage - prev;
      if (added > 0) {
        ripImpulse = Math.min(1, ripImpulse + Math.min(1, added * 3.8));
        if (Math.abs(damage - lastRenderedDmg) >= 0.04 || (damage >= 0.99 && lastRenderedDmg < 0.99)) {
          redraw(damage);
        }
      }
      return added;
    },
    heal: (amount: number) => {
      if (damage <= 0 || amount <= 0) return;
      damage = Math.max(0, damage - amount);
      if (damage <= 0.005) {
        damage = 0;
        if (lastRenderedDmg !== 0) redraw(0);
      } else if (Math.abs(damage - lastRenderedDmg) >= 0.05) {
        redraw(damage);
      }
    },
    reset: () => {
      damage = 0;
      ripImpulse = 0;
      if (lastRenderedDmg !== 0) redraw(0);
    },
    stepImpulse: (dt: number) => {
      if (ripImpulse > 0) {
        ripImpulse = Math.max(0, ripImpulse - dt * 1.45);
      }
    },
    scrapColors: spec.scrapColors ?? [0xf2c21a, 0xc8232c, 0x1b4b9c, 0x201c1a],
    dispose: () => {
      texture.dispose();
      mat.dispose();
    },
  };
}

export interface FlagScrapSystem {
  mesh: THREE.InstancedMesh;
  spawnBurst: (x: number, y: number, z: number, colors: number[], count?: number) => void;
  update: (dt: number, elapsedSec: number) => void;
  clear: () => void;
}

/**
 * Lightweight InstancedMesh burst of torn colored cloth scraps blown off flags by artillery blasts.
 */
export function createFlagScrapSystem(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  maxScraps = 48,
): FlagScrapSystem {
  const geo = trackGeo(new THREE.PlaneGeometry(0.28, 0.12));
  const mat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      userData: { dynamicMaterial: true },
    }),
  );
  const mesh = new THREE.InstancedMesh(geo, mat, maxScraps);
  mesh.frustumCulled = false;
  mesh.visible = false;

  const dummy = new THREE.Object3D();
  const colorObj = new THREE.Color();
  const items: Array<{
    alive: boolean;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    rx: number;
    ry: number;
    rz: number;
    spinX: number;
    spinY: number;
    spinZ: number;
    age: number;
    life: number;
    scale: number;
  }> = [];

  for (let i = 0; i < maxScraps; i++) {
    dummy.position.set(0, -140, 0);
    dummy.scale.setScalar(0.0001);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, colorObj.setHex(0xf2c21a));
    items.push({
      alive: false,
      x: 0,
      y: -140,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      spinX: 0,
      spinY: 0,
      spinZ: 0,
      age: 0,
      life: 1,
      scale: 1,
    });
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  let nextIdx = 0;

  return {
    mesh,
    spawnBurst: (x, y, z, colors, count = 8) => {
      for (let i = 0; i < count; i++) {
        const slot = nextIdx % maxScraps;
        nextIdx += 1;
        const p = items[slot];
        p.alive = true;
        p.x = x + (Math.random() - 0.5) * 0.9;
        p.y = y + (Math.random() - 0.5) * 0.7;
        p.z = z + (Math.random() - 0.5) * 0.6;
        p.vx = 1.6 + Math.random() * 4.2;
        p.vy = 1.2 + Math.random() * 3.8;
        p.vz = (Math.random() - 0.5) * 4.0;
        p.rx = Math.random() * Math.PI * 2;
        p.ry = Math.random() * Math.PI * 2;
        p.rz = Math.random() * Math.PI * 2;
        p.spinX = (Math.random() - 0.5) * 9.5;
        p.spinY = (Math.random() - 0.5) * 8.5;
        p.spinZ = (Math.random() - 0.5) * 9.5;
        p.age = 0;
        p.life = 1.8 + Math.random() * 1.9;
        p.scale = 0.75 + Math.random() * 1.15;
        const cHex = colors[i % colors.length] ?? 0xf2c21a;
        mesh.setColorAt(slot, colorObj.setHex(cHex));
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.visible = true;
    },
    update: (dt, elapsedSec) => {
      if (!mesh.visible) return;
      let anyAlive = false;
      for (let i = 0; i < maxScraps; i++) {
        const p = items[i];
        if (!p.alive) continue;
        p.age += dt;
        if (p.age >= p.life || p.y <= 0.12) {
          p.alive = false;
          dummy.position.set(0, -140, 0);
          dummy.scale.setScalar(0.0001);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          continue;
        }
        anyAlive = true;
        // Fluttering cloth aerodynamics: light gravity + strong wind drift + side sway
        p.vx *= 1 - dt * 0.55;
        p.vx += 2.2 * dt; // prevailing wind toward +X
        p.vz *= 1 - dt * 0.65;
        p.vy -= 3.1 * dt;
        p.x += p.vx * dt + Math.sin(elapsedSec * 7.5 + i) * dt * 0.85;
        p.y += p.vy * dt + Math.cos(elapsedSec * 6.2 + i * 1.7) * dt * 0.4;
        p.z += p.vz * dt;
        p.rx += p.spinX * dt;
        p.ry += p.spinY * dt;
        p.rz += p.spinZ * dt;
        const fade = Math.max(0.15, 1 - Math.max(0, (p.age - p.life * 0.65) / (p.life * 0.35)));
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(p.rx, p.ry, p.rz);
        dummy.scale.set(p.scale * fade, p.scale * fade, p.scale * fade);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = anyAlive;
    },
    clear: () => {
      for (let i = 0; i < maxScraps; i++) {
        items[i].alive = false;
        dummy.position.set(0, -140, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = false;
    },
  };
}
