import * as THREE from 'three';
import { SiheyuanMaterials } from './materials';
import { mergeStaticMeshesByMaterial } from './meshOptimizer';

export interface DestructibleBuildingTarget {
  id: 'zhengfang' | 'eastXiangfang' | 'westXiangfang' | 'daozuo';
  label: string;
  group: THREE.Group;
  centerX: number;
  centerZ: number;
  baseY: number;
  baseRotY: number;
  spanX: number;
  spanZ: number;
  roofY: number;
  repairX: number;
  repairZ: number;
}

export interface SiheyuanBuildResult {
  root: THREE.Group;
  compoundGroup: THREE.Group;
  destructibleBuildings: DestructibleBuildingTarget[];
  lanternLights: THREE.PointLight[];
  lanternBaseIntensities: number[];
  lanternGroups: THREE.Group[];
  skyGroup: THREE.Group;
  skyDomeMat: THREE.ShaderMaterial;
  moonMesh: THREE.Mesh;
  moonHalo: THREE.Mesh;
  starPoints: THREE.Points;
  starMaterial: THREE.PointsMaterial;
  fireflyPoints: THREE.Points;
  fireflyMaterial: THREE.PointsMaterial;
  shrineLight: THREE.PointLight;
  mainDoorTargets: THREE.Object3D[];
  setMainDoorsOpen: (openAmount: number) => void;
  updateFish: (elapsedSec: number) => void;
  postOptimizeMerge: () => void;
  syncDynamicMatrices: () => void;
  dispose: () => void;
}

interface RoofSpec {
  width: number;      // span along X (ridge length)
  depth: number;      // span along Z (front-to-back eave overhang)
  eaveY: number;      // Y height at eave line
  ridgeHeight: number;// additional height from eaveY to ridge
  curveSag?: number;  // traditional Juzi (舉架) concave sag
  tileRibStep?: number;
}

/**
 * Helper to build a traditional Chinese curved Yingshan (硬山) pitched roof
 * with concave curve (舉折), Zhengji (正脊), upturned ridge ends (翹角/吻獸),
 * side Chuiji (垂脊), gable parapet walls (山牆墀頭), and instanced cylindrical Tongwa ribs.
 */
function buildCurvedRoof(
  spec: RoofSpec,
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const group = new THREE.Group();
  const halfW = spec.width / 2;
  const halfD = spec.depth / 2;
  const sag = spec.curveSag ?? 0.24;
  const h = spec.ridgeHeight;
  const thickness = 0.14;

  // Build curved roof slab profile in Z-Y plane, then extrude along X
  const shape = new THREE.Shape();
  const samples = 8;
  const roofCurve = (t: number): { z: number; y: number } => {
    // t in [-1, 1], 0 is ridge
    const absT = Math.abs(t);
    // Concave Chinese roof profile: steeper near ridge, gentler flare at eaves
    const y = h * Math.pow(1 - absT, 1.55) - sag * Math.sin(absT * Math.PI) * 0.25;
    return { z: t * halfD, y };
  };

  // Top surface from -1 to +1
  for (let i = 0; i <= samples * 2; i++) {
    const t = -1 + (i / (samples * 2)) * 2;
    const pt = roofCurve(t);
    if (i === 0) shape.moveTo(pt.z, pt.y);
    else shape.lineTo(pt.z, pt.y);
  }
  // Bottom thickness back from +1 to -1
  for (let i = samples * 2; i >= 0; i--) {
    const t = -1 + (i / (samples * 2)) * 2;
    const pt = roofCurve(t);
    shape.lineTo(pt.z, pt.y - thickness);
  }
  shape.closePath();

  const extrudeGeo = trackGeo(
    new THREE.ExtrudeGeometry(shape, {
      depth: spec.width,
      bevelEnabled: false,
      curveSegments: 6,
    }),
  );
  // ExtrudeGeometry extrudes along +Z from 0..width; rotate so profile (shape X=Z, Y=Y) maps cleanly:
  // Shape X -> World Z, Shape Y -> World Y, Extrude Z -> World X
  extrudeGeo.rotateY(Math.PI / 2);
  extrudeGeo.translate(-halfW, spec.eaveY, 0);

  const roofShell = new THREE.Mesh(extrudeGeo, mats.roofTile);
  roofShell.castShadow = true;
  roofShell.receiveShadow = true;
  group.add(roofShell);

  // Main Ridge Beam (正脊) & Finials / Side Ridge Strips — unified shadow flags for 1-draw-call roofRidge batching
  const ridgeGeo = trackGeo(new THREE.BoxGeometry(spec.width + 0.18, 0.2, 0.22));
  const ridgeMesh = new THREE.Mesh(ridgeGeo, mats.roofRidge);
  ridgeMesh.position.set(0, spec.eaveY + h + 0.06, 0);
  ridgeMesh.receiveShadow = true;
  group.add(ridgeMesh);

  // Upturned ridge finials (正吻 / 翹脊端)
  const finialShape = new THREE.Shape();
  finialShape.moveTo(0, 0);
  finialShape.lineTo(0.28, 0.04);
  finialShape.lineTo(0.36, 0.34);
  finialShape.lineTo(0.18, 0.38);
  finialShape.lineTo(0.06, 0.18);
  finialShape.closePath();
  const finialGeo = trackGeo(
    new THREE.ExtrudeGeometry(finialShape, {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 2,
    }),
  );
  finialGeo.translate(0, 0, -0.08);
  for (const dir of [-1, 1]) {
    const finial = new THREE.Mesh(finialGeo, mats.roofRidge);
    finial.position.set(dir * (halfW - 0.02), spec.eaveY + h + 0.05, 0);
    finial.scale.x = dir;
    finial.receiveShadow = true;
    group.add(finial);
  }

  // Side Ridge Strips (垂脊) + Corner Ridge Beasts (走獸) along X = ±halfW
  const chuijiPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 6; i++) {
    const t = -1 + (i / 6) * 2;
    const pt = roofCurve(t);
    chuijiPts.push(new THREE.Vector3(0, spec.eaveY + pt.y + 0.06, pt.z));
  }
  const chuijiCurve = new THREE.CatmullRomCurve3(chuijiPts);
  const chuijiGeo = trackGeo(new THREE.TubeGeometry(chuijiCurve, 8, 0.075, 5, false));
  const beastGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.14, 0.16));

  for (const dir of [-1, 1]) {
    const chuiji = new THREE.Mesh(chuijiGeo, mats.roofRidge);
    chuiji.position.x = dir * (halfW - 0.06);
    chuiji.receiveShadow = true;
    group.add(chuiji);

    // Upturned eave-end ridge tip
    for (const zDir of [-1, 1]) {
      const tip = new THREE.Mesh(beastGeo, mats.roofRidge);
      const endPt = roofCurve(zDir);
      tip.position.set(dir * (halfW - 0.06), spec.eaveY + endPt.y + 0.12, endPt.z * 0.96);
      tip.rotation.x = zDir * -0.3;
      tip.receiveShadow = true;
      group.add(tip);
    }
  }

  // Instanced Cylindrical Tongwa Tile Ribs (筒瓦脊條) across both slopes
  const step = Math.max(0.52, spec.tileRibStep ?? 0.52);
  const ribCols = Math.max(4, Math.floor((spec.width - 0.3) / step));
  const segsPerSlope = 4;
  const totalRibs = ribCols * 2 * segsPerSlope;

  const ribRadius = 0.042;
  const segLen = (halfD / segsPerSlope) * 1.06;
  const ribGeo = trackGeo(new THREE.CylinderGeometry(ribRadius, ribRadius * 1.08, segLen, 4));
  // Align cylinder along Z by rotating X by 90 deg
  ribGeo.rotateX(Math.PI / 2);

  const instancedRibs = new THREE.InstancedMesh(ribGeo, mats.roofTile, totalRibs);
  instancedRibs.castShadow = false;
  instancedRibs.receiveShadow = true;

  const dummy = new THREE.Object3D();
  let idx = 0;
  for (let c = 0; c < ribCols; c++) {
    const x = -halfW + 0.22 + (c / (ribCols - 1)) * (spec.width - 0.44);
    for (const side of [-1, 1]) {
      for (let s = 0; s < segsPerSlope; s++) {
        const t0 = side * (s / segsPerSlope);
        const t1 = side * ((s + 1) / segsPerSlope);
        const p0 = roofCurve(t0);
        const p1 = roofCurve(t1);
        const midZ = (p0.z + p1.z) * 0.5;
        const midY = (p0.y + p1.y) * 0.5 + spec.eaveY + 0.025;
        const angle = Math.atan2(p1.y - p0.y, p1.z - p0.z);

        dummy.position.set(x, midY, midZ);
        dummy.rotation.set(-angle, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        instancedRibs.setMatrixAt(idx++, dummy.matrix);
      }
    }
  }
  instancedRibs.instanceMatrix.needsUpdate = true;
  instancedRibs.computeBoundingSphere();
  group.add(instancedRibs);

  mergeStaticMeshesByMaterial(group, { trackGeo });

  return group;
}

/**
 * Helper to build a traditional hanging Red Palace Lantern (大紅宮燈)
 * using LatheGeometry for the ribbed silk body + gold caps + tassel.
 */
function buildPalaceLantern(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  scale = 1,
): THREE.Group {
  const group = new THREE.Group();

  // Hanging cord (top-anchored at y=0, hangs downward to -0.68*scale)
  const cordGeo = trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.24, 6));
  const cord = new THREE.Mesh(cordGeo, mats.darkTimber);
  cord.position.y = -0.12;
  group.add(cord);

  // Ribbed silk body via LatheGeometry
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.06, -0.58),
    new THREE.Vector2(0.14, -0.54),
    new THREE.Vector2(0.2, -0.46),
    new THREE.Vector2(0.22, -0.39),
    new THREE.Vector2(0.19, -0.31),
    new THREE.Vector2(0.12, -0.25),
    new THREE.Vector2(0.06, -0.24),
  ];
  const bodyGeo = trackGeo(new THREE.LatheGeometry(pts, 14));
  const body = new THREE.Mesh(bodyGeo, mats.lanternSilk);
  group.add(body);

  // Top & Bottom gold caps
  const capGeo = trackGeo(new THREE.CylinderGeometry(0.085, 0.095, 0.045, 12));
  const topCap = new THREE.Mesh(capGeo, mats.lanternCapGold);
  topCap.position.y = -0.245;
  group.add(topCap);

  const botCap = new THREE.Mesh(capGeo, mats.lanternCapGold);
  botCap.position.y = -0.585;
  group.add(botCap);

  // Gold hanging tassel
  const tasselGeo = trackGeo(new THREE.ConeGeometry(0.032, 0.16, 8));
  const tassel = new THREE.Mesh(tasselGeo, mats.lanternCapGold);
  tassel.position.y = -0.68;
  tassel.rotation.x = Math.PI;
  group.add(tassel);

  mergeStaticMeshesByMaterial(group, { freezeMatrices: true, trackGeo });
  group.scale.setScalar(scale);
  return group;
}

/**
 * Helper to build a traditional Chinese building hall (Zhengfang, Erfang, Xiangfang, Daozuo)
 * as a rich multi-part composite THREE.Group grounded at bottom-center Y=0.
 */
interface HallSpec {
  width: number;
  depth: number;
  wallHeight: number;
  plinthHeight: number;
  bayCount: number;
  hasFrontVeranda: boolean;
  hasPlaque?: boolean;
  hasStairs?: boolean;
  roofHeight?: number;
  partialRoofHalf?: boolean; // Exposes Tailiang timber trusses & rafters on one end for active construction!
  hingedCenterDoors?: boolean;
  doorPivotsOut?: {
    left: THREE.Group;
    right: THREE.Group;
    targets: THREE.Object3D[];
    shrineLight?: THREE.PointLight;
  };
}

