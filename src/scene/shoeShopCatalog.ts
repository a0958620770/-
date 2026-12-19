export type ChiangShoeId =
  | 'officer_black_boot'
  | 'cavalry_brown_boot'
  | 'parade_crimson_boot'
  | 'arctic_fur_boot'
  | 'rain_rubber_boot'
  | 'combat_lace_boot'
  | 'oxford_brown_shoe'
  | 'patent_dress_shoe'
  | 'straw_sandal';

export type ShoeCategory = 'all' | 'tall_boot' | 'dress' | 'casual';

export interface ShoeSpec {
  id: ChiangShoeId;
  name: string;
  subtitle: string;
  category: Exclude<ShoeCategory, 'all'>;
  price: number;
  isTallBoot: boolean;
  speedMul: number;
  jumpMul: number;
  perkLabel: string;
  /** 3D visual configuration for Chiang Kai-shek's modular legs & feet */
  shaftHeight: number; // meters (0.12 low shoe .. 0.56 over-knee ceremonial boot)
  shaftTopRadius: number;
  shaftBotRadius: number;
  mainColor: number;
  mainHex: string;
  soleColor: number;
  soleHex: string;
  trimColor?: number;
  trimHex?: string;
  trimStyle?: 'none' | 'gold_braid' | 'fur_cuff' | 'crimson_lining' | 'buckle' | 'laces';
  hasSpurs?: boolean;
  roughness: number;
  metalness: number;
}

export const SHOE_CATALOG: ShoeSpec[] = [
  {
    id: 'officer_black_boot',
    name: '德式黑亮高筒馬靴',
    subtitle: '黃埔將校制式 · 拋光小牛皮',
    category: 'tall_boot',
    price: 0,
    isTallBoot: true,
    speedMul: 1.0,
    jumpMul: 1.0,
    perkLabel: '制式標準',
    shaftHeight: 0.42,
    shaftTopRadius: 0.072,
    shaftBotRadius: 0.06,
    mainColor: 0x1a1918,
    mainHex: '#1f1d1b',
    soleColor: 0x11100f,
    soleHex: '#11100f',
    trimStyle: 'none',
    roughness: 0.24,
    metalness: 0.22,
  },
  {
    id: 'cavalry_brown_boot',
    name: '棕革騎士及膝長靴',
    subtitle: '手工馬鞍棕皮 · 黃銅側扣',
    category: 'tall_boot',
    price: 60,
    isTallBoot: true,
    speedMul: 1.08,
    jumpMul: 1.02,
    perkLabel: '移速 +8%',
    shaftHeight: 0.48,
    shaftTopRadius: 0.076,
    shaftBotRadius: 0.061,
    mainColor: 0x6b3e1f,
    mainHex: '#6b3e1f',
    soleColor: 0x2b190d,
    soleHex: '#2b190d',
    trimColor: 0xd9b14e,
    trimHex: '#d9b14e',
    trimStyle: 'buckle',
    hasSpurs: true,
    roughness: 0.36,
    metalness: 0.14,
  },
  {
    id: 'parade_crimson_boot',
    name: '委員長金邊儀仗長靴',
    subtitle: '過膝漆黑長靴 · 緋紅靴口金線馬刺',
    category: 'tall_boot',
    price: 140,
    isTallBoot: true,
    speedMul: 1.12,
    jumpMul: 1.04,
    perkLabel: '移速 +12% · 威儀滿點',
    shaftHeight: 0.56,
    shaftTopRadius: 0.08,
    shaftBotRadius: 0.062,
    mainColor: 0x141214,
    mainHex: '#161316',
    soleColor: 0x5c1014,
    soleHex: '#6d1218',
    trimColor: 0xe6be4c,
    trimHex: '#e6be4c',
    trimStyle: 'gold_braid',
    hasSpurs: true,
    roughness: 0.16,
    metalness: 0.32,
  },
  {
    id: 'arctic_fur_boot',
    name: '白領雪地保暖長靴',
    subtitle: '加厚羊羔毛靴領 · 北地防寒長筒',
    category: 'tall_boot',
    price: 95,
    isTallBoot: true,
    speedMul: 1.1,
    jumpMul: 1.02,
    perkLabel: '移速 +10% · 禦寒耐久',
    shaftHeight: 0.49,
    shaftTopRadius: 0.082,
    shaftBotRadius: 0.064,
    mainColor: 0x4b2e1b,
    mainHex: '#4b2e1b',
    soleColor: 0x201610,
    soleHex: '#201610',
    trimColor: 0xf4f0e8,
    trimHex: '#f4f0e8',
    trimStyle: 'fur_cuff',
    roughness: 0.58,
    metalness: 0.04,
  },
  {
    id: 'rain_rubber_boot',
    name: '戰壕防雨高筒膠靴',
    subtitle: '厚底防水軍綠膠筒 · 泥濘通行無阻',
    category: 'tall_boot',
    price: 75,
    isTallBoot: true,
    speedMul: 1.06,
    jumpMul: 1.0,
    perkLabel: '移速 +6% · 泥濘防滑',
    shaftHeight: 0.47,
    shaftTopRadius: 0.078,
    shaftBotRadius: 0.063,
    mainColor: 0x3b4d38,
    mainHex: '#3b4d38',
    soleColor: 0x1e241d,
    soleHex: '#1e241d',
    trimColor: 0x8ea085,
    trimHex: '#8ea085',
    trimStyle: 'none',
    roughness: 0.42,
    metalness: 0.08,
  },
  {
    id: 'combat_lace_boot',
    name: '美式傘兵高腰綁帶靴',
    subtitle: '赤棕厚底高筒綁帶 · 強化跳躍緩衝',
    category: 'tall_boot',
    price: 85,
    isTallBoot: true,
    speedMul: 1.11,
    jumpMul: 1.09,
    perkLabel: '移速 +11% · 跳躍 +9%',
    shaftHeight: 0.36,
    shaftTopRadius: 0.07,
    shaftBotRadius: 0.061,
    mainColor: 0x7c3b20,
    mainHex: '#7c3b20',
    soleColor: 0x211813,
    soleHex: '#211813',
    trimColor: 0xe3d2b0,
    trimHex: '#e3d2b0',
    trimStyle: 'laces',
    roughness: 0.52,
    metalness: 0.06,
  },
  {
    id: 'oxford_brown_shoe',
    name: '英式牛津棕色皮鞋',
    subtitle: '低幫雕花禮服鞋 · 溫文儒雅',
    category: 'dress',
    price: 45,
    isTallBoot: false,
    speedMul: 1.05,
    jumpMul: 1.02,
    perkLabel: '移速 +5%',
    shaftHeight: 0.14,
    shaftTopRadius: 0.062,
    shaftBotRadius: 0.06,
    mainColor: 0x8b4c24,
    mainHex: '#8b4c24',
    soleColor: 0x26150a,
    soleHex: '#26150a',
    trimColor: 0x5c2e12,
    trimHex: '#5c2e12',
    trimStyle: 'laces',
    roughness: 0.28,
    metalness: 0.12,
  },
  {
    id: 'patent_dress_shoe',
    name: '禮賓黑漆皮低鞋',
    subtitle: '鏡面烤漆晚宴皮鞋 · 司令部盛典款',
    category: 'dress',
    price: 55,
    isTallBoot: false,
    speedMul: 1.04,
    jumpMul: 1.0,
    perkLabel: '移速 +4%',
    shaftHeight: 0.12,
    shaftTopRadius: 0.06,
    shaftBotRadius: 0.058,
    mainColor: 0x101013,
    mainHex: '#101013',
    soleColor: 0x09090b,
    soleHex: '#09090b',
    trimStyle: 'none',
    roughness: 0.12,
    metalness: 0.42,
  },
  {
    id: 'straw_sandal',
    name: '黃埔草編行軍鞋',
    subtitle: '古法麻繩編織 · 輕便透氣疾行',
    category: 'casual',
    price: 15,
    isTallBoot: false,
    speedMul: 1.15,
    jumpMul: 1.06,
    perkLabel: '移速 +15% · 輕盈疾行',
    shaftHeight: 0.1,
    shaftTopRadius: 0.058,
    shaftBotRadius: 0.058,
    mainColor: 0xc8a962,
    mainHex: '#c8a962',
    soleColor: 0x8f7136,
    soleHex: '#8f7136',
    trimColor: 0x5e4a22,
    trimHex: '#5e4a22',
    trimStyle: 'laces',
    roughness: 0.88,
    metalness: 0.01,
  },
];

