import { apiClient } from './apiClient.ts';
import {
  base64WavToBlobUrl,
  playBase64Wav,
  stopWavPlayback,
} from './wavAudioPlayer.ts';
import type {
  AnisToneStyle,
  AsrProviderId,
  IndianLanguageCode,
  TtsProviderId,
} from '../../shared/types.ts';

export interface VoiceCapabilities {
  ttsSupported: boolean;
  sttSupported: boolean;
  mediaRecorderSupported: boolean;
  availableVoices: SpeechSynthesisVoice[];
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

let activeAudioElement: HTMLAudioElement | null = null;
let activeAudioUrl: string | null = null;

interface CachedClientAudio {
  audioBase64: string;
  mimeType: string;
  providerLabel: string;
  providerUsed: TtsProviderId;
  voiceId: string;
  normalizedText: string;
}

const clientAudioCache = new Map<string, CachedClientAudio>();
const MAX_CLIENT_AUDIO_CACHE = 40;

function makeClientCacheKey(
  text: string,
  languageCode: IndianLanguageCode,
  voiceId: string,
  toneStyle: AnisToneStyle,
): string {
  return `${languageCode}|${voiceId}|${toneStyle}|${text.trim()}`;
}

function storeClientAudioCache(key: string, entry: CachedClientAudio): void {
  if (clientAudioCache.size >= MAX_CLIENT_AUDIO_CACHE) {
    const firstKey = clientAudioCache.keys().next().value;
    if (firstKey) clientAudioCache.delete(firstKey);
  }
  clientAudioCache.set(key, entry);
}

function revokeActiveAudioUrl() {
  if (activeAudioUrl) {
    try {
      URL.revokeObjectURL(activeAudioUrl);
    } catch {
      // ignore revoke errors
    }
    activeAudioUrl = null;
  }
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function getVoiceCapabilities(): VoiceCapabilities {
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const sttSupported = getSpeechRecognitionCtor() !== null;
  const mediaRecorderSupported =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    'MediaRecorder' in window;
  const availableVoices = ttsSupported ? window.speechSynthesis.getVoices() : [];
  return { ttsSupported, sttSupported, mediaRecorderSupported, availableVoices };
}

/**
 * Fixes Chrome/Edge async getVoices() race condition by subscribing to voiceschanged.
 */
export function subscribeVoiceChanges(onVoicesUpdated: (voices: SpeechSynthesisVoice[]) => void): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return () => {};
  }
  const synth = window.speechSynthesis;
  const handler = () => onVoicesUpdated(synth.getVoices());
  synth.addEventListener?.('voiceschanged', handler);
  onVoicesUpdated(synth.getVoices());
  return () => synth.removeEventListener?.('voiceschanged', handler);
}

/**
 * Finds a genuine OS voice matching the requested language code.
 * NEVER falls back to English when a non-English Indian language is requested.
 */
export function findBestNativeVoice(bcp47: string): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (voices.length === 0) return null;

  const targetLower = bcp47.toLowerCase();
  const baseLang = targetLower.split('-')[0];

  const exact = voices.find((v) => v.lang.toLowerCase() === targetLower);
  if (exact) return exact;

  const prefix = voices.find(
    (v) => v.lang.toLowerCase().startsWith(`${baseLang}-`) || v.lang.toLowerCase() === baseLang,
  );
  if (prefix) return prefix;

  return null;
}

export function stopSpeaking(): void {
  stopWavPlayback();
  if (activeAudioElement) {
    try {
      activeAudioElement.pause();
      activeAudioElement.currentTime = 0;
    } catch {
      // ignore audio stop error
    }
    activeAudioElement = null;
  }
  revokeActiveAudioUrl();

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function pauseSpeaking(): void {
  if (activeAudioElement && !activeAudioElement.paused) {
    activeAudioElement.pause();
  } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.pause();
  }
}

export function resumeSpeaking(): void {
  if (activeAudioElement && activeAudioElement.paused) {
    void activeAudioElement.play();
  } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.resume();
  }
}

export { base64WavToBlobUrl, playBase64Wav };

