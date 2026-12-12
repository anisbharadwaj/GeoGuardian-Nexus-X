import { z } from 'zod';
import {
  DISTRICT_MAP,
  ASSAM_DISTRICTS,
} from '../data/assamDistricts.ts';
import {
  getCacheEntry,
  setCacheEntry,
  logSystemEvent,
} from '../db.ts';
import type {
  DistrictMetadata,
  ElevationGridResponse,
  FloodTelemetry,
  FreshnessStatus,
  TerrainTelemetry,
  WeatherTelemetry,
} from '../../shared/types.ts';

const WEATHER_TTL_MS = 10 * 60 * 1000; // 10 min
const FLOOD_TTL_MS = 20 * 60 * 1000; // 20 min
const ELEVATION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

const OpenMeteoWeatherSchema = z.object({
  current: z.object({
    temperature_2m: z.number().optional().default(26),
    relative_humidity_2m: z.number().optional().default(78),
    precipitation: z.number().optional().default(0),
    surface_pressure: z.number().optional().default(1008),
    cloud_cover: z.number().optional().default(45),
    wind_speed_10m: z.number().optional().default(8),
    wind_direction_10m: z.number().optional().default(180),
  }).optional(),
  hourly: z.object({
    time: z.array(z.string()),
    precipitation: z.array(z.number().nullable()),
    precipitation_probability: z.array(z.number().nullable()).optional(),
  }).optional(),
  daily: z.object({
    time: z.array(z.string()),
    precipitation_sum: z.array(z.number().nullable()),
    precipitation_probability_max: z.array(z.number().nullable()).optional(),
    temperature_2m_max: z.array(z.number().nullable()).optional(),
    temperature_2m_min: z.array(z.number().nullable()).optional(),
  }).optional(),
});

const OpenMeteoFloodSchema = z.object({
  daily: z.object({
    time: z.array(z.string()),
    river_discharge: z.array(z.number().nullable()).optional(),
    river_discharge_mean: z.array(z.number().nullable()).optional(),
    river_discharge_max: z.array(z.number().nullable()).optional(),
  }).optional(),
});

const OpenMeteoElevationSchema = z.object({
  elevation: z.array(z.number()),
});

export interface ApiHealthTracker {
  weather: FreshnessStatus;
  flood: FreshnessStatus;
  elevation: FreshnessStatus;
}

export const apiHealthTracker: ApiHealthTracker = {
  weather: 'FRESH',
  flood: 'FRESH',
  elevation: 'FRESH',
};

async function fetchJsonWithRetry<T>(
  url: string,
  schema: z.ZodType<T>,
  timeoutMs = 5500,
  retries = 1,
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const raw = await res.json();
      return schema.parse(raw);
    } catch (err) {
      lastErr = err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Upstream request failed');
}

// Monthly climatological daily rainfall baseline (mm/day) for Assam valley (IMD reference context)
function getAssamClimatologicalDailyNormalMm(monthIndex0: number, district: DistrictMetadata): number {
  const monthlyNormals = [0.6, 1.3, 3.2, 7.5, 12.8, 17.5, 19.2, 16.4, 11.8, 4.9, 1.1, 0.5];
  const base = monthlyNormals[monthIndex0] ?? 6.0;
  // Upper Assam & Barak/Barail hills receive slightly higher monsoon precipitation
  const orographicFactor = district.basin === 'Barak' || district.typicalSlopeDeg > 10 ? 1.18 : 1.0;
  return Number((base * orographicFactor).toFixed(1));
}

