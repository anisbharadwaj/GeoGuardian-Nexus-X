import React, { useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import type {
  DistrictSnapshot,
  SimulationComparison,
  SimulationInput,
} from '../../shared/types.ts';
import { getAlertStyle } from '../utils/riskStyles.ts';

export interface MonsoonPreset {
  id: string;
  label: string;
  description: string;
  rainfallIntensityMmHr: number;
  accumulated24hMm: number;
  accumulated72hMm: number;
  riverDischargeM3s: number;
  soilSaturationPct: number;
  durationHours: number;
  slopeOverrideDeg?: number;
}

export const MONSOON_PRESETS: MonsoonPreset[] = [
  {
    id: 'normal',
    label: 'Normal Monsoon',
    description: 'Typical July Assam valley rainfall with moderate Brahmaputra seasonal flow.',
    rainfallIntensityMmHr: 6,
    accumulated24hMm: 38,
    accumulated72hMm: 95,
    riverDischargeM3s: 6200,
    soilSaturationPct: 58,
    durationHours: 24,
  },
  {
    id: 'heavy',
    label: 'Heavy Monsoon',
    description: 'Active monsoon trough producing sustained heavy rainfall and rising tributaries.',
    rainfallIntensityMmHr: 18,
    accumulated24hMm: 115,
    accumulated72hMm: 240,
    riverDischargeM3s: 14500,
    soilSaturationPct: 78,
    durationHours: 48,
  },
  {
    id: 'extreme',
    label: 'Extreme Rainfall Scenario',
    description: 'IMD Red-tier intense convective cloudburst (>200 mm/24h) across catchment.',
    rainfallIntensityMmHr: 42,
    accumulated24hMm: 235,
    accumulated72hMm: 410,
    riverDischargeM3s: 21500,
    soilSaturationPct: 91,
    durationHours: 24,
  },
  {
    id: 'prolonged',
    label: 'Prolonged Rainfall',
    description: 'Multi-day continuous downpour saturating hill colluvium and valley soils.',
    rainfallIntensityMmHr: 14,
    accumulated24hMm: 145,
    accumulated72hMm: 460,
    riverDischargeM3s: 18000,
    soilSaturationPct: 95,
    durationHours: 96,
  },
  {
    id: 'high_flow',
    label: 'High River Flow Scenario',
    description: 'Upstream Arunachal/Bhutan catchment surge driving peak mainstem river discharge.',
    rainfallIntensityMmHr: 10,
    accumulated24hMm: 75,
    accumulated72hMm: 185,
    riverDischargeM3s: 29500,
    soilSaturationPct: 82,
    durationHours: 72,
  },
  {
    id: 'compound',
    label: 'Combined Flood & Landslide Scenario',
    description: 'Simultaneous valley surge and steep-slope cloudburst stress-testing compound risk.',
    rainfallIntensityMmHr: 38,
    accumulated24hMm: 210,
    accumulated72hMm: 390,
    riverDischargeM3s: 25500,
    soilSaturationPct: 94,
    durationHours: 48,
    slopeOverrideDeg: 26,
  },
];

interface MonsoonLabPanelProps {
  snapshot: DistrictSnapshot | null;
  simInput: SimulationInput;
  comparison: SimulationComparison | null;
  busy: boolean;
  onUpdateInput: (next: SimulationInput, save?: boolean, title?: string) => void;
  onResetSimulation: () => void;
}

export const MonsoonLabPanel: React.FC<MonsoonLabPanelProps> = ({
  snapshot,
  simInput,
  comparison,
  busy,
  onUpdateInput,
  onResetSimulation,
}) => {
  const [scenarioTitle, setScenarioTitle] = useState('');
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  if (!snapshot) {
    return (
      <div className="hud-panel p-6 text-sm text-slate-300">
        Loading district baseline before initializing Monsoon Lab...
      </div>
    );
  }

  const baseline = comparison?.baseline ?? snapshot.risk;
  const simulated = comparison?.simulated ?? snapshot.risk;
  const baseStyle = getAlertStyle(baseline.alertLevel);
  const simStyle = getAlertStyle(simulated.alertLevel);

  const applyPreset = (preset: MonsoonPreset) => {
    onUpdateInput({
      districtId: snapshot.district.id,
      rainfallIntensityMmHr: preset.rainfallIntensityMmHr,
      accumulated24hMm: preset.accumulated24hMm,
      accumulated72hMm: preset.accumulated72hMm,
      riverDischargeM3s: preset.riverDischargeM3s,
      soilSaturationPct: preset.soilSaturationPct,
      slopeDeg: preset.slopeOverrideDeg ?? snapshot.terrain.slopeDeg,
      durationHours: preset.durationHours,
      presetName: preset.label,
    });
  };

  const handleSave = () => {
    const label = scenarioTitle.trim() || `${snapshot.district.name} — ${simInput.presetName || 'Custom Scenario'}`;
    onUpdateInput(simInput, true, label);
    setSaveMessage(`Saved "${label}" to local SQLite scenario archive.`);
    window.setTimeout(() => setSaveMessage(null), 3500);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 h-full overflow-y-auto hud-scroll pr-1">
      {/* Left: Presets & Parameter Sliders */}
      <div className="lg:col-span-7 hud-panel p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cyan-500/20 pb-3">
          <div>
            <h2 className="font-display text-sm text-cyan-200">
              Monsoon Lab — What-If Disaster Simulator
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Hypothetical scenario sandbox for {snapshot.district.name}. Outputs are simulations, NOT official forecasts.
            </p>
          </div>
          <button
            type="button"
            onClick={onResetSimulation}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-telemetry bg-[#0b1625] border border-slate-700 text-slate-200 hover:border-cyan-400/50 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset to Live Baseline</span>
          </button>
        </div>

        {/* Presets */}
        <div>
          <div className="text-xs font-display text-slate-300 mb-2">Scenario Presets</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {MONSOON_PRESETS.map((p) => {
              const active = simInput.presetName === p.label;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p)}
                  className={`p-2 text-left border transition-colors cursor-pointer ${
                    active
                      ? 'bg-cyan-500/20 border-cyan-400/70 text-cyan-100'
                      : 'bg-[#0b1625] border-slate-800 text-slate-300 hover:border-cyan-500/40'
                  }`}
                >
                  <div className="text-xs font-medium">{p.label}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5 line-clamp-2">{p.description}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Parameter Sliders */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
          {[
            {
              key: 'rainfallIntensityMmHr',
              label: 'Rainfall Intensity',
              unit: 'mm/h',
              min: 0,
              max: 120,
              step: 1,
              value: simInput.rainfallIntensityMmHr,
            },
            {
              key: 'accumulated24hMm',
              label: '24-Hour Accumulated Rain',
              unit: 'mm',
              min: 0,
              max: 450,
              step: 5,
              value: simInput.accumulated24hMm,
            },
            {
              key: 'accumulated72hMm',
              label: '72-Hour Antecedent Rain',
              unit: 'mm',
              min: 0,
              max: 800,
              step: 10,
              value: simInput.accumulated72hMm,
            },
            {
              key: 'riverDischargeM3s',
              label: 'River Discharge Surge',
              unit: 'm³/s',
              min: 200,
              max: 38000,
              step: 250,
              value: simInput.riverDischargeM3s,
            },
            {
              key: 'soilSaturationPct',
              label: 'Soil Saturation Assumption',
              unit: '%',
              min: 10,
              max: 100,
              step: 1,
              value: simInput.soilSaturationPct,
            },
            {
              key: 'slopeDeg',
              label: 'Terrain Slope Angle',
              unit: 'deg',
              min: 0,
              max: 45,
              step: 0.5,
              value: simInput.slopeDeg,
            },
          ].map((ctrl) => (
            <div key={ctrl.key} className="bg-[#0b1625] border border-slate-800 p-2.5">
              <div className="flex justify-between text-xs mb-1.5">
                <label htmlFor={`sim-${ctrl.key}`} className="text-slate-300">
                  {ctrl.label}
                </label>
                <span className="font-telemetry text-cyan-300">
                  {ctrl.value} {ctrl.unit}
                </span>
              </div>
              <input
                id={`sim-${ctrl.key}`}
                type="range"
                min={ctrl.min}
                max={ctrl.max}
                step={ctrl.step}
                value={ctrl.value}
                onChange={(e) =>
                  onUpdateInput({
                    ...simInput,
                    presetName: 'Custom What-If',
                    [ctrl.key]: Number(e.target.value),
                  })
                }
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </div>
          ))}
        </div>

        {/* Save Scenario */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800">
          <input
            type="text"
            value={scenarioTitle}
            onChange={(e) => setScenarioTitle(e.target.value)}
            placeholder="Optional scenario bookmark label..."
            maxLength={90}
            className="flex-1 min-w-[200px] bg-[#030712] border border-slate-700 px-3 py-1.5 text-xs text-slate-100"
          />
          <button
            type="button"
            onClick={handleSave}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 hover:bg-cyan-500/30 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Scenario</span>
          </button>
        </div>
        {saveMessage && <div className="text-xs font-telemetry text-emerald-300">{saveMessage}</div>}
      </div>

      {/* Right: Baseline vs Simulated Comparison */}
      <div className="lg:col-span-5 hud-panel p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between border-b border-cyan-500/20 pb-2">
          <h3 className="font-display text-sm text-amber-300">
            Baseline vs Simulated Scenario
          </h3>
          {busy && <span className="text-[11px] font-telemetry text-cyan-300">Computing...</span>}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="bg-[#0b1625] border border-slate-800 p-3">
            <div className="text-[11px] font-telemetry text-slate-400">BASELINE (CURRENT)</div>
            <div className="font-telemetry text-3xl text-slate-100 mt-1">
              {baseline.overallRiskScore.toFixed(1)}
            </div>
            <div className={`text-xs font-telemetry mt-1 ${baseStyle.text}`}>
              {baseline.alertGlyph} {baseline.alertLevel}
            </div>
            <div className="text-[11px] font-telemetry text-slate-400 mt-2 space-y-0.5">
              <div>Flood: {baseline.floodHazardScore.toFixed(1)}</div>
              <div>Landslide: {baseline.landslideSusceptibilityScore.toFixed(1)}</div>
            </div>
          </div>

          <div className="bg-[#0b1625] border border-amber-500/40 p-3">
            <div className="text-[11px] font-telemetry text-amber-300">SIMULATED SCENARIO</div>
            <div className="font-telemetry text-3xl text-slate-100 mt-1">
              {simulated.overallRiskScore.toFixed(1)}
            </div>
            <div className={`text-xs font-telemetry mt-1 ${simStyle.text}`}>
              {simulated.alertGlyph} {simulated.alertLevel}
            </div>
            <div className="text-[11px] font-telemetry text-slate-400 mt-2 space-y-0.5">
              <div>Flood: {simulated.floodHazardScore.toFixed(1)}</div>
              <div>Landslide: {simulated.landslideSusceptibilityScore.toFixed(1)}</div>
            </div>
          </div>
        </div>

        {comparison && (
          <div className="bg-[#0b1625] border border-slate-800 p-3 space-y-2 text-xs">
            <div className="font-display text-cyan-200 text-xs">Simulation Delta Impact</div>
            <div className="grid grid-cols-3 gap-2 font-telemetry text-center">
              <div className="p-2 bg-slate-900/90 border border-slate-800">
                <div className="text-[10px] text-slate-400">OVERALL</div>
                <div className={comparison.deltaOverall >= 0 ? 'text-amber-300' : 'text-emerald-400'}>
                  {comparison.deltaOverall >= 0 ? '+' : ''}
                  {comparison.deltaOverall.toFixed(1)}
                </div>
              </div>
              <div className="p-2 bg-slate-900/90 border border-slate-800">
                <div className="text-[10px] text-slate-400">FLOOD</div>
                <div className={comparison.deltaFlood >= 0 ? 'text-cyan-300' : 'text-emerald-400'}>
                  {comparison.deltaFlood >= 0 ? '+' : ''}
                  {comparison.deltaFlood.toFixed(1)}
                </div>
              </div>
              <div className="p-2 bg-slate-900/90 border border-slate-800">
                <div className="text-[10px] text-slate-400">LANDSLIDE</div>
                <div className={comparison.deltaLandslide >= 0 ? 'text-orange-300' : 'text-emerald-400'}>
                  {comparison.deltaLandslide >= 0 ? '+' : ''}
                  {comparison.deltaLandslide.toFixed(1)}
                </div>
              </div>
            </div>

            <div className="pt-1 text-[11px] text-slate-300">
              Estimated Exposed Population under Scenario:{' '}
              <span className="font-telemetry text-cyan-200">
                {simulated.exposedPopulationEstimate.toLocaleString('en-IN')}
              </span>{' '}
              · Facilities: <span className="font-telemetry">{simulated.potentiallyAffectedFacilities}</span>
            </div>
            <p className="text-[11px] text-amber-200/90 border-t border-slate-800 pt-2">
              {comparison.disclaimer}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
