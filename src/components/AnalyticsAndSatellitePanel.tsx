import React, { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { DistrictSnapshot, SatelliteSourceInfo } from '../../shared/types.ts';
import type { OverviewDistrictRow, RiskOverviewResponse } from '../services/apiClient.ts';
import { getAlertStyle } from '../utils/riskStyles.ts';

interface AnalyticsAndSatellitePanelProps {
  overview: RiskOverviewResponse | null;
  selectedSnapshot: DistrictSnapshot | null;
  satelliteSources: SatelliteSourceInfo[];
  satelliteDisclaimer: string;
  onSelectDistrict: (id: string) => void;
}

export const AnalyticsAndSatellitePanel: React.FC<AnalyticsAndSatellitePanelProps> = ({
  overview,
  selectedSnapshot,
  satelliteSources,
  satelliteDisclaimer,
  onSelectDistrict,
}) => {
  const [basinFilter, setBasinFilter] = useState<'ALL' | 'Brahmaputra' | 'Barak'>('ALL');
  const [sarCompareSlider, setSarCompareSlider] = useState(52);

  const rows: OverviewDistrictRow[] = (overview?.leaderboard ?? []).filter((r) =>
    basinFilter === 'ALL' ? true : r.basin === basinFilter,
  );

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 h-full overflow-y-auto hud-scroll pr-1">
      {/* Left 7 cols: Basin Overview & District Risk Leaderboard */}
      <div className="xl:col-span-7 flex flex-col gap-4">
        {/* Basin Summary */}
        {overview && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="hud-panel p-3.5">
              <div className="text-xs font-display text-cyan-200">Brahmaputra Basin Overview</div>
              <div className="mt-2 grid grid-cols-3 gap-2 font-telemetry text-xs">
                <div>
                  <div className="text-[10px] text-slate-400">DISTRICTS</div>
                  <div className="text-base text-slate-100">{overview.basins.brahmaputra.districtCount}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">AVG RISK</div>
                  <div className="text-base text-cyan-300">{overview.basins.brahmaputra.avgRiskScore}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">PEAK DISTRICT</div>
                  <div className="text-xs text-amber-300 truncate">{overview.basins.brahmaputra.highestRiskDistrict}</div>
                </div>
              </div>
            </div>

            <div className="hud-panel p-3.5">
              <div className="text-xs font-display text-cyan-200">Barak Basin Overview</div>
              <div className="mt-2 grid grid-cols-3 gap-2 font-telemetry text-xs">
                <div>
                  <div className="text-[10px] text-slate-400">DISTRICTS</div>
                  <div className="text-base text-slate-100">{overview.basins.barak.districtCount}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">AVG RISK</div>
                  <div className="text-base text-cyan-300">{overview.basins.barak.avgRiskScore}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">PEAK DISTRICT</div>
                  <div className="text-xs text-amber-300 truncate">{overview.basins.barak.highestRiskDistrict}</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* District Leaderboard */}
        <div className="hud-panel p-3.5 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="font-display text-sm text-cyan-200">District Risk Leaderboard</h2>
            <div className="flex items-center gap-1 bg-[#0b1625] p-0.5 border border-slate-800">
              {(['ALL', 'Brahmaputra', 'Barak'] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setBasinFilter(b)}
                  className={`px-2.5 py-1 text-xs cursor-pointer ${
                    basinFilter === b ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {b}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] font-telemetry text-slate-400">
                  <th className="py-2 pr-2">District</th>
                  <th className="py-2 px-2">Basin</th>
                  <th className="py-2 px-2">Risk</th>
                  <th className="py-2 px-2">Flood</th>
                  <th className="py-2 px-2">Landslide</th>
                  <th className="py-2 px-2">24h Rain</th>
                  <th className="py-2 pl-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {rows.map((r) => {
                  const st = getAlertStyle(r.alertLevel);
                  const active = selectedSnapshot?.district.id === r.districtId;
                  return (
                    <tr
                      key={r.districtId}
                      onClick={() => onSelectDistrict(r.districtId)}
                      className={`cursor-pointer transition-colors ${
                        active ? 'bg-cyan-950/35' : 'hover:bg-slate-900/70'
                      }`}
                    >
                      <td className="py-2 pr-2 font-medium text-slate-100">{r.name}</td>
                      <td className="py-2 px-2 text-slate-400">{r.basin}</td>
                      <td className={`py-2 px-2 font-telemetry ${st.text}`}>
                        {r.overallRiskScore.toFixed(1)}
                      </td>
                      <td className="py-2 px-2 font-telemetry text-cyan-300">
                        {r.floodHazardScore.toFixed(1)}
                      </td>
                      <td className="py-2 px-2 font-telemetry text-amber-300">
                        {r.landslideSusceptibilityScore.toFixed(1)}
                      </td>
                      <td className="py-2 px-2 font-telemetry text-slate-200">
                        {r.rain24hMm.toFixed(1)} mm
                      </td>
                      <td className={`py-2 pl-2 font-telemetry text-[11px] ${st.text}`}>
                        {r.alertGlyph} {r.alertLevel}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Right 5 cols: Community Exposure & Satellite Intelligence */}
      <div className="xl:col-span-5 flex flex-col gap-4">
        {selectedSnapshot && (
          <div className="hud-panel p-3.5 space-y-2.5">
            <h3 className="font-display text-sm text-cyan-200">
              Community Shield — {selectedSnapshot.district.name}
            </h3>
            <p className="text-[11px] text-slate-400">
              Exposure &amp; socio-infrastructural vulnerability are displayed separately from physical hazard probability.
            </p>
            <div className="grid grid-cols-2 gap-2 font-telemetry text-xs">
              <div className="bg-[#0b1625] border border-slate-800 p-2.5">
                <div className="text-[10px] text-slate-400">EST. EXPOSED POP.</div>
                <div className="text-lg text-amber-300 mt-0.5">
                  {selectedSnapshot.risk.exposedPopulationEstimate.toLocaleString('en-IN')}
                </div>
                <div className="text-[10px] text-slate-400">
                  Census {selectedSnapshot.district.populationDatasetYear} district base:{' '}
                  {selectedSnapshot.district.populationEstimate.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="bg-[#0b1625] border border-slate-800 p-2.5">
                <div className="text-[10px] text-slate-400">CRITICAL FACILITIES</div>
                <div className="text-lg text-cyan-200 mt-0.5">
                  {selectedSnapshot.risk.potentiallyAffectedFacilities} est. in zone
                </div>
                <div className="text-[10px] text-slate-400">
                  Hospitals {selectedSnapshot.district.infrastructure.hospitals} · Schools{' '}
                  {selectedSnapshot.district.infrastructure.schools} · Bridges{' '}
                  {selectedSnapshot.district.infrastructure.bridges}
                </div>
              </div>
            </div>
            <div className="text-[11px] text-slate-300 bg-[#0b1625] border border-slate-800 p-2.5">
              {selectedSnapshot.district.floodProneZoneNote}
            </div>
          </div>
        )}

        {/* Satellite Intelligence & SAR vs Optical Comparison */}
        <div className="hud-panel p-3.5 space-y-3">
          <div>
            <h3 className="font-display text-sm text-cyan-200">Satellite Intelligence Pipelines</h3>
            <p className="text-[11px] text-slate-400 mt-0.5">{satelliteDisclaimer}</p>
          </div>

          {/* Interactive SAR vs Optical Monsoon Capability Inspector */}
          <div className="bg-[#0b1625] border border-slate-800 p-2.5 space-y-2">
            <div className="flex justify-between text-[11px] font-telemetry">
              <span className="text-cyan-300">Sentinel-2 Optical (Cloud Obstructed)</span>
              <span className="text-emerald-300">Sentinel-1 SAR (Cloud Penetrating)</span>
            </div>
            <div className="relative h-24 overflow-hidden border border-slate-700 bg-[#030712]">
              {/* SAR water backscatter layer */}
              <svg viewBox="0 0 360 90" className="w-full h-full">
                <rect width="360" height="90" fill="#0b1625" />
                <path
                  d="M 10,55 Q 90,32 180,48 T 350,42 L 350,64 Q 250,68 180,62 T 10,68 Z"
                  fill="#00f0ff"
                  fillOpacity="0.45"
                />
                <text x="200" y="24" fill="#6ee7b7" fontSize="9" fontFamily="Share Tech Mono, monospace">
                  SAR C-BAND: WATER DELINEATION CLEAR
                </text>
              </svg>
              {/* Optical cloud cover overlay clipped by slider */}
              <div
                className="absolute inset-y-0 left-0 overflow-hidden bg-slate-800/95 border-r-2 border-cyan-400"
                style={{ width: `${sarCompareSlider}%` }}
              >
                <svg viewBox="0 0 360 90" className="w-[360px] h-full">
                  <circle cx="70" cy="35" r="28" fill="#cbd5e1" fillOpacity="0.45" />
                  <circle cx="120" cy="48" r="34" fill="#e2e8f0" fillOpacity="0.5" />
                  <circle cx="170" cy="30" r="24" fill="#cbd5e1" fillOpacity="0.4" />
                  <text x="12" y="24" fill="#fcd34d" fontSize="9" fontFamily="Share Tech Mono, monospace">
                    OPTICAL: MONSOON CLOUD MASKED
                  </text>
                </svg>
              </div>
            </div>
            <input
              type="range"
              min={10}
              max={90}
              value={sarCompareSlider}
              onChange={(e) => setSarCompareSlider(Number(e.target.value))}
              aria-label="Compare Sentinel-2 optical cloud cover versus Sentinel-1 SAR radar penetration"
              className="w-full accent-cyan-400 cursor-pointer"
            />
          </div>

          <div className="space-y-2">
            {satelliteSources.map((src) => (
              <div key={src.id} className="bg-[#0b1625] border border-slate-800 p-2.5 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-100">{src.name}</span>
                  <a
                    href={src.portalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-telemetry text-cyan-300 hover:underline"
                  >
                    <span>Portal</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <div className="text-[11px] font-telemetry text-slate-400">
                  {src.spatialResolution} · {src.revisitCadence} · {src.realTimeStatus}
                </div>
                <p className="text-[11px] text-slate-300">{src.limitations}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
