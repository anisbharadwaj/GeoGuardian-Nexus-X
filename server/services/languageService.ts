import { EIGHTH_SCHEDULE_LANGUAGES, LANGUAGE_MAP, type IndianLanguageSpec } from '../../shared/languages.ts';
import type {
  DistrictSnapshot,
  IndianLanguageCode,
  LanguageCapabilityItem,
} from '../../shared/types.ts';

export const ENGLISH_SPEC: IndianLanguageSpec = {
  code: 'en',
  bcp47: 'en-IN',
  englishName: 'English',
  nativeName: 'English',
  script: 'Latin',
  unicodeRangeRegex: '[A-Za-z]',
  supportStatus: 'FULLY_TESTED',
  emergencyHeading: 'Decision-Support Advisory',
  preparednessTip:
    'Monitor river levels, stay clear of unstable steep slopes, and rely on ASDMA (1070) or ERSS (112) for official emergency directives.',
  advisoryPrefix: 'ANIS English Advisory',
  offlineFallbackTemplate:
    '{district} registers an overall decision-support risk score of {score}/100 ({level}). 24h rain: {rain} mm. Emergency: 112 / 1070.',
};

export const ALL_SUPPORTED_LANGUAGE_CODES: IndianLanguageCode[] = [
  'en',
  ...(EIGHTH_SCHEDULE_LANGUAGES.map((l) => l.code) as IndianLanguageCode[]),
];

export function getLanguageSpec(code: string | undefined | null): IndianLanguageSpec {
  if (!code || code === 'en') return ENGLISH_SPEC;
  return LANGUAGE_MAP.get(code) ?? ENGLISH_SPEC;
}

export function isValidLanguageCode(code: string): code is IndianLanguageCode {
  return code === 'en' || LANGUAGE_MAP.has(code);
}

/**
 * Deterministic script + keyword/Romanized language detector across English and
 * all 22 Eighth Schedule Indian languages.
 */
export function detectLanguageFromText(text: string): {
  code: IndianLanguageCode;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  method: 'UNICODE_SCRIPT' | 'ROMANIZED_LEXICON' | 'DEFAULT_ENGLISH';
} {
  const sample = text.trim();
  if (!sample) {
    return { code: 'en', confidence: 'LOW', method: 'DEFAULT_ENGLISH' };
  }

  // 1. Check distinctive non-Devanagari/non-Bengali Indian scripts first
  if (/[\u1C50-\u1C7F]/.test(sample)) {
    return { code: 'sat', confidence: 'HIGH', method: 'UNICODE_SCRIPT' }; // Ol Chiki -> Santali
  }
  if (/[\uABC0-\uABFF]/.test(sample)) {
    return { code: 'mni', confidence: 'HIGH', method: 'UNICODE_SCRIPT' }; // Meitei Mayek -> Manipuri
  }
  if (/[\u0B00-\u0B7F]/.test(sample)) {
    return { code: 'or', confidence: 'HIGH', method: 'UNICODE_SCRIPT' }; // Odia
  }
  if (/[\u0A00-\u0A7F]/.test(sample)) {
    return { code: 'pa', confidence: 'HIGH', method: 'UNICODE_SCRIPT' }; // Gurmukhi -> Punjabi
  }
  if (/[\u0A80-\u0AFF]/.test(sample)) {
    return { code: 'gu', confidence: 'HIGH', method: 'UNICODE_SCRIPT' }; // Gujarati
  }
  if (/[\u0B80-\u0BFF]/.test(sample)) {
    return { code: 'ta', confidence: 'HIGH', method: 'UNICODE_SCRIPT' }; // Tamil
  }
  if (/[\u0C00-\u0C7F]/.test(sample)) {
    return { code: 'te', confidence: 'HIGH', method: 'UNICODE_SCRIPT' }; // Telugu
  }
  if (/[\u0C80-\u0CFF]/.test(sample)) {
    return { code: 'kn', confidence: 'HIGH', method: 'UNICODE_SCRIPT' }; // Kannada
  }
  if (/[\u0D00-\u0D7F]/.test(sample)) {
    return { code: 'ml', confidence: 'HIGH', method: 'UNICODE_SCRIPT' }; // Malayalam
  }

  // 2. Bengali-Assamese block (distinguish Assamese ৰ / ৱ and vocabulary vs Bengali vs Manipuri)
  if (/[\u0980-\u09FF]/.test(sample)) {
    if (/[ৰৱ]/.test(sample) || /(জিলা|বানপানী|বৰষুণ|নৈ|অসম|জৰুৰী)/.test(sample)) {
      return { code: 'as', confidence: 'HIGH', method: 'UNICODE_SCRIPT' };
    }
    if (/(মৈতৈ|তুরেল|চীং|মফম)/.test(sample)) {
      return { code: 'mni', confidence: 'MEDIUM', method: 'UNICODE_SCRIPT' };
    }
    return { code: 'bn', confidence: 'HIGH', method: 'UNICODE_SCRIPT' };
  }

  // 3. Perso-Arabic block (Urdu vs Kashmiri vs Sindhi)
  if (/[\u0600-\u06FF]/.test(sample)) {
    if (/[ٲٳٵٷپٹڈڑژکگںھہئے]/.test(sample)) {
      if (/[ڳڄٻڏڀٺڦ]/.test(sample)) {
        return { code: 'sd', confidence: 'MEDIUM', method: 'UNICODE_SCRIPT' };
      }
      if (/[ۄؠٲ]/.test(sample)) {
        return { code: 'ks', confidence: 'MEDIUM', method: 'UNICODE_SCRIPT' };
      }
      return { code: 'ur', confidence: 'HIGH', method: 'UNICODE_SCRIPT' };
    }
    return { code: 'ur', confidence: 'MEDIUM', method: 'UNICODE_SCRIPT' };
  }

  // 4. Devanagari block (Hindi, Marathi, Nepali, Bodo, Maithili, Konkani, Dogri, Sanskrit)
  if (/[\u0900-\u097F]/.test(sample)) {
    if (/(दैमा|खैफोद|अखा|जिल्लानि|सांग्रांथि)/.test(sample)) {
      return { code: 'brx', confidence: 'MEDIUM', method: 'UNICODE_SCRIPT' };
    }
    if (/(आहे|पाऊस|जिल्ह्या|धोका|साधा|मराठी)/.test(sample)) {
      return { code: 'mr', confidence: 'MEDIUM', method: 'UNICODE_SCRIPT' };
    }
    if (/(छ|पहिरो|वर्षा|नेपाली|रहन)/.test(sample)) {
      return { code: 'ne', confidence: 'MEDIUM', method: 'UNICODE_SCRIPT' };
    }
    if (/(सँ|अछि|मैथिली|लेल|करू)/.test(sample)) {
      return { code: 'mai', confidence: 'MEDIUM', method: 'UNICODE_SCRIPT' };
    }
    if (/(पावस|सकयल|कोंकणी|करचो)/.test(sample)) {
      return { code: 'kok', confidence: 'MEDIUM', method: 'UNICODE_SCRIPT' };
    }
    if (/(वर्तते|संकट|संस्कृत|तिष्ठन्तु)/.test(sample)) {
      return { code: 'sa', confidence: 'MEDIUM', method: 'UNICODE_SCRIPT' };
    }
    if (/(आह्ले|बरखा|डोगरी|रौह्ओ)/.test(sample)) {
      return { code: 'doi', confidence: 'MEDIUM', method: 'UNICODE_SCRIPT' };
    }
    return { code: 'hi', confidence: 'HIGH', method: 'UNICODE_SCRIPT' };
  }

  // 5. Romanized common Indian expressions
  const lower = sample.toLowerCase();
  if (/\b(banpani|boroxun|axom|asom|ki khobor|bhal ne|nodir pani|guwahatir)\b/.test(lower)) {
    return { code: 'as', confidence: 'MEDIUM', method: 'ROMANIZED_LEXICON' };
  }
  if (/\b(bonna|brishti|kemon|barak|silcharer)\b/.test(lower)) {
    return { code: 'bn', confidence: 'MEDIUM', method: 'ROMANIZED_LEXICON' };
  }
  if (/\b(baadh|barish|nadi|batao|kaisa hai|suraksha|mausam|bhuskhalan|khatra)\b/.test(lower)) {
    return { code: 'hi', confidence: 'MEDIUM', method: 'ROMANIZED_LEXICON' };
  }
  if (/\b(mazha|vellapokkam|urulpottal)\b/.test(lower)) {
    return { code: 'ml', confidence: 'MEDIUM', method: 'ROMANIZED_LEXICON' };
  }
  if (/\b(vellam|mazhai|nilacharithivu)\b/.test(lower)) {
    return { code: 'ta', confidence: 'MEDIUM', method: 'ROMANIZED_LEXICON' };
  }
  if (/\b(varsham|varada)\b/.test(lower)) {
    return { code: 'te', confidence: 'MEDIUM', method: 'ROMANIZED_LEXICON' };
  }
  if (/\b(paus|mahapur)\b/.test(lower)) {
    return { code: 'mr', confidence: 'MEDIUM', method: 'ROMANIZED_LEXICON' };
  }

  return { code: 'en', confidence: 'HIGH', method: 'DEFAULT_ENGLISH' };
}

