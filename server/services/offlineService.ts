import { DISTRICT_MAP, VERIFIED_EMERGENCY_CONTACTS } from '../data/assamDistricts.ts';
import {
  deleteOfflineDataset,
  getOfflineDatasetPackage,
  listOfflineDatasets,
  upsertOfflineDataset,
} from '../db.ts';
import {
  getFloodTelemetry,
  getTerrainTelemetry,
  getWeatherTelemetry,
} from './hydrologyService.ts';
import { VERIFIED_KNOWLEDGE_BASE } from './localKnowledge.ts';
import { assessFromTelemetry, RISK_MODEL_VERSION } from './riskEngine.ts';
import type { OfflineDatasetPackage } from '../../shared/types.ts';

export async function buildAndSaveOfflinePackage(districtId: string): Promise<OfflineDatasetPackage> {
  const district = DISTRICT_MAP.get(districtId);
  if (!district) {
    throw new Error(`Unknown district: ${districtId}`);
  }

  const [weather, flood, terrain] = await Promise.all([
    getWeatherTelemetry(districtId),
    getFloodTelemetry(districtId),
    getTerrainTelemetry(districtId),
  ]);
  const risk = assessFromTelemetry(district, weather, flood, terrain);
  const snapshot = { district, weather, flood, terrain, risk };

  const knowledgeSummary = VERIFIED_KNOWLEDGE_BASE.slice(0, 4).map(
    (k) => `${k.title}: ${k.keyPoints[0]}`,
  );

  const nowIso = new Date().toISOString();
  const basePackage: OfflineDatasetPackage = {
    districtId: district.id,
    districtName: `${district.name} (${district.districtName})`,
    basin: district.basin,
    version: RISK_MODEL_VERSION,
    downloadedAtUtc: nowIso,
    originalDataTimestampUtc: weather.provenance.fetchedAtUtc,
    sizeBytes: 0,
    licenseNote:
      'Open-Meteo Weather & GloFAS (CC-BY 4.0) · Copernicus DEM · GeoGuardian Deterministic Risk Engine',
    snapshot,
    emergencyContacts: VERIFIED_EMERGENCY_CONTACTS,
    knowledgeSummary,
  };

  basePackage.sizeBytes = Buffer.byteLength(JSON.stringify(basePackage), 'utf8');
  upsertOfflineDataset(basePackage);
  return basePackage;
}

export function getOfflineStatusSummary() {
  const datasets = listOfflineDatasets();
  const totalBytes = datasets.reduce((sum, d) => sum + d.sizeBytes, 0);
  return {
    offlineEngineVersion: RISK_MODEL_VERSION,
    savedDistrictCount: datasets.length,
    totalStoredBytes: totalBytes,
    datasets,
  };
}

export function getOfflineDatasetById(districtId: string): OfflineDatasetPackage | null {
  return getOfflineDatasetPackage(districtId);
}

export function removeOfflineDatasetById(districtId: string): boolean {
  return deleteOfflineDataset(districtId);
}

export async function runConnectivitySync(): Promise<{
  syncedAtUtc: string;
  refreshedDistricts: string[];
  failedDistricts: string[];
}> {
  const saved = listOfflineDatasets();
  const refreshedDistricts: string[] = [];
  const failedDistricts: string[] = [];

  for (const item of saved) {
    try {
      await buildAndSaveOfflinePackage(item.districtId);
      refreshedDistricts.push(item.districtId);
    } catch {
      failedDistricts.push(item.districtId);
    }
  }

  return {
    syncedAtUtc: new Date().toISOString(),
    refreshedDistricts,
    failedDistricts,
  };
}
