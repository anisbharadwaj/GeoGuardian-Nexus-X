import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileJson,
  Loader2,
  Mic,
  MicOff,
  Play,
  Radio,
  RefreshCw,
  Square,
  Volume2,
} from 'lucide-react';
import { apiClient } from '../services/apiClient.ts';
import {
  getVoiceCapabilities,
  speakWithVoiceCoreX,
  startPushToTalkRecognition,
  stopSpeaking,
  subscribeVoiceChanges,
} from '../services/voiceService.ts';
import {
  base64WavToBlobUrl,
  playBase64Wav,
  stopWavPlayback,
} from '../services/wavAudioPlayer.ts';
import type {
  AnisToneStyle,
  AsrProviderId,
  DualSpeakerBroadcastResponse,
  IndianLanguageCode,
  LanguageRegistryEntry,
  TtsProviderId,
  VoiceLabLanguageResult,
  VoiceLabTestSample,
} from '../../shared/types.ts';

interface AnisVoiceLabPanelProps {
  activeLanguage: IndianLanguageCode;
  onChangeLanguage: (code: IndianLanguageCode) => void;
  offlineOnly: boolean;
  selectedDistrictId?: string;
  selectedDistrictName?: string;
}

const GEMINI_VOICES = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'] as const;

export const AnisVoiceLabPanel: React.FC<AnisVoiceLabPanelProps> = ({
  activeLanguage,
  onChangeLanguage,
  offlineOnly,
  selectedDistrictId = 'guwahati',
  selectedDistrictName = 'Guwahati (Kamrup Metro)',
}) => {
  const [registry, setRegistry] = useState<LanguageRegistryEntry[]>([]);
  const [disclosure, setDisclosure] = useState('');
  const [samples, setSamples] = useState<Record<string, VoiceLabTestSample[]>>({});
  const [browserVoicesCount, setBrowserVoicesCount] = useState(0);

  const [ttsProvider, setTtsProvider] = useState<TtsProviderId>('auto');
  const [asrProvider, setAsrProvider] = useState<AsrProviderId>('auto');
  const [voiceId, setVoiceId] = useState<(typeof GEMINI_VOICES)[number]>('Kore');
  const [toneStyle, setToneStyle] = useState<AnisToneStyle>('conversational');
  const [rate, setRate] = useState(1.0);
  const [volume, setVolume] = useState(1.0);

  const [testText, setTestText] = useState('');
  const [normalizedPreview, setNormalizedPreview] = useState('');
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [rowSpeakingCode, setRowSpeakingCode] = useState<IndianLanguageCode | null>(null);
  const [audioBlobUrl, setAudioBlobUrl] = useState<string | null>(null);
  const [synthMeta, setSynthMeta] = useState<{
    providerLabel: string;
    latencyMs: number;
    cached?: boolean;
    errorCode: string | null;
    errorDetail: string | null;
  } | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [stopMicFn, setStopMicFn] = useState<(() => void) | null>(null);
  const [asrTranscript, setAsrTranscript] = useState('');
  const [asrMeta, setAsrMeta] = useState<string | null>(null);

  const [broadcastBusy, setBroadcastBusy] = useState(false);
  const [broadcastData, setBroadcastData] = useState<DualSpeakerBroadcastResponse | null>(null);
  const [broadcastAudioUrl, setBroadcastAudioUrl] = useState<string | null>(null);
  const [broadcastPlaying, setBroadcastPlaying] = useState(false);

  const [suiteRunning, setSuiteRunning] = useState(false);
  const [suiteResults, setSuiteResults] = useState<VoiceLabLanguageResult[]>([]);
  const [suiteRunMeta, setSuiteRunMeta] = useState<{
    runAtUtc: string;
    geminiConfigured: boolean;
    bhashiniConfigured: boolean;
  } | null>(null);

  useEffect(() => {
    void apiClient.getVoiceRegistry().then((res) => {
      setRegistry(res.registry);
      setDisclosure(res.disclosure);
    });
    void apiClient.getVoiceSamples().then((res) => {
      setSamples(res.samples);
      const list = res.samples[activeLanguage];
      if (list?.[0]) setTestText(list[0].text);
    });
    const unsub = subscribeVoiceChanges((voices) => setBrowserVoicesCount(voices.length));
    return unsub;
  }, []);

  useEffect(() => {
    const list = samples[activeLanguage];
    if (list?.[0]) {
      setTestText(list[0].text);
      setNormalizedPreview('');
      setSynthMeta(null);
    }
  }, [activeLanguage, samples]);

  useEffect(() => {
    return () => {
      if (broadcastAudioUrl) {
        try {
          URL.revokeObjectURL(broadcastAudioUrl);
        } catch {
          // ignore
        }
      }
    };
  }, [broadcastAudioUrl]);

  const activeEntry = registry.find((r) => r.code === activeLanguage);
  const activeSamples = samples[activeLanguage] ?? [];
  const caps = getVoiceCapabilities();

  const handleSynthesizePlay = async () => {
    if (isSpeaking || isSynthesizing) {
      stopSpeaking();
      setIsSpeaking(false);
      setIsSynthesizing(false);
      setRowSpeakingCode(null);
      return;
    }
    if (!testText.trim()) return;
    setIsSynthesizing(true);
    setSynthMeta(null);
    setAudioBlobUrl(null);
    setBroadcastPlaying(false);

    const outcome = await speakWithVoiceCoreX({
      text: testText,
      languageCode: activeLanguage,
      bcp47: activeEntry?.bcp47 ?? 'en-IN',
      provider: ttsProvider,
      voiceId,
      toneStyle,
      rate,
      volume,
      offlineOnly,
      onSynthesizing: () => setIsSynthesizing(true),
      onStart: () => {
        setIsSynthesizing(false);
        setIsSpeaking(true);
      },
      onEnd: () => {
        setIsSynthesizing(false);
        setIsSpeaking(false);
      },
      onError: () => {
        setIsSynthesizing(false);
        setIsSpeaking(false);
      },
    });

    setIsSynthesizing(false);
    setNormalizedPreview(outcome.normalizedText);
    setAudioBlobUrl(outcome.audioBlobUrl);
    setSynthMeta({
      providerLabel: outcome.providerLabel,
      latencyMs: outcome.latencyMs,
      cached: outcome.cached,
      errorCode: outcome.errorCode,
      errorDetail: outcome.errorDetail,
    });
    if (!outcome.started) {
      setIsSpeaking(false);
    }
  };

  const handleSpeakRowSample = async (row: VoiceLabLanguageResult) => {
    if (rowSpeakingCode === row.code) {
      stopSpeaking();
      setRowSpeakingCode(null);
      return;
    }
    const rowBcp47 = registry.find((r) => r.code === row.code)?.bcp47 ?? 'en-IN';
    const sampleText =
      samples[row.code]?.[0]?.text ??
      `${row.language} (${row.nativeName}) flood alert readiness sample.`;
    setRowSpeakingCode(row.code);
    const outcome = await speakWithVoiceCoreX({
      text: sampleText,
      languageCode: row.code,
      bcp47: rowBcp47,
      provider: ttsProvider,
      voiceId,
      toneStyle,
      rate,
      volume,
      offlineOnly,
      onStart: () => setRowSpeakingCode(row.code),
      onEnd: () => setRowSpeakingCode(null),
      onError: () => setRowSpeakingCode(null),
    });
    setSynthMeta({
      providerLabel: `${outcome.providerLabel} [${row.code}]`,
      latencyMs: outcome.latencyMs,
      cached: outcome.cached,
      errorCode: outcome.errorCode,
      errorDetail: outcome.errorDetail,
    });
    if (!outcome.started) {
      setRowSpeakingCode(null);
    }
  };

  const handleGenerateRadioBroadcast = async () => {
    if (broadcastBusy) return;
    setBroadcastBusy(true);
    setBroadcastPlaying(false);
    stopSpeaking();
    try {
      const res = await apiClient.generateRadioBroadcast({
        districtId: selectedDistrictId,
        languageCode: activeLanguage,
        toneStyle,
      });
      setBroadcastData(res);
      if (broadcastAudioUrl) {
        try {
          URL.revokeObjectURL(broadcastAudioUrl);
        } catch {
          // ignore
        }
      }
      if (res.audioBase64 && res.mimeType) {
        const url = base64WavToBlobUrl(res.audioBase64, res.mimeType);
        setBroadcastAudioUrl(url);
      } else {
        setBroadcastAudioUrl(null);
      }
    } catch (err) {
      setBroadcastData({
        success: false,
        districtId: selectedDistrictId,
        districtName: selectedDistrictName,
        languageCode: activeLanguage,
        languageName: activeEntry?.language ?? activeLanguage,
        nativeName: activeEntry?.nativeName ?? activeLanguage,
        bcp47: activeEntry?.bcp47 ?? 'en-IN',
        headline: 'Radio Broadcast Error',
        scriptLines: [],
        providerLabel: 'unavailable',
        audioBase64: null,
        mimeType: null,
        sampleRateHz: null,
        cached: false,
        latencyMs: 0,
        generatedAtUtc: new Date().toISOString(),
        errorDetail: (err as Error).message,
      });
    } finally {
      setBroadcastBusy(false);
    }
  };

  const handleToggleBroadcastPlay = async () => {
    if (broadcastPlaying) {
      stopSpeaking();
      setBroadcastPlaying(false);
      return;
    }
    if (!broadcastData?.audioBase64) return;
    setIsSpeaking(false);
    await playBase64Wav({
      base64: broadcastData.audioBase64,
      mimeType: broadcastData.mimeType ?? 'audio/wav',
      rate,
      volume,
      onStart: () => setBroadcastPlaying(true),
      onEnd: () => setBroadcastPlaying(false),
      onError: () => setBroadcastPlaying(false),
    });
  };

  const handleMicToggle = () => {
    if (isRecording && stopMicFn) {
      stopMicFn();
      setStopMicFn(null);
      setIsRecording(false);
      return;
    }
    setAsrTranscript('');
    setAsrMeta('Listening...');
    setIsRecording(true);
    const stop = startPushToTalkRecognition({
      bcp47: activeEntry?.bcp47 ?? 'en-IN',
      languageHint: activeLanguage,
      asrProvider,
      onResult: (transcript, meta) => {
        setAsrTranscript(transcript);
        setAsrMeta(
          `Provider: ${meta?.provider ?? asrProvider}${
            meta?.detectedLanguageCode ? ` · Detected: ${meta.detectedLanguageCode}` : ''
          }`,
        );
      },
      onError: (reason) => {
        setAsrMeta(`Error: ${reason}`);
      },
      onEnd: () => {
        setIsRecording(false);
        setStopMicFn(null);
      },
    });
    if (stop) {
      setStopMicFn(() => stop);
    } else {
      setIsRecording(false);
    }
  };

  const handleRun22LangSuite = async () => {
    setSuiteRunning(true);
    try {
      const res = await apiClient.runVoiceTestSuite({ probeLiveTts: false });
      setSuiteResults(res.results);
      setSuiteRunMeta({
        runAtUtc: res.runAtUtc,
        geminiConfigured: res.geminiConfigured,
        bhashiniConfigured: res.bhashiniConfigured,
      });
    } finally {
      setSuiteRunning(false);
    }
  };

  const exportSuiteJson = () => {
    if (suiteResults.length === 0) return;
    const blob = new Blob([JSON.stringify({ meta: suiteRunMeta, results: suiteResults }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'anis-22lang-voice-verification.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportSuiteCsv = () => {
    if (suiteResults.length === 0) return;
    const header =
      'code,language,script_ok,detection_ok,normalization_ok,native_llm,server_tts,offline_tts,status,latency_ms';
    const rows = suiteResults.map(
      (r) =>
        `${r.code},"${r.language}",${r.scriptRenderingOk},${r.textDetectionOk},${r.textNormalizationOk},${r.nativeLlmAvailable},${r.serverTtsConfigured},${r.offlineTtsInstalled},${r.status},${r.latencyMs}`,
    );
    const blob = new Blob([`${header}\n${rows.join('\n')}\n`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'anis-22lang-voice-verification.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="hud-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-sm font-bold text-cyan-200 flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-cyan-400" />
            ANIS VOICE CORE X — 22-Language Speech Diagnostics &amp; Radio Studio
          </h2>
          <p className="text-xs text-slate-300 mt-1">
            {disclosure ||
              'Inspect and test speech recognition, text normalization, native generation, and cached neural WAV synthesis across all 22 Eighth Schedule languages + English.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-telemetry">
          <span className="px-2.5 py-1 bg-[#0b1625] border border-slate-700 text-slate-200">
            OS Voices Detected: {browserVoicesCount}
          </span>
          <span className="px-2.5 py-1 bg-[#0b1625] border border-slate-700 text-slate-200">
            WebSpeech STT: {caps.sttSupported ? 'READY' : 'FALLBACK (MediaRecorder)'}
          </span>
          <span className="px-2.5 py-1 bg-[#0b1625] border border-cyan-500/35 text-cyan-200">
            Active District: {selectedDistrictName}
          </span>
          {offlineOnly && (
            <span className="px-2.5 py-1 bg-amber-950/50 border border-amber-500/40 text-amber-200">
              OFFLINE MODE ACTIVE
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 hud-panel p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-xs font-semibold text-cyan-200">
              Speech Normalization &amp; Neural WAV Synthesis Lab
            </h3>
            {activeEntry && (
              <span className="text-[11px] font-telemetry px-2 py-0.5 bg-[#0b1625] border border-cyan-500/30 text-cyan-200">
                {activeEntry.language} ({activeEntry.nativeName}) · {activeEntry.status}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <label className="text-[11px] font-telemetry text-slate-300 space-y-1">
              <span>Language (22 + EN)</span>
              <select
                value={activeLanguage}
                onChange={(e) => onChangeLanguage(e.target.value as IndianLanguageCode)}
                className="w-full bg-[#0b1625] border border-slate-700 px-2 py-1.5 text-xs text-slate-100"
              >
                {registry.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.language} — {r.nativeName} ({r.code})
                  </option>
                ))}
              </select>
            </label>

            <label className="text-[11px] font-telemetry text-slate-300 space-y-1">
              <span>TTS Adapter</span>
              <select
                value={ttsProvider}
                onChange={(e) => setTtsProvider(e.target.value as TtsProviderId)}
                className="w-full bg-[#0b1625] border border-slate-700 px-2 py-1.5 text-xs text-slate-100"
              >
                <option value="auto">Auto Smart Router</option>
                <option value="gemini_tts">Gemini 3.8 Flash Lite TTS</option>
                <option value="os_browser">Browser OS SpeechSynthesis</option>
                <option value="indicf5_local">IndicF5 (Local 11 Lang)</option>
                <option value="indic_speak">Indic-Speak (Prod/Preview)</option>
                <option value="bhashini_online">BHASHINI Ulca Online</option>
              </select>
            </label>

            <label className="text-[11px] font-telemetry text-slate-300 space-y-1">
              <span>Neural Voice</span>
              <select
                value={voiceId}
                onChange={(e) => setVoiceId(e.target.value as (typeof GEMINI_VOICES)[number])}
                className="w-full bg-[#0b1625] border border-slate-700 px-2 py-1.5 text-xs text-slate-100"
              >
                {GEMINI_VOICES.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-[11px] font-telemetry text-slate-300 space-y-1">
              <span>Tone Style</span>
              <select
                value={toneStyle}
                onChange={(e) => setToneStyle(e.target.value as AnisToneStyle)}
                className="w-full bg-[#0b1625] border border-slate-700 px-2 py-1.5 text-xs text-slate-100"
              >
                <option value="conversational">Conversational</option>
                <option value="formal">Formal Broadcast</option>
                <option value="simple">Community Simple</option>
                <option value="technical">Technical Hydrology</option>
              </select>
            </label>
          </div>

          {activeSamples.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-telemetry text-slate-400">LOAD SAMPLE:</span>
              {activeSamples.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setTestText(s.text)}
                  className="px-2 py-1 text-[11px] bg-[#0b1625] border border-slate-700 hover:border-cyan-400/50 text-slate-200 cursor-pointer"
                >
                  {s.category.replace('_', ' ')}
                </button>
              ))}
            </div>
          )}

          <textarea
            value={testText}
            onChange={(e) => setTestText(e.target.value)}
            rows={3}
            maxLength={1600}
            className="w-full bg-[#030712] border border-slate-700 p-2.5 text-xs text-slate-100 leading-relaxed"
            placeholder="Enter or load a test sentence with units (88.5 mm, 11200 m³/s, ASDMA 1070)..."
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3 text-[11px] font-telemetry text-slate-300">
              <label className="flex items-center gap-1.5">
                <span>Speed {rate.toFixed(2)}x</span>
                <input
                  type="range"
                  min={0.75}
                  max={1.35}
                  step={0.05}
                  value={rate}
                  onChange={(e) => setRate(Number(e.target.value))}
                />
              </label>
              <label className="flex items-center gap-1.5">
                <span>Vol {Math.round(volume * 100)}%</span>
                <input
                  type="range"
                  min={0.1}
                  max={1.0}
                  step={0.1}
                  value={volume}
                  onChange={(e) => setVolume(Number(e.target.value))}
                />
              </label>
            </div>

            <div className="flex items-center gap-2">
              {audioBlobUrl && (
                <a
                  href={audioBlobUrl}
                  download={`anis-${activeLanguage}.wav`}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-[#0b1625] border border-slate-700 text-cyan-200 hover:border-cyan-400/50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>WAV</span>
                </a>
              )}
              <button
                type="button"
                onClick={handleSynthesizePlay}
                disabled={!testText.trim()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium cursor-pointer border ${
                  isSpeaking
                    ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                    : isSynthesizing
                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-100'
                      : 'bg-cyan-500/20 border-cyan-400/50 text-cyan-100 hover:bg-cyan-500/30'
                }`}
              >
                {isSynthesizing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isSpeaking ? (
                  <Square className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>
                  {isSynthesizing
                    ? 'Synthesizing WAV...'
                    : isSpeaking
                      ? 'Stop Playback'
                      : 'Synthesize & Speak'}
                </span>
              </button>
            </div>
          </div>

          {normalizedPreview && (
            <div className="p-2 bg-[#0b1625] border border-slate-800 text-[11px]">
              <span className="font-telemetry text-cyan-300 block mb-0.5">NORMALIZED SPOKEN TEXT:</span>
              <span className="text-slate-200">{normalizedPreview}</span>
            </div>
          )}

          {synthMeta && (
            <div
              className={`p-2.5 border text-[11px] font-telemetry space-y-1 ${
                synthMeta.errorCode
                  ? 'bg-amber-950/35 border-amber-500/40 text-amber-200'
                  : 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  Adapter: {synthMeta.providerLabel} · Latency: {synthMeta.latencyMs} ms
                </span>
                <div className="flex items-center gap-2">
                  {synthMeta.cached && (
                    <span className="px-1.5 py-0.5 bg-cyan-500/20 border border-cyan-400/40 text-cyan-200">
                      CACHED
                    </span>
                  )}
                  <span>{synthMeta.errorCode ? `STATUS: ${synthMeta.errorCode}` : 'AUDIO STREAM VERIFIED'}</span>
                </div>
              </div>
              {synthMeta.errorDetail && <p className="text-slate-200 font-sans">{synthMeta.errorDetail}</p>}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 hud-panel p-4 space-y-3">
          <h3 className="font-display text-xs font-semibold text-cyan-200 flex items-center gap-2">
            <Mic className="w-4 h-4 text-cyan-400" />
            Live Microphone &amp; ASR Diagnostic
          </h3>

          <label className="text-[11px] font-telemetry text-slate-300 space-y-1 block">
            <span>ASR Provider</span>
            <select
              value={asrProvider}
              onChange={(e) => setAsrProvider(e.target.value as AsrProviderId)}
              className="w-full bg-[#0b1625] border border-slate-700 px-2 py-1.5 text-xs text-slate-100"
            >
              <option value="auto">Auto (Web Speech + Gemini Transcribe fallback)</option>
              <option value="gemini_transcribe">Gemini 3.5 Transcribe (MediaRecorder WAV/WebM)</option>
              <option value="browser_speech">Browser SpeechRecognition</option>
              <option value="indicconformer_local">IndicConformer (Local ONNX)</option>
              <option value="bhashini_asr">BHASHINI ASR</option>
            </select>
          </label>

          <button
            type="button"
            onClick={handleMicToggle}
            className={`w-full py-2.5 px-3 text-xs font-medium border flex items-center justify-center gap-2 cursor-pointer ${
              isRecording
                ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                : 'bg-[#0b1625] border-cyan-500/40 text-cyan-200 hover:bg-cyan-500/15'
            }`}
          >
            {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            <span>
              {isRecording
                ? 'Stop Recording & Transcribe'
                : `Capture Mic Speech (${activeEntry?.bcp47 ?? 'en-IN'})`}
            </span>
          </button>

          {asrMeta && (
            <div className="p-2 bg-[#0b1625] border border-slate-800 text-[11px] font-telemetry text-cyan-200">
              {asrMeta}
            </div>
          )}

          <div className="p-2.5 bg-[#030712] border border-slate-800 min-h-[82px] text-xs text-slate-200">
            {asrTranscript ? (
              asrTranscript
            ) : (
              <span className="text-slate-500">
                Captured speech transcript and detected language script will appear here. Mic records only while active.
              </span>
            )}
          </div>

          {activeEntry && (
            <div className="p-2.5 bg-[#0b1625] border border-slate-800 text-[11px] space-y-1 text-slate-300">
              <div className="font-telemetry text-cyan-300">ADAPTER MATRIX ({activeEntry.code.toUpperCase()})</div>
              <div>
                IndicF5 (11 lang): {activeEntry.tts.indicF5Supported ? 'Supported (weights external)' : 'Not in 11-lang set'}
              </div>
              <div>Indic-Speak Tier: {activeEntry.tts.indicSpeakTier}</div>
              <div>BHASHINI Mapping: {activeEntry.tts.bhashiniSupported ? 'Mapped' : 'Not mapped'}</div>
              <div className="text-slate-400">{activeEntry.notes}</div>
            </div>
          )}
        </div>
      </div>

      {/* Dual-Speaker Community Emergency Radio Broadcast Studio */}
      <div className="hud-panel p-4 space-y-3 border-cyan-500/35">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-xs font-semibold text-cyan-200 flex items-center gap-2">
              <Radio className="w-4 h-4 text-cyan-400" />
              Dual-Speaker Community Emergency Radio Studio (gemini-3.8-flash-tts)
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Generates a two-voice radio bulletin (Anchor: Puck · Hydrology Analyst: Kore) grounded on {selectedDistrictName} telemetry in {activeEntry?.language ?? activeLanguage}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {broadcastData?.audioBase64 && (
              <button
                type="button"
                onClick={() => void handleToggleBroadcastPlay()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border cursor-pointer ${
                  broadcastPlaying
                    ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                    : 'bg-emerald-500/20 border-emerald-400/50 text-emerald-100 hover:bg-emerald-500/30'
                }`}
              >
                {broadcastPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{broadcastPlaying ? 'Stop Bulletin' : 'Play Radio WAV'}</span>
              </button>
            )}
            {broadcastAudioUrl && (
              <a
                href={broadcastAudioUrl}
                download={`geoguardian-radio-${selectedDistrictId}-${activeLanguage}.wav`}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-[#0b1625] border border-slate-700 text-cyan-200 hover:border-cyan-400/50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download WAV</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => void handleGenerateRadioBroadcast()}
              disabled={broadcastBusy || offlineOnly}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-cyan-500/20 border border-cyan-400/50 text-cyan-100 hover:bg-cyan-500/30 cursor-pointer disabled:opacity-50"
            >
              {broadcastBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Radio className="w-3.5 h-3.5" />
              )}
              <span>{broadcastBusy ? 'Synthesizing Bulletin...' : 'Generate Dual-Speaker Radio Bulletin'}</span>
            </button>
          </div>
        </div>

        {broadcastData && (
          <div className="bg-[#0b1625] border border-slate-800 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-telemetry">
              <span className="text-cyan-200 font-semibold">{broadcastData.headline}</span>
              <div className="flex items-center gap-2 text-slate-400">
                <span>Provider: {broadcastData.providerLabel}</span>
                <span>Latency: {broadcastData.latencyMs} ms</span>
                {broadcastData.cached && (
                  <span className="px-1.5 py-0.5 bg-cyan-500/20 border border-cyan-400/40 text-cyan-200">
                    CACHED
                  </span>
                )}
              </div>
            </div>

            {broadcastData.scriptLines.length > 0 && (
              <div className="space-y-1.5 pt-1 border-t border-slate-800">
                {broadcastData.scriptLines.map((line, i) => (
                  <div key={i} className="text-xs leading-relaxed text-slate-200 flex gap-2">
                    <span
                      className={`font-telemetry text-[10px] shrink-0 px-1.5 py-0.5 border h-fit ${
                        line.speaker === 'Anchor'
                          ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
                          : 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                      }`}
                    >
                      {line.speaker === 'Anchor' ? 'ANCHOR · Puck' : 'ANALYST · Kore'}
                    </span>
                    <span>{line.text}</span>
                  </div>
                ))}
              </div>
            )}

            {broadcastData.errorDetail && (
              <div className="text-[11px] font-telemetry text-amber-300">
                Note: {broadcastData.errorDetail}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 22-Language Automated Verification Suite */}
      <div className="hud-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-xs font-semibold text-cyan-200 flex items-center gap-2">
              <Activity className="w-4 h-4 text-cyan-400" />
              22-Language + English Automated Voice Readiness Suite
            </h3>
            <p className="text-[11px] text-slate-400">
              Tests script rendering, Unicode/lexicon language detection, unit normalization, and one-click sample synthesis across all 23 languages.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {suiteResults.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={exportSuiteCsv}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-[#0b1625] border border-slate-700 text-slate-200 hover:border-cyan-400/50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={exportSuiteJson}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-[#0b1625] border border-slate-700 text-slate-200 hover:border-cyan-400/50 cursor-pointer"
                >
                  <FileJson className="w-3.5 h-3.5" />
                  <span>JSON</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handleRun22LangSuite}
              disabled={suiteRunning}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-cyan-500/20 border border-cyan-400/50 text-cyan-100 hover:bg-cyan-500/30 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${suiteRunning ? 'animate-spin' : ''}`} />
              <span>{suiteRunning ? 'Running 23 Checks...' : 'Run 22-Language Diagnostic Suite'}</span>
            </button>
          </div>
        </div>

        {suiteRunMeta && (
          <div className="flex flex-wrap gap-3 text-[11px] font-telemetry text-slate-300 bg-[#0b1625] border border-slate-800 px-3 py-2">
            <span>Run UTC: {suiteRunMeta.runAtUtc}</span>
            <span>Gemini TTS/ASR: {suiteRunMeta.geminiConfigured ? 'CONFIGURED' : 'NOT CONFIGURED'}</span>
            <span>BHASHINI: {suiteRunMeta.bhashiniConfigured ? 'CONFIGURED' : 'NOT CONFIGURED'}</span>
            <span>Total Checked: {suiteResults.length}</span>
          </div>
        )}

        {suiteResults.length > 0 && (
          <div className="overflow-x-auto max-h-[360px] overflow-y-auto hud-scroll border border-slate-800">
            <table className="w-full text-left text-[11px] border-collapse">
              <thead className="bg-[#0b1625] text-cyan-200 font-telemetry sticky top-0">
                <tr>
                  <th className="p-2 border-b border-slate-800">Language</th>
                  <th className="p-2 border-b border-slate-800">Script</th>
                  <th className="p-2 border-b border-slate-800">Detect</th>
                  <th className="p-2 border-b border-slate-800">Normalize</th>
                  <th className="p-2 border-b border-slate-800">Online TTS</th>
                  <th className="p-2 border-b border-slate-800">Offline Local</th>
                  <th className="p-2 border-b border-slate-800">Status</th>
                  <th className="p-2 border-b border-slate-800">Voice Test</th>
                  <th className="p-2 border-b border-slate-800">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {suiteResults.map((row) => {
                  const speakingThisRow = rowSpeakingCode === row.code;
                  return (
                    <tr key={row.code} className="hover:bg-slate-900/50">
                      <td className="p-2 font-medium text-slate-100 whitespace-nowrap">
                        {row.language} ({row.nativeName}) [{row.code}]
                      </td>
                      <td className="p-2">
                        {row.scriptRenderingOk ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                        )}
                      </td>
                      <td className="p-2">
                        {row.textDetectionOk ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                        )}
                      </td>
                      <td className="p-2">
                        {row.textNormalizationOk ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                        )}
                      </td>
                      <td className="p-2 font-telemetry">
                        {row.serverTtsConfigured ? 'READY' : 'UNCONFIGURED'}
                      </td>
                      <td className="p-2 font-telemetry text-slate-400">
                        {row.offlineTtsInstalled ? 'INSTALLED' : 'NOT INSTALLED'}
                      </td>
                      <td className="p-2 font-telemetry text-cyan-200 whitespace-nowrap">{row.status}</td>
                      <td className="p-2">
                        <button
                          type="button"
                          onClick={() => void handleSpeakRowSample(row)}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-telemetry border cursor-pointer ${
                            speakingThisRow
                              ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                              : 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200 hover:bg-cyan-500/25'
                          }`}
                        >
                          {speakingThisRow ? <Square className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
                          <span>{speakingThisRow ? 'Stop' : 'Speak'}</span>
                        </button>
                      </td>
                      <td className="p-2 text-slate-400 min-w-[220px]">{row.disclosure}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