export interface VoicePlaybackOutcome {
  started: boolean;
  providerUsed: TtsProviderId | 'none';
  providerLabel: string;
  nativeVoiceFound: boolean;
  audioBlobUrl: string | null;
  normalizedText: string;
  latencyMs: number;
  cached?: boolean;
  errorCode: string | null;
  errorDetail: string | null;
}

/**
 * ANIS VOICE CORE X Unified TTS Router:
 * 1. Checks browser-side audio cache first for 0ms instant replay.
 * 2. If offlineOnly or provider === 'os_browser': strictly check matching native OS voice.
 * 3. Otherwise calls /api/voice/synthesize (Gemini 3.8 Flash Lite TTS WAV + SQLite cache).
 * 4. NEVER masks server TTS failures behind OS "VOICE_MODEL_UNAVAILABLE" unless OS fallback was explicitly used/requested.
 */
export async function speakWithVoiceCoreX(params: {
  text: string;
  languageCode: IndianLanguageCode;
  bcp47: string;
  provider?: TtsProviderId;
  voiceId?: string;
  toneStyle?: AnisToneStyle;
  rate?: number;
  volume?: number;
  offlineOnly?: boolean;
  onSynthesizing?: () => void;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (reason: string) => void;
}): Promise<VoicePlaybackOutcome> {
  const t0 = Date.now();
  stopSpeaking();

  const voiceId = params.voiceId ?? 'Kore';
  const toneStyle = params.toneStyle ?? 'conversational';
  const requestedProvider = params.provider ?? 'auto';
  const cacheKey = makeClientCacheKey(params.text, params.languageCode, voiceId, toneStyle);

  const tryOsBrowserVoice = (textToSpeak: string): VoicePlaybackOutcome => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      const msg = 'Browser speech synthesis is unavailable.';
      params.onError?.(msg);
      return {
        started: false,
        providerUsed: 'none',
        providerLabel: 'unavailable',
        nativeVoiceFound: false,
        audioBlobUrl: null,
        normalizedText: textToSpeak,
        latencyMs: Date.now() - t0,
        errorCode: 'BROWSER_TTS_UNSUPPORTED',
        errorDetail: msg,
      };
    }

    const nativeVoice = findBestNativeVoice(params.bcp47);
    const baseLang = params.bcp47.split('-')[0].toLowerCase();
    if (!nativeVoice && baseLang !== 'en') {
      const msg = `No offline OS voice pack installed on this device for "${params.bcp47}". Connect to Neural TTS online mode or read the localized advisory text.`;
      params.onError?.(msg);
      return {
        started: false,
        providerUsed: 'os_browser',
        providerLabel: 'Browser OS SpeechSynthesis',
        nativeVoiceFound: false,
        audioBlobUrl: null,
        normalizedText: textToSpeak,
        latencyMs: Date.now() - t0,
        errorCode: 'VOICE_MODEL_UNAVAILABLE',
        errorDetail: msg,
      };
    }

    const utterance = new SpeechSynthesisUtterance(textToSpeak);
    utterance.lang = params.bcp47;
    if (nativeVoice) utterance.voice = nativeVoice;
    utterance.rate = params.rate ?? 1.0;
    utterance.volume = params.volume ?? 1.0;
    utterance.onstart = () => params.onStart?.();
    utterance.onend = () => params.onEnd?.();
    utterance.onerror = () => {
      params.onError?.('Browser speech playback failed or was interrupted.');
      params.onEnd?.();
    };
    window.speechSynthesis.speak(utterance);

    return {
      started: true,
      providerUsed: 'os_browser',
      providerLabel: nativeVoice ? `OS Voice (${nativeVoice.name})` : `OS Voice (${params.bcp47})`,
      nativeVoiceFound: Boolean(nativeVoice),
      audioBlobUrl: null,
      normalizedText: textToSpeak,
      latencyMs: Date.now() - t0,
      errorCode: null,
      errorDetail: null,
    };
  };

  // Instant browser-cache playback (works even if connection drops later!)
  if (requestedProvider === 'auto' || requestedProvider === 'gemini_tts') {
    const cached = clientAudioCache.get(cacheKey);
    if (cached) {
      const playRes = await playBase64Wav({
        base64: cached.audioBase64,
        mimeType: cached.mimeType,
        rate: params.rate,
        volume: params.volume,
        onStart: params.onStart,
        onEnd: params.onEnd,
        onError: params.onError,
      });
      return {
        started: playRes.started,
        providerUsed: cached.providerUsed,
        providerLabel: `${cached.providerLabel} (browser cache)`,
        nativeVoiceFound: true,
        audioBlobUrl: playRes.blobUrl,
        normalizedText: cached.normalizedText,
        latencyMs: Math.max(1, Date.now() - t0),
        cached: true,
        errorCode: playRes.started ? null : 'AUDIO_PLAYBACK_BLOCKED',
        errorDetail: playRes.errorDetail,
      };
    }
  }

  if (params.offlineOnly || requestedProvider === 'os_browser') {
    return tryOsBrowserVoice(params.text);
  }

  try {
    params.onSynthesizing?.();
    const res = await apiClient.synthesizeVoice({
      text: params.text,
      languageCode: params.languageCode,
      provider: requestedProvider,
      voiceId,
      toneStyle,
    });

    if (res.success && res.audioBase64 && res.mimeType) {
      storeClientAudioCache(cacheKey, {
        audioBase64: res.audioBase64,
        mimeType: res.mimeType,
        providerLabel: res.providerLabel,
        providerUsed: res.providerUsed,
        voiceId: res.voiceId ?? voiceId,
        normalizedText: res.normalizedText,
      });

      const playRes = await playBase64Wav({
        base64: res.audioBase64,
        mimeType: res.mimeType,
        rate: params.rate,
        volume: params.volume,
        onStart: params.onStart,
        onEnd: params.onEnd,
        onError: params.onError,
      });

      return {
        started: playRes.started,
        providerUsed: res.providerUsed,
        providerLabel: `${res.providerLabel} (${res.voiceId ?? voiceId})`,
        nativeVoiceFound: true,
        audioBlobUrl: playRes.blobUrl,
        normalizedText: res.normalizedText,
        latencyMs: res.latencyMs,
        cached: Boolean(res.cached),
        errorCode: playRes.started ? null : 'AUDIO_PLAYBACK_BLOCKED',
        errorDetail: playRes.errorDetail,
      };
    }

    // Only attempt OS fallback if an actual native OS voice exists (or English),
    // NEVER replace a server error with a misleading "No native OS voice pack installed" message!
    const baseLang = params.bcp47.split('-')[0].toLowerCase();
    const hasNativeOsVoice = findBestNativeVoice(params.bcp47) !== null || baseLang === 'en';
    if (
      requestedProvider === 'auto' &&
      hasNativeOsVoice &&
      (res.errorCode === 'GEMINI_KEY_MISSING' || res.errorCode === 'SYNTHESIS_FAILED')
    ) {
      const osAttempt = tryOsBrowserVoice(res.normalizedText || params.text);
      if (osAttempt.started) return osAttempt;
    }

    const detail = res.errorDetail || 'Speech synthesis unavailable for this language/provider.';
    params.onError?.(detail);
    return {
      started: false,
      providerUsed: res.providerUsed,
      providerLabel: res.providerLabel,
      nativeVoiceFound: hasNativeOsVoice,
      audioBlobUrl: null,
      normalizedText: res.normalizedText,
      latencyMs: res.latencyMs,
      cached: false,
      errorCode: res.errorCode,
      errorDetail: detail,
    };
  } catch (err) {
    const baseLang = params.bcp47.split('-')[0].toLowerCase();
    const hasNativeOsVoice = findBestNativeVoice(params.bcp47) !== null || baseLang === 'en';
    if (requestedProvider === 'auto' && hasNativeOsVoice) {
      const osAttempt = tryOsBrowserVoice(params.text);
      if (osAttempt.started) return osAttempt;
    }
    const msg = `Neural voice service unreachable (${(err as Error).message || 'network error'}).`;
    params.onError?.(msg);
    return {
      started: false,
      providerUsed: 'none',
      providerLabel: 'unavailable',
      nativeVoiceFound: hasNativeOsVoice,
      audioBlobUrl: null,
      normalizedText: params.text,
      latencyMs: Date.now() - t0,
      cached: false,
      errorCode: 'NETWORK_ERROR',
      errorDetail: msg,
    };
  }
}

