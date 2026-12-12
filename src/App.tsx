import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, RotateCcw, WifiOff } from 'lucide-react';
import type {
  AdvisorOutput,
  AlertRecord,
  AnisAction,
  AnisAppContextSummary,
  AnisBriefing,
  DistrictMetadata,
  DistrictSnapshot,
  ElevationGridResponse,
  EmergencyContact,
  HardwareProfileMode,
  IndianLanguageCode,
  SatelliteSourceInfo,
  SimulationComparison,
  SimulationInput,
  SupportedLanguage,
  SystemDataHealth,
} from '../shared/types.ts';
import {
  apiClient,
  type RiskOverviewResponse,
} from './services/apiClient.ts';
import { detectHardwareProfile } from './services/hardwareService.ts';
import {
  clearUserPreferences,
  computeOfflineRiskSimulation,
  loadLocalOfflinePackages,
  loadUserPreferences,
  saveLocalOfflinePackage,
  saveUserPreferences,
  type UserLocalPreferences,
} from './services/offlineEngine.ts';
import { CommandHeader, type WorkspaceTab } from './components/CommandHeader.tsx';
import { HydroTelemetryWing } from './components/HydroTelemetryWing.tsx';
import { IntelligenceWing } from './components/IntelligenceWing.tsx';
import { AssamTerrain3D, type TerrainLayerControls } from './components/AssamTerrain3D.tsx';
import { TelemetryCharts } from './components/TelemetryCharts.tsx';
import { MONSOON_PRESETS, MonsoonLabPanel } from './components/MonsoonLabPanel.tsx';
import { AnalyticsAndSatellitePanel } from './components/AnalyticsAndSatellitePanel.tsx';
import { ReportsAndHealthPanel } from './components/ReportsAndHealthPanel.tsx';
import { DistrictComparisonLab } from './components/DistrictComparisonLab.tsx';
import { KnowledgeAndPrepPanel } from './components/KnowledgeAndPrepPanel.tsx';
import { OfflineAndSyncPanel } from './components/OfflineAndSyncPanel.tsx';
import { AnisVoiceLabPanel } from './components/AnisVoiceLabPanel.tsx';
import { GeointelligenceSuitePanel } from './components/GeointelligenceSuitePanel.tsx';
import { AnisSidebar } from './components/anis/AnisSidebar.tsx';
import { NexusLiveDemoModal } from './components/NexusLiveDemoModal.tsx';