function buildSiheyuanHall(
  spec: HallSpec,
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const group = new THREE.Group();
  const { width, depth, wallHeight, plinthHeight, bayCount, hasFrontVeranda } = spec;
  const verandaDepth = hasFrontVeranda ? 1.15 : 0;
  const bodyDepth = depth - verandaDepth;
  const bodyCenterZ = -verandaDepth / 2;

  // 1. Stone Plinth (台基) grounded at Y=0
  const plinthW = width + 0.5;
  const plinthD = depth + 0.45;
  const plinthGeo = trackGeo(new THREE.BoxGeometry(plinthW, plinthHeight, plinthD));
  const plinth = new THREE.Mesh(plinthGeo, mats.stonePlinth);
  plinth.position.set(0, plinthHeight / 2, 0);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  // Optional 3-Step Carved Stone Stairs (踏步) on front (+Z)
  if (spec.hasStairs !== false) {
    const stepW = Math.min(3.2, width * 0.34);
    const stepCount = 3;
    for (let s = 0; s < stepCount; s++) {
      const sh = plinthHeight * ((stepCount - s) / stepCount);
      const sd = 0.28;
      const stepGeo = trackGeo(new THREE.BoxGeometry(stepW, sh, sd));
      const stepMesh = new THREE.Mesh(stepGeo, mats.carvedStone);
      stepMesh.position.set(0, sh / 2, plinthD / 2 + sd * 0.5 + s * sd);
      stepMesh.receiveShadow = true;
      group.add(stepMesh);
    }
    // Side step cheek stones (垂帶石)
    const cheekGeo = trackGeo(new THREE.BoxGeometry(0.16, plinthHeight * 0.65, 0.92));
    for (const dir of [-1, 1]) {
      const cheek = new THREE.Mesh(cheekGeo, mats.carvedStone);
      cheek.position.set(dir * (stepW / 2 + 0.08), plinthHeight * 0.32, plinthD / 2 + 0.44);
      cheek.rotation.x = 0.32;
      cheek.receiveShadow = true;
      group.add(cheek);
    }
  }

  // 2. Grey Brick Enclosure Walls (後牆與山牆)
  const sideWallGeo = trackGeo(new THREE.BoxGeometry(0.28, wallHeight, depth));
  for (const dir of [-1, 1]) {
    const sideWall = new THREE.Mesh(sideWallGeo, mats.greyBrick);
    sideWall.position.set(dir * (width / 2 - 0.14), plinthHeight + wallHeight / 2, 0);
    sideWall.castShadow = true;
    sideWall.receiveShadow = true;
    group.add(sideWall);

    // Triangular Gable Wall (山尖牆) up to roof ridge
    const rH = spec.roofHeight ?? 1.95;
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-depth / 2, 0);
    gableShape.lineTo(0, rH * 0.92);
    gableShape.lineTo(depth / 2, 0);
    gableShape.closePath();
    const gableGeo = trackGeo(
      new THREE.ExtrudeGeometry(gableShape, { depth: 0.26, bevelEnabled: false }),
    );
    gableGeo.rotateY(Math.PI / 2);
    const gable = new THREE.Mesh(gableGeo, mats.greyBrick);
    gable.position.set(dir * (width / 2 - 0.13) - 0.13, plinthHeight + wallHeight, 0);
    gable.castShadow = true;
    gable.receiveShadow = true;
    group.add(gable);
  }

  // Back brick wall
  const backWallGeo = trackGeo(new THREE.BoxGeometry(width - 0.2, wallHeight, 0.28));
  const backWall = new THREE.Mesh(backWallGeo, mats.greyBrick);
  backWall.position.set(0, plinthHeight + wallHeight / 2, -depth / 2 + 0.14);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  group.add(backWall);

  // 3. Front Facade: Lattice Geshan Windows/Doors + Lower Brick Sill (檻牆與隔扇窗)
  const frontZ = bodyCenterZ + bodyDepth / 2;
  const bayWidth = (width - 0.56) / bayCount;
  const windowH = wallHeight * 0.72;
  const sillH = wallHeight * 0.22;

  for (let b = 0; b < bayCount; b++) {
    const bx = -((bayCount - 1) / 2) * bayWidth + b * bayWidth;
    const isCenterDoor = b === Math.floor(bayCount / 2);

    if (isCenterDoor) {
      const doorH = wallHeight * 0.9;
      const doorW = bayWidth - 0.22;

      if (spec.hingedCenterDoors) {
        // Articulated Twin Geshan Door Leaves (雙開隔扇門) + Interior Hall Furnishings
        const leafW = doorW * 0.5 - 0.01;
        const leafGeo = trackGeo(new THREE.BoxGeometry(leafW, doorH, 0.08));
        const stileGeo = trackGeo(new THREE.BoxGeometry(0.06, doorH, 0.095));
        const ringGeo = trackGeo(new THREE.TorusGeometry(0.045, 0.01, 6, 10));

        const makeDoorLeaf = (side: -1 | 1): THREE.Group => {
          const pivot = new THREE.Group();
          pivot.position.set(bx + side * (doorW * 0.5), plinthHeight + doorH / 2 + 0.04, frontZ);

          const panel = new THREE.Mesh(leafGeo, mats.latticeWindow);
          panel.position.x = -side * (leafW * 0.5);
          panel.castShadow = true;
          pivot.add(panel);

          const frameEdge = new THREE.Mesh(stileGeo, mats.vermilionWood);
          frameEdge.position.x = -side * (leafW - 0.03);
          pivot.add(frameEdge);

          const ring = new THREE.Mesh(ringGeo, mats.bronzeHardware);
          ring.position.set(-side * (leafW - 0.14), -0.15, 0.055);
          pivot.add(ring);

          group.add(pivot);
          spec.doorPivotsOut?.targets.push(panel);
          return pivot;
        };

        const leftPivot = makeDoorLeaf(-1);
        const rightPivot = makeDoorLeaf(1);
        if (spec.doorPivotsOut) {
          spec.doorPivotsOut.left = leftPivot;
          spec.doorPivotsOut.right = rightPivot;
        }

        // Door frame lintel & jamb posts
        const jambGeo = trackGeo(new THREE.BoxGeometry(0.11, doorH + 0.08, 0.16));
        for (const sx of [-1, 1]) {
          const jamb = new THREE.Mesh(jambGeo, mats.vermilionWood);
          jamb.position.set(bx + sx * (doorW * 0.5 + 0.055), plinthHeight + doorH / 2 + 0.04, frontZ);
          group.add(jamb);
        }
        const lintelGeo = trackGeo(new THREE.BoxGeometry(doorW + 0.22, 0.14, 0.18));
        const doorLintel = new THREE.Mesh(lintelGeo, mats.vermilionWood);
        doorLintel.position.set(bx, plinthHeight + doorH + 0.11, frontZ);
        group.add(doorLintel);

        // Zhengfang Interior Hall (正身神明廳): timber floor, carved shrine, 3 deity statues, altar offerings & lamp
        const intFloorGeo = trackGeo(new THREE.BoxGeometry(width - 0.65, 0.06, bodyDepth - 0.35));
        const intFloor = new THREE.Mesh(intFloorGeo, mats.darkTimber);
        intFloor.position.set(0, plinthHeight + 0.03, bodyCenterZ);
        intFloor.receiveShadow = true;
        group.add(intFloor);

        // Backdrop Wooden Screen & Carved Vermilion Shrine Canopy (朱漆神龕)
        const altarZ = -depth / 2 + 1.02;
        const screenFrameGeo = trackGeo(new THREE.BoxGeometry(3.5, 2.65, 0.08));
        const screenFrame = new THREE.Mesh(screenFrameGeo, mats.darkTimber);
        screenFrame.position.set(0, plinthHeight + 1.35, -depth / 2 + 0.48);
        group.add(screenFrame);

        const screenArtGeo = trackGeo(new THREE.BoxGeometry(3.05, 2.15, 0.095));
        const screenArt = new THREE.Mesh(screenArtGeo, mats.vermilionWood);
        screenArt.position.set(0, plinthHeight + 1.4, -depth / 2 + 0.49);
        group.add(screenArt);

        // Shrine canopy pillars & overhanging gilt lintel
        const shrinePostGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.065, 2.35, 8));
        for (const sx of [-1.42, 1.42]) {
          const sp = new THREE.Mesh(shrinePostGeo, mats.vermilionWood);
          sp.position.set(sx, plinthHeight + 1.24, altarZ + 0.25);
          group.add(sp);
        }
        const shrineTopGeo = trackGeo(new THREE.BoxGeometry(3.15, 0.16, 0.78));
        const shrineTop = new THREE.Mesh(shrineTopGeo, mats.deityGold);
        shrineTop.position.set(0, plinthHeight + 2.48, altarZ - 0.02);
        group.add(shrineTop);

        // Long Altar Table (條案供桌) + Embroidered Crimson Cloth Apron (桌圍)
        const altarTopGeo = trackGeo(new THREE.BoxGeometry(2.75, 0.09, 0.78));
        const altarTop = new THREE.Mesh(altarTopGeo, mats.darkTimber);
        altarTop.position.set(0, plinthHeight + 1.02, altarZ);
        group.add(altarTop);

        const altarLegGeo = trackGeo(new THREE.BoxGeometry(0.09, 0.98, 0.09));
        for (const lx of [-1.22, 1.22]) {
          for (const lz of [-0.28, 0.28]) {
            const al = new THREE.Mesh(altarLegGeo, mats.darkTimber);
            al.position.set(lx, plinthHeight + 0.51, altarZ + lz);
            group.add(al);
          }
        }

        const drapeGeo = trackGeo(new THREE.BoxGeometry(1.75, 0.58, 0.04));
        const drape = new THREE.Mesh(drapeGeo, mats.lanternSilk);
        drape.position.set(0, plinthHeight + 0.7, altarZ + 0.37);
        group.add(drape);

        const drapeTrimGeo = trackGeo(new THREE.BoxGeometry(1.79, 0.06, 0.048));
        const drapeTrim = new THREE.Mesh(drapeTrimGeo, mats.deityGold);
        drapeTrim.position.set(0, plinthHeight + 0.42, altarZ + 0.37);
        group.add(drapeTrim);

        // Helper to assemble a composite 3D Chinese Deity Statue (金身神明像)
        const buildDeityStatue = (
          robeMat: THREE.Material,
          scale: number,
          hasCrown: boolean,
          emblemType: 'ruyi' | 'ingot' | 'peach',
        ): THREE.Group => {
          const deity = new THREE.Group();

          // Tiered Gilt Lotus Pedestal (蓮花須彌座)
          const base1Geo = trackGeo(new THREE.BoxGeometry(0.42, 0.1, 0.36));
          const base1 = new THREE.Mesh(base1Geo, mats.deityGold);
          base1.position.y = 0.05;
          deity.add(base1);

          const base2Geo = trackGeo(new THREE.CylinderGeometry(0.16, 0.19, 0.09, 10));
          const base2 = new THREE.Mesh(base2Geo, mats.vermilionWood);
          base2.position.y = 0.145;
          deity.add(base2);

          // Seated Robe Skirt & Torso (寬袍大袖金身)
          const skirtGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.22, 0.32, 10));
          const skirt = new THREE.Mesh(skirtGeo, robeMat);
          skirt.position.y = 0.35;
          deity.add(skirt);

          const chestGeo = trackGeo(new THREE.CylinderGeometry(0.13, 0.16, 0.28, 10));
          const chest = new THREE.Mesh(chestGeo, robeMat);
          chest.position.y = 0.62;
          deity.add(chest);

          // Gilt chest collar / sash
          const sashGeo = trackGeo(new THREE.TorusGeometry(0.135, 0.022, 6, 12));
          const sash = new THREE.Mesh(sashGeo, mats.deityGold);
          sash.position.set(0, 0.72, 0.01);
          sash.rotation.x = Math.PI * 0.46;
          deity.add(sash);

          // Wide Sleeves & Folded Hands
          const sleeveGeo = trackGeo(new THREE.CapsuleGeometry(0.055, 0.16, 4, 8));
          for (const side of [-1, 1]) {
            const sleeve = new THREE.Mesh(sleeveGeo, robeMat);
            sleeve.position.set(side * 0.14, 0.56, 0.07);
            sleeve.rotation.z = side * 0.35;
            sleeve.rotation.x = -0.55;
            deity.add(sleeve);
          }

          // Held Sacred Emblem (如意 / 元寶 / 壽桃)
          if (emblemType === 'ruyi') {
            const ruyiGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.03, 0.04));
            const ruyi = new THREE.Mesh(ruyiGeo, mats.deityGold);
            ruyi.position.set(0, 0.53, 0.15);
            ruyi.rotation.z = 0.25;
            deity.add(ruyi);
          } else if (emblemType === 'ingot') {
            const ingotGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.06, 0.08));
            const ingot = new THREE.Mesh(ingotGeo, mats.deityGold);
            ingot.position.set(0, 0.53, 0.15);
            deity.add(ingot);
          } else {
            const peachGeo = trackGeo(new THREE.SphereGeometry(0.055, 8, 8));
            const peach = new THREE.Mesh(peachGeo, mats.koiOrange);
            peach.position.set(0, 0.54, 0.15);
            deity.add(peach);
          }

          // Head & Dignified Facial Features
          const headGeo = trackGeo(new THREE.SphereGeometry(0.095, 10, 10));
          const head = new THREE.Mesh(headGeo, mats.deityGold);
          head.position.y = 0.85;
          deity.add(head);

          // Beard (長鬚)
          const beardGeo = trackGeo(new THREE.ConeGeometry(0.042, 0.13, 6));
          beardGeo.rotateX(Math.PI);
          const beard = new THREE.Mesh(beardGeo, mats.darkTimber);
          beard.position.set(0, 0.74, 0.08);
          deity.add(beard);

          // Crown or Official Hat (通天冠 / 官帽)
          if (hasCrown) {
            const crownGeo = trackGeo(new THREE.CylinderGeometry(0.075, 0.09, 0.11, 8));
            const crown = new THREE.Mesh(crownGeo, mats.deityGold);
            crown.position.y = 0.96;
            deity.add(crown);
            const boardGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.025, 0.14));
            const board = new THREE.Mesh(boardGeo, mats.deityGold);
            board.position.y = 1.02;
            deity.add(board);
          } else {
            const capGeo = trackGeo(new THREE.CylinderGeometry(0.07, 0.085, 0.09, 8));
            const cap = new THREE.Mesh(capGeo, mats.darkTimber);
            cap.position.y = 0.95;
            deity.add(cap);
            const finGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.025, 0.04));
            const fin = new THREE.Mesh(finGeo, mats.deityGold);
            fin.position.y = 0.94;
            deity.add(fin);
          }

          // Radiant Golden Backlight Halo (背光佛光圓輪)
          const haloGeo = trackGeo(new THREE.TorusGeometry(0.26, 0.022, 6, 20));
          const halo = new THREE.Mesh(haloGeo, mats.deityGold);
          halo.position.set(0, 0.82, -0.1);
          deity.add(halo);

          const haloDiscGeo = trackGeo(new THREE.CircleGeometry(0.24, 16));
          const haloDisc = new THREE.Mesh(haloDiscGeo, mats.siteLanternGlow);
          haloDisc.position.set(0, 0.82, -0.11);
          deity.add(haloDisc);

          deity.scale.setScalar(scale);
          return deity;
        };

        // Three Deities Seated Prominently on the Altar (中尊主神 + 左右福壽神明)
        const centerDeity = buildDeityStatue(mats.deityGold, 1.12, true, 'ruyi');
        centerDeity.position.set(0, plinthHeight + 1.065, altarZ - 0.1);
        group.add(centerDeity);

        const leftDeity = buildDeityStatue(mats.clothIndigo, 0.94, false, 'ingot');
        leftDeity.position.set(-0.68, plinthHeight + 1.065, altarZ - 0.08);
        group.add(leftDeity);

        const rightDeity = buildDeityStatue(mats.clothOchre, 0.94, false, 'peach');
        rightDeity.position.set(0.68, plinthHeight + 1.065, altarZ - 0.08);
        group.add(rightDeity);

        // Bronze Three-Legged Incense Burner (三足銅香爐) + 3 Glowing Incense Sticks
        const censerX = 0;
        const censerY = plinthHeight + 1.065;
        const censerZ = altarZ + 0.2;
        const censerBowlGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.085, 0.12, 12));
        const censerBowl = new THREE.Mesh(censerBowlGeo, mats.bronzeHardware);
        censerBowl.position.set(censerX, censerY + 0.09, censerZ);
        group.add(censerBowl);

        const censerAshGeo = trackGeo(new THREE.CylinderGeometry(0.095, 0.095, 0.02, 12));
        const censerAsh = new THREE.Mesh(censerAshGeo, mats.incenseAsh);
        censerAsh.position.set(censerX, censerY + 0.15, censerZ);
        group.add(censerAsh);

        const stickGeo = trackGeo(new THREE.CylinderGeometry(0.005, 0.005, 0.18, 5));
        const tipGeo = trackGeo(new THREE.SphereGeometry(0.011, 6, 6));
        for (const ix of [-0.03, 0, 0.03]) {
          const stick = new THREE.Mesh(stickGeo, mats.bambooPole);
          stick.position.set(censerX + ix, censerY + 0.24, censerZ);
          stick.rotation.z = -ix * 1.4;
          group.add(stick);

          const tip = new THREE.Mesh(tipGeo, mats.siteLanternGlow);
          tip.position.set(censerX + ix * 1.12, censerY + 0.33, censerZ);
          group.add(tip);
        }

        // Pair of Altar Candlesticks (紅燭台) + Offering Fruit Plates (三果供盤)
        const candleBaseGeo = trackGeo(new THREE.CylinderGeometry(0.035, 0.06, 0.14, 8));
        const candleWaxGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.024, 0.16, 8));
        const flameTipGeo = trackGeo(new THREE.SphereGeometry(0.024, 8, 8));
        for (const cx of [-0.36, 0.36]) {
          const cb = new THREE.Mesh(candleBaseGeo, mats.bronzeHardware);
          cb.position.set(cx, censerY + 0.07, censerZ);
          group.add(cb);

          const wax = new THREE.Mesh(candleWaxGeo, mats.lanternSilk);
          wax.position.set(cx, censerY + 0.21, censerZ);
          group.add(wax);

          const fl = new THREE.Mesh(flameTipGeo, mats.siteLanternGlow);
          fl.position.set(cx, censerY + 0.31, censerZ);
          group.add(fl);
        }

        const plateGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.07, 0.04, 10));
        const fruitGeo = trackGeo(new THREE.SphereGeometry(0.036, 8, 8));
        for (const px of [-0.95, 0.95]) {
          const plate = new THREE.Mesh(plateGeo, mats.vermilionWood);
          plate.position.set(px, censerY + 0.02, censerZ + 0.04);
          group.add(plate);
          for (let f = 0; f < 3; f++) {
            const ang = (f / 3) * Math.PI * 2;
            const fruit = new THREE.Mesh(fruitGeo, mats.koiGold);
            fruit.position.set(
              px + Math.cos(ang) * 0.042,
              censerY + 0.06,
              censerZ + 0.04 + Math.sin(ang) * 0.042,
            );
            group.add(fruit);
          }
        }

        // Low Crimson Kneeling Hassock (拜墊) on center axis + Flanking Taishi Chairs (clear sightline!)
        const hassockGeo = trackGeo(new THREE.BoxGeometry(0.74, 0.11, 0.52));
        const hassock = new THREE.Mesh(hassockGeo, mats.lanternSilk);
        hassock.position.set(0, plinthHeight + 0.085, bodyCenterZ + 0.38);
        group.add(hassock);

        const chairSeatGeo = trackGeo(new THREE.BoxGeometry(0.54, 0.46, 0.52));
        const chairBackGeo = trackGeo(new THREE.BoxGeometry(0.54, 0.62, 0.07));
        for (const cx of [-1.72, 1.72]) {
          const seat = new THREE.Mesh(chairSeatGeo, mats.darkTimber);
          seat.position.set(cx, plinthHeight + 0.25, bodyCenterZ - 0.15);
          group.add(seat);
          const back = new THREE.Mesh(chairBackGeo, mats.darkTimber);
          back.position.set(cx, plinthHeight + 0.75, bodyCenterZ - 0.38);
          group.add(back);
        }

        // Interior Ceiling Lantern & Warm Sanctuary PointLight illuminating the Deities
        const intLampGeo = trackGeo(new THREE.SphereGeometry(0.2, 10, 8));
        const intLamp = new THREE.Mesh(intLampGeo, mats.siteLanternGlow);
        intLamp.position.set(0, plinthHeight + wallHeight - 0.58, bodyCenterZ + 0.15);
        group.add(intLamp);
      } else {
        // Full-height carved Geshan double doors (隔扇門)
        const doorGeo = trackGeo(new THREE.BoxGeometry(doorW, doorH, 0.08));
        const door = new THREE.Mesh(doorGeo, mats.latticeWindow);
        door.position.set(bx, plinthHeight + doorH / 2 + 0.04, frontZ);
        door.castShadow = true;
        group.add(door);
      }

      // Door threshold (門檻)
      const threshGeo = trackGeo(new THREE.BoxGeometry(bayWidth, 0.12, 0.14));
      const thresh = new THREE.Mesh(threshGeo, mats.darkTimber);
      thresh.position.set(bx, plinthHeight + 0.06, frontZ);
      group.add(thresh);
    } else {
      // Brick sill wall (檻牆) + Lattice Window above
      const sillGeo = trackGeo(new THREE.BoxGeometry(bayWidth - 0.14, sillH, 0.22));
      const sill = new THREE.Mesh(sillGeo, mats.greyBrick);
      sill.position.set(bx, plinthHeight + sillH / 2, frontZ);
      sill.castShadow = true;
      sill.receiveShadow = true;
      group.add(sill);

      const winGeo = trackGeo(new THREE.BoxGeometry(bayWidth - 0.22, windowH - 0.1, 0.08));
      const winMesh = new THREE.Mesh(winGeo, mats.latticeWindow);
      winMesh.position.set(bx, plinthHeight + sillH + (windowH - 0.1) / 2, frontZ);
      winMesh.castShadow = true;
      group.add(winMesh);
    }
  }

  // 4. Vermilion Lacquered Columns (朱漆圓柱) & Carved Stone Column Bases (柱礎)
  const colZ = hasFrontVeranda ? depth / 2 - 0.24 : frontZ + 0.05;
  const colRadius = 0.12;
  const colGeo = trackGeo(new THREE.CylinderGeometry(colRadius * 0.92, colRadius, wallHeight, 12));
  const baseGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.19, 0.14, 12));

  for (let i = 0; i <= bayCount; i++) {
    const cx = -(width - 0.56) / 2 + i * bayWidth;
    const base = new THREE.Mesh(baseGeo, mats.carvedStone);
    base.position.set(cx, plinthHeight + 0.07, colZ);
    base.receiveShadow = true;
    group.add(base);

    const col = new THREE.Mesh(colGeo, mats.vermilionWood);
    col.position.set(cx, plinthHeight + wallHeight / 2, colZ);
    col.castShadow = true;
    group.add(col);
  }

  // 5. Painted Efang Frieze Beam (彩畫額枋) & Veranda Ceiling
  const beamGeo = trackGeo(new THREE.BoxGeometry(width - 0.3, 0.34, 0.22));
  const beam = new THREE.Mesh(beamGeo, mats.paintedBeam);
  beam.position.set(0, plinthHeight + wallHeight - 0.17, colZ);
  group.add(beam);

  // Decorative wooden QueTi (雀替) brackets at column joints
  const quetiGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.16, 0.12));
  for (let i = 0; i <= bayCount; i++) {
    const cx = -(width - 0.56) / 2 + i * bayWidth;
    if (i < bayCount) {
      const qL = new THREE.Mesh(quetiGeo, mats.paintedBeam);
      qL.position.set(cx + 0.22, plinthHeight + wallHeight - 0.38, colZ);
      group.add(qL);
    }
    if (i > 0) {
      const qR = new THREE.Mesh(quetiGeo, mats.paintedBeam);
      qR.position.set(cx - 0.22, plinthHeight + wallHeight - 0.38, colZ);
      group.add(qR);
    }
  }

  // Optional Plaque (匾額) on Zhengfang
  if (spec.hasPlaque) {
    const plaqueGeo = trackGeo(new THREE.BoxGeometry(1.85, 0.68, 0.09));
    const plaqueMesh = new THREE.Mesh(plaqueGeo, mats.plaque);
    plaqueMesh.position.set(0, plinthHeight + wallHeight - 0.36, colZ + 0.14);
    plaqueMesh.rotation.x = 0.14;
    plaqueMesh.castShadow = true;
    group.add(plaqueMesh);
  }

  // 6. Curved Yingshan Roof (硬山屋頂) or Partial Exposed-Rafter Roof Under Construction
  const rHeight = spec.roofHeight ?? 1.95;
  const fullRoofW = width + 1.05;
  const fullRoofD = depth + 1.3;
  const eaveY = plinthHeight + wallHeight;

  if (spec.partialRoofHalf) {
    // Cover 62% of the span with finished curved roof tiles; expose authentic timber trusses on the remaining 38%
    const tiledW = fullRoofW * 0.62;
    const roof = buildCurvedRoof(
      {
        width: tiledW,
        depth: fullRoofD,
        eaveY,
        ridgeHeight: rHeight,
        curveSag: 0.26,
        tileRibStep: 0.34,
      },
      mats,
      trackGeo,
    );
    roof.position.x = (fullRoofW - tiledW) * 0.5;
    group.add(roof);

    // Exposed Tailiang Timber Roof Trusses (抬梁式木屋架：樑、瓜柱、檁條、椽子) on the -X side
    const startX = -fullRoofW / 2 + 0.1;
    const endX = fullRoofW / 2 - tiledW + 0.2;
    const openSpan = endX - startX;

    // Purlins (檁條) running along X
    const purlinGeo = trackGeo(new THREE.CylinderGeometry(0.075, 0.075, openSpan + 0.3, 8));
    purlinGeo.rotateZ(Math.PI / 2);
    const purlinCount = 5;
    for (let p = 0; p < purlinCount; p++) {
      const t = -1 + (p / (purlinCount - 1)) * 2;
      const absT = Math.abs(t);
      const py = eaveY + rHeight * Math.pow(1 - absT, 1.55) - 0.12;
      const pz = t * (fullRoofD / 2 - 0.35);
      const purlin = new THREE.Mesh(purlinGeo, mats.rawPineTimber);
      purlin.position.set(startX + openSpan / 2, py, pz);
      purlin.castShadow = true;
      group.add(purlin);
    }

    // Main horizontal Tie Beam (大樑) + King Post (瓜柱) at open truss bay
    const trussX = startX + openSpan * 0.55;
    const tieBeamGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.22, depth - 0.3));
    const tieBeam = new THREE.Mesh(tieBeamGeo, mats.rawPineTimber);
    tieBeam.position.set(trussX, eaveY + 0.12, 0);
    tieBeam.castShadow = true;
    group.add(tieBeam);

    const kingPostGeo = trackGeo(new THREE.BoxGeometry(0.14, rHeight * 0.85, 0.14));
    const kingPost = new THREE.Mesh(kingPostGeo, mats.rawPineTimber);
    kingPost.position.set(trussX, eaveY + rHeight * 0.45, 0);
    kingPost.castShadow = true;
    group.add(kingPost);

    // Exposed Rafters (椽子) fanning down both slopes
    const rafterLen = fullRoofD * 0.54;
    const rafterGeo = trackGeo(new THREE.CylinderGeometry(0.038, 0.042, rafterLen, 6));
    rafterGeo.rotateX(Math.PI / 2);
    const rafterRows = Math.max(4, Math.floor(openSpan / 0.42));
    const slopeAngle = Math.atan2(rHeight, fullRoofD / 2);
    for (let r = 0; r <= rafterRows; r++) {
      const rx = startX + 0.15 + (r / rafterRows) * (openSpan - 0.3);
      for (const side of [-1, 1]) {
        const rafter = new THREE.Mesh(rafterGeo, mats.rawPineTimber);
        rafter.position.set(rx, eaveY + rHeight * 0.48, side * (fullRoofD * 0.25));
        rafter.rotation.x = side * slopeAngle;
        rafter.castShadow = true;
        group.add(rafter);
      }
    }
  } else {
    const roof = buildCurvedRoof(
      {
        width: fullRoofW,
        depth: fullRoofD,
        eaveY,
        ridgeHeight: rHeight,
        curveSag: 0.26,
        tileRibStep: 0.34,
      },
      mats,
      trackGeo,
    );
    group.add(roof);
  }

  return group;
}

