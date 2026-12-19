import React, { useMemo, useState } from 'react';
import { Check, Coins, ShoppingBag, Sparkles, X } from 'lucide-react';
import {
  type ChiangShoeId,
  SHOE_CATALOG,
  type ShoeCategory,
  type ShoeSpec,
} from '../scene/shoeShopCatalog';

interface ShoeShopModalProps {
  open: boolean;
  onClose: () => void;
  isNightTheme: boolean;
  silverCoins: number;
  ownedShoes: ChiangShoeId[];
  equippedShoe: ChiangShoeId;
  onBuyOrEquip: (shoe: ShoeSpec) => void;
}

function ShoeIllustration({ spec }: { spec: ShoeSpec }) {
  const isTall = spec.shaftHeight >= 0.42;
  const isMid = spec.shaftHeight >= 0.28 && spec.shaftHeight < 0.42;
  const shaftTopY = isTall ? (spec.shaftHeight >= 0.52 ? 10 : 18) : isMid ? 30 : 48;
  const bootPath = `M 28 ${shaftTopY} L 46 ${shaftTopY} L 48 56 Q 58 58 68 62 Q 71 64 70 68 L 26 68 L 26 56 Z`;

  return (
    <svg viewBox="0 0 92 80" className="w-16 h-14 shrink-0" aria-hidden="true">
      {/* Subtle plinth shadow */}
      <ellipse cx="48" cy="72" rx="28" ry="4" fill="rgba(0,0,0,0.22)" />
      {/* Main boot/shoe silhouette */}
      <path d={bootPath} fill={spec.mainHex} stroke="rgba(255,255,255,0.24)" strokeWidth="1.2" />
      {/* Gloss sheen */}
      <path
        d={`M 32 ${shaftTopY + 5} L 36 ${shaftTopY + 5} L 37 56 L 33 56 Z`}
        fill="rgba(255,255,255,0.2)"
      />
      {/* Sole & heel */}
      <rect x="26" y="66" width="13" height="5" rx="1" fill={spec.soleHex} />
      <path d="M 39 67 L 70 67 L 70 70 Q 54 71 39 70 Z" fill={spec.soleHex} />
      {/* Special trims */}
      {spec.trimStyle === 'gold_braid' && (
        <>
          <rect x="27" y={shaftTopY} width="20" height="4.5" rx="1" fill={spec.trimHex ?? '#e6be4c'} />
          <rect x="27" y={shaftTopY + 4.5} width="20" height="2" fill="#8b1b22" />
        </>
      )}
      {spec.trimStyle === 'fur_cuff' && (
        <path
          d={`M 25 ${shaftTopY} Q 37 ${shaftTopY - 5} 49 ${shaftTopY} Q 50 ${shaftTopY + 8} 48 ${shaftTopY + 10} L 26 ${shaftTopY + 10} Q 24 ${shaftTopY + 7} 25 ${shaftTopY} Z`}
          fill={spec.trimHex ?? '#f4f0e8'}
          stroke="rgba(0,0,0,0.12)"
          strokeWidth="0.8"
        />
      )}
      {spec.trimStyle === 'buckle' && (
        <>
          <rect x="27" y={shaftTopY + 4} width="20" height="3" fill="#472611" />
          <rect x="40" y={shaftTopY + 3} width="5" height="5" rx="0.8" fill={spec.trimHex ?? '#d9b14e'} />
          <rect x="27" y="50" width="21" height="2.8" fill="#472611" />
          <rect x="39" y="49" width="5" height="4.8" rx="0.8" fill={spec.trimHex ?? '#d9b14e'} />
        </>
      )}
      {spec.trimStyle === 'laces' && (
        <g stroke={spec.trimHex ?? '#e3d2b0'} strokeWidth="1.6" strokeLinecap="round">
          <line x1="42" y1={shaftTopY + 10} x2="50" y2={shaftTopY + 12} />
          <line x1="42" y1={shaftTopY + 16} x2="51" y2={shaftTopY + 18} />
          <line x1="43" y1={shaftTopY + 22} x2="52" y2={shaftTopY + 24} />
        </g>
      )}
      {/* Cavalry brass spur */}
      {spec.hasSpurs && (
        <g>
          <path d="M 26 60 L 20 60" stroke="#e2bb52" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="18.5" cy="60" r="2.6" fill="#e2bb52" />
        </g>
      )}
    </svg>
  );
}

