import { ASSAM_DISTRICTS, DISTRICT_MAP } from '../data/assamDistricts.ts';
import { getCacheEntry, saveModelValidationRun, setCacheEntry } from '../db.ts';
import { isGeminiServerConfigured } from './voiceCore/languageRegistry.ts';
import { RISK_MODEL_VERSION } from './riskEngine.ts';
import type {
  ForecastAccuracySummary,
  HistoricalMonsoonEvent,
  LocalModelInventoryItem,
} from '../../shared/types.ts';

export const HISTORICAL_ASSAM_EVENTS: HistoricalMonsoonEvent[] = [
  {
    id: 'assam-2012-brahmaputra',
    year: 2012,
    dateRange: 'June – September 2012',
    title: '2012 Brahmaputra Valley Multi-Wave Monsoon Floods',
    basin: 'Brahmaputra',
    affectedDistrictIds: ['kaziranga', 'majuli', 'dibrugarh', 'jorhat', 'dhubri', 'barpeta'],
    summary:
      'Severe sustained monsoon waves inundated floodplains across Upper and Lower Assam, submerging large tracts of Kaziranga and river islands along the main Brahmaputra stem.',
    documentedPeakNote:
      'ASDMA and CWC documented multi-wave danger-level exceedances at Dibrugarh, Nematighat, and Dhubri gauges; exact daily hydrographs reside in CWC archives.',
    sourceAttribution: 'ASDMA Situation Reports (2012) & Central Water Commission (CWC) Bulletins',
  },
  {
    id: 'assam-2016-subansiri-majuli',
    year: 2016,
    dateRange: 'July – August 2016',
    title: '2016 Upper Brahmaputra & Subansiri Breach Floods',
    basin: 'Brahmaputra',
    affectedDistrictIds: ['majuli', 'lakhimpur', 'dhemaji', 'biswanath', 'kaziranga'],
    summary:
      'Intense eastern Himalayan catchment rainfall drove rapid Subansiri and Brahmaputra surges affecting Lakhimpur, Dhemaji, Biswanath, and Majuli island.',
    documentedPeakNote:
      'ASDMA documented displacement across >20 districts; satellite inundation footprints archived via NRSC Bhuvan / Sentinel-1.',
    sourceAttribution: 'ASDMA Annual Flood Report 2016 & NRSC Bhuvan Flood Hazard Atlas',
  },
  {
    id: 'assam-2020-brahmaputra-barak',
    year: 2020,
    dateRange: 'May – August 2020',
    title: '2020 Twin-Basin Brahmaputra & Barak Monsoon Emergency',
    basin: 'Both',
    affectedDistrictIds: ['kaziranga', 'dhubri', 'barpeta', 'goalpara', 'silchar', 'dibrugarh'],
    summary:
      'Three major monsoon flood waves overlapped with COVID-19 response across 30 districts of Assam, causing prolonged inundation in Barpeta, Dhubri, Goalpara, and Kaziranga.',
    documentedPeakNote:
      'Over 5.6 million residents cumulatively impacted per ASDMA daily bulletins across May–August 2020.',
    sourceAttribution: 'ASDMA 2020 Daily Flood Reports & IMD Guwahati Monsoon Summary',
  },
  {
    id: 'assam-2022-dima-hasao-silchar',
    year: 2022,
    dateRange: 'May – June 2022',
    title: '2022 Dima Hasao Landslides & Silchar Barak Embankment Breach Flood',
    basin: 'Barak',
    affectedDistrictIds: ['haflong', 'silchar', 'barpeta', 'guwahati'],
    summary:
      'Pre-monsoon extreme rainfall triggered widespread landslides cutting rail/road corridors in Dima Hasao (Haflong–Jatinga–New Haflong), followed by an embankment breach at Bethukandi flooding Silchar town.',
    documentedPeakNote:
      'One of the highest documented June urban inundations in Cachar/Silchar and severe Barail slope failures documented by GSI & ASDMA.',
    sourceAttribution: 'ASDMA 2022 Situation Archive, GSI Post-Disaster Studies & IMD',
  },
  {
    id: 'assam-2024-monsoon',
    year: 2024,
    dateRange: 'June – July 2024',
    title: '2024 Assam Brahmaputra-Barak & Tributary Flood Waves',
    basin: 'Both',
    affectedDistrictIds: ['dibrugarh', 'jorhat', 'biswanath', 'majuli', 'kaziranga', 'silchar', 'dhubri'],
    summary:
      'Dual flood waves surged through Dibrugarh, Jorhat, Biswanath, Kaziranga, and Barak Valley tributaries after intense June–July rainfall across Arunachal and Assam.',
    documentedPeakNote:
      'CWC river monitoring stations at Dibrugarh, Nematighat, Tezpur, and Silchar crossed danger marks; archival verification linked to CWC FFMP.',
    sourceAttribution: 'ASDMA 2024 Daily Bulletins & CWC Hydrological Advisories',
  },
];

