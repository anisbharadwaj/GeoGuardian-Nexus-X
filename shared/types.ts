export type DataClassification =
  | 'LIVE_OBSERVATION'
  | 'WEATHER_FORECAST'
  | 'MODELLED_ESTIMATE'
  | 'HISTORICAL_BASELINE'
  | 'SIMULATED_SCENARIO'
  | 'CACHED_FALLBACK'
  | 'UNAVAILABLE';

export type FreshnessStatus = 'FRESH' | 'STALE' | 'UNAVAILABLE';

export type AlertLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'VERY HIGH' | 'CRITICAL';

export type RiverBasin = 'Brahmaputra' | 'Barak';

export type SupportedLanguage = IndianLanguageCode;

export interface DataProvenance {
  source: string;
  classification: DataClassification;
  fetchedAtUtc: string;
  location: string;
  units: string;
  status: FreshnessStatus;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  notes: string;
}

export interface InfrastructureCounts {
  hospitals: number;
  schools: number;
  bridges: number;
  shelters: number;
  sourceNote: string;
}

export interface DistrictMetadata {
  id: string;
  name: string;
  districtName: string;
  assameseName: string;
  basin: RiverBasin;
  subBasin: string;
  lat: number;
  lon: number;
  typicalSlopeDeg: number;
  elevationFallbackM: number;
  riverProximityKm: number;
  soilType: string;
  soilPermeabilityIndex: number; // 0-1 (higher = lower permeability / faster runoff & saturation)
  landCover: string;
  landCoverRiskIndex: number; // 0-1
  geologicalSusceptibility: number; // 0-1
  historicalLandslideIndex: number; // 0-1
  populationEstimate: number;
  populationDensityPerKm2: number;
  populationDatasetYear: number;
  vulnerabilityIndex: number; // 0-1 socio-infrastructural vulnerability
  floodProneZoneNote: string;
  infrastructure: InfrastructureCounts;
  primaryRiver: string;
}

export interface DailyWeatherPoint {
  date: string;
  rainMm: number;
  precipProbabilityMax: number;
  tempMaxC: number;
  tempMinC: number;
  historicalNormalMm: number;
}

export interface WeatherTelemetry {
  districtId: string;
  temperatureC: number;
  relativeHumidityPct: number;
  windSpeedKmh: number;
  windDirectionDeg: number;
  surfacePressureHpa: number;
  cloudCoverPct: number;
  currentPrecipitationMmHr: number;
  rain24hMm: number;
  rain72hMm: number;
  precipProbabilityPct: number;
  rainfallAnomalyPct: number | null;
  forecast7Day: DailyWeatherPoint[];
  provenance: DataProvenance;
}

export interface DailyDischargePoint {
  date: string;
  dischargeM3s: number | null;
  meanM3s: number | null;
  maxM3s: number | null;
  isForecast: boolean;
}

export interface FloodTelemetry {
  districtId: string;
  modelledDischargeM3s: number | null;
  historicalMeanDischargeM3s: number | null;
  dischargeAnomalyRatio: number | null;
  dischargeSeries: DailyDischargePoint[];
  elevationM: number;
  riverProximityKm: number;
  floodProneZone: string;
  officialGaugeStatus: string;
  provenance: DataProvenance;
}

export interface TerrainTelemetry {
  districtId: string;
  elevationM: number;
  slopeDeg: number;
  curvatureIndex: number;
  soilType: string;
  landCover: string;
  geologicalSusceptibility: number;
  drainageProximityKm: number;
  demSource: string;
  provenance: DataProvenance;
}

export interface ContributingFactor {
  name: string;
  category: 'FLOOD' | 'LANDSLIDE' | 'EXPOSURE' | 'WEATHER';
  contributionPct: number;
  inputValue: string;
  explanation: string;
}

