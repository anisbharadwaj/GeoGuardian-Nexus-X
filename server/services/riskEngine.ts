import type {
  AlertLevel,
  ContributingFactor,
  DistrictMetadata,
  FloodTelemetry,
  RiskAssessment,
  SimulationComparison,
  SimulationInput,
  TerrainTelemetry,
  WeatherTelemetry,
} from '../../shared/types.ts';

export const RISK_MODEL_VERSION = 'GGX-COMPOUND-v1.4.0-PROVISIONAL';

export const LANDSLIDE_WEIGHTS = {
  slope: 0.25,
  rainfall: 0.25,
  geology: 0.15,
  soil: 0.1,
  landCover: 0.1,
  drainage: 0.1,
  historical: 0.05,
} as const;

export function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1, val));
}

export function classifyAlertLevel(score: number): { level: AlertLevel; glyph: string } {
  if (score >= 80) return { level: 'CRITICAL', glyph: '✖' };
  if (score >= 60) return { level: 'VERY HIGH', glyph: '■' };
  if (score >= 40) return { level: 'HIGH', glyph: '◆' };
  if (score >= 20) return { level: 'MODERATE', glyph: '▲' };
  return { level: 'LOW', glyph: '●' };
}

export interface RiskComputeInputs {
  district: DistrictMetadata;
  rainIntensityMmHr: number;
  rain24hMm: number;
  rain72hMm: number;
  riverDischargeM3s: number | null;
  historicalMeanDischargeM3s: number | null;
  elevationM: number;
  slopeDeg: number;
  soilSaturationPct: number;
  isSimulation: boolean;
  missingInformation?: string[];
  hasStaleData?: boolean;
}

