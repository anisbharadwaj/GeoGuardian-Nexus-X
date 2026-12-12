import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { DISTRICT_MAP } from '../server/data/assamDistricts.ts';
import { sanitizeDistrictId, sanitizeUserPrompt } from '../server/security.ts';
import { buildDeterministicAdvisorFallback } from '../server/services/geminiAdvisor.ts';
import { calculateDistrictRisk } from '../server/services/riskEngine.ts';
import { dispatchTelegramAdvisory } from '../server/services/telegramService.ts';
import apiRouter from '../server/routes/api.ts';
import type { DistrictSnapshot } from '../shared/types.ts';

test('sanitizeDistrictId blocks path traversal and injection characters', () => {
  assert.equal(sanitizeDistrictId('guwahati'), 'guwahati');
  assert.equal(sanitizeDistrictId('BISWANATH'), 'biswanath');
  assert.equal(sanitizeDistrictId('../etc/passwd'), null);
  assert.equal(sanitizeDistrictId('guwahati; DROP TABLE'), null);
  assert.equal(sanitizeDistrictId('<script>alert(1)</script>'), null);
});

test('sanitizeUserPrompt strips control characters and bounds length', () => {
  const dirty = 'Hello\u0000\u0007 world ' + 'a'.repeat(800);
  const cleaned = sanitizeUserPrompt(dirty);
  assert.ok(!cleaned.includes('\u0000'));
  assert.ok(cleaned.length <= 600);
});

test('deterministic fallback provides valid English, Assamese, and Hindi advisories without Gemini key', () => {
  const district = DISTRICT_MAP.get('guwahati')!;
  const nowIso = new Date().toISOString();
  const risk = calculateDistrictRisk({
    district,
    rainIntensityMmHr: 15,
    rain24hMm: 85,
    rain72hMm: 160,
    riverDischargeM3s: 12000,
    historicalMeanDischargeM3s: 9000,
    elevationM: 55,
    slopeDeg: 8.5,
    soilSaturationPct: 75,
    isSimulation: false,
  });

  const snapshot: DistrictSnapshot = {
    district,
    weather: {
      districtId: district.id,
      temperatureC: 28,
      relativeHumidityPct: 86,
      windSpeedKmh: 12,
      windDirectionDeg: 180,
      surfacePressureHpa: 1004,
      cloudCoverPct: 80,
      currentPrecipitationMmHr: 15,
      rain24hMm: 85,
      rain72hMm: 160,
      precipProbabilityPct: 90,
      rainfallAnomalyPct: 120,
      forecast7Day: [],
      provenance: {
        source: 'Test Weather',
        classification: 'WEATHER_FORECAST',
        fetchedAtUtc: nowIso,
        location: 'Guwahati',
        units: 'mm',
        status: 'FRESH',
        confidence: 'HIGH',
        notes: 'Test',
      },
    },
    flood: {
      districtId: district.id,
      modelledDischargeM3s: 12000,
      historicalMeanDischargeM3s: 9000,
      dischargeAnomalyRatio: 1.33,
      dischargeSeries: [],
      elevationM: 55,
      riverProximityKm: 1.8,
      floodProneZone: district.floodProneZoneNote,
      officialGaugeStatus: 'DATA UNAVAILABLE — GAUGE SOURCE NOT CONNECTED',
      provenance: {
        source: 'Test Flood',
        classification: 'MODELLED_ESTIMATE',
        fetchedAtUtc: nowIso,
        location: 'Guwahati',
        units: 'm3/s',
        status: 'FRESH',
        confidence: 'MEDIUM',
        notes: 'Test',
      },
    },
    terrain: {
      districtId: district.id,
      elevationM: 55,
      slopeDeg: 8.5,
      curvatureIndex: 0.35,
      soilType: district.soilType,
      landCover: district.landCover,
      geologicalSusceptibility: district.geologicalSusceptibility,
      drainageProximityKm: 1.8,
      demSource: 'Test DEM',
      provenance: {
        source: 'Test DEM',
        classification: 'MODELLED_ESTIMATE',
        fetchedAtUtc: nowIso,
        location: 'Guwahati',
        units: 'm',
        status: 'FRESH',
        confidence: 'MEDIUM',
        notes: 'Test',
      },
    },
    risk,
  };

  const fallback = buildDeterministicAdvisorFallback(snapshot);
  assert.equal(fallback.mode, 'RULE_BASED_FALLBACK');
  assert.ok(fallback.english_advisory.includes('[RULE-BASED ADVISORY]'));
  assert.ok(fallback.assamese_advisory.includes('জিলাত'));
  assert.ok(fallback.hindi_advisory.includes('नियम-आधारित परामर्श'));
});

test('telegram dispatcher honestly reports DISABLED_NOT_CONFIGURED when token is unset', async () => {
  const prevToken = process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_BOT_TOKEN;

  const res = await dispatchTelegramAdvisory({
    districtId: 'guwahati',
    districtName: 'Guwahati',
    severity: 'MODERATE',
    title: 'Test Advisory',
    message: 'Test message',
    forceTest: true,
  });

  assert.equal(res.sent, false);
  assert.equal(res.status, 'DISABLED_NOT_CONFIGURED');

  if (prevToken !== undefined) process.env.TELEGRAM_BOT_TOKEN = prevToken;
});

test('Express API router validates invalid districts and simulation bounds cleanly', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', apiRouter);

  const server = app.listen(0);
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  try {
    const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(healthRes.status, 200);

    const badDistrictRes = await fetch(`http://127.0.0.1:${port}/api/weather/not_a_real_district`);
    assert.equal(badDistrictRes.status, 404);

    const badSimRes = await fetch(`http://127.0.0.1:${port}/api/simulation/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        districtId: 'guwahati',
        rainfallIntensityMmHr: 99999, // exceeds max 250
        accumulated24hMm: 100,
        accumulated72hMm: 200,
        riverDischargeM3s: 5000,
        soilSaturationPct: 70,
        slopeDeg: 8,
        durationHours: 24,
      }),
    });
    assert.equal(badSimRes.status, 400);
  } finally {
    server.close();
  }
});
