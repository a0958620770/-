import { NANJING_CENTER_X } from './nanjingCitySystem';

export interface WorldColliderBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
  blocksBullets?: boolean;
  blocksMovement?: boolean;
}

export interface BulletRaycastHit {
  hit: boolean;
  t: number;
  x: number;
  y: number;
  z: number;
}

export interface XZOut {
  x: number;
  z: number;
}

export interface CollidableAgent {
  x: number;
  y: number;
  z: number;
  radius: number;
}

const MAX_WORLD_COLLIDERS = 72;

// Spatial X-Z grid constants for O(1) movement collision pushout (covers main battlefield [-32..28] x [-88..64])
const GRID_CELL = 4;
const GRID_MIN_X = -32;
const GRID_MIN_Z = -88;
const GRID_COLS = 16; // [-32 .. +32]
const GRID_ROWS = 38; // [-88 .. +64]
const GRID_TOTAL_CELLS = GRID_COLS * GRID_ROWS; // 608 cells
const MAX_CELL_ENTRIES = 512;

interface ColliderSpatialCache {
  njGateZ: number;
  njGateSealed: boolean;
  nanjingProgress: number;
  siheyuanVisible: boolean;
  count: number;
  valid: boolean;
  // Flat linked-list per cell: cellHeads[cell] -> node index, nextNode[node] -> next node or -1
  cellHeads: Int16Array;
  nodeBoxIdx: Int16Array;
  nodeNext: Int16Array;
  globalMovCount: number;
  globalMovIndices: Int16Array;
}

const _spatialCacheMap = new WeakMap<WorldColliderBox[], ColliderSpatialCache>();
const _visitStampArr = new Int32Array(MAX_WORLD_COLLIDERS);
let _visitToken = 1;

function getOrCreateSpatialCache(boxes: WorldColliderBox[]): ColliderSpatialCache {
  let cache = _spatialCacheMap.get(boxes);
  if (!cache) {
    cache = {
      njGateZ: NaN,
      njGateSealed: false,
      nanjingProgress: NaN,
      siheyuanVisible: false,
      count: 0,
      valid: false,
      cellHeads: new Int16Array(GRID_TOTAL_CELLS),
      nodeBoxIdx: new Int16Array(MAX_CELL_ENTRIES),
      nodeNext: new Int16Array(MAX_CELL_ENTRIES),
      globalMovCount: 0,
      globalMovIndices: new Int16Array(MAX_WORLD_COLLIDERS),
    };
    _spatialCacheMap.set(boxes, cache);
  }
  return cache;
}

function rebuildSpatialGrid(boxes: WorldColliderBox[], boxCount: number, cache: ColliderSpatialCache): void {
  cache.cellHeads.fill(-1);
  cache.globalMovCount = 0;
  let nextEntry = 0;
  const maxXBound = GRID_MIN_X + GRID_COLS * GRID_CELL;
  const maxZBound = GRID_MIN_Z + GRID_ROWS * GRID_CELL;

  for (let i = 0; i < boxCount; i++) {
    const b = boxes[i];
    if (b.blocksMovement === false) continue;

    // Very large/off-grid colliders (e.g. West Open Sea [-80..-25]) go into global list (<=2 items)
    if (
      b.minX < GRID_MIN_X ||
      b.maxX > maxXBound ||
      b.minZ < GRID_MIN_Z ||
      b.maxZ > maxZBound ||
      (b.maxX - b.minX) * (b.maxZ - b.minZ) > 360
    ) {
      cache.globalMovIndices[cache.globalMovCount++] = i;
      continue;
    }

    const c0 = Math.max(0, Math.min(GRID_COLS - 1, Math.floor((b.minX - GRID_MIN_X) / GRID_CELL)));
    const c1 = Math.max(0, Math.min(GRID_COLS - 1, Math.floor((b.maxX - GRID_MIN_X) / GRID_CELL)));
    const r0 = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor((b.minZ - GRID_MIN_Z) / GRID_CELL)));
    const r1 = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor((b.maxZ - GRID_MIN_Z) / GRID_CELL)));

    if (nextEntry + (c1 - c0 + 1) * (r1 - r0 + 1) > MAX_CELL_ENTRIES) {
      cache.globalMovIndices[cache.globalMovCount++] = i;
      continue;
    }

    for (let r = r0; r <= r1; r++) {
      const rowOff = r * GRID_COLS;
      for (let c = c0; c <= c1; c++) {
        const cell = rowOff + c;
        const eIdx = nextEntry++;
        cache.nodeBoxIdx[eIdx] = i;
        cache.nodeNext[eIdx] = cache.cellHeads[cell];
        cache.cellHeads[cell] = eIdx;
      }
    }
  }
  cache.valid = true;
}

// Horizontal Fortified Moat (東西向橫向護城河) & Center Bridge (正中央大橋) geometry constants
export const MOAT_MIN_X = -14.15;
export const MOAT_MAX_X = 14.15;
export const MOAT_MIN_Z = 24.0;
export const MOAT_MAX_Z = 30.0;
export const MOAT_BRIDGE_HALF_W = 1.56;

export function createWorldColliderPool(): WorldColliderBox[] {
  return Array.from({ length: MAX_WORLD_COLLIDERS }, () => ({
    minX: 0,
    maxX: 0,
    minZ: 0,
    maxZ: 0,
    minY: 0,
    maxY: 0,
    blocksBullets: true,
    blocksMovement: true,
  }));
}

/**
 * Populates a pre-allocated zero-GC list of solid 3D AABB colliders for Nanjing City
 * (walls, bastions, closed gates, Supreme HQ, Whampoa Hall), Siheyuan halls, Watchtowers,
 * and the Horizontal Moat water basins (leaving the center bridge X in [-1.56, +1.56] open).
 */
