import { Router } from 'express';
import { z } from 'zod';
import {
  ASSAM_DISTRICTS,
  BARAK_PATH,
  BRAHMAPUTRA_PATH,
  DISTRICT_MAP,
  MANAS_BEKI_TRIBUTARY,
  SATELLITE_SOURCES,
  SUBANSIRI_TRIBUTARY,
  VERIFIED_EMERGENCY_CONTACTS,
} from '../data/assamDistricts.ts';
import {
  acknowledgeAlert,
  acknowledgeAnisMonitorEvent,
  countCacheEntries,
  getRecentSystemEvents,
  getRiskHistory,
  insertCommunityReport,
  insertLanguageFeedback,
  listAlerts,
  listAuditLogs,
  listCommunityReports,
  listLanguageFeedback,
  listSimulationScenarios,
  moderateCommunityReport,
  recordAuditLog,
  saveSimulationScenario,
} from '../db.ts';
import { createRateLimiter, sanitizeDistrictId } from '../security.ts';
import { EIGHTH_SCHEDULE_LANGUAGES } from '../../shared/languages.ts';
import {
  detectLanguageFromText,
  ENGLISH_SPEC,
  getLanguageCapabilities,
  isValidLanguageCode,
} from '../services/languageService.ts';
import { searchLocalKnowledge } from '../services/localKnowledge.ts';
import {
  getAnisIntelligenceFeed,
  getAnisMonitorStatus,
  runAnisMonitorScan,
  updateAnisMonitorConfig,
} from '../services/anisMonitor.ts';
import { generateAnisBriefing, runAnisChat } from '../services/anisService.ts';
import {
  buildEmergencyPhrasebook,
  buildLanguageRegistry,
  VOICE_LAB_TEST_SAMPLES,
} from '../services/voiceCore/languageRegistry.ts';
import {
  generateDualSpeakerBroadcast,
  runVoiceLabSuite,
  synthesizeSpeech,
  transcribeAudio,
} from '../services/voiceCore/speechService.ts';
import {
  computeForecastAccuracy,
  findDistrictCriticalFacilities,
  getLocalModelInventory,
  getTerrainCrossSection,
  getWatershedAnalysis,
  HISTORICAL_ASSAM_EVENTS,
} from '../services/geointelligenceService.ts';
import {
  buildAndSaveOfflinePackage,
  getOfflineDatasetById,
  getOfflineStatusSummary,
  removeOfflineDatasetById,
  runConnectivitySync,
} from '../services/offlineService.ts';
import {
  apiHealthTracker,
  getAssamElevationGrid,
  getFloodTelemetry,
  getTerrainTelemetry,
  getWeatherTelemetry,
} from '../services/hydrologyService.ts';
import {
  assessFromTelemetry,
  RISK_MODEL_VERSION,
  runSimulationComparison,
} from '../services/riskEngine.ts';
import {
  answerAdvisorChat,
  generateDistrictAdvisory,
  generateLocalizedAdvisory,
  getGeminiModelName,
  isGeminiConfigured,
} from '../services/geminiAdvisor.ts';
import {
  dispatchTelegramAdvisory,
  isTelegramConfigured,
} from '../services/telegramService.ts';
import type {
  AnisBriefingType,
  DistrictSnapshot,
  IndianLanguageCode,
  RiskAssessment,
  SystemDataHealth,
} from '../../shared/types.ts';

const router = Router();
const processStartedAt = Date.now();

const aiRateLimit = createRateLimiter({ windowMs: 60_000, max: 20, keyPrefix: 'ai' });
const simRateLimit = createRateLimiter({ windowMs: 60_000, max: 60, keyPrefix: 'sim' });
const alertRateLimit = createRateLimiter({ windowMs: 60_000, max: 10, keyPrefix: 'alert' });

async function buildDistrictSnapshot(districtId: string): Promise<DistrictSnapshot> {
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
  return { district, weather, flood, terrain, risk };
}

router.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'GeoGuardian Nexus X API',
    modelVersion: RISK_MODEL_VERSION,
    utcTime: new Date().toISOString(),
  });
});

router.get('/districts', (_req, res) => {
  res.json({
    districts: ASSAM_DISTRICTS,
    rivers: {
      brahmaputra: BRAHMAPUTRA_PATH,
      barak: BARAK_PATH,
      subansiri: SUBANSIRI_TRIBUTARY,
      manasBeki: MANAS_BEKI_TRIBUTARY,
    },
    emergencyContacts: VERIFIED_EMERGENCY_CONTACTS,
  });
});

