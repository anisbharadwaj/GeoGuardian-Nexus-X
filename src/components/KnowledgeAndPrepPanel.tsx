import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckSquare,
  Compass,
  Copy,
  Globe2,
  Loader2,
  MessageSquarePlus,
  Play,
  Search,
  Square,
  Volume2,
} from 'lucide-react';
import { EIGHTH_SCHEDULE_LANGUAGES } from '../../shared/languages.ts';
import type {
  DistrictSnapshot,
  EmergencyPhrasebookLanguage,
  IndianLanguageCode,
  KnowledgeArticle,
  LanguageCapabilityItem,
} from '../../shared/types.ts';
import { apiClient } from '../services/apiClient.ts';
import { speakWithVoiceCoreX, stopSpeaking } from '../services/voiceService.ts';
import { getAlertStyle } from '../utils/riskStyles.ts';

interface KnowledgeAndPrepPanelProps {
  snapshot: DistrictSnapshot | null;
  activeLanguage: IndianLanguageCode;
  simpleCommunityMode: boolean;
  onToggleSimpleMode: () => void;
  onChangeLanguage: (lang: IndianLanguageCode) => void;
  offlineOnly?: boolean;
}

const CHECKLIST_STORAGE_KEY = 'geoguardian_prep_checklist_v2';

const DEFAULT_CHECKLIST = [
  { id: 'docs', label: 'Seal Aadhaar, ration card, bank passbook, and medical records in waterproof pouch', checked: false },
  { id: 'water', label: 'Store 3-day safe drinking water + ORS packets + water purification tablets', checked: false },
  { id: 'power', label: 'Charge mobile power banks and test battery torch / emergency whistle', checked: false },
  { id: 'evac', label: 'Identify nearest designated flood relief school or elevated safe ridge route', checked: false },
  { id: 'contacts', label: 'Save ERSS (112), ASDMA (1070), DDMA (1077), and Ambulance (108) on speed dial', checked: false },
  { id: 'livestock', label: 'Plan early high-ground relocation for livestock and agricultural tools', checked: false },
];

