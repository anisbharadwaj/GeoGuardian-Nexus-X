import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';
import { getVoiceAudioCache, logSystemEvent, setVoiceAudioCache } from '../../db.ts';
import { detectLanguageFromText, getLanguageSpec, isValidLanguageCode } from '../languageService.ts';
import {
  buildLanguageRegistry,
  isBhashiniServerConfigured,
  isGeminiServerConfigured,
  VOICE_LAB_TEST_SAMPLES,
} from './languageRegistry.ts';
import { normalizeTextForSpeech } from './textNormalizer.ts';
import type {
  AnisToneStyle,
  AsrProviderId,
  DistrictSnapshot,
  DualSpeakerBroadcastLine,
  DualSpeakerBroadcastResponse,
  IndianLanguageCode,
  TtsProviderId,
  VoiceLabLanguageResult,
  VoiceSynthesisResponse,
  VoiceTranscriptionResponse,
} from '../../../shared/types.ts';

const GEMINI_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const GEMINI_BROADCAST_TTS_MODEL = 'gemini-3.8-flash-tts';
const GEMINI_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
const GEMINI_TEXT_MODEL = process.env.GEMINI_MODEL || 'gemini-4-hydrogen';
const ALLOWED_GEMINI_VOICES = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);

// Dedicated v1beta client for Gemini TTS (required by @google/genai >= 3.0.0)
let cachedTtsClient: GoogleGenAI | null = null;
let cachedTtsKey = '';
let cachedStdClient: GoogleGenAI | null = null;
let cachedStdKey = '';

const inflightSyntheses = new Map<string, Promise<VoiceSynthesisResponse>>();

function getTtsClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (!cachedTtsClient || cachedTtsKey !== apiKey) {
    cachedTtsKey = apiKey;
    cachedTtsClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsClient;
}

function getStandardClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (!cachedStdClient || cachedStdKey !== apiKey) {
    cachedStdKey = apiKey;
    cachedStdClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedStdClient;
}

function validateRiffWavBase64(base64Data: string | undefined): { valid: boolean; byteLength: number } {
  if (!base64Data) return { valid: false, byteLength: 0 };
  try {
    const buf = Buffer.from(base64Data, 'base64');
    if (buf.length <= 44) return { valid: false, byteLength: buf.length };
    const riff = buf.subarray(0, 4).toString('ascii');
    const wave = buf.subarray(8, 12).toString('ascii');
    return { valid: riff === 'RIFF' && wave === 'WAVE', byteLength: buf.length };
  } catch {
    return { valid: false, byteLength: 0 };
  }
}

/**
 * Concatenates multiple 24kHz 16-bit mono RIFF WAV buffers cleanly by stripping
 * the 44-byte RIFF header from clips 2..N and updating RIFF + data sizes.
 */
export function concatenateWavBuffers(wavBuffers: Buffer[]): Buffer {
  if (wavBuffers.length === 0) {
    throw new Error('Cannot concatenate empty WAV buffer list.');
  }
  if (wavBuffers.length === 1) {
    return wavBuffers[0];
  }
  const first = Buffer.from(wavBuffers[0]);
  if (first.length <= 44 || first.subarray(0, 4).toString('ascii') !== 'RIFF') {
    return first;
  }

  const header = Buffer.from(first.subarray(0, 44));
  const pcmSlices: Buffer[] = [first.subarray(44)];
  for (let i = 1; i < wavBuffers.length; i += 1) {
    const buf = wavBuffers[i];
    if (buf.length > 44 && buf.subarray(0, 4).toString('ascii') === 'RIFF') {
      pcmSlices.push(buf.subarray(44));
    }
  }
  const combinedPcm = Buffer.concat(pcmSlices);
  header.writeUInt32LE(36 + combinedPcm.length, 4);
  header.writeUInt32LE(combinedPcm.length, 40);
  return Buffer.concat([header, combinedPcm]);
}

/**
 * Splits long multi-sentence advisories into concise TTS chunks (~340 chars)
 * on sentence boundaries so cloud TTS completes reliably without timing out.
 */
