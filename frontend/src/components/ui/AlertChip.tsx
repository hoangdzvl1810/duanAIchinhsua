import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { LucideIcon } from 'lucide-react';

export type AlertChipTone = 'danger' | 'warning' | 'info' | 'neutral';

const CHIP_TONE_CLASSES: Record<AlertChipTone, string> = {
  danger: 'bg-rose-50 text-rose-700 border-rose-200/90 hover:bg-rose-100/80',
  warning: 'bg-amber-50 text-amber-800 border-amber-200/90 hover:bg-amber-100/80',
  info: 'bg-indigo-50 text-indigo-700 border-indigo-200/90 hover:bg-indigo-100/80',
  neutral: 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200/70',
};

const ICON_TONE_CLASSES: Record<AlertChipTone, string> = {
  danger: 'text-rose-600',
  warning: 'text-amber-600',
  info: 'text-indigo-600',
  neutral: 'text-slate-500',
};

interface TooltipCoords {
  top: number;
  left: number;
  placeBelow: boolean;
}

/**
 * Tooltip nổi qua React Portal để không bao giờ bị cắt bởi overflow-x-auto / overflow-hidden của bảng.
 */
export const HoverTooltip: React.FC<{
  content: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ content, children, className = 'inline-flex' }) => {
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const [coords, setCoords] = useState<TooltipCoords | null>(null);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const placeBelow = rect.top < 64;
    const rawCenter = rect.left + rect.width / 2;
    const clampedLeft = Math.min(Math.max(rawCenter, 140), window.innerWidth - 140);
    setCoords({
      top: placeBelow ? rect.bottom + 7 : rect.top - 7,
      left: clampedLeft,
      placeBelow,
    });
  }, []);

  useEffect(() => {
    if (!coords) return;
    const close = () => setCoords(null);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [coords]);

  if (!content) {
    return <span className={className}>{children}</span>;
  }

  return (
    <>
      <span
        ref={triggerRef}
        onMouseEnter={updatePosition}
        onMouseLeave={() => setCoords(null)}
        onFocus={updatePosition}
        onBlur={() => setCoords(null)}
        className={className}
      >
        {children}
      </span>
      {coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              transform: coords.placeBelow
                ? 'translate(-50%, 0)'
                : 'translate(-50%, -100%)',
              zIndex: 9999,
            }}
            className="pointer-events-none max-w-[280px] rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium leading-snug text-white shadow-xl"
          >
            {content}
          </div>,
          document.body
        )}
    </>
  );
};

/**
 * Chip cảnh báo siêu gọn cho bảng dữ liệu:
 * Chỉ hiển thị Icon SVG + nhãn ngắn hoặc số đếm; rê chuột vào mới hiện chi tiết đầy đủ qua Tooltip.
 */
export const AlertChip: React.FC<{
  icon: LucideIcon;
  label?: string | number;
  tone?: AlertChipTone;
  tooltip: React.ReactNode;
}> = ({ icon: Icon, label, tone = 'warning', tooltip }) => {
  return (
    <HoverTooltip content={tooltip}>
      <span
        tabIndex={0}
        className={`inline-flex h-5 items-center gap-1 rounded-md border px-1.5 text-[11px] font-semibold leading-none whitespace-nowrap cursor-help select-none transition-colors focus:outline-none ${CHIP_TONE_CLASSES[tone]}`}
      >
        <Icon className={`h-3 w-3 shrink-0 ${ICON_TONE_CLASSES[tone]}`} />
        {label !== undefined && label !== '' && (
          <span className="font-mono-num">{label}</span>
        )}
      </span>
    </HoverTooltip>
  );
};