/**
 * Builds the iconic Chuihua Gate (垂花門) separating Outer & Inner Courtyards.
 */
function buildChuihuaGate(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const group = new THREE.Group();
  const w = 3.8;
  const d = 3.2;
  const plinthH = 0.42;
  const wallH = 2.95;

  // Plinth & front/back steps
  const plinthGeo = trackGeo(new THREE.BoxGeometry(w + 0.5, plinthH, d + 0.5));
  const plinth = new THREE.Mesh(plinthGeo, mats.stonePlinth);
  plinth.position.y = plinthH / 2;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  for (const dir of [-1, 1]) {
    for (let s = 0; s < 2; s++) {
      const sh = plinthH * ((2 - s) / 2);
      const stepGeo = trackGeo(new THREE.BoxGeometry(2.3, sh, 0.28));
      const step = new THREE.Mesh(stepGeo, mats.carvedStone);
      step.position.set(0, sh / 2, dir * (d / 2 + 0.38 + s * 0.28));
      step.castShadow = true;
      step.receiveShadow = true;
      group.add(step);
    }
  }

  // Four main corner columns
  const colGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.12, wallH, 10));
  const baseGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.18, 0.14, 10));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const bx = sx * (w / 2 - 0.3);
      const bz = sz * (d / 2 - 0.35);
      const base = new THREE.Mesh(baseGeo, mats.carvedStone);
      base.position.set(bx, plinthH + 0.07, bz);
      group.add(base);
      const col = new THREE.Mesh(colGeo, mats.vermilionWood);
      col.position.set(bx, plinthH + wallH / 2, bz);
      col.castShadow = true;
      group.add(col);
    }
  }

  // Signature Hanging Lotus-Bud Pillars (垂蓮柱) via LatheGeometry!
  const lotusPts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -0.82),
    new THREE.Vector2(0.06, -0.74),
    new THREE.Vector2(0.14, -0.62),
    new THREE.Vector2(0.11, -0.48),
    new THREE.Vector2(0.09, 0.0),
  ];
  const lotusGeo = trackGeo(new THREE.LatheGeometry(lotusPts, 12));
  for (const sx of [-1, 1]) {
    const lotus = new THREE.Mesh(lotusGeo, mats.vermilionWood);
    lotus.position.set(sx * 1.15, plinthH + wallH - 0.22, d / 2 - 0.08);
    lotus.castShadow = true;
    group.add(lotus);

    // Gold lotus tip accent
    const tipGeo = trackGeo(new THREE.SphereGeometry(0.07, 10, 8));
    const tip = new THREE.Mesh(tipGeo, mats.bronzeHardware);
    tip.position.set(sx * 1.15, plinthH + wallH - 1.0, d / 2 - 0.08);
    group.add(tip);
  }

  // Painted Architraves (花罩額枋)
  const archGeo = trackGeo(new THREE.BoxGeometry(w - 0.4, 0.36, 0.2));
  for (const sz of [-1, 1]) {
    const arch = new THREE.Mesh(archGeo, mats.paintedBeam);
    arch.position.set(0, plinthH + wallH - 0.22, sz * (d / 2 - 0.25));
    group.add(arch);
  }

  // Side walls & Crimson Double Gate Doors (open inward slightly for welcoming depth)
  const sideGeo = trackGeo(new THREE.BoxGeometry(0.24, wallH, d - 0.4));
  for (const sx of [-1, 1]) {
    const sw = new THREE.Mesh(sideGeo, mats.greyBrick);
    sw.position.set(sx * (w / 2 - 0.12), plinthH + wallH / 2, 0);
    sw.castShadow = true;
    group.add(sw);
  }

  const doorLeafGeo = trackGeo(new THREE.BoxGeometry(1.02, wallH - 0.35, 0.08));
  const knockerGeo = trackGeo(new THREE.TorusGeometry(0.075, 0.016, 8, 16));
  for (const sx of [-1, 1]) {
    const leafPivot = new THREE.Group();
    leafPivot.position.set(sx * 1.04, plinthH + (wallH - 0.35) / 2, 0);
    leafPivot.rotation.y = sx * -0.58; // Welcoming half-open inner doors!

    const leaf = new THREE.Mesh(doorLeafGeo, mats.vermilionWood);
    leaf.position.x = -sx * 0.51;
    leaf.castShadow = true;
    leafPivot.add(leaf);

    const knocker = new THREE.Mesh(knockerGeo, mats.bronzeHardware);
    knocker.position.set(-sx * 0.8, 0.1, 0.06);
    leafPivot.add(knocker);

    group.add(leafPivot);
  }

  // Double-tiered ornate roof (捲棚/硬山重簷感)
  const roof = buildCurvedRoof(
    {
      width: w + 1.1,
      depth: d + 1.2,
      eaveY: plinthH + wallH,
      ridgeHeight: 1.65,
      curveSag: 0.24,
      tileRibStep: 0.3,
    },
    mats,
    trackGeo,
  );
  group.add(roof);

  return group;
}

