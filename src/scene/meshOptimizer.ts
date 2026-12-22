import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CraftsmanRig } from './constructionCrew';

export interface MergeOptions {
  /** Objects (and their entire subtrees) to leave untouched during merging */
  skip?: Set<THREE.Object3D>;
  /** Freeze matrixAutoUpdate on the resulting merged static meshes */
  freezeMatrices?: boolean;
  /** Optional geometry tracker for proper disposal on unmount */
  trackGeo?: <T extends THREE.BufferGeometry>(g: T) => T;
  /** Pack non-dynamic flat-color opaque static meshes in the same assembly into 1 shared vertex-colored Lambert draw call (default true) */
  bakeFlatColors?: boolean;
}

const _invRootMat = new THREE.Matrix4();
const _localMat = new THREE.Matrix4();
const _bbox = new THREE.Box3();
const _bsize = new THREE.Vector3();

const SHARED_STATIC_VC_LAMBERT = new THREE.MeshLambertMaterial({
  vertexColors: true,
  name: 'StaticBatchLambertVC',
});

function isFlatBakeableStaticMat(mat: THREE.Material): mat is THREE.MeshLambertMaterial | THREE.MeshStandardMaterial {
  if (mat.userData?.dynamicMaterial || mat.userData?.keepStandard) return false;
  if (Object.prototype.hasOwnProperty.call(mat, 'onBeforeCompile')) return false;
  if (mat.transparent || mat.opacity < 0.99) return false;
  if (mat.side !== THREE.FrontSide || mat.polygonOffset) return false;
  if (mat instanceof THREE.MeshLambertMaterial) {
    if (mat.map || mat.emissiveMap || mat.alphaMap || mat.flatShading) return false;
    if (mat.emissive && mat.emissive.getHex() !== 0 && (mat.emissiveIntensity ?? 0) > 0.01) return false;
    return true;
  }
  if (mat instanceof THREE.MeshStandardMaterial && !(mat instanceof THREE.MeshPhysicalMaterial)) {
    if (mat.vertexColors) return false;
    if (mat.metalness >= 0.88 || mat.roughness <= 0.14) return false;
    if (mat.map || mat.emissiveMap || mat.alphaMap || mat.normalMap || mat.bumpMap || mat.roughnessMap || mat.metalnessMap || mat.flatShading) {
      return false;
    }
    if (mat.emissive && mat.emissive.getHex() !== 0 && (mat.emissiveIntensity ?? 0) > 0.01) return false;
    return true;
  }
  return false;
}

function isSkippedOrDescendant(obj: THREE.Object3D, stopAt: THREE.Object3D, skip?: Set<THREE.Object3D>): boolean {
  if (!skip || skip.size === 0) return false;
  let cur: THREE.Object3D | null = obj;
  while (cur && cur !== stopAt) {
    if (skip.has(cur)) return true;
    cur = cur.parent;
  }
  return false;
}

/**
 * Merges static sibling/descendant THREE.Meshes under `root` that share the exact same
 * Material (or packs non-dynamic flat-color opaque static meshes into a single shared
 * vertex-colored Lambert batch) and shadow/renderOrder flags into 1 draw call per bucket.
 */
export function mergeStaticMeshesByMaterial(root: THREE.Object3D, options: MergeOptions = {}): number {
  const { skip, freezeMatrices = false, trackGeo, bakeFlatColors = true } = options;

  root.updateMatrixWorld(true);
  _invRootMat.copy(root.matrixWorld).invert();

  interface Bucket {
    material: THREE.Material;
    isFlatVcBatch: boolean;
    castShadow: boolean;
    receiveShadow: boolean;
    renderOrder: number;
    meshes: THREE.Mesh[];
  }

  const buckets = new Map<string, Bucket>();
  const matIds = new Map<THREE.Material, number>();
  let nextMatId = 1;

  const collect = (obj: THREE.Object3D) => {
    if (obj !== root && skip?.has(obj)) return;
    if (obj !== root && !obj.visible) return;

    if (
      obj instanceof THREE.Mesh &&
      !(obj instanceof THREE.InstancedMesh) &&
      !(obj instanceof THREE.SkinnedMesh) &&
      obj.geometry instanceof THREE.BufferGeometry &&
      !Array.isArray(obj.material) &&
      obj.material
    ) {
      // Skip meshes with negative-determinant mirrored transforms to guarantee exact face winding
      _localMat.multiplyMatrices(_invRootMat, obj.matrixWorld);
      if (_localMat.determinant() > 1e-6) {
        const useVcBake = bakeFlatColors && isFlatBakeableStaticMat(obj.material);
        let key: string;
        let bucketMat: THREE.Material;
        if (useVcBake) {
          key = `VC|${obj.castShadow ? 1 : 0}|${obj.receiveShadow ? 1 : 0}|${obj.renderOrder}`;
          bucketMat = SHARED_STATIC_VC_LAMBERT;
        } else {
          let mId = matIds.get(obj.material);
          if (mId === undefined) {
            mId = nextMatId++;
            matIds.set(obj.material, mId);
          }
          key = `${mId}|${obj.castShadow ? 1 : 0}|${obj.receiveShadow ? 1 : 0}|${obj.renderOrder}`;
          bucketMat = obj.material;
        }
        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = {
            material: bucketMat,
            isFlatVcBatch: useVcBake,
            castShadow: obj.castShadow,
            receiveShadow: obj.receiveShadow,
            renderOrder: obj.renderOrder,
            meshes: [],
          };
          buckets.set(key, bucket);
        }
        bucket.meshes.push(obj);
      }
    }

    const children = obj.children;
    for (let i = 0; i < children.length; i++) {
      collect(children[i]);
    }
  };

  collect(root);

  let savedDrawCalls = 0;

  buckets.forEach((bucket) => {
    if (bucket.meshes.length < 2) return;

    const prepared: THREE.BufferGeometry[] = [];
    const attrCounts = new Map<string, { count: number; itemSize: number; normalized: boolean }>();

    for (let i = 0; i < bucket.meshes.length; i++) {
      const mesh = bucket.meshes[i];
      const src = mesh.geometry;
      if (!src.getAttribute('position')) continue;

      const clone = src.index ? src.toNonIndexed() : src.clone();
      clone.clearGroups();
      if (!clone.getAttribute('normal')) {
        clone.computeVertexNormals();
      }
      _localMat.multiplyMatrices(_invRootMat, mesh.matrixWorld);
      clone.applyMatrix4(_localMat);

      if (bucket.isFlatVcBatch) {
        const primaryMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        const srcColAttr = primaryMat?.vertexColors ? clone.getAttribute('color') : undefined;
        const vCount = clone.getAttribute('position').count;
        const colArr = new Float32Array(vCount * 3);
        const col = (primaryMat as THREE.MeshLambertMaterial).color;
        const r = col.r;
        const g = col.g;
        const b = col.b;
        if (srcColAttr) {
          for (let vi = 0; vi < vCount; vi++) {
            const o = vi * 3;
            colArr[o] = srcColAttr.getX(vi) * r;
            colArr[o + 1] = srcColAttr.getY(vi) * g;
            colArr[o + 2] = srcColAttr.getZ(vi) * b;
          }
        } else {
          for (let vi = 0; vi < vCount; vi++) {
            const o = vi * 3;
            colArr[o] = r;
            colArr[o + 1] = g;
            colArr[o + 2] = b;
          }
        }
        for (const name of Object.keys(clone.attributes)) {
          if (name !== 'position' && name !== 'normal') {
            clone.deleteAttribute(name);
          }
        }
        clone.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
      }

      for (const name of Object.keys(clone.attributes)) {
        const attr = clone.attributes[name];
        if (!attr) continue;
        const prev = attrCounts.get(name);
        if (!prev) {
          attrCounts.set(name, { count: 1, itemSize: attr.itemSize, normalized: attr.normalized });
        } else if (prev.itemSize === attr.itemSize && prev.normalized === attr.normalized) {
          prev.count += 1;
        }
      }
      prepared.push(clone);
    }

    if (prepared.length < 2) {
      for (let i = 0; i < prepared.length; i++) prepared[i].dispose();
      return;
    }

    const commonAttrs = new Set<string>();
    attrCounts.forEach((info, name) => {
      if (info.count === prepared.length) {
        commonAttrs.add(name);
      }
    });

    if (!commonAttrs.has('position')) {
      for (let i = 0; i < prepared.length; i++) prepared[i].dispose();
      return;
    }

    for (let i = 0; i < prepared.length; i++) {
      const g = prepared[i];
      for (const name of Object.keys(g.attributes)) {
        if (!commonAttrs.has(name)) {
          g.deleteAttribute(name);
        }
      }
    }

    const merged = mergeGeometries(prepared, false);
    for (let i = 0; i < prepared.length; i++) prepared[i].dispose();

    if (!merged) return;

    merged.computeBoundingSphere();
    if (trackGeo) trackGeo(merged);

    for (let i = 0; i < bucket.meshes.length; i++) {
      const m = bucket.meshes[i];
      if (m.parent) m.parent.remove(m);
    }

    const mergedMesh = new THREE.Mesh(merged, bucket.material);
    mergedMesh.castShadow = bucket.castShadow;
    mergedMesh.receiveShadow = bucket.receiveShadow;
    mergedMesh.renderOrder = bucket.renderOrder;
    if (freezeMatrices) {
      mergedMesh.matrixAutoUpdate = false;
      mergedMesh.updateMatrix();
    }
    root.add(mergedMesh);
    savedDrawCalls += bucket.meshes.length - 1;
  });

  const pruneEmpty = (obj: THREE.Object3D) => {
    for (let i = obj.children.length - 1; i >= 0; i--) {
      const ch = obj.children[i];
      if (skip?.has(ch)) continue;
      pruneEmpty(ch);
      if (
        ch.type === 'Group' &&
        ch.children.length === 0 &&
        !isSkippedOrDescendant(ch, root, skip)
      ) {
        obj.remove(ch);
      }
    }
  };
  pruneEmpty(root);

  return savedDrawCalls;
}

