import {
  HologyApplicationRuntime,
  initiateApplication,
  type InitiateApplicationConfig,
} from '@hology/core/gameplay';
import { HologyRuntimeContext } from '@hology/react';
import { type ContextType, useEffect, useMemo, useRef, useState } from 'react';
import { BattlefieldBridgeService } from '../hology/BattlefieldBridgeService';
import {
  BATTLEFIELD_SCENE_NAME,
  getBattlefieldRuntimeDataUrl,
} from '../hology/battlefieldRuntimeData';
import { HOLOGY_BATTLEFIELD_ACTORS, SiheyuanHologyGame } from '../hology/SiheyuanHologyGame';
import { createSiheyuanRenderingHost } from '../hology/SiheyuanHologyRenderingView';
import { CameraPresetId } from './cameraPresets';
import { CpuTelemetrySnapshot, CpuTuneMode } from './cpuTurboEngine';
import { Dlss5Mode } from './dlss5NeuralRenderer';
import { FarmlandHarvestEvent, FarmlandStatusSnapshot } from './farmlandSystem';
import { FsrMode } from './fsrUpscaler';
import { RayTracingMode } from './rayTracingRenderer';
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
} from './sentrySystem';
import { DestructibleBuildingTarget } from './siheyuanBuilder';
import type { ChiangShoeId } from './shoeShopCatalog';

