import * as THREE from 'three';

export interface SnowSystemHandle {
  group: THREE.Group;
  update: (
    elapsedSec: number,
    deltaSec: number,
    snowFactor: number,
    timeCurrent: number,
  ) => void;
  dispose: () => void;
}

const _daySnow = new THREE.Color('#f4f8fc');
const _duskSnow = new THREE.Color('#e3d6df');
const _nightSnow = new THREE.Color('#b6cce6');

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function buildSnowSystem(
  softGlowMap: THREE.Texture,
  isSoftwareGl: boolean,
): SnowSystemHandle {
  const group = new THREE.Group();
  const rand = seededRand(8821);

  const count = isSoftwareGl ? 680 : 1450;
  const positions = new Float32Array(count * 3);
  const fallSpeeds = new Float32Array(count);
  const swayPhases = new Float32Array(count);

  const minX = -32;
  const maxX = 32;
  const minZ = -26;
  const maxZ = 42;
  const maxY = 26;

  for (let i = 0; i < count; i++) {
    positions[i * 3] = minX + rand() * (maxX - minX);
    positions[i * 3 + 1] = rand() * maxY;
    positions[i * 3 + 2] = minZ + rand() * (maxZ - minZ);
    fallSpeeds[i] = 1.65 + rand() * 1.45;
    swayPhases[i] = rand() * Math.PI * 2;
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 12, 8), 60);

  const mat = new THREE.PointsMaterial({
    map: softGlowMap,
    color: 0xf4f8fc,
    size: 0.34,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    userData: { dynamicMaterial: true },
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.visible = false;
  group.add(points);

  const update = (
    elapsedSec: number,
    deltaSec: number,
    snowFactor: number,
    timeCurrent: number,
  ) => {
    const active = snowFactor > 0.01;
    points.visible = active;
    if (!active) return;

    const dt = Math.min(deltaSec, 0.08);
    const spanX = maxX - minX;
    const spanZ = maxZ - minZ;

    if (timeCurrent <= 0.5) {
      mat.color.copy(_daySnow).lerp(_duskSnow, timeCurrent * 2);
    } else {
      mat.color.copy(_duskSnow).lerp(_nightSnow, (timeCurrent - 0.5) * 2);
    }
    mat.opacity = snowFactor * 0.88;

    const arr = posAttr.array as Float32Array;
    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      const ph = swayPhases[i];
      const spd = fallSpeeds[i];

      let x = arr[idx] + (Math.sin(elapsedSec * 0.85 + ph) * 0.55 - 0.25) * dt;
      let y = arr[idx + 1] - spd * dt;
      let z = arr[idx + 2] + Math.cos(elapsedSec * 0.72 + ph) * 0.45 * dt;

      if (y < 0.06) y += maxY;
      if (x < minX) x += spanX;
      else if (x > maxX) x -= spanX;
      if (z < minZ) z += spanZ;
      else if (z > maxZ) z -= spanZ;

      arr[idx] = x;
      arr[idx + 1] = y;
      arr[idx + 2] = z;
    }
    posAttr.needsUpdate = true;
  };

  return {
    group,
    update,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