function buildFallbackWeather(district: DistrictMetadata, note: string, status: FreshnessStatus): WeatherTelemetry {
  const now = new Date();
  const monthIdx = now.getUTCMonth();
  const dailyNormal = getAssamClimatologicalDailyNormalMm(monthIdx, district);
  const forecast7Day = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getTime() + i * 86400_000);
    return {
      date: d.toISOString().slice(0, 10),
      rainMm: Number((dailyNormal * (0.85 + ((i * 7 + district.name.length) % 5) * 0.1)).toFixed(1)),
      precipProbabilityMax: monthIdx >= 4 && monthIdx <= 8 ? 65 : 25,
      tempMaxC: district.elevationFallbackM > 300 ? 25 : 31,
      tempMinC: district.elevationFallbackM > 300 ? 17 : 22,
      historicalNormalMm: dailyNormal,
    };
  });

  const rain24h = Number((dailyNormal * 1.1).toFixed(1));
  const rain72h = Number((dailyNormal * 3.0).toFixed(1));

  return {
    districtId: district.id,
    temperatureC: district.elevationFallbackM > 300 ? 22.4 : 27.8,
    relativeHumidityPct: monthIdx >= 4 && monthIdx <= 8 ? 84 : 72,
    windSpeedKmh: 9.2,
    windDirectionDeg: 205,
    surfacePressureHpa: district.elevationFallbackM > 300 ? 945 : 1007,
    cloudCoverPct: monthIdx >= 4 && monthIdx <= 8 ? 72 : 35,
    currentPrecipitationMmHr: Number((rain24h / 24).toFixed(2)),
    rain24hMm: rain24h,
    rain72hMm: rain72h,
    precipProbabilityPct: forecast7Day[0].precipProbabilityMax,
    rainfallAnomalyPct: 0,
    forecast7Day,
    provenance: {
      source: 'Climatological Cached Fallback (Open-Meteo unreachable)',
      classification: 'CACHED_FALLBACK',
      fetchedAtUtc: now.toISOString(),
      location: `${district.name} (${district.lat.toFixed(4)}, ${district.lon.toFixed(4)})`,
      units: 'mm, °C, km/h, hPa, %',
      status,
      confidence: 'LOW',
      notes: note,
    },
  };
}

