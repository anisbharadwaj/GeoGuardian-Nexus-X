import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  ChevronRight,
  Mic,
  MicOff,
  Radio,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { EIGHTH_SCHEDULE_LANGUAGES } from '../../../shared/languages.ts';
import type {
  AnisAction,
  AnisAppContextSummary,
  AnisBriefing,
  AnisBriefingType,
  AnisMonitorEvent,
  AnisMonitorStatus,
  AnisState,
  AnisToneStyle,
  DistrictSnapshot,
  IndianLanguageCode,
} from '../../../shared/types.ts';
import { apiClient } from '../../services/apiClient.ts';
import {
  buildOfflineAnisReply,
  type UserLocalPreferences,
} from '../../services/offlineEngine.ts';
import {
  findBestNativeVoice,
  pauseSpeaking,
  resumeSpeaking,
  speakWithVoiceCoreX,
  startPushToTalkRecognition,
  stopSpeaking,
  subscribeVoiceChanges,
} from '../../services/voiceService.ts';
import { formatIstTime, getAlertStyle } from '../../utils/riskStyles.ts';
import { AnisAvatar, getAnisStateBadgeText } from './AnisAvatar.tsx';

interface AnisSidebarProps {
  open: boolean;
  onToggleOpen: () => void;
  snapshot: DistrictSnapshot | null;
  appContext: AnisAppContextSummary;
  userPrefs: UserLocalPreferences;
  onUpdatePrefs: (next: Partial<UserLocalPreferences>) => void;
  onClearPrefs: () => void;
  onExecuteAction: (action: AnisAction) => void;
  reducedMotion: boolean;
}

interface ChatEntry {
  id: string;
  role: 'user' | 'anis';
  text: string;
  languageLabel?: string;
  languageCode?: IndianLanguageCode;
  modeLabel?: string;
  actions?: AnisAction[];
  limitations?: string[];
  bcp47?: string;
}

const BRIEFING_OPTIONS: Array<{ type: AnisBriefingType; label: string }> = [
  { type: 'MORNING', label: 'Morning Brief' },
  { type: 'EVENING', label: 'Evening Brief' },
  { type: 'SEVERE_WEATHER_CHANGE', label: 'Weather Pulse' },
  { type: 'DISTRICT_RISK_CHANGE', label: 'Risk Delta' },
  { type: 'SYSTEM_HEALTH', label: 'System Health' },
];

const ALL_LANGUAGES = [
  { code: 'en' as IndianLanguageCode, englishName: 'English', nativeName: 'English', bcp47: 'en-IN' },
  ...EIGHTH_SCHEDULE_LANGUAGES.map((l) => ({
    code: l.code as IndianLanguageCode,
    englishName: l.englishName,
    nativeName: l.nativeName,
    bcp47: l.bcp47,
  })),
];

