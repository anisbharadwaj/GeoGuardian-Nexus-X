import React, { useEffect, useState } from 'react';
import { Cpu, Download, HardDrive, RefreshCw, Trash2, Wifi, WifiOff } from 'lucide-react';
import type {
  DistrictMetadata,
  HardwareProfileInfo,
  HardwareProfileMode,
  LocalModelInventoryItem,
  OfflineDatasetPackage,
} from '../../shared/types.ts';
import { apiClient } from '../services/apiClient.ts';
import { detectHardwareProfile, getStorageQuotaMb } from '../services/hardwareService.ts';
import {
  loadLocalOfflinePackages,
  removeLocalOfflinePackage,
  saveLocalOfflinePackage,
} from '../services/offlineEngine.ts';
import { formatIstTime } from '../utils/riskStyles.ts';

interface OfflineAndSyncPanelProps {
  districts: DistrictMetadata[];
  isOnline: boolean;
  hardwareMode: HardwareProfileMode;
  onChangeHardwareMode: (mode: HardwareProfileMode) => void;
  onOfflineInventoryChanged: (ids: string[]) => void;
}

export const OfflineAndSyncPanel: React.FC<OfflineAndSyncPanelProps> = ({
  districts,
  isOnline,
  hardwareMode,
  onChangeHardwareMode,
  onOfflineInventoryChanged,
}) => {
  const [localPackages, setLocalPackages] = useState<Record<string, OfflineDatasetPackage>>({});
  const [busyDistrict, setBusyDistrict] = useState<string | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [hwInfo, setHwInfo] = useState<HardwareProfileInfo>(() => detectHardwareProfile());
  const [modelInventory, setModelInventory] = useState<LocalModelInventoryItem[]>([]);
  const [modelGuidance, setModelGuidance] = useState('');

  useEffect(() => {
    const map = loadLocalOfflinePackages();
    setLocalPackages(map);
    onOfflineInventoryChanged(Object.keys(map));

    getStorageQuotaMb().then((quotaMb) => {
      setHwInfo((prev) => ({ ...prev, storageQuotaMb: quotaMb }));
    });
    void apiClient
      .getLocalModelInventory()
      .then((res) => {
        setModelInventory(res.models);
        setModelGuidance(res.hardwareGuidance);
      })
      .catch(() => undefined);
  }, []);

  const handleDownloadDistrict = async (districtId: string) => {
    setBusyDistrict(districtId);
    setStatusMessage(null);
    try {
      const pkg = await apiClient.downloadOfflineDataset(districtId);
      saveLocalOfflinePackage(pkg);
      const updated = loadLocalOfflinePackages();
      setLocalPackages(updated);
      onOfflineInventoryChanged(Object.keys(updated));
      setStatusMessage(
        `Saved ${pkg.districtName} (${(pkg.sizeBytes / 1024).toFixed(1)} KB) for offline field inspection.`,
      );
    } catch (err) {
      setStatusMessage(`Download failed: ${(err as Error).message}`);
    } finally {
      setBusyDistrict(null);
    }
  };

  const handleDeleteDistrict = async (districtId: string) => {
    setBusyDistrict(districtId);
    try {
      if (isOnline) {
        await apiClient.deleteOfflineDataset(districtId).catch(() => undefined);
      }
      removeLocalOfflinePackage(districtId);
      const updated = loadLocalOfflinePackages();
      setLocalPackages(updated);
      onOfflineInventoryChanged(Object.keys(updated));
      setStatusMessage(`Removed cached package for ${districtId}.`);
    } finally {
      setBusyDistrict(null);
    }
  };

  const handleRunSync = async () => {
    setSyncBusy(true);
    setStatusMessage(null);
    try {
      const res = await apiClient.runSync();
      // Refresh local copies for any synced district
      for (const id of res.refreshedDistricts) {
        const pkg = await apiClient.downloadOfflineDataset(id);
        saveLocalOfflinePackage(pkg);
      }
      const updated = loadLocalOfflinePackages();
      setLocalPackages(updated);
      onOfflineInventoryChanged(Object.keys(updated));
      setStatusMessage(
        `Sync complete (${formatIstTime(res.syncedAtUtc)}): refreshed ${res.refreshedDistricts.length} offline district packages.`,
      );
    } catch (err) {
      setStatusMessage(`Sync error: ${(err as Error).message}`);
    } finally {
      setSyncBusy(false);
    }
  };

  const savedKeys = Object.keys(localPackages);
  const totalBytes = Object.values(localPackages).reduce((s, p) => s + p.sizeBytes, 0);

  return (
    <div className="h-full overflow-y-auto hud-scroll space-y-3 pr-1">
      {/* Header Status + Sync Button */}
      <section className="hud-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-sm font-bold text-cyan-200 flex items-center gap-2">
            <HardDrive className="w-4 h-4" />
            <span>OFFLINE DATASETS, HARDWARE PROFILE &amp; SYNC MANAGER</span>
          </h2>
          <p className="text-xs text-slate-400">
            Download Assam district snapshots (Open-Meteo weather/flood cache + Copernicus DEM metadata + verified emergency contacts) for zero-network operation.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-telemetry border ${
              isOnline
                ? 'border-emerald-500/40 text-emerald-300 bg-emerald-950/25'
                : 'border-amber-500/50 text-amber-300 bg-amber-950/25'
            }`}
          >
            {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            <span>{isOnline ? 'ONLINE' : 'OFFLINE MODE'}</span>
          </span>

          <button
            type="button"
            onClick={handleRunSync}
            disabled={!isOnline || syncBusy || savedKeys.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-telemetry bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 hover:bg-cyan-500/30 disabled:opacity-45 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncBusy ? 'animate-spin' : ''}`} />
            <span>Sync Saved Packages</span>
          </button>
        </div>
      </section>

      {statusMessage && (
        <div className="hud-panel p-3 text-xs font-telemetry text-cyan-200 border-cyan-500/40">
          {statusMessage}
        </div>
      )}

      {/* Hardware Capability Profiler */}
      <section className="hud-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-display text-cyan-200 flex items-center gap-1.5">
            <Cpu className="w-4 h-4" />
            <span>HARDWARE RESOURCE PROFILER</span>
          </div>
          <span className="text-[11px] font-telemetry text-slate-400">
            Recommended: {hwInfo.recommendedMode}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-2 text-xs">
          <div className="bg-[#0b1625] border border-slate-800 p-2.5">
            <div className="text-[10px] text-slate-400">CPU Logical Cores</div>
            <div className="font-telemetry text-sm text-slate-100">{hwInfo.cpuCores}</div>
          </div>
          <div className="bg-[#0b1625] border border-slate-800 p-2.5">
            <div className="text-[10px] text-slate-400">Device Memory</div>
            <div className="font-telemetry text-sm text-slate-100">
              {hwInfo.deviceMemoryGb !== null ? `${hwInfo.deviceMemoryGb} GB` : 'Browser Restricted'}
            </div>
          </div>
          <div className="bg-[#0b1625] border border-slate-800 p-2.5">
            <div className="text-[10px] text-slate-400">WebGL Renderer</div>
            <div className="font-telemetry text-[11px] text-slate-200 truncate" title={hwInfo.webglRenderer}>
              {hwInfo.webglSupported ? hwInfo.webglRenderer : 'Unavailable (2D Active)'}
            </div>
          </div>
          <div className="bg-[#0b1625] border border-slate-800 p-2.5">
            <div className="text-[10px] text-slate-400">Browser Storage Quota</div>
            <div className="font-telemetry text-sm text-slate-100">
              {hwInfo.storageQuotaMb !== null ? `${hwInfo.storageQuotaMb} MB` : 'Checking...'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-slate-300">{hwInfo.rationale}</p>
          <div className="flex items-center gap-1.5">
            {(
              [
                { mode: 'LOW_RESOURCE', label: 'Low Resource (2D/Light)' },
                { mode: 'BALANCED', label: 'Balanced' },
                { mode: 'HIGH_PERFORMANCE', label: 'High Performance (Full 3D)' },
              ] as Array<{ mode: HardwareProfileMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.mode}
                type="button"
                onClick={() => onChangeHardwareMode(opt.mode)}
                className={`px-2.5 py-1 text-[11px] font-telemetry border cursor-pointer ${
                  hardwareMode === opt.mode
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                    : 'bg-[#0b1625] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* District Offline Cache Inventory */}
      <section className="hud-panel p-4 space-y-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-display text-cyan-200">DISTRICT OFFLINE PACKAGES</span>
          <span className="font-telemetry text-slate-400">
            Saved: {savedKeys.length}/{districts.length} · Local Usage: {(totalBytes / 1024).toFixed(1)} KB
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {districts.map((dist) => {
            const cached = localPackages[dist.id];
            const busy = busyDistrict === dist.id;
            return (
              <div
                key={dist.id}
                className="bg-[#0b1625] border border-slate-800 p-3 flex flex-col justify-between gap-2"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-100">
                      {dist.name} ({dist.districtName})
                    </span>
                    <span className="text-[10px] font-telemetry text-slate-400">{dist.basin}</span>
                  </div>
                  {cached ? (
                    <div className="mt-1 space-y-0.5 text-[10px] font-telemetry text-emerald-300">
                      <div>Cached ({(cached.sizeBytes / 1024).toFixed(1)} KB)</div>
                      <div className="text-slate-400">
                        Captured: {formatIstTime(cached.originalDataTimestampUtc)}
                      </div>
                    </div>
                  ) : (
                    <div className="mt-1 text-[10px] font-telemetry text-slate-500">
                      Not cached offline yet (~12 KB)
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleDownloadDistrict(dist.id)}
                    disabled={busy || !isOnline}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-telemetry bg-cyan-500/15 border border-cyan-400/40 text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-45 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>{busy ? 'Saving...' : cached ? 'Update Cache' : 'Save Offline'}</span>
                  </button>
                  {cached && (
                    <button
                      type="button"
                      onClick={() => handleDeleteDistrict(dist.id)}
                      disabled={busy}
                      aria-label={`Delete offline cache for ${dist.name}`}
                      className="p-1.5 border border-rose-500/40 text-rose-300 hover:bg-rose-950/40 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Local & Cloud AI Speech Model Manager */}
      <section className="hud-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-display text-cyan-200">
            LOCAL &amp; CLOUD VOICE MODEL REGISTRY
          </div>
          <span className="text-[10px] font-telemetry text-slate-400">
            Honest runtime &amp; weight status (no fake local weights)
          </span>
        </div>
        {modelGuidance && <p className="text-[11px] text-slate-300">{modelGuidance}</p>}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {modelInventory.map((m) => (
            <div key={m.id} className="bg-[#0b1625] border border-slate-800 p-3 space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-100">
                  {m.name} ({m.task})
                </span>
                <span
                  className={`text-[10px] font-telemetry px-1.5 py-0.5 border ${
                    m.installedOnServer
                      ? 'border-emerald-400/50 text-emerald-300 bg-emerald-950/30'
                      : 'border-slate-700 text-slate-400'
                  }`}
                >
                  {m.installedOnServer ? 'READY' : 'NOT INSTALLED'}
                </span>
              </div>
              <div className="text-[10px] font-telemetry text-cyan-300">
                {m.sizeLabel} · Min RAM: {m.minRamGb} GB · License: {m.license}
              </div>
              <div className="text-[11px] text-slate-300">Languages: {m.supportedLanguages}</div>
              <div className="text-[10px] text-slate-400">{m.installInstructions}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};

