import React, { useCallback, useEffect, useRef, useState } from 'react';

let panelZCounter = 24;

interface DraggablePanelProps {
  ariaLabel: string;
  className?: string;
  children: React.ReactNode;
  /** Optional key to reset drag offset when changed */
  resetKey?: string | number;
}

const INTERACTIVE_SELECTOR =
  'button, input, select, textarea, a, label, [role="button"], [data-no-drag="true"]';

/**
 * Floating draggable HUD window wrapper.
 * Supports smooth pointer drag (mouse & touch) from the header or any non-interactive area,
 * keeps the panel clamped inside the viewport, raises z-index on focus, and resets on double-click of empty header chrome.
 */
export function DraggablePanel({
  ariaLabel,
  className = '',
  children,
  resetKey,
}: DraggablePanelProps) {
  const asideRef = useRef<HTMLElement>(null);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [zIndex, setZIndex] = useState<number>(22);

  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    baseRectLeft: number;
    baseRectTop: number;
    width: number;
    height: number;
  }>({
    active: false,
    pointerId: -1,
    startClientX: 0,
    startClientY: 0,
    originX: 0,
    originY: 0,
    baseRectLeft: 0,
    baseRectTop: 0,
    width: 0,
    height: 0,
  });

  useEffect(() => {
    setOffset({ x: 0, y: 0 });
  }, [resetKey]);

  const bringToFront = useCallback(() => {
    panelZCounter = panelZCounter >= 38 ? 25 : panelZCounter + 1;
    setZIndex(panelZCounter);
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      // Bring window to front on any interaction
      bringToFront();
      if (e.button !== 0) return;

      const target = e.target as HTMLElement | null;
      if (target && target.closest(INTERACTIVE_SELECTOR)) {
        return;
      }

      const el = asideRef.current;
      if (!el) return;

      const rect = el.getBoundingClientRect();
      // Compute the element's un-translated anchor position
      const baseRectLeft = rect.left - offset.x;
      const baseRectTop = rect.top - offset.y;

      dragStateRef.current = {
        active: true,
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        originX: offset.x,
        originY: offset.y,
        baseRectLeft,
        baseRectTop,
        width: rect.width,
        height: rect.height,
      };
      setDragging(true);
      e.stopPropagation();
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unsupported
      }
    },
    [bringToFront, offset.x, offset.y],
  );

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const ds = dragStateRef.current;
    if (!ds.active || e.pointerId !== ds.pointerId) return;

    e.stopPropagation();
    const rawX = ds.originX + (e.clientX - ds.startClientX);
    const rawY = ds.originY + (e.clientY - ds.startClientY);

    const pad = 8;
    const minLeft = pad;
    const maxLeft = Math.max(pad, window.innerWidth - ds.width - pad);
    const minTop = pad;
    const maxTop = Math.max(pad, window.innerHeight - ds.height - pad);

    const clampedLeft = Math.min(maxLeft, Math.max(minLeft, ds.baseRectLeft + rawX));
    const clampedTop = Math.min(maxTop, Math.max(minTop, ds.baseRectTop + rawY));

    setOffset({
      x: clampedLeft - ds.baseRectLeft,
      y: clampedTop - ds.baseRectTop,
    });
  }, []);

  const endDrag = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const ds = dragStateRef.current;
    if (!ds.active || e.pointerId !== ds.pointerId) return;
    ds.active = false;
    setDragging(false);
    e.stopPropagation();
    const el = asideRef.current;
    if (el) {
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
  }, []);

  // Re-clamp cleanly if the browser window resizes
  useEffect(() => {
    const onResize = () => {
      const el = asideRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const pad = 8;
      let adjustX = 0;
      let adjustY = 0;
      if (rect.right > window.innerWidth - pad) {
        adjustX = window.innerWidth - pad - rect.right;
      } else if (rect.left < pad) {
        adjustX = pad - rect.left;
      }
      if (rect.bottom > window.innerHeight - pad) {
        adjustY = window.innerHeight - pad - rect.bottom;
      } else if (rect.top < pad) {
        adjustY = pad - rect.top;
      }
      if (adjustX !== 0 || adjustY !== 0) {
        setOffset((prev) => ({ x: prev.x + adjustX, y: prev.y + adjustY }));
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handleDoubleClick = useCallback((e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (target && target.closest(INTERACTIVE_SELECTOR)) return;
    setOffset({ x: 0, y: 0 });
  }, []);

  return (
    <aside
      ref={asideRef}
      aria-label={ariaLabel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={handleDoubleClick}
      style={{
        transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
        zIndex,
      }}
      className={`${className} ${dragging ? 'cursor-grabbing select-none shadow-2xl' : 'cursor-grab'}`}
    >
      {children}
    </aside>
  );
}
