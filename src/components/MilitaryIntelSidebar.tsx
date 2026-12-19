import { useState } from 'react';
import {
  Award,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  GripHorizontal,
  HeartPulse,
  Maximize2,
  Minimize2,
  Radio,
  Trash2,
} from 'lucide-react';
import { CameraPresetId } from '../scene/cameraPresets';
import { FarmlandStatusSnapshot } from '../scene/farmlandSystem';
import { HONOR_MEDALS, HonorEvaluation } from '../scene/honorMedals';
import { ArmyOrder, CombatStats, EnemyOrder } from '../scene/sentrySystem';
import { DraggablePanel } from './DraggablePanel';
import { HonorMedalBoard } from './HonorMedalBadge';

export type IntelCategory = 'enemy' | 'redeploy' | 'medical';

export interface IntelReport {
  id: number;
  category: IntelCategory;
  title: string;
  detail: string;
  timestamp: string;
  cameraPreset?: CameraPresetId;
}

interface MilitaryIntelSidebarProps {
  open: boolean;
  onToggleOpen: () => void;
  unreadCount: number;
  reports: IntelReport[];
  onClearReports: () => void;
  onJumpCamera: (preset: CameraPresetId) => void;
  isNightTheme: boolean;
  surfaceClass: string;
  mutedTextClass: string;
  segWrapClass: string;
  combatStats: CombatStats;
  sentryDefense: boolean;
  enemyOrder: EnemyOrder;
  enemyTanksAttack: boolean;
  ijaAttack: boolean;
  enemyAirAttack?: boolean;
  enemyNavyAttack?: boolean;
  enemyArtilleryActive: boolean;
  armyOrder: ArmyOrder;
  armyControlActive: boolean;
  grainStock?: number;
  farmlandStatus?: FarmlandStatusSnapshot;
  honorEvaluation?: HonorEvaluation;
  defenseDays?: number;
  dayProgressSec?: number;
  newMedalsCount?: number;
  onHonorsViewed?: () => void;
  compact?: boolean;
}

type FilterTab = 'all' | IntelCategory;

const FILTER_TABS: Array<{ id: FilterTab; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'enemy', label: '敵軍動向' },
  { id: 'redeploy', label: '國軍調防' },
  { id: 'medical', label: '醫院救治' },
];

function getEnemyThreatLabel(
  sentryDefense: boolean,
  enemyOrder: EnemyOrder,
  enemyTanksAttack: boolean,
  ijaAttack: boolean,
  enemyArtilleryActive: boolean,
  enemyAirAttack = false,
  enemyNavyAttack = false,
): string {
  if (enemyAirAttack && enemyNavyAttack) return '海空聯合';
  if (enemyTanksAttack && ijaAttack) return '聯合強攻';
  if (enemyAirAttack) return '敵機空襲';
  if (enemyNavyAttack) return '敵艦砲擊';
  if (enemyTanksAttack) return '坦克進攻';
  if (ijaAttack) return '軸心出擊';
  if (enemyArtilleryActive) return '砲火襲擊';
  if (enemyOrder === 'defense') return '小城城防';
  if (enemyOrder === 'assault') return '正面強攻';
  if (enemyOrder === 'surge') return '營地集結';
  if (sentryDefense) return '前線交火';
  return '警戒待命';
}

function getArmyPostureLabel(armyOrder: ArmyOrder, armyControlActive: boolean): string {
  if (armyControlActive) return '親率作戰';
  switch (armyOrder) {
    case 'nanjing':
      return '駐守南京';
    case 'charge':
      return '全軍衝鋒';
    case 'hold':
      return '固守陣地';
    case 'drill':
      return '列隊操演';
    case 'surge':
      return '增援待命';
    default:
      return '巡邏戒備';
  }
}