/**
 * Optimizes a CraftsmanRig (soldier, police officer, medic, civilian, worker) by merging
 * same-material static meshes INSIDE each articulated bone.
 */
export function optimizeCraftsmanRig(
  rig: CraftsmanRig,
  skip?: Set<THREE.Object3D>,
  trackGeo?: <T extends THREE.BufferGeometry>(g: T) => T,
): number {
  let saved = 0;

  const torsoSkip = new Set<THREE.Object3D>([rig.head, rig.leftArm, rig.rightArm]);
  const leftArmSkip = new Set<THREE.Object3D>([rig.leftForearm]);
  const rightArmSkip = new Set<THREE.Object3D>([rig.rightForearm]);
  if (skip) {
    skip.forEach((o) => {
      torsoSkip.add(o);
      leftArmSkip.add(o);
      rightArmSkip.add(o);
    });
  }

  saved += mergeStaticMeshesByMaterial(rig.head, { skip, trackGeo, bakeFlatColors: true });
  saved += mergeStaticMeshesByMaterial(rig.torso, { skip: torsoSkip, trackGeo, bakeFlatColors: true });
  saved += mergeStaticMeshesByMaterial(rig.leftArm, { skip: leftArmSkip, trackGeo, bakeFlatColors: true });
  saved += mergeStaticMeshesByMaterial(rig.rightArm, { skip: rightArmSkip, trackGeo, bakeFlatColors: true });
  saved += mergeStaticMeshesByMaterial(rig.leftForearm, { skip, trackGeo, bakeFlatColors: true });
  saved += mergeStaticMeshesByMaterial(rig.rightForearm, { skip, trackGeo, bakeFlatColors: true });
  saved += mergeStaticMeshesByMaterial(rig.leftLeg, { skip, trackGeo, bakeFlatColors: true });
  saved += mergeStaticMeshesByMaterial(rig.rightLeg, { skip, trackGeo, bakeFlatColors: true });

  return saved;
}

/**
 * One-shot post-build shadow optimization across the assembled scene.
 * Disables castShadow on small secondary props (bounding-box diagonal < minDiagonalMeters)
 * so the shadow pass renders only major buildings, walls, roofs, trees, tanks & bombers.
 */
export function optimizeSceneShadows(scene: THREE.Scene, minDiagonalMeters = 2.2): number {
  scene.updateMatrixWorld(true);
  let trimmed = 0;

  scene.traverse((obj) => {
    if (
      obj instanceof THREE.Mesh &&
      !(obj instanceof THREE.InstancedMesh) &&
      obj.castShadow &&
      obj.geometry instanceof THREE.BufferGeometry
    ) {
      if (!obj.geometry.boundingBox) {
        obj.geometry.computeBoundingBox();
      }
      if (!obj.geometry.boundingBox) return;
      _bbox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
      _bbox.getSize(_bsize);
      const diag = _bsize.length();
      if (diag < minDiagonalMeters) {
        obj.castShadow = false;
        trimmed += 1;
      }
    }
  });

  return trimmed;
}

/**
 * Post-build global material & texture optimizer + signature deduplicator:
 * 1. Configures crisp anisotropic filtering on every texture slot across all Mesh/Points/Line materials.
 * 2. Converts heavy PBR MeshStandardMaterial / MeshPhysicalMaterial instances
 *    into fast MeshLambertMaterial (matte) or lightweight MeshPhongMaterial (glossy metals/water),
 *    and downgrades dull low-shininess Phong materials to MeshLambertMaterial to cut shader switches.
 * 3. Deduplicates ALL static opaque & transparent materials by full render-state signature hash
 *    across subsystems while preserving dynamicMaterial / keepStandard / custom shader materials.
 */
