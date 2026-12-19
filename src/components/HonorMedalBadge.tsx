import { useState } from 'react';
import { Award, Lock, Shield, Swords } from 'lucide-react';
import {
  DEFENSE_DAY_DURATION_SEC,
  HONOR_MEDALS,
  HonorEvaluation,
  HonorMedalDef,
  MedalTier,
  MedalTrack,
} from '../scene/honorMedals';

interface HonorMedalIconProps {
  medal: HonorMedalDef;
  unlocked: boolean;
  size?: 'sm' | 'md' | 'lg';
}

function buildTwelveRaySunPath(cx: number, cy: number, outerR: number, innerR: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 24; i++) {
    const angle = (Math.PI * 2 * i) / 24 - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    pts.push(`${(cx + Math.cos(angle) * r).toFixed(2)},${(cy + Math.sin(angle) * r).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
}

const TWELVE_RAY_SUN = buildTwelveRaySunPath(20, 29, 8.2, 4.1);
const EIGHT_STAR = (() => {
  const pts: string[] = [];
  for (let i = 0; i < 16; i++) {
    const angle = (Math.PI * 2 * i) / 16 - Math.PI / 2;
    const r = i % 2 === 0 ? 11.2 : 6.4;
    pts.push(`${(20 + Math.cos(angle) * r).toFixed(2)},${(29 + Math.sin(angle) * r).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
})();

/** Authentic miniature ROC military decoration SVG with vertical ribbon & enamel medallion. */
export function HonorMedalIcon({ medal, unlocked, size = 'md' }: HonorMedalIconProps) {
  const dims =
    size === 'sm' ? 'h-8 w-6' : size === 'lg' ? 'h-14 w-10' : 'h-11 w-8';
  const stripeW = 24 / medal.ribbonColors.length;

  return (
    <svg
      viewBox="0 0 40 46"
      className={`${dims} shrink-0 transition-all duration-300 ${
        unlocked ? 'drop-shadow-[0_2px_4px_rgba(0,0,0,0.45)]' : 'opacity-40 grayscale'
      }`}
      aria-hidden="true"
    >
      {/* Woven vertical ribbon */}
      <rect x="8" y="1" width="24" height="16" rx="1.5" fill={medal.ribbonColors[0]} />
      {medal.ribbonColors.map((col, idx) => (
        <rect
          key={`${medal.id}-s-${idx}`}
          x={8 + idx * stripeW}
          y="1"
          width={stripeW + 0.1}
          height="16"
          fill={col}
        />
      ))}
      <rect
        x="8"
        y="1"
        width="24"
        height="16"
        rx="1.5"
        fill="none"
        stroke="rgba(0,0,0,0.35)"
        strokeWidth="0.9"
      />
      {/* Brass suspension bar */}
      <rect x="11" y="16.2" width="18" height="2.4" rx="1" fill={unlocked ? medal.metalColor : '#6e7278'} />
      <circle cx="20" cy="19.5" r="2" fill="none" stroke={unlocked ? medal.metalColor : '#6e7278'} strokeWidth="1.2" />

      {/* Outer scalloped/star medallion */}
      <path
        d={EIGHT_STAR}
        fill={unlocked ? medal.metalColor : '#6c7076'}
        stroke="rgba(0,0,0,0.42)"
        strokeWidth="0.9"
      />
      <circle
        cx="20"
        cy="29"
        r="7.6"
        fill={unlocked ? medal.enamelColor : '#44484f'}
        stroke={unlocked ? medal.metalColor : '#7a7e86'}
        strokeWidth="1.3"
      />

      {/* Central motif */}
      {medal.motif === 'sun' && (
        <>
          <path d={TWELVE_RAY_SUN} fill={unlocked ? '#f8f9fb' : '#a0a4ac'} />
          <circle cx="20" cy="29" r="3.4" fill={unlocked ? medal.enamelColor : '#44484f'} />
          <circle cx="20" cy="29" r="2.7" fill={unlocked ? '#f8f9fb' : '#a0a4ac'} />
        </>
      )}
      {medal.motif === 'tripod' && (
        <g fill={unlocked ? medal.metalColor : '#b4b8bf'}>
          <rect x="16.2" y="25.5" width="7.6" height="4.8" rx="1.6" />
          <rect x="15" y="24.6" width="10" height="1.3" rx="0.5" />
          <line x1="17.2" y1="30" x2="16.2" y2="33.4" stroke={unlocked ? medal.metalColor : '#b4b8bf'} strokeWidth="1.3" />
          <line x1="20" y1="30" x2="20" y2="33.8" stroke={unlocked ? medal.metalColor : '#b4b8bf'} strokeWidth="1.3" />
          <line x1="22.8" y1="30" x2="23.8" y2="33.4" stroke={unlocked ? medal.metalColor : '#b4b8bf'} strokeWidth="1.3" />
        </g>
      )}
      {medal.motif === 'cloud' && (
        <path
          d="M14.5 31.2c0-1.6 1.3-2.6 2.8-2.4.5-1.8 2.1-3 4-2.8 1.8.2 3.1 1.6 3.2 3.3 1 .4 1.5 1.1 1.5 2 0 1.3-1 2.2-2.4 2.2h-7.1c-1.2 0-2-.9-2-2.3Z"
          fill={unlocked ? medal.metalColor : '#b4b8bf'}
        />
      )}
      {medal.motif === 'cross' && (
        <path
          d="M18.4 23.8h3.2v3.6h3.6v3.2h-3.6v3.6h-3.2v-3.6h-3.6v-3.2h3.6z"
          fill={unlocked ? medal.metalColor : '#b4b8bf'}
        />
      )}
      {medal.motif === 'shield' && (
        <path
          d="M20 23.8l5 2v3.6c0 2.7-1.9 4.7-5 5.8-3.1-1.1-5-3.1-5-5.8v-3.6z"
          fill={unlocked ? medal.metalColor : '#b4b8bf'}
        />
      )}
      {medal.motif === 'star' && (
        <polygon
          points="20,23.6 21.6,27.2 25.6,27.6 22.6,30.1 23.5,34 20,31.8 16.5,34 17.4,30.1 14.4,27.6 18.4,27.2"
          fill={unlocked ? medal.metalColor : '#b4b8bf'}
        />
      )}
      {medal.motif === 'laurel' && (
        <>
          <circle cx="20" cy="29" r="3.4" fill={unlocked ? medal.metalColor : '#b4b8bf'} />
          <path
            d="M15.2 26.8c-1 2.2-.8 4.9 1.6 6.4M24.8 26.8c1 2.2.8 4.9-1.6 6.4"
            fill="none"
            stroke={unlocked ? '#f8f3dc' : '#b4b8bf'}
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </>
      )}
    </svg>
  );
}

function getTierLabel(tier: MedalTier): string {
  switch (tier) {
    case 'grand':
      return '國之重寶';
    case 'jade':
      return '上等勳章';
    case 'gold':
      return '金質勳章';
    case 'silver':
      return '銀質獎章';
    default:
      return '銅質獎章';
  }
}

function getTierBadgeClass(tier: MedalTier, isNightTheme: boolean): string {
  if (tier === 'grand') {
    return isNightTheme ? 'text-amber-300' : 'text-[#9e211a]';
  }
  if (tier === 'jade') {
    return isNightTheme ? 'text-emerald-300' : 'text-[#186049]';
  }
  if (tier === 'gold') {
    return isNightTheme ? 'text-yellow-300' : 'text-[#8c5a08]';
  }
  if (tier === 'silver') {
    return isNightTheme ? 'text-sky-200' : 'text-[#204c80]';
  }
  return isNightTheme ? 'text-orange-200' : 'text-[#7c4318]';
}

interface HonorMedalBoardProps {
  evaluation: HonorEvaluation;
  currentKills: number;
  defenseDays: number;
  dayProgressSec: number;
  isNightTheme: boolean;
  mutedTextClass: string;
  compact?: boolean;
}

const TRACK_TABS: Array<{ id: 'all' | MedalTrack; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'kills', label: '殲敵' },
  { id: 'days', label: '守土' },
  { id: 'combined', label: '特頒' },
];