export async function getWeatherTelemetry(districtId: string): Promise<WeatherTelemetry> {
  const district = DISTRICT_MAP.get(districtId);
  if (!district) {
    throw new Error(`Unknown district: ${districtId}`);
  }

  const cacheKey = `weather:${district.id}`;
  const cached = getCacheEntry(cacheKey);
  if (cached && Date.parse(cached.expires_at_utc) > Date.now()) {
    return JSON.parse(cached.payload_json) as WeatherTelemetry;
  }

  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${district.lat}&longitude=${district.lon}` +
    `&current=temperature_2m,relative_humidity_2m,precipitation,surface_pressure,cloud_cover,wind_speed_10m,wind_direction_10m` +
    `&hourly=precipitation,precipitation_probability` +
    `&daily=precipitation_sum,precipitation_probability_max,temperature_2m_max,temperature_2m_min` +
    `&past_days=3&forecast_days=7&timezone=Asia%2FKolkata`;

  try {
    const data = await fetchJsonWithRetry(url, OpenMeteoWeatherSchema);
    const nowIso = new Date().toISOString();
    const hourlyPrecip = data.hourly?.precipitation ?? [];
    const hourlyProb = data.hourly?.precipitation_probability ?? [];

    // Open-Meteo returns past_days=3 (72 hours) + forecast_days=7.
    // Index 72 corresponds to approximately current hour.
    const anchorIdx = Math.min(72, Math.max(0, hourlyPrecip.length - 1));
    const slice24 = hourlyPrecip.slice(Math.max(0, anchorIdx - 23), anchorIdx + 1);
    const slice72 = hourlyPrecip.slice(Math.max(0, anchorIdx - 71), anchorIdx + 1);

    const sumValues = (arr: Array<number | null>): number =>
      Number(arr.reduce<number>((acc, v) => acc + (typeof v === 'number' && Number.isFinite(v) ? v : 0), 0).toFixed(1));

    const rain24hMm = sumValues(slice24);
    const rain72hMm = sumValues(slice72);

    const monthIdx = new Date().getUTCMonth();
    const dailyNormal = getAssamClimatologicalDailyNormalMm(monthIdx, district);
    const anomalyPct =
      dailyNormal > 0 ? Number((((rain24hMm - dailyNormal) / dailyNormal) * 100).toFixed(1)) : null;

    const dailyTimes = data.daily?.time ?? [];
    // Skip past_days=3 to align 7-day forecast starting from today
    const startDailyIdx = Math.min(3, Math.max(0, dailyTimes.length - 7));
    const forecast7Day = dailyTimes.slice(startDailyIdx, startDailyIdx + 7).map((dateStr, offset) => {
      const idx = startDailyIdx + offset;
      return {
        date: dateStr,
        rainMm: Number((data.daily?.precipitation_sum[idx] ?? 0).toFixed(1)),
        precipProbabilityMax: Math.round(data.daily?.precipitation_probability_max?.[idx] ?? 0),
        tempMaxC: Number((data.daily?.temperature_2m_max?.[idx] ?? 30).toFixed(1)),
        tempMinC: Number((data.daily?.temperature_2m_min?.[idx] ?? 22).toFixed(1)),
        historicalNormalMm: dailyNormal,
      };
    });

    const result: WeatherTelemetry = {
      districtId: district.id,
      temperatureC: Number((data.current?.temperature_2m ?? 26).toFixed(1)),
      relativeHumidityPct: Math.round(data.current?.relative_humidity_2m ?? 75),
      windSpeedKmh: Number((data.current?.wind_speed_10m ?? 0).toFixed(1)),
      windDirectionDeg: Math.round(data.current?.wind_direction_10m ?? 0),
      surfacePressureHpa: Number((data.current?.surface_pressure ?? 1008).toFixed(1)),
      cloudCoverPct: Math.round(data.current?.cloud_cover ?? 0),
      currentPrecipitationMmHr: Number((data.current?.precipitation ?? 0).toFixed(2)),
      rain24hMm,
      rain72hMm,
      precipProbabilityPct: Math.round(hourlyProb[anchorIdx] ?? forecast7Day[0]?.precipProbabilityMax ?? 0),
      rainfallAnomalyPct: anomalyPct,
      forecast7Day,
      provenance: {
        source: 'Open-Meteo Weather Forecast & Analysis API',
        classification: 'WEATHER_FORECAST',
        fetchedAtUtc: nowIso,
        location: `${district.name} (${district.lat.toFixed(4)}, ${district.lon.toFixed(4)})`,
        units: 'mm, mm/h, °C, km/h, hPa, %',
        status: 'FRESH',
        confidence: 'HIGH',
        notes: 'Combines past 72h assimilated analysis and 7-day NWP forecast; not a physical rain-gauge station.',
      },
    };

    apiHealthTracker.weather = 'FRESH';
    setCacheEntry(cacheKey, result, result.provenance.source, result.provenance.classification, WEATHER_TTL_MS);
    return result;
  } catch (err) {
    apiHealthTracker.weather = 'STALE';
    logSystemEvent('WARN', 'hydrologyService.weather', `Weather fetch failed for ${district.id}: ${(err as Error).message}`);
    if (cached) {
      const stale = JSON.parse(cached.payload_json) as WeatherTelemetry;
      stale.provenance.status = 'STALE';
      stale.provenance.classification = 'CACHED_FALLBACK';
      stale.provenance.notes = `Serving stale cached telemetry from ${cached.fetched_at_utc} due to upstream timeout.`;
      return stale;
    }
    return buildFallbackWeather(district, 'Upstream weather API unavailable; displaying climatological baseline fallback.', 'UNAVAILABLE');
  }
}

export async function getDistrictElevationM(district: DistrictMetadata): Promise<{
  elevationM: number;
  status: FreshnessStatus;
  source: string;
  fetchedAtUtc: string;
}> {
  const cacheKey = `elevation:${district.id}`;
  const cached = getCacheEntry(cacheKey);
  if (cached && Date.parse(cached.expires_at_utc) > Date.now()) {
    return JSON.parse(cached.payload_json);
  }

  const url = `https://api.open-meteo.com/v1/elevation?latitude=${district.lat}&longitude=${district.lon}`;
  try {
    const data = await fetchJsonWithRetry(url, OpenMeteoElevationSchema, 4500, 1);
    const elevationM = Math.round(data.elevation[0] ?? district.elevationFallbackM);
    const payload = {
      elevationM,
      status: 'FRESH' as FreshnessStatus,
      source: 'Open-Meteo Elevation API (Copernicus DEM GLO-90)',
      fetchedAtUtc: new Date().toISOString(),
    };
    apiHealthTracker.elevation = 'FRESH';
    setCacheEntry(cacheKey, payload, payload.source, 'LIVE_OBSERVATION', ELEVATION_TTL_MS);
    return payload;
  } catch (err) {
    apiHealthTracker.elevation = 'STALE';
    logSystemEvent('WARN', 'hydrologyService.elevation', `Elevation fetch failed for ${district.id}: ${(err as Error).message}`);
    if (cached) {
      const parsed = JSON.parse(cached.payload_json);
      return { ...parsed, status: 'STALE' };
    }
    return {
      elevationM: district.elevationFallbackM,
      status: 'UNAVAILABLE',
      source: 'Local District Elevation Baseline (Open-Meteo DEM unreachable)',
      fetchedAtUtc: new Date().toISOString(),
    };
  }
}

