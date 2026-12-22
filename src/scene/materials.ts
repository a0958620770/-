import * as THREE from 'three';
import { ProceduralTextureSet } from './textures';

// Shared zero-GC uniforms referenced by every cloth material & clone in the scene
const _flagClothUniforms = {
  uFlagSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
  uFlagSunColor: { value: new THREE.Color(0xfff2dc) },
  uFlagSunStrength: { value: 1.0 },
  uFlagWetness: { value: 0.0 },
};

/**
 * Syncs backlit cloth translucency and wet-weather darkening with the scene's active sun & weather.
 * Zero-GC: mutates shared uniform objects referenced across all flag materials and clones.
 */
export function setFlagSunState(
  sunDir: THREE.Vector3,
  sunColor: THREE.Color,
  sunIntensity: number,
  overcast: number,
): void {
  _flagClothUniforms.uFlagSunDir.value.copy(sunDir).normalize();
  _flagClothUniforms.uFlagSunColor.value.copy(sunColor);
  const clearFactor = Math.max(0.08, 1 - overcast * 0.78);
  _flagClothUniforms.uFlagSunStrength.value = Math.min(1.4, Math.max(0.0, sunIntensity * 0.42)) * clearFactor;
  _flagClothUniforms.uFlagWetness.value = Math.min(1.0, Math.max(0.0, overcast * 0.9));
}

/**
 * Upgrades a MeshPhysicalMaterial with cinema-grade woven cloth optics:
 * - Curvature-based fold cavity ambient occlusion (from aFoldAO; defaults to 1.0 if omitted)
 * - Subtle hoist contact shadow beside the flagpole edge
 * - Wet-weather fabric darkening under rain & typhoon skies
 * - Warm backlit subsurface sunlight translucency & grazing edge rim fuzz
 */
export function enhanceClothMaterial(mat: THREE.MeshPhysicalMaterial): THREE.MeshPhysicalMaterial {
  mat.customProgramCacheKey = () => 'realistic-cloth-sss-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFlagSunDir = _flagClothUniforms.uFlagSunDir;
    shader.uniforms.uFlagSunColor = _flagClothUniforms.uFlagSunColor;
    shader.uniforms.uFlagSunStrength = _flagClothUniforms.uFlagSunStrength;
    shader.uniforms.uFlagWetness = _flagClothUniforms.uFlagWetness;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
attribute float aFoldAO;
varying float vFoldAO;
varying vec3 vClothWorldPos;
varying vec3 vClothWorldNormal;
varying vec2 vClothUv;`,
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      `#include <worldpos_vertex>
vFoldAO = aFoldAO > 0.01 ? aFoldAO : 1.0;
vClothUv = uv;
vec4 clothWp = modelMatrix * vec4(transformed, 1.0);
vClothWorldPos = clothWp.xyz;
vClothWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
uniform vec3 uFlagSunDir;
uniform vec3 uFlagSunColor;
uniform float uFlagSunStrength;
uniform float uFlagWetness;
varying float vFoldAO;
varying vec3 vClothWorldPos;
varying vec3 vClothWorldNormal;
varying vec2 vClothUv;`,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
// Organic wet-cloth darkening during rain & typhoon squalls
diffuseColor.rgb *= mix(1.0, 0.74, uFlagWetness);
// Deep pleat / fold cavity self-occlusion
diffuseColor.rgb *= mix(1.0, vFoldAO, 0.88);
// Subtle contact shadow directly beside the flagpole heading tape
diffuseColor.rgb *= mix(0.84, 1.0, smoothstep(0.0, 0.075, vClothUv.x));`,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `vec3 clothV = normalize(cameraPosition - vClothWorldPos);
vec3 clothN = normalize(vClothWorldNormal);
if (!gl_FrontFacing) clothN = -clothN;
vec3 clothL = normalize(uFlagSunDir);
float backDot = max(0.0, dot(clothV, -clothL));
float backLit = pow(backDot, 2.2) * 0.68 + max(0.0, dot(-clothN, clothL)) * 0.44;
float clothThin = mix(0.42, 1.0, smoothstep(0.0, 0.06, vClothUv.x));
float sssAmt = clamp(backLit * clothThin, 0.0, 1.35) * uFlagSunStrength * mix(0.38, 1.0, vFoldAO);
vec3 sssTint = mix(diffuseColor.rgb, diffuseColor.rgb * uFlagSunColor * 1.7, 0.72);
outgoingLight += sssTint * sssAmt * 0.62;
float clothRim = pow(1.0 - max(0.0, dot(clothV, clothN)), 3.2);
outgoingLight += uFlagSunColor * diffuseColor.rgb * clothRim * uFlagSunStrength * 0.24 * vFoldAO;
#include <opaque_fragment>`,
    );
  };
  return mat;
}

