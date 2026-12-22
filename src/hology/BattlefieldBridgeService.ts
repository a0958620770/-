import { Service } from '@hology/core/gameplay';
import { CameraPresetId } from '../scene/cameraPresets';
import { CpuTelemetrySnapshot, CpuTuneMode } from '../scene/cpuTurboEngine';
import { Dlss5Mode } from '../scene/dlss5NeuralRenderer';
import { FarmlandHarvestEvent, FarmlandStatusSnapshot } from '../scene/farmlandSystem';
import { FsrMode } from '../scene/fsrUpscaler';
import { RayTracingMode } from '../scene/rayTracingRenderer';
import {
  AirbaseControlState,
  ArmyOrder,
  ChiangWeaponType,
  CombatStats,
  DetonateTargetId,
  EnemyOrder,
  FriendlyArtilleryControlState,
  MortarControlState,
  NavyControlState,
  PoliceFormation,
  RallyPoint,
} from '../scene/sentrySystem';
import { DestructibleBuildingTarget } from '../scene/siheyuanBuilder';
import type { ChiangShoeId } from '../scene/shoeShopCatalog';

export interface BattlefieldBridgeCallbacks {
  onUserOrbitStart?: () => void;
  onToggleMainDoors?: () => void;
  onToggleNanjingGate?: () => void;
  onPlaceRallyPoint?: (pt: RallyPoint) => void;
  onSetEnemyTarget?: (pt: RallyPoint) => void;
  onSetMortarTarget?: (pt: RallyPoint) => void;
  onSetFriendlyArtTarget?: (pt: RallyPoint) => void;
  onSetNavyTarget?: (pt: RallyPoint) => void;
  onDetonateBuilding?: (id: DestructibleBuildingTarget['id']) => void;
  onFireExtinguished?: () => void;
  onFireworkBurst?: () => void;
  onThunder?: (intensity: number) => void;
  onRifleShot?: (isLmg?: boolean) => void;
  onMortarFire?: () => void;
  onMortarImpact?: () => void;
  onEnemyCannonFire?: () => void;
  onHitFlesh?: (lethal?: boolean) => void;
  onEnemyShot?: (isAuto?: boolean) => void;
  onChiangFpFire?: () => void;
  onChiangShot?: (weapon: ChiangWeaponType) => void;
  onMolotovBurst?: () => void;
  onChiangAimStateChange?: (aiming: boolean) => void;
  onChiangCrosshairUpdate?: (info: { onEnemy: boolean; hitSeq: number; headshot: boolean; friendlyFireSeq?: number }) => void;
  onChiangPointerLockChange?: (locked: boolean) => void;
  onNearShoeShop?: (near: boolean) => void;
  onNearWeaponShop?: (near: boolean) => void;
  onCombatStats?: (stats: CombatStats) => void;
  onFpsUpdate?: (fps: number) => void;
  onCpuTelemetryUpdate?: (snapshot: CpuTelemetrySnapshot) => void;
  onFarmlandHarvest?: (
    ev: FarmlandHarvestEvent & { cropGrowthPct: number; isHarvesting: boolean },
  ) => void;
  onFarmlandStatus?: (status: FarmlandStatusSnapshot) => void;
  onLoadProgress?: (progress: number, stageLabel: string) => void;
}

/**
 * Hology Engine service bridging React HUD state/callbacks and Hology Actors
 * without triggering React re-initializations on prop updates.
 */
@Service()
export class BattlefieldBridgeService {
  timeTarget = 0;
  lanternsOn = false;
  nightFlashlight = false;
  autoRotate = false;
  constructionActive = true;
  mainDoorsOpen = false;
  raining = false;
  typhoon = false;
  snowing = false;
  fireworks = false;
  onFire = false;
  extinguishing = false;

