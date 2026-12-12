import React, { useState } from 'react';
import type { DistrictMetadata, ElevationGridResponse } from '../../shared/types.ts';
import type { OverviewDistrictRow } from '../services/apiClient.ts';
import { getAlertStyle } from '../utils/riskStyles.ts';

interface AssamMap2DFallbackProps {
  districts: DistrictMetadata[];
  overviewRows: OverviewDistrictRow[];
  rivers: {
    brahmaputra: Array<[number, number]>;
    barak: Array<[number, number]>;
    subansiri: Array<[number, number]>;
    manasBeki: Array<[number, number]>;
  };
  selectedDistrictId: string;
  onSelectDistrict: (id: string) => void;
  showRivers: boolean;
  showHeatmap: boolean;
  elevationGrid: ElevationGridResponse | null;
  reasonBanner?: string;
}

const MIN_LON = 89.6;
const MAX_LON = 95.6;
const MIN_LAT = 24.4;
const MAX_LAT = 27.9;

function projectToSvg(lon: number, lat: number, width = 900, height = 520): [number, number] {
  const x = ((lon - MIN_LON) / (MAX_LON - MIN_LON)) * (width - 80) + 40;
  const y = height - (((lat - MIN_LAT) / (MAX_LAT - MIN_LAT)) * (height - 70) + 35);
  return [x, y];
}

function toPolylinePoints(coords: Array<[number, number]>): string {
  return coords.map(([lon, lat]) => projectToSvg(lon, lat).join(',')).join(' ');
}

