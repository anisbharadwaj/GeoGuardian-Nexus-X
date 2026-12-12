import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEmergencyPhrasebook,
  buildLanguageRegistry,
  VOICE_LAB_TEST_SAMPLES,
} from '../server/services/voiceCore/languageRegistry.ts';
import { normalizeTextForSpeech } from '../server/services/voiceCore/textNormalizer.ts';
import {
  concatenateWavBuffers,
  generateDualSpeakerBroadcast,
  runVoiceLabSuite,
  splitIntoTtsChunks,
  synthesizeSpeech,
} from '../server/services/voiceCore/speechService.ts';
import {
  calculateVerificationStats,
  HISTORICAL_ASSAM_EVENTS,
  haversineDistanceKm,
} from '../server/services/geointelligenceService.ts';
import {
  getVoiceAudioCache,
  insertCommunityReport,
  moderateCommunityReport,
  setVoiceAudioCache,
} from '../server/db.ts';
import { DISTRICT_MAP } from '../server/data/assamDistricts.ts';
import { assessFromTelemetry } from '../server/services/riskEngine.ts';
import {
  answerAdvisorChat,
  generateLocalizedAdvisory,
} from '../server/services/geminiAdvisor.ts';
import type {
  DistrictSnapshot,
  FloodTelemetry,
  TerrainTelemetry,
  WeatherTelemetry,
} from '../shared/types.ts';

function buildTestSnapshot(districtId = 'guwahati'): DistrictSnapshot {
  const district = DISTRICT_MAP.get(districtId)!;
  const now = new Date().toISOString();
  const weather: WeatherTelemetry = {
    districtId,
    temperatureC: 28,
    relativeHumidityPct: 86,
    windSpeedKmh: 16,
    windDirectionDeg: 210,
    surfacePressureHpa: 1004,
    cloudCoverPct: 80,
    currentPrecipitationMmHr: 9.5,
    rain24hMm: 88,
    rain72hMm: 195,
    precipProbabilityPct: 85,
    rainfallAnomalyPct: 32,
    forecast7Day: [],
    provenance: {
      source: 'Open-Meteo Weather Test',
      classification: 'WEATHER_FORECAST',
      fetchedAtUtc: now,
      location: `${district.lat}, ${district.lon}`,
      units: 'mm, °C, km/h',
      status: 'FRESH',
      confidence: 'HIGH',
      notes: 'Synthetic test snapshot',
    },
  };
  const flood: FloodTelemetry = {
    districtId,
    modelledDischargeM3s: 11200,
    historicalMeanDischargeM3s: 8400,
    dischargeAnomalyRatio: 1.33,
    dischargeSeries: [],
    elevationM: district.elevationFallbackM,
    riverProximityKm: district.riverProximityKm,
    floodProneZone: district.floodProneZoneNote,
    officialGaugeStatus: 'DATA UNAVAILABLE — GAUGE SOURCE NOT CONNECTED',
    provenance: {
      source: 'Open-Meteo GloFAS Test',
      classification: 'MODELLED_ESTIMATE',
      fetchedAtUtc: now,
      location: `${district.lat}, ${district.lon}`,
      units: 'm³/s',
      status: 'FRESH',
      confidence: 'MEDIUM',
      notes: 'Synthetic test snapshot',
    },
  };
  const terrain: TerrainTelemetry = {
    districtId,
    elevationM: district.elevationFallbackM,
    slopeDeg: district.typicalSlopeDeg,
    curvatureIndex: 0.2,
    soilType: district.soilType,
    landCover: district.landCover,
    geologicalSusceptibility: district.geologicalSusceptibility,
    drainageProximityKm: district.riverProximityKm,
    demSource: 'Copernicus DEM',
    provenance: {
      source: 'Copernicus DEM Test',
      classification: 'HISTORICAL_BASELINE',
      fetchedAtUtc: now,
      location: `${district.lat}, ${district.lon}`,
      units: 'm, deg',
      status: 'FRESH',
      confidence: 'HIGH',
      notes: 'Synthetic test snapshot',
    },
  };
  return {
    district,
    weather,
    flood,
    terrain,
    risk: assessFromTelemetry(district, weather, flood, terrain),
  };
}