export async function getFloodTelemetry(districtId: string): Promise<FloodTelemetry> {
  const district = DISTRICT_MAP.get(districtId);
  if (!district) {
    throw new Error(`Unknown district: ${districtId}`);
  }

  const cacheKey = `flood:${district.id}`;
  const cached = getCacheEntry(cacheKey);
  const elev = await getDistrictElevationM(district);

  if (cached && Date.parse(cached.expires_at_utc) > Date.now()) {
    const parsed = JSON.parse(cached.payload_json) as FloodTelemetry;
    parsed.elevationM = elev.elevationM;
    return parsed;
  }

  const url =
    `https://flood-api.open-meteo.com/v1/flood?latitude=${district.lat}&longitude=${district.lon}` +
    `&daily=river_discharge,river_discharge_mean,river_discharge_max&past_days=7&forecast_days=7`;

  try {
    const data = await fetchJsonWithRetry(url, OpenMeteoFloodSchema, 6000, 1);
    const times = data.daily?.time ?? [];
    const discharges = data.daily?.river_discharge ?? [];
    const means = data.daily?.river_discharge_mean ?? [];
    const maxes = data.daily?.river_discharge_max ?? [];

    const todayIdx = Math.min(7, Math.max(0, times.length - 1));
    const currentDischarge = discharges[todayIdx] ?? null;
    const currentMean = means[todayIdx] ?? null;

    const dischargeSeries = times.map((dateStr, idx) => ({
      date: dateStr,
      dischargeM3s: discharges[idx] !== undefined && discharges[idx] !== null ? Number(discharges[idx]!.toFixed(1)) : null,
      meanM3s: means[idx] !== undefined && means[idx] !== null ? Number(means[idx]!.toFixed(1)) : null,
      maxM3s: maxes[idx] !== undefined && maxes[idx] !== null ? Number(maxes[idx]!.toFixed(1)) : null,
      isForecast: idx > todayIdx,
    }));

    const ratio =
      currentDischarge !== null && currentMean !== null && currentMean > 0
        ? Number((currentDischarge / currentMean).toFixed(2))
        : null;

    const result: FloodTelemetry = {
      districtId: district.id,
      modelledDischargeM3s: currentDischarge !== null ? Number(currentDischarge.toFixed(1)) : null,
      historicalMeanDischargeM3s: currentMean !== null ? Number(currentMean.toFixed(1)) : null,
      dischargeAnomalyRatio: ratio,
      dischargeSeries,
      elevationM: elev.elevationM,
      riverProximityKm: district.riverProximityKm,
      floodProneZone: district.floodProneZoneNote,
      officialGaugeStatus: 'DATA UNAVAILABLE — GAUGE SOURCE NOT CONNECTED',
      provenance: {
        source: 'Open-Meteo Flood API (Copernicus GloFAS v4 Model)',
        classification: 'MODELLED_ESTIMATE',
        fetchedAtUtc: new Date().toISOString(),
        location: `${district.name} (~5km GloFAS grid cell)`,
        units: 'm³/s (modelled river discharge)',
        status: currentDischarge !== null ? 'FRESH' : 'UNAVAILABLE',
        confidence: currentDischarge !== null ? 'MEDIUM' : 'LOW',
        notes: 'GloFAS grid-modelled discharge estimate; NOT an official physical CWC/ASDMA river gauge reading.',
      },
    };

    apiHealthTracker.flood = currentDischarge !== null ? 'FRESH' : 'UNAVAILABLE';
    setCacheEntry(cacheKey, result, result.provenance.source, result.provenance.classification, FLOOD_TTL_MS);
    return result;
  } catch (err) {
    apiHealthTracker.flood = 'STALE';
    logSystemEvent('WARN', 'hydrologyService.flood', `Flood fetch failed for ${district.id}: ${(err as Error).message}`);
    if (cached) {
      const stale = JSON.parse(cached.payload_json) as FloodTelemetry;
      stale.elevationM = elev.elevationM;
      stale.provenance.status = 'STALE';
      stale.provenance.classification = 'CACHED_FALLBACK';
      stale.provenance.notes = `Serving stale cached GloFAS estimate from ${cached.fetched_at_utc}.`;
      return stale;
    }

    return {
      districtId: district.id,
      modelledDischargeM3s: null,
      historicalMeanDischargeM3s: null,
      dischargeAnomalyRatio: null,
      dischargeSeries: [],
      elevationM: elev.elevationM,
      riverProximityKm: district.riverProximityKm,
      floodProneZone: district.floodProneZoneNote,
      officialGaugeStatus: 'DATA UNAVAILABLE — GAUGE SOURCE NOT CONNECTED',
      provenance: {
        source: 'Open-Meteo Flood API (Unavailable)',
        classification: 'UNAVAILABLE',
        fetchedAtUtc: new Date().toISOString(),
        location: `${district.name}`,
        units: 'm³/s',
        status: 'UNAVAILABLE',
        confidence: 'LOW',
        notes: 'Upstream GloFAS flood API unreachable and no cached value exists.',
      },
    };
  }
}

