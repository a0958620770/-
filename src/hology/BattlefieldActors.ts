import {
  Actor,
  ActorLifetime,
  BaseActor,
  inject,
  ViewController,
  World,
} from '@hology/core/gameplay';
import { RenderingView } from '@hology/core/rendering';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CAMERA_PRESETS } from '../scene/cameraPresets';
import {
  buildChiangFirstPersonViewmodel,
  ChiangFpViewmodelHandle,
} from '../scene/chiangCommander';
import { buildConstructionCrew, ConstructionCrewHandle } from '../scene/constructionCrew';
import {
  buildCourtyardChessSystem,
  CourtyardChessSystemHandle,
} from '../scene/courtyardChessSystem';
import {
  applyDayNightAtmosphere,
  createLightingRig,
  FxLightOut,
  LightingRig,
} from '../scene/dayNightSystem';
import { buildFarmlandSystem, FarmlandSystemHandle } from '../scene/farmlandSystem';
import { setGlobalWindState } from '../scene/flagAnimation';
import { buildFirefightSystem, FirefightSystemHandle } from '../scene/firefightSystem';
import { buildFireSystem, FireSystemHandle } from '../scene/fireSystem';
import { buildFireworkSystem, FireworkSystemHandle } from '../scene/fireworkSystem';
import { buildHerbMountainSystem, HerbMountainSystemHandle } from '../scene/herbMountainSystem';
import { buildMarketSystem, MarketSystemHandle } from '../scene/marketSystem';
import { createSiheyuanMaterials, SiheyuanMaterials } from '../scene/materials';
import { createSoldierBatchRenderer, SoldierBatchHandle } from '../scene/meshOptimizer';
import { buildMineSystem, MineSystemHandle } from '../scene/mineSystem';
import { NANJING_FORWARD_SHIFT_Z } from '../scene/nanjingCitySystem';
import { buildRainSystem, RainSystemHandle } from '../scene/rainSystem';
import {
  ArmyDirectControlInput,
  buildSentrySystem,
  ChiangControlInput,
  PoliceCompanyControlInput,
  SentrySystemHandle,
} from '../scene/sentrySystem';
import {
  buildSiheyuanScene,
  DestructibleBuildingTarget,
  SiheyuanBuildResult,
} from '../scene/siheyuanBuilder';
import { buildSnowSystem, SnowSystemHandle } from '../scene/snowSystem';
import { buildStableSystem, StableSystemHandle } from '../scene/stableSystem';
import { buildTeaPavilionSystem, TeaPavilionSystemHandle } from '../scene/teaPavilionSystem';
import { createProceduralTextures, ProceduralTextureSet } from '../scene/textures';
import { BattlefieldBridgeService } from './BattlefieldBridgeService';
import { SiheyuanHologyRenderingView } from './SiheyuanHologyRenderingView';

// Pre-allocated scratch helpers (zero GC per frame)
const _camGoal = new THREE.Vector3();
const _targetGoal = new THREE.Vector3();
const _moveForward = new THREE.Vector3();
const _moveRight = new THREE.Vector3();
const _moveDelta = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.02);
const _groundHit = new THREE.Vector3();
const _chiangPos = new THREE.Vector3();
const _chiangFollowGoal = new THREE.Vector3();
const _chiangLookAt = new THREE.Vector3();
const _policePos = new THREE.Vector3();
const _policeFollowGoal = new THREE.Vector3();
const _lightningSkyColor = new THREE.Color('#dceeff');
const _fxCand: FxLightOut = {
  active: false,
  intensity: 0,
  x: 0,
  y: 0,
  z: 0,
  color: 0xffb84d,
  distance: 48,
};
const _fxBest: FxLightOut = {
  active: false,
  intensity: 0,
  x: 0,
  y: 0,
  z: 0,
  color: 0xffb84d,
  distance: 48,
};

const _chiangPoseScratch = {
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  moving: false,
  sprinting: false,
  firing: false,
  rallying: false,
  shotSeq: 0,
  nearShoeShop: false,
  nearWeaponShop: false,
};

const _chiangCrosshairScratch = {
  onEnemy: false,
  hitSeq: 0,
  headshot: false,
  friendlyFireSeq: 0,
};

/**
 * Actor 1: Owns procedural PBR/Lambert textures, materials, sky/day-night rig,
 * rain/snow/firework/fire/firefight VFX systems, and the single pooled FX light.
 */
@Actor({ lifetime: ActorLifetime.scene, placeable: false })
export class AtmosphereWeatherActor extends BaseActor {
  readonly view = inject(RenderingView) as unknown as SiheyuanHologyRenderingView;
  readonly bridge: BattlefieldBridgeService = this.view.bridge;
  readonly world = inject(World);

  textures!: ProceduralTextureSet;
  materials!: SiheyuanMaterials;
  rig!: LightingRig;
  rainSystem!: RainSystemHandle;
  snowSystem!: SnowSystemHandle;
  fireworkSystem!: FireworkSystemHandle;
  fireSystem!: FireSystemHandle;
  firefightSystem!: FirefightSystemHandle;

  private fireworksCurrent = 0;
  private fireCurrent = 0;
  private suppressionProgress = 0;
  private extinguishNotified = false;
  private effectiveFireIntensity = 0;
  private lastSiheyuanVisible = true;
  private lastTimeDiff = 0;

  private crewSiteLights: THREE.PointLight[] | null = null;
  private builtRef: SiheyuanBuildResult | null = null;
  private sentryRef: SentrySystemHandle | null = null;

  private lastKeyX = -9999;
  private lastKeyY = -9999;
  private lastKeyZ = -9999;

  onInit(): void {
    const isSoftwareGl = this.view.isSoftwareGl;
    const isLowEndIGpu = this.view.isLowEndIGpu;
    const isUltraLow = isSoftwareGl || isLowEndIGpu;
    const maxAniso = isUltraLow
      ? 1
      : this.bridge.performanceMode
        ? 2
        : Math.min(this.view.renderer.capabilities.getMaxAnisotropy(), 8);

    this.textures = createProceduralTextures(maxAniso);
    this.materials = createSiheyuanMaterials(this.textures, isUltraLow);
    this.rig = createLightingRig(this.world.scene, isSoftwareGl, isLowEndIGpu);

    this.rainSystem = buildRainSystem(isUltraLow, (intensity) => {
      this.bridge.callbacks.onThunder?.(intensity);
    });
    this.object.add(this.rainSystem.group);

    this.snowSystem = buildSnowSystem(this.textures.softGlowMap, isUltraLow);
    this.object.add(this.snowSystem.group);

    this.fireworkSystem = buildFireworkSystem(this.textures.softGlowMap, isUltraLow, () => {
      this.bridge.callbacks.onFireworkBurst?.();
    });
    this.object.add(this.fireworkSystem.group);

    this.fireSystem = buildFireSystem(isUltraLow);
    this.object.add(this.fireSystem.group);

    this.firefightSystem = buildFirefightSystem(this.materials, isUltraLow);
    this.object.add(this.firefightSystem.group);

    this.bridge.timeCurrent = this.bridge.timeTarget;
    this.bridge.rainCurrent = this.bridge.raining ? 1 : 0;
    this.bridge.typhoonCurrent = this.bridge.typhoon ? 1 : 0;
    this.bridge.snowCurrent = this.bridge.snowing ? 1 : 0;
    this.bridge.snowAccum = this.bridge.snowing ? 1 : 0;
    this.fireworksCurrent = this.bridge.fireworks ? 1 : 0;
    this.fireCurrent = this.bridge.onFire ? 1 : 0;
    this.bridge.extinguishCurrent = this.bridge.extinguishing ? 1 : 0;
    this.bridge.badWeather =
      this.bridge.rainCurrent >= 0.45 ||
      this.bridge.typhoonCurrent >= 0.45 ||
      this.bridge.snowCurrent >= 0.45;
    this.bridge.fireActive = this.fireCurrent >= 0.35;
    this.bridge.siheyuanVisible = !this.bridge.hideSiheyuan;
    this.lastSiheyuanVisible = this.bridge.siheyuanVisible;

    this.view.sunDirGetter = () => this.rig.keyLight.position;
    this.view.skyTintGetter = () =>
      this.world.scene.background instanceof THREE.Color
        ? this.world.scene.background
        : this.rig.bgColor;
    this.view.weatherWetnessGetter = () =>
      Math.max(
        this.bridge.rainCurrent * 0.92,
        this.bridge.typhoonCurrent,
        this.bridge.snowCurrent * 0.25,
      );
    this.view.keyLightShadowSync = (enabled: boolean) => {
      this.rig.keyLight.castShadow = enabled;
    };
  }

  bindCollaborators(
    built: SiheyuanBuildResult,
    crewSiteLights: THREE.PointLight[],
    sentry: SentrySystemHandle,
  ): void {
    this.builtRef = built;
    this.crewSiteLights = crewSiteLights;
    this.sentryRef = sentry;

    this.rainSystem.update(
      0,
      0,
      this.bridge.rainCurrent,
      this.bridge.timeCurrent,
      this.bridge.typhoonCurrent,
    );
    this.snowSystem.update(0, 0, this.bridge.snowCurrent, this.bridge.timeCurrent);
    this.fireworkSystem.update(0, 0, this.fireworksCurrent);
    this.fireSystem.update(
      0,
      0,
      this.fireCurrent,
      Math.max(this.bridge.rainCurrent, this.bridge.typhoonCurrent),
    );
    this.firefightSystem.update(0, 0, this.bridge.extinguishCurrent, this.fireCurrent);
    applyDayNightAtmosphere(
      this.bridge.timeCurrent,
      this.bridge.lanternsOn,
      0,
      this.world.scene,
      this.view.renderer,
      this.rig,
      this.materials,
      built,
      crewSiteLights,
      this.bridge.rainCurrent,
      this.bridge.snowCurrent,
      this.bridge.snowAccum,
      this.bridge.typhoonCurrent,
    );
  }

