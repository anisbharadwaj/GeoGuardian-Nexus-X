import type { AlertLevel } from '../../shared/types.ts';

export function getAlertStyle(level: AlertLevel): {
  text: string;
  border: string;
  bg: string;
  hex: string;
  glyph: string;
} {
  switch (level) {
    case 'CRITICAL':
      return {
        text: 'text-red-400',
        border: 'border-red-500/60',
        bg: 'bg-red-950/60',
        hex: '#EF4444',
        glyph: '✖',
      };
    case 'VERY HIGH':
      return {
        text: 'text-orange-400',
        border: 'border-orange-500/60',
        bg: 'bg-orange-950/50',
        hex: '#F97316',
        glyph: '■',
      };
    case 'HIGH':
      return {
        text: 'text-amber-300',
        border: 'border-amber-500/60',
        bg: 'bg-amber-950/50',
        hex: '#F59E0B',
        glyph: '◆',
      };
    case 'MODERATE':
      return {
        text: 'text-sky-300',
        border: 'border-sky-500/50',
        bg: 'bg-sky-950/50',
        hex: '#60A5FA',
        glyph: '▲',
      };
    default:
      return {
        text: 'text-emerald-400',
        border: 'border-emerald-500/50',
        bg: 'bg-emerald-950/40',
        hex: '#10B981',
        glyph: '●',
      };
  }
}

export function formatIstTime(utcIso: string): string {
  const date = new Date(utcIso);
  if (Number.isNaN(date.getTime())) return utcIso;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}