export function populateWorldColliders(
  out: WorldColliderBox[],
  njGateZ: number,
  njGateSealed: boolean,
  nanjingProgress: number,
  siheyuanVisible: boolean,
): number {
  const cache = getOrCreateSpatialCache(out);
  if (
    cache.valid &&
    cache.njGateZ === njGateZ &&
    cache.njGateSealed === njGateSealed &&
    cache.nanjingProgress === nanjingProgress &&
    cache.siheyuanVisible === siheyuanVisible
  ) {
    return cache.count;
  }

  let n = 0;
  const push = (
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    minY: number,
    maxY: number,
    blocksBullets = true,
    blocksMovement = true,
  ) => {
    if (n >= out.length) return;
    const b = out[n++];
    b.minX = minX;
    b.maxX = maxX;
    b.minZ = minZ;
    b.maxZ = maxZ;
    b.minY = minY;
    b.maxY = maxY;
    b.blocksBullets = blocksBullets;
    b.blocksMovement = blocksMovement;
  };

  const njX = NANJING_CENTER_X;

  // 1. Nanjing City Fortress Walls & Interior Buildings
  if (nanjingProgress >= 0.14) {
    // Front South Wall Left & Right Wings (leaving central Zhonghua Gate tunnel [-2.05, +2.05] open; flanking arches have closed studded doors)
    push(njX - 19.25, njX - 2.05, njGateZ - 1.48, njGateZ + 3.72, 0, 5.15);
    push(njX + 2.05, njX + 19.25, njGateZ - 1.48, njGateZ + 3.72, 0, 5.15);
    // Gatehouse lintel above open archway (blocks high bullets without blocking parapet footsteps)
    push(njX - 2.15, njX + 2.15, njGateZ - 1.48, njGateZ + 3.72, 3.65, 5.2, true, false);

    // Closed Vermilion City Gate Barrier when sealed
    if (njGateSealed) {
      push(njX - 2.15, njX + 2.15, njGateZ + 0.15, njGateZ + 1.35, 0, 3.85);
    }

    // Protruding Front Buttress Bastions & Corner Artillery Watch Bastions
    if (nanjingProgress >= 0.28) {
      push(njX - 15.0, njX - 12.2, njGateZ + 3.35, njGateZ + 3.95, 0, 5.15);
      push(njX + 12.2, njX + 15.0, njGateZ + 3.35, njGateZ + 3.95, 0, 5.15);
      push(njX - 20.25, njX - 16.15, njGateZ - 1.45, njGateZ + 3.75, 0, 5.55);
      push(njX + 16.15, njX + 20.25, njGateZ - 1.45, njGateZ + 3.75, 0, 5.55);
    }

    // Tiananmen Gatehouse Crimson Core Hall atop Chengtai
    if (nanjingProgress >= 0.48) {
      push(njX - 9.15, njX + 9.15, njGateZ - 0.35, njGateZ + 0.85, 5.18, 11.8);
    }

    // West & East Side Enclosure Curtain Walls (expanded northward to local Z = -34.8)
    push(njX - 19.45, njX - 16.95, njGateZ - 35.4, njGateZ + 0.5, 0, 4.85);
    push(njX + 16.95, njX + 19.45, njGateZ - 35.4, njGateZ + 0.5, 0, 4.85);

    // Rear North Curtain Wall Wings at local Z = -34.8 (leaving central airfield passage [-2.9, +2.9] open)
    push(njX - 19.3, njX - 2.95, njGateZ - 35.95, njGateZ - 33.65, 0, 4.85);
    push(njX + 2.95, njX + 19.3, njGateZ - 35.95, njGateZ - 33.65, 0, 4.85);

    // Supreme Headquarters Palace Building & Outdoor War-Map Sandtable (總司令部與前庭沙盤)
    push(njX - 6.25, njX + 6.25, njGateZ - 15.65, njGateZ - 9.45, 0, 7.5);
    push(njX - 1.38, njX + 1.38, njGateZ - 7.62, njGateZ - 5.78, 0, 1.35, false, true);

    // East Flank: Whampoa Military Academy Main Hall & Motto Stele
    if (nanjingProgress >= 0.42) {
      push(njX + 9.4, njX + 16.3, njGateZ - 16.45, njGateZ - 11.75, 0, 6.6);
      push(njX + 11.6, njX + 14.1, njGateZ - 9.1, njGateZ - 8.3, 0, 2.0);
    }

    // Northern Soldier Living Quarters / 4 Barracks Houses (北城士兵營房住宅區)
    if (nanjingProgress >= 0.48) {
      push(njX - 13.55, njX - 7.55, njGateZ - 24.75, njGateZ - 18.45, 0, 4.5);
      push(njX + 7.55, njX + 13.55, njGateZ - 24.75, njGateZ - 18.45, 0, 4.5);
      push(njX - 13.55, njX - 7.55, njGateZ - 32.35, njGateZ - 26.05, 0, 4.5);
      push(njX + 7.55, njX + 13.55, njGateZ - 32.35, njGateZ - 26.05, 0, 4.5);
      // 1st Company Rear Kitchen brick hearth & prep counter (-15.25, -21.6)
      push(njX - 14.95, njX - 13.82, njGateZ - 21.7, njGateZ - 19.2, 0, 1.35, true, true);
      push(njX - 16.48, njX - 15.65, njGateZ - 22.5, njGateZ - 19.6, 0, 1.0, false, true);
    }

    // Twin Ming Stone Staircase balustrades & upper under-stair masonry
    if (nanjingProgress >= 0.25) {
      for (const side of [-1, 1]) {
        const sx = njX + side * 8.35;
        push(sx - 1.4, sx - 1.14, njGateZ - 7.75, njGateZ - 1.48, 0, 5.5);
        push(sx + 1.14, sx + 1.4, njGateZ - 7.75, njGateZ - 1.48, 0, 5.5);
        push(sx - 1.14, sx + 1.14, njGateZ - 4.75, njGateZ - 1.48, 0, 1.35);
      }
    }

    // Exterior West Open Sea (walk blocker only; bullets fly over sea toward enemy fleet!) & Coastal Tower
    push(njX - 80.0, njX - 25.0, njGateZ - 62.0, njGateZ + 56.0, 0, 4.5, false, true);
    push(njX - 25.1, njX - 21.6, njGateZ - 21.3, njGateZ - 15.8, 0, 5.5);

    // Relocated Twin Sentry Checkpoints flanking outer curtain wall (±10.75, -2.18) + sandbags
    push(njX - 11.35, njX - 10.15, njGateZ - 3.05, njGateZ - 1.62, 0, 2.75);
    push(njX + 10.15, njX + 11.35, njGateZ - 3.05, njGateZ - 1.62, 0, 2.75);

    // Relocated West Inner Plaza Tea & Noodle Market Stall (-13.4, -6.2)
    push(njX - 14.85, njX - 11.95, njGateZ - 7.05, njGateZ - 5.35, 0, 2.55);

    // Outdoor Field Kitchen Brick Stove & Makeshift Open-Air Mess Plank Tables beside Supreme HQ West Flank
    push(njX - 9.05, njX - 7.35, njGateZ - 12.15, njGateZ - 10.65, 0, 1.45);
    push(njX - 14.35, njX - 10.35, njGateZ - 11.88, njGateZ - 11.18, 0, 0.72, false, true);
    push(njX - 14.35, njX - 10.35, njGateZ - 14.28, njGateZ - 13.58, 0, 0.72, false, true);

    // Relocated Nationalist Army Field Hospital inside East-South Nanjing Courtyard (open on West entrance)
    push(njX + 15.1, njX + 16.55, njGateZ - 7.8, njGateZ - 1.8, 0, 2.8);
    push(njX + 11.35, njX + 16.55, njGateZ - 7.8, njGateZ - 6.75, 0, 2.4);
    push(njX + 11.35, njX + 16.55, njGateZ - 2.85, njGateZ - 1.8, 0, 2.4);
  }

  // 2. Siheyuan Courtyard Halls & Watchtower Bases (when courtyard is visible)
  if (siheyuanVisible) {
    push(-7.6, 7.6, -11.4, -5.0, 0, 6.2);
    push(6.1, 11.4, -3.9, 5.2, 0, 5.2);
    push(-11.4, -6.1, -3.9, 5.2, 0, 5.2);
    push(-11.5, -2.1, 10.7, 15.7, 0, 4.8);
    push(2.1, 11.5, 10.7, 15.7, 0, 4.8);
    push(10.85, 13.55, 16.85, 19.55, 0, 3.25);
    push(-13.35, -10.65, 16.85, 19.55, 0, 3.25);
  }

  // 3. Horizontal Fortified Moat Water Basins (bullets pass cleanly over open water!)
  push(MOAT_MIN_X, -MOAT_BRIDGE_HALF_W, MOAT_MIN_Z, MOAT_MAX_Z, 0, 2.6, false, true);
  push(MOAT_BRIDGE_HALF_W, MOAT_MAX_X, MOAT_MIN_Z, MOAT_MAX_Z, 0, 2.6, false, true);

  // 4. South Walled Small City (對岸古城 / 南關小城: X in [-14.1, +11.1], Z in [39.6, 57.6])
  // Leaves a wide 6.2m central North Gate & South Gate corridor (X in [-4.6, +1.6]) open
  push(-14.1, -4.6, 39.6, 41.2, 0, 4.4);
  push(1.6, 11.1, 39.6, 41.2, 0, 4.4);
  push(-14.1, -12.7, 40.0, 57.2, 0, 4.2);
  push(9.7, 11.1, 40.0, 57.2, 0, 4.2);
  push(-14.1, -4.6, 56.0, 57.6, 0, 4.2);
  push(1.6, 11.1, 56.0, 57.6, 0, 4.2);
  // 4 Interior Town Quarter Buildings
  push(-11.6, -6.6, 43.9, 48.5, 0, 5.2);
  push(3.6, 8.6, 43.9, 48.5, 0, 5.2);
  push(-11.7, -6.5, 50.5, 55.1, 0, 4.5);
  push(3.5, 8.7, 50.5, 55.1, 0, 6.5);

  cache.njGateZ = njGateZ;
  cache.njGateSealed = njGateSealed;
  cache.nanjingProgress = nanjingProgress;
  cache.siheyuanVisible = siheyuanVisible;
  cache.count = n;
  rebuildSpatialGrid(out, n, cache);

  return n;
}