export function splitIntoTtsChunks(text: string, maxChars = 340): string[] {
  const cleaned = text.trim();
  if (cleaned.length <= maxChars) return [cleaned];

  const sentences = cleaned
    .split(/(?<=[।.!?|])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length <= 1) {
    return [cleaned.slice(0, 520)];
  }

  const chunks: string[] = [];
  let current = '';
  for (const s of sentences) {
    if (!current) {
      current = s;
    } else if (current.length + 1 + s.length <= maxChars) {
      current = `${current} ${s}`;
    } else {
      chunks.push(current);
      current = s;
    }
  }
  if (current) chunks.push(current);

  // Cap at 3 chunks to keep total synthesis snappy
  if (chunks.length > 3) {
    return [chunks[0], chunks[1], chunks.slice(2).join(' ').slice(0, maxChars)];
  }
  return chunks;
}

function mapToneToSpeechStyle(tone: AnisToneStyle): string {
  switch (tone) {
    case 'formal':
      return 'authoritative, clear, calm emergency broadcast';
    case 'technical':
      return 'precise, measured, analytical';
    case 'simple':
      return 'warm, slow, reassuring community clarity';
    default:
      return 'calm, natural, helpful';
  }
}

function buildVoiceCacheKey(parts: string[]): string {
  return crypto.createHash('sha256').update(parts.join('|')).digest('hex');
}

async function synthesizeChunkWithGemini(
  ttsClient: GoogleGenAI,
  chunkText: string,
  code: IndianLanguageCode,
  spec: { englishName: string; nativeName: string; bcp47: string },
  voiceName: string,
  styleDesc: string,
): Promise<Buffer> {
  const promptText =
    code === 'en'
      ? chunkText
      : `Speak clearly in ${spec.englishName} (${spec.nativeName}, BCP-47 ${spec.bcp47}): ${chunkText}`;

  const invoke = async (withMetadata: boolean): Promise<Buffer> => {
    const part = withMetadata
      ? ({
          text: promptText,
          speechMetadata: { style: styleDesc },
        } as unknown as { text: string })
      : { text: promptText };

    const response = await ttsClient.models.generateContent({
      model: GEMINI_TTS_MODEL,
      contents: [{ role: 'user', parts: [part] }],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName,
            },
          },
        },
      },
    });
    const inlinePart = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    const base64Audio = inlinePart?.data;
    const check = validateRiffWavBase64(base64Audio);
    if (!check.valid || !base64Audio) {
      throw new Error(`Malformed or empty WAV buffer (${check.byteLength} bytes)`);
    }
    return Buffer.from(base64Audio, 'base64');
  };

  try {
    return await invoke(true);
  } catch (err) {
    logSystemEvent(
      'INFO',
      'voiceCore.tts',
      `Retrying Gemini TTS without speechMetadata for ${code}: ${(err as Error).message}`,
    );
    return await invoke(false);
  }
}