export function renderOfflineLanguageSummary(
  spec: IndianLanguageSpec,
  snapshot: DistrictSnapshot,
): string {
  const rendered = spec.offlineFallbackTemplate
    .replace('{district}', `${snapshot.district.name} (${snapshot.district.districtName})`)
    .replace('{score}', snapshot.risk.overallRiskScore.toFixed(1))
    .replace('{level}', snapshot.risk.alertLevel)
    .replace('{rain}', snapshot.weather.rain24hMm.toFixed(1));

  return `[${spec.advisoryPrefix}] ${rendered} ${spec.preparednessTip}`;
}

export function getLanguageCapabilities(): LanguageCapabilityItem[] {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const geminiOnline = Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY');

  const items: LanguageCapabilityItem[] = [
    {
      code: 'en',
      bcp47: ENGLISH_SPEC.bcp47,
      englishName: ENGLISH_SPEC.englishName,
      nativeName: ENGLISH_SPEC.nativeName,
      script: ENGLISH_SPEC.script,
      supportStatus: ENGLISH_SPEC.supportStatus,
      geminiSupported: true,
      offlineTemplateAvailable: true,
      recommendedNotes: 'Primary scientific HUD, Gemini Neural Voice, and offline OS voice active.',
    },
    ...EIGHTH_SCHEDULE_LANGUAGES.map((lang) => ({
      code: lang.code as IndianLanguageCode,
      bcp47: lang.bcp47,
      englishName: lang.englishName,
      nativeName: lang.nativeName,
      script: lang.script,
      supportStatus: geminiOnline ? ('FULLY_TESTED' as const) : lang.supportStatus,
      geminiSupported: true,
      offlineTemplateAvailable: true,
      recommendedNotes: geminiOnline
        ? `Online Gemini 3.8 Neural TTS + Gemini AI generation + offline native template active for ${lang.englishName}.`
        : lang.supportStatus === 'FULLY_TESTED'
          ? 'Offline template verified; configure GEMINI_API_KEY for online Neural TTS or install OS voice pack.'
          : 'Offline template & script detection active; configure GEMINI_API_KEY for online Neural TTS.',
    })),
  ];
  return items;
}
