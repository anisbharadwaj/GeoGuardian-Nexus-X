import type { IndianLanguageCode } from '../../../shared/types.ts';

const UNIT_SPOKEN_EN: Record<string, string> = {
  'm³/s': 'cubic meters per second',
  'm3/s': 'cubic meters per second',
  'mm/hr': 'millimeters per hour',
  'mm': 'millimeters',
  'km/h': 'kilometers per hour',
  '°C': 'degrees Celsius',
  '°': 'degrees',
  'km': 'kilometers',
  '24h': 'twenty-four hour',
  '72h': 'seventy-two hour',
};

const UNIT_SPOKEN_LOCAL: Partial<Record<IndianLanguageCode, Record<string, string>>> = {
  as: {
    'm³/s': 'ঘন মিটাৰ প্ৰতি ছেকেণ্ড',
    'm3/s': 'ঘন মিটাৰ প্ৰতি ছেকেণ্ড',
    'mm/hr': 'মিলিমিটাৰ প্ৰতি ঘণ্টা',
    'মি.মি.': 'মিলিমিটাৰ',
    'mm': 'মিলিমিটাৰ',
  },
  hi: {
    'm³/s': 'घन मीटर प्रति सेकंड',
    'm3/s': 'घन मीटर प्रति सेकंड',
    'mm/hr': 'मिलीमीटर प्रति घंटा',
    'मिमी': 'मिलीमीटर',
    'mm': 'मिलीमीटर',
  },
  ne: {
    'm³/s': 'घन मिटर प्रति सेकेन्ड',
    'm3/s': 'घन मिटर प्रति सेकेन्ड',
    'मिमि': 'मिलिमिटर',
    'mm': 'मिलिमिटर',
  },
  gu: {
    'm³/s': 'ઘન મીટર પ્રતિ સેકન્ડ',
    'm3/s': 'ઘન મીટર પ્રતિ સેકન્ડ',
    'મિમી': 'મિલીમીટર',
    'mm': 'મિલીમીટર',
  },
  bn: {
    'm³/s': 'ঘন মিটার প্রতি সেকেন্ড',
    'm3/s': 'ঘন মিটার প্রতি সেকেন্ড',
    'মিমি': 'মিলিমিটার',
    'mm': 'মিলিমিটার',
  },
};

const ACRONYMS_SPOKEN: Record<string, string> = {
  ASDMA: 'A S D M A, Assam State Disaster Management Authority',
  ERSS: 'E R S S, Emergency Response Support System',
  NDMA: 'N D M A',
  DDMA: 'District Disaster Management Authority',
  CWC: 'Central Water Commission',
  IMD: 'India Meteorological Department',
  GloFAS: 'Global Flood Awareness System',
  NDRF: 'N D R F',
  DEM: 'Digital Elevation Model',
  SAR: 'Synthetic Aperture Radar',
};

const PLACE_PRONUNCIATION_HINTS: Array<[RegExp, string]> = [
  [/\bBiswanath Chariali\b/gi, 'Bishwanath Chariali'],
  [/\bMajuli\b/gi, 'Majuli'],
  [/\bHaflong\b/gi, 'Haflong'],
  [/\bDhemaji\b/gi, 'Dhemaji'],
  [/\bNagaon\b/gi, 'Nagaon'],
];

/**
 * ANIS VOICE CORE X — Stage 4: Text Normalization & Pronunciation Engine.
 * Cleans markdown/telemetry symbols, expands technical units and acronyms,
 * and formats emergency numbers (e.g. 112 -> "1-1-2") so TTS engines speak naturally.
 */
export function normalizeTextForSpeech(
  rawText: string,
  langCode: IndianLanguageCode,
): string {
  let out = rawText
    .replace(/\[.*?\]/g, ' ') // strip bracket tags like [RULE-BASED ADVISORY]
    .replace(/[*_`#>|]/g, ' ')
    .replace(/·/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();

  // Replace units safely with localized or English spoken equivalents
  const localMap = UNIT_SPOKEN_LOCAL[langCode];
  if (localMap) {
    for (const [token, spoken] of Object.entries(localMap)) {
      const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(`(\\d)\\s*${escaped}(?![A-Za-z0-9])`, 'g'), `$1 ${spoken}`);
      out = out.replace(new RegExp(`(^|\\s)${escaped}(?=\\s|$|[.,।])`, 'g'), `$1${spoken}`);
    }
  }

  for (const [token, spoken] of Object.entries(UNIT_SPOKEN_EN)) {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`([0-9\\u0966-\\u096F\\u09E6-\\u09EF\\u0A66-\\u0A6F\\u0AE6-\\u0AEF\\u0B66-\\u0B6F\\u0BE6-\\u0BEF\\u0C66-\\u0C6F\\u0CE6-\\u0CEF\\u0D66-\\u0D6F\\u1C50-\\u1C59])\\s*${escaped}(?![A-Za-z0-9])`, 'gi'), `$1 ${spoken}`);
    if (token === '24h' || token === '72h') {
      out = out.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), spoken);
    } else {
      out = out.replace(new RegExp(`(^|\\s)${escaped}(?=\\s|$|[.,।])`, 'g'), `$1${spoken}`);
    }
  }

  // Expand acronyms for cleaner English pronunciation (leave native scripts untouched)
  if (langCode === 'en') {
    for (const [acr, exp] of Object.entries(ACRONYMS_SPOKEN)) {
      out = out.replace(new RegExp(`\\b${acr}\\b`, 'g'), exp);
    }
    for (const [pattern, replacement] of PLACE_PRONUNCIATION_HINTS) {
      out = out.replace(pattern, replacement);
    }
  }

  // Format emergency numbers with pauses for clear dictation when standing alone
  out = out.replace(/\b112\b/g, '1 1 2').replace(/\b1070\b/g, '1 0 7 0').replace(/\b1077\b/g, '1 0 7 7');

  return out.replace(/\s+/g, ' ').trim();
}