const _losHitScratch: BulletRaycastHit = { hit: false, t: 1, x: 0, y: 0, z: 0 };

/**
 * Zero-GC 3D ray-vs-AABB occlusion test for bullets, tracers, and direct tank shells.
 * Returns true if any solid wall/building (blocksBullets !== false) blocks segment P0->P1,
 * writing the closest intersection point into `out`.
 */
export function raycastWorldWalls(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  boxes: WorldColliderBox[] | undefined,
  boxCount: number,
  out: BulletRaycastHit,
): boolean {
  out.hit = false;
  out.t = 1;
  out.x = x1;
  out.y = y1;
  out.z = z1;
  if (!boxes || boxCount <= 0) return false;

  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const segLen = Math.hypot(dx, dy, dz);
  if (segLen < 0.05) return false;

  const segMinX = x0 < x1 ? x0 : x1;
  const segMaxX = x0 > x1 ? x0 : x1;
  const segMinY = y0 < y1 ? y0 : y1;
  const segMaxY = y0 > y1 ? y0 : y1;
  const segMinZ = z0 < z1 ? z0 : z1;
  const segMaxZ = z0 > z1 ? z0 : z1;

  const invDx = Math.abs(dx) > 1e-7 ? 1 / dx : 1e9;
  const invDy = Math.abs(dy) > 1e-7 ? 1 / dy : 1e9;
  const invDz = Math.abs(dz) > 1e-7 ? 1 / dz : 1e9;

  let bestT = 0.996;
  let found = false;

  for (let i = 0; i < boxCount; i++) {
    const b = boxes[i];
    if (b.blocksBullets === false) continue;
    if (
      b.maxY < segMinY ||
      b.minY > segMaxY ||
      b.maxX < segMinX ||
      b.minX > segMaxX ||
      b.maxZ < segMinZ ||
      b.minZ > segMaxZ
    ) {
      continue;
    }

    let tmin = 0;
    let tmax = bestT;

    if (Math.abs(dx) <= 1e-7) {
      if (x0 < b.minX || x0 > b.maxX) continue;
    } else {
      let tx1 = (b.minX - x0) * invDx;
      let tx2 = (b.maxX - x0) * invDx;
      if (tx1 > tx2) {
        const tmp = tx1;
        tx1 = tx2;
        tx2 = tmp;
      }
      if (tx1 > tmin) tmin = tx1;
      if (tx2 < tmax) tmax = tx2;
      if (tmin > tmax) continue;
    }

    if (Math.abs(dy) <= 1e-7) {
      if (y0 < b.minY || y0 > b.maxY) continue;
    } else {
      let ty1 = (b.minY - y0) * invDy;
      let ty2 = (b.maxY - y0) * invDy;
      if (ty1 > ty2) {
        const tmp = ty1;
        ty1 = ty2;
        ty2 = tmp;
      }
      if (ty1 > tmin) tmin = ty1;
      if (ty2 < tmax) tmax = ty2;
      if (tmin > tmax) continue;
    }

    if (Math.abs(dz) <= 1e-7) {
      if (z0 < b.minZ || z0 > b.maxZ) continue;
    } else {
      let tz1 = (b.minZ - z0) * invDz;
      let tz2 = (b.maxZ - z0) * invDz;
      if (tz1 > tz2) {
        const tmp = tz1;
        tz1 = tz2;
        tz2 = tmp;
      }
      if (tz1 > tmin) tmin = tz1;
      if (tz2 < tmax) tmax = tz2;
      if (tmin > tmax) continue;
    }

    // Ignore grazing exits when origin skims < 0.16m inside an edge; catch real wall penetration
    if (tmin <= 0.002) {
      if (tmax * segLen < 0.22) continue;
      tmin = 0.004;
    }

    if (tmin < bestT) {
      bestT = tmin;
      found = true;
    }
  }

  if (found) {
    out.hit = true;
    out.t = bestT;
    out.x = x0 + dx * bestT;
    out.y = y0 + dy * bestT;
    out.z = z0 + dz * bestT;
  }
  return found;
}