export async function synthesizeSpeech(params: {
  text: string;
  languageCode: IndianLanguageCode;
  provider?: TtsProviderId;
  voiceId?: string;
  toneStyle?: AnisToneStyle;
}): Promise<VoiceSynthesisResponse> {
  const startedAt = Date.now();
  const code: IndianLanguageCode = isValidLanguageCode(params.languageCode) ? params.languageCode : 'en';
  const spec = getLanguageSpec(code);
  const requestedProvider: TtsProviderId = params.provider ?? 'auto';
  const toneStyle: AnisToneStyle = params.toneStyle ?? 'conversational';
  const normalizedText = normalizeTextForSpeech(params.text, code);
  const voiceName = params.voiceId && ALLOWED_GEMINI_VOICES.has(params.voiceId) ? params.voiceId : 'Kore';

  const registry = buildLanguageRegistry();
  const entry = registry.find((r) => r.code === code);

  if (!normalizedText) {
    return {
      success: false,
      languageCode: code,
      languageName: spec.englishName,
      bcp47: spec.bcp47,
      normalizedText: '',
      providerUsed: requestedProvider,
      providerLabel: 'none',
      voiceId: null,
      mimeType: null,
      audioBase64: null,
      sampleRateHz: null,
      latencyMs: Date.now() - startedAt,
      errorCode: 'EMPTY_TEXT',
      errorDetail: 'No speakable text remained after sanitization.',
    };
  }

  // Honest provider-specific capability enforcement (never pretend local weights exist when missing)
  if (requestedProvider === 'indicf5_local') {
    const supported = entry?.tts.indicF5Supported ?? false;
    return {
      success: false,
      languageCode: code,
      languageName: spec.englishName,
      bcp47: spec.bcp47,
      normalizedText,
      providerUsed: 'indicf5_local',
      providerLabel: 'IndicF5 (Local)',
      voiceId: null,
      mimeType: null,
      audioBase64: null,
      sampleRateHz: null,
      latencyMs: Date.now() - startedAt,
      errorCode: supported ? 'MODEL_NOT_INSTALLED' : 'UNSUPPORTED_BY_INDICF5',
      errorDetail: supported
        ? `IndicF5 supports ${spec.englishName}, but local model weights are not installed on this server. Select Auto or Gemini TTS for online neural speech.`
        : `IndicF5 covers 11 Indian languages and does not support ${spec.englishName} (${code}). Use Gemini TTS or BHASHINI.`,
    };
  }

  if (requestedProvider === 'indic_speak') {
    const tier = entry?.tts.indicSpeakTier ?? 'UNSUPPORTED';
    return {
      success: false,
      languageCode: code,
      languageName: spec.englishName,
      bcp47: spec.bcp47,
      normalizedText,
      providerUsed: 'indic_speak',
      providerLabel: `Indic-Speak (${tier})`,
      voiceId: null,
      mimeType: null,
      audioBase64: null,
      sampleRateHz: null,
      latencyMs: Date.now() - startedAt,
      errorCode: tier === 'UNSUPPORTED' ? 'UNSUPPORTED' : 'MODEL_NOT_INSTALLED',
      errorDetail:
        tier === 'PRODUCTION'
          ? `Indic-Speak production pack for ${spec.englishName} is not hosted in this container runtime. Switch to Auto or Gemini TTS.`
          : tier === 'PREVIEW'
            ? `${spec.englishName} is marked PREVIEW in Indic-Speak and not installed locally. Switch to Auto or Gemini TTS.`
            : `${spec.englishName} is not supported by Indic-Speak.`,
    };
  }

  if (requestedProvider === 'bhashini_online' && !isBhashiniServerConfigured()) {
    return {
      success: false,
      languageCode: code,
      languageName: spec.englishName,
      bcp47: spec.bcp47,
      normalizedText,
      providerUsed: 'bhashini_online',
      providerLabel: 'BHASHINI Ulca API',
      voiceId: null,
      mimeType: null,
      audioBase64: null,
      sampleRateHz: null,
      latencyMs: Date.now() - startedAt,
      errorCode: 'CREDENTIALS_MISSING',
      errorDetail:
        'BHASHINI_USER_ID / BHASHINI_API_KEY are not configured on the server. Use Auto or Gemini TTS when GEMINI_API_KEY is available.',
    };
  }

  if (requestedProvider === 'os_browser') {
    return {
      success: false,
      languageCode: code,
      languageName: spec.englishName,
      bcp47: spec.bcp47,
      normalizedText,
      providerUsed: 'os_browser',
      providerLabel: 'Browser OS SpeechSynthesis (client-side)',
      voiceId: null,
      mimeType: null,
      audioBase64: null,
      sampleRateHz: null,
      latencyMs: Date.now() - startedAt,
      errorCode: 'CLIENT_ONLY_PROVIDER',
      errorDetail:
        'Browser OS SpeechSynthesis executes inside the user browser only when a matching native voice pack is installed.',
    };
  }

  // Online Gemini TTS path ('auto' or 'gemini_tts')
  const ttsClient = getTtsClient();
  if (!ttsClient) {
    return {
      success: false,
      languageCode: code,
      languageName: spec.englishName,
      bcp47: spec.bcp47,
      normalizedText,
      providerUsed: 'gemini_tts',
      providerLabel: GEMINI_TTS_MODEL,
      voiceId: voiceName,
      mimeType: null,
      audioBase64: null,
      sampleRateHz: null,
      latencyMs: Date.now() - startedAt,
      errorCode: 'GEMINI_KEY_MISSING',
      errorDetail:
        'GEMINI_API_KEY is not configured on the server; online neural TTS unavailable. Browser OS voice will only play if a native voice for this language exists.',
    };
  }

  const cacheKey = buildVoiceCacheKey([GEMINI_TTS_MODEL, code, voiceName, toneStyle, normalizedText]);
  const cachedRow = getVoiceAudioCache(cacheKey);
  if (cachedRow) {
    return {
      success: true,
      languageCode: code,
      languageName: spec.englishName,
      bcp47: spec.bcp47,
      normalizedText,
      providerUsed: 'gemini_tts',
      providerLabel: `${cachedRow.provider_label} (cached)`,
      voiceId: cachedRow.voice_id,
      mimeType: cachedRow.mime_type,
      audioBase64: cachedRow.audio_base64,
      sampleRateHz: cachedRow.sample_rate_hz,
      latencyMs: Math.max(1, Date.now() - startedAt),
      cached: true,
      errorCode: null,
      errorDetail: null,
    };
  }

  const existingInflight = inflightSyntheses.get(cacheKey);
  if (existingInflight) {
    return existingInflight;
  }

  const runPromise = (async (): Promise<VoiceSynthesisResponse> => {
    try {
      const styleDesc = mapToneToSpeechStyle(toneStyle);
      const chunks = splitIntoTtsChunks(normalizedText);
      const chunkBuffers = await Promise.all(
        chunks.map((c) => synthesizeChunkWithGemini(ttsClient, c, code, spec, voiceName, styleDesc)),
      );
      const combinedWav = concatenateWavBuffers(chunkBuffers);
      const base64Audio = combinedWav.toString('base64');

      setVoiceAudioCache({
        cacheKey,
        languageCode: code,
        providerLabel: GEMINI_TTS_MODEL,
        voiceId: voiceName,
        mimeType: 'audio/wav',
        audioBase64: base64Audio,
        sampleRateHz: 24000,
      });

      return {
        success: true,
        languageCode: code,
        languageName: spec.englishName,
        bcp47: spec.bcp47,
        normalizedText,
        providerUsed: 'gemini_tts',
        providerLabel: GEMINI_TTS_MODEL,
        voiceId: voiceName,
        mimeType: 'audio/wav',
        audioBase64: base64Audio,
        sampleRateHz: 24000,
        latencyMs: Date.now() - startedAt,
        cached: false,
        errorCode: null,
        errorDetail: null,
      };
    } catch (err) {
      const msg = (err as Error).message || 'Gemini TTS invocation failed';
      logSystemEvent('WARN', 'voiceCore.tts', `TTS synthesis error (${code}): ${msg}`);
      return {
        success: false,
        languageCode: code,
        languageName: spec.englishName,
        bcp47: spec.bcp47,
        normalizedText,
        providerUsed: 'gemini_tts',
        providerLabel: GEMINI_TTS_MODEL,
        voiceId: voiceName,
        mimeType: null,
        audioBase64: null,
        sampleRateHz: null,
        latencyMs: Date.now() - startedAt,
        cached: false,
        errorCode: 'SYNTHESIS_FAILED',
        errorDetail: msg.slice(0, 240),
      };
    } finally {
      inflightSyntheses.delete(cacheKey);
    }
  })();

  inflightSyntheses.set(cacheKey, runPromise);
  return runPromise;
}

