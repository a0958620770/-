export type MedalTrack = 'kills' | 'days' | 'combined';

export type MedalTier = 'bronze' | 'silver' | 'gold' | 'jade' | 'grand';

export interface HonorMedalDef {
  id: string;
  name: string;
  title: string;
  description: string;
  track: MedalTrack;
  tier: MedalTier;
  rankScore: number;
  reqKills: number;
  reqDays: number;
  /** Vertical ribbon stripe colors (left -> right) */
  ribbonColors: string[];
  /** Primary medallion enamel/metal color */
  enamelColor: string;
  /** Rim / star metallic color */
  metalColor: string;
  /** Center geometric motif */
  motif: 'sun' | 'tripod' | 'cloud' | 'cross' | 'shield' | 'star' | 'laurel';
}

export interface PersistedHonorRecord {
  bestEnemyKills: number;
  bestDefenseDays: number;
  totalDaysDefended: number;
  unlockedIds: string[];
}

export const HONOR_STORAGE_KEY = 'siheyuan_nra_honor_v1';

/** Duration in real seconds representing one battlefield defense day. */
export const DEFENSE_DAY_DURATION_SEC = 60;

export const HONOR_MEDALS: HonorMedalDef[] = [
  // === 殲敵戰功 (Enemy Eliminations) ===
  {
    id: 'medal_army_a',
    name: '陸海空軍甲種獎章',
    title: '前線勇士',
    description: '於前線陣地奮勇殺敵，初立戰功。',
    track: 'kills',
    tier: 'bronze',
    rankScore: 10,
    reqKills: 10,
    reqDays: 0,
    ribbonColors: ['#1b4d89', '#f7f4eb', '#b83227', '#f7f4eb', '#1b4d89'],
    enamelColor: '#1b4d89',
    metalColor: '#d99b52',
    motif: 'star',
  },
  {
    id: 'medal_baoding',
    name: '寶鼎勳章',
    title: '堅陣干城',
    description: '重創來犯敵軍，穩固中華門與四合院外圍防線。',
    track: 'kills',
    tier: 'silver',
    rankScore: 25,
    reqKills: 30,
    reqDays: 0,
    ribbonColors: ['#f2ede1', '#b8251e', '#1c4f91', '#b8251e', '#f2ede1'],
    enamelColor: '#a6261d',
    metalColor: '#e2c16b',
    motif: 'tripod',
  },
  {
    id: 'medal_yunhui',
    name: '雲麾勳章',
    title: '護國忠良',
    description: '率領各軍團反擊奏捷，威震大江南北。',
    track: 'kills',
    tier: 'silver',
    rankScore: 40,
    reqKills: 65,
    reqDays: 0,
    ribbonColors: ['#e0a72b', '#f7f4eb', '#1e4a8c', '#f7f4eb', '#e0a72b'],
    enamelColor: '#e0a72b',
    metalColor: '#fff0be',
    motif: 'cloud',
  },
  {
    id: 'medal_zhongyong',
    name: '忠勇勳章',
    title: '抗敵悍將',
    description: '臨危不懼、身先士卒，殲敵破百展現鋼鐵意志。',
    track: 'kills',
    tier: 'gold',
    rankScore: 60,
    reqKills: 120,
    reqDays: 0,
    ribbonColors: ['#1b4d89', '#c8231d', '#f5f1e6', '#c8231d', '#1b4d89'],
    enamelColor: '#133a75',
    metalColor: '#f3cb63',
    motif: 'cross',
  },
  {
    id: 'medal_blue_sky',
    name: '青天白日勳章',
    title: '國軍柱石',
    description: '戰功彪炳、捍衛國家，乃國軍無上榮耀象徵。',
    track: 'kills',
    tier: 'grand',
    rankScore: 90,
    reqKills: 200,
    reqDays: 0,
    ribbonColors: ['#ffffff', '#0b3c8c', '#c9231d', '#0b3c8c', '#ffffff'],
    enamelColor: '#002c8a',
    metalColor: '#f7d877',
    motif: 'sun',
  },
  {
    id: 'medal_guoguang',
    name: '國光勳章',
    title: '民族英雄',
    description: '破敵三百五十眾，建立不世奇功，光耀山河。',
    track: 'kills',
    tier: 'grand',
    rankScore: 120,
    reqKills: 350,
    reqDays: 0,
    ribbonColors: ['#b51f19', '#f7d877', '#002c8a', '#f7d877', '#b51f19'],
    enamelColor: '#8d1411',
    metalColor: '#ffe28a',
    motif: 'sun',
  },

  // === 守土毅勇 (Defense Days) ===
  {
    id: 'medal_zhongqin',
    name: '忠勤勳章',
    title: '守城衛士',
    description: '堅守防線滿兩日，勤奮盡職、警戒不懈。',
    track: 'days',
    tier: 'bronze',
    rankScore: 15,
    reqKills: 0,
    reqDays: 2,
    ribbonColors: ['#1e5b8a', '#c93a2b', '#f2e8c9', '#c93a2b', '#1e5b8a'],
    enamelColor: '#1e5b8a',
    metalColor: '#d8aa65',
    motif: 'shield',
  },
  {
    id: 'medal_gancheng',
    name: '干城獎章',
    title: '金陵守將',
    description: '死守南京五晝夜，城在人在、寸土不讓。',
    track: 'days',
    tier: 'silver',
    rankScore: 30,
    reqKills: 0,
    reqDays: 5,
    ribbonColors: ['#214e3a', '#f5f1e6', '#d8a532', '#f5f1e6', '#214e3a'],
    enamelColor: '#1d563c',
    metalColor: '#e4be63',
    motif: 'shield',
  },
  {
    id: 'medal_xuanwei',
    name: '宣威獎章',
    title: '鐵血砥柱',
    description: '鏖戰十日不退，凝聚軍心民氣，威揚四方。',
    track: 'days',
    tier: 'gold',
    rankScore: 50,
    reqKills: 0,
    reqDays: 10,
    ribbonColors: ['#8c2019', '#f7f4eb', '#265c8c', '#f7f4eb', '#8c2019'],
    enamelColor: '#9c221b',
    metalColor: '#f1cc68',
    motif: 'laurel',
  },
  {
    id: 'medal_fuxing',
    name: '復興榮譽勳章',
    title: '長城鎮帥',
    description: '堅守陣地十五日，化險為夷、屹立如山。',
    track: 'days',
    tier: 'gold',
    rankScore: 70,
    reqKills: 0,
    reqDays: 15,
    ribbonColors: ['#0f3e8c', '#e6b83e', '#f7f4eb', '#e6b83e', '#0f3e8c'],
    enamelColor: '#0e3c82',
    metalColor: '#f8da7c',
    motif: 'laurel',
  },
  {
    id: 'medal_hetu',
    name: '河圖勳章',
    title: '衛國元勳',
    description: '歷經三十日風火考驗，長期鎮守戰局、厥功至偉。',
    track: 'days',
    tier: 'jade',
    rankScore: 95,
    reqKills: 0,
    reqDays: 30,
    ribbonColors: ['#1e6e58', '#f2cf68', '#c62822', '#f2cf68', '#1e6e58'],
    enamelColor: '#196953',
    metalColor: '#f6d574',
    motif: 'cloud',
  },

  // === 聯合功績特頒 (Combined Kills + Defense Days) ===
  {
    id: 'medal_caiyu',
    name: '采玉大勳章',
    title: '護國上將',
    description: '擊殺百敵且堅守七日，智勇雙全、功在社稷。',
    track: 'combined',
    tier: 'jade',
    rankScore: 85,
    reqKills: 100,
    reqDays: 7,
    ribbonColors: ['#a61e22', '#f6f2e9', '#1e6b58', '#f6f2e9', '#a61e22'],
    enamelColor: '#1d755c',
    metalColor: '#f7db7f',
    motif: 'sun',
  },
  {
    id: 'medal_supreme',
    name: '特級鐵血榮譽章',
    title: '特級統帥',
    description: '殲敵二百五十並鎮守二十日，威加四海、萬眾景仰。',
    track: 'combined',
    tier: 'grand',
    rankScore: 140,
    reqKills: 250,
    reqDays: 20,
    ribbonColors: ['#b51b1b', '#f8d86b', '#002c8a', '#f8d86b', '#b51b1b'],
    enamelColor: '#002678',
    metalColor: '#ffe384',
    motif: 'sun',
  },
];