const TABS: Array<{ id: ShoeCategory; label: string }> = [
  { id: 'all', label: '全部鞋類' },
  { id: 'tall_boot', label: '長靴專區' },
  { id: 'dress', label: '皮鞋禮鞋' },
  { id: 'casual', label: '輕便行軍鞋' },
];

export function ShoeShopModal({
  open,
  onClose,
  isNightTheme,
  silverCoins,
  ownedShoes,
  equippedShoe,
  onBuyOrEquip,
}: ShoeShopModalProps) {
  const [category, setCategory] = useState<ShoeCategory>('tall_boot');

  const items = useMemo(() => {
    if (category === 'all') return SHOE_CATALOG;
    return SHOE_CATALOG.filter((s) => s.category === category);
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
        aria-label="中正皮靴莊"
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-3xl max-h-[86vh] flex flex-col rounded-xl border shadow-2xl overflow-hidden ${
          isNightTheme
            ? 'border-amber-400/35 bg-[#151822]/96 text-[#f3efe7]'
            : 'border-[#7a201b]/35 bg-[#faf4e8]/98 text-[#2a1f16]'
        }`}
      >
        {/* Header plaque */}
        <div
          className={`flex items-center justify-between px-4 py-3 border-b ${
            isNightTheme
              ? 'border-amber-400/20 bg-gradient-to-r from-[#5a1614]/85 via-[#3d1717]/80 to-[#1c2335]/85'
              : 'border-[#7a201b]/20 bg-gradient-to-r from-[#7e1c17] via-[#91241d] to-[#5e1511] text-[#fdf3d7]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="w-5 h-5 text-amber-300" />
            <div>
              <h2 className="text-base font-bold tracking-wider">中正皮靴莊 · 國軍鞋坊</h2>
              <p className="text-[11px] opacity-85">
                專營將官高筒馬靴、儀仗長靴、雪地毛靴與各式禮賓軍鞋（即買即換穿）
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
              aria-label="關閉皮靴莊"
              className="rounded-lg p-1.5 hover:bg-white/15 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Category Filter Tabs */}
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
                      ? 'bg-amber-500/30 text-amber-200 border border-amber-400/50'
                      : 'bg-[#7e1c17] text-[#fdf3d7] border border-[#7e1c17]'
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

        {/* Shoe Cards Grid */}
        <div className="p-4 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {items.map((spec) => {
            const owned = ownedShoes.includes(spec.id);
            const equipped = equippedShoe === spec.id;
            const canAfford = silverCoins >= spec.price;
            return (
              <div
                key={spec.id}
                className={`flex flex-col rounded-xl border p-3 transition-all ${
                  equipped
                    ? isNightTheme
                      ? 'border-amber-400/70 bg-amber-500/12 shadow-md'
                      : 'border-[#9e2622] bg-[#fffaf0] ring-1 ring-[#9e2622]/40 shadow-sm'
                    : isNightTheme
                      ? 'border-white/10 bg-white/5 hover:border-amber-400/40'
                      : 'border-[#8a6d4b]/25 bg-white/80 hover:border-[#7e1c17]/40'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div
                    className={`rounded-lg p-1 border ${
                      isNightTheme
                        ? 'bg-[#0c0f16] border-white/10'
                        : 'bg-[#efe5cf] border-[#8a6d4b]/20'
                    }`}
                  >
                    <ShoeIllustration spec={spec} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1 flex-wrap">
                      <span className="text-sm font-bold leading-tight">{spec.name}</span>
                      {spec.isTallBoot && (
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                            isNightTheme
                              ? 'bg-amber-500/25 text-amber-200'
                              : 'bg-[#7e1c17]/12 text-[#7e1c17]'
                          }`}
                        >
                          長靴
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] opacity-75 mt-1 leading-snug">{spec.subtitle}</p>
                  </div>
                </div>

                <div className="mt-3 pt-2 border-t border-current/10 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 text-[11px] font-medium opacity-90">
                    <Sparkles className="w-3 h-3 text-amber-500 shrink-0" />
                    <span>{spec.perkLabel}</span>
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
                              ? 'bg-amber-500/35 hover:bg-amber-500/50 text-amber-100 border border-amber-400/50 cursor-pointer'
                              : 'bg-[#8d211b] hover:bg-[#701914] text-[#fff6df] cursor-pointer'
                            : 'bg-black/15 opacity-50 cursor-not-allowed'
                    }`}
                  >
                    {equipped ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        穿著中
                      </>
                    ) : owned ? (
                      '換穿'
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