export function optimizeSceneMaterials(
  scene: THREE.Scene,
  _metalEnvMap: THREE.Texture | null = null,
  maxAnisotropy = 4,
  ultraFastLambert = false,
): { converted: number; deduplicated: number; texturesConfigured: number; dispose: () => void } {
  const matCache = new Map<THREE.Material, THREE.Material>();
  const signatureCache = new Map<string, THREE.Material>();
  const created: THREE.Material[] = [];
  const configuredTexIds = new Set<string>();
  let convertedCount = 0;
  let deduplicatedCount = 0;

  const quantizeColorHex = (c: THREE.Color): string => {
    const step = ultraFastLambert ? 10 : 4;
    const r = Math.min(255, Math.round((c.r * 255) / step) * step);
    const g = Math.min(255, Math.round((c.g * 255) / step) * step);
    const b = Math.min(255, Math.round((c.b * 255) / step) * step);
    return ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
  };

  const configureTexAniso = (tex: unknown) => {
    if (!tex || !(tex instanceof THREE.Texture)) return;
    if (!configuredTexIds.has(tex.uuid)) {
      configuredTexIds.add(tex.uuid);
      tex.anisotropy = ultraFastLambert ? 1 : Math.min(Math.max(tex.anisotropy || 1, maxAnisotropy), 8);
      if (tex.generateMipmaps) {
        tex.minFilter = ultraFastLambert
          ? THREE.LinearMipmapNearestFilter
          : THREE.LinearMipmapLinearFilter;
      }
    }
  };

  const configureMaterialTextures = (mat: THREE.Material) => {
    const m = mat as unknown as Record<string, unknown>;
    configureTexAniso(m.map);
    configureTexAniso(m.emissiveMap);
    configureTexAniso(m.alphaMap);
    if (!ultraFastLambert) {
      configureTexAniso(m.specularMap);
      configureTexAniso(m.normalMap);
      configureTexAniso(m.bumpMap);
      configureTexAniso(m.roughnessMap);
      configureTexAniso(m.metalnessMap);
      configureTexAniso(m.aoMap);
    }
  };

  const isEligibleForDedup = (mat: THREE.Material): boolean => {
    if (mat.userData?.keepStandard || mat.userData?.dynamicMaterial) return false;
    if (Object.prototype.hasOwnProperty.call(mat, 'onBeforeCompile')) return false;
    if (
      (mat as { isShaderMaterial?: boolean }).isShaderMaterial ||
      (mat as { isRawShaderMaterial?: boolean }).isRawShaderMaterial
    ) {
      return false;
    }
    return true;
  };

  const convertMat = (mat: THREE.Material): THREE.Material => {
    configureMaterialTextures(mat);

    const cached = matCache.get(mat);
    if (cached) return cached;

    if (!isEligibleForDedup(mat)) {
      return mat;
    }

    if (
      mat instanceof THREE.MeshStandardMaterial ||
      mat instanceof THREE.MeshPhysicalMaterial
    ) {
      // On capable GPUs, keep genuine PBR materials that carry surface maps, metals, gloss, clearcoat, sheen, or transmission.
      const hasPbrDetail =
        !ultraFastLambert &&
        (Boolean(mat.userData?.keepChrome) ||
          Boolean(mat.normalMap) ||
          Boolean(mat.bumpMap) ||
          Boolean(mat.roughnessMap) ||
          Boolean(mat.metalnessMap) ||
          mat.metalness >= 0.35 ||
          mat.roughness <= 0.48 ||
          (mat instanceof THREE.MeshPhysicalMaterial &&
            (mat.clearcoat > 0 || mat.sheen > 0 || mat.transmission > 0)));
      if (hasPbrDetail) {
        if (_metalEnvMap && !mat.envMap && mat.metalness >= 0.35) {
          mat.envMap = _metalEnvMap;
        }
        matCache.set(mat, mat);
        return mat;
      }

      // On ultra-low GPUs, keep Phong strictly for keepChrome hero weapons; downgrade plain matte Standard mats to Lambert.
      const isGlossyOrMetal =
        Boolean(mat.userData?.keepChrome) ||
        (!ultraFastLambert && mat.metalness >= 0.9 && mat.roughness <= 0.14);
      const specAmt = isGlossyOrMetal
        ? Number(
            THREE.MathUtils.clamp(0.28 + mat.metalness * 0.45 + (1 - mat.roughness) * 0.2, 0.28, 0.9).toFixed(1),
          )
        : 0;
      const shininess = isGlossyOrMetal
        ? Math.round(THREE.MathUtils.clamp((1 - mat.roughness) * 84 + 26, 26, 110))
        : 0;

      const sig = [
        isGlossyOrMetal ? 'P' : 'L',
        isGlossyOrMetal ? mat.color.getHexString() : quantizeColorHex(mat.color),
        quantizeColorHex(mat.emissive),
        (Math.round(mat.emissiveIntensity * 10) / 10).toFixed(1),
        isGlossyOrMetal ? new THREE.Color().setScalar(specAmt).getHexString() : '0',
        shininess,
        mat.map?.uuid ?? '-',
        mat.emissiveMap?.uuid ?? '-',
        mat.alphaMap?.uuid ?? '-',
        mat.side,
        mat.transparent ? 1 : 0,
        (Math.round(mat.opacity * 20) / 20).toFixed(2),
        mat.blending,
        (Math.round(mat.alphaTest * 20) / 20).toFixed(2),
        mat.depthWrite ? 1 : 0,
        mat.depthTest ? 1 : 0,
        mat.vertexColors ? 1 : 0,
        mat.fog ? 1 : 0,
        mat.flatShading ? 1 : 0,
        mat.premultipliedAlpha ? 1 : 0,
        mat.toneMapped ? 1 : 0,
        mat.polygonOffset ? `${mat.polygonOffsetFactor}:${mat.polygonOffsetUnits}` : '0',
      ].join('|');

      const bySig = signatureCache.get(sig);
      if (bySig) {
        matCache.set(mat, bySig);
        deduplicatedCount += 1;
        return bySig;
      }

      let fastMat: THREE.Material;
      if (isGlossyOrMetal) {
        const phong = new THREE.MeshPhongMaterial({
          color: mat.color.clone(),
          map: mat.map,
          emissive: mat.emissive.clone(),
          emissiveMap: mat.emissiveMap,
          alphaMap: mat.alphaMap,
          emissiveIntensity: mat.emissiveIntensity,
          specular: new THREE.Color().setScalar(specAmt),
          shininess,
          side: mat.side,
          transparent: mat.transparent,
          opacity: mat.opacity,
          blending: mat.blending,
          alphaTest: mat.alphaTest,
          depthWrite: mat.depthWrite,
          depthTest: mat.depthTest,
          vertexColors: mat.vertexColors,
          fog: mat.fog,
          flatShading: mat.flatShading,
          premultipliedAlpha: mat.premultipliedAlpha,
          toneMapped: mat.toneMapped,
          polygonOffset: mat.polygonOffset,
          polygonOffsetFactor: mat.polygonOffsetFactor,
          polygonOffsetUnits: mat.polygonOffsetUnits,
        });
        phong.name = mat.name;
        fastMat = phong;
      } else {
        const lambert = new THREE.MeshLambertMaterial({
          color: mat.color.clone(),
          map: mat.map,
          emissive: mat.emissive.clone(),
          emissiveMap: mat.emissiveMap,
          alphaMap: mat.alphaMap,
          emissiveIntensity: mat.emissiveIntensity,
          side: mat.side,
          transparent: mat.transparent,
          opacity: mat.opacity,
          blending: mat.blending,
          alphaTest: mat.alphaTest,
          depthWrite: mat.depthWrite,
          depthTest: mat.depthTest,
          vertexColors: mat.vertexColors,
          fog: mat.fog,
          flatShading: mat.flatShading,
          premultipliedAlpha: mat.premultipliedAlpha,
          toneMapped: mat.toneMapped,
          polygonOffset: mat.polygonOffset,
          polygonOffsetFactor: mat.polygonOffsetFactor,
          polygonOffsetUnits: mat.polygonOffsetUnits,
        });
        lambert.name = mat.name;
        if (ultraFastLambert) {
          lambert.dithering = false;
          lambert.precision = 'mediump';
        }
        fastMat = lambert;
      }

      convertedCount += 1;
      matCache.set(mat, fastMat);
      signatureCache.set(sig, fastMat);
      created.push(fastMat);
      return fastMat;
    }

    // Preserve Phong specular highlights (lacquer, glazed ceramic, wet stone, bronze, steel, gun finishes) on normal GPUs.
    if (
      mat instanceof THREE.MeshPhongMaterial &&
      !mat.userData?.keepChrome &&
      (ultraFastLambert ||
        (!mat.specularMap && !mat.bumpMap && !mat.normalMap && !mat.transparent && mat.shininess < 28))
    ) {
      const sig = [
        'L',
        quantizeColorHex(mat.color),
        quantizeColorHex(mat.emissive),
        (Math.round(mat.emissiveIntensity * 10) / 10).toFixed(1),
        '0',
        0,
        mat.map?.uuid ?? '-',
        mat.emissiveMap?.uuid ?? '-',
        mat.alphaMap?.uuid ?? '-',
        mat.side,
        mat.transparent ? 1 : 0,
        (Math.round(mat.opacity * 20) / 20).toFixed(2),
        mat.blending,
        (Math.round(mat.alphaTest * 20) / 20).toFixed(2),
        mat.depthWrite ? 1 : 0,
        mat.depthTest ? 1 : 0,
        mat.vertexColors ? 1 : 0,
        mat.fog ? 1 : 0,
        mat.flatShading ? 1 : 0,
        mat.premultipliedAlpha ? 1 : 0,
        mat.toneMapped ? 1 : 0,
        mat.polygonOffset ? `${mat.polygonOffsetFactor}:${mat.polygonOffsetUnits}` : '0',
      ].join('|');

      const bySig = signatureCache.get(sig);
      if (bySig) {
        matCache.set(mat, bySig);
        deduplicatedCount += 1;
        return bySig;
      }

      const lambert = new THREE.MeshLambertMaterial({
        color: mat.color.clone(),
        map: mat.map,
        emissive: mat.emissive.clone(),
        emissiveMap: mat.emissiveMap,
        alphaMap: mat.alphaMap,
        emissiveIntensity: mat.emissiveIntensity,
        side: mat.side,
        transparent: mat.transparent,
        opacity: mat.opacity,
        blending: mat.blending,
        alphaTest: mat.alphaTest,
        depthWrite: mat.depthWrite,
        depthTest: mat.depthTest,
        vertexColors: mat.vertexColors,
        fog: mat.fog,
        flatShading: mat.flatShading,
        premultipliedAlpha: mat.premultipliedAlpha,
        toneMapped: mat.toneMapped,
        polygonOffset: mat.polygonOffset,
        polygonOffsetFactor: mat.polygonOffsetFactor,
        polygonOffsetUnits: mat.polygonOffsetUnits,
      });
      lambert.name = mat.name;
      if (ultraFastLambert) {
        lambert.dithering = false;
        lambert.precision = 'mediump';
      }
      convertedCount += 1;
      matCache.set(mat, lambert);
      signatureCache.set(sig, lambert);
      created.push(lambert);
      return lambert;
    }

    if (
      mat instanceof THREE.MeshLambertMaterial ||
      mat instanceof THREE.MeshPhongMaterial ||
      mat instanceof THREE.MeshBasicMaterial
    ) {
      const kind =
        mat instanceof THREE.MeshPhongMaterial ? 'P' : mat instanceof THREE.MeshBasicMaterial ? 'B' : 'L';
      const emissiveHex = 'emissive' in mat && mat.emissive ? mat.emissive.getHexString() : '000000';
      const emissiveInt = 'emissiveIntensity' in mat ? (mat.emissiveIntensity ?? 1).toFixed(2) : '0.00';
      const emissiveMapId = 'emissiveMap' in mat && mat.emissiveMap ? mat.emissiveMap.uuid : '-';
      const bumpMapId = mat instanceof THREE.MeshPhongMaterial && mat.bumpMap ? mat.bumpMap.uuid : '-';
      const normalMapId = mat instanceof THREE.MeshPhongMaterial && mat.normalMap ? mat.normalMap.uuid : '-';
      const specHex = mat instanceof THREE.MeshPhongMaterial ? mat.specular.getHexString() : '0';
      const shininess = mat instanceof THREE.MeshPhongMaterial ? Math.round(mat.shininess) : 0;
      const flatShading = 'flatShading' in mat && mat.flatShading ? 1 : 0;

      const sig = [
        kind,
        kind === 'P' ? mat.color.getHexString() : quantizeColorHex(mat.color),
        kind === 'P' ? emissiveHex : quantizeColorHex('emissive' in mat && mat.emissive ? mat.emissive : new THREE.Color(0)),
        emissiveInt,
        specHex,
        shininess,
        mat.map?.uuid ?? '-',
        emissiveMapId,
        mat.alphaMap?.uuid ?? '-',
        bumpMapId,
        normalMapId,
        mat.side,
        mat.transparent ? 1 : 0,
        (Math.round(mat.opacity * 20) / 20).toFixed(2),
        mat.blending,
        (Math.round(mat.alphaTest * 20) / 20).toFixed(2),
        mat.depthWrite ? 1 : 0,
        mat.depthTest ? 1 : 0,
        mat.vertexColors ? 1 : 0,
        mat.fog ? 1 : 0,
        flatShading,
        mat.premultipliedAlpha ? 1 : 0,
        mat.toneMapped ? 1 : 0,
        mat.polygonOffset ? `${mat.polygonOffsetFactor}:${mat.polygonOffsetUnits}` : '0',
      ].join('|');

      const bySig = signatureCache.get(sig);
      if (bySig) {
        matCache.set(mat, bySig);
        if (bySig !== mat) {
          deduplicatedCount += 1;
        }
        return bySig;
      }

      if (ultraFastLambert) {
        mat.dithering = false;
        if (mat instanceof THREE.MeshLambertMaterial || mat instanceof THREE.MeshBasicMaterial) {
          mat.precision = 'mediump';
        }
      }
      signatureCache.set(sig, mat);
      matCache.set(mat, mat);
      return mat;
    }

    return mat;
  };

  scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (Array.isArray(obj.material)) {
        let changed = false;
        const next = obj.material.map((m) => {
          const c = convertMat(m);
          if (c !== m) changed = true;
          return c;
        });
        if (changed) obj.material = next;
      } else if (obj.material) {
        const c = convertMat(obj.material);
        if (c !== obj.material) {
          obj.material = c;
        }
      }
    } else if (obj instanceof THREE.Points || obj instanceof THREE.Line) {
      if (Array.isArray(obj.material)) {
        for (let i = 0; i < obj.material.length; i++) {
          configureMaterialTextures(obj.material[i]);
        }
      } else if (obj.material) {
        configureMaterialTextures(obj.material);
      }
    }
  });

  return {
    converted: convertedCount,
    deduplicated: deduplicatedCount,
    texturesConfigured: configuredTexIds.size,
    dispose: () => {
      for (let i = 0; i < created.length; i++) {
        created[i].dispose();
      }
    },
  };
}