export interface ElevationCrossSectionPoint {
  index: number;
  lat: number;
  lon: number;
  distanceKm: number;
  elevationM: number;
  slopePct: number;
}

export interface WatershedAnalysisResult {
  districtId: string;
  districtName: string;
  primaryRiver: string;
  basin: string;
  demSource: string;
  centerElevationM: number;
  localReliefM: number;
  meanDrainageGradientDeg: number;
  topographicWetnessProxy: number;
  catchmentDrainageClass: 'LOW_LYING_FLOODPLAIN' | 'BRAIDED_ISLAND_DEPOSITION' | 'ALLUVIAL_TERRACE' | 'STEEP_HILL_CATCHMENT';
  flowDirectionCardinal: string;
  transectWestToEast: ElevationCrossSectionPoint[];
  limitations: string[];
  generatedAtUtc: string;
}

export function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Number((2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(2));
}

async function fetchElevationsForCoords(
  coords: Array<{ lat: number; lon: number }>,
  fallbackBaseM: number,
  fallbackSlopeDeg: number,
): Promise<{ elevations: number[]; source: string }> {
  const cacheKey = `dem_transect:${coords.map((c) => `${c.lat.toFixed(3)},${c.lon.toFixed(3)}`).join('|')}`;
  const cached = getCacheEntry(cacheKey);
  if (cached && Date.parse(cached.expires_at_utc) > Date.now()) {
    const parsed = JSON.parse(cached.payload_json) as { elevations: number[]; source: string };
    return parsed;
  }

  const latParam = coords.map((c) => c.lat.toFixed(4)).join(',');
  const lonParam = coords.map((c) => c.lon.toFixed(4)).join(',');
  const url = `https://api.open-meteo.com/v1/elevation?latitude=${latParam}&longitude=${lonParam}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { elevation?: number[] };
    if (Array.isArray(data.elevation) && data.elevation.length === coords.length) {
      const payload = {
        elevations: data.elevation.map((e) => Number(e.toFixed(1))),
        source: 'Open-Meteo Copernicus DEM GLO-90 (Live API)',
      };
      setCacheEntry(cacheKey, payload, payload.source, 'REAL_TIME', 24 * 60 * 60 * 1000);
      return payload;
    }
  } catch {
    // Graceful fallback using regional DEM metadata
  } finally {
    clearTimeout(timer);
  }

  const n = coords.length;
  const fallbackElevations = coords.map((_, idx) => {
    const offset = idx - (n - 1) / 2;
    const stepDeltaM = Math.tan((fallbackSlopeDeg * Math.PI) / 180) * 1800;
    const val = Math.max(12, fallbackBaseM + offset * stepDeltaM * 0.25);
    return Number(val.toFixed(1));
  });

  return {
    elevations: fallbackElevations,
    source: 'District Baseline Terrain Fallback (Copernicus DEM API unreachable)',
  };
}

export async function getTerrainCrossSection(
  latA: number,
  lonA: number,
  latB: number,
  lonB: number,
  sampleCount = 9,
): Promise<{
  source: string;
  totalDistanceKm: number;
  points: ElevationCrossSectionPoint[];
}> {
  const count = Math.min(Math.max(sampleCount, 3), 21);
  const coords = Array.from({ length: count }, (_, idx) => {
    const t = idx / (count - 1);
    return {
      lat: latA + (latB - latA) * t,
      lon: lonA + (lonB - lonA) * t,
    };
  });
  const totalDistanceKm = haversineDistanceKm(latA, lonA, latB, lonB);
  const { elevations, source } = await fetchElevationsForCoords(coords, 65, 3);

  const points: ElevationCrossSectionPoint[] = coords.map((c, idx) => {
    const dist = Number(((totalDistanceKm * idx) / (count - 1)).toFixed(2));
    let slopePct = 0;
    if (idx > 0) {
      const segKm = Math.max(0.05, totalDistanceKm / (count - 1));
      slopePct = Number((((elevations[idx] - elevations[idx - 1]) / (segKm * 1000)) * 100).toFixed(2));
    }
    return {
      index: idx,
      lat: Number(c.lat.toFixed(4)),
      lon: Number(c.lon.toFixed(4)),
      distanceKm: dist,
      elevationM: elevations[idx] ?? 50,
      slopePct,
    };
  });

  return { source, totalDistanceKm, points };
}

export async function getWatershedAnalysis(districtId: string): Promise<WatershedAnalysisResult> {
  const district = DISTRICT_MAP.get(districtId);
  if (!district) {
    throw new Error(`Unknown district: ${districtId}`);
  }

  // Sample 9-point West-to-East transect (+/- 0.08 deg ~ 16 km corridor) + North/South cardinal points
  const spanDeg = 0.08;
  const transectCoords = Array.from({ length: 9 }, (_, idx) => {
    const t = idx / 8 - 0.5;
    return { lat: district.lat, lon: district.lon + t * spanDeg * 2 };
  });
  const northCoord = { lat: district.lat + spanDeg, lon: district.lon };
  const southCoord = { lat: district.lat - spanDeg, lon: district.lon };

  const { elevations, source } = await fetchElevationsForCoords(
    [...transectCoords, northCoord, southCoord],
    district.elevationFallbackM,
    district.typicalSlopeDeg,
  );

  const transectElevs = elevations.slice(0, 9);
  const centerElev = transectElevs[4] ?? district.elevationFallbackM;
  const westElev = transectElevs[0] ?? centerElev;
  const eastElev = transectElevs[8] ?? centerElev;
  const northElev = elevations[9] ?? centerElev;
  const southElev = elevations[10] ?? centerElev;

  const minE = Math.min(...transectElevs, northElev, southElev);
  const maxE = Math.max(...transectElevs, northElev, southElev);
  const localReliefM = Number((maxE - minE).toFixed(1));

  // Gradient magnitude over ~16km span
  const dxMeters = Math.max(1000, haversineDistanceKm(district.lat, district.lon - spanDeg, district.lat, district.lon + spanDeg) * 1000);
  const dyMeters = Math.max(1000, haversineDistanceKm(district.lat - spanDeg, district.lon, district.lat + spanDeg, district.lon) * 1000);
  const dzdx = (eastElev - westElev) / dxMeters;
  const dzdy = (northElev - southElev) / dyMeters;
  const gradRad = Math.atan(Math.sqrt(dzdx * dzdx + dzdy * dzdy));
  const meanDrainageGradientDeg = Number(Math.max(0.2, (gradRad * 180) / Math.PI).toFixed(2));

  // Topographic wetness proxy ln(a / tan(beta)) approximated safely on DEM scale
  const tanBeta = Math.max(0.005, Math.tan((meanDrainageGradientDeg * Math.PI) / 180));
  const proxyCatchmentArea = district.basin === 'Brahmaputra' ? 1200 : 850;
  const topographicWetnessProxy = Number(Math.log(proxyCatchmentArea / tanBeta).toFixed(2));

  // Dominant downslope drainage azimuth
  const downX = -dzdx;
  const downY = -dzdy;
  let flowDirectionCardinal = district.basin === 'Barak' ? 'West-Southwest (Barak)' : 'West-Southwest (Brahmaputra)';
  if (Math.abs(downX) + Math.abs(downY) > 0.0001) {
    const ns = downY > 0.0002 ? 'North' : downY < -0.0002 ? 'South' : '';
    const ew = downX > 0.0002 ? 'East' : downX < -0.0002 ? 'West' : '';
    const dir = [ns, ew].filter(Boolean).join('-');
    if (dir) flowDirectionCardinal = dir;
  }

  const catchmentDrainageClass: WatershedAnalysisResult['catchmentDrainageClass'] =
    district.id === 'majuli'
      ? 'BRAIDED_ISLAND_DEPOSITION'
      : district.typicalSlopeDeg >= 10
        ? 'STEEP_HILL_CATCHMENT'
        : centerElev < 80
          ? 'LOW_LYING_FLOODPLAIN'
          : 'ALLUVIAL_TERRACE';

  const totalDist = haversineDistanceKm(transectCoords[0].lat, transectCoords[0].lon, transectCoords[8].lat, transectCoords[8].lon);
  const transectWestToEast: ElevationCrossSectionPoint[] = transectCoords.map((c, idx) => {
    const segKm = totalDist / 8;
    const slopePct =
      idx > 0
        ? Number((((transectElevs[idx] - transectElevs[idx - 1]) / Math.max(100, segKm * 1000)) * 100).toFixed(2))
        : 0;
    return {
      index: idx,
      lat: Number(c.lat.toFixed(4)),
      lon: Number(c.lon.toFixed(4)),
      distanceKm: Number((segKm * idx).toFixed(2)),
      elevationM: transectElevs[idx],
      slopePct,
    };
  });

  return {
    districtId: district.id,
    districtName: district.name,
    primaryRiver: district.primaryRiver,
    basin: district.basin,
    demSource: source,
    centerElevationM: centerElev,
    localReliefM,
    meanDrainageGradientDeg,
    topographicWetnessProxy,
    catchmentDrainageClass,
    flowDirectionCardinal,
    transectWestToEast,
    limitations: [
      '90m Copernicus DEM transect captures macro valley slope; urban micro-drains and embankments under 90m width are not resolved.',
      'Topographic wetness proxy indicates terrain retention tendency, not real-time canal saturation.',
    ],
    generatedAtUtc: new Date().toISOString(),
  };
}

export interface ForecastPairInput {
  date: string;
  forecastMm: number | null;
  observedMm: number | null;
}

export function calculateVerificationStats(pairs: ForecastPairInput[]): {
  validPairsCount: number;
  missingObservationPct: number;
  adequateMatchedData: boolean;
  maeMm: number | null;
  rmseMm: number | null;
  biasMm: number | null;
  correlationR: number | null;
  detectionRatePct: number | null;
  falseAlarmRatePct: number | null;
} {
  const totalCount = pairs.length;
  const valid = pairs.filter(
    (p): p is { date: string; forecastMm: number; observedMm: number } =>
      typeof p.forecastMm === 'number' &&
      Number.isFinite(p.forecastMm) &&
      typeof p.observedMm === 'number' &&
      Number.isFinite(p.observedMm),
  );
  const missingObservationPct =
    totalCount > 0 ? Number((((totalCount - valid.length) / totalCount) * 100).toFixed(1)) : 100;

  if (valid.length < 5) {
    return {
      validPairsCount: valid.length,
      missingObservationPct,
      adequateMatchedData: false,
      maeMm: null,
      rmseMm: null,
      biasMm: null,
      correlationR: null,
      detectionRatePct: null,
      falseAlarmRatePct: null,
    };
  }

  const n = valid.length;
  let absErrSum = 0;
  let sqErrSum = 0;
  let biasSum = 0;
  let sumF = 0;
  let sumO = 0;

  for (const p of valid) {
    const err = p.forecastMm - p.observedMm;
    absErrSum += Math.abs(err);
    sqErrSum += err * err;
    biasSum += err;
    sumF += p.forecastMm;
    sumO += p.observedMm;
  }

  const maeMm = Number((absErrSum / n).toFixed(2));
  const rmseMm = Number(Math.sqrt(sqErrSum / n).toFixed(2));
  const biasMm = Number((biasSum / n).toFixed(2));

  const meanF = sumF / n;
  const meanO = sumO / n;
  let cov = 0;
  let varF = 0;
  let varO = 0;
  for (const p of valid) {
    const df = p.forecastMm - meanF;
    const do_ = p.observedMm - meanO;
    cov += df * do_;
    varF += df * df;
    varO += do_ * do_;
  }
  const denom = Math.sqrt(varF * varO);
  const correlationR = denom > 1e-6 ? Number((cov / denom).toFixed(3)) : null;

  // Heavy-rain event verification threshold: >= 15 mm/day
  const threshold = 15;
  let hits = 0;
  let misses = 0;
  let falseAlarms = 0;
  for (const p of valid) {
    const fEvent = p.forecastMm >= threshold;
    const oEvent = p.observedMm >= threshold;
    if (fEvent && oEvent) hits += 1;
    else if (!fEvent && oEvent) misses += 1;
    else if (fEvent && !oEvent) falseAlarms += 1;
  }

  const detectionRatePct =
    hits + misses > 0 ? Number(((hits / (hits + misses)) * 100).toFixed(1)) : null;
  const falseAlarmRatePct =
    hits + falseAlarms > 0 ? Number(((falseAlarms / (hits + falseAlarms)) * 100).toFixed(1)) : null;

  return {
    validPairsCount: n,
    missingObservationPct,
    adequateMatchedData: true,
    maeMm,
    rmseMm,
    biasMm,
    correlationR,
    detectionRatePct,
    falseAlarmRatePct,
  };
}

export async function computeForecastAccuracy(districtId: string): Promise<ForecastAccuracySummary> {
  const district = DISTRICT_MAP.get(districtId);
  if (!district) {
    throw new Error(`Unknown district: ${districtId}`);
  }

  // Query recent Open-Meteo past_days=14 precipitation & ERA5/Previous-Run comparison if online
  try {
    const endDate = new Date(Date.now() - 2 * 86400_000).toISOString().slice(0, 10);
    const startDate = new Date(Date.now() - 16 * 86400_000).toISOString().slice(0, 10);

    const forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${district.lat}&longitude=${district.lon}&daily=precipitation_sum&past_days=16&forecast_days=1&timezone=Asia%2FKolkata`;
    const archiveUrl = `https://archive-api.open-meteo.com/v1/archive?latitude=${district.lat}&longitude=${district.lon}&start_date=${startDate}&end_date=${endDate}&daily=precipitation_sum&timezone=Asia%2FKolkata`;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5500);
    const [fRes, aRes] = await Promise.all([
      fetch(forecastUrl, { signal: ctrl.signal }),
      fetch(archiveUrl, { signal: ctrl.signal }),
    ]).finally(() => clearTimeout(timer));

    if (!fRes.ok || !aRes.ok) {
      throw new Error(`Open-Meteo verification HTTP ${fRes.status}/${aRes.status}`);
    }

    const fData = (await fRes.json()) as { daily?: { time: string[]; precipitation_sum: Array<number | null> } };
    const aData = (await aRes.json()) as { daily?: { time: string[]; precipitation_sum: Array<number | null> } };

    const fMap = new Map<string, number | null>();
    if (fData.daily) {
      fData.daily.time.forEach((d, i) => fMap.set(d, fData.daily!.precipitation_sum[i] ?? null));
    }

    const pairs: ForecastPairInput[] = (aData.daily?.time ?? []).map((date, i) => ({
      date,
      observedMm: aData.daily!.precipitation_sum[i] ?? null,
      forecastMm: fMap.get(date) ?? null,
    }));

    const stats = calculateVerificationStats(pairs);
    saveModelValidationRun({
      districtId: district.id,
      modelVersion: RISK_MODEL_VERSION,
      samplePairsCount: stats.validPairsCount,
      maeMm: stats.maeMm,
      rmseMm: stats.rmseMm,
      biasMm: stats.biasMm,
      correlationR: stats.correlationR,
      detectionRatePct: stats.detectionRatePct,
      falseAlarmRatePct: stats.falseAlarmRatePct,
      missingObservationPct: stats.missingObservationPct,
    });

    return {
      districtId: district.id,
      districtName: district.name,
      modelVersion: RISK_MODEL_VERSION,
      samplePairsCount: stats.validPairsCount,
      adequateMatchedData: stats.adequateMatchedData,
      maeMm: stats.maeMm,
      rmseMm: stats.rmseMm,
      biasMm: stats.biasMm,
      correlationR: stats.correlationR,
      detectionRatePct: stats.detectionRatePct,
      falseAlarmRatePct: stats.falseAlarmRatePct,
      missingObservationPct: stats.missingObservationPct,
      explanation: stats.adequateMatchedData
        ? `Computed from ${stats.validPairsCount} paired daily precipitation days comparing Open-Meteo historical reanalysis vs Open-Meteo past-day series (heavy rain threshold >= 15 mm/day).`
        : 'Insufficient matched observed vs forecast rainfall pairs (< 5 valid days); metrics intentionally withheld rather than fabricated.',
    };
  } catch {
    return {
      districtId: district.id,
      districtName: district.name,
      modelVersion: RISK_MODEL_VERSION,
      samplePairsCount: 0,
      adequateMatchedData: false,
      maeMm: null,
      rmseMm: null,
      biasMm: null,
      correlationR: null,
      detectionRatePct: null,
      falseAlarmRatePct: null,
      missingObservationPct: 100,
      explanation:
        'Verification archive API unavailable or offline; MAE, RMSE, Bias, and POD/FAR require >= 5 live matched observation pairs and are intentionally omitted.',
    };
  }
}