export function calculateDistrictRisk(inputs: RiskComputeInputs): RiskAssessment {
  const { district } = inputs;
  const missingInfo = [...(inputs.missingInformation ?? [])];

  // 1. Rainfall intensity & accumulation normalization (0..1)
  const rainIntensityNorm = clamp01(inputs.rainIntensityMmHr / 45); // 45 mm/hr cloudburst threshold
  const rain24Norm = clamp01(inputs.rain24hMm / 180); // 180 mm/24h extreme IMD band
  const rain72Norm = clamp01(inputs.rain72hMm / 350);
  const rainfallNorm = clamp01(0.42 * rainIntensityNorm + 0.35 * rain24Norm + 0.23 * rain72Norm);

  // 2. River condition normalization (0..1)
  let riverNorm = 0.22; // conservative neutral prior when discharge data is unavailable
  let riverNote = 'Based on river proximity baseline (discharge unavailable)';
  if (inputs.riverDischargeM3s !== null && inputs.riverDischargeM3s >= 0) {
    const refMean =
      inputs.historicalMeanDischargeM3s && inputs.historicalMeanDischargeM3s > 0
        ? inputs.historicalMeanDischargeM3s
        : 2500;
    const ratio = inputs.riverDischargeM3s / refMean;
    // ratio 1.0 -> ~0.25, ratio 2.5 -> ~0.70, ratio >= 3.5 -> 1.0
    const ratioNorm = clamp01((ratio - 0.5) / 2.8);
    // Also factor absolute surge magnitude for major Brahmaputra/Barak mainstem flow
    const magnitudeNorm = clamp01(inputs.riverDischargeM3s / 28000);
    riverNorm = clamp01(0.7 * ratioNorm + 0.3 * magnitudeNorm);
    riverNote = `Modelled discharge ${inputs.riverDischargeM3s.toFixed(0)} m³/s (${ratio.toFixed(2)}x reference mean)`;
  } else {
    missingInfo.push('Modelled river discharge temporarily unavailable from GloFAS.');
  }

  // Always note official physical CWC gauge gap per scientific integrity rules
  missingInfo.push('Official CWC/ASDMA physical river gauge stage height not connected (using GloFAS modelled discharge).');

  // 3. Flood Hazard Score (0..100)
  // Low elevation relative to 120m valley floor + close river proximity amplify runoff/discharge impact
  const lowElevationFactor = clamp01(1 - (inputs.elevationM - 15) / 160);
  const proximityFactor = clamp01(1 - district.riverProximityKm / 12);
  const soilSatNorm = clamp01(inputs.soilSaturationPct / 100);

  const floodNorm = clamp01(
    0.34 * rainfallNorm +
      0.36 * riverNorm +
      0.14 * lowElevationFactor +
      0.10 * proximityFactor +
      0.06 * soilSatNorm,
  );

  // 4. Landslide Susceptibility Score (0..100)
  // Uses explicit configurable engineering weights:
  // Slope 25%, Rainfall 25%, Geology 15%, Soil 10%, Land Cover 10%, Drainage 10%, Historical 5%
  const slopeNorm = clamp01(inputs.slopeDeg / 35);
  const drainageNorm = clamp01(1 - district.riverProximityKm / 15);
  const soilLandslideNorm = clamp01(0.55 * district.soilPermeabilityIndex + 0.45 * soilSatNorm);

  let rawLandslideNorm =
    LANDSLIDE_WEIGHTS.slope * slopeNorm +
    LANDSLIDE_WEIGHTS.rainfall * rainfallNorm +
    LANDSLIDE_WEIGHTS.geology * district.geologicalSusceptibility +
    LANDSLIDE_WEIGHTS.soil * soilLandslideNorm +
    LANDSLIDE_WEIGHTS.landCover * district.landCoverRiskIndex +
    LANDSLIDE_WEIGHTS.drainage * drainageNorm +
    LANDSLIDE_WEIGHTS.historical * district.historicalLandslideIndex;

  // Physical constraint: flat alluvial plains (< 3 deg slope) cannot realistically score high landslide susceptibility
  if (inputs.slopeDeg < 3) {
    rawLandslideNorm = Math.min(rawLandslideNorm, 0.24);
  } else if (inputs.slopeDeg < 6) {
    rawLandslideNorm = Math.min(rawLandslideNorm, 0.46);
  }
  const landslideNorm = clamp01(rawLandslideNorm);

  // 5. Exposure & Vulnerability (kept distinct from hazard!)
  const densityNorm = clamp01(district.populationDensityPerKm2 / 1400);
  const infraNorm = clamp01((district.infrastructure.hospitals * 4 + district.infrastructure.schools * 0.25 + district.infrastructure.bridges * 3) / 280);
  const exposureNorm = clamp01(0.65 * densityNorm + 0.35 * infraNorm);
  const vulnerabilityNorm = clamp01(district.vulnerabilityIndex);
  const combinedEV = clamp01(0.52 * exposureNorm + 0.48 * vulnerabilityNorm);

  // 6. Compound Multi-Hazard Risk (avoiding double-counting rainfall across F & L)
  // De-correlate by taking primary hazard max + dampened secondary hazard + exposure/vulnerability modifier
  const primaryHazard = Math.max(floodNorm, landslideNorm);
  const secondaryHazard = Math.min(floodNorm, landslideNorm);
  const compoundHazardNorm = clamp01(1 - (1 - primaryHazard) * (1 - secondaryHazard * 0.55));
  const overallNorm = clamp01(1 - (1 - compoundHazardNorm * 0.88) * (1 - combinedEV * 0.42));

  const floodHazardScore = Number((floodNorm * 100).toFixed(1));
  const landslideSusceptibilityScore = Number((landslideNorm * 100).toFixed(1));
  const rainfallIntensityRisk = Number((rainfallNorm * 100).toFixed(1));
  const riverConditionRisk = Number((riverNorm * 100).toFixed(1));
  const compoundHazardScore = Number((compoundHazardNorm * 100).toFixed(1));
  const exposureScore = Number((exposureNorm * 100).toFixed(1));
  const vulnerabilityScore = Number((vulnerabilityNorm * 100).toFixed(1));
  const overallRiskScore = Number((overallNorm * 100).toFixed(1));

  const { level: alertLevel, glyph: alertGlyph } = classifyAlertLevel(overallRiskScore);

  // Indicative exposed population inside hazard zone (proportional to compound hazard & proximity)
  const zoneFraction = clamp01(0.03 + compoundHazardNorm * 0.24 * (0.5 + 0.5 * proximityFactor));
  const exposedPopulationEstimate = Math.round(district.populationEstimate * zoneFraction);
  const totalFacilities =
    district.infrastructure.hospitals +
    district.infrastructure.schools +
    district.infrastructure.bridges;
  const potentiallyAffectedFacilities = Math.round(totalFacilities * zoneFraction);

  const contributingFactors: ContributingFactor[] = [
    {
      name: 'Rainfall Accumulation & Intensity',
      category: 'WEATHER',
      contributionPct: Number((rainfallNorm * 100).toFixed(1)),
      inputValue: `${inputs.rain24hMm.toFixed(1)} mm / 24h (${inputs.rainIntensityMmHr.toFixed(1)} mm/h)`,
      explanation: 'Combines short-duration cloudburst intensity with 24h and 72h antecedent monsoon rainfall.',
    },
    {
      name: 'Modelled River Discharge & Proximity',
      category: 'FLOOD',
      contributionPct: Number((riverNorm * 100).toFixed(1)),
      inputValue: `${riverNote} · ${district.riverProximityKm} km from ${district.primaryRiver}`,
      explanation: 'Reflects GloFAS modelled flow anomaly relative to reference mean and floodplain proximity.',
    },
    {
      name: 'Terrain Slope & Geological Susceptibility',
      category: 'LANDSLIDE',
      contributionPct: Number((landslideNorm * 100).toFixed(1)),
      inputValue: `${inputs.slopeDeg.toFixed(1)}° slope · Geo index ${(district.geologicalSusceptibility * 100).toFixed(0)}%`,
      explanation: 'Weighted multi-factor susceptibility constrained by terrain slope angle and Tertiary/hill geology.',
    },
    {
      name: 'Community Exposure & Vulnerability',
      category: 'EXPOSURE',
      contributionPct: Number((combinedEV * 100).toFixed(1)),
      inputValue: `${district.populationDensityPerKm2}/km² · Vulnerability ${(vulnerabilityNorm * 100).toFixed(0)}%`,
      explanation: 'Represents population density, critical facility concentration, and baseline socio-infrastructural vulnerability.',
    },
  ];
  contributingFactors.sort((a, b) => b.contributionPct - a.contributionPct);

  const recommendedActions = buildPrecautionaryActions(alertLevel, floodHazardScore, landslideSusceptibilityScore, district);

  const confidenceClassification: 'HIGH' | 'MEDIUM' | 'LOW' = inputs.isSimulation
    ? 'MEDIUM'
    : inputs.hasStaleData || inputs.riverDischargeM3s === null
      ? 'LOW'
      : 'MEDIUM';

  return {
    districtId: district.id,
    districtName: district.name,
    basin: district.basin,
    isSimulation: inputs.isSimulation,
    floodHazardScore,
    landslideSusceptibilityScore,
    rainfallIntensityRisk,
    riverConditionRisk,
    compoundHazardScore,
    exposureScore,
    vulnerabilityScore,
    overallRiskScore,
    alertLevel,
    alertGlyph,
    exposedPopulationEstimate,
    potentiallyAffectedFacilities,
    confidenceClassification,
    contributingFactors,
    missingInformation: missingInfo,
    modelLimitations: [
      'Decision-support estimate only — NOT an official ASDMA, IMD, or CWC warning.',
      'Landslide weights (25% slope, 25% rainfall, 15% geology, 10% soil/landcover/drainage, 5% history) are initial engineering assumptions requiring historical calibration.',
      'Population exposure derives from 2011 Census district totals scaled by modelled hazard zone proximity, not building-footprint micro-surveys.',
    ],
    recommendedActions,
    provisionalThresholdsNote:
      'Provisional thresholds: 0–19 LOW, 20–39 MODERATE, 40–59 HIGH, 60–79 VERY HIGH, 80–100 CRITICAL.',
    modelVersion: RISK_MODEL_VERSION,
    calculatedAtUtc: new Date().toISOString(),
  };
}