/**
 * Builds Guangliang Damen (廣亮大門) — the grand Southeast compound entrance.
 */
function buildGuangliangGate(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const group = new THREE.Group();
  const w = 4.2;
  const d = 3.8;
  const plinthH = 0.48;
  const wallH = 3.25;

  // Stone base & steps
  const plinthGeo = trackGeo(new THREE.BoxGeometry(w + 0.4, plinthH, d + 0.4));
  const plinth = new THREE.Mesh(plinthGeo, mats.stonePlinth);
  plinth.position.y = plinthH / 2;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  for (let s = 0; s < 3; s++) {
    const sh = plinthH * ((3 - s) / 3);
    const stepGeo = trackGeo(new THREE.BoxGeometry(2.6, sh, 0.28));
    const step = new THREE.Mesh(stepGeo, mats.carvedStone);
    step.position.set(0, sh / 2, d / 2 + 0.35 + s * 0.28);
    step.castShadow = true;
    step.receiveShadow = true;
    group.add(step);
  }

  // Flanking Brick Walls
  const sideGeo = trackGeo(new THREE.BoxGeometry(0.75, wallH, d));
  for (const sx of [-1, 1]) {
    const side = new THREE.Mesh(sideGeo, mats.greyBrick);
    side.position.set(sx * (w / 2 - 0.375), plinthH + wallH / 2, 0);
    side.castShadow = true;
    side.receiveShadow = true;
    group.add(side);
  }

  // Open Crimson Double Doors (pivoted inward so farmer & ox walk smoothly through the gateway)
  const doorLeafGeo = trackGeo(new THREE.BoxGeometry(1.22, wallH - 0.35, 0.11));
  const studGeo = trackGeo(new THREE.SphereGeometry(0.032, 6, 5));
  const knockerGeo = trackGeo(new THREE.TorusGeometry(0.09, 0.018, 6, 12));
  for (const sx of [-1, 1]) {
    const leafPivot = new THREE.Group();
    leafPivot.position.set(sx * 1.24, plinthH + (wallH - 0.35) / 2, -0.25);
    leafPivot.rotation.y = sx * 1.28; // Swung wide inward into the porch!

    const leaf = new THREE.Mesh(doorLeafGeo, mats.vermilionWood);
    leaf.position.x = -sx * 0.61;
    leaf.castShadow = true;
    leafPivot.add(leaf);

    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 3; c++) {
        const stud = new THREE.Mesh(studGeo, mats.bronzeHardware);
        stud.position.set(-sx * (0.3 + c * 0.28), 0.35 + r * 0.3, 0.07);
        leafPivot.add(stud);
      }
    }
    const knocker = new THREE.Mesh(knockerGeo, mats.bronzeHardware);
    knocker.position.set(-sx * 0.9, -0.15, 0.08);
    leafPivot.add(knocker);

    group.add(leafPivot);
  }

  // Pair of Carved Stone Drum Piers (抱鼓石) flanking the porch!
  const drumGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.2, 16));
  drumGeo.rotateZ(Math.PI / 2);
  const drumBaseGeo = trackGeo(new THREE.BoxGeometry(0.26, 0.34, 0.62));
  for (const sx of [-1, 1]) {
    const db = new THREE.Mesh(drumBaseGeo, mats.carvedStone);
    db.position.set(sx * 1.15, plinthH + 0.17, d / 2 - 0.35);
    db.castShadow = true;
    group.add(db);

    const drum = new THREE.Mesh(drumGeo, mats.carvedStone);
    drum.position.set(sx * 1.15, plinthH + 0.56, d / 2 - 0.35);
    drum.castShadow = true;
    group.add(drum);
  }

  // Painted lintel beam + 4 Gate Pillars
  const colGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.12, wallH, 10));
  for (const sx of [-1, 1]) {
    const col = new THREE.Mesh(colGeo, mats.vermilionWood);
    col.position.set(sx * 1.25, plinthH + wallH / 2, d / 2 - 0.28);
    col.castShadow = true;
    group.add(col);
  }

  const lintelGeo = trackGeo(new THREE.BoxGeometry(w - 0.6, 0.38, 0.24));
  const lintel = new THREE.Mesh(lintelGeo, mats.paintedBeam);
  lintel.position.set(0, plinthH + wallH - 0.2, d / 2 - 0.28);
  group.add(lintel);

  // Red Hammer & Sickle Gate Emblem Medallion mounted cleanly above gate lintel
  const gateEmblem = buildRedHammerSickleEmblem(mats, trackGeo, 0.78);
  gateEmblem.position.set(0, plinthH + wallH - 0.12, d / 2 - 0.11);
  group.add(gateEmblem);

  // Flanking Revolutionary Crimson Red Banners outside Guangliang Gate steps
  const bannerPoleGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.038, 3.3, 8));
  const bannerClothGeo = trackGeo(new THREE.PlaneGeometry(0.95, 1.55));
  for (const sx of [-1, 1]) {
    const pole = new THREE.Mesh(bannerPoleGeo, mats.vermilionWood);
    pole.position.set(sx * 1.72, 1.65, d / 2 + 0.55);
    pole.castShadow = true;
    group.add(pole);

    const starTip = buildRedStar3D(mats, trackGeo, 0.15);
    starTip.position.set(sx * 1.72, 3.42, d / 2 + 0.55);
    group.add(starTip);

    const cloth = new THREE.Mesh(bannerClothGeo, mats.communistFlag);
    cloth.position.set(sx * 1.72, 2.38, d / 2 + 0.58);
    cloth.rotation.y = sx * -0.18;
    group.add(cloth);
  }

  const roof = buildCurvedRoof(
    {
      width: w + 1.0,
      depth: d + 1.2,
      eaveY: plinthH + wallH,
      ridgeHeight: 1.75,
      curveSag: 0.22,
      tileRibStep: 0.32,
    },
    mats,
    trackGeo,
  );
  group.add(roof);

  return group;
}

