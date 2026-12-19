import * as THREE from 'three';
import { setFlagSunState, SiheyuanMaterials } from './materials';
import { SiheyuanBuildResult } from './siheyuanBuilder';

export type TimePreset = 'day' | 'dusk' | 'night';

export const TIME_PRESET_VALUES: Record<TimePreset, number> = {
  day: 0.0,
  dusk: 0.5,
  night: 1.0,
};

export interface FxLightOut {
  active: boolean;
  intensity: number;
  x: number;
  y: number;
  z: number;
  color: number;
  distance: number;
}

export interface LightingRig {
  keyLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  rimLight: THREE.DirectionalLight;
  fxPointLight: THREE.PointLight;
  bgColor: THREE.Color;
}

// Pre-allocated scratch colors & vectors for zero-GC updates
const _skyDay = new THREE.Color('#d6e2ec');
const _skyDusk = new THREE.Color('#6a4552');
const _skyNight = new THREE.Color('#09101f');

const _zenithDay = new THREE.Color('#6fa6dc');
const _zenithDusk = new THREE.Color('#2d2948');
const _zenithNight = new THREE.Color('#040712');
const _zenithScratch = new THREE.Color();

const _keyDay = new THREE.Color('#fff2dc');
const _keyDusk = new THREE.Color('#ff8844');
const _keyNight = new THREE.Color('#8cb5f5');

const _hemiSkyDay = new THREE.Color('#9ac9f2');
const _hemiSkyDusk = new THREE.Color('#8e6e8f');
const _hemiSkyNight = new THREE.Color('#21345c');

const _hemiGndDay = new THREE.Color('#7c6e5e');
const _hemiGndDusk = new THREE.Color('#3b2a27');
const _hemiGndNight = new THREE.Color('#0c101a');

const _rimDay = new THREE.Color('#c8ddf5');
const _rimDusk = new THREE.Color('#c4746b');
const _rimNight = new THREE.Color('#3a5485');

const _rainSkyDay = new THREE.Color('#7f8f9c');
const _rainSkyDusk = new THREE.Color('#4d3f4a');
const _rainSkyNight = new THREE.Color('#070b14');
const _rainSkyScratch = new THREE.Color();

const _rainZenithDay = new THREE.Color('#536473');
const _rainZenithDusk = new THREE.Color('#2a2333');
const _rainZenithNight = new THREE.Color('#03060d');
const _rainZenithScratch = new THREE.Color();

const _typhoonSkyDay = new THREE.Color('#4d5d6b');
const _typhoonSkyDusk = new THREE.Color('#2c2937');
const _typhoonSkyNight = new THREE.Color('#040812');
const _typhoonSkyScratch = new THREE.Color();

const _typhoonZenithDay = new THREE.Color('#2d3b47');
const _typhoonZenithDusk = new THREE.Color('#181623');
const _typhoonZenithNight = new THREE.Color('#02040a');
const _typhoonZenithScratch = new THREE.Color();

const _snowSkyDay = new THREE.Color('#d2dde6');
const _snowSkyDusk = new THREE.Color('#6a6d7c');
const _snowSkyNight = new THREE.Color('#131b2b');
const _snowSkyScratch = new THREE.Color();

const _snowZenithDay = new THREE.Color('#9fb1c2');
const _snowZenithDusk = new THREE.Color('#42485c');
const _snowZenithNight = new THREE.Color('#090f1d');
const _snowZenithScratch = new THREE.Color();

const _snowWhite = new THREE.Color('#eef4fa');
const _snowRoofTint = new THREE.Color('#d8e2eb');
const _snowGroundTint = new THREE.Color('#dbe4ec');
const _baseWhite = new THREE.Color('#ffffff');
let _capturedBaseMats = false;
const _baseRoofTile = new THREE.Color();
const _baseRoofRidge = new THREE.Color();
const _baseHutongGround = new THREE.Color();
const _baseFieldGrass = new THREE.Color();
const _baseCourtyardFloor = new THREE.Color();