router.get('/terrain/grid', async (_req, res) => {
  try {
    const grid = await getAssamElevationGrid();
    res.json(grid);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get('/weather/:district', async (req, res) => {
  const districtId = sanitizeDistrictId(req.params.district);
  if (!districtId || !DISTRICT_MAP.has(districtId)) {
    res.status(404).json({ error: 'District not found.' });
    return;
  }
  try {
    const weather = await getWeatherTelemetry(districtId);
    res.json(weather);
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

router.get('/flood/:district', async (req, res) => {
  const districtId = sanitizeDistrictId(req.params.district);
  if (!districtId || !DISTRICT_MAP.has(districtId)) {
    res.status(404).json({ error: 'District not found.' });
    return;
  }
  try {
    const flood = await getFloodTelemetry(districtId);
    res.json(flood);
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

router.get('/elevation/:district', async (req, res) => {
  const districtId = sanitizeDistrictId(req.params.district);
  if (!districtId || !DISTRICT_MAP.has(districtId)) {
    res.status(404).json({ error: 'District not found.' });
    return;
  }
  try {
    const terrain = await getTerrainTelemetry(districtId);
    res.json(terrain);
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

// Must come before /risk/:district
router.get('/risk/overview', async (_req, res) => {
  try {
    const snapshots = await Promise.all(
      ASSAM_DISTRICTS.map((d) => buildDistrictSnapshot(d.id)),
    );

    const leaderboard = snapshots
      .map((s) => ({
        districtId: s.district.id,
        name: s.district.name,
        districtName: s.district.districtName,
        assameseName: s.district.assameseName,
        basin: s.district.basin,
        lat: s.district.lat,
        lon: s.district.lon,
        overallRiskScore: s.risk.overallRiskScore,
        floodHazardScore: s.risk.floodHazardScore,
        landslideSusceptibilityScore: s.risk.landslideSusceptibilityScore,
        exposureScore: s.risk.exposureScore,
        vulnerabilityScore: s.risk.vulnerabilityScore,
        alertLevel: s.risk.alertLevel,
        alertGlyph: s.risk.alertGlyph,
        rain24hMm: s.weather.rain24hMm,
        rain72hMm: s.weather.rain72hMm,
        currentPrecipMmHr: s.weather.currentPrecipitationMmHr,
        windSpeedKmh: s.weather.windSpeedKmh,
        modelledDischargeM3s: s.flood.modelledDischargeM3s,
        elevationM: s.terrain.elevationM,
        exposedPopulationEstimate: s.risk.exposedPopulationEstimate,
        weatherStatus: s.weather.provenance.status,
      }))
      .sort((a, b) => b.overallRiskScore - a.overallRiskScore);

    const brahmaputraItems = leaderboard.filter((d) => d.basin === 'Brahmaputra');
    const barakItems = leaderboard.filter((d) => d.basin === 'Barak');

    const avg = (items: typeof leaderboard, pick: (x: (typeof leaderboard)[number]) => number) =>
      items.length ? Number((items.reduce((acc, x) => acc + pick(x), 0) / items.length).toFixed(1)) : 0;

    res.json({
      generatedAtUtc: new Date().toISOString(),
      modelVersion: RISK_MODEL_VERSION,
      leaderboard,
      basins: {
        brahmaputra: {
          districtCount: brahmaputraItems.length,
          avgRiskScore: avg(brahmaputraItems, (x) => x.overallRiskScore),
          maxRiskScore: brahmaputraItems.length ? Math.max(...brahmaputraItems.map((x) => x.overallRiskScore)) : 0,
          avgFloodScore: avg(brahmaputraItems, (x) => x.floodHazardScore),
          highestRiskDistrict: brahmaputraItems[0]?.name ?? 'N/A',
        },
        barak: {
          districtCount: barakItems.length,
          avgRiskScore: avg(barakItems, (x) => x.overallRiskScore),
          maxRiskScore: barakItems.length ? Math.max(...barakItems.map((x) => x.overallRiskScore)) : 0,
          avgFloodScore: avg(barakItems, (x) => x.floodHazardScore),
          highestRiskDistrict: barakItems[0]?.name ?? 'N/A',
        },
      },
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get('/risk/compare', async (req, res) => {
  const rawList = typeof req.query.districts === 'string' ? req.query.districts : 'guwahati,biswanath,haflong';
  const ids = rawList
    .split(',')
    .map((s) => sanitizeDistrictId(s))
    .filter((id): id is string => Boolean(id && DISTRICT_MAP.has(id)))
    .slice(0, 5);

  if (ids.length === 0) {
    res.status(400).json({ error: 'Provide at least one valid district id.' });
    return;
  }

  try {
    const snapshots = await Promise.all(ids.map((id) => buildDistrictSnapshot(id)));
    res.json({
      comparedAtUtc: new Date().toISOString(),
      districts: snapshots,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get('/risk/:district', async (req, res) => {
  const districtId = sanitizeDistrictId(req.params.district);
  if (!districtId || !DISTRICT_MAP.has(districtId)) {
    res.status(404).json({ error: 'District not found.' });
    return;
  }
  try {
    const snapshot = await buildDistrictSnapshot(districtId);
    const history = getRiskHistory(districtId, 20);
    res.json({ ...snapshot, history });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get('/advisor/:district', aiRateLimit, async (req, res) => {
  const districtId = sanitizeDistrictId(req.params.district);
  if (!districtId || !DISTRICT_MAP.has(districtId)) {
    res.status(404).json({ error: 'District not found.' });
    return;
  }
  try {
    const snapshot = await buildDistrictSnapshot(districtId);
    const advisory = await generateDistrictAdvisory(snapshot);
    res.json(advisory);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

const ChatRequestSchema = z.object({
  districtId: z.string().min(2).max(32),
  question: z.string().min(2).max(600),
  language: z.string().min(2).max(10).optional().default('en'),
});

router.post('/advisor/chat', aiRateLimit, async (req, res) => {
  const parsed = ChatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid chat request payload.', details: parsed.error.flatten() });
    return;
  }
  const districtId = sanitizeDistrictId(parsed.data.districtId);
  if (!districtId || !DISTRICT_MAP.has(districtId)) {
    res.status(404).json({ error: 'District not found.' });
    return;
  }
  const langCode: IndianLanguageCode = isValidLanguageCode(parsed.data.language) ? parsed.data.language : 'en';
  try {
    const snapshot = await buildDistrictSnapshot(districtId);
    const reply = await answerAdvisorChat(snapshot, parsed.data.question, langCode);
    res.json(reply);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

const LocalizeAdvisorySchema = z.object({
  districtId: z.string().min(2).max(32),
  language: z.string().min(2).max(10),
});

router.post('/advisor/localize', aiRateLimit, async (req, res) => {
  const parsed = LocalizeAdvisorySchema.safeParse(req.body);
  if (!parsed.success || !isValidLanguageCode(parsed.data.language)) {
    res.status(400).json({ error: 'Valid districtId and IndianLanguageCode are required.' });
    return;
  }
  const districtId = sanitizeDistrictId(parsed.data.districtId);
  if (!districtId || !DISTRICT_MAP.has(districtId)) {
    res.status(404).json({ error: 'District not found.' });
    return;
  }
  try {
    const snapshot = await buildDistrictSnapshot(districtId);
    const localized = await generateLocalizedAdvisory(snapshot, parsed.data.language);
    res.json(localized);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

const SimulationSchema = z.object({
  districtId: z.string().min(2).max(32),
  rainfallIntensityMmHr: z.number().min(0).max(250),
  accumulated24hMm: z.number().min(0).max(800),
  accumulated72hMm: z.number().min(0).max(1500),
  riverDischargeM3s: z.number().min(0).max(60000),
  soilSaturationPct: z.number().min(0).max(100),
  slopeDeg: z.number().min(0).max(60),
  durationHours: z.number().min(1).max(168),
  presetName: z.string().max(80).optional(),
  saveScenario: z.boolean().optional().default(false),
  scenarioTitle: z.string().max(100).optional(),
});

router.post('/simulation/run', simRateLimit, async (req, res) => {
  const parsed = SimulationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid simulation parameters.', details: parsed.error.flatten() });
    return;
  }

  const districtId = sanitizeDistrictId(parsed.data.districtId);
  if (!districtId || !DISTRICT_MAP.has(districtId)) {
    res.status(404).json({ error: 'District not found.' });
    return;
  }

  try {
    const snapshot = await buildDistrictSnapshot(districtId);
    const comparison = runSimulationComparison(
      snapshot.district,
      snapshot.risk,
      snapshot.terrain,
      snapshot.flood,
      { ...parsed.data, districtId },
    );

    let savedId: number | null = null;
    if (parsed.data.saveScenario) {
      const name = (parsed.data.scenarioTitle || parsed.data.presetName || `${snapshot.district.name} What-If`).trim();
      savedId = saveSimulationScenario(name, { ...parsed.data, districtId }, comparison);
    }

    res.json({ ...comparison, savedId });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get('/simulation/scenarios', (_req, res) => {
  res.json({ scenarios: listSimulationScenarios(20) });
});

router.get('/alerts', (_req, res) => {
  res.json({
    alerts: listAlerts(25),
    telegramConfigured: isTelegramConfigured(),
    note: 'All system-generated alerts are decision-support advisories; verify with ASDMA (1070) and IMD.',
  });
});

router.get('/alerts/history', (_req, res) => {
  res.json({ alerts: listAlerts(50) });
});

router.patch('/alerts/:id/ack', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid alert id.' });
    return;
  }
  const ok = acknowledgeAlert(id);
  if (!ok) {
    res.status(404).json({ error: 'Alert not found.' });
    return;
  }
  res.json({ acknowledged: true, id });
});

const TelegramTestSchema = z.object({
  districtId: z.string().min(2).max(32),
});

router.post('/alerts/test-telegram', alertRateLimit, async (req, res) => {
  const parsed = TelegramTestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request payload.' });
    return;
  }
  const districtId = sanitizeDistrictId(parsed.data.districtId);
  const district = districtId ? DISTRICT_MAP.get(districtId) : undefined;
  if (!district) {
    res.status(404).json({ error: 'District not found.' });
    return;
  }

  const snapshot = await buildDistrictSnapshot(district.id);
  const result = await dispatchTelegramAdvisory({
    districtId: district.id,
    districtName: `${district.name} (${district.districtName})`,
    severity: snapshot.risk.alertLevel,
    title: `Advisory Watch — ${district.name}`,
    message: `Compound index ${snapshot.risk.overallRiskScore.toFixed(1)}/100 (Flood ${snapshot.risk.floodHazardScore.toFixed(1)}, Landslide ${snapshot.risk.landslideSusceptibilityScore.toFixed(1)}). 24h Rain: ${snapshot.weather.rain24hMm.toFixed(1)} mm.`,
    forceTest: true,
  });
  res.json(result);
});

router.get('/satellite/sources', (_req, res) => {
  res.json({
    sources: SATELLITE_SOURCES,
    disclaimer:
      'GeoGuardian Nexus X provides open satellite metadata and integration-ready Copernicus/Open-Meteo pipelines. Optical/SAR passes are scheduled, not real-time video streams.',
  });
});

const ReportSchema = z.object({
  districtId: z.string().min(2).max(32),
  format: z.enum(['json', 'csv', 'geojson']).optional().default('json'),
  simulatedRisk: z.custom<RiskAssessment>().optional(),
});

router.post('/reports/generate', async (req, res) => {
  const parsed = ReportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid report request.' });
    return;
  }
  const districtId = sanitizeDistrictId(parsed.data.districtId);
  if (!districtId || !DISTRICT_MAP.has(districtId)) {
    res.status(404).json({ error: 'District not found.' });
    return;
  }

  const snapshot = await buildDistrictSnapshot(districtId);
  const activeRisk = parsed.data.simulatedRisk ?? snapshot.risk;

  if (parsed.data.format === 'geojson') {
    res.json({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: [snapshot.district.lon, snapshot.district.lat],
          },
          properties: {
            id: snapshot.district.id,
            name: snapshot.district.name,
            districtName: snapshot.district.districtName,
            basin: snapshot.district.basin,
            overallRiskScore: activeRisk.overallRiskScore,
            alertLevel: activeRisk.alertLevel,
            floodHazardScore: activeRisk.floodHazardScore,
            landslideSusceptibilityScore: activeRisk.landslideSusceptibilityScore,
            rain24hMm: snapshot.weather.rain24hMm,
            modelledDischargeM3s: snapshot.flood.modelledDischargeM3s,
            elevationM: snapshot.terrain.elevationM,
            isSimulation: activeRisk.isSimulation,
            generatedAtUtc: new Date().toISOString(),
          },
        },
      ],
    });
    return;
  }

  if (parsed.data.format === 'csv') {
    const headers = [
      'district_id',
      'district_name',
      'basin',
      'latitude',
      'longitude',
      'overall_risk_score',
      'alert_level',
      'flood_hazard_score',
      'landslide_susceptibility_score',
      'exposure_score',
      'vulnerability_score',
      'rain_24h_mm',
      'rain_72h_mm',
      'modelled_discharge_m3s',
      'elevation_m',
      'slope_deg',
      'is_simulation',
      'generated_at_utc',
    ];
    const row = [
      snapshot.district.id,
      `"${snapshot.district.name} (${snapshot.district.districtName})"`,
      snapshot.district.basin,
      snapshot.district.lat,
      snapshot.district.lon,
      activeRisk.overallRiskScore,
      activeRisk.alertLevel,
      activeRisk.floodHazardScore,
      activeRisk.landslideSusceptibilityScore,
      activeRisk.exposureScore,
      activeRisk.vulnerabilityScore,
      snapshot.weather.rain24hMm,
      snapshot.weather.rain72hMm,
      snapshot.flood.modelledDischargeM3s ?? 'UNAVAILABLE',
      snapshot.terrain.elevationM,
      snapshot.terrain.slopeDeg,
      activeRisk.isSimulation,
      new Date().toISOString(),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="geoguardian-${snapshot.district.id}-report.csv"`);
    res.send(`${headers.join(',')}\n${row.join(',')}\n`);
    return;
  }

  res.json({
    generatedAtUtc: new Date().toISOString(),
    snapshot,
    activeRisk,
    emergencyContacts: VERIFIED_EMERGENCY_CONTACTS,
  });
});

router.get('/system/data-health', (_req, res) => {
  const anyStale =
    apiHealthTracker.weather !== 'FRESH' ||
    apiHealthTracker.flood !== 'FRESH' ||
    apiHealthTracker.elevation !== 'FRESH';

  res.json({
    overallStatus: anyStale ? 'DEGRADED' : 'OPERATIONAL',
    geminiConfigured: isGeminiConfigured(),
    geminiModel: getGeminiModelName(),
    telegramConfigured: isTelegramConfigured(),
    openMeteoWeatherStatus: apiHealthTracker.weather,
    openMeteoFloodStatus: apiHealthTracker.flood,
    openMeteoElevationStatus: apiHealthTracker.elevation,
    cacheEntriesCount: countCacheEntries(),
    lastRefreshUtc: new Date().toISOString(),
    uptimeSeconds: Math.round((Date.now() - processStartedAt) / 1000),
  });
});

router.get('/system/diagnostics', (_req, res) => {
  res.json({
    modelVersion: RISK_MODEL_VERSION,
    nodeVersion: process.version,
    cacheEntries: countCacheEntries(),
    recentEvents: getRecentSystemEvents(20),
    geminiConfigured: isGeminiConfigured(),
    telegramConfigured: isTelegramConfigured(),
    utcTime: new Date().toISOString(),
  });
});

// ==========================================
// v2.0 — ANIS AI, 22 Languages, Knowledge & Offline
// ==========================================

router.get('/anis/status', (_req, res) => {
  res.json({
    name: 'ANIS AI',
    version: '2.0.0',
    geminiConfigured: isGeminiConfigured(),
    geminiModel: getGeminiModelName(),
    supportedLanguagesCount: EIGHTH_SCHEDULE_LANGUAGES.length + 1,
    eighthScheduleCount: EIGHTH_SCHEDULE_LANGUAGES.length,
    monitor: getAnisMonitorStatus(),
    utcTime: new Date().toISOString(),
  });
});

const AnisChatSchema = z.object({
  districtId: z.string().min(2).max(32),
  question: z.string().min(1).max(800),
  language: z.string().min(2).max(10).optional().default('auto'),
  toneStyle: z.enum(['formal', 'conversational', 'simple', 'technical']).optional().default('conversational'),
  appContext: z
    .object({
      activeTab: z.string().max(40).optional(),
      isSimulationActive: z.boolean().optional(),
      isOnline: z.boolean().optional(),
      hardwareProfile: z.enum(['LOW_RESOURCE', 'BALANCED', 'HIGH_PERFORMANCE']).optional(),
      offlineDistrictIds: z.array(z.string().max(32)).max(20).optional(),
      simulationSummary: z
        .object({
          rainfallIntensityMmHr: z.number(),
          accumulated24hMm: z.number(),
          riverDischargeM3s: z.number(),
          presetName: z.string().max(80).optional(),
        })
        .optional(),
    })
    .optional(),
});

router.post('/anis/chat', aiRateLimit, async (req, res) => {
  const parsed = AnisChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid ANIS chat payload.', details: parsed.error.flatten() });
    return;
  }
  const districtId = sanitizeDistrictId(parsed.data.districtId);
  if (!districtId || !DISTRICT_MAP.has(districtId)) {
    res.status(404).json({ error: 'District not found.' });
    return;
  }
  const langParam = parsed.data.language;
  const preferredLanguage: IndianLanguageCode | 'auto' =
    langParam === 'auto' ? 'auto' : isValidLanguageCode(langParam) ? langParam : 'en';

  try {
    const snapshot = await buildDistrictSnapshot(districtId);
    const reply = await runAnisChat({
      snapshot,
      question: parsed.data.question,
      preferredLanguage,
      toneStyle: parsed.data.toneStyle,
      appContext: parsed.data.appContext,
    });
    res.json(reply);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get('/anis/briefing', aiRateLimit, async (req, res) => {
  const rawDistrict = typeof req.query.district === 'string' ? req.query.district : 'guwahati';
  const districtId = sanitizeDistrictId(rawDistrict);
  if (!districtId || !DISTRICT_MAP.has(districtId)) {
    res.status(404).json({ error: 'District not found.' });
    return;
  }
  const rawType = typeof req.query.type === 'string' ? req.query.type : 'MORNING';
  const allowedTypes: AnisBriefingType[] = [
    'MORNING',
    'EVENING',
    'SEVERE_WEATHER_CHANGE',
    'DISTRICT_RISK_CHANGE',
    'SYSTEM_HEALTH',
  ];
  const briefingType: AnisBriefingType = allowedTypes.includes(rawType as AnisBriefingType)
    ? (rawType as AnisBriefingType)
    : 'MORNING';

  const rawLang = typeof req.query.language === 'string' ? req.query.language : 'en';
  const langCode: IndianLanguageCode = isValidLanguageCode(rawLang) ? rawLang : 'en';

  try {
    const snapshot = await buildDistrictSnapshot(districtId);
    const anyStale =
      apiHealthTracker.weather !== 'FRESH' ||
      apiHealthTracker.flood !== 'FRESH' ||
      apiHealthTracker.elevation !== 'FRESH';
    const health: SystemDataHealth = {
      overallStatus: anyStale ? 'DEGRADED' : 'OPERATIONAL',
      geminiConfigured: isGeminiConfigured(),
      geminiModel: getGeminiModelName(),
      telegramConfigured: isTelegramConfigured(),
      openMeteoWeatherStatus: apiHealthTracker.weather,
      openMeteoFloodStatus: apiHealthTracker.flood,
      openMeteoElevationStatus: apiHealthTracker.elevation,
      cacheEntriesCount: countCacheEntries(),
      lastRefreshUtc: new Date().toISOString(),
      uptimeSeconds: Math.round((Date.now() - processStartedAt) / 1000),
    };
    const briefing = await generateAnisBriefing({
      type: briefingType,
      snapshot,
      language: langCode,
      dataHealth: health,
    });
    res.json(briefing);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get('/anis/intelligence/feed', (_req, res) => {
  res.json({
    events: getAnisIntelligenceFeed(30),
    monitor: getAnisMonitorStatus(),
  });
});

router.patch('/anis/intelligence/:id/ack', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid event id.' });
    return;
  }
  const ok = acknowledgeAnisMonitorEvent(id);
  if (!ok) {
    res.status(404).json({ error: 'Event not found.' });
    return;
  }
  res.json({ acknowledged: true, id });
});

router.get('/anis/monitor/status', (_req, res) => {
  res.json(getAnisMonitorStatus());
});

router.post('/anis/monitor/scan', simRateLimit, async (_req, res) => {
  try {
    const result = await runAnisMonitorScan(true);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get('/languages', (_req, res) => {
  res.json({
    operationalDefault: ENGLISH_SPEC,
    eighthSchedule: EIGHTH_SCHEDULE_LANGUAGES,
    totalCount: EIGHTH_SCHEDULE_LANGUAGES.length + 1,
  });
});

router.get('/languages/capabilities', (_req, res) => {
  res.json({
    capabilities: getLanguageCapabilities(),
    disclosure:
      'Support ratings reflect actual testing and browser voice availability; OS voice packs vary per device.',
  });
});

const DetectLanguageSchema = z.object({
  text: z.string().min(1).max(1000),
});

router.post('/languages/detect', (req, res) => {
  const parsed = DetectLanguageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Text required for detection.' });
    return;
  }
  res.json(detectLanguageFromText(parsed.data.text));
});

const LanguageFeedbackSchema = z.object({
  languageCode: z.string().min(2).max(10),
  originalText: z.string().min(1).max(600),
  suggestedCorrection: z.string().min(1).max(600),
  contextArea: z.string().max(80).optional().default('advisory'),
});

router.get('/languages/feedback', (_req, res) => {
  res.json({ feedback: listLanguageFeedback(30) });
});

router.post('/languages/feedback', simRateLimit, (req, res) => {
  const parsed = LanguageFeedbackSchema.safeParse(req.body);
  if (!parsed.success || !isValidLanguageCode(parsed.data.languageCode)) {
    res.status(400).json({ error: 'Valid language code, original text, and suggested correction are required.' });
    return;
  }
  const saved = insertLanguageFeedback(
    parsed.data.languageCode,
    parsed.data.originalText.trim(),
    parsed.data.suggestedCorrection.trim(),
    parsed.data.contextArea.trim(),
  );
  res.json(saved);
});

router.get('/knowledge/search', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const category = typeof req.query.category === 'string' ? req.query.category : undefined;
  res.json({ articles: searchLocalKnowledge(q, category) });
});

router.get('/offline/status', (_req, res) => {
  res.json(getOfflineStatusSummary());
});

router.get('/offline/datasets', (_req, res) => {
  res.json(getOfflineStatusSummary());
});

const OfflineDownloadSchema = z.object({
  districtId: z.string().min(2).max(32),
});

router.post('/offline/download', simRateLimit, async (req, res) => {
  const parsed = OfflineDownloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid districtId.' });
    return;
  }
  const districtId = sanitizeDistrictId(parsed.data.districtId);
  if (!districtId || !DISTRICT_MAP.has(districtId)) {
    res.status(404).json({ error: 'District not found.' });
    return;
  }
  try {
    const pkg = await buildAndSaveOfflinePackage(districtId);
    res.json(pkg);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get('/offline/datasets/:id', (req, res) => {
  const districtId = sanitizeDistrictId(req.params.id);
  if (!districtId) {
    res.status(400).json({ error: 'Invalid dataset id.' });
    return;
  }
  const pkg = getOfflineDatasetById(districtId);
  if (!pkg) {
    res.status(404).json({ error: 'Offline package not found.' });
    return;
  }
  res.json(pkg);
});

router.delete('/offline/datasets/:id', (req, res) => {
  const districtId = sanitizeDistrictId(req.params.id);
  if (!districtId) {
    res.status(400).json({ error: 'Invalid dataset id.' });
    return;
  }
  const deleted = removeOfflineDatasetById(districtId);
  if (!deleted) {
    res.status(404).json({ error: 'Offline package not found.' });
    return;
  }
  res.json({ deleted: true, districtId });
});

router.get('/sync/status', (_req, res) => {
  const summary = getOfflineStatusSummary();
  res.json({
    onlineFeeds: {
      weather: apiHealthTracker.weather,
      flood: apiHealthTracker.flood,
      elevation: apiHealthTracker.elevation,
    },
    cachedOfflineDistricts: summary.savedDistrictCount,
    totalOfflineBytes: summary.totalStoredBytes,
    serverUtcTime: new Date().toISOString(),
  });
});

router.post('/sync/run', simRateLimit, async (_req, res) => {
  try {
    const syncResult = await runConnectivitySync();
    res.json(syncResult);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ==========================================
// v3.0 — ANIS VOICE CORE X, Community Moderation & Geointelligence
// ==========================================

const voiceRateLimit = createRateLimiter({ windowMs: 60_000, max: 30, keyPrefix: 'voice' });

router.get('/voice/registry', (_req, res) => {
  res.json({
    registry: buildLanguageRegistry(),
    disclosure:
      'Voice provider statuses reflect actual configured adapters and installed model weights. Local IndicF5/IndicConformer weights are marked un-installed unless mounted.',
    utcTime: new Date().toISOString(),
  });
});

router.get('/voice/samples', (_req, res) => {
  res.json({ samples: VOICE_LAB_TEST_SAMPLES });
});

router.get('/voice/phrasebook', (_req, res) => {
  res.json({
    languages: buildEmergencyPhrasebook(),
    totalLanguages: EIGHTH_SCHEDULE_LANGUAGES.length + 1,
    utcTime: new Date().toISOString(),
  });
});

const VoiceSynthesizeSchema = z.object({
  text: z.string().min(1).max(1600),
  languageCode: z.string().min(2).max(10).default('en'),
  provider: z
    .enum(['auto', 'gemini_tts', 'os_browser', 'bhashini_online', 'indic_speak', 'indicf5_local'])
    .optional()
    .default('auto'),
  voiceId: z.enum(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']).optional().default('Kore'),
  toneStyle: z.enum(['formal', 'conversational', 'simple', 'technical']).optional().default('conversational'),
});

router.post('/voice/synthesize', voiceRateLimit, async (req, res) => {
  const parsed = VoiceSynthesizeSchema.safeParse(req.body);
  if (!parsed.success || !isValidLanguageCode(parsed.data.languageCode)) {
    res.status(400).json({ error: 'Valid text and supported languageCode are required.' });
    return;
  }
  const result = await synthesizeSpeech({
    text: parsed.data.text,
    languageCode: parsed.data.languageCode,
    provider: parsed.data.provider,
    voiceId: parsed.data.voiceId,
    toneStyle: parsed.data.toneStyle,
  });
  recordAuditLog(
    'client',
    'VOICE_SYNTHESIS',
    `${result.languageCode}:${result.providerUsed}`,
    result.success ? `OK ${result.latencyMs}ms` : `ERR:${result.errorCode}`,
  );
  res.json(result);
});

const VoiceTranscribeSchema = z.object({
  audioBase64: z.string().min(16).max(6_500_000),
  mimeType: z.enum(['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/wav', 'audio/mpeg']),
  languageHint: z.string().min(2).max(10).optional().default('auto'),
  provider: z
    .enum(['auto', 'gemini_transcribe', 'browser_speech', 'indicconformer_local', 'bhashini_asr'])
    .optional()
    .default('auto'),
});

router.post('/voice/transcribe', voiceRateLimit, async (req, res) => {
  const parsed = VoiceTranscribeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid base64 audio (<5MB) and supported audio mimeType are required.' });
    return;
  }
  const hint =
    parsed.data.languageHint === 'auto'
      ? 'auto'
      : isValidLanguageCode(parsed.data.languageHint)
        ? parsed.data.languageHint
        : 'auto';

  const result = await transcribeAudio({
    audioBase64: parsed.data.audioBase64,
    mimeType: parsed.data.mimeType,
    languageHint: hint,
    provider: parsed.data.provider,
  });
  recordAuditLog(
    'client',
    'VOICE_TRANSCRIBE',
    `${result.detectedLanguageCode}:${result.providerUsed}`,
    result.success ? `OK ${result.latencyMs}ms` : `ERR:${result.errorDetail ?? 'failed'}`,
  );
  res.json(result);
});

const VoiceTestSuiteSchema = z.object({
  languages: z.array(z.string().min(2).max(10)).max(23).optional(),
  probeLiveTts: z.boolean().optional().default(false),
});

router.post('/voice/test-suite', voiceRateLimit, async (req, res) => {
  const parsed = VoiceTestSuiteSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid test-suite request payload.' });
    return;
  }
  const validLangs = parsed.data.languages?.filter((l): l is IndianLanguageCode =>
    isValidLanguageCode(l),
  );
  const report = await runVoiceLabSuite({
    languages: validLangs?.length ? validLangs : undefined,
    probeLiveTts: parsed.data.probeLiveTts,
  });
  res.json(report);
});

const VoiceBroadcastSchema = z.object({
  districtId: z.string().min(2).max(32),
  languageCode: z.string().min(2).max(10).default('en'),
  toneStyle: z.enum(['formal', 'conversational', 'simple', 'technical']).optional().default('formal'),
});

router.post('/voice/broadcast', voiceRateLimit, async (req, res) => {
  const parsed = VoiceBroadcastSchema.safeParse(req.body);
  if (!parsed.success || !isValidLanguageCode(parsed.data.languageCode)) {
    res.status(400).json({ error: 'Valid districtId and supported languageCode are required.' });
    return;
  }
  const districtId = sanitizeDistrictId(parsed.data.districtId);
  if (!districtId || !DISTRICT_MAP.has(districtId)) {
    res.status(404).json({ error: 'District not found.' });
    return;
  }
  try {
    const snapshot = await buildDistrictSnapshot(districtId);
    const result = await generateDualSpeakerBroadcast({
      snapshot,
      languageCode: parsed.data.languageCode,
      toneStyle: parsed.data.toneStyle,
    });
    recordAuditLog(
      'operator',
      'RADIO_BROADCAST_SYNTH',
      `${result.districtId}:${result.languageCode}`,
      result.success ? `OK ${result.latencyMs}ms` : `ERR:${result.errorDetail ?? 'failed'}`,
    );
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

const MonitorConfigSchema = z.object({
  intervalMinutes: z.number().min(1).max(60).optional(),
  quietHoursEnabled: z.boolean().optional(),
  quietStartHourIst: z.number().int().min(0).max(23).optional(),
  quietEndHourIst: z.number().int().min(0).max(23).optional(),
});

router.post('/anis/monitor/config', simRateLimit, (req, res) => {
  const parsed = MonitorConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid monitor configuration.' });
    return;
  }
  const updated = updateAnisMonitorConfig(parsed.data);
  recordAuditLog('operator', 'MONITOR_CONFIG_UPDATE', 'anisMonitor', JSON.stringify(parsed.data));
  res.json(updated);
});

router.get('/community/reports', (_req, res) => {
  res.json({
    reports: listCommunityReports(40),
    policyNote:
      'All citizen submissions default to UNVERIFIED until reviewed. Never treat UNVERIFIED community notes as official ASDMA/IMD alerts.',
  });
});

const CommunityReportCreateSchema = z.object({
  districtId: z.string().min(2).max(32),
  reportType: z.enum(['WATER_LEVEL', 'ROAD_BLOCKED', 'LANDSLIDE_SIGN', 'SHELTER_UPDATE', 'GENERAL']),
  description: z.string().min(6).max(600),
  waterLevelCm: z.number().min(0).max(2000).nullable().optional(),
  locationNote: z.string().max(160).optional().default(''),
  locationConsented: z.boolean().optional().default(false),
  reporterAlias: z.string().min(2).max(48).optional().default('Community Observer'),
});

router.post('/community/reports', simRateLimit, (req, res) => {
  const parsed = CommunityReportCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid community observation payload.', details: parsed.error.flatten() });
    return;
  }
  const districtId = sanitizeDistrictId(parsed.data.districtId);
  const district = districtId ? DISTRICT_MAP.get(districtId) : undefined;
  if (!district) {
    res.status(404).json({ error: 'District not found.' });
    return;
  }
  const created = insertCommunityReport({
    districtId: district.id,
    districtName: `${district.name} (${district.districtName})`,
    reportType: parsed.data.reportType,
    description: parsed.data.description.trim(),
    waterLevelCm: parsed.data.waterLevelCm ?? null,
    locationNote: parsed.data.locationNote.trim() || 'District area',
    locationConsented: parsed.data.locationConsented,
    reporterAlias: parsed.data.reporterAlias.trim(),
  });
  recordAuditLog('citizen', 'COMMUNITY_REPORT_SUBMITTED', district.id, `Report #${created.id} queued as UNVERIFIED`);
  res.status(201).json(created);
});

const CommunityModerateSchema = z.object({
  status: z.enum(['UNVERIFIED', 'VERIFIED', 'REJECTED']),
  moderationNote: z.string().max(240).optional(),
});

router.patch('/community/reports/:id/moderate', simRateLimit, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid report id.' });
    return;
  }
  const parsed = CommunityModerateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid moderation status.' });
    return;
  }
  const updated = moderateCommunityReport(id, parsed.data.status, parsed.data.moderationNote);
  if (!updated) {
    res.status(404).json({ error: 'Community report not found.' });
    return;
  }
  recordAuditLog('moderator', 'COMMUNITY_REPORT_MODERATED', `report:${id}`, `Status -> ${parsed.data.status}`);
  res.json({ id, status: parsed.data.status, updated: true });
});

router.get('/geointel/watershed/:district', async (req, res) => {
  const districtId = sanitizeDistrictId(req.params.district);
  if (!districtId || !DISTRICT_MAP.has(districtId)) {
    res.status(404).json({ error: 'District not found.' });
    return;
  }
  try {
    const analysis = await getWatershedAnalysis(districtId);
    res.json(analysis);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

const CrossSectionSchema = z.object({
  latA: z.number().min(20).max(32),
  lonA: z.number().min(86).max(98),
  latB: z.number().min(20).max(32),
  lonB: z.number().min(86).max(98),
  points: z.number().int().min(3).max(21).optional().default(9),
});

router.post('/geointel/cross-section', simRateLimit, async (req, res) => {
  const parsed = CrossSectionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Coordinates must lie within Assam/Northeast India bounds.' });
    return;
  }
  try {
    const profile = await getTerrainCrossSection(
      parsed.data.latA,
      parsed.data.lonA,
      parsed.data.latB,
      parsed.data.lonB,
      parsed.data.points,
    );
    res.json(profile);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get('/geointel/historical-events', (_req, res) => {
  res.json({
    events: HISTORICAL_ASSAM_EVENTS,
    disclaimer:
      'Documented Assam monsoon events curated from ASDMA, CWC, IMD, and GSI reports. Synthetic flood heights are never invented.',
  });
});

router.get('/geointel/forecast-accuracy/:district', async (req, res) => {
  const districtId = sanitizeDistrictId(req.params.district);
  if (!districtId || !DISTRICT_MAP.has(districtId)) {
    res.status(404).json({ error: 'District not found.' });
    return;
  }
  try {
    const accuracy = await computeForecastAccuracy(districtId);
    res.json(accuracy);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get('/geointel/facilities/:district', (req, res) => {
  const districtId = sanitizeDistrictId(req.params.district);
  if (!districtId || !DISTRICT_MAP.has(districtId)) {
    res.status(404).json({ error: 'District not found.' });
    return;
  }
  const lat = req.query.lat ? Number(req.query.lat) : undefined;
  const lon = req.query.lon ? Number(req.query.lon) : undefined;
  res.json(findDistrictCriticalFacilities(districtId, lat, lon));
});

router.get('/geointel/models', (_req, res) => {
  res.json({
    models: getLocalModelInventory(),
    hardwareGuidance:
      'Online neural TTS/ASR uses Google AI Studio keys when configured on the server; heavy local IndicF5/IndicConformer checkpoints require dedicated GPU/RAM worker mounts.',
  });
});

router.get('/geointel/audit-logs', (_req, res) => {
  res.json({ logs: listAuditLogs(40) });
});

export default router;


