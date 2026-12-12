import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Compass,
  FileSearch,
  History,
  Layers,
  MapPin,
  MessageSquarePlus,
  Mountain,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { apiClient } from '../services/apiClient.ts';
import type {
  CommunityObservationReport,
  DistrictMetadata,
  DistrictSnapshot,
  ForecastAccuracySummary,
  HistoricalMonsoonEvent,
  RiskAssessment,
} from '../../shared/types.ts';
import { formatIstTime } from '../utils/riskStyles.ts';

interface GeointelligenceSuitePanelProps {
  districts: DistrictMetadata[];
  snapshot: DistrictSnapshot | null;
  activeRisk: RiskAssessment | null;
  isSimulationActive: boolean;
  onSelectDistrict: (id: string) => void;
}

type SuiteSubTab =
  | 'watershed'
  | 'community'
  | 'historical'
  | 'accuracy'
  | 'facilities';

export const GeointelligenceSuitePanel: React.FC<GeointelligenceSuitePanelProps> = ({
  districts,
  snapshot,
  activeRisk,
  isSimulationActive,
  onSelectDistrict,
}) => {
  const [subTab, setSubTab] = useState<SuiteSubTab>('watershed');

  // Watershed & DEM Cross-Section state
  const [watershed, setWatershed] = useState<Awaited<ReturnType<typeof apiClient.getWatershedAnalysis>> | null>(null);
  const [crossDistrictB, setCrossDistrictB] = useState<string>('haflong');
  const [crossSection, setCrossSection] = useState<Awaited<ReturnType<typeof apiClient.getTerrainCrossSection>> | null>(null);
  const [wsLoading, setWsLoading] = useState(false);

  // Community Reports & Moderation Queue
  const [reports, setReports] = useState<CommunityObservationReport[]>([]);
  const [reportPolicy, setReportPolicy] = useState('');
  const [repType, setRepType] = useState<CommunityObservationReport['reportType']>('WATER_LEVEL');
  const [repDesc, setRepDesc] = useState('');
  const [repWaterCm, setRepWaterCm] = useState('');
  const [repLocationNote, setRepLocationNote] = useState('');
  const [repConsent, setRepConsent] = useState(false);
  const [repAlias, setRepAlias] = useState('');
  const [repSubmitting, setRepSubmitting] = useState(false);
  const [repMsg, setRepMsg] = useState<string | null>(null);

  // Historical Replay
  const [histEvents, setHistEvents] = useState<HistoricalMonsoonEvent[]>([]);
  const [histDisclaimer, setHistDisclaimer] = useState('');

  // Forecast Accuracy Lab
  const [accuracy, setAccuracy] = useState<ForecastAccuracySummary | null>(null);
  const [accLoading, setAccLoading] = useState(false);

  // Critical Facilities & Audit Logs
  const [facilities, setFacilities] = useState<Awaited<ReturnType<typeof apiClient.getDistrictFacilities>> | null>(null);
  const [auditLogs, setAuditLogs] = useState<Array<{
    id: number;
    actor: string;
    action: string;
    target: string;
    detail: string;
    created_at_utc: string;
  }>>([]);

  const districtId = snapshot?.district.id ?? 'guwahati';

  useEffect(() => {
    setWsLoading(true);
    apiClient
      .getWatershedAnalysis(districtId)
      .then((res) => setWatershed(res))
      .catch(() => setWatershed(null))
      .finally(() => setWsLoading(false));
  }, [districtId]);

  useEffect(() => {
    if (subTab === 'community') {
      void apiClient.getCommunityReports().then((res) => {
        setReports(res.reports);
        setReportPolicy(res.policyNote);
      });
    } else if (subTab === 'historical') {
      void apiClient.getHistoricalEvents().then((res) => {
        setHistEvents(res.events);
        setHistDisclaimer(res.disclaimer);
      });
    } else if (subTab === 'accuracy') {
      setAccLoading(true);
      void apiClient
        .getForecastAccuracy(districtId)
        .then((res) => setAccuracy(res))
        .finally(() => setAccLoading(false));
    } else if (subTab === 'facilities') {
      void apiClient.getDistrictFacilities(districtId).then((res) => setFacilities(res));
      void apiClient.getAuditLogs().then((res) => setAuditLogs(res.logs));
    }
  }, [subTab, districtId]);

  const handleComputeCrossSection = async () => {
    const dA = snapshot?.district;
    const dB = districts.find((d) => d.id === crossDistrictB);
    if (!dA || !dB) return;
    const res = await apiClient.getTerrainCrossSection({
      latA: dA.lat,
      lonA: dA.lon,
      latB: dB.lat,
      lonB: dB.lon,
      points: 11,
    });
    setCrossSection(res);
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (repDesc.trim().length < 6) return;
    setRepSubmitting(true);
    setRepMsg(null);
    try {
      const created = await apiClient.submitCommunityReport({
        districtId,
        reportType: repType,
        description: repDesc.trim(),
        waterLevelCm: repWaterCm.trim() ? Number(repWaterCm) : null,
        locationNote: repLocationNote.trim(),
        locationConsented: repConsent,
        reporterAlias: repAlias.trim() || 'Citizen Observer',
      });
      setReports((prev) => [created, ...prev]);
      setRepDesc('');
      setRepWaterCm('');
      setRepLocationNote('');
      setRepMsg(`Report #${created.id} logged with status UNVERIFIED for moderation review.`);
    } catch (err) {
      setRepMsg(`Submission failed: ${(err as Error).message}`);
    } finally {
      setRepSubmitting(false);
    }
  };

  const handleModerate = async (id: number, status: 'VERIFIED' | 'REJECTED') => {
    await apiClient.moderateCommunityReport(id, status, `Reviewed via Command Desk`);
    setReports((prev) =>
      prev.map((r) => (r.id === id ? { ...r, verificationStatus: status } : r)),
    );
  };

  const renderTransectSvg = (
    points: Array<{ distanceKm: number; elevationM: number }>,
    strokeColor = '#22d3ee',
  ) => {
    if (points.length < 2) return null;
    const w = 520;
    const h = 130;
    const pad = 18;
    const minE = Math.min(...points.map((p) => p.elevationM));
    const maxE = Math.max(...points.map((p) => p.elevationM));
    const rangeE = Math.max(10, maxE - minE);
    const maxD = Math.max(1, points[points.length - 1].distanceKm);

    const coords = points.map((p) => {
      const x = pad + (p.distanceKm / maxD) * (w - pad * 2);
      const y = h - pad - ((p.elevationM - minE) / rangeE) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });

    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-36 bg-[#030712] border border-slate-800">
        <polyline
          fill="none"
          stroke={strokeColor}
          strokeWidth="2"
          points={coords.join(' ')}
        />
        <text x={pad} y={14} fill="#94a3b8" fontSize="10" fontFamily="monospace">
          Max {maxE.toFixed(0)} m · Min {minE.toFixed(0)} m · Span {maxD.toFixed(1)} km
        </text>
      </svg>
    );
  };

  return (
    <div className="h-full overflow-y-auto hud-scroll space-y-3 pr-1">
      {/* Navigation Strip */}
      <div className="hud-panel p-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-sm font-bold text-cyan-200 flex items-center gap-2">
            <Compass className="w-4 h-4 text-cyan-400" />
            GEOINTELLIGENCE ECOSYSTEM SUITE — {snapshot?.district.name ?? districtId}
          </h2>
          <p className="text-[11px] text-slate-400">
            DEM watershed profile, flood extent provenance separation, community moderation, Assam historical replay, and honest forecast accuracy verification.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'watershed', label: 'Watershed & DEM', icon: Mountain },
              { id: 'community', label: 'Community Reports', icon: MessageSquarePlus },
              { id: 'historical', label: 'Historical Replay', icon: History },
              { id: 'accuracy', label: 'Forecast Accuracy', icon: TrendingUp },
              { id: 'facilities', label: 'Facilities & Audit', icon: FileSearch },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border cursor-pointer ${
                  subTab === t.id
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                    : 'bg-[#0b1625] border-slate-800 text-slate-300 hover:text-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 1. Watershed & Flood/Landslide Provenance */}
      {subTab === 'watershed' && (
        <div className="space-y-3">
          {/* Flood Extent Provenance Separation Banner (Phase 7.3) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="hud-panel p-3 space-y-1 border-emerald-500/30">
              <div className="text-[10px] font-telemetry text-emerald-300">
                1. OBSERVED EXTENT / GAUGE STATUS
              </div>
              <div className="text-xs font-medium text-slate-100">
                {snapshot?.flood.officialGaugeStatus ?? 'Physical CWC river gauge API not connected'}
              </div>
              <p className="text-[11px] text-slate-400">
                Observed floodwater boundaries require Sentinel-1 SAR / NRSC Bhuvan pass acquisition or official CWC telemetry.
              </p>
            </div>
            <div className="hud-panel p-3 space-y-1 border-cyan-500/30">
              <div className="text-[10px] font-telemetry text-cyan-300">
                2. MODELLED HYDROLOGICAL PROXY
              </div>
              <div className="text-xs font-medium text-slate-100">
                Flood Score {snapshot?.risk.floodHazardScore.toFixed(1) ?? '--'}/100 · Discharge{' '}
                {snapshot?.flood.modelledDischargeM3s !== null && snapshot?.flood.modelledDischargeM3s !== undefined
                  ? `${snapshot.flood.modelledDischargeM3s.toFixed(0)} m³/s (GloFAS)`
                  : 'Unavailable'}
              </div>
              <p className="text-[11px] text-slate-400">
                Derived from Open-Meteo precipitation + GloFAS discharge + Copernicus 90m DEM relief.
              </p>
            </div>
            <div className="hud-panel p-3 space-y-1 border-amber-500/30">
              <div className="text-[10px] font-telemetry text-amber-300">
                3. HYPOTHETICAL SIMULATED SCENARIO
              </div>
              <div className="text-xs font-medium text-slate-100">
                {isSimulationActive && activeRisk
                  ? `ACTIVE: ${activeRisk.overallRiskScore.toFixed(1)}/100 (${activeRisk.alertLevel})`
                  : 'Inactive (Baseline Telemetry View)'}
              </div>
              <p className="text-[11px] text-slate-400">
                What-if projections in Monsoon Lab are strictly clearly marked synthetic stress-tests.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-7 hud-panel p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-xs font-semibold text-cyan-200 flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-cyan-400" />
                  <span>Copernicus 90m DEM Watershed &amp; Transect Profile</span>
                </h3>
                {wsLoading && <span className="text-[11px] font-telemetry text-cyan-300">Querying DEM...</span>}
              </div>

              {watershed && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="bg-[#0b1625] border border-slate-800 p-2">
                      <div className="text-[10px] text-slate-400">Center Elevation</div>
                      <div className="font-telemetry text-sm text-slate-100">{watershed.centerElevationM} m</div>
                    </div>
                    <div className="bg-[#0b1625] border border-slate-800 p-2">
                      <div className="text-[10px] text-slate-400">16km Relief</div>
                      <div className="font-telemetry text-sm text-slate-100">{watershed.localReliefM} m</div>
                    </div>
                    <div className="bg-[#0b1625] border border-slate-800 p-2">
                      <div className="text-[10px] text-slate-400">Drainage Gradient</div>
                      <div className="font-telemetry text-sm text-slate-100">{watershed.meanDrainageGradientDeg}°</div>
                    </div>
                    <div className="bg-[#0b1625] border border-slate-800 p-2">
                      <div className="text-[10px] text-slate-400">Wetness Index Proxy</div>
                      <div className="font-telemetry text-sm text-cyan-200">{watershed.topographicWetnessProxy}</div>
                    </div>
                  </div>

                  <div className="text-[11px] font-telemetry text-slate-300 flex flex-wrap gap-3">
                    <span>Class: {watershed.catchmentDrainageClass}</span>
                    <span>Dominant Downslope Flow: {watershed.flowDirectionCardinal}</span>
                  </div>

                  {renderTransectSvg(watershed.transectWestToEast, '#22d3ee')}

                  <div className="text-[10px] text-slate-400 space-y-0.5">
                    <div>Source: {watershed.demSource}</div>
                    {watershed.limitations.map((l, i) => (
                      <div key={i}>• {l}</div>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Two-District Elevation Cross-Section Inspector */}
            <div className="lg:col-span-5 hud-panel p-4 space-y-3">
              <h3 className="font-display text-xs font-semibold text-cyan-200">
                Inter-District Terrain Cross-Section
              </h3>
              <p className="text-[11px] text-slate-400">
                Sample 11 elevation points between {snapshot?.district.name ?? districtId} and a second Assam corridor station.
              </p>

              <div className="flex items-center gap-2">
                <select
                  value={crossDistrictB}
                  onChange={(e) => setCrossDistrictB(e.target.value)}
                  className="flex-1 bg-[#0b1625] border border-slate-700 px-2 py-1.5 text-xs text-slate-100"
                >
                  {districts.map((d) => (
                    <option key={d.id} value={d.id}>
                      To: {d.name} ({d.districtName})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void handleComputeCrossSection()}
                  className="px-3 py-1.5 text-xs font-medium bg-cyan-500/20 border border-cyan-400/50 text-cyan-100 cursor-pointer"
                >
                  Sample DEM
                </button>
              </div>

              {crossSection ? (
                <div className="space-y-2">
                  {renderTransectSvg(crossSection.points, '#fbbf24')}
                  <div className="text-[10px] font-telemetry text-slate-400">
                    Straight-line span: {crossSection.totalDistanceKm} km · {crossSection.source}
                  </div>
                </div>
              ) : (
                <div className="p-4 bg-[#0b1625] border border-slate-800 text-[11px] text-slate-400">
                  Click &quot;Sample DEM&quot; to plot Copernicus elevation profile across the Brahmaputra/Barak corridor.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. Community Reports & UNVERIFIED Moderation Queue */}
      {subTab === 'community' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <form onSubmit={handleSubmitReport} className="lg:col-span-5 hud-panel p-4 space-y-2.5">
            <h3 className="font-display text-xs font-semibold text-cyan-200">
              Submit Field Observation ({snapshot?.district.name ?? districtId})
            </h3>
            <p className="text-[11px] text-amber-200/90">
              {reportPolicy || 'All submissions enter as UNVERIFIED and are never treated as official ASDMA/IMD alerts.'}
            </p>

            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] font-telemetry text-slate-300 space-y-1">
                <span>Report Type</span>
                <select
                  value={repType}
                  onChange={(e) => setRepType(e.target.value as CommunityObservationReport['reportType'])}
                  className="w-full bg-[#0b1625] border border-slate-700 px-2 py-1.5 text-xs text-slate-100"
                >
                  <option value="WATER_LEVEL">Flood / Water Level</option>
                  <option value="LANDSLIDE_SIGN">Slope Crack / Landslide Sign</option>
                  <option value="ROAD_BLOCKED">Road / Culvert Blocked</option>
                  <option value="SHELTER_UPDATE">Relief Shelter Note</option>
                  <option value="GENERAL">General Observation</option>
                </select>
              </label>

              <label className="text-[11px] font-telemetry text-slate-300 space-y-1">
                <span>Estimated Water Depth (cm)</span>
                <input
                  type="number"
                  min={0}
                  max={2000}
                  value={repWaterCm}
                  onChange={(e) => setRepWaterCm(e.target.value)}
                  placeholder="Optional"
                  className="w-full bg-[#0b1625] border border-slate-700 px-2 py-1.5 text-xs text-slate-100"
                />
              </label>
            </div>

            <textarea
              value={repDesc}
              onChange={(e) => setRepDesc(e.target.value)}
              rows={3}
              required
              minLength={6}
              maxLength={600}
              placeholder="Describe local observation honestly (e.g., water overtopping ward drain near school)..."
              className="w-full bg-[#030712] border border-slate-700 p-2 text-xs text-slate-100"
            />

            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={repAlias}
                onChange={(e) => setRepAlias(e.target.value)}
                maxLength={48}
                placeholder="Observer Alias (optional)"
                className="bg-[#0b1625] border border-slate-700 px-2 py-1.5 text-xs text-slate-100"
              />
              <input
                type="text"
                value={repLocationNote}
                onChange={(e) => setRepLocationNote(e.target.value)}
                maxLength={160}
                placeholder="Locality / Ward landmark"
                className="bg-[#0b1625] border border-slate-700 px-2 py-1.5 text-xs text-slate-100"
              />
            </div>

            <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={repConsent}
                onChange={(e) => setRepConsent(e.target.checked)}
              />
              <span>I consent to publish the locality note above publicly in this moderation queue.</span>
            </label>

            <button
              type="submit"
              disabled={repSubmitting || repDesc.trim().length < 6}
              className="w-full py-2 text-xs font-medium bg-cyan-500/20 border border-cyan-400/50 text-cyan-100 hover:bg-cyan-500/30 cursor-pointer disabled:opacity-45"
            >
              {repSubmitting ? 'Submitting...' : 'Submit as UNVERIFIED Report'}
            </button>

            {repMsg && (
              <div className="p-2 bg-[#0b1625] border border-cyan-500/30 text-[11px] text-cyan-200">
                {repMsg}
              </div>
            )}
          </form>

          <div className="lg:col-span-7 hud-panel p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-xs font-semibold text-cyan-200">
                Community Moderation Queue ({reports.length})
              </h3>
              <span className="text-[10px] font-telemetry text-slate-400">
                UNVERIFIED BY DEFAULT
              </span>
            </div>

            {reports.length === 0 ? (
              <div className="p-4 bg-[#0b1625] border border-slate-800 text-xs text-slate-400">
                No community observations submitted yet. Submit a local field observation on the left to test the UNVERIFIED moderation workflow.
              </div>
            ) : (
              <div className="space-y-2 max-h-[380px] overflow-y-auto hud-scroll">
                {reports.map((r) => (
                  <div key={r.id} className="p-3 bg-[#0b1625] border border-slate-800 space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-telemetry">
                      <span
                        className={`px-1.5 py-0.5 border ${
                          r.verificationStatus === 'VERIFIED'
                            ? 'border-emerald-400/50 text-emerald-300 bg-emerald-950/30'
                            : r.verificationStatus === 'REJECTED'
                              ? 'border-rose-400/50 text-rose-300 bg-rose-950/30'
                              : 'border-amber-400/50 text-amber-300 bg-amber-950/30'
                        }`}
                      >
                        {r.verificationStatus} · {r.reportType}
                      </span>
                      <span className="text-slate-400">
                        {r.districtName} · {formatIstTime(r.submittedAtUtc)}
                      </span>
                    </div>
                    <p className="text-slate-100">{r.description}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-telemetry text-slate-400">
                      <span>
                        By {r.reporterAlias} · {r.locationNote}
                        {r.waterLevelCm !== null ? ` · Depth ~${r.waterLevelCm} cm` : ''}
                      </span>
                      {r.verificationStatus === 'UNVERIFIED' && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleModerate(r.id, 'VERIFIED')}
                            className="text-emerald-300 hover:underline cursor-pointer"
                          >
                            Mark Verified
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleModerate(r.id, 'REJECTED')}
                            className="text-rose-300 hover:underline cursor-pointer"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. Historical Disaster Replay */}
      {subTab === 'historical' && (
        <div className="hud-panel p-4 space-y-3">
          <div>
            <h3 className="font-display text-xs font-semibold text-cyan-200">
              Documented Assam Monsoon &amp; Landslide Archive (2012–2024)
            </h3>
            <p className="text-[11px] text-slate-400">{histDisclaimer}</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {histEvents.map((ev) => (
              <div key={ev.id} className="p-3 bg-[#0b1625] border border-slate-800 space-y-2 text-xs">
                <div className="flex items-center justify-between text-[10px] font-telemetry text-cyan-300">
                  <span>{ev.dateRange} · {ev.basin} Basin</span>
                  <span>YEAR {ev.year}</span>
                </div>
                <div className="font-display text-xs text-slate-100">{ev.title}</div>
                <p className="text-[11px] text-slate-300 leading-relaxed">{ev.summary}</p>
                <div className="p-2 bg-[#030712] border border-slate-800 text-[11px] text-amber-200/90">
                  {ev.documentedPeakNote}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[10px] text-slate-400">{ev.sourceAttribution}</span>
                  <div className="flex flex-wrap gap-1">
                    {ev.affectedDistrictIds.slice(0, 3).map((dId) => (
                      <button
                        key={dId}
                        type="button"
                        onClick={() => onSelectDistrict(dId)}
                        className="px-1.5 py-0.5 text-[10px] font-telemetry bg-cyan-500/15 border border-cyan-500/35 text-cyan-200 cursor-pointer"
                      >
                        Focus {dId}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. Forecast Accuracy Lab */}
      {subTab === 'accuracy' && (
        <div className="hud-panel p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-xs font-semibold text-cyan-200">
                Forecast &amp; Reanalysis Verification Lab — {snapshot?.district.name ?? districtId}
              </h3>
              <p className="text-[11px] text-slate-400">
                Computes MAE, RMSE, Bias, Pearson r, POD, and FAR only when &gt;= 5 matched precipitation observation pairs exist.
              </p>
            </div>
            {accLoading && <span className="text-xs font-telemetry text-cyan-300">Computing...</span>}
          </div>

          {accuracy && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-xs">
                {[
                  { label: 'Matched Days', val: String(accuracy.samplePairsCount) },
                  { label: 'MAE (mm)', val: accuracy.maeMm !== null ? accuracy.maeMm.toFixed(2) : 'N/A' },
                  { label: 'RMSE (mm)', val: accuracy.rmseMm !== null ? accuracy.rmseMm.toFixed(2) : 'N/A' },
                  { label: 'Bias (mm)', val: accuracy.biasMm !== null ? accuracy.biasMm.toFixed(2) : 'N/A' },
                  { label: 'Corr (r)', val: accuracy.correlationR !== null ? accuracy.correlationR.toFixed(3) : 'N/A' },
                  { label: 'POD (%)', val: accuracy.detectionRatePct !== null ? `${accuracy.detectionRatePct}%` : 'N/A' },
                  { label: 'FAR (%)', val: accuracy.falseAlarmRatePct !== null ? `${accuracy.falseAlarmRatePct}%` : 'N/A' },
                ].map((m) => (
                  <div key={m.label} className="bg-[#0b1625] border border-slate-800 p-2.5">
                    <div className="text-[10px] text-slate-400">{m.label}</div>
                    <div className="font-telemetry text-sm text-slate-100 mt-0.5">{m.val}</div>
                  </div>
                ))}
              </div>

              <div
                className={`p-3 border text-xs flex items-start gap-2 ${
                  accuracy.adequateMatchedData
                    ? 'bg-emerald-950/25 border-emerald-500/35 text-emerald-200'
                    : 'bg-amber-950/30 border-amber-500/40 text-amber-200'
                }`}
              >
                {accuracy.adequateMatchedData ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <div>
                  <div>{accuracy.explanation}</div>
                  <div className="text-[10px] font-telemetry mt-1 opacity-80">
                    Missing observation pairs: {accuracy.missingObservationPct}% · Model: {accuracy.modelVersion}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* 5. Critical Facilities Proximity & Audit Log */}
      {subTab === 'facilities' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-6 hud-panel p-4 space-y-2.5">
            <h3 className="font-display text-xs font-semibold text-cyan-200 flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-cyan-400" />
              <span>Nearest DDMA Command Nodes (Haversine)</span>
            </h3>
            {facilities && (
              <>
                <p className="text-[11px] text-amber-200/90 flex items-start gap-1.5">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{facilities.disclaimer}</span>
                </p>
                <div className="space-y-2">
                  {facilities.nearbyCommandNodes.map((node) => (
                    <div key={node.districtId} className="p-2.5 bg-[#0b1625] border border-slate-800 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-slate-100">{node.name}</span>
                        <span className="font-telemetry text-cyan-300">{node.distanceKm} km</span>
                      </div>
                      <div className="text-[10px] font-telemetry text-slate-400">
                        Status: {node.operationalStatus} · {node.verificationNote}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="lg:col-span-6 hud-panel p-4 space-y-2.5">
            <h3 className="font-display text-xs font-semibold text-cyan-200">
              System &amp; Voice Audit Trail ({auditLogs.length})
            </h3>
            <div className="space-y-1.5 max-h-[320px] overflow-y-auto hud-scroll text-[11px] font-telemetry">
              {auditLogs.length === 0 ? (
                <div className="text-slate-400">No audit entries recorded yet.</div>
              ) : (
                auditLogs.map((log) => (
                  <div key={log.id} className="p-2 bg-[#0b1625] border border-slate-800 flex items-center justify-between gap-2">
                    <div className="truncate">
                      <span className="text-cyan-300">[{log.action}]</span>{' '}
                      <span className="text-slate-200">{log.target}</span>{' '}
                      <span className="text-slate-400">· {log.detail}</span>
                    </div>
                    <span className="text-slate-500 shrink-0">{formatIstTime(log.created_at_utc)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
