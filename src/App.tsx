import { useCallback, useEffect, useRef, useState } from 'react';
import { GameLoadingOverlay } from './components/GameLoadingOverlay';
import { DraggablePanel } from './components/DraggablePanel';
import { GoogleAuthControl } from './components/GoogleAuthControl';
import {
  IntelCategory,
  IntelReport,
  MilitaryIntelSidebar,
} from './components/MilitaryIntelSidebar';
import { ShoeShopModal } from './components/ShoeShopModal';
import { WeaponShopModal } from './components/WeaponShopModal';
import { useAuth } from './contexts/AuthContext';
import {
  type ChiangShoeId,
  loadShoeSaveState,
  saveShoeSaveState,
  type ShoeSpec,
} from './scene/shoeShopCatalog';
import {
  loadOwnedWeapons,
  saveOwnedWeapons,
  type WeaponShopSpec,
} from './scene/weaponShopCatalog';
import {
  DEFENSE_DAY_DURATION_SEC,
  evaluateHonors,
  HONOR_MEDALS,
  loadPersistedHonor,
  savePersistedHonor,
} from './scene/honorMedals';
import {
  Anchor,
  BedDouble,
  Bomb,
  Camera,
  Castle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CloudRain,
  Coins,
  Cpu,
  Crosshair,
  DoorClosed,
  DoorOpen,
  Download,
  Droplets,
  Eye,
  EyeOff,
  Flag,
  Flame,
  Flashlight,
  Gauge,
  GripHorizontal,
  HeartPulse,
  Lamp,
  MapPin,
  Maximize2,
  Minimize2,
  Moon,
  Package,
  Plane,
  RotateCw,
  Shield,
  ShieldAlert,
  ShoppingBag,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Sun,
  Sunset,
  Swords,
  Target,
  Terminal,
  UserCheck,
  Users,
  Utensils,
  Volume2,
  VolumeX,
  Wheat,
  Wind,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { SiheyuanAudioEngine } from './audio/siheyuanAudio';
import { buildZipBlob } from './utils/zipBuilder';
import { CAMERA_PRESETS, CameraPresetId } from './scene/cameraPresets';
import {
  FarmlandHarvestEvent,
  FarmlandStatusSnapshot,
} from './scene/farmlandSystem';
import {
  CPU_TUNE_LABEL_MAP,
  CPU_TUNE_MODE_CYCLE,
  CpuTelemetrySnapshot,
  CpuTuneMode,
} from './scene/cpuTurboEngine';
import { TIME_PRESET_VALUES, TimePreset } from './scene/dayNightSystem';
import {
  DLSS5_LABEL_MAP,
  DLSS5_MODE_CYCLE,
  Dlss5Mode,
} from './scene/dlss5NeuralRenderer';
import { FSR_LABEL_MAP, FSR_MODE_CYCLE, FsrMode } from './scene/fsrUpscaler';
import {
  RAY_TRACING_LABEL_MAP,
  RAY_TRACING_MODE_CYCLE,
  RayTracingMode,
} from './scene/rayTracingRenderer';
import {
  AirbaseControlState,
  ArmyOrder,
  ChiangWeaponType,
  CombatStats,
  EnemyOrder,
  FriendlyArtilleryControlState,
  MortarControlState,
  NavyControlState,
  NavyFleetStance,
  PoliceFormation,
  RallyPoint,
} from './scene/sentrySystem';
import { SiheyuanViewport } from './scene/SiheyuanViewport';
import { buildAndroidApkKitZip } from './utils/apkKit';
import { buildWindowsExeKitZip } from './utils/exeKit';
import { buildStandalonePyBlob } from './utils/pyKit';

function getTimeLabel(t: number, raining: boolean, snowing: boolean, typhoon: boolean): string {
  if (typhoon) {
    if (t < 0.25) return '午時 · 狂風暴雨';
    if (t < 0.65) return '酉時 · 颱風驟雨';
    return '亥時 · 狂颱夜雨';
  }
  if (snowing) {
    if (t < 0.25) return '午時 · 瑞雪紛飛';
    if (t < 0.65) return '酉時 · 暮雪紛紛';
    return '亥時 · 夜雪銀輝';
  }
  if (raining) {
    if (t < 0.25) return '午時 · 細雨霏霏';
    if (t < 0.65) return '酉時 · 暮雨微茫';
    return '亥時 · 夜雨瀟瀟';
  }
  if (t < 0.25) return '午時 · 正午晴日';
  if (t < 0.65) return '酉時 · 暮色餘暉';
  return '亥時 · 月夜華燈';
}

function detectCompactViewport(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const isCoarse =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  return w < 768 || h < 540 || (isCoarse && w < 1024);
}

type DockTab = 'main' | 'army' | 'enemy' | 'defense' | 'scene' | 'all';
type MinimizablePanelKey =
  | 'camera'
  | 'chiang'
  | 'army'
  | 'police'
  | 'mortar'
  | 'friendlyArt'
  | 'navy';

export default function App() {
  const { profile: authProfile } = useAuth();
  const [timeTarget, setTimeTarget] = useState<number>(TIME_PRESET_VALUES.day);
  const [lanternsOn, setLanternsOn] = useState<boolean>(true);
  const [nightFlashlight, setNightFlashlight] = useState<boolean>(false);
  const [autoRotate, setAutoRotate] = useState<boolean>(false);
  const [constructionActive] = useState<boolean>(true);
  const [mainDoorsOpen, setMainDoorsOpen] = useState<boolean>(false);
  const [raining, setRaining] = useState<boolean>(false);
  const [typhoon, setTyphoon] = useState<boolean>(false);
  const [snowing] = useState<boolean>(false);
  const [fireworks] = useState<boolean>(false);
  const [sentryDefense, setSentryDefense] = useState<boolean>(false);
  const [armyOrder, setArmyOrder] = useState<ArmyOrder>('patrol');
  const [rallyPoint, setRallyPoint] = useState<RallyPoint | null>(null);
  const [deployMode, setDeployMode] = useState<boolean>(false);
  const [enemyOrder, setEnemyOrder] = useState<EnemyOrder>('standby');
  const [enemyTargetPoint, setEnemyTargetPoint] = useState<RallyPoint | null>(null);
  const [enemyAimMode, setEnemyAimMode] = useState<boolean>(false);
  const [enemySpawnNonce, setEnemySpawnNonce] = useState<number>(0);
  const [enemyArtilleryActive, setEnemyArtilleryActive] = useState<boolean>(false);
  const [enemyTanksAttack, setEnemyTanksAttack] = useState<boolean>(false);
  const [ijaAttack, setIjaAttack] = useState<boolean>(false);
  const [enemyAirAttack, setEnemyAirAttack] = useState<boolean>(false);
  const [enemyNavyAttack, setEnemyNavyAttack] = useState<boolean>(false);
  const [nanjingGateOpen, setNanjingGateOpen] = useState<boolean>(true);
  const [medicSurgeNonce, setMedicSurgeNonce] = useState<number>(0);
  const [repairDispatchNonce, setRepairDispatchNonce] = useState<number>(0);
  const [friendlyArtEnabled, setFriendlyArtEnabled] = useState<boolean>(false);
  const [friendlyArtAutoTarget, setFriendlyArtAutoTarget] = useState<boolean>(true);
  const [friendlyArtTarget, setFriendlyArtTarget] = useState<RallyPoint>({ x: -1.6, z: 38.5 });
  const [friendlyArtPanelOpen, setFriendlyArtPanelOpen] = useState<boolean>(false);
  const [friendlyArtAimMode, setFriendlyArtAimMode] = useState<boolean>(false);
  const [friendlyArtilleryNonce, setFriendlyArtilleryNonce] = useState<number>(0);
  const [friendlyArtInNanjing, setFriendlyArtInNanjing] = useState<boolean>(false);
  const [bombardEnemyCity, setBombardEnemyCity] = useState<boolean>(false);
  const [friendlySpawnNonce, setFriendlySpawnNonce] = useState<number>(0);
  const [friendlyContinuousSpawn, setFriendlyContinuousSpawn] = useState<boolean>(false);
  const [mortarPanelOpen, setMortarPanelOpen] = useState<boolean>(false);
  const [mortarAimMode, setMortarAimMode] = useState<boolean>(false);
  const [mortarTarget, setMortarTarget] = useState<RallyPoint>({ x: -2.5, z: 31.5 });
  const [mortarElevationDeg, setMortarElevationDeg] = useState<number>(60);
  const [mortarAutoFire, setMortarAutoFire] = useState<boolean>(true);
  const [mortarFireNonce, setMortarFireNonce] = useState<number>(0);
  const [chiangControlActive, setChiangControlActive] = useState<boolean>(false);
  const [chiangFirstPerson, setChiangFirstPerson] = useState<boolean>(true);
  const [chiangInspectActive, setChiangInspectActive] = useState<boolean>(false);
  const [chiangWeapon, setChiangWeapon] = useState<ChiangWeaponType>('c96');
  const CHIANG_MAG_SIZES: Record<ChiangWeaponType, { max: number; reloadMs: number }> = {
    c96: { max: 10, reloadMs: 1250 },
    deagle: { max: 7, reloadMs: 1450 },
    benelli_m4: { max: 7, reloadMs: 1250 },
    ak47: { max: 30, reloadMs: 1650 },
    soviet_ak47: { max: 30, reloadMs: 1750 },
    sten: { max: 32, reloadMs: 1500 },
    glock18: { max: 33, reloadMs: 1200 },
    ppsh: { max: 71, reloadMs: 2050 },
    mp40: { max: 32, reloadMs: 1500 },
    type73: { max: 30, reloadMs: 1850 },
    huochong: { max: 1, reloadMs: 1900 },
  };
  const [chiangAmmo, setChiangAmmo] = useState<number>(10);
  const [chiangReloading, setChiangReloading] = useState<boolean>(false);
  const chiangAmmoRef = useRef<number>(10);
  const chiangReloadingRef = useRef<boolean>(false);
  const chiangWeaponRef = useRef<ChiangWeaponType>('c96');
  const chiangReloadTimerRef = useRef<number | null>(null);
  chiangAmmoRef.current = chiangAmmo;
  chiangReloadingRef.current = chiangReloading;
  chiangWeaponRef.current = chiangWeapon;
  const [initialShoeSave] = useState(() => loadShoeSaveState());
  const [silverCoins, setSilverCoins] = useState<number>(initialShoeSave.silverCoins);
  const [ownedShoes, setOwnedShoes] = useState<ChiangShoeId[]>(initialShoeSave.ownedShoes);
  const [chiangShoe, setChiangShoe] = useState<ChiangShoeId>(initialShoeSave.equippedShoe);
  const [ownedWeapons, setOwnedWeapons] = useState<ChiangWeaponType[]>(() => loadOwnedWeapons());
  const ownedWeaponsRef = useRef<ChiangWeaponType[]>(ownedWeapons);
  ownedWeaponsRef.current = ownedWeapons;
  const [weaponShopOpen, setWeaponShopOpen] = useState<boolean>(false);
  const [nearWeaponShop, setNearWeaponShop] = useState<boolean>(false);
  const nearWeaponShopRef = useRef<boolean>(false);
  nearWeaponShopRef.current = nearWeaponShop;
  const [chiangHoldFlag, setChiangHoldFlag] = useState<boolean>(true);
  const [shoeShopOpen, setShoeShopOpen] = useState<boolean>(false);
  const [nearShoeShop, setNearShoeShop] = useState<boolean>(false);
  const nearShoeShopRef = useRef<boolean>(false);
  nearShoeShopRef.current = nearShoeShop;
  const [fsrMode, setFsrMode] = useState<FsrMode>('off');
  const [dlss5Mode, setDlss5Mode] = useState<Dlss5Mode>('off');
  const [rayTracingMode, setRayTracingMode] = useState<RayTracingMode>('off');
  const [cpuTuneMode, setCpuTuneMode] = useState<CpuTuneMode>('auto');
  const [cpuTelemetry, setCpuTelemetry] = useState<CpuTelemetrySnapshot | null>(null);
  const [chiangAiming, setChiangAiming] = useState<boolean>(false);
  const [chiangAdsActive, setChiangAdsActive] = useState<boolean>(false);
  const [chiangPointerLocked, setChiangPointerLocked] = useState<boolean>(false);
  const [chiangCrosshairOnEnemy, setChiangCrosshairOnEnemy] = useState<boolean>(false);
  const [chiangHitFlash, setChiangHitFlash] = useState<{ active: boolean; headshot: boolean }>({
    active: false,
    headshot: false,
  });
  const chiangHitTimerRef = useRef<number | null>(null);
  const lastChiangHitSeqRef = useRef<number>(0);
  const [friendlyFireWarn, setFriendlyFireWarn] = useState<boolean>(false);
  const friendlyFireTimerRef = useRef<number | null>(null);
  const lastFriendlyFireSeqRef = useRef<number>(0);
  const [chiangFollowCam, setChiangFollowCam] = useState<boolean>(true);
  const [chiangDpad, setChiangDpad] = useState<{ fwd: number; right: number }>({
    fwd: 0,
    right: 0,
  });
  const [chiangFireNonce, setChiangFireNonce] = useState<number>(0);
  const [chiangFireHeld, setChiangFireHeld] = useState<boolean>(false);
  const [chiangJumpNonce, setChiangJumpNonce] = useState<number>(0);
  const [chiangRallyNonce, setChiangRallyNonce] = useState<number>(0);
  const [chiangStrikeNonce, setChiangStrikeNonce] = useState<number>(0);
  const [chiangResetNonce, setChiangResetNonce] = useState<number>(0);
  const [fortifyActive, setFortifyActive] = useState<boolean>(false);
  const [nanjingBuildActive, setNanjingBuildActive] = useState<boolean>(true);
  const [nanjingBoostNonce, setNanjingBoostNonce] = useState<number>(0);
  const [hideSiheyuan, setHideSiheyuan] = useState<boolean>(true);
  const [bombersTakeoff, setBombersTakeoff] = useState<boolean>(false);
  const [bombersBombing, setBombersBombing] = useState<boolean>(false);
  const [navyPanelOpen, setNavyPanelOpen] = useState<boolean>(false);
  const [navyEnabled, setNavyEnabled] = useState<boolean>(true);
  const [navyAutoTarget, setNavyAutoTarget] = useState<boolean>(true);
  const [navyTarget, setNavyTarget] = useState<RallyPoint>({ x: -1.6, z: 38.5 });
  const [navyStance, setNavyStance] = useState<NavyFleetStance>('anchor');
  const [navySalvoNonce, setNavySalvoNonce] = useState<number>(0);
  const [navyAimMode, setNavyAimMode] = useState<boolean>(false);
  const [armyControlActive, setArmyControlActive] = useState<boolean>(false);
  const [mealTimeActive, setMealTimeActive] = useState<boolean>(false);
  const [barracksRestActive, setBarracksRestActive] = useState<boolean>(false);
  const [grainStock, setGrainStock] = useState<number>(120);
  const [farmlandHarvestNonce, setFarmlandHarvestNonce] = useState<number>(0);
  const [farmlandStatus, setFarmlandStatus] = useState<FarmlandStatusSnapshot>({
    cropGrowthPct: 72,
    isHarvesting: false,
    harvestCount: 0,
    totalGrainHarvested: 0,
  });
  const [armyFireAllowed, setArmyFireAllowed] = useState<boolean>(true);
  const [armyFormation, setArmyFormation] = useState<'square' | 'line' | 'wedge'>('square');
  const [armyVolleyNonce, setArmyVolleyNonce] = useState<number>(0);
  const [armyDpad, setArmyDpad] = useState<{ fwd: number; right: number }>({
    fwd: 0,
    right: 0,
  });
  const [policeControlActive, setPoliceControlActive] = useState<boolean>(false);
  const [policeFollowCam, setPoliceFollowCam] = useState<boolean>(true);
  const [policeFireAllowed, setPoliceFireAllowed] = useState<boolean>(true);
  const [policeFormation, setPoliceFormation] = useState<PoliceFormation>('cordon');
  const [policeVolleyNonce, setPoliceVolleyNonce] = useState<number>(0);
  const [policeReinforceNonce, setPoliceReinforceNonce] = useState<number>(0);
  const [policeDeployHqNonce, setPoliceDeployHqNonce] = useState<number>(0);
  const [policeDeployMarketNonce, setPoliceDeployMarketNonce] = useState<number>(0);
  const [policeGarrisonNanjing, setPoliceGarrisonNanjing] = useState<boolean>(false);
  const [policeDpad, setPoliceDpad] = useState<{ fwd: number; right: number }>({
    fwd: 0,
    right: 0,
  });
  const [performanceMode, setPerformanceMode] = useState<boolean>(false);
  const [onFire, setOnFire] = useState<boolean>(false);
  const [extinguishing, setExtinguishing] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [activePreset, setActivePreset] = useState<CameraPresetId>('overview');
  const [presetTrigger, setPresetTrigger] = useState<number>(0);
  const [cameraDrawerOpen, setCameraDrawerOpen] = useState<boolean>(false);
  const [intelDrawerOpen, setIntelDrawerOpen] = useState<boolean>(false);
  const [intelUnread, setIntelUnread] = useState<number>(0);
  const intelDrawerOpenRef = useRef<boolean>(intelDrawerOpen);
  const intelSeqRef = useRef<number>(4);
  const formatIntelTime = useCallback(() => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }, []);
  const [intelReports, setIntelReports] = useState<IntelReport[]>(() => {
    const now = new Date();
    const ts = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
    return [
      {
        id: 3,
        category: 'medical',
        title: '戰地醫院救護待命',
        detail: '前線戰地醫院與 4 名衛生兵擔架隊完成進駐，隨時準備後送與急救傷兵。',
        timestamp: ts,
        cameraPreset: 'fieldHospital',
      },
      {
        id: 2,
        category: 'redeploy',
        title: '國軍前線佈防就緒',
        detail: '雙哨塔哨兵、正規軍與首都警察連已就防禦位置，南京城防工程持續推進。',
        timestamp: ts,
        cameraPreset: 'sentry',
      },
      {
        id: 1,
        category: 'enemy',
        title: '對岸小城動態監控',
        detail: '對岸南關小城守軍、6 輛裝甲坦克與 54 名日德精銳目前呈警戒待命狀態。',
        timestamp: ts,
        cameraPreset: 'enemyCamp',
      },
    ];
  });
  const pushIntel = useCallback(
    (
      category: IntelCategory,
      title: string,
      detail: string,
      cameraPreset?: CameraPresetId,
    ) => {
      const nextItem: IntelReport = {
        id: intelSeqRef.current++,
        category,
        title,
        detail,
        timestamp: formatIntelTime(),
        cameraPreset,
      };
      setIntelReports((prev) => [nextItem, ...prev.slice(0, 59)]);
      if (!intelDrawerOpenRef.current) {
        setIntelUnread((n) => n + 1);
      }
    },
    [formatIntelTime],
  );
  const handleToggleIntelDrawer = useCallback(() => {
    setIntelDrawerOpen((prev) => {
      const next = !prev;
      intelDrawerOpenRef.current = next;
      if (next) setIntelUnread(0);
      return next;
    });
    audioRef.current?.playUiClick();
  }, []);
  const handleClearIntelReports = useCallback(() => {
    setIntelReports([]);
    setIntelUnread(0);
    audioRef.current?.playUiClick();
  }, []);
  const [isCompactUi, setIsCompactUi] = useState<boolean>(() => detectCompactViewport());
  const [mobileStatusOpen, setMobileStatusOpen] = useState<boolean>(false);
  const [mobileTopMenuOpen, setMobileTopMenuOpen] = useState<boolean>(false);
  const [dockTab, setDockTab] = useState<DockTab>('main');
  const [minimizedPanels, setMinimizedPanels] = useState<Record<MinimizablePanelKey, boolean>>({
    camera: false,
    chiang: false,
    army: false,
    police: false,
    mortar: false,
    friendlyArt: false,
    navy: false,
  });
  const togglePanelMinimized = useCallback((key: MinimizablePanelKey) => {
    setMinimizedPanels((prev) => ({ ...prev, [key]: !prev[key] }));
    audioRef.current?.playUiClick();
  }, []);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(() => detectCompactViewport());
  const [fps, setFps] = useState<number>(60);
  const [loadProgress, setLoadProgress] = useState<number>(0);
  const [loadStage, setLoadStage] = useState<string>('準備啟動京華四合院 3D 戰場...');
  const handleLoadProgress = useCallback((progress: number, stageLabel: string) => {
    setLoadProgress(progress);
    setLoadStage(stageLabel);
  }, []);
  const [combatStats, setCombatStats] = useState<CombatStats>({
    enemyKills: 0,
    friendlyLosses: 0,
    enemiesAlive: 9,
    regularsAlive: 172,
    damagedBuildings: 0,
    buildingIntegrityPct: 100,
    repairingActive: false,
    fortifyPct: 0,
    nanjingPct: 18,
    gateLmgsOnline: false,
    airbasePct: 0,
    bombersReady: false,
    bombersAirborne: 0,
    enemyTanksAlive: 9,
    policeAlive: 36,
    ijaAlive: 66,
    hospitalRescues: 0,
    hospitalActiveMedics: 0,
    hospitalCarrying: 0,
    hospitalTreating: 0,
    hospitalRevivals: 0,
    nanjingCivilians: 18,
    nanjingIntegrityPct: 100,
    nanjingRuinedZones: 0,
    southCityIntegrityPct: 100,
    southCityRuinedZones: 0,
    armedMines: 0,
    totalMines: 18,
  });
  // Defense days tracker & persistent NRA Honor Medals state
  const [persistedHonor, setPersistedHonor] = useState(() => loadPersistedHonor());
  const [defenseDays, setDefenseDays] = useState<number>(1);
  const [dayProgressSec, setDayProgressSec] = useState<number>(0);
  const [newMedalsCount, setNewMedalsCount] = useState<number>(0);
  const announcedMedalsRef = useRef<Set<string> | null>(null);
  if (announcedMedalsRef.current === null) {
    announcedMedalsRef.current = new Set(persistedHonor.unlockedIds);
  }
  const bestHonorKills = Math.max(
    persistedHonor.bestEnemyKills,
    combatStats.enemyKills,
    authProfile?.bestEnemyKills ?? 0,
  );
  const bestHonorDays = Math.max(persistedHonor.bestDefenseDays, defenseDays);
  const honorEvaluation = evaluateHonors(bestHonorKills, bestHonorDays, persistedHonor.unlockedIds);
  const [downloadingHtml, setDownloadingHtml] = useState<boolean>(false);
  const [downloadingHtmlZip, setDownloadingHtmlZip] = useState<boolean>(false);
  const [downloadingExe, setDownloadingExe] = useState<boolean>(false);
  const [downloadingApk, setDownloadingApk] = useState<boolean>(false);
  const [downloadingPy, setDownloadingPy] = useState<boolean>(false);
  const [htmlModalOpen, setHtmlModalOpen] = useState<boolean>(false);
  const [htmlZipDownloaded, setHtmlZipDownloaded] = useState<boolean>(false);
  const [exeModalOpen, setExeModalOpen] = useState<boolean>(false);
  const [exeDirectDownloaded, setExeDirectDownloaded] = useState<boolean>(false);
  const [apkModalOpen, setApkModalOpen] = useState<boolean>(false);
  const [apkDirectDownloaded, setApkDirectDownloaded] = useState<boolean>(false);
  const [pyModalOpen, setPyModalOpen] = useState<boolean>(false);
  const audioRef = useRef<SiheyuanAudioEngine | null>(null);
  const prevDoorsOpenRef = useRef<boolean>(mainDoorsOpen);

  useEffect(() => {
    const onViewportResize = () => {
      const compact = detectCompactViewport();
      setIsCompactUi(compact);
      if (!compact) {
        setMobileStatusOpen(false);
        setMobileTopMenuOpen(false);
      }
    };
    window.addEventListener('resize', onViewportResize);
    window.addEventListener('orientationchange', onViewportResize);
    return () => {
      window.removeEventListener('resize', onViewportResize);
      window.removeEventListener('orientationchange', onViewportResize);
    };
  }, []);

  const isNightTheme = timeTarget >= 0.42;

  const activeTimePreset: TimePreset | null =
    timeTarget <= 0.12
      ? 'day'
      : timeTarget >= 0.42 && timeTarget <= 0.58
        ? 'dusk'
        : timeTarget >= 0.88
          ? 'night'
          : null;

  const handleSelectTimePreset = useCallback((preset: TimePreset) => {
    setTimeTarget(TIME_PRESET_VALUES[preset]);
    audioRef.current?.playUiClick();
  }, []);

  const handleSelectCameraPreset = useCallback((id: CameraPresetId) => {
    setActivePreset(id);
    setPresetTrigger((n) => n + 1);
    audioRef.current?.playUiClick();
  }, []);

  const handleUserOrbitStart = useCallback(() => {
    setAutoRotate(false);
  }, []);

  const handleFireExtinguished = useCallback(() => {
    setOnFire(false);
    setExtinguishing(false);
    audioRef.current?.playExtinguishedChime();
  }, []);

  const handleFireworkBurst = useCallback(() => {
    audioRef.current?.playFireworkBurst();
  }, []);

  const handleThunder = useCallback((intensity: number) => {
    audioRef.current?.playThunder(intensity);
  }, []);

  const handleRifleShot = useCallback((isLmg?: boolean) => {
    audioRef.current?.playRifleShot(Boolean(isLmg));
  }, []);

  const handleMortarFire = useCallback(() => {
    audioRef.current?.playMortarFire();
  }, []);

  const handleMortarImpact = useCallback(() => {
    audioRef.current?.playMortarImpact();
  }, []);

  const handleEnemyCannonFire = useCallback(() => {
    audioRef.current?.playEnemyCannonFire();
  }, []);

  const handleHitFlesh = useCallback((lethal?: boolean) => {
    audioRef.current?.playHitFlesh(Boolean(lethal));
  }, []);

  const handleEnemyShot = useCallback((isAuto?: boolean) => {
    audioRef.current?.playEnemyShot(Boolean(isAuto));
  }, []);

  const handleChiangFpFire = useCallback(() => {
    setChiangFireNonce((n) => n + 1);
  }, []);

  const startChiangReload = useCallback(
    () => {
      const spec = CHIANG_MAG_SIZES[chiangWeaponRef.current] ?? CHIANG_MAG_SIZES.c96;
      if (chiangReloadingRef.current) return;
      setChiangReloading(true);
      chiangReloadingRef.current = true;
      setChiangFireHeld(false);
      audioRef.current?.playReloadSound();
      if (chiangReloadTimerRef.current !== null) {
        window.clearTimeout(chiangReloadTimerRef.current);
      }
      const targetWeapon = chiangWeaponRef.current;
      chiangReloadTimerRef.current = window.setTimeout(() => {
        chiangReloadTimerRef.current = null;
        if (chiangWeaponRef.current === targetWeapon) {
          const full = (CHIANG_MAG_SIZES[targetWeapon] ?? CHIANG_MAG_SIZES.c96).max;
          setChiangAmmo(full);
          chiangAmmoRef.current = full;
        }
        setChiangReloading(false);
        chiangReloadingRef.current = false;
      }, spec.reloadMs);
    },
    [],
  );

  // Reset magazine cleanly when switching weapons
  useEffect(() => {
    if (chiangReloadTimerRef.current !== null) {
      window.clearTimeout(chiangReloadTimerRef.current);
      chiangReloadTimerRef.current = null;
    }
    const full = (CHIANG_MAG_SIZES[chiangWeapon] ?? CHIANG_MAG_SIZES.c96).max;
    setChiangReloading(false);
    chiangReloadingRef.current = false;
    setChiangAmmo(full);
    chiangAmmoRef.current = full;
  }, [chiangWeapon]);

  useEffect(() => {
    return () => {
      if (chiangReloadTimerRef.current !== null) {
        window.clearTimeout(chiangReloadTimerRef.current);
      }
    };
  }, []);

  const handleChiangShot = useCallback(
    (weapon: ChiangWeaponType) => {
      if (weapon === 'deagle') {
        audioRef.current?.playDeagleShot();
      } else if (weapon === 'benelli_m4') {
        audioRef.current?.playBenelliM4Shot();
      } else if (weapon === 'soviet_ak47') {
        audioRef.current?.playSovietAk47Shot();
      } else if (weapon === 'ak47') {
        audioRef.current?.playAk47Shot();
      } else if (weapon === 'ppsh') {
        audioRef.current?.playPpshShot();
      } else if (weapon === 'mp40') {
        audioRef.current?.playMp40Shot();
      } else if (weapon === 'type73') {
        audioRef.current?.playType73Shot();
      } else if (weapon === 'sten') {
        audioRef.current?.playStenShot();
      } else if (weapon === 'glock18') {
        audioRef.current?.playGlock18Shot();
      } else if (weapon === 'huochong') {
        audioRef.current?.playHuochongShot();
      } else {
        audioRef.current?.playC96Shot();
      }
      // Infinite ammo & manual-only reload: never auto-reload or block firing at 0
      if (!chiangReloadingRef.current) {
        const nextAmmo = Math.max(0, chiangAmmoRef.current - 1);
        chiangAmmoRef.current = nextAmmo;
        setChiangAmmo(nextAmmo);
      }
    },
    [],
  );

  const handleMolotovBurst = useCallback(() => {
    audioRef.current?.playMolotovBurst();
  }, []);

  const handleChiangCrosshairUpdate = useCallback(
    (info: { onEnemy: boolean; hitSeq: number; headshot: boolean; friendlyFireSeq?: number }) => {
      setChiangCrosshairOnEnemy(info.onEnemy);
      if (info.hitSeq > lastChiangHitSeqRef.current) {
        lastChiangHitSeqRef.current = info.hitSeq;
        audioRef.current?.playHitMarker(info.headshot);
        setChiangHitFlash({ active: true, headshot: info.headshot });
        if (chiangHitTimerRef.current !== null) {
          window.clearTimeout(chiangHitTimerRef.current);
        }
        chiangHitTimerRef.current = window.setTimeout(() => {
          setChiangHitFlash({ active: false, headshot: false });
          chiangHitTimerRef.current = null;
        }, 170);
      }
      const ffSeq = info.friendlyFireSeq ?? 0;
      if (ffSeq > lastFriendlyFireSeqRef.current) {
        lastFriendlyFireSeqRef.current = ffSeq;
        setFriendlyFireWarn(true);
        if (friendlyFireTimerRef.current !== null) {
          window.clearTimeout(friendlyFireTimerRef.current);
        }
        friendlyFireTimerRef.current = window.setTimeout(() => {
          setFriendlyFireWarn(false);
          friendlyFireTimerRef.current = null;
        }, 1500);
      }
    },
    [],
  );

  const getStandaloneHtmlBytes = useCallback(async (): Promise<Uint8Array> => {
    if (typeof window !== 'undefined' && window.location.protocol !== 'file:') {
      const endpoints = ['/Siheyuan3D.html', '/siheyuan-standalone.html'];
      for (const endpoint of endpoints) {
        try {
          const res = await fetch(endpoint, { cache: 'no-store' });
          if (res.ok) {
            const bytes = new Uint8Array(await res.arrayBuffer());
            if (bytes.byteLength > 100_000) {
              const head = new TextDecoder().decode(bytes.subarray(0, 2048));
              if (!head.includes('/src/main.tsx')) {
                return bytes;
              }
            }
          }
        } catch {
          // Try next endpoint or fallback to pristine snapshot below
        }
      }
    }
    const snap =
      typeof window !== 'undefined'
        ? (window as unknown as { __PRISTINE_STANDALONE_HTML__?: string })
            .__PRISTINE_STANDALONE_HTML__
        : undefined;
    if (snap) {
      return new TextEncoder().encode(snap);
    }
    throw new Error('Standalone HTML not available');
  }, []);

  const handleDownloadHtml = useCallback(async () => {
    if (downloadingHtml) return;
    setDownloadingHtml(true);
    try {
      const bytes = await getStandaloneHtmlBytes();
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Siheyuan3D.html';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setHtmlZipDownloaded(false);
      setHtmlModalOpen(true);
    } finally {
      setDownloadingHtml(false);
    }
  }, [downloadingHtml, getStandaloneHtmlBytes]);

  const handleDownloadHtmlZip = useCallback(async () => {
    if (downloadingHtmlZip) return;
    setDownloadingHtmlZip(true);
    try {
      if (typeof window !== 'undefined' && window.location.protocol !== 'file:') {
        try {
          const res = await fetch('/Siheyuan3D_HTML.zip', { cache: 'no-store' });
          if (res.ok) {
            const ct = res.headers.get('content-type') || '';
            if (!ct.includes('text/html')) {
              const zipBlob = await res.blob();
              if (zipBlob.size > 100_000) {
                const url = URL.createObjectURL(zipBlob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'Siheyuan3D_HTML.zip';
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
                setHtmlZipDownloaded(true);
                setHtmlModalOpen(true);
                return;
              }
            }
          }
        } catch {
          // Fall through to client-side ZIP pack fallback
        }
      }
      const bytes = await getStandaloneHtmlBytes();
      const zipBlob = buildZipBlob([
        { name: 'Siheyuan3D.html', data: bytes },
      ]);
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Siheyuan3D_HTML.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setHtmlZipDownloaded(true);
      setHtmlModalOpen(true);
    } finally {
      setDownloadingHtmlZip(false);
    }
  }, [downloadingHtmlZip, getStandaloneHtmlBytes]);

  const handleIssueArmyOrder = useCallback((order: ArmyOrder) => {
    setArmyOrder(order);
    setArmyControlActive(false);
    setMealTimeActive(false);
    setBarracksRestActive(false);
    if (order === 'nanjing') {
      setNanjingBuildActive(true);
    }
    if (order === 'charge') {
      setArmyFireAllowed(true);
    }
    audioRef.current?.playArmyCommand(order);
  }, []);

  useEffect(() => {
    if (!mealTimeActive) return;
    const timer = window.setInterval(() => {
      setGrainStock((prev) => Math.max(0, prev - 2));
    }, 2000);
    return () => window.clearInterval(timer);
  }, [mealTimeActive]);

  const handleFarmlandHarvest = useCallback(
    (ev: FarmlandHarvestEvent & { cropGrowthPct: number; isHarvesting: boolean }) => {
      setFarmlandStatus({
        cropGrowthPct: ev.cropGrowthPct,
        isHarvesting: ev.isHarvesting,
        harvestCount: ev.harvestCount,
        totalGrainHarvested: ev.totalGrainHarvested,
      });
      setGrainStock((prev) => {
        const nextGrain = prev + ev.yieldJin;
        pushIntel(
          'redeploy',
          `農田豐收・入庫 ${ev.yieldJin} 斤`,
          `南面農田稻麥熟透完成第 ${ev.harvestCount} 輪收割，軍糧增至 ${nextGrain} 斤並鼓舞全體前線官兵士氣與體力！`,
          'farmland',
        );
        return nextGrain;
      });
      audioRef.current?.playHarvestChime();
    },
    [pushIntel],
  );

  const handlePlaceRallyPoint = useCallback(
    (pt: RallyPoint) => {
      setRallyPoint(pt);
      setDeployMode(false);
      audioRef.current?.playArmyCommand('rally');
      pushIntel(
        'redeploy',
        '國軍調防成功 · 移防指定座標',
        `正規軍已接收調防集結命令，正前往座標 (${pt.x.toFixed(1)}, ${pt.z.toFixed(1)}) 建立防線。`,
        'sentry',
      );
    },
    [pushIntel],
  );

  const handleToggleResistInvasion = useCallback(() => {
    setSentryDefense((prev) => {
      const next = !prev;
      setEnemyArtilleryActive(next);
      setEnemyTanksAttack(next);
      setIjaAttack(next);
      setEnemyAirAttack(next);
      setEnemyNavyAttack(next);
      if (next) {
        setEnemyOrder((o) => (o === 'standby' ? 'assault' : o));
      } else {
        setEnemyOrder((o) => (o === 'assault' ? 'standby' : o));
      }
      audioRef.current?.playUiClick();
      return next;
    });
  }, []);

  const handleIssueEnemyOrder = useCallback((order: EnemyOrder) => {
    setEnemyOrder(order);
    if (order === 'assault' || order === 'defense') {
      setSentryDefense(true);
      setEnemyArtilleryActive(true);
      setEnemyTanksAttack(true);
      setIjaAttack(true);
      setEnemyAirAttack(true);
      setEnemyNavyAttack(true);
    } else if (order === 'standby') {
      setSentryDefense(false);
      setEnemyArtilleryActive(false);
      setEnemyTanksAttack(false);
      setIjaAttack(false);
      setEnemyAirAttack(false);
      setEnemyNavyAttack(false);
    }
    audioRef.current?.playUiClick();
  }, []);

  const handleSetEnemyTarget = useCallback(
    (pt: RallyPoint) => {
      setEnemyTargetPoint(pt);
      setEnemyAimMode(false);
      setEnemyOrder((prev) => (prev === 'standby' ? 'assault' : prev));
      setSentryDefense(true);
      setEnemyArtilleryActive(true);
      setEnemyTanksAttack(true);
      setIjaAttack(true);
      setEnemyAirAttack(true);
      setEnemyNavyAttack(true);
      audioRef.current?.playUiClick();
      pushIntel(
        'enemy',
        '敵軍鎖定新進攻目標',
        `偵測到敵軍主攻方向轉往座標 (${pt.x.toFixed(1)}, ${pt.z.toFixed(1)})，前線各部請立即戒備。`,
        'enemyCamp',
      );
    },
    [pushIntel],
  );

  const handleSetMortarTarget = useCallback((pt: RallyPoint) => {
    setMortarTarget(pt);
    setMortarAimMode(false);
    setMortarFireNonce((n) => n + 1);
  }, []);

  const handleSetFriendlyArtTarget = useCallback((pt: RallyPoint) => {
    setFriendlyArtTarget(pt);
    setFriendlyArtAutoTarget(false);
    setFriendlyArtAimMode(false);
    setFriendlyArtEnabled(true);
    setFriendlyArtilleryNonce((n) => n + 1);
  }, []);

  const handleSetNavyTarget = useCallback((pt: RallyPoint) => {
    setNavyTarget(pt);
    setNavyAutoTarget(false);
    setNavyAimMode(false);
    setNavyEnabled(true);
    setNavySalvoNonce((n) => n + 1);
    audioRef.current?.playUiClick();
  }, []);

  const handleNoopDetonateBuilding = useCallback(() => {}, []);

  const MORTAR_BASE_X = -8.8;
  const MORTAR_BASE_Z = 19.6;
  const mortarDx = mortarTarget.x - MORTAR_BASE_X;
  const mortarDz = mortarTarget.z - MORTAR_BASE_Z;
  const mortarAzimuthDeg = Math.round((Math.atan2(mortarDx, mortarDz) * 180) / Math.PI);
  const mortarRangeM = Math.round(Math.hypot(mortarDx, mortarDz) * 10) / 10;

  const updateMortarPolar = useCallback((azDeg: number, rangeMeters: number) => {
    const rad = (azDeg * Math.PI) / 180;
    const tx = Math.max(-35, Math.min(35, MORTAR_BASE_X + Math.sin(rad) * rangeMeters));
    const tz = Math.max(-24, Math.min(48, MORTAR_BASE_Z + Math.cos(rad) * rangeMeters));
    setMortarTarget({ x: tx, z: tz });
  }, []);

  const FART_BASE_X = friendlyArtInNanjing ? -1.5 : -1.6;
  const FART_BASE_Z = friendlyArtInNanjing ? (hideSiheyuan ? 10.6 : -21.4) : 22.8;
  const fArtDx = friendlyArtTarget.x - FART_BASE_X;
  const fArtDz = friendlyArtTarget.z - FART_BASE_Z;
  const fArtAzimuthDeg = Math.round((Math.atan2(fArtDx, fArtDz) * 180) / Math.PI);
  const fArtRangeM = Math.round(Math.hypot(fArtDx, fArtDz) * 10) / 10;
  const fArtMaxRangeM = friendlyArtInNanjing ? (hideSiheyuan ? 54 : 76) : 42;

  const updateFriendlyArtPolar = useCallback(
    (azDeg: number, rangeMeters: number) => {
      const rad = (azDeg * Math.PI) / 180;
      const baseX = friendlyArtInNanjing ? -1.5 : -1.6;
      const baseZ = friendlyArtInNanjing ? (hideSiheyuan ? 10.6 : -21.4) : 22.8;
      const tx = Math.max(-36, Math.min(36, baseX + Math.sin(rad) * rangeMeters));
      const tz = Math.max(-20, Math.min(58.5, baseZ + Math.cos(rad) * rangeMeters));
      setFriendlyArtAutoTarget(false);
      setFriendlyArtTarget({ x: tx, z: tz });
    },
    [friendlyArtInNanjing, hideSiheyuan],
  );

  const friendlyArtControl: FriendlyArtilleryControlState = {
    enabled: friendlyArtEnabled,
    autoTarget: friendlyArtAutoTarget,
    targetX: friendlyArtTarget.x,
    targetZ: friendlyArtTarget.z,
    showReticle: friendlyArtPanelOpen || friendlyArtAimMode,
    fireNonce: friendlyArtilleryNonce,
    deployToNanjing: friendlyArtInNanjing,
    bombardEnemyCity,
  };

  const mortarControl: MortarControlState = {
    targetX: mortarTarget.x,
    targetZ: mortarTarget.z,
    elevationDeg: mortarElevationDeg,
    autoFire: friendlyArtEnabled && mortarAutoFire,
    showReticle: mortarPanelOpen || mortarAimMode,
    fireNonce: mortarFireNonce,
  };

  const airbaseControl: AirbaseControlState = {
    takeoff: bombersTakeoff,
    bombing: bombersBombing,
    bombardEnemyCity,
  };

  const navyControl: NavyControlState = {
    enabled: friendlyArtEnabled && navyEnabled,
    autoTarget: navyAutoTarget,
    targetX: navyTarget.x,
    targetZ: navyTarget.z,
    stance: navyStance,
    salvoNonce: navySalvoNonce,
    showReticle: navyPanelOpen || navyAimMode,
  };

  const handleDownloadApkKit = useCallback(async () => {
    if (downloadingApk) return;
    setDownloadingApk(true);
    try {
      // On http/https: directly serve the pre-compiled & signed installable Android APK!
      if (typeof window !== 'undefined' && window.location.protocol !== 'file:') {
        try {
          const res = await fetch('/Siheyuan3D.apk', { cache: 'no-store' });
          if (res.ok) {
            const ct = res.headers.get('content-type') || '';
            if (!ct.includes('text/html')) {
              const apkBlob = await res.blob();
              if (apkBlob.size > 50_000) {
                const url = URL.createObjectURL(apkBlob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'Siheyuan3D.apk';
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
                setApkDirectDownloaded(true);
                setApkModalOpen(true);
                return;
              }
            }
          }
        } catch {
          // Fall through to offline ZIP packaging kit
        }
      }
      // Inside standalone offline Siheyuan3D.html (file://): decode embedded signed Siheyuan3D.apk directly!
      if (typeof document !== 'undefined') {
        const embeddedApkEl = document.getElementById('embedded-siheyuan-apk');
        const b64 = embeddedApkEl?.textContent?.trim();
        if (b64 && b64.length > 50_000) {
          const binStr = atob(b64);
          const bytes = new Uint8Array(binStr.length);
          for (let i = 0; i < binStr.length; i++) {
            bytes[i] = binStr.charCodeAt(i);
          }
          const apkBlob = new Blob([bytes], {
            type: 'application/vnd.android.package-archive',
          });
          const url = URL.createObjectURL(apkBlob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'Siheyuan3D.apk';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
          setApkDirectDownloaded(true);
          setApkModalOpen(true);
          return;
        }
      }
      const buf = await getStandaloneHtmlBytes();
      const zipBlob = buildAndroidApkKitZip(buf);
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = '京華四合院_APK打包套件.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setApkDirectDownloaded(false);
      setApkModalOpen(true);
    } finally {
      setDownloadingApk(false);
    }
  }, [downloadingApk, getStandaloneHtmlBytes]);

  const handleDownloadExeKit = useCallback(async () => {
    if (downloadingExe) return;
    setDownloadingExe(true);
    try {
      if (typeof window !== 'undefined' && window.location.protocol !== 'file:') {
        try {
          const res = await fetch('/Siheyuan3D.exe', { cache: 'no-store' });
          if (res.ok) {
            const ct = res.headers.get('content-type') || '';
            if (!ct.includes('text/html')) {
              const exeBlob = await res.blob();
              if (exeBlob.size > 10_000) {
                const url = URL.createObjectURL(exeBlob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'Siheyuan3D.exe';
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
                setExeDirectDownloaded(true);
                setExeModalOpen(true);
                return;
              }
            }
          }
        } catch {
          // Fall through to offline ZIP packaging kit
        }
      }
      const buf = await getStandaloneHtmlBytes();
      const zipBlob = buildWindowsExeKitZip(buf);
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = '京華四合院_EXE打包套件.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setExeDirectDownloaded(false);
      setExeModalOpen(true);
    } finally {
      setDownloadingExe(false);
    }
  }, [downloadingExe, getStandaloneHtmlBytes]);

  const handleDownloadPy = useCallback(async () => {
    if (downloadingPy) return;
    setDownloadingPy(true);
    try {
      if (typeof window !== 'undefined' && window.location.protocol !== 'file:') {
        try {
          const res = await fetch('/Siheyuan3D.py', { cache: 'no-store' });
          if (res.ok) {
            const ct = res.headers.get('content-type') || '';
            if (!ct.includes('text/html')) {
              const pyBlob = await res.blob();
              if (pyBlob.size > 10_000) {
                const url = URL.createObjectURL(pyBlob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'Siheyuan3D.py';
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
                setPyModalOpen(true);
                return;
              }
            }
          }
        } catch {
          // Fall through to client-side .py generator
        }
      }
      const buf = await getStandaloneHtmlBytes();
      const pyBlob = await buildStandalonePyBlob(buf);
      const url = URL.createObjectURL(pyBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Siheyuan3D.py';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setPyModalOpen(true);
    } finally {
      setDownloadingPy(false);
    }
  }, [downloadingPy, getStandaloneHtmlBytes]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key === 'Escape') {
        if (document.pointerLockElement) {
          return;
        }
        setHtmlModalOpen(false);
        setExeModalOpen(false);
        setApkModalOpen(false);
        setPyModalOpen(false);
        setDeployMode(false);
        setEnemyAimMode(false);
        setMortarAimMode(false);
        setFriendlyArtAimMode(false);
        setFriendlyArtPanelOpen(false);
        setNavyAimMode(false);
        setNavyPanelOpen(false);
        setChiangControlActive(false);
        setChiangAiming(false);
        setArmyControlActive(false);
        setPoliceControlActive(false);
      } else if (e.key === 'c' || e.key === 'C') {
        setChiangControlActive((v) => {
          const next = !v;
          if (next) {
            setArmyControlActive(false);
            setPoliceControlActive(false);
          }
          return next;
        });
      } else if (e.key === 't' || e.key === 'T') {
        setArmyControlActive((v) => {
          const next = !v;
          if (next) {
            setChiangControlActive(false);
            setPoliceControlActive(false);
            setMealTimeActive(false);
          }
          return next;
        });
      } else if (e.key === 'p' || e.key === 'P') {
        setPoliceControlActive((v) => {
          const next = !v;
          if (next) {
            setChiangControlActive(false);
            setArmyControlActive(false);
          }
          return next;
        });
      } else if (e.key === 'Alt') {
        if (!e.repeat) {
          e.preventDefault();
          setChiangInspectActive((prev) => {
            const next = !prev;
            if (next) setChiangFireHeld(false);
            return next;
          });
          audioRef.current?.playUiClick();
        }
      } else if (e.key === 'z' || e.key === 'Z') {
        const hasHuochong = ownedWeaponsRef.current.includes('huochong');
        setChiangWeapon((prev) =>
          prev === 'c96'
            ? 'deagle'
            : prev === 'deagle'
              ? 'benelli_m4'
              : prev === 'benelli_m4'
                ? 'ak47'
                : prev === 'ak47'
                  ? 'soviet_ak47'
                  : prev === 'soviet_ak47'
                    ? 'sten'
                    : prev === 'sten'
                      ? 'glock18'
                      : prev === 'glock18'
                        ? 'ppsh'
                        : prev === 'ppsh'
                          ? 'mp40'
                          : prev === 'mp40'
                            ? 'type73'
                            : prev === 'type73' && hasHuochong
                              ? 'huochong'
                              : 'c96',
        );
        audioRef.current?.playUiClick();
      } else if (e.key === 'q' || e.key === 'Q') {
        setChiangRallyNonce((n) => n + 1);
        setFriendlySpawnNonce((n) => n + 1);
        audioRef.current?.playArmyCommand('chiang_rally');
      } else if (e.key === 'u' || e.key === 'U') {
        setChiangStrikeNonce((n) => n + 1);
        audioRef.current?.playUiClick();
      } else if (e.key === 'x' || e.key === 'X') {
        setChiangHoldFlag((v) => !v);
        audioRef.current?.playUiClick();
      } else if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((v) => !v);
      } else if (e.key === 'i' || e.key === 'I') {
        setIntelDrawerOpen((prev) => {
          const next = !prev;
          intelDrawerOpenRef.current = next;
          if (next) setIntelUnread(0);
          return next;
        });
        audioRef.current?.playUiClick();
      } else if (e.key === 'b' || e.key === 'B') {
        setMortarPanelOpen((v) => !v);
      } else if (e.key === 'v' || e.key === 'V') {
        setMortarFireNonce((n) => n + 1);
      } else if (e.key === 'n' || e.key === 'N') {
        setTimeTarget((prev) => (prev < 0.5 ? TIME_PRESET_VALUES.night : TIME_PRESET_VALUES.day));
      } else if (e.key === 'l' || e.key === 'L') {
        setNightFlashlight((prev) => {
          const next = !prev;
          if (next) {
            setTimeTarget((t) => (t < 0.45 ? TIME_PRESET_VALUES.night : t));
          }
          return next;
        });
        audioRef.current?.playUiClick();
      } else if (e.key === 'r' || e.key === 'R') {
        startChiangReload();
      } else if (e.key === 'y' || e.key === 'Y') {
        setTyphoon((v) => {
          const next = !v;
          if (next) setRaining(false);
          return next;
        });
      } else if (e.key === 'g' || e.key === 'G') {
        handleToggleResistInvasion();
      } else if (e.key === 'f' || e.key === 'F') {
        setOnFire((prev) => {
          if (prev) setExtinguishing(false);
          return !prev;
        });
      } else if (e.key === 'e' || e.key === 'E') {
        if (nearWeaponShopRef.current) {
          setWeaponShopOpen((v) => !v);
          audioRef.current?.playUiClick();
        } else if (nearShoeShopRef.current) {
          setShoeShopOpen((v) => !v);
          audioRef.current?.playUiClick();
        } else {
          setTyphoon((v) => {
            const next = !v;
            if (next) setRaining(false);
            return next;
          });
          audioRef.current?.playUiClick();
        }
      } else if (e.key === 'm' || e.key === 'M') {
        setSoundEnabled((v) => !v);
      } else if (e.key >= '1' && e.key <= '9') {
        const idx = parseInt(e.key, 10) - 1;
        const preset = CAMERA_PRESETS[idx];
        if (preset) {
          handleSelectCameraPreset(preset.id);
        }
      }
    };
    const onWindowBlur = () => {
      setChiangFireHeld(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [handleSelectCameraPreset, handleToggleResistInvasion, chiangControlActive, startChiangReload]);

  // Procedural Web Audio soundscape lifecycle + unlock on first user interaction
  useEffect(() => {
    const engine = new SiheyuanAudioEngine();
    audioRef.current = engine;

    const handleGesture = () => {
      engine.unlock();
    };
    window.addEventListener('pointerdown', handleGesture, { passive: true });
    window.addEventListener('keydown', handleGesture, { passive: true });

    return () => {
      window.removeEventListener('pointerdown', handleGesture);
      window.removeEventListener('keydown', handleGesture);
      engine.dispose();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    audioRef.current?.updateState({
      enabled: soundEnabled,
      timeTarget,
      raining,
      typhoon,
      snowing,
      fireworks,
      onFire,
      extinguishing,
      constructionActive,
    });
  }, [
    soundEnabled,
    timeTarget,
    raining,
    typhoon,
    snowing,
    fireworks,
    onFire,
    extinguishing,
    constructionActive,
  ]);

  useEffect(() => {
    if (prevDoorsOpenRef.current !== mainDoorsOpen) {
      prevDoorsOpenRef.current = mainDoorsOpen;
      audioRef.current?.playDoorToggle(mainDoorsOpen);
    }
  }, [mainDoorsOpen]);

  useEffect(() => {
    intelDrawerOpenRef.current = intelDrawerOpen;
  }, [intelDrawerOpen]);

  // Real-time Battlefield Intelligence Watchers (Enemy Movement / Nationalist Redeployment / Field Hospital Progress)
  const prevCmdRef = useRef({
    sentryDefense,
    enemyOrder,
    enemyTanksAttack,
    ijaAttack,
    enemyAirAttack,
    enemyNavyAttack,
    enemyArtilleryActive,
    enemySpawnNonce,
    armyOrder,
    armyControlActive,
    armyFormation,
    policeGarrisonNanjing,
    policeDeployHqNonce,
    policeDeployMarketNonce,
    policeReinforceNonce,
    friendlyArtInNanjing,
    friendlyArtEnabled,
    nanjingGateOpen,
    nightFlashlight,
    bombersTakeoff,
    bombersBombing,
    medicSurgeNonce,
    chiangRallyNonce,
    chiangStrikeNonce,
  });

  useEffect(() => {
    const p = prevCmdRef.current;

    const sentrySwitched = p.sentryDefense !== sentryDefense;
    if (sentrySwitched) {
      pushIntel(
        'enemy',
        sentryDefense ? '全面抵抗入侵 · 敵海陸空總攻' : '前線警戒解除 · 敵我停火',
        sentryDefense
          ? '敵軍步兵、野戰砲、軸心坦克連、軸心精銳、敵方空軍與海軍艦隊同步發起全面進攻，我軍哨塔、正規軍、工農軍、八路軍與新四軍小隊已全面還擊！'
          : '敵軍海陸空各部攻勢已暫時停歇，前線防禦部隊恢復常態巡防警戒。',
        sentryDefense ? 'enemyCamp' : 'sentry',
      );
    }
    if (p.enemyOrder !== enemyOrder && !sentrySwitched) {
      const enemyOrderMsg: Record<EnemyOrder, [string, string]> = {
        assault: ['敵軍發起正面強攻', '敵軍主力從對岸小城全面湧出，正對我軍陣地發起強攻！'],
        defense: ['敵軍啟動小城城防', '對岸敵軍已登上南關小城城門樓與北城牆堞口建立立體城防陣線，居高臨下火力警戒。'],
        surge: ['對岸小城大量集結增兵', '偵測到對岸南關小城加速集結兵力，隨時可能發動下一波攻勢。'],
        standby: ['敵軍退回小城待命', '敵軍攻擊部隊已撤回對岸小城防區，暫時轉入警戒待命。'],
      };
      const [t, d] = enemyOrderMsg[enemyOrder];
      pushIntel('enemy', t, d, 'enemyCamp');
    }
    if (p.enemyTanksAttack !== enemyTanksAttack && !sentrySwitched) {
      pushIntel(
        'enemy',
        enemyTanksAttack ? '軸心國裝甲坦克連出擊' : '軸心國坦克連停止推進',
        enemyTanksAttack
          ? '南線 9 輛軸心國（日／德／義）中型戰車啟動引擎向前線推進並展開主砲齊射！'
          : '敵軍裝甲坦克連已停止推進並退回南線待命陣位。',
        'enemyTanks',
      );
    }
    if (p.ijaAttack !== ijaAttack && !sentrySwitched) {
      pushIntel(
        'enemy',
        ijaAttack ? '軸心國精銳聯軍發動突擊' : '軸心國精銳部隊停止進攻',
        ijaAttack
          ? '對面 66 名日本、德國與義大利三國軸心精銳部隊發起聯合衝鋒，攜帶機槍與反裝甲火力逼近！'
          : '軸心國精銳部隊已中止突擊行動，退回對面陣地戒備。',
        'ijaElite',
      );
    }
    if (p.enemyAirAttack !== enemyAirAttack && !sentrySwitched) {
      pushIntel(
        'enemy',
        enemyAirAttack ? '軸心國空軍機群空襲臨空' : '軸心國空軍停止空襲',
        enemyAirAttack
          ? '軸心國日／德／義三國轟炸機與戰鬥機群（6 架）俯衝進入戰場上空，展開投彈轟炸與機槍掃射！'
          : '敵方機群已停止低空轟炸掃射，爬升退回南方空域盤旋。',
        'overview',
      );
    }
    if (p.enemyNavyAttack !== enemyNavyAttack && !sentrySwitched) {
      pushIntel(
        'enemy',
        enemyNavyAttack ? '軸心國海軍艦隊開火砲擊' : '敵方海軍停止艦砲射擊',
        enemyNavyAttack
          ? '城外南側海域 5 艘軸心國（日／德／義）驅逐艦與砲艦已開火砲擊岸防與我軍陣地！'
          : '敵方海軍艦隊已停止艦砲射擊，於外海保持警戒巡航。',
        'navy',
      );
    }
    if (p.enemyArtilleryActive !== enemyArtilleryActive && !sentrySwitched) {
      pushIntel(
        'enemy',
        enemyArtilleryActive ? '敵軍野戰砲開火砲擊' : '敵軍野戰砲停止砲擊',
        enemyArtilleryActive
          ? '小城前兩門重型野戰砲鎖定四合院主體展開高弧度砲擊，請注意院舍受損！'
          : '敵軍兩門野戰砲火已停止射擊。',
        'enemyCamp',
      );
    }
    if (p.enemySpawnNonce !== enemySpawnNonce) {
      pushIntel(
        'enemy',
        '敵軍緊急增援抵達戰場',
        '對岸小城緊急派出新一波增援步兵與衝鋒槍兵補充前線！',
        'enemyCamp',
      );
    }

    if (p.armyOrder !== armyOrder) {
      const armyOrderMap: Record<ArmyOrder, { title: string; detail: string; preset: CameraPresetId }> = {
        nanjing: {
          title: '國軍調防成功 · 駐守南京城防',
          detail: '正規軍已成功移防南京城牆堞口與中華門廣場，全線進入固守待敵狀態。',
          preset: 'nanjing',
        },
        hold: {
          title: '國軍調防成功 · 固守沙包陣地',
          detail: '正規軍各班已進駐前線沙包掩體並架設輕機槍，完成防禦佈署。',
          preset: 'sentry',
        },
        charge: {
          title: '國軍調防成功 · 全軍反擊衝鋒',
          detail: '正規軍全員奉命躍出陣地向南線敵軍發起反攻衝鋒！',
          preset: 'sentry',
        },
        patrol: {
          title: '國軍調防成功 · 恢復前線巡邏',
          detail: '正規軍已切換為防區巡邏陣勢，沿宅門與市集前線往返戒備。',
          preset: 'sentry',
        },
        drill: {
          title: '國軍調防成功 · 整隊操演就位',
          detail: '正規軍已於防區前整齊列隊操演，隨時待命應變。',
          preset: 'sentry',
        },
        surge: {
          title: '同盟國聯軍調防 · 增援營集結完畢',
          detail: '同盟國聯軍（國軍／美／英／蘇／自由法／韓／工農軍／八路軍／新四軍）預備營已自各門緊急集結至 220 人滿編規模待命支援。',
          preset: 'sentry',
        },
      };
      const info = armyOrderMap[armyOrder];
      pushIntel('redeploy', info.title, info.detail, info.preset);
    }
    if (p.armyControlActive !== armyControlActive) {
      pushIntel(
        'redeploy',
        armyControlActive ? '指揮官親率國軍行動' : '國軍交回自動防務',
        armyControlActive
          ? '已切換為全軍直接指揮模式，可使用 WASD 或點地即時調度全體士兵。'
          : '已解除直接操控，正規軍恢復依戰術指令自動執行防務。',
        'sentry',
      );
    }
    if (p.armyFormation !== armyFormation) {
      const formNames: Record<'square' | 'line' | 'wedge', string> = {
        square: '步兵方陣',
        line: '一字橫隊火力線',
        wedge: '尖刀突擊楔形陣',
      };
      pushIntel(
        'redeploy',
        `國軍調防成功 · 變換${formNames[armyFormation]}`,
        `全體正規軍已完成${formNames[armyFormation]}重組，各班火力銜接完畢。`,
        'sentry',
      );
    }
    if (p.policeGarrisonNanjing !== policeGarrisonNanjing) {
      pushIntel(
        'redeploy',
        policeGarrisonNanjing ? '警察連調防成功 · 駐守南京城' : '警察連調防成功 · 返防市集',
        policeGarrisonNanjing
          ? '首都武裝警察連 36 名官兵已全數進駐南京城內外要道執行維安守備。'
          : '首都武裝警察連已調回胡同市集與宅門防線協助戒備。',
        policeGarrisonNanjing ? 'nanjing' : 'market',
      );
    }
    if (p.policeDeployHqNonce !== policeDeployHqNonce) {
      pushIntel(
        'redeploy',
        '警察連調防成功 · 護衛總司令部',
        '首都武裝警察連已迅速機動至南京總司令部前庭完成貼身護衛佈防。',
        'nanjingHq',
      );
    }
    if (p.policeDeployMarketNonce !== policeDeployMarketNonce) {
      pushIntel(
        'redeploy',
        '警察連調防成功 · 進駐胡同市集',
        '首都武裝警察連已抵達胡同市集周邊展開治安巡控與前線支援。',
        'market',
      );
    }
    if (p.policeReinforceNonce !== policeReinforceNonce) {
      pushIntel(
        'redeploy',
        '警察連滿編增援就位',
        '首都武裝警察連完成傷員補充，36 名武裝警員全員恢復戰備。',
        'market',
      );
    }
    if (p.friendlyArtInNanjing !== friendlyArtInNanjing) {
      pushIntel(
        'redeploy',
        friendlyArtInNanjing ? '國軍野戰砲調防成功 · 進駐南京城' : '國軍野戰砲調防成功 · 前移市集',
        friendlyArtInNanjing
          ? '我軍六門野戰砲連已轉移部署至南京城前防禦陣地，射界覆蓋全戰場。'
          : '我軍六門野戰砲連已重新佈防於胡同市集正前方陣地待命支援。',
        friendlyArtInNanjing ? 'nanjing' : 'market',
      );
    }
    if (p.friendlyArtEnabled !== friendlyArtEnabled && friendlyArtEnabled) {
      pushIntel(
        'redeploy',
        '國軍野戰砲火力展開',
        '我軍六門野戰砲完成諸元校正，正式對南線敵軍目標展開砲火壓制。',
        friendlyArtInNanjing ? 'nanjing' : 'market',
      );
    }
    if (p.nanjingGateOpen !== nanjingGateOpen) {
      pushIntel(
        'redeploy',
        nanjingGateOpen ? '南京中華門開啟通行' : '南京中華門封閉戒嚴',
        nanjingGateOpen
          ? '城防部隊已開啟中華門厚重城門，城內外軍民與補給線恢復通行。'
          : '城防部隊已關閉中華門封鎖通道，全面強化城垣防禦隔離敵軍。',
        'nanjing',
      );
    }
    if (p.nightFlashlight !== nightFlashlight) {
      pushIntel(
        'redeploy',
        nightFlashlight ? '夜間巡邏手電筒全面啟用' : '夜間巡邏手電筒關閉',
        nightFlashlight
          ? '全線國軍士兵、哨兵與警察連已配發啟動夜巡手電筒，於夜間自動持燈掃射巡防。'
          : '各部隊已收起巡邏手電筒，轉為隱蔽警戒姿態。',
        'sentry',
      );
    }
    if (p.bombersTakeoff !== bombersTakeoff) {
      pushIntel(
        'redeploy',
        bombersTakeoff ? '空軍轟炸機群升空巡航' : '空軍轟炸機群返航降落',
        bombersTakeoff
          ? '南京空軍基地重型轟炸機群成功滑行起飛，進入戰區上空盤旋待命。'
          : '轟炸機編隊接獲返航指令，正依序降落回南京空軍跑道整備。',
        'airbase',
      );
    }
    if (p.bombersBombing !== bombersBombing && bombersBombing) {
      pushIntel(
        'redeploy',
        '空軍展開戰區精準轟炸',
        '我同盟國空軍五國十四架重型轟炸機群鎖定對岸小城、軸心戰車連與軸心精銳展開空中投彈！',
        'airbase',
      );
    }
    if (p.medicSurgeNonce !== medicSurgeNonce) {
      pushIntel(
        'medical',
        '戰地醫院緊急出動救護',
        '指揮官下達緊急救護命令！4 名戰地衛生兵全員提速奔赴火線搶運傷亡官兵。',
        'fieldHospital',
      );
    }
    if (p.chiangRallyNonce !== chiangRallyNonce) {
      pushIntel(
        'redeploy',
        '總司令號令全軍調防增援',
        '委員長舉劍號令激勵士氣，國軍各部同步加速增援並強化火力！',
        'nanjingHq',
      );
    }
    if (p.chiangStrikeNonce !== chiangStrikeNonce) {
      pushIntel(
        'redeploy',
        '總司令部親調重砲打擊',
        '總司令部已標定南線敵軍密集區域，友軍砲兵與迫擊砲隨即展開覆蓋射擊！',
        'enemyCamp',
      );
    }

    prevCmdRef.current = {
      sentryDefense,
      enemyOrder,
      enemyTanksAttack,
      ijaAttack,
      enemyAirAttack,
      enemyNavyAttack,
      enemyArtilleryActive,
      enemySpawnNonce,
      armyOrder,
      armyControlActive,
      armyFormation,
      policeGarrisonNanjing,
      policeDeployHqNonce,
      policeDeployMarketNonce,
      policeReinforceNonce,
      friendlyArtInNanjing,
      friendlyArtEnabled,
      nanjingGateOpen,
      nightFlashlight,
      bombersTakeoff,
      bombersBombing,
      medicSurgeNonce,
      chiangRallyNonce,
      chiangStrikeNonce,
    };
  }, [
    sentryDefense,
    enemyOrder,
    enemyTanksAttack,
    ijaAttack,
    enemyAirAttack,
    enemyNavyAttack,
    enemyArtilleryActive,
    enemySpawnNonce,
    armyOrder,
    armyControlActive,
    armyFormation,
    policeGarrisonNanjing,
    policeDeployHqNonce,
    policeDeployMarketNonce,
    policeReinforceNonce,
    friendlyArtInNanjing,
    friendlyArtEnabled,
    nanjingGateOpen,
    nightFlashlight,
    bombersTakeoff,
    bombersBombing,
    medicSurgeNonce,
    chiangRallyNonce,
    chiangStrikeNonce,
    pushIntel,
  ]);

  const prevStatsRef = useRef({
    enemyKillsMilestone: 0,
    lastEnemyKills: 0,
    enemyTanksAlive: combatStats.enemyTanksAlive,
    damagedBuildings: combatStats.damagedBuildings,
    nanjingDone: combatStats.nanjingPct >= 100,
    gateLmgsOnline: combatStats.gateLmgsOnline,
    airbaseDone: combatStats.airbasePct >= 100,
    hospitalRescues: combatStats.hospitalRescues,
    hospitalCarrying: combatStats.hospitalCarrying,
    hospitalTreating: combatStats.hospitalTreating,
    hospitalRevivals: combatStats.hospitalRevivals,
    plantedLadders: combatStats.plantedLadders ?? 0,
    nanjingIntegrityTier: 0,
    southCityIntegrityTier: 0,
    lastCarryLogAt: 0,
    lastTreatLogAt: 0,
  });

  useEffect(() => {
    const ps = prevStatsRef.current;
    const nowMs = Date.now();
    const plantedNow = combatStats.plantedLadders ?? 0;

    if (plantedNow > ps.plantedLadders) {
      pushIntel(
        'enemy',
        `敵軍架設攻城爬梯（${plantedNow} 架）！`,
        `警戒！對面攻城部隊已將 ${plantedNow} 架重型攻城爬梯架上南京城牆，日德突擊兵正沿梯攀登城堞！`,
        'nanjing',
      );
    }
    ps.plantedLadders = plantedNow;

    const njInt = combatStats.nanjingIntegrityPct ?? 100;
    const njTier = njInt < 15 ? 3 : njInt < 45 ? 2 : njInt < 75 ? 1 : 0;
    if (njTier > ps.nanjingIntegrityTier) {
      ps.nanjingIntegrityTier = njTier;
      const zones = combatStats.nanjingRuinedZones ?? 0;
      if (njTier === 1) {
        pushIntel(
          'enemy',
          `南京城防遭敵轟炸受創（完整 ${njInt}%）`,
          `敵軍砲火與轟炸機連番襲擊南京城，中華門垛口與廣場出現彈坑碎石（${zones}/6 區受損）。`,
          'nanjing',
        );
      } else if (njTier === 2) {
        pushIntel(
          'enemy',
          `南京城建築群趨於殘破（完整 ${njInt}%）`,
          `多輪空襲艦砲轟擊下，南京城牆、城樓與總司令部嚴重受創起火（${zones}/6 區殘破），建議點擊「召工匠搶修」！`,
          'nanjing',
        );
      } else {
        pushIntel(
          'enemy',
          `警報！南京城已成火海廢墟（完整 ${njInt}%）`,
          `南京城遭遇毀滅性轟炸，城樓傾頹、電台塔彎折、全城濃煙蔽天（${zones}/6 區毀壞）！`,
          'nanjing',
        );
      }
    } else if (njInt >= 85 && ps.nanjingIntegrityTier > 0) {
      ps.nanjingIntegrityTier = 0;
    }

    const scInt = combatStats.southCityIntegrityPct ?? 100;
    const scTier = scInt < 25 ? 3 : scInt < 50 ? 2 : scInt < 75 ? 1 : 0;
    if (scTier > ps.southCityIntegrityTier) {
      ps.southCityIntegrityTier = scTier;
      const scZones = combatStats.southCityRuinedZones ?? 0;
      if (scTier === 1) {
        pushIntel(
          'redeploy',
          `南關小城遭我軍砲擊受創（完整 ${scInt}%）`,
          `我軍重砲與艦砲命中對岸南關小城，城牆垛口碎裂、建築屋瓦開始起火冒煙！`,
          'enemyCamp',
        );
      } else if (scTier === 2) {
        pushIntel(
          'redeploy',
          `南關小城多處倒塌起火（完整 ${scInt}%）`,
          `連續砲轟下南關小城北城樓與街區嚴重塌陷起火（${scZones}/5 區殘破），火光濃煙沖天！`,
          'enemyCamp',
        );
      } else {
        pushIntel(
          'redeploy',
          `捷報！南關小城已轟成殘垣廢墟（完整 ${scInt}%）`,
          `在野戰砲、迫擊砲、海軍與空軍連番轟炸下，敵對岸小城城樓傾頹、屋舍盡毀（${scZones}/5 區毀壞）！`,
          'enemyCamp',
        );
      }
    } else if (scInt >= 85 && ps.southCityIntegrityTier > 0) {
      ps.southCityIntegrityTier = 0;
    }

    // 1. Hospital Rescue & Surgical Progress Reports
    if (combatStats.hospitalCarrying > ps.hospitalCarrying && nowMs - ps.lastCarryLogAt > 4500) {
      ps.lastCarryLogAt = nowMs;
      pushIntel(
        'medical',
        '擔架隊後送陣亡官兵',
        `衛生兵已將 ${combatStats.hospitalCarrying} 名陣亡官兵抬上擔架，正火速後送進戰地醫院急救。`,
        'fieldHospital',
      );
    }
    if (combatStats.hospitalTreating > ps.hospitalTreating && nowMs - ps.lastTreatLogAt > 4500) {
      ps.lastTreatLogAt = nowMs;
      pushIntel(
        'medical',
        '戰地醫院展開緊急手術搶救',
        `院內醫護組正全力救治 ${combatStats.hospitalTreating} 名重傷官兵（目前 ${combatStats.hospitalActiveMedics}/4 名衛生兵出勤）。`,
        'fieldHospital',
      );
    }
    if (combatStats.hospitalRevivals > ps.hospitalRevivals) {
      pushIntel(
        'medical',
        '醫院搶救成功 · 官兵康復歸隊',
        `戰地醫院完成手術復甦，陣亡官兵重新投入防線！累計救治 ${combatStats.hospitalRescues} 人（院內復甦 ${combatStats.hospitalRevivals} 人）。`,
        'fieldHospital',
      );
    } else if (combatStats.hospitalRescues > ps.hospitalRescues) {
      pushIntel(
        'medical',
        '前線傷員急救包紮完成',
        `戰地衛生兵完成前線傷兵止血包紮，累計救治進度達 ${combatStats.hospitalRescues} 人。`,
        'fieldHospital',
      );
    }

    // 2. Enemy Movement & Battle Damage Intel
    if (combatStats.enemyTanksAlive < ps.enemyTanksAlive) {
      pushIntel(
        'enemy',
        '軸心國裝甲戰車遭擊毀',
        `南線軸心國戰車被我軍火力摧毀，敵裝甲連目前僅存 ${combatStats.enemyTanksAlive}/9 輛。`,
        'enemyTanks',
      );
    }
    if (combatStats.damagedBuildings > ps.damagedBuildings) {
      pushIntel(
        'enemy',
        '四合院建築遭敵砲火波及',
        `院舍受損增至 ${combatStats.damagedBuildings} 棟（整體完整度 ${combatStats.buildingIntegrityPct}%），工匠隊已展開搶修。`,
        'inner',
      );
    }
    if (combatStats.enemyKills > ps.lastEnemyKills) {
      const gained = (combatStats.enemyKills - ps.lastEnemyKills) * 8;
      ps.lastEnemyKills = combatStats.enemyKills;
      setSilverCoins((c) => c + gained);
    }
    const killMilestone = Math.floor(combatStats.enemyKills / 8);
    if (killMilestone > ps.enemyKillsMilestone) {
      ps.enemyKillsMilestone = killMilestone;
      pushIntel(
        'enemy',
        `前線戰果通報 · 累計擊斃 ${combatStats.enemyKills} 敵`,
        `同盟軍防線火力猛烈，南線敵軍剩餘 ${combatStats.enemiesAlive} 員（軸心精銳 ${combatStats.ijaAlive}/66）。`,
        'sentry',
      );
    }

    // 3. Fortification & Strategic Redeployment Milestones
    if (!ps.gateLmgsOnline && combatStats.gateLmgsOnline) {
      ps.gateLmgsOnline = true;
      pushIntel(
        'redeploy',
        '南京城門雙 73 式輕機槍就緒',
        '中華門城樓兩挺重火力機槍陣地完成部署，可隨時支援前線防禦。',
        'nanjing',
      );
    }
    if (!ps.nanjingDone && combatStats.nanjingPct >= 100) {
      ps.nanjingDone = true;
      pushIntel(
        'redeploy',
        '南京城防築城全面完工',
        `南京城牆、中華門與總司令部已全數竣工，城內 ${combatStats.nanjingCivilians} 名百姓安居守望。`,
        'nanjing',
      );
    }
    if (!ps.airbaseDone && combatStats.airbasePct >= 100) {
      ps.airbaseDone = true;
      pushIntel(
        'redeploy',
        '南京空軍基地竣工待命',
        '後方空軍機場跑道與機棚修築完成，同盟國十四架重型轟炸機（中／美／英／蘇／自由法）已進入隨時起飛戰備狀態。',
        'airbase',
      );
    }

    ps.enemyTanksAlive = combatStats.enemyTanksAlive;
    ps.damagedBuildings = combatStats.damagedBuildings;
    ps.hospitalRescues = combatStats.hospitalRescues;
    ps.hospitalCarrying = combatStats.hospitalCarrying;
    ps.hospitalTreating = combatStats.hospitalTreating;
    ps.hospitalRevivals = combatStats.hospitalRevivals;
  }, [combatStats, pushIntel]);

  // Real-time defense day clock (1 battlefield day = DEFENSE_DAY_DURATION_SEC real seconds)
  useEffect(() => {
    const timer = window.setInterval(() => {
      setDayProgressSec((prev) => {
        const next = prev + 1;
        if (next >= DEFENSE_DAY_DURATION_SEC) {
          setDefenseDays((d) => d + 1);
          setSilverCoins((c) => c + 25);
          return 0;
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Persist Chiang's silver coins, owned footwear, and equipped shoe/boot
  useEffect(() => {
    saveShoeSaveState({
      silverCoins,
      ownedShoes,
      equippedShoe: chiangShoe,
    });
  }, [silverCoins, ownedShoes, chiangShoe]);

  const handleBuyOrEquipShoe = useCallback(
    (shoe: ShoeSpec) => {
      if (ownedShoes.includes(shoe.id)) {
        setChiangShoe(shoe.id);
        audioRef.current?.playUiClick();
        pushIntel(
          'redeploy',
          `委員長換穿 · ${shoe.name}`,
          `已為蔣中正換穿「${shoe.name}」（${shoe.perkLabel}）。`,
          'nanjing',
        );
        return;
      }
      if (silverCoins < shoe.price) return;
      setSilverCoins((c) => c - shoe.price);
      setOwnedShoes((prev) => (prev.includes(shoe.id) ? prev : [...prev, shoe.id]));
      setChiangShoe(shoe.id);
      audioRef.current?.playUiClick();
      pushIntel(
        'redeploy',
        `中正皮靴莊成交 · ${shoe.name}`,
        `花費 ${shoe.price} 銀元購得並立即換穿「${shoe.name}」（${shoe.perkLabel}）。`,
        'nanjing',
      );
    },
    [ownedShoes, silverCoins, pushIntel],
  );

  useEffect(() => {
    saveOwnedWeapons(ownedWeapons);
  }, [ownedWeapons]);

  const handleBuyOrEquipWeapon = useCallback(
    (weapon: WeaponShopSpec) => {
      if (ownedWeapons.includes(weapon.id)) {
        setChiangWeapon(weapon.id);
        audioRef.current?.playUiClick();
        pushIntel(
          'redeploy',
          `委員長換裝 · ${weapon.name}`,
          `已為蔣中正換裝「${weapon.name}」（${weapon.damageLabel}）。`,
          'nanjing',
        );
        return;
      }
      if (silverCoins < weapon.price) return;
      setSilverCoins((c) => c - weapon.price);
      setOwnedWeapons((prev) => (prev.includes(weapon.id) ? prev : [...prev, weapon.id]));
      setChiangWeapon(weapon.id);
      audioRef.current?.playUiClick();
      pushIntel(
        'redeploy',
        `中正軍械莊成交 · ${weapon.name}`,
        `花費 ${weapon.price} 銀元購得並立即裝備「${weapon.name}」（${weapon.damageLabel}）。`,
        'nanjing',
      );
    },
    [ownedWeapons, silverCoins, pushIntel],
  );

  // Evaluate newly unlocked ROC honor medals, persist career bests, and notify in Battle Reports
  useEffect(() => {
    const prevUnlocked = announcedMedalsRef.current!;
    const newlyUnlocked = honorEvaluation.unlockedMedals.filter((m) => !prevUnlocked.has(m.id));
    if (newlyUnlocked.length > 0) {
      for (const m of newlyUnlocked) {
        prevUnlocked.add(m.id);
        pushIntel(
          'redeploy',
          `榮獲國軍勳章 · ${m.name}`,
          `恭喜指揮官晉升頭銜「${m.title}」！${m.description}`,
          'nanjing',
        );
      }
      setNewMedalsCount((c) => c + newlyUnlocked.length);
      audioRef.current?.playUiClick();
    }

    const nextIds = honorEvaluation.unlockedMedals.map((m) => m.id);
    if (
      bestHonorKills > persistedHonor.bestEnemyKills ||
      bestHonorDays > persistedHonor.bestDefenseDays ||
      nextIds.length > persistedHonor.unlockedIds.length
    ) {
      const nextRec = {
        bestEnemyKills: bestHonorKills,
        bestDefenseDays: bestHonorDays,
        totalDaysDefended: Math.max(persistedHonor.totalDaysDefended, bestHonorDays),
        unlockedIds: nextIds,
      };
      setPersistedHonor(nextRec);
      savePersistedHonor(nextRec);
    }
  }, [
    bestHonorDays,
    bestHonorKills,
    honorEvaluation.unlockedMedals,
    persistedHonor.bestDefenseDays,
    persistedHonor.bestEnemyKills,
    persistedHonor.totalDaysDefended,
    persistedHonor.unlockedIds.length,
    pushIntel,
  ]);

  const surfaceClass = isNightTheme
    ? 'bg-[#13161f]/92 text-[#f1ede6] border-white/12 shadow-[0_14px_40px_rgba(0,0,0,0.55)]'
    : 'bg-[#f7f4ec]/94 text-[#1e1d1a] border-[#1e1d1a]/12 shadow-[0_12px_36px_rgba(24,22,18,0.14)]';

  const mutedTextClass = isNightTheme ? 'text-[#a3a8b5]' : 'text-[#66625a]';
  const dividerClass = isNightTheme ? 'bg-white/12' : 'bg-[#1e1d1a]/12';
  const segWrapClass = isNightTheme ? 'bg-[#0b0d14]' : 'bg-[#eae4d7]';

  const compactBottomPanelClass = dockCollapsed
    ? 'bottom-[max(40px,env(safe-area-inset-bottom)+32px)]'
    : 'bottom-[max(84px,env(safe-area-inset-bottom)+76px)]';

  return (
    <main className="relative w-screen h-dvh overflow-hidden bg-[#d6e2ec]">
      {/* Full-bleed 3D WebGL Canvas */}
      <SiheyuanViewport
        timeTarget={timeTarget}
        lanternsOn={lanternsOn}
        nightFlashlight={nightFlashlight}
        autoRotate={autoRotate}
        constructionActive={constructionActive}
        mainDoorsOpen={mainDoorsOpen}
        raining={raining}
        typhoon={typhoon}
        snowing={snowing}
        fireworks={fireworks}
        sentryDefense={sentryDefense}
        armyOrder={armyOrder}
        rallyPoint={rallyPoint}
        deployMode={deployMode}
        enemyOrder={enemyOrder}
        enemyTargetPoint={enemyTargetPoint}
        enemyAimMode={enemyAimMode}
        enemySpawnNonce={enemySpawnNonce}
        enemyArtilleryActive={enemyArtilleryActive}
        enemyTanksAttack={enemyTanksAttack}
        ijaAttack={ijaAttack}
        enemyAirAttack={enemyAirAttack}
        enemyNavyAttack={enemyNavyAttack}
        nanjingGateOpen={nanjingGateOpen}
        medicSurgeNonce={medicSurgeNonce}
        repairDispatchNonce={repairDispatchNonce}
        friendlyArtControl={friendlyArtControl}
        friendlyArtAimMode={friendlyArtAimMode}
        friendlySpawnNonce={friendlySpawnNonce}
        friendlyContinuousSpawn={friendlyContinuousSpawn}
        detonateRequest={null}
        detonatePickMode={false}
        mortarControl={mortarControl}
        mortarAimMode={mortarAimMode}
        chiangControlActive={chiangControlActive}
        chiangFirstPerson={chiangFirstPerson}
        chiangWeapon={chiangWeapon}
        chiangShoe={chiangShoe}
        chiangHoldFlag={chiangHoldFlag}
        chiangAiming={chiangAiming}
        chiangFollowCam={chiangFollowCam}
        chiangInspectActive={chiangInspectActive}
        chiangDpad={chiangDpad}
        chiangFireNonce={chiangFireNonce}
        chiangFireHeld={chiangFireHeld}
        chiangReloading={chiangReloading}
        chiangJumpNonce={chiangJumpNonce}
        chiangRallyNonce={chiangRallyNonce}
        chiangStrikeNonce={chiangStrikeNonce}
        chiangResetNonce={chiangResetNonce}
        fortifyActive={fortifyActive}
        nanjingBuildActive={nanjingBuildActive}
        nanjingBoostNonce={nanjingBoostNonce}
        hideSiheyuan={hideSiheyuan}
        airbaseControl={airbaseControl}
        navyControl={navyControl}
        navyAimMode={navyAimMode}
        armyControlActive={armyControlActive}
        armyFireAllowed={armyFireAllowed}
        armyFormation={armyFormation}
        armyVolleyNonce={armyVolleyNonce}
        armyDpad={armyDpad}
        mealTimeActive={mealTimeActive}
        barracksRestActive={barracksRestActive}
        farmlandHarvestNonce={farmlandHarvestNonce}
        grainStock={grainStock}
        policeControlActive={policeControlActive}
        policeFollowCam={policeFollowCam}
        policeFireAllowed={policeFireAllowed}
        policeFormation={policeFormation}
        policeVolleyNonce={policeVolleyNonce}
        policeReinforceNonce={policeReinforceNonce}
        policeDeployHqNonce={policeDeployHqNonce}
        policeDeployMarketNonce={policeDeployMarketNonce}
        policeGarrisonNanjing={policeGarrisonNanjing}
        policeDpad={policeDpad}
        performanceMode={performanceMode}
        fsrMode={fsrMode}
        dlss5Mode={dlss5Mode}
        rayTracingMode={rayTracingMode}
        cpuTuneMode={cpuTuneMode}
        onFire={onFire}
        extinguishing={extinguishing}
        activePreset={activePreset}
        presetTrigger={presetTrigger}
        onUserOrbitStart={handleUserOrbitStart}
        onToggleMainDoors={() => setMainDoorsOpen((v) => !v)}
        onToggleNanjingGate={() => {
          setNanjingBuildActive(true);
          if (combatStats.nanjingPct < 45) {
            setNanjingBoostNonce((n) => n + 1);
          }
          setNanjingGateOpen((v) => {
            const next = !v;
            audioRef.current?.playDoorToggle(next);
            return next;
          });
        }}
        onPlaceRallyPoint={handlePlaceRallyPoint}
        onSetEnemyTarget={handleSetEnemyTarget}
        onSetMortarTarget={handleSetMortarTarget}
        onSetFriendlyArtTarget={handleSetFriendlyArtTarget}
        onSetNavyTarget={handleSetNavyTarget}
        onDetonateBuilding={handleNoopDetonateBuilding}
        onFireExtinguished={handleFireExtinguished}
        onFireworkBurst={handleFireworkBurst}
        onThunder={handleThunder}
        onRifleShot={handleRifleShot}
        onMortarFire={handleMortarFire}
        onMortarImpact={handleMortarImpact}
        onEnemyCannonFire={handleEnemyCannonFire}
        onHitFlesh={handleHitFlesh}
        onEnemyShot={handleEnemyShot}
        onChiangFpFire={handleChiangFpFire}
        onChiangShot={handleChiangShot}
        onMolotovBurst={handleMolotovBurst}
        onChiangAimStateChange={setChiangAdsActive}
        onChiangCrosshairUpdate={handleChiangCrosshairUpdate}
        onChiangPointerLockChange={setChiangPointerLocked}
        onNearShoeShop={setNearShoeShop}
        onNearWeaponShop={setNearWeaponShop}
        onCombatStats={setCombatStats}
        onFpsUpdate={setFps}
        onCpuTelemetryUpdate={setCpuTelemetry}
        onFarmlandHarvest={handleFarmlandHarvest}
        onFarmlandStatus={setFarmlandStatus}
        onLoadProgress={handleLoadProgress}
      />

      {/* Chiang Kai-shek Precision Crosshair + ADS Sight + Hit Marker + Ammo (1st & 3rd Person!) */}
      {chiangControlActive && !chiangInspectActive && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 flex flex-col items-center"
        >
          <div
            className={`relative transition-all duration-100 ${
              chiangAdsActive
                ? 'h-5 w-5'
                : chiangWeapon === 'ak47' ||
                    chiangWeapon === 'soviet_ak47' ||
                    chiangWeapon === 'benelli_m4' ||
                    chiangWeapon === 'huochong' ||
                    chiangWeapon === 'sten' ||
                    chiangWeapon === 'glock18' ||
                    chiangWeapon === 'ppsh' ||
                    chiangWeapon === 'mp40' ||
                    chiangWeapon === 'type73'
                  ? 'h-8 w-8'
                  : 'h-7 w-7'
            }`}
          >
            <span
              className={`absolute left-1/2 top-0 -translate-x-1/2 shadow-[0_0_2px_rgba(0,0,0,0.9)] transition-all duration-100 ${
                chiangAdsActive ? 'h-1.5 w-[1.5px]' : 'h-2.5 w-[1.5px]'
              } ${chiangCrosshairOnEnemy ? 'bg-red-400' : 'bg-amber-300/95'}`}
            />
            <span
              className={`absolute left-1/2 bottom-0 -translate-x-1/2 shadow-[0_0_2px_rgba(0,0,0,0.9)] transition-all duration-100 ${
                chiangAdsActive ? 'h-1.5 w-[1.5px]' : 'h-2.5 w-[1.5px]'
              } ${chiangCrosshairOnEnemy ? 'bg-red-400' : 'bg-amber-300/95'}`}
            />
            <span
              className={`absolute top-1/2 left-0 -translate-y-1/2 shadow-[0_0_2px_rgba(0,0,0,0.9)] transition-all duration-100 ${
                chiangAdsActive ? 'w-1.5 h-[1.5px]' : 'w-2.5 h-[1.5px]'
              } ${chiangCrosshairOnEnemy ? 'bg-red-400' : 'bg-amber-300/95'}`}
            />
            <span
              className={`absolute top-1/2 right-0 -translate-y-1/2 shadow-[0_0_2px_rgba(0,0,0,0.9)] transition-all duration-100 ${
                chiangAdsActive ? 'w-1.5 h-[1.5px]' : 'w-2.5 h-[1.5px]'
              } ${chiangCrosshairOnEnemy ? 'bg-red-400' : 'bg-amber-300/95'}`}
            />
            <span
              className={`absolute left-1/2 top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full shadow-[0_0_4px_rgba(0,0,0,0.95)] ${
                chiangCrosshairOnEnemy
                  ? 'bg-red-500 scale-125'
                  : chiangWeapon === 'deagle'
                    ? 'bg-slate-100'
                    : chiangWeapon === 'benelli_m4'
                      ? 'bg-orange-400'
                      : chiangWeapon === 'soviet_ak47'
                    ? 'bg-rose-400'
                    : chiangWeapon === 'huochong'
                      ? 'bg-orange-400'
                      : chiangWeapon === 'ak47'
                        ? 'bg-red-400'
                        : chiangWeapon === 'ppsh'
                          ? 'bg-orange-300'
                          : chiangWeapon === 'mp40'
                            ? 'bg-slate-200'
                            : chiangWeapon === 'type73'
                              ? 'bg-amber-300'
                              : chiangWeapon === 'sten'
                                ? 'bg-sky-300'
                                : chiangWeapon === 'glock18'
                                  ? 'bg-emerald-300'
                                  : 'bg-amber-200'
              }`}
            />
            {/* Crisp diagonal X hit-marker flash when a bullet strikes an enemy */}
            {chiangHitFlash.active && (
              <div className="absolute inset-0 flex items-center justify-center">
                <span
                  className={`absolute h-4 w-[2px] rotate-45 ${
                    chiangHitFlash.headshot ? 'bg-amber-300 shadow-[0_0_6px_#ef4444]' : 'bg-red-400'
                  }`}
                />
                <span
                  className={`absolute h-4 w-[2px] -rotate-45 ${
                    chiangHitFlash.headshot ? 'bg-amber-300 shadow-[0_0_6px_#ef4444]' : 'bg-red-400'
                  }`}
                />
              </div>
            )}
          </div>
          {chiangHitFlash.active && chiangHitFlash.headshot && (
            <span className="mt-1 font-mono-tech text-[10px] font-bold tracking-widest text-amber-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
              精準爆頭
            </span>
          )}
          {friendlyFireWarn && (
            <span className="mt-1 rounded bg-amber-950/85 px-2 py-0.5 font-mono-tech text-[10px] font-bold tracking-wider text-amber-300 ring-1 ring-amber-400/60 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
              誤傷友軍！請注意射界
            </span>
          )}
          <span
            className={`mt-2 font-mono-tech text-[10px] tracking-wider text-amber-200/95 bg-black/55 px-2 py-0.5 rounded whitespace-nowrap ${
              isCompactUi ? 'max-w-[85vw] truncate' : ''
            }`}
          >
            {chiangWeapon === 'deagle'
              ? '沙漠之鷹 Mark XIX .50 AE'
              : chiangWeapon === 'benelli_m4'
                ? 'Benelli M4 Super 90 12GA（7顆鹿彈）'
                : chiangWeapon === 'soviet_ak47'
                ? '蘇聯 AK-47 完整版 7.62×39mm'
              : chiangWeapon === 'huochong'
                ? '大明青銅火銃（爆散震擊）'
                : chiangWeapon === 'ak47'
                  ? '大宇 K2 突擊步槍 5.56mm'
                  : chiangWeapon === 'ppsh'
                    ? '波波沙-41 衝鋒槍（71發彈鼓）'
                    : chiangWeapon === 'mp40'
                      ? 'MP40 衝鋒槍 9mm'
                      : chiangWeapon === 'type73'
                        ? '73式 輕機槍 7.92mm（30發頂置彈匣）'
                        : chiangWeapon === 'sten'
                          ? '斯登衝鋒槍 9mm'
                          : chiangWeapon === 'glock18'
                            ? '格洛克18 全自動 9mm'
                            : 'C96 駁殼槍'}
            {!isCompactUi &&
              (chiangAdsActive ? ' · 精準瞄準（左鍵開火）' : ' · 左鍵開火 / 右鍵瞄準 / R 換彈 / E 颱風')}
            {!isCompactUi && (chiangPointerLocked ? ' · ESC 顯示游標' : '')}
          </span>
          <span
            className={`mt-1 font-mono-tech text-[11px] font-bold tracking-widest px-2.5 py-0.5 rounded border shadow-sm ${
              chiangReloading
                ? 'bg-amber-900/80 text-amber-200 border-amber-400/70 animate-pulse'
                : 'bg-black/65 text-amber-100 border-amber-400/40'
            }`}
          >
            {chiangReloading
              ? '換彈中...'
              : `${chiangAmmo > 0 ? chiangAmmo : '∞'} / ∞`}
          </span>
        </div>
      )}

      {/* Game Loading Screen with Progress Bar & Rolling Kuomintang Emblem */}
      <GameLoadingOverlay targetProgress={loadProgress} stageLabel={loadStage} />

      {(deployMode ||
        mortarAimMode ||
        enemyAimMode ||
        friendlyArtAimMode ||
        navyAimMode) && (
        <div
          className={`pointer-events-none fixed left-1/2 -translate-x-1/2 z-20 rounded-lg border font-medium text-center ${
            isCompactUi
              ? 'top-11 max-w-[92vw] px-2.5 py-1 text-[11px] leading-snug'
              : 'top-20 px-3.5 py-1.5 text-xs'
          } ${surfaceClass}`}
        >
          {navyAimMode
            ? '請點擊地面座標，城外同盟國十二艦（中／美／英／蘇／法）120mm 主砲將立即齊射轟擊該點（按 ESC 取消）'
            : friendlyArtAimMode
              ? '請點擊地面座標，我軍市集六門野戰砲將立即轉向並轟擊該點（按 ESC 取消）'
              : mortarAimMode
                ? '請點擊地面座標，迫擊砲將立即轉向並發射砲彈（按 ESC 取消）'
                : enemyAimMode
                  ? '請點擊地面座標，指揮敵軍向該點猛攻入侵（按 ESC 取消）'
                  : '請點擊地面指定「正規軍」調防位置（按 ESC 取消）'}
        </div>
      )}

      {/* Minimal Top-Left Architectural Title & Top-Right Always-Visible Export + FPS Readout */}
      {isCompactUi ? (
        <header className="pointer-events-none fixed top-[max(6px,env(safe-area-inset-top))] left-2 right-2 z-30 flex items-center justify-between gap-1.5 select-none">
          <div
            className={`flex items-center gap-1.5 min-w-0 rounded-md px-2 py-1 border transition-colors duration-300 ${surfaceClass}`}
          >
            <h1 className="font-display-serif text-xs font-bold tracking-wide whitespace-nowrap">
              京華四合院
            </h1>
            <span className={`text-[10px] truncate ${mutedTextClass}`}>
              {onFire
                ? extinguishing
                  ? '滅火中'
                  : '宅院火起'
                : sentryDefense
                  ? '禦敵中'
                  : getTimeLabel(timeTarget, raining, snowing, typhoon).split(' · ')[0]}
            </span>
          </div>

          <div className="pointer-events-auto relative flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setMobileStatusOpen((v) => !v);
                setMobileTopMenuOpen(false);
                audioRef.current?.playUiClick();
              }}
              aria-expanded={mobileStatusOpen}
              aria-label="展開戰場與築城狀態"
              className={`font-mono-tech text-[10px] font-medium tabular-nums px-1.5 py-1 rounded-md border flex items-center gap-1 cursor-pointer ${surfaceClass}`}
            >
              <span
                className={
                  (combatStats.nanjingIntegrityPct ?? 100) < 55
                    ? isNightTheme
                      ? 'text-rose-300 font-semibold'
                      : 'text-[#b82214] font-semibold'
                    : isNightTheme
                      ? 'text-amber-300 font-semibold'
                      : 'text-[#8f3808] font-semibold'
                }
              >
                {(combatStats.nanjingIntegrityPct ?? 100) < 92
                  ? `城${combatStats.nanjingIntegrityPct ?? 100}%`
                  : `城${combatStats.nanjingPct}%`}
              </span>
              <span className="opacity-30">·</span>
              <span className={isNightTheme ? 'text-rose-300 font-semibold' : 'text-[#8c1d19] font-semibold'}>
                擊{combatStats.enemyKills}
              </span>
              <span className="opacity-30">·</span>
              <span>兵{combatStats.regularsAlive}</span>
              <ChevronDown className={`h-3 w-3 opacity-70 transition-transform ${mobileStatusOpen ? 'rotate-180' : ''}`} />
            </button>

            <div
              aria-label="即時畫面幀率"
              className={`font-mono-tech text-[10px] font-medium tabular-nums px-1.5 py-1 rounded-md border ${
                isNightTheme
                  ? 'bg-[#13161f]/88 border-white/12 text-emerald-300'
                  : 'bg-[#f7f4ec]/90 border-[#1e1d1a]/12 text-[#1e1d1a]'
              }`}
            >
              {fps}
            </div>

            <button
              type="button"
              onClick={() => {
                setMobileTopMenuOpen((v) => !v);
                setMobileStatusOpen(false);
                audioRef.current?.playUiClick();
              }}
              aria-expanded={mobileTopMenuOpen}
              aria-label="更多設定與匯出選單"
              className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-medium cursor-pointer ${surfaceClass}`}
            >
              <SlidersHorizontal className="h-3 w-3" />
              <span>選單</span>
            </button>

            {mobileStatusOpen && (
              <div
                className={`absolute right-0 top-full mt-1.5 w-[min(300px,calc(100vw-1rem))] rounded-xl border p-2.5 text-[11px] font-mono-tech tabular-nums shadow-2xl z-40 ${surfaceClass}`}
              >
                <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-current/10">
                  <span className="font-sans font-semibold text-xs">戰場與築城詳情</span>
                  <button
                    type="button"
                    onClick={() => setMobileStatusOpen(false)}
                    aria-label="關閉戰況詳情"
                    className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-x-2.5 gap-y-1">
                  <div
                    className={
                      (combatStats.nanjingIntegrityPct ?? 100) < 55
                        ? isNightTheme
                          ? 'text-rose-300 font-semibold'
                          : 'text-[#b82214] font-semibold'
                        : isNightTheme
                          ? 'text-amber-300 font-semibold'
                          : 'text-[#8f3808] font-semibold'
                    }
                  >
                    南京城 {combatStats.nanjingPct}% · 完整 {combatStats.nanjingIntegrityPct ?? 100}%
                    {(combatStats.nanjingIntegrityPct ?? 100) < 25
                      ? '(廢墟)'
                      : (combatStats.nanjingIntegrityPct ?? 100) < 55
                        ? '(殘破)'
                        : (combatStats.nanjingIntegrityPct ?? 100) < 85
                          ? '(受創)'
                          : nanjingGateOpen
                            ? '(門開)'
                            : '(門閉)'}
                  </div>
                  <div>百姓 {combatStats.nanjingCivilians} · 門{nanjingGateOpen ? '開' : '閉'}</div>
                  <div className={isNightTheme ? 'text-sky-300' : 'text-[#163d6b]'}>
                    空軍基地 {combatStats.airbasePct}% {combatStats.bombersAirborne > 0 ? `(${combatStats.bombersAirborne}架)` : ''}
                  </div>
                  <div className={isNightTheme ? 'text-emerald-300' : 'text-[#245e3e]'}>
                    防禦 {combatStats.fortifyPct}% · 雷 {combatStats.armedMines ?? 0}/{combatStats.totalMines ?? 18}
                  </div>
                  <div className={isNightTheme ? 'text-emerald-300 font-semibold' : 'text-[#1c6b42] font-semibold'}>
                    戰地救治 {combatStats.hospitalRescues}
                  </div>
                  <div className={isNightTheme ? 'text-indigo-300' : 'text-[#152f66]'}>
                    警察連 {combatStats.policeAlive}/36
                  </div>
                  <div className={isNightTheme ? 'text-orange-300' : 'text-[#9e2b14]'}>
                    敵坦克 {combatStats.enemyTanksAlive}/9
                  </div>
                  <div className={isNightTheme ? 'text-rose-300' : 'text-[#8c1d19]'}>
                    軸心精銳 {combatStats.ijaAlive}/66
                  </div>
                  <div className={isNightTheme ? 'text-red-300' : 'text-[#8c1d19]'}>
                    敵海空 {combatStats.enemyShipsAlive ?? 5}艦·{combatStats.enemyPlanesActive ?? 6}機
                  </div>
                  <div>
                    聯軍 {combatStats.regularsAlive} · 敵存 {combatStats.enemiesAlive}
                  </div>
                  <div className={isNightTheme ? 'text-rose-400 font-semibold' : 'text-rose-700 font-semibold'}>
                    累計擊斃 {combatStats.enemyKills}
                  </div>
                  <div className={isNightTheme ? 'text-amber-300 font-semibold' : 'text-[#8c4308] font-semibold'}>
                    防守第 {defenseDays} 天 · {honorEvaluation.highestTitle} ({honorEvaluation.unlockedMedals.length}/{HONOR_MEDALS.length}章)
                  </div>
                  <div
                    className={
                      (combatStats.southCityIntegrityPct ?? 100) < 50
                        ? isNightTheme
                          ? 'text-amber-300 font-semibold'
                          : 'text-[#8f3808] font-semibold'
                        : ''
                    }
                  >
                    敵城完整 {combatStats.southCityIntegrityPct ?? 100}%
                    {(combatStats.southCityIntegrityPct ?? 100) < 25
                      ? '(廢墟)'
                      : (combatStats.southCityIntegrityPct ?? 100) < 50
                        ? '(殘破)'
                        : (combatStats.southCityIntegrityPct ?? 100) < 85
                          ? '(受創)'
                          : ''}
                  </div>
                  <div>院舍完整 {combatStats.buildingIntegrityPct}%</div>
                  <div className={isNightTheme ? 'text-amber-300 font-semibold' : 'text-[#8c5a12] font-semibold'}>
                    軍糧 {grainStock}斤 · 農田{' '}
                    {farmlandStatus.isHarvesting ? '收割中' : `${farmlandStatus.cropGrowthPct}%`}
                  </div>
                </div>
              </div>
            )}

            {mobileTopMenuOpen && (
              <div
                className={`absolute right-0 top-full mt-1.5 w-[min(286px,calc(100vw-1rem))] rounded-xl border p-2.5 text-xs shadow-2xl z-40 space-y-2 ${surfaceClass}`}
              >
                <div className="flex items-center justify-between pb-1.5 border-b border-current/10">
                  <span className="font-semibold">畫質、帳號與離線匯出</span>
                  <button
                    type="button"
                    onClick={() => setMobileTopMenuOpen(false)}
                    aria-label="關閉選單"
                    className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setRayTracingMode((prev) => {
                        const idx = RAY_TRACING_MODE_CYCLE.indexOf(prev);
                        const next = RAY_TRACING_MODE_CYCLE[(idx + 1) % RAY_TRACING_MODE_CYCLE.length];
                        if (next !== 'off') {
                          setFsrMode('off');
                          setDlss5Mode('off');
                        }
                        return next;
                      });
                      audioRef.current?.playUiClick();
                    }}
                    className={`font-mono-tech text-[11px] font-semibold px-2 py-1 rounded-md border flex items-center gap-1 cursor-pointer ${
                      rayTracingMode !== 'off'
                        ? isNightTheme
                          ? 'bg-sky-500/22 border-sky-400/60 text-sky-200'
                          : 'bg-sky-700/15 border-sky-700/45 text-sky-950'
                        : isNightTheme
                          ? 'bg-white/6 border-white/15 text-slate-300'
                          : 'bg-black/4 border-[#1e1d1a]/15 text-[#4e4b45]'
                    }`}
                  >
                    <Sun className="h-3 w-3" />
                    <span>{RAY_TRACING_LABEL_MAP[rayTracingMode]}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setFsrMode((prev) => {
                        const idx = FSR_MODE_CYCLE.indexOf(prev);
                        const next = FSR_MODE_CYCLE[(idx + 1) % FSR_MODE_CYCLE.length];
                        if (next !== 'off') {
                          setDlss5Mode('off');
                          setRayTracingMode('off');
                        }
                        return next;
                      });
                      audioRef.current?.playUiClick();
                    }}
                    className={`font-mono-tech text-[11px] font-semibold px-2 py-1 rounded-md border flex items-center gap-1 cursor-pointer ${
                      fsrMode !== 'off'
                        ? isNightTheme
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                          : 'bg-emerald-700/15 border-emerald-700/40 text-emerald-900'
                        : isNightTheme
                          ? 'bg-white/6 border-white/15 text-slate-300'
                          : 'bg-black/4 border-[#1e1d1a]/15 text-[#4e4b45]'
                    }`}
                  >
                    <Zap className="h-3 w-3" />
                    <span>{FSR_LABEL_MAP[fsrMode]}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setDlss5Mode((prev) => {
                        const idx = DLSS5_MODE_CYCLE.indexOf(prev);
                        const next = DLSS5_MODE_CYCLE[(idx + 1) % DLSS5_MODE_CYCLE.length];
                        if (next !== 'off') {
                          setFsrMode('off');
                          setRayTracingMode('off');
                        }
                        return next;
                      });
                      audioRef.current?.playUiClick();
                    }}
                    className={`font-mono-tech text-[11px] font-semibold px-2 py-1 rounded-md border flex items-center gap-1 cursor-pointer ${
                      dlss5Mode !== 'off'
                        ? isNightTheme
                          ? 'bg-lime-500/22 border-lime-400/60 text-lime-200'
                          : 'bg-lime-700/16 border-lime-700/45 text-lime-950'
                        : isNightTheme
                          ? 'bg-white/6 border-white/15 text-slate-300'
                          : 'bg-black/4 border-[#1e1d1a]/15 text-[#4e4b45]'
                    }`}
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>{DLSS5_LABEL_MAP[dlss5Mode]}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setCpuTuneMode((prev) => {
                        const idx = CPU_TUNE_MODE_CYCLE.indexOf(prev);
                        return CPU_TUNE_MODE_CYCLE[(idx + 1) % CPU_TUNE_MODE_CYCLE.length];
                      });
                      audioRef.current?.playUiClick();
                    }}
                    className={`font-mono-tech text-[11px] font-semibold px-2 py-1 rounded-md border flex items-center gap-1 cursor-pointer ${
                      cpuTuneMode !== 'off'
                        ? isNightTheme
                          ? 'bg-amber-500/20 border-amber-400/55 text-amber-200'
                          : 'bg-amber-700/14 border-amber-800/40 text-amber-950'
                        : isNightTheme
                          ? 'bg-white/6 border-white/15 text-slate-300'
                          : 'bg-black/4 border-[#1e1d1a]/15 text-[#4e4b45]'
                    }`}
                  >
                    <Cpu className="h-3 w-3" />
                    <span>
                      {cpuTelemetry
                        ? cpuTuneMode === 'auto'
                          ? `CPU 自動 ${cpuTelemetry.undervoltMv}mV`
                          : cpuTuneMode === 'turbo'
                            ? `CPU 超頻 ${cpuTelemetry.clockPct}%`
                            : cpuTuneMode === 'undervolt'
                              ? `CPU 降壓 ${cpuTelemetry.undervoltMv}mV`
                              : CPU_TUNE_LABEL_MAP[cpuTuneMode]
                        : CPU_TUNE_LABEL_MAP[cpuTuneMode]}
                    </span>
                  </button>
                </div>

                <div className="pt-1 border-t border-current/10">
                  <GoogleAuthControl
                    isNightTheme={isNightTheme}
                    enemyKills={combatStats.enemyKills}
                    hospitalRescues={combatStats.hospitalRescues}
                    nanjingPct={combatStats.nanjingPct}
                    armyOrder={armyOrder}
                    onRecordSaved={(kills, pct) => {
                      pushIntel(
                        'redeploy',
                        '雲端指揮官戰績已存檔',
                        `已同步最高戰果至您的 Google 帳號（最高擊斃 ${kills} 敵 · 南京築城 ${pct}%）。`,
                      );
                    }}
                  />
                </div>

                <div className="grid grid-cols-5 gap-1 pt-1 border-t border-current/10">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileTopMenuOpen(false);
                      void handleDownloadHtmlZip();
                    }}
                    disabled={downloadingHtmlZip}
                    className={`flex items-center justify-center gap-0.5 rounded-md border px-1 py-1 text-[10px] font-medium cursor-pointer disabled:opacity-60 ${
                      isNightTheme
                        ? 'border-indigo-300/35 bg-indigo-400/14 text-indigo-200'
                        : 'border-[#334155]/30 bg-[#334155]/10 text-[#1e293b]'
                    }`}
                  >
                    <Download className="h-3 w-3" />
                    <span>ZIP</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileTopMenuOpen(false);
                      handleDownloadHtml();
                    }}
                    disabled={downloadingHtml}
                    className={`flex items-center justify-center gap-1 rounded-md border px-1.5 py-1 text-[11px] font-medium cursor-pointer disabled:opacity-60 ${
                      isNightTheme
                        ? 'border-white/15 bg-white/8 text-[#f3efe7]'
                        : 'border-[#1e1d1a]/20 bg-[#1e1d1a]/6 text-[#1e1d1a]'
                    }`}
                  >
                    <Download className="h-3 w-3" />
                    <span>HTML</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileTopMenuOpen(false);
                      handleDownloadExeKit();
                    }}
                    disabled={downloadingExe}
                    className={`flex items-center justify-center gap-1 rounded-md border px-1.5 py-1 text-[11px] font-medium cursor-pointer disabled:opacity-60 ${
                      isNightTheme
                        ? 'border-amber-300/35 bg-amber-400/14 text-amber-200'
                        : 'border-[#8f2617]/30 bg-[#8f2617]/10 text-[#8f2617]'
                    }`}
                  >
                    <Package className="h-3 w-3" />
                    <span>EXE</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileTopMenuOpen(false);
                      handleDownloadApkKit();
                    }}
                    disabled={downloadingApk}
                    className={`flex items-center justify-center gap-1 rounded-md border px-1.5 py-1 text-[11px] font-medium cursor-pointer disabled:opacity-60 ${
                      isNightTheme
                        ? 'border-emerald-300/35 bg-emerald-400/14 text-emerald-200'
                        : 'border-[#245e3e]/30 bg-[#245e3e]/10 text-[#1d4d32]'
                    }`}
                  >
                    <Smartphone className="h-3 w-3" />
                    <span>APK</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileTopMenuOpen(false);
                      void handleDownloadPy();
                    }}
                    disabled={downloadingPy}
                    className={`flex items-center justify-center gap-1 rounded-md border px-1.5 py-1 text-[11px] font-medium cursor-pointer disabled:opacity-60 ${
                      isNightTheme
                        ? 'border-sky-300/35 bg-sky-400/14 text-sky-200'
                        : 'border-[#1d4e89]/30 bg-[#1d4e89]/10 text-[#1d4e89]'
                    }`}
                  >
                    <Terminal className="h-3 w-3" />
                    <span>PY</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </header>
      ) : (
        <header className="pointer-events-none fixed top-4 left-5 right-5 z-20 flex flex-wrap items-start justify-between gap-2 select-none">
          <div
            className={`transition-colors duration-300 ${
              isNightTheme ? 'text-[#f3efe7]' : 'text-[#1c1b18]'
            }`}
          >
            <h1 className="font-display-serif text-xl sm:text-2xl font-bold tracking-wide leading-tight">
              京華四合院
            </h1>
            <div
              className={`mt-1 flex flex-wrap items-center gap-2 text-xs tracking-wide ${
                isNightTheme ? 'text-[#b6bcc9]' : 'text-[#4e4b45]'
              }`}
            >
              <span>傳統二進合院</span>
              <span aria-hidden="true">·</span>
              <span>
                {onFire
                  ? extinguishing
                    ? '眾人潑水滅火中'
                    : '宅院火起 · 急避戶外'
                  : sentryDefense
                    ? '雙哨塔·雙方輕機槍與衝鋒槍對射·迫擊砲禦敵中'
                  : fireworks
                    ? '節慶煙火絢麗綻放'
                    : typhoon
                      ? '狂颱暴雨 · 風浪大作'
                      : isNightTheme || raining || snowing
                        ? '農馬歸廄 · 採藥礦工還家'
                        : '市集茶亭 · 採藥棋局'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{getTimeLabel(timeTarget, raining, snowing, typhoon)}</span>
              <span aria-hidden="true" className="hidden sm:inline">
                ·
              </span>
              <span className="hidden sm:inline">
                {chiangInspectActive
                  ? '檢視蔣中正中：拖曳旋轉 / 滾輪縮放 / 再按一次 Alt 返回檢視前'
                  : chiangControlActive
                    ? chiangFirstPerson
                      ? `第一人稱操控蔣中正（${chiangWeapon === 'deagle' ? '沙漠之鷹 .50 AE' : chiangWeapon === 'benelli_m4' ? 'Benelli M4 12GA' : chiangWeapon === 'soviet_ak47' ? '蘇聯 AK-47 完整版' : chiangWeapon === 'ak47' ? '大宇 K2' : chiangWeapon === 'ppsh' ? '波波沙衝鋒槍' : chiangWeapon === 'mp40' ? 'MP40 衝鋒槍' : chiangWeapon === 'type73' ? '73式 輕機槍' : chiangWeapon === 'sten' ? '斯登衝鋒槍' : chiangWeapon === 'glock18' ? '格洛克18' : chiangWeapon === 'huochong' ? '大明青銅火銃' : '駁殼槍'}）：WASD 移動 / Space 跳躍 / 左鍵開火 / 右鍵瞄準 / R 換彈 / Z 換槍 / Alt 檢視蔣中正 / E 颱風 / Q 舉劍號令`
                      : `第三人稱操控蔣中正（${chiangWeapon === 'deagle' ? '沙漠之鷹 .50 AE' : chiangWeapon === 'benelli_m4' ? 'Benelli M4 12GA' : chiangWeapon === 'soviet_ak47' ? '蘇聯 AK-47 完整版' : chiangWeapon === 'ak47' ? '大宇 K2' : chiangWeapon === 'ppsh' ? '波波沙衝鋒槍' : chiangWeapon === 'mp40' ? 'MP40 衝鋒槍' : chiangWeapon === 'type73' ? '73式 輕機槍' : chiangWeapon === 'sten' ? '斯登衝鋒槍' : chiangWeapon === 'glock18' ? '格洛克18' : chiangWeapon === 'huochong' ? '大明青銅火銃' : '駁殼槍'}）：WASD 移動 / Space 跳躍 / 左鍵開火 / 右鍵瞄準 / R 換彈 / Z 換槍 / Alt 檢視蔣中正 / E 颱風 / Q 舉劍號令`
                    : armyControlActive
                      ? '正在操控全士兵：WASD 統率行軍 / 點地移動 / 自由切換開火或停火與隊形'
                      : policeControlActive
                        ? '正在操控警察連：WASD 帶隊巡防 / 點地部署 / 切換封鎖・護衛・尖刀陣與齊射'
                        : 'WASD 移動 / 拖曳旋轉 / 滾輪縮放 / Alt 檢視蔣中正'}
              </span>
            </div>
          </div>

          <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
            <div
              aria-label="戰場與築城狀態"
              className={`font-mono-tech text-xs font-medium tracking-wide tabular-nums px-2.5 py-1 rounded-md border flex flex-wrap items-center gap-2 transition-colors duration-300 ${
                isNightTheme
                  ? 'bg-[#13161f]/90 border-white/12 text-[#f1ede6]'
                  : 'bg-[#f7f4ec]/92 border-[#1e1d1a]/12 text-[#1e1d1a]'
              }`}
            >
              <span
                className={
                  (combatStats.nanjingIntegrityPct ?? 100) < 55
                    ? isNightTheme
                      ? 'text-rose-300 font-semibold'
                      : 'text-[#b82214] font-semibold'
                    : isNightTheme
                      ? 'text-amber-300 font-semibold'
                      : 'text-[#8f3808] font-semibold'
                }
              >
                南京城 {combatStats.nanjingPct}% · 完整 {combatStats.nanjingIntegrityPct ?? 100}%
                {(combatStats.nanjingIntegrityPct ?? 100) < 25
                  ? '（廢墟）'
                  : (combatStats.nanjingIntegrityPct ?? 100) < 55
                    ? '（殘破）'
                    : (combatStats.nanjingIntegrityPct ?? 100) < 85
                      ? '（受創）'
                      : ''}{' '}
                · {nanjingGateOpen ? '城門開' : '城門閉'} · 百姓 {combatStats.nanjingCivilians}
                {combatStats.gateLmgsOnline ? ' · 雙73式就緒' : ''}
              </span>
              {(combatStats.nanjingPct >= 100 || combatStats.airbasePct > 0) && (
                <>
                  <span className="opacity-30">|</span>
                  <span className={isNightTheme ? 'text-sky-300 font-semibold' : 'text-[#163d6b] font-semibold'}>
                    空軍基地 {combatStats.airbasePct}%
                    {combatStats.bombersAirborne > 0
                      ? ` · 升空 ${combatStats.bombersAirborne}架${bombersBombing ? '（轟炸中）' : '（巡航）'}`
                      : combatStats.bombersReady
                        ? ' · 轟炸機待命'
                        : ''}
                  </span>
                </>
              )}
              {(fortifyActive || combatStats.fortifyPct > 0 || (combatStats.armedMines ?? 0) > 0) && (
                <>
                  <span className="opacity-30">|</span>
                  <span className={isNightTheme ? 'text-emerald-300' : 'text-[#245e3e]'}>
                    防禦加固 {combatStats.fortifyPct}%
                    {(fortifyActive || (combatStats.armedMines ?? 0) > 0) &&
                      ` · 地雷 ${combatStats.armedMines ?? 0}/${combatStats.totalMines ?? 18}`}
                  </span>
                </>
              )}
              <span className="opacity-30">|</span>
              <span className={isNightTheme ? 'text-emerald-300 font-semibold' : 'text-[#1c6b42] font-semibold'}>
                戰地救治 {combatStats.hospitalRescues}
              </span>
              <span className="opacity-30">|</span>
              <span className={isNightTheme ? 'text-indigo-300 font-semibold' : 'text-[#152f66] font-semibold'}>
                警察連 {combatStats.policeAlive}/36
                {policeGarrisonNanjing ? '·駐南京' : ''}
                {!policeFireAllowed ? '（停火）' : ''}
              </span>
              <span className="opacity-30">|</span>
              <span className={isNightTheme ? 'text-orange-300 font-semibold' : 'text-[#9e2b14] font-semibold'}>
                敵坦克 {combatStats.enemyTanksAlive}/9
                {enemyTanksAttack ? '（進攻）' : ''}
              </span>
              <span className="opacity-30">|</span>
              <span className={isNightTheme ? 'text-rose-300 font-semibold' : 'text-[#8c1d19] font-semibold'}>
                軸心精銳 {combatStats.ijaAlive}/66
                {ijaAttack ? '（進攻）' : ''}
              </span>
              <span className="opacity-30">|</span>
              <span className={isNightTheme ? 'text-red-300 font-semibold' : 'text-[#8c1d19] font-semibold'}>
                敵海空 {combatStats.enemyShipsAlive ?? 5}艦·{combatStats.enemyPlanesActive ?? 6}機
                {enemyAirAttack || enemyNavyAttack ? '（襲擊）' : ''}
              </span>
              <span className="opacity-30">|</span>
              <span
                className={
                  (combatStats.southCityIntegrityPct ?? 100) < 50
                    ? isNightTheme
                      ? 'text-amber-300 font-semibold'
                      : 'text-[#8f3808] font-semibold'
                    : isNightTheme
                      ? 'text-stone-300'
                      : 'text-[#5a4e42]'
                }
              >
                南關小城 {combatStats.southCityIntegrityPct ?? 100}%
                {(combatStats.southCityIntegrityPct ?? 100) < 25
                  ? '（廢墟）'
                  : (combatStats.southCityIntegrityPct ?? 100) < 50
                    ? '（殘破）'
                    : (combatStats.southCityIntegrityPct ?? 100) < 85
                      ? '（受創）'
                      : ''}
              </span>
              {(sentryDefense ||
                enemyOrder !== 'standby' ||
                enemyArtilleryActive ||
                enemyTanksAttack ||
                ijaAttack ||
                enemyAirAttack ||
                enemyNavyAttack ||
                combatStats.damagedBuildings > 0 ||
                combatStats.enemyKills > 0 ||
                combatStats.friendlyLosses > 0 ||
                friendlyContinuousSpawn ||
                armyControlActive ||
                combatStats.regularsAlive > 172) && (
                <>
                  <span className="opacity-30">|</span>
                  <span className={isNightTheme ? 'text-rose-400 font-semibold' : 'text-rose-700 font-semibold'}>
                    擊斃 {combatStats.enemyKills}
                  </span>
                  <span className="opacity-30">|</span>
                  <span>
                    同盟軍 {combatStats.regularsAlive}/
                    {friendlyContinuousSpawn || armyOrder === 'surge' || combatStats.regularsAlive > 172
                      ? 220
                      : 172}
                    {!armyFireAllowed ? '（停火）' : ''}
                  </span>
                  <span className="hidden md:inline opacity-30">|</span>
                  <span className="hidden md:inline">敵存 {combatStats.enemiesAlive}</span>
                </>
              )}
              {(combatStats.damagedBuildings > 0 || enemyArtilleryActive) && (
                <>
                  <span className="opacity-30">|</span>
                  <span
                    className={
                      combatStats.damagedBuildings > 0
                        ? isNightTheme
                          ? 'text-amber-300 font-semibold'
                          : 'text-[#b83214] font-semibold'
                        : isNightTheme
                          ? 'text-emerald-300'
                          : 'text-[#245e3e]'
                    }
                  >
                    院舍 {combatStats.buildingIntegrityPct}%
                    {combatStats.repairingActive ? ' · 搶修中' : ''}
                  </span>
                </>
              )}
              <span className="opacity-30">|</span>
              <span
                className={
                  isNightTheme
                    ? 'text-amber-300 font-semibold'
                    : 'text-[#8c5a12] font-semibold'
                }
              >
                軍糧 {grainStock}斤 · 農田{' '}
                {farmlandStatus.isHarvesting ? '收割中' : `${farmlandStatus.cropGrowthPct}%`}
              </span>
              <span className="opacity-30">|</span>
              <span
                className={
                  isNightTheme
                    ? 'text-amber-200 font-semibold'
                    : 'text-[#7a3306] font-semibold'
                }
              >
                第 {defenseDays} 天 · {honorEvaluation.highestTitle} ({honorEvaluation.unlockedMedals.length}/{HONOR_MEDALS.length}章)
              </span>
            </div>

            <div
              className={`flex items-center gap-1 rounded-lg border px-1.5 py-1 ${surfaceClass}`}
              role="group"
              aria-label="離線匯出與打包"
            >
              <button
                type="button"
                onClick={() => void handleDownloadHtmlZip()}
                disabled={downloadingHtmlZip}
                title="一鍵下載壓縮包 Siheyuan3D_HTML.zip，內僅含單一檔案 Siheyuan3D.html，解壓縮後雙擊即可離線遊玩"
                className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60 ${
                  isNightTheme
                    ? 'border-indigo-300/35 bg-indigo-400/14 text-indigo-200 hover:bg-indigo-400/22'
                    : 'border-[#334155]/30 bg-[#334155]/10 text-[#1e293b] hover:bg-[#334155]/16'
                }`}
              >
                <Download className="h-3.5 w-3.5" />
                <span>{downloadingHtmlZip ? '打包中...' : 'HTML 壓縮包'}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadHtml}
                disabled={downloadingHtml}
                title="一鍵直接下載離線獨立網頁檔 Siheyuan3D.html，點擊即可離線執行完整 3D 場景"
                className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60 ${
                  isNightTheme
                    ? 'border-white/15 bg-white/8 text-[#f3efe7] hover:bg-white/14'
                    : 'border-[#1e1d1a]/20 bg-[#1e1d1a]/6 text-[#1e1d1a] hover:bg-[#1e1d1a]/12'
                }`}
              >
                <Download className="h-3.5 w-3.5" />
                <span>{downloadingHtml ? '下載中...' : '下載 HTML'}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadExeKit}
                disabled={downloadingExe}
                title="一鍵直接下載 Windows 可執行檔 Siheyuan3D.exe，雙擊即可啟動完整 3D 場景"
                className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60 ${
                  isNightTheme
                    ? 'border-amber-300/35 bg-amber-400/14 text-amber-200 hover:bg-amber-400/22'
                    : 'border-[#8f2617]/30 bg-[#8f2617]/10 text-[#8f2617] hover:bg-[#8f2617]/16'
                }`}
              >
                <Package className="h-3.5 w-3.5" />
                <span>{downloadingExe ? '下載中...' : '下載 EXE'}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadApkKit}
                disabled={downloadingApk}
                title="手機一鍵直接下載已簽章安裝檔 Siheyuan3D.apk"
                className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60 ${
                  isNightTheme
                    ? 'border-emerald-300/35 bg-emerald-400/14 text-emerald-200 hover:bg-emerald-400/22'
                    : 'border-[#245e3e]/30 bg-[#245e3e]/10 text-[#1d4d32] hover:bg-[#245e3e]/16'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span>{downloadingApk ? '下載中...' : '下載 APK'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleDownloadPy()}
                disabled={downloadingPy}
                title="一鍵下載單檔離線 Python 桌面啟動腳本 Siheyuan3D.py"
                className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60 ${
                  isNightTheme
                    ? 'border-sky-300/35 bg-sky-400/14 text-sky-200 hover:bg-sky-400/22'
                    : 'border-[#1d4e89]/30 bg-[#1d4e89]/10 text-[#1d4e89] hover:bg-[#1d4e89]/16'
                }`}
              >
                <Terminal className="h-3.5 w-3.5" />
                <span>{downloadingPy ? '下載中...' : '下載 PY'}</span>
              </button>
            </div>

            <GoogleAuthControl
              isNightTheme={isNightTheme}
              enemyKills={combatStats.enemyKills}
              hospitalRescues={combatStats.hospitalRescues}
              nanjingPct={combatStats.nanjingPct}
              armyOrder={armyOrder}
              onRecordSaved={(kills, pct) => {
                pushIntel(
                  'redeploy',
                  '雲端指揮官戰績已存檔',
                  `已同步最高戰果至您的 Google 帳號（最高擊斃 ${kills} 敵 · 南京築城 ${pct}%）。`,
                );
              }}
            />

            <button
              type="button"
              onClick={() => {
                setRayTracingMode((prev) => {
                  const idx = RAY_TRACING_MODE_CYCLE.indexOf(prev);
                  const next = RAY_TRACING_MODE_CYCLE[(idx + 1) % RAY_TRACING_MODE_CYCLE.length];
                  if (next !== 'off') {
                    setFsrMode('off');
                    setDlss5Mode('off');
                  }
                  return next;
                });
                audioRef.current?.playUiClick();
              }}
              title="切換光柵硬算即時光線追蹤（SSR 螢幕空間反射＋多光線 SSGI 全局光照＋RTAO 遮蔽＋接觸陰影）"
              className={`font-mono-tech text-xs font-semibold tracking-wide px-2.5 py-1 rounded-md border transition-colors duration-200 cursor-pointer flex items-center gap-1 ${
                rayTracingMode !== 'off'
                  ? isNightTheme
                    ? 'bg-sky-500/22 border-sky-400/60 text-sky-200 hover:bg-sky-500/32'
                    : 'bg-sky-700/15 border-sky-700/45 text-sky-950 hover:bg-sky-700/24'
                  : isNightTheme
                    ? 'bg-[#13161f]/88 border-white/15 text-slate-300 hover:text-white'
                    : 'bg-[#f7f4ec]/90 border-[#1e1d1a]/15 text-[#4e4b45] hover:text-[#1e1d1a]'
              }`}
            >
              <Sun className="h-3 w-3" />
              <span>{RAY_TRACING_LABEL_MAP[rayTracingMode]}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setFsrMode((prev) => {
                  const idx = FSR_MODE_CYCLE.indexOf(prev);
                  const next = FSR_MODE_CYCLE[(idx + 1) % FSR_MODE_CYCLE.length];
                  if (next !== 'off') {
                    setDlss5Mode('off');
                    setRayTracingMode('off');
                  }
                  return next;
                });
                audioRef.current?.playUiClick();
              }}
              title="切換 AMD FidelityFX Super Resolution (FSR 1.0) 超解析度模式"
              className={`font-mono-tech text-xs font-semibold tracking-wide px-2.5 py-1 rounded-md border transition-colors duration-200 cursor-pointer flex items-center gap-1 ${
                fsrMode !== 'off'
                  ? isNightTheme
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/30'
                    : 'bg-emerald-700/15 border-emerald-700/40 text-emerald-900 hover:bg-emerald-700/25'
                  : isNightTheme
                    ? 'bg-[#13161f]/88 border-white/15 text-slate-300 hover:text-white'
                    : 'bg-[#f7f4ec]/90 border-[#1e1d1a]/15 text-[#4e4b45] hover:text-[#1e1d1a]'
              }`}
            >
              <Zap className="h-3 w-3" />
              <span>{FSR_LABEL_MAP[fsrMode]}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setDlss5Mode((prev) => {
                  const idx = DLSS5_MODE_CYCLE.indexOf(prev);
                  const next = DLSS5_MODE_CYCLE[(idx + 1) % DLSS5_MODE_CYCLE.length];
                  if (next !== 'off') {
                    setFsrMode('off');
                    setRayTracingMode('off');
                  }
                  return next;
                });
                audioRef.current?.playUiClick();
              }}
              title="切換 DLSS 5 神經渲染（時域超解析度＋神經全局光照＋微紋理與光影重構）"
              className={`font-mono-tech text-xs font-semibold tracking-wide px-2.5 py-1 rounded-md border transition-colors duration-200 cursor-pointer flex items-center gap-1 ${
                dlss5Mode !== 'off'
                  ? isNightTheme
                    ? 'bg-lime-500/22 border-lime-400/60 text-lime-200 hover:bg-lime-500/32'
                    : 'bg-lime-700/16 border-lime-700/45 text-lime-950 hover:bg-lime-700/25'
                  : isNightTheme
                    ? 'bg-[#13161f]/88 border-white/15 text-slate-300 hover:text-white'
                    : 'bg-[#f7f4ec]/90 border-[#1e1d1a]/15 text-[#4e4b45] hover:text-[#1e1d1a]'
              }`}
            >
              <Sparkles className="h-3 w-3" />
              <span>{DLSS5_LABEL_MAP[dlss5Mode]}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setCpuTuneMode((prev) => {
                  const idx = CPU_TUNE_MODE_CYCLE.indexOf(prev);
                  return CPU_TUNE_MODE_CYCLE[(idx + 1) % CPU_TUNE_MODE_CYCLE.length];
                });
                audioRef.current?.playUiClick();
              }}
              title={
                cpuTelemetry
                  ? `處理器：${cpuTelemetry.cpuModelLabel} | 顯示卡：${cpuTelemetry.gpuAdapterLabel} | 架構：${cpuTelemetry.architecture} (${cpuTelemetry.threads}T · ${cpuTelemetry.memoryGb}GB) | 算力評分：${cpuTelemetry.benchmarkScore} | 負載：${cpuTelemetry.cpuLoadPct}% · ${cpuTelemetry.frameMs}ms | DPR倍率：${cpuTelemetry.renderScale}`
                  : '切換自動偵測 CPU 型號降壓與超頻模式'
              }
              className={`font-mono-tech text-xs font-semibold tracking-wide px-2.5 py-1 rounded-md border transition-colors duration-200 cursor-pointer flex items-center gap-1 ${
                cpuTuneMode !== 'off'
                  ? isNightTheme
                    ? 'bg-amber-500/20 border-amber-400/55 text-amber-200 hover:bg-amber-500/30'
                    : 'bg-amber-700/14 border-amber-800/40 text-amber-950 hover:bg-amber-700/22'
                  : isNightTheme
                    ? 'bg-[#13161f]/88 border-white/15 text-slate-300 hover:text-white'
                    : 'bg-[#f7f4ec]/90 border-[#1e1d1a]/15 text-[#4e4b45] hover:text-[#1e1d1a]'
              }`}
            >
              <Cpu className="h-3 w-3" />
              <span>
                {cpuTelemetry
                  ? cpuTuneMode === 'auto'
                    ? `CPU 自動 ${cpuTelemetry.undervoltMv}mV · ${cpuTelemetry.clockPct}%`
                    : cpuTuneMode === 'turbo'
                      ? `CPU 超頻 ${cpuTelemetry.clockPct}%`
                      : cpuTuneMode === 'undervolt'
                        ? `CPU 降壓 ${cpuTelemetry.undervoltMv}mV`
                        : CPU_TUNE_LABEL_MAP[cpuTuneMode]
                  : CPU_TUNE_LABEL_MAP[cpuTuneMode]}
              </span>
            </button>

            <div
              aria-label="即時畫面幀率"
              className={`font-mono-tech text-xs font-medium tracking-wider tabular-nums px-2.5 py-1 rounded-md border transition-colors duration-300 ${
                isNightTheme
                  ? 'bg-[#13161f]/88 border-white/12 text-emerald-300'
                  : 'bg-[#f7f4ec]/90 border-[#1e1d1a]/12 text-[#1e1d1a]'
              }`}
            >
              {fps} FPS
            </div>
          </div>
        </header>
      )}

      {/* Collapsible Left-Edge Military Intelligence Center Sidebar */}
      <MilitaryIntelSidebar
        open={intelDrawerOpen}
        onToggleOpen={handleToggleIntelDrawer}
        unreadCount={intelUnread}
        reports={intelReports}
        onClearReports={handleClearIntelReports}
        onJumpCamera={handleSelectCameraPreset}
        isNightTheme={isNightTheme}
        surfaceClass={surfaceClass}
        mutedTextClass={mutedTextClass}
        segWrapClass={segWrapClass}
        combatStats={combatStats}
        sentryDefense={sentryDefense}
        enemyOrder={enemyOrder}
        enemyTanksAttack={enemyTanksAttack}
        ijaAttack={ijaAttack}
        enemyAirAttack={enemyAirAttack}
        enemyNavyAttack={enemyNavyAttack}
        enemyArtilleryActive={enemyArtilleryActive}
        armyOrder={armyOrder}
        armyControlActive={armyControlActive}
        grainStock={grainStock}
        farmlandStatus={farmlandStatus}
        honorEvaluation={honorEvaluation}
        defenseDays={defenseDays}
        dayProgressSec={dayProgressSec}
        newMedalsCount={newMedalsCount}
        onHonorsViewed={() => setNewMedalsCount(0)}
        compact={isCompactUi}
      />

      {/* Collapsible Right-Edge Camera Preset Window (Draggable when open) */}
      {!cameraDrawerOpen ? (
        <aside
          aria-label="鏡頭視角側欄收合標籤"
          className="pointer-events-none fixed right-0 top-1/2 -translate-y-1/2 z-20 flex items-center"
        >
          <button
            type="button"
            onClick={() => {
              setCameraDrawerOpen(true);
              audioRef.current?.playUiClick();
            }}
            aria-expanded={false}
            title="拉開鏡頭視角視窗"
            className={`pointer-events-auto flex flex-col items-center justify-center rounded-l-xl border border-r-0 font-medium transition-colors cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-amber-500 ${
              isCompactUi
                ? 'w-6 gap-1 px-0.5 py-2 text-[10px] rounded-l-lg'
                : 'w-9 gap-1.5 px-1.5 py-3 text-xs'
            } ${surfaceClass}`}
          >
            <Camera className="h-3.5 w-3.5 shrink-0" />
            <span className="[writing-mode:vertical-rl] tracking-[0.2em] leading-none">視角</span>
            <ChevronLeft className="h-3.5 w-3.5 shrink-0 opacity-75" />
          </button>
        </aside>
      ) : (
        <DraggablePanel
          ariaLabel="鏡頭視角導覽視窗"
          className={`fixed flex flex-col border rounded-xl ${
            isCompactUi
              ? 'right-2 top-11 w-[min(220px,calc(100vw-1rem))] max-h-[48dvh] px-2 py-2'
              : 'right-4 top-24 w-[236px] max-h-[72vh] px-2.5 py-2.5'
          } ${surfaceClass}`}
        >
          <div
            title="按住拖曳視窗位置，雙擊標題欄還原預設位置"
            className={`flex items-center justify-between ${
              minimizedPanels.camera
                ? ''
                : `border-b ${isCompactUi ? 'pb-1.5 mb-1.5' : 'pb-2 mb-2'} ${
                    isNightTheme ? 'border-white/10' : 'border-[#1e1d1a]/10'
                  }`
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <GripHorizontal className={`h-3.5 w-3.5 shrink-0 opacity-55 ${mutedTextClass}`} />
              <Camera className={`h-3.5 w-3.5 shrink-0 ${mutedTextClass}`} />
              <span className={`${isCompactUi ? 'text-[11px]' : 'text-xs'} font-semibold tracking-wide truncate`}>
                鏡頭視角導覽
              </span>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => togglePanelMinimized('camera')}
                aria-label={minimizedPanels.camera ? '展開鏡頭視角視窗' : '縮小鏡頭視角視窗'}
                title={minimizedPanels.camera ? '展開視窗' : '縮小視窗'}
                className={`rounded p-1 transition-colors cursor-pointer ${
                  isNightTheme
                    ? 'text-[#a3a8b5] hover:bg-white/10 hover:text-[#f3efe7]'
                    : 'text-[#5c574f] hover:bg-[#1e1d1a]/8 hover:text-[#1e1d1a]'
                }`}
              >
                {minimizedPanels.camera ? (
                  <Maximize2 className="h-3.5 w-3.5" />
                ) : (
                  <Minimize2 className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCameraDrawerOpen(false);
                  audioRef.current?.playUiClick();
                }}
                className={`flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  isNightTheme
                    ? 'text-[#a3a8b5] hover:bg-white/10 hover:text-[#f3efe7]'
                    : 'text-[#5c574f] hover:bg-[#1e1d1a]/8 hover:text-[#1e1d1a]'
                }`}
              >
                <span>收合</span>
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
          </div>

          {!minimizedPanels.camera && (
            <div data-no-drag="true" className="grid grid-cols-2 gap-1 overflow-y-auto pr-0.5 cursor-default">
              {CAMERA_PRESETS.map((preset) => {
                const isActive = activePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectCameraPreset(preset.id)}
                    className={`rounded-md text-left font-medium whitespace-nowrap truncate transition-colors cursor-pointer ${
                      isCompactUi ? 'px-1.5 py-1 text-[11px]' : 'px-2 py-1.5 text-xs'
                    } ${
                      isActive
                        ? isNightTheme
                          ? 'bg-[#2a3142] text-amber-200 font-semibold'
                          : 'bg-[#1e1d1a] text-[#f7f4ec] font-semibold'
                        : isNightTheme
                          ? 'text-[#b2b8c7] hover:bg-white/10 hover:text-[#f3efe7]'
                          : 'text-[#4e4a43] hover:bg-[#1e1d1a]/8 hover:text-[#1e1d1a]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          )}
        </DraggablePanel>
      )}

      {/* Collapsible Bottom Control Dock (Centered cleanly, zero viewport overflow) */}
      <div
        className={`fixed inset-x-0 mx-auto z-20 transition-transform duration-300 ease-out ${
          isCompactUi
            ? 'bottom-[max(6px,env(safe-area-inset-bottom))] w-[calc(100vw-12px)] max-w-[100vw] px-0.5'
            : `bottom-3 w-fit max-w-[min(1240px,96vw)] px-1 ${
                dockCollapsed ? 'translate-y-[calc(100%-26px)]' : 'translate-y-0'
              }`
        }`}
      >
        {/* Collapse / Expand Tab (plus compact quick-actions on mobile when collapsed) */}
        <div className="flex items-center justify-center gap-1">
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className={`flex items-center gap-1 rounded-t-lg border font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500 ${
              isCompactUi
                ? `px-2.5 py-1 text-[11px] ${dockCollapsed ? 'rounded-lg' : 'border-b-0'}`
                : 'px-3.5 py-1 text-xs border-b-0'
            } ${surfaceClass}`}
            aria-expanded={!dockCollapsed}
            title="切換控制列 (快速鍵 H)"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" />
                <span>{isCompactUi ? '控制台' : '展開控制列'}</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" />
                <span>收起</span>
              </>
            )}
          </button>

          {isCompactUi && dockCollapsed && (
            <>
              <button
                type="button"
                onClick={handleToggleResistInvasion}
                aria-pressed={sentryDefense}
                className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  sentryDefense
                    ? isNightTheme
                      ? 'border-rose-400/60 bg-rose-500/28 text-rose-200'
                      : 'border-[#9e2622]/50 bg-[#b82d28]/20 text-[#8c1d19]'
                    : surfaceClass
                }`}
              >
                <ShieldAlert className="h-3 w-3" />
                <span>{sentryDefense ? '禦敵中' : '禦敵'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setChiangControlActive((v) => {
                    const next = !v;
                    if (next) {
                      setArmyControlActive(false);
                      setPoliceControlActive(false);
                      setDeployMode(false);
                      setEnemyAimMode(false);
                      setMortarAimMode(false);
                      setMinimizedPanels((prev) => ({ ...prev, chiang: false }));
                      audioRef.current?.playArmyCommand('chiang_rally');
                    } else {
                      audioRef.current?.playUiClick();
                    }
                    return next;
                  });
                }}
                aria-pressed={chiangControlActive}
                className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  chiangControlActive
                    ? 'border-[#1d4e89] bg-[#1d4e89] text-white'
                    : surfaceClass
                }`}
              >
                <UserCheck className="h-3 w-3" />
                <span>{chiangControlActive ? '退出蔣' : '控蔣'}</span>
              </button>
              <button
                type="button"
                onClick={() => setPerformanceMode((v) => !v)}
                aria-pressed={performanceMode}
                className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  performanceMode
                    ? isNightTheme
                      ? 'border-emerald-400/50 bg-emerald-500/24 text-emerald-200'
                      : 'border-[#2f5d46]/45 bg-[#2f5d46]/18 text-[#244a37]'
                    : surfaceClass
                }`}
              >
                <Gauge className="h-3 w-3" />
                <span>{performanceMode ? '極速開' : '極速'}</span>
              </button>
            </>
          )}
        </div>

        {/* Main Dock Panel */}
        {(!isCompactUi || !dockCollapsed) && (
        <section
          aria-label="四合院場景控制面板"
          className={`w-full rounded-xl border transition-colors duration-200 ${
            isCompactUi ? 'px-2 py-1.5 [&_button]:text-[11px]' : 'px-3 py-2'
          } ${surfaceClass}`}
        >
          <div className="mb-1.5 flex items-center justify-between gap-1 overflow-x-auto no-scrollbar pb-0.5">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'main', label: '主力指揮' },
                  { id: 'army', label: '我軍・蔣・警' },
                  { id: 'enemy', label: '敵軍戰術' },
                  { id: 'defense', label: '城防・空軍' },
                  { id: 'scene', label: '天氣場景' },
                  { id: 'all', label: '全部展開' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setDockTab(tab.id);
                    audioRef.current?.playUiClick();
                  }}
                  className={`rounded-md px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    dockTab === tab.id
                      ? isNightTheme
                        ? 'bg-[#2a3142] text-amber-300'
                        : 'bg-[#1e1d1a] text-[#f7f4ec]'
                      : `${mutedTextClass} hover:opacity-90`
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div
            className={
              isCompactUi
                ? 'flex flex-nowrap items-center justify-start gap-1.5 overflow-x-auto no-scrollbar pb-0.5'
                : 'flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5'
            }
          >
            {/* Zone 1: Day / Dusk / Night Switcher + Smooth Time Slider */}
            {(dockTab === 'main' || dockTab === 'all' || dockTab === 'scene') && (
            <div className={isCompactUi ? 'flex flex-nowrap items-center gap-1.5 shrink-0' : 'flex flex-wrap items-center justify-center gap-2'}>
              <div
                className={`flex items-center gap-0.5 rounded-lg p-0.5 ${segWrapClass}`}
                role="group"
                aria-label="日夜模式切換"
              >
                <button
                  type="button"
                  onClick={() => handleSelectTimePreset('day')}
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    activeTimePreset === 'day'
                      ? isNightTheme
                        ? 'bg-[#2a3142] text-amber-300'
                        : 'bg-white text-[#9c4221] shadow-xs'
                      : `${mutedTextClass} hover:opacity-85`
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  <span>白天</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectTimePreset('dusk')}
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    activeTimePreset === 'dusk'
                      ? isNightTheme
                        ? 'bg-[#2a3142] text-amber-300'
                        : 'bg-white text-[#9c4221] shadow-xs'
                      : `${mutedTextClass} hover:opacity-85`
                  }`}
                >
                  <Sunset className="h-3.5 w-3.5" />
                  <span>黃昏</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectTimePreset('night')}
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    activeTimePreset === 'night'
                      ? 'bg-[#2b395c] text-amber-200'
                      : `${mutedTextClass} hover:opacity-85`
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" />
                  <span>夜晚</span>
                </button>
              </div>

              <div className="hidden sm:flex items-center gap-1.5">
                <label
                  htmlFor="time-slider"
                  className={`text-xs whitespace-nowrap ${mutedTextClass}`}
                >
                  光影
                </label>
                <input
                  id="time-slider"
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={timeTarget}
                  onChange={(e) => setTimeTarget(parseFloat(e.target.value))}
                  aria-label="日夜連續光影滑桿"
                  className={`siheyuan-slider w-20 ${
                    isNightTheme
                      ? 'text-amber-300 [&::-webkit-slider-runnable-track]:bg-white/20 [&::-webkit-slider-thumb]:bg-[#13161f]'
                      : 'text-[#a33b27] [&::-webkit-slider-runnable-track]:bg-[#1e1d1a]/20 [&::-webkit-slider-thumb]:bg-[#f7f4ec]'
                  }`}
                />
              </div>
            </div>
            )}

            {(dockTab === 'main' || dockTab === 'all' || dockTab === 'scene') && (
              <div className="hidden xl:block h-5 w-px" aria-hidden="true" />
            )}

            {/* Zone 3: Weather (Rain Only), Defense, Regular Army & Command Controls */}
            <div
              className={
                isCompactUi
                  ? 'flex flex-nowrap items-center gap-1.5 shrink-0'
                  : 'flex flex-wrap items-center justify-center gap-1.5 max-w-full'
              }
            >
              {(dockTab === 'main' || dockTab === 'all' || dockTab === 'scene') && (
              <>
              <button
                type="button"
                onClick={() =>
                  setRaining((v) => {
                    const next = !v;
                    if (next) setTyphoon(false);
                    return next;
                  })
                }
                aria-pressed={raining}
                title="切換下雨天氣 (快速鍵 R)"
                className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  raining
                    ? isNightTheme
                      ? 'border-sky-400/50 bg-sky-500/22 text-sky-200'
                      : 'border-[#2b5b84]/40 bg-[#2b5b84]/14 text-[#1e466b]'
                    : isNightTheme
                      ? 'border-white/10 text-[#8e95a5] hover:text-[#f3efe7]'
                      : 'border-[#1e1d1a]/12 text-[#66625a] hover:text-[#1e1d1a]'
                }`}
              >
                <CloudRain className="h-3.5 w-3.5" />
                <span>下雨</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setTyphoon((v) => {
                    const next = !v;
                    if (next) setRaining(false);
                    return next;
                  });
                  audioRef.current?.playUiClick();
                }}
                aria-pressed={typhoon}
                title="切換狂風暴雨颱風氣候：強陣風吹翻旗幟與林木、斜打驟雨、飛葉狂舞、海水巨浪拍岸、閃電雷鳴 (快速鍵 Y)"
                className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  typhoon
                    ? isNightTheme
                      ? 'border-cyan-400/65 bg-cyan-500/28 text-cyan-100 font-semibold'
                      : 'border-[#0f5266]/55 bg-[#0f5266]/18 text-[#0b3e4f] font-semibold'
                    : isNightTheme
                      ? 'border-white/10 text-[#8e95a5] hover:text-[#f3efe7]'
                      : 'border-[#1e1d1a]/12 text-[#66625a] hover:text-[#1e1d1a]'
                }`}
              >
                <Wind className="h-3.5 w-3.5" />
                <span>颱風</span>
              </button>
              </>
              )}

              {(dockTab === 'main' || dockTab === 'all' || dockTab === 'scene') && (
              <button
                type="button"
                onClick={() => {
                  setFarmlandHarvestNonce((n) => n + 1);
                  audioRef.current?.playUiClick();
                }}
                title="催熟並動員農夫立刻揮鐮收割南面農田稻麥（入庫軍糧、補滿官兵士氣與體力）"
                className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  farmlandStatus.isHarvesting
                    ? isNightTheme
                      ? 'border-amber-400/60 bg-amber-500/25 text-amber-200 font-semibold'
                      : 'border-[#9e6412]/50 bg-[#c98416]/18 text-[#784809] font-semibold'
                    : isNightTheme
                      ? 'border-amber-400/30 text-amber-200/90 hover:bg-amber-500/18'
                      : 'border-[#9e6412]/25 text-[#784809] hover:bg-[#c98416]/12'
                }`}
              >
                <Wheat className="h-3.5 w-3.5" />
                <span>
                  {farmlandStatus.isHarvesting
                    ? '農田收割中'
                    : `農田搶收 ${farmlandStatus.cropGrowthPct}%`}
                </span>
              </button>
              )}

              {(dockTab === 'main' || dockTab === 'all' || dockTab === 'army' || dockTab === 'enemy') && (
              <button
                type="button"
                onClick={handleToggleResistInvasion}
                aria-pressed={sentryDefense}
                title="全面切換敵軍陸海空（野戰砲、軸心坦克連、軸心精銳、敵方空軍與海軍艦隊）入侵總攻與我軍哨塔、正規軍、工農軍、八路軍及新四軍抵抗反擊 (快速鍵 G)"
                className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  sentryDefense
                    ? isNightTheme
                      ? 'border-rose-400/60 bg-rose-500/24 text-rose-200'
                      : 'border-[#9e2622]/45 bg-[#b82d28]/15 text-[#8c1d19]'
                    : isNightTheme
                      ? 'border-white/10 text-[#8e95a5] hover:text-[#f3efe7]'
                      : 'border-[#1e1d1a]/12 text-[#66625a] hover:text-[#1e1d1a]'
                }`}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                <span>{sentryDefense ? '全面禦敵中' : '抵抗入侵'}</span>
              </button>
              )}

              {/* Regular Army Command Controls */}
              {(dockTab === 'main' || dockTab === 'all' || dockTab === 'army') && (
              <div
                className={`flex items-center gap-0.5 rounded-lg p-0.5 shrink-0 ${segWrapClass}`}
                role="group"
                aria-label="正規軍指令"
              >
                <span className={`flex items-center gap-1 px-1.5 text-xs font-medium whitespace-nowrap ${mutedTextClass}`}>
                  <Swords className="h-3 w-3" />
                  <span>正規軍</span>
                </span>
                {(
                  dockTab === 'main'
                    ? ([
                        { id: 'patrol', label: '巡邏' },
                        { id: 'hold', label: '守備' },
                        { id: 'nanjing', label: '進南京城' },
                        { id: 'charge', label: '出擊' },
                      ] as const)
                    : ([
                        { id: 'patrol', label: '巡邏' },
                        { id: 'drill', label: '操演' },
                        { id: 'hold', label: '守備' },
                        { id: 'nanjing', label: '進南京城' },
                        { id: 'charge', label: '出擊' },
                      ] as const)
                ).map((cmd) => (
                  <button
                    key={cmd.id}
                    type="button"
                    onClick={() => handleIssueArmyOrder(cmd.id)}
                    className={`rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      !armyControlActive && !mealTimeActive && !barracksRestActive && armyOrder === cmd.id
                        ? cmd.id === 'nanjing'
                          ? isNightTheme
                            ? 'bg-amber-500/40 text-amber-100 font-semibold'
                            : 'bg-[#8f3808] text-white shadow-xs font-semibold'
                          : isNightTheme
                            ? 'bg-[#2a3142] text-amber-300'
                            : 'bg-white text-[#8f2617] shadow-xs'
                        : `${mutedTextClass} hover:opacity-85`
                    }`}
                  >
                    {cmd.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setMealTimeActive((v) => {
                      const next = !v;
                      if (next) {
                        setBarracksRestActive(false);
                        setArmyControlActive(false);
                        setNanjingBuildActive(true);
                        setNanjingGateOpen(true);
                        pushIntel(
                          'redeploy',
                          '總司令部露天伙房開飯 · 官兵狼狽用膳',
                          '南京總司令部旁三位伙房廚師在雙灶台熱鬧顛鍋、剁菜、舀湯烹煮飯菜，各部士官兵全數於露天簡陋小棚下蹲坐領食飯菜。',
                          'fieldMess',
                        );
                        audioRef.current?.playArmyCommand('nanjing');
                      } else {
                        audioRef.current?.playUiClick();
                      }
                      return next;
                    });
                  }}
                  aria-pressed={mealTimeActive}
                  title="開飯吃飯：士官兵全數前往總司令部旁露天簡陋小棚下狼狽捧碗蹲坐吃飯菜"
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    mealTimeActive
                      ? isNightTheme
                        ? 'bg-amber-600/45 text-amber-100 font-semibold'
                        : 'bg-[#94561b] text-white font-semibold shadow-xs'
                      : isNightTheme
                        ? 'text-amber-200/90 hover:bg-white/10'
                        : 'text-[#6e3f12] hover:bg-black/8'
                  }`}
                >
                  <Utensils className="h-3 w-3" />
                  <span>{mealTimeActive ? '開飯中' : '吃飯'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBarracksRestActive((v) => {
                      const next = !v;
                      if (next) {
                        setMealTimeActive(false);
                        setArmyControlActive(false);
                        setNanjingBuildActive(true);
                        setNanjingGateOpen(true);
                        pushIntel(
                          'redeploy',
                          '營房休息戒備 · 警衛亭值勤警察上崗',
                          '大部士兵卸槍返回四棟磚瓦營房木床與廊下長凳休憩養精蓄銳，保留少數哨兵於門崗警戒，專職警衛亭警察同步進入營區警衛亭值守。',
                          'guardBooth',
                        );
                        audioRef.current?.playArmyCommand('nanjing');
                      } else {
                        audioRef.current?.playUiClick();
                      }
                      return next;
                    });
                  }}
                  aria-pressed={barracksRestActive}
                  title="回房休息：大部士兵回四棟營房睡木床／廊下休息，保留少數哨兵警戒，並派警察進駐營區警衛亭警戒"
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    barracksRestActive
                      ? isNightTheme
                        ? 'bg-teal-600/45 text-teal-100 font-semibold'
                        : 'bg-[#1c5d58] text-white font-semibold shadow-xs'
                      : isNightTheme
                        ? 'text-teal-200/90 hover:bg-white/10'
                        : 'text-[#184c48] hover:bg-black/8'
                  }`}
                >
                  <BedDouble className="h-3 w-3" />
                  <span>{barracksRestActive ? '營房休息中' : '回房休息'}</span>
                </button>
                {(dockTab === 'all' || dockTab === 'army') && (
                <>
                <button
                  type="button"
                  onClick={() => {
                    setFriendlyContinuousSpawn((v) => {
                      const next = !v;
                      if (next) {
                        setFriendlySpawnNonce((n) => n + 1);
                        audioRef.current?.playArmyCommand('surge');
                      } else {
                        audioRef.current?.playUiClick();
                      }
                      return next;
                    });
                  }}
                  aria-pressed={friendlyContinuousSpawn}
                  title="瘋狂生兵／一直生兵：從南京國民革命軍總司令部持續訓練湧出滿編 220 名同盟國聯軍（國軍／美／英／蘇／自由法／韓／工農軍／八路軍／新四軍）（純粹增援集結，不會擅自開火攻擊）"
                  className={`rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    friendlyContinuousSpawn
                      ? isNightTheme
                        ? 'bg-sky-500/45 text-sky-100 font-semibold'
                        : 'bg-[#1d4e89] text-white font-semibold shadow-xs'
                      : isNightTheme
                        ? 'text-sky-300 hover:bg-white/10'
                        : 'text-[#163d6b] hover:bg-black/8'
                  }`}
                >
                  {friendlyContinuousSpawn ? '瘋狂生兵：開' : '瘋狂生兵'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setArmyFireAllowed((v) => !v);
                    audioRef.current?.playUiClick();
                  }}
                  aria-pressed={armyFireAllowed}
                  title="切換全體正規軍交戰狀態：停火待命（只集結移動不開火）或自由開火"
                  className={`rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    armyFireAllowed
                      ? isNightTheme
                        ? 'bg-rose-500/35 text-rose-200'
                        : 'bg-[#9e2622]/16 text-[#8c1d19]'
                      : isNightTheme
                        ? 'bg-emerald-500/25 text-emerald-200 font-semibold'
                        : 'bg-[#245e3e]/16 text-[#1a472e] font-semibold'
                  }`}
                >
                  {armyFireAllowed ? '開火' : '停火'}
                </button>
                </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setArmyControlActive((v) => {
                      const next = !v;
                      if (next) {
                        setMealTimeActive(false);
                        setBarracksRestActive(false);
                        setChiangControlActive(false);
                        setPoliceControlActive(false);
                        setDeployMode(false);
                        setEnemyAimMode(false);
                        setMortarAimMode(false);
                        setFriendlyArtAimMode(false);
                        audioRef.current?.playArmyCommand('rally');
                      } else {
                        audioRef.current?.playUiClick();
                      }
                      return next;
                    });
                  }}
                  aria-pressed={armyControlActive}
                  title="親自統率操控全體同盟軍士兵（中華民國／美國／英國／蘇聯／自由法國／韓國／工農軍／八路軍／新四軍，最多 220 名）：WASD／點擊地面全軍行軍、切換隊形、自由開火／停火與全軍齊射 (快速鍵 T)"
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    armyControlActive
                      ? isNightTheme
                        ? 'bg-sky-500/50 text-white font-semibold'
                        : 'bg-[#1d4e89] text-white font-semibold shadow-xs'
                      : isNightTheme
                        ? 'text-amber-200 hover:bg-white/10'
                        : 'text-[#163d6b] hover:bg-black/8'
                  }`}
                >
                  <Users className="h-3 w-3" />
                  <span>{armyControlActive ? '操控全軍中' : '操控全士兵'}</span>
                </button>
                {(dockTab === 'all' || dockTab === 'army') && (
                <>
                <button
                  type="button"
                  onClick={() => {
                    setMortarAimMode(false);
                    setEnemyAimMode(false);
                    setFriendlyArtAimMode(false);
                    setArmyControlActive(false);
                    setDeployMode((v) => !v);
                  }}
                  title="點選地圖指定正規軍調防集結位置"
                  className={`flex items-center gap-0.5 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    deployMode
                      ? isNightTheme
                        ? 'bg-rose-500/35 text-rose-100'
                        : 'bg-[#8f2617] text-white'
                      : `${mutedTextClass} hover:opacity-85`
                  }`}
                >
                  <MapPin className="h-3 w-3" />
                  <span>{deployMode ? '點地面' : '調防'}</span>
                </button>
                {rallyPoint && (
                  <button
                    type="button"
                    onClick={() => {
                      setRallyPoint(null);
                      setDeployMode(false);
                      audioRef.current?.playArmyCommand('patrol');
                    }}
                    title="正規軍返回大門營區"
                    className={`rounded-md px-1.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${mutedTextClass} hover:opacity-85`}
                  >
                    歸營
                  </button>
                )}
                </>
                )}
              </div>
              )}

              {/* Player-Controllable Enemy Invasion & Defense Commands */}
              {(dockTab === 'main' || dockTab === 'all' || dockTab === 'enemy') && (
              <>
              <div
                className={`flex items-center gap-0.5 rounded-lg p-0.5 shrink-0 ${segWrapClass}`}
                role="group"
                aria-label="敵軍入侵指揮"
              >
                <span className={`flex items-center gap-1 px-1.5 text-xs font-medium whitespace-nowrap ${isNightTheme ? 'text-rose-300' : 'text-[#8c1d19]'}`}>
                  <Zap className="h-3 w-3" />
                  <span>敵軍</span>
                </span>
                {(
                  [
                    { id: 'standby', label: '待命' },
                    { id: 'assault', label: '猛攻' },
                    { id: 'defense', label: '城防' },
                    { id: 'surge', label: '瘋狂生兵' },
                  ] as const
                ).map((cmd) => (
                  <button
                    key={cmd.id}
                    type="button"
                    onClick={() => handleIssueEnemyOrder(cmd.id)}
                    className={`rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      enemyOrder === cmd.id
                        ? isNightTheme
                          ? 'bg-rose-600/45 text-rose-100'
                          : 'bg-[#9e2622] text-white shadow-xs'
                        : `${mutedTextClass} hover:opacity-85`
                    }`}
                  >
                    {cmd.label}
                  </button>
                ))}
                {(dockTab === 'all' || dockTab === 'enemy') && (
                <>
                <button
                  type="button"
                  onClick={() => {
                    setDeployMode(false);
                    setMortarAimMode(false);
                    setEnemyAimMode((v) => !v);
                  }}
                  title="點擊地面指定敵軍進攻目標點"
                  className={`flex items-center gap-0.5 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    enemyAimMode
                      ? 'bg-[#b81d24] text-white'
                      : `${mutedTextClass} hover:opacity-85`
                  }`}
                >
                  <Crosshair className="h-3 w-3" />
                  <span>{enemyAimMode ? '點地面' : '點地進攻'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEnemyOrder((prev) => (prev === 'standby' ? 'surge' : prev));
                    setEnemySpawnNonce((n) => n + 1);
                    audioRef.current?.playUiClick();
                  }}
                  title="立即從對岸小城湧出滿編敵軍於城前集結（不會強迫開戰）"
                  className={`rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isNightTheme
                      ? 'text-amber-300 hover:bg-white/10'
                      : 'text-[#8f2617] hover:bg-black/8'
                  }`}
                >
                  立即生兵
                </button>
                {enemyTargetPoint && (
                  <button
                    type="button"
                    onClick={() => {
                      setEnemyTargetPoint(null);
                      setEnemyAimMode(false);
                    }}
                    title="取消敵軍指定進攻座標"
                    className={`rounded-md px-1.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${mutedTextClass} hover:opacity-85`}
                  >
                    撤回
                  </button>
                )}
                </>
                )}
              </div>
              </>
              )}

              {(dockTab === 'all' || dockTab === 'army') && (
              <button
                type="button"
                onClick={() => {
                  setMedicSurgeNonce((n) => n + 1);
                  audioRef.current?.playUiClick();
                }}
                title={`前線戰地醫院緊急出動：4 名衛生兵加速奔赴戰場，將陣亡弟兄抬上擔架送進醫院治療復活歸隊（已救治 ${combatStats.hospitalRescues} 人次）`}
                className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isNightTheme
                    ? 'border-emerald-400/45 bg-emerald-500/18 text-emerald-200 hover:bg-emerald-500/28'
                    : 'border-[#1f6b43]/40 bg-[#1f6b43]/12 text-[#165232] hover:bg-[#1f6b43]/20'
                }`}
              >
                <HeartPulse className="h-3.5 w-3.5" />
                <span>派醫救人</span>
              </button>
              )}

              {(dockTab === 'main' || dockTab === 'all' || dockTab === 'defense') && (
              <>
              <button
                type="button"
                onClick={() => {
                  setFriendlyArtEnabled((v) => {
                    const next = !v;
                    setNavyEnabled(next);
                    setMortarAutoFire(next);
                    if (next) {
                      setFriendlyArtilleryNonce((n) => n + 1);
                      setNavySalvoNonce((n) => n + 1);
                      setMortarFireNonce((n) => n + 1);
                    }
                    audioRef.current?.playUiClick();
                    return next;
                  });
                }}
                aria-pressed={friendlyArtEnabled}
                title="控制我軍野戰砲開火／停火；開啟時海軍艦隊 120mm 主砲與 82mm 迫擊砲將同步自動隨野戰砲開火支援"
                className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  friendlyArtEnabled
                    ? isNightTheme
                      ? 'border-sky-400/70 bg-sky-600/50 text-sky-100 font-semibold'
                      : 'border-[#1d4e89] bg-[#1d4e89] text-white shadow-xs font-semibold'
                    : isNightTheme
                      ? 'border-white/10 text-[#8e95a5] hover:text-[#f3efe7]'
                      : 'border-[#1e1d1a]/12 text-[#66625a] hover:text-[#1e1d1a]'
                }`}
              >
                <Target className="h-3.5 w-3.5" />
                <span>{friendlyArtEnabled ? '野戰砲：開火' : '野戰砲：停火'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setBombardEnemyCity((v) => {
                    const next = !v;
                    if (next) {
                      setFriendlyArtEnabled(true);
                      setNavyEnabled(true);
                      setMortarAutoFire(true);
                      setFriendlyArtilleryNonce((n) => n + 1);
                      setNavySalvoNonce((n) => n + 1);
                      setMortarFireNonce((n) => n + 1);
                      audioRef.current?.playArmyCommand('nanjing');
                      pushIntel(
                        'redeploy',
                        '全軍砲火集火轟炸南關小城',
                        '我軍野戰砲、82mm 迫擊砲與海軍 120mm 主砲已鎖定對岸南關小城各建築與城門樓進行輪番砲擊（若轟炸機已投彈亦會同步地毯式轟炸）！',
                        'enemyCamp',
                      );
                    } else {
                      audioRef.current?.playUiClick();
                    }
                    return next;
                  });
                }}
                aria-pressed={bombardEnemyCity}
                title="指揮野戰砲、迫擊砲、海軍艦砲與投彈中轟炸機全面鎖定對岸「南關小城」轟炸，城牆、城樓與街區會越轟越殘破起火塌陷"
                className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  bombardEnemyCity
                    ? isNightTheme
                      ? 'border-amber-400/75 bg-amber-600/45 text-amber-100 font-semibold'
                      : 'border-[#b83214] bg-[#c83e18] text-white shadow-xs font-semibold'
                    : isNightTheme
                      ? 'border-white/10 text-[#8e95a5] hover:text-[#f3efe7]'
                      : 'border-[#1e1d1a]/12 text-[#66625a] hover:text-[#1e1d1a]'
                }`}
              >
                <Bomb className="h-3.5 w-3.5" />
                <span>
                  {bombardEnemyCity
                    ? `轟敵城中 ${combatStats.southCityIntegrityPct ?? 100}%`
                    : `轟炸敵城 ${(combatStats.southCityIntegrityPct ?? 100) < 100 ? `${combatStats.southCityIntegrityPct}%` : ''}`}
                </span>
              </button>
              </>
              )}

              {/* One-Click Total Mobilization (一鍵總動員): Fortify + Garrison All in Nanjing + Airbase Takeoff + Continuous Spawn + Accelerate Build */}
              {(dockTab === 'all' || dockTab === 'defense' || dockTab === 'army') && (() => {
                const mobilized =
                  fortifyActive &&
                  armyOrder === 'nanjing' &&
                  policeGarrisonNanjing &&
                  friendlyArtInNanjing &&
                  bombersTakeoff &&
                  friendlyContinuousSpawn &&
                  nanjingBuildActive;
                return (
                  <button
                    type="button"
                    onClick={() => {
                      setFortifyActive(true);
                      setArmyOrder('nanjing');
                      setArmyControlActive(false);
                      setPoliceControlActive(false);
                      setRallyPoint(null);
                      setPoliceGarrisonNanjing(true);
                      setFriendlyArtInNanjing(true);
                      if (!chiangControlActive) {
                        setChiangResetNonce((n) => n + 1);
                      }
                      setBombersTakeoff(true);
                      setFriendlyContinuousSpawn(true);
                      setNanjingBuildActive(true);
                      setNanjingBoostNonce((n) => n + 1);
                      audioRef.current?.playArmyCommand('surge');
                      pushIntel(
                        'redeploy',
                        '一鍵總動員啟動',
                        '已同步啟動加固防禦與埋雷、全軍含警察與野戰砲進駐南京城、十四架同盟國轟炸機待命起飛、瘋狂生兵增援並加速趕工築城！',
                        'nanjing',
                      );
                    }}
                    aria-pressed={mobilized}
                    title="一鍵啟動：加固防禦＋全軍駐南京＋空軍起飛＋瘋狂生兵＋加速建城（再次點擊可繼續加速築城）"
                    className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      mobilized
                        ? isNightTheme
                          ? 'border-amber-300/75 bg-amber-500/40 text-amber-100 shadow-xs'
                          : 'border-[#8c5a12] bg-[#8f2617] text-[#fff6dc] shadow-xs'
                        : isNightTheme
                          ? 'border-amber-400/55 bg-red-700/45 text-amber-100 hover:bg-red-600/55'
                          : 'border-[#9e1f19]/60 bg-[#9e1f19] text-[#fff8e7] hover:bg-[#b82820] shadow-xs'
                    }`}
                  >
                    <Flame className="h-3.5 w-3.5" />
                    <span>{mobilized ? '總動員 · 再加速建城' : '一鍵總動員'}</span>
                  </button>
                );
              })()}

              {/* Craftsmen Fortification & Progressive Nanjing City Fortress Controls */}
              {(dockTab === 'all' || dockTab === 'defense') && (
              <div
                className={`flex items-center gap-0.5 rounded-lg p-0.5 shrink-0 ${segWrapClass}`}
                role="group"
                aria-label="工匠加固防禦與修建南京城"
              >
                <button
                  type="button"
                  onClick={() => {
                    setFortifyActive((v) => !v);
                    audioRef.current?.playUiClick();
                  }}
                  aria-pressed={fortifyActive}
                  title="派遣工匠加固沙包胸牆、拒馬與磚石堡壘，並同步派遣 3 名國軍工兵於陣地前方埋設 18 枚反步兵／反戰車地雷（敵兵與敵坦克觸雷即爆，開啟時會自動補雷）"
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    fortifyActive || combatStats.fortifyPct >= 100
                      ? isNightTheme
                        ? 'bg-emerald-500/35 text-emerald-100 font-semibold'
                        : 'bg-[#245e3e] text-white shadow-xs font-semibold'
                      : `${mutedTextClass} hover:opacity-85`
                  }`}
                >
                  <Shield className="h-3 w-3" />
                  <span>
                    {combatStats.fortifyPct >= 100
                      ? fortifyActive
                        ? `加固+埋雷 ${combatStats.armedMines ?? 0}/${combatStats.totalMines ?? 18}`
                        : `防禦滿級 · 雷 ${combatStats.armedMines ?? 0}`
                      : fortifyActive
                        ? `加固+埋雷 ${combatStats.fortifyPct}%`
                        : '加固防禦'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNanjingBuildActive((v) => !v);
                    audioRef.current?.playUiClick();
                  }}
                  aria-pressed={nanjingBuildActive}
                  title="工匠於三合院後方慢慢修建南京城（中華門城牆、城樓與城門上兩挺 73 式輕機槍）"
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    nanjingBuildActive || combatStats.nanjingPct >= 100
                      ? isNightTheme
                        ? 'bg-amber-500/35 text-amber-100 font-semibold'
                        : 'bg-[#8f3808] text-white shadow-xs font-semibold'
                      : `${mutedTextClass} hover:opacity-85`
                  }`}
                >
                  <Castle className="h-3 w-3" />
                  <span>
                    {combatStats.nanjingPct >= 100
                      ? '南京城完工'
                      : nanjingBuildActive
                        ? `築南京城 ${combatStats.nanjingPct}%`
                        : `修建南京城 ${combatStats.nanjingPct}%`}
                  </span>
                </button>
                {(combatStats.nanjingPct < 100 || combatStats.airbasePct < 100) && (
                  <button
                    type="button"
                    onClick={() => {
                      setNanjingBuildActive(true);
                      setNanjingBoostNonce((n) => n + 1);
                      audioRef.current?.playUiClick();
                    }}
                    title={
                      combatStats.nanjingPct < 100
                        ? '立刻增派工匠趕工修建擴大南京城，完工後將自動接續修築空軍基地'
                        : '立刻增派工匠趕工修建南京城後方的空軍基地與轟炸機跑道'
                    }
                    className={`rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      isNightTheme
                        ? 'text-amber-300 hover:bg-white/10'
                        : 'text-[#8f3808] hover:bg-black/8'
                    }`}
                  >
                    {combatStats.nanjingPct < 100 ? '加速築城' : '加速建基地'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setNanjingBuildActive(true);
                    if (combatStats.nanjingPct < 45) {
                      setNanjingBoostNonce((n) => n + 1);
                    }
                    setNanjingGateOpen((v) => {
                      const next = !v;
                      audioRef.current?.playDoorToggle(next);
                      return next;
                    });
                  }}
                  aria-pressed={nanjingGateOpen}
                  title="開關南京中華門鐵釘朱紅大門與門閂（關門時可阻絕地面通行並讓城內 18 名百姓避險）"
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    !nanjingGateOpen
                      ? isNightTheme
                        ? 'bg-rose-500/40 text-rose-100 font-semibold'
                        : 'bg-[#8f2617] text-white shadow-xs font-semibold'
                      : isNightTheme
                        ? 'bg-amber-500/28 text-amber-100'
                        : 'bg-white text-[#8f3808] shadow-xs'
                  }`}
                >
                  {nanjingGateOpen ? (
                    <DoorOpen className="h-3 w-3" />
                  ) : (
                    <DoorClosed className="h-3 w-3" />
                  )}
                  <span>{nanjingGateOpen ? '中華門：開' : '中華門：關'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const allInNanjing =
                      armyOrder === 'nanjing' && policeGarrisonNanjing && friendlyArtInNanjing;
                    if (!allInNanjing) {
                      setArmyOrder('nanjing');
                      setArmyControlActive(false);
                      setPoliceControlActive(false);
                      setRallyPoint(null);
                      setPoliceGarrisonNanjing(true);
                      setFriendlyArtInNanjing(true);
                      setNanjingBuildActive(true);
                      setNanjingBoostNonce((n) => n + 1);
                      if (!chiangControlActive) {
                        setChiangResetNonce((n) => n + 1);
                      }
                      audioRef.current?.playArmyCommand('nanjing');
                      pushIntel(
                        'redeploy',
                        '全軍含警察全部進駐南京城',
                        '正規軍全體、哨塔衛兵、首都武裝警察連與六門野戰砲已奉命全面進駐南京城佈防，後續生兵與增援將直接從國民革命軍總司令部走出！',
                        'nanjing',
                      );
                    } else {
                      setArmyOrder('hold');
                      setPoliceGarrisonNanjing(false);
                      setPoliceDeployMarketNonce((n) => n + 1);
                      setFriendlyArtInNanjing(false);
                      audioRef.current?.playArmyCommand('patrol');
                      pushIntel(
                        'redeploy',
                        '全軍調離南京城 · 重返前線',
                        '正規軍、武裝警察連與野戰砲已奉命調離南京城，重返四合院與市集防線部署。',
                        'sentry',
                      );
                    }
                  }}
                  aria-pressed={armyOrder === 'nanjing' && policeGarrisonNanjing && friendlyArtInNanjing}
                  title="一鍵命令全部軍隊（含正規軍、哨塔兵、武裝警察連與我軍野戰砲）全面進駐南京城佈防，或全部調返前線"
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    armyOrder === 'nanjing' && policeGarrisonNanjing && friendlyArtInNanjing
                      ? isNightTheme
                        ? 'bg-emerald-500/40 text-emerald-100 font-semibold'
                        : 'bg-[#1f5e3b] text-white shadow-xs font-semibold'
                      : isNightTheme
                        ? 'text-amber-200 hover:bg-white/10'
                        : 'text-[#7d2e08] hover:bg-black/8'
                  }`}
                >
                  <Shield className="h-3 w-3" />
                  <span>
                    {armyOrder === 'nanjing' && policeGarrisonNanjing && friendlyArtInNanjing
                      ? '全軍已駐南京'
                      : '全軍駐南京'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHideSiheyuan((v) => {
                      const next = !v;
                      if (next) {
                        setNanjingBuildActive(true);
                        audioRef.current?.playArmyCommand('nanjing');
                      } else {
                        audioRef.current?.playUiClick();
                      }
                      return next;
                    });
                  }}
                  aria-pressed={hideSiheyuan}
                  title="隱藏三合院／四合院建築群，讓擴大後的南京城與空軍基地直接向前平移"
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    hideSiheyuan
                      ? isNightTheme
                        ? 'bg-sky-500/40 text-sky-100 font-semibold'
                        : 'bg-[#1d4e89] text-white shadow-xs font-semibold'
                      : `${mutedTextClass} hover:opacity-85`
                  }`}
                >
                  {hideSiheyuan ? (
                    <Eye className="h-3 w-3" />
                  ) : (
                    <EyeOff className="h-3 w-3" />
                  )}
                  <span>{hideSiheyuan ? '顯示三合院' : '隱藏三合院·南京前移'}</span>
                </button>
              </div>
              )}

              {/* Nanjing Rear Air Force Base & Heavy Bomber Takeoff / Bombing Controls (Unchanged) */}
              {(dockTab === 'main' || dockTab === 'all' || dockTab === 'defense') && (
              <div
                className={`flex items-center gap-0.5 rounded-lg p-0.5 shrink-0 ${segWrapClass}`}
                role="group"
                aria-label="空軍基地與轟炸機指揮"
              >
                <button
                  type="button"
                  onClick={() => {
                    setBombersTakeoff((v) => {
                      const next = !v;
                      if (next) {
                        if (!combatStats.bombersReady) {
                          setNanjingBuildActive(true);
                          setNanjingBoostNonce((n) => n + 1);
                        }
                        audioRef.current?.playArmyCommand('nanjing');
                      } else {
                        audioRef.current?.playUiClick();
                      }
                      return next;
                    });
                  }}
                  aria-pressed={bombersTakeoff}
                  title={
                    combatStats.bombersReady
                      ? '命令十四架同盟國重型轟炸機（中／美／英／蘇／自由法）從南京空軍基地跑道滑行起飛，或返航降落基地'
                      : '預約起飛並加速修築南京城與空軍基地，跑道與機庫完工後轟炸機立即滑行起飛'
                  }
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    bombersTakeoff
                      ? isNightTheme
                        ? 'bg-sky-500/45 text-sky-100 font-semibold'
                        : 'bg-[#1d4e89] text-white shadow-xs font-semibold'
                      : `${mutedTextClass} hover:opacity-85`
                  }`}
                >
                  <Plane className="h-3 w-3" />
                  <span>
                    {!combatStats.bombersReady
                      ? bombersTakeoff
                        ? `待命起飛 (${combatStats.nanjingPct < 100 ? `城${combatStats.nanjingPct}%` : `基地${combatStats.airbasePct}%`})`
                        : `空軍基地 ${combatStats.airbasePct}%`
                      : bombersTakeoff
                        ? combatStats.bombersAirborne > 0
                          ? `轟炸機升空 (${combatStats.bombersAirborne}/14) · 點此返航`
                          : '滑行起飛中'
                        : '轟炸機：起飛'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setBombersBombing((v) => !v);
                    audioRef.current?.playUiClick();
                  }}
                  aria-pressed={bombersBombing}
                  title="選擇升空後的轟炸機是否對敵軍投彈轟炸（關閉時僅低空巡航威懾、不投彈）"
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    bombersBombing
                      ? isNightTheme
                        ? 'bg-red-600/55 text-red-100 font-semibold'
                        : 'bg-[#b81d24] text-white shadow-xs font-semibold'
                      : `${mutedTextClass} hover:opacity-85`
                  }`}
                >
                  <Bomb className="h-3 w-3" />
                  <span>{bombersBombing ? '空襲轟炸：開' : '空襲轟炸：停'}</span>
                </button>
              </div>
              )}

              {(dockTab === 'all' || dockTab === 'defense') && (
              <button
                type="button"
                onClick={() => {
                  setRepairDispatchNonce((n) => n + 1);
                  audioRef.current?.playUiClick();
                }}
                title="派遣並加速 6 名搶修工匠撲滅火勢、扶正修繕塌陷的院舍（加速 2.2 倍）"
                className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  combatStats.repairingActive
                    ? isNightTheme
                      ? 'border-emerald-400/60 bg-emerald-500/25 text-emerald-200'
                      : 'border-[#245e3e]/50 bg-[#245e3e]/16 text-[#1a472e]'
                    : isNightTheme
                      ? 'border-white/10 text-[#8e95a5] hover:text-[#f3efe7]'
                      : 'border-[#1e1d1a]/12 text-[#66625a] hover:text-[#1e1d1a]'
                }`}
              >
                <Wrench className="h-3.5 w-3.5" />
                <span>{combatStats.repairingActive ? '工匠加速搶修' : '召工匠搶修'}</span>
              </button>
              )}

              {(dockTab === 'main' || dockTab === 'all' || dockTab === 'army') && (
              <>
              <button
                type="button"
                onClick={() => {
                  setChiangControlActive((v) => {
                    const next = !v;
                    if (next) {
                      setArmyControlActive(false);
                      setPoliceControlActive(false);
                      setDeployMode(false);
                      setEnemyAimMode(false);
                      setMortarAimMode(false);
                      audioRef.current?.playArmyCommand('chiang_rally');
                    } else {
                      audioRef.current?.playUiClick();
                    }
                    return next;
                  });
                }}
                aria-pressed={chiangControlActive}
                title="親自操控蔣中正（特級上將委員長）：WASD/點擊地面移動、駁殼槍三連發、舉劍號令與親調砲火 (快速鍵 C)"
                className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  chiangControlActive
                    ? isNightTheme
                      ? 'border-amber-300/75 bg-amber-400/26 text-amber-100'
                      : 'border-[#1d4e89]/65 bg-[#1d4e89] text-[#fff8e6] shadow-xs'
                    : isNightTheme
                      ? 'border-amber-400/35 bg-amber-500/12 text-amber-200 hover:bg-amber-500/22'
                      : 'border-[#1d4e89]/35 bg-[#1d4e89]/10 text-[#163d6b] hover:bg-[#1d4e89]/18'
                }`}
              >
                <UserCheck className="h-3.5 w-3.5" />
                <span>{chiangControlActive ? '操控蔣中正中' : '操控蔣中正'}</span>
              </button>

              <div
                className={`flex items-center gap-0.5 rounded-lg p-0.5 shrink-0 ${segWrapClass}`}
                role="group"
                aria-label="警察連操控與進駐南京城"
              >
                <button
                  type="button"
                  onClick={() => {
                    setPoliceControlActive((v) => {
                      const next = !v;
                      if (next) {
                        setChiangControlActive(false);
                        setArmyControlActive(false);
                        setDeployMode(false);
                        setEnemyAimMode(false);
                        setMortarAimMode(false);
                        setFriendlyArtAimMode(false);
                        audioRef.current?.playArmyCommand('rally');
                      } else {
                        audioRef.current?.playUiClick();
                      }
                      return next;
                    });
                  }}
                  aria-pressed={policeControlActive}
                  title="額外獨立操控武裝警察連（連長與 35 名警員共 36 名）：WASD／點擊地面移動、三種警備隊形、齊射與進駐南京城 (快速鍵 P)"
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    policeControlActive
                      ? isNightTheme
                        ? 'bg-indigo-500/50 text-white font-semibold'
                        : 'bg-[#152f66] text-[#fff8e6] font-semibold shadow-xs'
                      : isNightTheme
                        ? 'text-indigo-200 hover:bg-white/10'
                        : 'text-[#152f66] hover:bg-black/8'
                  }`}
                >
                  <Shield className="h-3.5 w-3.5" />
                  <span>{policeControlActive ? '操控警察連中' : '操控警察連'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPoliceGarrisonNanjing((v) => {
                      const next = !v;
                      if (next) {
                        setNanjingBuildActive(true);
                        audioRef.current?.playArmyCommand('nanjing');
                      } else {
                        setPoliceDeployMarketNonce((n) => n + 1);
                        audioRef.current?.playArmyCommand('patrol');
                      }
                      return next;
                    });
                  }}
                  aria-pressed={policeGarrisonNanjing}
                  title="命令首都武裝警察連直接開赴並進駐南京城（12 名警衛射手登中華門城牆、連長與 23 名警員守衛內城與總司令部）"
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    policeGarrisonNanjing
                      ? isNightTheme
                        ? 'bg-amber-500/40 text-amber-100 font-semibold'
                        : 'bg-[#8f3808] text-white shadow-xs font-semibold'
                      : `${mutedTextClass} hover:opacity-85`
                  }`}
                >
                  <Castle className="h-3 w-3" />
                  <span>{policeGarrisonNanjing ? '警連已駐南京' : '警連進南京城'}</span>
                </button>
              </div>
              </>
              )}

              {(dockTab === 'all' || dockTab === 'scene') && (
              <>
              <button
                type="button"
                onClick={() =>
                  setOnFire((prev) => {
                    if (prev) setExtinguishing(false);
                    return !prev;
                  })
                }
                aria-pressed={onFire}
                title="切換火燒房子特效 (快速鍵 F)"
                className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  onFire
                    ? isNightTheme
                      ? 'border-orange-400/60 bg-orange-500/28 text-orange-200'
                      : 'border-[#b83214]/50 bg-[#d93814]/16 text-[#9e2208]'
                    : isNightTheme
                      ? 'border-white/10 text-[#8e95a5] hover:text-[#f3efe7]'
                      : 'border-[#1e1d1a]/12 text-[#66625a] hover:text-[#1e1d1a]'
                }`}
              >
                <Flame className="h-3.5 w-3.5" />
                <span>火燒房子</span>
              </button>

              <button
                type="button"
                onClick={() => setExtinguishing((v) => !v)}
                aria-pressed={extinguishing}
                title="切換眾人潑水滅火 (快速鍵 E)"
                className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  extinguishing
                    ? isNightTheme
                      ? 'border-cyan-400/55 bg-cyan-500/24 text-cyan-200'
                      : 'border-[#0e6b7a]/45 bg-[#0e7490]/14 text-[#0c566b]'
                    : isNightTheme
                      ? 'border-white/10 text-[#8e95a5] hover:text-[#f3efe7]'
                      : 'border-[#1e1d1a]/12 text-[#66625a] hover:text-[#1e1d1a]'
                }`}
              >
                <Droplets className="h-3.5 w-3.5" />
                <span>有人滅火</span>
              </button>

              <button
                type="button"
                onClick={() => setLanternsOn((v) => !v)}
                aria-pressed={lanternsOn}
                className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  lanternsOn
                    ? isNightTheme
                      ? 'border-amber-400/40 bg-amber-500/18 text-amber-200'
                      : 'border-[#9c3222]/30 bg-[#9c3222]/12 text-[#8f2617]'
                    : isNightTheme
                      ? 'border-white/10 text-[#8e95a5] hover:text-[#f3efe7]'
                      : 'border-[#1e1d1a]/12 text-[#66625a] hover:text-[#1e1d1a]'
                }`}
              >
                <Lamp className="h-3.5 w-3.5" />
                <span>庭院燈火</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !nightFlashlight;
                  setNightFlashlight(next);
                  if (next && timeTarget < 0.45) {
                    setTimeTarget(TIME_PRESET_VALUES.night);
                  }
                  audioRef.current?.playUiClick();
                }}
                aria-pressed={nightFlashlight}
                title="開啟夜間巡邏手電筒：所有士兵與警察於夜間模式自動手持手電筒巡邏 (快速鍵 L)"
                className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  nightFlashlight
                    ? isNightTheme
                      ? 'border-yellow-300/60 bg-yellow-400/22 text-yellow-100'
                      : 'border-amber-700/45 bg-amber-500/18 text-amber-900'
                    : isNightTheme
                      ? 'border-white/10 text-[#8e95a5] hover:text-[#f3efe7]'
                      : 'border-[#1e1d1a]/12 text-[#66625a] hover:text-[#1e1d1a]'
                }`}
              >
                <Flashlight className="h-3.5 w-3.5" />
                <span>{nightFlashlight ? '夜間巡邏手電筒：開' : '開啟夜間巡邏手電筒'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  audioRef.current?.unlock();
                  setSoundEnabled((v) => !v);
                }}
                aria-pressed={soundEnabled}
                title="切換環境與互動音效 (快速鍵 M)"
                className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  soundEnabled
                    ? isNightTheme
                      ? 'border-emerald-400/45 bg-emerald-500/18 text-emerald-200'
                      : 'border-[#2f5d46]/35 bg-[#2f5d46]/12 text-[#244a37]'
                    : isNightTheme
                      ? 'border-white/10 text-[#8e95a5] hover:text-[#f3efe7]'
                      : 'border-[#1e1d1a]/12 text-[#66625a] hover:text-[#1e1d1a]'
                }`}
              >
                {soundEnabled ? (
                  <Volume2 className="h-3.5 w-3.5" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" />
                )}
                <span>{soundEnabled ? '音效：開' : '音效：關'}</span>
              </button>

              <button
                type="button"
                onClick={() => setAutoRotate((v) => !v)}
                aria-pressed={autoRotate}
                className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  autoRotate
                    ? isNightTheme
                      ? 'border-sky-400/40 bg-sky-500/18 text-sky-200'
                      : 'border-[#1e1d1a]/35 bg-[#1e1d1a]/10 text-[#1e1d1a]'
                    : isNightTheme
                      ? 'border-white/10 text-[#8e95a5] hover:text-[#f3efe7]'
                      : 'border-[#1e1d1a]/12 text-[#66625a] hover:text-[#1e1d1a]'
                }`}
              >
                <RotateCw className="h-3.5 w-3.5" />
                <span>自動環繞</span>
              </button>

              <button
                type="button"
                onClick={() => setPerformanceMode((v) => !v)}
                aria-pressed={performanceMode}
                title="極速流暢模式：關閉即時陰影以大幅提升幀率 (FPS)"
                className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  performanceMode
                    ? isNightTheme
                      ? 'border-emerald-400/50 bg-emerald-500/22 text-emerald-200'
                      : 'border-[#2f5d46]/40 bg-[#2f5d46]/14 text-[#244a37]'
                    : isNightTheme
                      ? 'border-white/10 text-[#8e95a5] hover:text-[#f3efe7]'
                      : 'border-[#1e1d1a]/12 text-[#66625a] hover:text-[#1e1d1a]'
                }`}
              >
                <Gauge className="h-3.5 w-3.5" />
                <span>{performanceMode ? '極速：開' : '極速流暢'}</span>
              </button>
              </>
              )}
              {(dockTab === 'main') && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      audioRef.current?.unlock();
                      setSoundEnabled((v) => !v);
                    }}
                    aria-pressed={soundEnabled}
                    title="切換環境與互動音效 (快速鍵 M)"
                    className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      soundEnabled
                        ? isNightTheme
                          ? 'border-emerald-400/45 bg-emerald-500/18 text-emerald-200'
                          : 'border-[#2f5d46]/35 bg-[#2f5d46]/12 text-[#244a37]'
                        : isNightTheme
                          ? 'border-white/10 text-[#8e95a5] hover:text-[#f3efe7]'
                          : 'border-[#1e1d1a]/12 text-[#66625a] hover:text-[#1e1d1a]'
                    }`}
                  >
                    {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                    <span>{soundEnabled ? '音效：開' : '音效：關'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPerformanceMode((v) => !v)}
                    aria-pressed={performanceMode}
                    title="極速流暢模式：關閉即時陰影以大幅提升幀率 (FPS)"
                    className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      performanceMode
                        ? isNightTheme
                          ? 'border-emerald-400/50 bg-emerald-500/22 text-emerald-200'
                          : 'border-[#2f5d46]/40 bg-[#2f5d46]/14 text-[#244a37]'
                        : isNightTheme
                          ? 'border-white/10 text-[#8e95a5] hover:text-[#f3efe7]'
                          : 'border-[#1e1d1a]/12 text-[#66625a] hover:text-[#1e1d1a]'
                    }`}
                  >
                    <Gauge className="h-3.5 w-3.5" />
                    <span>{performanceMode ? '極速：開' : '極速流暢'}</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </section>
        )}
      </div>

      {/* Controllable 82mm Mortar Battery Fire-Control HUD (Draggable Window) */}
      {mortarPanelOpen && (
        <DraggablePanel
          ariaLabel="迫擊砲陣地火控台"
          className={`fixed rounded-xl border ${
            isCompactUi
              ? `left-2 ${compactBottomPanelClass} w-[min(236px,calc(100vw-1rem))] max-h-[42dvh] overflow-y-auto p-2 text-[11px] [&_button]:py-1`
              : 'left-4 bottom-24 w-72 p-3.5 text-xs'
          } ${surfaceClass}`}
        >
          <div
            title="按住拖曳視窗位置，雙擊標題欄還原預設位置"
            className={`flex items-center justify-between gap-2 ${
              minimizedPanels.mortar
                ? ''
                : `border-b border-current/10 ${isCompactUi ? 'pb-1.5' : 'pb-2'}`
            }`}
          >
            <div className="flex items-center gap-1.5 font-semibold min-w-0">
              <GripHorizontal className={`h-3.5 w-3.5 opacity-55 shrink-0 ${mutedTextClass}`} />
              <Target className="h-3.5 w-3.5 text-amber-500 shrink-0" />
              <span className="truncate">82mm 迫擊砲陣地火控</span>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => togglePanelMinimized('mortar')}
                aria-label={minimizedPanels.mortar ? '展開迫擊砲火控台' : '縮小迫擊砲火控台'}
                className="rounded p-0.5 opacity-75 hover:opacity-100 cursor-pointer"
              >
                {minimizedPanels.mortar ? (
                  <Maximize2 className="h-3.5 w-3.5" />
                ) : (
                  <Minimize2 className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMortarPanelOpen(false);
                  setMortarAimMode(false);
                }}
                aria-label="關閉迫擊砲火控台"
                className="rounded p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {!minimizedPanels.mortar && (
          <div className={isCompactUi ? 'mt-1.5 space-y-1.5' : 'mt-2.5 space-y-2.5'}>
            <div>
              <div className="flex justify-between tabular-nums mb-1">
                <span className={mutedTextClass}>砲管方位角</span>
                <span className="font-mono-tech font-medium">{mortarAzimuthDeg}°</span>
              </div>
              <input
                type="range"
                min={-75}
                max={75}
                step={1}
                value={Math.max(-75, Math.min(75, mortarAzimuthDeg))}
                onChange={(e) => updateMortarPolar(Number(e.target.value), Math.max(8, mortarRangeM))}
                className="w-full h-1.5 accent-amber-500 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between tabular-nums mb-1">
                <span className={mutedTextClass}>炮彈射程</span>
                <span className="font-mono-tech font-medium">{mortarRangeM.toFixed(1)} m</span>
              </div>
              <input
                type="range"
                min={8}
                max={36}
                step={0.5}
                value={Math.max(8, Math.min(36, mortarRangeM))}
                onChange={(e) => updateMortarPolar(mortarAzimuthDeg, Number(e.target.value))}
                className="w-full h-1.5 accent-amber-500 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between tabular-nums mb-1">
                <span className={mutedTextClass}>高拋射角</span>
                <span className="font-mono-tech font-medium">{mortarElevationDeg}°</span>
              </div>
              <input
                type="range"
                min={45}
                max={78}
                step={1}
                value={mortarElevationDeg}
                onChange={(e) => setMortarElevationDeg(Number(e.target.value))}
                className="w-full h-1.5 accent-amber-500 cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setDeployMode(false);
                  setMortarAimMode((v) => !v);
                }}
                className={`flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 font-medium transition-colors cursor-pointer ${
                  mortarAimMode
                    ? 'border-amber-400 bg-amber-500 text-stone-950'
                    : isNightTheme
                      ? 'border-white/15 bg-white/8 hover:bg-white/14'
                      : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/6 hover:bg-[#1e1d1a]/12'
                }`}
              >
                <Crosshair className="h-3.5 w-3.5" />
                <span>{mortarAimMode ? '點擊地面中...' : '點地面砲擊'}</span>
              </button>

              <button
                type="button"
                onClick={() => setMortarAutoFire((v) => !v)}
                aria-pressed={mortarAutoFire}
                className={`rounded-lg border px-2 py-1.5 font-medium transition-colors cursor-pointer ${
                  mortarAutoFire
                    ? isNightTheme
                      ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                      : 'border-[#2f5d46]/40 bg-[#2f5d46]/14 text-[#244a37]'
                    : isNightTheme
                      ? 'border-white/12 text-[#8e95a5]'
                      : 'border-[#1e1d1a]/12 text-[#66625a]'
                }`}
              >
                {mortarAutoFire ? '自動攔阻：開' : '純手動：開'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setMortarFireNonce((n) => n + 1)}
                className="rounded-lg bg-[#9e2622] hover:bg-[#b82d28] text-white font-semibold py-1.5 transition-colors cursor-pointer"
              >
                單發開砲 (V)
              </button>
              <button
                type="button"
                onClick={() => setMortarFireNonce((n) => n + 3)}
                className="rounded-lg bg-[#c75d16] hover:bg-[#dc6b1e] text-white font-semibold py-1.5 transition-colors cursor-pointer"
              >
                三連發齊射
              </button>
            </div>
          </div>
          )}
        </DraggablePanel>
      )}

      {/* Player-Controllable Friendly Field Artillery Fire-Control HUD (Draggable Window) */}
      {friendlyArtPanelOpen && (
        <DraggablePanel
          ariaLabel="我軍市集野戰砲火控台"
          className={`fixed rounded-xl border ${
            isCompactUi
              ? `right-2 ${compactBottomPanelClass} w-[min(238px,calc(100vw-1rem))] max-h-[44dvh] overflow-y-auto p-2 text-[11px] [&_button]:py-1`
              : 'right-4 top-20 w-72 p-3.5 text-xs'
          } ${surfaceClass}`}
        >
          <div
            title="按住拖曳視窗位置，雙擊標題欄還原預設位置"
            className={`flex items-center justify-between gap-2 ${
              minimizedPanels.friendlyArt
                ? ''
                : `border-b border-current/10 ${isCompactUi ? 'pb-1.5' : 'pb-2'}`
            }`}
          >
            <div className="flex items-center gap-1.5 font-semibold min-w-0">
              <GripHorizontal className={`h-3.5 w-3.5 opacity-55 shrink-0 ${mutedTextClass}`} />
              <Target className="h-3.5 w-3.5 text-sky-500 shrink-0" />
              <span className="truncate">
                {friendlyArtInNanjing
                  ? '南京城野戰砲火控（六門）'
                  : '我軍市集野戰砲火控（六門）'}
              </span>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => togglePanelMinimized('friendlyArt')}
                aria-label={minimizedPanels.friendlyArt ? '展開野戰砲面板' : '縮小野戰砲面板'}
                className="rounded p-0.5 opacity-75 hover:opacity-100 cursor-pointer"
              >
                {minimizedPanels.friendlyArt ? (
                  <Maximize2 className="h-3.5 w-3.5" />
                ) : (
                  <Minimize2 className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setFriendlyArtPanelOpen(false);
                  setFriendlyArtAimMode(false);
                }}
                aria-label="關閉野戰砲火控台"
                className="rounded p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {!minimizedPanels.friendlyArt && (
          <div className={isCompactUi ? 'mt-1.5 space-y-1.5' : 'mt-2.5 space-y-2.5'}>
            {/* Deploy Position: Hutong Market vs Nanjing City Bastions */}
            <button
              type="button"
              onClick={() => {
                setFriendlyArtInNanjing((v) => {
                  const next = !v;
                  if (next) {
                    setNanjingBuildActive(true);
                    audioRef.current?.playArmyCommand('nanjing');
                  } else {
                    audioRef.current?.playUiClick();
                  }
                  return next;
                });
              }}
              aria-pressed={friendlyArtInNanjing}
              className={`w-full flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 font-semibold transition-colors cursor-pointer ${
                friendlyArtInNanjing
                  ? isNightTheme
                    ? 'border-amber-400/65 bg-amber-500/28 text-amber-100'
                    : 'border-[#8f3808] bg-[#8f3808] text-white'
                  : isNightTheme
                    ? 'border-white/15 bg-white/8 text-amber-200 hover:bg-white/14'
                    : 'border-[#8f3808]/35 bg-[#8f3808]/10 text-[#8f3808] hover:bg-[#8f3808]/18'
              }`}
            >
              <Castle className="h-3.5 w-3.5" />
              <span>
                {friendlyArtInNanjing
                  ? '陣地：南京城砲台（點擊撤回市集）'
                  : '進軍南京城砲台陣地'}
              </span>
            </button>

            {/* Fire / Hold-Fire & Target Mode toggles */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setFriendlyArtEnabled((v) => !v);
                  audioRef.current?.playUiClick();
                }}
                aria-pressed={friendlyArtEnabled}
                className={`rounded-lg border px-2 py-1.5 font-semibold transition-colors cursor-pointer ${
                  friendlyArtEnabled
                    ? 'border-sky-400 bg-[#1d4e89] text-white'
                    : isNightTheme
                      ? 'border-white/15 bg-white/8 text-[#a3a8b5]'
                      : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/8 text-[#545049]'
                }`}
              >
                {friendlyArtEnabled ? '狀態：開火轟擊' : '狀態：停火待機'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setFriendlyArtAutoTarget((v) => !v);
                  audioRef.current?.playUiClick();
                }}
                aria-pressed={!friendlyArtAutoTarget}
                className={`rounded-lg border px-2 py-1.5 font-medium transition-colors cursor-pointer ${
                  !friendlyArtAutoTarget
                    ? isNightTheme
                      ? 'border-amber-400/60 bg-amber-500/22 text-amber-200'
                      : 'border-[#9c4221]/45 bg-[#d96b14]/15 text-[#8f3808]'
                    : isNightTheme
                      ? 'border-emerald-400/45 bg-emerald-500/18 text-emerald-200'
                      : 'border-[#2f5d46]/40 bg-[#2f5d46]/14 text-[#244a37]'
                }`}
              >
                {friendlyArtAutoTarget ? '自動索敵中' : '鎖定指定座標'}
              </button>
            </div>

            <div>
              <div className="flex justify-between tabular-nums mb-1">
                <span className={mutedTextClass}>野戰砲方位角</span>
                <span className="font-mono-tech font-medium">{fArtAzimuthDeg}°</span>
              </div>
              <input
                type="range"
                min={-75}
                max={75}
                step={1}
                value={Math.max(-75, Math.min(75, fArtAzimuthDeg))}
                onChange={(e) =>
                  updateFriendlyArtPolar(Number(e.target.value), Math.max(6, fArtRangeM))
                }
                className="w-full h-1.5 accent-sky-500 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between tabular-nums mb-1">
                <span className={mutedTextClass}>砲彈射程</span>
                <span className="font-mono-tech font-medium">{fArtRangeM.toFixed(1)} m</span>
              </div>
              <input
                type="range"
                min={6}
                max={fArtMaxRangeM}
                step={0.5}
                value={Math.max(6, Math.min(fArtMaxRangeM, fArtRangeM))}
                onChange={(e) => updateFriendlyArtPolar(fArtAzimuthDeg, Number(e.target.value))}
                className="w-full h-1.5 accent-sky-500 cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setDeployMode(false);
                  setMortarAimMode(false);
                  setEnemyAimMode(false);
                  setFriendlyArtAimMode((v) => !v);
                }}
                className={`flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 font-medium transition-colors cursor-pointer ${
                  friendlyArtAimMode
                    ? 'border-sky-400 bg-sky-500 text-stone-950 font-semibold'
                    : isNightTheme
                      ? 'border-white/15 bg-white/8 hover:bg-white/14'
                      : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/6 hover:bg-[#1e1d1a]/12'
                }`}
              >
                <Crosshair className="h-3.5 w-3.5" />
                <span>{friendlyArtAimMode ? '點擊地面中...' : '點地面打哪裡'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setFriendlyArtilleryNonce((n) => n + 1);
                  audioRef.current?.playUiClick();
                }}
                className="rounded-lg bg-[#1d4e89] hover:bg-[#2560a8] text-white font-semibold py-1.5 transition-colors cursor-pointer"
              >
                雙砲立即齊射
              </button>
            </div>
          </div>
          )}
        </DraggablePanel>
      )}

      {/* ROC Navy Open-Sea Fleet Command Panel (中華民國海軍艦隊指揮台 — 可拖曳) */}
      {navyPanelOpen && (
        <DraggablePanel
          ariaLabel="中華民國海軍艦隊指揮台"
          className={`fixed rounded-xl border ${
            isCompactUi
              ? `right-2 ${compactBottomPanelClass} w-[min(242px,calc(100vw-1rem))] max-h-[44dvh] overflow-y-auto p-2 text-[11px] [&_button]:py-1`
              : 'right-4 bottom-28 w-76 p-3.5 text-xs'
          } ${surfaceClass}`}
        >
          <div
            title="按住拖曳視窗位置，雙擊標題欄還原預設位置"
            className={`flex items-center justify-between gap-2 ${
              minimizedPanels.navy
                ? ''
                : `border-b border-current/10 ${isCompactUi ? 'pb-1.5' : 'pb-2'}`
            }`}
          >
            <div className="flex items-center gap-1.5 font-semibold min-w-0">
              <GripHorizontal className={`h-3.5 w-3.5 opacity-55 shrink-0 ${mutedTextClass}`} />
              <Anchor className="h-3.5 w-3.5 text-cyan-500 shrink-0" />
              <span className="truncate">中華民國海軍艦隊 · 120mm 主砲</span>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => togglePanelMinimized('navy')}
                aria-label={minimizedPanels.navy ? '展開海軍面板' : '縮小海軍面板'}
                className="rounded p-0.5 opacity-75 hover:opacity-100 cursor-pointer"
              >
                {minimizedPanels.navy ? (
                  <Maximize2 className="h-3.5 w-3.5" />
                ) : (
                  <Minimize2 className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setNavyPanelOpen(false);
                  setNavyAimMode(false);
                }}
                aria-label="關閉海軍艦隊指揮台"
                className="rounded p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {!minimizedPanels.navy && (
          <>
          <div className={`${isCompactUi ? 'mt-1.5' : 'mt-2.5'} flex items-center justify-between gap-1.5`}>
            <span className={`text-[11px] ${mutedTextClass}`}>
              中山艦 · 永豐艦 · 咸寧艦等十二艦（城外大海）
            </span>
            <button
              type="button"
              onClick={() => {
                handleSelectCameraPreset('navy');
                audioRef.current?.playUiClick();
              }}
              className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                isNightTheme
                  ? 'border-cyan-400/45 bg-cyan-500/20 text-cyan-100 hover:bg-cyan-500/35'
                  : 'border-[#0e5a78]/40 bg-[#0e5a78]/12 text-[#0c4a63] hover:bg-[#0e5a78]/20'
              }`}
            >
              切換海軍視角
            </button>
          </div>

          {/* 3-Way Fleet Maneuvering Stance */}
          <div className="mt-2.5">
            <div className={`mb-1 text-[11px] font-medium ${mutedTextClass}`}>艦隊航行陣位</div>
            <div className="grid grid-cols-3 gap-1" role="group" aria-label="海軍艦隊航行陣位">
              {(
                [
                  { id: 'anchor', label: '停泊警戒' },
                  { id: 'patrol', label: '海上巡弋' },
                  { id: 'advance', label: '前壓砲擊' },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => {
                    setNavyStance(st.id);
                    audioRef.current?.playUiClick();
                  }}
                  aria-pressed={navyStance === st.id}
                  className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                    navyStance === st.id
                      ? isNightTheme
                        ? 'border-cyan-400/75 bg-cyan-500/30 text-cyan-100'
                        : 'border-[#0e5a78]/70 bg-[#0e5a78] text-white'
                      : isNightTheme
                        ? 'border-white/12 bg-white/5 opacity-75 hover:opacity-100'
                        : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/5 opacity-75 hover:opacity-100'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          {/* Fire Support & Auto/Manual Targeting Toggles */}
          <div className="mt-2.5 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setNavyEnabled((v) => !v);
                audioRef.current?.playUiClick();
              }}
              aria-pressed={navyEnabled}
              className={`rounded-lg border px-2 py-1.5 font-semibold transition-colors cursor-pointer ${
                navyEnabled
                  ? isNightTheme
                    ? 'border-emerald-400/70 bg-emerald-500/25 text-emerald-100'
                    : 'border-[#1e6043]/60 bg-[#1e6043] text-white'
                  : isNightTheme
                    ? 'border-white/12 bg-white/5 opacity-75'
                    : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/5 opacity-75'
              }`}
            >
              {navyEnabled ? '艦砲支援：開' : '艦砲支援：停'}
            </button>

            <button
              type="button"
              onClick={() => {
                setNavyAutoTarget((v) => !v);
                audioRef.current?.playUiClick();
              }}
              aria-pressed={navyAutoTarget}
              className={`rounded-lg border px-2 py-1.5 font-semibold transition-colors cursor-pointer ${
                navyAutoTarget
                  ? isNightTheme
                    ? 'border-sky-400/70 bg-sky-500/25 text-sky-100'
                    : 'border-[#1d4e89]/60 bg-[#1d4e89]/15 text-[#173f70]'
                  : isNightTheme
                    ? 'border-amber-400/70 bg-amber-500/25 text-amber-100'
                    : 'border-[#8f3808]/60 bg-[#8f3808]/15 text-[#732d06]'
              }`}
            >
              {navyAutoTarget ? '自動索敵中' : '指定座標砲擊'}
            </button>
          </div>

          {/* Ground-Click Target Picker + Instant 3-Ship 6-Shell Broadside */}
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setNavyAimMode((v) => {
                  const next = !v;
                  if (next) {
                    setDeployMode(false);
                    setMortarAimMode(false);
                    setEnemyAimMode(false);
                    setFriendlyArtAimMode(false);
                  }
                  return next;
                });
                audioRef.current?.playUiClick();
              }}
              aria-pressed={navyAimMode}
              className={`rounded-lg border px-2 py-1.5 font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                navyAimMode
                  ? 'border-cyan-400 bg-cyan-500/35 text-cyan-100'
                  : isNightTheme
                    ? 'border-white/15 bg-white/8 hover:bg-white/14'
                    : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/6 hover:bg-[#1e1d1a]/12'
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" />
              <span>{navyAimMode ? '點擊地面中…' : '點地指定轟擊'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setNavyEnabled(true);
                setNavySalvoNonce((n) => n + 1);
                audioRef.current?.playArmyCommand('charge');
              }}
              className="rounded-lg bg-[#0e5a78] hover:bg-[#127297] text-white font-semibold py-1.5 transition-colors cursor-pointer"
            >
              十二艦主砲齊射
            </button>
          </div>

          {/* Quick-Target Presets */}
          <div className="mt-2.5 pt-2 border-t border-current/10">
            <div className={`mb-1 flex items-center justify-between text-[11px] ${mutedTextClass}`}>
              <span>快速座標打擊</span>
              <span className="font-mono-tech">
                X:{navyTarget.x.toFixed(0)} Z:{navyTarget.z.toFixed(0)}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {[
                { label: '對岸小城', x: -1.5, z: 45.5 },
                { label: '敵坦克群', x: 5.5, z: 37.5 },
                { label: '護城河前線', x: -3.5, z: 31.0 },
              ].map((pt) => (
                <button
                  key={pt.label}
                  type="button"
                  onClick={() => {
                    setNavyTarget({ x: pt.x, z: pt.z });
                    setNavyAutoTarget(false);
                    setNavyEnabled(true);
                    setNavySalvoNonce((n) => n + 1);
                    audioRef.current?.playArmyCommand('charge');
                  }}
                  className={`rounded-md border px-1.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    isNightTheme
                      ? 'border-white/12 bg-white/6 hover:bg-cyan-500/25 hover:border-cyan-400/50'
                      : 'border-[#1e1d1a]/14 bg-[#1e1d1a]/5 hover:bg-[#0e5a78]/14 hover:border-[#0e5a78]/45'
                  }`}
                >
                  {pt.label}
                </button>
              ))}
            </div>
          </div>
          </>
          )}
        </DraggablePanel>
      )}

      {/* Controllable Generalissimo Chiang Kai-shek (蔣中正) Commander HUD (Draggable Window) */}
      {chiangControlActive && minimizedPanels.chiang && (
        <DraggablePanel
          ariaLabel="蔣中正迷你控制列"
          className={`fixed ${
            isCompactUi
              ? `left-2 ${compactBottomPanelClass} text-[11px]`
              : 'left-4 bottom-28 text-xs'
          } z-20 flex items-center gap-1 rounded-xl border p-1.5 ${surfaceClass}`}
        >
          <GripHorizontal className={`h-3.5 w-3.5 opacity-55 ${mutedTextClass}`} />
          <span className="flex items-center gap-1 px-1 font-semibold">
            <UserCheck className="h-3.5 w-3.5 text-amber-500" />
            <span>蔣中正</span>
          </span>
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              setChiangFireHeld(true);
            }}
            onPointerUp={() => setChiangFireHeld(false)}
            onPointerLeave={() => setChiangFireHeld(false)}
            onPointerCancel={() => setChiangFireHeld(false)}
            className={`rounded-lg px-2.5 py-1 font-semibold text-white cursor-pointer select-none ${
              chiangFireHeld ? 'bg-[#d92b24] ring-2 ring-amber-300' : 'bg-[#9e2622]'
            }`}
          >
            {chiangFireHeld ? '射擊中' : '按住開火'}
          </button>
          <button
            type="button"
            onClick={() => setChiangJumpNonce((n) => n + 1)}
            className={`rounded-lg border px-2 py-1 font-medium cursor-pointer ${
              isNightTheme ? 'border-white/15 bg-white/8' : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/6'
            }`}
          >
            跳
          </button>
          <button
            type="button"
            onClick={() => togglePanelMinimized('chiang')}
            aria-label="展開蔣中正操作面板"
            className={`rounded-lg border p-1 cursor-pointer ${
              isNightTheme ? 'border-white/15 bg-white/8' : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/6'
            }`}
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setChiangControlActive(false);
              setChiangAiming(false);
            }}
            aria-label="退出操控蔣中正"
            className="rounded p-1 opacity-75 hover:opacity-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </DraggablePanel>
      )}
      {chiangControlActive && !minimizedPanels.chiang && (
        <DraggablePanel
          ariaLabel="蔣中正指揮操作面板"
          className={`fixed rounded-xl border ${
            isCompactUi
              ? `left-2 ${compactBottomPanelClass} w-[min(242px,calc(100vw-1rem))] max-h-[45dvh] overflow-y-auto p-2 text-[11px] [&_button]:py-1`
              : 'left-4 bottom-28 w-72 p-3.5 text-xs'
          } ${surfaceClass}`}
        >
          <div
            title="按住拖曳視窗位置，雙擊標題欄還原預設位置"
            className={`flex items-center justify-between gap-2 border-b border-current/10 ${
              isCompactUi ? 'pb-1.5' : 'pb-2'
            }`}
          >
            <div className="flex items-center gap-1.5 font-semibold min-w-0">
              <GripHorizontal className={`h-3.5 w-3.5 opacity-55 shrink-0 ${mutedTextClass}`} />
              <UserCheck className="h-3.5 w-3.5 text-amber-500 shrink-0" />
              <span className="truncate">蔣中正 · 特級上將委員長</span>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => togglePanelMinimized('chiang')}
                aria-label="縮小面板"
                className="rounded p-0.5 opacity-75 hover:opacity-100 cursor-pointer"
              >
                <Minimize2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setChiangControlActive(false);
                  setChiangAiming(false);
                }}
                aria-label="退出操控蔣中正"
                className="rounded p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {!isCompactUi && (
            <p className={`mt-2 leading-relaxed ${mutedTextClass}`}>
              {chiangFirstPerson
                ? '第一人稱視角：滑鼠直接轉動視野、按住右鍵精準瞄準（同時可按左鍵連射，子彈直擊準心），按 Z 切換駁殼槍／大宇 K2／斯登／格洛克18／波波沙／MP40／73式輕機槍。'
                : '第三人稱視角：WASD／方向鍵／點地行軍（Shift 衝刺），按住 J 或下方射擊鍵連發開火（放開停火），按 Z 換槍。'}
            </p>
          )}

          {/* Weapon Selector: Mauser C96 vs AK-47 vs Sten Mk II SMG vs Glock 18 vs PPSh-41 vs MP40 vs Type 73 LMG */}
          <div className={`${isCompactUi ? 'mt-1.5' : 'mt-2.5'} grid grid-cols-2 gap-1`} role="group" aria-label="蔣中正武器切換">
            <button
              type="button"
              onClick={() => {
                setChiangWeapon('c96');
                audioRef.current?.playUiClick();
              }}
              aria-pressed={chiangWeapon === 'c96'}
              className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center ${
                chiangWeapon === 'c96'
                  ? isNightTheme
                    ? 'border-amber-400/70 bg-amber-500/25 text-amber-200'
                    : 'border-[#8f3808]/60 bg-[#8f3808]/16 text-[#732d06]'
                  : isNightTheme
                    ? 'border-white/12 bg-white/5 opacity-75 hover:opacity-100'
                    : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/5 opacity-75 hover:opacity-100'
              }`}
            >
              <span>駁殼槍 C96</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setChiangWeapon('ak47');
                audioRef.current?.playUiClick();
              }}
              aria-pressed={chiangWeapon === 'ak47'}
              className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center ${
                chiangWeapon === 'ak47'
                  ? isNightTheme
                    ? 'border-red-400/75 bg-red-600/30 text-red-100'
                    : 'border-[#9e2622]/70 bg-[#9e2622]/16 text-[#851d1a]'
                  : isNightTheme
                    ? 'border-white/12 bg-white/5 opacity-75 hover:opacity-100'
                    : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/5 opacity-75 hover:opacity-100'
              }`}
            >
              <span>大宇 K2</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setChiangWeapon('sten');
                audioRef.current?.playUiClick();
              }}
              aria-pressed={chiangWeapon === 'sten'}
              className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-0.5 ${
                chiangWeapon === 'sten'
                  ? isNightTheme
                    ? 'border-sky-400/75 bg-sky-600/30 text-sky-100'
                    : 'border-sky-700/70 bg-sky-700/15 text-sky-900'
                  : isNightTheme
                    ? 'border-white/12 bg-white/5 opacity-75 hover:opacity-100'
                    : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/5 opacity-75 hover:opacity-100'
              }`}
            >
              <span>斯登衝鋒槍</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setChiangWeapon('glock18');
                audioRef.current?.playUiClick();
              }}
              aria-pressed={chiangWeapon === 'glock18'}
              className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-0.5 ${
                chiangWeapon === 'glock18'
                  ? isNightTheme
                    ? 'border-emerald-400/75 bg-emerald-600/30 text-emerald-100'
                    : 'border-emerald-700/70 bg-emerald-700/15 text-emerald-900'
                  : isNightTheme
                    ? 'border-white/12 bg-white/5 opacity-75 hover:opacity-100'
                    : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/5 opacity-75 hover:opacity-100'
              }`}
            >
              <span>格洛克18</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setChiangWeapon('ppsh');
                audioRef.current?.playUiClick();
              }}
              aria-pressed={chiangWeapon === 'ppsh'}
              className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                chiangWeapon === 'ppsh'
                  ? isNightTheme
                    ? 'border-orange-400/75 bg-orange-600/30 text-orange-100'
                    : 'border-[#9e4710]/70 bg-[#b85314]/18 text-[#7a3306]'
                  : isNightTheme
                    ? 'border-white/12 bg-white/5 opacity-75 hover:opacity-100'
                    : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/5 opacity-75 hover:opacity-100'
              }`}
            >
              <span>波波沙 PPSh-41</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setChiangWeapon('mp40');
                audioRef.current?.playUiClick();
              }}
              aria-pressed={chiangWeapon === 'mp40'}
              className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                chiangWeapon === 'mp40'
                  ? isNightTheme
                    ? 'border-slate-300/75 bg-slate-500/30 text-slate-100'
                    : 'border-slate-700/70 bg-slate-700/15 text-slate-900'
                  : isNightTheme
                    ? 'border-white/12 bg-white/5 opacity-75 hover:opacity-100'
                    : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/5 opacity-75 hover:opacity-100'
              }`}
            >
              <span>MP40 衝鋒槍</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setChiangWeapon('deagle');
                audioRef.current?.playUiClick();
              }}
              aria-pressed={chiangWeapon === 'deagle'}
              className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                chiangWeapon === 'deagle'
                  ? isNightTheme
                    ? 'border-slate-200/85 bg-slate-300/25 text-white'
                    : 'border-slate-600/80 bg-slate-200 text-slate-900'
                  : isNightTheme
                    ? 'border-white/12 bg-white/5 opacity-75 hover:opacity-100'
                    : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/5 opacity-75 hover:opacity-100'
              }`}
            >
              <span>沙漠之鷹 .50</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setChiangWeapon('benelli_m4');
                audioRef.current?.playUiClick();
              }}
              aria-pressed={chiangWeapon === 'benelli_m4'}
              className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                chiangWeapon === 'benelli_m4'
                  ? isNightTheme
                    ? 'border-orange-400/85 bg-orange-600/30 text-orange-100'
                    : 'border-orange-700/80 bg-orange-500/20 text-orange-950'
                  : isNightTheme
                    ? 'border-white/12 bg-white/5 opacity-75 hover:opacity-100'
                    : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/5 opacity-75 hover:opacity-100'
              }`}
            >
              <span>Benelli M4</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setChiangWeapon('soviet_ak47');
                audioRef.current?.playUiClick();
              }}
              aria-pressed={chiangWeapon === 'soviet_ak47'}
              className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                chiangWeapon === 'soviet_ak47'
                  ? isNightTheme
                    ? 'border-rose-400/80 bg-rose-700/35 text-rose-100'
                    : 'border-[#8f1d18]/75 bg-[#8f1d18]/18 text-[#75130f]'
                  : isNightTheme
                    ? 'border-white/12 bg-white/5 opacity-75 hover:opacity-100'
                    : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/5 opacity-75 hover:opacity-100'
              }`}
            >
              <span>蘇聯 AK-47</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setChiangWeapon('type73');
                audioRef.current?.playUiClick();
              }}
              aria-pressed={chiangWeapon === 'type73'}
              className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                chiangWeapon === 'type73'
                  ? isNightTheme
                    ? 'border-amber-300/80 bg-amber-600/30 text-amber-100'
                    : 'border-amber-800/75 bg-amber-700/18 text-amber-950'
                  : isNightTheme
                    ? 'border-white/12 bg-white/5 opacity-75 hover:opacity-100'
                    : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/5 opacity-75 hover:opacity-100'
              }`}
            >
              <span>73式 輕機槍</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (ownedWeapons.includes('huochong')) {
                  setChiangWeapon('huochong');
                } else {
                  setWeaponShopOpen(true);
                }
                audioRef.current?.playUiClick();
              }}
              aria-pressed={chiangWeapon === 'huochong'}
              className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                chiangWeapon === 'huochong'
                  ? isNightTheme
                    ? 'border-orange-400/85 bg-orange-700/40 text-amber-100'
                    : 'border-[#a84214]/80 bg-[#c24d18]/20 text-[#732807]'
                  : isNightTheme
                    ? 'border-amber-400/30 bg-amber-950/35 text-amber-200/90 hover:bg-amber-900/45'
                    : 'border-amber-700/30 bg-amber-100/70 text-amber-950 hover:bg-amber-200/80'
              }`}
            >
              <Flame className="h-3 w-3 shrink-0" />
              <span>{ownedWeapons.includes('huochong') ? '大明火銃' : '買火銃'}</span>
            </button>
          </div>

          {/* Shoe Shop (中正皮靴莊), Weapon Shop (中正軍械莊) & Revolutionary Army Flag Toggle */}
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setWeaponShopOpen(true);
                audioRef.current?.playUiClick();
              }}
              className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                isNightTheme
                  ? 'border-orange-400/55 bg-orange-950/55 text-amber-100 hover:bg-orange-900/60'
                  : 'border-[#9e2a16]/45 bg-[#fff0dc] text-[#7a230d] hover:bg-[#fae2c0]'
              }`}
            >
              <Flame className="h-3.5 w-3.5 shrink-0 text-orange-500" />
              <span className="truncate">軍械莊</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShoeShopOpen(true);
                audioRef.current?.playUiClick();
              }}
              className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                isNightTheme
                  ? 'border-amber-400/50 bg-amber-950/55 text-amber-100 hover:bg-amber-900/60'
                  : 'border-amber-700/45 bg-amber-100/90 text-amber-950 hover:bg-amber-200/90'
              }`}
            >
              <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">皮靴莊</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setChiangHoldFlag((v) => !v);
                audioRef.current?.playUiClick();
              }}
              aria-pressed={chiangHoldFlag}
              title="舉起／收起國民革命軍旗（快捷鍵 X）"
              className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                chiangHoldFlag
                  ? isNightTheme
                    ? 'border-red-400/75 bg-red-900/55 text-red-100 hover:bg-red-800/60'
                    : 'border-red-700/65 bg-red-700/15 text-red-900 hover:bg-red-700/25'
                  : isNightTheme
                    ? 'border-white/15 bg-white/5 opacity-75 hover:opacity-100'
                    : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/5 opacity-75 hover:opacity-100'
              }`}
            >
              <Flag className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{chiangHoldFlag ? '軍旗' : '收旗'}</span>
            </button>
          </div>

          {/* Ability Buttons: Saber Rally, Artillery Strike */}
          <div className="mt-2 grid grid-cols-1 gap-1.5">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setChiangRallyNonce((n) => n + 1);
                  setFriendlySpawnNonce((n) => n + 1);
                  if (armyOrder !== 'nanjing') {
                    setArmyOrder('surge');
                  }
                  audioRef.current?.playArmyCommand('chiang_rally');
                }}
                className="rounded-lg bg-[#1d4e89] hover:bg-[#2560a8] text-white font-semibold py-1.5 px-2 transition-colors cursor-pointer"
              >
                舉劍號令 (Q)
              </button>

              <button
                type="button"
                onClick={() => {
                  setChiangStrikeNonce((n) => n + 1);
                  audioRef.current?.playUiClick();
                }}
                className="rounded-lg bg-[#c75d16] hover:bg-[#dc6b1e] text-white font-semibold py-1.5 px-2 transition-colors cursor-pointer"
              >
                親調砲火 (U)
              </button>
            </div>
          </div>

          {/* Touch-Friendly D-Pad + Camera Follow & Gate Reset */}
          <div className={`${isCompactUi ? 'mt-1.5 pt-1.5' : 'mt-2.5 pt-2'} flex items-center justify-between gap-2 border-t border-current/10`}>
            <div className={`grid grid-cols-3 gap-1 select-none ${isCompactUi ? 'w-22' : 'w-28'}`}>
              <div />
              <button
                type="button"
                onPointerDown={() => setChiangDpad({ fwd: 1, right: 0 })}
                onPointerUp={() => setChiangDpad({ fwd: 0, right: 0 })}
                onPointerLeave={() => setChiangDpad({ fwd: 0, right: 0 })}
                onPointerCancel={() => setChiangDpad({ fwd: 0, right: 0 })}
                aria-label="向前移動"
                className={`rounded border py-1 font-bold text-center cursor-pointer active:scale-95 ${
                  isNightTheme
                    ? 'border-white/15 bg-white/10 text-amber-200'
                    : 'border-[#1e1d1a]/20 bg-[#1e1d1a]/8 text-[#1e1d1a]'
                }`}
              >
                ▲
              </button>
              <div />
              <button
                type="button"
                onPointerDown={() => setChiangDpad({ fwd: 0, right: -1 })}
                onPointerUp={() => setChiangDpad({ fwd: 0, right: 0 })}
                onPointerLeave={() => setChiangDpad({ fwd: 0, right: 0 })}
                onPointerCancel={() => setChiangDpad({ fwd: 0, right: 0 })}
                aria-label="向左移動"
                className={`rounded border py-1 font-bold text-center cursor-pointer active:scale-95 ${
                  isNightTheme
                    ? 'border-white/15 bg-white/10 text-amber-200'
                    : 'border-[#1e1d1a]/20 bg-[#1e1d1a]/8 text-[#1e1d1a]'
                }`}
              >
                ◀
              </button>
              <button
                type="button"
                onPointerDown={() => setChiangDpad({ fwd: -1, right: 0 })}
                onPointerUp={() => setChiangDpad({ fwd: 0, right: 0 })}
                onPointerLeave={() => setChiangDpad({ fwd: 0, right: 0 })}
                onPointerCancel={() => setChiangDpad({ fwd: 0, right: 0 })}
                aria-label="向後移動"
                className={`rounded border py-1 font-bold text-center cursor-pointer active:scale-95 ${
                  isNightTheme
                    ? 'border-white/15 bg-white/10 text-amber-200'
                    : 'border-[#1e1d1a]/20 bg-[#1e1d1a]/8 text-[#1e1d1a]'
                }`}
              >
                ▼
              </button>
              <button
                type="button"
                onPointerDown={() => setChiangDpad({ fwd: 0, right: 1 })}
                onPointerUp={() => setChiangDpad({ fwd: 0, right: 0 })}
                onPointerLeave={() => setChiangDpad({ fwd: 0, right: 0 })}
                onPointerCancel={() => setChiangDpad({ fwd: 0, right: 0 })}
                aria-label="向右移動"
                className={`rounded border py-1 font-bold text-center cursor-pointer active:scale-95 ${
                  isNightTheme
                    ? 'border-white/15 bg-white/10 text-amber-200'
                    : 'border-[#1e1d1a]/20 bg-[#1e1d1a]/8 text-[#1e1d1a]'
                }`}
              >
                ▶
              </button>
            </div>

            <div className="flex-1 flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setChiangFirstPerson((fp) => {
                    const next = !fp;
                    if (!next) setChiangFollowCam(true);
                    return next;
                  });
                }}
                aria-pressed={chiangFirstPerson}
                className={`rounded-lg border px-2 py-1.5 font-medium transition-colors cursor-pointer ${
                  chiangFirstPerson
                    ? isNightTheme
                      ? 'border-amber-400/55 bg-amber-500/20 text-amber-200'
                      : 'border-[#8f3808]/45 bg-[#8f3808]/14 text-[#732d06]'
                    : isNightTheme
                      ? 'border-emerald-400/45 bg-emerald-500/18 text-emerald-200'
                      : 'border-[#2f5d46]/45 bg-[#2f5d46]/14 text-[#244a37]'
                }`}
              >
                {chiangFirstPerson ? '第一人稱視角' : '第三人稱跟隨'}
              </button>

              <button
                type="button"
                onClick={() => setChiangResetNonce((n) => n + 1)}
                title="讓蔣中正立刻返回南京城內的國民革命軍總司令部前庭"
                className={`rounded-lg border px-2 py-1.5 font-medium transition-colors cursor-pointer ${
                  isNightTheme
                    ? 'border-white/15 bg-white/8 hover:bg-white/14'
                    : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/6 hover:bg-[#1e1d1a]/12'
                }`}
              >
                返回總司令部
              </button>
            </div>
          </div>
        </DraggablePanel>
      )}

      {/* Direct Full-Army (操控全士兵) Tactical Command HUD (Draggable Window) */}
      {armyControlActive && minimizedPanels.army && (
        <DraggablePanel
          ariaLabel="全士兵迷你控制列"
          className={`fixed ${
            isCompactUi
              ? `left-2 ${compactBottomPanelClass} text-[11px]`
              : 'left-4 bottom-28 text-xs'
          } z-20 flex items-center gap-1 rounded-xl border p-1.5 ${surfaceClass}`}
        >
          <GripHorizontal className={`h-3.5 w-3.5 opacity-55 ${mutedTextClass}`} />
          <span className="flex items-center gap-1 px-1 font-semibold">
            <Users className="h-3.5 w-3.5 text-sky-500" />
            <span>全軍 {combatStats.regularsAlive}</span>
          </span>
          <button
            type="button"
            onClick={() => {
              setArmyVolleyNonce((n) => n + 1);
              audioRef.current?.playArmyCommand('charge');
            }}
            className="rounded-lg bg-[#c75d16] px-2 py-1 font-semibold text-white cursor-pointer"
          >
            齊射
          </button>
          <button
            type="button"
            onClick={() => setArmyFireAllowed((v) => !v)}
            className={`rounded-lg px-2 py-1 font-semibold text-white cursor-pointer ${
              armyFireAllowed ? 'bg-[#9e2622]' : 'bg-[#245e3e]'
            }`}
          >
            {armyFireAllowed ? '開火' : '停火'}
          </button>
          <button
            type="button"
            onClick={() => togglePanelMinimized('army')}
            aria-label="展開全士兵操作面板"
            className={`rounded-lg border p-1 cursor-pointer ${
              isNightTheme ? 'border-white/15 bg-white/8' : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/6'
            }`}
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setArmyControlActive(false)}
            aria-label="退出操控全士兵"
            className="rounded p-1 opacity-75 hover:opacity-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </DraggablePanel>
      )}
      {armyControlActive && !minimizedPanels.army && (
        <DraggablePanel
          ariaLabel="全士兵指揮操作面板"
          className={`fixed rounded-xl border ${
            isCompactUi
              ? `left-2 ${compactBottomPanelClass} w-[min(244px,calc(100vw-1rem))] max-h-[45dvh] overflow-y-auto p-2 text-[11px] [&_button]:py-1`
              : 'left-4 bottom-28 w-76 p-3.5 text-xs'
          } ${surfaceClass}`}
        >
          <div
            title="按住拖曳視窗位置，雙擊標題欄還原預設位置"
            className={`flex items-center justify-between gap-2 border-b border-current/10 ${
              isCompactUi ? 'pb-1.5' : 'pb-2'
            }`}
          >
            <div className="flex items-center gap-1.5 font-semibold min-w-0">
              <GripHorizontal className={`h-3.5 w-3.5 opacity-55 shrink-0 ${mutedTextClass}`} />
              <Users className="h-3.5 w-3.5 text-sky-500 shrink-0" />
              <span className="truncate">全士兵統率指揮（{combatStats.regularsAlive} 名）</span>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => togglePanelMinimized('army')}
                aria-label="縮小面板"
                className="rounded p-0.5 opacity-75 hover:opacity-100 cursor-pointer"
              >
                <Minimize2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setArmyControlActive(false)}
                aria-label="退出操控全士兵"
                className="rounded p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {!isCompactUi && (
            <p className={`mt-2 leading-relaxed ${mutedTextClass}`}>
              WASD／方向鍵／點擊地面統率全體士兵行軍（Shift 急行軍），生兵僅增援集結，開火與否完全由您決定。
            </p>
          )}

          {/* Formation Selector */}
          <div className={`${isCompactUi ? 'mt-1.5' : 'mt-2.5'} grid grid-cols-3 gap-1`}>
            {(
              [
                { id: 'square', label: '步兵方陣' },
                { id: 'line', label: '橫隊排射' },
                { id: 'wedge', label: '鋒矢楔陣' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setArmyFormation(f.id);
                  audioRef.current?.playUiClick();
                }}
                className={`rounded-lg border py-1.5 font-medium transition-colors cursor-pointer ${
                  armyFormation === f.id
                    ? isNightTheme
                      ? 'border-sky-400 bg-sky-500/35 text-white'
                      : 'border-[#1d4e89] bg-[#1d4e89] text-white'
                    : isNightTheme
                      ? 'border-white/12 text-[#a3a8b5] hover:bg-white/8'
                      : 'border-[#1e1d1a]/15 text-[#545049] hover:bg-[#1e1d1a]/8'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Ceasefire / Fire Toggle + Synchronized Volley */}
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setArmyFireAllowed((v) => !v);
                audioRef.current?.playUiClick();
              }}
              aria-pressed={armyFireAllowed}
              className={`rounded-lg border px-2 py-1.5 font-semibold transition-colors cursor-pointer ${
                armyFireAllowed
                  ? 'border-rose-500 bg-[#9e2622] text-white'
                  : isNightTheme
                    ? 'border-emerald-400/55 bg-emerald-500/25 text-emerald-200'
                    : 'border-[#245e3e]/50 bg-[#245e3e]/16 text-[#1a472e]'
              }`}
            >
              {armyFireAllowed ? '狀態：自由開火' : '狀態：全軍停火'}
            </button>

            <button
              type="button"
              onClick={() => {
                setArmyVolleyNonce((n) => n + 1);
                audioRef.current?.playArmyCommand('charge');
              }}
              className="rounded-lg bg-[#c75d16] hover:bg-[#dc6b1e] text-white font-semibold py-1.5 px-2 transition-colors cursor-pointer"
            >
              全軍齊射一次
            </button>
          </div>

          {/* Touch-Friendly D-Pad + Quick Spawn & Nanjing Garrison */}
          <div className={`${isCompactUi ? 'mt-1.5 pt-1.5' : 'mt-2.5 pt-2'} flex items-center justify-between gap-2 border-t border-current/10`}>
            <div className={`grid grid-cols-3 gap-1 select-none ${isCompactUi ? 'w-22' : 'w-28'}`}>
              <div />
              <button
                type="button"
                onPointerDown={() => setArmyDpad({ fwd: 1, right: 0 })}
                onPointerUp={() => setArmyDpad({ fwd: 0, right: 0 })}
                onPointerLeave={() => setArmyDpad({ fwd: 0, right: 0 })}
                onPointerCancel={() => setArmyDpad({ fwd: 0, right: 0 })}
                aria-label="全軍向前"
                className={`rounded border py-1 font-bold text-center cursor-pointer active:scale-95 ${
                  isNightTheme
                    ? 'border-white/15 bg-white/10 text-sky-200'
                    : 'border-[#1e1d1a]/20 bg-[#1e1d1a]/8 text-[#1e1d1a]'
                }`}
              >
                ▲
              </button>
              <div />
              <button
                type="button"
                onPointerDown={() => setArmyDpad({ fwd: 0, right: -1 })}
                onPointerUp={() => setArmyDpad({ fwd: 0, right: 0 })}
                onPointerLeave={() => setArmyDpad({ fwd: 0, right: 0 })}
                onPointerCancel={() => setArmyDpad({ fwd: 0, right: 0 })}
                aria-label="全軍向左"
                className={`rounded border py-1 font-bold text-center cursor-pointer active:scale-95 ${
                  isNightTheme
                    ? 'border-white/15 bg-white/10 text-sky-200'
                    : 'border-[#1e1d1a]/20 bg-[#1e1d1a]/8 text-[#1e1d1a]'
                }`}
              >
                ◀
              </button>
              <button
                type="button"
                onPointerDown={() => setArmyDpad({ fwd: -1, right: 0 })}
                onPointerUp={() => setArmyDpad({ fwd: 0, right: 0 })}
                onPointerLeave={() => setArmyDpad({ fwd: 0, right: 0 })}
                onPointerCancel={() => setArmyDpad({ fwd: 0, right: 0 })}
                aria-label="全軍向後"
                className={`rounded border py-1 font-bold text-center cursor-pointer active:scale-95 ${
                  isNightTheme
                    ? 'border-white/15 bg-white/10 text-sky-200'
                    : 'border-[#1e1d1a]/20 bg-[#1e1d1a]/8 text-[#1e1d1a]'
                }`}
              >
                ▼
              </button>
              <button
                type="button"
                onPointerDown={() => setArmyDpad({ fwd: 0, right: 1 })}
                onPointerUp={() => setArmyDpad({ fwd: 0, right: 0 })}
                onPointerLeave={() => setArmyDpad({ fwd: 0, right: 0 })}
                onPointerCancel={() => setArmyDpad({ fwd: 0, right: 0 })}
                aria-label="全軍向右"
                className={`rounded border py-1 font-bold text-center cursor-pointer active:scale-95 ${
                  isNightTheme
                    ? 'border-white/15 bg-white/10 text-sky-200'
                    : 'border-[#1e1d1a]/20 bg-[#1e1d1a]/8 text-[#1e1d1a]'
                }`}
              >
                ▶
              </button>
            </div>

            <div className="flex-1 flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setFriendlyContinuousSpawn(true);
                  setFriendlySpawnNonce((n) => n + 1);
                  audioRef.current?.playArmyCommand('surge');
                }}
                className={`rounded-lg border px-2 py-1.5 font-medium transition-colors cursor-pointer ${
                  isNightTheme
                    ? 'border-sky-400/45 bg-sky-500/20 text-sky-200 hover:bg-sky-500/30'
                    : 'border-[#1d4e89]/40 bg-[#1d4e89]/12 text-[#163d6b] hover:bg-[#1d4e89]/20'
                }`}
              >
                瘋狂生兵 (220人)
              </button>

              <button
                type="button"
                onClick={() => handleIssueArmyOrder('nanjing')}
                className={`rounded-lg border px-2 py-1.5 font-medium transition-colors cursor-pointer ${
                  isNightTheme
                    ? 'border-amber-400/45 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                    : 'border-[#8f3808]/40 bg-[#8f3808]/12 text-[#8f3808] hover:bg-[#8f3808]/20'
                }`}
              >
                全軍進南京城
              </button>
            </div>
          </div>
        </DraggablePanel>
      )}

      {/* Independent Controllable Police Company (額外操控警察連) Tactical Command HUD (Draggable Window) */}
      {policeControlActive && minimizedPanels.police && (
        <DraggablePanel
          ariaLabel="警察連迷你控制列"
          className={`fixed ${
            isCompactUi
              ? `left-2 ${compactBottomPanelClass} text-[11px]`
              : 'left-4 bottom-28 text-xs'
          } z-20 flex items-center gap-1 rounded-xl border p-1.5 ${surfaceClass}`}
        >
          <GripHorizontal className={`h-3.5 w-3.5 opacity-55 ${mutedTextClass}`} />
          <span className="flex items-center gap-1 px-1 font-semibold">
            <Shield className="h-3.5 w-3.5 text-indigo-400" />
            <span>警察連 {combatStats.policeAlive}/36</span>
          </span>
          <button
            type="button"
            onClick={() => {
              setPoliceVolleyNonce((n) => n + 1);
              audioRef.current?.playArmyCommand('charge');
            }}
            className="rounded-lg bg-[#1b3f8c] px-2 py-1 font-semibold text-white cursor-pointer"
          >
            齊射
          </button>
          <button
            type="button"
            onClick={() => setPoliceFireAllowed((v) => !v)}
            className={`rounded-lg px-2 py-1 font-semibold text-white cursor-pointer ${
              policeFireAllowed ? 'bg-[#9e2622]' : 'bg-[#245e3e]'
            }`}
          >
            {policeFireAllowed ? '開火' : '停火'}
          </button>
          <button
            type="button"
            onClick={() => togglePanelMinimized('police')}
            aria-label="展開警察連操作面板"
            className={`rounded-lg border p-1 cursor-pointer ${
              isNightTheme ? 'border-white/15 bg-white/8' : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/6'
            }`}
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setPoliceControlActive(false)}
            aria-label="退出操控警察連"
            className="rounded p-1 opacity-75 hover:opacity-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </DraggablePanel>
      )}
      {policeControlActive && !minimizedPanels.police && (
        <DraggablePanel
          ariaLabel="警察連指揮操作面板"
          className={`fixed rounded-xl border ${
            isCompactUi
              ? `left-2 ${compactBottomPanelClass} w-[min(244px,calc(100vw-1rem))] max-h-[45dvh] overflow-y-auto p-2 text-[11px] [&_button]:py-1`
              : 'left-4 bottom-28 w-76 p-3.5 text-xs'
          } ${surfaceClass}`}
        >
          <div
            title="按住拖曳視窗位置，雙擊標題欄還原預設位置"
            className={`flex items-center justify-between gap-2 border-b border-current/10 ${
              isCompactUi ? 'pb-1.5' : 'pb-2'
            }`}
          >
            <div className="flex items-center gap-1.5 font-semibold min-w-0">
              <GripHorizontal className={`h-3.5 w-3.5 opacity-55 shrink-0 ${mutedTextClass}`} />
              <Shield className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
              <span className="truncate">首都武裝警察連（{combatStats.policeAlive}/36 名）</span>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => togglePanelMinimized('police')}
                aria-label="縮小面板"
                className="rounded p-0.5 opacity-75 hover:opacity-100 cursor-pointer"
              >
                <Minimize2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPoliceControlActive(false)}
                aria-label="退出操控警察連"
                className="rounded p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {!isCompactUi && (
            <p className={`mt-2 leading-relaxed ${mutedTextClass}`}>
              獨立警備連隊（連長執「警察連」旗 + 35 名卡賓槍警員）：WASD／方向鍵／點地部署（Shift 疾行），可與國軍分進合擊。
            </p>
          )}

          {/* Police Formation Selector */}
          <div className={`${isCompactUi ? 'mt-1.5' : 'mt-2.5'} grid grid-cols-3 gap-1`}>
            {(
              [
                { id: 'cordon', label: '警戒封鎖線' },
                { id: 'escort', label: '總部護衛陣' },
                { id: 'wedge', label: '突擊尖刀陣' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setPoliceFormation(f.id);
                  audioRef.current?.playUiClick();
                }}
                className={`rounded-lg border py-1.5 font-medium transition-colors cursor-pointer ${
                  policeFormation === f.id
                    ? isNightTheme
                      ? 'border-indigo-400 bg-indigo-500/40 text-white'
                      : 'border-[#152f66] bg-[#152f66] text-white'
                    : isNightTheme
                      ? 'border-white/12 text-[#a3a8b5] hover:bg-white/8'
                      : 'border-[#1e1d1a]/15 text-[#545049] hover:bg-[#1e1d1a]/8'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Ceasefire / Fire Toggle + Coordinated Police Volley */}
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setPoliceFireAllowed((v) => !v);
                audioRef.current?.playUiClick();
              }}
              aria-pressed={policeFireAllowed}
              className={`rounded-lg border px-2 py-1.5 font-semibold transition-colors cursor-pointer ${
                policeFireAllowed
                  ? 'border-rose-500 bg-[#9e2622] text-white'
                  : isNightTheme
                    ? 'border-emerald-400/55 bg-emerald-500/25 text-emerald-200'
                    : 'border-[#245e3e]/50 bg-[#245e3e]/16 text-[#1a472e]'
              }`}
            >
              {policeFireAllowed ? '狀態：自由開火' : '狀態：停火警戒'}
            </button>

            <button
              type="button"
              onClick={() => {
                setPoliceVolleyNonce((n) => n + 1);
                audioRef.current?.playArmyCommand('charge');
              }}
              className="rounded-lg bg-[#1b3f8c] hover:bg-[#2350b0] text-white font-semibold py-1.5 px-2 transition-colors cursor-pointer"
            >
              警察連齊射一次
            </button>
          </div>

          {/* Touch-Friendly D-Pad + Follow Cam, Reinforce & Quick Redeploy */}
          <div className={`${isCompactUi ? 'mt-1.5 pt-1.5' : 'mt-2.5 pt-2'} flex items-center justify-between gap-2 border-t border-current/10`}>
            <div className={`grid grid-cols-3 gap-1 select-none ${isCompactUi ? 'w-22' : 'w-28'}`}>
              <div />
              <button
                type="button"
                onPointerDown={() => setPoliceDpad({ fwd: 1, right: 0 })}
                onPointerUp={() => setPoliceDpad({ fwd: 0, right: 0 })}
                onPointerLeave={() => setPoliceDpad({ fwd: 0, right: 0 })}
                onPointerCancel={() => setPoliceDpad({ fwd: 0, right: 0 })}
                aria-label="警察連向前"
                className={`rounded border py-1 font-bold text-center cursor-pointer active:scale-95 ${
                  isNightTheme
                    ? 'border-white/15 bg-white/10 text-indigo-200'
                    : 'border-[#1e1d1a]/20 bg-[#1e1d1a]/8 text-[#1e1d1a]'
                }`}
              >
                ▲
              </button>
              <div />
              <button
                type="button"
                onPointerDown={() => setPoliceDpad({ fwd: 0, right: -1 })}
                onPointerUp={() => setPoliceDpad({ fwd: 0, right: 0 })}
                onPointerLeave={() => setPoliceDpad({ fwd: 0, right: 0 })}
                onPointerCancel={() => setPoliceDpad({ fwd: 0, right: 0 })}
                aria-label="警察連向左"
                className={`rounded border py-1 font-bold text-center cursor-pointer active:scale-95 ${
                  isNightTheme
                    ? 'border-white/15 bg-white/10 text-indigo-200'
                    : 'border-[#1e1d1a]/20 bg-[#1e1d1a]/8 text-[#1e1d1a]'
                }`}
              >
                ◀
              </button>
              <button
                type="button"
                onPointerDown={() => setPoliceDpad({ fwd: -1, right: 0 })}
                onPointerUp={() => setPoliceDpad({ fwd: 0, right: 0 })}
                onPointerLeave={() => setPoliceDpad({ fwd: 0, right: 0 })}
                onPointerCancel={() => setPoliceDpad({ fwd: 0, right: 0 })}
                aria-label="警察連向後"
                className={`rounded border py-1 font-bold text-center cursor-pointer active:scale-95 ${
                  isNightTheme
                    ? 'border-white/15 bg-white/10 text-indigo-200'
                    : 'border-[#1e1d1a]/20 bg-[#1e1d1a]/8 text-[#1e1d1a]'
                }`}
              >
                ▼
              </button>
              <button
                type="button"
                onPointerDown={() => setPoliceDpad({ fwd: 0, right: 1 })}
                onPointerUp={() => setPoliceDpad({ fwd: 0, right: 0 })}
                onPointerLeave={() => setPoliceDpad({ fwd: 0, right: 0 })}
                onPointerCancel={() => setPoliceDpad({ fwd: 0, right: 0 })}
                aria-label="警察連向右"
                className={`rounded border py-1 font-bold text-center cursor-pointer active:scale-95 ${
                  isNightTheme
                    ? 'border-white/15 bg-white/10 text-indigo-200'
                    : 'border-[#1e1d1a]/20 bg-[#1e1d1a]/8 text-[#1e1d1a]'
                }`}
              >
                ▶
              </button>
            </div>

            <div className="flex-1 flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() => setPoliceFollowCam((v) => !v)}
                aria-pressed={policeFollowCam}
                className={`rounded-lg border px-2 py-1 font-medium transition-colors cursor-pointer ${
                  policeFollowCam
                    ? isNightTheme
                      ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                      : 'border-[#2f5d46]/45 bg-[#2f5d46]/14 text-[#244a37]'
                    : isNightTheme
                      ? 'border-white/12 text-[#8e95a5]'
                      : 'border-[#1e1d1a]/15 text-[#66625a]'
                }`}
              >
                {policeFollowCam ? '跟隨視角：開' : '自由視角'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setPoliceReinforceNonce((n) => n + 1);
                  audioRef.current?.playArmyCommand('rally');
                }}
                className={`rounded-lg border px-2 py-1 font-medium transition-colors cursor-pointer ${
                  isNightTheme
                    ? 'border-indigo-400/45 bg-indigo-500/20 text-indigo-200 hover:bg-indigo-500/30'
                    : 'border-[#152f66]/40 bg-[#152f66]/12 text-[#152f66] hover:bg-[#152f66]/20'
                }`}
              >
                召集增援補滿 (36名)
              </button>
            </div>
          </div>

          {/* Quick Redeployment & Nanjing City Garrison Shortcuts */}
          <div className="mt-2 space-y-1.5">
            <button
              type="button"
              onClick={() => {
                setPoliceGarrisonNanjing((v) => {
                  const next = !v;
                  if (next) {
                    setNanjingBuildActive(true);
                    audioRef.current?.playArmyCommand('nanjing');
                  } else {
                    setPoliceDeployMarketNonce((n) => n + 1);
                    audioRef.current?.playArmyCommand('patrol');
                  }
                  return next;
                });
              }}
              aria-pressed={policeGarrisonNanjing}
              className={`w-full flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 font-semibold transition-colors cursor-pointer ${
                policeGarrisonNanjing
                  ? isNightTheme
                    ? 'border-amber-400/65 bg-amber-500/28 text-amber-100'
                    : 'border-[#8f3808] bg-[#8f3808] text-white'
                  : isNightTheme
                    ? 'border-amber-400/45 bg-amber-500/18 text-amber-200 hover:bg-amber-500/28'
                    : 'border-[#8f3808]/40 bg-[#8f3808]/12 text-[#8f3808] hover:bg-[#8f3808]/20'
              }`}
            >
              <Castle className="h-3.5 w-3.5" />
              <span>
                {policeGarrisonNanjing
                  ? '已進駐南京城防（點此撤回市集）'
                  : '進駐南京城防（登城牆＋守內城）'}
              </span>
            </button>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setPoliceGarrisonNanjing(false);
                  setNanjingBuildActive(true);
                  setPoliceDeployHqNonce((n) => n + 1);
                  audioRef.current?.playArmyCommand('nanjing');
                }}
                className={`rounded-lg border px-2 py-1.5 font-medium transition-colors cursor-pointer ${
                  isNightTheme
                    ? 'border-indigo-400/40 bg-indigo-500/18 text-indigo-200 hover:bg-indigo-500/28'
                    : 'border-[#152f66]/35 bg-[#152f66]/10 text-[#152f66] hover:bg-[#152f66]/18'
                }`}
              >
                專守總司令部
              </button>
              <button
                type="button"
                onClick={() => {
                  setPoliceGarrisonNanjing(false);
                  setPoliceDeployMarketNonce((n) => n + 1);
                  audioRef.current?.playArmyCommand('patrol');
                }}
                className={`rounded-lg border px-2 py-1.5 font-medium transition-colors cursor-pointer ${
                  isNightTheme
                    ? 'border-white/15 bg-white/8 hover:bg-white/14'
                    : 'border-[#1e1d1a]/15 bg-[#1e1d1a]/6 hover:bg-[#1e1d1a]/12'
                }`}
              >
                返回胡同市集
              </button>
            </div>
          </div>
        </DraggablePanel>
      )}

      {/* Windows EXE Packaging Guide Modal */}
      {exeModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="exe-modal-title"
          className="fixed inset-0 z-30 flex items-center justify-center bg-black/55 px-4"
          onClick={() => setExeModalOpen(false)}
        >
          <div
            className={`w-full max-w-md max-h-[86dvh] overflow-y-auto rounded-xl border p-4 sm:p-5 ${surfaceClass}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="exe-modal-title" className="font-display-serif text-lg font-bold">
                  {exeDirectDownloaded ? 'Windows EXE 執行檔已開始下載' : 'Windows EXE 打包套件已下載'}
                </h2>
                <p className={`mt-1 text-xs leading-relaxed ${mutedTextClass}`}>
                  {exeDirectDownloaded ? (
                    <>
                      已直接下載 Windows 獨立執行檔 <span className="font-mono-tech font-medium">Siheyuan3D.exe</span>，雙擊即可離線啟動完整 3D 場景。
                    </>
                  ) : (
                    <>
                      已為您打包完整離線套件
                      <span className="font-mono-tech">（京華四合院_EXE打包套件.zip）</span>。
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExeModalOpen(false)}
                aria-label="關閉視窗"
                className={`rounded-md p-1 transition-colors cursor-pointer ${
                  isNightTheme ? 'hover:bg-white/10' : 'hover:bg-black/8'
                }`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className={`mt-4 space-y-3 rounded-lg border p-3.5 text-xs leading-relaxed ${segWrapClass} ${isNightTheme ? 'border-white/10' : 'border-[#1e1d1a]/10'}`}>
              {exeDirectDownloaded ? (
                <div>
                  <p className="font-semibold">Windows 執行步驟</p>
                  <ol className={`mt-1 list-decimal pl-4 space-y-1 ${mutedTextClass}`}>
                    <li>在瀏覽器「下載內容」或檔案總管雙擊 <span className="font-mono-tech font-medium">Siheyuan3D.exe</span>。</li>
                    <li>若跳出 Windows SmartScreen 保護提示，點選「詳細資訊」→「仍要執行」即可啟動。</li>
                    <li>執行後會自動展開內嵌離線 3D 場景並以獨立應用程式視窗啟動，免安裝額外環境。</li>
                  </ol>
                </div>
              ) : (
                <>
                  <div>
                    <p className="font-semibold">方式一：免安裝任何軟體，一鍵生成 EXE（推薦）</p>
                    <ol className={`mt-1 list-decimal pl-4 space-y-0.5 ${mutedTextClass}`}>
                      <li>將 ZIP 解壓縮到電腦資料夾（勿於壓縮檔內直接執行）。</li>
                      <li>雙擊執行 <span className="font-mono-tech font-medium">build_exe.bat</span>，系統會將 3D 網頁直接內嵌編譯成完全獨立單檔 <span className="font-mono-tech font-medium">Siheyuan3D.exe</span>。</li>
                    </ol>
                  </div>
                  <div className={`h-px ${dividerClass}`} />
                  <div>
                    <p className="font-semibold">方式二：打包完全免瀏覽器 Portable EXE（需 Node.js）</p>
                    <p className={`mt-1 ${mutedTextClass}`}>
                      進入解壓後的 <span className="font-mono-tech">electron</span> 資料夾執行
                      <span className="font-mono-tech"> npm install && npm run build:exe</span>
                      ，即可輸出 <span className="font-mono-tech">Siheyuan3D.exe</span>。
                    </p>
                  </div>
                </>
              )}
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setExeModalOpen(false)}
                className={`rounded-lg px-4 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  isNightTheme
                    ? 'bg-[#2a3142] text-[#f3efe7] hover:bg-[#353e54]'
                    : 'bg-[#1e1d1a] text-[#f7f4ec] hover:bg-[#33312c]'
                }`}
              >
                我知道了
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Android APK Packaging Guide Modal */}
      {apkModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="apk-modal-title"
          className="fixed inset-0 z-30 flex items-center justify-center bg-black/55 px-4"
          onClick={() => setApkModalOpen(false)}
        >
          <div
            className={`w-full max-w-md max-h-[86dvh] overflow-y-auto rounded-xl border p-4 sm:p-5 ${surfaceClass}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="apk-modal-title" className="font-display-serif text-lg font-bold">
                  {apkDirectDownloaded ? 'Android APK 安裝檔已開始下載' : 'Android APK 打包套件已下載'}
                </h2>
                <p className={`mt-1 text-xs leading-relaxed ${mutedTextClass}`}>
                  {apkDirectDownloaded ? (
                    <>
                      已直接下載已簽章安裝檔 <span className="font-mono-tech font-medium">Siheyuan3D.apk</span>，手機點擊即可離線安裝執行完整 3D 場景。
                    </>
                  ) : (
                    <>
                      已為您匯出完整 Capacitor Android 打包專案
                      <span className="font-mono-tech">（京華四合院_APK打包套件.zip）</span>，內含觸控優化離線 3D 主程式。
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setApkModalOpen(false)}
                aria-label="關閉視窗"
                className={`rounded-md p-1 transition-colors cursor-pointer ${
                  isNightTheme ? 'hover:bg-white/10' : 'hover:bg-black/8'
                }`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className={`mt-4 space-y-3 rounded-lg border p-3.5 text-xs leading-relaxed ${segWrapClass} ${isNightTheme ? 'border-white/10' : 'border-[#1e1d1a]/10'}`}>
              {apkDirectDownloaded ? (
                <div>
                  <p className="font-semibold">Android 手機安裝步驟</p>
                  <ol className={`mt-1 list-decimal pl-4 space-y-1 ${mutedTextClass}`}>
                    <li>在手機瀏覽器「下載內容」或「檔案管理」中點擊 <span className="font-mono-tech font-medium">Siheyuan3D.apk</span>。</li>
                    <li>若跳出安全提示，允許「安裝未知應用程式」即可完成安裝。</li>
                    <li>安裝後點擊桌面「京華四合院 3D」圖示，免連網即可全螢幕 3D 遊玩。</li>
                  </ol>
                </div>
              ) : (
                <>
                  <div>
                    <p className="font-semibold">方式一：一鍵自動生成 Siheyuan3D.apk（需 Node.js + Android SDK）</p>
                    <ol className={`mt-1 list-decimal pl-4 space-y-0.5 ${mutedTextClass}`}>
                      <li>將壓縮檔解壓至全英文路徑資料夾。</li>
                      <li>Windows 雙擊 <span className="font-mono-tech font-medium">build_apk.bat</span>（macOS/Linux 執行 <span className="font-mono-tech font-medium">bash build_apk.sh</span>）。</li>
                      <li>自動生成 <span className="font-mono-tech font-medium">Siheyuan3D.apk</span>，傳至 Android 手機安裝即可！</li>
                    </ol>
                  </div>
                  <div className={`h-px ${dividerClass}`} />
                  <div>
                    <p className="font-semibold">方式二：Android Studio 匯出簽章正式版</p>
                    <p className={`mt-1 ${mutedTextClass}`}>
                      執行 <span className="font-mono-tech">npm install && npx cap add android && npx cap open android</span>，於 Android Studio 點選 Build APK(s)。
                    </p>
                  </div>
                </>
              )}
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setApkModalOpen(false)}
                className={`rounded-lg px-4 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  isNightTheme
                    ? 'bg-[#2a3142] text-[#f3efe7] hover:bg-[#353e54]'
                    : 'bg-[#1e1d1a] text-[#f7f4ec] hover:bg-[#33312c]'
                }`}
              >
                我知道了
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Standalone Offline HTML Download Confirmation Modal */}
      {htmlModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="html-modal-title"
          className="fixed inset-0 z-30 flex items-center justify-center bg-black/55 px-4"
          onClick={() => setHtmlModalOpen(false)}
        >
          <div
            className={`w-full max-w-md max-h-[86dvh] overflow-y-auto rounded-xl border p-4 sm:p-5 ${surfaceClass}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="html-modal-title" className="font-display-serif text-lg font-bold">
                  {htmlZipDownloaded ? '離線 HTML 壓縮包已開始下載' : '離線獨立 HTML 檔已開始下載'}
                </h2>
                <p className={`mt-1 text-xs leading-relaxed ${mutedTextClass}`}>
                  {htmlZipDownloaded ? (
                    <>
                      已開始下載壓縮包 <span className="font-mono-tech font-medium">Siheyuan3D_HTML.zip</span>，內僅含單一檔案 <span className="font-mono-tech font-medium">Siheyuan3D.html</span>，解壓縮後雙擊即可直接遊玩。
                    </>
                  ) : (
                    <>
                      已直接下載離線獨立網頁檔 <span className="font-mono-tech font-medium">Siheyuan3D.html</span>，電腦或手機點擊即可離線開啟執行完整 3D 場景。
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHtmlModalOpen(false)}
                aria-label="關閉視窗"
                className={`rounded-md p-1 transition-colors cursor-pointer ${
                  isNightTheme ? 'hover:bg-white/10' : 'hover:bg-black/8'
                }`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className={`mt-4 space-y-3 rounded-lg border p-3.5 text-xs leading-relaxed ${segWrapClass} ${isNightTheme ? 'border-white/10' : 'border-[#1e1d1a]/10'}`}>
              <div>
                <p className="font-semibold">離線開啟步驟</p>
                <ol className={`mt-1 list-decimal pl-4 space-y-1 ${mutedTextClass}`}>
                  {htmlZipDownloaded ? (
                    <li>先解壓縮 <span className="font-mono-tech font-medium">Siheyuan3D_HTML.zip</span>，再雙擊資料夾內的 <span className="font-mono-tech font-medium">Siheyuan3D.html</span>。</li>
                  ) : (
                    <li>在瀏覽器「下載內容」或「檔案管理」中點擊 <span className="font-mono-tech font-medium">Siheyuan3D.html</span>。</li>
                  )}
                  <li>直接使用 Chrome、Edge、Safari 或手機瀏覽器開啟，免安裝、免啟動伺服器。</li>
                  <li>檔案已內嵌完整 3D 場景與所有功能，免連網即可離線流暢遊玩。</li>
                </ol>
              </div>
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setHtmlModalOpen(false)}
                className={`rounded-lg px-4 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  isNightTheme
                    ? 'bg-[#2a3142] text-[#f3efe7] hover:bg-[#353e54]'
                    : 'bg-[#1e1d1a] text-[#f7f4ec] hover:bg-[#33312c]'
                }`}
              >
                我知道了
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Standalone Python Launcher Download Modal */}
      {pyModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="py-modal-title"
          className="fixed inset-0 z-30 flex items-center justify-center bg-black/55 px-4"
          onClick={() => setPyModalOpen(false)}
        >
          <div
            className={`w-full max-w-md max-h-[86dvh] overflow-y-auto rounded-xl border p-4 sm:p-5 ${surfaceClass}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="py-modal-title" className="font-display-serif text-lg font-bold">
                  單檔 Python 桌面版已開始下載
                </h2>
                <p className={`mt-1 text-xs leading-relaxed ${mutedTextClass}`}>
                  已匯出完整單檔腳本 <span className="font-mono-tech font-medium">Siheyuan3D.py</span>，內嵌完整壓縮 3D 場景與本機微伺服器，跨平台離線即可執行。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPyModalOpen(false)}
                aria-label="關閉視窗"
                className={`rounded-md p-1 transition-colors cursor-pointer ${
                  isNightTheme ? 'hover:bg-white/10' : 'hover:bg-black/8'
                }`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className={`mt-4 space-y-3 rounded-lg border p-3.5 text-xs leading-relaxed ${segWrapClass} ${isNightTheme ? 'border-white/10' : 'border-[#1e1d1a]/10'}`}>
              <div>
                <p className="font-semibold">Python 執行方式</p>
                <ol className={`mt-1 list-decimal pl-4 space-y-1 ${mutedTextClass}`}>
                  <li>需先安裝 <span className="font-mono-tech font-medium">Python 3</span>（若雙擊出現記事本或詢問開啟方式，代表尚未安裝 Python 3，可至 python.org 下載安裝，安裝時勾選 Add Python to PATH）。</li>
                  <li>安裝後直接雙擊 <span className="font-mono-tech font-medium">Siheyuan3D.py</span>，或在該資料夾終端機輸入 <span className="font-mono-tech font-medium">python Siheyuan3D.py</span>（或 <span className="font-mono-tech font-medium">py Siheyuan3D.py</span>）啟動。</li>
                  <li>若想使用純 Python 原生獨立視窗（不經瀏覽器），可先執行 <span className="font-mono-tech font-medium">pip install pywebview</span> 後再啟動。</li>
                </ol>
              </div>
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setPyModalOpen(false)}
                className={`rounded-lg px-4 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  isNightTheme
                    ? 'bg-[#2a3142] text-[#f3efe7] hover:bg-[#353e54]'
                    : 'bg-[#1e1d1a] text-[#f7f4ec] hover:bg-[#33312c]'
                }`}
              >
                我知道了
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Proximity Prompt when Chiang walks up to 中正軍械莊 inside Nanjing City */}
      {nearWeaponShop && !weaponShopOpen && (
        <div className="pointer-events-none fixed bottom-24 left-1/2 -translate-x-1/2 z-30">
          <button
            type="button"
            onClick={() => {
              setWeaponShopOpen(true);
              audioRef.current?.playUiClick();
            }}
            className={`pointer-events-auto flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-bold shadow-xl backdrop-blur-md transition-transform hover:scale-105 cursor-pointer ${
              isNightTheme
                ? 'border-orange-400/75 bg-[#2a150b]/92 text-amber-100'
                : 'border-[#9e2a16]/65 bg-[#fff2dc]/95 text-[#5b1d09]'
            }`}
          >
            <Flame className="h-4 w-4 text-orange-500" />
            <span>按 E 進「中正軍械莊」選購青銅火銃與步槍</span>
            <span className="ml-1 flex items-center gap-0.5 rounded-full bg-orange-500/20 px-2 py-0.5 font-mono-tech text-[11px]">
              <Coins className="h-3 w-3" />
              {silverCoins}
            </span>
          </button>
        </div>
      )}

      {/* Floating Proximity Prompt when Chiang walks up to 中正皮靴莊 inside Nanjing City */}
      {nearShoeShop && !shoeShopOpen && !nearWeaponShop && (
        <div className="pointer-events-none fixed bottom-24 left-1/2 -translate-x-1/2 z-30">
          <button
            type="button"
            onClick={() => {
              setShoeShopOpen(true);
              audioRef.current?.playUiClick();
            }}
            className={`pointer-events-auto flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-bold shadow-xl backdrop-blur-md transition-transform hover:scale-105 cursor-pointer ${
              isNightTheme
                ? 'border-amber-400/70 bg-[#231910]/90 text-amber-100'
                : 'border-amber-700/60 bg-[#fdf3de]/95 text-[#4a260b]'
            }`}
          >
            <ShoppingBag className="h-4 w-4 text-amber-500" />
            <span>按 E 進「中正皮靴莊」選購長靴與皮鞋</span>
            <span className="ml-1 flex items-center gap-0.5 rounded-full bg-amber-500/20 px-2 py-0.5 font-mono-tech text-[11px]">
              <Coins className="h-3 w-3" />
              {silverCoins}
            </span>
          </button>
        </div>
      )}

      {/* Republic-era Shoe & Tall-Boot Shop Modal */}
      <ShoeShopModal
        open={shoeShopOpen}
        onClose={() => setShoeShopOpen(false)}
        isNightTheme={isNightTheme}
        silverCoins={silverCoins}
        ownedShoes={ownedShoes}
        equippedShoe={chiangShoe}
        onBuyOrEquip={handleBuyOrEquipShoe}
      />

      {/* Republic-era Weapon Shop Modal (中正軍械莊 · 專售火銃) */}
      <WeaponShopModal
        open={weaponShopOpen}
        onClose={() => setWeaponShopOpen(false)}
        isNightTheme={isNightTheme}
        silverCoins={silverCoins}
        ownedWeapons={ownedWeapons}
        equippedWeapon={chiangWeapon}
        onBuyOrEquip={handleBuyOrEquipWeapon}
      />
    </main>
  );
}
