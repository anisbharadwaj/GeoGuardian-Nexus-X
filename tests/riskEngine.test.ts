import test from 'node:test';
import assert from 'node:assert/strict';
import { DISTRICT_MAP } from '../server/data/assamDistricts.ts';
import {
  calculateDistrictRisk,
  classifyAlertLevel,
  runSimulationComparison,
} from '../server/services/riskEngine.ts';
import type { FloodTelemetry, TerrainTelemetry } from '../shared/types.ts';

test('classifyAlertLevel maps all 5 severity tiers accurately', () => {
  assert.equal(classifyAlertLevel(0).level, 'LOW');
  assert.equal(classifyAlertLevel(19.9).level, 'LOW');
  assert.equal(classifyAlertLevel(20).level, 'MODERATE');
  assert.equal(classifyAlertLevel(45).level, 'HIGH');
  assert.equal(classifyAlertLevel(65).level, 'VERY HIGH');
  assert.equal(classifyAlertLevel(85).level, 'CRITICAL');
});

test('flat alluvial plains constrain landslide susceptibility even under heavy rain', () => {
  const majuli = DISTRICT_MAP.get('majuli')!;
  const risk = calculateDistrictRisk({
    district: majuli,
    rainIntensityMmHr: 40,
    rain24hMm: 220,
    rain72hMm: 450,
    riverDischargeM3s: 22000,
    historicalMeanDischargeM3s: 8500,
    elevationM: 84,
    slopeDeg: 1.1,
    soilSaturationPct: 95,
    isSimulation: false,
  });

  assert.ok(risk.floodHazardScore > 70, `Expected high flood score for Majuli, got ${risk.floodHazardScore}`);
  assert.ok(
    risk.landslideSusceptibilityScore <= 25,
    `Flat floodplain Majuli should cap landslide susceptibility, got ${risk.landslideSusceptibilityScore}`,
  );
  assert.ok(risk.missingInformation.some((m) => m.includes('CWC/ASDMA')));
});

test('steep Barail hills (Haflong) produce elevated landslide susceptibility under cloudburst', () => {
  const haflong = DISTRICT_MAP.get('haflong')!;
  const risk = calculateDistrictRisk({
    district: haflong,
    rainIntensityMmHr: 38,
    rain24hMm: 210,
    rain72hMm: 380,
    riverDischargeM3s: 1200,
    historicalMeanDischargeM3s: 600,
    elevationM: 680,
    slopeDeg: 24.5,
    soilSaturationPct: 92,
    isSimulation: false,
  });

  assert.ok(
    risk.landslideSusceptibilityScore >= 70,
    `Expected high landslide score in Haflong, got ${risk.landslideSusceptibilityScore}`,
  );
  assert.ok(risk.overallRiskScore >= 60);
});

test('missing river discharge triggers explicit missingInformation and lower confidence', () => {
  const biswanath = DISTRICT_MAP.get('biswanath')!;
  const risk = calculateDistrictRisk({
    district: biswanath,
    rainIntensityMmHr: 2,
    rain24hMm: 12,
    rain72hMm: 30,
    riverDischargeM3s: null,
    historicalMeanDischargeM3s: null,
    elevationM: 76,
    slopeDeg: 3.2,
    soilSaturationPct: 50,
    isSimulation: false,
  });

  assert.equal(risk.confidenceClassification, 'LOW');
  assert.ok(risk.missingInformation.some((m) => m.includes('river discharge')));
});

test('simulation comparison preserves baseline and clearly marks simulated output', () => {
  const biswanath = DISTRICT_MAP.get('biswanath')!;
  const baseline = calculateDistrictRisk({
    district: biswanath,
    rainIntensityMmHr: 2,
    rain24hMm: 10,
    rain72hMm: 25,
    riverDischargeM3s: 3500,
    historicalMeanDischargeM3s: 5000,
    elevationM: 76,
    slopeDeg: 3.2,
    soilSaturationPct: 45,
    isSimulation: false,
  });

  const terrain: TerrainTelemetry = {
    districtId: biswanath.id,
    elevationM: 76,
    slopeDeg: 3.2,
    curvatureIndex: 0.12,
    soilType: biswanath.soilType,
    landCover: biswanath.landCover,
    geologicalSusceptibility: biswanath.geologicalSusceptibility,
    drainageProximityKm: biswanath.riverProximityKm,
    demSource: 'Test DEM',
    provenance: {
      source: 'Test',
      classification: 'MODELLED_ESTIMATE',
      fetchedAtUtc: new Date().toISOString(),
      location: 'Biswanath',
      units: 'm',
      status: 'FRESH',
      confidence: 'MEDIUM',
      notes: 'Test',
    },
  };

  const flood: FloodTelemetry = {
    districtId: biswanath.id,
    modelledDischargeM3s: 3500,
    historicalMeanDischargeM3s: 5000,
    dischargeAnomalyRatio: 0.7,
    dischargeSeries: [],
    elevationM: 76,
    riverProximityKm: 4.5,
    floodProneZone: biswanath.floodProneZoneNote,
    officialGaugeStatus: 'DATA UNAVAILABLE — GAUGE SOURCE NOT CONNECTED',
    provenance: terrain.provenance,
  };

  const comp = runSimulationComparison(biswanath, baseline, terrain, flood, {
    districtId: 'biswanath',
    rainfallIntensityMmHr: 42,
    accumulated24hMm: 235,
    accumulated72hMm: 410,
    riverDischargeM3s: 21500,
    soilSaturationPct: 91,
    slopeDeg: 3.2,
    durationHours: 24,
    presetName: 'Extreme Rainfall Scenario',
  });

  assert.equal(comp.baseline.isSimulation, false);
  assert.equal(comp.simulated.isSimulation, true);
  assert.ok(comp.deltaOverall > 15, `Expected positive deltaOverall, got ${comp.deltaOverall}`);
  assert.ok(comp.label.includes('SIMULATED SCENARIO'));
});