export function hasLineOfSight(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  boxes: WorldColliderBox[] | undefined,
  boxCount: number,
): boolean {
  return !raycastWorldWalls(x0, y0, z0, x1, y1, z1, boxes, boxCount, _losHitScratch);
}

/**
 * Samples the walkable deck & stone approach ramp elevation of the Center Moat Bridge
 * (X in [-1.76, +1.76], Z in [23.1, 30.9], deck Y = 0.54m). Returns 0.02m off-bridge.
 */
export function sampleMoatBridgeFloorY(x: number, z: number): number {
  if (Math.abs(x) <= 1.78 && z >= 23.1 && z <= 30.9) {
    if (z < 24.25) {
      const t = (z - 23.1) / (24.25 - 23.1);
      return 0.02 + t * 0.52;
    }
    if (z > 29.75) {
      const t = (30.9 - z) / (30.9 - 29.75);
      return 0.02 + t * 0.52;
    }
    return 0.54;
  }
  return 0.02;
}

/**
 * Pushes any destination target that falls inside the Horizontal Moat water
 * cleanly onto the nearest dry north/south bank so units never target the river.
 */
export function sanitizeGoalOutsideMoat(goalX: number, goalZ: number, out: XZOut): void {
  if (
    goalZ > MOAT_MIN_Z - 0.5 &&
    goalZ < MOAT_MAX_Z + 0.5 &&
    Math.abs(goalX) < MOAT_MAX_X + 0.35 &&
    Math.abs(goalX) > MOAT_BRIDGE_HALF_W - 0.2
  ) {
    out.x = goalX;
    out.z = goalZ < 27.0 ? MOAT_MIN_Z - 0.9 : MOAT_MAX_Z + 0.9;
    return;
  }
  out.x = goalX;
  out.z = goalZ;
}

/**
 * Bridge-and-flank waypoint steering across the Horizontal East-West Moat
 * (X in [-14.15, +14.15], Z in [24.0, 30.0]): funnels units cleanly onto the
 * Center Bridge (X = 0) or around the dry East/West banks (|X| >= 15.0).
 */
export function computeMoatBridgeWaypoint(
  curX: number,
  curZ: number,
  goalX: number,
  goalZ: number,
  out: XZOut,
): boolean {
  const northApproachZ = 23.25;
  const southApproachZ = 30.75;
  const inMoatSpanCur = Math.abs(curX) < 14.4;
  const inMoatSpanGoal = Math.abs(goalX) < 14.4;

  // Sanitize goal if it sits inside the moat water
  let gx = goalX;
  let gz = goalZ;
  if (
    gz > MOAT_MIN_Z - 0.45 &&
    gz < MOAT_MAX_Z + 0.45 &&
    Math.abs(gx) < MOAT_MAX_X + 0.3 &&
    Math.abs(gx) > MOAT_BRIDGE_HALF_W - 0.2
  ) {
    gz = curZ <= 27.0 ? northApproachZ : southApproachZ;
  }

  // Already crossing the center bridge corridor -> continue straight to the exit side
  if (curZ >= MOAT_MIN_Z - 0.35 && curZ <= MOAT_MAX_Z + 0.35 && Math.abs(curX) <= 1.85) {
    if (gz > MOAT_MAX_Z - 0.2) {
      out.x = 0.0;
      out.z = southApproachZ + 0.35;
      return true;
    }
    if (gz < MOAT_MIN_Z + 0.2) {
      out.x = 0.0;
      out.z = northApproachZ - 0.35;
      return true;
    }
    out.x = 0.0;
    out.z = gz;
    return true;
  }

  const crossingNorthToSouth = curZ < MOAT_MIN_Z + 0.15 && gz > MOAT_MAX_Z - 0.15;
  const crossingSouthToNorth = curZ > MOAT_MAX_Z - 0.15 && gz < MOAT_MIN_Z + 0.15;

  if ((crossingNorthToSouth || crossingSouthToNorth) && (inMoatSpanCur || inMoatSpanGoal)) {
    // Pick shorter dry crossing: Center Bridge (X = 0) vs East/West dry flank (|X| = 15.1)
    const flankX = curX >= 0 ? 15.1 : -15.1;
    const costBridge = Math.abs(curX) + Math.abs(gx);
    const costFlank = Math.abs(curX - flankX) + Math.abs(gx - flankX);
    const crossX = costFlank + 1.2 < costBridge ? flankX : 0.0;

    if (crossX === 0.0) {
      if (Math.abs(curX) > 1.15) {
        out.x = 0.0;
        out.z = crossingNorthToSouth ? northApproachZ : southApproachZ;
        return true;
      }
      out.x = 0.0;
      out.z = crossingNorthToSouth ? southApproachZ + 0.35 : northApproachZ - 0.35;
      return true;
    } else {
      if (Math.abs(curX) < 14.55) {
        out.x = flankX;
        out.z = crossingNorthToSouth ? northApproachZ : southApproachZ;
        return true;
      }
      out.x = flankX;
      out.z = crossingNorthToSouth ? southApproachZ : northApproachZ;
      return true;
    }
  }

  out.x = gx;
  out.z = gz;
  return false;
}

/**
 * Solid circle-vs-AABB collision pushout (2 iterations for clean corner sliding).
 * Models walking on top of the Y=5.22m wall walkway are cleanly above maxY=5.15m.
 */