export interface RiskAssessment {
  districtId: string;
  districtName: string;
  basin: RiverBasin;
  isSimulation: boolean;
  floodHazardScore: number;
  landslideSusceptibilityScore: number;
  rainfallIntensityRisk: number;
  riverConditionRisk: number;
  compoundHazardScore: number;
  exposureScore: number;
  vulnerabilityScore: number;
  overallRiskScore: number;
  alertLevel: AlertLevel;
  alertGlyph: string;
  exposedPopulationEstimate: number;
  potentiallyAffectedFacilities: number;
  confidenceClassification: 'HIGH' | 'MEDIUM' | 'LOW';
  contributingFactors: ContributingFactor[];
  missingInformation: string[];
  modelLimitations: string[];
  recommendedActions: string[];
  provisionalThresholdsNote: string;
  modelVersion: string;
  calculatedAtUtc: string;
}

export interface DistrictSnapshot {
  district: DistrictMetadata;
  weather: WeatherTelemetry;
  flood: FloodTelemetry;
  terrain: TerrainTelemetry;
  risk: RiskAssessment;
}

export interface AdvisorOutput {
  district: string;
  hazard_type: string;
  risk_level: AlertLevel;
  risk_score: number;
  assessment_summary: string;
  contributing_factors: string[];
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  limitations: string[];
  recommended_actions: string[];
  english_advisory: string;
  assamese_advisory: string;
  hindi_advisory: string;
  data_sources: string[];
  mode: 'GEMINI_AI' | 'RULE_BASED_FALLBACK';
  model_used: string;
  generated_at_utc: string;
}

export interface SimulationInput {
  districtId: string;
  rainfallIntensityMmHr: number;
  accumulated24hMm: number;
  accumulated72hMm: number;
  riverDischargeM3s: number;
  soilSaturationPct: number;
  slopeDeg: number;
  durationHours: number;
  presetName?: string;
}

export interface SimulationComparison {
  districtId: string;
  districtName: string;
  baseline: RiskAssessment;
  simulated: RiskAssessment;
  deltaOverall: number;
  deltaFlood: number;
  deltaLandslide: number;
  label: string;
  disclaimer: string;
}

export interface AlertRecord {
  id: number;
  districtId: string;
  districtName: string;
  severity: AlertLevel;
  title: string;
  message: string;
  source: string;
  isAdvisory: boolean;
  acknowledged: boolean;
  createdAtUtc: string;
}

export interface SatelliteSourceInfo {
  id: string;
  name: string;
  sensorType: 'SAR_RADAR' | 'OPTICAL' | 'DEM_ELEVATION' | 'PRECIPITATION';
  provider: string;
  spatialResolution: string;
  revisitCadence: string;
  cloudPenetration: boolean;
  realTimeStatus: string;
  capabilities: string[];
  limitations: string;
  portalUrl: string;
}

export interface ElevationGridResponse {
  rows: number;
  cols: number;
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
  elevationsM: number[];
  source: string;
  classification: DataClassification;
  fetchedAtUtc: string;
}

export interface EmergencyContact {
  id: string;
  agency: string;
  scope: 'NATIONAL' | 'STATE_ASSAM' | 'MEDICAL_RESCUE' | 'DDMA_PORTAL';
  number: string;
  description: string;
  sourceUrl: string;
  verifiedDate: string;
}

export interface SystemDataHealth {
  overallStatus: 'OPERATIONAL' | 'DEGRADED' | 'OFFLINE_CACHE';
  geminiConfigured: boolean;
  geminiModel: string;
  telegramConfigured: boolean;
  openMeteoWeatherStatus: FreshnessStatus;
  openMeteoFloodStatus: FreshnessStatus;
  openMeteoElevationStatus: FreshnessStatus;
  cacheEntriesCount: number;
  lastRefreshUtc: string;
  uptimeSeconds: number;
}

// ==========================================
// GeoGuardian v2.0 — ANIS AI & 22 Languages
// ==========================================