export async function getTerrainTelemetry(districtId: string): Promise<TerrainTelemetry> {
  const district = DISTRICT_MAP.get(districtId);
  if (!district) {
    throw new Error(`Unknown district: ${districtId}`);
  }
  const elev = await getDistrictElevationM(district);
  // Estimate subtle curvature proxy from slope and geological susceptibility
  const curvatureIndex = Number((district.typicalSlopeDeg > 12 ? 0.65 : district.typicalSlopeDeg > 5 ? 0.35 : 0.12).toFixed(2));

  return {
    districtId: district.id,
    elevationM: elev.elevationM,
    slopeDeg: district.typicalSlopeDeg,
    curvatureIndex,
    soilType: district.soilType,
    landCover: district.landCover,
    geologicalSusceptibility: district.geologicalSusceptibility,
    drainageProximityKm: district.riverProximityKm,
    demSource: elev.source,
    provenance: {
      source: `${elev.source} + Regional Terrain Attributes`,
      classification: elev.status === 'FRESH' ? 'MODELLED_ESTIMATE' : 'CACHED_FALLBACK',
      fetchedAtUtc: elev.fetchedAtUtc,
      location: `${district.name} (${district.lat.toFixed(4)}, ${district.lon.toFixed(4)})`,
      units: 'm, degrees (°), km',
      status: elev.status,
      confidence: elev.status === 'FRESH' ? 'MEDIUM' : 'LOW',
      notes: 'Point elevation from Copernicus DEM GLO-90; slope/soil/geology represent district-level engineering baselines.',
    },
  };
}