export default function App() {
  const [districts, setDistricts] = useState<DistrictMetadata[]>([]);
  const [rivers, setRivers] = useState<{
    brahmaputra: Array<[number, number]>;
    barak: Array<[number, number]>;
    subansiri: Array<[number, number]>;
    manasBeki: Array<[number, number]>;
  }>({
    brahmaputra: [],
    barak: [],
    subansiri: [],
    manasBeki: [],
  });
  const [emergencyContacts, setEmergencyContacts] = useState<EmergencyContact[]>([]);
  const [elevationGrid, setElevationGrid] = useState<ElevationGridResponse | null>(null);
  const [overview, setOverview] = useState<RiskOverviewResponse | null>(null);

  const [selectedDistrictId, setSelectedDistrictId] = useState<string>('guwahati');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('command');

  const [snapshot, setSnapshot] = useState<DistrictSnapshot | null>(null);
  const [snapshotLoading, setSnapshotLoading] = useState(true);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);

  const [advisory, setAdvisory] = useState<AdvisorOutput | null>(null);
  const [advisoryLoading, setAdvisoryLoading] = useState(false);

  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [satelliteSources, setSatelliteSources] = useState<SatelliteSourceInfo[]>([]);
  const [satelliteDisclaimer, setSatelliteDisclaimer] = useState('');
  const [dataHealth, setDataHealth] = useState<SystemDataHealth | null>(null);
  const [diagnostics, setDiagnostics] = useState<Record<string, unknown> | null>(null);

  const [isSimulationActive, setIsSimulationActive] = useState(false);
  const [simBusy, setSimBusy] = useState(false);
  const [simComparison, setSimComparison] = useState<SimulationComparison | null>(null);
  const [simInput, setSimInput] = useState<SimulationInput>({
    districtId: 'guwahati',
    rainfallIntensityMmHr: 12,
    accumulated24hMm: 80,
    accumulated72hMm: 180,
    riverDischargeM3s: 9500,
    soilSaturationPct: 72,
    slopeDeg: 8.5,
    durationHours: 24,
  });

  // v2.0 State: Network, Hardware Profile, User Prefs, ANIS Companion
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [hardwareMode, setHardwareMode] = useState<HardwareProfileMode>(
    () => detectHardwareProfile().recommendedMode,
  );
  const [userPrefs, setUserPrefs] = useState<UserLocalPreferences>(() => loadUserPreferences());
  const [offlineDistrictIds, setOfflineDistrictIds] = useState<string[]>(() =>
    Object.keys(loadLocalOfflinePackages()),
  );
  const [anisOpen, setAnisOpen] = useState<boolean>(false);
  const [startupBrief, setStartupBrief] = useState<AnisBriefing | null>(null);

  const [force2D, setForce2D] = useState<boolean>(
    () => detectHardwareProfile().recommendedMode === 'LOW_RESOURCE',
  );
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [cameraPreset, setCameraPreset] = useState<{
    key: 'overview' | 'brahmaputra' | 'barak' | 'haflong';
    nonce: number;
  } | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [demoOpen, setDemoOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [layers, setLayers] = useState<TerrainLayerControls>({
    showWireframe: true,
    showSatelliteGrid: true,
    showRivers: true,
    showPrecipitation: detectHardwareProfile().recommendedMode !== 'LOW_RESOURCE',
    showHeatmap: true,
    autoOrbit: false,
    reducedMotion:
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  });

  const screenshotFnRef = useRef<(() => string | null) | null>(null);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const handleUpdatePrefs = useCallback((patch: Partial<UserLocalPreferences>) => {
    setUserPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveUserPreferences(next);
      return next;
    });
  }, []);

  const handleClearPrefs = useCallback(() => {
    clearUserPreferences();
    const fresh = loadUserPreferences();
    setUserPrefs(fresh);
  }, []);

  const handleChangeHardwareMode = useCallback((mode: HardwareProfileMode) => {
    setHardwareMode(mode);
    if (mode === 'LOW_RESOURCE') {
      setForce2D(true);
      setLayers((prev) => ({ ...prev, showPrecipitation: false, reducedMotion: true, autoOrbit: false }));
    } else if (mode === 'HIGH_PERFORMANCE') {
      setForce2D(false);
      setLayers((prev) => ({ ...prev, showPrecipitation: true, reducedMotion: false }));
    } else {
      setForce2D(false);
    }
  }, []);

  const loadStaticAndOverview = useCallback(async () => {
    try {
      const [catalog, grid, ov, al, sat, health, diag] = await Promise.all([
        apiClient.getDistrictsCatalog(),
        apiClient.getTerrainGrid(),
        apiClient.getRiskOverview(),
        apiClient.getAlerts(),
        apiClient.getSatelliteSources(),
        apiClient.getDataHealth(),
        apiClient.getDiagnostics(),
      ]);
      setDistricts(catalog.districts);
      setRivers(catalog.rivers);
      setEmergencyContacts(catalog.emergencyContacts);
      setElevationGrid(grid);
      setOverview(ov);
      setAlerts(al.alerts);
      setSatelliteSources(sat.sources);
      setSatelliteDisclaimer(sat.disclaimer);
      setDataHealth(health);
      setDiagnostics(diag);
    } catch (err) {
      // Fallback gracefully if offline and populate from saved packages if any
      const localMap = loadLocalOfflinePackages();
      const cachedList = Object.values(localMap);
      if (cachedList.length > 0 && districts.length === 0) {
        setDistricts(cachedList.map((p) => p.snapshot.district));
        setEmergencyContacts(cachedList[0].emergencyContacts);
      } else {
        setSnapshotError((err as Error).message);
      }
    }
  }, [districts.length]);

  const loadDistrictBundle = useCallback(async (districtId: string) => {
    setSnapshotLoading(true);
    setSnapshotError(null);
    setAdvisoryLoading(true);

    // Record recent districts if preference persistence enabled
    setUserPrefs((prev) => {
      if (!prev.rememberPreferencesLocally) return prev;
      const nextRecent = [districtId, ...prev.recentDistrictIds.filter((id) => id !== districtId)].slice(0, 5);
      const updated = { ...prev, recentDistrictIds: nextRecent };
      saveUserPreferences(updated);
      return updated;
    });

    try {
      const snap = await apiClient.getDistrictRisk(districtId);
      setSnapshot(snap);
      setSimInput((prev) => ({
        ...prev,
        districtId: snap.district.id,
        rainfallIntensityMmHr: Math.round(snap.weather.currentPrecipitationMmHr),
        accumulated24hMm: Math.round(snap.weather.rain24hMm),
        accumulated72hMm: Math.round(snap.weather.rain72hMm),
        riverDischargeM3s: Math.round(snap.flood.modelledDischargeM3s ?? 4500),
        slopeDeg: snap.terrain.slopeDeg,
        presetName: undefined,
      }));
      setSnapshotLoading(false);

      const adv = await apiClient.getAdvisor(districtId);
      setAdvisory(adv);
    } catch (err) {
      // Check offline saved package fallback
      const localMap = loadLocalOfflinePackages();
      const cachedPkg = localMap[districtId];
      if (cachedPkg) {
        setSnapshot(cachedPkg.snapshot);
        setEmergencyContacts(cachedPkg.emergencyContacts);
        setSnapshotLoading(false);
        setSnapshotError(
          `Offline cache active (captured ${cachedPkg.originalDataTimestampUtc}). Live APIs unreachable.`,
        );
      } else {
        setSnapshotError((err as Error).message);
        setSnapshotLoading(false);
      }
    } finally {
      setAdvisoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStaticAndOverview();
  }, [loadStaticAndOverview]);

  useEffect(() => {
    setIsSimulationActive(false);
    setSimComparison(null);
    void loadDistrictBundle(selectedDistrictId);
  }, [selectedDistrictId, loadDistrictBundle]);

  // Optional opt-in startup quick morning briefing
  useEffect(() => {
    if (!userPrefs.startupBriefEnabled || !isOnline) return;
    apiClient
      .getAnisBriefing(selectedDistrictId, 'MORNING', userPrefs.language)
      .then((b) => setStartupBrief(b))
      .catch(() => undefined);
  }, [userPrefs.startupBriefEnabled]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await Promise.all([loadStaticAndOverview(), loadDistrictBundle(selectedDistrictId)]);
    setIsRefreshing(false);
  };

  const handleRunSimulation = async (
    nextInput: SimulationInput,
    saveScenario = false,
    scenarioTitle?: string,
  ) => {
    setSimInput(nextInput);
    setSimBusy(true);
    try {
      if (!isOnline && snapshot) {
        const offlineSimRisk = computeOfflineRiskSimulation(snapshot, nextInput);
        setSimComparison({
          districtId: snapshot.district.id,
          districtName: snapshot.district.name,
          baseline: snapshot.risk,
          simulated: offlineSimRisk,
          deltaOverall: Number((offlineSimRisk.overallRiskScore - snapshot.risk.overallRiskScore).toFixed(1)),
          deltaFlood: Number((offlineSimRisk.floodHazardScore - snapshot.risk.floodHazardScore).toFixed(1)),
          deltaLandslide: Number(
            (offlineSimRisk.landslideSusceptibilityScore - snapshot.risk.landslideSusceptibilityScore).toFixed(1),
          ),
          label: `${nextInput.presetName || 'Offline Simulation'}`,
          disclaimer: 'Calculated locally offline using GeoGuardian deterministic simulation mirror.',
        });
        setIsSimulationActive(true);
        return;
      }
      const res = await apiClient.runSimulation({
        ...nextInput,
        saveScenario,
        scenarioTitle,
      });
      setSimComparison(res);
      setIsSimulationActive(true);
    } catch (err) {
      setSnapshotError((err as Error).message);
    } finally {
      setSimBusy(false);
    }
  };

  const handleResetSimulation = () => {
    setIsSimulationActive(false);
    setSimComparison(null);
    if (snapshot) {
      setSimInput({
        districtId: snapshot.district.id,
        rainfallIntensityMmHr: Math.round(snapshot.weather.currentPrecipitationMmHr),
        accumulated24hMm: Math.round(snapshot.weather.rain24hMm),
        accumulated72hMm: Math.round(snapshot.weather.rain72hMm),
        riverDischargeM3s: Math.round(snapshot.flood.modelledDischargeM3s ?? 4500),
        soilSaturationPct: 60,
        slopeDeg: snapshot.terrain.slopeDeg,
        durationHours: 24,
      });
    }
  };

  const handleAcknowledgeAlert = async (id: number) => {
    try {
      await apiClient.acknowledgeAlert(id);
      setAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, acknowledged: true } : a)));
    } catch {
      // ignore transient error
    }
  };

  const handleTestTelegram = async () => {
    const res = await apiClient.testTelegramAlert(selectedDistrictId);
    const refreshed = await apiClient.getAlerts();
    setAlerts(refreshed.alerts);
    return res;
  };

  const handleExecuteAnisAction = useCallback(
    (action: AnisAction) => {
      switch (action.type) {
        case 'SELECT_DISTRICT': {
          const id = String(action.payload.districtId || '');
          if (id) setSelectedDistrictId(id);
          break;
        }
        case 'SWITCH_TAB': {
          const tab = String(action.payload.tab || '') as WorkspaceTab;
          if (tab) setActiveTab(tab);
          break;
        }
        case 'TOGGLE_LAYER': {
          const layerKey = String(action.payload.layer || '') as keyof TerrainLayerControls;
          const enabled = Boolean(action.payload.enabled);
          setLayers((prev) => ({ ...prev, [layerKey]: enabled }));
          break;
        }
        case 'CHANGE_LANGUAGE': {
          const lang = String(action.payload.language || 'en') as IndianLanguageCode;
          handleUpdatePrefs({ language: lang });
          break;
        }
        case 'RUN_PRESET_SIMULATION': {
          const preset = MONSOON_PRESETS.find((p) => p.id === (action.payload.presetId || 'extreme')) ?? MONSOON_PRESETS[2];
          setActiveTab('monsoon_lab');
          void handleRunSimulation({
            districtId: selectedDistrictId,
            rainfallIntensityMmHr: preset.rainfallIntensityMmHr,
            accumulated24hMm: preset.accumulated24hMm,
            accumulated72hMm: preset.accumulated72hMm,
            riverDischargeM3s: preset.riverDischargeM3s,
            soilSaturationPct: preset.soilSaturationPct,
            slopeDeg: snapshot?.terrain.slopeDeg ?? 6.5,
            durationHours: preset.durationHours,
            presetName: preset.label,
          });
          break;
        }
        case 'RESET_SIMULATION':
          handleResetSimulation();
          break;
        case 'DOWNLOAD_OFFLINE_DISTRICT':
          apiClient
            .downloadOfflineDataset(selectedDistrictId)
            .then((pkg) => {
              saveLocalOfflinePackage(pkg);
              setOfflineDistrictIds(Object.keys(loadLocalOfflinePackages()));
            })
            .catch(() => undefined);
          break;
        case 'REFRESH_TELEMETRY':
          void handleRefresh();
          break;
        case 'OPEN_LIVE_DEMO':
          setDemoOpen(true);
          break;
        default:
          break;
      }
    },
    [selectedDistrictId, snapshot, handleUpdatePrefs],
  );

  const activeRisk = isSimulationActive && simComparison ? simComparison.simulated : snapshot?.risk ?? null;
  const activeRainIntensity = isSimulationActive
    ? simInput.rainfallIntensityMmHr
    : snapshot?.weather.currentPrecipitationMmHr ?? 2;
  const activeDischarge = isSimulationActive
    ? simInput.riverDischargeM3s
    : snapshot?.flood.modelledDischargeM3s ?? 3000;

  const anisAppContext: AnisAppContextSummary = {
    activeTab,
    selectedDistrictId,
    isSimulationActive,
    activeLanguage: userPrefs.language,
    toneStyle: userPrefs.toneStyle,
    isOnline,
    hardwareProfile: hardwareMode,
    offlineDistrictIds,
    recentDistrictIds: userPrefs.recentDistrictIds,
    simulationSummary: isSimulationActive
      ? {
          rainfallIntensityMmHr: simInput.rainfallIntensityMmHr,
          accumulated24hMm: simInput.accumulated24hMm,
          riverDischargeM3s: simInput.riverDischargeM3s,
          presetName: simInput.presetName,
        }
      : undefined,
  };

  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-[#030712] text-slate-100 hud-grid-bg overflow-x-hidden lg:overflow-hidden">
      <CommandHeader
        districts={districts}
        selectedDistrictId={selectedDistrictId}
        onSelectDistrict={setSelectedDistrictId}
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        isSimulationActive={isSimulationActive}
        isOnline={isOnline}
        dataHealth={dataHealth}
        reducedMotion={layers.reducedMotion}
        onToggleReducedMotion={() =>
          setLayers((prev) => ({ ...prev, reducedMotion: !prev.reducedMotion }))
        }
        communitySafeMode={userPrefs.simpleCommunityMode}
        onToggleCommunitySafeMode={() =>
          handleUpdatePrefs({ simpleCommunityMode: !userPrefs.simpleCommunityMode })
        }
        onOpenSearch={() => setSearchOpen(true)}
        onRefresh={handleRefresh}
        isRefreshing={isRefreshing}
        onStartDemo={() => setDemoOpen(true)}
        anisOpen={anisOpen}
        onToggleAnis={() => setAnisOpen((v) => !v)}
      />

      {/* Community Safe Mode High-Contrast Citizen Guidance Bar */}
      {userPrefs.simpleCommunityMode && snapshot && activeRisk && (
        <div className="px-4 py-2.5 bg-emerald-950/60 border-b border-emerald-400/50 flex flex-wrap items-center justify-between gap-3 text-sm">
          <div className="space-y-0.5">
            <div className="font-bold text-emerald-100">
              COMMUNITY SAFE MODE · {snapshot.district.name}: {activeRisk.alertGlyph} {activeRisk.alertLevel} ({activeRisk.overallRiskScore.toFixed(0)}/100 Modelled Advisory)
            </div>
            <div className="text-xs text-emerald-200">
              24h Rain: {snapshot.weather.rain24hMm.toFixed(1)} mm · Stay clear of flooded riverbanks &amp; steep slopes. Confirm official evacuations via ERSS 112 or ASDMA 1070.
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs font-telemetry">
            <span className="px-2.5 py-1 bg-[#030712] border border-emerald-400/50 text-emerald-200 font-bold">
              EMERGENCY: 112 / 1070
            </span>
            <button
              type="button"
              onClick={() => setActiveTab('voice_lab')}
              className="px-2.5 py-1 bg-cyan-500/20 border border-cyan-400/50 text-cyan-100 cursor-pointer"
            >
              22-Lang Voice
            </button>
          </div>
        </div>
      )}

      {/* Offline or Startup Brief Non-Intrusive Bar */}
      {(!isOnline || startupBrief) && (
        <div className="px-4 py-1.5 bg-[#0b1625] border-b border-cyan-500/25 flex flex-wrap items-center justify-between gap-2 text-xs">
          {!isOnline ? (
            <div className="flex items-center gap-2 text-amber-200 font-telemetry">
              <WifiOff className="w-3.5 h-3.5" />
              <span>
                Offline Mode active — using cached browser packages ({offlineDistrictIds.length} districts saved) and local deterministic risk engine.
              </span>
            </div>
          ) : (
            startupBrief && (
              <div className="flex items-center gap-2 text-cyan-100">
                <span className="font-display text-[11px] text-cyan-300">ANIS BRIEF:</span>
                <span>{startupBrief.summary}</span>
              </div>
            )
          )}
          {startupBrief && (
            <button
              type="button"
              onClick={() => setStartupBrief(null)}
              className="text-[11px] font-telemetry text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      <main className="flex-1 min-h-0 p-3 lg:p-3.5 overflow-y-auto lg:overflow-hidden">
        {activeTab === 'command' && (
          <div className="h-full grid grid-cols-1 lg:grid-cols-12 gap-3">
            {/* Left Wing: Hydrology & Risk Telemetry */}
            <div className="lg:col-span-3 min-h-[420px] lg:h-full lg:min-h-0">
              <HydroTelemetryWing
                snapshot={snapshot}
                activeRisk={activeRisk}
                loading={snapshotLoading}
                error={snapshotError}
              />
            </div>

            {/* Center Stage: Interactive 3D Terrain + Layer Dock + Bottom Time-Series */}
            <div className="lg:col-span-6 flex flex-col gap-3 min-h-[480px] lg:h-full lg:min-h-0">
              <div className="relative flex-1 min-h-[300px] hud-panel overflow-hidden">
                <AssamTerrain3D
                  districts={districts}
                  overviewRows={overview?.leaderboard ?? []}
                  rivers={rivers}
                  elevationGrid={elevationGrid}
                  selectedDistrictId={selectedDistrictId}
                  onSelectDistrict={setSelectedDistrictId}
                  layers={layers}
                  activeRainIntensityMmHr={activeRainIntensity}
                  activeDischargeM3s={activeDischarge}
                  isSimulationMode={isSimulationActive}
                  force2D={force2D}
                  resetSignal={resetSignal}
                  cameraPreset={cameraPreset}
                  onRegisterScreenshot={(fn) => {
                    screenshotFnRef.current = fn;
                  }}
                />

                {/* Top-left quiet provenance tag inside viewport */}
                <div className="pointer-events-none absolute top-2.5 left-3 z-10 text-[11px] font-telemetry text-slate-300 bg-[#030712]/80 px-2 py-1 border border-cyan-500/25">
                  {elevationGrid?.source ?? 'Assam Basin Relief'} · {hardwareMode === 'LOW_RESOURCE' ? 'Low-Resource Mode' : 'Visual Terrain Model'}
                </div>

                {/* Top-right 3D Camera Presets */}
                {!force2D && (
                  <div className="absolute top-2.5 right-3 z-10 flex items-center gap-1 bg-[#07111f]/90 border border-cyan-500/25 p-1 text-[10px] font-telemetry">
                    {(
                      [
                        { key: 'overview', label: 'Overview' },
                        { key: 'brahmaputra', label: 'Brahmaputra' },
                        { key: 'barak', label: 'Barak' },
                        { key: 'haflong', label: 'Haflong' },
                      ] as const
                    ).map((p) => (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => setCameraPreset({ key: p.key, nonce: Date.now() })}
                        className="px-1.5 py-0.5 text-slate-300 hover:text-cyan-200 hover:bg-cyan-500/15 cursor-pointer"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                )}

                {/* Collapsible Bottom Control Dock */}
                <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center max-w-[96%]">
                  <button
                    type="button"
                    onClick={() => setDockCollapsed((v) => !v)}
                    className="px-3 py-0.5 text-[10px] font-telemetry bg-[#07111f]/95 border border-b-0 border-cyan-500/35 text-cyan-200 flex items-center gap-1 cursor-pointer"
                  >
                    {dockCollapsed ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    <span>{dockCollapsed ? 'Show Map Controls' : 'Hide Controls'}</span>
                  </button>

                  {!dockCollapsed && (
                    <div className="bg-[#07111f]/95 border border-cyan-500/35 px-2.5 py-1.5 flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-telemetry">
                      <button
                        type="button"
                        onClick={() => setForce2D((v) => !v)}
                        className={`px-2 py-1 border cursor-pointer whitespace-nowrap ${
                          force2D
                            ? 'bg-cyan-500/25 border-cyan-400 text-cyan-100'
                            : 'border-slate-700 text-slate-300 hover:border-cyan-500/50'
                        }`}
                      >
                        {force2D ? '3D Terrain' : '2D Map'}
                      </button>

                      {(
                        [
                          { key: 'showRivers', label: 'Rivers' },
                          { key: 'showHeatmap', label: 'Risk Heat' },
                          { key: 'showWireframe', label: 'Wireframe' },
                          { key: 'showSatelliteGrid', label: 'Grid' },
                          { key: 'showPrecipitation', label: 'Rain' },
                          { key: 'autoOrbit', label: 'Auto-Orbit' },
                        ] as Array<{ key: keyof TerrainLayerControls; label: string }>
                      ).map((ctrl) => (
                        <button
                          key={ctrl.key}
                          type="button"
                          onClick={() =>
                            setLayers((prev) => ({ ...prev, [ctrl.key]: !prev[ctrl.key] }))
                          }
                          className={`px-2 py-1 border cursor-pointer whitespace-nowrap ${
                            layers[ctrl.key]
                              ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                              : 'border-slate-700 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {ctrl.label}
                        </button>
                      ))}

                      <button
                        type="button"
                        onClick={() => setResetSignal((n) => n + 1)}
                        className="inline-flex items-center gap-1 px-2 py-1 border border-slate-700 text-slate-300 hover:border-cyan-400/60 cursor-pointer whitespace-nowrap"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Bottom Time-Series Telemetry */}
              <div className="shrink-0">
                <TelemetryCharts
                  forecast7Day={snapshot?.weather.forecast7Day ?? []}
                  dischargeSeries={snapshot?.flood.dischargeSeries ?? []}
                  dischargeUnavailable={snapshot?.flood.modelledDischargeM3s === null}
                />
              </div>
            </div>

            {/* Right Wing: 22-Language AI Advisor, Alerts & Helplines */}
            <div className="lg:col-span-3 min-h-[420px] lg:h-full lg:min-h-0">
              <IntelligenceWing
                districtId={selectedDistrictId}
                districtName={snapshot?.district.name ?? selectedDistrictId}
                advisory={advisory}
                advisoryLoading={advisoryLoading}
                activeRisk={activeRisk}
                language={userPrefs.language as SupportedLanguage}
                onChangeLanguage={(lang) => handleUpdatePrefs({ language: lang })}
                onSendChat={(q) => apiClient.sendAdvisorChat(selectedDistrictId, q, userPrefs.language)}
                alerts={alerts}
                onAcknowledgeAlert={handleAcknowledgeAlert}
                onTestTelegram={handleTestTelegram}
                emergencyContacts={emergencyContacts}
                offlineOnly={!isOnline}
              />
            </div>
          </div>
        )}

        {activeTab === 'voice_lab' && (
          <div className="h-full overflow-y-auto hud-scroll pr-1">
            <AnisVoiceLabPanel
              activeLanguage={userPrefs.language}
              onChangeLanguage={(lang) => handleUpdatePrefs({ language: lang })}
              offlineOnly={!isOnline}
              selectedDistrictId={selectedDistrictId}
              selectedDistrictName={snapshot?.district.name ?? selectedDistrictId}
            />
          </div>
        )}

        {activeTab === 'monsoon_lab' && (
          <MonsoonLabPanel
            snapshot={snapshot}
            simInput={simInput}
            comparison={simComparison}
            busy={simBusy}
            onUpdateInput={handleRunSimulation}
            onResetSimulation={handleResetSimulation}
          />
        )}

        {activeTab === 'geointel_suite' && (
          <GeointelligenceSuitePanel
            districts={districts}
            snapshot={snapshot}
            activeRisk={activeRisk}
            isSimulationActive={isSimulationActive}
            onSelectDistrict={(id) => {
              setSelectedDistrictId(id);
              setActiveTab('command');
            }}
          />
        )}

        {activeTab === 'comparison_lab' && (
          <DistrictComparisonLab
            districts={districts}
            selectedDistrictId={selectedDistrictId}
            onFocusDistrict={(id) => {
              setSelectedDistrictId(id);
              setActiveTab('command');
            }}
          />
        )}

        {activeTab === 'satellite_shield' && (
          <AnalyticsAndSatellitePanel
            overview={overview}
            selectedSnapshot={snapshot}
            satelliteSources={satelliteSources}
            satelliteDisclaimer={satelliteDisclaimer}
            onSelectDistrict={(id) => {
              setSelectedDistrictId(id);
              setActiveTab('command');
            }}
          />
        )}

        {activeTab === 'knowledge_centre' && (
          <KnowledgeAndPrepPanel
            snapshot={snapshot}
            activeLanguage={userPrefs.language}
            simpleCommunityMode={userPrefs.simpleCommunityMode}
            onToggleSimpleMode={() =>
              handleUpdatePrefs({ simpleCommunityMode: !userPrefs.simpleCommunityMode })
            }
            onChangeLanguage={(lang) => handleUpdatePrefs({ language: lang })}
            offlineOnly={!isOnline}
          />
        )}

        {activeTab === 'offline_sync' && (
          <OfflineAndSyncPanel
            districts={districts}
            isOnline={isOnline}
            hardwareMode={hardwareMode}
            onChangeHardwareMode={handleChangeHardwareMode}
            onOfflineInventoryChanged={setOfflineDistrictIds}
          />
        )}

        {activeTab === 'reports_health' && (
          <ReportsAndHealthPanel
            snapshot={snapshot}
            activeRisk={activeRisk}
            advisory={advisory}
            dataHealth={dataHealth}
            diagnostics={diagnostics}
            onCaptureMapScreenshot={() => screenshotFnRef.current?.() ?? null}
          />
        )}
      </main>

      <AnisSidebar
        open={anisOpen}
        onToggleOpen={() => setAnisOpen((v) => !v)}
        snapshot={snapshot}
        appContext={anisAppContext}
        userPrefs={userPrefs}
        onUpdatePrefs={handleUpdatePrefs}
        onClearPrefs={handleClearPrefs}
        onExecuteAction={handleExecuteAnisAction}
        reducedMotion={layers.reducedMotion}
      />

      <NexusLiveDemoModal
        open={demoOpen}
        onClose={() => setDemoOpen(false)}
        onSelectDistrict={setSelectedDistrictId}
        onChangeTab={setActiveTab}
        onTriggerExtremeDemo={() => {
          const extreme = MONSOON_PRESETS.find((p) => p.id === 'extreme')!;
          void handleRunSimulation({
            districtId: 'biswanath',
            rainfallIntensityMmHr: extreme.rainfallIntensityMmHr,
            accumulated24hMm: extreme.accumulated24hMm,
            accumulated72hMm: extreme.accumulated72hMm,
            riverDischargeM3s: extreme.riverDischargeM3s,
            soilSaturationPct: extreme.soilSaturationPct,
            slopeDeg: 3.2,
            durationHours: extreme.durationHours,
            presetName: extreme.label,
          });
        }}
        onResetSimulation={handleResetSimulation}
      />

      {/* Global Search Modal (Ctrl+K) */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#030712]/80 flex items-start justify-center pt-20 px-4"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-[#07111f] border border-cyan-500/45 shadow-2xl p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-xs text-cyan-200">GLOBAL ECOSYSTEM SEARCH</span>
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="text-xs font-telemetry text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                ESC
              </button>
            </div>
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search districts, rivers (Brahmaputra, Barak), Voice Lab, Watershed, Accuracy..."
              className="w-full bg-[#030712] border border-slate-700 px-3 py-2 text-xs text-slate-100 focus-visible:outline-2 focus-visible:outline-cyan-400"
            />
            <div className="max-h-80 overflow-y-auto hud-scroll space-y-1 text-xs">
              {districts
                .filter((d) => {
                  const q = searchQuery.toLowerCase();
                  return (
                    !q ||
                    d.name.toLowerCase().includes(q) ||
                    d.districtName.toLowerCase().includes(q) ||
                    d.primaryRiver.toLowerCase().includes(q) ||
                    d.basin.toLowerCase().includes(q)
                  );
                })
                .slice(0, 8)
                .map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setSelectedDistrictId(d.id);
                      setActiveTab('command');
                      setSearchOpen(false);
                    }}
                    className="w-full text-left px-2.5 py-2 bg-[#0b1625] border border-slate-800 hover:border-cyan-400/50 flex items-center justify-between cursor-pointer"
                  >
                    <span className="text-slate-100">
                      {d.name} ({d.districtName}) — {d.primaryRiver}
                    </span>
                    <span className="font-telemetry text-[10px] text-cyan-300">{d.basin}</span>
                  </button>
                ))}
              {(
                [
                  { tab: 'voice_lab', title: 'ANIS Voice Core X — 22-Language Test Lab' },
                  { tab: 'geointel_suite', title: 'Geointelligence Suite — Watershed, Community & Forecast Accuracy' },
                  { tab: 'monsoon_lab', title: 'Monsoon What-If Simulation Lab' },
                  { tab: 'comparison_lab', title: 'District Comparison Lab — compare flood and landslide risk' },
                  { tab: 'satellite_shield', title: 'Satellite Shield — analytics and satellite sources' },
                  { tab: 'offline_sync', title: 'Offline Datasets & Speech Model Manager' },
                  { tab: 'knowledge_centre', title: '22 Indian Languages & Preparedness Centre' },
                  { tab: 'reports_health', title: 'Reports & System Health — data status and map capture' },
                  { tab: 'command', title: 'Command Centre — live district map and telemetry' },
                ] as Array<{ tab: WorkspaceTab; title: string }>
              )
                .filter((item) => !searchQuery || item.title.toLowerCase().includes(searchQuery.toLowerCase()))
                .map((item) => (
                  <button
                    key={item.tab}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.tab);
                      setSearchOpen(false);
                    }}
                    className="w-full text-left px-2.5 py-2 bg-[#030712] border border-slate-800 hover:border-cyan-400/50 text-cyan-200 cursor-pointer"
                  >
                    Module: {item.title}
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


