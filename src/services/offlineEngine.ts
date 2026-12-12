import { EIGHTH_SCHEDULE_LANGUAGES, LANGUAGE_MAP } from '../../shared/languages.ts';
import type {
  AlertLevel,
  AnisChatResponse,
  DistrictSnapshot,
  IndianLanguageCode,
  OfflineDatasetPackage,
  RiskAssessment,
  SimulationInput,
} from '../../shared/types.ts';

const OFFLINE_PACKAGES_STORAGE_KEY = 'geoguardian_offline_packages_v2';
const PREF_STORAGE_KEY = 'geoguardian_user_prefs_v2';

function clamp(v: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, v));
}

function classifyRiskScore(score: number): { level: AlertLevel; glyph: string } {
  if (score >= 80) return { level: 'CRITICAL', glyph: '▲!' };
  if (score >= 60) return { level: 'VERY HIGH', glyph: '◆' };
  if (score >= 40) return { level: 'HIGH', glyph: '▲' };
  if (score >= 20) return { level: 'MODERATE', glyph: '●' };
  return { level: 'LOW', glyph: '✓' };
}

export function loadLocalOfflinePackages(): Record<string, OfflineDatasetPackage> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(OFFLINE_PACKAGES_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, OfflineDatasetPackage>;
  } catch {
    return {};
  }
}

