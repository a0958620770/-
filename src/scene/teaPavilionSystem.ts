import * as THREE from 'three';
import { buildSiteWorkLantern, CraftsmanRig, createCraftsman } from './constructionCrew';
import { SiheyuanMaterials } from './materials';
import { mergeStaticMeshesByMaterial, optimizeCraftsmanRig } from './meshOptimizer';

export interface TeaPavilionSystemHandle {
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

export function buildTeaPavilionSystem(
  mats: SiheyuanMaterials,
  _isSoftwareGl: boolean,
): TeaPavilionSystemHandle {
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

  // =========================================================================
  // 1. FLOWING STREAM EXTENSION & STONE POND POOL (X=17.4..24.2, Z=23.6)
  // =========================================================================
  // Extend irrigation creek eastward to meet a tranquil Tea Pavilion water pool
  const creekBedGeo = trackGeo(new THREE.BoxGeometry(7.2, 0.04, 1.35));
  const creekBed = new THREE.Mesh(creekBedGeo, mats.plowedSoil);
  creekBed.position.set(20.6, 0.012, 23.6);
  group.add(creekBed);

  const creekWaterGeo = trackGeo(new THREE.BoxGeometry(7.0, 0.025, 1.05));
  const creekWater = new THREE.Mesh(creekWaterGeo, mats.waterChannel);
  creekWater.position.set(20.6, 0.042, 23.6);
  group.add(creekWater);

  // Animated Flowing Water Streak Ribbons (流水波紋)
  const waveMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xd9f2f4,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    }),
  );
  const waveGeo = trackGeo(new THREE.BoxGeometry(0.85, 0.008, 0.06));
  const waves: Array<{ mesh: THREE.Mesh; offset: number; laneZ: number }> = [];
  for (let i = 0; i < 10; i++) {
    const wMesh = new THREE.Mesh(waveGeo, waveMat);
    const laneZ = 23.28 + (i % 3) * 0.32;
    wMesh.position.set(17.5 + i * 0.65, 0.06, laneZ);
    group.add(wMesh);
    waves.push({ mesh: wMesh, offset: i * 0.68, laneZ });
  }

  // Riverbank Smooth Cobblestones
  const stoneGeo = trackGeo(new THREE.DodecahedronGeometry(0.22, 0));
  for (let i = 0; i < 14; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const st = new THREE.Mesh(stoneGeo, mats.carvedStone);
    st.position.set(17.4 + Math.floor(i / 2) * 0.98, 0.08, 23.6 + side * 0.72);
    st.scale.set(1.2, 0.55, 0.9);
    st.rotation.y = i * 0.8;
    group.add(st);
  }

  // =========================================================================
  // 2. BAMBOO WATERWHEEL (流水竹水車) AT X=18.5, Z=23.6
  // =========================================================================
  const wheelHub = new THREE.Group();
  wheelHub.position.set(18.5, 0.78, 23.6);
  group.add(wheelHub);

  // Timber A-frame supports straddling the stream
  const supportGeo = trackGeo(new THREE.CylinderGeometry(0.04, 0.05, 1.05, 6));
  for (const sz of [-0.42, 0.42]) {
    const sup = new THREE.Mesh(supportGeo, mats.darkTimber);
    sup.position.set(18.5, 0.48, 23.6 + sz);
    group.add(sup);
  }
  const axleGeo = trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 0.95, 8));
  axleGeo.rotateX(Math.PI / 2);
  const axle = new THREE.Mesh(axleGeo, mats.darkTimber);
  wheelHub.add(axle);

  const rimGeo = trackGeo(new THREE.TorusGeometry(0.68, 0.032, 6, 16));
  const rim = new THREE.Mesh(rimGeo, mats.bambooPole);
  wheelHub.add(rim);

  const spokeGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 1.36, 6));
  const paddleGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.025, 0.24));
  for (let k = 0; k < 6; k++) {
    const ang = (k / 6) * Math.PI;
    const spoke = new THREE.Mesh(spokeGeo, mats.bambooPole);
    spoke.rotation.z = ang;
    wheelHub.add(spoke);

    for (const side of [-1, 1]) {
      const pAng = ang + (side === -1 ? Math.PI : 0);
      const paddle = new THREE.Mesh(paddleGeo, mats.rawPineTimber);
      paddle.position.set(Math.cos(pAng) * 0.68, Math.sin(pAng) * 0.68, 0);
      paddle.rotation.z = pAng;
      wheelHub.add(paddle);
    }
  }

  // =========================================================================
  // 3. ARCHED WOODEN STREAM BRIDGE (拱形木橋) AT X=20.6, Z=23.6
  // =========================================================================
  const archGroup = new THREE.Group();
  archGroup.position.set(20.6, 0.05, 23.6);
  group.add(archGroup);

  const archSteps = 7;
  const plankGeo = trackGeo(new THREE.BoxGeometry(1.55, 0.07, 0.34));
  const railPostGeo = trackGeo(new THREE.CylinderGeometry(0.035, 0.04, 0.44, 6));
  for (let i = 0; i < archSteps; i++) {
    const t = (i / (archSteps - 1)) * 2 - 1; // -1..1
    const z = t * 0.92;
    const y = (1 - t * t) * 0.32 + 0.08;
    const tilt = -t * 0.28;
    const p = new THREE.Mesh(plankGeo, mats.rawPineTimber);
    p.position.set(0, y, z);
    p.rotation.x = tilt;
    p.castShadow = true;
    p.receiveShadow = true;
    archGroup.add(p);

    if (i % 2 === 0) {
      for (const sx of [-0.72, 0.72]) {
        const rp = new THREE.Mesh(railPostGeo, mats.vermilionWood);
        rp.position.set(sx, y + 0.22, z);
        archGroup.add(rp);
      }
    }
  }

  // =========================================================================
  // 4. HEXAGONAL RIVERSIDE TEA PAVILION (六角流水茶亭) AT X=20.6, Z=21.2
  // =========================================================================
  const pav = new THREE.Group();
  pav.position.set(20.6, 0.04, 21.1);
  group.add(pav);

  // Hexagonal Carved Stone Terrace Base (須彌座基台)
  const hexBaseGeo = trackGeo(new THREE.CylinderGeometry(2.15, 2.28, 0.28, 6));
  const hexBase = new THREE.Mesh(hexBaseGeo, mats.stonePlinth);
  hexBase.position.y = 0.14;
  hexBase.castShadow = true;
  hexBase.receiveShadow = true;
  pav.add(hexBase);

  const stepGeo = trackGeo(new THREE.BoxGeometry(1.3, 0.14, 0.55));
  const step = new THREE.Mesh(stepGeo, mats.stonePlinth);
  step.position.set(0, 0.07, 2.1);
  pav.add(step);

  // 6 Vermilion Columns & Perimeter Meirenkao Benches (美人靠欄杆)
  const colGeo = trackGeo(new THREE.CylinderGeometry(0.085, 0.095, 2.35, 8));
  const railGeo = trackGeo(new THREE.BoxGeometry(1.48, 0.12, 0.14));
  const benchGeo = trackGeo(new THREE.BoxGeometry(1.42, 0.08, 0.36));
  const R = 1.75;
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const cx = Math.cos(ang) * R;
    const cz = Math.sin(ang) * R;
    const col = new THREE.Mesh(colGeo, mats.vermilionWood);
    col.position.set(cx, 0.28 + 1.175, cz);
    col.castShadow = true;
    pav.add(col);

    // Connect adjacent columns with benches on 4 rear/side bays (leave front/back steps open)
    if (i !== 1 && i !== 4) {
      const nextAng = ((i + 1) / 6) * Math.PI * 2 + Math.PI / 6;
      const mx = (cx + Math.cos(nextAng) * R) * 0.5;
      const mz = (cz + Math.sin(nextAng) * R) * 0.5;
      const midYaw = Math.atan2(mx, mz);

      const bench = new THREE.Mesh(benchGeo, mats.vermilionWood);
      bench.position.set(mx * 0.92, 0.62, mz * 0.92);
      bench.rotation.y = midYaw;
      pav.add(bench);

      const backRail = new THREE.Mesh(railGeo, mats.vermilionWood);
      backRail.position.set(mx, 0.98, mz);
      backRail.rotation.y = midYaw;
      pav.add(backRail);
    }
  }

  // Painted Hexagonal Beam Ring
  const ringBeamGeo = trackGeo(new THREE.CylinderGeometry(1.92, 1.92, 0.22, 6, 1, true));
  const ringBeam = new THREE.Mesh(ringBeamGeo, mats.paintedBeam);
  ringBeam.position.y = 2.66;
  pav.add(ringBeam);

  // Double-tier Hexagonal Pagoda Roof (六角重簷攢尖頂) + Golden Finial (鎏金寶頂)
  const lowerRoofGeo = trackGeo(new THREE.ConeGeometry(2.58, 0.92, 6));
  const lowerRoof = new THREE.Mesh(lowerRoofGeo, mats.roofTile);
  lowerRoof.position.y = 3.16;
  lowerRoof.castShadow = true;
  lowerRoof.receiveShadow = true;
  pav.add(lowerRoof);

  const upperRoofGeo = trackGeo(new THREE.ConeGeometry(1.62, 0.85, 6));
  const upperRoof = new THREE.Mesh(upperRoofGeo, mats.roofTile);
  upperRoof.position.y = 3.85;
  upperRoof.castShadow = true;
  pav.add(upperRoof);

  const finialGeo = trackGeo(new THREE.SphereGeometry(0.14, 10, 8));
  const finial = new THREE.Mesh(finialGeo, mats.deityGold);
  finial.position.y = 4.35;
  pav.add(finial);

  // Central Pavilion Lantern
  const pavLantern = buildSiteWorkLantern(mats, trackGeo);
  pavLantern.position.set(0, 2.52, 0);
  pav.add(pavLantern);

  // Round Tea Table + Celadon Teapot & Cups + Steam Puff
  const tBaseGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.26, 0.62, 10));
  const tBase = new THREE.Mesh(tBaseGeo, mats.darkTimber);
  tBase.position.y = 0.59;
  pav.add(tBase);

  const tTopGeo = trackGeo(new THREE.CylinderGeometry(0.56, 0.56, 0.06, 16));
  const tTop = new THREE.Mesh(tTopGeo, mats.darkTimber);
  tTop.position.y = 0.92;
  tTop.castShadow = true;
  pav.add(tTop);

  const potBodyGeo = trackGeo(new THREE.SphereGeometry(0.11, 10, 8));
  const pot = new THREE.Mesh(potBodyGeo, mats.jadeGreen);
  pot.scale.set(1.0, 0.82, 1.0);
  pot.position.set(0, 1.03, 0);
  pav.add(pot);

  const cupGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.028, 0.045, 8));
  for (const [cx, cz] of [
    [-0.24, 0.06],
    [0.24, -0.06],
  ]) {
    const cup = new THREE.Mesh(cupGeo, mats.porcelainWhite);
    cup.position.set(cx, 0.97, cz);
    pav.add(cup);
  }

  // Rising Delicate Steam Wisps above Teapot
  const steamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    }),
  );
  const steamGeo = trackGeo(new THREE.SphereGeometry(0.05, 6, 5));
  const steamWisps: Array<{ mesh: THREE.Mesh; phase: number }> = [];
  for (let s = 0; s < 4; s++) {
    const w = new THREE.Mesh(steamGeo, steamMat);
    w.position.set(0, 1.15, 0);
    pav.add(w);
    steamWisps.push({ mesh: w, phase: s * 0.25 });
  }

  // Two Seated Tea Drinkers inside Pavilion
  const guestSpecs: Array<{
    x: number;
    z: number;
    yaw: number;
    cloth: THREE.Material;
    phase: number;
  }> = [
    { x: -0.92, z: 0, yaw: Math.PI / 2, cloth: mats.clothIndigo, phase: 0.4 },
    { x: 0.92, z: 0, yaw: -Math.PI / 2, cloth: mats.clothSlate, phase: 1.9 },
  ];

  const guests: Array<{ rig: CraftsmanRig; phase: number }> = guestSpecs.map((g) => {
    const rig = createCraftsman(mats, trackGeo, g.cloth, 'none');
    rig.root.position.set(g.x, 0.28, g.z);
    rig.root.rotation.y = g.yaw;
    // Seated pose
    rig.hips.position.y = 0.56;
    rig.leftLeg.rotation.x = -1.28;
    rig.rightLeg.rotation.x = -1.28;
    optimizeCraftsmanRig(rig, undefined, trackGeo);
    pav.add(rig.root);
    return { rig, phase: g.phase };
  });

  mergeStaticMeshesByMaterial(group, {
    skip: new Set<THREE.Object3D>([
      wheelHub,
      ...waves.map((w) => w.mesh),
      ...steamWisps.map((s) => s.mesh),
      ...guests.map((g) => g.rig.root),
    ]),
    freezeMatrices: true,
    trackGeo,
  });

  const update = (
    elapsedSec: number,
    _deltaSec: number,
    _timeCurrent: number,
    badWeather = false,
    isOnFire = false,
  ) => {
    // Rotate bamboo waterwheel steadily with the current
    wheelHub.rotation.z = -elapsedSec * 0.95;

    // Glide flowing water highlights eastward
    for (let i = 0; i < waves.length; i++) {
      const w = waves[i];
      const flowX = 17.2 + ((elapsedSec * 1.45 + w.offset) % 6.8);
      w.mesh.position.set(flowX, 0.06, w.laneZ);
    }

    // Gentle tea steam wisps
    for (let s = 0; s < steamWisps.length; s++) {
      const sw = steamWisps[s];
      const cycle = (elapsedSec * 0.55 + sw.phase) % 1;
      sw.mesh.position.set(
        Math.sin(elapsedSec * 2.2 + s) * 0.04,
        1.14 + cycle * 0.42,
        Math.cos(elapsedSec * 1.8 + s) * 0.03,
      );
      sw.mesh.scale.setScalar(0.6 + cycle * 1.35);
    }

    // Seated guests enjoy distinct tea postures (blowing cool steam vs gesturing & sipping)
    const showGuests = !isOnFire;
    for (let i = 0; i < guests.length; i++) {
      const g = guests[i];
      g.rig.root.visible = showGuests;
      if (!showGuests) continue;

      if (i === 0) {
        const cyc = (elapsedSec * 0.24 + g.phase) % 1;
        const sip = cyc > 0.45 ? Math.sin(((cyc - 0.45) / 0.55) * Math.PI) : 0;
        const blow = cyc <= 0.45 ? Math.sin(elapsedSec * 7.5) * 0.04 : 0;
        g.rig.rightArm.rotation.set(-0.74 - sip * 0.48, 0.1, -0.06);
        g.rig.rightForearm.rotation.set(-0.56 - sip * 0.32, 0, 0);
        g.rig.leftArm.rotation.set(-0.48, 0.08, 0.05);
        g.rig.head.rotation.set((badWeather ? 0.08 : 0.16) - sip * 0.16 + blow, Math.sin(elapsedSec * 0.55) * 0.24, 0);
        g.rig.torso.rotation.set(0.11 + blow * 0.4 - sip * 0.05, Math.sin(elapsedSec * 0.42) * 0.08, 0);
      } else {
        const sip = Math.max(0, Math.sin(elapsedSec * 0.72 + g.phase));
        const talk = Math.sin(elapsedSec * 1.4 + g.phase);
        g.rig.rightArm.rotation.set(-0.62 - sip * 0.42, -0.08, -0.08);
        g.rig.rightForearm.rotation.set(-0.46 - sip * 0.28, 0, 0);
        g.rig.leftArm.rotation.set(-0.52 - Math.max(0, talk) * 0.22, talk * 0.16, 0.12);
        g.rig.head.rotation.set((badWeather ? 0.06 : 0.1) - sip * 0.1, talk * 0.28, talk * 0.04);
        g.rig.torso.rotation.set(0.06, talk * 0.14, talk * 0.04);
      }
    }
  };

  return {
    group,
    postOptimizeMerge: () => {
      mergeStaticMeshesByMaterial(wheelHub, { bakeFlatColors: true, trackGeo });
      mergeStaticMeshesByMaterial(group, {
        skip: new Set<THREE.Object3D>([
          wheelHub,
          ...waves.map((w) => w.mesh),
          ...steamWisps.map((s) => s.mesh),
          ...guests.map((g) => g.rig.root),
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