export function resolveCircleVsWorld(
  x: number,
  y: number,
  z: number,
  radius: number,
  boxes: WorldColliderBox[],
  boxCount: number,
  out: XZOut,
): void {
  let rx = x;
  let rz = z;
  const rSq = radius * radius;
  const cache = _spatialCacheMap.get(boxes);

  if (cache && cache.valid && cache.count === boxCount) {
    const yHigh = y + 1.65;
    for (let iter = 0; iter < 2; iter++) {
      let pushed = false;
      _visitToken += 1;
      if (_visitToken > 1000000000) {
        _visitStampArr.fill(0);
        _visitToken = 1;
      }
      const token = _visitToken;

      const testBox = (i: number) => {
        if (_visitStampArr[i] === token) return;
        _visitStampArr[i] = token;
        const b = boxes[i];
        if (y >= b.maxY - 0.08 || yHigh <= b.minY) return;
        const closestX = rx < b.minX ? b.minX : rx > b.maxX ? b.maxX : rx;
        const closestZ = rz < b.minZ ? b.minZ : rz > b.maxZ ? b.maxZ : rz;
        const dx = rx - closestX;
        const dz = rz - closestZ;
        const distSq = dx * dx + dz * dz;
        if (distSq < rSq) {
          pushed = true;
          if (distSq > 1e-8) {
            const dist = Math.sqrt(distSq);
            const pushDist = radius - dist;
            rx += (dx / dist) * pushDist;
            rz += (dz / dist) * pushDist;
          } else {
            const penLeft = rx - b.minX;
            const penRight = b.maxX - rx;
            const penNorth = rz - b.minZ;
            const penSouth = b.maxZ - rz;
            const minPen = Math.min(penLeft, penRight, penNorth, penSouth);
            if (minPen === penLeft) {
              rx = b.minX - radius;
            } else if (minPen === penRight) {
              rx = b.maxX + radius;
            } else if (minPen === penNorth) {
              rz = b.minZ - radius;
            } else {
              rz = b.maxZ + radius;
            }
          }
        }
      };

      const gCount = cache.globalMovCount;
      const gIdx = cache.globalMovIndices;
      for (let g = 0; g < gCount; g++) {
        testBox(gIdx[g]);
      }

      const c0 = Math.max(0, Math.min(GRID_COLS - 1, Math.floor((rx - radius - GRID_MIN_X) / GRID_CELL)));
      const c1 = Math.max(0, Math.min(GRID_COLS - 1, Math.floor((rx + radius - GRID_MIN_X) / GRID_CELL)));
      const r0 = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor((rz - radius - GRID_MIN_Z) / GRID_CELL)));
      const r1 = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor((rz + radius - GRID_MIN_Z) / GRID_CELL)));

      for (let r = r0; r <= r1; r++) {
        const rowOff = r * GRID_COLS;
        for (let c = c0; c <= c1; c++) {
          let e = cache.cellHeads[rowOff + c];
          while (e >= 0) {
            testBox(cache.nodeBoxIdx[e]);
            e = cache.nodeNext[e];
          }
        }
      }

      if (!pushed) break;
    }

    out.x = rx;
    out.z = rz;
    return;
  }

  for (let iter = 0; iter < 2; iter++) {
    let pushed = false;
    for (let i = 0; i < boxCount; i++) {
      const b = boxes[i];
      if (b.blocksMovement === false) continue;
      // Skip boxes clearly above or below the character's elevation
      if (y >= b.maxY - 0.08 || y + 1.65 <= b.minY) continue;

      const closestX = rx < b.minX ? b.minX : rx > b.maxX ? b.maxX : rx;
      const closestZ = rz < b.minZ ? b.minZ : rz > b.maxZ ? b.maxZ : rz;
      const dx = rx - closestX;
      const dz = rz - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < rSq) {
        pushed = true;
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const pushDist = radius - dist;
          rx += (dx / dist) * pushDist;
          rz += (dz / dist) * pushDist;
        } else {
          // Center penetrated inside AABB -> eject along shallowest face
          const penLeft = rx - b.minX;
          const penRight = b.maxX - rx;
          const penNorth = rz - b.minZ;
          const penSouth = b.maxZ - rz;
          const minPen = Math.min(penLeft, penRight, penNorth, penSouth);
          if (minPen === penLeft) {
            rx = b.minX - radius;
          } else if (minPen === penRight) {
            rx = b.maxX + radius;
          } else if (minPen === penNorth) {
            rz = b.minZ - radius;
          } else {
            rz = b.maxZ + radius;
          }
        }
      }
    }
    if (!pushed) break;
  }

  out.x = rx;
  out.z = rz;
}