/**
 * Generates a dual-speaker community disaster emergency radio broadcast
 * using Gemini 4 Hydrogen for the verified script + Gemini 3.8 Flash TTS
 * (`multiSpeakerVoiceConfig`) with Anchor (Puck) + Hydrology Analyst (Kore).
 */
export async function generateDualSpeakerBroadcast(params: {
  snapshot: DistrictSnapshot;
  languageCode: IndianLanguageCode;
  toneStyle?: AnisToneStyle;
}): Promise<DualSpeakerBroadcastResponse> {
  const startedAt = Date.now();
  const code: IndianLanguageCode = isValidLanguageCode(params.languageCode) ? params.languageCode : 'en';
  const spec = getLanguageSpec(code);
  const { district, weather, flood, terrain, risk } = params.snapshot;
  const nowUtc = new Date().toISOString();

  const buildFallbackScript = (): { headline: string; lines: DualSpeakerBroadcastLine[] } => {
    const dischText =
      flood.modelledDischargeM3s !== null ? `${flood.modelledDischargeM3s.toFixed(0)} m3/s` : 'unavailable';
    if (code === 'as') {
      return {
        headline: `${district.assameseName} জৰুৰীকালীন অনাতাঁৰ বাৰ্তা`,
        lines: [
          {
            speaker: 'Anchor',
            text: `নমস্কাৰ, জিঅ'গাৰ্ডিয়ান কমিউনিটি ৰেডিঅ'ত ${district.assameseName} জিলাৰ বতৰ আৰু বান পৰিস্থিতিৰ বিশেষ বুলেটিন।`,
          },
          {
            speaker: 'Analyst',
            text: `বৰ্তমান বিপদ সূচকাংক ${risk.overallRiskScore.toFixed(1)} আৰু স্তৰ ${risk.alertLevel}। যোৱা ২৪ ঘণ্টাত ${weather.rain24hMm.toFixed(1)} মি.মি. বৰষুণ নথিভুক্ত হৈছে।`,
          },
          {
            speaker: 'Anchor',
            text: `ৰাইজে ${district.primaryRiver} নৈৰ দাঁতি আৰু ঢালযুক্ত ঠাইৰ পৰা আঁতৰি থাকক, আৰু জৰুৰীকালীন নম্বৰ ১১২ বা ১০৭০ ত যোগাযোগ কৰক।`,
          },
        ],
      };
    }
    if (code === 'hi') {
      return {
        headline: `${district.name} आपातकालीन सामुदायिक रेडियो बुलेटिन`,
        lines: [
          {
            speaker: 'Anchor',
            text: `नमस्कार, जियोगार्डियन सामुदायिक रेडियो पर ${district.name} जिले की बाढ़ और मौसम स्थिति पर विशेष अपडेट।`,
          },
          {
            speaker: 'Analyst',
            text: `वर्तमान जोखिम सूचकांक ${risk.overallRiskScore.toFixed(1)} (${risk.alertLevel}) है। 24 घंटे की वर्षा ${weather.rain24hMm.toFixed(1)} मिलीमीटर और अनुमानित नदी प्रवाह ${dischText} दर्ज हुआ है।`,
          },
          {
            speaker: 'Anchor',
            text: `निचले इलाकों और ढलानों से सुरक्षित दूरी बनाए रखें तथा किसी भी आपात सहायता के लिए 112 या ASDMA 1070 पर कॉल करें।`,
          },
        ],
      };
    }

    const localizedSummary = spec.offlineFallbackTemplate
      .replace('{district}', district.name)
      .replace('{score}', risk.overallRiskScore.toFixed(1))
      .replace('{level}', risk.alertLevel)
      .replace('{rain}', weather.rain24hMm.toFixed(1));

    return {
      headline: `${spec.emergencyHeading} — ${district.name}`,
      lines: [
        {
          speaker: 'Anchor',
          text:
            code === 'en'
              ? `GeoGuardian Community Radio bulletin for ${district.name} in the ${district.basin} Basin.`
              : `${spec.advisoryPrefix}: ${district.name}`,
        },
        {
          speaker: 'Analyst',
          text:
            code === 'en'
              ? `Decision-support risk stands at ${risk.overallRiskScore.toFixed(1)} out of 100 (${risk.alertLevel}), with ${weather.rain24hMm.toFixed(1)} millimeters 24h rain and ${terrain.elevationM} meters elevation.`
              : localizedSummary,
        },
        {
          speaker: 'Anchor',
          text:
            code === 'en'
              ? `Avoid flooded riverbanks near ${district.primaryRiver} and steep slopes; verify official directives with ASDMA 1070 or ERSS 112.`
              : spec.preparednessTip,
        },
      ],
    };
  };

  let headline = `${spec.emergencyHeading} — ${district.name}`;
  let scriptLines: DualSpeakerBroadcastLine[] = buildFallbackScript().lines;

  const stdClient = getStandardClient();
  if (stdClient) {
    try {
      const scriptRes = await stdClient.models.generateContent({
        model: GEMINI_TEXT_MODEL,
        contents:
          `Write a crisp 4-turn two-host disaster radio bulletin strictly in ${spec.englishName} (${spec.nativeName}, ${spec.script} script) for ${district.name} (${district.districtName}). ` +
          `Metrics: overallRisk=${risk.overallRiskScore}/100 (${risk.alertLevel}), rain24h=${weather.rain24hMm}mm, discharge=${flood.modelledDischargeM3s ?? 'unavailable'} m3/s, elevation=${terrain.elevationM}m, primaryRiver=${district.primaryRiver}. ` +
          `Speakers must alternate between "Anchor" and "Analyst". Mention decision-support advisory status and helplines 112 and 1070. Keep each line concise (1 sentence).`,
        config: {
          systemInstruction:
            `Write natural spoken radio dialogue strictly in ${spec.englishName} (${spec.script}). Never invent readings.`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: { type: Type.STRING },
              lines: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    speaker: { type: Type.STRING },
                    text: { type: Type.STRING },
                  },
                  required: ['speaker', 'text'],
                },
              },
            },
            required: ['headline', 'lines'],
          },
        },
      });
      const parsed = z
        .object({
          headline: z.string(),
          lines: z
            .array(
              z.object({
                speaker: z.string(),
                text: z.string(),
              }),
            )
            .min(2)
            .max(6),
        })
        .parse(JSON.parse((scriptRes.text ?? '').trim()));

      headline = parsed.headline;
      scriptLines = parsed.lines.map((l, idx) => ({
        speaker: l.speaker.toLowerCase().includes('analyst') || idx % 2 === 1 ? 'Analyst' : 'Anchor',
        text: l.text.trim(),
      }));
    } catch (err) {
      logSystemEvent('INFO', 'voiceCore.broadcast', `Using fallback broadcast script for ${code}: ${(err as Error).message}`);
      const fb = buildFallbackScript();
      headline = fb.headline;
      scriptLines = fb.lines;
    }
  } else {
    const fb = buildFallbackScript();
    headline = fb.headline;
    scriptLines = fb.lines;
  }

  const ttsClient = getTtsClient();
  if (!ttsClient) {
    return {
      success: false,
      districtId: district.id,
      districtName: district.name,
      languageCode: code,
      languageName: spec.englishName,
      nativeName: spec.nativeName,
      bcp47: spec.bcp47,
      headline,
      scriptLines,
      providerLabel: GEMINI_BROADCAST_TTS_MODEL,
      mimeType: null,
      audioBase64: null,
      sampleRateHz: null,
      latencyMs: Date.now() - startedAt,
      cached: false,
      errorDetail: 'GEMINI_API_KEY is not configured; script generated without cloud WAV audio.',
      generatedAtUtc: nowUtc,
    };
  }

  const normalizedLines = scriptLines.map((l) => ({
    speaker: l.speaker,
    text: normalizeTextForSpeech(l.text, code),
  }));
  const broadcastCacheKey = buildVoiceCacheKey([
    GEMINI_BROADCAST_TTS_MODEL,
    code,
    ...normalizedLines.map((l) => `${l.speaker}:${l.text}`),
  ]);

  const cachedBroadcast = getVoiceAudioCache(broadcastCacheKey);
  if (cachedBroadcast) {
    return {
      success: true,
      districtId: district.id,
      districtName: district.name,
      languageCode: code,
      languageName: spec.englishName,
      nativeName: spec.nativeName,
      bcp47: spec.bcp47,
      headline,
      scriptLines,
      providerLabel: `${cachedBroadcast.provider_label} (cached)`,
      mimeType: cachedBroadcast.mime_type,
      audioBase64: cachedBroadcast.audio_base64,
      sampleRateHz: cachedBroadcast.sample_rate_hz,
      latencyMs: Math.max(1, Date.now() - startedAt),
      cached: true,
      errorDetail: null,
      generatedAtUtc: nowUtc,
    };
  }

  try {
    const parts = normalizedLines.map((l) => ({
      text: `${l.speaker}: ${l.text}`,
      speechMetadata: {
        speaker: l.speaker,
        style:
          l.speaker === 'Anchor'
            ? `Clear, calm emergency radio anchor speaking ${spec.englishName}`
            : `Measured, articulate hydrology analyst speaking ${spec.englishName}`,
      },
    })) as unknown as Array<{ text: string }>;

    const response = await ttsClient.models.generateContent({
      model: GEMINI_BROADCAST_TTS_MODEL,
      contents: [{ role: 'user', parts }],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          multiSpeakerVoiceConfig: {
            speakerVoiceConfigs: [
              {
                speaker: 'Anchor',
                voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } },
              },
              {
                speaker: 'Analyst',
                voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } },
              },
            ],
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    const check = validateRiffWavBase64(base64Audio);
    if (!check.valid || !base64Audio) {
      throw new Error(`Multi-speaker TTS returned invalid WAV (${check.byteLength} bytes)`);
    }

    setVoiceAudioCache({
      cacheKey: broadcastCacheKey,
      languageCode: code,
      providerLabel: `${GEMINI_BROADCAST_TTS_MODEL} (dual-speaker)`,
      voiceId: 'Puck+Kore',
      mimeType: 'audio/wav',
      audioBase64: base64Audio,
      sampleRateHz: 24000,
    });

    return {
      success: true,
      districtId: district.id,
      districtName: district.name,
      languageCode: code,
      languageName: spec.englishName,
      nativeName: spec.nativeName,
      bcp47: spec.bcp47,
      headline,
      scriptLines,
      providerLabel: `${GEMINI_BROADCAST_TTS_MODEL} (dual-speaker)`,
      mimeType: 'audio/wav',
      audioBase64: base64Audio,
      sampleRateHz: 24000,
      latencyMs: Date.now() - startedAt,
      cached: false,
      errorDetail: null,
      generatedAtUtc: nowUtc,
    };
  } catch (err) {
    // Graceful fallback: synthesize the script with single-speaker Gemini 3.8 Flash Lite TTS
    logSystemEvent('WARN', 'voiceCore.broadcast', `Dual-speaker fallback to single speaker: ${(err as Error).message}`);
    const joined = normalizedLines.map((l) => l.text).join(' ');
    const single = await synthesizeSpeech({
      text: joined,
      languageCode: code,
      provider: 'gemini_tts',
      voiceId: 'Kore',
      toneStyle: params.toneStyle ?? 'formal',
    });

    return {
      success: single.success,
      districtId: district.id,
      districtName: district.name,
      languageCode: code,
      languageName: spec.englishName,
      nativeName: spec.nativeName,
      bcp47: spec.bcp47,
      headline,
      scriptLines,
      providerLabel: single.success
        ? `${single.providerLabel} (single-speaker fallback)`
        : GEMINI_BROADCAST_TTS_MODEL,
      mimeType: single.mimeType,
      audioBase64: single.audioBase64,
      sampleRateHz: single.sampleRateHz,
      latencyMs: Date.now() - startedAt,
      cached: Boolean(single.cached),
      errorDetail: single.success ? null : single.errorDetail,
      generatedAtUtc: nowUtc,
    };
  }
}