// Fetch a real Copernicus DEM elevation grid across Assam for the 3D terrain mesh
export async function getAssamElevationGrid(): Promise<ElevationGridResponse> {
  const cacheKey = 'assam_dem_grid_17x11';
  const cached = getCacheEntry(cacheKey);
  if (cached && Date.parse(cached.expires_at_utc) > Date.now()) {
    return JSON.parse(cached.payload_json) as ElevationGridResponse;
  }

  const rows = 11;
  const cols = 17;
  const minLat = 24.4;
  const maxLat = 27.9;
  const minLon = 89.6;
  const maxLon = 95.6;

  const lats: number[] = [];
  const lons: number[] = [];
  for (let r = 0; r < rows; r += 1) {
    const lat = minLat + (r / (rows - 1)) * (maxLat - minLat);
    for (let c = 0; c < cols; c += 1) {
      const lon = minLon + (c / (cols - 1)) * (maxLon - minLon);
      lats.push(Number(lat.toFixed(3)));
      lons.push(Number(lon.toFixed(3)));
    }
  }

  try {
    // Open-Meteo Elevation accepts up to 100 coordinates per request, so split 187 points into 2 batches
    const split = 95;
    const url1 = `https://api.open-meteo.com/v1/elevation?latitude=${lats.slice(0, split).join(',')}&longitude=${lons.slice(0, split).join(',')}`;
    const url2 = `https://api.open-meteo.com/v1/elevation?latitude=${lats.slice(split).join(',')}&longitude=${lons.slice(split).join(',')}`;

    const [res1, res2] = await Promise.all([
      fetchJsonWithRetry(url1, OpenMeteoElevationSchema, 6500, 1),
      fetchJsonWithRetry(url2, OpenMeteoElevationSchema, 6500, 1),
    ]);

    const elevationsM = [...res1.elevation, ...res2.elevation].map((v) => Math.max(0, Math.round(v)));
    if (elevationsM.length !== rows * cols) {
      throw new Error('Unexpected elevation grid length');
    }

    const payload: ElevationGridResponse = {
      rows,
      cols,
      minLat,
      maxLat,
      minLon,
      maxLon,
      elevationsM,
      source: 'Open-Meteo Elevation API (Copernicus DEM GLO-90 Regional Grid)',
      classification: 'LIVE_OBSERVATION',
      fetchedAtUtc: new Date().toISOString(),
    };

    setCacheEntry(cacheKey, payload, payload.source, payload.classification, ELEVATION_TTL_MS);
    return payload;
  } catch (err) {
    logSystemEvent('WARN', 'hydrologyService.demGrid', `Regional DEM grid fetch failed: ${(err as Error).message}`);
    if (cached) {
      const stale = JSON.parse(cached.payload_json) as ElevationGridResponse;
      stale.classification = 'CACHED_FALLBACK';
      return stale;
    }

    // Clearly labelled topographic baseline fallback reflecting Eastern Himalayas (North),
    // Brahmaputra Valley floor (Center), Meghalaya/Karbi/Barail hills (South)
    const elevationsM: number[] = [];
    for (let r = 0; r < rows; r += 1) {
      const lat = minLat + (r / (rows - 1)) * (maxLat - minLat);
      for (let c = 0; c < cols; c += 1) {
        const lon = minLon + (c / (cols - 1)) * (maxLon - minLon);
        let elev = 65;
        // Eastern Himalayas north of 27.0°N
        if (lat > 27.15) {
          elev += (lat - 27.15) * 1650;
        }
        // Meghalaya / Shillong plateau (25.2-26.0, 90.5-92.3)
        if (lat >= 25.1 && lat <= 25.95 && lon >= 90.4 && lon <= 92.4) {
          elev += 720 * Math.sin(((lon - 90.4) / 2.0) * Math.PI);
        }
        // Karbi Anglong & Barail / Dima Hasao hills
        if (lat >= 24.9 && lat <= 26.2 && lon >= 92.6 && lon <= 93.8) {
          elev += 560 * Math.sin(((lat - 24.9) / 1.3) * Math.PI);
        }
        // Naga / Patkai eastern hills
        if (lon > 94.8 && lat < 27.0) {
          elev += (lon - 94.8) * 680;
        }
        // Barak valley low floor near Silchar
        if (lat < 25.0 && lon >= 92.3 && lon <= 93.2) {
          elev = Math.min(elev, 32);
        }
        elevationsM.push(Math.round(elev));
      }
    }

    return {
      rows,
      cols,
      minLat,
      maxLat,
      minLon,
      maxLon,
      elevationsM,
      source: 'Topographic Visualization Baseline Fallback (Open-Meteo DEM unreachable)',
      classification: 'CACHED_FALLBACK',
      fetchedAtUtc: new Date().toISOString(),
    };
  }
}

export async function getAllDistrictsTelemetrySummary() {
  return Promise.all(
    ASSAM_DISTRICTS.map(async (d) => {
      const [weather, flood, terrain] = await Promise.all([
        getWeatherTelemetry(d.id),
        getFloodTelemetry(d.id),
        getTerrainTelemetry(d.id),
      ]);
      return { district: d, weather, flood, terrain };
    }),
  );
}