export function HonorMedalBoard({
  evaluation,
  currentKills,
  defenseDays,
  dayProgressSec,
  isNightTheme,
  mutedTextClass,
  compact = false,
}: HonorMedalBoardProps) {
  const [trackFilter, setTrackFilter] = useState<'all' | MedalTrack>('all');
  const borderLineClass = isNightTheme ? 'border-white/10' : 'border-[#1e1d1a]/12';

  const visibleMedals =
    trackFilter === 'all'
      ? HONOR_MEDALS
      : HONOR_MEDALS.filter((m) => m.track === trackFilter);

  const dayPct = Math.min(100, Math.round((dayProgressSec / DEFENSE_DAY_DURATION_SEC) * 100));
  const secsToNextDay = Math.max(0, Math.ceil(DEFENSE_DAY_DURATION_SEC - dayProgressSec));

  const heroMedal = evaluation.highestMedal ?? HONOR_MEDALS[4]; // Preview silhouette if none unlocked

  return (
    <div data-no-drag="true" className="flex flex-col flex-1 min-h-0 cursor-default">
      {/* Commander Honor Rank Banner */}
      <div
        className={`mt-2 rounded-lg border px-2.5 py-2 flex items-center gap-2.5 ${
          isNightTheme
            ? 'border-amber-300/30 bg-gradient-to-r from-[#1f263b] via-[#1c2334] to-[#2c211a]'
            : 'border-[#8f3808]/25 bg-gradient-to-r from-[#f4ebd5] via-[#faf4e4] to-[#efe2c4]'
        }`}
      >
        <HonorMedalIcon medal={heroMedal} unlocked={Boolean(evaluation.highestMedal)} size={compact ? 'md' : 'lg'} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1">
            <span className={`text-[10px] tracking-wider font-medium ${isNightTheme ? 'text-amber-300/90' : 'text-[#8c4f12]'}`}>
              最高榮譽頭銜
            </span>
            <span className={`font-mono-tech text-[10px] font-semibold tabular-nums ${mutedTextClass}`}>
              勳章 {evaluation.unlockedMedals.length}/{HONOR_MEDALS.length}
            </span>
          </div>
          <div className="font-display-serif text-sm font-bold tracking-wide truncate mt-0.5">
            {evaluation.highestTitle}
          </div>
          <div className={`mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-mono-tech tabular-nums ${mutedTextClass}`}>
            <span>最高擊斃 {evaluation.bestKills}</span>
            <span>·</span>
            <span>守城 {evaluation.bestDays} 天</span>
            <span>·</span>
            <span>功績 {evaluation.honorPoints}</span>
          </div>
        </div>
      </div>

      {/* Live Battle Defense Day Progress */}
      <div className={`mt-2 pb-2 border-b ${borderLineClass}`}>
        <div className="flex items-center justify-between text-[10px]">
          <span className={`font-medium flex items-center gap-1 ${isNightTheme ? 'text-sky-300' : 'text-[#1c4b82]'}`}>
            <Shield className="h-3 w-3" />
            <span>本局防守第 {defenseDays} 天</span>
          </span>
          <span className={`font-mono-tech tabular-nums ${mutedTextClass}`}>
            距第 {defenseDays + 1} 天 {secsToNextDay}s
          </span>
        </div>
        <div
          className={`mt-1 h-1.5 w-full overflow-hidden rounded-full ${
            isNightTheme ? 'bg-white/10' : 'bg-[#1e1d1a]/10'
          }`}
          role="progressbar"
          aria-label="防守天數推進進度"
          aria-valuenow={dayPct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              isNightTheme ? 'bg-amber-400' : 'bg-[#8f3808]'
            }`}
            style={{ width: `${dayPct}%` }}
          />
        </div>
        <div className={`mt-1 flex items-center justify-between text-[10px] font-mono-tech tabular-nums ${mutedTextClass}`}>
          <span>本局擊殺 {currentKills} 敵</span>
          <span>
            {evaluation.nextKillMedal
              ? `下一殲敵章：${evaluation.nextKillMedal.name} (${evaluation.bestKills}/${evaluation.nextKillMedal.reqKills})`
              : '殲敵勳章全數榮獲'}
          </span>
        </div>
      </div>

      {/* Track filter tabs */}
      <div className="mt-2 flex items-center gap-1" role="tablist" aria-label="勳章類別篩選">
        {TRACK_TABS.map((t) => {
          const active = trackFilter === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTrackFilter(t.id)}
              className={`flex-1 rounded-md px-1.5 py-1 text-[10px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? isNightTheme
                    ? 'bg-amber-400/20 text-amber-200 border border-amber-300/45'
                    : 'bg-[#8f3808]/14 text-[#732d06] border border-[#8f3808]/35 font-semibold'
                  : isNightTheme
                    ? 'text-[#a3a8b5] hover:bg-white/8 border border-transparent'
                    : 'text-[#66625a] hover:bg-black/5 border border-transparent'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Scrollable Medal & Honor Roster */}
      <div
        className={`mt-2 flex-1 overflow-y-auto pr-1 space-y-1.5 ${
          compact ? 'min-h-[110px] max-h-[26dvh]' : 'min-h-[190px] max-h-[38vh]'
        }`}
      >
        {visibleMedals.map((medal) => {
          const unlocked = evaluation.unlockedIds.has(medal.id);
          const killRatio = medal.reqKills > 0 ? Math.min(1, evaluation.bestKills / medal.reqKills) : 1;
          const dayRatio = medal.reqDays > 0 ? Math.min(1, evaluation.bestDays / medal.reqDays) : 1;
          const overallPct = Math.round(((killRatio + dayRatio) / 2) * 100);

          return (
            <article
              key={medal.id}
              className={`rounded-lg border px-2 py-1.5 flex items-start gap-2 transition-colors ${
                unlocked
                  ? isNightTheme
                    ? 'border-amber-300/35 bg-amber-400/8'
                    : 'border-[#8f3808]/28 bg-[#faf2de]'
                  : isNightTheme
                    ? 'border-white/8 bg-white/3'
                    : 'border-[#1e1d1a]/8 bg-[#1e1d1a]/3'
              }`}
            >
              <HonorMedalIcon medal={medal} unlocked={unlocked} size="md" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1 min-w-0">
                    <span className={`text-xs font-semibold truncate ${unlocked ? '' : 'opacity-70'}`}>
                      {medal.name}
                    </span>
                    <span
                      className={`text-[9px] font-medium shrink-0 ${getTierBadgeClass(medal.tier, isNightTheme)}`}
                    >
                      {getTierLabel(medal.tier)}
                    </span>
                  </div>
                  {unlocked ? (
                    <Award className={`h-3.5 w-3.5 shrink-0 ${isNightTheme ? 'text-amber-300' : 'text-[#9e4710]'}`} />
                  ) : (
                    <Lock className={`h-3 w-3 shrink-0 opacity-50 ${mutedTextClass}`} />
                  )}
                </div>

                <div className={`mt-0.5 text-[10px] flex flex-wrap items-center gap-x-1.5 ${mutedTextClass}`}>
                  <span className={unlocked ? (isNightTheme ? 'text-amber-200 font-medium' : 'text-[#7a3408] font-medium') : ''}>
                    頭銜「{medal.title}」
                  </span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-0.5 font-mono-tech tabular-nums">
                    {medal.reqKills > 0 && (
                      <>
                        <Swords className="h-2.5 w-2.5" />
                        <span>
                          {Math.min(evaluation.bestKills, medal.reqKills)}/{medal.reqKills}敵
                        </span>
                      </>
                    )}
                    {medal.reqKills > 0 && medal.reqDays > 0 && <span className="mx-0.5">+</span>}
                    {medal.reqDays > 0 && (
                      <>
                        <Shield className="h-2.5 w-2.5" />
                        <span>
                          {Math.min(evaluation.bestDays, medal.reqDays)}/{medal.reqDays}天
                        </span>
                      </>
                    )}
                  </span>
                </div>

                <p className={`mt-0.5 text-[10px] leading-snug ${mutedTextClass}`}>
                  {medal.description}
                </p>

                {!unlocked && (
                  <div
                    className={`mt-1 h-1 w-full overflow-hidden rounded-full ${
                      isNightTheme ? 'bg-white/10' : 'bg-[#1e1d1a]/10'
                    }`}
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        isNightTheme ? 'bg-amber-300/75' : 'bg-[#8f3808]/75'
                      }`}
                      style={{ width: `${overallPct}%` }}
                    />
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