export interface SoldierBatchHandle {
  sync: () => void;
  instanceCount: number;
  geometryCount: number;
  dispose: () => void;
}

const _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
_zeroMat.setPosition(0, -200, 0);

const round3 = (n: number): number => {
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) ? 0 : r;
};

function computeGeometryContentSig(geo: THREE.BufferGeometry): string {
  const pos = geo.getAttribute('position');
  if (!pos) return 'empty';
  const vCount = pos.count;
  const iCount = geo.index ? geo.index.count : 0;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const norm = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');
  const colAttr = geo.getAttribute('color');

  let sample = '';
  const steps = Math.min(5, vCount);
  for (let s = 0; s < steps; s++) {
    const vi = steps === 1 ? 0 : Math.floor((s * (vCount - 1)) / (steps - 1));
    sample += `|${round3(pos.getX(vi))},${round3(pos.getY(vi))},${round3(pos.getZ(vi))}`;
    if (norm) {
      sample += `,${round3(norm.getX(vi))},${round3(norm.getY(vi))},${round3(norm.getZ(vi))}`;
    }
    if (uv) {
      sample += `,${round3(uv.getX(vi))},${round3(uv.getY(vi))}`;
    }
    if (colAttr) {
      sample += `,${round3(colAttr.getX(vi))},${round3(colAttr.getY(vi))},${round3(colAttr.getZ(vi))}`;
    }
  }

  return `${geo.type}|${vCount}|${iCount}|${norm ? 1 : 0}|${uv ? 1 : 0}|${colAttr ? 1 : 0}|${round3(bb.min.x)},${round3(bb.min.y)},${round3(bb.min.z)}|${round3(bb.max.x)},${round3(bb.max.y)},${round3(bb.max.z)}${sample}`;
}

function isBatchableSoldierMesh(m: THREE.Object3D): m is THREE.Mesh {
  if (!(m instanceof THREE.Mesh)) return false;
  if (m instanceof THREE.InstancedMesh || m instanceof THREE.SkinnedMesh || m instanceof THREE.BatchedMesh) {
    return false;
  }
  if (m.children.length > 0) return false;
  if (!m.visible) return false;
  if (Array.isArray(m.material) || !m.material) return false;
  if (!(m.geometry instanceof THREE.BufferGeometry) || !m.geometry.getAttribute('position')) return false;
  const mat = m.material;
  if (mat.userData?.dynamicMaterial || mat.userData?.keepStandard) return false;
  if (
    !(mat instanceof THREE.MeshLambertMaterial) &&
    !(mat instanceof THREE.MeshPhongMaterial) &&
    !(mat instanceof THREE.MeshStandardMaterial) &&
    !(mat instanceof THREE.MeshPhysicalMaterial)
  ) {
    return false;
  }
  if (mat.transparent || mat.opacity < 0.99) return false;
  if (mat.map || mat.alphaMap || mat.emissiveMap) return false;
  if (mat.side !== THREE.FrontSide) return false;
  if (mat.vertexColors && !m.geometry.getAttribute('color')) return false;
  if ('emissive' in mat && mat.emissive && mat.emissive.getHex() !== 0 && (mat.emissiveIntensity ?? 0) > 0.01) {
    return false;
  }
  m.updateMatrix();
  if (m.matrix.determinant() <= 1e-6) return false;
  return true;
}

function isBatchableLeafPoolMesh(m: THREE.Object3D): m is THREE.Mesh {
  if (!(m instanceof THREE.Mesh)) return false;
  if (m instanceof THREE.InstancedMesh || m instanceof THREE.SkinnedMesh || m instanceof THREE.BatchedMesh) {
    return false;
  }
  if (m.children.length > 0) return false;
  if (!m.visible) return false;
  if (Array.isArray(m.material) || !m.material) return false;
  if (!(m.geometry instanceof THREE.BufferGeometry) || !m.geometry.getAttribute('position')) return false;
  const mat = m.material;
  if (mat.userData?.dynamicMaterial || mat.userData?.keepStandard) return false;
  if (
    !(mat instanceof THREE.MeshLambertMaterial) &&
    !(mat instanceof THREE.MeshPhongMaterial) &&
    !(mat instanceof THREE.MeshBasicMaterial) &&
    !(mat instanceof THREE.MeshStandardMaterial) &&
    !(mat instanceof THREE.MeshPhysicalMaterial)
  ) {
    return false;
  }
  if (mat.transparent || mat.opacity < 0.99) return false;
  m.updateMatrix();
  if (m.matrix.determinant() <= 1e-6) return false;
  return true;
}