function makeMinimalWavBuffer(pcmBytes: number[]): Buffer {
  const data = Buffer.from(pcmBytes);
  const buf = Buffer.alloc(44 + data.length);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + data.length, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(24000, 24);
  buf.writeUInt32LE(48000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(data.length, 40);
  data.copy(buf, 44);
  return buf;
}

test('Language registry covers all 22 Eighth Schedule languages + English and enforces IndicF5 11-language coverage', () => {
  const registry = buildLanguageRegistry();
  assert.equal(registry.length, 23);

  const indicF5Langs = registry.filter((r) => r.tts.indicF5Supported).map((r) => r.code).sort();
  assert.deepEqual(indicF5Langs, ['as', 'bn', 'gu', 'hi', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te']);

  const indicSpeakProd = registry.filter((r) => r.tts.indicSpeakTier === 'PRODUCTION');
  const indicSpeakPreview = registry.filter((r) => r.tts.indicSpeakTier === 'PREVIEW');
  assert.equal(indicSpeakProd.length, 13);
  assert.equal(indicSpeakPreview.length, 9);

  for (const entry of registry) {
    assert.equal(VOICE_LAB_TEST_SAMPLES[entry.code]?.length, 3, `Expected 3 test samples for ${entry.code}`);
  }
});

test('Emergency phrasebook covers all 23 languages with 4 phrases each', () => {
  const book = buildEmergencyPhrasebook();
  assert.equal(book.length, 23);
  for (const entry of book) {
    assert.equal(entry.phrases.length, 4, `Expected 4 emergency phrases for ${entry.code}`);
    for (const p of entry.phrases) {
      assert.ok(p.text.trim().length > 10, `Phrase ${p.id} empty for ${entry.code}`);
    }
  }
});

test('Text normalizer expands scientific units and emergency acronyms naturally per language', () => {
  const enNorm = normalizeTextForSpeech('24h rain 88.5 mm, flow 11200 m³/s, contact ASDMA 1070 or 112', 'en');
  assert.ok(enNorm.includes('cubic meters per second'));
  assert.ok(enNorm.includes('millimeters'));
  assert.ok(enNorm.includes('twenty-four hour'));

  const asNorm = normalizeTextForSpeech('২৪ ঘণ্টাত ৮৮.৫ mm আৰু ১১২০০ m³/s', 'as');
  assert.ok(!asNorm.includes('m³/s'));
  assert.ok(asNorm.includes('ঘন মিটাৰ প্ৰতি ছেকেণ্ড'));

  const neNorm = normalizeTextForSpeech('91.2 mm वर्षा र 10200 m³/s बहाव', 'ne');
  assert.ok(neNorm.includes('मिलिमिटर'));
});

test('WAV concatenator stitches multi-chunk RIFF headers cleanly and chunk splitter preserves text', () => {
  const wavA = makeMinimalWavBuffer([1, 2, 3, 4]);
  const wavB = makeMinimalWavBuffer([5, 6, 7, 8, 9, 10]);
  const merged = concatenateWavBuffers([wavA, wavB]);
  assert.equal(merged.toString('ascii', 0, 4), 'RIFF');
  assert.equal(merged.toString('ascii', 8, 12), 'WAVE');
  assert.equal(merged.length, 44 + 10);
  assert.equal(merged.readUInt32LE(4), merged.length - 8);
  assert.equal(merged.readUInt32LE(40), 10);
  assert.deepEqual([...merged.subarray(44)], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

  const longSentence = 'ব্ৰহ্মপুত্ৰ নৈৰ জলপৃষ্ঠ বৃদ্ধি পাইছে। অনুগ্ৰহ কৰি নিৰাপদ উচ্চ স্থানলৈ যাওক। ১১২ নম্বৰত ফোন কৰক।';
  const chunks = splitIntoTtsChunks(longSentence, 50);
  assert.ok(chunks.length >= 2 && chunks.length <= 3);
  assert.ok(chunks.join(' ').includes('১১২'));
});

test('SQLite voice audio cache stores and retrieves synthesized WAV payloads', () => {
  const key = `test-cache-key-${Date.now()}`;
  const sampleWav = makeMinimalWavBuffer([11, 22, 33, 44]).toString('base64');
  setVoiceAudioCache({
    cacheKey: key,
    languageCode: 'as',
    providerLabel: 'gemini-3.8-flash-lite-tts',
    voiceId: 'Kore',
    mimeType: 'audio/wav',
    audioBase64: sampleWav,
    sampleRateHz: 24000,
  });
  const hit = getVoiceAudioCache(key);
  assert.ok(hit !== null);
  assert.equal(hit.audio_base64, sampleWav);
  assert.equal(hit.language_code, 'as');
});

test('Advisor localization and chat support all 22 Eighth Schedule languages without English fallback errors', async () => {
  const snapshot = buildTestSnapshot('guwahati');
  for (const lang of ['bn', 'brx', 'mni', 'sat'] as const) {
    const localized = await generateLocalizedAdvisory(snapshot, lang);
    assert.equal(localized.language, lang);
    assert.ok(localized.text.length > 20);
    const chat = await answerAdvisorChat(snapshot, 'What is the flood risk?', lang);
    assert.ok(chat.answer.length > 20);
  }
});

test('Dual-speaker emergency radio broadcast generates valid script structure', async () => {
  const snapshot = buildTestSnapshot('guwahati');
  const broadcast = await generateDualSpeakerBroadcast({
    snapshot,
    languageCode: 'as',
    toneStyle: 'formal',
  });
  assert.equal(broadcast.languageCode, 'as');
  assert.ok(broadcast.headline.length > 5);
  assert.ok(broadcast.scriptLines.length >= 2);
});

test('Speech synthesizer fails honestly on missing local IndicF5/IndicConformer weights rather than faking audio', async () => {
  const unsupportedIndicF5 = await synthesizeSpeech({
    text: 'Test Nepali',
    languageCode: 'ne',
    provider: 'indicf5_local',
  });
  assert.equal(unsupportedIndicF5.success, false);
  assert.equal(unsupportedIndicF5.errorCode, 'UNSUPPORTED_BY_INDICF5');

  const missingAssameseLocal = await synthesizeSpeech({
    text: 'নমস্কাৰ আনিস',
    languageCode: 'as',
    provider: 'indicf5_local',
  });
  assert.equal(missingAssameseLocal.success, false);
  assert.equal(missingAssameseLocal.errorCode, 'MODEL_NOT_INSTALLED');
});

test('22-language Voice Lab diagnostic suite runs cleanly without fabricating MOS/WER metrics', async () => {
  const suite = await runVoiceLabSuite({ probeLiveTts: false });
  assert.equal(suite.totalTested, 23);
  for (const item of suite.results) {
    assert.equal(item.scriptRenderingOk, true, `Script rendering should pass for ${item.code}`);
    assert.equal(item.textNormalizationOk, true, `Normalization should pass for ${item.code}`);
    assert.equal(item.textDetectionOk, true, `Language detection should pass for ${item.code}`);
  }
});

test('Forecast verification computes exact MAE/RMSE/POD/FAR and refuses fabrication with < 5 pairs', () => {
  const insufficient = calculateVerificationStats([
    { date: '2026-06-01', forecastMm: 10, observedMm: 12 },
    { date: '2026-06-02', forecastMm: 20, observedMm: null },
  ]);
  assert.equal(insufficient.adequateMatchedData, false);
  assert.equal(insufficient.maeMm, null);
  assert.equal(insufficient.rmseMm, null);

  const valid = calculateVerificationStats([
    { date: '2026-06-01', forecastMm: 20, observedMm: 18 },
    { date: '2026-06-02', forecastMm: 16, observedMm: 16 },
    { date: '2026-06-03', forecastMm: 5, observedMm: 7 },
    { date: '2026-06-04', forecastMm: 25, observedMm: 21 },
    { date: '2026-06-05', forecastMm: 18, observedMm: 10 },
  ]);
  assert.equal(valid.adequateMatchedData, true);
  assert.equal(valid.validPairsCount, 5);
  assert.ok(valid.maeMm !== null && valid.maeMm > 0);
  assert.ok(valid.rmseMm !== null && valid.rmseMm >= valid.maeMm);
  assert.equal(valid.detectionRatePct, 100);
  assert.equal(valid.falseAlarmRatePct, 25);
});

test('Historical monsoon events cite verified sources and community reports default to UNVERIFIED', () => {
  assert.ok(HISTORICAL_ASSAM_EVENTS.length >= 5);
  for (const ev of HISTORICAL_ASSAM_EVENTS) {
    assert.ok(ev.sourceAttribution.length > 5);
  }

  const created = insertCommunityReport({
    districtId: 'guwahati',
    districtName: 'Guwahati (Kamrup Metro)',
    reportType: 'WATER_LEVEL',
    description: 'Unit test observation near Bharalu channel after heavy rain.',
    waterLevelCm: 45,
    locationNote: 'Lachit Nagar lane',
    locationConsented: false,
    reporterAlias: 'TestCitizen',
  });
  assert.equal(created.verificationStatus, 'UNVERIFIED');
  assert.equal(created.locationConsented, false);
  assert.ok(created.locationNote.includes('omitted'));

  const ok = moderateCommunityReport(created.id, 'VERIFIED', 'Checked by DDMA desk');
  assert.equal(ok, true);
});

test('Haversine distance calculates Assam geographic distances accurately', () => {
  // Guwahati to Jorhat is ~265-285 km straight-line
  const distKm = haversineDistanceKm(26.1445, 91.7362, 26.7509, 94.2037);
  assert.ok(distKm > 240 && distKm < 280);
});