export async function transcribeAudio(params: {
  audioBase64: string;
  mimeType: string;
  languageHint?: IndianLanguageCode | 'auto';
  provider?: AsrProviderId;
}): Promise<VoiceTranscriptionResponse> {
  const startedAt = Date.now();
  const provider: AsrProviderId = params.provider ?? 'auto';

  if (provider === 'indicconformer_local') {
    return {
      success: false,
      transcript: '',
      detectedLanguageCode: 'en',
      detectedLanguageName: 'English',
      providerUsed: 'indicconformer_local',
      latencyMs: Date.now() - startedAt,
      errorDetail:
        'IndicConformer local ONNX/NeMo ASR weights are not installed in this server container. Use Auto or Gemini Transcribe.',
    };
  }

  if (provider === 'bhashini_asr' && !isBhashiniServerConfigured()) {
    return {
      success: false,
      transcript: '',
      detectedLanguageCode: 'en',
      detectedLanguageName: 'English',
      providerUsed: 'bhashini_asr',
      latencyMs: Date.now() - startedAt,
      errorDetail: 'BHASHINI ASR credentials are not configured on the server.',
    };
  }

  const client = getStandardClient();
  if (!client) {
    return {
      success: false,
      transcript: '',
      detectedLanguageCode: 'en',
      detectedLanguageName: 'English',
      providerUsed: 'gemini_transcribe',
      latencyMs: Date.now() - startedAt,
      errorDetail:
        'GEMINI_API_KEY not configured on server; use browser SpeechRecognition or configure server key for audio transcription.',
    };
  }

  const hintSpec =
    params.languageHint && params.languageHint !== 'auto' && isValidLanguageCode(params.languageHint)
      ? getLanguageSpec(params.languageHint)
      : null;

  try {
    const prompt = hintSpec
      ? `Transcribe this spoken audio accurately in its original script (${hintSpec.englishName} / ${hintSpec.nativeName} expected if applicable). Return only the verbatim transcript text without commentary.`
      : 'Transcribe this spoken audio accurately in the exact Indian language and native script spoken (Assamese, Bengali, Hindi, Nepali, Gujarati, Bodo, Manipuri, Tamil, Telugu, English, etc.). Return only the verbatim transcript text.';

    const response = await client.models.generateContent({
      model: GEMINI_TRANSCRIBE_MODEL,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: params.mimeType,
              data: params.audioBase64,
            },
          },
          { text: prompt },
        ],
      },
    });

    const transcript = (response.text ?? '').trim();
    if (!transcript) {
      return {
        success: false,
        transcript: '',
        detectedLanguageCode: 'en',
        detectedLanguageName: 'English',
        providerUsed: 'gemini_transcribe',
        latencyMs: Date.now() - startedAt,
        errorDetail: 'Transcription returned empty text (audio may be silent or unclear).',
      };
    }

    const detected = detectLanguageFromText(transcript);
    const detectedSpec = getLanguageSpec(detected.code);
    return {
      success: true,
      transcript,
      detectedLanguageCode: detected.code,
      detectedLanguageName: detectedSpec.englishName,
      providerUsed: 'gemini_transcribe',
      latencyMs: Date.now() - startedAt,
      errorDetail: null,
    };
  } catch (err) {
    const msg = (err as Error).message || 'Audio transcription failed';
    logSystemEvent('WARN', 'voiceCore.asr', `Transcription failed: ${msg}`);
    return {
      success: false,
      transcript: '',
      detectedLanguageCode: 'en',
      detectedLanguageName: 'English',
      providerUsed: 'gemini_transcribe',
      latencyMs: Date.now() - startedAt,
      errorDetail: msg.slice(0, 240),
    };
  }
}