export interface SiheyuanMaterials {
  greyBrick: THREE.MeshLambertMaterial;
  courtyardFloor: THREE.MeshLambertMaterial;
  flagstone: THREE.MeshLambertMaterial | THREE.MeshPhongMaterial;
  hutongGround: THREE.MeshLambertMaterial;
  plowedSoil: THREE.MeshLambertMaterial;
  fieldGrass: THREE.MeshLambertMaterial;
  cropGreen: THREE.MeshLambertMaterial;
  waterChannel: THREE.MeshPhongMaterial;
  hayStraw: THREE.MeshLambertMaterial;
  stonePlinth: THREE.MeshLambertMaterial;
  carvedStone: THREE.MeshLambertMaterial;
  roofTile: THREE.MeshLambertMaterial | THREE.MeshPhongMaterial;
  roofRidge: THREE.MeshLambertMaterial;
  vermilionWood: THREE.MeshLambertMaterial | THREE.MeshPhongMaterial;
  darkTimber: THREE.MeshLambertMaterial;
  paintedBeam: THREE.MeshLambertMaterial;
  plaque: THREE.MeshLambertMaterial;
  yingbiMedallion: THREE.MeshLambertMaterial;
  latticeWindow: THREE.MeshLambertMaterial;
  bronzeHardware: THREE.MeshStandardMaterial | THREE.MeshPhongMaterial;
  ceramicVat: THREE.MeshLambertMaterial | THREE.MeshPhongMaterial;
  waterSurface: THREE.MeshPhongMaterial;
  treeBark: THREE.MeshLambertMaterial;
  foliageGreen: THREE.MeshLambertMaterial;
  foliageBlossom: THREE.MeshLambertMaterial;
  lanternSilk: THREE.MeshLambertMaterial;
  lanternCapGold: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
  contactShadow: THREE.MeshBasicMaterial;
  rawPineTimber: THREE.MeshLambertMaterial;
  bambooPole: THREE.MeshLambertMaterial;
  ropeLashing: THREE.MeshLambertMaterial;
  steelBlade: THREE.MeshStandardMaterial | THREE.MeshPhongMaterial;
  skinTone: THREE.MeshLambertMaterial;
  clothIndigo: THREE.MeshLambertMaterial;
  clothOchre: THREE.MeshLambertMaterial;
  clothSlate: THREE.MeshLambertMaterial;
  clothPants: THREE.MeshLambertMaterial;
  strawHat: THREE.MeshLambertMaterial;
  scrollPaper: THREE.MeshLambertMaterial;
  siteLanternGlow: THREE.MeshLambertMaterial;
  lilyPad: THREE.MeshLambertMaterial;
  koiOrange: THREE.MeshLambertMaterial;
  koiGold: THREE.MeshLambertMaterial;
  koiWhite: THREE.MeshLambertMaterial;
  waterRipple: THREE.MeshBasicMaterial;
  oxHide: THREE.MeshLambertMaterial;
  oxMuzzle: THREE.MeshLambertMaterial;
  oxHorn: THREE.MeshLambertMaterial;
  oxHoof: THREE.MeshLambertMaterial;
  deityGold: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
  incenseAsh: THREE.MeshLambertMaterial;
  chessBoard: THREE.MeshLambertMaterial;
  marketAwning: THREE.MeshLambertMaterial;
  marketBanner: THREE.MeshLambertMaterial;
  porcelainWhite: THREE.MeshLambertMaterial | THREE.MeshPhongMaterial;
  jadeGreen: THREE.MeshLambertMaterial | THREE.MeshPhongMaterial;
  crimsonCloth: THREE.MeshLambertMaterial;
  hammerSicklePlaque: THREE.MeshLambertMaterial;
  communistFlag: THREE.MeshPhysicalMaterial;
  communistRed: THREE.MeshLambertMaterial;
  kmtEmblem: THREE.MeshLambertMaterial;
  kmtFlag: THREE.MeshPhysicalMaterial;
  kmtPartyFlag: THREE.MeshPhysicalMaterial;
  nraArmyFlag: THREE.MeshPhysicalMaterial;
  dispose: () => void;
}

