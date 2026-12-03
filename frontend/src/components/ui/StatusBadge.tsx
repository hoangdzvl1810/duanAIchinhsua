import React from 'react';
import {
  type BadgeTone,
  getStatusDisplay,
  SERVICE_LABELS,
} from '../../utils/statusMeta';
import type { ServiceType } from '../../types/domain';

const TONE_CLASSES: Record<BadgeTone, string> = {
  slate: 'bg-slate-100 text-slate-700 border-slate-200 ring-slate-500/10',
  blue: 'bg-blue-50 text-blue-700 border-blue-200 ring-blue-600/10',
  indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200 ring-indigo-600/10',
  amber: 'bg-amber-50 text-amber-800 border-amber-200 ring-amber-600/10',
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200 ring-emerald-600/10',
  rose: 'bg-rose-50 text-rose-700 border-rose-200 ring-rose-600/10',
  purple: 'bg-purple-50 text-purple-700 border-purple-200 ring-purple-600/10',
  cyan: 'bg-cyan-50 text-cyan-800 border-cyan-200 ring-cyan-600/10',
};

const DOT_CLASSES: Record<BadgeTone, string> = {
  slate: 'bg-slate-500',
  blue: 'bg-blue-600',
  indigo: 'bg-indigo-600',
  amber: 'bg-amber-500',
  emerald: 'bg-emerald-600',
  rose: 'bg-rose-600',
  purple: 'bg-purple-600',
  cyan: 'bg-cyan-600',
};

export const StatusBadge: React.FC<{
  status: string;
  customLabel?: string;
  size?: 'xs' | 'sm';
  showCode?: boolean;
}> = ({ status, customLabel, size = 'xs', showCode = false }) => {
  const meta = getStatusDisplay(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border font-medium whitespace-nowrap ${
        size === 'xs' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-xs'
      } ${TONE_CLASSES[meta.tone]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${DOT_CLASSES[meta.tone]}`} />
      <span>{customLabel ?? meta.label}</span>
      {showCode && <span className="opacity-65 font-mono-num text-[10px]">({status})</span>}
    </span>
  );
};

export const ServiceTypeBadge: React.FC<{ serviceType: ServiceType }> = ({ serviceType }) => {
  const meta = SERVICE_LABELS[serviceType];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${TONE_CLASSES[meta.tone]}`}
    >
      {meta.label}
    </span>
  );
};