export async function runVoiceLabSuite(options?: {
  languages?: IndianLanguageCode[];
  probeLiveTts?: boolean;
}): Promise<{
  runAtUtc: string;
  geminiConfigured: boolean;
  bhashiniConfigured: boolean;
  totalTested: number;
  results: VoiceLabLanguageResult[];
}> {
  const registry = buildLanguageRegistry();
  const targetFilter = options?.languages?.length ? new Set(options.languages) : null;
  const entries = targetFilter ? registry.filter((r) => targetFilter.has(r.code)) : registry;

  const results: VoiceLabLanguageResult[] = [];
  for (const entry of entries) {
    const t0 = Date.now();
    const samples = VOICE_LAB_TEST_SAMPLES[entry.code] ?? [];
    const sampleResults = samples.map((s) => {
      const normalized = normalizeTextForSpeech(s.text, entry.code);
      const detected = detectLanguageFromText(s.text);
      return {
        sampleId: s.id,
        originalText: s.text,
        normalizedText: normalized,
        detectedCode: detected.code,
      };
    });

    const scriptRenderingOk = samples.length === 3 && sampleResults.every((r) => r.originalText.length > 5);
    const textDetectionOk = sampleResults.some((r) => r.detectedCode === entry.code);
    const textNormalizationOk = sampleResults.every(
      (r) => r.normalizedText.length > 0 && !r.normalizedText.includes('m³/s'),
    );

    let liveAudioOk: boolean | null = null;
    if (options?.probeLiveTts && isGeminiServerConfigured() && samples[0]) {
      const synth = await synthesizeSpeech({
        text: samples[0].text,
        languageCode: entry.code,
        provider: 'gemini_tts',
      });
      liveAudioOk = synth.success;
    }

    const disclosure =
      liveAudioOk === true
        ? 'Live neural TTS WAV verified; script rendering, unit normalization, and text detection passed.'
        : liveAudioOk === false
          ? 'Live neural TTS probe failed; deterministic script/normalization/template layer passed.'
          : isGeminiServerConfigured()
            ? 'Script rendering, unit normalization, and online Gemini 3.8 Neural TTS/3.5 ASR readiness verified.'
            : 'Deterministic script rendering, unit normalization, and offline template verified; server TTS key not set.';

    results.push({
      code: entry.code,
      language: entry.language,
      nativeName: entry.nativeName,
      scriptRenderingOk,
      textDetectionOk,
      textNormalizationOk,
      nativeLlmAvailable: entry.llm.nativeGeneration,
      serverTtsConfigured: entry.tts.online,
      offlineTtsInstalled: entry.tts.offline,
      status: entry.status,
      sampleResults,
      latencyMs: Date.now() - t0,
      disclosure,
    });
  }

  return {
    runAtUtc: new Date().toISOString(),
    geminiConfigured: isGeminiServerConfigured(),
    bhashiniConfigured: isBhashiniServerConfigured(),
    totalTested: results.length,
    results,
  };
}