/**
 * High-FPS Material Suite:
 * Uses ultra-fast vertex-lit MeshLambertMaterial with crisp procedural diffuse maps for
 * large terrain, masonry, timber, soil, grass & bark (zero bump derivative overhead),
 * while preserving smooth Blinn-Phong specular sheen on glazed tiles, wet stone, lacquer, water & metals.
 */
export function createSiheyuanMaterials(
  tex: ProceduralTextureSet,
  isSoftwareGl: boolean,
): SiheyuanMaterials {
  const allMaterials: THREE.Material[] = [];
  const track = <T extends THREE.Material>(m: T): T => {
    allMaterials.push(m);
    return m;
  };

  const greyBrick = track(
    new THREE.MeshLambertMaterial({
      map: tex.greyBrickMap,
    }),
  );

  const courtyardFloor = track(
    new THREE.MeshLambertMaterial({
      map: tex.courtyardTileMap,
    }),
  );

  const flagstone = track(
    isSoftwareGl
      ? new THREE.MeshLambertMaterial({
          map: tex.flagstoneMap,
        })
      : new THREE.MeshPhongMaterial({
          map: tex.flagstoneMap,
          bumpMap: tex.flagstoneBump,
          bumpScale: 0.032,
          specular: 0x3b444f,
          shininess: 16,
        }),
  );

  const hutongGround = track(
    new THREE.MeshLambertMaterial({
      map: tex.hutongGroundMap,
    }),
  );

  const plowedSoil = track(
    new THREE.MeshLambertMaterial({
      map: tex.plowedSoilMap,
    }),
  );

  const fieldGrass = track(
    new THREE.MeshLambertMaterial({
      map: tex.fieldGrassMap,
      color: 0xd0e2ba,
    }),
  );

  const cropGreen = track(
    new THREE.MeshLambertMaterial({
      color: 0xffffff, // Tinted per instance via setColorAt
    }),
  );

  const waterChannel = track(
    new THREE.MeshPhongMaterial({
      color: 0x336d78,
      specular: 0xb6eaf4,
      shininess: 86,
      transparent: true,
      opacity: 0.84,
    }),
  );

  const hayStraw = track(
    new THREE.MeshLambertMaterial({
      color: 0xc9a552,
    }),
  );

  const stonePlinth = track(
    new THREE.MeshLambertMaterial({
      map: tex.carvedStoneMap,
      color: 0xd4d0c7,
    }),
  );

  const carvedStone = track(
    new THREE.MeshLambertMaterial({
      map: tex.carvedStoneMap,
      color: 0xe6e2d9,
    }),
  );

  const roofTile = track(
    isSoftwareGl
      ? new THREE.MeshLambertMaterial({
          map: tex.roofTileMap,
        })
      : new THREE.MeshPhongMaterial({
          map: tex.roofTileMap,
          bumpMap: tex.roofTileBump,
          bumpScale: 0.055,
          specular: 0x4b5866,
          shininess: 22,
        }),
  );

  const roofRidge = track(
    new THREE.MeshLambertMaterial({
      color: 0x383f47,
    }),
  );

  const vermilionWood = track(
    isSoftwareGl
      ? new THREE.MeshLambertMaterial({
          map: tex.woodRedMap,
        })
      : new THREE.MeshPhongMaterial({
          map: tex.woodRedMap,
          specular: 0x623b2e,
          shininess: 48,
        }),
  );

  const darkTimber = track(
    new THREE.MeshLambertMaterial({
      map: tex.darkTimberMap,
    }),
  );

  const paintedBeam = track(
    new THREE.MeshLambertMaterial({
      map: tex.paintedBeamMap,
    }),
  );

  const plaque = track(
    new THREE.MeshLambertMaterial({
      map: tex.plaqueMap,
    }),
  );

  const yingbiMedallion = track(
    new THREE.MeshLambertMaterial({
      map: tex.yingbiMedallionMap,
    }),
  );

  const latticeWindow = track(
    new THREE.MeshLambertMaterial({
      map: tex.latticeWindowMap,
      emissiveMap: tex.latticeWindowEmissive,
      emissive: new THREE.Color(0xffb85c),
      emissiveIntensity: 0.0,
    }),
  );

  const bronzeHardware = track(
    isSoftwareGl
      ? new THREE.MeshPhongMaterial({
          color: 0xd9ad52,
          specular: 0xffeba8,
          shininess: 84,
        })
      : new THREE.MeshStandardMaterial({
          color: 0xd4a44a,
          metalness: 0.92,
          roughness: 0.24,
        }),
  );

  const ceramicVat = track(
    isSoftwareGl
      ? new THREE.MeshLambertMaterial({
          color: 0x264859,
        })
      : new THREE.MeshPhongMaterial({
          color: 0x24485c,
          specular: 0x8cc2d8,
          shininess: 72,
        }),
  );

  const waterSurface = track(
    new THREE.MeshPhongMaterial({
      color: 0x3b767d,
      specular: 0xc2f0f8,
      shininess: 96,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
  );

  const treeBark = track(
    new THREE.MeshLambertMaterial({
      map: tex.treeBarkMap,
      color: 0xc4b5a6,
    }),
  );

  const foliageGreen = track(
    new THREE.MeshLambertMaterial({
      color: 0xffffff, // Tinted per instance via setColorAt
    }),
  );

  const foliageBlossom = track(
    new THREE.MeshLambertMaterial({
      color: 0xf4b6c2,
    }),
  );

  const lanternSilk = track(
    new THREE.MeshLambertMaterial({
      color: 0xd92e20,
      emissive: new THREE.Color(0xff5a1f),
      emissiveIntensity: 0.05,
    }),
  );

  const lanternCapGold = track(
    isSoftwareGl
      ? new THREE.MeshLambertMaterial({
          color: 0xd8a845,
        })
      : new THREE.MeshStandardMaterial({
          color: 0xd8a845,
          metalness: 0.88,
          roughness: 0.28,
        }),
  );

  const contactShadow = track(
    new THREE.MeshBasicMaterial({
      map: tex.contactShadowMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.5,
    }),
  );

  const rawPineTimber = track(
    new THREE.MeshLambertMaterial({
      map: tex.pineWoodMap,
    }),
  );

  const bambooPole = track(
    new THREE.MeshLambertMaterial({
      color: 0xa68b4e,
    }),
  );

  const ropeLashing = track(
    new THREE.MeshLambertMaterial({
      color: 0x6b5638,
    }),
  );

  const steelBlade = track(
    isSoftwareGl
      ? new THREE.MeshPhongMaterial({
          color: 0xc8d2dc,
          specular: 0xffffff,
          shininess: 98,
        })
      : new THREE.MeshStandardMaterial({
          color: 0xd0d8e2,
          metalness: 0.94,
          roughness: 0.2,
        }),
  );

  const skinTone = track(
    new THREE.MeshLambertMaterial({
      color: 0xdca580,
    }),
  );

  const clothIndigo = track(
    new THREE.MeshLambertMaterial({
      color: 0x264366,
    }),
  );

  const clothOchre = track(
    new THREE.MeshLambertMaterial({
      color: 0x9b6432,
    }),
  );

  const clothSlate = track(
    new THREE.MeshLambertMaterial({
      color: 0x4b535e,
    }),
  );

  const clothPants = track(
    new THREE.MeshLambertMaterial({
      color: 0x22262e,
    }),
  );

  const strawHat = track(
    new THREE.MeshLambertMaterial({
      color: 0xd2b372,
    }),
  );

  const scrollPaper = track(
    new THREE.MeshLambertMaterial({
      color: 0xf2e7cd,
    }),
  );

  const siteLanternGlow = track(
    new THREE.MeshLambertMaterial({
      color: 0xffd185,
      emissive: new THREE.Color(0xff9633),
      emissiveIntensity: 0.2,
    }),
  );

  const lilyPad = track(
    new THREE.MeshLambertMaterial({
      color: 0x3d7a42,
    }),
  );

  const koiOrange = track(
    new THREE.MeshLambertMaterial({
      color: 0xf44e24,
      emissive: new THREE.Color(0x5a1806),
      emissiveIntensity: 0.28,
    }),
  );

  const koiGold = track(
    new THREE.MeshLambertMaterial({
      color: 0xf6ae2d,
      emissive: new THREE.Color(0x523404),
      emissiveIntensity: 0.24,
    }),
  );

  const koiWhite = track(
    new THREE.MeshLambertMaterial({
      color: 0xf7f2e8,
      emissive: new THREE.Color(0x3a3228),
      emissiveIntensity: 0.2,
    }),
  );

  const waterRipple = track(
    new THREE.MeshBasicMaterial({
      color: 0xcbe8ea,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
  );

  const oxHide = track(
    new THREE.MeshLambertMaterial({
      color: 0x7b4b28,
    }),
  );

  const oxMuzzle = track(
    new THREE.MeshLambertMaterial({
      color: 0xc59a7a,
    }),
  );

  const oxHorn = track(
    new THREE.MeshLambertMaterial({
      color: 0xe6dcc5,
    }),
  );

  const oxHoof = track(
    new THREE.MeshLambertMaterial({
      color: 0x241e1b,
    }),
  );

  const deityGold = track(
    isSoftwareGl
      ? new THREE.MeshLambertMaterial({
          color: 0xeab949,
          emissive: new THREE.Color(0x4a2e06),
          emissiveIntensity: 0.28,
        })
      : new THREE.MeshStandardMaterial({
          color: 0xefb948,
          emissive: new THREE.Color(0x3a2204),
          emissiveIntensity: 0.2,
          metalness: 0.95,
          roughness: 0.22,
        }),
  );

  const incenseAsh = track(
    new THREE.MeshLambertMaterial({
      color: 0xd8d1c2,
    }),
  );

  const chessBoard = track(
    new THREE.MeshLambertMaterial({
      map: tex.chessBoardMap,
    }),
  );

  const marketAwning = track(
    new THREE.MeshLambertMaterial({
      map: tex.marketAwningMap,
      side: THREE.DoubleSide,
    }),
  );

  const marketBanner = track(
    new THREE.MeshLambertMaterial({
      map: tex.marketBannerMap,
      side: THREE.DoubleSide,
    }),
  );

  const porcelainWhite = track(
    isSoftwareGl
      ? new THREE.MeshLambertMaterial({
          color: 0xf4f2ec,
        })
      : new THREE.MeshPhongMaterial({
          color: 0xf6f3ec,
          specular: 0xffffff,
          shininess: 88,
        }),
  );

  const jadeGreen = track(
    isSoftwareGl
      ? new THREE.MeshLambertMaterial({
          color: 0x629677,
        })
      : new THREE.MeshPhongMaterial({
          color: 0x5c9674,
          specular: 0xbde8cf,
          shininess: 68,
        }),
  );

  const crimsonCloth = track(
    new THREE.MeshLambertMaterial({
      color: 0xa62c24,
      side: THREE.DoubleSide,
    }),
  );

  // Protect materials whose color, emissiveIntensity, opacity, or shininess mutate at runtime
  for (const dynMat of [
    roofTile,
    roofRidge,
    hutongGround,
    fieldGrass,
    courtyardFloor,
    foliageGreen,
    flagstone,
    lanternSilk,
    siteLanternGlow,
    latticeWindow,
    waterRipple,
  ]) {
    dynMat.userData.dynamicMaterial = true;
  }

  return {
    greyBrick,
    courtyardFloor,
    flagstone,
    hutongGround,
    plowedSoil,
    fieldGrass,
    cropGreen,
    waterChannel,
    hayStraw,
    stonePlinth,
    carvedStone,
    roofTile,
    roofRidge,
    vermilionWood,
    darkTimber,
    paintedBeam,
    plaque,
    yingbiMedallion,
    latticeWindow,
    bronzeHardware,
    ceramicVat,
    waterSurface,
    treeBark,
    foliageGreen,
    foliageBlossom,
    lanternSilk,
    lanternCapGold,
    contactShadow,
    rawPineTimber,
    bambooPole,
    ropeLashing,
    steelBlade,
    skinTone,
    clothIndigo,
    clothOchre,
    clothSlate,
    clothPants,
    strawHat,
    scrollPaper,
    siteLanternGlow,
    lilyPad,
    koiOrange,
    koiGold,
    koiWhite,
    waterRipple,
    oxHide,
    oxMuzzle,
    oxHorn,
    oxHoof,
    deityGold,
    incenseAsh,
    chessBoard,
    marketAwning,
    marketBanner,
    porcelainWhite,
    jadeGreen,
    crimsonCloth,
    hammerSicklePlaque: track(
      new THREE.MeshLambertMaterial({
        map: tex.hammerSickleMap,
        side: THREE.DoubleSide,
      }),
    ),
    communistFlag: track(
      enhanceClothMaterial(
        new THREE.MeshPhysicalMaterial({
          map: tex.communistFlagMap,
          normalMap: tex.fabricWeaveNormal,
          normalScale: new THREE.Vector2(0.58, 0.58),
          roughnessMap: tex.fabricRoughnessMap,
          roughness: 1.0,
          metalness: 0.0,
          sheen: 0.58,
          sheenRoughness: 0.74,
          sheenColor: new THREE.Color(0xffe7cf),
          side: THREE.DoubleSide,
        }),
      ),
    ),
    communistRed: track(
      new THREE.MeshLambertMaterial({
        color: 0xd91818,
      }),
    ),
    kmtEmblem: track(
      new THREE.MeshLambertMaterial({
        map: tex.kmtEmblemMap,
        side: THREE.DoubleSide,
      }),
    ),
    kmtFlag: track(
      enhanceClothMaterial(
        new THREE.MeshPhysicalMaterial({
          map: tex.kmtFlagMap,
          normalMap: tex.fabricWeaveNormal,
          normalScale: new THREE.Vector2(0.55, 0.55),
          roughnessMap: tex.fabricRoughnessMap,
          roughness: 1.0,
          metalness: 0.0,
          sheen: 0.52,
          sheenRoughness: 0.76,
          sheenColor: new THREE.Color(0xfff0d8),
          side: THREE.DoubleSide,
        }),
      ),
    ),
    kmtPartyFlag: track(
      enhanceClothMaterial(
        new THREE.MeshPhysicalMaterial({
          map: tex.kmtPartyFlagMap,
          normalMap: tex.fabricWeaveNormal,
          normalScale: new THREE.Vector2(0.55, 0.55),
          roughnessMap: tex.fabricRoughnessMap,
          roughness: 1.0,
          metalness: 0.0,
          sheen: 0.52,
          sheenRoughness: 0.76,
          sheenColor: new THREE.Color(0xdce8ff),
          side: THREE.DoubleSide,
        }),
      ),
    ),
    nraArmyFlag: track(
      enhanceClothMaterial(
        new THREE.MeshPhysicalMaterial({
          map: tex.nraArmyFlagMap,
          normalMap: tex.fabricWeaveNormal,
          normalScale: new THREE.Vector2(0.55, 0.55),
          roughnessMap: tex.fabricRoughnessMap,
          roughness: 1.0,
          metalness: 0.0,
          sheen: 0.52,
          sheenRoughness: 0.76,
          sheenColor: new THREE.Color(0xfff0d8),
          side: THREE.DoubleSide,
        }),
      ),
    ),
    dispose: () => {
      allMaterials.forEach((m) => m.dispose());
    },
  };
}
