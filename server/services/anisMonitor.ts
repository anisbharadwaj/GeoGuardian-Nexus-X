import { ASSAM_DISTRICTS, DISTRICT_MAP } from '../data/assamDistricts.ts';
import {
  countAnisMonitorEvents,
  insertAnisMonitorEvent,
  listAnisMonitorEvents,
  logSystemEvent,
} from '../db.ts';
import {
  getFloodTelemetry,
  getTerrainTelemetry,
  getWeatherTelemetry,
} from './hydrologyService.ts';
import { assessFromTelemetry } from './riskEngine.ts';
import type {
  AlertLevel,
  AnisMonitorEvent,
  AnisMonitorStatus,
  DistrictSnapshot,
} from '../../shared/types.ts';

interface DistrictBaseline {
  overallScore: number;
  alertLevel: AlertLevel;
  rain24hMm: number;
  dischargeM3s: number | null;
  weatherStatus: string;
  lastEventAtMs: number;
}

let scanIntervalMs = 5 * 60 * 1000;
const EVENT_COOLDOWN_MS = 15 * 60 * 1000;
let quietHoursEnabled = false;
let quietStartHourIst = 22;
let quietEndHourIst = 6;

const baselineMap = new Map<string, DistrictBaseline>();
let lastScanUtc: string | null = null;
let lastScanDistrictsChecked = 0;
let monitorTimer: NodeJS.Timeout | null = null;

function isWithinQuietHoursIst(): boolean {
  if (!quietHoursEnabled) return false;
  // IST is UTC+05:30
  const now = new Date();
  const istMinutes = (now.getUTCHours() * 60 + now.getUTCMinutes() + 330) % (24 * 60);
  const istHour = Math.floor(istMinutes / 60);
  if (quietStartHourIst === quietEndHourIst) return false;
  if (quietStartHourIst < quietEndHourIst) {
    return istHour >= quietStartHourIst && istHour < quietEndHourIst;
  }
  return istHour >= quietStartHourIst || istHour < quietEndHourIst;
}

async function snapshotDistrict(districtId: string): Promise<DistrictSnapshot | null> {
  const district = DISTRICT_MAP.get(districtId);
  if (!district) return null;
  const [weather, flood, terrain] = await Promise.all([
    getWeatherTelemetry(districtId),
    getFloodTelemetry(districtId),
    getTerrainTelemetry(districtId),
  ]);
  const risk = assessFromTelemetry(district, weather, flood, terrain);
  return { district, weather, flood, terrain, risk };
}

export async function runAnisMonitorScan(forceEmitBaseline = false): Promise<{
  scannedAtUtc: string;
  districtsChecked: number;
  newEvents: AnisMonitorEvent[];
  suppressedByQuietHours: boolean;
}> {
  const scannedAtUtc = new Date().toISOString();
  const nowMs = Date.now();
  const newEvents: AnisMonitorEvent[] = [];
  const quietSuppressed = !forceEmitBaseline && isWithinQuietHoursIst();

  for (const dist of ASSAM_DISTRICTS) {
    try {
      const snap = await snapshotDistrict(dist.id);
      if (!snap) continue;

      const prev = baselineMap.get(dist.id);
      const currScore = snap.risk.overallRiskScore;
      const currRain = snap.weather.rain24hMm;
      const currDischarge = snap.flood.modelledDischargeM3s;
      const currWeatherStatus = snap.weather.provenance.status;

      if (!prev) {
        baselineMap.set(dist.id, {
          overallScore: currScore,
          alertLevel: snap.risk.alertLevel,
          rain24hMm: currRain,
          dischargeM3s: currDischarge,
          weatherStatus: currWeatherStatus,
          lastEventAtMs: 0,
        });

        if (forceEmitBaseline && (snap.risk.alertLevel === 'HIGH' || snap.risk.alertLevel === 'VERY HIGH' || snap.risk.alertLevel === 'CRITICAL')) {
          const ev = insertAnisMonitorEvent({
            districtId: dist.id,
            districtName: dist.name,
            eventType: 'BASELINE_SCAN',
            severity: snap.risk.alertLevel,
            summary: `[Source: Open-Meteo + Risk Engine | Confidence: ${snap.risk.confidenceClassification}] Elevated baseline in ${dist.name}: ${currScore.toFixed(1)}/100 (${snap.risk.alertLevel}), 24h rain ${currRain.toFixed(1)} mm. Advisory only (no live CWC gauge).`,
            previousScore: null,
            currentScore: currScore,
            createdAtUtc: scannedAtUtc,
          });
          newEvents.push(ev);
          baselineMap.get(dist.id)!.lastEventAtMs = nowMs;
        }
        continue;
      }

      const cooldownClear = nowMs - prev.lastEventAtMs >= EVENT_COOLDOWN_MS && !quietSuppressed;
      const scoreDelta = currScore - prev.overallScore;
      const rainDelta = currRain - prev.rain24hMm;
      const dischargeChangedSignificantly =
        prev.dischargeM3s !== null &&
        currDischarge !== null &&
        prev.dischargeM3s > 0 &&
        (currDischarge - prev.dischargeM3s) / prev.dischargeM3s >= 0.25;

      if (cooldownClear && (Math.abs(scoreDelta) >= 8 || prev.alertLevel !== snap.risk.alertLevel)) {
        const direction = scoreDelta >= 0 ? 'rose' : 'eased';
        const ev = insertAnisMonitorEvent({
          districtId: dist.id,
          districtName: dist.name,
          eventType: 'RISK_DELTA',
          severity: snap.risk.alertLevel,
          summary: `${dist.name} compound risk ${direction} from ${prev.overallScore.toFixed(1)} (${prev.alertLevel}) to ${currScore.toFixed(1)} (${snap.risk.alertLevel}) [Confidence: ${snap.risk.confidenceClassification}; verify with ASDMA 1070].`,
          previousScore: prev.overallScore,
          currentScore: currScore,
          createdAtUtc: scannedAtUtc,
        });
        newEvents.push(ev);
        prev.lastEventAtMs = nowMs;
      } else if (cooldownClear && rainDelta >= 15) {
        const ev = insertAnisMonitorEvent({
          districtId: dist.id,
          districtName: dist.name,
          eventType: 'RAINFALL_SURGE',
          severity: snap.risk.alertLevel,
          summary: `24h precipitation pulse in ${dist.name}: +${rainDelta.toFixed(1)} mm (now ${currRain.toFixed(1)} mm via Open-Meteo).`,
          previousScore: prev.overallScore,
          currentScore: currScore,
          createdAtUtc: scannedAtUtc,
        });
        newEvents.push(ev);
        prev.lastEventAtMs = nowMs;
      } else if (cooldownClear && dischargeChangedSignificantly && currDischarge !== null) {
        const ev = insertAnisMonitorEvent({
          districtId: dist.id,
          districtName: dist.name,
          eventType: 'DISCHARGE_SURGE',
          severity: snap.risk.alertLevel,
          summary: `GloFAS modelled discharge in ${dist.name} surged to ${currDischarge.toFixed(0)} m³/s (up >=25% vs prior scan; modelled proxy, not CWC gauge).`,
          previousScore: prev.overallScore,
          currentScore: currScore,
          createdAtUtc: scannedAtUtc,
        });
        newEvents.push(ev);
        prev.lastEventAtMs = nowMs;
      } else if (cooldownClear && prev.weatherStatus !== currWeatherStatus) {
        const ev = insertAnisMonitorEvent({
          districtId: dist.id,
          districtName: dist.name,
          eventType: 'FRESHNESS_CHANGE',
          severity: currWeatherStatus === 'FRESH' ? 'LOW' : 'MODERATE',
          summary: `Telemetry freshness for ${dist.name} changed from ${prev.weatherStatus} to ${currWeatherStatus}.`,
          previousScore: prev.overallScore,
          currentScore: currScore,
          createdAtUtc: scannedAtUtc,
        });
        newEvents.push(ev);
        prev.lastEventAtMs = nowMs;
      }

      prev.overallScore = currScore;
      prev.alertLevel = snap.risk.alertLevel;
      prev.rain24hMm = currRain;
      prev.dischargeM3s = currDischarge;
      prev.weatherStatus = currWeatherStatus;
    } catch (err) {
      logSystemEvent('WARN', 'anisMonitor.scan', `Scan failed for ${dist.id}: ${(err as Error).message}`);
    }
  }

  lastScanUtc = scannedAtUtc;
  lastScanDistrictsChecked = ASSAM_DISTRICTS.length;

  return {
    scannedAtUtc,
    districtsChecked: ASSAM_DISTRICTS.length,
    newEvents,
    suppressedByQuietHours: quietSuppressed,
  };
}