export type IndianLanguageCode =
  | 'en'
  | 'as'
  | 'bn'
  | 'brx'
  | 'doi'
  | 'gu'
  | 'hi'
  | 'kn'
  | 'ks'
  | 'kok'
  | 'mai'
  | 'ml'
  | 'mni'
  | 'mr'
  | 'ne'
  | 'or'
  | 'pa'
  | 'sa'
  | 'sat'
  | 'sd'
  | 'ta'
  | 'te'
  | 'ur';

export type AnisState =
  | 'IDLE'
  | 'LISTENING'
  | 'UNDERSTANDING'
  | 'ANALYSING'
  | 'SPEAKING'
  | 'MONITORING'
  | 'OFFLINE'
  | 'ERROR';

export type AnisToneStyle = 'formal' | 'conversational' | 'simple' | 'technical';

export type AnisActionType =
  | 'SELECT_DISTRICT'
  | 'SWITCH_TAB'
  | 'TOGGLE_LAYER'
  | 'RUN_PRESET_SIMULATION'
  | 'RESET_SIMULATION'
  | 'CHANGE_LANGUAGE'
  | 'DOWNLOAD_OFFLINE_DISTRICT'
  | 'REFRESH_TELEMETRY'
  | 'OPEN_LIVE_DEMO'
  | 'READ_BRIEFING';

export interface AnisAction {
  type: AnisActionType;
  label: string;
  payload: Record<string, string | boolean | number>;
  requiresConfirmation?: boolean;
  confirmationPrompt?: string;
}

export interface AnisAppContextSummary {
  activeTab: string;
  selectedDistrictId: string;
  isSimulationActive: boolean;
  activeLanguage: IndianLanguageCode;
  toneStyle: AnisToneStyle;
  isOnline: boolean;
  hardwareProfile: HardwareProfileMode;
  offlineDistrictIds: string[];
  recentDistrictIds?: string[];
  simulationSummary?: {
    rainfallIntensityMmHr: number;
    accumulated24hMm: number;
    riverDischargeM3s: number;
    presetName?: string;
  };
}

export interface AnisChatResponse {
  answer: string;
  detectedLanguage: IndianLanguageCode;
  responseLanguage: IndianLanguageCode;
  languageName: string;
  nativeLanguageName: string;
  mode: 'GEMINI_AI' | 'RULE_BASED_FALLBACK' | 'OFFLINE_DETERMINISTIC';
  modelUsed: string;
  actions: AnisAction[];
  dataSources: string[];
  limitations: string[];
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  generatedAtUtc: string;
}

export type AnisBriefingType =
  | 'MORNING'
  | 'EVENING'
  | 'SEVERE_WEATHER_CHANGE'
  | 'DISTRICT_RISK_CHANGE'
  | 'SYSTEM_HEALTH';

export interface AnisBriefing {
  id?: number;
  type: AnisBriefingType;
  districtId: string;
  districtName: string;
  language: IndianLanguageCode;
  headline: string;
  summary: string;
  recommendations: string[];
  alertLevel: AlertLevel;
  overallRiskScore: number;
  mode: 'GEMINI_AI' | 'RULE_BASED_FALLBACK';
  generatedAtUtc: string;
}

export interface AnisMonitorEvent {
  id: number;
  districtId: string;
  districtName: string;
  eventType:
    | 'RISK_DELTA'
    | 'RAINFALL_SURGE'
    | 'DISCHARGE_SURGE'
    | 'FRESHNESS_CHANGE'
    | 'BASELINE_SCAN';
  severity: AlertLevel;
  summary: string;
  previousScore: number | null;
  currentScore: number;
  createdAtUtc: string;
  acknowledged: boolean;
}

export interface AnisMonitorStatus {
  enabled: boolean;
  intervalMs: number;
  lastScanUtc: string | null;
  lastScanDistrictsChecked: number;
  totalEventsEmitted: number;
  cooldownMinutes: number;
}