/**
 * Dual-mode STT capture:
 * - Uses browser Web Speech API when selected/available (`browser_speech` or `auto` when supported), OR
 * - Falls back to MediaRecorder -> /api/voice/transcribe (`gemini-3.5-transcribe`) when requested or browser STT unavailable.
 */
export function startPushToTalkRecognition(params: {
  bcp47: string;
  languageHint?: IndianLanguageCode | 'auto';
  asrProvider?: AsrProviderId;
  onResult: (transcript: string, meta?: { provider: string; detectedLanguageCode?: IndianLanguageCode }) => void;
  onError: (reason: string) => void;
  onEnd: () => void;
}): (() => void) | null {
  const Ctor = getSpeechRecognitionCtor();
  const preferServerMedia =
    params.asrProvider === 'gemini_transcribe' ||
    params.asrProvider === 'indicconformer_local' ||
    params.asrProvider === 'bhashini_asr' ||
    !Ctor;

  if (!preferServerMedia && Ctor) {
    const recognition = new Ctor();
    recognition.lang = params.bcp47;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.continuous = false;

    recognition.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) {
        params.onResult(transcript, { provider: 'browser_speech' });
      } else {
        params.onError('No speech detected.');
      }
    };

    recognition.onerror = (ev) => {
      params.onError(
        ev.error === 'not-allowed'
          ? 'Microphone permission denied by browser settings.'
          : `Voice recognition error: ${ev.error}`,
      );
    };

    recognition.onend = () => params.onEnd();

    try {
      recognition.start();
      return () => {
        try {
          recognition.stop();
        } catch {
          // ignore stop errors
        }
      };
    } catch {
      params.onError('Unable to start browser speech recognition.');
      return null;
    }
  }

  // MediaRecorder -> server /api/voice/transcribe fallback
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices?.getUserMedia ||
    !('MediaRecorder' in window)
  ) {
    params.onError('Microphone audio capture is unavailable on this browser.');
    params.onEnd();
    return null;
  }

  let stopped = false;
  let recorder: MediaRecorder | null = null;
  let streamRef: MediaStream | null = null;

  void navigator.mediaDevices
    .getUserMedia({ audio: true })
    .then((stream) => {
      if (stopped) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : 'audio/ogg';
      const chunks: BlobPart[] = [];
      recorder = new MediaRecorder(stream, { mimeType });

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: mimeType });
        if (blob.size < 400) {
          params.onError('Recording too short or silent.');
          params.onEnd();
          return;
        }
        try {
          const arrayBuf = await blob.arrayBuffer();
          const bytes = new Uint8Array(arrayBuf);
          let binary = '';
          const chunk = 0x8000;
          for (let i = 0; i < bytes.length; i += chunk) {
            binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
          }
          const base64 = btoa(binary);
          const cleanMime = mimeType.split(';')[0] as 'audio/webm' | 'audio/mp4' | 'audio/ogg';
          const res = await apiClient.transcribeVoice({
            audioBase64: base64,
            mimeType: cleanMime,
            languageHint: params.languageHint ?? 'auto',
            provider: params.asrProvider ?? 'auto',
          });
          if (res.success && res.transcript) {
            params.onResult(res.transcript, {
              provider: res.providerUsed,
              detectedLanguageCode: res.detectedLanguageCode,
            });
          } else {
            params.onError(res.errorDetail || 'Server transcription failed.');
          }
        } catch (err) {
          params.onError(`Transcription upload error: ${(err as Error).message}`);
        } finally {
          params.onEnd();
        }
      };

      recorder.start();
    })
    .catch((err) => {
      params.onError(`Microphone permission/device error: ${(err as Error).message}`);
      params.onEnd();
    });

  return () => {
    stopped = true;
    try {
      if (recorder && recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        streamRef?.getTracks().forEach((t) => t.stop());
        params.onEnd();
      }
    } catch {
      params.onEnd();
    }
  };
}