export function saveLocalOfflinePackage(pkg: OfflineDatasetPackage): void {
  if (typeof window === 'undefined') return;
  try {
    const map = loadLocalOfflinePackages();
    map[pkg.districtId] = pkg;
    window.localStorage.setItem(OFFLINE_PACKAGES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota error
  }
}

export function removeLocalOfflinePackage(districtId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const map = loadLocalOfflinePackages();
    delete map[districtId];
    window.localStorage.setItem(OFFLINE_PACKAGES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

/**
 * Deterministic client-side risk calculator mirror so Monsoon What-If simulations
 * continue operating even with zero network connectivity.
 */
export function computeOfflineRiskSimulation(
  snapshot: DistrictSnapshot,
  input: SimulationInput,
): RiskAssessment {
  const { district, terrain } = snapshot;
  const rain24Score = clamp((input.accumulated24hMm / 200) * 100);
  const rain72Score = clamp((input.accumulated72hMm / 350) * 100);
  const intensityScore = clamp((input.rainfallIntensityMmHr / 45) * 100);
  const rainfallHazard = clamp(rain24Score * 0.45 + rain72Score * 0.3 + intensityScore * 0.25);

  const dischScore = clamp((input.riverDischargeM3s / 24000) * 100);
  const proximityRisk = clamp((1 - Math.min(district.riverProximityKm, 25) / 25) * 100);
  const elevReliefRisk = clamp((1 - Math.min(Math.max(terrain.elevationM - 30, 0), 400) / 400) * 100);

  const floodHazardScore = Number(
    clamp(
      rainfallHazard * 0.42 + dischScore * 0.33 + proximityRisk * 0.15 + elevReliefRisk * 0.1,
    ).toFixed(1),
  );

  const slopeNorm = clamp((input.slopeDeg / 38) * 100);
  const saturationNorm = clamp(input.soilSaturationPct);
  const geoNorm = clamp(district.geologicalSusceptibility * 100);
  const landCoverNorm = clamp(district.landCoverRiskIndex * 100);

  const landslideSusceptibilityScore = Number(
    clamp(
      slopeNorm * 0.34 +
        rain72Score * 0.25 +
        saturationNorm * 0.18 +
        geoNorm * 0.15 +
        landCoverNorm * 0.08,
    ).toFixed(1),
  );

  const compoundHazardScore = Number(
    clamp(
      Math.max(floodHazardScore, landslideSusceptibilityScore) * 0.65 +
        ((floodHazardScore + landslideSusceptibilityScore) / 2) * 0.35,
    ).toFixed(1),
  );

  const exposureScore = Number(clamp((district.populationDensityPerKm2 / 1400) * 100).toFixed(1));
  const vulnerabilityScore = Number(clamp(district.vulnerabilityIndex * 100).toFixed(1));
  const overallRiskScore = Number(
    clamp(compoundHazardScore * 0.68 + exposureScore * 0.16 + vulnerabilityScore * 0.16).toFixed(1),
  );

  const { level, glyph } = classifyRiskScore(overallRiskScore);

  return {
    ...snapshot.risk,
    isSimulation: true,
    floodHazardScore,
    landslideSusceptibilityScore,
    rainfallIntensityRisk: Number(rainfallHazard.toFixed(1)),
    riverConditionRisk: Number(dischScore.toFixed(1)),
    compoundHazardScore,
    exposureScore,
    vulnerabilityScore,
    overallRiskScore,
    alertLevel: level,
    alertGlyph: glyph,
    modelVersion: `${snapshot.risk.modelVersion}-OFFLINE`,
    calculatedAtUtc: new Date().toISOString(),
  };
}

export function buildOfflineAnisReply(
  snapshot: DistrictSnapshot,
  language: IndianLanguageCode,
): AnisChatResponse {
  const spec = LANGUAGE_MAP.get(language);
  const langName = spec?.englishName ?? 'English';
  const nativeName = spec?.nativeName ?? 'English';

  const answer = spec
    ? `[${spec.advisoryPrefix} · OFFLINE] ` +
      spec.offlineFallbackTemplate
        .replace('{district}', `${snapshot.district.name} (${snapshot.district.districtName})`)
        .replace('{score}', snapshot.risk.overallRiskScore.toFixed(1))
        .replace('{level}', snapshot.risk.alertLevel)
        .replace('{rain}', snapshot.weather.rain24hMm.toFixed(1)) +
      ` ${spec.preparednessTip}`
    : `[ANIS OFFLINE DETERMINISTIC] ${snapshot.district.name} cached snapshot (captured ${snapshot.weather.provenance.fetchedAtUtc}): Overall risk ${snapshot.risk.overallRiskScore.toFixed(1)}/100 (${snapshot.risk.alertLevel}), Flood ${snapshot.risk.floodHazardScore.toFixed(1)}, Landslide ${snapshot.risk.landslideSusceptibilityScore.toFixed(1)}, 24h Rain ${snapshot.weather.rain24hMm.toFixed(1)} mm. Emergency: 112 / 1070.`;

  return {
    answer,
    detectedLanguage: language,
    responseLanguage: language,
    languageName: langName,
    nativeLanguageName: nativeName,
    mode: 'OFFLINE_DETERMINISTIC',
    modelUsed: 'offline-local-engine-v2',
    actions: [],
    dataSources: [`Offline Cached Package (${snapshot.weather.provenance.fetchedAtUtc})`],
    limitations: [
      'Device is currently offline; responding strictly from cached local telemetry and deterministic templates.',
    ],
    confidence: 'LOW',
    generatedAtUtc: new Date().toISOString(),
  };
}

export interface UserLocalPreferences {
  language: IndianLanguageCode;
  toneStyle: 'formal' | 'conversational' | 'simple' | 'technical';
  simpleCommunityMode: boolean;
  startupBriefEnabled: boolean;
  rememberPreferencesLocally: boolean;
  recentDistrictIds: string[];
}

export const DEFAULT_USER_PREFS: UserLocalPreferences = {
  language: 'en',
  toneStyle: 'conversational',
  simpleCommunityMode: false,
  startupBriefEnabled: false,
  rememberPreferencesLocally: true,
  recentDistrictIds: ['guwahati'],
};

export function loadUserPreferences(): UserLocalPreferences {
  if (typeof window === 'undefined') return DEFAULT_USER_PREFS;
  try {
    const raw = window.localStorage.getItem(PREF_STORAGE_KEY);
    if (!raw) return DEFAULT_USER_PREFS;
    const parsed = JSON.parse(raw) as Partial<UserLocalPreferences>;
    return {
      ...DEFAULT_USER_PREFS,
      ...parsed,
    };
  } catch {
    return DEFAULT_USER_PREFS;
  }
}

export function saveUserPreferences(prefs: UserLocalPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    if (!prefs.rememberPreferencesLocally) {
      window.localStorage.removeItem(PREF_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(PREF_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function clearUserPreferences(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(PREF_STORAGE_KEY);
}

export { EIGHTH_SCHEDULE_LANGUAGES };