export function getLocalModelInventory(): LocalModelInventoryItem[] {
  const geminiActive = isGeminiServerConfigured();
  return [
    {
      id: 'gemini-tts-flash-lite',
      name: 'Gemini 3.8 Flash Lite TTS',
      task: 'TTS',
      provider: 'Google AI Studio (@google/genai v1beta)',
      sizeLabel: 'Cloud API (0 MB local disk)',
      minRamGb: 0,
      supportedLanguages: '22 Indian Scheduled Languages + English (BCP-47 guided)',
      offlineCapable: false,
      license: 'Google Gemini API Terms',
      version: 'gemini-3.8-flash-lite-tts',
      installedOnServer: geminiActive,
      checksumSha256: null,
      installInstructions: 'Set GEMINI_API_KEY in server secrets / .env (no local weights needed).',
    },
    {
      id: 'gemini-transcribe-35',
      name: 'Gemini 3.5 Transcribe ASR',
      task: 'ASR',
      provider: 'Google AI Studio (@google/genai)',
      sizeLabel: 'Cloud API (0 MB local disk)',
      minRamGb: 0,
      supportedLanguages: 'Multilingual Indian Speech-to-Text',
      offlineCapable: false,
      license: 'Google Gemini API Terms',
      version: 'gemini-3.5-transcribe',
      installedOnServer: geminiActive,
      checksumSha256: null,
      installInstructions: 'Set GEMINI_API_KEY in server secrets / .env.',
    },
    {
      id: 'ai4bharat-indicconformer',
      name: 'AI4Bharat IndicConformer (600M)',
      task: 'ASR',
      provider: 'AI4Bharat (ONNX / NeMo local worker)',
      sizeLabel: '~2.4 GB FP32 / ~720 MB INT8 ONNX',
      minRamGb: 4,
      supportedLanguages: '22 Scheduled Indian Languages',
      offlineCapable: true,
      license: 'MIT License',
      version: 'indicconformer-600m-multilingual',
      installedOnServer: false,
      checksumSha256: null,
      installInstructions:
        'Requires Python ONNXRuntime worker with AI4Bharat IndicConformer weights mounted under /models/indicconformer (not bundled in this container).',
    },
    {
      id: 'ai4bharat-indicf5',
      name: 'AI4Bharat IndicF5 TTS',
      task: 'TTS',
      provider: 'AI4Bharat (Local PyTorch/ONNX worker)',
      sizeLabel: '~1.3 GB',
      minRamGb: 6,
      supportedLanguages: '11 Languages (as, bn, gu, hi, kn, ml, mr, or, pa, ta, te)',
      offlineCapable: true,
      license: 'CC-BY-4.0 / Research Weights',
      version: 'indicf5-v1',
      installedOnServer: false,
      checksumSha256: null,
      installInstructions:
        'Covers 11 languages only (including Assamese & Bengali). Install via Python worker if offline 6GB+ GPU/CPU host is provisioned.',
    },
    {
      id: 'indic-speak-edge',
      name: 'Indic-Speak TTS Pack',
      task: 'TTS',
      provider: 'Indic-Speak Community',
      sizeLabel: '~120 MB per voice pack',
      minRamGb: 2,
      supportedLanguages: '13 Production + 9 Preview Indian Languages',
      offlineCapable: true,
      license: 'Apache-2.0 / MIT (per voice)',
      version: '2025.x',
      installedOnServer: false,
      checksumSha256: null,
      installInstructions: 'Download verified per-language ONNX voice archive and mount to /models/indic-speak.',
    },
    {
      id: 'whisper-cpp-small',
      name: 'Whisper.cpp Multilingual Small',
      task: 'ASR',
      provider: 'ggerganov/whisper.cpp',
      sizeLabel: '~488 MB (Q8_0)',
      minRamGb: 2,
      supportedLanguages: 'English, Hindi, Bengali, Tamil, Telugu, Urdu, Nepali (Assamese variable)',
      offlineCapable: true,
      license: 'MIT License',
      version: 'ggml-small',
      installedOnServer: false,
      checksumSha256: null,
      installInstructions: 'Optional C++/WASM fallback for edge stations without GPU.',
    },
    {
      id: 'piper-tts-local',
      name: 'Piper / Coqui Local Voice',
      task: 'TTS',
      provider: 'Rhasspy Piper',
      sizeLabel: '~65 MB per voice',
      minRamGb: 1,
      supportedLanguages: 'English, Hindi, Nepali (limited Assamese)',
      offlineCapable: true,
      license: 'MIT License',
      version: 'piper-onnx-1.2',
      installedOnServer: false,
      checksumSha256: null,
      installInstructions: 'Lightweight offline TTS fallback for low-resource Raspberry Pi / rugged field laptops.',
    },
  ];
}

