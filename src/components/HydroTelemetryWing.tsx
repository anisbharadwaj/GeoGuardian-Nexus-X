import React from 'react';
import type { DistrictSnapshot, RiskAssessment } from '../../shared/types.ts';
import { formatIstTime, getAlertStyle } from '../utils/riskStyles.ts';

interface HydroTelemetryWingProps {
  snapshot: DistrictSnapshot | null;
  activeRisk: RiskAssessment | null;
  loading: boolean;
  error: string | null;
}

export const HydroTelemetryWing: React.FC<HydroTelemetryWingProps> = ({
  snapshot,
  activeRisk,
  loading,
  error,
}) => {
  if (loading && !snapshot) {
    return (
      <aside className="hud-panel p-4 flex flex-col gap-3 h-full">
        <div className="h-5 w-44 bg-slate-800/80 animate-pulse" />
        <div className="h-36 w-full bg-slate-800/60 animate-pulse" />
        <div className="grid grid-cols-2 gap-2">
          <div className="h-20 bg-slate-800/60 animate-pulse" />
          <div className="h-20 bg-slate-800/60 animate-pulse" />
          <div className="h-20 bg-slate-800/60 animate-pulse" />
          <div className="h-20 bg-slate-800/60 animate-pulse" />
        </div>
      </aside>
    );
  }

  if (error || !snapshot || !activeRisk) {
    return (
      <aside className="hud-panel p-4 flex flex-col gap-3 h-full">
        <h2 className="font-display text-xs tracking-wider text-red-300">
          Telemetry Unavailable
        </h2>
        <p className="text-xs text-slate-300">
          {error || 'Unable to load hydrological telemetry for the selected district.'}
        </p>
      </aside>
    );
  }

  const { district, weather, flood, terrain } = snapshot;
  const style = getAlertStyle(activeRisk.alertLevel);

  // SVG radial gauge geometry
  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.min(100, Math.max(0, activeRisk.overallRiskScore));
  const strokeOffset = circumference * (1 - progress / 100);

  return (
    <aside className="hud-panel p-3.5 flex flex-col gap-3 h-full overflow-y-auto hud-scroll">
      {/* District Header */}
      <div className="border-b border-cyan-500/20 pb-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-100">
              {district.name}
            </h2>
            <p className="text-xs text-slate-400">
              {district.districtName} · {district.basin} Basin
            </p>
            <p className="text-xs font-assamese text-cyan-300/90 mt-0.5">
              {district.assameseName}
            </p>
          </div>
          <div
            className={`px-2 py-1 border text-xs font-telemetry whitespace-nowrap shrink-0 ${style.border} ${style.bg} ${style.text}`}
          >
            {activeRisk.alertGlyph} {activeRisk.alertLevel}
          </div>
        </div>
        <div className="mt-1.5 text-[11px] font-telemetry text-slate-400">
          {district.lat.toFixed(4)}°N / {district.lon.toFixed(4)}°E · River: {district.primaryRiver}
        </div>
      </div>

      {activeRisk.isSimulation && (
        <div className="px-2.5 py-1.5 bg-amber-950/60 border border-amber-500/50 text-[11px] font-telemetry text-amber-200">
          SIMULATED SCENARIO ACTIVE — Hypothetical Monsoon Lab output
        </div>
      )}

      {/* Compound Risk Radial Gauge + Sub-scores */}
      <div className="bg-[#0b1625] border border-cyan-500/20 p-3 flex items-center gap-3">
        <div className="relative w-28 h-28 shrink-0 flex items-center justify-center">
          <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90" aria-label={`Overall risk score ${activeRisk.overallRiskScore}`}>
            <circle cx="60" cy="60" r={radius} fill="none" stroke="rgba(148,163,184,0.16)" strokeWidth="9" />
            <circle
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke={style.hex}
              strokeWidth="9"
              strokeLinecap="butt"
              strokeDasharray={circumference}
              strokeDashoffset={strokeOffset}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="font-telemetry text-2xl font-bold text-slate-100">
              {activeRisk.overallRiskScore.toFixed(0)}
            </span>
            <span className="text-[10px] font-telemetry text-slate-400">INDEX / 100</span>
          </div>
        </div>

        <div className="flex-1 flex flex-col gap-2 min-w-0">
          <div>
            <div className="flex justify-between text-[11px] font-telemetry">
              <span className="text-slate-300">Flood Hazard</span>
              <span className="text-cyan-300">{activeRisk.floodHazardScore.toFixed(1)}</span>
            </div>
            <div className="w-full h-1.5 bg-slate-800 mt-1">
              <div className="h-full bg-cyan-400" style={{ width: `${activeRisk.floodHazardScore}%` }} />
            </div>
          </div>

          <div>
            <div className="flex justify-between text-[11px] font-telemetry">
              <span className="text-slate-300">Landslide Suscept.</span>
              <span className="text-amber-300">{activeRisk.landslideSusceptibilityScore.toFixed(1)}</span>
            </div>
            <div className="w-full h-1.5 bg-slate-800 mt-1">
              <div className="h-full bg-amber-400" style={{ width: `${activeRisk.landslideSusceptibilityScore}%` }} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] font-telemetry text-slate-400">
            <div>Exposure: {activeRisk.exposureScore.toFixed(0)}</div>
            <div>Vuln.: {activeRisk.vulnerabilityScore.toFixed(0)}</div>
          </div>
        </div>
      </div>

      {/* 4 Live / Modelled Telemetry Readouts */}
      <div className="grid grid-cols-2 gap-2">
        <div className="bg-[#0b1625] border border-slate-800 p-2.5">
          <div className="text-[11px] text-slate-400">24h Rainfall</div>
          <div className="font-telemetry text-lg text-cyan-200 mt-0.5">
            {weather.rain24hMm.toFixed(1)} <span className="text-xs text-slate-400">mm</span>
          </div>
          <div className="text-[10px] font-telemetry text-slate-400 mt-0.5">
            72h: {weather.rain72hMm.toFixed(1)} mm · Now: {weather.currentPrecipitationMmHr.toFixed(1)} mm/h
          </div>
        </div>

        <div className="bg-[#0b1625] border border-slate-800 p-2.5">
          <div className="text-[11px] text-slate-400">Modelled Discharge</div>
          <div className="font-telemetry text-lg text-sky-300 mt-0.5">
            {flood.modelledDischargeM3s !== null ? flood.modelledDischargeM3s.toFixed(0) : 'N/A'}{' '}
            <span className="text-xs text-slate-400">m³/s</span>
          </div>
          <div className="text-[10px] font-telemetry text-slate-400 mt-0.5">
            {flood.dischargeAnomalyRatio !== null ? `${flood.dischargeAnomalyRatio}x mean` : 'GloFAS grid est.'}
          </div>
        </div>

        <div className="bg-[#0b1625] border border-slate-800 p-2.5">
          <div className="text-[11px] text-slate-400">Elevation (DEM)</div>
          <div className="font-telemetry text-lg text-emerald-300 mt-0.5">
            {terrain.elevationM} <span className="text-xs text-slate-400">m</span>
          </div>
          <div className="text-[10px] font-telemetry text-slate-400 mt-0.5">
            River dist: {flood.riverProximityKm} km
          </div>
        </div>

        <div className="bg-[#0b1625] border border-slate-800 p-2.5">
          <div className="text-[11px] text-slate-400">Terrain Slope</div>
          <div className="font-telemetry text-lg text-amber-300 mt-0.5">
            {terrain.slopeDeg.toFixed(1)} <span className="text-xs text-slate-400">deg</span>
          </div>
          <div className="text-[10px] font-telemetry text-slate-400 mt-0.5">
            Wind: {weather.windSpeedKmh} km/h · RH: {weather.relativeHumidityPct}%
          </div>
        </div>
      </div>

      {/* Explicit Scientific Integrity & Official Gauge Disclosure */}
      <div className="bg-[#0b1625] border border-slate-800 p-2.5 text-[11px] space-y-1.5">
        <div className="font-telemetry text-amber-300">
          Official River Gauge: {flood.officialGaugeStatus}
        </div>
        <div className="text-slate-400">
          Weather: {weather.provenance.classification} ({weather.provenance.status}) · Updated {formatIstTime(weather.provenance.fetchedAtUtc)} IST
        </div>
        <div className="text-slate-400">
          Confidence: {activeRisk.confidenceClassification} · {activeRisk.provisionalThresholdsNote}
        </div>
      </div>

      {/* Top Explainable Risk Contributors */}
      <div className="bg-[#0b1625] border border-slate-800 p-2.5">
        <h3 className="font-display text-xs text-cyan-200 mb-2">Explainable Risk Drivers</h3>
        <div className="space-y-2">
          {activeRisk.contributingFactors.slice(0, 3).map((f) => (
            <div key={f.name} className="text-[11px] border-b border-slate-800/80 pb-1.5 last:border-b-0 last:pb-0">
              <div className="flex justify-between font-medium text-slate-200">
                <span>{f.name}</span>
                <span className="font-telemetry text-cyan-300">{f.contributionPct}%</span>
              </div>
              <div className="font-telemetry text-[10px] text-slate-400 mt-0.5">{f.inputValue}</div>
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
};