function buildRedStar3D(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  radius = 0.2,
): THREE.Mesh {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const ang = Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? radius : radius * 0.42;
    const x = Math.cos(ang) * r;
    const y = Math.sin(ang) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = trackGeo(
    new THREE.ExtrudeGeometry(shape, { depth: radius * 0.28, bevelEnabled: false }),
  );
  geo.center();
  return new THREE.Mesh(geo, mats.communistRed);
}

/**
 * Builds a prominent Circular Communist Crest with UV-aligned Red Hammer & Sickle graphic,
 * crimson & gold bezel ring, and 3D Red Star finial, facing +Z.
 */
function buildRedHammerSickleEmblem(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T,
  ) => T,
  diameter = 1.6,
): THREE.Group {
  const emblem = new THREE.Group();
  const r = diameter * 0.5;

  // Crimson beveled stone/wood backing disc
  const backGeo = trackGeo(new THREE.CylinderGeometry(r * 1.04, r * 1.06, 0.08, 32));
  backGeo.rotateX(Math.PI / 2);
  const back = new THREE.Mesh(backGeo, mats.communistRed);
  emblem.add(back);

  // UV-upright front medallion face displaying crisp Red Hammer & Sickle + Wheat Wreath + Star
  const faceGeo = trackGeo(new THREE.CircleGeometry(r, 32));
  const face = new THREE.Mesh(faceGeo, mats.hammerSicklePlaque);
  face.position.z = 0.044;
  emblem.add(face);

  // Outer crimson & gold rim rings
  const rimGeo = trackGeo(new THREE.TorusGeometry(r * 1.0, diameter * 0.032, 8, 32));
  const rim = new THREE.Mesh(rimGeo, mats.deityGold);
  rim.position.z = 0.046;
  emblem.add(rim);

  // Top 3D Crimson Five-Pointed Star finial
  const crownStar = buildRedStar3D(mats, trackGeo, diameter * 0.13);
  crownStar.position.set(0, r * 1.13, 0.03);
  emblem.add(crownStar);

  return emblem;
}

/**
 * Builds a traditional Courtyard Tree (Pomegranate / Crabapple / Scholar Tree)
 * with gnarled TubeGeometry trunk & branches + layered foliage InstancedMesh + brick tree well.
 */
function buildCourtyardTree(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  seed: number,
  hasBlossoms: boolean,
  scale = 1,
): THREE.Group {
  const group = new THREE.Group();

  // Brick tree well (樹池) grounded at Y=0
  const wellGeo = trackGeo(new THREE.CylinderGeometry(0.95, 1.0, 0.24, 8));
  const well = new THREE.Mesh(wellGeo, mats.greyBrick);
  well.position.y = 0.12;
  well.castShadow = true;
  well.receiveShadow = true;
  group.add(well);

  const soilGeo = trackGeo(new THREE.CylinderGeometry(0.78, 0.78, 0.25, 8));
  const soil = new THREE.Mesh(soilGeo, mats.treeBark);
  soil.position.y = 0.13;
  group.add(soil);

  // Gnarled main trunk (TubeGeometry)
  const trunkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.15, 0),
    new THREE.Vector3(0.08, 1.1, 0.05),
    new THREE.Vector3(-0.06, 2.2, -0.04),
    new THREE.Vector3(0.12, 3.0, 0.08),
  ]);
  const trunkGeo = trackGeo(new THREE.TubeGeometry(trunkCurve, 10, 0.2, 7, false));
  const trunk = new THREE.Mesh(trunkGeo, mats.treeBark);
  trunk.castShadow = true;
  group.add(trunk);

  // 4 Primary Branches
  const branchTips: THREE.Vector3[] = [
    new THREE.Vector3(-1.35, 3.85, 0.75),
    new THREE.Vector3(1.4, 3.7, 0.6),
    new THREE.Vector3(-0.9, 4.15, -1.1),
    new THREE.Vector3(1.05, 4.0, -0.95),
  ];

  branchTips.forEach((tip, i) => {
    const startY = 1.9 + (i % 2) * 0.45;
    const bCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, startY, 0),
      new THREE.Vector3(tip.x * 0.55, (startY + tip.y) * 0.52, tip.z * 0.55),
      tip,
    ]);
    const bGeo = trackGeo(new THREE.TubeGeometry(bCurve, 8, 0.09, 6, false));
    const bMesh = new THREE.Mesh(bGeo, mats.treeBark);
    bMesh.castShadow = true;
    group.add(bMesh);
  });

  // Layered Foliage Clusters via InstancedMesh with subtle per-instance scale & tint variation
  const leafCount = 34;
  const leafGeo = trackGeo(new THREE.IcosahedronGeometry(0.62, 1));
  const leafInst = new THREE.InstancedMesh(leafGeo, mats.foliageGreen, leafCount);
  leafInst.castShadow = true;
  leafInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let s = seed;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };

  for (let i = 0; i < leafCount; i++) {
    const anchor = branchTips[i % branchTips.length];
    const rx = (rand() - 0.5) * 1.45;
    const ry = (rand() - 0.35) * 1.15;
    const rz = (rand() - 0.5) * 1.45;
    dummy.position.set(anchor.x + rx, anchor.y + ry, anchor.z + rz);
    dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, 0);
    const sc = 0.85 + rand() * 0.3; // ±15% scale variation
    dummy.scale.set(sc * 1.15, sc * 0.82, sc * 1.1);
    dummy.updateMatrix();
    leafInst.setMatrixAt(i, dummy.matrix);

    // Rich botanical olive-jade hue variation
    color.setHSL(0.28 + (rand() - 0.5) * 0.05, 0.42 + rand() * 0.14, 0.24 + rand() * 0.12);
    leafInst.setColorAt(i, color);
  }
  leafInst.instanceMatrix.needsUpdate = true;
  if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;
  leafInst.computeBoundingSphere();
  group.add(leafInst);

  // Subtle Blossom / Pomegranate accents if enabled
  if (hasBlossoms) {
    const bCount = 22;
    const blGeo = trackGeo(new THREE.IcosahedronGeometry(0.14, 0));
    const blInst = new THREE.InstancedMesh(blGeo, mats.foliageBlossom, bCount);
    for (let i = 0; i < bCount; i++) {
      const anchor = branchTips[i % branchTips.length];
      dummy.position.set(
        anchor.x + (rand() - 0.5) * 1.65,
        anchor.y + (rand() - 0.2) * 1.1,
        anchor.z + (rand() - 0.5) * 1.65,
      );
      dummy.scale.setScalar(0.85 + rand() * 0.35);
      dummy.updateMatrix();
      blInst.setMatrixAt(i, dummy.matrix);
    }
    blInst.instanceMatrix.needsUpdate = true;
    blInst.computeBoundingSphere();
    group.add(blInst);
  }

  // Soft radial contact shadow under tree well
  const csGeo = trackGeo(new THREE.PlaneGeometry(3.4, 3.4));
  csGeo.rotateX(-Math.PI / 2);
  const cs = new THREE.Mesh(csGeo, mats.contactShadow);
  cs.position.y = 0.025;
  group.add(cs);

  group.scale.setScalar(scale);
  return group;
}

interface SwimmingFishInstance {
  group: THREE.Group;
  tailPivot: THREE.Group;
  orbitA: number;
  orbitB: number;
  freqA: number;
  freqB: number;
  phase: number;
  baseY: number;
  bobAmp: number;
  tailPhase: number;
  tailSpeed: number;
}

interface WaterRippleInstance {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  baseX: number;
  baseZ: number;
  phase: number;
  speed: number;
}

/**
 * Builds a composite 3D Goldfish / Koi (錦鯉 / 金魚) oriented along +Z.
 */
function buildGoldfish(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  bodyMat: THREE.Material,
  tailMat: THREE.Material,
  scale = 1,
): { group: THREE.Group; tailPivot: THREE.Group } {
  const group = new THREE.Group();

  // Streamlined main torso
  const bodyGeo = trackGeo(new THREE.SphereGeometry(0.034, 12, 10));
  bodyGeo.scale(0.68, 0.78, 1.55);
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.castShadow = false;
  group.add(body);

  // Rounded head & snout (+Z)
  const headGeo = trackGeo(new THREE.SphereGeometry(0.024, 10, 8));
  headGeo.scale(0.78, 0.82, 1.05);
  const head = new THREE.Mesh(headGeo, bodyMat);
  head.position.set(0, 0.002, 0.036);
  group.add(head);

  // Tiny dark eyes
  const eyeGeo = trackGeo(new THREE.SphereGeometry(0.0042, 6, 6));
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeo, mats.clothPants);
    eye.position.set(sx * 0.014, 0.008, 0.044);
    group.add(eye);
  }

  // Dorsal fin along the spine
  const dorsalGeo = trackGeo(new THREE.BoxGeometry(0.004, 0.022, 0.042));
  const dorsal = new THREE.Mesh(dorsalGeo, tailMat);
  dorsal.position.set(0, 0.024, -0.006);
  dorsal.rotation.x = -0.22;
  group.add(dorsal);

  // Paired pectoral fins
  const pecGeo = trackGeo(new THREE.BoxGeometry(0.026, 0.003, 0.018));
  for (const sx of [-1, 1]) {
    const pec = new THREE.Mesh(pecGeo, tailMat);
    pec.position.set(sx * 0.024, -0.006, 0.018);
    pec.rotation.y = sx * -0.45;
    pec.rotation.z = sx * -0.28;
    group.add(pec);
  }

  // Articulated twin-lobe flowing tail fin pivot (-Z)
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0, -0.046);

  const peduncleGeo = trackGeo(new THREE.CylinderGeometry(0.008, 0.014, 0.022, 8));
  peduncleGeo.rotateX(Math.PI / 2);
  const peduncle = new THREE.Mesh(peduncleGeo, bodyMat);
  peduncle.position.set(0, 0, -0.006);
  tailPivot.add(peduncle);

  const lobeGeo = trackGeo(new THREE.ConeGeometry(0.019, 0.05, 4));
  lobeGeo.scale(0.24, 1.0, 0.9);
  lobeGeo.rotateX(-Math.PI / 2);
  for (const sy of [-1, 1]) {
    const lobe = new THREE.Mesh(lobeGeo, tailMat);
    lobe.position.set(0, sy * 0.011, -0.032);
    lobe.rotation.x = sy * 0.28;
    tailPivot.add(lobe);
  }

  group.add(tailPivot);
  group.scale.setScalar(scale);
  return { group, tailPivot };
}

