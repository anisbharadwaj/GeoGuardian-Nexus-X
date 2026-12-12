import React from 'react';
import type { AnisState } from '../../../shared/types.ts';

interface AnisAvatarProps {
  state: AnisState;
  size?: number;
  reducedMotion?: boolean;
}

const STATE_VISUALS: Record<
  AnisState,
  { stroke: string; core: string; label: string; glyph: string }
> = {
  IDLE: { stroke: '#22d3ee', core: '#0891b2', label: 'IDLE', glyph: '○' },
  LISTENING: { stroke: '#34d399', core: '#10b981', label: 'LISTENING', glyph: '◉' },
  UNDERSTANDING: { stroke: '#60a5fa', core: '#3b82f6', label: 'UNDERSTANDING', glyph: '◈' },
  ANALYSING: { stroke: '#fbbf24', core: '#f59e0b', label: 'ANALYSING', glyph: '◇' },
  SPEAKING: { stroke: '#00f0ff', core: '#06b6d4', label: 'SPEAKING', glyph: '▶' },
  MONITORING: { stroke: '#38bdf8', core: '#0284c7', label: 'MONITORING', glyph: '◎' },
  OFFLINE: { stroke: '#f97316', core: '#ea580c', label: 'OFFLINE', glyph: '△' },
  ERROR: { stroke: '#ef4444', core: '#dc2626', label: 'ERROR', glyph: '✕' },
};

export const AnisAvatar: React.FC<AnisAvatarProps> = ({
  state,
  size = 38,
  reducedMotion = false,
}) => {
  const vis = STATE_VISUALS[state];
  const activeMotion =
    !reducedMotion && (state === 'LISTENING' || state === 'ANALYSING' || state === 'SPEAKING' || state === 'UNDERSTANDING');

  return (
    <div className="inline-flex items-center gap-2 shrink-0" title={`ANIS State: ${vis.label}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        aria-label={`ANIS Avatar State ${vis.label}`}
        className="shrink-0"
      >
        <circle
          cx="24"
          cy="24"
          r="21"
          fill="#030712"
          stroke={vis.stroke}
          strokeOpacity="0.45"
          strokeWidth="1.5"
        />
        <circle
          cx="24"
          cy="24"
          r="16"
          fill="none"
          stroke={vis.stroke}
          strokeWidth="1.4"
          strokeDasharray="6 4"
        >
          {activeMotion && (
            <animateTransform
              attributeName="transform"
              type="rotate"
              from="0 24 24"
              to="360 24 24"
              dur={state === 'ANALYSING' ? '3.5s' : '6s'}
              repeatCount="indefinite"
            />
          )}
        </circle>
        <circle
          cx="24"
          cy="24"
          r="10.5"
          fill="none"
          stroke={vis.stroke}
          strokeOpacity="0.8"
          strokeWidth="1.2"
          strokeDasharray="3 3"
        >
          {activeMotion && (
            <animateTransform
              attributeName="transform"
              type="rotate"
              from="360 24 24"
              to="0 24 24"
              dur="5s"
              repeatCount="indefinite"
            />
          )}
        </circle>
        <polygon
          points="24,17 30,24 24,31 18,24"
          fill={vis.core}
          fillOpacity="0.35"
          stroke={vis.stroke}
          strokeWidth="1.4"
        />
        <circle cx="24" cy="24" r="2.4" fill={vis.stroke} />
      </svg>
    </div>
  );
};

export function getAnisStateBadgeText(state: AnisState): { label: string; glyph: string; color: string } {
  const v = STATE_VISUALS[state];
  return { label: v.label, glyph: v.glyph, color: v.stroke };
}