export interface SiheyuanViewportProps {
  timeTarget: number; // 0 = Day, 0.5 = Dusk, 1 = Night
  lanternsOn: boolean;
  nightFlashlight: boolean;
  autoRotate: boolean;
  constructionActive: boolean;
  mainDoorsOpen: boolean;
  raining: boolean;
  typhoon?: boolean;
  snowing: boolean;
  fireworks: boolean;
  sentryDefense: boolean;
  armyOrder: ArmyOrder;
  rallyPoint: RallyPoint | null;
  deployMode: boolean;
  enemyOrder: EnemyOrder;
  enemyTargetPoint: RallyPoint | null;
  enemyAimMode: boolean;
  enemySpawnNonce: number;
  enemyArtilleryActive: boolean;
  enemyTanksAttack: boolean;
  ijaAttack: boolean;
  enemyAirAttack: boolean;
  enemyNavyAttack: boolean;
  nanjingGateOpen: boolean;
  medicSurgeNonce: number;
  repairDispatchNonce: number;
  friendlyArtControl: FriendlyArtilleryControlState;
  friendlyArtAimMode: boolean;
  friendlySpawnNonce: number;
  friendlyContinuousSpawn: boolean;
  detonateRequest: { id: DetonateTargetId; nonce: number } | null;
  detonatePickMode: boolean;
  mortarControl: MortarControlState;
  mortarAimMode: boolean;
  chiangControlActive: boolean;
  chiangFirstPerson: boolean;
  chiangWeapon: ChiangWeaponType;
  chiangShoe: ChiangShoeId;
  chiangHoldFlag: boolean;
  chiangAiming: boolean;
  chiangFollowCam: boolean;
  chiangInspectActive?: boolean;
  chiangDpad: { fwd: number; right: number };
  chiangFireNonce: number;
  chiangFireHeld: boolean;
  chiangReloading?: boolean;
  chiangJumpNonce: number;
  chiangRallyNonce: number;
  chiangStrikeNonce: number;
  chiangResetNonce: number;
  fortifyActive: boolean;
  nanjingBuildActive: boolean;
  nanjingBoostNonce: number;
  hideSiheyuan: boolean;
  airbaseControl: AirbaseControlState;
  navyControl: NavyControlState;
  navyAimMode: boolean;
  armyControlActive: boolean;
  armyFireAllowed: boolean;
  armyFormation: 'square' | 'line' | 'wedge';
  armyVolleyNonce: number;
  armyDpad: { fwd: number; right: number };
  mealTimeActive?: boolean;
  barracksRestActive?: boolean;
  farmlandHarvestNonce?: number;
  grainStock?: number;
  policeControlActive: boolean;
  policeFollowCam: boolean;
  policeFireAllowed: boolean;
  policeFormation: PoliceFormation;
  policeVolleyNonce: number;
  policeReinforceNonce: number;
  policeDeployHqNonce: number;
  policeDeployMarketNonce: number;
  policeGarrisonNanjing: boolean;
  policeDpad: { fwd: number; right: number };
  performanceMode: boolean;
  fsrMode: FsrMode;
  dlss5Mode: Dlss5Mode;
  rayTracingMode?: RayTracingMode;
  cpuTuneMode?: CpuTuneMode;
  onFire: boolean;
  extinguishing: boolean;
  activePreset: CameraPresetId;
  presetTrigger: number;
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

export function SiheyuanViewport(props: SiheyuanViewportProps) {
  const {
    timeTarget,
    lanternsOn,
    nightFlashlight,
    autoRotate,
    constructionActive,
    mainDoorsOpen,
    raining,
    typhoon = false,
    snowing,
    fireworks,
    sentryDefense,
    armyOrder,
    rallyPoint,
    deployMode,
    enemyOrder,
    enemyTargetPoint,
    enemyAimMode,
    enemySpawnNonce,
    enemyArtilleryActive,
    enemyTanksAttack,
    ijaAttack,
    enemyAirAttack,
    enemyNavyAttack,
    nanjingGateOpen,
    medicSurgeNonce,
    repairDispatchNonce,
    friendlyArtControl,
    friendlyArtAimMode,
    friendlySpawnNonce,
    friendlyContinuousSpawn,
    detonateRequest,
    detonatePickMode,
    mortarControl,
    mortarAimMode,
    chiangControlActive,
    chiangFirstPerson,
    chiangWeapon,
    chiangShoe,
    chiangHoldFlag,
    chiangAiming,
    chiangFollowCam,
    chiangInspectActive = false,
    chiangDpad,
    chiangFireNonce,
    chiangFireHeld,
    chiangReloading = false,
    chiangJumpNonce,
    chiangRallyNonce,
    chiangStrikeNonce,
    chiangResetNonce,
    fortifyActive,
    nanjingBuildActive,
    nanjingBoostNonce,
    hideSiheyuan,
    airbaseControl,
    navyControl,
    navyAimMode,
    armyControlActive,
    armyFireAllowed,
    armyFormation,
    armyVolleyNonce,
    armyDpad,
    mealTimeActive = false,
    barracksRestActive = false,
    farmlandHarvestNonce = 0,
    grainStock = 0,
    policeControlActive,
    policeFollowCam,
    policeFireAllowed,
    policeFormation,
    policeVolleyNonce,
    policeReinforceNonce,
    policeDeployHqNonce,
    policeDeployMarketNonce,
    policeGarrisonNanjing,
    policeDpad,
    performanceMode,
    fsrMode,
    dlss5Mode,
    rayTracingMode = 'off',
    cpuTuneMode = 'auto',
    onFire,
    extinguishing,
    activePreset,
    presetTrigger,
    onUserOrbitStart,
    onToggleMainDoors,
    onToggleNanjingGate,
    onPlaceRallyPoint,
    onSetEnemyTarget,
    onSetMortarTarget,
    onSetFriendlyArtTarget,
    onSetNavyTarget,
    onDetonateBuilding,
    onFireExtinguished,
    onFireworkBurst,
    onThunder,
    onRifleShot,
    onMortarFire,
    onMortarImpact,
    onEnemyCannonFire,
    onHitFlesh,
    onEnemyShot,
    onChiangFpFire,
    onChiangShot,
    onMolotovBurst,
    onChiangAimStateChange,
    onChiangCrosshairUpdate,
    onChiangPointerLockChange,
    onNearShoeShop,
    onNearWeaponShop,
    onCombatStats,
    onFpsUpdate,
    onCpuTelemetryUpdate,
    onFarmlandHarvest,
    onFarmlandStatus,
    onLoadProgress,
  } = props;

  const containerRef = useRef<HTMLDivElement>(null);
  const [contextLost, setContextLost] = useState(false);
  const [hologyRuntime, setHologyRuntime] = useState<HologyApplicationRuntime<SiheyuanHologyGame> | null>(
    null,
  );
  const bridge = useMemo(() => new BattlefieldBridgeService(), []);

  // Sync props to BattlefieldBridgeService cleanly without recreating the Hology runtime
  useEffect(() => {
    bridge.timeTarget = timeTarget;
    bridge.wakeRender();
  }, [bridge, timeTarget]);

  useEffect(() => {
    bridge.lanternsOn = lanternsOn;
    bridge.wakeRender();
  }, [bridge, lanternsOn]);

  useEffect(() => {
    bridge.nightFlashlight = nightFlashlight;
    bridge.wakeRender();
  }, [bridge, nightFlashlight]);

  useEffect(() => {
    bridge.autoRotate = autoRotate;
    bridge.wakeRender();
  }, [bridge, autoRotate]);

  useEffect(() => {
    bridge.constructionActive = constructionActive;
    bridge.wakeRender();
  }, [bridge, constructionActive]);

  useEffect(() => {
    bridge.mainDoorsOpen = mainDoorsOpen;
    bridge.wakeRender();
  }, [bridge, mainDoorsOpen]);

  useEffect(() => {
    bridge.raining = raining;
    bridge.wakeRender();
  }, [bridge, raining]);

  useEffect(() => {
    bridge.typhoon = typhoon;
    bridge.wakeRender();
  }, [bridge, typhoon]);

  useEffect(() => {
    bridge.snowing = snowing;
    bridge.wakeRender();
  }, [bridge, snowing]);

  useEffect(() => {
    bridge.fireworks = fireworks;
    bridge.wakeRender();
  }, [bridge, fireworks]);

  useEffect(() => {
    bridge.sentryDefense = sentryDefense;
    bridge.wakeRender();
  }, [bridge, sentryDefense]);

  useEffect(() => {
    bridge.armyOrder = armyOrder;
    bridge.wakeRender();
  }, [bridge, armyOrder]);

  useEffect(() => {
    bridge.rallyPoint = rallyPoint;
    bridge.wakeRender();
  }, [bridge, rallyPoint]);

  useEffect(() => {
    bridge.deployMode = deployMode;
  }, [bridge, deployMode]);

  useEffect(() => {
    bridge.enemyOrder = enemyOrder;
    bridge.wakeRender();
  }, [bridge, enemyOrder]);

  useEffect(() => {
    bridge.enemyTargetPoint = enemyTargetPoint;
    bridge.wakeRender();
  }, [bridge, enemyTargetPoint]);

  useEffect(() => {
    bridge.enemyAimMode = enemyAimMode;
  }, [bridge, enemyAimMode]);

  useEffect(() => {
    bridge.enemySpawnNonce = enemySpawnNonce;
    bridge.wakeRender();
  }, [bridge, enemySpawnNonce]);

  useEffect(() => {
    bridge.enemyArtilleryActive = enemyArtilleryActive;
    bridge.wakeRender();
  }, [bridge, enemyArtilleryActive]);

  useEffect(() => {
    bridge.enemyTanksAttack = enemyTanksAttack;
    bridge.wakeRender();
  }, [bridge, enemyTanksAttack]);

  useEffect(() => {
    bridge.ijaAttack = ijaAttack;
    bridge.wakeRender();
  }, [bridge, ijaAttack]);

  useEffect(() => {
    bridge.enemyAirAttack = enemyAirAttack;
    bridge.wakeRender();
  }, [bridge, enemyAirAttack]);

  useEffect(() => {
    bridge.enemyNavyAttack = enemyNavyAttack;
    bridge.wakeRender();
  }, [bridge, enemyNavyAttack]);

  useEffect(() => {
    bridge.nanjingGateOpen = nanjingGateOpen;
    bridge.wakeRender();
  }, [bridge, nanjingGateOpen]);

  useEffect(() => {
    bridge.medicSurgeNonce = medicSurgeNonce;
    bridge.wakeRender();
  }, [bridge, medicSurgeNonce]);

  useEffect(() => {
    bridge.repairDispatchNonce = repairDispatchNonce;
    bridge.wakeRender();
  }, [bridge, repairDispatchNonce]);

  useEffect(() => {
    bridge.friendlyArtControl = friendlyArtControl;
    bridge.wakeRender();
  }, [bridge, friendlyArtControl]);

  useEffect(() => {
    bridge.friendlyArtAimMode = friendlyArtAimMode;
  }, [bridge, friendlyArtAimMode]);

  useEffect(() => {
    bridge.friendlySpawnNonce = friendlySpawnNonce;
    bridge.wakeRender();
  }, [bridge, friendlySpawnNonce]);

  useEffect(() => {
    bridge.friendlyContinuousSpawn = friendlyContinuousSpawn;
    bridge.wakeRender();
  }, [bridge, friendlyContinuousSpawn]);

  useEffect(() => {
    bridge.detonateRequest = detonateRequest;
    bridge.wakeRender();
  }, [bridge, detonateRequest]);

  useEffect(() => {
    bridge.detonatePickMode = detonatePickMode;
  }, [bridge, detonatePickMode]);

  useEffect(() => {
    bridge.mortarControl = mortarControl;
    bridge.wakeRender();
  }, [bridge, mortarControl]);

  useEffect(() => {
    bridge.mortarAimMode = mortarAimMode;
  }, [bridge, mortarAimMode]);

  useEffect(() => {
    bridge.chiangControlActive = chiangControlActive;
    if (chiangControlActive) {
      bridge.chiangSnapCam = true;
    } else {
      bridge.chiangClickTarget = null;
    }
    bridge.wakeRender();
  }, [bridge, chiangControlActive]);

  useEffect(() => {
    bridge.chiangFirstPerson = chiangFirstPerson;
    if (!chiangFirstPerson && bridge.chiangControlActive) {
      bridge.chiangSnapCam = true;
    } else if (chiangFirstPerson) {
      bridge.chiangClickTarget = null;
    }
    bridge.wakeRender();
  }, [bridge, chiangFirstPerson]);

  useEffect(() => {
    bridge.chiangWeapon = chiangWeapon;
    bridge.wakeRender();
  }, [bridge, chiangWeapon]);

  useEffect(() => {
    bridge.chiangShoe = chiangShoe;
    bridge.wakeRender();
  }, [bridge, chiangShoe]);

  useEffect(() => {
    bridge.chiangHoldFlag = chiangHoldFlag;
    bridge.wakeRender();
  }, [bridge, chiangHoldFlag]);

  useEffect(() => {
    bridge.chiangAiming = chiangAiming;
    bridge.wakeRender();
  }, [bridge, chiangAiming]);

  useEffect(() => {
    bridge.chiangFollowCam = chiangFollowCam;
    if (chiangFollowCam && bridge.chiangControlActive) {
      bridge.chiangSnapCam = true;
    }
    bridge.wakeRender();
  }, [bridge, chiangFollowCam]);

  useEffect(() => {
    bridge.chiangInspectActive = chiangInspectActive;
    bridge.wakeRender();
  }, [bridge, chiangInspectActive]);

  useEffect(() => {
    bridge.chiangDpad = chiangDpad;
    if (chiangDpad.fwd !== 0 || chiangDpad.right !== 0) {
      bridge.chiangClickTarget = null;
    }
    bridge.wakeRender();
  }, [bridge, chiangDpad]);

  useEffect(() => {
    bridge.chiangFireNonce = chiangFireNonce;
    bridge.wakeRender();
  }, [bridge, chiangFireNonce]);

  useEffect(() => {
    bridge.chiangFireHeld = chiangFireHeld;
    bridge.wakeRender();
  }, [bridge, chiangFireHeld]);

  useEffect(() => {
    bridge.chiangReloading = chiangReloading;
    bridge.wakeRender();
  }, [bridge, chiangReloading]);

  useEffect(() => {
    bridge.chiangJumpNonce = chiangJumpNonce;
    bridge.wakeRender();
  }, [bridge, chiangJumpNonce]);

  useEffect(() => {
    bridge.chiangRallyNonce = chiangRallyNonce;
    bridge.wakeRender();
  }, [bridge, chiangRallyNonce]);

  useEffect(() => {
    bridge.chiangStrikeNonce = chiangStrikeNonce;
    bridge.wakeRender();
  }, [bridge, chiangStrikeNonce]);

  useEffect(() => {
    bridge.chiangResetNonce = chiangResetNonce;
    bridge.chiangClickTarget = null;
    if (bridge.chiangControlActive) {
      bridge.chiangSnapCam = true;
    }
    bridge.wakeRender();
  }, [bridge, chiangResetNonce]);

  useEffect(() => {
    bridge.fortifyActive = fortifyActive;
    bridge.wakeRender();
  }, [bridge, fortifyActive]);

  useEffect(() => {
    bridge.nanjingBuildActive = nanjingBuildActive;
    bridge.wakeRender();
  }, [bridge, nanjingBuildActive]);

  useEffect(() => {
    bridge.nanjingBoostNonce = nanjingBoostNonce;
    bridge.wakeRender();
  }, [bridge, nanjingBoostNonce]);

  useEffect(() => {
    bridge.hideSiheyuan = hideSiheyuan;
    bridge.wakeRender();
  }, [bridge, hideSiheyuan]);

  useEffect(() => {
    bridge.airbaseControl = airbaseControl;
    bridge.wakeRender();
  }, [bridge, airbaseControl]);

  useEffect(() => {
    bridge.navyControl = navyControl;
    bridge.wakeRender();
  }, [bridge, navyControl]);

  useEffect(() => {
    bridge.navyAimMode = navyAimMode;
  }, [bridge, navyAimMode]);

  useEffect(() => {
    bridge.armyControlActive = armyControlActive;
    if (!armyControlActive) {
      bridge.armyClickTarget = null;
    }
    bridge.wakeRender();
  }, [bridge, armyControlActive]);

  useEffect(() => {
    bridge.armyFireAllowed = armyFireAllowed;
    bridge.wakeRender();
  }, [bridge, armyFireAllowed]);

  useEffect(() => {
    bridge.armyFormation = armyFormation;
    bridge.wakeRender();
  }, [bridge, armyFormation]);

  useEffect(() => {
    bridge.armyVolleyNonce = armyVolleyNonce;
    bridge.wakeRender();
  }, [bridge, armyVolleyNonce]);

  useEffect(() => {
    bridge.armyDpad = armyDpad;
    if (armyDpad.fwd !== 0 || armyDpad.right !== 0) {
      bridge.armyClickTarget = null;
    }
    bridge.wakeRender();
  }, [bridge, armyDpad]);

  useEffect(() => {
    bridge.mealTimeActive = mealTimeActive;
    bridge.wakeRender();
  }, [bridge, mealTimeActive]);

  useEffect(() => {
    bridge.barracksRestActive = barracksRestActive;
    bridge.wakeRender();
  }, [bridge, barracksRestActive]);

  useEffect(() => {
    bridge.farmlandHarvestNonce = farmlandHarvestNonce;
    bridge.wakeRender();
  }, [bridge, farmlandHarvestNonce]);

  useEffect(() => {
    bridge.grainStock = grainStock;
    bridge.wakeRender();
  }, [bridge, grainStock]);

  useEffect(() => {
    bridge.policeControlActive = policeControlActive;
    if (policeControlActive) {
      bridge.policeSnapCam = true;
    } else {
      bridge.policeClickTarget = null;
    }
    bridge.wakeRender();
  }, [bridge, policeControlActive]);

  useEffect(() => {
    bridge.policeFollowCam = policeFollowCam;
    if (policeFollowCam && bridge.policeControlActive) {
      bridge.policeSnapCam = true;
    }
    bridge.wakeRender();
  }, [bridge, policeFollowCam]);

  useEffect(() => {
    bridge.policeFireAllowed = policeFireAllowed;
    bridge.wakeRender();
  }, [bridge, policeFireAllowed]);

  useEffect(() => {
    bridge.policeFormation = policeFormation;
    bridge.wakeRender();
  }, [bridge, policeFormation]);

  useEffect(() => {
    bridge.policeVolleyNonce = policeVolleyNonce;
    bridge.wakeRender();
  }, [bridge, policeVolleyNonce]);

  useEffect(() => {
    bridge.policeReinforceNonce = policeReinforceNonce;
    bridge.wakeRender();
  }, [bridge, policeReinforceNonce]);

  useEffect(() => {
    bridge.policeDeployHqNonce = policeDeployHqNonce;
    bridge.policeClickTarget = null;
    if (bridge.policeControlActive) {
      bridge.policeSnapCam = true;
    }
    bridge.wakeRender();
  }, [bridge, policeDeployHqNonce]);

  useEffect(() => {
    bridge.policeDeployMarketNonce = policeDeployMarketNonce;
    bridge.policeClickTarget = null;
    if (bridge.policeControlActive) {
      bridge.policeSnapCam = true;
    }
    bridge.wakeRender();
  }, [bridge, policeDeployMarketNonce]);

  useEffect(() => {
    bridge.policeGarrisonNanjing = policeGarrisonNanjing;
    bridge.policeClickTarget = null;
    if (bridge.policeControlActive) {
      bridge.policeSnapCam = true;
    }
    bridge.wakeRender();
  }, [bridge, policeGarrisonNanjing]);

  useEffect(() => {
    bridge.policeDpad = policeDpad;
    if (policeDpad.fwd !== 0 || policeDpad.right !== 0) {
      bridge.policeClickTarget = null;
    }
    bridge.wakeRender();
  }, [bridge, policeDpad]);

  useEffect(() => {
    bridge.performanceMode = performanceMode;
    bridge.syncQuality();
    bridge.wakeRender();
  }, [bridge, performanceMode]);

  useEffect(() => {
    bridge.fsrMode = fsrMode;
    bridge.syncQuality();
    bridge.wakeRender();
  }, [bridge, fsrMode]);

  useEffect(() => {
    bridge.dlss5Mode = dlss5Mode;
    bridge.syncQuality();
    bridge.wakeRender();
  }, [bridge, dlss5Mode]);

  useEffect(() => {
    bridge.rayTracingMode = rayTracingMode;
    bridge.syncQuality();
    bridge.wakeRender();
  }, [bridge, rayTracingMode]);

  useEffect(() => {
    bridge.cpuTuneMode = cpuTuneMode;
    bridge.syncQuality();
    bridge.wakeRender();
  }, [bridge, cpuTuneMode]);

  useEffect(() => {
    bridge.onFire = onFire;
    bridge.wakeRender();
  }, [bridge, onFire]);

  useEffect(() => {
    bridge.extinguishing = extinguishing;
    bridge.wakeRender();
  }, [bridge, extinguishing]);

  useEffect(() => {
    if (presetTrigger > 0) {
      bridge.cameraTransition = { active: true, presetId: activePreset };
      bridge.wakeRender();
    }
  }, [bridge, activePreset, presetTrigger]);

  useEffect(() => {
    bridge.callbacks = {
      onUserOrbitStart,
      onToggleMainDoors,
      onToggleNanjingGate,
      onPlaceRallyPoint,
      onSetEnemyTarget,
      onSetMortarTarget,
      onSetFriendlyArtTarget,
      onSetNavyTarget,
      onDetonateBuilding,
      onFireExtinguished,
      onFireworkBurst,
      onThunder,
      onRifleShot,
      onMortarFire,
      onMortarImpact,
      onEnemyCannonFire,
      onHitFlesh,
      onEnemyShot,
      onChiangFpFire,
      onChiangShot,
      onMolotovBurst,
      onChiangAimStateChange,
      onChiangCrosshairUpdate,
      onChiangPointerLockChange,
      onNearShoeShop,
      onNearWeaponShop,
      onCombatStats,
      onFpsUpdate,
      onCpuTelemetryUpdate,
      onFarmlandHarvest,
      onFarmlandStatus,
      onLoadProgress,
    };
  }, [
    bridge,
    onUserOrbitStart,
    onToggleMainDoors,
    onToggleNanjingGate,
    onPlaceRallyPoint,
    onSetEnemyTarget,
    onSetMortarTarget,
    onSetFriendlyArtTarget,
    onSetNavyTarget,
    onDetonateBuilding,
    onFireExtinguished,
    onFireworkBurst,
    onThunder,
    onRifleShot,
    onMortarFire,
    onMortarImpact,
    onEnemyCannonFire,
    onHitFlesh,
    onEnemyShot,
    onChiangFpFire,
    onChiangShot,
    onMolotovBurst,
    onChiangAimStateChange,
    onChiangCrosshairUpdate,
    onChiangPointerLockChange,
    onNearShoeShop,
    onNearWeaponShop,
    onCombatStats,
    onFpsUpdate,
    onCpuTelemetryUpdate,
    onFarmlandHarvest,
    onFarmlandStatus,
    onLoadProgress,
  ]);

  // Boot & mount full Hology Engine runtime
  useEffect(() => {
    const mountEl = containerRef.current;
    if (!mountEl) return;

    const win = window as unknown as { process?: { argv?: unknown } };
    if (win.process && !Array.isArray(win.process.argv)) {
      try {
        win.process.argv = [];
      } catch {
        try {
          Object.defineProperty(win.process, 'argv', {
            value: [],
            writable: true,
            configurable: true,
          });
        } catch {
          try {
            win.process = { ...win.process, argv: [] };
          } catch {
            // Ignore non-configurable host process object
          }
        }
      }
    }

    let disposed = false;
    bridge.onContextLostFn = (lost) => setContextLost(lost);
    bridge.callbacks.onLoadProgress?.(8, '初始化 Hology Engine 與場景核心...');

    const renderingHost = createSiheyuanRenderingHost(mountEl, bridge);
    const runtime = initiateApplication(SiheyuanHologyGame, {
      dataDir: '',
      runtimeDataUrl: getBattlefieldRuntimeDataUrl(),
      renderingHost,
      shaders: {},
      actors: HOLOGY_BATTLEFIELD_ACTORS as unknown as InitiateApplicationConfig['actors'],
      useNativeRapier: false,
    });
    setHologyRuntime(runtime);

    void runtime
      .loadGame(SiheyuanHologyGame, { sceneName: BATTLEFIELD_SCENE_NAME })
      .catch((err) => {
        if (!disposed) {
          console.error('Hology Engine battlefield boot error:', err);
        }
      });

    return () => {
      disposed = true;
      bridge.onContextLostFn = null;
      setHologyRuntime(null);
      void runtime.shutdown().catch(() => {});
    };
  }, [bridge]);

  const viewportContent = (
    <div className="relative w-full h-full overflow-hidden">
      <div
        ref={containerRef}
        className={`w-full h-full ${
          deployMode ||
          mortarAimMode ||
          enemyAimMode ||
          detonatePickMode ||
          friendlyArtAimMode ||
          navyAimMode ||
          (chiangControlActive && chiangFirstPerson && !chiangInspectActive)
            ? 'cursor-crosshair'
            : 'cursor-grab active:cursor-grabbing'
        }`}
      />
      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-stone-900 text-stone-100">
          <div className="text-center px-6 py-4">
            <p className="font-display-serif text-lg">3D 視圖渲染暫時中斷</p>
            <p className="text-sm text-stone-400 mt-1">WebGL 內容正在恢復中，請稍候。</p>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <HologyRuntimeContext.Provider
      value={hologyRuntime as unknown as ContextType<typeof HologyRuntimeContext>}
    >
      {viewportContent}
    </HologyRuntimeContext.Provider>
  );
}