  onUpdate(delta: number): void {
    const targetT = this.bridge.timeTarget;
    const timeDiff = Math.abs(targetT - this.bridge.timeCurrent);
    this.lastTimeDiff = timeDiff;
    if (timeDiff > 0.0008) {
      this.bridge.timeCurrent = THREE.MathUtils.damp(this.bridge.timeCurrent, targetT, 4.5, delta);
    } else {
      this.bridge.timeCurrent = targetT;
    }

    const typhoonGoal = this.bridge.typhoon ? 1 : 0;
    this.bridge.typhoonCurrent =
      Math.abs(typhoonGoal - this.bridge.typhoonCurrent) > 0.001
        ? THREE.MathUtils.damp(this.bridge.typhoonCurrent, typhoonGoal, 2.2, delta)
        : typhoonGoal;

    const rainGoal = this.bridge.raining || this.bridge.typhoon ? 1 : 0;
    this.bridge.rainCurrent =
      Math.abs(rainGoal - this.bridge.rainCurrent) > 0.001
        ? THREE.MathUtils.damp(this.bridge.rainCurrent, rainGoal, 3.0, delta)
        : rainGoal;

    const snowGoal = this.bridge.snowing ? 1 : 0;
    this.bridge.snowCurrent =
      Math.abs(snowGoal - this.bridge.snowCurrent) > 0.001
        ? THREE.MathUtils.damp(this.bridge.snowCurrent, snowGoal, 2.5, delta)
        : snowGoal;

    if (this.bridge.snowing && this.bridge.typhoonCurrent < 0.3) {
      this.bridge.snowAccum = Math.min(1, this.bridge.snowAccum + delta * 0.2);
    } else {
      const meltSpeed = this.bridge.typhoon
        ? 0.9
        : this.bridge.raining
          ? 0.55
          : 0.28;
      this.bridge.snowAccum = Math.max(0, this.bridge.snowAccum - delta * meltSpeed);
    }

    const fireworksGoal = this.bridge.fireworks ? 1 : 0;
    this.fireworksCurrent =
      Math.abs(fireworksGoal - this.fireworksCurrent) > 0.001
        ? THREE.MathUtils.damp(this.fireworksCurrent, fireworksGoal, 4.0, delta)
        : fireworksGoal;

    const fireGoal = this.bridge.onFire ? 1 : 0;
    if (fireGoal === 0) {
      this.suppressionProgress = 0;
      this.extinguishNotified = false;
    }
    this.fireCurrent =
      Math.abs(fireGoal - this.fireCurrent) > 0.001
        ? THREE.MathUtils.damp(this.fireCurrent, fireGoal, 2.8, delta)
        : fireGoal;

    const extinguishGoal = this.bridge.extinguishing ? 1 : 0;
    this.bridge.extinguishCurrent =
      Math.abs(extinguishGoal - this.bridge.extinguishCurrent) > 0.001
        ? THREE.MathUtils.damp(this.bridge.extinguishCurrent, extinguishGoal, 3.6, delta)
        : extinguishGoal;

    if (
      this.bridge.onFire &&
      this.bridge.extinguishing &&
      this.bridge.extinguishCurrent > 0.72
    ) {
      this.suppressionProgress = Math.min(1, this.suppressionProgress + 0.115 * delta);
      if (this.suppressionProgress >= 1 && !this.extinguishNotified) {
        this.extinguishNotified = true;
        this.bridge.callbacks.onFireExtinguished?.();
      }
    } else if (!this.bridge.extinguishing && this.suppressionProgress > 0) {
      this.suppressionProgress = Math.max(0, this.suppressionProgress - 0.18 * delta);
    }

    this.effectiveFireIntensity = this.fireCurrent * Math.max(0, 1 - this.suppressionProgress);
    this.bridge.badWeather =
      this.bridge.rainCurrent >= 0.45 ||
      this.bridge.typhoonCurrent >= 0.45 ||
      this.bridge.snowCurrent >= 0.45;
    this.bridge.fireActive = this.effectiveFireIntensity >= 0.35;
    this.bridge.siheyuanVisible = !this.bridge.hideSiheyuan;
    this.bridge.combatActive =
      this.bridge.sentryDefense ||
      this.bridge.enemyArtilleryActive ||
      this.bridge.enemyTanksAttack ||
      this.bridge.ijaAttack ||
      this.bridge.enemyAirAttack ||
      this.bridge.enemyNavyAttack;

    this.fireSystem.group.visible = this.bridge.siheyuanVisible;
    this.firefightSystem.group.visible = this.bridge.siheyuanVisible;
  }

  onLateUpdate(delta: number): void {
    const elapsed = this.bridge.elapsedSec;
    const scene = this.world.scene;
    const typhoonLvl = this.bridge.typhoonCurrent;
    const rainLvl = this.bridge.rainCurrent;
    const snowLvl = this.bridge.snowCurrent;
    const stormLvl = Math.max(rainLvl * 0.48, typhoonLvl);
    const gustWave = 0.5 + 0.5 * Math.sin(elapsed * 0.42 + Math.sin(elapsed * 0.17) * 1.4);
    const windSpeed = 1.0 + rainLvl * 0.42 + snowLvl * 0.22 + typhoonLvl * (1.85 + gustWave * 0.85);
    const gustiness = 0.24 + rainLvl * 0.2 + typhoonLvl * 0.56;
    const windAngle = Math.sin(elapsed * 0.28) * (0.18 + typhoonLvl * 0.42);
    setGlobalWindState(windSpeed, gustiness, stormLvl, typhoonLvl, windAngle);

    this.rainSystem.update(elapsed, delta, rainLvl, this.bridge.timeCurrent, typhoonLvl);
    this.snowSystem.update(elapsed, delta, snowLvl, this.bridge.timeCurrent);
    this.fireworkSystem.update(elapsed, delta, this.fireworksCurrent);
    this.fireSystem.update(
      elapsed,
      delta,
      this.effectiveFireIntensity,
      Math.max(rainLvl, typhoonLvl),
    );
    this.firefightSystem.update(
      elapsed,
      delta,
      this.bridge.extinguishCurrent,
      this.effectiveFireIntensity,
    );

    if (this.builtRef && this.crewSiteLights) {
      applyDayNightAtmosphere(
        this.bridge.timeCurrent,
        this.bridge.lanternsOn,
        elapsed,
        scene,
        this.view.renderer,
        this.rig,
        this.materials,
        this.builtRef,
        this.crewSiteLights,
        rainLvl,
        snowLvl,
        this.bridge.snowAccum,
        typhoonLvl,
      );
    }

    const thunderFlash = this.rainSystem.getFlashIntensity();
    if (thunderFlash > 0.01) {
      if (scene.background instanceof THREE.Color) {
        scene.background.lerp(_lightningSkyColor, thunderFlash * 0.62);
      }
      if (scene.fog instanceof THREE.Fog || scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.lerp(_lightningSkyColor, thunderFlash * 0.58);
      }
      this.rig.hemiLight.intensity += thunderFlash * 2.35;
      this.rig.keyLight.intensity += thunderFlash * 1.45;
      this.rig.rimLight.intensity += thunderFlash * 0.85;
    }

    _fxBest.active = false;
    _fxBest.intensity = 0;
    const pickFx = (fn: (out: FxLightOut) => void) => {
      fn(_fxCand);
      if (_fxCand.active && _fxCand.intensity > _fxBest.intensity) {
        _fxBest.active = true;
        _fxBest.intensity = _fxCand.intensity;
        _fxBest.x = _fxCand.x;
        _fxBest.y = _fxCand.y;
        _fxBest.z = _fxCand.z;
        _fxBest.color = _fxCand.color;
        _fxBest.distance = _fxCand.distance;
      }
    };
    pickFx(this.rainSystem.getFxLight);
    pickFx(this.fireworkSystem.getFxLight);
    pickFx(this.fireSystem.getFxLight);
    if (this.sentryRef) {
      pickFx(this.sentryRef.getFxLight);
    }

    if (_fxBest.active && _fxBest.intensity > 0.01) {
      this.rig.fxPointLight.intensity = _fxBest.intensity;
      this.rig.fxPointLight.position.set(_fxBest.x, _fxBest.y, _fxBest.z);
      this.rig.fxPointLight.color.setHex(_fxBest.color);
      this.rig.fxPointLight.distance = _fxBest.distance;
    } else {
      this.rig.fxPointLight.intensity = 0;
    }

    scene.environmentIntensity *= this.view.cpuTurbo.getBudget().envIntensityMul;

    const kx = this.rig.keyLight.position.x;
    const ky = this.rig.keyLight.position.y;
    const kz = this.rig.keyLight.position.z;
    if (kx !== this.lastKeyX || ky !== this.lastKeyY || kz !== this.lastKeyZ) {
      this.lastKeyX = kx;
      this.lastKeyY = ky;
      this.lastKeyZ = kz;
      this.rig.keyLight.updateMatrixWorld(false);
    }
    if (this.rig.fxPointLight.intensity > 0 && this.rig.fxPointLight.parent) {
      this.rig.fxPointLight.updateMatrixWorld(false);
    }
    if (rainLvl > 0.005 || typhoonLvl > 0.005) this.rainSystem.group.updateMatrixWorld(true);
    if (snowLvl > 0.005) this.snowSystem.group.updateMatrixWorld(true);
    if (this.fireworksCurrent > 0.005) this.fireworkSystem.group.updateMatrixWorld(true);
    if (this.bridge.siheyuanVisible && this.effectiveFireIntensity > 0.005) {
      this.fireSystem.group.updateMatrixWorld(true);
    }
    if (this.bridge.siheyuanVisible && this.bridge.extinguishCurrent > 0.005) {
      this.firefightSystem.group.updateMatrixWorld(true);
    }

    const siheyuanToggled = this.bridge.siheyuanVisible !== this.lastSiheyuanVisible;
    this.lastSiheyuanVisible = this.bridge.siheyuanVisible;
    if (siheyuanToggled || this.lastTimeDiff > 0.015) {
      this.view.needsShadowRefresh = true;
    }
  }

  onEndPlay(): void {
    this.view.sunDirGetter = null;
    this.view.skyTintGetter = null;
    this.view.weatherWetnessGetter = null;
    this.view.keyLightShadowSync = null;
    this.rainSystem?.dispose();
    this.snowSystem?.dispose();
    this.fireworkSystem?.dispose();
    this.fireSystem?.dispose();
    this.firefightSystem?.dispose();
    this.materials?.dispose();
    this.textures?.dispose();
  }
}

/**
 * Actor 2: Owns Commander Camera, OrbitControls, Chiang First-Person viewmodel,
 * WASD / D-Pad movement, Pointer Lock & click-to-command raycasting.
 */
@Actor({ lifetime: ActorLifetime.scene, placeable: false })
export class CommanderViewActor extends BaseActor {
  readonly view = inject(RenderingView) as unknown as SiheyuanHologyRenderingView;
  readonly bridge: BattlefieldBridgeService = this.view.bridge;
  readonly viewController = inject(ViewController);
  readonly world = inject(World);

  camera!: THREE.PerspectiveCamera;
  controls!: OrbitControls;
  chiangFpViewmodel!: ChiangFpViewmodelHandle;

  readonly baseFov = 44;
  chiangInput: ChiangControlInput = {
    active: false,
    moveX: 0,
    moveZ: 0,
    sprint: false,
    clickMoveTarget: null,
    fireNonce: 0,
    fireHeld: false,
    reloading: false,
    jumpNonce: 0,
    rallyNonce: 0,
    strikeNonce: 0,
    resetNonce: 0,
    firstPerson: false,
    weapon: 'c96',
    aiming: false,
    aimYaw: 0,
    aimPitch: 0,
    eyeBobY: 0,
  };
  armyInput: ArmyDirectControlInput = {
    active: false,
    moveX: 0,
    moveZ: 0,
    sprint: false,
    fireAllowed: true,
    formation: 'square',
    volleyNonce: 0,
    clickMoveTarget: null,
  };
  policeInput: PoliceCompanyControlInput = {
    active: false,
    moveX: 0,
    moveZ: 0,
    sprint: false,
    fireAllowed: true,
    formation: 'cordon',
    volleyNonce: 0,
    reinforceNonce: 0,
    deployHqNonce: 0,
    deployMarketNonce: 0,
    garrisonNanjing: false,
    clickMoveTarget: null,
  };
  animatingCam = false;