function segmentIntersectsAABB2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dz = bz - az;

  // clip(-dx, ax - minX)
  if (Math.abs(-dx) < 1e-8) {
    if (ax - minX < 0) return false;
  } else {
    const r = (ax - minX) / -dx;
    if (-dx < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
  }
  // clip(dx, maxX - ax)
  if (Math.abs(dx) < 1e-8) {
    if (maxX - ax < 0) return false;
  } else {
    const r = (maxX - ax) / dx;
    if (dx < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
  }
  // clip(-dz, az - minZ)
  if (Math.abs(-dz) < 1e-8) {
    if (az - minZ < 0) return false;
  } else {
    const r = (az - minZ) / -dz;
    if (-dz < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
  }
  // clip(dz, maxZ - az)
  if (Math.abs(dz) < 1e-8) {
    if (maxZ - az < 0) return false;
  } else {
    const r = (maxZ - az) / dz;
    if (dz < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
  }

  return t0 <= t1;
}

function tryBypassNanjingSandtable(
  curX: number,
  curZ: number,
  destX: number,
  destZ: number,
  njGateZ: number,
  out: XZOut,
): boolean {
  const njX = NANJING_CENTER_X;
  const sandMinX = njX - 1.72;
  const sandMaxX = njX + 1.72;
  const sandMinZ = njGateZ - 7.92;
  const sandMaxZ = njGateZ - 5.48;
  if (!segmentIntersectsAABB2D(curX, curZ, destX, destZ, sandMinX, sandMaxX, sandMinZ, sandMaxZ)) {
    return false;
  }

  const sandNorthExitZ = njGateZ - 8.1;
  const sandSouthExitZ = njGateZ - 5.25;
  const westX = njX - 2.18;
  const eastX = njX + 2.18;
  const westCost = Math.abs(curX - westX) + Math.abs(destX - westX);
  const eastCost = Math.abs(curX - eastX) + Math.abs(destX - eastX);
  const laneX = westCost <= eastCost ? westX : eastX;

  if (curZ <= sandMinZ + 0.05) {
    if (curX > sandMinX && curX < sandMaxX) {
      out.x = laneX;
      out.z = sandNorthExitZ;
      return true;
    }
    out.x = curX >= njX ? eastX : westX;
    out.z = Math.min(destZ, sandSouthExitZ);
    return true;
  }
  if (curZ >= sandMaxZ - 0.05) {
    if (curX > sandMinX && curX < sandMaxX) {
      out.x = laneX;
      out.z = sandSouthExitZ;
      return true;
    }
    out.x = curX >= njX ? eastX : westX;
    out.z = Math.max(destZ, sandNorthExitZ);
    return true;
  }

  const exitNorth = curZ + destZ <= 2 * (njGateZ - 6.7);
  const curSide = curX >= njX ? 1 : -1;
  out.x = njX + curSide * 2.18;
  out.z = exitNorth ? sandNorthExitZ : sandSouthExitZ;
  return true;
}

function tryBypassNanjingStaircaseSide(
  curX: number,
  curZ: number,
  destX: number,
  destZ: number,
  stairNorthZ: number,
  stairBypassZ: number,
  side: number,
  out: XZOut,
): boolean {
  const njX = NANJING_CENTER_X;
  const innerX = njX + side * 6.75;
  const outerX = njX + side * 9.85;
  const loX = Math.min(innerX, outerX);
  const hiX = Math.max(innerX, outerX);
  const curInOrPastOuter = side > 0 ? curX >= hiX : curX <= loX;
  const destPastOrInStairFromOuter = side > 0 ? destX <= hiX : destX >= loX;
  const curInOrPastInner = side > 0 ? curX <= loX : curX >= hiX;
  const destPastOrInStairFromInner = side > 0 ? destX >= loX : destX <= hiX;
  const crossesFromOuter = curInOrPastOuter && destPastOrInStairFromOuter;
  const crossesFromInner = curInOrPastInner && destPastOrInStairFromInner;
  const curInsideBand = curX > loX && curX < hiX;
  if ((crossesFromOuter || crossesFromInner || curInsideBand) && (curZ > stairNorthZ || destZ > stairNorthZ)) {
    if (curZ > stairNorthZ) {
      out.x = crossesFromOuter
        ? njX + side * 10.45
        : crossesFromInner
          ? njX + side * 6.25
          : Math.abs(curX - loX) < Math.abs(hiX - curX)
            ? njX + side * 6.25
            : njX + side * 10.45;
      out.z = stairBypassZ;
      return true;
    }
    if (crossesFromOuter) {
      out.x = njX + side * 6.15;
    } else if (crossesFromInner) {
      out.x = njX + side * 10.55;
    } else {
      const toInnerSide = side > 0 ? destX <= innerX : destX >= innerX;
      out.x = toInnerSide ? njX + side * 6.15 : njX + side * 10.55;
    }
    out.z = stairBypassZ;
    return true;
  }
  return false;
}

function tryBypassNanjingStaircase(
  curX: number,
  curZ: number,
  destX: number,
  destZ: number,
  njGateZ: number,
  nanjingProgress: number,
  out: XZOut,
): boolean {
  if (nanjingProgress < 0.25) return false;
  const stairNorthZ = njGateZ - 7.95;
  const stairBypassZ = njGateZ - 8.28;
  return (
    tryBypassNanjingStaircaseSide(curX, curZ, destX, destZ, stairNorthZ, stairBypassZ, 1, out) ||
    tryBypassNanjingStaircaseSide(curX, curZ, destX, destZ, stairNorthZ, stairBypassZ, -1, out)
  );
}

/**
 * Gate-and-Moat-aware waypoint steering: guides ground units cleanly OVER the
 * Horizontal Moat Center Bridge (X = 0) and THROUGH Zhonghua Gate archway
 * (x = NANJING_CENTER_X) so they never run blindly into water or brick walls.
 */
export function computeNanjingGateWaypoint(
  curX: number,
  curZ: number,
  goalX: number,
  goalZ: number,
  njGateZ: number,
  nanjingProgress: number,
  out: XZOut,
  siheyuanVisible = njGateZ < -26.0,
  gateOpen = true,
): void {
  // 1. Always route cleanly over the Horizontal Moat center bridge or dry flanks first
  computeMoatBridgeWaypoint(curX, curZ, goalX, goalZ, out);
  const safeGoalX = out.x;
  const safeGoalZ = out.z;

  const njX = NANJING_CENTER_X;
  const southFace = njGateZ + 4.05;
  const northFace = njGateZ - 1.75;

  // 2. When Siheyuan sits between Nanjing and front courtyard, route cleanly along East/West dry flank roads (±14.4)
  if (siheyuanVisible && njGateZ < -26.0) {
    const flankSide =
      Math.abs(curX) > 2.2 ? (curX >= 0 ? 1 : -1) : safeGoalX >= 0 ? 1 : -1;
    const flankX = flankSide * 14.4;
    // Southbound from Nanjing exterior (past southFace) toward front plaza (Z >= 15.0)
    if (
      curZ > southFace &&
      safeGoalZ >= 15.0 &&
      ((curZ <= -11.5 && Math.abs(curX) < 13.8) || (curZ < 19.65 && Math.abs(curX) >= 13.4))
    ) {
      if (Math.abs(curX) < 13.8 && curZ <= -11.5) {
        out.x = flankX;
        out.z = -12.4;
      } else {
        out.x = flankX;
        out.z = 20.1;
      }
      return;
    }
    // Clear the Watchtower corner at Z in [19.65, 21.5] before cutting inward to goal
    if (curZ >= 19.65 && curZ <= 21.5 && Math.abs(curX) >= 13.4 && safeGoalZ >= 15.0 && Math.abs(safeGoalX) < 13.0) {
      out.x = flankSide * 12.8;
      out.z = 20.1;
      return;
    }
    // Northbound from front plaza toward Nanjing (goalZ <= -12.0)
    if (
      safeGoalZ <= -12.0 &&
      ((curZ >= 15.8 && Math.abs(curX) < 13.8) || (curZ > -12.2 && Math.abs(curX) >= 13.4))
    ) {
      if (Math.abs(curX) < 13.8) {
        out.x = flankX;
        out.z = Math.max(curZ, 20.15);
      } else {
        out.x = flankX;
        out.z = -12.4;
      }
      return;
    }
  }

  if (nanjingProgress < 0.14) {
    if (tryBypassNanjingSandtable(curX, curZ, safeGoalX, safeGoalZ, njGateZ, out)) return;
    out.x = safeGoalX;
    out.z = safeGoalZ;
    return;
  }

  const tryBypassSandtable = (destX: number, destZ: number): boolean =>
    tryBypassNanjingSandtable(curX, curZ, destX, destZ, njGateZ, out);

  const tryBypassStaircase = (destX: number, destZ: number): boolean =>
    tryBypassNanjingStaircase(curX, curZ, destX, destZ, njGateZ, nanjingProgress, out);

  // If Zhonghua Gate is sealed closed (中華門：關), hold ground units cleanly on their side apron instead of ramming the door!
  if (!gateOpen && nanjingProgress >= 0.35) {
    if (curZ > njGateZ + 1.35 && safeGoalZ < njGateZ + 0.15) {
      out.x = curX < njX - 3.0 ? njX - 3.0 : curX > njX + 3.0 ? njX + 3.0 : curX;
      out.z = southFace + 0.65;
      return;
    }
    if (curZ < njGateZ + 0.15 && safeGoalZ > njGateZ + 1.35) {
      out.x = curX < njX - 3.0 ? njX - 3.0 : curX > njX + 3.0 ? njX + 3.0 : curX;
      out.z = northFace - 0.65;
      return;
    }
  }

  // Going from outside (south) to inside Nanjing (north)
  if (curZ > southFace && safeGoalZ < northFace) {
    if (Math.abs(curX - njX) > 1.45) {
      out.x = njX;
      out.z = southFace + 0.55;
      return;
    }
    out.x = njX;
    out.z = northFace - 0.55;
    return;
  }

  // Inside the gate tunnel -> keep centered until clear of the south wall thickness
  if (curZ <= southFace && curZ >= northFace && safeGoalZ < northFace) {
    if (Math.abs(curX - njX) > 1.55) {
      out.x = njX;
      out.z = curZ;
      return;
    }
    out.x = njX;
    out.z = northFace - 0.7;
    return;
  }

  // Going from inside Nanjing (north) to outside (south)
  if (curZ < northFace && safeGoalZ > southFace) {
    if (tryBypassStaircase(njX, northFace - 0.55)) {
      tryBypassSandtable(out.x, out.z);
      return;
    }
    if (tryBypassSandtable(njX, northFace - 0.55)) return;
    if (Math.abs(curX - njX) > 1.45) {
      out.x = njX;
      out.z = northFace - 0.55;
      return;
    }
    out.x = njX;
    out.z = southFace + 0.55;
    return;
  }

  // Moving laterally inside Nanjing City -> avoid staircases, sandtable & Supreme HQ palace
  if (curZ < northFace && safeGoalZ < northFace) {
    if (tryBypassStaircase(safeGoalX, safeGoalZ)) {
      tryBypassSandtable(out.x, out.z);
      return;
    }
    if (tryBypassSandtable(safeGoalX, safeGoalZ)) return;

    const hqMinX = njX - 6.75;
    const hqMaxX = njX + 6.75;
    const hqMinZ = njGateZ - 16.1;
    const hqMaxZ = njGateZ - 8.9;
    const crossingHqZ =
      (curZ > hqMinZ && safeGoalZ < hqMinZ) || (curZ < hqMaxZ && safeGoalZ > hqMaxZ);
    if (crossingHqZ) {
      if (curX > hqMinX && curX < hqMaxX) {
        out.x = curX >= njX ? njX + 7.45 : njX - 7.45;
        out.z =
          safeGoalZ < hqMinZ && curZ > njGateZ - 12.6
            ? hqMaxZ + 0.15
            : safeGoalZ > hqMaxZ && curZ < njGateZ - 12.6
              ? hqMinZ - 0.15
              : curZ;
        return;
      }
      // Already outside HQ flanks while crossing past HQ depth: finish passing HQ before cutting inward
      const side = curX >= njX ? 1 : -1;
      if (Math.abs(safeGoalX - njX) < 6.75) {
        out.x = njX + side * 7.45;
        out.z = safeGoalZ < hqMinZ ? hqMinZ - 0.35 : hqMaxZ + 0.35;
        return;
      }
    }
  }

  out.x = safeGoalX;
  out.z = safeGoalZ;
}

export interface RampStepOut {
  x: number;
  y: number;
  z: number;
}

/**
 * Physically faithful ramp & gate navigation for units moving between ground level (Y=0.02)
 * and Nanjing City's elevated battlements walkway (Y=5.22m) via the two interior stone ramps
 * at localX = ±8.35 (approached cleanly from north stair foot localZ = -7.85).
 */
export function computeNanjingRampStep(
  curX: number,
  curY: number,
  curZ: number,
  goalX: number,
  goalY: number,
  goalZ: number,
  njGateZ: number,
  nanjingProgress: number,
  out: RampStepOut,
  siheyuanVisible = njGateZ < -26.0,
  gateOpen = true,
): void {
  const njX = NANJING_CENTER_X;
  const wantWall = goalY > 4.0 && nanjingProgress >= 0.35;
  const onWallOrRampHigh = curY >= 2.6;
  const rampFootZ = njGateZ - 7.65;
  const rampTopZ = njGateZ - 1.65;
  const rampEnterZ = njGateZ - 8.38;

  // Case 1: On ground -> wants to climb UP onto Nanjing City Wall battlements
  if (!onWallOrRampHigh && wantWall) {
    const side = goalX >= njX ? 1 : -1;
    const rampX = njX + side * 8.35;
    const insideStairCorridor = Math.abs(curX - rampX) <= 1.12 && curZ >= njGateZ - 7.95;

    if (!insideStairCorridor) {
      // First enter Nanjing City through Zhonghua Gate if currently outside
      if (curZ > njGateZ - 1.95) {
        computeNanjingGateWaypoint(curX, curZ, rampX, rampEnterZ, njGateZ, nanjingProgress, out, siheyuanVisible, gateOpen);
        out.y = 0.02;
        return;
      }
      // If currently beside the staircase walls on the ground, walk north along the unit's own clear lane first
      if (Math.abs(curX - rampX) > 1.12 && curZ > njGateZ - 7.95) {
        const isOuterOfRamp = side > 0 ? curX >= rampX : curX <= rampX;
        const clearLaneX = isOuterOfRamp ? njX + side * 10.55 : njX + side * 6.05;
        out.x = clearLaneX;
        out.z = rampEnterZ;
        out.y = 0.02;
        return;
      }
      // North of stair mouth: cross central courtyard via waypoint if needed, else funnel straight to stair center
      if (Math.abs(curX - rampX) > 0.62) {
        if (side > 0 ? curX < njX + 5.6 : curX > njX - 5.6) {
          computeNanjingGateWaypoint(curX, curZ, rampX, rampEnterZ, njGateZ, nanjingProgress, out, siheyuanVisible, gateOpen);
        } else {
          out.x = rampX;
          out.z = rampEnterZ;
        }
        out.y = 0.02;
        return;
      }
    }

    // Centered at stair mouth or already inside staircase corridor: climb cleanly up to rear Chengtai landing!
    const rampT = Math.max(0, Math.min(1, (curZ - rampFootZ) / (rampTopZ - rampFootZ)));
    out.x = rampX;
    out.z = njGateZ - 1.15;
    out.y = 0.02 + rampT * 5.22;
    return;
  }

  // Case 2: Already high on ramp or wall -> wants to stay on wall battlements (routing around Gatehouse flanks)
  if (onWallOrRampHigh && wantWall) {
    if (curZ < njGateZ - 1.25) {
      // Finish stepping off top of ramp onto the rear Chengtai walkway
      const rampX = curX >= njX ? njX + 8.35 : njX - 8.35;
      out.x = rampX;
      out.z = njGateZ - 1.15;
      out.y = 5.22;
      return;
    }
    if (curZ < njGateZ + 1.05 && goalZ > njGateZ + 1.05 && Math.abs(curX - njX) < 10.6) {
      // Route laterally along rear Chengtai corridor to clear the Gatehouse core hall
      const flankSide = goalX >= njX ? 1 : -1;
      out.x = njX + flankSide * 11.8;
      out.z = njGateZ - 1.15;
      out.y = 5.22;
      return;
    }
    if (curZ < njGateZ + 1.75 && goalZ > njGateZ + 1.05 && Math.abs(curX - njX) >= 10.6) {
      // Advance forward along open Chengtai flank deck onto the front promenade
      const flankSide = curX >= njX ? 1 : -1;
      out.x = njX + flankSide * 11.8;
      out.z = njGateZ + 2.25;
      out.y = 5.22;
      return;
    }
    out.x = goalX;
    out.z = goalZ;
    out.y = goalY;
    return;
  }

  // Case 3: Currently on wall or inside stair corridor (once built >= 25%) wanting ground -> route around Gatehouse flanks & down stair mouth
  const inEastStair = Math.abs(curX - (njX + 8.35)) <= 1.12;
  const inWestStair = Math.abs(curX - (njX - 8.35)) <= 1.12;
  const onStairDescent =
    !wantWall &&
    (onWallOrRampHigh ||
      (nanjingProgress >= 0.25 &&
        curZ >= njGateZ - 7.88 &&
        curZ <= njGateZ - 1.1 &&
        (inEastStair || inWestStair)));
  if (onStairDescent) {
    if (curZ > njGateZ + 1.05 && Math.abs(curX - njX) < 10.6) {
      const flankSide = curX >= njX ? 1 : -1;
      out.x = njX + flankSide * 11.8;
      out.z = njGateZ + 2.25;
      out.y = 5.22;
      return;
    }
    if (curZ > njGateZ - 0.85 && Math.abs(curX - njX) >= 10.6) {
      const flankSide = curX >= njX ? 1 : -1;
      out.x = njX + flankSide * 11.8;
      out.z = njGateZ - 1.15;
      out.y = 5.22;
      return;
    }
    const rampX = curX >= njX ? njX + 8.35 : njX - 8.35;
    if (Math.abs(curX - rampX) > 0.95 && curZ > njGateZ - 1.65) {
      out.x = rampX;
      out.z = njGateZ - 1.25;
      out.y = 5.22;
      return;
    }
    const rampT = Math.max(0, Math.min(1, (curZ - rampFootZ) / (rampTopZ - rampFootZ)));
    out.x = rampX;
    out.z = rampEnterZ;
    out.y = 0.02 + rampT * 5.22;
    return;
  }

  // Case 4: Ground -> Ground (use standard Zhonghua Gate, Sandtable, Staircase-bypass & HQ-avoiding routing)
  computeNanjingGateWaypoint(curX, curZ, goalX, goalZ, njGateZ, nanjingProgress, out, siheyuanVisible, gateOpen);
  out.y = goalY;
}

/**
 * Samples the walkable floor elevation Y inside and atop Nanjing City's
 * twin Ming stone staircases (localX = ±8.35, localZ = -7.65 .. -1.35)
 * and elevated city wall battlements (front walkway Y = 5.22m, corner bastions Y = 5.66m,
 * side & rear curtain walls Y = 4.90m). Returns 0.02m on normal ground.
 */
export function sampleNanjingFloorY(
  x: number,
  curY: number,
  z: number,
  njGateZ: number,
  nanjingProgress: number,
): number {
  const bridgeY = sampleMoatBridgeFloorY(x, z);
  if (nanjingProgress < 0.25) return bridgeY;

  const lx = x - NANJING_CENTER_X;
  const lz = z - njGateZ;

  // 1. Twin Interior Ming Stone Staircases (localX = ±8.35, width = 2.38m)
  const onStairX = Math.abs(lx - 8.35) <= 1.38 || Math.abs(lx + 8.35) <= 1.38;
  if (onStairX && lz >= -7.95 && lz <= -1.25) {
    const t = Math.max(0, Math.min(1, (lz - -7.65) / (-1.65 - -7.65)));
    const stairY = 0.02 + t * 5.2;
    // Allow smooth entry from bottom, top landing, or jumping onto steps without teleporting sideways into tall masonry
    if (curY >= stairY - 1.45) {
      return stairY;
    }
  }

  // 2. Elevated Front City Wall Battlements Walkway & Watch Bastions
  if (curY >= 3.65) {
    // Corner Artillery Bastions (slightly raised platform Y = 5.66m)
    if (Math.abs(lx) >= 16.1 && Math.abs(lx) <= 20.3 && lz >= -1.55 && lz <= 3.95) {
      return 5.66;
    }
    // Main Front Chengtai Deck, Promenade & Rear Walkway (Y = 5.22m)
    if (Math.abs(lx) <= 19.35 && lz >= -1.58 && lz <= 3.55) {
      return 5.22;
    }
    // East & West Side Enclosure Curtain Walls (Y = 4.90m)
    if (Math.abs(lx) >= 16.9 && Math.abs(lx) <= 19.45 && lz >= -35.6 && lz <= -1.1) {
      return 4.9;
    }
    // Rear North Curtain Wall & Airfield Gate Lintel (Y = 4.90m)
    if (Math.abs(lx) <= 19.3 && lz >= -36.0 && lz <= -33.65) {
      return 4.9;
    }
  }

  return bridgeY;
}


