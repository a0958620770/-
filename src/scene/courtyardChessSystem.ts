import * as THREE from 'three';
import { CraftsmanRig, createCraftsman } from './constructionCrew';
import { SiheyuanMaterials } from './materials';
import { mergeStaticMeshesByMaterial, optimizeCraftsmanRig } from './meshOptimizer';

export interface CourtyardChessSystemHandle {
  group: THREE.Group;
  postOptimizeMerge: () => void;
  update: (
    elapsedSec: number,
    deltaSec: number,
    timeCurrent: number,
    badWeather?: boolean,
    isOnFire?: boolean,
  ) => void;
  dispose: () => void;
}

export function buildCourtyardChessSystem(
  mats: SiheyuanMaterials,
  _isSoftwareGl: boolean,
): CourtyardChessSystemHandle {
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

  // Placed cleanly in SW inner courtyard (-4.2, 0.08, 2.6)
  const spot = new THREE.Group();
  spot.position.set(-4.2, 0.08, 2.6);
  group.add(spot);

  // Carved Stone Terrace Mat (八角青石座墊)
  const padGeo = trackGeo(new THREE.CylinderGeometry(1.75, 1.82, 0.04, 8));
  const pad = new THREE.Mesh(padGeo, mats.flagstone);
  pad.position.y = 0.02;
  pad.receiveShadow = true;
  spot.add(pad);

  // Stone Drum Table (白玉石鼓桌)
  const tBaseGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.38, 0.14, 12));
  const tBase = new THREE.Mesh(tBaseGeo, mats.carvedStone);
  tBase.position.y = 0.11;
  tBase.castShadow = true;
  spot.add(tBase);

  const tDrumGeo = trackGeo(new THREE.CylinderGeometry(0.4, 0.36, 0.48, 14));
  const tDrum = new THREE.Mesh(tDrumGeo, mats.carvedStone);
  tDrum.position.y = 0.42;
  tDrum.castShadow = true;
  spot.add(tDrum);

  const tTopGeo = trackGeo(new THREE.CylinderGeometry(0.64, 0.62, 0.08, 16));
  const tTop = new THREE.Mesh(tTopGeo, mats.stonePlinth);
  tTop.position.y = 0.7;
  tTop.castShadow = true;
  tTop.receiveShadow = true;
  spot.add(tTop);

  // 4 Stone Drum Stools (四張石鼓凳)
  const stoolGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.2, 0.42, 12));
  for (const [sx, sz] of [
    [0, -1.02],
    [0, 1.02],
    [-1.02, 0],
    [1.02, 0],
  ]) {
    const stool = new THREE.Mesh(stoolGeo, mats.carvedStone);
    stool.position.set(sx, 0.25, sz);
    stool.castShadow = true;
    stool.receiveShadow = true;
    spot.add(stool);
  }

  // Wooden 19x19 Go Chessboard (圍棋盤) on Tabletop
  const boardGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.045, 0.68));
  const board = new THREE.Mesh(boardGeo, mats.chessBoard);
  board.position.set(0, 0.76, 0);
  board.castShadow = true;
  spot.add(board);

  // Twin Lacquered Go Stone Bowls (黑白棋罐) & Small Teacup
  const bowlGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.048, 0.06, 10));
  const blackBowl = new THREE.Mesh(bowlGeo, mats.darkTimber);
  blackBowl.position.set(-0.44, 0.77, -0.18);
  spot.add(blackBowl);

  const whiteBowl = new THREE.Mesh(bowlGeo, mats.rawPineTimber);
  whiteBowl.position.set(0.44, 0.77, 0.18);
  spot.add(whiteBowl);

  const cupGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.024, 0.042, 8));
  const cup = new THREE.Mesh(cupGeo, mats.jadeGreen);
  cup.position.set(0.44, 0.76, -0.2);
  spot.add(cup);

  // Instanced Black & White Go Stones arranged in mid-game formation
  const stoneMeshGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.012, 8));
  const blackStoneMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.3, metalness: 0.05 }),
  );
  const whiteStoneMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf4f0e4, roughness: 0.25, metalness: 0.02 }),
  );

  const blackCoords: Array<[number, number]> = [
    [-4, -4],
    [-4, 3],
    [3, -4],
    [-3, -2],
    [1, 1],
    [2, 2],
    [-1, 3],
    [3, 1],
    [-2, 1],
    [0, -3],
    [4, -2],
    [-5, 0],
    [2, -1],
    [-1, -5],
  ];
  const whiteCoords: Array<[number, number]> = [
    [4, 4],
    [4, -3],
    [-3, 4],
    [2, -2],
    [-1, -1],
    [-2, -2],
    [1, -3],
    [-3, -1],
    [2, 1],
    [0, 3],
    [-4, 2],
    [5, 0],
    [-2, 2],
    [1, 5],
  ];

  const gridStep = 0.038;
  const dummy = new THREE.Object3D();

  const blackInst = new THREE.InstancedMesh(stoneMeshGeo, blackStoneMat, blackCoords.length);
  blackCoords.forEach(([gx, gz], i) => {
    dummy.position.set(gx * gridStep, 0.79, gz * gridStep);
    dummy.updateMatrix();
    blackInst.setMatrixAt(i, dummy.matrix);
  });
  blackInst.instanceMatrix.needsUpdate = true;
  blackInst.computeBoundingSphere();
  spot.add(blackInst);

  const whiteInst = new THREE.InstancedMesh(stoneMeshGeo, whiteStoneMat, whiteCoords.length);
  whiteCoords.forEach(([gx, gz], i) => {
    dummy.position.set(gx * gridStep, 0.79, gz * gridStep);
    dummy.updateMatrix();
    whiteInst.setMatrixAt(i, dummy.matrix);
  });
  whiteInst.instanceMatrix.needsUpdate = true;
  whiteInst.computeBoundingSphere();
  spot.add(whiteInst);

  // Two Seated Scholars playing Go (North & South Stools)
  const player1: CraftsmanRig = createCraftsman(mats, trackGeo, mats.clothIndigo, 'none');
  player1.root.position.set(0, 0.04, -1.02);
  player1.root.rotation.y = 0;
  player1.hips.position.y = 0.56;
  player1.leftLeg.rotation.x = -1.26;
  player1.rightLeg.rotation.x = -1.26;
  spot.add(player1.root);

  const player2: CraftsmanRig = createCraftsman(mats, trackGeo, mats.clothSlate, 'none');
  player2.root.position.set(0, 0.04, 1.02);
  player2.root.rotation.y = Math.PI;
  player2.hips.position.y = 0.56;
  player2.leftLeg.rotation.x = -1.26;
  player2.rightLeg.rotation.x = -1.26;
  spot.add(player2.root);

  blackInst.matrixAutoUpdate = false;
  blackInst.updateMatrix();
  whiteInst.matrixAutoUpdate = false;
  whiteInst.updateMatrix();
  optimizeCraftsmanRig(player1, undefined, trackGeo);
  optimizeCraftsmanRig(player2, undefined, trackGeo);
  mergeStaticMeshesByMaterial(spot, {
    skip: new Set<THREE.Object3D>([blackInst, whiteInst, player1.root, player2.root]),
    freezeMatrices: true,
    trackGeo,
  });

  const update = (
    elapsedSec: number,
    _deltaSec: number,
    timeCurrent: number,
    badWeather = false,
    isOnFire = false,
  ) => {
    // Players retire indoors when raining, snowing, late night, or house on fire
    const playing = !badWeather && !isOnFire && timeCurrent < 0.85;
    player1.root.visible = playing;
    player2.root.visible = playing;
    if (!playing) return;

    // Alternating chess move cycle (~5s per turn)
    const turnCycle = (elapsedSec * 0.45) % 2;
    const p1Reach = turnCycle < 1 ? Math.sin(turnCycle * Math.PI) : 0;
    const p2Reach = turnCycle >= 1 ? Math.sin((turnCycle - 1) * Math.PI) : 0;

    player1.torso.rotation.x = 0.2 + p1Reach * 0.14;
    player1.head.rotation.x = 0.25;
    player1.rightArm.rotation.x = -0.55 - p1Reach * 0.58;
    player1.rightForearm.rotation.x = -0.35 + p1Reach * 0.25;
    player1.leftArm.rotation.x = -0.45;

    player2.torso.rotation.x = 0.2 + p2Reach * 0.14;
    player2.head.rotation.x = 0.25;
    player2.rightArm.rotation.x = -0.55 - p2Reach * 0.58;
    player2.rightForearm.rotation.x = -0.35 + p2Reach * 0.25;
    player2.leftArm.rotation.x = -0.45;
  };

  return {
    group,
    postOptimizeMerge: () => {
      mergeStaticMeshesByMaterial(spot, {
        skip: new Set<THREE.Object3D>([blackInst, whiteInst, player1.root, player2.root]),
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