export interface OfflineDatasetPackage {
  districtId: string;
  districtName: string;
  basin: RiverBasin;
  version: string;
  downloadedAtUtc: string;
  originalDataTimestampUtc: string;
  sizeBytes: number;
  licenseNote: string;
  snapshot: DistrictSnapshot;
  emergencyContacts: EmergencyContact[];
  knowledgeSummary: string[];
}

export interface LanguageCapabilityItem {
  code: IndianLanguageCode;
  bcp47: string;
  englishName: string;
  nativeName: string;
  script: string;
  supportStatus: 'FULLY_TESTED' | 'PARTIALLY_TESTED' | 'TEXT_ONLY' | 'VOICE_MODEL_UNAVAILABLE';
  geminiSupported: boolean;
  offlineTemplateAvailable: boolean;
  recommendedNotes: string;
}

export interface LanguageFeedbackRecord {
  id: number;
  languageCode: string;
  originalText: string;
  suggestedCorrection: string;
  contextArea: string;
  submittedAtUtc: string;
}

export type HardwareProfileMode = 'LOW_RESOURCE' | 'BALANCED' | 'HIGH_PERFORMANCE';

export interface HardwareProfileInfo {
  recommendedMode: HardwareProfileMode;
  cpuCores: number;
  deviceMemoryGb: number | null;
  webglSupported: boolean;
  webglRenderer: string;
  storageQuotaMb: number | null;
  rationale: string;
}

export interface KnowledgeArticle {
  id: string;
  category: 'FLOOD' | 'LANDSLIDE' | 'SEVERE_WEATHER' | 'WARNING_SIGNS' | 'FIRST_AID' | 'GLOSSARY';
  title: string;
  summary: string;
  keyPoints: string[];
  sourceAttribution: string;
}

// ==========================================
// GeoGuardian v3.0 — ANIS VOICE CORE X & OMEGA
// ==========================================

export type VoiceCapabilityStatus =
  | 'FULLY_TESTED_OFFLINE'
  | 'FULLY_TESTED_ONLINE'
  | 'PARTIALLY_TESTED'
  | 'TEXT_ONLY'
  | 'VOICE_UNAVAILABLE'
  | 'MODEL_NOT_INSTALLED'
  | 'NOT_YET_SUPPORTED';

export type TtsProviderId =
  | 'auto'
  | 'gemini_tts'
  | 'os_browser'
  | 'bhashini_online'
  | 'indic_speak'
  | 'indicf5_local';

export type AsrProviderId =
  | 'auto'
  | 'gemini_transcribe'
  | 'browser_speech'
  | 'indicconformer_local'
  | 'bhashini_asr';

export interface LanguageRegistryEntry {
  language: string;
  nativeName: string;
  code: IndianLanguageCode;
  bcp47: string;
  script: string;
  asr: {
    offline: boolean;
    online: boolean;
    provider: string;
    modelInstalled: boolean;
  };
  llm: {
    nativeGeneration: boolean;
    verified: boolean;
  };
  tts: {
    offline: boolean;
    online: boolean;
    provider: string;
    voiceId: string | null;
    indicF5Supported: boolean;
    indicSpeakTier: 'PRODUCTION' | 'PREVIEW' | 'UNSUPPORTED';
    bhashiniSupported: boolean;
    geminiTtsSupported: boolean;
  };
  scriptRendering: boolean;
  status: VoiceCapabilityStatus;
  notes: string;
}

export interface VoiceSynthesisResponse {
  success: boolean;
  languageCode: IndianLanguageCode;
  languageName: string;
  bcp47: string;
  normalizedText: string;
  providerUsed: TtsProviderId;
  providerLabel: string;
  voiceId: string | null;
  mimeType: string | null;
  audioBase64: string | null;
  sampleRateHz: number | null;
  latencyMs: number;
  cached?: boolean;
  errorCode: string | null;
  errorDetail: string | null;
}

export interface LocalizedAdvisoryResponse {
  districtId: string;
  language: IndianLanguageCode;
  languageName: string;
  nativeName: string;
  text: string;
  preparednessTip: string;
  mode: 'GEMINI_AI' | 'RULE_BASED_FALLBACK';
  modelUsed: string;
  generatedAtUtc: string;
}