/**
 * Builds a Glazed Ceramic Goldfish / Lotus Vat (荷花大魚缸) via LatheGeometry
 * complete with lily pads, lotus bud, surface ripples, and swimming koi/goldfish.
 */
function buildLotusVat(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  fishList: SwimmingFishInstance[],
  rippleList: WaterRippleInstance[],
  phaseOffset: number,
): THREE.Group {
  const group = new THREE.Group();

  const pedGeo = trackGeo(new THREE.CylinderGeometry(0.48, 0.56, 0.22, 10));
  const ped = new THREE.Mesh(pedGeo, mats.carvedStone);
  ped.position.y = 0.11;
  ped.castShadow = true;
  ped.receiveShadow = true;
  group.add(ped);

  // Ceramic vat profile via LatheGeometry
  const vatPts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.22),
    new THREE.Vector2(0.4, 0.22),
    new THREE.Vector2(0.58, 0.45),
    new THREE.Vector2(0.66, 0.72),
    new THREE.Vector2(0.62, 0.92),
    new THREE.Vector2(0.7, 0.98),
    new THREE.Vector2(0.6, 0.98),
    new THREE.Vector2(0.54, 0.76),
    new THREE.Vector2(0.0, 0.76),
  ];
  const vatGeo = trackGeo(new THREE.LatheGeometry(vatPts, 14));
  const vat = new THREE.Mesh(vatGeo, mats.ceramicVat);
  vat.castShadow = true;
  vat.receiveShadow = true;
  group.add(vat);

  // Swimming goldfish / koi inside the vat (local Y = 0.805..0.855, below water surface Y = 0.88)
  const fishConfigs: Array<{
    bodyMat: THREE.Material;
    tailMat: THREE.Material;
    scale: number;
    orbitA: number;
    orbitB: number;
    freqA: number;
    freqB: number;
    phase: number;
    baseY: number;
    bobAmp: number;
    tailSpeed: number;
  }> = [
    {
      bodyMat: mats.koiOrange,
      tailMat: mats.koiWhite,
      scale: 1.18,
      orbitA: 0.31,
      orbitB: 0.25,
      freqA: 0.62,
      freqB: 0.62,
      phase: phaseOffset + 0.0,
      baseY: 0.845,
      bobAmp: 0.008,
      tailSpeed: 8.5,
    },
    {
      bodyMat: mats.koiGold,
      tailMat: mats.koiGold,
      scale: 1.02,
      orbitA: 0.24,
      orbitB: 0.3,
      freqA: -0.78,
      freqB: 0.78,
      phase: phaseOffset + 2.1,
      baseY: 0.822,
      bobAmp: 0.009,
      tailSpeed: 9.8,
    },
    {
      bodyMat: mats.koiWhite,
      tailMat: mats.koiOrange,
      scale: 1.1,
      orbitA: 0.34,
      orbitB: 0.19,
      freqA: 0.54,
      freqB: 1.08,
      phase: phaseOffset + 4.1,
      baseY: 0.835,
      bobAmp: 0.007,
      tailSpeed: 7.9,
    },
    {
      bodyMat: mats.koiOrange,
      tailMat: mats.koiGold,
      scale: 0.92,
      orbitA: 0.17,
      orbitB: 0.21,
      freqA: -0.95,
      freqB: -0.95,
      phase: phaseOffset + 1.15,
      baseY: 0.812,
      bobAmp: 0.01,
      tailSpeed: 10.6,
    },
  ];

  fishConfigs.forEach((cfg, idx) => {
    const { group: fishGroup, tailPivot } = buildGoldfish(
      mats,
      trackGeo,
      cfg.bodyMat,
      cfg.tailMat,
      cfg.scale,
    );
    group.add(fishGroup);
    fishList.push({
      group: fishGroup,
      tailPivot,
      orbitA: cfg.orbitA,
      orbitB: cfg.orbitB,
      freqA: cfg.freqA,
      freqB: cfg.freqB,
      phase: cfg.phase,
      baseY: cfg.baseY,
      bobAmp: cfg.bobAmp,
      tailPhase: idx * 1.4,
      tailSpeed: cfg.tailSpeed,
    });
  });

  // Water surface disc (rendered after fish so fish remain crisp underneath)
  const waterGeo = trackGeo(new THREE.CircleGeometry(0.57, 14));
  waterGeo.rotateX(-Math.PI / 2);
  const water = new THREE.Mesh(waterGeo, mats.waterSurface);
  water.position.y = 0.88;
  water.renderOrder = 2;
  group.add(water);

  // Subtle expanding water ripples
  const rippleGeo = trackGeo(new THREE.RingGeometry(0.036, 0.048, 12));
  rippleGeo.rotateX(-Math.PI / 2);
  const localRippleMeshes: THREE.Object3D[] = [];
  for (let r = 0; r < 2; r++) {
    const rMat = mats.waterRipple.clone();
    rMat.userData = { ...rMat.userData, dynamicMaterial: true };
    const rMesh = new THREE.Mesh(rippleGeo, rMat);
    rMesh.position.y = 0.884;
    rMesh.renderOrder = 3;
    group.add(rMesh);
    localRippleMeshes.push(rMesh);
    rippleList.push({
      mesh: rMesh,
      mat: rMat,
      baseX: r === 0 ? -0.14 : 0.18,
      baseZ: r === 0 ? -0.08 : 0.12,
      phase: phaseOffset * 0.4 + r * 0.5,
      speed: 0.45,
    });
  }

  // Lily pads + lotus blossom
  const padGeo = trackGeo(new THREE.CylinderGeometry(0.13, 0.13, 0.014, 9));
  for (const [px, pz, s] of [
    [-0.22, 0.14, 1.05],
    [0.24, -0.14, 0.9],
    [0.08, 0.26, 0.8],
  ]) {
    const pad = new THREE.Mesh(padGeo, mats.lilyPad);
    pad.position.set(px, 0.892, pz);
    pad.scale.set(s, 1, s);
    group.add(pad);
  }
  const budGeo = trackGeo(new THREE.ConeGeometry(0.055, 0.13, 6));
  const bud = new THREE.Mesh(budGeo, mats.foliageBlossom);
  bud.position.set(-0.2, 0.96, 0.12);
  group.add(bud);

  // Soft contact shadow
  const csGeo = trackGeo(new THREE.PlaneGeometry(1.7, 1.7));
  csGeo.rotateX(-Math.PI / 2);
  const cs = new THREE.Mesh(csGeo, mats.contactShadow);
  cs.position.y = 0.025;
  group.add(cs);

  const vatSkip = new Set<THREE.Object3D>([
    water,
    cs,
    ...localRippleMeshes,
    ...fishList.map((f) => f.group),
  ]);
  for (let fi = 0; fi < fishList.length; fi++) {
    mergeStaticMeshesByMaterial(fishList[fi].group, {
      skip: new Set<THREE.Object3D>([fishList[fi].tailPivot]),
      trackGeo,
    });
  }
  mergeStaticMeshesByMaterial(group, {
    skip: vatSkip,
    freezeMatrices: true,
    trackGeo,
  });

  return group;
}

/**
 * Builds a traditional Courtyard Stone Ground Lantern (庭院石燈籠).
 */
function buildStoneLantern(
  mats: SiheyuanMaterials,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const group = new THREE.Group();

  const baseGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.14, 0.46));
  const base = new THREE.Mesh(baseGeo, mats.carvedStone);
  base.position.y = 0.07;
  base.castShadow = true;
  group.add(base);

  const postGeo = trackGeo(new THREE.CylinderGeometry(0.1, 0.13, 0.56, 8));
  const post = new THREE.Mesh(postGeo, mats.carvedStone);
  post.position.y = 0.42;
  post.castShadow = true;
  group.add(post);

  const chamberGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 0.26, 6));
  const chamber = new THREE.Mesh(chamberGeo, mats.lanternSilk);
  chamber.position.y = 0.83;
  group.add(chamber);

  const roofGeo = trackGeo(new THREE.ConeGeometry(0.36, 0.24, 6));
  const roof = new THREE.Mesh(roofGeo, mats.carvedStone);
  roof.position.y = 1.08;
  roof.castShadow = true;
  group.add(roof);

  const finialGeo = trackGeo(new THREE.SphereGeometry(0.055, 8, 6));
  const finial = new THREE.Mesh(finialGeo, mats.carvedStone);
  finial.position.y = 1.22;
  group.add(finial);

  return group;
}

/**
 * Builds the complete Beijing Siheyuan compound & surrounding Hutong context.
 */