function buildVertexColoredNonIndexed(mesh: THREE.Mesh): THREE.BufferGeometry {
  const src = mesh.geometry;
  const g = src.index ? src.toNonIndexed() : src.clone();
  g.clearGroups();
  if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }
  g.applyMatrix4(mesh.matrix);

  const mat = mesh.material as THREE.MeshLambertMaterial | THREE.MeshPhongMaterial | THREE.MeshStandardMaterial;
  const srcCol = mat.vertexColors ? g.getAttribute('color') : undefined;
  const pos = g.getAttribute('position');
  const vertCount = pos.count;
  const colors = new Float32Array(vertCount * 3);
  const r = mat.color.r;
  const gr = mat.color.g;
  const b = mat.color.b;
  if (srcCol) {
    for (let i = 0; i < vertCount; i++) {
      const o = i * 3;
      colors[o] = srcCol.getX(i) * r;
      colors[o + 1] = srcCol.getY(i) * gr;
      colors[o + 2] = srcCol.getZ(i) * b;
    }
  } else {
    for (let i = 0; i < vertCount; i++) {
      const o = i * 3;
      colors[o] = r;
      colors[o + 1] = gr;
      colors[o + 2] = b;
    }
  }

  for (const attrName of Object.keys(g.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal') {
      g.deleteAttribute(attrName);
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/**
 * Packs CraftsmanRig soldier/NPC/enemy bones & accessories into compact hardware
 * THREE.InstancedMesh pools (Pool A: vertex-colored solid limbs keyed by structural
 * geometry content hash; Pool B: opaque textured/DoubleSide emblems & flags hidden
 * via camera layer 31; Pool C: ground contact shadows) with zero-GC pose dirty-checking.
 */
export function createSoldierBatchRenderer(
  scene: THREE.Scene,
  camera?: THREE.Camera,
): SoldierBatchHandle {
  const rigRoots: THREE.Object3D[] = [];
  scene.traverse((obj) => {
    if (obj.userData?.isCraftsmanRig === true) {
      rigRoots.push(obj);
    }
  });

  const geoSigCache = new Map<string, string>();
  const getGeoSig = (geo: THREE.BufferGeometry): string => {
    let sig = geoSigCache.get(geo.uuid);
    if (!sig) {
      sig = computeGeometryContentSig(geo);
      geoSigCache.set(geo.uuid, sig);
    }
    return sig;
  };

  interface PendingSolidBatch {
    rigIdx: number;
    node: THREE.Object3D;
    meshes: THREE.Mesh[];
    signature: string;
  }

  interface PendingLeafMesh {
    rigIdx: number;
    mesh: THREE.Mesh;
    signature: string;
  }

  interface SolidBinding {
    node: THREE.Object3D;
    nodeLocalIdx: number;
    batchId: number;
    wasVisible: boolean;
  }

  interface LeafBinding {
    mesh: THREE.Mesh;
    nodeLocalIdx: number;
    instIdx: number;
    slot: number;
    wasVisible: boolean;
  }

  interface RigEntry {
    root: THREE.Object3D;
    rootParent: THREE.Object3D | null;
    rootAncIdx: number;
    trackedNodes: THREE.Object3D[];
    nodePos: THREE.Vector3[];
    nodeRot: Array<{ _x: number; _y: number; _z: number }>;
    nodeScl: THREE.Vector3[];
    nodeMatEl: number[][];
    parentLocalIdx: Int16Array;
    poseSnapshot: Float64Array;
    effVis: Uint8Array;
    worldDirty: Uint8Array;
    initialized: boolean;
    shadowNode: THREE.Object3D | null;
    shadowLocalIdx: number;
    shadowIdx: number;
    shadowWasVisible: boolean;
    wasVisible: boolean;
    solidBindings: SolidBinding[];
    leafBindings: LeafBinding[];
  }

  const rigEntries: RigEntry[] = [];
  const seenAncestors = new Set<THREE.Object3D>();
  const uniqueAncestorsTopDown: THREE.Object3D[] = [];
  const solidBySig = new Map<string, PendingSolidBatch[]>();
  const solidSourceBySig = new Map<string, THREE.Mesh[]>();
  const leafBySig = new Map<string, PendingLeafMesh[]>();

  let sharedShadowGeo: THREE.BufferGeometry | null = null;
  let sharedShadowMat: THREE.Material | null = null;
  const shadowSwapList: Array<{ rigIdx: number; csMesh: THREE.Mesh }> = [];

  for (let r = 0; r < rigRoots.length; r++) {
    const root = rigRoots[r];
    const rigIdx = rigEntries.length;

    const ancestors: THREE.Object3D[] = [];
    let anc = root.parent;
    while (anc && anc !== scene) {
      ancestors.push(anc);
      anc = anc.parent;
    }
    for (let a = ancestors.length - 1; a >= 0; a--) {
      const aNode = ancestors[a];
      if (!seenAncestors.has(aNode)) {
        seenAncestors.add(aNode);
        uniqueAncestorsTopDown.push(aNode);
      }
    }

    rigEntries.push({
      root,
      rootParent: root.parent,
      rootAncIdx: -1,
      trackedNodes: [],
      nodePos: [],
      nodeRot: [],
      nodeScl: [],
      nodeMatEl: [],
      parentLocalIdx: new Int16Array(0),
      poseSnapshot: new Float64Array(0),
      effVis: new Uint8Array(0),
      worldDirty: new Uint8Array(0),
      initialized: false,
      shadowNode: null,
      shadowLocalIdx: -1,
      shadowIdx: -1,
      shadowWasVisible: true,
      wasVisible: true,
      solidBindings: [],
      leafBindings: [],
    });

    const firstChild = root.children[0];
    let hasContactShadow = false;
    if (
      firstChild instanceof THREE.Mesh &&
      firstChild.geometry instanceof THREE.BufferGeometry &&
      !Array.isArray(firstChild.material) &&
      firstChild.material?.transparent &&
      firstChild.geometry.type === 'PlaneGeometry'
    ) {
      if (!sharedShadowGeo) {
        sharedShadowGeo = firstChild.geometry;
        sharedShadowMat = firstChild.material;
      }
      if (firstChild.geometry === sharedShadowGeo && firstChild.material === sharedShadowMat) {
        shadowSwapList.push({ rigIdx, csMesh: firstChild });
        hasContactShadow = true;
      }
    }

    const walkNode = (node: THREE.Object3D) => {
      if (node instanceof THREE.Mesh) return;
      const eligibleSolid: THREE.Mesh[] = [];
      for (let i = 0; i < node.children.length; i++) {
        const ch = node.children[i];
        if (hasContactShadow && ch === firstChild) continue;
        if (isBatchableSoldierMesh(ch)) {
          eligibleSolid.push(ch);
        } else if (isBatchableLeafPoolMesh(ch)) {
          const mat = ch.material as THREE.Material;
          const leafSig = `${getGeoSig(ch.geometry)}|${mat.uuid}`;
          let arr = leafBySig.get(leafSig);
          if (!arr) {
            arr = [];
            leafBySig.set(leafSig, arr);
          }
          arr.push({ rigIdx, mesh: ch, signature: leafSig });
        } else {
          walkNode(ch);
        }
      }

      if (eligibleSolid.length > 0) {
        const parts: string[] = [];
        for (let i = 0; i < eligibleSolid.length; i++) {
          const m = eligibleSolid[i];
          const mat = m.material as THREE.MeshLambertMaterial;
          const e = m.matrix.elements;
          parts.push(
            `${getGeoSig(m.geometry)}:${mat.color.getHexString()}:${round3(e[0])},${round3(e[1])},${round3(e[2])},${round3(e[4])},${round3(e[5])},${round3(e[6])},${round3(e[8])},${round3(e[9])},${round3(e[10])},${round3(e[12])},${round3(e[13])},${round3(e[14])}`,
          );
        }
        const signature = parts.join('|');
        let list = solidBySig.get(signature);
        if (!list) {
          list = [];
          solidBySig.set(signature, list);
          solidSourceBySig.set(signature, eligibleSolid);
        }
        list.push({ rigIdx, node, meshes: eligibleSolid, signature });
      }
    };

    walkNode(root);
  }

  const instMeshes: THREE.InstancedMesh[] = [];
  const createdGeos: THREE.BufferGeometry[] = [];
  const batchMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    name: 'SoldierBatchLambert',
  });

  let totalInstanceCount = 0;
  let uniqueGeoCount = 0;

  // Pool A: Prepare combined geometries & pack ALL solid soldier geometries into 1 THREE.BatchedMesh
  interface PreparedSolidBucket {
    combined: THREE.BufferGeometry;
    items: PendingSolidBatch[];
  }
  const solidBuckets: PreparedSolidBucket[] = [];
  let totalSolidSlots = 0;
  let totalSolidVerts = 0;

  solidBySig.forEach((items, sig) => {
    const srcMeshes = solidSourceBySig.get(sig);
    if (!srcMeshes || srcMeshes.length === 0) return;

    let combined: THREE.BufferGeometry | null = null;
    if (srcMeshes.length === 1) {
      combined = buildVertexColoredNonIndexed(srcMeshes[0]);
    } else {
      const geos = srcMeshes.map((m) => buildVertexColoredNonIndexed(m));
      combined = mergeGeometries(geos, false);
      for (let k = 0; k < geos.length; k++) geos[k].dispose();
    }
    if (!combined) return;
    combined.computeBoundingSphere();
    createdGeos.push(combined);

    const posAttr = combined.getAttribute('position');
    if (!posAttr || posAttr.count <= 0) return;
    solidBuckets.push({ combined, items });
    totalSolidSlots += items.length;
    totalSolidVerts += posAttr.count;
    uniqueGeoCount += 1;
    totalInstanceCount += items.length;
  });

  let solidBatchedMesh: THREE.BatchedMesh | null = null;
  if (totalSolidSlots > 0 && totalSolidVerts > 0) {
    solidBatchedMesh = new THREE.BatchedMesh(
      totalSolidSlots,
      totalSolidVerts,
      0,
      batchMat,
    );
    solidBatchedMesh.name = 'SoldierSolidBatchedMesh';
    solidBatchedMesh.frustumCulled = false;
    solidBatchedMesh.perObjectFrustumCulled = false;
    solidBatchedMesh.sortObjects = false;
    solidBatchedMesh.castShadow = false;
    solidBatchedMesh.receiveShadow = false;

    for (let b = 0; b < solidBuckets.length; b++) {
      const { combined, items } = solidBuckets[b];
      const geoId = solidBatchedMesh.addGeometry(combined);
      for (let slot = 0; slot < items.length; slot++) {
        const pb = items[slot];
        for (let k = 0; k < pb.meshes.length; k++) {
          pb.node.remove(pb.meshes[k]);
        }
        const batchId = solidBatchedMesh.addInstance(geoId);
        rigEntries[pb.rigIdx].solidBindings.push({
          node: pb.node,
          nodeLocalIdx: -1,
          batchId,
          wasVisible: true,
        });
      }
    }
    scene.add(solidBatchedMesh);
  }

  // Pool B: Create 1 hardware InstancedMesh per repeated textured / DoubleSide leaf accessory
  // Leave original leaf meshes attached to bones and hide from camera layer 0 via layer 31.
  leafBySig.forEach((items) => {
    if (items.length < 2) return;
    const sample = items[0].mesh;
    const instIdx = instMeshes.length;
    const inst = new THREE.InstancedMesh(sample.geometry, sample.material, items.length);
    inst.name = `SoldierLeafInst_${instIdx}`;
    inst.frustumCulled = false;
    inst.castShadow = false;
    inst.receiveShadow = false;
    instMeshes.push(inst);
    scene.add(inst);

    uniqueGeoCount += 1;
    totalInstanceCount += items.length;

    for (let slot = 0; slot < items.length; slot++) {
      const item = items[slot];
      item.mesh.layers.set(31);
      rigEntries[item.rigIdx].leafBindings.push({
        mesh: item.mesh,
        nodeLocalIdx: -1,
        instIdx,
        slot,
        wasVisible: true,
      });
    }
  });

  // Pool C: Batch all CraftsmanRig contact shadows into 1 single InstancedMesh
  let shadowInst: THREE.InstancedMesh | null = null;
  if (shadowSwapList.length > 0 && sharedShadowGeo && sharedShadowMat) {
    shadowInst = new THREE.InstancedMesh(sharedShadowGeo, sharedShadowMat, shadowSwapList.length);
    shadowInst.name = 'SoldierContactShadowBatch';
    shadowInst.frustumCulled = false;
    for (let i = 0; i < shadowSwapList.length; i++) {
      const { rigIdx, csMesh } = shadowSwapList[i];
      const root = rigEntries[rigIdx].root;
      const dummy = new THREE.Object3D();
      dummy.position.copy(csMesh.position);
      dummy.rotation.copy(csMesh.rotation);
      dummy.scale.copy(csMesh.scale);
      dummy.visible = csMesh.visible;
      csMesh.parent = null;
      dummy.parent = root;
      root.children[0] = dummy;

      rigEntries[rigIdx].shadowNode = dummy;
      rigEntries[rigIdx].shadowIdx = i;
      rigEntries[rigIdx].shadowWasVisible = true;
    }
    scene.add(shadowInst);
  }

  // Index unique ancestors top-down for flat O(1) incremental parent updates
  const ancCount = uniqueAncestorsTopDown.length;
  const ancIndexMap = new Map<THREE.Object3D, number>();
  for (let a = 0; a < ancCount; a++) {
    ancIndexMap.set(uniqueAncestorsTopDown[a], a);
  }
  const ancParentIdx = new Int16Array(ancCount);
  for (let a = 0; a < ancCount; a++) {
    const p = uniqueAncestorsTopDown[a].parent;
    const pIdx = p ? ancIndexMap.get(p) : undefined;
    ancParentIdx[a] = pIdx !== undefined ? pIdx : -1;
  }
  const ancSnapshot = new Float64Array(ancCount * 10);
  const ancEffVis = new Uint8Array(ancCount);
  const ancDirty = new Uint8Array(ancCount);
  const ancIsIdentity = new Uint8Array(ancCount);
  let ancInitialized = false;
  let sceneIsIdentity = 1;
  const sceneSnapshot = new Float64Array(10);

  // Build topological pre-order node table per rig including ALL non-batched child anchors/muzzles/flashlights/weapons
  for (let r = 0; r < rigEntries.length; r++) {
    const entry = rigEntries[r];
    entry.rootAncIdx = entry.rootParent ? (ancIndexMap.get(entry.rootParent) ?? -1) : -1;

    const nodes: THREE.Object3D[] = [];
    const nodePos: THREE.Vector3[] = [];
    const nodeRot: Array<{ _x: number; _y: number; _z: number }> = [];
    const nodeScl: THREE.Vector3[] = [];
    const nodeMatEl: number[][] = [];
    const parents: number[] = [];
    const nodeIdxMap = new Map<THREE.Object3D, number>();

    const collectPreOrder = (obj: THREE.Object3D, parentIdx: number) => {
      const myIdx = nodes.length;
      nodes.push(obj);
      nodePos.push(obj.position);
      nodeRot.push(obj.rotation as unknown as { _x: number; _y: number; _z: number });
      nodeScl.push(obj.scale);
      nodeMatEl.push(obj.matrix.elements);
      parents.push(parentIdx);
      nodeIdxMap.set(obj, myIdx);
      const children = obj.children;
      for (let i = 0; i < children.length; i++) {
        collectPreOrder(children[i], myIdx);
      }
    };
    collectPreOrder(entry.root, -1);

    entry.trackedNodes = nodes;
    entry.nodePos = nodePos;
    entry.nodeRot = nodeRot;
    entry.nodeScl = nodeScl;
    entry.nodeMatEl = nodeMatEl;
    entry.parentLocalIdx = Int16Array.from(parents);
    entry.poseSnapshot = new Float64Array(nodes.length * 10);
    entry.effVis = new Uint8Array(nodes.length);
    entry.worldDirty = new Uint8Array(nodes.length);

    for (let b = 0; b < entry.solidBindings.length; b++) {
      entry.solidBindings[b].nodeLocalIdx = nodeIdxMap.get(entry.solidBindings[b].node) ?? 0;
    }
    for (let l = 0; l < entry.leafBindings.length; l++) {
      entry.leafBindings[l].nodeLocalIdx = nodeIdxMap.get(entry.leafBindings[l].mesh) ?? 0;
    }
    if (entry.shadowNode) {
      entry.shadowLocalIdx = nodeIdxMap.get(entry.shadowNode) ?? -1;
    }
  }

  const instDirtyFlags = new Uint8Array(instMeshes.length);
  let syncFrame = 0;

  const sync = () => {
    const curFrame = syncFrame++;
    const hasCam = camera !== undefined;
    const camX = hasCam ? camera!.position.x : 0;
    const camZ = hasCam ? camera!.position.z : 0;
    let shadowDirty = false;
    instDirtyFlags.fill(0);

    // 1. Incrementally update scene & unique ancestor chain top-down
    const sceneVis = scene.visible ? 1 : 0;
    const spx = scene.position.x;
    const spy = scene.position.y;
    const spz = scene.position.z;
    const srx = scene.rotation.x;
    const sry = scene.rotation.y;
    const srz = scene.rotation.z;
    const ssx = scene.scale.x;
    const ssy = scene.scale.y;
    const ssz = scene.scale.z;
    const sceneTrsChanged =
      !ancInitialized ||
      sceneSnapshot[1] !== spx ||
      sceneSnapshot[2] !== spy ||
      sceneSnapshot[3] !== spz ||
      sceneSnapshot[4] !== srx ||
      sceneSnapshot[5] !== sry ||
      sceneSnapshot[6] !== srz ||
      sceneSnapshot[7] !== ssx ||
      sceneSnapshot[8] !== ssy ||
      sceneSnapshot[9] !== ssz;
    if (sceneTrsChanged || sceneSnapshot[0] !== sceneVis) {
      sceneSnapshot[0] = sceneVis;
      sceneSnapshot[1] = spx;
      sceneSnapshot[2] = spy;
      sceneSnapshot[3] = spz;
      sceneSnapshot[4] = srx;
      sceneSnapshot[5] = sry;
      sceneSnapshot[6] = srz;
      sceneSnapshot[7] = ssx;
      sceneSnapshot[8] = ssy;
      sceneSnapshot[9] = ssz;
      if (sceneTrsChanged && scene.matrixAutoUpdate) scene.updateMatrix();
      scene.matrixWorld.copy(scene.matrix);
      sceneIsIdentity =
        spx === 0 &&
        spy === 0 &&
        spz === 0 &&
        srx === 0 &&
        sry === 0 &&
        srz === 0 &&
        ssx === 1 &&
        ssy === 1 &&
        ssz === 1
          ? 1
          : 0;
    }

    for (let a = 0; a < ancCount; a++) {
      const anc = uniqueAncestorsTopDown[a];
      const pIdx = ancParentIdx[a];
      const pVis = pIdx >= 0 ? ancEffVis[pIdx] : sceneVis;
      const eVis = pVis && anc.visible ? 1 : 0;
      const o = a * 10;
      ancEffVis[a] = eVis;

      if (!eVis) {
        ancSnapshot[o] = 0;
        ancDirty[a] = 0;
        continue;
      }

      const px = anc.position.x;
      const py = anc.position.y;
      const pz = anc.position.z;
      const rx = anc.rotation.x;
      const ry = anc.rotation.y;
      const rz = anc.rotation.z;
      const sx = anc.scale.x;
      const sy = anc.scale.y;
      const sz = anc.scale.z;
      const becameVis = !ancInitialized || ancSnapshot[o] === 0;
      const trsChanged =
        becameVis ||
        ancSnapshot[o + 1] !== px ||
        ancSnapshot[o + 2] !== py ||
        ancSnapshot[o + 3] !== pz ||
        ancSnapshot[o + 4] !== rx ||
        ancSnapshot[o + 5] !== ry ||
        ancSnapshot[o + 6] !== rz ||
        ancSnapshot[o + 7] !== sx ||
        ancSnapshot[o + 8] !== sy ||
        ancSnapshot[o + 9] !== sz;
      const parentDirty = pIdx >= 0 ? ancDirty[pIdx] : sceneTrsChanged ? 1 : 0;
      if (trsChanged || parentDirty) {
        ancSnapshot[o] = 1;
        ancSnapshot[o + 1] = px;
        ancSnapshot[o + 2] = py;
        ancSnapshot[o + 3] = pz;
        ancSnapshot[o + 4] = rx;
        ancSnapshot[o + 5] = ry;
        ancSnapshot[o + 6] = rz;
        ancSnapshot[o + 7] = sx;
        ancSnapshot[o + 8] = sy;
        ancSnapshot[o + 9] = sz;
        if (trsChanged && anc.matrixAutoUpdate) anc.updateMatrix();
        const pIdent = pIdx >= 0 ? ancIsIdentity[pIdx] : sceneIsIdentity;
        const selfIdent =
          px === 0 && py === 0 && pz === 0 && rx === 0 && ry === 0 && rz === 0 && sx === 1 && sy === 1 && sz === 1
            ? 1
            : 0;
        if (pIdent) {
          anc.matrixWorld.copy(anc.matrix);
        } else {
          const pMat = pIdx >= 0 ? uniqueAncestorsTopDown[pIdx].matrixWorld : scene.matrixWorld;
          anc.matrixWorld.multiplyMatrices(pMat, anc.matrix);
        }
        ancIsIdentity[a] = pIdent && selfIdent ? 1 : 0;
        ancDirty[a] = 1;
      } else {
        ancDirty[a] = 0;
      }
    }
    ancInitialized = true;

    // 2. Incrementally sync every CraftsmanRig without full recursive scene traversal
    for (let r = 0; r < rigEntries.length; r++) {
      const entry = rigEntries[r];
      const rootAncIdx = entry.rootAncIdx;
      const rootAncVis = rootAncIdx >= 0 ? ancEffVis[rootAncIdx] : sceneVis;
      const rootVis = rootAncVis && entry.root.visible ? 1 : 0;

      if (!rootVis) {
        if (entry.wasVisible || !entry.initialized) {
          if (solidBatchedMesh) {
            for (let b = 0; b < entry.solidBindings.length; b++) {
              const bind = entry.solidBindings[b];
              if (bind.wasVisible || !entry.initialized) {
                solidBatchedMesh.setVisibleAt(bind.batchId, false);
                bind.wasVisible = false;
              }
            }
          }
          for (let l = 0; l < entry.leafBindings.length; l++) {
            const leaf = entry.leafBindings[l];
            if (leaf.wasVisible || !entry.initialized) {
              instMeshes[leaf.instIdx].setMatrixAt(leaf.slot, _zeroMat);
              instDirtyFlags[leaf.instIdx] = 1;
              leaf.wasVisible = false;
            }
          }
          if (shadowInst && entry.shadowIdx >= 0 && (entry.shadowWasVisible || !entry.initialized)) {
            shadowInst.setMatrixAt(entry.shadowIdx, _zeroMat);
            entry.shadowWasVisible = false;
            shadowDirty = true;
          }
          entry.wasVisible = false;
          entry.initialized = true;
        }
        continue;
      }

      // Distance-based LOD pose update decimation for distant rigs (>12m every 2nd, >24m every 4th, >45m every 6th frame)
      if (hasCam && entry.initialized && entry.wasVisible) {
        const dxCam = entry.root.position.x - camX;
        const dzCam = entry.root.position.z - camZ;
        const d2Cam = dxCam * dxCam + dzCam * dzCam;
        if (d2Cam > 2025) {
          if (r % 6 !== curFrame % 6) continue;
        } else if (d2Cam > 576) {
          if ((r & 3) !== (curFrame & 3)) continue;
        } else if (d2Cam > 144) {
          if ((r & 1) !== (curFrame & 1)) continue;
        }
      }

      const forceFullRig = !entry.initialized || !entry.wasVisible;
      const rootAncDirty = rootAncIdx >= 0 ? ancDirty[rootAncIdx] : sceneTrsChanged ? 1 : 0;
      const rootAncIdent = rootAncIdx >= 0 ? ancIsIdentity[rootAncIdx] === 1 : sceneIsIdentity === 1;
      const rootParentMat =
        rootAncIdx >= 0 ? uniqueAncestorsTopDown[rootAncIdx].matrixWorld : scene.matrixWorld;

      const nodes = entry.trackedNodes;
      const nodePos = entry.nodePos;
      const nodeRot = entry.nodeRot;
      const nodeScl = entry.nodeScl;
      const nodeMatEl = entry.nodeMatEl;
      const parents = entry.parentLocalIdx;
      const snap = entry.poseSnapshot;
      const effVis = entry.effVis;
      const wDirty = entry.worldDirty;
      const nCount = nodes.length;

      let anyWorldDirty = false;
      let anyVisChanged = forceFullRig;

      for (let k = 0; k < nCount; k++) {
        const nd = nodes[k];
        const pIdx = parents[k];
        const pVis = k === 0 ? 1 : effVis[pIdx];
        const curVis = pVis && nd.visible ? 1 : 0;
        const o = k * 10;
        effVis[k] = curVis;

        if (!curVis) {
          if (snap[o] !== 0) {
            snap[o] = 0;
            anyVisChanged = true;
          }
          wDirty[k] = 0;
          continue;
        }

        const becameVis = forceFullRig || snap[o] === 0;
        if (becameVis) anyVisChanged = true;

        const pos = nodePos[k];
        const px = pos.x;
        const py = pos.y;
        const pz = pos.z;
        const rot = nodeRot[k];
        const rx = rot._x;
        const ry = rot._y;
        const rz = rot._z;
        const scl = nodeScl[k];
        const sx = scl.x;
        const sy = scl.y;
        const sz = scl.z;

        const trsChanged =
          becameVis ||
          snap[o + 1] !== px ||
          snap[o + 2] !== py ||
          snap[o + 3] !== pz ||
          snap[o + 4] !== rx ||
          snap[o + 5] !== ry ||
          snap[o + 6] !== rz ||
          snap[o + 7] !== sx ||
          snap[o + 8] !== sy ||
          snap[o + 9] !== sz;

        const parentDirty = k === 0 ? rootAncDirty : wDirty[pIdx];

        if (trsChanged || parentDirty) {
          snap[o] = 1;
          snap[o + 1] = px;
          snap[o + 2] = py;
          snap[o + 3] = pz;
          snap[o + 4] = rx;
          snap[o + 5] = ry;
          snap[o + 6] = rz;
          snap[o + 7] = sx;
          snap[o + 8] = sy;
          snap[o + 9] = sz;
          if (trsChanged && nd.matrixAutoUpdate) {
            if (sx === 1 && sy === 1 && sz === 1) {
              if (rx === 0 && ry === 0 && rz === 0) {
                const te = nodeMatEl[k];
                te[0] = 1; te[1] = 0; te[2] = 0; te[3] = 0;
                te[4] = 0; te[5] = 1; te[6] = 0; te[7] = 0;
                te[8] = 0; te[9] = 0; te[10] = 1; te[11] = 0;
                te[12] = px; te[13] = py; te[14] = pz; te[15] = 1;
              } else if (ry === 0 && rz === 0) {
                const c = Math.cos(rx);
                const s = Math.sin(rx);
                const te = nodeMatEl[k];
                te[0] = 1; te[1] = 0; te[2] = 0; te[3] = 0;
                te[4] = 0; te[5] = c; te[6] = s; te[7] = 0;
                te[8] = 0; te[9] = -s; te[10] = c; te[11] = 0;
                te[12] = px; te[13] = py; te[14] = pz; te[15] = 1;
              } else if (rx === 0 && rz === 0) {
                const c = Math.cos(ry);
                const s = Math.sin(ry);
                const te = nodeMatEl[k];
                te[0] = c; te[1] = 0; te[2] = -s; te[3] = 0;
                te[4] = 0; te[5] = 1; te[6] = 0; te[7] = 0;
                te[8] = s; te[9] = 0; te[10] = c; te[11] = 0;
                te[12] = px; te[13] = py; te[14] = pz; te[15] = 1;
              } else {
                nd.updateMatrix();
              }
            } else {
              nd.updateMatrix();
            }
          }
          if (k === 0 && rootAncIdent) {
            nd.matrixWorld.copy(nd.matrix);
          } else {
            const pMat = k === 0 ? rootParentMat : nodes[pIdx].matrixWorld;
            nd.matrixWorld.multiplyMatrices(pMat, nd.matrix);
          }
          wDirty[k] = 1;
          anyWorldDirty = true;
        } else {
          wDirty[k] = 0;
        }
      }

      entry.wasVisible = true;
      entry.initialized = true;
      if (!anyWorldDirty && !anyVisChanged) continue;

      if (solidBatchedMesh) {
        for (let b = 0; b < entry.solidBindings.length; b++) {
          const bind = entry.solidBindings[b];
          const nIdx = bind.nodeLocalIdx;
          if (!effVis[nIdx]) {
            if (bind.wasVisible) {
              solidBatchedMesh.setVisibleAt(bind.batchId, false);
              bind.wasVisible = false;
            }
          } else {
            if (!bind.wasVisible) {
              solidBatchedMesh.setVisibleAt(bind.batchId, true);
              solidBatchedMesh.setMatrixAt(bind.batchId, bind.node.matrixWorld);
              bind.wasVisible = true;
            } else if (wDirty[nIdx] || forceFullRig) {
              solidBatchedMesh.setMatrixAt(bind.batchId, bind.node.matrixWorld);
            }
          }
        }
      }

      for (let l = 0; l < entry.leafBindings.length; l++) {
        const leaf = entry.leafBindings[l];
        const nIdx = leaf.nodeLocalIdx;
        if (!effVis[nIdx]) {
          if (leaf.wasVisible) {
            instMeshes[leaf.instIdx].setMatrixAt(leaf.slot, _zeroMat);
            instDirtyFlags[leaf.instIdx] = 1;
            leaf.wasVisible = false;
          }
        } else if (!leaf.wasVisible || wDirty[nIdx] || forceFullRig) {
          leaf.wasVisible = true;
          instMeshes[leaf.instIdx].setMatrixAt(leaf.slot, leaf.mesh.matrixWorld);
          instDirtyFlags[leaf.instIdx] = 1;
        }
      }

      if (shadowInst && entry.shadowIdx >= 0 && entry.shadowNode) {
        const sIdx = entry.shadowLocalIdx;
        const sVis = sIdx >= 0 ? effVis[sIdx] === 1 : entry.shadowNode.visible;
        if (!sVis) {
          if (entry.shadowWasVisible) {
            shadowInst.setMatrixAt(entry.shadowIdx, _zeroMat);
            entry.shadowWasVisible = false;
            shadowDirty = true;
          }
        } else if (!entry.shadowWasVisible || (sIdx >= 0 && wDirty[sIdx]) || forceFullRig) {
          shadowInst.setMatrixAt(entry.shadowIdx, entry.shadowNode.matrixWorld);
          entry.shadowWasVisible = true;
          shadowDirty = true;
        }
      }
    }

    for (let p = 0; p < instMeshes.length; p++) {
      if (instDirtyFlags[p]) {
        instMeshes[p].instanceMatrix.needsUpdate = true;
      }
    }
    if (shadowInst && shadowDirty) {
      shadowInst.instanceMatrix.needsUpdate = true;
    }
  };

  sync();

  return {
    sync,
    instanceCount: totalInstanceCount,
    geometryCount: uniqueGeoCount,
    dispose: () => {
      if (solidBatchedMesh) {
        scene.remove(solidBatchedMesh);
        solidBatchedMesh.dispose();
      }
      for (let i = 0; i < instMeshes.length; i++) {
        scene.remove(instMeshes[i]);
        instMeshes[i].dispose();
      }
      for (let g = 0; g < createdGeos.length; g++) {
        createdGeos[g].dispose();
      }
      batchMat.dispose();
      if (shadowInst) {
        scene.remove(shadowInst);
        shadowInst.dispose();
      }
    },
  };
}


