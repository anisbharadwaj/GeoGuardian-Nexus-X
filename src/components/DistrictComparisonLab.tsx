import React, { useEffect, useState } from 'react';
import { ArrowRightLeft, BarChart3 } from 'lucide-react';
import type { DistrictMetadata, DistrictSnapshot } from '../../shared/types.ts';
import { apiClient } from '../services/apiClient.ts';
import { getAlertStyle } from '../utils/riskStyles.ts';

interface DistrictComparisonLabProps {
  districts: DistrictMetadata[];
  selectedDistrictId: string;
  onFocusDistrict: (districtId: string) => void;
}

export const DistrictComparisonLab: React.FC<DistrictComparisonLabProps> = ({
  districts,
  selectedDistrictId,
  onFocusDistrict,
}) => {
  const [chosenIds, setChosenIds] = useState<string[]>(['guwahati', 'biswanath', 'haflong']);
  const [snapshots, setSnapshots] = useState<DistrictSnapshot[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedDistrictId && !chosenIds.includes(selectedDistrictId)) {
      setChosenIds((prev) => [selectedDistrictId, ...prev.slice(0, 3)]);
    }
  }, [selectedDistrictId]);

  const runComparison = async (ids: string[]) => {
    if (ids.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.compareDistricts(ids);
      setSnapshots(res.districts);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void runComparison(chosenIds);
  }, [chosenIds.join(',')]);

  const toggleDistrict = (id: string) => {
    setChosenIds((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((x) => x !== id) : prev;
      }
      if (prev.length >= 4) {
        return [...prev.slice(1), id];
      }
      return [...prev, id];
    });
  };

  const maxElevation = Math.max(100, ...snapshots.map((s) => s.terrain.elevationM));

  return (
    <div className="h-full overflow-y-auto hud-scroll space-y-3 pr-1">
      <section className="hud-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-bold text-cyan-200 flex items-center gap-2">
              <ArrowRightLeft className="w-4 h-4" />
              <span>MULTI-DISTRICT COMPARISON LAB</span>
            </h2>
            <p className="text-xs text-slate-400">
              Select 1 to 4 districts across Brahmaputra &amp; Barak basins to compare live rainfall, GloFAS discharge, slope elevation, and compound hazard scores.
            </p>
          </div>
          <div className="text-[11px] font-telemetry text-slate-400">
            Selected: {chosenIds.length}/4
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {districts.map((d) => {
            const active = chosenIds.includes(d.id);
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => toggleDistrict(d.id)}
                className={`px-2.5 py-1 text-xs font-telemetry border cursor-pointer transition-colors ${
                  active
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                    : 'bg-[#0b1625] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {d.name} ({d.basin === 'Brahmaputra' ? 'BR' : 'BK'})
              </button>
            );
          })}
        </div>
      </section>

      {error && (
        <div className="hud-panel p-3 text-xs text-rose-300 border-rose-500/40">
          Comparison failed: {error}
        </div>
      )}

      {loading && snapshots.length === 0 ? (
        <div className="hud-panel p-4 text-xs font-telemetry text-cyan-300">
          Loading multi-district hydrological comparison...
        </div>
      ) : (
        <>
          {/* Side-by-side comparison cards */}
          <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {snapshots.map((snap) => {
              const st = getAlertStyle(snap.risk.alertLevel);
              return (
                <div key={snap.district.id} className="hud-panel p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-display text-sm font-bold text-slate-100">
                        {snap.district.name}
                      </div>
                      <div className="text-[11px] font-telemetry text-slate-400">
                        {snap.district.districtName} · {snap.district.basin}
                      </div>
                    </div>
                    <span className={`text-xs font-telemetry ${st.text}`}>
                      {st.glyph} {snap.risk.alertLevel}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs bg-[#0b1625] p-2.5 border border-slate-800">
                    <div>
                      <div className="text-[10px] text-slate-400">Overall Risk</div>
                      <div className="font-telemetry text-lg font-bold text-cyan-200">
                        {snap.risk.overallRiskScore.toFixed(1)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">24h / 72h Rain</div>
                      <div className="font-telemetry text-sm text-slate-100">
                        {snap.weather.rain24hMm.toFixed(1)} / {snap.weather.rain72hMm.toFixed(1)} mm
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">Flood Score</div>
                      <div className="font-telemetry text-sm text-sky-300">
                        {snap.risk.floodHazardScore.toFixed(1)}/100
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">Landslide Score</div>
                      <div className="font-telemetry text-sm text-amber-300">
                        {snap.risk.landslideSusceptibilityScore.toFixed(1)}/100
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">Elevation / Slope</div>
                      <div className="font-telemetry text-xs text-slate-200">
                        {snap.terrain.elevationM} m · {snap.terrain.slopeDeg.toFixed(1)}°
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">GloFAS Discharge</div>
                      <div className="font-telemetry text-xs text-slate-200">
                        {snap.flood.modelledDischargeM3s !== null
                          ? `${snap.flood.modelledDischargeM3s.toFixed(0)} m³/s`
                          : 'Unavailable'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] font-telemetry text-slate-400">
                    <span>Conf: {snap.risk.confidenceClassification}</span>
                    <button
                      type="button"
                      onClick={() => onFocusDistrict(snap.district.id)}
                      className="text-cyan-300 hover:underline cursor-pointer"
                    >
                      Inspect in 3D →
                    </button>
                  </div>
                </div>
              );
            })}
          </section>

          {/* Elevation & Hazard Comparison Chart */}
          <section className="hud-panel p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="font-display text-xs font-bold text-cyan-200 flex items-center gap-2">
                <BarChart3 className="w-4 h-4" />
                <span>ELEVATION RELIEF vs. FLOOD &amp; LANDSLIDE BALANCE</span>
              </div>
              <span className="text-[11px] font-telemetry text-slate-400">
                Copernicus DEM + Compound Risk Engine
              </span>
            </div>

            <div className="space-y-2.5">
              {snapshots.map((snap) => {
                const elevPct = Math.max(4, Math.round((snap.terrain.elevationM / maxElevation) * 100));
                return (
                  <div key={snap.district.id} className="bg-[#0b1625] border border-slate-800 p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-telemetry">
                      <span className="text-slate-200">
                        {snap.district.name} ({snap.district.primaryRiver})
                      </span>
                      <span className="text-slate-400">
                        Elev {snap.terrain.elevationM} m · Flood {snap.risk.floodHazardScore.toFixed(1)} · Landslide {snap.risk.landslideSusceptibilityScore.toFixed(1)}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-[10px] font-telemetry">
                      <div>
                        <div className="h-2 bg-slate-900 overflow-hidden">
                          <div className="h-full bg-emerald-400" style={{ width: `${elevPct}%` }} />
                        </div>
                        <span className="text-slate-400">Terrain Elevation ({snap.terrain.elevationM}m)</span>
                      </div>
                      <div>
                        <div className="h-2 bg-slate-900 overflow-hidden">
                          <div
                            className="h-full bg-cyan-400"
                            style={{ width: `${Math.min(100, snap.risk.floodHazardScore)}%` }}
                          />
                        </div>
                        <span className="text-slate-400">Flood Hazard ({snap.risk.floodHazardScore.toFixed(0)}%)</span>
                      </div>
                      <div>
                        <div className="h-2 bg-slate-900 overflow-hidden">
                          <div
                            className="h-full bg-amber-400"
                            style={{ width: `${Math.min(100, snap.risk.landslideSusceptibilityScore)}%` }}
                          />
                        </div>
                        <span className="text-slate-400">Landslide ({snap.risk.landslideSusceptibilityScore.toFixed(0)}%)</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
};