export function buildSiheyuanScene(
  mats: SiheyuanMaterials,
  isSoftwareGl: boolean,
): SiheyuanBuildResult {
  const root = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  // 1. Extended Exterior Hutong Terrain (expanded to support Nanjing City + rear Air Force Base cleanly)
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(360, 360));
  terrainGeo.rotateX(-Math.PI / 2);
  const terrain = new THREE.Mesh(terrainGeo, mats.hutongGround);
  terrain.position.y = 0;
  terrain.receiveShadow = true;
  root.add(terrain);

  // Dedicated group for the Siheyuan / Sanheyuan courtyard compound (can be toggled hidden so Nanjing City moves forward!)
  const compoundGroup = new THREE.Group();
  root.add(compoundGroup);

  // Compound Inner Base Floor (青磚墁地, offset Y >= 0.03 to prevent Z-fighting)
  const compoundFloorGeo = trackGeo(new THREE.BoxGeometry(27.6, 0.08, 35.6));
  const compoundFloor = new THREE.Mesh(compoundFloorGeo, mats.courtyardFloor);
  compoundFloor.position.set(0, 0.04, 0);
  compoundFloor.receiveShadow = true;
  compoundGroup.add(compoundFloor);

  // Cross-shaped Ceremonial Flagstone Walkway (十字甬道, Y = 0.095)
  const nsWalkGeo = trackGeo(new THREE.BoxGeometry(2.2, 0.05, 19.6));
  const nsWalk = new THREE.Mesh(nsWalkGeo, mats.flagstone);
  nsWalk.position.set(0, 0.095, -0.5);
  nsWalk.receiveShadow = true;
  compoundGroup.add(nsWalk);

  const ewWalkGeo = trackGeo(new THREE.BoxGeometry(15.2, 0.05, 1.8));
  const ewWalk = new THREE.Mesh(ewWalkGeo, mats.flagstone);
  ewWalk.position.set(0, 0.098, -1.2);
  ewWalk.receiveShadow = true;
  compoundGroup.add(ewWalk);

  // Outer courtyard pathway from Guangliang Gate to Chuihua Gate
  const outerEWGeo = trackGeo(new THREE.BoxGeometry(11.6, 0.04, 1.6));
  const outerEW = new THREE.Mesh(outerEWGeo, mats.flagstone);
  outerEW.position.set(4.6, 0.095, 12.6);
  outerEW.receiveShadow = true;
  compoundGroup.add(outerEW);

  // 2. Zhengfang (正房 / 主殿) — North side facing South (with hinged toggleable center doors & Shrine!)
  const doorPivotsOut: {
    left: THREE.Group;
    right: THREE.Group;
    targets: THREE.Object3D[];
    shrineLight?: THREE.PointLight;
  } = {
    left: new THREE.Group(),
    right: new THREE.Group(),
    targets: [] as THREE.Object3D[],
  };
  const zhengfang = buildSiheyuanHall(
    {
      width: 13.6,
      depth: 5.8,
      wallHeight: 3.65,
      plinthHeight: 0.62,
      bayCount: 3,
      hasFrontVeranda: true,
      hasPlaque: true,
      hasStairs: true,
      roofHeight: 2.25,
      hingedCenterDoors: true,
      doorPivotsOut,
    },
    mats,
    trackGeo,
  );
  zhengfang.position.set(0, 0.08, -12.6);
  compoundGroup.add(zhengfang);

  // Flanking Erfang (耳房) beside Zhengfang
  for (const dir of [-1, 1]) {
    const erfang = buildSiheyuanHall(
      {
        width: 4.4,
        depth: 4.6,
        wallHeight: 2.95,
        plinthHeight: 0.42,
        bayCount: 1,
        hasFrontVeranda: false,
        hasStairs: false,
        roofHeight: 1.5,
      },
      mats,
      trackGeo,
    );
    erfang.position.set(dir * 9.8, 0.08, -13.1);
    compoundGroup.add(erfang);
  }

  // 3. East & West Xiangfang (東西廂房) — facing inward toward central axis
  let westXiangfang!: THREE.Group;
  let eastXiangfang!: THREE.Group;
  for (const dir of [-1, 1]) {
    const xiangfang = buildSiheyuanHall(
      {
        width: 11.4,
        depth: 4.6,
        wallHeight: 3.15,
        plinthHeight: 0.42,
        bayCount: 3,
        hasFrontVeranda: true,
        hasStairs: true,
        roofHeight: 1.85,
        partialRoofHalf: dir === 1, // East Xiangfang roof half-tiled with exposed Tailiang rafters!
      },
      mats,
      trackGeo,
    );
    xiangfang.position.set(dir * 9.8, 0.08, -1.2);
    // East Xiangfang (dir=+1) faces West (-X -> rotateY -PI/2); West Xiangfang (dir=-1) faces East (+X -> rotateY +PI/2)
    xiangfang.rotation.y = dir === 1 ? -Math.PI / 2 : Math.PI / 2;
    compoundGroup.add(xiangfang);
    if (dir === -1) westXiangfang = xiangfang;
    else eastXiangfang = xiangfang;
  }

  // 4. Chuihua Gate (垂花門) & Covered Corridors (抄手遊廊 + 花牆) at Z = +8.5
  const chuihuaGate = buildChuihuaGate(mats, trackGeo);
  chuihuaGate.position.set(0, 0.08, 8.5);
  compoundGroup.add(chuihuaGate);

  // Dividing Wall & Covered Corridor Wings (東西側遊廊與花牆)
  for (const dir of [-1, 1]) {
    // Dividing brick wall with decorative lattice window cutouts
    const divWallGeo = trackGeo(new THREE.BoxGeometry(9.6, 2.55, 0.28));
    const divWall = new THREE.Mesh(divWallGeo, mats.greyBrick);
    divWall.position.set(dir * 7.0, 0.08 + 1.275, 8.5);
    divWall.castShadow = true;
    divWall.receiveShadow = true;
    compoundGroup.add(divWall);

    // Wall tile cap along dividing wall
    const divCapGeo = trackGeo(new THREE.BoxGeometry(9.8, 0.18, 0.56));
    const divCap = new THREE.Mesh(divCapGeo, mats.roofRidge);
    divCap.position.set(dir * 7.0, 0.08 + 2.62, 8.5);
    divCap.castShadow = true;
    compoundGroup.add(divCap);

    // Inner covered veranda corridor connecting Chuihua Gate to Xiangfang
    const corrRoof = buildCurvedRoof(
      {
        width: 8.6,
        depth: 1.85,
        eaveY: 2.55,
        ridgeHeight: 0.72,
        curveSag: 0.1,
        tileRibStep: 0.45,
      },
      mats,
      trackGeo,
    );
    corrRoof.position.set(dir * 6.4, 0.08, 7.65);
    compoundGroup.add(corrRoof);

    // Corridor vermilion pillars
    const cColGeo = trackGeo(new THREE.CylinderGeometry(0.085, 0.095, 2.55, 8));
    for (let k = 0; k < 4; k++) {
      const col = new THREE.Mesh(cColGeo, mats.vermilionWood);
      col.position.set(dir * (2.6 + k * 2.55), 0.08 + 1.275, 6.9);
      col.castShadow = true;
      compoundGroup.add(col);
    }
  }

  // 5. Daozuo Fang (倒座房 — South side facing North) & Guangliang Damen (廣亮大門 at SE)
  const daozuo = buildSiheyuanHall(
    {
      width: 15.8,
      depth: 4.2,
      wallHeight: 2.95,
      plinthHeight: 0.36,
      bayCount: 4,
      hasFrontVeranda: false,
      hasStairs: true,
      roofHeight: 1.65,
    },
    mats,
    trackGeo,
  );
  daozuo.position.set(-4.2, 0.08, 15.1);
  daozuo.rotation.y = Math.PI; // Faces North (-Z) into the outer courtyard
  compoundGroup.add(daozuo);

  const guangliangGate = buildGuangliangGate(mats, trackGeo);
  guangliangGate.position.set(9.6, 0.08, 15.4);
  compoundGroup.add(guangliangGate);

  // Yingbi Spirit Wall (影壁 / 照壁) inside the outer courtyard facing Guangliang Gate
  const yingbiGroup = new THREE.Group();
  const ybBaseGeo = trackGeo(new THREE.BoxGeometry(3.8, 0.38, 0.65));
  const ybBase = new THREE.Mesh(ybBaseGeo, mats.stonePlinth);
  ybBase.position.y = 0.19;
  ybBase.castShadow = true;
  yingbiGroup.add(ybBase);

  const ybWallGeo = trackGeo(new THREE.BoxGeometry(3.4, 2.45, 0.36));
  const ybWall = new THREE.Mesh(ybWallGeo, mats.greyBrick);
  ybWall.position.y = 0.38 + 1.225;
  ybWall.castShadow = true;
  ybWall.receiveShadow = true;
  yingbiGroup.add(ybWall);

  const ybMedGeo = trackGeo(new THREE.BoxGeometry(2.8, 1.9, 0.06));
  const ybMed = new THREE.Mesh(ybMedGeo, mats.yingbiMedallion);
  ybMed.position.set(0, 0.38 + 1.22, 0.19);
  yingbiGroup.add(ybMed);

  const ybRoof = buildCurvedRoof(
    {
      width: 3.9,
      depth: 1.05,
      eaveY: 2.83,
      ridgeHeight: 0.62,
      curveSag: 0.08,
      tileRibStep: 0.35,
    },
    mats,
    trackGeo,
  );
  yingbiGroup.add(ybRoof);
  yingbiGroup.position.set(9.6, 0.08, 10.6);
  compoundGroup.add(yingbiGroup);

  // 6. Compound Perimeter Brick Walls (青磚圍牆 + 屋瓦牆帽)
  const wallH = 3.25;
  const addPerimeterWall = (x: number, z: number, lenX: number, lenZ: number) => {
    const wGeo = trackGeo(new THREE.BoxGeometry(lenX, wallH, lenZ));
    const wMesh = new THREE.Mesh(wGeo, mats.greyBrick);
    wMesh.position.set(x, wallH / 2, z);
    wMesh.castShadow = true;
    wMesh.receiveShadow = true;
    compoundGroup.add(wMesh);

    const capGeo = trackGeo(new THREE.BoxGeometry(lenX + 0.24, 0.22, lenZ + 0.24));
    const capMesh = new THREE.Mesh(capGeo, mats.roofRidge);
    capMesh.position.set(x, wallH + 0.1, z);
    capMesh.receiveShadow = true;
    compoundGroup.add(capMesh);
  };

  addPerimeterWall(-13.8, 0, 0.44, 35.6);
  addPerimeterWall(13.8, 0, 0.44, 35.6);
  addPerimeterWall(0, -17.8, 28.0, 0.44);
  addPerimeterWall(5.5, 17.5, 4.2, 0.44); // Between Daozuo and Guangliang Gate
  addPerimeterWall(12.8, 17.5, 2.4, 0.44); // East of Guangliang Gate
  addPerimeterWall(-13.0, 17.5, 2.0, 0.44); // West corner

  // Prominent Red Hammer & Sickle Emblem Mural + Red Flanking Wall Banners outside gate
  const gateSideEmblem = buildRedHammerSickleEmblem(mats, trackGeo, 1.95);
  gateSideEmblem.position.set(5.5, 1.82, 17.78);
  compoundGroup.add(gateSideEmblem);

  const wallBannerGeo = trackGeo(new THREE.BoxGeometry(0.55, 2.25, 0.05));
  for (const bx of [4.0, 7.0]) {
    const wb = new THREE.Mesh(wallBannerGeo, mats.communistRed);
    wb.position.set(bx, 1.75, 17.75);
    compoundGroup.add(wb);
  }

  // Neighboring Hutong Low Roof Silhouettes (distant context so compound sits in an authentic neighborhood)
  const neighborGroups: THREE.Group[] = [];
  const neighborBlockGeo = trackGeo(new THREE.BoxGeometry(22, 3.0, 12));
  const addNeighbor = (nx: number, nz: number, rotY = 0) => {
    const nb = new THREE.Group();
    const body = new THREE.Mesh(neighborBlockGeo, mats.greyBrick);
    body.position.y = 1.5;
    body.receiveShadow = true;
    nb.add(body);
    const roof = buildCurvedRoof(
      {
        width: 22.8,
        depth: 13.0,
        eaveY: 3.0,
        ridgeHeight: 1.9,
        tileRibStep: 0.9,
      },
      mats,
      trackGeo,
    );
    nb.add(roof);
    nb.position.set(nx, 0, nz);
    nb.rotation.y = rotY;
    mergeStaticMeshesByMaterial(nb, { freezeMatrices: true, trackGeo });
    neighborGroups.push(nb);
    root.add(nb);
  };
  addNeighbor(-36, -8, Math.PI / 2);
  addNeighbor(-36, 14, Math.PI / 2);
  addNeighbor(36, -6, -Math.PI / 2);
  addNeighbor(36, 16, -Math.PI / 2);

  // 7. Courtyard Trees, Lotus Vats, and Stone Lanterns
  const treeLeft = buildCourtyardTree(mats, trackGeo, 711, true, 1.02);
  treeLeft.position.set(-4.6, 0.08, -2.6);
  compoundGroup.add(treeLeft);

  const treeRight = buildCourtyardTree(mats, trackGeo, 919, true, 0.96);
  treeRight.position.set(4.6, 0.08, -2.6);
  compoundGroup.add(treeRight);

  // Outer Hutong Scholar Trees (胡同老槐樹 — kept visible outside the compound)
  const hutongTree1 = buildCourtyardTree(mats, trackGeo, 313, false, 1.28);
  hutongTree1.position.set(-8.2, 0, 22.4);
  mergeStaticMeshesByMaterial(hutongTree1, { freezeMatrices: true, trackGeo });
  root.add(hutongTree1);

  const hutongTree2 = buildCourtyardTree(mats, trackGeo, 421, false, 1.18);
  hutongTree2.position.set(15.2, 0, 21.8);
  mergeStaticMeshesByMaterial(hutongTree2, { freezeMatrices: true, trackGeo });
  root.add(hutongTree2);

  // Glazed Lotus Goldfish Vats (荷花魚缸) flanking the Zhengfang stairs cleanly
  const swimmingFish: SwimmingFishInstance[] = [];
  const waterRipples: WaterRippleInstance[] = [];
  for (const sx of [-1, 1]) {
    const vat = buildLotusVat(
      mats,
      trackGeo,
      swimmingFish,
      waterRipples,
      sx === -1 ? 0 : 1.7,
    );
    vat.position.set(sx * 2.45, 0.08, -6.2);
    compoundGroup.add(vat);
  }

  // 4 Stone Courtyard Path Lanterns (庭院石燈籠)
  const stoneLanterns: THREE.Group[] = [];
  for (const [lx, lz] of [
    [-1.6, 5.2],
    [1.6, 5.2],
    [-1.6, -5.6],
    [1.6, -5.6],
  ]) {
    const sl = buildStoneLantern(mats, trackGeo);
    sl.position.set(lx, 0.08, lz);
    mergeStaticMeshesByMaterial(sl, { freezeMatrices: true, trackGeo });
    stoneLanterns.push(sl);
    compoundGroup.add(sl);
  }

  // 8. Hanging Red Palace Lanterns (大紅宮燈) + Real PointLight Emitters (kept lean for FPS)
  const lanternPositions: Array<{ pos: [number, number, number]; scale?: number; light?: boolean }> = [
    { pos: [-2.4, 3.85, -9.85], scale: 1.05, light: false },
    { pos: [2.4, 3.85, -9.85], scale: 1.05, light: false },
    { pos: [0, 3.65, -9.7], scale: 1.15, light: true }, // Zhengfang center light
    { pos: [7.55, 3.35, -3.5], scale: 0.95, light: false },
    { pos: [7.55, 3.35, 1.1], scale: 0.95, light: false },
    { pos: [-7.55, 3.35, -3.5], scale: 0.95, light: false },
    { pos: [-7.55, 3.35, 1.1], scale: 0.95, light: false },
    { pos: [-1.15, 3.25, 10.0], scale: 1.0, light: false },
    { pos: [1.15, 3.25, 10.0], scale: 1.0, light: false },
    { pos: [8.35, 3.55, 17.3], scale: 1.05, light: false },
    { pos: [10.85, 3.55, 17.3], scale: 1.05, light: false },
  ];

  const lanternLights: THREE.PointLight[] = [];
  const lanternBaseIntensities: number[] = [];
  const lanternGroups: THREE.Group[] = [];

  lanternPositions.forEach(({ pos, scale = 1, light }) => {
    const lantern = buildPalaceLantern(mats, trackGeo, scale);
    lantern.position.set(pos[0], pos[1], pos[2]);
    compoundGroup.add(lantern);
    lanternGroups.push(lantern);

    if (light) {
      const pLight = new THREE.PointLight(0xff8438, 0, isSoftwareGl ? 30 : 38, 1.35);
      pLight.position.set(pos[0], pos[1] - 0.5, pos[2]);
      pLight.castShadow = false;
      pLight.visible = true;
      compoundGroup.add(pLight);
      lanternLights.push(pLight);
      lanternBaseIntensities.push(19.5);
    }
  });

  // 9. Atmospheric Gradient Sky Dome + Starfield + Glowing Moon
  const skyGroup = new THREE.Group();

  const skyDomeGeo = trackGeo(new THREE.SphereGeometry(220, 32, 20));
  const skyDomeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenithColor: { value: new THREE.Color('#7eb3e6') },
      uHorizonColor: { value: new THREE.Color('#d6e2ec') },
      uSunGlowColor: { value: new THREE.Color('#ff9d5c') },
      uSunGlowStrength: { value: 0.0 },
      uSunDir: { value: new THREE.Vector3(0.8, 0.25, 0.4).normalize() },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vWorldDir;
      uniform vec3 uZenithColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunGlowColor;
      uniform float uSunGlowStrength;
      uniform vec3 uSunDir;
      void main() {
        float h = clamp(vWorldDir.y, 0.0, 1.0);
        vec3 col = mix(uHorizonColor, uZenithColor, pow(h, 0.55));
        float sunAmt = max(dot(normalize(vWorldDir), uSunDir), 0.0);
        col += uSunGlowColor * pow(sunAmt, 5.0) * uSunGlowStrength * (1.0 - h * 0.65);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyDomeGeo, skyDomeMat);
  skyGroup.add(skyDome);

  const starCount = 750;
  const starPos = new Float32Array(starCount * 3);
  let starSeed = 1337;
  const sRand = () => {
    starSeed = (starSeed * 16807) % 2147483647;
    return (starSeed - 1) / 2147483646;
  };
  for (let i = 0; i < starCount; i++) {
    const theta = sRand() * Math.PI * 2;
    const phi = Math.acos(0.12 + sRand() * 0.88);
    const r = 192;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = trackGeo(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMaterial = new THREE.PointsMaterial({
    color: 0xeaf2ff,
    size: 0.72,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
    userData: { dynamicMaterial: true },
  });
  const starPoints = new THREE.Points(starGeo, starMaterial);
  skyGroup.add(starPoints);

  const moonGeo = trackGeo(new THREE.SphereGeometry(3.2, 24, 24));
  const moonMat = new THREE.MeshBasicMaterial({
    color: 0xfff3d6,
    transparent: true,
    opacity: 0,
    fog: false,
    userData: { dynamicMaterial: true },
  });
  const moonMesh = new THREE.Mesh(moonGeo, moonMat);
  moonMesh.position.set(-42, 48, -58);
  skyGroup.add(moonMesh);

  const haloGeo = trackGeo(new THREE.SphereGeometry(5.8, 20, 20));
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0x9ec0ff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
    userData: { dynamicMaterial: true },
  });
  const moonHalo = new THREE.Mesh(haloGeo, haloMat);
  moonHalo.position.copy(moonMesh.position);
  skyGroup.add(moonHalo);

  root.add(skyGroup);

  // 10. Courtyard Night Fireflies / Dust Motes
  const fireflyCount = 42;
  const ffPos = new Float32Array(fireflyCount * 3);
  for (let i = 0; i < fireflyCount; i++) {
    ffPos[i * 3] = (sRand() - 0.5) * 20;
    ffPos[i * 3 + 1] = 0.8 + sRand() * 3.4;
    ffPos[i * 3 + 2] = -7.0 + sRand() * 18;
  }
  const ffGeo = trackGeo(new THREE.BufferGeometry());
  ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
  const fireflyMaterial = new THREE.PointsMaterial({
    color: 0xffe49e,
    size: 0.14,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    userData: { dynamicMaterial: true },
  });
  const fireflyPoints = new THREE.Points(ffGeo, fireflyMaterial);
  compoundGroup.add(fireflyPoints);

  const updateFish = (elapsedSec: number) => {
    for (let i = 0; i < swimmingFish.length; i++) {
      const f = swimmingFish[i];
      const angA = elapsedSec * f.freqA + f.phase;
      const angB = elapsedSec * f.freqB + f.phase;

      const x = f.orbitA * Math.cos(angA);
      const z = f.orbitB * Math.sin(angB);
      const vx = -f.orbitA * f.freqA * Math.sin(angA);
      const vz = f.orbitB * f.freqB * Math.cos(angB);

      f.group.position.set(
        x,
        f.baseY + Math.sin(elapsedSec * 1.9 + f.phase) * f.bobAmp,
        z,
      );
      f.group.rotation.y = Math.atan2(vx, vz);
      f.group.rotation.z = Math.sin(elapsedSec * f.tailSpeed + f.tailPhase) * 0.04;
      f.tailPivot.rotation.y = Math.sin(elapsedSec * f.tailSpeed + f.tailPhase) * 0.42;
    }

    for (let i = 0; i < waterRipples.length; i++) {
      const rp = waterRipples[i];
      const cycle = (elapsedSec * rp.speed + rp.phase) % 1;
      const scale = 0.45 + cycle * 2.6;
      rp.mesh.position.x = rp.baseX;
      rp.mesh.position.z = rp.baseZ;
      rp.mesh.scale.setScalar(scale);
      rp.mat.opacity = 0.34 * (1 - cycle);
    }
  };

  const setMainDoorsOpen = (openAmount: number) => {
    const clamped = THREE.MathUtils.clamp(openAmount, 0, 1);
    const angle = clamped * 1.38; // Swing smoothly inward (~79 degrees)
    doorPivotsOut.left.rotation.y = angle;
    doorPivotsOut.right.rotation.y = -angle;
  };

  const destructibleBuildings: DestructibleBuildingTarget[] = [
    {
      id: 'zhengfang',
      label: '正房',
      group: zhengfang,
      centerX: 0,
      centerZ: -12.6,
      baseY: 0.08,
      baseRotY: 0,
      spanX: 11.8,
      spanZ: 4.8,
      roofY: 5.2,
      repairX: 0,
      repairZ: -8.2,
    },
    {
      id: 'eastXiangfang',
      label: '東廂房',
      group: eastXiangfang,
      centerX: 9.8,
      centerZ: -1.2,
      baseY: 0.08,
      baseRotY: -Math.PI / 2,
      spanX: 4.0,
      spanZ: 9.6,
      roofY: 4.4,
      repairX: 6.4,
      repairZ: -1.2,
    },
    {
      id: 'westXiangfang',
      label: '西廂房',
      group: westXiangfang,
      centerX: -9.8,
      centerZ: -1.2,
      baseY: 0.08,
      baseRotY: Math.PI / 2,
      spanX: 4.0,
      spanZ: 9.6,
      roofY: 4.4,
      repairX: -6.4,
      repairZ: -1.2,
    },
    {
      id: 'daozuo',
      label: '倒座房',
      group: daozuo,
      centerX: -4.2,
      centerZ: 15.1,
      baseY: 0.08,
      baseRotY: Math.PI,
      spanX: 13.6,
      spanZ: 3.8,
      roofY: 4.1,
      repairX: -4.2,
      repairZ: 11.5,
    },
  ];

  // Batch static architectural geometry inside each destructible hall & static courtyard walls (~400+ fewer draw calls!)
  const hallSkip = new Set<THREE.Object3D>([
    doorPivotsOut.left,
    doorPivotsOut.right,
    ...doorPivotsOut.targets,
    ...lanternGroups,
  ]);
  for (let b = 0; b < destructibleBuildings.length; b++) {
    mergeStaticMeshesByMaterial(destructibleBuildings[b].group, {
      skip: hallSkip,
      trackGeo,
    });
  }
  const compoundSkip = new Set<THREE.Object3D>([
    zhengfang,
    eastXiangfang,
    westXiangfang,
    daozuo,
    doorPivotsOut.left,
    doorPivotsOut.right,
    ...doorPivotsOut.targets,
    ...lanternGroups,
    ...swimmingFish.map((f) => f.group),
    ...waterRipples.map((r) => r.mesh),
    fireflyPoints,
  ]);
  mergeStaticMeshesByMaterial(compoundGroup, {
    skip: compoundSkip,
    freezeMatrices: true,
    trackGeo,
  });

  return {
    root,
    compoundGroup,
    destructibleBuildings,
    lanternLights,
    lanternBaseIntensities,
    lanternGroups,
    skyGroup,
    skyDomeMat,
    moonMesh,
    moonHalo,
    starPoints,
    starMaterial,
    fireflyPoints,
    fireflyMaterial,
    shrineLight: doorPivotsOut.shrineLight ?? new THREE.PointLight(0xffb85c, 1.5, 8, 1.5),
    mainDoorTargets: doorPivotsOut.targets,
    setMainDoorsOpen,
    updateFish,
    postOptimizeMerge: () => {
      for (let b = 0; b < destructibleBuildings.length; b++) {
        mergeStaticMeshesByMaterial(destructibleBuildings[b].group, {
          skip: hallSkip,
          bakeFlatColors: true,
          trackGeo,
        });
      }
      for (let fi = 0; fi < swimmingFish.length; fi++) {
        mergeStaticMeshesByMaterial(swimmingFish[fi].group, {
          skip: new Set<THREE.Object3D>([swimmingFish[fi].tailPivot]),
          bakeFlatColors: true,
          trackGeo,
        });
      }
      mergeStaticMeshesByMaterial(compoundGroup, {
        skip: compoundSkip,
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
      mergeStaticMeshesByMaterial(root, {
        skip: new Set<THREE.Object3D>([compoundGroup, skyGroup]),
        freezeMatrices: true,
        bakeFlatColors: true,
        trackGeo,
      });
    },
    syncDynamicMatrices: () => {
      doorPivotsOut.left.updateMatrixWorld(true);
      doorPivotsOut.right.updateMatrixWorld(true);
      for (let i = 0; i < swimmingFish.length; i++) {
        swimmingFish[i].group.updateMatrixWorld(true);
      }
      for (let i = 0; i < waterRipples.length; i++) {
        waterRipples[i].mesh.updateMatrixWorld(true);
      }
      for (let i = 0; i < lanternGroups.length; i++) {
        lanternGroups[i].updateMatrixWorld(true);
      }
      if (fireflyPoints.visible) {
        fireflyPoints.updateMatrixWorld(false);
      }
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      waterRipples.forEach((rp) => rp.mat.dispose());
      skyDomeMat.dispose();
      moonMat.dispose();
      haloMat.dispose();
      starMaterial.dispose();
      fireflyMaterial.dispose();
    },
  };
}