export interface HonorEvaluation {
  bestKills: number;
  bestDays: number;
  unlockedMedals: HonorMedalDef[];
  unlockedIds: Set<string>;
  lockedMedals: HonorMedalDef[];
  highestTitle: string;
  highestMedal: HonorMedalDef | null;
  honorPoints: number;
  nextKillMedal: HonorMedalDef | null;
  nextDayMedal: HonorMedalDef | null;
}

export function loadPersistedHonor(): PersistedHonorRecord {
  try {
    const raw = window.localStorage.getItem(HONOR_STORAGE_KEY);
    if (!raw) {
      return {
        bestEnemyKills: 0,
        bestDefenseDays: 1,
        totalDaysDefended: 1,
        unlockedIds: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedHonorRecord>;
    return {
      bestEnemyKills:
        typeof parsed.bestEnemyKills === 'number' && Number.isFinite(parsed.bestEnemyKills)
          ? Math.max(0, Math.floor(parsed.bestEnemyKills))
          : 0,
      bestDefenseDays:
        typeof parsed.bestDefenseDays === 'number' && Number.isFinite(parsed.bestDefenseDays)
          ? Math.max(1, Math.floor(parsed.bestDefenseDays))
          : 1,
      totalDaysDefended:
        typeof parsed.totalDaysDefended === 'number' && Number.isFinite(parsed.totalDaysDefended)
          ? Math.max(1, Math.floor(parsed.totalDaysDefended))
          : 1,
      unlockedIds: Array.isArray(parsed.unlockedIds)
        ? parsed.unlockedIds.filter((id): id is string => typeof id === 'string')
        : [],
    };
  } catch {
    return {
      bestEnemyKills: 0,
      bestDefenseDays: 1,
      totalDaysDefended: 1,
      unlockedIds: [],
    };
  }
}

export function savePersistedHonor(record: PersistedHonorRecord): void {
  try {
    window.localStorage.setItem(HONOR_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function evaluateHonors(
  bestKills: number,
  bestDays: number,
  previouslyUnlockedIds?: readonly string[],
): HonorEvaluation {
  const prevSet = new Set(previouslyUnlockedIds ?? []);
  const unlockedMedals: HonorMedalDef[] = [];
  const lockedMedals: HonorMedalDef[] = [];
  const unlockedIds = new Set<string>();

  for (const medal of HONOR_MEDALS) {
    const meetsKills = bestKills >= medal.reqKills;
    const meetsDays = bestDays >= medal.reqDays;
    if ((meetsKills && meetsDays) || prevSet.has(medal.id)) {
      unlockedMedals.push(medal);
      unlockedIds.add(medal.id);
    } else {
      lockedMedals.push(medal);
    }
  }

  let highestMedal: HonorMedalDef | null = null;
  let honorPoints = bestKills * 2 + bestDays * 15;
  for (const m of unlockedMedals) {
    honorPoints += m.rankScore * 3;
    if (!highestMedal || m.rankScore > highestMedal.rankScore) {
      highestMedal = m;
    }
  }

  const highestTitle = highestMedal ? highestMedal.title : '新晉戍衛官';

  const nextKillMedal =
    lockedMedals
      .filter((m) => m.track === 'kills')
      .sort((a, b) => a.reqKills - b.reqKills)[0] ?? null;

  const nextDayMedal =
    lockedMedals
      .filter((m) => m.track === 'days')
      .sort((a, b) => a.reqDays - b.reqDays)[0] ?? null;

  return {
    bestKills,
    bestDays,
    unlockedMedals,
    unlockedIds,
    lockedMedals,
    highestTitle,
    highestMedal,
    honorPoints,
    nextKillMedal,
    nextDayMedal,
  };
}
