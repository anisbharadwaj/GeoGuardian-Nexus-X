import type {
  AdvisorOutput,
  AlertRecord,
  DistrictMetadata,
  DistrictSnapshot,
  ElevationGridResponse,
  EmergencyContact,
  RiskAssessment,
  SatelliteSourceInfo,
  SimulationComparison,
  SimulationInput,
  SupportedLanguage,
  SystemDataHealth,
} from '../../shared/types.ts';

export interface OverviewDistrictRow {
  districtId: string;
  name: string;
  districtName: string;
  assameseName: string;
  basin: 'Brahmaputra' | 'Barak';
  lat: number;
  lon: number;
  overallRiskScore: number;
  floodHazardScore: number;
  landslideSusceptibilityScore: number;
  exposureScore: number;
  vulnerabilityScore: number;
  alertLevel: 'LOW' | 'MODERATE' | 'HIGH' | 'VERY HIGH' | 'CRITICAL';
  alertGlyph: string;
  rain24hMm: number;
  rain72hMm: number;
  currentPrecipMmHr: number;
  windSpeedKmh: number;
  modelledDischargeM3s: number | null;
  elevationM: number;
  exposedPopulationEstimate: number;
  weatherStatus: 'FRESH' | 'STALE' | 'UNAVAILABLE';
}

export interface RiskOverviewResponse {
  generatedAtUtc: string;
  modelVersion: string;
  leaderboard: OverviewDistrictRow[];
  basins: {
    brahmaputra: {
      districtCount: number;
      avgRiskScore: number;
      maxRiskScore: number;
      avgFloodScore: number;
      highestRiskDistrict: string;
    };
    barak: {
      districtCount: number;
      avgRiskScore: number;
      maxRiskScore: number;
      avgFloodScore: number;
      highestRiskDistrict: string;
    };
  };
}

