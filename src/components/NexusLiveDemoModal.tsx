import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw, X } from 'lucide-react';
import type { WorkspaceTab } from './CommandHeader.tsx';

interface DemoScene {
  number: number;
  title: string;
  subtitle: string;
  narrative: string;
  actionLabel: string;
  districtId?: string;
  tab?: WorkspaceTab;
  triggerExtremePreset?: boolean;
}

const DEMO_SCENES: DemoScene[] = [
  {
    number: 1,
    title: 'Introduction — Orbital Disaster Intelligence',
    subtitle: 'GEOGUARDIAN NEXUS X · Predict. Visualize. Protect. Save Lives.',
    narrative:
      'Welcome to GeoGuardian Nexus X, an explainable geospatial decision-support platform engineered for the Brahmaputra and Barak River Basins in Assam and Northeast India.',
    actionLabel: 'Inspect Assam 3D Valley',
    districtId: 'guwahati',
    tab: 'command',
  },
  {
    number: 2,
    title: 'Regional Intelligence — Basin Risk Overview',
    subtitle: '13 Assam Districts · Copernicus DEM + Open-Meteo Weather & GloFAS',
    narrative:
      'Compare real-time weather forecasts, modelled river discharge, and terrain vulnerability across both the Brahmaputra and Barak basins with transparent data provenance.',
    actionLabel: 'Open Basin Leaderboard',
    tab: 'satellite_shield',
  },
  {
    number: 3,
    title: 'District Investigation — Biswanath Chariali',
    subtitle: 'North Bank Floodplain · Borgang-Burigang Catchment',
    narrative:
      'Focusing on Biswanath reveals how low-lying alluvial plains, river proximity, and Himalayan tributary runoff combine into distinct flood hazard vs landslide scores.',
    actionLabel: 'Focus Biswanath',
    districtId: 'biswanath',
    tab: 'command',
  },
  {
    number: 4,
    title: 'Interactive 3D Terrain & River Visualization',
    subtitle: 'Copernicus DEM GLO-90 Relief & River Network',
    narrative:
      'Orbit, zoom, and inspect the Brahmaputra Valley bounded by the Eastern Himalayas and Meghalaya/Barail hills. Visual water levels respond dynamically to discharge.',
    actionLabel: 'View 3D Command',
    districtId: 'haflong',
    tab: 'command',
  },
  {
    number: 5,
    title: 'Multi-Hazard Analysis — Flood vs Landslide',
    subtitle: 'Haflong (Dima Hasao) Steep Barail Terrain',
    narrative:
      'Unlike flat plains, Haflong demonstrates steep 24.5° slopes and Tertiary shale susceptibility—keeping flood hazard, landslide susceptibility, exposure, and vulnerability distinct.',
    actionLabel: 'Analyze Haflong',
    districtId: 'haflong',
    tab: 'command',
  },
  {
    number: 6,
    title: 'Monsoon Lab — What-If Simulation',
    subtitle: 'Hypothetical Cloudburst Stress-Testing',
    narrative:
      'Simulate a 235 mm/24h extreme monsoon event to compare Baseline vs Simulated scores instantly. All simulated outputs are clearly labelled as hypothetical scenarios.',
    actionLabel: 'Load Extreme Scenario',
    districtId: 'biswanath',
    tab: 'monsoon_lab',
    triggerExtremePreset: true,
  },
  {
    number: 7,
    title: 'Bilingual AI Advisor & Offline Fallback',
    subtitle: 'English · অসমীয়া (Assamese) · हिन्दी (Hindi)',
    narrative:
      'Server-side Gemini reasoning (with deterministic rule-based fallback) translates complex telemetry into accessible English, Assamese, and Hindi guidance with Web Speech audio.',
    actionLabel: 'Open Command Advisor',
    districtId: 'majuli',
    tab: 'command',
  },
  {
    number: 8,
    title: 'Community Shield & Exposure Mapping',
    subtitle: 'Population & Critical Facility Context',
    narrative:
      'Quantifies indicative exposed population (citing 2011 Census district baselines) alongside hospitals, schools, and bridges without fabricating micro-survey certainty.',
    actionLabel: 'View Community Shield',
    tab: 'satellite_shield',
  },
  {
    number: 9,
    title: 'Emergency Intelligence & Situation Reports',
    subtitle: 'Verified Helplines (112 · 1070 · 108) & PDF/CSV/GeoJSON Exports',
    narrative:
      'Export downloadable PDF situation reports, CSV telemetry, and GeoJSON features alongside verified ASDMA and ERSS emergency contacts.',
    actionLabel: 'Open Reports & Health',
    tab: 'reports_health',
  },
  {
    number: 10,
    title: 'Final Mission — GeoGuardian Nexus X',
    subtitle: 'FROM DATA TO DECISIONS. FROM PREDICTION TO PREPAREDNESS. FROM INTELLIGENCE TO RESILIENCE.',
    narrative:
      'Scientific integrity, zero paid API dependencies, resilient fallbacks, and bilingual community reach—built for real-world disaster resilience in Northeast India.',
    actionLabel: 'Return to Live Command',
    districtId: 'guwahati',
    tab: 'command',
  },
];