export const AnisSidebar: React.FC<AnisSidebarProps> = ({
  open,
  onToggleOpen,
  snapshot,
  appContext,
  userPrefs,
  onUpdatePrefs,
  onClearPrefs,
  onExecuteAction,
  reducedMotion,
}) => {
  const [section, setSection] = useState<'chat' | 'briefings' | 'monitor' | 'prefs'>('chat');
  const [anisState, setAnisState] = useState<AnisState>(appContext.isOnline ? 'IDLE' : 'OFFLINE');
  const [selectedLang, setSelectedLang] = useState<IndianLanguageCode | 'auto'>(userPrefs.language);
  const [inputText, setInputText] = useState('');
  const [chatLog, setChatLog] = useState<ChatEntry[]>([]);
  const [voiceRate, setVoiceRate] = useState(1.0);
  const [voiceVolume, setVoiceVolume] = useState(1.0);
  const [voiceId, setVoiceId] = useState<'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr'>('Kore');
  const [continuousVoice, setContinuousVoice] = useState(false);
  const [textOnlyMode, setTextOnlyMode] = useState(false);
  const [nativeVoicesVersion, setNativeVoicesVersion] = useState(0);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<AnisAction | null>(null);

  const [briefingType, setBriefingType] = useState<AnisBriefingType>('MORNING');
  const [briefing, setBriefing] = useState<AnisBriefing | null>(null);
  const [briefingBusy, setBriefingBusy] = useState(false);

  const [monitorEvents, setMonitorEvents] = useState<AnisMonitorEvent[]>([]);
  const [monitorStatus, setMonitorStatus] = useState<
    (AnisMonitorStatus & {
      quietHoursEnabled?: boolean;
      quietStartHourIst?: number;
      quietEndHourIst?: number;
      withinQuietHoursNow?: boolean;
    }) | null
  >(null);
  const [scanBusy, setScanBusy] = useState(false);

  const stopPttRef = useRef<(() => void) | null>(null);
  const continuousRef = useRef(continuousVoice);
  continuousRef.current = continuousVoice;

  useEffect(() => {
    setSelectedLang(userPrefs.language);
  }, [userPrefs.language]);

  useEffect(() => {
    return subscribeVoiceChanges(() => setNativeVoicesVersion((v) => v + 1));
  }, []);

  useEffect(() => {
    if (!appContext.isOnline) {
      setAnisState('OFFLINE');
    } else if (anisState === 'OFFLINE') {
      setAnisState('IDLE');
    }
  }, [appContext.isOnline, anisState]);

  useEffect(() => {
    if (!open) return;
    apiClient
      .getAnisIntelligenceFeed()
      .then((res) => {
        setMonitorEvents(res.events);
        setMonitorStatus(res.monitor);
      })
      .catch(() => {
        // Offline or unreachable
      });
  }, [open, section]);

  const activeLangCode: IndianLanguageCode =
    selectedLang === 'auto' ? userPrefs.language : selectedLang;

  const activeBcp47 =
    ALL_LANGUAGES.find((l) => l.code === activeLangCode)?.bcp47 ?? 'en-IN';

  const speakText = async (
    text: string,
    bcp47 = activeBcp47,
    langCode: IndianLanguageCode = activeLangCode,
    allowAutoContinue = false,
  ) => {
    if (textOnlyMode) {
      setVoiceNotice('Text-only mode is active; audio output skipped.');
      return;
    }
    setVoiceNotice(`Synthesizing ${langCode.toUpperCase()} neural voice...`);
    setAnisState('SPEAKING');
    const res = await speakWithVoiceCoreX({
      text,
      languageCode: langCode,
      bcp47,
      voiceId,
      toneStyle: userPrefs.toneStyle,
      rate: voiceRate,
      volume: voiceVolume,
      offlineOnly: !appContext.isOnline,
      onSynthesizing: () => setVoiceNotice(`Synthesizing ${langCode.toUpperCase()} neural WAV...`),
      onStart: () => {
        setVoiceNotice(null);
        setAnisState('SPEAKING');
      },
      onEnd: () => {
        setVoiceNotice(null);
        setAnisState(appContext.isOnline ? 'IDLE' : 'OFFLINE');
        if (allowAutoContinue && continuousRef.current) {
          window.setTimeout(() => {
            if (continuousRef.current) handleToggleMic();
          }, 450);
        }
      },
      onError: (reason) => {
        setVoiceNotice(reason);
        setAnisState(appContext.isOnline ? 'IDLE' : 'OFFLINE');
      },
    });
    if (!res.started) {
      setAnisState(appContext.isOnline ? 'IDLE' : 'OFFLINE');
    }
  };

  const handleStopSpeech = () => {
    setContinuousVoice(false);
    stopSpeaking();
    setAnisState(appContext.isOnline ? 'IDLE' : 'OFFLINE');
  };

  const handleSend = async (overrideText?: string) => {
    const q = (overrideText ?? inputText).trim();
    if (!q || !snapshot) return;

    setInputText('');
    setVoiceNotice(null);
    setChatLog((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: q },
    ]);

    if (!appContext.isOnline) {
      setAnisState('OFFLINE');
      const fallbackCode = selectedLang === 'auto' ? userPrefs.language : selectedLang;
      const offlineReply = buildOfflineAnisReply(snapshot, fallbackCode);
      setChatLog((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'anis',
          text: offlineReply.answer,
          languageLabel: `${offlineReply.languageName} (${offlineReply.nativeLanguageName})`,
          languageCode: offlineReply.responseLanguage,
          modeLabel: 'OFFLINE DETERMINISTIC',
          limitations: offlineReply.limitations,
          bcp47: ALL_LANGUAGES.find((l) => l.code === offlineReply.responseLanguage)?.bcp47 ?? 'en-IN',
        },
      ]);
      return;
    }

    try {
      setAnisState('UNDERSTANDING');
      const res = await apiClient.sendAnisChat({
        districtId: snapshot.district.id,
        question: q,
        language: selectedLang,
        toneStyle: userPrefs.toneStyle,
        appContext,
      });
      setAnisState('ANALYSING');

      const langMeta = ALL_LANGUAGES.find((l) => l.code === res.responseLanguage);
      setChatLog((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'anis',
          text: res.answer,
          languageLabel: `${res.languageName} (${res.nativeLanguageName})`,
          languageCode: res.responseLanguage,
          modeLabel: `${res.mode === 'GEMINI_AI' ? 'GEMINI AI' : 'RULE-BASED'} · ${res.modelUsed}`,
          actions: res.actions,
          limitations: res.limitations,
          bcp47: langMeta?.bcp47 ?? 'en-IN',
        },
      ]);

      // Automatically trigger non-sensitive navigation/language commands if unequivocal
      for (const act of res.actions) {
        if (!act.requiresConfirmation) {
          onExecuteAction(act);
        }
      }

      if (continuousRef.current && !textOnlyMode) {
        void speakText(res.answer, langMeta?.bcp47 ?? 'en-IN', res.responseLanguage, true);
      } else {
        setAnisState('IDLE');
      }
    } catch (err) {
      setAnisState('ERROR');
      const fallbackCode = selectedLang === 'auto' ? userPrefs.language : selectedLang;
      const offlineReply = buildOfflineAnisReply(snapshot, fallbackCode);
      setChatLog((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'anis',
          text: `${offlineReply.answer} [Server error fallback: ${(err as Error).message}]`,
          modeLabel: 'OFFLINE DETERMINISTIC FALLBACK',
          bcp47: activeBcp47,
        },
      ]);
    }
  };

  const handleToggleMic = () => {
    if (anisState === 'LISTENING') {
      stopPttRef.current?.();
      stopPttRef.current = null;
      setAnisState(appContext.isOnline ? 'IDLE' : 'OFFLINE');
      return;
    }

    stopSpeaking();
    setVoiceNotice(null);
    setAnisState('LISTENING');
    const stopFn = startPushToTalkRecognition({
      bcp47: activeBcp47,
      languageHint: selectedLang,
      onResult: (transcript) => {
        setAnisState('UNDERSTANDING');
        void handleSend(transcript);
      },
      onError: (reason) => {
        setVoiceNotice(reason);
        setAnisState(appContext.isOnline ? 'IDLE' : 'OFFLINE');
      },
      onEnd: () => {
        stopPttRef.current = null;
        setAnisState((cur) => (cur === 'LISTENING' ? (appContext.isOnline ? 'IDLE' : 'OFFLINE') : cur));
      },
    });
    if (stopFn) {
      stopPttRef.current = stopFn;
    }
  };

  const handleFetchBriefing = async (nextType: AnisBriefingType = briefingType) => {
    if (!snapshot) return;
    setBriefingType(nextType);
    setBriefingBusy(true);
    setAnisState('ANALYSING');
    try {
      const langToUse = selectedLang === 'auto' ? userPrefs.language : selectedLang;
      const res = await apiClient.getAnisBriefing(snapshot.district.id, nextType, langToUse);
      setBriefing(res);
      setAnisState(appContext.isOnline ? 'IDLE' : 'OFFLINE');
    } catch (err) {
      setVoiceNotice(`Briefing error: ${(err as Error).message}`);
      setAnisState('ERROR');
    } finally {
      setBriefingBusy(false);
    }
  };

  const handleRunScan = async () => {
    setScanBusy(true);
    setAnisState('MONITORING');
    try {
      await apiClient.triggerAnisScan();
      const feed = await apiClient.getAnisIntelligenceFeed();
      setMonitorEvents(feed.events);
      setMonitorStatus(feed.monitor);
    } catch {
      // ignore
    } finally {
      setScanBusy(false);
      setAnisState(appContext.isOnline ? 'IDLE' : 'OFFLINE');
    }
  };

  const stateBadge = getAnisStateBadgeText(anisState);
  // Reference nativeVoicesVersion so React refreshes on async voiceschanged event
  const nativeVoiceInstalled = nativeVoicesVersion >= 0 && findBestNativeVoice(activeBcp47) !== null;

  if (!open) {
    return (
      <button
        type="button"
        onClick={onToggleOpen}
        aria-label="Open ANIS AI Companion"
        className="fixed bottom-4 right-4 z-40 flex items-center gap-2.5 px-3.5 py-2 bg-[#07111f] border border-cyan-400/50 text-cyan-200 hover:bg-cyan-950/60 shadow-lg cursor-pointer"
      >
        <AnisAvatar state={anisState} size={28} reducedMotion={reducedMotion} />
        <div className="text-left">
          <div className="text-xs font-display font-bold tracking-wide text-cyan-200">
            ANIS AI
          </div>
          <div className="text-[10px] font-telemetry text-slate-400">
            {stateBadge.glyph} {stateBadge.label} · 22 Languages
          </div>
        </div>
      </button>
    );
  }

  return (
    <aside
      aria-label="ANIS AI Command Companion"
      className="fixed inset-y-0 right-0 z-40 w-full sm:w-[390px] bg-[#07111f] border-l border-cyan-500/35 flex flex-col shadow-2xl"
    >
      {/* Top Companion Header */}
      <div className="px-3.5 py-2.5 border-b border-cyan-500/25 flex items-center justify-between gap-2 bg-[#0b1625]">
        <div className="flex items-center gap-2.5 min-w-0">
          <AnisAvatar state={anisState} size={36} reducedMotion={reducedMotion} />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-display text-xs font-bold tracking-wider text-cyan-200">
                ANIS AI COMPANION
              </span>
              <span
                className="text-[10px] font-telemetry"
                style={{ color: stateBadge.color }}
              >
                {stateBadge.glyph} {stateBadge.label}
              </span>
            </div>
            <div className="text-[10px] font-telemetry text-slate-400 truncate">
              Context: {snapshot?.district.name ?? appContext.selectedDistrictId} ·{' '}
              {appContext.isOnline ? 'Online' : 'Offline Fallback'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleOpen}
          aria-label="Minimize ANIS AI"
          className="p-1.5 border border-slate-700 text-slate-300 hover:border-cyan-400/50 hover:text-cyan-200 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Section Tabs */}
      <div className="px-2.5 pt-2 pb-1.5 border-b border-slate-800 flex items-center gap-1 bg-[#07111f]">
        {(
          [
            { id: 'chat', label: 'Copilot', icon: Bot },
            { id: 'briefings', label: 'Briefings', icon: Sparkles },
            { id: 'monitor', label: `Monitor (${monitorEvents.length})`, icon: Activity },
            { id: 'prefs', label: 'Settings', icon: Settings2 },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-1.5 text-[11px] font-medium border cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3 h-3" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Language + Tone Toolbar */}
      <div className="px-3 py-2 border-b border-slate-800/80 bg-[#0b1625]/70 flex flex-wrap items-center gap-2">
        <select
          aria-label="ANIS Response Language"
          value={selectedLang}
          onChange={(e) => {
            const val = e.target.value as IndianLanguageCode | 'auto';
            setSelectedLang(val);
            if (val !== 'auto') {
              onUpdatePrefs({ language: val });
            }
          }}
          className="flex-1 min-w-[155px] bg-[#030712] border border-cyan-500/30 px-2 py-1 text-xs text-slate-100 font-telemetry focus-visible:outline-2 focus-visible:outline-cyan-400"
        >
          <option value="auto">Auto-Detect Input (22+1)</option>
          {ALL_LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.englishName} · {l.nativeName}
            </option>
          ))}
        </select>

        <select
          aria-label="ANIS Tone Style"
          value={userPrefs.toneStyle}
          onChange={(e) =>
            onUpdatePrefs({ toneStyle: e.target.value as AnisToneStyle })
          }
          className="bg-[#030712] border border-slate-700 px-2 py-1 text-xs text-slate-200 font-telemetry"
        >
          <option value="conversational">Conversational</option>
          <option value="simple">Simple / Citizen</option>
          <option value="formal">Formal</option>
          <option value="technical">Technical</option>
        </select>
      </div>

      {/* Action Confirmation Modal Strip */}
      {pendingAction && (
        <div className="mx-3 mt-2 p-2.5 bg-amber-950/40 border border-amber-400/60 space-y-2 text-xs">
          <div className="font-display text-[11px] text-amber-200">
            CONFIRM UI ACTION
          </div>
          <p className="text-[11px] text-slate-200">
            {pendingAction.confirmationPrompt || pendingAction.label}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onExecuteAction(pendingAction);
                setPendingAction(null);
              }}
              className="px-2.5 py-1 text-[11px] bg-amber-500/25 border border-amber-400 text-amber-100 cursor-pointer"
            >
              Confirm Execute
            </button>
            <button
              type="button"
              onClick={() => setPendingAction(null)}
              className="px-2.5 py-1 text-[11px] border border-slate-700 text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Voice Notice Strip */}
      {voiceNotice && (
        <div className="mx-3 mt-2 p-2 bg-slate-900 border border-amber-500/40 text-[11px] text-amber-200 flex items-start justify-between gap-2">
          <span>{voiceNotice}</span>
          <button
            type="button"
            onClick={() => setVoiceNotice(null)}
            className="text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Section: COPILOT CHAT */}
      {section === 'chat' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto hud-scroll p-3 space-y-2.5">
            {chatLog.length === 0 && (
              <div className="bg-[#0b1625] border border-slate-800 p-3 space-y-2 text-xs">
                <div className="font-display text-[11px] text-cyan-200">
                  MULTILINGUAL COMMAND &amp; FIELD COPILOT
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Ask in any of the 22 official Indian languages or English. ANIS reads verified district telemetry and executes safe HUD commands.
                </p>
                <div className="space-y-1.5 pt-1">
                  {[
                    `Why is ${snapshot?.district.name ?? 'this district'} risk score at ${snapshot?.risk.overallRiskScore.toFixed(1) ?? '--'}?`,
                    'Show Biswanath and explain flood exposure',
                    'অসমীয়াত বৰ্তমান বানপানীৰ সতৰ্কতা জনাওক',
                    'हिन्दी में भूस्खलन व बाढ़ सावधानी बताएं',
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => handleSend(prompt)}
                      className="block w-full text-left px-2.5 py-1.5 text-[11px] bg-[#030712] border border-slate-800 hover:border-cyan-400/50 text-slate-300 cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {chatLog.map((entry) => (
              <div
                key={entry.id}
                className={`p-2.5 border text-xs space-y-1.5 ${
                  entry.role === 'user'
                    ? 'bg-cyan-950/30 border-cyan-500/35 text-cyan-100 ml-4'
                    : 'bg-[#0b1625] border-slate-800 text-slate-200 mr-2'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[10px] font-telemetry text-slate-400">
                  <span>
                    {entry.role === 'user'
                      ? 'OPERATOR'
                      : `ANIS · ${entry.languageLabel ?? 'English'}`}
                  </span>
                  {entry.role === 'anis' && (
                    <button
                      type="button"
                      onClick={() =>
                        anisState === 'SPEAKING'
                          ? handleStopSpeech()
                          : void speakText(entry.text, entry.bcp47, entry.languageCode)
                      }
                      className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 cursor-pointer"
                    >
                      {anisState === 'SPEAKING' ? (
                        <>
                          <VolumeX className="w-3 h-3" /> Stop
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3 h-3" /> Read
                        </>
                      )}
                    </button>
                  )}
                </div>

                <p className="leading-relaxed whitespace-pre-wrap">{entry.text}</p>

                {entry.modeLabel && (
                  <div className="text-[10px] font-telemetry text-slate-400">
                    {entry.modeLabel}
                  </div>
                )}

                {entry.actions && entry.actions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {entry.actions.map((act, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() =>
                          act.requiresConfirmation
                            ? setPendingAction(act)
                            : onExecuteAction(act)
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-telemetry bg-cyan-500/15 border border-cyan-400/45 text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
                      >
                        <ChevronRight className="w-3 h-3" />
                        <span>{act.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Voice + Input Footer */}
          <div className="p-2.5 border-t border-slate-800 bg-[#0b1625] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-telemetry text-slate-400">
              <span>
                Voice ({activeBcp47}):{' '}
                <strong className={appContext.isOnline || nativeVoiceInstalled ? 'text-emerald-300' : 'text-amber-300'}>
                  {appContext.isOnline
                    ? 'Neural 22+1 Online Ready'
                    : nativeVoiceInstalled
                      ? 'Offline Native Ready'
                      : 'Offline Text-Only'}
                </strong>
              </span>
              <div className="flex items-center gap-2">
                {anisState === 'SPEAKING' && (
                  <>
                    <button
                      type="button"
                      onClick={pauseSpeaking}
                      className="text-amber-300 hover:underline cursor-pointer"
                    >
                      Pause
                    </button>
                    <button
                      type="button"
                      onClick={resumeSpeaking}
                      className="text-emerald-300 hover:underline cursor-pointer"
                    >
                      Resume
                    </button>
                    <button
                      type="button"
                      onClick={handleStopSpeech}
                      className="text-rose-300 hover:underline cursor-pointer"
                    >
                      Stop
                    </button>
                  </>
                )}
                <select
                  aria-label="ANIS Neural Voice"
                  value={voiceId}
                  onChange={(e) => setVoiceId(e.target.value as 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr')}
                  className="bg-[#030712] border border-slate-700 px-1 py-0.5 text-[10px] text-slate-200"
                >
                  <option value="Kore">Kore</option>
                  <option value="Puck">Puck</option>
                  <option value="Charon">Charon</option>
                  <option value="Fenrir">Fenrir</option>
                  <option value="Zephyr">Zephyr</option>
                </select>
                <select
                  aria-label="Voice Speed"
                  value={voiceRate}
                  onChange={(e) => setVoiceRate(Number(e.target.value))}
                  className="bg-[#030712] border border-slate-700 px-1 py-0.5 text-[10px] text-slate-200"
                >
                  <option value={0.85}>0.85x</option>
                  <option value={1}>1.0x</option>
                  <option value={1.15}>1.15x</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 text-[10px] font-telemetry text-slate-300">
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={continuousVoice}
                  onChange={(e) => setContinuousVoice(e.target.checked)}
                />
                <span>Continuous Turn-Taking</span>
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={textOnlyMode}
                  onChange={(e) => setTextOnlyMode(e.target.checked)}
                />
                <span>Text-Only Mode</span>
              </label>
              <label className="inline-flex items-center gap-1">
                <span>Vol</span>
                <input
                  type="range"
                  min={0.2}
                  max={1}
                  step={0.1}
                  value={voiceVolume}
                  onChange={(e) => setVoiceVolume(Number(e.target.value))}
                  className="w-12"
                />
              </label>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
              className="flex items-center gap-1.5"
            >
              <button
                type="button"
                onClick={handleToggleMic}
                title="Push-to-Talk Voice Command"
                aria-label="Push to talk"
                className={`p-2 border cursor-pointer ${
                  anisState === 'LISTENING'
                    ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                    : 'bg-[#030712] border-slate-700 text-slate-300 hover:border-cyan-400/50'
                }`}
              >
                {anisState === 'LISTENING' ? (
                  <MicOff className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>

              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="Ask ANIS or give a command..."
                maxLength={800}
                className="flex-1 bg-[#030712] border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 focus-visible:outline-2 focus-visible:outline-cyan-400"
              />

              <button
                type="submit"
                disabled={!inputText.trim() || anisState === 'UNDERSTANDING' || anisState === 'ANALYSING'}
                aria-label="Send message to ANIS"
                className="p-2 bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 hover:bg-cyan-500/30 disabled:opacity-40 cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Section: PROACTIVE BRIEFINGS */}
      {section === 'briefings' && (
        <div className="flex-1 overflow-y-auto hud-scroll p-3 space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-1.5">
            {BRIEFING_OPTIONS.map((b) => (
              <button
                key={b.type}
                type="button"
                onClick={() => void handleFetchBriefing(b.type)}
                disabled={briefingBusy}
                className={`px-2 py-1.5 text-[11px] font-telemetry border text-left cursor-pointer ${
                  briefingType === b.type && briefing
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                    : 'bg-[#0b1625] border-slate-800 text-slate-300 hover:border-cyan-500/40'
                }`}
              >
                {b.label}
              </button>
            ))}
          </div>

          {!briefing && !briefingBusy && (
            <div className="p-3 bg-[#0b1625] border border-slate-800 text-[11px] text-slate-300 space-y-2">
              <p>Select any proactive briefing mode above to generate a live summary in your chosen Indian language.</p>
              <button
                type="button"
                onClick={() => void handleFetchBriefing('MORNING')}
                className="px-3 py-1.5 bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-xs cursor-pointer"
              >
                Generate Briefing Now
              </button>
            </div>
          )}

          {briefingBusy && (
            <div className="p-3 bg-[#0b1625] border border-cyan-500/30 text-[11px] font-telemetry text-cyan-300">
              Compiling district telemetry and briefing...
            </div>
          )}

          {briefing && !briefingBusy && (
            <div className="p-3 bg-[#0b1625] border border-cyan-500/25 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[10px] font-telemetry text-slate-400">
                <span>{briefing.type} · {briefing.mode}</span>
                <span>{formatIstTime(briefing.generatedAtUtc)}</span>
              </div>
              <div className="text-xs font-display text-cyan-200">{briefing.headline}</div>
              <p className="text-xs text-slate-200 leading-relaxed">{briefing.summary}</p>
              <div className="pt-1 border-t border-slate-800 space-y-1">
                {briefing.recommendations.map((rec, i) => (
                  <div key={i} className="text-[11px] text-slate-300">
                    • {rec}
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    anisState === 'SPEAKING'
                      ? handleStopSpeech()
                      : void speakText(
                          briefing.summary,
                          ALL_LANGUAGES.find((l) => l.code === briefing.language)?.bcp47 ?? activeBcp47,
                          briefing.language,
                        )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] bg-cyan-500/15 border border-cyan-400/40 text-cyan-200 cursor-pointer"
                >
                  {anisState === 'SPEAKING' ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  <span>{anisState === 'SPEAKING' ? 'Stop Audio' : 'Read Briefing'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Section: AUTONOMOUS CHANGE MONITOR */}
      {section === 'monitor' && (
        <div className="flex-1 overflow-y-auto hud-scroll p-3 space-y-2.5 text-xs">
          <div className="p-2.5 bg-[#0b1625] border border-slate-800 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-display text-[11px] text-cyan-200 flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5" />
                  <span>AUTONOMOUS CHANGE MONITOR</span>
                </div>
                <div className="text-[10px] font-telemetry text-slate-400">
                  Last scan:{' '}
                  {monitorStatus?.lastScanUtc ? formatIstTime(monitorStatus.lastScanUtc) : 'Pending'} ·{' '}
                  Cooldown: {monitorStatus?.cooldownMinutes ?? 15} min
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleRunScan()}
                disabled={scanBusy}
                className="px-2.5 py-1 text-[11px] font-telemetry bg-cyan-500/20 border border-cyan-400/45 text-cyan-200 cursor-pointer disabled:opacity-50"
              >
                {scanBusy ? 'Scanning...' : 'Scan 13 Districts'}
              </button>
            </div>

            <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[10px] font-telemetry text-slate-300">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(monitorStatus?.quietHoursEnabled)}
                  onChange={(e) => {
                    void apiClient
                      .updateMonitorConfig({ quietHoursEnabled: e.target.checked })
                      .then((res) => setMonitorStatus(res));
                  }}
                />
                <span>Quiet Hours (22:00–06:00 IST)</span>
              </label>
              <label className="inline-flex items-center gap-1">
                <span>Interval</span>
                <select
                  value={Math.round((monitorStatus?.intervalMs ?? 300000) / 60000)}
                  onChange={(e) => {
                    void apiClient
                      .updateMonitorConfig({ intervalMinutes: Number(e.target.value) })
                      .then((res) => setMonitorStatus(res));
                  }}
                  className="bg-[#030712] border border-slate-700 px-1 py-0.5 text-[10px] text-slate-200"
                >
                  <option value={1}>1 min</option>
                  <option value={5}>5 min</option>
                  <option value={15}>15 min</option>
                  <option value={30}>30 min</option>
                </select>
              </label>
            </div>
          </div>

          {monitorEvents.length === 0 ? (
            <div className="p-3 bg-[#0b1625] border border-slate-800 text-[11px] text-slate-400">
              No threshold jumps or rainfall surges detected since baseline scan. Click &quot;Scan 13 Districts&quot; to run a live regional check.
            </div>
          ) : (
            monitorEvents.map((ev) => {
              const st = getAlertStyle(ev.severity);
              return (
                <div key={ev.id} className="p-2.5 bg-[#0b1625] border border-slate-800 space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-telemetry">
                    <span className={st.text}>
                      {st.glyph} {ev.severity} · {ev.districtName}
                    </span>
                    <span className="text-slate-400">{formatIstTime(ev.createdAtUtc)}</span>
                  </div>
                  <p className="text-[11px] text-slate-200">{ev.summary}</p>
                  <div className="flex items-center justify-between text-[10px] font-telemetry text-slate-400 pt-0.5">
                    <span>Type: {ev.eventType}</span>
                    {ev.acknowledged ? (
                      <span className="text-emerald-400">Acknowledged</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          apiClient.acknowledgeAnisEvent(ev.id).then(() => {
                            setMonitorEvents((prev) =>
                              prev.map((x) => (x.id === ev.id ? { ...x, acknowledged: true } : x)),
                            );
                          }).catch(() => undefined);
                        }}
                        className="text-cyan-300 hover:underline cursor-pointer"
                      >
                        Acknowledge
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Section: TRANSPARENT PREFERENCES & LOCAL MEMORY */}
      {section === 'prefs' && (
        <div className="flex-1 overflow-y-auto hud-scroll p-3 space-y-3 text-xs">
          <div className="p-3 bg-[#0b1625] border border-slate-800 space-y-2.5">
            <div className="flex items-center gap-1.5 font-display text-[11px] text-cyan-200">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>TRANSPARENT LOCAL MEMORY &amp; PRIVACY</span>
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              ANIS stores only non-personal interface preferences (language, tone, recent districts) locally in your browser if enabled below. No personal identity or audio recordings are uploaded or retained.
            </p>

            <label className="flex items-center justify-between gap-2 py-1 border-t border-slate-800 cursor-pointer">
              <span className="text-[11px] text-slate-200">Remember language &amp; tone locally</span>
              <input
                type="checkbox"
                checked={userPrefs.rememberPreferencesLocally}
                onChange={(e) =>
                  onUpdatePrefs({ rememberPreferencesLocally: e.target.checked })
                }
              />
            </label>

            <label className="flex items-center justify-between gap-2 py-1 border-t border-slate-800 cursor-pointer">
              <span className="text-[11px] text-slate-200">Simplified Citizen Community Mode</span>
              <input
                type="checkbox"
                checked={userPrefs.simpleCommunityMode}
                onChange={(e) =>
                  onUpdatePrefs({ simpleCommunityMode: e.target.checked })
                }
              />
            </label>

            <label className="flex items-center justify-between gap-2 py-1 border-t border-slate-800 cursor-pointer">
              <span className="text-[11px] text-slate-200">Show Quick Morning Brief Banner on Load</span>
              <input
                type="checkbox"
                checked={userPrefs.startupBriefEnabled}
                onChange={(e) =>
                  onUpdatePrefs({ startupBriefEnabled: e.target.checked })
                }
              />
            </label>

            <div className="pt-2 border-t border-slate-800 space-y-1 text-[10px] font-telemetry text-slate-400">
              <div>Active Language: {userPrefs.language} · Tone: {userPrefs.toneStyle}</div>
              <div>Recent Districts: {userPrefs.recentDistrictIds.join(', ') || 'None'}</div>
            </div>

            <button
              type="button"
              onClick={onClearPrefs}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-telemetry bg-rose-950/30 border border-rose-500/40 text-rose-200 hover:bg-rose-900/40 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Saved Preferences</span>
            </button>
          </div>
        </div>
      )}
    </aside>
  );
};