  sentryDefense = true;
  armyOrder: ArmyOrder = 'hold';
  rallyPoint: RallyPoint | null = null;
  deployMode = false;
  enemyOrder: EnemyOrder = 'standby';
  enemyTargetPoint: RallyPoint | null = null;
  enemyAimMode = false;
  enemySpawnNonce = 0;
  enemyArtilleryActive = false;
  enemyTanksAttack = false;
  ijaAttack = false;
  enemyAirAttack = false;
  enemyNavyAttack = false;
  nanjingGateOpen = false;
  medicSurgeNonce = 0;
  repairDispatchNonce = 0;
  friendlyArtControl: FriendlyArtilleryControlState = {
    enabled: false,
    autoTarget: true,
    targetX: 0,
    targetZ: -35,
    showReticle: false,
    fireNonce: 0,
    deployToNanjing: false,
  };
  friendlyArtAimMode = false;
  friendlySpawnNonce = 0;
  friendlyContinuousSpawn = false;
  detonateRequest: { id: DetonateTargetId; nonce: number } | null = null;
  detonatePickMode = false;
  mortarControl: MortarControlState = {
    targetX: 0,
    targetZ: -25,
    elevationDeg: 52,
    autoFire: false,
    showReticle: false,
    fireNonce: 0,
  };
  mortarAimMode = false;

  chiangControlActive = false;
  chiangFirstPerson = false;
  chiangWeapon: ChiangWeaponType = 'c96';
  chiangShoe: ChiangShoeId = 'officer_black_boot';
  chiangHoldFlag = true;
  chiangAiming = false;
  chiangFollowCam = true;
  chiangInspectActive = false;
  chiangDpad = { fwd: 0, right: 0 };
  chiangFireNonce = 0;
  chiangFireHeld = false;
  chiangReloading = false;
  chiangJumpNonce = 0;
  chiangRallyNonce = 0;
  chiangStrikeNonce = 0;
  chiangResetNonce = 0;
  chiangClickTarget: RallyPoint | null = null;
  chiangSnapCam = false;

  fortifyActive = false;
  nanjingBuildActive = false;
  nanjingBoostNonce = 0;
  hideSiheyuan = true;

  airbaseControl: AirbaseControlState = {
    takeoff: false,
    bombing: false,
  };
  navyControl: NavyControlState = {
    enabled: false,
    autoTarget: true,
    targetX: 0,
    targetZ: -45,
    stance: 'anchor',
    salvoNonce: 0,
    showReticle: false,
  };
  navyAimMode = false;

  armyControlActive = false;
  armyFireAllowed = true;
  armyFormation: 'square' | 'line' | 'wedge' = 'square';
  armyVolleyNonce = 0;
  armyDpad = { fwd: 0, right: 0 };
  armyClickTarget: RallyPoint | null = null;

  mealTimeActive = false;
  barracksRestActive = false;
  farmlandHarvestNonce = 0;
  grainStock = 0;

  policeControlActive = false;
  policeFollowCam = true;
  policeFireAllowed = true;
  policeFormation: PoliceFormation = 'cordon';
  policeVolleyNonce = 0;
  policeReinforceNonce = 0;
  policeDeployHqNonce = 0;
  policeDeployMarketNonce = 0;
  policeGarrisonNanjing = false;
  policeDpad = { fwd: 0, right: 0 };
  policeClickTarget: RallyPoint | null = null;
  policeSnapCam = false;

  performanceMode = false;
  fsrMode: FsrMode = 'off';
  dlss5Mode: Dlss5Mode = 'off';
  rayTracingMode: RayTracingMode = 'off';
  cpuTuneMode: CpuTuneMode = 'auto';

  cameraTransition: { active: boolean; presetId: CameraPresetId } = {
    active: false,
    presetId: 'overview',
  };

  callbacks: BattlefieldBridgeCallbacks = {};

  // Runtime frame state shared across actors cleanly without re-creating vectors
  elapsedSec = 0;
  timeCurrent = 0;
  rainCurrent = 0;
  typhoonCurrent = 0;
  snowCurrent = 0;
  snowAccum = 0;
  badWeather = false;
  fireActive = false;
  extinguishCurrent = 0;
  siheyuanVisible = false;
  combatActive = false;

  // Hooks bound by Hology RenderingView / GameInstance
  wakeRenderFn: (() => void) | null = null;
  syncQualityFn: (() => void) | null = null;
  onContextLostFn: ((lost: boolean) => void) | null = null;

  wakeRender(): void {
    this.wakeRenderFn?.();
  }

  syncQuality(): void {
    this.syncQualityFn?.();
  }
}