export function MilitaryIntelSidebar({
  open,
  onToggleOpen,
  unreadCount,
  reports,
  onClearReports,
  onJumpCamera,
  isNightTheme,
  surfaceClass,
  mutedTextClass,
  segWrapClass,
  combatStats,
  sentryDefense,
  enemyOrder,
  enemyTanksAttack,
  ijaAttack,
  enemyAirAttack = false,
  enemyNavyAttack = false,
  enemyArtilleryActive,
  armyOrder,
  armyControlActive,
  grainStock = 0,
  farmlandStatus,
  honorEvaluation,
  defenseDays = 1,
  dayProgressSec = 0,
  newMedalsCount = 0,
  onHonorsViewed,
  compact = false,
}: MilitaryIntelSidebarProps) {
  const [filter, setFilter] = useState<FilterTab>('all');
  const [sidebarView, setSidebarView] = useState<'intel' | 'honors'>('intel');
  const [minimized, setMinimized] = useState<boolean>(false);

  const filteredReports =
    filter === 'all' ? reports : reports.filter((r) => r.category === filter);

  const enemyThreatLabel = getEnemyThreatLabel(
    sentryDefense,
    enemyOrder,
    enemyTanksAttack,
    ijaAttack,
    enemyArtilleryActive,
    enemyAirAttack,
    enemyNavyAttack,
  );
  const enemyThreatHot =
    sentryDefense ||
    enemyTanksAttack ||
    ijaAttack ||
    enemyAirAttack ||
    enemyNavyAttack ||
    enemyArtilleryActive ||
    enemyOrder === 'assault' ||
    enemyOrder === 'defense';

  const armyPostureLabel = getArmyPostureLabel(armyOrder, armyControlActive);

  // Live Field Hospital workload bar (4 total medics)
  const hospitalWorkloadPct = Math.min(
    100,
    Math.round((combatStats.hospitalActiveMedics / 4) * 100),
  );
  const hospitalStageText =
    combatStats.hospitalTreating > 0
      ? `院內搶救 ${combatStats.hospitalTreating} 組`
      : combatStats.hospitalCarrying > 0
        ? `擔架後送 ${combatStats.hospitalCarrying} 組`
        : combatStats.hospitalActiveMedics > 0
          ? `前線出勤 ${combatStats.hospitalActiveMedics}/4`
          : '4 名衛生兵待命';

  const borderLineClass = isNightTheme ? 'border-white/10' : 'border-[#1e1d1a]/10';

  const getCategoryMeta = (cat: IntelCategory) => {
    if (cat === 'enemy') {
      return {
        label: '敵軍動向',
        colorClass: isNightTheme ? 'text-rose-300' : 'text-[#a3261d]',
      };
    }
    if (cat === 'redeploy') {
      return {
        label: '國軍調防',
        colorClass: isNightTheme ? 'text-sky-300' : 'text-[#1c4b82]',
      };
    }
    return {
      label: '醫院救治',
      colorClass: isNightTheme ? 'text-emerald-300' : 'text-[#1d6340]',
    };
  };

  if (!open) {
    return (
      <aside
        aria-label="軍事情報中心收合標籤"
        className="pointer-events-none fixed left-0 top-1/2 -translate-y-1/2 z-20 flex items-center"
      >
        <button
          type="button"
          onClick={onToggleOpen}
          aria-expanded={false}
          title="拉開軍事情報中心視窗 (快速鍵 I)"
          className={`pointer-events-auto flex flex-col items-center justify-center rounded-r-xl border border-l-0 font-medium transition-colors cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-amber-500 ${
            compact
              ? 'w-6 gap-1 px-0.5 py-2 text-[10px] rounded-r-lg'
              : 'w-9 gap-1.5 px-1.5 py-3 text-xs'
          } ${surfaceClass}`}
        >
          <Radio
            className={`h-3.5 w-3.5 shrink-0 ${
              unreadCount > 0
                ? isNightTheme
                  ? 'text-amber-300'
                  : 'text-[#9c3222]'
                : ''
            }`}
          />
          <span className="[writing-mode:vertical-rl] tracking-[0.2em] leading-none">
            情報
          </span>
          {unreadCount > 0 && (
            <span
              className={`font-mono-tech text-[10px] font-bold tabular-nums leading-none ${
                isNightTheme ? 'text-amber-300' : 'text-[#9c3222]'
              }`}
            >
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
          <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-75" />
        </button>
      </aside>
    );
  }

  return (
    <DraggablePanel
      ariaLabel="軍事情報中心視窗"
      className={`fixed flex flex-col border rounded-xl ${
        minimized
          ? compact
            ? 'left-2 top-11 w-[min(220px,calc(100vw-1rem))] px-2.5 py-1.5'
            : 'left-4 top-20 w-[236px] px-3 py-2'
          : compact
            ? 'left-2 top-11 w-[min(256px,calc(100vw-1rem))] max-h-[54dvh] px-2.5 py-2'
            : 'left-4 top-20 w-[308px] sm:w-[332px] max-h-[72vh] px-4 py-3.5'
      } ${surfaceClass}`}
    >
      {/* Header (Drag Handle) */}
      <div
        title="按住拖曳視窗位置，雙擊標題欄還原預設位置"
        className={`flex items-center justify-between gap-2 ${
          minimized ? '' : `border-b ${compact ? 'pb-1.5' : 'pb-2.5'} ${borderLineClass}`
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <GripHorizontal className={`h-3.5 w-3.5 shrink-0 opacity-55 ${mutedTextClass}`} />
          <Radio
            className={`h-4 w-4 shrink-0 ${
              isNightTheme ? 'text-amber-300' : 'text-[#8f2617]'
            }`}
          />
          <h2 className="font-display-serif text-sm font-bold tracking-wide truncate">
            軍事情報中心
          </h2>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setMinimized((v) => !v)}
            aria-label={minimized ? '展開軍事情報中心' : '縮小軍事情報中心'}
            title={minimized ? '展開視窗' : '縮小視窗'}
            className={`rounded-md p-1 transition-colors cursor-pointer ${
              isNightTheme
                ? 'text-[#a3a8b5] hover:bg-white/10 hover:text-[#f3efe7]'
                : 'text-[#5c574f] hover:bg-[#1e1d1a]/8 hover:text-[#1e1d1a]'
            }`}
          >
            {minimized ? <Maximize2 className="h-3.5 w-3.5" /> : <Minimize2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onToggleOpen}
            title="收合軍事情報中心 (快速鍵 I)"
            className={`flex items-center gap-0.5 rounded-md px-1.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500 ${
              isNightTheme
                ? 'text-[#a3a8b5] hover:bg-white/10 hover:text-[#f3efe7]'
                : 'text-[#5c574f] hover:bg-[#1e1d1a]/8 hover:text-[#1e1d1a]'
            }`}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span>收合</span>
          </button>
        </div>
      </div>

      {!minimized && (
        <>
          {/* Primary Sidebar View Switcher: Battlefield Intel vs Honor Medals Board */}
          {honorEvaluation && (
            <div
              role="tablist"
              aria-label="情報與功績切換"
              className={`mt-2 grid grid-cols-2 gap-1 rounded-lg p-0.5 ${segWrapClass}`}
            >
              <button
                type="button"
                role="tab"
                aria-selected={sidebarView === 'intel'}
                onClick={() => setSidebarView('intel')}
                className={`rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                  sidebarView === 'intel'
                    ? isNightTheme
                      ? 'bg-[#2a3142] text-amber-200 font-semibold'
                      : 'bg-white text-[#1e1d1a] font-semibold shadow-xs'
                    : `${mutedTextClass} hover:opacity-90`
                }`}
              >
                <Radio className="h-3 w-3 shrink-0" />
                <span>即時戰報</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sidebarView === 'honors'}
                onClick={() => {
                  setSidebarView('honors');
                  onHonorsViewed?.();
                }}
                className={`rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                  sidebarView === 'honors'
                    ? isNightTheme
                      ? 'bg-[#362c1e] text-amber-200 font-semibold border border-amber-300/35'
                      : 'bg-[#faeed2] text-[#7a3306] font-semibold shadow-xs border border-[#8f3808]/25'
                    : `${mutedTextClass} hover:opacity-90`
                }`}
              >
                <Award className={`h-3 w-3 shrink-0 ${newMedalsCount > 0 ? 'text-amber-400 animate-pulse' : ''}`} />
                <span>勳章功績榜</span>
                <span className="font-mono-tech text-[10px] opacity-85 tabular-nums">
                  {honorEvaluation.unlockedMedals.length}/{HONOR_MEDALS.length}
                </span>
              </button>
            </div>
          )}

          {sidebarView === 'honors' && honorEvaluation ? (
            <HonorMedalBoard
              evaluation={honorEvaluation}
              currentKills={combatStats.enemyKills}
              defenseDays={defenseDays}
              dayProgressSec={dayProgressSec}
              isNightTheme={isNightTheme}
              mutedTextClass={mutedTextClass}
              compact={compact}
            />
          ) : (
          <>
          {/* Live 3-Column Tactical Summary Strip (Unboxed typographic layout, tabular numerals) */}
          <div
            className={`grid grid-cols-3 border-b leading-snug ${
              compact ? 'gap-1.5 py-1.5 text-[10px]' : 'gap-2 py-2.5 text-[11px]'
            } ${borderLineClass}`}
          >
            <div className="min-w-0">
              <div className={mutedTextClass}>敵軍動向</div>
              <div
                className={`mt-0.5 font-semibold truncate ${
                  enemyThreatHot
                    ? isNightTheme
                      ? 'text-rose-300'
                      : 'text-[#a3261d]'
                    : ''
                }`}
              >
                {enemyThreatLabel}
              </div>
              <div className={`font-mono-tech tabular-nums mt-0.5 ${mutedTextClass}`}>
                敵存 {combatStats.enemiesAlive} · 擊斃 {combatStats.enemyKills}
              </div>
              <div
                className={`font-mono-tech tabular-nums mt-0.5 ${
                  (combatStats.southCityIntegrityPct ?? 100) < 50
                    ? isNightTheme
                      ? 'text-amber-300'
                      : 'text-[#8f3808]'
                    : mutedTextClass
                }`}
              >
                敵城完整 {combatStats.southCityIntegrityPct ?? 100}%
              </div>
            </div>

            <div className={`min-w-0 border-l pl-2 ${borderLineClass}`}>
              <div className={mutedTextClass}>國軍部署</div>
              <div
                className={`mt-0.5 font-semibold truncate ${
                  isNightTheme ? 'text-sky-300' : 'text-[#1c4b82]'
                }`}
              >
                {armyPostureLabel}
              </div>
              <div className={`font-mono-tech tabular-nums mt-0.5 ${mutedTextClass}`}>
                兵 {combatStats.regularsAlive} · 警 {combatStats.policeAlive}
              </div>
              <div className={`font-mono-tech tabular-nums mt-0.5 truncate ${mutedTextClass}`}>
                軍糧 {grainStock}斤 · 農田{' '}
                {farmlandStatus?.isHarvesting ? '收割中' : `${farmlandStatus?.cropGrowthPct ?? 72}%`}
              </div>
            </div>

            <div className={`min-w-0 border-l pl-2 ${borderLineClass}`}>
              <div className={mutedTextClass}>醫院救治</div>
              <div
                className={`mt-0.5 font-semibold tabular-nums truncate ${
                  isNightTheme ? 'text-emerald-300' : 'text-[#1d6340]'
                }`}
              >
                累計 {combatStats.hospitalRescues} 人
              </div>
              <div className={`font-mono-tech tabular-nums mt-0.5 truncate ${mutedTextClass}`}>
                出勤 {combatStats.hospitalActiveMedics}/4
              </div>
            </div>
          </div>

          {/* Compact Honor & Defense Day Banner (click to open full Medals Board) */}
          {honorEvaluation && (
            <button
              type="button"
              onClick={() => {
                setSidebarView('honors');
                onHonorsViewed?.();
              }}
              className={`mt-1.5 w-full rounded-md border px-2 py-1 flex items-center justify-between gap-2 text-[10px] transition-colors cursor-pointer ${
                isNightTheme
                  ? 'border-amber-300/28 bg-amber-500/10 hover:bg-amber-500/18 text-amber-100'
                  : 'border-[#8f3808]/22 bg-[#f8eed6] hover:bg-[#f2e2be] text-[#5e2a09]'
              }`}
            >
              <span className="flex items-center gap-1 min-w-0 font-semibold truncate">
                <Award className={`h-3 w-3 shrink-0 ${isNightTheme ? 'text-amber-300' : 'text-[#8f3808]'}`} />
                <span className="truncate">{honorEvaluation.highestTitle}</span>
              </span>
              <span className="font-mono-tech tabular-nums shrink-0 opacity-90">
                第 {defenseDays} 天 · {honorEvaluation.unlockedMedals.length}/{HONOR_MEDALS.length} 章
                {newMedalsCount > 0 ? ' · 新' : ''}
              </span>
            </button>
          )}

          {/* Live Field Hospital Progress Bar */}
          <div className={`border-b ${compact ? 'py-1.5' : 'py-2'} ${borderLineClass}`}>
            <div className={`flex items-center justify-between gap-2 ${compact ? 'text-[10px]' : 'text-[11px]'}`}>
              <span className={`font-medium ${isNightTheme ? 'text-emerald-300' : 'text-[#1d6340]'}`}>
                戰地醫院救治進度 · {hospitalStageText}
              </span>
              <button
                type="button"
                onClick={() => onJumpCamera('fieldHospital')}
                className={`flex items-center gap-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isNightTheme
                    ? 'text-[#b5bcc9] hover:text-emerald-300'
                    : 'text-[#4f4b44] hover:text-[#1d6340]'
                }`}
              >
                <HeartPulse className="h-3 w-3" />
                <span>檢視醫院</span>
              </button>
            </div>
            <div
              className={`mt-1.5 h-1.5 w-full overflow-hidden rounded-full ${
                isNightTheme ? 'bg-white/10' : 'bg-[#1e1d1a]/10'
              }`}
              role="progressbar"
              aria-label="戰地醫院衛生兵出勤負載"
              aria-valuenow={hospitalWorkloadPct}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isNightTheme ? 'bg-emerald-400' : 'bg-[#1d6340]'
                }`}
                style={{ width: `${Math.max(combatStats.hospitalActiveMedics > 0 ? 25 : 0, hospitalWorkloadPct)}%` }}
              />
            </div>
            <div className={`mt-1 flex items-center justify-between text-[11px] font-mono-tech tabular-nums ${mutedTextClass}`}>
              <span>擔架後送 {combatStats.hospitalCarrying}</span>
              <span>院內搶救 {combatStats.hospitalTreating}</span>
              <span>康復歸隊 {combatStats.hospitalRevivals}</span>
            </div>
          </div>

          {/* Category Filter Segmented Control */}
          <div
            role="tablist"
            aria-label="戰報分類篩選"
            className={`mt-2.5 grid grid-cols-4 gap-0.5 rounded-lg p-0.5 ${segWrapClass}`}
          >
            {FILTER_TABS.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.id)}
                  className={`rounded-md px-1.5 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500 ${
                    active
                      ? isNightTheme
                        ? 'bg-[#2a3142] text-amber-200 font-semibold'
                        : 'bg-white text-[#1e1d1a] font-semibold shadow-xs'
                      : `${mutedTextClass} hover:opacity-90`
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Real-Time Battlefield Intel Feed */}
          <div
            data-no-drag="true"
            aria-live="polite"
            className={`mt-2 flex-1 overflow-y-auto divide-y pr-1 cursor-default ${
              compact ? 'min-h-[96px] max-h-[24dvh]' : 'min-h-[180px] max-h-[38vh]'
            } ${
              isNightTheme ? 'divide-white/8' : 'divide-[#1e1d1a]/8'
            }`}
          >
            {filteredReports.length === 0 ? (
              <div className={`py-8 text-center text-xs ${mutedTextClass}`}>
                此分類尚無新戰報，持續監控戰場動向中。
              </div>
            ) : (
              filteredReports.map((item) => {
                const meta = getCategoryMeta(item.category);
                return (
                  <article key={item.id} className="py-2.5 first:pt-1.5 last:pb-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`font-semibold whitespace-nowrap ${meta.colorClass}`}>
                          {meta.label}
                        </span>
                        <span aria-hidden="true" className={mutedTextClass}>
                          ·
                        </span>
                        <time className={`font-mono-tech tabular-nums ${mutedTextClass}`}>
                          {item.timestamp}
                        </time>
                      </div>
                      {item.cameraPreset && (
                        <button
                          type="button"
                          onClick={() => onJumpCamera(item.cameraPreset!)}
                          className={`flex items-center gap-0.5 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                            isNightTheme
                              ? 'text-[#9aa2b2] hover:text-amber-200'
                              : 'text-[#5b564e] hover:text-[#8f2617]'
                          }`}
                        >
                          <Crosshair className="h-3 w-3" />
                          <span>定位</span>
                        </button>
                      )}
                    </div>
                    <h3 className="mt-1 text-xs font-semibold leading-snug">{item.title}</h3>
                    <p className={`mt-0.5 text-[11px] leading-relaxed ${mutedTextClass}`}>
                      {item.detail}
                    </p>
                  </article>
                );
              })
            )}
          </div>

          {/* Footer Bar */}
          <div
            className={`mt-2 flex items-center justify-between gap-2 border-t pt-2 text-[11px] ${borderLineClass}`}
          >
            <span className={`font-mono-tech tabular-nums ${mutedTextClass}`}>
              即時戰報 · 共 {filteredReports.length} 則
            </span>
            <button
              type="button"
              onClick={onClearReports}
              disabled={reports.length === 0}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                isNightTheme
                  ? 'text-[#a3a8b5] hover:bg-white/10 hover:text-[#f3efe7]'
                  : 'text-[#5c574f] hover:bg-[#1e1d1a]/8 hover:text-[#1e1d1a]'
              }`}
            >
              <Trash2 className="h-3 w-3" />
              <span>清空戰報</span>
            </button>
          </div>
          </>
          )}
        </>
      )}
    </DraggablePanel>
  );
}