export interface DistrictsCatalogResponse {
  districts: DistrictMetadata[];
  rivers: {
    brahmaputra: Array<[number, number]>;
    barak: Array<[number, number]>;
    subansiri: Array<[number, number]>;
    manasBeki: Array<[number, number]>;
  };
  emergencyContacts: EmergencyContact[];
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const apiClient = {
  getDistrictsCatalog: () => fetchJson<DistrictsCatalogResponse>('/api/districts'),
  getTerrainGrid: () => fetchJson<ElevationGridResponse>('/api/terrain/grid'),
  getRiskOverview: () => fetchJson<RiskOverviewResponse>('/api/risk/overview'),
  getDistrictRisk: (districtId: string) =>
    fetchJson<DistrictSnapshot & { history: unknown[] }>(`/api/risk/${encodeURIComponent(districtId)}`),
  getAdvisor: (districtId: string) =>
    fetchJson<AdvisorOutput>(`/api/advisor/${encodeURIComponent(districtId)}`),
  sendAdvisorChat: (districtId: string, question: string, language: SupportedLanguage) =>
    fetchJson<{
      answer: string;
      mode: 'GEMINI_AI' | 'RULE_BASED_FALLBACK';
      modelUsed: string;
      sources: string[];
    }>('/api/advisor/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ districtId, question, language }),
    }),
  localizeAdvisory: (districtId: string, language: import('../../shared/types.ts').IndianLanguageCode) =>
    fetchJson<import('../../shared/types.ts').LocalizedAdvisoryResponse>('/api/advisor/localize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ districtId, language }),
    }),
  runSimulation: (input: SimulationInput & { saveScenario?: boolean; scenarioTitle?: string }) =>
    fetchJson<SimulationComparison & { savedId: number | null }>('/api/simulation/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }),
  getSavedScenarios: () => fetchJson<{ scenarios: unknown[] }>('/api/simulation/scenarios'),
  getAlerts: () =>
    fetchJson<{ alerts: AlertRecord[]; telegramConfigured: boolean; note: string }>('/api/alerts'),
  acknowledgeAlert: (id: number) =>
    fetchJson<{ acknowledged: boolean; id: number }>(`/api/alerts/${id}/ack`, {
      method: 'PATCH',
    }),
  testTelegramAlert: (districtId: string) =>
    fetchJson<{ sent: boolean; status: string; detail: string }>('/api/alerts/test-telegram', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ districtId }),
    }),
  getSatelliteSources: () =>
    fetchJson<{ sources: SatelliteSourceInfo[]; disclaimer: string }>('/api/satellite/sources'),
  getDataHealth: () => fetchJson<SystemDataHealth>('/api/system/data-health'),
  getDiagnostics: () => fetchJson<Record<string, unknown>>('/api/system/diagnostics'),
  exportGeoJson: (districtId: string, simulatedRisk?: RiskAssessment) =>
    fetchJson<Record<string, unknown>>('/api/reports/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ districtId, format: 'geojson', simulatedRisk }),
    }),
  exportCsv: async (districtId: string, simulatedRisk?: RiskAssessment): Promise<string> => {
    const res = await fetch('/api/reports/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ districtId, format: 'csv', simulatedRisk }),
    });
    if (!res.ok) throw new Error('Failed to generate CSV report');
    return res.text();
  },

  // v2.0 Comparison, ANIS, 22 Languages, Knowledge, Offline & Sync
  compareDistricts: (districtIds: string[]) =>
    fetchJson<{ comparedAtUtc: string; districts: DistrictSnapshot[] }>(
      `/api/risk/compare?districts=${encodeURIComponent(districtIds.join(','))}`,
    ),
  getAnisStatus: () =>
    fetchJson<{
      name: string;
      version: string;
      geminiConfigured: boolean;
      geminiModel: string;
      supportedLanguagesCount: number;
      eighthScheduleCount: number;
      monitor: import('../../shared/types.ts').AnisMonitorStatus;
      utcTime: string;
    }>('/api/anis/status'),
  sendAnisChat: (payload: {
    districtId: string;
    question: string;
    language?: import('../../shared/types.ts').IndianLanguageCode | 'auto';
    toneStyle?: import('../../shared/types.ts').AnisToneStyle;
    appContext?: Partial<import('../../shared/types.ts').AnisAppContextSummary>;
  }) =>
    fetchJson<import('../../shared/types.ts').AnisChatResponse>('/api/anis/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  getAnisBriefing: (
    districtId: string,
    type: import('../../shared/types.ts').AnisBriefingType,
    language: import('../../shared/types.ts').IndianLanguageCode,
  ) =>
    fetchJson<import('../../shared/types.ts').AnisBriefing>(
      `/api/anis/briefing?district=${encodeURIComponent(districtId)}&type=${encodeURIComponent(type)}&language=${encodeURIComponent(language)}`,
    ),
  getAnisIntelligenceFeed: () =>
    fetchJson<{
      events: import('../../shared/types.ts').AnisMonitorEvent[];
      monitor: import('../../shared/types.ts').AnisMonitorStatus;
    }>('/api/anis/intelligence/feed'),
  acknowledgeAnisEvent: (id: number) =>
    fetchJson<{ acknowledged: boolean; id: number }>(`/api/anis/intelligence/${id}/ack`, {
      method: 'PATCH',
    }),
  triggerAnisScan: () =>
    fetchJson<{
      scannedAtUtc: string;
      districtsChecked: number;
      newEvents: import('../../shared/types.ts').AnisMonitorEvent[];
    }>('/api/anis/monitor/scan', { method: 'POST' }),
  getLanguageCapabilities: () =>
    fetchJson<{
      capabilities: import('../../shared/types.ts').LanguageCapabilityItem[];
      disclosure: string;
    }>('/api/languages/capabilities'),
  detectLanguage: (text: string) =>
    fetchJson<{ code: string; confidence: string; method: string }>('/api/languages/detect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    }),
  getLanguageFeedback: () =>
    fetchJson<{ feedback: import('../../shared/types.ts').LanguageFeedbackRecord[] }>(
      '/api/languages/feedback',
    ),
  submitLanguageFeedback: (payload: {
    languageCode: string;
    originalText: string;
    suggestedCorrection: string;
    contextArea?: string;
  }) =>
    fetchJson<import('../../shared/types.ts').LanguageFeedbackRecord>('/api/languages/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  searchKnowledge: (query: string, category = 'ALL') =>
    fetchJson<{ articles: import('../../shared/types.ts').KnowledgeArticle[] }>(
      `/api/knowledge/search?q=${encodeURIComponent(query)}&category=${encodeURIComponent(category)}`,
    ),
  getOfflineDatasets: () =>
    fetchJson<{
      offlineEngineVersion: string;
      savedDistrictCount: number;
      totalStoredBytes: number;
      datasets: Array<{
        districtId: string;
        districtName: string;
        basin: string;
        version: string;
        downloadedAtUtc: string;
        originalDataTimestampUtc: string;
        sizeBytes: number;
      }>;
    }>('/api/offline/datasets'),
  downloadOfflineDataset: (districtId: string) =>
    fetchJson<import('../../shared/types.ts').OfflineDatasetPackage>('/api/offline/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ districtId }),
    }),
  deleteOfflineDataset: (districtId: string) =>
    fetchJson<{ deleted: boolean; districtId: string }>(
      `/api/offline/datasets/${encodeURIComponent(districtId)}`,
      { method: 'DELETE' },
    ),
  getSyncStatus: () =>
    fetchJson<{
      onlineFeeds: { weather: string; flood: string; elevation: string };
      cachedOfflineDistricts: number;
      totalOfflineBytes: number;
      serverUtcTime: string;
    }>('/api/sync/status'),
  runSync: () =>
    fetchJson<{
      syncedAtUtc: string;
      refreshedDistricts: string[];
      failedDistricts: string[];
    }>('/api/sync/run', { method: 'POST' }),

  // v3.0 ANIS Voice Core X, Community Moderation & Geointelligence Suite
  getVoiceRegistry: () =>
    fetchJson<{
      registry: import('../../shared/types.ts').LanguageRegistryEntry[];
      disclosure: string;
      utcTime: string;
    }>('/api/voice/registry'),
  getVoiceSamples: () =>
    fetchJson<{
      samples: Record<
        import('../../shared/types.ts').IndianLanguageCode,
        import('../../shared/types.ts').VoiceLabTestSample[]
      >;
    }>('/api/voice/samples'),
  synthesizeVoice: (payload: {
    text: string;
    languageCode: import('../../shared/types.ts').IndianLanguageCode;
    provider?: import('../../shared/types.ts').TtsProviderId;
    voiceId?: string;
    toneStyle?: import('../../shared/types.ts').AnisToneStyle;
  }) =>
    fetchJson<import('../../shared/types.ts').VoiceSynthesisResponse>('/api/voice/synthesize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  transcribeVoice: (payload: {
    audioBase64: string;
    mimeType: 'audio/webm' | 'audio/mp4' | 'audio/ogg' | 'audio/wav' | 'audio/mpeg';
    languageHint?: import('../../shared/types.ts').IndianLanguageCode | 'auto';
    provider?: import('../../shared/types.ts').AsrProviderId;
  }) =>
    fetchJson<import('../../shared/types.ts').VoiceTranscriptionResponse>('/api/voice/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  runVoiceTestSuite: (payload?: {
    languages?: import('../../shared/types.ts').IndianLanguageCode[];
    probeLiveTts?: boolean;
  }) =>
    fetchJson<{
      runAtUtc: string;
      geminiConfigured: boolean;
      bhashiniConfigured: boolean;
      totalTested: number;
      results: import('../../shared/types.ts').VoiceLabLanguageResult[];
    }>('/api/voice/test-suite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload ?? {}),
    }),
  getVoicePhrasebook: () =>
    fetchJson<{
      languages: import('../../shared/types.ts').EmergencyPhrasebookLanguage[];
      totalLanguages: number;
      utcTime: string;
    }>('/api/voice/phrasebook'),
  generateRadioBroadcast: (payload: {
    districtId: string;
    languageCode: import('../../shared/types.ts').IndianLanguageCode;
    toneStyle?: import('../../shared/types.ts').AnisToneStyle;
  }) =>
    fetchJson<import('../../shared/types.ts').DualSpeakerBroadcastResponse>('/api/voice/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  updateMonitorConfig: (payload: {
    intervalMinutes?: number;
    quietHoursEnabled?: boolean;
    quietStartHourIst?: number;
    quietEndHourIst?: number;
  }) =>
    fetchJson<import('../../shared/types.ts').AnisMonitorStatus & {
      quietHoursEnabled: boolean;
      quietStartHourIst: number;
      quietEndHourIst: number;
      withinQuietHoursNow: boolean;
    }>('/api/anis/monitor/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  getCommunityReports: () =>
    fetchJson<{
      reports: import('../../shared/types.ts').CommunityObservationReport[];
      policyNote: string;
    }>('/api/community/reports'),
  submitCommunityReport: (payload: {
    districtId: string;
    reportType: import('../../shared/types.ts').CommunityObservationReport['reportType'];
    description: string;
    waterLevelCm?: number | null;
    locationNote?: string;
    locationConsented?: boolean;
    reporterAlias?: string;
  }) =>
    fetchJson<import('../../shared/types.ts').CommunityObservationReport>('/api/community/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  moderateCommunityReport: (
    id: number,
    status: 'UNVERIFIED' | 'VERIFIED' | 'REJECTED',
    moderationNote?: string,
  ) =>
    fetchJson<{ id: number; status: string; updated: boolean }>(
      `/api/community/reports/${id}/moderate`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, moderationNote }),
      },
    ),
  getWatershedAnalysis: (districtId: string) =>
    fetchJson<{
      districtId: string;
      districtName: string;
      primaryRiver: string;
      basin: string;
      demSource: string;
      centerElevationM: number;
      localReliefM: number;
      meanDrainageGradientDeg: number;
      topographicWetnessProxy: number;
      catchmentDrainageClass: string;
      flowDirectionCardinal: string;
      transectWestToEast: Array<{
        index: number;
        lat: number;
        lon: number;
        distanceKm: number;
        elevationM: number;
        slopePct: number;
      }>;
      limitations: string[];
      generatedAtUtc: string;
    }>(`/api/geointel/watershed/${encodeURIComponent(districtId)}`),
  getTerrainCrossSection: (payload: {
    latA: number;
    lonA: number;
    latB: number;
    lonB: number;
    points?: number;
  }) =>
    fetchJson<{
      source: string;
      totalDistanceKm: number;
      points: Array<{
        index: number;
        lat: number;
        lon: number;
        distanceKm: number;
        elevationM: number;
        slopePct: number;
      }>;
    }>('/api/geointel/cross-section', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  getHistoricalEvents: () =>
    fetchJson<{
      events: import('../../shared/types.ts').HistoricalMonsoonEvent[];
      disclaimer: string;
    }>('/api/geointel/historical-events'),
  getForecastAccuracy: (districtId: string) =>
    fetchJson<import('../../shared/types.ts').ForecastAccuracySummary>(
      `/api/geointel/forecast-accuracy/${encodeURIComponent(districtId)}`,
    ),
  getDistrictFacilities: (districtId: string, lat?: number, lon?: number) => {
    const qs =
      lat !== undefined && lon !== undefined ? `?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}` : '';
    return fetchJson<{
      referencePoint: { lat: number; lon: number; source: string };
      nearbyCommandNodes: Array<{
        districtId: string;
        name: string;
        basin: string;
        lat: number;
        lon: number;
        distanceKm: number;
        operationalStatus: string;
        verificationNote: string;
      }>;
      disclaimer: string;
    }>(`/api/geointel/facilities/${encodeURIComponent(districtId)}${qs}`);
  },
  getLocalModelInventory: () =>
    fetchJson<{
      models: import('../../shared/types.ts').LocalModelInventoryItem[];
      hardwareGuidance: string;
    }>('/api/geointel/models'),
  getAuditLogs: () =>
    fetchJson<{
      logs: Array<{
        id: number;
        actor: string;
        action: string;
        target: string;
        detail: string;
        created_at_utc: string;
      }>;
    }>('/api/geointel/audit-logs'),
};


