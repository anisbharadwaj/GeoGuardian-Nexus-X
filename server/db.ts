import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AlertLevel,
  AlertRecord,
  AdvisorOutput,
  AnisBriefing,
  AnisMonitorEvent,
  CommunityObservationReport,
  LanguageFeedbackRecord,
  OfflineDatasetPackage,
  RiskAssessment,
  SimulationInput,
} from '../shared/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'geoguardian.sqlite');
const db = new DatabaseSync(DB_PATH);

// Enable WAL mode for safe concurrent reads/writes
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

// Schema migrations
db.exec(`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at_utc TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS cache_entries (
    cache_key TEXT PRIMARY KEY,
    payload_json TEXT NOT NULL,
    source TEXT NOT NULL,
    classification TEXT NOT NULL,
    fetched_at_utc TEXT NOT NULL,
    expires_at_utc TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS risk_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    district_id TEXT NOT NULL,
    overall_score REAL NOT NULL,
    flood_score REAL NOT NULL,
    landslide_score REAL NOT NULL,
    alert_level TEXT NOT NULL,
    is_simulation INTEGER NOT NULL DEFAULT 0,
    recorded_at_utc TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_risk_history_district_time
    ON risk_history (district_id, recorded_at_utc DESC);

  CREATE TABLE IF NOT EXISTS simulation_scenarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    district_id TEXT NOT NULL,
    params_json TEXT NOT NULL,
    result_json TEXT NOT NULL,
    created_at_utc TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS alert_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    district_id TEXT NOT NULL,
    district_name TEXT NOT NULL,
    severity TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    source TEXT NOT NULL,
    is_advisory INTEGER NOT NULL DEFAULT 1,
    acknowledged INTEGER NOT NULL DEFAULT 0,
    created_at_utc TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS advisory_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    district_id TEXT NOT NULL,
    mode TEXT NOT NULL,
    model_used TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at_utc TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS system_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    level TEXT NOT NULL,
    component TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at_utc TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS offline_datasets (
    district_id TEXT PRIMARY KEY,
    district_name TEXT NOT NULL,
    basin TEXT NOT NULL,
    version TEXT NOT NULL,
    downloaded_at_utc TEXT NOT NULL,
    original_data_timestamp_utc TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS language_feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    language_code TEXT NOT NULL,
    original_text TEXT NOT NULL,
    suggested_correction TEXT NOT NULL,
    context_area TEXT NOT NULL,
    submitted_at_utc TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS anis_monitor_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    district_id TEXT NOT NULL,
    district_name TEXT NOT NULL,
    event_type TEXT NOT NULL,
    severity TEXT NOT NULL,
    summary TEXT NOT NULL,
    previous_score REAL,
    current_score REAL NOT NULL,
    created_at_utc TEXT NOT NULL,
    acknowledged INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS anis_briefings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    district_id TEXT NOT NULL,
    language TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at_utc TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS community_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    district_id TEXT NOT NULL,
    district_name TEXT NOT NULL,
    report_type TEXT NOT NULL,
    description TEXT NOT NULL,
    water_level_cm REAL,
    location_note TEXT NOT NULL,
    location_consented INTEGER NOT NULL DEFAULT 0,
    reporter_alias TEXT NOT NULL,
    verification_status TEXT NOT NULL DEFAULT 'UNVERIFIED',
    moderation_note TEXT,
    submitted_at_utc TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS model_validation_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    district_id TEXT NOT NULL,
    model_version TEXT NOT NULL,
    sample_pairs_count INTEGER NOT NULL,
    mae_mm REAL,
    rmse_mm REAL,
    bias_mm REAL,
    correlation_r REAL,
    detection_rate_pct REAL,
    false_alarm_rate_pct REAL,
    missing_observation_pct REAL NOT NULL,
    run_at_utc TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT NOT NULL,
    detail TEXT NOT NULL,
    created_at_utc TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS voice_audio_cache (
    cache_key TEXT PRIMARY KEY,
    language_code TEXT NOT NULL,
    provider_label TEXT NOT NULL,
    voice_id TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    audio_base64 TEXT NOT NULL,
    sample_rate_hz INTEGER NOT NULL,
    created_at_utc TEXT NOT NULL,
    expires_at_utc TEXT NOT NULL
  );
`);