function buildPrecautionaryActions(
  level: AlertLevel,
  floodScore: number,
  landslideScore: number,
  district: DistrictMetadata,
): string[] {
  const actions: string[] = [];

  if (level === 'CRITICAL' || level === 'VERY HIGH') {
    actions.push(`Activate local DEOC/ASDMA monitoring (Helpline 1070 / 1077) for ${district.districtName} and verify official evacuation advisories.`);
    actions.push('Move essential documents, medicines, livestock, and emergency kits to elevated ground or designated relief shelters.');
  } else if (level === 'HIGH') {
    actions.push(`Maintain heightened situational readiness in low-lying wards and riverbanks near ${district.primaryRiver}.`);
    actions.push('Verify local shelter routes and keep mobile power banks and emergency contacts (112 / 1070 / 108) accessible.');
  } else {
    actions.push('Continue routine monitoring of Open-Meteo 7-day rainfall outlook and official IMD/ASDMA bulletins.');
  }

  if (landslideScore >= 45) {
    actions.push('Avoid steep hill cuts, unstable road embankments, and valley slopes during intense rainfall bursts; watch for muddy spring seepage or ground cracks.');
  }
  if (floodScore >= 45) {
    actions.push('Do not cross flooded causeways, submerged bridges, or fast-flowing tributary channels; avoid river ferry transit during surge conditions.');
  }

  return actions.slice(0, 4);
}

