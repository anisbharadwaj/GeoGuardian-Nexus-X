import React, { useState } from 'react';
import { Camera, Download, FileText } from 'lucide-react';
import { jsPDF } from 'jspdf';
import type {
  AdvisorOutput,
  DistrictSnapshot,
  RiskAssessment,
  SystemDataHealth,
} from '../../shared/types.ts';
import { apiClient } from '../services/apiClient.ts';
import { formatIstTime } from '../utils/riskStyles.ts';

interface ReportsAndHealthPanelProps {
  snapshot: DistrictSnapshot | null;
  activeRisk: RiskAssessment | null;
  advisory: AdvisorOutput | null;
  dataHealth: SystemDataHealth | null;
  diagnostics: Record<string, unknown> | null;
  onCaptureMapScreenshot: () => string | null;
}

export const ReportsAndHealthPanel: React.FC<ReportsAndHealthPanelProps> = ({
  snapshot,
  activeRisk,
  advisory,
  dataHealth,
  diagnostics,
  onCaptureMapScreenshot,
}) => {
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  const downloadBlob = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportPdf = () => {
    if (!snapshot || !activeRisk) return;
    const doc = new jsPDF();
    doc.setFontSize(15);
    doc.text('GEOGUARDIAN NEXUS X — SITUATION REPORT', 14, 18);
    doc.setFontSize(10);
    doc.text(`District: ${snapshot.district.name} (${snapshot.district.districtName}) | Basin: ${snapshot.district.basin}`, 14, 27);
    doc.text(`Generated: ${formatIstTime(new Date().toISOString())} IST (${new Date().toISOString()})`, 14, 33);
    doc.text(`Classification: ${activeRisk.isSimulation ? 'SIMULATED WHAT-IF SCENARIO' : 'MODELLED DECISION-SUPPORT ESTIMATE'}`, 14, 39);

    doc.setFontSize(12);
    doc.text(`Overall Compound Risk Index: ${activeRisk.overallRiskScore.toFixed(1)} / 100 (${activeRisk.alertLevel})`, 14, 50);
    doc.setFontSize(10);
    doc.text(`Flood Hazard Score: ${activeRisk.floodHazardScore.toFixed(1)} | Landslide Susceptibility: ${activeRisk.landslideSusceptibilityScore.toFixed(1)}`, 14, 57);
    doc.text(`Exposure Score: ${activeRisk.exposureScore.toFixed(1)} | Vulnerability Score: ${activeRisk.vulnerabilityScore.toFixed(1)}`, 14, 63);
    doc.text(`24h Rainfall: ${snapshot.weather.rain24hMm.toFixed(1)} mm | 72h Rainfall: ${snapshot.weather.rain72hMm.toFixed(1)} mm`, 14, 69);
    doc.text(`Modelled River Discharge: ${snapshot.flood.modelledDischargeM3s ?? 'Unavailable'} m3/s | Elevation: ${snapshot.terrain.elevationM} m`, 14, 75);
    doc.text(`Official Gauge Status: ${snapshot.flood.officialGaugeStatus}`, 14, 81);

    doc.setFontSize(11);
    doc.text('English Decision-Support Summary:', 14, 93);
    doc.setFontSize(9.5);
    const summaryLines = doc.splitTextToSize(
      advisory?.english_advisory || activeRisk.recommendedActions.join(' '),
      180,
    );
    doc.text(summaryLines, 14, 99);

    const nextY = 104 + summaryLines.length * 4.5;
    doc.setFontSize(11);
    doc.text('Model Limitations & Official Guidance:', 14, nextY);
    doc.setFontSize(9);
    const limitLines = doc.splitTextToSize(
      [...activeRisk.modelLimitations, 'Emergency Helplines: ERSS 112 | ASDMA State Control Room 1070 / 0361-2237219 | Ambulance 108'].join(' '),
      180,
    );
    doc.text(limitLines, 14, nextY + 6);

    doc.save(`geoguardian-${snapshot.district.id}-situation-report.pdf`);
    setExportStatus('Downloaded PDF situation report.');
  };

  const handleExportCsv = async () => {
    if (!snapshot) return;
    const csv = await apiClient.exportCsv(snapshot.district.id, activeRisk ?? undefined);
    downloadBlob(csv, `geoguardian-${snapshot.district.id}-telemetry.csv`, 'text/csv;charset=utf-8');
    setExportStatus('Downloaded CSV telemetry export.');
  };

  const handleExportGeoJson = async () => {
    if (!snapshot) return;
    const geojson = await apiClient.exportGeoJson(snapshot.district.id, activeRisk ?? undefined);
    downloadBlob(JSON.stringify(geojson, null, 2), `geoguardian-${snapshot.district.id}.geojson`, 'application/geo+json');
    setExportStatus('Downloaded GeoJSON feature export.');
  };

  const handleScreenshot = () => {
    const dataUrl = onCaptureMapScreenshot();
    if (!dataUrl) {
      setExportStatus('Switch to 3D Terrain view to capture a WebGL map snapshot.');
      return;
    }
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `geoguardian-${snapshot?.district.id || 'assam'}-3d-view.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setExportStatus('Exported 3D terrain PNG snapshot.');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 h-full overflow-y-auto hud-scroll pr-1">
      {/* Situation Report & Data Exports */}
      <div className="lg:col-span-6 hud-panel p-4 space-y-4">
        <div>
          <h2 className="font-display text-sm text-cyan-200">
            Nexus Reports &amp; Geospatial Exports
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Generate transparent situation briefings for {snapshot?.district.name || 'selected district'} with full source provenance and limitations.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={!snapshot}
            className="flex items-center justify-center gap-2 px-4 py-2.5 bg-cyan-500/20 border border-cyan-400/60 text-cyan-200 hover:bg-cyan-500/30 text-xs font-medium cursor-pointer disabled:opacity-40"
          >
            <FileText className="w-4 h-4" />
            <span>Download PDF Report</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!snapshot}
            className="flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0b1625] border border-slate-700 text-slate-200 hover:border-cyan-400/50 text-xs font-medium cursor-pointer disabled:opacity-40"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV Telemetry</span>
          </button>

          <button
            type="button"
            onClick={handleExportGeoJson}
            disabled={!snapshot}
            className="flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0b1625] border border-slate-700 text-slate-200 hover:border-cyan-400/50 text-xs font-medium cursor-pointer disabled:opacity-40"
          >
            <Download className="w-4 h-4" />
            <span>Export GeoJSON</span>
          </button>

          <button
            type="button"
            onClick={handleScreenshot}
            className="flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0b1625] border border-slate-700 text-slate-200 hover:border-cyan-400/50 text-xs font-medium cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            <span>Save 3D Map PNG</span>
          </button>
        </div>

        {exportStatus && (
          <div className="p-2.5 bg-emerald-950/40 border border-emerald-500/40 text-xs font-telemetry text-emerald-200">
            {exportStatus}
          </div>
        )}

        {activeRisk && (
          <div className="bg-[#0b1625] border border-slate-800 p-3 space-y-1.5 text-xs">
            <div className="font-display text-xs text-cyan-200">Model Limitations &amp; Missing Data</div>
            <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-300">
              {activeRisk.modelLimitations.map((lim, i) => (
                <li key={i}>{lim}</li>
              ))}
              {activeRisk.missingInformation.map((m, i) => (
                <li key={`m-${i}`} className="text-amber-300">
                  {m}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Data Integrity & System Diagnostics */}
      <div className="lg:col-span-6 hud-panel p-4 space-y-4">
        <h2 className="font-display text-sm text-cyan-200">
          Data Integrity &amp; API Health Monitor
        </h2>

        {dataHealth && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs font-telemetry">
            <div className="bg-[#0b1625] border border-slate-800 p-2.5">
              <div className="text-[10px] text-slate-400">SYSTEM STATUS</div>
              <div className="text-sm text-cyan-300 mt-0.5">{dataHealth.overallStatus}</div>
            </div>
            <div className="bg-[#0b1625] border border-slate-800 p-2.5">
              <div className="text-[10px] text-slate-400">WEATHER API</div>
              <div className="text-sm text-slate-100 mt-0.5">{dataHealth.openMeteoWeatherStatus}</div>
            </div>
            <div className="bg-[#0b1625] border border-slate-800 p-2.5">
              <div className="text-[10px] text-slate-400">FLOOD API</div>
              <div className="text-sm text-slate-100 mt-0.5">{dataHealth.openMeteoFloodStatus}</div>
            </div>
            <div className="bg-[#0b1625] border border-slate-800 p-2.5">
              <div className="text-[10px] text-slate-400">ELEVATION DEM</div>
              <div className="text-sm text-slate-100 mt-0.5">{dataHealth.openMeteoElevationStatus}</div>
            </div>
            <div className="bg-[#0b1625] border border-slate-800 p-2.5">
              <div className="text-[10px] text-slate-400">GEMINI AI</div>
              <div className="text-sm text-slate-100 mt-0.5">
                {dataHealth.geminiConfigured ? dataHealth.geminiModel : 'Rule-Based Fallback'}
              </div>
            </div>
            <div className="bg-[#0b1625] border border-slate-800 p-2.5">
              <div className="text-[10px] text-slate-400">SQLITE CACHE</div>
              <div className="text-sm text-slate-100 mt-0.5">{dataHealth.cacheEntriesCount} entries</div>
            </div>
          </div>
        )}

        <div className="bg-[#0b1625] border border-slate-800 p-3 space-y-2">
          <div className="text-xs font-display text-cyan-200">Recent System Event Log</div>
          <div className="max-h-44 overflow-y-auto hud-scroll space-y-1 font-telemetry text-[11px]">
            {Array.isArray(diagnostics?.recentEvents) && diagnostics.recentEvents.length > 0 ? (
              (diagnostics.recentEvents as Array<{
                id: number;
                level: string;
                component: string;
                message: string;
                created_at_utc: string;
              }>).map((ev) => (
                <div key={ev.id} className="border-b border-slate-800/70 pb-1 text-slate-300">
                  <span className="text-amber-300">[{ev.level}]</span> {ev.component}: {ev.message}
                </div>
              ))
            ) : (
              <div className="text-slate-400">All upstream pipelines operating within normal parameters; zero recent fallback events logged.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