export function startAnisMonitorLoop(): void {
  if (monitorTimer) return;
  const initialDelay = setTimeout(() => {
    void runAnisMonitorScan(true);
  }, 4000);
  if (typeof initialDelay.unref === 'function') {
    initialDelay.unref();
  }

  monitorTimer = setInterval(() => {
    void runAnisMonitorScan(false);
  }, scanIntervalMs);
  if (typeof monitorTimer.unref === 'function') {
    monitorTimer.unref();
  }
}

export function updateAnisMonitorConfig(opts: {
  intervalMinutes?: number;
  quietHoursEnabled?: boolean;
  quietStartHourIst?: number;
  quietEndHourIst?: number;
}): AnisMonitorStatus {
  if (typeof opts.intervalMinutes === 'number' && opts.intervalMinutes >= 1 && opts.intervalMinutes <= 60) {
    scanIntervalMs = Math.round(opts.intervalMinutes * 60 * 1000);
    if (monitorTimer) {
      clearInterval(monitorTimer);
      monitorTimer = setInterval(() => {
        void runAnisMonitorScan(false);
      }, scanIntervalMs);
      if (typeof monitorTimer.unref === 'function') monitorTimer.unref();
    }
  }
  if (typeof opts.quietHoursEnabled === 'boolean') quietHoursEnabled = opts.quietHoursEnabled;
  if (typeof opts.quietStartHourIst === 'number' && opts.quietStartHourIst >= 0 && opts.quietStartHourIst <= 23) {
    quietStartHourIst = Math.round(opts.quietStartHourIst);
  }
  if (typeof opts.quietEndHourIst === 'number' && opts.quietEndHourIst >= 0 && opts.quietEndHourIst <= 23) {
    quietEndHourIst = Math.round(opts.quietEndHourIst);
  }
  return getAnisMonitorStatus();
}

export function getAnisMonitorStatus(): AnisMonitorStatus & {
  quietHoursEnabled: boolean;
  quietStartHourIst: number;
  quietEndHourIst: number;
  withinQuietHoursNow: boolean;
} {
  return {
    enabled: Boolean(monitorTimer),
    intervalMs: scanIntervalMs,
    lastScanUtc,
    lastScanDistrictsChecked,
    totalEventsEmitted: countAnisMonitorEvents(),
    cooldownMinutes: Math.round(EVENT_COOLDOWN_MS / 60000),
    quietHoursEnabled,
    quietStartHourIst,
    quietEndHourIst,
    withinQuietHoursNow: isWithinQuietHoursIst(),
  };
}

export function getAnisIntelligenceFeed(limit = 25): AnisMonitorEvent[] {
  return listAnisMonitorEvents(limit);
}

