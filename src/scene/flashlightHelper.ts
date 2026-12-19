import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CraftsmanRig } from './constructionCrew';

export type FlashlightVariant = 'army' | 'police' | 'axis';
export type FlashlightMount = 'leftHand' | 'chest';

interface SharedFlashlightAssets {
  bodyGeo: THREE.BufferGeometry;
  beamGeo: THREE.BufferGeometry;
  bodyMat: THREE.MeshStandardMaterial;
  beamMats: Record<FlashlightVariant, THREE.MeshBasicMaterial>;
}

let _sharedAssets: SharedFlashlightAssets | null = null;

function createBeamGradientTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Top of CylinderGeometry (v=1 -> canvas y=0) is the wide far end; bottom (v=0 -> y=128) is the bright bulb apex
    const grad = ctx.createLinearGradient(0, 128, 0, 0);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.96)');
    grad.addColorStop(0.08, 'rgba(255, 252, 240, 0.62)');
    grad.addColorStop(0.32, 'rgba(255, 248, 224, 0.28)');
    grad.addColorStop(0.68, 'rgba(255, 244, 210, 0.10)');
    grad.addColorStop(1.0, 'rgba(255, 240, 200, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function getSharedFlashlightAssets(): SharedFlashlightAssets {
  if (_sharedAssets) return _sharedAssets;

  // 1. Pre-merged 3D Vintage Handheld Torch Body (barrel + flared reflector head, pointing along +Z)
  const barrel = new THREE.CylinderGeometry(0.022, 0.02, 0.19, 7);
  barrel.rotateX(Math.PI / 2);
  barrel.translate(0, 0, 0.03);
  const head = new THREE.CylinderGeometry(0.036, 0.024, 0.055, 8);
  head.rotateX(Math.PI / 2);
  head.translate(0, 0, 0.145);

  const gBarrel = barrel.index ? barrel.toNonIndexed() : barrel;
  const gHead = head.index ? head.toNonIndexed() : head;
  if (barrel !== gBarrel) barrel.dispose();
  if (head !== gHead) head.dispose();
  const bodyGeo = mergeGeometries([gBarrel, gHead], false)!;
  gBarrel.dispose();
  gHead.dispose();
  bodyGeo.computeBoundingSphere();

  // 2. Pre-merged Dual-Layer Volumetric Searchlight Beam Cone (bright core + soft wide cone = 1 draw call!)
  // CylinderGeometry(radiusTop, radiusBottom, height): top=+Y (far wide end), bottom=-Y (narrow bright bulb)
  const outerCone = new THREE.CylinderGeometry(1.16, 0.034, 5.6, 10, 1, true);
  outerCone.rotateX(Math.PI / 2); // +Y becomes +Z (far end at +Z), -Y becomes -Z (bulb at -Z)
  outerCone.translate(0, 0, 0.17 + 2.8);

  const innerCone = new THREE.CylinderGeometry(0.36, 0.024, 3.1, 8, 1, true);
  innerCone.rotateX(Math.PI / 2);
  innerCone.translate(0, 0, 0.17 + 1.55);

  const gOuter = outerCone.index ? outerCone.toNonIndexed() : outerCone;
  const gInner = innerCone.index ? innerCone.toNonIndexed() : innerCone;
  if (outerCone !== gOuter) outerCone.dispose();
  if (innerCone !== gInner) innerCone.dispose();
  const beamGeo = mergeGeometries([gOuter, gInner], false)!;
  gOuter.dispose();
  gInner.dispose();
  beamGeo.computeBoundingSphere();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x34383d,
    roughness: 0.38,
    metalness: 0.72,
  });

  const beamTex = createBeamGradientTexture();
  const makeBeamMat = (hex: number, opacity: number) =>
    new THREE.MeshBasicMaterial({
      map: beamTex,
      color: hex,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

  _sharedAssets = {
    bodyGeo,
    beamGeo,
    bodyMat,
    beamMats: {
      army: makeBeamMat(0xffe59e, 0.42),   // Warm vintage tungsten beam
      police: makeBeamMat(0xd6f0ff, 0.46), // Crisp cool-white police patrol searchlight
      axis: makeBeamMat(0xffc982, 0.36),   // Warm amber field lamp
    },
  };
  return _sharedAssets;
}

/**
 * Returns true when the Night Patrol Flashlight feature is enabled AND scene lighting is dusk/night.
 */
export function isNightFlashlightActive(timeCurrent: number, enabled: boolean): boolean {
  return enabled && timeCurrent >= 0.42;
}

/**
 * Attaches a lightweight shared-geometry 3D handheld patrol flashlight + volumetric beam to a CraftsmanRig.
 * Starts hidden (`visible = false`) and costs 0 draw calls during daytime or when toggled off.
 */
export function attachPatrolFlashlight(
  rig: CraftsmanRig,
  variant: FlashlightVariant = 'army',
  mount: FlashlightMount = 'leftHand',
): THREE.Group {
  const assets = getSharedFlashlightAssets();
  const flGroup = new THREE.Group();
  flGroup.visible = false;

  const bodyMesh = new THREE.Mesh(assets.bodyGeo, assets.bodyMat);
  const beamMesh = new THREE.Mesh(assets.beamGeo, assets.beamMats[variant]);
  flGroup.add(bodyMesh, beamMesh);

  if (mount === 'leftHand') {
    // Mounted in left hand; rotated +PI/2 around X so local +Z aligns with forearm -Y (points forward when arm raises to -1.25 rad)
    flGroup.position.set(0, -0.24, 0.04);
    flGroup.rotation.x = Math.PI * 0.48;
    rig.leftForearm.add(flGroup);
  } else {
    // Tactical clipped chest patrol lamp for banner-bearing officers / gunners whose left hand is occupied
    flGroup.position.set(-0.11, 0.36, 0.16);
    flGroup.rotation.x = 0.24; // Angled gently down toward the patrol path ahead
    rig.torso.add(flGroup);
  }

  return flGroup;
}