const migrationCheck = db.prepare('SELECT version FROM schema_migrations WHERE version = 1').get();
if (!migrationCheck) {
  db.prepare('INSERT INTO schema_migrations (version, applied_at_utc) VALUES (?, ?)').run(
    1,
    new Date().toISOString(),
  );
}
const migrationCheckV2 = db.prepare('SELECT version FROM schema_migrations WHERE version = 2').get();
if (!migrationCheckV2) {
  db.prepare('INSERT INTO schema_migrations (version, applied_at_utc) VALUES (?, ?)').run(
    2,
    new Date().toISOString(),
  );
}
const migrationCheckV3 = db.prepare('SELECT version FROM schema_migrations WHERE version = 3').get();
if (!migrationCheckV3) {
  db.prepare('INSERT INTO schema_migrations (version, applied_at_utc) VALUES (?, ?)').run(
    3,
    new Date().toISOString(),
  );
}

// Seed initial alert history if empty so the Alert Feed is transparent and informative
const alertCountRow = db.prepare('SELECT COUNT(*) AS count FROM alert_history').get() as { count: number };
if (alertCountRow.count === 0) {
  const nowIso = new Date().toISOString();
  const insertAlert = db.prepare(`
    INSERT INTO alert_history (district_id, district_name, severity, title, message, source, is_advisory, acknowledged, created_at_utc)
    VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?)
  `);
  insertAlert.run(
    'haflong',
    'Dima Hasao',
    'HIGH',
    'Modelled Slope Susceptibility Watch — Barail Hill Corridor',
    'Steep Tertiary shale slopes around Haflong-Jatinga exhibit elevated baseline landslide susceptibility during monsoon rainfall pulses. Advisory only; verify with ASDMA/DDMA.',
    'GeoGuardian Terrain Engine',
    nowIso,
  );
  insertAlert.run(
    'majuli',
    'Majuli',
    'MODERATE',
    'Braided River Island Flood Exposure Baseline',
    'Low-lying elevation and direct proximity to Brahmaputra-Subansiri confluence require continuous monitoring of modelled GloFAS discharge.',
    'GeoGuardian Hydrology Pipeline',
    nowIso,
  );
}

export interface CacheRow {
  cache_key: string;
  payload_json: string;
  source: string;
  classification: string;
  fetched_at_utc: string;
  expires_at_utc: string;
}

export function getCacheEntry(key: string): CacheRow | undefined {
  const row = db.prepare('SELECT * FROM cache_entries WHERE cache_key = ?').get(key) as CacheRow | undefined;
  return row;
}

export function setCacheEntry(
  key: string,
  payload: unknown,
  source: string,
  classification: string,
  ttlMs: number,
): void {
  const now = new Date();
  const expires = new Date(now.getTime() + ttlMs);
  db.prepare(`
    INSERT INTO cache_entries (cache_key, payload_json, source, classification, fetched_at_utc, expires_at_utc)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(cache_key) DO UPDATE SET
      payload_json = excluded.payload_json,
      source = excluded.source,
      classification = excluded.classification,
      fetched_at_utc = excluded.fetched_at_utc,
      expires_at_utc = excluded.expires_at_utc
  `).run(key, JSON.stringify(payload), source, classification, now.toISOString(), expires.toISOString());
}

export function countCacheEntries(): number {
  const row = db.prepare('SELECT COUNT(*) AS count FROM cache_entries').get() as { count: number };
  return row.count;
}