export const SHOE_BY_ID: Record<ChiangShoeId, ShoeSpec> = Object.fromEntries(
  SHOE_CATALOG.map((s) => [s.id, s]),
) as Record<ChiangShoeId, ShoeSpec>;

const STORAGE_KEY = 'siheyuan_chiang_shoes_v1';

export interface ShoeSaveState {
  silverCoins: number;
  ownedShoes: ChiangShoeId[];
  equippedShoe: ChiangShoeId;
}

const DEFAULT_SAVE: ShoeSaveState = {
  silverCoins: 300,
  ownedShoes: ['officer_black_boot'],
  equippedShoe: 'officer_black_boot',
};

export function loadShoeSaveState(): ShoeSaveState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SAVE, ownedShoes: [...DEFAULT_SAVE.ownedShoes] };
    const parsed = JSON.parse(raw) as Partial<ShoeSaveState>;
    const validIds = new Set<string>(SHOE_CATALOG.map((s) => s.id));
    const owned = Array.isArray(parsed.ownedShoes)
      ? parsed.ownedShoes.filter((id): id is ChiangShoeId => typeof id === 'string' && validIds.has(id))
      : [];
    if (!owned.includes('officer_black_boot')) owned.unshift('officer_black_boot');
    const equipped =
      typeof parsed.equippedShoe === 'string' && validIds.has(parsed.equippedShoe) && owned.includes(parsed.equippedShoe as ChiangShoeId)
        ? (parsed.equippedShoe as ChiangShoeId)
        : 'officer_black_boot';
    const coins =
      typeof parsed.silverCoins === 'number' && Number.isFinite(parsed.silverCoins) && parsed.silverCoins >= 0
        ? Math.floor(parsed.silverCoins)
        : DEFAULT_SAVE.silverCoins;
    return { silverCoins: coins, ownedShoes: Array.from(new Set(owned)), equippedShoe: equipped };
  } catch {
    return { ...DEFAULT_SAVE, ownedShoes: [...DEFAULT_SAVE.ownedShoes] };
  }
}

export function saveShoeSaveState(state: ShoeSaveState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota / private mode failures
  }
}