export function assessFromTelemetry(
  district: DistrictMetadata,
  weather: WeatherTelemetry,
  flood: FloodTelemetry,
  terrain: TerrainTelemetry,
): RiskAssessment {
  const soilSatPct = Math.min(98, Math.max(25, Math.round(35 + weather.rain72hMm * 0.45 + district.soilPermeabilityIndex * 20)));
  const missing: string[] = [];
  if (weather.provenance.status !== 'FRESH') {
    missing.push(`Weather data status: ${weather.provenance.status}`);
  }
  if (flood.provenance.status !== 'FRESH') {
    missing.push(`Flood discharge data status: ${flood.provenance.status}`);
  }

  return calculateDistrictRisk({
    district,
    rainIntensityMmHr: weather.currentPrecipitationMmHr,
    rain24hMm: weather.rain24hMm,
    rain72hMm: weather.rain72hMm,
    riverDischargeM3s: flood.modelledDischargeM3s,
    historicalMeanDischargeM3s: flood.historicalMeanDischargeM3s,
    elevationM: terrain.elevationM,
    slopeDeg: terrain.slopeDeg,
    soilSaturationPct: soilSatPct,
    isSimulation: false,
    missingInformation: missing,
    hasStaleData: weather.provenance.status !== 'FRESH' || flood.provenance.status !== 'FRESH',
  });
}

export function runSimulationComparison(
  district: DistrictMetadata,
  baseline: RiskAssessment,
  terrain: TerrainTelemetry,
  flood: FloodTelemetry,
  simInput: SimulationInput,
): SimulationComparison {
  const simulated = calculateDistrictRisk({
    district,
    rainIntensityMmHr: simInput.rainfallIntensityMmHr,
    rain24hMm: simInput.accumulated24hMm,
    rain72hMm: simInput.accumulated72hMm,
    riverDischargeM3s: simInput.riverDischargeM3s,
    historicalMeanDischargeM3s: flood.historicalMeanDischargeM3s ?? 2500,
    elevationM: terrain.elevationM,
    slopeDeg: simInput.slopeDeg,
    soilSaturationPct: simInput.soilSaturationPct,
    isSimulation: true,
    missingInformation: [
      `Hypothetical scenario inputs (${simInput.durationHours}h duration, ${simInput.presetName ?? 'Custom What-If'}).`,
    ],
  });

  return {
    districtId: district.id,
    districtName: district.name,
    baseline,
    simulated,
    deltaOverall: Number((simulated.overallRiskScore - baseline.overallRiskScore).toFixed(1)),
    deltaFlood: Number((simulated.floodHazardScore - baseline.floodHazardScore).toFixed(1)),
    deltaLandslide: Number((simulated.landslideSusceptibilityScore - baseline.landslideSusceptibilityScore).toFixed(1)),
    label: 'SIMULATED SCENARIO — HYPOTHETICAL WHAT-IF ANALYSIS',
    disclaimer: 'Hypothetical Monsoon Lab simulation for preparedness testing; NOT an official meteorological forecast or government warning.',
  };
}
