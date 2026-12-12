import React, { useEffect, useState } from 'react';
import { Copy, Send, Volume2, VolumeX, Check, Loader2 } from 'lucide-react';
import { EIGHTH_SCHEDULE_LANGUAGES } from '../../shared/languages.ts';
import type {
  AdvisorOutput,
  AlertRecord,
  EmergencyContact,
  IndianLanguageCode,
  LocalizedAdvisoryResponse,
  RiskAssessment,
  SupportedLanguage,
} from '../../shared/types.ts';
import { apiClient } from '../services/apiClient.ts';
import { formatIstTime, getAlertStyle } from '../utils/riskStyles.ts';
import { speakWithVoiceCoreX, stopSpeaking } from '../services/voiceService.ts';

interface IntelligenceWingProps {
  districtId: string;
  districtName: string;
  advisory: AdvisorOutput | null;
  advisoryLoading: boolean;
  activeRisk: RiskAssessment | null;
  language: SupportedLanguage;
  onChangeLanguage: (lang: SupportedLanguage) => void;
  onSendChat: (question: string) => Promise<{
    answer: string;
    mode: 'GEMINI_AI' | 'RULE_BASED_FALLBACK';
    modelUsed: string;
    sources: string[];
  }>;
  alerts: AlertRecord[];
  onAcknowledgeAlert: (id: number) => void;
  onTestTelegram: () => Promise<{ sent: boolean; status: string; detail: string }>;
  emergencyContacts: EmergencyContact[];
  offlineOnly?: boolean;
}

interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
  meta?: string;
}

const ALL_LANGUAGE_OPTIONS = [
  { code: 'en' as IndianLanguageCode, bcp47: 'en-IN', englishName: 'English', nativeName: 'English' },
  ...EIGHTH_SCHEDULE_LANGUAGES.map((l) => ({
    code: l.code as IndianLanguageCode,
    bcp47: l.bcp47,
    englishName: l.englishName,
    nativeName: l.nativeName,
  })),
];

const QUICK_PILL_LANGS: Array<{ id: IndianLanguageCode; label: string }> = [
  { id: 'en', label: 'EN' },
  { id: 'as', label: 'অসমীয়া' },
  { id: 'hi', label: 'हिन्दी' },
  { id: 'bn', label: 'বাংলা' },
];

const SUGGESTED_PROMPTS = [
  'Why is the current flood or landslide score at this level?',
  'What precautions should families near the river take today?',
  'Explain the data confidence and missing gauge limitations.',
];

