import { useEffect, useState } from 'react';

interface GameLoadingOverlayProps {
  targetProgress: number;
  stageLabel: string;
}

/**
 * Geometrically accurate 12-Ray Kuomintang Blue Sky White Sun Emblem (中國國民黨青天白日黨徽).
 * Outer navy-blue disc, 12 crisp 30°-interval white sun rays, thin dark-blue separating ring,
 * and centered solid white sun disc framed in a subtle ceremonial gold bezel.
 */
function KmtEmblemSvg({ className = 'w-11 h-11' }: { className?: string }) {
  // Precompute the 12 sharp triangular ray polygons around center (100, 100)
  // Official proportions: outer emblem radius 92, ray tips at r=86, ray base ring at r=47,
  // separating blue ring 41..47, central white sun disc r=41.
  const rays: string[] = [];
  for (let i = 0; i < 12; i++) {
    const aCenter = (i * 30 - 90) * (Math.PI / 180);
    const aLeft = ((i * 30 - 90) - 15) * (Math.PI / 180);
    const aRight = ((i * 30 - 90) + 15) * (Math.PI / 180);
    const tipX = 100 + Math.cos(aCenter) * 86;
    const tipY = 100 + Math.sin(aCenter) * 86;
    const lX = 100 + Math.cos(aLeft) * 46;
    const lY = 100 + Math.sin(aLeft) * 46;
    const rX = 100 + Math.cos(aRight) * 46;
    const rY = 100 + Math.sin(aRight) * 46;
    rays.push(
      `${tipX.toFixed(2)},${tipY.toFixed(2)} ${lX.toFixed(2)},${lY.toFixed(2)} ${rX.toFixed(2)},${rY.toFixed(2)}`,
    );
  }

  return (
    <svg
      viewBox="0 0 200 200"
      className={className}
      role="img"
      aria-label="中國國民黨青天白日黨徽"
    >
      {/* Ceremonial outer gold bezel */}
      <circle cx="100" cy="100" r="98" fill="#d4af54" />
      {/* Official deep Republic Blue Sky disc */}
      <circle cx="100" cy="100" r="92" fill="#001b79" />
      {/* 12 White Sun Rays */}
      {rays.map((pts, idx) => (
        <polygon key={idx} points={pts} fill="#ffffff" />
      ))}
      {/* Crisp Blue Sky separating ring between rays and central sun */}
      <circle cx="100" cy="100" r="46" fill="#001b79" />
      {/* Solid White Sun center */}
      <circle cx="100" cy="100" r="39" fill="#ffffff" />
    </svg>
  );
}

export function GameLoadingOverlay({
  targetProgress,
  stageLabel,
}: GameLoadingOverlayProps) {
  const [displayProgress, setDisplayProgress] = useState<number>(0);
  const [fadingOut, setFadingOut] = useState<boolean>(false);
  const [unmounted, setUnmounted] = useState<boolean>(false);

  // Smoothly animate displayed progress up to targetProgress with a minimum graceful sweep
  // so the rolling Kuomintang emblem glides crisply along the full bar even on fast GPUs.
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;

      setDisplayProgress((prev) => {
        const goal = Math.max(0, Math.min(100, targetProgress));
        if (prev >= 99.9 && goal >= 100) return 100;
        // Cap max climb rate at ~68%/sec so the rolling emblem visibly sweeps smoothly across the bar
        const maxStep = Math.max(24, (goal - prev) * 3.8) * dt;
        const clampedStep = Math.min(maxStep, 72 * dt);
        const next = prev + Math.min(Math.max(0, goal - prev), clampedStep);
        return next >= 99.7 && goal >= 100 ? 100 : next;
      });

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [targetProgress]);

  useEffect(() => {
    if (displayProgress < 100 || targetProgress < 100) return;
    const fadeTimer = window.setTimeout(() => setFadingOut(true), 220);
    const hideTimer = window.setTimeout(() => setUnmounted(true), 700);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(hideTimer);
    };
  }, [displayProgress, targetProgress]);

  if (unmounted) return null;

  const pctInt = Math.round(displayProgress);
  // Emblem rolls physically clockwise in sync with horizontal progress across the track (~2 full turns)
  const rollAngleDeg = displayProgress * 7.2;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={`遊戲載入進度 ${pctInt}%`}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0b1326] text-[#f3efe6] px-6 transition-opacity duration-500 ease-out ${
        fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Subtle architectural radial backdrop glow (no neon, disciplined Republic navy palette) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(16, 48, 128, 0.42) 0%, rgba(11, 19, 38, 0.96) 64%, #070d1a 100%)',
        }}
      />

      <div className="relative z-10 w-full max-w-md flex flex-col items-center">
        {/* Centerpiece Continuously Spinning Kuomintang Emblem Crest */}
        <div className="relative flex items-center justify-center mb-6">
          <div
            aria-hidden="true"
            className="absolute w-28 h-28 rounded-full border border-[#d4af54]/25"
          />
          <div className="kmt-emblem-spin drop-shadow-[0_6px_22px_rgba(0,27,121,0.65)]">
            <KmtEmblemSvg className="w-20 h-20" />
          </div>
        </div>

        {/* Dignified Serif Title & Clean Unboxed Subtitle */}
        <h1 className="font-display-serif text-2xl sm:text-3xl font-bold tracking-[0.14em] text-[#f8f3e6] text-center">
          京華四合院・南京城防
        </h1>
        <p className="mt-2 text-xs sm:text-sm tracking-wide text-[#a8b6d4] text-center">
          3D 歷史戰場與城防指揮系統
        </p>

        {/* Loading Bar Track + Rolling Kuomintang Emblem Riding the Progress Front */}
        <div className="mt-10 w-full">
          <div className="relative flex items-center h-11">
            {/* Recessed Dark Navy Bar Track */}
            <div className="w-full h-3.5 rounded-full bg-[#13203d] border border-[#d4af54]/30 overflow-hidden shadow-inner">
              <div
                className="h-full origin-left rounded-full"
                style={{
                  transform: `scaleX(${Math.max(0.01, displayProgress / 100)})`,
                  background:
                    'linear-gradient(90deg, #002395 0%, #1d54c7 62%, #e0b956 100%)',
                }}
              />
            </div>

            {/* Physically Rolling Kuomintang Blue Sky White Sun Emblem on the Leading Edge */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-0 -translate-y-1/2 -ml-5"
              style={{
                left: `${displayProgress}%`,
              }}
            >
              <div
                className="drop-shadow-[0_3px_10px_rgba(0,0,0,0.65)]"
                style={{
                  transform: `rotate(${rollAngleDeg.toFixed(1)}deg)`,
                }}
              >
                <KmtEmblemSvg className="w-10 h-10" />
              </div>
            </div>
          </div>

          {/* Clean Unboxed Stage Copy & Tabular Percentage Readout */}
          <div className="mt-3 flex items-center justify-between gap-4 text-xs">
            <span className="text-[#c8d3e8] truncate">{stageLabel}</span>
            <span className="font-mono-tabular font-semibold text-[#ebd07c] shrink-0">
              {pctInt}%
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
