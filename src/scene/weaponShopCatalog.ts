import type { ChiangWeaponType } from './chiangCommander';

export type WeaponShopCategory = 'all' | 'huochong' | 'rifle_smg' | 'pistol_lmg';

export interface WeaponShopSpec {
  id: ChiangWeaponType;
  name: string;
  subtitle: string;
  category: Exclude<WeaponShopCategory, 'all'>;
  price: number;
  featured?: boolean;
  badge?: string;
  damageLabel: string;
  rateLabel: string;
  accentHex: string;
  bodyHex: string;
  trimHex: string;
}

export const WEAPON_SHOP_CATALOG: WeaponShopSpec[] = [
  {
    id: 'huochong',
    name: '大明青銅火銃',
    subtitle: '黑火藥喇叭口重銃 · 熾焰震爆範圍轟殺',
    category: 'huochong',
    price: 120,
    featured: true,
    badge: '鎮店之寶',
    damageLabel: '毀滅轟擊 · 3.8m 爆散擊飛',
    rateLabel: '重砲單發',
    accentHex: '#e67e22',
    bodyHex: '#7d6237',
    trimHex: '#d4a348',
  },
  {
    id: 'ak47',
    name: '大宇 K2 突擊步槍',
    subtitle: '5.56mm 長行程活塞 · 精準穩定連發',
    category: 'rifle_smg',
    price: 0,
    damageLabel: '高精準步槍彈',
    rateLabel: '連發突擊',
    accentHex: '#60a5fa',
    bodyHex: '#353c45',
    trimHex: '#8d99a8',
  },
  {
    id: 'soviet_ak47',
    name: '蘇聯 AK-47 完整版',
    subtitle: '7.62×39mm Type-3 銑削機匣 · 樺木槍托香蕉彈匣',
    category: 'rifle_smg',
    price: 0,
    badge: '經典傳奇',
    damageLabel: '重威力步槍彈',
    rateLabel: '600 RPM',
    accentHex: '#dc2626',
    bodyHex: '#282c30',
    trimHex: '#9a4722',
  },
  {
    id: 'type73',
    name: '73 式 / 捷克式輕機槍',
    subtitle: '7.92×57mm 重型火力 · 上插彎匣壓制',
    category: 'pistol_lmg',
    price: 0,
    damageLabel: '重口徑穿甲',
    rateLabel: '持續壓制',
    accentHex: '#f59e0b',
    bodyHex: '#3a342c',
    trimHex: '#c29b48',
  },
  {
    id: 'mp40',
    name: '德製 MP40 衝鋒槍',
    subtitle: '9mm 折疊托經典名槍 · 節奏穩健',
    category: 'rifle_smg',
    price: 0,
    damageLabel: '近中距壓制',
    rateLabel: '550 RPM',
    accentHex: '#94a3b8',
    bodyHex: '#2c3138',
    trimHex: '#6f4228',
  },
  {
    id: 'ppsh',
    name: '蘇製 PPSh-41 衝鋒槍',
    subtitle: '71 發圓彈鼓 · 暴風雨般射速',
    category: 'rifle_smg',
    price: 0,
    damageLabel: '近距離橫掃',
    rateLabel: '1,300 RPM',
    accentHex: '#ef4444',
    bodyHex: '#593622',
    trimHex: '#2a2e34',
  },
  {
    id: 'sten',
    name: '英製斯登 Mk II 衝鋒槍',
    subtitle: '側插彈匣輕量化 · 機動突擊',
    category: 'rifle_smg',
    price: 0,
    damageLabel: '輕便突擊',
    rateLabel: '580 RPM',
    accentHex: '#38bdf8',
    bodyHex: '#4f5761',
    trimHex: '#93a0b0',
  },
  {
    id: 'glock18',
    name: '克拉克 18 全自動手槍',
    subtitle: '超高射速單手機槍 · 貼身防衛',
    category: 'pistol_lmg',
    price: 0,
    damageLabel: '急速連射',
    rateLabel: '1,100 RPM',
    accentHex: '#a78bfa',
    bodyHex: '#24272d',
    trimHex: '#7e8694',
  },
  {
    id: 'deagle',
    name: '沙漠之鷹 .50 AE',
    subtitle: '鍍鉻重型手砲 · 三角槍管 · 毀滅性單發貫穿',
    category: 'pistol_lmg',
    price: 0,
    badge: '重型手砲',
    damageLabel: '超高威力 .50 彈頭',
    rateLabel: '重擊半自動',
    accentHex: '#e2e8f0',
    bodyHex: '#cbd5e1',
    trimHex: '#1f242c',
  },
  {
    id: 'benelli_m4',
    name: 'Benelli M4 Super 90',
    subtitle: '12 號口徑戰術半自動霰彈槍 · 7 顆鹿彈扇面轟殺',
    category: 'rifle_smg',
    price: 0,
    badge: '戰術霰彈',
    damageLabel: '7 發 12GA 鹿彈散射',
    rateLabel: '半自動速射',
    accentHex: '#f97316',
    bodyHex: '#23272e',
    trimHex: '#b8251e',
  },
  {
    id: 'c96',
    name: '毛瑟 C96 盒子砲',
    subtitle: '7.63mm 將校配槍 · 清脆精準',
    category: 'pistol_lmg',
    price: 0,
    damageLabel: '標準配槍',
    rateLabel: '半自動 / 點射',
    accentHex: '#eab308',
    bodyHex: '#33363b',
    trimHex: '#7c4c27',
  },
];

export const WEAPON_SHOP_BY_ID: Record<ChiangWeaponType, WeaponShopSpec> = Object.fromEntries(
  WEAPON_SHOP_CATALOG.map((w) => [w.id, w]),
) as Record<ChiangWeaponType, WeaponShopSpec>;

const STORAGE_KEY = 'siheyuan_chiang_weapons_v1';

const DEFAULT_OWNED_WEAPONS: ChiangWeaponType[] = [
  'c96',
  'deagle',
  'benelli_m4',
  'ak47',
  'soviet_ak47',
  'sten',
  'glock18',
  'ppsh',
  'mp40',
  'type73',
];

export function loadOwnedWeapons(): ChiangWeaponType[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...DEFAULT_OWNED_WEAPONS];
    const parsed = JSON.parse(raw) as unknown;
    const valid = new Set<string>(WEAPON_SHOP_CATALOG.map((w) => w.id));
    const list = Array.isArray(parsed)
      ? parsed.filter((id): id is ChiangWeaponType => typeof id === 'string' && valid.has(id))
      : [];
    const merged = new Set<ChiangWeaponType>([...DEFAULT_OWNED_WEAPONS, ...list]);
    return Array.from(merged);
  } catch {
    return [...DEFAULT_OWNED_WEAPONS];
  }
}

export function saveOwnedWeapons(owned: ChiangWeaponType[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(new Set(owned))));
  } catch {
    // Ignore storage quota / private mode errors
  }
}