export const IntelligenceWing: React.FC<IntelligenceWingProps> = ({
  districtId,
  districtName,
  advisory,
  advisoryLoading,
  activeRisk,
  language,
  onChangeLanguage,
  onSendChat,
  alerts,
  onAcknowledgeAlert,
  onTestTelegram,
  emergencyContacts,
  offlineOnly = false,
}) => {
  const [rightTab, setRightTab] = useState<'advisor' | 'alerts' | 'emergency'>('advisor');
  const [chatInput, setChatInput] = useState('');
  const [chatHistory, setChatHistory] = useState<ChatTurn[]>([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [synthesizing, setSynthesizing] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [telegramStatus, setTelegramStatus] = useState<string | null>(null);
  const [telegramBusy, setTelegramBusy] = useState(false);

  const [localizedMap, setLocalizedMap] = useState<Record<string, LocalizedAdvisoryResponse>>({});
  const [localizing, setLocalizing] = useState(false);

  const activeLangMeta = ALL_LANGUAGE_OPTIONS.find((l) => l.code === language) ?? ALL_LANGUAGE_OPTIONS[0];
  const locKey = `${districtId}:${language}`;
  const localizedEntry = localizedMap[locKey];

  useEffect(() => {
    if (language === 'en' || language === 'as' || language === 'hi') return;
    if (localizedMap[locKey] || offlineOnly) return;

    let cancelled = false;
    setLocalizing(true);
    apiClient
      .localizeAdvisory(districtId, language)
      .then((res) => {
        if (!cancelled) {
          setLocalizedMap((prev) => ({ ...prev, [locKey]: res }));
        }
      })
      .catch(() => {
        // Fallback template rendered below cleanly
      })
      .finally(() => {
        if (!cancelled) setLocalizing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [districtId, language, locKey, localizedMap, offlineOnly]);

  const fallbackSpec = EIGHTH_SCHEDULE_LANGUAGES.find((l) => l.code === language);
  const activeAdvisoryText = (() => {
    if (language === 'as' && advisory) return advisory.assamese_advisory;
    if (language === 'hi' && advisory) return advisory.hindi_advisory;
    if (language === 'en' && advisory) return advisory.english_advisory;
    if (localizedEntry?.text) return localizedEntry.text;
    if (fallbackSpec && activeRisk) {
      return (
        fallbackSpec.offlineFallbackTemplate
          .replace('{district}', districtName)
          .replace('{score}', activeRisk.overallRiskScore.toFixed(1))
          .replace('{level}', activeRisk.alertLevel)
          .replace('{rain}', '--') +
        ' ' +
        fallbackSpec.preparednessTip
      );
    }
    return advisory?.english_advisory ?? '';
  })();

  const handleSpeak = async () => {
    if (speaking || synthesizing) {
      stopSpeaking();
      setSpeaking(false);
      setSynthesizing(false);
      return;
    }
    if (!activeAdvisoryText) return;
    setVoiceNote(null);
    setSynthesizing(true);

    const outcome = await speakWithVoiceCoreX({
      text: activeAdvisoryText,
      languageCode: language,
      bcp47: activeLangMeta.bcp47,
      rate: 0.98,
      offlineOnly,
      onSynthesizing: () => {
        setSynthesizing(true);
        setVoiceNote(`Synthesizing ${activeLangMeta.englishName} neural voice...`);
      },
      onStart: () => {
        setSynthesizing(false);
        setSpeaking(true);
      },
      onEnd: () => {
        setSynthesizing(false);
        setSpeaking(false);
      },
      onError: (reason) => {
        setSynthesizing(false);
        setSpeaking(false);
        setVoiceNote(reason);
      },
    });

    setSynthesizing(false);
    if (!outcome.started) {
      setSpeaking(false);
    } else {
      setSpeaking(true);
      setVoiceNote(
        `Speaking ${activeLangMeta.englishName} via ${outcome.providerLabel} (${outcome.latencyMs} ms)`,
      );
    }
  };

  const handleCopy = async () => {
    if (!activeAdvisoryText) return;
    try {
      await navigator.clipboard.writeText(activeAdvisoryText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors in restricted frames
    }
  };

  const submitChat = async (questionText: string) => {
    const q = questionText.trim();
    if (!q || chatBusy) return;
    setChatInput('');
    setChatHistory((prev) => [...prev, { role: 'user', text: q }]);
    setChatBusy(true);
    try {
      const res = await onSendChat(q);
      setChatHistory((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.answer,
          meta: `${activeLangMeta.englishName} · ${res.mode === 'GEMINI_AI' ? 'Gemini AI' : 'Rule-Based Fallback'}`,
        },
      ]);
    } catch (err) {
      setChatHistory((prev) => [
        ...prev,
        { role: 'assistant', text: `Unable to respond: ${(err as Error).message}` },
      ]);
    } finally {
      setChatBusy(false);
    }
  };

  const handleTelegramTest = async () => {
    setTelegramBusy(true);
    setTelegramStatus(null);
    try {
      const res = await onTestTelegram();
      setTelegramStatus(`${res.status}: ${res.detail}`);
    } catch (err) {
      setTelegramStatus(`Error: ${(err as Error).message}`);
    } finally {
      setTelegramBusy(false);
    }
  };

  return (
    <aside className="hud-panel p-3.5 flex flex-col gap-3 h-full overflow-hidden">
      {/* Sub-navigation segmented buttons */}
      <div className="flex items-center gap-1 bg-[#0b1625] p-1 border border-slate-800 shrink-0">
        {(
          [
            { id: 'advisor', label: 'AI Advisor' },
            { id: 'alerts', label: `Alerts (${alerts.length})` },
            { id: 'emergency', label: 'Helplines' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setRightTab(t.id)}
            className={`flex-1 py-1.5 px-2 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
              rightTab === t.id
                ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                : 'text-slate-400 hover:text-slate-100 border border-transparent'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {rightTab === 'advisor' && (
        <div className="flex-1 flex flex-col gap-2.5 min-h-0 overflow-y-auto hud-scroll">
          {/* 22+1 Language Switcher & Action Controls */}
          <div className="space-y-1.5 shrink-0">
            <div className="flex items-center justify-between gap-1.5 flex-wrap">
              <div className="flex items-center gap-1 bg-[#0b1625] p-0.5 border border-slate-800">
                {QUICK_PILL_LANGS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => onChangeLanguage(l.id)}
                    className={`px-1.5 py-1 text-[11px] whitespace-nowrap cursor-pointer ${
                      language === l.id
                        ? 'bg-cyan-500/25 text-cyan-200 font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {l.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleSpeak}
                  disabled={!activeAdvisoryText}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-[#0b1625] border border-slate-700 text-slate-200 hover:border-cyan-400/50 cursor-pointer disabled:opacity-40 whitespace-nowrap"
                >
                  {synthesizing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300" />
                  ) : speaking ? (
                    <VolumeX className="w-3.5 h-3.5 text-rose-300" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-cyan-300" />
                  )}
                  <span>{synthesizing ? 'Synthesizing...' : speaking ? 'Stop' : 'Read Aloud'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={!activeAdvisoryText}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-[#0b1625] border border-slate-700 text-slate-200 hover:border-cyan-400/50 cursor-pointer disabled:opacity-40 whitespace-nowrap"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

            <select
              aria-label="Select any of 22 Indian languages or English"
              value={language}
              onChange={(e) => onChangeLanguage(e.target.value as IndianLanguageCode)}
              className="w-full bg-[#0b1625] border border-slate-700 px-2 py-1 text-[11px] font-telemetry text-slate-100 focus-visible:outline-2 focus-visible:outline-cyan-400"
            >
              {ALL_LANGUAGE_OPTIONS.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.englishName} · {l.nativeName} ({l.bcp47})
                </option>
              ))}
            </select>
          </div>

          {voiceNote && (
            <div className="px-2.5 py-1.5 bg-[#0b1625] border border-cyan-500/35 text-[11px] font-telemetry text-cyan-200">
              {voiceNote}
            </div>
          )}

          {/* Briefing Output */}
          <div className="bg-[#0b1625] border border-cyan-500/20 p-3 space-y-2">
            {(advisoryLoading && !advisory) || localizing ? (
              <div className="space-y-2 text-[11px] font-telemetry text-cyan-300">
                <div>Generating {activeLangMeta.englishName} intelligence briefing...</div>
              </div>
            ) : advisory ? (
              <>
                <div className="flex items-center justify-between gap-2 text-[11px] font-telemetry">
                  <span className={advisory.mode === 'GEMINI_AI' ? 'text-cyan-300' : 'text-amber-300'}>
                    {localizedEntry ? localizedEntry.mode : advisory.mode} · {activeLangMeta.englishName}
                  </span>
                  <span className="text-slate-400">Conf: {advisory.confidence}</span>
                </div>
                <p
                  className={`text-xs leading-relaxed text-slate-200 ${
                    language === 'as' ? 'font-assamese' : ''
                  }`}
                >
                  {activeAdvisoryText}
                </p>
                {activeRisk && (
                  <div className="pt-1.5 border-t border-slate-800">
                    <div className="text-[11px] font-display text-cyan-200 mb-1">
                      Recommended Precautions
                    </div>
                    <ul className="space-y-1 text-[11px] text-slate-300 list-disc pl-4">
                      {(advisory.recommended_actions.length > 0
                        ? advisory.recommended_actions
                        : activeRisk.recommendedActions
                      ).map((act, idx) => (
                        <li key={idx}>{act}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="text-[10px] font-telemetry text-slate-400 pt-1">
                  Sources: {advisory.data_sources.join(' · ')}
                </div>
              </>
            ) : (
              <div className="text-xs text-slate-400">Select a district to generate an advisory briefing.</div>
            )}
          </div>

          {/* AI Chat Terminal */}
          <div className="bg-[#0b1625] border border-slate-800 p-2.5 flex-1 flex flex-col gap-2 min-h-[190px]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-display text-cyan-200">
                Ask Disaster Intelligence ({activeLangMeta.code.toUpperCase()})
              </span>
              {chatHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => setChatHistory([])}
                  className="text-[11px] font-telemetry text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto hud-scroll space-y-2 pr-1 text-xs">
              {chatHistory.length === 0 ? (
                <div className="space-y-1.5">
                  <p className="text-[11px] text-slate-400">
                    Context locked to {districtName} ({districtId}) in {activeLangMeta.englishName}. Try a verified question:
                  </p>
                  {SUGGESTED_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => submitChat(prompt)}
                      className="block w-full text-left px-2 py-1.5 text-[11px] bg-slate-900/90 border border-slate-800 hover:border-cyan-500/40 text-slate-300 cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              ) : (
                chatHistory.map((turn, idx) => (
                  <div
                    key={idx}
                    className={`p-2 border text-xs ${
                      turn.role === 'user'
                        ? 'bg-cyan-950/30 border-cyan-500/30 text-cyan-100'
                        : 'bg-slate-900/80 border-slate-800 text-slate-200'
                    }`}
                  >
                    <div className="text-[10px] font-telemetry text-slate-400 mb-0.5">
                      {turn.role === 'user' ? 'OPERATOR' : turn.meta || 'ADVISOR'}
                    </div>
                    <p className={language === 'as' ? 'font-assamese' : ''}>{turn.text}</p>
                  </div>
                ))
              )}
              {chatBusy && (
                <div className="text-[11px] font-telemetry text-cyan-300">Analyzing verified telemetry...</div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitChat(chatInput);
              }}
              className="flex items-center gap-1.5 pt-1"
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={`Ask in ${activeLangMeta.englishName} about ${districtName}...`}
                maxLength={600}
                className="flex-1 bg-[#030712] border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 focus-visible:outline-2 focus-visible:outline-cyan-400"
              />
              <button
                type="submit"
                disabled={chatBusy || !chatInput.trim()}
                aria-label="Send question"
                className="px-2.5 py-1.5 bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 hover:bg-cyan-500/30 disabled:opacity-40 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}

      {rightTab === 'alerts' && (
        <div className="flex-1 flex flex-col gap-2.5 min-h-0 overflow-y-auto hud-scroll">
          <div className="bg-[#0b1625] border border-slate-800 p-2.5 flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-display text-cyan-200">Advisory Alert Feed</div>
              <div className="text-[11px] text-slate-400">
                Advisory notices only — not official government warnings.
              </div>
            </div>
            <button
              type="button"
              onClick={handleTelegramTest}
              disabled={telegramBusy}
              className="px-2.5 py-1 text-[11px] font-telemetry bg-cyan-500/15 border border-cyan-400/40 text-cyan-200 hover:bg-cyan-500/25 cursor-pointer whitespace-nowrap"
            >
              {telegramBusy ? 'Sending...' : 'Test Telegram'}
            </button>
          </div>

          {telegramStatus && (
            <div className="p-2 bg-slate-900 border border-cyan-500/30 text-[11px] font-telemetry text-slate-200">
              {telegramStatus}
            </div>
          )}

          <div className="space-y-2">
            {alerts.map((al) => {
              const st = getAlertStyle(al.severity);
              return (
                <div key={al.id} className="bg-[#0b1625] border border-slate-800 p-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[11px] font-telemetry ${st.text}`}>
                      {st.glyph} {al.severity} · {al.districtName}
                    </span>
                    <span className="text-[10px] font-telemetry text-slate-400">
                      {formatIstTime(al.createdAtUtc)}
                    </span>
                  </div>
                  <div className="text-xs font-medium text-slate-100">{al.title}</div>
                  <p className="text-[11px] text-slate-300">{al.message}</p>
                  <div className="flex items-center justify-between pt-1 text-[10px] font-telemetry text-slate-400">
                    <span>{al.source}</span>
                    {al.acknowledged ? (
                      <span className="text-emerald-400">Acknowledged</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onAcknowledgeAlert(al.id)}
                        className="text-cyan-300 hover:underline cursor-pointer"
                      >
                        Acknowledge
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {rightTab === 'emergency' && (
        <div className="flex-1 flex flex-col gap-2 min-h-0 overflow-y-auto hud-scroll">
          <div className="text-[11px] text-slate-400 px-1">
            Verified Assam &amp; National disaster management helplines. Verify local DDMA extensions via ASDMA portal.
          </div>
          {emergencyContacts.map((c) => (
            <div key={c.id} className="bg-[#0b1625] border border-slate-800 p-2.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-100">{c.agency}</span>
                <span className="font-telemetry text-sm font-bold text-cyan-300 whitespace-nowrap">
                  {c.number}
                </span>
              </div>
              <p className="text-[11px] text-slate-300">{c.description}</p>
              <div className="text-[10px] font-telemetry text-slate-400 flex justify-between">
                <span>Verified: {c.verifiedDate}</span>
                <a
                  href={c.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-cyan-300 hover:underline"
                >
                  Official Source
                </a>
              </div>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
};
