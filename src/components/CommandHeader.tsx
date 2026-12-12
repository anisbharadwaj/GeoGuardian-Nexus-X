import React, { useEffect, useState } from 'react';
import { Bot, MonitorPlay, RefreshCw, Search, Shield } from 'lucide-react';
import type { DistrictMetadata, SystemDataHealth } from '../../shared/types.ts';

export type WorkspaceTab =
  | 'command'
  | 'voice_lab'
  | 'monsoon_lab'
  | 'geointel_suite'
  | 'comparison_lab'
  | 'satellite_shield'
  | 'knowledge_centre'
  | 'offline_sync'
  | 'reports_health';

interface CommandHeaderProps {
  districts: DistrictMetadata[];
  selectedDistrictId: string;
  onSelectDistrict: (id: string) => void;
  activeTab: WorkspaceTab;
  onChangeTab: (tab: WorkspaceTab) => void;
  isSimulationActive: boolean;
  isOnline: boolean;
  dataHealth: SystemDataHealth | null;
  reducedMotion: boolean;
  onToggleReducedMotion: () => void;
  communitySafeMode: boolean;
  onToggleCommunitySafeMode: () => void;
  onOpenSearch: () => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  onStartDemo: () => void;
  anisOpen: boolean;
  onToggleAnis: () => void;
}

export const CommandHeader: React.FC<CommandHeaderProps> = ({
  districts,
  selectedDistrictId,
  onSelectDistrict,
  activeTab,
  onChangeTab,
  isSimulationActive,
  isOnline,
  dataHealth,
  reducedMotion,
  onToggleReducedMotion,
  communitySafeMode,
  onToggleCommunitySafeMode,
  onOpenSearch,
  onRefresh,
  isRefreshing,
  onStartDemo,
  anisOpen,
  onToggleAnis,
}) => {
  const [clockText, setClockText] = useState('');

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      const ist = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(now);
      const utc = now.toISOString().slice(11, 19);
      setClockText(`${ist} IST · ${utc} UTC`);
    };
    updateClock();
    const id = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <header className="w-full bg-[#07111f] border-b border-cyan-500/25 px-3 lg:px-5 py-2 flex flex-wrap items-center justify-between gap-3 z-30">
      {/* Zone 1: Brand Wordmark */}
      <div className="flex items-center gap-3 shrink-0">
        <span className="font-display text-sm sm:text-base font-bold tracking-wider text-cyan-300 whitespace-nowrap shrink-0">
          GEOGUARDIAN NEXUS X
        </span>
        <span className="hidden 2xl:inline text-xs font-telemetry text-slate-400 whitespace-nowrap">
          {clockText}
        </span>
        {!isOnline && (
          <span className="text-[11px] font-telemetry text-amber-300 whitespace-nowrap">
            OFFLINE CACHE
          </span>
        )}
      </div>

      {/* Zone 2: Single-line workspace navigation links */}
      <nav className="flex items-center gap-1 overflow-x-auto" aria-label="Primary Workspace Modules">
        {(
          [
            { id: 'command', label: 'Command' },
            { id: 'voice_lab', label: 'Voice Lab' },
            { id: 'monsoon_lab', label: 'Monsoon Lab' },
            { id: 'geointel_suite', label: 'Geointel' },
            { id: 'comparison_lab', label: 'Compare' },
            { id: 'satellite_shield', label: 'Satellite' },
            { id: 'knowledge_centre', label: '22 Lang & Prep' },
            { id: 'offline_sync', label: 'Offline & Models' },
            { id: 'reports_health', label: 'Reports' },
          ] as Array<{ id: WorkspaceTab; label: string }>
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              className={`px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-cyan-400 ${
                active
                  ? 'border-cyan-400 text-cyan-200 bg-cyan-950/35'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: District selector & primary actions */}
      <div className="flex items-center gap-2 shrink-0">
        <label htmlFor="district-select" className="sr-only">
          Select District
        </label>
        <select
          id="district-select"
          value={selectedDistrictId}
          onChange={(e) => onSelectDistrict(e.target.value)}
          className="bg-[#0b1625] border border-cyan-500/35 text-slate-100 text-xs font-telemetry px-2 py-1.5 focus-visible:outline-2 focus-visible:outline-cyan-400"
        >
          {districts.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} ({d.basin})
            </option>
          ))}
        </select>

        {isSimulationActive && (
          <span className="text-[11px] font-telemetry text-amber-300 whitespace-nowrap hidden xl:inline">
            SIM ACTIVE
          </span>
        )}

        <button
          type="button"
          onClick={onOpenSearch}
          title="Global Search (Ctrl+K)"
          className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-telemetry border border-slate-700 text-slate-200 hover:border-cyan-400/60 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Search className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Search</span>
        </button>

        <button
          type="button"
          onClick={onToggleCommunitySafeMode}
          aria-pressed={communitySafeMode}
          title="Toggle Community Safe Mode (high contrast, large text, direct helplines)"
          className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-telemetry border whitespace-nowrap shrink-0 cursor-pointer ${
            communitySafeMode
              ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
              : 'border-slate-700 text-slate-300 hover:border-cyan-500/50'
          }`}
        >
          <Shield className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">{communitySafeMode ? 'Safe Mode ON' : 'Safe Mode'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleReducedMotion}
          title="Toggle Reduced Motion & Accessibility"
          className="hidden 2xl:inline-flex px-2 py-1.5 text-xs font-telemetry border border-slate-700 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200 whitespace-nowrap shrink-0 cursor-pointer"
        >
          {reducedMotion ? 'Motion: Reduced' : 'Motion: Std'}
        </button>

        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing || !isOnline}
          aria-label="Refresh telemetry"
          title={`Data Status: ${dataHealth?.overallStatus ?? 'Checking'} · AI: ${dataHealth?.geminiConfigured ? 'Gemini Connected' : 'Rule-Based Fallback'}`}
          className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-telemetry border border-slate-700 text-slate-200 hover:border-cyan-400/60 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Sync</span>
        </button>

        <button
          type="button"
          onClick={onToggleAnis}
          aria-expanded={anisOpen}
          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            anisOpen
              ? 'bg-cyan-500/30 border-cyan-300 text-cyan-100'
              : 'bg-[#0b1625] border-cyan-500/45 text-cyan-200 hover:bg-cyan-500/15'
          }`}
        >
          <Bot className="w-3.5 h-3.5" />
          <span>ANIS AI</span>
        </button>

        <button
          type="button"
          onClick={onStartDemo}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-cyan-500/20 border border-cyan-400/60 text-cyan-200 hover:bg-cyan-500/30 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-cyan-400"
        >
          <MonitorPlay className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Live Demo</span>
        </button>
      </div>
    </header>
  );
};