export interface EmergencyPhraseItem {
  id: string;
  category: 'EVACUATION' | 'FLOOD' | 'LANDSLIDE' | 'MEDICAL_SOS';
  title: string;
  text: string;
}

export interface EmergencyPhrasebookLanguage {
  code: IndianLanguageCode;
  bcp47: string;
  englishName: string;
  nativeName: string;
  script: string;
  phrases: EmergencyPhraseItem[];
}

export interface DualSpeakerBroadcastLine {
  speaker: 'Anchor' | 'Analyst';
  text: string;
}

export interface DualSpeakerBroadcastResponse {
  success: boolean;
  districtId: string;
  districtName: string;
  languageCode: IndianLanguageCode;
  languageName: string;
  nativeName: string;
  bcp47: string;
  headline: string;
  scriptLines: DualSpeakerBroadcastLine[];
  providerLabel: string;
  mimeType: string | null;
  audioBase64: string | null;
  sampleRateHz: number | null;
  latencyMs: number;
  cached: boolean;
  errorDetail: string | null;
  generatedAtUtc: string;
}

export interface VoiceTranscriptionResponse {
  success: boolean;
  transcript: string;
  detectedLanguageCode: IndianLanguageCode;
  detectedLanguageName: string;
  providerUsed: AsrProviderId;
  latencyMs: number;
  errorDetail: string | null;
}

export interface VoiceLabTestSample {
  id: string;
  category: 'conversational' | 'numbers_units' | 'disaster';
  text: string;
}

export interface VoiceLabLanguageResult {
  code: IndianLanguageCode;
  language: string;
  nativeName: string;
  scriptRenderingOk: boolean;
  textDetectionOk: boolean;
  textNormalizationOk: boolean;
  nativeLlmAvailable: boolean;
  serverTtsConfigured: boolean;
  offlineTtsInstalled: boolean;
  status: VoiceCapabilityStatus;
  sampleResults: Array<{
    sampleId: string;
    originalText: string;
    normalizedText: string;
    detectedCode: IndianLanguageCode;
  }>;
  latencyMs: number;
  disclosure: string;
}

export interface CommunityObservationReport {
  id: number;
  districtId: string;
  districtName: string;
  reportType: 'WATER_LEVEL' | 'ROAD_BLOCKED' | 'LANDSLIDE_SIGN' | 'SHELTER_UPDATE' | 'GENERAL';
  description: string;
  waterLevelCm: number | null;
  locationNote: string;
  locationConsented: boolean;
  reporterAlias: string;
  verificationStatus: 'UNVERIFIED' | 'VERIFIED' | 'REJECTED';
  moderationNote: string | null;
  submittedAtUtc: string;
}

export interface HistoricalMonsoonEvent {
  id: string;
  year: number;
  dateRange: string;
  title: string;
  basin: RiverBasin | 'Both';
  affectedDistrictIds: string[];
  summary: string;
  documentedPeakNote: string;
  sourceAttribution: string;
}

export interface ForecastAccuracySummary {
  districtId: string;
  districtName: string;
  modelVersion: string;
  samplePairsCount: number;
  adequateMatchedData: boolean;
  maeMm: number | null;
  rmseMm: number | null;
  biasMm: number | null;
  correlationR: number | null;
  detectionRatePct: number | null;
  falseAlarmRatePct: number | null;
  missingObservationPct: number;
  explanation: string;
}

export interface LocalModelInventoryItem {
  id: string;
  name: string;
  task: 'ASR' | 'TTS' | 'LLM' | 'EMBEDDING';
  provider: string;
  sizeLabel: string;
  minRamGb: number;
  supportedLanguages: string;
  offlineCapable: boolean;
  license: string;
  version: string;
  installedOnServer: boolean;
  checksumSha256: string | null;
  installInstructions: string;
}