  private readonly fpGeos: THREE.BufferGeometry[] = [];
  private readonly fpMats: THREE.Material[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly pressedKeys = new Set<string>();
  private readonly savedOrbitPos = new THREE.Vector3(...CAMERA_PRESETS[0].position);
  private readonly savedOrbitTarget = new THREE.Vector3(...CAMERA_PRESETS[0].target);

  private downX = 0;
  private downY = 0;
  private fpDragging = false;
  private fpMouseFireHeld = false;
  private fpMouseAimHeld = false;
  private fpPointerLocked = false;
  private fpCursorInit = false;
  private fpCursorOverCanvas = false;
  private fpMouseNormX = 0;
  private fpLastX = 0;
  private fpLastY = 0;
  private fpYaw = 0;
  private fpPitch = -0.02;
  private fpBobPhase = 0;
  private fpAdsAmt = 0;
  private fpRecoilPitch = 0;
  private fpRecoilPitchVel = 0;
  private fpRecoilYaw = 0;
  private fpRecoilRoll = 0;
  private fpRecoilFov = 0;
  private lastFpShotSeq = 0;
  private fpActivePrev = false;
  private fpAimReported = false;
  private lastCrosshairOnEnemy = false;
  private lastCrosshairHitSeq = 0;
  private lastCrosshairFfSeq = 0;
  private lastNearShoeShop = false;
  private lastNearWeaponShop = false;
  private fpReloadProgress = 0;
  private fpReloadPrev = false;
  private lastFpResetNonce = 0;
  private chiangSpaceJumpCount = 0;
  private inspectActivePrev = false;
  private inspectTransitioning = false;
  private inspectReturning = false;
  private readonly savedInspectPos = new THREE.Vector3();
  private readonly savedInspectTarget = new THREE.Vector3();
  private savedInspectFov = 56;
  private savedInspectControlsEnabled = true;
  private readonly inspectGoalPos = new THREE.Vector3();
  private readonly inspectGoalTarget = new THREE.Vector3();
  private inspectGoalFov = 42;
  private lastInspectChiangX = 0;
  private lastInspectChiangY = 0;
  private lastInspectChiangZ = 0;
  private inspectHasChiangAnchor = false;

  private mainDoorTargets: THREE.Object3D[] = [];
  private destructibleBuildings: DestructibleBuildingTarget[] = [];
  private sentryRef: SentrySystemHandle | null = null;
  private teardownListeners: (() => void) | null = null;

  onInit(): void {
    const initialPreset = CAMERA_PRESETS[0];
    const width = this.view.container.clientWidth || window.innerWidth || 1280;
    const height = this.view.container.clientHeight || window.innerHeight || 720;

    this.camera = new THREE.PerspectiveCamera(this.baseFov, width / height, 0.08, 480);
    this.camera.position.set(...initialPreset.position);
    this.world.scene.add(this.camera);

    const canvas = this.view.renderer.domElement;
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(...initialPreset.target);
    this.controls.enableDamping = !this.view.isSoftwareGl;
    this.controls.dampingFactor = 0.065;
    this.controls.minDistance = 2.2;
    this.controls.maxDistance = 128;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.03;
    this.controls.minPolarAngle = 0.14;
    this.controls.autoRotateSpeed = 0.65;
    this.controls.update();

    this.viewController.setCamera(this.camera);
    this.lastFpResetNonce = this.bridge.chiangResetNonce;
    this.bindInputListeners(canvas);
  }

  attachViewmodelAndTargets(
    materials: SiheyuanMaterials,
    built: SiheyuanBuildResult,
    sentry: SentrySystemHandle,
  ): void {
    this.mainDoorTargets = built.mainDoorTargets;
    this.destructibleBuildings = built.destructibleBuildings;
    this.sentryRef = sentry;

    this.chiangFpViewmodel = buildChiangFirstPersonViewmodel(
      materials,
      (g) => {
        this.fpGeos.push(g);
        return g;
      },
      (m) => {
        this.fpMats.push(m);
        return m;
      },
    );
    this.camera.add(this.chiangFpViewmodel.group);
  }

  private bindInputListeners(canvas: HTMLCanvasElement): void {
    const requestFpPointerLock = () => {
      if (this.bridge.chiangInspectActive) return;
      if (document.pointerLockElement === canvas) return;
      try {
        const res = canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch {
        // Free mouse-follow fallback still works
      }
    };

    const handlePointerLockChange = () => {
      this.fpPointerLocked = document.pointerLockElement === canvas;
      this.fpCursorInit = false;
      this.bridge.callbacks.onChiangPointerLockChange?.(this.fpPointerLocked);
      this.bridge.wakeRender();
    };
    const handleCanvasContextMenu = (e: MouseEvent) => {
      if (this.bridge.chiangControlActive && !this.bridge.chiangInspectActive) {
        e.preventDefault();
      }
    };
    const handleCanvasPointerLeave = () => {
      this.fpCursorInit = false;
      this.fpCursorOverCanvas = false;
    };
    const syncFpMouseButtons = (buttons: number, engageLock: boolean) => {
      const leftHeld = (buttons & 1) !== 0;
      const rightHeld = (buttons & 2) !== 0;
      this.fpMouseFireHeld = leftHeld;
      this.fpMouseAimHeld = rightHeld;
      if (engageLock && (leftHeld || rightHeld)) requestFpPointerLock();
      if (leftHeld || rightHeld) this.bridge.wakeRender();
    };
    const handleCanvasMouseDown = (e: MouseEvent) => {
      if (!this.bridge.chiangControlActive || this.bridge.chiangInspectActive) return;
      if (e.button === 0 || e.button === 2) {
        if (e.button === 2) e.preventDefault();
        if (e.button === 0) this.fpMouseFireHeld = true;
        if (e.button === 2) this.fpMouseAimHeld = true;
        if (typeof e.buttons === 'number' && e.buttons !== 0) {
          this.fpMouseFireHeld = this.fpMouseFireHeld || (e.buttons & 1) !== 0;
          this.fpMouseAimHeld = this.fpMouseAimHeld || (e.buttons & 2) !== 0;
        }
        requestFpPointerLock();
        this.bridge.wakeRender();
      }
    };
    const handleWindowMouseUp = (e: MouseEvent) => {
      if (e.button === 0) this.fpMouseFireHeld = false;
      if (e.button === 2) this.fpMouseAimHeld = false;
      if (typeof e.buttons === 'number') {
        this.fpMouseFireHeld = (e.buttons & 1) !== 0;
        this.fpMouseAimHeld = (e.buttons & 2) !== 0;
      }
    };
    const handlePointerDown = (e: PointerEvent) => {
      this.downX = e.clientX;
      this.downY = e.clientY;
      if (this.bridge.chiangControlActive && !this.bridge.chiangInspectActive) {
        if (e.pointerType === 'mouse') {
          if (e.button === 2) e.preventDefault();
          if (typeof e.buttons === 'number' && e.buttons !== 0) {
            syncFpMouseButtons(e.buttons, true);
          } else {
            if (e.button === 0) this.fpMouseFireHeld = true;
            if (e.button === 2) this.fpMouseAimHeld = true;
            requestFpPointerLock();
            this.bridge.wakeRender();
          }
        } else if (e.button === 0) {
          this.fpDragging = true;
          this.fpLastX = e.clientX;
          this.fpLastY = e.clientY;
          this.bridge.wakeRender();
        }
      }
    };
    const handleWindowPointerMove = (e: PointerEvent) => {
      if (!this.bridge.chiangControlActive || this.bridge.chiangInspectActive) {
        this.fpDragging = false;
        this.fpMouseFireHeld = false;
        this.fpMouseAimHeld = false;
        this.fpCursorInit = false;
        this.fpCursorOverCanvas = false;
        return;
      }
      if (e.pointerType === 'mouse' && typeof e.buttons === 'number') {
        const leftNow = (e.buttons & 1) !== 0;
        const rightNow = (e.buttons & 2) !== 0;
        if (leftNow !== this.fpMouseFireHeld || rightNow !== this.fpMouseAimHeld) {
          const onTarget = document.pointerLockElement === canvas || e.target === canvas;
          if (onTarget || (!leftNow && !rightNow)) {
            this.fpMouseFireHeld = leftNow && (onTarget || this.fpMouseFireHeld);
            this.fpMouseAimHeld = rightNow && (onTarget || this.fpMouseAimHeld);
            if (this.fpMouseFireHeld || this.fpMouseAimHeld) this.bridge.wakeRender();
          }
        }
      }

      const isAimingNow = this.fpMouseAimHeld || this.bridge.chiangAiming;
      if (document.pointerLockElement === canvas) {
        const dx = THREE.MathUtils.clamp(e.movementX || 0, -140, 140);
        const dy = THREE.MathUtils.clamp(e.movementY || 0, -140, 140);
        if (dx !== 0 || dy !== 0) {
          const sens = isAimingNow ? 0.00145 : 0.0027;
          this.fpYaw -= dx * sens;
          this.fpPitch = THREE.MathUtils.clamp(this.fpPitch - dy * sens, -1.15, 1.15);
          this.bridge.wakeRender();
        }
        return;
      }

      if (e.pointerType === 'mouse') {
        const onCanvas = e.target === canvas;
        if (!onCanvas && !this.fpMouseFireHeld && !this.fpMouseAimHeld) {
          this.fpCursorInit = false;
          this.fpCursorOverCanvas = false;
          return;
        }
        this.fpCursorOverCanvas = onCanvas;
        const rect = canvas.getBoundingClientRect();
        if (rect.width > 0) {
          this.fpMouseNormX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        }
        if (!this.fpCursorInit) {
          this.fpLastX = e.clientX;
          this.fpLastY = e.clientY;
          this.fpCursorInit = true;
          return;
        }
        const dx = e.clientX - this.fpLastX;
        const dy = e.clientY - this.fpLastY;
        this.fpLastX = e.clientX;
        this.fpLastY = e.clientY;
        if (Math.abs(dx) < 180 && Math.abs(dy) < 180) {
          const sens = isAimingNow ? 0.0021 : 0.0039;
          this.fpYaw -= dx * sens;
          this.fpPitch = THREE.MathUtils.clamp(this.fpPitch - dy * sens, -1.15, 1.15);
          this.bridge.wakeRender();
        }
        return;
      }

      if (!this.fpDragging) return;
      const dx = e.clientX - this.fpLastX;
      const dy = e.clientY - this.fpLastY;
      this.fpLastX = e.clientX;
      this.fpLastY = e.clientY;
      const sens = isAimingNow ? 0.0022 : 0.0042;
      this.fpYaw -= dx * sens;
      this.fpPitch = THREE.MathUtils.clamp(this.fpPitch - dy * sens, -1.15, 1.15);
      this.bridge.wakeRender();
    };
    const handleWindowPointerEnd = (e?: PointerEvent) => {
      if (!e) {
        this.fpDragging = false;
        this.fpMouseFireHeld = false;
        this.fpMouseAimHeld = false;
        return;
      }
      if (e.pointerType === 'mouse' && typeof e.buttons === 'number') {
        this.fpMouseFireHeld = (e.buttons & 1) !== 0;
        this.fpMouseAimHeld = (e.buttons & 2) !== 0;
        if (!this.fpMouseFireHeld) this.fpDragging = false;
        return;
      }
      if (e.button === 0) {
        this.fpDragging = false;
        this.fpMouseFireHeld = false;
      }
      if (e.button === 2) {
        this.fpMouseAimHeld = false;
      }
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && typeof e.buttons === 'number') {
        this.fpMouseFireHeld = (e.buttons & 1) !== 0;
        this.fpMouseAimHeld = (e.buttons & 2) !== 0;
        if (!this.fpMouseFireHeld) this.fpDragging = false;
      } else {
        if (e.button === 0) {
          this.fpDragging = false;
          this.fpMouseFireHeld = false;
        }
        if (e.button === 2) this.fpMouseAimHeld = false;
      }
      if (this.bridge.chiangInspectActive) {
        return;
      }
      if (this.bridge.chiangControlActive && this.bridge.chiangFirstPerson) {
        if (e.pointerType !== 'mouse' && e.button === 0) {
          const dist = Math.hypot(e.clientX - this.downX, e.clientY - this.downY);
          if (dist <= 6) {
            this.bridge.callbacks.onChiangFpFire?.();
            this.bridge.wakeRender();
          }
        }
        return;
      }

      const dist = Math.hypot(e.clientX - this.downX, e.clientY - this.downY);
      if (dist > 6) return;
      const rect = canvas.getBoundingClientRect();
      this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);

      if (this.bridge.deployMode) {
        if (this.raycaster.ray.intersectPlane(_groundPlane, _groundHit)) {
          this.bridge.callbacks.onPlaceRallyPoint?.({
            x: THREE.MathUtils.clamp(_groundHit.x, -30, 30),
            z: THREE.MathUtils.clamp(_groundHit.z, -24, 36),
          });
        }
        return;
      }
      if (this.bridge.enemyAimMode) {
        if (this.raycaster.ray.intersectPlane(_groundPlane, _groundHit)) {
          this.bridge.callbacks.onSetEnemyTarget?.({
            x: THREE.MathUtils.clamp(_groundHit.x, -30, 30),
            z: THREE.MathUtils.clamp(_groundHit.z, -24, 36),
          });
        }
        return;
      }
      if (this.bridge.detonatePickMode && !this.bridge.hideSiheyuan) {
        for (let b = 0; b < this.destructibleBuildings.length; b++) {
          const bldg = this.destructibleBuildings[b];
          if (this.raycaster.intersectObject(bldg.group, true).length > 0) {
            this.bridge.callbacks.onDetonateBuilding?.(bldg.id);
            return;
          }
        }
        if (this.raycaster.ray.intersectPlane(_groundPlane, _groundHit)) {
          let bestBldg: DestructibleBuildingTarget | null = null;
          let bestDistSq = Infinity;
          for (let b = 0; b < this.destructibleBuildings.length; b++) {
            const bldg = this.destructibleBuildings[b];
            const dx = _groundHit.x - bldg.centerX;
            const dz = _groundHit.z - bldg.centerZ;
            const d2 = dx * dx + dz * dz;
            if (d2 < bestDistSq) {
              bestDistSq = d2;
              bestBldg = bldg;
            }
          }
          if (bestBldg && bestDistSq < 140) {
            this.bridge.callbacks.onDetonateBuilding?.(bestBldg.id);
          }
        }
        return;
      }
      if (this.bridge.friendlyArtAimMode) {
        if (this.raycaster.ray.intersectPlane(_groundPlane, _groundHit)) {
          this.bridge.callbacks.onSetFriendlyArtTarget?.({
            x: THREE.MathUtils.clamp(_groundHit.x, -36, 36),
            z: THREE.MathUtils.clamp(_groundHit.z, -20, 58.5),
          });
        }
        return;
      }
      if (this.bridge.navyAimMode) {
        if (this.raycaster.ray.intersectPlane(_groundPlane, _groundHit)) {
          this.bridge.callbacks.onSetNavyTarget?.({
            x: THREE.MathUtils.clamp(_groundHit.x, -36, 36),
            z: THREE.MathUtils.clamp(_groundHit.z, -35, 58.5),
          });
        }
        return;
      }
      if (this.bridge.mortarAimMode) {
        if (this.raycaster.ray.intersectPlane(_groundPlane, _groundHit)) {
          this.bridge.callbacks.onSetMortarTarget?.({
            x: THREE.MathUtils.clamp(_groundHit.x, -35, 35),
            z: THREE.MathUtils.clamp(_groundHit.z, -24, 58.5),
          });
        }
        return;
      }
      if (this.bridge.chiangControlActive) {
        if (this.raycaster.ray.intersectPlane(_groundPlane, _groundHit)) {
          this.bridge.chiangClickTarget = {
            x: THREE.MathUtils.clamp(_groundHit.x, -36, 36),
            z: THREE.MathUtils.clamp(_groundHit.z, -84, 45),
          };
          this.bridge.wakeRender();
        }
        return;
      }
      if (this.bridge.armyControlActive) {
        if (this.raycaster.ray.intersectPlane(_groundPlane, _groundHit)) {
          this.bridge.armyClickTarget = {
            x: THREE.MathUtils.clamp(_groundHit.x, -34, 34),
            z: THREE.MathUtils.clamp(_groundHit.z, -84, 43),
          };
          this.bridge.wakeRender();
        }
        return;
      }
      if (this.bridge.policeControlActive) {
        if (this.raycaster.ray.intersectPlane(_groundPlane, _groundHit)) {
          this.bridge.policeClickTarget = {
            x: THREE.MathUtils.clamp(_groundHit.x, -35, 35),
            z: THREE.MathUtils.clamp(_groundHit.z, -84, 44),
          };
          this.bridge.wakeRender();
        }
        return;
      }
      if (!this.bridge.hideSiheyuan && this.mainDoorTargets.length > 0) {
        if (this.raycaster.intersectObjects(this.mainDoorTargets, false).length > 0) {
          this.bridge.callbacks.onToggleMainDoors?.();
          return;
        }
      }
      const njGateTargets = this.sentryRef?.getNanjingGateTargets() ?? [];
      if (njGateTargets.length > 0) {
        const njHits = this.raycaster.intersectObjects(njGateTargets, true);
        const visibleHit = njHits.find((h) => {
          let cur: THREE.Object3D | null = h.object;
          while (cur) {
            if (!cur.visible) return false;
            cur = cur.parent;
          }
          return true;
        });
        if (visibleHit) {
          this.bridge.callbacks.onToggleNanjingGate?.();
        }
      }
    };

    const handleOrbitStart = () => {
      this.bridge.cameraTransition.active = false;
      this.inspectTransitioning = false;
      this.inspectReturning = false;
      this.bridge.callbacks.onUserOrbitStart?.();
      this.bridge.wakeRender();
    };
    const handleOrbitChange = () => {
      this.bridge.wakeRender();
    };
    const handleMoveKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space' && this.bridge.chiangControlActive) {
        e.preventDefault();
        if (!e.repeat) {
          this.chiangSpaceJumpCount += 1;
          this.bridge.wakeRender();
        }
        return;
      }
      if (
        e.code === 'KeyW' ||
        e.code === 'KeyA' ||
        e.code === 'KeyS' ||
        e.code === 'KeyD' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'ShiftLeft' ||
        e.code === 'ShiftRight' ||
        e.code === 'KeyJ'
      ) {
        if (e.code.startsWith('Arrow')) e.preventDefault();
        this.pressedKeys.add(e.code);
        this.bridge.wakeRender();
      }
    };
    const handleMoveKeyUp = (e: KeyboardEvent) => {
      this.pressedKeys.delete(e.code);
    };
    const handleWindowBlur = () => {
      this.pressedKeys.clear();
      this.fpDragging = false;
      this.fpMouseFireHeld = false;
      this.fpMouseAimHeld = false;
      this.fpCursorInit = false;
      this.fpCursorOverCanvas = false;
    };

    document.addEventListener('pointerlockchange', handlePointerLockChange);
    canvas.addEventListener('contextmenu', handleCanvasContextMenu);
    canvas.addEventListener('pointerleave', handleCanvasPointerLeave);
    canvas.addEventListener('mousedown', handleCanvasMouseDown);
    window.addEventListener('mouseup', handleWindowMouseUp);
    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', handleWindowPointerEnd);
    window.addEventListener('pointercancel', handleWindowPointerEnd);
    this.controls.addEventListener('start', handleOrbitStart);
    this.controls.addEventListener('change', handleOrbitChange);
    window.addEventListener('keydown', handleMoveKeyDown);
    window.addEventListener('keyup', handleMoveKeyUp);
    window.addEventListener('blur', handleWindowBlur);

    this.teardownListeners = () => {
      document.removeEventListener('pointerlockchange', handlePointerLockChange);
      canvas.removeEventListener('contextmenu', handleCanvasContextMenu);
      canvas.removeEventListener('pointerleave', handleCanvasPointerLeave);
      canvas.removeEventListener('mousedown', handleCanvasMouseDown);
      window.removeEventListener('mouseup', handleWindowMouseUp);
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerEnd);
      window.removeEventListener('pointercancel', handleWindowPointerEnd);
      this.controls.removeEventListener('start', handleOrbitStart);
      this.controls.removeEventListener('change', handleOrbitChange);
      window.removeEventListener('keydown', handleMoveKeyDown);
      window.removeEventListener('keyup', handleMoveKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }

  onUpdate(delta: number): void {
    const isChiangControl = this.bridge.chiangControlActive;
    const isChiangInspect = this.bridge.chiangInspectActive;
    const isChiangShooter = isChiangControl && !isChiangInspect;
    const isChiangFp = isChiangShooter && this.bridge.chiangFirstPerson;
    const canvas = this.view.renderer.domElement;

    if (isChiangControl !== this.fpActivePrev) {
      this.fpActivePrev = isChiangControl;
      if (isChiangControl) {
        this.savedOrbitPos.copy(this.camera.position);
        this.savedOrbitTarget.copy(this.controls.target);
        this.bridge.cameraTransition.active = false;
        if (!isChiangInspect) {
          this.controls.enabled = false;
        }
        if (this.sentryRef) {
          this.sentryRef.getChiangPose(_chiangPoseScratch);
          this.fpYaw = _chiangPoseScratch.yaw;
        }
        this.fpPitch = -0.02;
        this.fpBobPhase = 0;
        this.fpCursorInit = false;
        this.fpCursorOverCanvas = false;
        this.lastFpResetNonce = this.bridge.chiangResetNonce;
      } else {
        this.fpDragging = false;
        this.fpMouseFireHeld = false;
        this.fpMouseAimHeld = false;
        this.fpCursorInit = false;
        this.fpCursorOverCanvas = false;
        if (document.pointerLockElement === canvas) {
          document.exitPointerLock?.();
        }
        if (this.fpAimReported) {
          this.fpAimReported = false;
          this.bridge.callbacks.onChiangAimStateChange?.(false);
        }
        if (this.lastCrosshairOnEnemy) {
          this.lastCrosshairOnEnemy = false;
          this.bridge.callbacks.onChiangCrosshairUpdate?.({
            onEnemy: false,
            hitSeq: this.lastCrosshairHitSeq,
            headshot: false,
          });
        }
        this.controls.enabled = true;
        if (!isChiangInspect) {
          if (Math.abs(this.camera.fov - this.baseFov) > 0.05) {
            this.camera.fov = this.baseFov;
            this.camera.updateProjectionMatrix();
          }
          this.camera.position.copy(this.savedOrbitPos);
          this.controls.target.copy(this.savedOrbitTarget);
          this.controls.update();
        }
      }
    }

    if (isChiangInspect !== this.inspectActivePrev) {
      this.inspectActivePrev = isChiangInspect;
      if (isChiangInspect) {
        this.savedInspectPos.copy(this.camera.position);
        this.savedInspectTarget.copy(this.controls.target);
        this.savedInspectFov = this.camera.fov;
        this.savedInspectControlsEnabled = this.controls.enabled;
        this.bridge.cameraTransition.active = false;
        this.inspectReturning = false;
        this.fpDragging = false;
        this.fpMouseFireHeld = false;
        this.fpMouseAimHeld = false;
        this.fpCursorInit = false;
        this.fpCursorOverCanvas = false;
        if (document.pointerLockElement === canvas) {
          document.exitPointerLock?.();
        }
        if (this.fpAimReported) {
          this.fpAimReported = false;
          this.bridge.callbacks.onChiangAimStateChange?.(false);
        }
        if (this.lastCrosshairOnEnemy) {
          this.lastCrosshairOnEnemy = false;
          this.bridge.callbacks.onChiangCrosshairUpdate?.({
            onEnemy: false,
            hitSeq: this.lastCrosshairHitSeq,
            headshot: false,
          });
        }
        this.controls.enabled = true;
        this.controls.minDistance = 1.15;
        if (this.sentryRef) {
          this.sentryRef.getChiangPose(_chiangPoseScratch);
          const cy = _chiangPoseScratch.yaw;
          const fwdX = Math.sin(cy);
          const fwdZ = Math.cos(cy);
          const rightX = -Math.cos(cy);
          const rightZ = Math.sin(cy);
          this.inspectGoalTarget.set(
            _chiangPoseScratch.x,
            _chiangPoseScratch.y + 1.18,
            _chiangPoseScratch.z,
          );
          this.inspectGoalPos.set(
            _chiangPoseScratch.x + fwdX * 2.55 + rightX * 0.85,
            _chiangPoseScratch.y + 1.56,
            _chiangPoseScratch.z + fwdZ * 2.55 + rightZ * 0.85,
          );
          this.lastInspectChiangX = _chiangPoseScratch.x;
          this.lastInspectChiangY = _chiangPoseScratch.y;
          this.lastInspectChiangZ = _chiangPoseScratch.z;
          this.inspectHasChiangAnchor = true;
          this.inspectTransitioning = true;
        }
      } else {
        this.inspectTransitioning = false;
        this.inspectHasChiangAnchor = false;
        this.controls.minDistance = 2.2;
        if (isChiangControl) {
          // Returning straight to active Chiang shooter camera (preserves exact fpYaw/fpPitch & 1P/3P state!)
          this.inspectReturning = false;
          this.controls.enabled = false;
          this.camera.fov = this.savedInspectFov;
          this.camera.updateProjectionMatrix();
        } else {
          this.controls.enabled = true;
          this.inspectReturning = true;
        }
      }
    }

    if (isChiangShooter && this.bridge.chiangResetNonce !== this.lastFpResetNonce) {
      this.lastFpResetNonce = this.bridge.chiangResetNonce;
      this.fpYaw = 0;
      this.fpPitch = -0.04;
    }

    this.animatingCam = false;
    if (
      this.bridge.cameraTransition.active &&
      !isChiangControl &&
      !isChiangInspect &&
      !this.inspectReturning
    ) {
      const preset =
        CAMERA_PRESETS.find((p) => p.id === this.bridge.cameraTransition.presetId) ??
        CAMERA_PRESETS[0];
      const njCamZOffset =
        (preset.id === 'nanjing' ||
          preset.id === 'nanjingHq' ||
          preset.id === 'barracks' ||
          preset.id === 'guardBooth' ||
          preset.id === 'fieldMess' ||
          preset.id === 'fieldHospital' ||
          preset.id === 'airbase' ||
          preset.id === 'whampoa' ||
          preset.id === 'navy') &&
        this.bridge.hideSiheyuan
          ? NANJING_FORWARD_SHIFT_Z
          : 0;
      _camGoal.set(preset.position[0], preset.position[1], preset.position[2] + njCamZOffset);
      _targetGoal.set(preset.target[0], preset.target[1], preset.target[2] + njCamZOffset);

      const alpha = 1 - Math.exp(-5.2 * delta);
      this.camera.position.lerp(_camGoal, alpha);
      this.controls.target.lerp(_targetGoal, alpha);

      if (
        this.camera.position.distanceToSquared(_camGoal) < 0.0025 &&
        this.controls.target.distanceToSquared(_targetGoal) < 0.0025
      ) {
        this.camera.position.copy(_camGoal);
        this.controls.target.copy(_targetGoal);
        this.bridge.cameraTransition.active = false;
      } else {
        this.animatingCam = true;
      }
    }

    const fwdInput =
      (this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp') ? 1 : 0) -
      (this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown') ? 1 : 0) +
      (this.bridge.chiangControlActive ? this.bridge.chiangDpad.fwd : 0) +
      (this.bridge.armyControlActive ? this.bridge.armyDpad.fwd : 0) +
      (this.bridge.policeControlActive ? this.bridge.policeDpad.fwd : 0);
    const rightInput =
      (this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight') ? 1 : 0) -
      (this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft') ? 1 : 0) +
      (this.bridge.chiangControlActive ? this.bridge.chiangDpad.right : 0) +
      (this.bridge.armyControlActive ? this.bridge.armyDpad.right : 0) +
      (this.bridge.policeControlActive ? this.bridge.policeDpad.right : 0);

    let chiangMoveX = 0;
    let chiangMoveZ = 0;
    let armyMoveX = 0;
    let armyMoveZ = 0;
    let policeMoveX = 0;
    let policeMoveZ = 0;

    if (fwdInput !== 0 || rightInput !== 0) {
      this.bridge.cameraTransition.active = false;
      this.bridge.callbacks.onUserOrbitStart?.();

      if (isChiangShooter) {
        _moveForward.set(Math.sin(this.fpYaw), 0, Math.cos(this.fpYaw));
        _moveRight.crossVectors(_moveForward, _worldUp).normalize();
      } else {
        this.camera.getWorldDirection(_moveForward);
        _moveForward.y = 0;
        if (_moveForward.lengthSq() < 1e-5) {
          _moveForward.set(0, 0, -1);
        } else {
          _moveForward.normalize();
        }
        _moveRight.crossVectors(_moveForward, _worldUp).normalize();
      }

      _moveDelta
        .set(0, 0, 0)
        .addScaledVector(_moveForward, fwdInput)
        .addScaledVector(_moveRight, rightInput);

      if (_moveDelta.lengthSq() > 1e-5) {
        if (this.bridge.chiangControlActive) {
          this.bridge.chiangClickTarget = null;
          _moveDelta.normalize();
          chiangMoveX = _moveDelta.x;
          chiangMoveZ = _moveDelta.z;
        } else if (this.bridge.armyControlActive) {
          this.bridge.armyClickTarget = null;
          _moveDelta.normalize();
          armyMoveX = _moveDelta.x;
          armyMoveZ = _moveDelta.z;
        } else if (this.bridge.policeControlActive) {
          this.bridge.policeClickTarget = null;
          _moveDelta.normalize();
          policeMoveX = _moveDelta.x;
          policeMoveZ = _moveDelta.z;
        } else {
          const speed =
            this.pressedKeys.has('ShiftLeft') || this.pressedKeys.has('ShiftRight') ? 22.0 : 11.5;
          _moveDelta.normalize().multiplyScalar(speed * delta);
          const nextTx = THREE.MathUtils.clamp(this.controls.target.x + _moveDelta.x, -75, 75);
          const nextTz = THREE.MathUtils.clamp(this.controls.target.z + _moveDelta.z, -95, 65);
          const actualDx = nextTx - this.controls.target.x;
          const actualDz = nextTz - this.controls.target.z;
          this.controls.target.x = nextTx;
          this.controls.target.z = nextTz;
          this.camera.position.x += actualDx;
          this.camera.position.z += actualDz;
        }
      }
    }

    if (!isChiangShooter) {
      this.fpMouseFireHeld = false;
      this.fpMouseAimHeld = false;
    }

    const isChiangAiming = isChiangShooter && (this.fpMouseAimHeld || this.bridge.chiangAiming);
    if (isChiangAiming !== this.fpAimReported) {
      this.fpAimReported = isChiangAiming;
      this.bridge.callbacks.onChiangAimStateChange?.(isChiangAiming);
    }
    this.fpAdsAmt = THREE.MathUtils.damp(this.fpAdsAmt, isChiangAiming ? 1 : 0, 14.0, delta);

    if (
      isChiangShooter &&
      !this.fpPointerLocked &&
      this.fpCursorOverCanvas &&
      Math.abs(this.fpMouseNormX) > 0.84
    ) {
      const edgeFactor = (Math.abs(this.fpMouseNormX) - 0.84) / 0.16;
      const edgeSign = this.fpMouseNormX > 0 ? 1 : -1;
      this.fpYaw -= edgeSign * edgeFactor * (isChiangAiming ? 1.05 : 1.95) * delta;
    }

    let fpBobY = 0;
    if (isChiangFp) {
      const fpMovingNow = Math.hypot(chiangMoveX, chiangMoveZ) > 0.05;
      const fpSprintingNow =
        this.pressedKeys.has('ShiftLeft') || this.pressedKeys.has('ShiftRight');
      if (fpMovingNow) {
        this.fpBobPhase += delta * (fpSprintingNow ? 12.2 : 8.4);
      }
      const bobScale = 1 - this.fpAdsAmt * 0.82;
      fpBobY =
        (fpMovingNow
          ? Math.sin(this.fpBobPhase) * 0.042
          : Math.sin(this.bridge.elapsedSec * 1.9) * 0.008) * bobScale;
    }

    const sprinting = this.pressedKeys.has('ShiftLeft') || this.pressedKeys.has('ShiftRight');

    this.chiangInput.active = this.bridge.chiangControlActive;
    this.chiangInput.moveX = chiangMoveX;
    this.chiangInput.moveZ = chiangMoveZ;
    this.chiangInput.sprint = sprinting;
    this.chiangInput.clickMoveTarget = null;
    this.chiangInput.fireNonce = this.bridge.chiangFireNonce;
    this.chiangInput.fireHeld =
      !this.bridge.chiangReloading &&
      (this.pressedKeys.has('KeyJ') ||
        this.bridge.chiangFireHeld ||
        (isChiangShooter && this.fpMouseFireHeld));
    this.chiangInput.reloading = this.bridge.chiangReloading;
    this.chiangInput.jumpNonce = this.bridge.chiangJumpNonce + this.chiangSpaceJumpCount;
    this.chiangInput.rallyNonce = this.bridge.chiangRallyNonce;
    this.chiangInput.strikeNonce = this.bridge.chiangStrikeNonce;
    this.chiangInput.resetNonce = this.bridge.chiangResetNonce;
    this.chiangInput.firstPerson = isChiangFp;
    this.chiangInput.weapon = this.bridge.chiangWeapon;
    this.chiangInput.shoe = this.bridge.chiangShoe;
    this.chiangInput.holdFlag = this.bridge.chiangHoldFlag;
    this.chiangInput.aiming = isChiangAiming;
    this.chiangInput.aimYaw = this.fpYaw + this.fpRecoilYaw * 0.85;
    this.chiangInput.aimPitch = THREE.MathUtils.clamp(
      this.fpPitch + this.fpRecoilPitch * 0.85,
      -0.78,
      0.78,
    );
    this.chiangInput.eyeBobY = fpBobY;

    this.armyInput.active = this.bridge.armyControlActive;
    this.armyInput.moveX = armyMoveX;
    this.armyInput.moveZ = armyMoveZ;
    this.armyInput.sprint = sprinting;
    this.armyInput.fireAllowed = this.bridge.armyFireAllowed;
    this.armyInput.formation = this.bridge.armyFormation;
    this.armyInput.volleyNonce = this.bridge.armyVolleyNonce;
    this.armyInput.clickMoveTarget = this.bridge.armyClickTarget;

    this.policeInput.active = this.bridge.policeControlActive;
    this.policeInput.moveX = policeMoveX;
    this.policeInput.moveZ = policeMoveZ;
    this.policeInput.sprint = sprinting;
    this.policeInput.fireAllowed = this.bridge.policeFireAllowed;
    this.policeInput.formation = this.bridge.policeFormation;
    this.policeInput.volleyNonce = this.bridge.policeVolleyNonce;
    this.policeInput.reinforceNonce = this.bridge.policeReinforceNonce;
    this.policeInput.deployHqNonce = this.bridge.policeDeployHqNonce;
    this.policeInput.deployMarketNonce = this.bridge.policeDeployMarketNonce;
    this.policeInput.garrisonNanjing = this.bridge.policeGarrisonNanjing;
    this.policeInput.clickMoveTarget = this.bridge.policeClickTarget;
  }

  onLateUpdate(delta: number): void {
    const isChiangInspect = this.bridge.chiangInspectActive;
    const isChiangShooter = this.bridge.chiangControlActive && !isChiangInspect;
    const isChiangFp = isChiangShooter && this.bridge.chiangFirstPerson;
    const isChiangAiming = isChiangShooter && (this.fpMouseAimHeld || this.bridge.chiangAiming);

    if (isChiangShooter && this.sentryRef) {
      this.sentryRef.getChiangPose(_chiangPoseScratch);
      if (_chiangPoseScratch.nearShoeShop !== this.lastNearShoeShop) {
        this.lastNearShoeShop = _chiangPoseScratch.nearShoeShop;
        this.bridge.callbacks.onNearShoeShop?.(this.lastNearShoeShop);
      }
      if (_chiangPoseScratch.nearWeaponShop !== this.lastNearWeaponShop) {
        this.lastNearWeaponShop = _chiangPoseScratch.nearWeaponShop;
        this.bridge.callbacks.onNearWeaponShop?.(this.lastNearWeaponShop);
      }
      this.sentryRef.getChiangCrosshairState(_chiangCrosshairScratch);
      const nextFfSeq = _chiangCrosshairScratch.friendlyFireSeq ?? 0;
      if (
        _chiangCrosshairScratch.onEnemy !== this.lastCrosshairOnEnemy ||
        _chiangCrosshairScratch.hitSeq !== this.lastCrosshairHitSeq ||
        nextFfSeq !== this.lastCrosshairFfSeq
      ) {
        this.lastCrosshairOnEnemy = _chiangCrosshairScratch.onEnemy;
        this.lastCrosshairHitSeq = _chiangCrosshairScratch.hitSeq;
        this.lastCrosshairFfSeq = nextFfSeq;
        this.bridge.callbacks.onChiangCrosshairUpdate?.({
          onEnemy: _chiangCrosshairScratch.onEnemy,
          hitSeq: _chiangCrosshairScratch.hitSeq,
          headshot: _chiangCrosshairScratch.headshot,
          friendlyFireSeq: nextFfSeq,
        });
      }

      if (_chiangPoseScratch.shotSeq > this.lastFpShotSeq) {
        const shotsFired = Math.min(3, _chiangPoseScratch.shotSeq - this.lastFpShotSeq);
        this.lastFpShotSeq = _chiangPoseScratch.shotSeq;
        const wpn = this.bridge.chiangWeapon;
        const adsScale = 1 - this.fpAdsAmt * 0.45;
        const kickSign = _chiangPoseScratch.shotSeq % 2 === 0 ? 1 : -1;
        const randSide = Math.sin(_chiangPoseScratch.shotSeq * 4.37) * 0.65 + kickSign * 0.35;

        const pKick =
          (wpn === 'huochong'
            ? 0.068
            : wpn === 'benelli_m4'
              ? 0.062
              : wpn === 'deagle'
                ? 0.056
                : wpn === 'soviet_ak47'
                  ? 0.036
                  : wpn === 'type73'
                    ? 0.03
                    : wpn === 'ak47'
                      ? 0.026
                      : wpn === 'c96'
                        ? 0.032
                        : wpn === 'glock18'
                          ? 0.021
                          : wpn === 'ppsh'
                            ? 0.013
                            : wpn === 'mp40'
                              ? 0.0155
                              : 0.019) *
          adsScale *
          shotsFired;
        const pClimb =
          (wpn === 'huochong'
            ? 0.024
            : wpn === 'benelli_m4'
              ? 0.021
              : wpn === 'deagle'
                ? 0.019
                : wpn === 'soviet_ak47'
                  ? 0.0108
                  : wpn === 'type73'
                    ? 0.0082
                    : wpn === 'ak47'
                      ? 0.0076
                      : wpn === 'c96'
                        ? 0.0085
                        : wpn === 'glock18'
                          ? 0.0072
                          : wpn === 'ppsh'
                            ? 0.0033
                            : wpn === 'mp40'
                              ? 0.0044
                              : 0.0052) *
          adsScale *
          shotsFired;
        const yKick =
          (wpn === 'huochong'
            ? 0.022
            : wpn === 'benelli_m4'
              ? 0.02
              : wpn === 'deagle'
                ? 0.018
                : wpn === 'soviet_ak47'
                  ? 0.0145
                  : wpn === 'type73'
                    ? 0.0115
                    : wpn === 'ak47'
                      ? 0.01
                      : wpn === 'glock18'
                        ? 0.012
                        : wpn === 'ppsh'
                          ? 0.0085
                          : wpn === 'mp40'
                            ? 0.0075
                            : wpn === 'sten'
                              ? 0.01
                              : 0.009) * adsScale;
        const rollKick =
          (wpn === 'huochong'
            ? 0.034
            : wpn === 'benelli_m4'
              ? 0.03
              : wpn === 'deagle'
                ? 0.028
                : wpn === 'soviet_ak47'
                  ? 0.022
                  : wpn === 'type73'
                    ? 0.0175
                    : wpn === 'ak47'
                      ? 0.016
                      : wpn === 'c96'
                        ? 0.018
                        : wpn === 'glock18'
                          ? 0.016
                          : wpn === 'ppsh'
                            ? 0.011
                            : wpn === 'mp40'
                              ? 0.0115
                              : 0.013) * adsScale;
        const fovKick =
          (wpn === 'huochong'
            ? 4.2
            : wpn === 'benelli_m4'
              ? 3.8
              : wpn === 'deagle'
                ? 3.2
                : wpn === 'soviet_ak47'
                  ? 2.2
                  : wpn === 'type73'
                    ? 1.9
                    : wpn === 'ak47'
                      ? 1.65
                      : wpn === 'c96'
                        ? 1.65
                        : wpn === 'ppsh'
                          ? 0.95
                          : wpn === 'mp40'
                            ? 1.05
                            : wpn === 'sten'
                              ? 1.25
                              : 1.15) * adsScale;

        this.fpPitch = THREE.MathUtils.clamp(this.fpPitch + pClimb, -0.78, 0.78);
        this.fpRecoilPitch = Math.min(0.16, this.fpRecoilPitch + pKick * 0.55);
        this.fpRecoilPitchVel = Math.min(1.45, this.fpRecoilPitchVel + pKick * 12.5);
        this.fpRecoilYaw = THREE.MathUtils.clamp(
          this.fpRecoilYaw + randSide * yKick + (wpn === 'sten' ? 0.0025 * adsScale : 0),
          -0.065,
          0.065,
        );
        this.fpRecoilRoll = THREE.MathUtils.clamp(
          this.fpRecoilRoll - randSide * rollKick,
          -0.055,
          0.055,
        );
        this.fpRecoilFov = Math.min(3.4, this.fpRecoilFov + fovKick);
      }

      this.fpRecoilPitchVel += (-185 * this.fpRecoilPitch - 21 * this.fpRecoilPitchVel) * delta;
      this.fpRecoilPitch = Math.max(-0.012, this.fpRecoilPitch + this.fpRecoilPitchVel * delta);
      this.fpRecoilYaw = THREE.MathUtils.damp(this.fpRecoilYaw, 0, 14.5, delta);
      this.fpRecoilRoll = THREE.MathUtils.damp(this.fpRecoilRoll, 0, 16.0, delta);
      this.fpRecoilFov = THREE.MathUtils.damp(this.fpRecoilFov, 0, 18.0, delta);

      const renderPitch = THREE.MathUtils.clamp(this.fpPitch + this.fpRecoilPitch, -0.78, 0.78);
      const renderYaw = this.fpYaw + this.fpRecoilYaw;
      const cosP = Math.cos(renderPitch);
      const fwdX = Math.sin(renderYaw) * cosP;
      const fwdY = Math.sin(renderPitch);
      const fwdZ = Math.cos(renderYaw) * cosP;
      if (isChiangFp) {
        const eyeY = _chiangPoseScratch.y + 1.74 + (this.chiangInput.eyeBobY ?? 0);
        this.camera.position.set(_chiangPoseScratch.x, eyeY, _chiangPoseScratch.z);
        _chiangLookAt.set(
          _chiangPoseScratch.x + fwdX * 10,
          eyeY + fwdY * 10,
          _chiangPoseScratch.z + fwdZ * 10,
        );
        this.camera.lookAt(_chiangLookAt);
        if (Math.abs(this.fpRecoilRoll) > 0.0002) {
          this.camera.rotateZ(this.fpRecoilRoll);
        }
        const adsFov =
          this.bridge.chiangWeapon === 'ak47'
            ? 33
            : this.bridge.chiangWeapon === 'soviet_ak47'
              ? 34
              : this.bridge.chiangWeapon === 'deagle' || this.bridge.chiangWeapon === 'benelli_m4'
                ? 35
                : 36;
        const targetFov = THREE.MathUtils.lerp(56, adsFov, this.fpAdsAmt) + this.fpRecoilFov;
        if (Math.abs(this.camera.fov - targetFov) > 0.05) {
          this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 18.5, delta);
          this.camera.updateProjectionMatrix();
        }
        if (this.bridge.chiangReloading) {
          if (!this.fpReloadPrev) this.fpReloadProgress = 0;
          const w = this.bridge.chiangWeapon;
          const dur =
            w === 'ppsh'
              ? 2.05
              : w === 'huochong'
                ? 1.9
                : w === 'type73'
                  ? 1.85
                  : w === 'soviet_ak47'
                    ? 1.75
                    : w === 'ak47'
                      ? 1.65
                      : w === 'sten' || w === 'mp40'
                        ? 1.5
                        : w === 'deagle'
                          ? 1.45
                          : w === 'glock18'
                            ? 1.2
                            : 1.25;
          this.fpReloadProgress = Math.min(1, this.fpReloadProgress + delta / dur);
        } else {
          this.fpReloadProgress = 0;
        }
        this.fpReloadPrev = this.bridge.chiangReloading;
        this.chiangFpViewmodel?.update(
          this.bridge.elapsedSec,
          delta,
          true,
          _chiangPoseScratch.moving,
          _chiangPoseScratch.sprinting,
          _chiangPoseScratch.firing,
          _chiangPoseScratch.rallying,
          this.bridge.chiangWeapon,
          isChiangAiming,
          _chiangPoseScratch.shotSeq,
          this.bridge.chiangReloading,
          this.fpReloadProgress,
        );
      } else {
        // Over-the-shoulder 3rd-person camera using the EXACT same FPS mouse aim & left-click firing
        const backDist = THREE.MathUtils.lerp(4.2, 2.35, this.fpAdsAmt);
        const rightOffset = THREE.MathUtils.lerp(0.82, 0.72, this.fpAdsAmt);
        const camHeight = THREE.MathUtils.lerp(2.28, 1.92, this.fpAdsAmt);
        const rightX = -Math.cos(renderYaw);
        const rightZ = Math.sin(renderYaw);
        const camX = _chiangPoseScratch.x - fwdX * backDist + rightX * rightOffset;
        const camY = Math.max(0.45, _chiangPoseScratch.y + camHeight - fwdY * backDist * 0.75);
        const camZ = _chiangPoseScratch.z - fwdZ * backDist + rightZ * rightOffset;
        this.camera.position.set(camX, camY, camZ);
        _chiangLookAt.set(
          _chiangPoseScratch.x + fwdX * 26 + rightX * 0.25,
          _chiangPoseScratch.y + 1.56 + fwdY * 26,
          _chiangPoseScratch.z + fwdZ * 26 + rightZ * 0.25,
        );
        this.camera.lookAt(_chiangLookAt);
        const tpsTargetFov = THREE.MathUtils.lerp(54, 40, this.fpAdsAmt) + this.fpRecoilFov * 0.55;
        if (Math.abs(this.camera.fov - tpsTargetFov) > 0.05) {
          this.camera.fov = THREE.MathUtils.damp(this.camera.fov, tpsTargetFov, 15.0, delta);
          this.camera.updateProjectionMatrix();
        }
        this.chiangFpViewmodel?.update(
          this.bridge.elapsedSec,
          delta,
          false,
          false,
          false,
          false,
          false,
          this.bridge.chiangWeapon,
          false,
          _chiangPoseScratch.shotSeq,
        );
      }
    } else {
      if (this.sentryRef) {
        this.sentryRef.getChiangPose(_chiangPoseScratch);
        if (_chiangPoseScratch.nearShoeShop !== this.lastNearShoeShop) {
          this.lastNearShoeShop = _chiangPoseScratch.nearShoeShop;
          this.bridge.callbacks.onNearShoeShop?.(this.lastNearShoeShop);
        }
        if (_chiangPoseScratch.nearWeaponShop !== this.lastNearWeaponShop) {
          this.lastNearWeaponShop = _chiangPoseScratch.nearWeaponShop;
          this.bridge.callbacks.onNearWeaponShop?.(this.lastNearWeaponShop);
        }
      }
      this.lastFpShotSeq = _chiangPoseScratch.shotSeq;
      this.fpRecoilPitch = 0;
      this.fpRecoilPitchVel = 0;
      this.fpRecoilYaw = 0;
      this.fpRecoilRoll = 0;
      this.fpRecoilFov = 0;
      this.chiangFpViewmodel?.update(
        this.bridge.elapsedSec,
        delta,
        false,
        false,
        false,
        false,
        false,
        this.bridge.chiangWeapon,
        false,
        _chiangPoseScratch.shotSeq,
      );
      if (isChiangInspect) {
        if (this.sentryRef) {
          this.sentryRef.getChiangPose(_chiangPoseScratch);
          if (this.inspectHasChiangAnchor) {
            const dxC = _chiangPoseScratch.x - this.lastInspectChiangX;
            const dyC = _chiangPoseScratch.y - this.lastInspectChiangY;
            const dzC = _chiangPoseScratch.z - this.lastInspectChiangZ;
            if (Math.abs(dxC) > 1e-4 || Math.abs(dyC) > 1e-4 || Math.abs(dzC) > 1e-4) {
              this.inspectGoalPos.x += dxC;
              this.inspectGoalPos.y += dyC;
              this.inspectGoalPos.z += dzC;
              this.inspectGoalTarget.x += dxC;
              this.inspectGoalTarget.y += dyC;
              this.inspectGoalTarget.z += dzC;
              this.camera.position.x += dxC;
              this.camera.position.y += dyC;
              this.camera.position.z += dzC;
              this.controls.target.x += dxC;
              this.controls.target.y += dyC;
              this.controls.target.z += dzC;
              this.lastInspectChiangX = _chiangPoseScratch.x;
              this.lastInspectChiangY = _chiangPoseScratch.y;
              this.lastInspectChiangZ = _chiangPoseScratch.z;
            }
          }
        }
        if (this.inspectTransitioning) {
          const iAlpha = 1 - Math.exp(-8.5 * delta);
          this.camera.position.lerp(this.inspectGoalPos, iAlpha);
          this.controls.target.lerp(this.inspectGoalTarget, iAlpha);
          this.animatingCam = true;
          if (
            this.camera.position.distanceToSquared(this.inspectGoalPos) < 0.0016 &&
            this.controls.target.distanceToSquared(this.inspectGoalTarget) < 0.0016
          ) {
            this.camera.position.copy(this.inspectGoalPos);
            this.controls.target.copy(this.inspectGoalTarget);
            this.inspectTransitioning = false;
            this.animatingCam = false;
          }
        }
        if (Math.abs(this.camera.fov - this.inspectGoalFov) > 0.05) {
          this.camera.fov = THREE.MathUtils.damp(this.camera.fov, this.inspectGoalFov, 9.5, delta);
          this.camera.updateProjectionMatrix();
        }
      } else if (this.inspectReturning) {
        const rAlpha = 1 - Math.exp(-9.0 * delta);
        this.camera.position.lerp(this.savedInspectPos, rAlpha);
        this.controls.target.lerp(this.savedInspectTarget, rAlpha);
        if (Math.abs(this.camera.fov - this.savedInspectFov) > 0.05) {
          this.camera.fov = THREE.MathUtils.damp(this.camera.fov, this.savedInspectFov, 10.0, delta);
          this.camera.updateProjectionMatrix();
        }
        this.animatingCam = true;
        if (
          this.camera.position.distanceToSquared(this.savedInspectPos) < 0.002 &&
          this.controls.target.distanceToSquared(this.savedInspectTarget) < 0.002
        ) {
          this.camera.position.copy(this.savedInspectPos);
          this.controls.target.copy(this.savedInspectTarget);
          this.camera.fov = this.savedInspectFov;
          this.camera.updateProjectionMatrix();
          this.controls.enabled = this.savedInspectControlsEnabled;
          this.inspectReturning = false;
          this.animatingCam = false;
        }
      } else if (Math.abs(this.camera.fov - this.baseFov) > 0.05) {
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, this.baseFov, 7.5, delta);
        this.camera.updateProjectionMatrix();
      }

      if (this.sentryRef && !isChiangInspect && !this.inspectReturning) {
        if (this.bridge.chiangControlActive && this.bridge.chiangFollowCam && !this.animatingCam) {
          this.sentryRef.getChiangPosition(_chiangPos);
          _chiangFollowGoal.set(_chiangPos.x, 1.35, _chiangPos.z);
          if (this.bridge.chiangSnapCam) {
            this.bridge.chiangSnapCam = false;
            const distNow = this.camera.position.distanceTo(_chiangFollowGoal);
            if (distNow > 19 || distNow < 4) {
              this.camera.position.set(_chiangPos.x + 5.8, 6.8, _chiangPos.z + 4.4);
            }
            this.controls.target.copy(_chiangFollowGoal);
          } else {
            const followAlpha = 1 - Math.exp(-6.5 * delta);
            const dxF = (_chiangFollowGoal.x - this.controls.target.x) * followAlpha;
            const dyF = (_chiangFollowGoal.y - this.controls.target.y) * followAlpha;
            const dzF = (_chiangFollowGoal.z - this.controls.target.z) * followAlpha;
            this.controls.target.x += dxF;
            this.controls.target.y += dyF;
            this.controls.target.z += dzF;
            this.camera.position.x += dxF;
            this.camera.position.y += dyF;
            this.camera.position.z += dzF;
          }
        } else if (
          this.bridge.policeControlActive &&
          this.bridge.policeFollowCam &&
          !this.animatingCam
        ) {
          this.sentryRef.getPoliceCompanyPosition(_policePos);
          _policeFollowGoal.set(_policePos.x, 1.4, _policePos.z);
          if (this.bridge.policeSnapCam) {
            this.bridge.policeSnapCam = false;
            const distNow = this.camera.position.distanceTo(_policeFollowGoal);
            if (distNow > 24 || distNow < 5) {
              this.camera.position.set(_policePos.x - 8.2, 8.8, _policePos.z + 8.6);
            }
            this.controls.target.copy(_policeFollowGoal);
          } else {
            const followAlpha = 1 - Math.exp(-6.0 * delta);
            const dxF = (_policeFollowGoal.x - this.controls.target.x) * followAlpha;
            const dyF = (_policeFollowGoal.y - this.controls.target.y) * followAlpha;
            const dzF = (_policeFollowGoal.z - this.controls.target.z) * followAlpha;
            this.controls.target.x += dxF;
            this.controls.target.y += dyF;
            this.controls.target.z += dzF;
            this.camera.position.x += dxF;
            this.camera.position.y += dyF;
            this.camera.position.z += dzF;
          }
        }
      }

      const lastMeasuredFps = this.view.getLastMeasuredFps();
      this.controls.autoRotate =
        !this.view.isSoftwareGl &&
        this.bridge.autoRotate &&
        !this.animatingCam &&
        (lastMeasuredFps === 0 || lastMeasuredFps >= 40);
      this.controls.update();
    }
  }

  onEndPlay(): void {
    this.teardownListeners?.();
    this.teardownListeners = null;
    if (this.chiangFpViewmodel) {
      this.camera.remove(this.chiangFpViewmodel.group);
    }
    for (const g of this.fpGeos) g.dispose();
    for (const m of this.fpMats) m.dispose();
    this.fpGeos.length = 0;
    this.fpMats.length = 0;
    this.controls?.dispose();
    if (this.camera) {
      this.world.scene.remove(this.camera);
    }
  }
}

/**
 * Actor 3: Owns the courtyard Siheyuan architectural compound, Koi fishpond, main doors,
 * and restoration construction crew.
 */
@Actor({ lifetime: ActorLifetime.scene, placeable: false })
export class SiheyuanArchitectureActor extends BaseActor {
  readonly view = inject(RenderingView) as unknown as SiheyuanHologyRenderingView;
  readonly bridge: BattlefieldBridgeService = this.view.bridge;

  built!: SiheyuanBuildResult;
  crew!: ConstructionCrewHandle;
  private doorOpenCurrent = 0;

  buildWithMaterials(materials: SiheyuanMaterials): void {
    const isSoftwareGl = this.view.isSoftwareGl;
    this.built = buildSiheyuanScene(materials, isSoftwareGl);
    this.object.add(this.built.root);

    this.crew = buildConstructionCrew(materials, isSoftwareGl);
    this.object.add(this.crew.group);

    this.doorOpenCurrent = this.bridge.mainDoorsOpen ? 1 : 0;
    this.crew.update(
      0,
      0,
      this.bridge.constructionActive &&
        this.bridge.timeCurrent < 0.45 &&
        !this.bridge.badWeather &&
        !this.bridge.fireActive,
    );
    this.built.setMainDoorsOpen(this.doorOpenCurrent);
    this.built.updateFish(0);
  }

  onUpdate(delta: number): void {
    const siheyuanVisible = this.bridge.siheyuanVisible;
    this.built.compoundGroup.visible = siheyuanVisible;
    this.crew.group.visible = siheyuanVisible;

    const isCrewWorking =
      siheyuanVisible &&
      this.bridge.constructionActive &&
      this.bridge.timeCurrent < 0.45 &&
      !this.bridge.badWeather &&
      !this.bridge.fireActive &&
      this.bridge.extinguishCurrent < 0.35;
    this.crew.update(this.bridge.elapsedSec, delta, isCrewWorking);
    if (isCrewWorking) {
      this.crew.group.updateMatrixWorld(true);
    }

    const doorGoal = this.bridge.mainDoorsOpen ? 1 : 0;
    if (Math.abs(doorGoal - this.doorOpenCurrent) > 0.001) {
      this.doorOpenCurrent = THREE.MathUtils.damp(this.doorOpenCurrent, doorGoal, 5.2, delta);
    } else {
      this.doorOpenCurrent = doorGoal;
    }
    this.built.setMainDoorsOpen(this.doorOpenCurrent);

    if (siheyuanVisible) {
      this.built.updateFish(this.bridge.elapsedSec);
    }
    this.built.syncDynamicMatrices();
  }

  onEndPlay(): void {
    this.built?.dispose();
    this.crew?.dispose();
  }
}

/**
 * Actor 4: Owns Farmland, Coal Mine, Horse Stable, Hutong Market, Tea Pavilion,
 * Courtyard Chess, and Herb Mountain, using time-sliced updates + surgical matrix sync.
 */
@Actor({ lifetime: ActorLifetime.scene, placeable: false })
export class VillageEconomyActor extends BaseActor {
  readonly view = inject(RenderingView) as unknown as SiheyuanHologyRenderingView;
  readonly bridge: BattlefieldBridgeService = this.view.bridge;

  farmland!: FarmlandSystemHandle;
  mineSystem!: MineSystemHandle;
  stableSystem!: StableSystemHandle;
  marketSystem!: MarketSystemHandle;
  teaPavilionSystem!: TeaPavilionSystemHandle;
  courtyardChessSystem!: CourtyardChessSystemHandle;
  herbMountainSystem!: HerbMountainSystemHandle;

  private sentryRef: SentrySystemHandle | null = null;
  private readonly bgAccum = [0, 0, 0, 0, 0];
  private bgCursor = 0;

  buildWithMaterials(materials: SiheyuanMaterials): void {
    const isSoftwareGl = this.view.isSoftwareGl;
    this.farmland = buildFarmlandSystem(materials, isSoftwareGl, (ev) => {
      this.sentryRef?.applyHarvestSupply(ev.yieldJin);
      const snap = this.farmland.getStatus();
      this.bridge.callbacks.onFarmlandHarvest?.({
        ...ev,
        cropGrowthPct: snap.cropGrowthPct,
        isHarvesting: snap.isHarvesting,
      });
    });
    this.object.add(this.farmland.group);

    this.mineSystem = buildMineSystem(materials, isSoftwareGl);
    this.object.add(this.mineSystem.group);

    this.stableSystem = buildStableSystem(materials, isSoftwareGl);
    this.object.add(this.stableSystem.group);

    this.marketSystem = buildMarketSystem(materials, isSoftwareGl);
    this.object.add(this.marketSystem.group);

    this.teaPavilionSystem = buildTeaPavilionSystem(materials, isSoftwareGl);
    this.object.add(this.teaPavilionSystem.group);

    this.courtyardChessSystem = buildCourtyardChessSystem(materials, isSoftwareGl);
    this.object.add(this.courtyardChessSystem.group);

    this.herbMountainSystem = buildHerbMountainSystem(materials, isSoftwareGl);
    this.object.add(this.herbMountainSystem.group);

    const t = this.bridge.timeCurrent;
    const bw = this.bridge.badWeather;
    const fa = this.bridge.fireActive;
    this.farmland.update(0, 0, t, bw, fa, false, undefined, this.bridge.farmlandHarvestNonce);
    this.mineSystem.update(0, 0, t, bw, fa);
    this.stableSystem.update(0, 0, t, bw, fa);
    this.marketSystem.update(0, 0, t, bw, fa);
    this.teaPavilionSystem.update(0, 0, t, bw, fa);
    this.courtyardChessSystem.update(0, 0, t, bw, fa);
    this.herbMountainSystem.update(0, 0, t, bw, fa);

    this.view.farmlandStatusGetter = () => this.farmland.getStatus();
  }

  bindSentry(sentry: SentrySystemHandle): void {
    this.sentryRef = sentry;
  }

  onUpdate(delta: number): void {
    const elapsed = this.bridge.elapsedSec;
    const t = this.bridge.timeCurrent;
    const bw = this.bridge.badWeather;
    const fa = this.bridge.fireActive;

    this.courtyardChessSystem.group.visible = this.bridge.siheyuanVisible;
    if (this.bridge.siheyuanVisible) {
      if (!this.view.isLowEndIGpu || (this.bgCursor & 3) === 0) {
        this.courtyardChessSystem.update(elapsed, delta, t, bw, fa);
        this.courtyardChessSystem.group.updateMatrixWorld(true);
      }
    }

    this.farmland.update(
      elapsed,
      delta,
      t,
      bw,
      fa,
      this.bridge.combatActive,
      () => this.bridge.callbacks.onMortarImpact?.(),
      this.bridge.farmlandHarvestNonce,
    );
    // Surgical transform sync (avoids full subtree updateMatrixWorld)
    this.farmland.syncDynamicMatrices();

    // Staggered time-sliced updates for peripheral village economies (zero stutter via accumulated dt, massive CPU savings on Haswell/HD 4600!)
    const budgetPerFrame = this.view.cpuTurbo.getBudget().bgSystemsPerFrame;
    for (let i = 0; i < 5; i++) {
      this.bgAccum[i] += delta;
    }
    for (let k = 0; k < budgetPerFrame; k++) {
      const idx = (this.bgCursor + k) % 5;
      const dtAcc = Math.min(this.bgAccum[idx], 0.12);
      this.bgAccum[idx] = 0;
      if (idx === 0) {
        this.mineSystem.update(elapsed, dtAcc, t, bw, fa);
        this.mineSystem.group.updateMatrixWorld(true);
      } else if (idx === 1) {
        this.stableSystem.update(elapsed, dtAcc, t, bw, fa);
        this.stableSystem.group.updateMatrixWorld(true);
      } else if (idx === 2) {
        if (!this.bridge.combatActive) {
          this.marketSystem.update(elapsed, dtAcc, t, bw, fa);
          this.marketSystem.group.updateMatrixWorld(true);
        }
      } else if (idx === 3) {
        this.teaPavilionSystem.update(elapsed, dtAcc, t, bw, fa);
        this.teaPavilionSystem.group.updateMatrixWorld(true);
      } else {
        this.herbMountainSystem.update(elapsed, dtAcc, t, bw, fa);
        this.herbMountainSystem.group.updateMatrixWorld(true);
      }
    }
    this.bgCursor = (this.bgCursor + budgetPerFrame) % 5;
  }

  onLateUpdate(delta: number): void {
    // During active combat, market shopkeepers fire every frame with up-to-date sentry targets & wall colliders
    if (this.bridge.combatActive && this.sentryRef) {
      this.bgAccum[2] = 0;
      this.marketSystem.update(
        this.bridge.elapsedSec,
        delta,
        this.bridge.timeCurrent,
        this.bridge.badWeather,
        this.bridge.fireActive,
        true,
        this.sentryRef.findNearestMarketEnemy,
        this.sentryRef.damageEnemySupport,
        () => this.bridge.callbacks.onRifleShot?.(false),
        this.sentryRef.getWorldColliders(),
        this.sentryRef.getWorldColliderCount(),
      );
      this.marketSystem.group.updateMatrixWorld(true);
    }
  }

  onEndPlay(): void {
    this.view.farmlandStatusGetter = null;
    this.farmland?.dispose();
    this.mineSystem?.dispose();
    this.stableSystem?.dispose();
    this.marketSystem?.dispose();
    this.teaPavilionSystem?.dispose();
    this.courtyardChessSystem?.dispose();
    this.herbMountainSystem?.dispose();
  }
}

/**
 * Actor 5: Owns all friendly & enemy combat forces (Chiang Kai-shek, Regular Troops,
 * Police Company, Nanjing Fortress, Airbase, Navy, IJA Elite, Tank Company, Artillery)
 * plus the GPU-batched SoldierMesh renderer.
 */
@Actor({ lifetime: ActorLifetime.scene, placeable: false })
export class BattlefieldCombatActor extends BaseActor {
  readonly view = inject(RenderingView) as unknown as SiheyuanHologyRenderingView;
  readonly bridge: BattlefieldBridgeService = this.view.bridge;
  readonly world = inject(World);

  sentrySystem!: SentrySystemHandle;
  soldierBatcher: SoldierBatchHandle | null = null;
  private commanderRef: CommanderViewActor | null = null;

  buildCombat(
    materials: SiheyuanMaterials,
    destructibleBuildings: DestructibleBuildingTarget[],
    commander: CommanderViewActor,
  ): void {
    this.commanderRef = commander;
    this.sentrySystem = buildSentrySystem(
      materials,
      this.view.isSoftwareGl,
      (isLmg) => this.bridge.callbacks.onRifleShot?.(isLmg),
      () => this.bridge.callbacks.onMortarFire?.(),
      () => this.bridge.callbacks.onMortarImpact?.(),
      (lethal) => this.bridge.callbacks.onHitFlesh?.(lethal),
      (isAuto) => this.bridge.callbacks.onEnemyShot?.(isAuto),
      (stats) => this.bridge.callbacks.onCombatStats?.(stats),
      destructibleBuildings,
      () => this.bridge.callbacks.onEnemyCannonFire?.(),
      (weapon) => this.bridge.callbacks.onChiangShot?.(weapon),
      () => this.bridge.callbacks.onMolotovBurst?.(),
    );
    this.object.add(this.sentrySystem.group);

    this.sentrySystem.update(
      0,
      0,
      this.bridge.sentryDefense,
      this.bridge.fireActive,
      this.bridge.armyOrder,
      this.bridge.rallyPoint,
      this.bridge.mortarControl,
      Math.atan2(
        commander.camera.position.x - commander.controls.target.x,
        commander.camera.position.z - commander.controls.target.z,
      ),
      this.bridge.enemyOrder,
      this.bridge.enemyTargetPoint,
      this.bridge.enemySpawnNonce,
      this.bridge.enemyArtilleryActive,
      this.bridge.repairDispatchNonce,
      this.bridge.friendlyArtControl,
      this.bridge.friendlySpawnNonce,
      this.bridge.detonateRequest,
      undefined,
      this.bridge.friendlyContinuousSpawn,
      this.bridge.fortifyActive,
      this.bridge.nanjingBuildActive,
      this.bridge.nanjingBoostNonce,
      commander.armyInput,
      this.bridge.hideSiheyuan,
      this.bridge.airbaseControl,
      this.bridge.enemyTanksAttack,
      commander.policeInput,
      this.bridge.ijaAttack,
      this.bridge.nanjingGateOpen,
      this.bridge.medicSurgeNonce,
      this.bridge.timeCurrent,
      this.bridge.nightFlashlight,
      this.bridge.navyControl,
      this.bridge.enemyAirAttack,
      this.bridge.enemyNavyAttack,
      this.bridge.mealTimeActive,
      this.bridge.grainStock,
      this.bridge.barracksRestActive,
    );
  }

  initBatcher(): void {
    this.soldierBatcher = createSoldierBatchRenderer(
      this.world.scene,
      this.commanderRef?.camera,
    );
  }

  onUpdate(delta: number): void {
    if (!this.commanderRef) return;
    const cam = this.commanderRef.camera;
    const ctrl = this.commanderRef.controls;
    this.sentrySystem.update(
      this.bridge.elapsedSec,
      delta,
      this.bridge.sentryDefense,
      this.bridge.fireActive,
      this.bridge.armyOrder,
      this.bridge.rallyPoint,
      this.bridge.mortarControl,
      Math.atan2(cam.position.x - ctrl.target.x, cam.position.z - ctrl.target.z),
      this.bridge.enemyOrder,
      this.bridge.enemyTargetPoint,
      this.bridge.enemySpawnNonce,
      this.bridge.enemyArtilleryActive,
      this.bridge.repairDispatchNonce,
      this.bridge.friendlyArtControl,
      this.bridge.friendlySpawnNonce,
      this.bridge.detonateRequest,
      this.commanderRef.chiangInput,
      this.bridge.friendlyContinuousSpawn,
      this.bridge.fortifyActive,
      this.bridge.nanjingBuildActive,
      this.bridge.nanjingBoostNonce,
      this.commanderRef.armyInput,
      this.bridge.hideSiheyuan,
      this.bridge.airbaseControl,
      this.bridge.enemyTanksAttack,
      this.commanderRef.policeInput,
      this.bridge.ijaAttack,
      this.bridge.nanjingGateOpen,
      this.bridge.medicSurgeNonce,
      this.bridge.timeCurrent,
      this.bridge.nightFlashlight,
      this.bridge.navyControl,
      this.bridge.enemyAirAttack,
      this.bridge.enemyNavyAttack,
      this.bridge.mealTimeActive,
      this.bridge.grainStock,
      this.bridge.barracksRestActive,
    );

    this.sentrySystem.syncDynamicMatrices();
    this.soldierBatcher?.sync();
  }

  onEndPlay(): void {
    this.soldierBatcher?.dispose();
    this.soldierBatcher = null;
    this.sentrySystem?.dispose();
  }
}