export const AssamMap2DFallback: React.FC<AssamMap2DFallbackProps> = ({
  districts,
  overviewRows,
  rivers,
  selectedDistrictId,
  onSelectDistrict,
  showRivers,
  showHeatmap,
  elevationGrid,
  reasonBanner,
}) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const overviewById = new Map(overviewRows.map((r) => [r.districtId, r]));
  const hoveredDistrict = hoveredId ? districts.find((d) => d.id === hoveredId) : null;
  const hoveredOverview = hoveredId ? overviewById.get(hoveredId) : null;

  return (
    <div className="relative w-full h-full bg-[#030712] flex flex-col justify-between overflow-hidden select-none">
      {reasonBanner && (
        <div className="absolute top-3 left-3 z-20 px-3 py-1.5 bg-[#07111f]/95 border border-cyan-500/30 text-xs text-cyan-200 font-telemetry">
          {reasonBanner}
        </div>
      )}

      <svg
        viewBox="0 0 900 520"
        className="w-full h-full"
        role="img"
        aria-label="2D Geospatial Map of Assam and Northeast India River Basins"
      >
        <defs>
          <radialGradient id="riskGlowHigh" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ef4444" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#ef4444" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="riskGlowMed" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="riskGlowLow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#00f0ff" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#00f0ff" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Coordinate Graticule */}
        {[90, 91, 92, 93, 94, 95].map((lon) => {
          const [x] = projectToSvg(lon, MIN_LAT);
          return (
            <g key={`lon-${lon}`}>
              <line x1={x} y1={20} x2={x} y2={500} stroke="rgba(0, 240, 255, 0.1)" strokeDasharray="3 4" />
              <text x={x + 4} y={495} fill="rgba(148, 163, 184, 0.65)" fontSize="10" fontFamily="Share Tech Mono, monospace">
                {lon}°E
              </text>
            </g>
          );
        })}
        {[25, 26, 27].map((lat) => {
          const [, y] = projectToSvg(MIN_LON, lat);
          return (
            <g key={`lat-${lat}`}>
              <line x1={30} y1={y} x2={870} y2={y} stroke="rgba(0, 240, 255, 0.1)" strokeDasharray="3 4" />
              <text x={34} y={y - 4} fill="rgba(148, 163, 184, 0.65)" fontSize="10" fontFamily="Share Tech Mono, monospace">
                {lat}°N
              </text>
            </g>
          );
        })}

        {/* Elevation grid nodes */}
        {elevationGrid &&
          Array.from({ length: elevationGrid.rows }, (_, r) =>
            Array.from({ length: elevationGrid.cols }, (__, c) => {
              const lat =
                elevationGrid.minLat +
                (r / (elevationGrid.rows - 1)) * (elevationGrid.maxLat - elevationGrid.minLat);
              const lon =
                elevationGrid.minLon +
                (c / (elevationGrid.cols - 1)) * (elevationGrid.maxLon - elevationGrid.minLon);
              const elev = elevationGrid.elevationsM[r * elevationGrid.cols + c] ?? 0;
              const [cx, cy] = projectToSvg(lon, lat);
              const alpha = Math.min(0.45, 0.08 + elev / 2500);
              return (
                <circle
                  key={`dem-${r}-${c}`}
                  cx={cx}
                  cy={cy}
                  r={elev > 500 ? 3 : 1.8}
                  fill={`rgba(96, 165, 250, ${alpha.toFixed(2)})`}
                />
              );
            }),
          )}

        {/* Regional physiographic labels */}
        <text x={450} y={56} textAnchor="middle" fill="rgba(148, 163, 184, 0.45)" fontSize="11" fontFamily="Orbitron, sans-serif">
          EASTERN HIMALAYAN FOOTHILLS
        </text>
        <text x={360} y={340} textAnchor="middle" fill="rgba(148, 163, 184, 0.4)" fontSize="10" fontFamily="Orbitron, sans-serif">
          MEGHALAYA PLATEAU
        </text>
        <text x={590} y={300} textAnchor="middle" fill="rgba(148, 163, 184, 0.4)" fontSize="10" fontFamily="Orbitron, sans-serif">
          KARBI &amp; BARAIL HILLS
        </text>

        {/* River network */}
        {showRivers && (
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            <polyline
              points={toPolylinePoints(rivers.brahmaputra)}
              stroke="#00f0ff"
              strokeWidth="4.5"
              strokeOpacity="0.65"
            />
            <polyline
              points={toPolylinePoints(rivers.barak)}
              stroke="#38bdf8"
              strokeWidth="3"
              strokeOpacity="0.7"
            />
            <polyline
              points={toPolylinePoints(rivers.subansiri)}
              stroke="#60a5fa"
              strokeWidth="2"
              strokeOpacity="0.55"
            />
            <polyline
              points={toPolylinePoints(rivers.manasBeki)}
              stroke="#60a5fa"
              strokeWidth="2"
              strokeOpacity="0.55"
            />
          </g>
        )}

        {/* Risk heatmap & clickable district markers */}
        {districts.map((d) => {
          const [cx, cy] = projectToSvg(d.lon, d.lat);
          const row = overviewById.get(d.id);
          const score = row?.overallRiskScore ?? 25;
          const level = row?.alertLevel ?? 'MODERATE';
          const style = getAlertStyle(level);
          const isSelected = d.id === selectedDistrictId;

          const gradId =
            score >= 60 ? 'url(#riskGlowHigh)' : score >= 35 ? 'url(#riskGlowMed)' : 'url(#riskGlowLow)';

          return (
            <g
              key={d.id}
              transform={`translate(${cx}, ${cy})`}
              className="cursor-pointer"
              onClick={() => onSelectDistrict(d.id)}
              onMouseEnter={() => setHoveredId(d.id)}
              onMouseLeave={() => setHoveredId(null)}
              role="button"
              tabIndex={0}
              aria-label={`Select ${d.name}, risk ${score}`}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectDistrict(d.id);
                }
              }}
            >
              {showHeatmap && <circle r={24 + score * 0.25} fill={gradId} />}
              {isSelected && (
                <circle r={15} fill="none" stroke="#00f0ff" strokeWidth="1.5" strokeDasharray="3 2" />
              )}
              <circle r={isSelected ? 7 : 5} fill={style.hex} stroke="#030712" strokeWidth="1.5" />
              <text
                x={9}
                y={-5}
                fill={isSelected ? '#00f0ff' : '#cbd5e1'}
                fontSize={isSelected ? '11' : '10'}
                fontWeight={isSelected ? '700' : '500'}
                fontFamily="Share Tech Mono, monospace"
              >
                {d.name}
              </text>
            </g>
          );
        })}
      </svg>

      {hoveredDistrict && (
        <div className="absolute bottom-3 left-3 z-20 px-3 py-2 bg-[#07111f]/95 border border-cyan-500/40 text-xs text-slate-200 max-w-xs">
          <div className="font-display text-cyan-300 text-xs">{hoveredDistrict.name}</div>
          <div className="font-telemetry text-[11px] text-slate-400">
            {hoveredDistrict.lat.toFixed(3)}°N · {hoveredDistrict.lon.toFixed(3)}°E · {hoveredDistrict.basin} Basin
          </div>
          {hoveredOverview && (
            <div className="mt-1 font-telemetry text-xs">
              Risk: {hoveredOverview.overallRiskScore.toFixed(1)}/100 ({hoveredOverview.alertGlyph} {hoveredOverview.alertLevel}) · Rain 24h:{' '}
              {hoveredOverview.rain24hMm.toFixed(1)} mm
            </div>
          )}
        </div>
      )}
    </div>
  );
};