const _posDay = new THREE.Vector3(30, 42, 26);
const _posDusk = new THREE.Vector3(42, 13, 18);
const _posNight = new THREE.Vector3(-28, 36, -34);

let _cachedT = -1;
let _cachedRain = -1;
let _cachedSnow = -1;
let _cachedTyphoon = -1;
let _cachedBgHex = -1;
let _cachedKeyIntensity = -1;
let _cachedEnvIntensity = 0.85;
let _cachedRainShininess = -1;
let _cachedAccum = -1;
let _cachedNightVis = -1;
let _cachedGlowActive = true;

function sampleTripletColor(
  out: THREE.Color,
  c0: THREE.Color,
  c1: THREE.Color,
  c2: THREE.Color,
  t: number,
): THREE.Color {
  if (t <= 0.5) {
    out.copy(c0).lerp(c1, t * 2);
  } else {
    out.copy(c1).lerp(c2, (t - 0.5) * 2);
  }
  return out;
}

function sampleTripletScalar(v0: number, v1: number, v2: number, t: number): number {
  if (t <= 0.5) {
    return THREE.MathUtils.lerp(v0, v1, t * 2);
  }
  return THREE.MathUtils.lerp(v1, v2, (t - 0.5) * 2);
}

export function createLightingRig(
  scene: THREE.Scene,
  isSoftwareGl: boolean,
  isLowEndIGpu = false,
): LightingRig {
  const bgColor = new THREE.Color().copy(_skyDay);
  scene.background = bgColor;
  scene.fog = new THREE.FogExp2(bgColor.getHex(), 0.0082);

  // Warm key directional light with tight orthographic shadow frustum
  const keyLight = new THREE.DirectionalLight(0xfff2dc, 2.6);
  keyLight.position.copy(_posDay);
  keyLight.castShadow = !isSoftwareGl && !isLowEndIGpu;
  if (keyLight.castShadow) {
    keyLight.shadow.mapSize.width = 512;
    keyLight.shadow.mapSize.height = 512;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 115;
    const d = 32;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0006;
    keyLight.shadow.normalBias = 0.03;
  }
  scene.add(keyLight);

  // Sky/Ground hemisphere fill
  const hemiLight = new THREE.HemisphereLight(0x9ac9f2, 0x7c6e5e, 0.9);
  hemiLight.position.set(0, 40, 0);
  scene.add(hemiLight);

  // Cool opposite rim light to carve architectural silhouettes (omitted from scene on HD 4600 / software GL)
  const rimLight = new THREE.DirectionalLight(0xc8ddf5, 0.35);
  rimLight.position.set(-28, 18, -26);
  if (!isLowEndIGpu && !isSoftwareGl) {
    scene.add(rimLight);
  }

  // Single pooled dynamic FX PointLight shared by lightning, fireworks, fire, and muzzle flashes (omitted on HD 4600 / software GL)
  const fxPointLight = new THREE.PointLight(0xffb84d, 0, 48, 1.3);
  fxPointLight.castShadow = false;
  fxPointLight.visible = true;
  if (!isLowEndIGpu && !isSoftwareGl) {
    scene.add(fxPointLight);
  }

  return { keyLight, hemiLight, rimLight, fxPointLight, bgColor };
}