export function findDistrictCriticalFacilities(districtId: string, userLat?: number, userLon?: number) {
  const district = DISTRICT_MAP.get(districtId);
  if (!district) {
    throw new Error(`Unknown district: ${districtId}`);
  }
  const refLat = typeof userLat === 'number' && Number.isFinite(userLat) ? userLat : district.lat;
  const refLon = typeof userLon === 'number' && Number.isFinite(userLon) ? userLon : district.lon;

  // Honest directory: district command anchor + regional emergency contacts; operational availability is NEVER fabricated.
  const nearbyCommandNodes = ASSAM_DISTRICTS.map((d) => ({
    districtId: d.id,
    name: `${d.districtName} DDMA Emergency Control Node (${d.name})`,
    basin: d.basin,
    lat: d.lat,
    lon: d.lon,
    distanceKm: haversineDistanceKm(refLat, refLon, d.lat, d.lon),
    operationalStatus: 'UNVERIFIED_EXTERNAL_STATUS' as const,
    verificationNote: 'Call 1077 (District DDMA) or 1070 (ASDMA) to verify live shelter/hospital capacity and road access.',
  }))
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 5);

  return {
    referencePoint: { lat: refLat, lon: refLon, source: userLat !== undefined ? 'User GPS / Provided Coordinate' : 'District Centroid' },
    nearbyCommandNodes,
    disclaimer:
      'Operational readiness, bed capacity, and road passability are NOT simulated or assumed open; always confirm via DDMA (1077) or ERSS (112).',
  };
}
