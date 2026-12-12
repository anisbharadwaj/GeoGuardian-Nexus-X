import React, { useState } from 'react';
import type { DailyDischargePoint, DailyWeatherPoint } from '../../shared/types.ts';

interface TelemetryChartsProps {
  forecast7Day: DailyWeatherPoint[];
  dischargeSeries: DailyDischargePoint[];
  dischargeUnavailable: boolean;
}

export const TelemetryCharts: React.FC<TelemetryChartsProps> = ({
  forecast7Day,
  dischargeSeries,
  dischargeUnavailable,
}) => {
  const [hoveredRainIdx, setHoveredRainIdx] = useState<number | null>(null);
  const [hoveredFlowIdx, setHoveredFlowIdx] = useState<number | null>(null);

  const maxRain = Math.max(
    25,
    ...forecast7Day.map((d) => Math.max(d.rainMm, d.historicalNormalMm)),
  );

  const validFlows = dischargeSeries
    .map((p) => p.dischargeM3s ?? p.meanM3s ?? 0)
    .filter((v) => v > 0);
  const maxFlow = Math.max(100, ...validFlows);

  const buildPolyline = (
    items: DailyDischargePoint[],
    accessor: (p: DailyDischargePoint) => number | null,
    w = 340,
    h = 92,
  ) => {
    const pts: string[] = [];
    items.forEach((p, idx) => {
      const val = accessor(p);
      if (val === null) return;
      const x = items.length > 1 ? (idx / (items.length - 1)) * (w - 20) + 10 : w / 2;
      const y = h - 14 - (val / maxFlow) * (h - 26);
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    });
    return pts.join(' ');
  };

  const hoveredRain = hoveredRainIdx !== null ? forecast7Day[hoveredRainIdx] : null;
  const hoveredFlow = hoveredFlowIdx !== null ? dischargeSeries[hoveredFlowIdx] : null;

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {/* 7-Day Rainfall Outlook vs Historical Normal */}
      <div className="hud-panel p-3">
        <div className="flex items-center justify-between gap-2 mb-2">
          <h3 className="text-xs font-display text-cyan-200 tracking-wide">
            7-Day Rainfall Outlook vs Baseline
          </h3>
          <span className="text-[11px] font-telemetry text-slate-400">
            {hoveredRain
              ? `${hoveredRain.date}: ${hoveredRain.rainMm} mm (Norm ${hoveredRain.historicalNormalMm} mm)`
              : 'Units: mm/day'}
          </span>
        </div>
        {forecast7Day.length === 0 ? (
          <div className="h-24 flex items-center justify-center text-xs text-slate-400 font-telemetry">
            No rainfall series available
          </div>
        ) : (
          <div className="h-24 flex items-end gap-1.5 pt-2">
            {forecast7Day.map((d, idx) => {
              const barPct = Math.max(4, Math.min(100, (d.rainMm / maxRain) * 100));
              const normPct = Math.max(2, Math.min(100, (d.historicalNormalMm / maxRain) * 100));
              return (
                <div
                  key={d.date}
                  onMouseEnter={() => setHoveredRainIdx(idx)}
                  onMouseLeave={() => setHoveredRainIdx(null)}
                  className="flex-1 h-full flex flex-col justify-end items-center relative group cursor-crosshair"
                >
                  <div
                    className="w-full border-t border-dashed border-amber-400/70 absolute left-0 pointer-events-none"
                    style={{ bottom: `${normPct * 0.78 + 14}%` }}
                  />
                  <div
                    className={`w-full transition-colors ${
                      d.rainMm > 64
                        ? 'bg-red-500/80'
                        : d.rainMm > 25
                          ? 'bg-amber-400/80'
                          : 'bg-cyan-400/75 group-hover:bg-cyan-300'
                    }`}
                    style={{ height: `${barPct * 0.78}%` }}
                  />
                  <span className="text-[10px] font-telemetry text-slate-400 mt-1">
                    {d.date.slice(5)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modelled River Discharge History & Forecast */}
      <div className="hud-panel p-3">
        <div className="flex items-center justify-between gap-2 mb-2">
          <h3 className="text-xs font-display text-cyan-200 tracking-wide">
            GloFAS Modelled River Discharge
          </h3>
          <span className="text-[11px] font-telemetry text-slate-400">
            {hoveredFlow && hoveredFlow.dischargeM3s !== null
              ? `${hoveredFlow.date}: ${hoveredFlow.dischargeM3s.toFixed(0)} m³/s`
              : 'Past 7d / Next 7d'}
          </span>
        </div>

        {dischargeUnavailable || dischargeSeries.length === 0 ? (
          <div className="h-24 flex items-center justify-center text-xs text-amber-300 font-telemetry border border-dashed border-amber-500/30">
            MODELLED DISCHARGE UNAVAILABLE
          </div>
        ) : (
          <div className="relative h-24">
            <svg viewBox="0 0 340 92" className="w-full h-full" role="img" aria-label="River discharge sparkline">
              <line x1="10" y1="78" x2="330" y2="78" stroke="rgba(148,163,184,0.2)" strokeWidth="1" />
              {/* Forecast boundary vertical line */}
              <line x1="170" y1="8" x2="170" y2="82" stroke="rgba(245,158,11,0.4)" strokeDasharray="3 3" strokeWidth="1" />
              {/* Historical mean line */}
              <polyline
                fill="none"
                stroke="#64748b"
                strokeWidth="1.2"
                strokeDasharray="3 3"
                points={buildPolyline(dischargeSeries, (p) => p.meanM3s)}
              />
              {/* Modelled discharge curve */}
              <polyline
                fill="none"
                stroke="#00f0ff"
                strokeWidth="2"
                points={buildPolyline(dischargeSeries, (p) => p.dischargeM3s)}
              />
              {dischargeSeries.map((p, idx) => {
                if (p.dischargeM3s === null) return null;
                const x = (idx / Math.max(1, dischargeSeries.length - 1)) * 320 + 10;
                const y = 78 - (p.dischargeM3s / maxFlow) * 66;
                return (
                  <circle
                    key={p.date}
                    cx={x}
                    cy={y}
                    r={hoveredFlowIdx === idx ? 4 : 2.2}
                    fill={p.isForecast ? '#60a5fa' : '#00f0ff'}
                    onMouseEnter={() => setHoveredFlowIdx(idx)}
                    onMouseLeave={() => setHoveredFlowIdx(null)}
                    className="cursor-crosshair"
                  />
                );
              })}
            </svg>
            <div className="flex justify-between text-[10px] font-telemetry text-slate-400 px-1 -mt-2">
              <span>Past 7d</span>
              <span className="text-amber-300/80">Today</span>
              <span>Forecast +7d</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