export const KnowledgeAndPrepPanel: React.FC<KnowledgeAndPrepPanelProps> = ({
  snapshot,
  activeLanguage,
  simpleCommunityMode,
  onToggleSimpleMode,
  onChangeLanguage,
  offlineOnly = false,
}) => {
  const [articles, setArticles] = useState<KnowledgeArticle[]>([]);
  const [searchQ, setSearchQ] = useState('');
  const [category, setCategory] = useState('ALL');
  const [capabilities, setCapabilities] = useState<LanguageCapabilityItem[]>([]);
  const [capDisclosure, setCapDisclosure] = useState('');

  const [phrasebook, setPhrasebook] = useState<EmergencyPhrasebookLanguage[]>([]);
  const [phraseLangFilter, setPhraseLangFilter] = useState<IndianLanguageCode>(activeLanguage);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [voiceBusyKey, setVoiceBusyKey] = useState<string | null>(null);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);

  // Flood depth & safe elevation estimator inputs
  const [plinthAboveGroundM, setPlinthAboveGroundM] = useState(1.2);
  const [assumedWaterRiseM, setAssumedWaterRiseM] = useState(1.8);

  const [checklist, setChecklist] = useState<typeof DEFAULT_CHECKLIST>(() => {
    if (typeof window === 'undefined') return DEFAULT_CHECKLIST;
    try {
      const saved = window.localStorage.getItem(CHECKLIST_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as typeof DEFAULT_CHECKLIST) : DEFAULT_CHECKLIST;
    } catch {
      return DEFAULT_CHECKLIST;
    }
  });

  const [fbLang, setFbLang] = useState<string>(activeLanguage === 'en' ? 'as' : activeLanguage);
  const [fbOriginal, setFbOriginal] = useState('');
  const [fbSuggested, setFbSuggested] = useState('');
  const [fbStatus, setFbStatus] = useState<string | null>(null);

  useEffect(() => {
    setPhraseLangFilter(activeLanguage);
  }, [activeLanguage]);

  useEffect(() => {
    apiClient
      .searchKnowledge(searchQ, category)
      .then((res) => setArticles(res.articles))
      .catch(() => undefined);
  }, [searchQ, category]);

  useEffect(() => {
    apiClient
      .getLanguageCapabilities()
      .then((res) => {
        setCapabilities(res.capabilities);
        setCapDisclosure(res.disclosure);
      })
      .catch(() => undefined);
    apiClient
      .getVoicePhrasebook()
      .then((res) => setPhrasebook(res.languages))
      .catch(() => undefined);
  }, []);

  const toggleCheck = (id: string) => {
    setChecklist((prev) => {
      const next = prev.map((item) =>
        item.id === id ? { ...item, checked: !item.checked } : item,
      );
      try {
        window.localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbOriginal.trim() || !fbSuggested.trim()) return;
    try {
      await apiClient.submitLanguageFeedback({
        languageCode: fbLang,
        originalText: fbOriginal,
        suggestedCorrection: fbSuggested,
        contextArea: 'citizen-advisory',
      });
      setFbOriginal('');
      setFbSuggested('');
      setFbStatus('Thank you — native translation correction saved to local audit table.');
    } catch (err) {
      setFbStatus(`Unable to save feedback: ${(err as Error).message}`);
    }
  };

  const handleSpeakText = async (
    key: string,
    text: string,
    langCode: IndianLanguageCode,
    bcp47: string,
  ) => {
    if (playingKey === key || voiceBusyKey === key) {
      stopSpeaking();
      setPlayingKey(null);
      setVoiceBusyKey(null);
      return;
    }
    setVoiceFeedback(null);
    setVoiceBusyKey(key);
    const outcome = await speakWithVoiceCoreX({
      text,
      languageCode: langCode,
      bcp47,
      offlineOnly,
      onSynthesizing: () => setVoiceBusyKey(key),
      onStart: () => {
        setVoiceBusyKey(null);
        setPlayingKey(key);
      },
      onEnd: () => {
        setVoiceBusyKey(null);
        setPlayingKey(null);
      },
      onError: (reason) => {
        setVoiceBusyKey(null);
        setPlayingKey(null);
        setVoiceFeedback(reason);
      },
    });
    if (!outcome.started) {
      setVoiceBusyKey(null);
      setPlayingKey(null);
      if (outcome.errorDetail) setVoiceFeedback(outcome.errorDetail);
    }
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId((cur) => (cur === key ? null : cur)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const activeSpec = EIGHTH_SCHEDULE_LANGUAGES.find((l) => l.code === activeLanguage);
  const activeBcp47 = activeSpec?.bcp47 ?? 'en-IN';
  const riskStyle = snapshot ? getAlertStyle(snapshot.risk.alertLevel) : null;
  const completedCount = checklist.filter((c) => c.checked).length;

  const advisoryText = useMemo(() => {
    if (!snapshot) return '';
    return activeSpec
      ? activeSpec.offlineFallbackTemplate
          .replace('{district}', snapshot.district.name)
          .replace('{score}', snapshot.risk.overallRiskScore.toFixed(1))
          .replace('{level}', snapshot.risk.alertLevel)
          .replace('{rain}', snapshot.weather.rain24hMm.toFixed(1))
      : `${snapshot.district.name} currently registers ${snapshot.risk.alertLevel} advisory risk (${snapshot.risk.overallRiskScore.toFixed(1)}/100) with ${snapshot.weather.rain24hMm.toFixed(1)} mm rainfall over 24 hours.`;
  }, [snapshot, activeSpec]);

  const activePhraseEntry = phrasebook.find((p) => p.code === phraseLangFilter) ?? phrasebook[0] ?? null;

  // Decision-support freeboard estimator
  const netFreeboardM = plinthAboveGroundM - assumedWaterRiseM;
  const elevationBand =
    netFreeboardM >= 0.6
      ? { label: 'ELEVATED FREEBOARD', color: 'text-emerald-300 border-emerald-500/40 bg-emerald-950/30' }
      : netFreeboardM >= 0
        ? { label: 'MARGINAL CLEARANCE — MONITOR', color: 'text-amber-300 border-amber-500/40 bg-amber-950/30' }
        : { label: 'ESTIMATED INUNDATION EXPOSURE', color: 'text-rose-300 border-rose-500/40 bg-rose-950/30' };

  const copyableAlertCard = snapshot
    ? [
        `[GEOGUARDIAN DECISION-SUPPORT ALERT CARD]`,
        `District: ${snapshot.district.name} (${snapshot.district.basin} Basin)`,
        `Risk Index: ${snapshot.risk.overallRiskScore.toFixed(1)}/100 (${snapshot.risk.alertLevel})`,
        `24h Rain: ${snapshot.weather.rain24hMm.toFixed(1)} mm · Elevation: ${snapshot.terrain.elevationM} m`,
        `Advisory (${activeLanguage.toUpperCase()}): ${advisoryText}`,
        activeSpec ? `Tip: ${activeSpec.preparednessTip}` : '',
        `Emergency Helplines: ERSS 112 · ASDMA 1070 · DDMA 1077 · Ambulance 108`,
        `Disclaimer: Decision-support tool — always follow official ASDMA/IMD/CWC directives.`,
      ]
        .filter(Boolean)
        .join('\n')
    : '';

  return (
    <div className="h-full overflow-y-auto hud-scroll space-y-3 pr-1">
      {/* Citizen Simplified Portal Banner */}
      <section className="hud-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-sm font-bold text-cyan-200 flex items-center gap-2">
            <BookOpen className="w-4 h-4" />
            <span>ANIS KNOWLEDGE CENTRE, PREPAREDNESS &amp; 22-LANGUAGE VOICE MATRIX</span>
          </h2>
          <p className="text-xs text-slate-400">
            Verified NDMA/ASDMA safety guides, 22-language neural voice phrasebook, flood depth freeboard estimator, and full language readiness controls.
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleSimpleMode}
          className={`px-3 py-1.5 text-xs font-telemetry border cursor-pointer ${
            simpleCommunityMode
              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
              : 'bg-[#0b1625] border-slate-700 text-slate-300 hover:border-cyan-400/50'
          }`}
        >
          {simpleCommunityMode ? 'Citizen Simple View: ON' : 'Citizen Simple View: OFF'}
        </button>
      </section>

      {voiceFeedback && (
        <div className="px-3 py-2 bg-amber-950/35 border border-amber-500/40 text-xs font-telemetry text-amber-200 flex items-center justify-between gap-2">
          <span>{voiceFeedback}</span>
          <button
            type="button"
            onClick={() => setVoiceFeedback(null)}
            className="underline cursor-pointer text-[11px]"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Community Advisory Card + Flood Depth & Safe Elevation Estimator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {snapshot && (
          <section className="lg:col-span-7 hud-panel p-4 space-y-2.5 border-cyan-500/35">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-display text-cyan-200">
                COMMUNITY ADVISORY CARD — {snapshot.district.name.toUpperCase()}
              </div>
              {riskStyle && (
                <span className={`text-xs font-telemetry ${riskStyle.text}`}>
                  {riskStyle.glyph} {snapshot.risk.alertLevel} ({snapshot.risk.overallRiskScore.toFixed(1)}/100)
                </span>
              )}
            </div>
            <p className="text-sm text-slate-100 leading-relaxed">{advisoryText}</p>
            {activeSpec && (
              <p className="text-xs text-cyan-200/90">{activeSpec.preparednessTip}</p>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  void handleSpeakText(
                    `card-${activeLanguage}`,
                    `${advisoryText} ${activeSpec?.preparednessTip ?? ''}`,
                    activeLanguage,
                    activeBcp47,
                  )
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-telemetry border cursor-pointer ${
                  playingKey === `card-${activeLanguage}`
                    ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                    : 'bg-cyan-500/20 border-cyan-400/50 text-cyan-100 hover:bg-cyan-500/30'
                }`}
              >
                {voiceBusyKey === `card-${activeLanguage}` ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : playingKey === `card-${activeLanguage}` ? (
                  <Square className="w-3.5 h-3.5" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
                <span>
                  {voiceBusyKey === `card-${activeLanguage}`
                    ? 'Synthesizing...'
                    : playingKey === `card-${activeLanguage}`
                      ? 'Stop Audio'
                      : `Listen (${activeBcp47})`}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyText('alert-card', copyableAlertCard)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-telemetry bg-[#0b1625] border border-slate-700 text-slate-200 hover:border-cyan-400/50 cursor-pointer"
              >
                {copiedId === 'alert-card' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedId === 'alert-card' ? 'Alert Card Copied' : 'Copy Alert Card'}</span>
              </button>
            </div>
          </section>
        )}

        {/* Flood Depth & Local Freeboard Estimator */}
        <section className={`${snapshot ? 'lg:col-span-5' : 'lg:col-span-12'} hud-panel p-4 space-y-2.5`}>
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-display text-cyan-200 flex items-center gap-1.5">
              <Compass className="w-4 h-4 text-cyan-400" />
              <span>FLOOD DEPTH &amp; SAFE ELEVATION ESTIMATOR</span>
            </div>
            {snapshot && (
              <span className="text-[10px] font-telemetry text-slate-400">
                DEM {snapshot.terrain.elevationM} m · River {snapshot.district.riverProximityKm} km
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 text-[11px] font-telemetry">
            <label className="space-y-1 text-slate-300">
              <span>Floor Height Above Ground: {plinthAboveGroundM.toFixed(1)} m</span>
              <input
                type="range"
                min={0.2}
                max={4.5}
                step={0.1}
                value={plinthAboveGroundM}
                onChange={(e) => setPlinthAboveGroundM(Number(e.target.value))}
                className="w-full"
              />
            </label>
            <label className="space-y-1 text-slate-300">
              <span>Local Water Rise Scenario: {assumedWaterRiseM.toFixed(1)} m</span>
              <input
                type="range"
                min={0.2}
                max={5.0}
                step={0.1}
                value={assumedWaterRiseM}
                onChange={(e) => setAssumedWaterRiseM(Number(e.target.value))}
                className="w-full"
              />
            </label>
          </div>

          <div className={`p-2.5 border text-xs font-telemetry space-y-1 ${elevationBand.color}`}>
            <div className="flex items-center justify-between">
              <span>{elevationBand.label}</span>
              <span>
                Margin: {netFreeboardM >= 0 ? '+' : ''}
                {netFreeboardM.toFixed(1)} m
              </span>
            </div>
            <p className="font-sans text-[11px] text-slate-200">
              {netFreeboardM >= 0.6
                ? 'Plinth maintains >= 0.6 m clearance above scenario flood level. Keep drainage clear and monitor updates.'
                : netFreeboardM >= 0
                  ? 'Clearance is narrow (< 0.6 m). Pre-stage valuables, documents, and drinking water on raised racks/upper floors.'
                  : `Scenario water level exceeds ground-floor plinth by ${Math.abs(netFreeboardM).toFixed(1)} m. Prepare early relocation to elevated shelter (ERSS 112 / ASDMA 1070).`}
            </p>
          </div>
          <div className="text-[10px] font-telemetry text-slate-400">
            Local household scenario estimator only; verify official CWC gauge warnings before travel.
          </div>
        </section>
      </div>

      {/* 22-Language Instant Emergency Phrasebook */}
      <section className="hud-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-display text-cyan-200 flex items-center gap-1.5">
              <Volume2 className="w-4 h-4 text-cyan-400" />
              <span>22-LANGUAGE INSTANT EMERGENCY VOICE PHRASEBOOK</span>
            </div>
            <p className="text-[11px] text-slate-400">
              One-click spoken emergency alerts and copyable messages across all 22 Eighth Schedule languages + English.
            </p>
          </div>

          <select
            aria-label="Select Phrasebook Language"
            value={phraseLangFilter}
            onChange={(e) => {
              const code = e.target.value as IndianLanguageCode;
              setPhraseLangFilter(code);
              onChangeLanguage(code);
            }}
            className="bg-[#030712] border border-cyan-500/40 px-2.5 py-1.5 text-xs text-slate-100 font-telemetry"
          >
            {phrasebook.map((item) => (
              <option key={item.code} value={item.code}>
                {item.englishName} ({item.nativeName}) [{item.code}]
              </option>
            ))}
          </select>
        </div>

        {activePhraseEntry && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {activePhraseEntry.phrases.map((phrase) => {
              const pKey = `phrase-${activePhraseEntry.code}-${phrase.id}`;
              const isBusy = voiceBusyKey === pKey;
              const isPlay = playingKey === pKey;
              return (
                <div
                  key={phrase.id}
                  className="bg-[#0b1625] border border-slate-800 p-3 flex flex-col justify-between gap-2"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-[10px] font-telemetry text-cyan-300">
                      <span>{phrase.title}</span>
                      <span>{activePhraseEntry.bcp47}</span>
                    </div>
                    <p className="text-xs text-slate-100 mt-1 leading-relaxed">{phrase.text}</p>
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        void handleSpeakText(
                          pKey,
                          phrase.text,
                          activePhraseEntry.code,
                          activePhraseEntry.bcp47,
                        )
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-telemetry border cursor-pointer ${
                        isPlay
                          ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                          : 'bg-cyan-500/15 border-cyan-400/45 text-cyan-200 hover:bg-cyan-500/25'
                      }`}
                    >
                      {isBusy ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : isPlay ? (
                        <Square className="w-3 h-3" />
                      ) : (
                        <Play className="w-3 h-3" />
                      )}
                      <span>{isBusy ? 'Synthesizing...' : isPlay ? 'Stop' : 'Speak'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleCopyText(pKey, phrase.text)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-telemetry bg-[#030712] border border-slate-700 text-slate-300 hover:border-cyan-400/40 cursor-pointer"
                    >
                      {copiedId === pKey ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedId === pKey ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Left: Searchable Knowledge Encyclopedia */}
        <section className="lg:col-span-7 hud-panel p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-display text-cyan-200">VERIFIED DISASTER KNOWLEDGE BASE</div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Search flood, landslide, aid..."
                  className="bg-[#030712] border border-slate-700 pl-7 pr-2 py-1 text-xs text-slate-100"
                />
              </div>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="bg-[#030712] border border-slate-700 px-2 py-1 text-xs text-slate-200 font-telemetry"
              >
                <option value="ALL">All Topics</option>
                <option value="FLOOD">Flood</option>
                <option value="LANDSLIDE">Landslide</option>
                <option value="WARNING_SIGNS">Warning Reading</option>
                <option value="SEVERE_WEATHER">Squall &amp; Lightning</option>
                <option value="FIRST_AID">First Aid &amp; Hygiene</option>
                <option value="GLOSSARY">Glossary</option>
              </select>
            </div>
          </div>

          <div className="space-y-2.5 max-h-[420px] overflow-y-auto hud-scroll pr-1">
            {articles.map((art) => (
              <div key={art.id} className="bg-[#0b1625] border border-slate-800 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-cyan-200">{art.title}</span>
                  <span className="text-[10px] font-telemetry text-slate-400">{art.category}</span>
                </div>
                <p className="text-xs text-slate-300">{art.summary}</p>
                <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-300">
                  {art.keyPoints.map((pt, idx) => (
                    <li key={idx}>{pt}</li>
                  ))}
                </ul>
                <div className="text-[10px] font-telemetry text-slate-400 pt-0.5">
                  Source: {art.sourceAttribution}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Right: Family Preparedness Checklist */}
        <section className="lg:col-span-5 hud-panel p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-xs font-display text-cyan-200 flex items-center gap-1.5">
              <CheckSquare className="w-4 h-4" />
              <span>HOUSEHOLD PREPAREDNESS CHECKLIST</span>
            </div>
            <span className="text-xs font-telemetry text-emerald-300">
              {completedCount}/{checklist.length} Ready
            </span>
          </div>

          <div className="space-y-2">
            {checklist.map((item) => (
              <label
                key={item.id}
                className="flex items-start gap-2.5 p-2.5 bg-[#0b1625] border border-slate-800 hover:border-cyan-500/35 cursor-pointer text-xs"
              >
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={() => toggleCheck(item.id)}
                  className="mt-0.5"
                />
                <span className={item.checked ? 'line-through text-slate-400' : 'text-slate-200'}>
                  {item.label}
                </span>
              </label>
            ))}
          </div>
        </section>
      </div>

      {/* 22 Eighth Schedule Language Capability Matrix & Feedback */}
      <section className="hud-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-display text-cyan-200 flex items-center gap-1.5">
            <Globe2 className="w-4 h-4" />
            <span>22 EIGHTH SCHEDULE INDIAN LANGUAGES + ENGLISH — ACTIVE VOICE MATRIX</span>
          </div>
          <span className="text-[11px] text-slate-400">{capDisclosure}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2">
          {capabilities.map((cap) => {
            const mKey = `matrix-${cap.code}`;
            const isBusy = voiceBusyKey === mKey;
            const isPlay = playingKey === mKey;
            const spec = EIGHTH_SCHEDULE_LANGUAGES.find((l) => l.code === cap.code);
            const sampleText =
              spec?.preparednessTip ??
              `GeoGuardian Assam flood monitoring advisory active in ${cap.englishName}.`;

            return (
              <div
                key={cap.code}
                onClick={() => onChangeLanguage(cap.code)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onChangeLanguage(cap.code);
                  }
                }}
                className={`text-left p-2.5 border transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                  activeLanguage === cap.code
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                    : 'bg-[#0b1625] border-slate-800 text-slate-300 hover:border-cyan-500/40'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-medium">{cap.englishName}</span>
                    <span className="text-[10px] font-telemetry text-slate-400">{cap.bcp47}</span>
                  </div>
                  <div className="text-sm text-cyan-200 mt-0.5">{cap.nativeName}</div>
                  <div className="text-[10px] font-telemetry mt-1 text-slate-400">
                    {cap.script} ·{' '}
                    <span
                      className={
                        cap.supportStatus === 'FULLY_TESTED'
                          ? 'text-emerald-300'
                          : cap.supportStatus === 'PARTIALLY_TESTED'
                            ? 'text-amber-300'
                            : 'text-slate-300'
                      }
                    >
                      {cap.supportStatus}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/70">
                  <span className="text-[10px] font-telemetry text-slate-400">
                    {activeLanguage === cap.code ? 'ACTIVE' : 'Click to activate'}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleSpeakText(mKey, sampleText, cap.code, cap.bcp47);
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-telemetry border cursor-pointer ${
                      isPlay
                        ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                        : 'bg-[#030712] border-cyan-500/40 text-cyan-200 hover:bg-cyan-500/20'
                    }`}
                  >
                    {isBusy ? (
                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    ) : isPlay ? (
                      <Square className="w-2.5 h-2.5" />
                    ) : (
                      <Play className="w-2.5 h-2.5" />
                    )}
                    <span>{isBusy ? 'Synth...' : isPlay ? 'Stop' : 'Speak'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Native Speaker Correction Feedback Form */}
        <form
          onSubmit={handleSubmitFeedback}
          className="bg-[#0b1625] border border-slate-800 p-3 space-y-2.5"
        >
          <div className="text-xs font-display text-cyan-200 flex items-center gap-1.5">
            <MessageSquarePlus className="w-4 h-4" />
            <span>SUBMIT NATIVE SPEAKER TRANSLATION CORRECTION</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
            <select
              value={fbLang}
              onChange={(e) => setFbLang(e.target.value)}
              className="bg-[#030712] border border-slate-700 px-2 py-1.5 text-xs text-slate-100 font-telemetry"
            >
              {EIGHTH_SCHEDULE_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.englishName} ({l.nativeName})
                </option>
              ))}
            </select>
            <input
              type="text"
              value={fbOriginal}
              onChange={(e) => setFbOriginal(e.target.value)}
              placeholder="Original phrase displayed..."
              maxLength={400}
              className="bg-[#030712] border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
            />
            <input
              type="text"
              value={fbSuggested}
              onChange={(e) => setFbSuggested(e.target.value)}
              placeholder="Improved natural wording..."
              maxLength={400}
              className="bg-[#030712] border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100"
            />
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-telemetry bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 hover:bg-cyan-500/30 cursor-pointer"
            >
              Save Correction
            </button>
          </div>
          {fbStatus && <div className="text-[11px] font-telemetry text-emerald-300">{fbStatus}</div>}
        </form>
      </section>
    </div>
  );
};