export function recordRiskHistory(risk: RiskAssessment): void {
  // Avoid duplicating identical consecutive snapshots within 5 minutes
  const latest = db
    .prepare('SELECT overall_score, recorded_at_utc FROM risk_history WHERE district_id = ? AND is_simulation = ? ORDER BY id DESC LIMIT 1')
    .get(risk.districtId, risk.isSimulation ? 1 : 0) as { overall_score: number; recorded_at_utc: string } | undefined;

  if (latest) {
    const ageMs = Date.now() - Date.parse(latest.recorded_at_utc);
    if (ageMs < 5 * 60 * 1000 && Math.abs(latest.overall_score - risk.overallRiskScore) < 0.5) {
      return;
    }
  }

  db.prepare(`
    INSERT INTO risk_history (district_id, overall_score, flood_score, landslide_score, alert_level, is_simulation, recorded_at_utc)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    risk.districtId,
    risk.overallRiskScore,
    risk.floodHazardScore,
    risk.landslideSusceptibilityScore,
    risk.alertLevel,
    risk.isSimulation ? 1 : 0,
    risk.calculatedAtUtc,
  );
}

export function getRiskHistory(districtId: string, limit = 24) {
  return db
    .prepare(
      'SELECT id, district_id, overall_score, flood_score, landslide_score, alert_level, is_simulation, recorded_at_utc FROM risk_history WHERE district_id = ? ORDER BY id DESC LIMIT ?',
    )
    .all(districtId, Math.min(Math.max(limit, 1), 100));
}

export function saveSimulationScenario(name: string, params: SimulationInput, result: unknown): number {
  const info = db
    .prepare(
      'INSERT INTO simulation_scenarios (name, district_id, params_json, result_json, created_at_utc) VALUES (?, ?, ?, ?, ?)',
    )
    .run(name, params.districtId, JSON.stringify(params), JSON.stringify(result), new Date().toISOString());
  return Number(info.lastInsertRowid);
}

export function listSimulationScenarios(limit = 20) {
  const rows = db
    .prepare('SELECT id, name, district_id, params_json, result_json, created_at_utc FROM simulation_scenarios ORDER BY id DESC LIMIT ?')
    .all(limit) as Array<{
      id: number;
      name: string;
      district_id: string;
      params_json: string;
      result_json: string;
      created_at_utc: string;
    }>;

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    districtId: r.district_id,
    params: JSON.parse(r.params_json),
    result: JSON.parse(r.result_json),
    createdAtUtc: r.created_at_utc,
  }));
}

export function insertAlert(
  districtId: string,
  districtName: string,
  severity: AlertLevel,
  title: string,
  message: string,
  source: string,
): AlertRecord {
  const nowIso = new Date().toISOString();
  const info = db
    .prepare(`
      INSERT INTO alert_history (district_id, district_name, severity, title, message, source, is_advisory, acknowledged, created_at_utc)
      VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?)
    `)
    .run(districtId, districtName, severity, title, message, source, nowIso);

  return {
    id: Number(info.lastInsertRowid),
    districtId,
    districtName,
    severity,
    title,
    message,
    source,
    isAdvisory: true,
    acknowledged: false,
    createdAtUtc: nowIso,
  };
}

export function listAlerts(limit = 30): AlertRecord[] {
  const rows = db
    .prepare('SELECT * FROM alert_history ORDER BY id DESC LIMIT ?')
    .all(Math.min(Math.max(limit, 1), 100)) as Array<{
      id: number;
      district_id: string;
      district_name: string;
      severity: AlertLevel;
      title: string;
      message: string;
      source: string;
      is_advisory: number;
      acknowledged: number;
      created_at_utc: string;
    }>;

  return rows.map((r) => ({
    id: r.id,
    districtId: r.district_id,
    districtName: r.district_name,
    severity: r.severity,
    title: r.title,
    message: r.message,
    source: r.source,
    isAdvisory: Boolean(r.is_advisory),
    acknowledged: Boolean(r.acknowledged),
    createdAtUtc: r.created_at_utc,
  }));
}

export function acknowledgeAlert(id: number): boolean {
  const info = db.prepare('UPDATE alert_history SET acknowledged = 1 WHERE id = ?').run(id);
  return info.changes > 0;
}

export function saveAdvisoryRecord(districtId: string, advisory: AdvisorOutput): void {
  db.prepare(
    'INSERT INTO advisory_records (district_id, mode, model_used, payload_json, created_at_utc) VALUES (?, ?, ?, ?, ?)',
  ).run(districtId, advisory.mode, advisory.model_used, JSON.stringify(advisory), advisory.generated_at_utc);
}

export function logSystemEvent(level: 'INFO' | 'WARN' | 'ERROR', component: string, message: string): void {
  // Never log secrets
  const sanitized = message.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]').slice(0, 500);
  db.prepare('INSERT INTO system_events (level, component, message, created_at_utc) VALUES (?, ?, ?, ?)').run(
    level,
    component,
    sanitized,
    new Date().toISOString(),
  );
}

export function getRecentSystemEvents(limit = 25) {
  return db
    .prepare('SELECT id, level, component, message, created_at_utc FROM system_events ORDER BY id DESC LIMIT ?')
    .all(Math.min(Math.max(limit, 1), 100));
}

// ==========================================
// v2.0 Offline Datasets, Feedback & ANIS
// ==========================================

export function upsertOfflineDataset(pkg: OfflineDatasetPackage): void {
  db.prepare(`
    INSERT INTO offline_datasets (
      district_id, district_name, basin, version, downloaded_at_utc,
      original_data_timestamp_utc, size_bytes, payload_json
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(district_id) DO UPDATE SET
      district_name = excluded.district_name,
      basin = excluded.basin,
      version = excluded.version,
      downloaded_at_utc = excluded.downloaded_at_utc,
      original_data_timestamp_utc = excluded.original_data_timestamp_utc,
      size_bytes = excluded.size_bytes,
      payload_json = excluded.payload_json
  `).run(
    pkg.districtId,
    pkg.districtName,
    pkg.basin,
    pkg.version,
    pkg.downloadedAtUtc,
    pkg.originalDataTimestampUtc,
    pkg.sizeBytes,
    JSON.stringify(pkg),
  );
}

export function listOfflineDatasets(): Array<{
  districtId: string;
  districtName: string;
  basin: string;
  version: string;
  downloadedAtUtc: string;
  originalDataTimestampUtc: string;
  sizeBytes: number;
}> {
  const rows = db
    .prepare(
      'SELECT district_id, district_name, basin, version, downloaded_at_utc, original_data_timestamp_utc, size_bytes FROM offline_datasets ORDER BY downloaded_at_utc DESC',
    )
    .all() as Array<{
    district_id: string;
    district_name: string;
    basin: string;
    version: string;
    downloaded_at_utc: string;
    original_data_timestamp_utc: string;
    size_bytes: number;
  }>;
  return rows.map((r) => ({
    districtId: r.district_id,
    districtName: r.district_name,
    basin: r.basin,
    version: r.version,
    downloadedAtUtc: r.downloaded_at_utc,
    originalDataTimestampUtc: r.original_data_timestamp_utc,
    sizeBytes: r.size_bytes,
  }));
}

export function getOfflineDatasetPackage(districtId: string): OfflineDatasetPackage | null {
  const row = db
    .prepare('SELECT payload_json FROM offline_datasets WHERE district_id = ?')
    .get(districtId) as { payload_json: string } | undefined;
  if (!row) return null;
  return JSON.parse(row.payload_json) as OfflineDatasetPackage;
}

export function deleteOfflineDataset(districtId: string): boolean {
  const info = db.prepare('DELETE FROM offline_datasets WHERE district_id = ?').run(districtId);
  return info.changes > 0;
}

export function insertLanguageFeedback(
  languageCode: string,
  originalText: string,
  suggestedCorrection: string,
  contextArea: string,
): LanguageFeedbackRecord {
  const nowIso = new Date().toISOString();
  const info = db
    .prepare(
      'INSERT INTO language_feedback (language_code, original_text, suggested_correction, context_area, submitted_at_utc) VALUES (?, ?, ?, ?, ?)',
    )
    .run(languageCode, originalText, suggestedCorrection, contextArea, nowIso);
  return {
    id: Number(info.lastInsertRowid),
    languageCode,
    originalText,
    suggestedCorrection,
    contextArea,
    submittedAtUtc: nowIso,
  };
}

export function listLanguageFeedback(limit = 30): LanguageFeedbackRecord[] {
  const rows = db
    .prepare(
      'SELECT id, language_code, original_text, suggested_correction, context_area, submitted_at_utc FROM language_feedback ORDER BY id DESC LIMIT ?',
    )
    .all(Math.min(Math.max(limit, 1), 100)) as Array<{
    id: number;
    language_code: string;
    original_text: string;
    suggested_correction: string;
    context_area: string;
    submitted_at_utc: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    languageCode: r.language_code,
    originalText: r.original_text,
    suggestedCorrection: r.suggested_correction,
    contextArea: r.context_area,
    submittedAtUtc: r.submitted_at_utc,
  }));
}

export function insertAnisMonitorEvent(
  event: Omit<AnisMonitorEvent, 'id' | 'acknowledged'>,
): AnisMonitorEvent {
  const info = db
    .prepare(`
      INSERT INTO anis_monitor_events (
        district_id, district_name, event_type, severity, summary,
        previous_score, current_score, created_at_utc, acknowledged
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
    `)
    .run(
      event.districtId,
      event.districtName,
      event.eventType,
      event.severity,
      event.summary,
      event.previousScore,
      event.currentScore,
      event.createdAtUtc,
    );
  return {
    ...event,
    id: Number(info.lastInsertRowid),
    acknowledged: false,
  };
}

export function listAnisMonitorEvents(limit = 30): AnisMonitorEvent[] {
  const rows = db
    .prepare('SELECT * FROM anis_monitor_events ORDER BY id DESC LIMIT ?')
    .all(Math.min(Math.max(limit, 1), 100)) as Array<{
    id: number;
    district_id: string;
    district_name: string;
    event_type: AnisMonitorEvent['eventType'];
    severity: AlertLevel;
    summary: string;
    previous_score: number | null;
    current_score: number;
    created_at_utc: string;
    acknowledged: number;
  }>;
  return rows.map((r) => ({
    id: r.id,
    districtId: r.district_id,
    districtName: r.district_name,
    eventType: r.event_type,
    severity: r.severity,
    summary: r.summary,
    previousScore: r.previous_score,
    currentScore: r.current_score,
    createdAtUtc: r.created_at_utc,
    acknowledged: Boolean(r.acknowledged),
  }));
}

export function countAnisMonitorEvents(): number {
  const row = db.prepare('SELECT COUNT(*) AS count FROM anis_monitor_events').get() as { count: number };
  return row.count;
}

export function acknowledgeAnisMonitorEvent(id: number): boolean {
  const info = db.prepare('UPDATE anis_monitor_events SET acknowledged = 1 WHERE id = ?').run(id);
  return info.changes > 0;
}

export function saveAnisBriefing(briefing: AnisBriefing): number {
  const info = db
    .prepare(
      'INSERT INTO anis_briefings (type, district_id, language, payload_json, created_at_utc) VALUES (?, ?, ?, ?, ?)',
    )
    .run(briefing.type, briefing.districtId, briefing.language, JSON.stringify(briefing), briefing.generatedAtUtc);
  return Number(info.lastInsertRowid);
}

// ==========================================
// v3.0 Community Moderation, Validation & Audit Logs
// ==========================================

export function insertCommunityReport(input: {
  districtId: string;
  districtName: string;
  reportType: CommunityObservationReport['reportType'];
  description: string;
  waterLevelCm: number | null;
  locationNote: string;
  locationConsented: boolean;
  reporterAlias: string;
}): CommunityObservationReport {
  const nowIso = new Date().toISOString();
  // Security & Honesty Guarantee: Always default newly submitted citizen reports to UNVERIFIED
  const info = db
    .prepare(`
      INSERT INTO community_reports (
        district_id, district_name, report_type, description, water_level_cm,
        location_note, location_consented, reporter_alias, verification_status,
        moderation_note, submitted_at_utc
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'UNVERIFIED', NULL, ?)
    `)
    .run(
      input.districtId,
      input.districtName,
      input.reportType,
      input.description,
      input.waterLevelCm,
      input.locationConsented ? input.locationNote : 'Location omitted by reporter privacy setting',
      input.locationConsented ? 1 : 0,
      input.reporterAlias,
      nowIso,
    );

  return {
    id: Number(info.lastInsertRowid),
    districtId: input.districtId,
    districtName: input.districtName,
    reportType: input.reportType,
    description: input.description,
    waterLevelCm: input.waterLevelCm,
    locationNote: input.locationConsented ? input.locationNote : 'Location omitted by reporter privacy setting',
    locationConsented: input.locationConsented,
    reporterAlias: input.reporterAlias,
    verificationStatus: 'UNVERIFIED',
    moderationNote: null,
    submittedAtUtc: nowIso,
  };
}

export function listCommunityReports(limit = 40): CommunityObservationReport[] {
  const rows = db
    .prepare('SELECT * FROM community_reports ORDER BY id DESC LIMIT ?')
    .all(Math.min(Math.max(limit, 1), 100)) as Array<{
    id: number;
    district_id: string;
    district_name: string;
    report_type: CommunityObservationReport['reportType'];
    description: string;
    water_level_cm: number | null;
    location_note: string;
    location_consented: number;
    reporter_alias: string;
    verification_status: CommunityObservationReport['verificationStatus'];
    moderation_note: string | null;
    submitted_at_utc: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    districtId: r.district_id,
    districtName: r.district_name,
    reportType: r.report_type,
    description: r.description,
    waterLevelCm: r.water_level_cm,
    locationNote: r.location_note,
    locationConsented: Boolean(r.location_consented),
    reporterAlias: r.reporter_alias,
    verificationStatus: r.verification_status,
    moderationNote: r.moderation_note,
    submittedAtUtc: r.submitted_at_utc,
  }));
}

export function moderateCommunityReport(
  id: number,
  status: 'UNVERIFIED' | 'VERIFIED' | 'REJECTED',
  moderationNote?: string,
): boolean {
  const info = db
    .prepare('UPDATE community_reports SET verification_status = ?, moderation_note = ? WHERE id = ?')
    .run(status, moderationNote ? moderationNote.slice(0, 240) : null, id);
  return info.changes > 0;
}

export function saveModelValidationRun(run: {
  districtId: string;
  modelVersion: string;
  samplePairsCount: number;
  maeMm: number | null;
  rmseMm: number | null;
  biasMm: number | null;
  correlationR: number | null;
  detectionRatePct: number | null;
  falseAlarmRatePct: number | null;
  missingObservationPct: number;
}): number {
  const info = db
    .prepare(`
      INSERT INTO model_validation_runs (
        district_id, model_version, sample_pairs_count, mae_mm, rmse_mm,
        bias_mm, correlation_r, detection_rate_pct, false_alarm_rate_pct,
        missing_observation_pct, run_at_utc
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      run.districtId,
      run.modelVersion,
      run.samplePairsCount,
      run.maeMm,
      run.rmseMm,
      run.biasMm,
      run.correlationR,
      run.detectionRatePct,
      run.falseAlarmRatePct,
      run.missingObservationPct,
      new Date().toISOString(),
    );
  return Number(info.lastInsertRowid);
}

export function recordAuditLog(actor: string, action: string, target: string, detail: string): void {
  const sanitized = detail.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]').slice(0, 400);
  db.prepare(
    'INSERT INTO audit_logs (actor, action, target, detail, created_at_utc) VALUES (?, ?, ?, ?, ?)',
  ).run(actor.slice(0, 60), action.slice(0, 80), target.slice(0, 80), sanitized, new Date().toISOString());
}

export function listAuditLogs(limit = 40) {
  return db
    .prepare('SELECT id, actor, action, target, detail, created_at_utc FROM audit_logs ORDER BY id DESC LIMIT ?')
    .all(Math.min(Math.max(limit, 1), 100));
}

export interface VoiceAudioCacheRow {
  cache_key: string;
  language_code: string;
  provider_label: string;
  voice_id: string;
  mime_type: string;
  audio_base64: string;
  sample_rate_hz: number;
  created_at_utc: string;
  expires_at_utc: string;
}

export function getVoiceAudioCache(cacheKey: string): VoiceAudioCacheRow | null {
  const row = db
    .prepare('SELECT * FROM voice_audio_cache WHERE cache_key = ?')
    .get(cacheKey) as VoiceAudioCacheRow | undefined;
  if (!row) return null;
  if (Date.parse(row.expires_at_utc) <= Date.now()) {
    db.prepare('DELETE FROM voice_audio_cache WHERE cache_key = ?').run(cacheKey);
    return null;
  }
  return row;
}

export function setVoiceAudioCache(entry: {
  cacheKey: string;
  languageCode: string;
  providerLabel: string;
  voiceId: string;
  mimeType: string;
  audioBase64: string;
  sampleRateHz: number;
  ttlMs?: number;
}): void {
  const now = new Date();
  const expires = new Date(now.getTime() + (entry.ttlMs ?? 7 * 24 * 60 * 60 * 1000));
  db.prepare(`
    INSERT INTO voice_audio_cache (
      cache_key, language_code, provider_label, voice_id, mime_type,
      audio_base64, sample_rate_hz, created_at_utc, expires_at_utc
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(cache_key) DO UPDATE SET
      provider_label = excluded.provider_label,
      mime_type = excluded.mime_type,
      audio_base64 = excluded.audio_base64,
      sample_rate_hz = excluded.sample_rate_hz,
      created_at_utc = excluded.created_at_utc,
      expires_at_utc = excluded.expires_at_utc
  `).run(
    entry.cacheKey,
    entry.languageCode,
    entry.providerLabel,
    entry.voiceId,
    entry.mimeType,
    entry.audioBase64,
    entry.sampleRateHz,
    now.toISOString(),
    expires.toISOString(),
  );
}

export default db;