interface NexusLiveDemoModalProps {
  open: boolean;
  onClose: () => void;
  onSelectDistrict: (id: string) => void;
  onChangeTab: (tab: WorkspaceTab) => void;
  onTriggerExtremeDemo: () => void;
  onResetSimulation: () => void;
}

export const NexusLiveDemoModal: React.FC<NexusLiveDemoModalProps> = ({
  open,
  onClose,
  onSelectDistrict,
  onChangeTab,
  onTriggerExtremeDemo,
  onResetSimulation,
}) => {
  const [stepIdx, setStepIdx] = useState(0);

  if (!open) return null;

  const scene = DEMO_SCENES[stepIdx];

  const applyScene = (nextIdx: number) => {
    const target = DEMO_SCENES[nextIdx];
    setStepIdx(nextIdx);
    if (target.districtId) onSelectDistrict(target.districtId);
    if (target.tab) onChangeTab(target.tab);
    if (target.triggerExtremePreset) {
      onTriggerExtremeDemo();
    } else if (nextIdx === 0 || nextIdx === 9) {
      onResetSimulation();
    }
  };

  return (
    <div
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[min(680px,94vw)] bg-[#07111f]/95 border border-cyan-400/60 p-4 shadow-2xl"
      role="dialog"
      aria-label="Nexus Live Demonstration Guide"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[11px] font-telemetry text-cyan-300">
            NEXUS LIVE DEMONSTRATION · SCENE {scene.number} OF {DEMO_SCENES.length}
          </div>
          <h3 className="font-display text-sm sm:text-base text-slate-100 mt-0.5">{scene.title}</h3>
          <div className="text-xs font-telemetry text-amber-300 mt-0.5">{scene.subtitle}</div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close demonstration guide"
          className="p-1 text-slate-400 hover:text-slate-100 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <p className="text-xs text-slate-200 leading-relaxed mt-2.5">{scene.narrative}</p>

      <div className="flex flex-wrap items-center justify-between gap-2 mt-3.5 pt-2.5 border-t border-slate-800">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => applyScene(0)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-telemetry bg-[#0b1625] border border-slate-700 text-slate-300 hover:text-cyan-200 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            onClick={() => applyScene(stepIdx)}
            className="px-2.5 py-1 text-xs font-telemetry bg-cyan-500/15 border border-cyan-400/50 text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
          >
            {scene.actionLabel}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={stepIdx === 0}
            onClick={() => applyScene(stepIdx - 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-[#0b1625] border border-slate-700 text-slate-200 disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Prev</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (stepIdx < DEMO_SCENES.length - 1) {
                applyScene(stepIdx + 1);
              } else {
                onResetSimulation();
                onClose();
              }
            }}
            className="inline-flex items-center gap-1 px-3 py-1 text-xs font-medium bg-cyan-500/25 border border-cyan-400/60 text-cyan-100 hover:bg-cyan-500/35 cursor-pointer"
          >
            <span>{stepIdx < DEMO_SCENES.length - 1 ? 'Next Scene' : 'Finish'}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
