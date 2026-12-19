import React, { useMemo, useState } from 'react';
import { Check, Coins, Flame, ShieldAlert, X } from 'lucide-react';
import type { ChiangWeaponType } from '../scene/chiangCommander';
import {
  WEAPON_SHOP_CATALOG,
  type WeaponShopCategory,
  type WeaponShopSpec,
} from '../scene/weaponShopCatalog';

interface WeaponShopModalProps {
  open: boolean;
  onClose: () => void;
  isNightTheme: boolean;
  silverCoins: number;
  ownedWeapons: ChiangWeaponType[];
  equippedWeapon: ChiangWeaponType;
  onBuyOrEquip: (weapon: WeaponShopSpec) => void;
}

function WeaponIllustration({ spec }: { spec: WeaponShopSpec }) {
  if (spec.id === 'huochong') {
    return (
      <svg viewBox="0 0 112 72" className="w-20 h-14 shrink-0" aria-hidden="true">
        <ellipse cx="56" cy="64" rx="40" ry="4.5" fill="rgba(0,0,0,0.24)" />
        {/* Walnut tiller stock (木托) */}
        <path
          d="M 8 44 L 42 36 L 44 45 L 18 54 Q 10 55 8 44 Z"
          fill="#543118"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="1"
        />
        <rect x="7" y="43" width="5" height="10" rx="1" fill="#c99c42" />
        {/* Bronze hand-cannon barrel (青銅銃管) with bamboo-node rings & trumpet bell */}
        <path
          d="M 38 30 L 80 25 L 98 18 L 101 40 L 81 36 L 38 42 Z"
          fill="#7c6336"
          stroke="#e2b85e"
          strokeWidth="1.2"
        />
        {/* Bamboo reinforcing rings (竹節箍) */}
        <rect x="44" y="29" width="4" height="13" rx="1" fill="#d4a348" />
        <rect x="61" y="27" width="4" height="12.5" rx="1" fill="#d4a348" />
        <rect x="77" y="25" width="4" height="12" rx="1" fill="#d4a348" />
        {/* Glowing ignition ember & flame spark at touch-hole (火門火繩) */}
        <circle cx="48" cy="26" r="3" fill="#ff9f2e" />
        <circle cx="48" cy="26" r="5.5" fill="rgba(255,120,20,0.35)" />
        {/* Trumpet bore mouth & flame wisp */}
        <ellipse cx="99.5" cy="29" rx="3" ry="10.5" fill="#1b140d" />
        <path d="M 101 24 L 111 21 L 106 29 L 111 36 L 101 34 Z" fill="#ff7b1c" opacity="0.85" />
      </svg>
    );
  }

  const isPistol = spec.id === 'c96' || spec.id === 'glock18';
  return (
    <svg viewBox="0 0 112 72" className="w-20 h-14 shrink-0" aria-hidden="true">
      <ellipse cx="56" cy="64" rx="34" ry="4" fill="rgba(0,0,0,0.2)" />
      {isPistol ? (
        <>
          <rect x="34" y="24" width="46" height="11" rx="2" fill={spec.bodyHex} stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
          <path d="M 38 35 L 48 35 L 42 56 L 32 54 Z" fill={spec.trimHex} />
          <rect x="76" y="26" width="12" height="5" rx="1" fill={spec.bodyHex} />
        </>
      ) : (
        <>
          <path d="M 12 33 L 34 30 L 34 39 L 12 46 Z" fill={spec.trimHex} />
          <rect x="32" y="27" width="44" height="12" rx="1.5" fill={spec.bodyHex} stroke="rgba(255,255,255,0.2)" strokeWidth="1" />
          <rect x="76" y="30" width="24" height="4.5" rx="1" fill={spec.bodyHex} />
          <rect x="52" y="39" width="8" height="17" rx="1.5" fill="#23262b" transform="rotate(-12 56 47)" />
          <rect x="38" y="39" width="6" height="12" rx="1" fill={spec.trimHex} transform="rotate(14 41 45)" />
        </>
      )}
    </svg>
  );
}

const TABS: Array<{ id: WeaponShopCategory; label: string }> = [
  { id: 'all', label: '全部軍械' },
  { id: 'huochong', label: '火銃專區' },
  { id: 'rifle_smg', label: '步槍 / 衝鋒槍' },
  { id: 'pistol_lmg', label: '手槍 / 機槍' },
];