export function applyDayNightAtmosphere(
  t: number, // 0 = Day, 0.5 = Dusk, 1 = Night
  lanternsOn: boolean,
  elapsedSec: number,
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  rig: LightingRig,
  mats: SiheyuanMaterials,
  built: SiheyuanBuildResult,
  siteLights?: THREE.PointLight[],
  rainFactor = 0,
  snowFactor = 0,
  snowAccum = 0,
  typhoonFactor = 0,
): void {
  const clamped = THREE.MathUtils.clamp(t, 0, 1);
  const typhoon = THREE.MathUtils.clamp(typhoonFactor, 0, 1);
  const rain = Math.max(THREE.MathUtils.clamp(rainFactor, 0, 1), typhoon);
  const snow = THREE.MathUtils.clamp(snowFactor, 0, 1);
  const accum = THREE.MathUtils.clamp(snowAccum, 0, 1);
  const overcast = Math.max(rain, snow * 0.85, typhoon);

  if (!_capturedBaseMats) {
    _capturedBaseMats = true;
    _baseRoofTile.copy(mats.roofTile.color);
    _baseRoofRidge.copy(mats.roofRidge.color);
    _baseHutongGround.copy(mats.hutongGround.color);
    _baseFieldGrass.copy(mats.fieldGrass.color);
    _baseCourtyardFloor.copy(mats.courtyardFloor.color);
  }

  // 1-3. Sky Dome Gradient, Fog & Key/Hemi/Rim Lights (skip recalculation when state unchanged & no thunder mutation occurred)
  const atmoChanged =
    Math.abs(clamped - _cachedT) > 1e-4 ||
    Math.abs(rain - _cachedRain) > 1e-4 ||
    Math.abs(snow - _cachedSnow) > 1e-4 ||
    Math.abs(typhoon - _cachedTyphoon) > 1e-4 ||
    rig.bgColor.getHex() !== _cachedBgHex ||
    rig.keyLight.intensity !== _cachedKeyIntensity;

  if (atmoChanged) {
    _cachedT = clamped;
    _cachedRain = rain;
    _cachedSnow = snow;
    _cachedTyphoon = typhoon;

    sampleTripletColor(rig.bgColor, _skyDay, _skyDusk, _skyNight, clamped);
    sampleTripletColor(_zenithScratch, _zenithDay, _zenithDusk, _zenithNight, clamped);

    if (rain > 0.005) {
      sampleTripletColor(_rainSkyScratch, _rainSkyDay, _rainSkyDusk, _rainSkyNight, clamped);
      sampleTripletColor(
        _rainZenithScratch,
        _rainZenithDay,
        _rainZenithDusk,
        _rainZenithNight,
        clamped,
      );
      rig.bgColor.lerp(_rainSkyScratch, rain);
      _zenithScratch.lerp(_rainZenithScratch, rain);
    }

    if (typhoon > 0.005) {
      sampleTripletColor(_typhoonSkyScratch, _typhoonSkyDay, _typhoonSkyDusk, _typhoonSkyNight, clamped);
      sampleTripletColor(
        _typhoonZenithScratch,
        _typhoonZenithDay,
        _typhoonZenithDusk,
        _typhoonZenithNight,
        clamped,
      );
      rig.bgColor.lerp(_typhoonSkyScratch, typhoon);
      _zenithScratch.lerp(_typhoonZenithScratch, typhoon);
    }

    if (snow > 0.005) {
      sampleTripletColor(_snowSkyScratch, _snowSkyDay, _snowSkyDusk, _snowSkyNight, clamped);
      sampleTripletColor(
        _snowZenithScratch,
        _snowZenithDay,
        _snowZenithDusk,
        _snowZenithNight,
        clamped,
      );
      rig.bgColor.lerp(_snowSkyScratch, snow);
      _zenithScratch.lerp(_snowZenithScratch, snow);
    }

    built.skyDomeMat.uniforms.uHorizonColor.value.copy(rig.bgColor);
    built.skyDomeMat.uniforms.uZenithColor.value.copy(_zenithScratch);
    const duskBell = Math.sin(THREE.MathUtils.clamp((clamped - 0.1) / 0.75, 0, 1) * Math.PI);
    built.skyDomeMat.uniforms.uSunGlowStrength.value = duskBell * 0.78 * (1 - overcast * 0.9);
    built.skyDomeMat.uniforms.uSunDir.value.copy(rig.keyLight.position).normalize();

    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.copy(rig.bgColor);
      scene.fog.density =
        sampleTripletScalar(0.0072, 0.0092, 0.0085, clamped) +
        rain * 0.0056 +
        typhoon * 0.0082 +
        snow * 0.0062;
    }

    // 2. Key Light (Sun -> Sunset -> Moon), heavily diffused under typhoon storm clouds
    sampleTripletColor(rig.keyLight.color, _keyDay, _keyDusk, _keyNight, clamped);
    rig.keyLight.intensity =
      sampleTripletScalar(2.65, 1.65, 0.85, clamped) *
      THREE.MathUtils.lerp(1, 0.44 - typhoon * 0.18, overcast);
    if (clamped <= 0.5) {
      rig.keyLight.position.copy(_posDay).lerp(_posDusk, clamped * 2);
    } else {
      rig.keyLight.position.copy(_posDusk).lerp(_posNight, (clamped - 0.5) * 2);
    }

    // 3. Hemisphere & Rim Light
    sampleTripletColor(rig.hemiLight.color, _hemiSkyDay, _hemiSkyDusk, _hemiSkyNight, clamped);
    sampleTripletColor(
      rig.hemiLight.groundColor,
      _hemiGndDay,
      _hemiGndDusk,
      _hemiGndNight,
      clamped,
    );
    rig.hemiLight.intensity =
      sampleTripletScalar(1.05, 0.72, 0.58, clamped) * THREE.MathUtils.lerp(1, 1.15 - typhoon * 0.15, overcast);

    sampleTripletColor(rig.rimLight.color, _rimDay, _rimDusk, _rimNight, clamped);
    rig.rimLight.intensity =
      sampleTripletScalar(0.38, 0.42, 0.3, clamped) * THREE.MathUtils.lerp(1, 0.65, overcast);

    _cachedEnvIntensity =
      sampleTripletScalar(0.85, 0.52, 0.26, clamped) * THREE.MathUtils.lerp(1, 0.85 - typhoon * 0.12, overcast);
    renderer.toneMappingExposure = sampleTripletScalar(1.06, 1.08, 1.16, clamped);

    setFlagSunState(
      rig.keyLight.position,
      rig.keyLight.color,
      rig.keyLight.intensity,
      overcast,
    );

    _cachedBgHex = rig.bgColor.getHex();
    _cachedKeyIntensity = rig.keyLight.intensity;
  }

  // Always restore base environmentIntensity before caller multiplies cpuBudget.envIntensityMul
  scene.environmentIntensity = _cachedEnvIntensity;

  // Wet rain / typhoon specular sheen on stone & roof tiles (only update when rain factor changes)
  if (Math.abs(rain - _cachedRainShininess) > 1e-4) {
    _cachedRainShininess = rain;
    if (mats.courtyardFloor instanceof THREE.MeshPhongMaterial) mats.courtyardFloor.shininess = THREE.MathUtils.lerp(8, 76 + typhoon * 28, rain);
    if (mats.flagstone instanceof THREE.MeshPhongMaterial) mats.flagstone.shininess = THREE.MathUtils.lerp(14, 92 + typhoon * 24, rain);
    if (mats.roofTile instanceof THREE.MeshPhongMaterial) mats.roofTile.shininess = THREE.MathUtils.lerp(18, 86 + typhoon * 26, rain);
  }

  // Gradual winter snow accumulation on roofs, grounds, grass & foliage (only update when accum changes)
  if (Math.abs(accum - _cachedAccum) > 1e-4) {
    _cachedAccum = accum;
    mats.roofTile.color.copy(_baseRoofTile).lerp(_snowRoofTint, accum * 0.78);
    mats.roofRidge.color.copy(_baseRoofRidge).lerp(_snowWhite, accum * 0.72);
    mats.hutongGround.color.copy(_baseHutongGround).lerp(_snowGroundTint, accum * 0.75);
    mats.fieldGrass.color.copy(_baseFieldGrass).lerp(_snowWhite, accum * 0.68);
    mats.courtyardFloor.color.copy(_baseCourtyardFloor).lerp(_snowRoofTint, accum * 0.48);
    mats.foliageGreen.color.copy(_baseWhite).lerp(_snowWhite, accum * 0.45);
  }

  // 5. Night Sky Stars & Moon fade under overcast rain/snow or daylight
  const skyClear = 1 - overcast * 0.92;
  const nightVis = THREE.MathUtils.smoothstep(clamped, 0.38, 0.92) * skyClear;
  if (Math.abs(nightVis - _cachedNightVis) > 1e-4) {
    _cachedNightVis = nightVis;
    built.starMaterial.opacity = nightVis * 0.88;
    built.starPoints.visible = nightVis > 0.01;

    const moonMat = built.moonMesh.material as THREE.MeshBasicMaterial;
    const haloMat = built.moonHalo.material as THREE.MeshBasicMaterial;
    moonMat.opacity = nightVis * 0.96;
    haloMat.opacity = nightVis * 0.16;
    built.moonMesh.visible = nightVis > 0.01;
    built.moonHalo.visible = nightVis > 0.01;
  }

  // 6. Palace Lanterns, Shrine Altar Light, Construction Site Lanterns & Window Glow
  const duskGlow = THREE.MathUtils.smoothstep(clamped, 0.22, 0.78);
  const glowFactor = lanternsOn ? Math.max(duskGlow, overcast * 0.45) : 0;
  const glowActive = glowFactor > 0.001 || lanternsOn;

  // Subtle warm candle breathing when lanterns are lit
  const breath = glowActive
    ? 1.0 + Math.sin(elapsedSec * 2.4) * 0.045 + Math.sin(elapsedSec * 5.1) * 0.02
    : 1.0;

  if (glowActive || _cachedGlowActive) {
    mats.lanternSilk.emissiveIntensity = (lanternsOn ? Math.max(0.14, glowFactor * 2.65) : 0) * breath;
    mats.siteLanternGlow.emissiveIntensity = (lanternsOn ? Math.max(0.2, glowFactor * 3.1) : 0) * breath;
    mats.latticeWindow.emissiveIntensity = glowFactor * 1.48;

    // Zhengfang shrine interior light stays gently illuminated so deities are always clear when door opens
    if (built.shrineLight) {
      built.shrineLight.intensity = (1.65 + glowFactor * 2.4) * breath;
    }

    // Never toggle .visible on PointLights to avoid WebGL shader recompiles
    for (let i = 0; i < built.lanternLights.length; i++) {
      const base = built.lanternBaseIntensities[i];
      const phase = glowFactor > 0.001 ? Math.sin(elapsedSec * 2.2 + i * 1.3) * 0.05 : 0;
      built.lanternLights[i].intensity = base * glowFactor * (1 + phase);
    }

    if (siteLights) {
      for (let i = 0; i < siteLights.length; i++) {
        const phase = glowFactor > 0.001 ? Math.sin(elapsedSec * 2.6 + i * 1.9) * 0.06 : 0;
        siteLights[i].intensity = 10.5 * glowFactor * (1 + phase);
      }
    }
    _cachedGlowActive = glowFactor > 0.001 || lanternsOn;
  }

  // Gentle breeze sway on hanging palace lanterns (stronger in rain, violent whipping in typhoon)
  const windAmp = 1 + rain * 1.15 + typhoon * 3.85;
  const lanternFreq = 1.35 + typhoon * 1.9;
  for (let i = 0; i < built.lanternGroups.length; i++) {
    const sway = Math.sin(elapsedSec * lanternFreq + i * 0.9) * 0.032 * windAmp + typhoon * 0.14;
    built.lanternGroups[i].rotation.z = sway;
    built.lanternGroups[i].rotation.x =
      Math.cos(elapsedSec * (1.05 + typhoon * 1.6) + i * 1.1) * 0.018 * windAmp;
  }

  // Night courtyard fireflies floating gently around trees (hide in heavy rain)
  built.fireflyPoints.visible = nightVis > 0.05;
  if (built.fireflyPoints.visible) {
    built.fireflyMaterial.opacity = nightVis * (0.55 + Math.sin(elapsedSec * 2.0) * 0.2);
    built.fireflyPoints.position.y = Math.sin(elapsedSec * 0.75) * 0.18;
    built.fireflyPoints.rotation.y = elapsedSec * 0.03;
  }
}