export function WeaponShopModal({
  open,
  onClose,
  isNightTheme,
  silverCoins,
  ownedWeapons,
  equippedWeapon,
  onBuyOrEquip,
}: WeaponShopModalProps) {
  const [category, setCategory] = useState<WeaponShopCategory>('all');

  const items = useMemo(() => {
    if (category === 'all') return WEAPON_SHOP_CATALOG;
    return WEAPON_SHOP_CATALOG.filter((w) => w.category === category);
  }, [category]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/55 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="中正軍械莊"
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-3xl max-h-[86vh] flex flex-col rounded-xl border shadow-2xl overflow-hidden ${
          isNightTheme
            ? 'border-amber-400/35 bg-[#151822]/96 text-[#f3efe7]'
            : 'border-[#7a201b]/35 bg-[#faf4e8]/98 text-[#2a1f16]'
        }`}
      >
        <div
          className={`flex items-center justify-between px-4 py-3 border-b ${
            isNightTheme
              ? 'border-amber-400/20 bg-gradient-to-r from-[#5a2410]/90 via-[#3f1c14]/85 to-[#1c2335]/85'
              : 'border-[#7a201b]/20 bg-gradient-to-r from-[#5e2a12] via-[#8b3014] to-[#4a1d10] text-[#fdf3d7]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <Flame className="w-5 h-5 text-amber-300" />
            <div>
              <h2 className="text-base font-bold tracking-wider">中正軍械莊 · 專售火銃</h2>
              <p className="text-[11px] opacity-85">
                金陵鍛造大明青銅火銃（黑火藥震爆擊飛）與各式制式軍械
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 rounded-full bg-black/30 px-3 py-1 border border-amber-300/40">
              <Coins className="w-3.5 h-3.5 text-amber-300" />
              <span className="font-mono-tech text-xs font-bold text-amber-200">{silverCoins}</span>
              <span className="text-[11px] text-amber-100/90">銀元</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="關閉軍械莊"
              className="rounded-lg p-1.5 hover:bg-white/15 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div
          className={`flex items-center gap-1.5 px-4 py-2.5 border-b overflow-x-auto ${
            isNightTheme ? 'border-white/10 bg-[#10131b]' : 'border-[#7a201b]/12 bg-[#f2e8d4]'
          }`}
        >
          {TABS.map((tab) => {
            const active = category === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? isNightTheme
                      ? 'bg-orange-500/35 text-amber-100 border border-amber-400/55'
                      : 'bg-[#8b3014] text-[#fdf3d7] border border-[#8b3014]'
                    : isNightTheme
                      ? 'text-[#b7becc] hover:bg-white/10 border border-transparent'
                      : 'text-[#5b4634] hover:bg-black/6 border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
          <span className="ml-auto text-[11px] opacity-70 whitespace-nowrap hidden sm:inline">
            擊殺敵軍 +8 銀元 / 守城每日 +25 銀元
          </span>
        </div>

        <div className="p-4 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3">
          {items.map((spec) => {
            const owned = ownedWeapons.includes(spec.id);
            const equipped = equippedWeapon === spec.id;
            const canAfford = silverCoins >= spec.price;
            return (
              <div
                key={spec.id}
                className={`flex flex-col rounded-xl border p-3 transition-all ${
                  spec.featured
                    ? isNightTheme
                      ? 'sm:col-span-2 border-amber-400/70 bg-gradient-to-r from-orange-900/35 via-amber-900/20 to-[#181e2c]/80 shadow-md'
                      : 'sm:col-span-2 border-[#b5471a]/60 bg-gradient-to-r from-[#fff3dc] via-[#fffaf0] to-[#f8ead0] shadow-sm'
                    : equipped
                      ? isNightTheme
                        ? 'border-amber-400/65 bg-amber-500/12'
                        : 'border-[#8b3014] bg-[#fffaf0] ring-1 ring-[#8b3014]/35'
                      : isNightTheme
                        ? 'border-white/10 bg-white/5 hover:border-amber-400/40'
                        : 'border-[#8a6d4b]/25 bg-white/80 hover:border-[#8b3014]/40'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`rounded-lg p-1.5 border ${
                      isNightTheme
                        ? 'bg-[#0c0f16] border-white/10'
                        : 'bg-[#efe5cf] border-[#8a6d4b]/20'
                    }`}
                  >
                    <WeaponIllustration spec={spec} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm font-bold leading-tight">{spec.name}</span>
                      {spec.badge && (
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                            isNightTheme
                              ? 'bg-orange-500/35 text-amber-200 border border-amber-400/40'
                              : 'bg-[#9e2a16] text-[#fff6df]'
                          }`}
                        >
                          {spec.badge}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] opacity-80 mt-1 leading-snug">{spec.subtitle}</p>
                    <div className="flex items-center gap-2 mt-1.5 text-[10px] opacity-75">
                      <span>{spec.damageLabel}</span>
                      <span>·</span>
                      <span>{spec.rateLabel}</span>
                    </div>
                  </div>
                </div>

                <div className="mt-3 pt-2 border-t border-current/10 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 text-[11px] font-medium opacity-85">
                    {spec.id === 'huochong' ? (
                      <Flame className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                    ) : (
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    )}
                    <span>{spec.id === 'huochong' ? '近中距範圍震爆 · 買即裝備' : '點擊即可切換裝備'}</span>
                  </div>
                  <button
                    type="button"
                    disabled={!owned && !canAfford}
                    onClick={() => onBuyOrEquip(spec)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors shrink-0 ${
                      equipped
                        ? isNightTheme
                          ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40 cursor-default'
                          : 'bg-emerald-700/15 text-emerald-900 border border-emerald-700/35 cursor-default'
                        : owned
                          ? isNightTheme
                            ? 'bg-sky-500/30 hover:bg-sky-500/45 text-sky-100 border border-sky-400/40 cursor-pointer'
                            : 'bg-[#1d4e89] hover:bg-[#163d6b] text-white cursor-pointer'
                          : canAfford
                            ? isNightTheme
                              ? 'bg-orange-500/45 hover:bg-orange-500/65 text-amber-50 border border-amber-400/60 cursor-pointer'
                              : 'bg-[#9e2a16] hover:bg-[#7d2010] text-[#fff6df] cursor-pointer'
                            : 'bg-black/15 opacity-50 cursor-not-allowed'
                    }`}
                  >
                    {equipped ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        裝備中
                      </>
                    ) : owned ? (
                      '裝備'
                    ) : (
                      <>
                        <Coins className="w-3 h-3" />
                        {spec.price}
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
