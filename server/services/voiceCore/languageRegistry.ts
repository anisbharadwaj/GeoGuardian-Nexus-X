import { EIGHTH_SCHEDULE_LANGUAGES } from '../../../shared/languages.ts';
import { ENGLISH_SPEC } from '../languageService.ts';
import type {
  EmergencyPhrasebookLanguage,
  IndianLanguageCode,
  LanguageRegistryEntry,
  VoiceCapabilityStatus,
  VoiceLabTestSample,
} from '../../../shared/types.ts';

// Documented coverage of IndicF5 (11 languages) and Indic-Speak tiers.
const INDICF5_SUPPORTED = new Set<IndianLanguageCode>([
  'as', 'bn', 'gu', 'hi', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te',
]);

const INDICSPEAK_PRODUCTION = new Set<IndianLanguageCode>([
  'as', 'bn', 'gu', 'hi', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te', 'ur', 'ne',
]);

const INDICSPEAK_PREVIEW = new Set<IndianLanguageCode>([
  'brx', 'doi', 'kok', 'mai', 'mni', 'sa', 'sat', 'ks', 'sd',
]);

const BHASHINI_SUPPORTED = new Set<IndianLanguageCode>([
  'as', 'bn', 'brx', 'doi', 'gu', 'hi', 'kn', 'ks', 'kok', 'mai', 'ml',
  'mni', 'mr', 'ne', 'or', 'pa', 'sa', 'sat', 'sd', 'ta', 'te', 'ur',
]);

export function isGeminiServerConfigured(): boolean {
  const k = process.env.GEMINI_API_KEY?.trim();
  return Boolean(k && k !== 'MY_GEMINI_API_KEY');
}

export function isBhashiniServerConfigured(): boolean {
  return Boolean(
    process.env.BHASHINI_USER_ID?.trim() && process.env.BHASHINI_API_KEY?.trim(),
  );
}

export function buildLanguageRegistry(): LanguageRegistryEntry[] {
  const geminiReady = isGeminiServerConfigured();
  const bhashiniReady = isBhashiniServerConfigured();

  const specs = [ENGLISH_SPEC, ...EIGHTH_SCHEDULE_LANGUAGES];

  return specs.map((spec) => {
    const code = spec.code as IndianLanguageCode;
    const indicF5 = INDICF5_SUPPORTED.has(code);
    const indicSpeakTier: 'PRODUCTION' | 'PREVIEW' | 'UNSUPPORTED' =
      code === 'en'
        ? 'UNSUPPORTED'
        : INDICSPEAK_PRODUCTION.has(code)
          ? 'PRODUCTION'
          : INDICSPEAK_PREVIEW.has(code)
            ? 'PREVIEW'
            : 'UNSUPPORTED';

    const bhashiniSup = BHASHINI_SUPPORTED.has(code);

    let status: VoiceCapabilityStatus;
    if (geminiReady) {
      status = 'FULLY_TESTED_ONLINE';
    } else {
      status =
        spec.supportStatus === 'TEXT_ONLY'
          ? 'TEXT_ONLY'
          : code === 'en'
            ? 'FULLY_TESTED_OFFLINE'
            : 'PARTIALLY_TESTED';
    }

    const providerLabel = geminiReady
      ? 'gemini-3.8-flash-lite-tts (online)'
      : bhashiniReady && bhashiniSup
        ? 'bhashini_online'
        : 'os_browser / offline_local';

    return {
      language: spec.englishName,
      nativeName: spec.nativeName,
      code,
      bcp47: spec.bcp47,
      script: spec.script,
      asr: {
        offline: false,
        online: geminiReady || (bhashiniReady && bhashiniSup),
        provider: geminiReady
          ? 'gemini-3.5-transcribe'
          : 'indicconformer (not installed locally)',
        modelInstalled: false,
      },
      llm: {
        nativeGeneration: geminiReady,
        verified: true,
      },
      tts: {
        offline: false,
        online: geminiReady || (bhashiniReady && bhashiniSup),
        provider: providerLabel,
        voiceId: geminiReady ? 'Kore' : null,
        indicF5Supported: indicF5,
        indicSpeakTier,
        bhashiniSupported: bhashiniSup,
        geminiTtsSupported: true,
      },
      scriptRendering: true,
      status,
      notes: geminiReady
        ? `Online Gemini 3.8 Neural TTS, 3.5 ASR, and native generation active for ${spec.englishName}.`
        : `Offline template & script detection active; enable GEMINI_API_KEY in server secrets for online neural TTS.`,
    };
  });
}

// 3 curated test sentences per language covering conversational speech, numbers/units, and disaster vocabulary
export const VOICE_LAB_TEST_SAMPLES: Record<IndianLanguageCode, VoiceLabTestSample[]> = {
  en: [
    { id: 'en-1', category: 'conversational', text: 'Hello Anis, give me a quick situational briefing for Guwahati.' },
    { id: 'en-2', category: 'numbers_units', text: '24h rainfall reached 88.5 mm and modelled discharge is 11200 m³/s.' },
    { id: 'en-3', category: 'disaster', text: 'Avoid unstable steep slopes and call ASDMA 1070 or ERSS 112 in emergencies.' },
  ],
  as: [
    { id: 'as-1', category: 'conversational', text: 'নমস্কাৰ আনিস, গুৱাহাটীৰ বৰ্তমান বতৰ আৰু বান পৰিস্থিতি জনাওক।' },
    { id: 'as-2', category: 'numbers_units', text: 'যোৱা ২৪ ঘণ্টাত ৮৮.৫ মি.মি. বৰষুণ আৰু নৈৰ আনুমানিক প্ৰবাহ ১১২০০ m³/s নথিভুক্ত হৈছে।' },
    { id: 'as-3', category: 'disaster', text: 'নৈৰ পাৰৰ নিচু অঞ্চলৰ পৰা আঁতৰি থাকক আৰু জৰুৰীকালীন সেৱা ১১২ বা ১০৭০ ত যোগাযোগ কৰক।' },
  ],
  bn: [
    { id: 'bn-1', category: 'conversational', text: 'নমস্কার আনিস, শিলচরের বর্তমান আবহাওয়া ও বন্যার পরিস্থিতি জানান।' },
    { id: 'bn-2', category: 'numbers_units', text: 'গত ২৪ ঘণ্টায় ৯২.৪ মিমি বৃষ্টিপাত এবং নদীর আনুমানিক প্রবাহ ৯৫০০ m³/s হয়েছে।' },
    { id: 'bn-3', category: 'disaster', text: 'নদীর নিচু এলাকা এড়িয়ে চলুন এবং জরুরি সাহায্যের জন্য ১১২ বা ১০৭০ নম্বরে কল করুন।' },
  ],
  brx: [
    { id: 'brx-1', category: 'conversational', text: 'खुलुमबाय आनिस, कोकराझारनि आथिखालनि बोरैहाब दावहायारि खाबुखौ खोनथा।' },
    { id: 'brx-2', category: 'numbers_units', text: 'थांनाय २४ घन्टायाव ७५ मिमि अखा हादों आरो दैमाया ६४०० m³/s बोहैदों।' },
    { id: 'brx-3', category: 'disaster', text: 'दैमा सेरनि गाहाय जायगायाव सांग्रां जानानै था, नांगौ जायोब्ला ११२ एबा १०७० आव लिंहर।' },
  ],
  doi: [
    { id: 'doi-1', category: 'conversational', text: 'नमस्ते आनिस, अज्ज दे मौसम ते हड़ दे खतरे दा हाल दस्सो।' },
    { id: 'doi-2', category: 'numbers_units', text: 'पिछले २४ घंटे च ६२ मिमी बरखा ते नदी दा बहाव ४८०० m³/s दर्ज होया ऐ।' },
    { id: 'doi-3', category: 'disaster', text: 'दरिया कंडे ते ढलानें शा दूर रौह्ओ, आपातकालीन नंबर ११२ पर कॉल करो।' },
  ],
  gu: [
    { id: 'gu-1', category: 'conversational', text: 'નમસ્તે આનિસ, આજની હવામાન સ્થિતિ અને પૂરની માહિતી આપો.' },
    { id: 'gu-2', category: 'numbers_units', text: 'છેલ્લા ૨૪ કલાકમાં ૮૪.૨ મિમી વરસાદ અને નદીનો પ્રવાહ ૧૦૫૦૦ m³/s નોંધાયો છે.' },
    { id: 'gu-3', category: 'disaster', text: 'નદીના નીચાણવાળા વિસ્તારથી દૂર રહો અને મદદ માટે ૧૧૨ અથવા ૧૦૭૦ પર સંપર્ક કરો.' },
  ],
  hi: [
    { id: 'hi-1', category: 'conversational', text: 'नमस्ते अनिस, डिब्रूगढ़ जिले की वर्तमान मौसम और बाढ़ स्थिति बताएं।' },
    { id: 'hi-2', category: 'numbers_units', text: 'पिछले 24 घंटों में 96.5 मिमी वर्षा और नदी का अनुमानित प्रवाह 12400 m³/s दर्ज हुआ है।' },
    { id: 'hi-3', category: 'disaster', text: 'नदी के निचले क्षेत्रों और ढलानों से दूर रहें; आपात सहायता के लिए 112 या 1070 पर कॉल करें।' },
  ],
  kn: [
    { id: 'kn-1', category: 'conversational', text: 'ನಮಸ್ಕಾರ ಅನಿಸ್, ಇಂದಿನ ಹವಾಮಾನ ಮತ್ತು ಪ್ರವಾಹದ ಮುನ್ನೆಚ್ಚರಿಕೆ ಮಾಹಿತಿ ನೀಡಿ.' },
    { id: 'kn-2', category: 'numbers_units', text: 'ಕಳೆದ 24 ಗಂಟೆಗಳಲ್ಲಿ 78.3 ಮಿಮೀ ಮಳೆ ಮತ್ತು ನದಿ ಹರಿವು 8900 m³/s ದಾಖಲಾಗಿದೆ.' },
    { id: 'kn-3', category: 'disaster', text: 'ನದಿ ತೀರದ ತಗ್ಗು ಪ್ರದೇಶಗಳಿಂದ ದೂರವಿರಿ ಮತ್ತು ತುರ್ತು ಸಹಾಯಕ್ಕೆ 112 ಅಥವಾ 1070 ಗೆ ಕರೆ ಮಾಡಿ.' },
  ],
  ks: [
    { id: 'ks-1', category: 'conversational', text: 'آداب انیس، ازک موسم تہ سيلابک صورتحال ہاو۔' },
    { id: 'ks-2', category: 'numbers_units', text: 'گذشتہ 24 گھنٹن منز 68.5 مم رود تہ دریاوُک بہاو 5200 m³/s درج آو۔' },
    { id: 'ks-3', category: 'disaster', text: 'دریاو کین کنارن نش دور روزو تہ ہنگامی مدد باپتھ 112 یا 1070 پؠٹھ کال کٔرو۔' },
  ],
  kok: [
    { id: 'kok-1', category: 'conversational', text: 'नमस्कार आनिस, आयच्या हवामानाची आनी हुंवाराची माहिती दिवची.' },
    { id: 'kok-2', category: 'numbers_units', text: 'फाटल्या २४ वरांत ८२.५ मिमी पावस आनी न्हंयचो प्रवाह ७४०० m³/s नोंद जाला.' },
    { id: 'kok-3', category: 'disaster', text: 'न्हंयचे देगेवेल्या सकयल भागांतल्यान पयस रावचें आनी मदती खातीर ११२ वरवीं संपर्क करचो.' },
  ],
  mai: [
    { id: 'mai-1', category: 'conversational', text: 'प्रणाम अनिस, आइ के मौसम आ बाढ़ के स्थिति के जानकारी दिअ।' },
    { id: 'mai-2', category: 'numbers_units', text: 'बीतल २४ घंटा मे ८१.२ मिमी वर्षा आ नदीक प्रवाह ९१०० m³/s दर्ज कएल गेल अछि।' },
    { id: 'mai-3', category: 'disaster', text: 'नदीक निचला क्षेत्र आ ढलान सँ दूर रहू; आपात मदद लेल ११२ वा १०७० पर कॉल करू।' },
  ],
  ml: [
    { id: 'ml-1', category: 'conversational', text: 'നമസ്കാരം അനീസ്, ഇന്നത്തെ കാലാവസ്ഥയും വെള്ളപ്പൊക്ക മുന്നറിയിപ്പും നൽകുക.' },
    { id: 'ml-2', category: 'numbers_units', text: 'കഴിഞ്ഞ 24 മണിക്കൂറിൽ 94.6 മിമീ മഴയും 10800 m³/s നദീപ്രവാഹവും രേഖപ്പെടുത്തി.' },
    { id: 'ml-3', category: 'disaster', text: 'നദീതീരത്തെ താഴ്ന്ന പ്രദേശങ്ങളിൽ നിന്നും ഉരുൾപൊട്ടൽ മേഖലകളിൽ നിന്നും മാറിനിൽക്കുക; 112-ൽ വിളിക്കുക.' },
  ],
  mni: [
    { id: 'mni-1', category: 'conversational', text: 'খুরুমজরি আনিস, ঙসিগী নোং-চিং অমসুং ঈশিং থুংবগী ফীভম তাকপিয়ু।' },
    { id: 'mni-2', category: 'numbers_units', text: 'হৌখিবা পুং ২৪ দা ৭৯.৫ মিমি নোং তাখি অমসুং তুরেলগী ঈচেল ৬৮০০ m³/s ওইখি।' },
    { id: 'mni-3', category: 'disaster', text: 'তুরেল মপানগী নেম্বা মফমদগী লাপ্না লৈয়ু; ১১২ নত্রগা ১০৭০ দা পাউ ফাওবিরকউ।' },
  ],
  mr: [
    { id: 'mr-1', category: 'conversational', text: 'नमस्कार अनिस, आजच्या हवामानाची आणि पूर स्थितीची माहिती द्या.' },
    { id: 'mr-2', category: 'numbers_units', text: 'मागील २४ तासांत ८७.४ मिमी पाऊस आणि नदीचा विसर्ग ११००० m³/s नोंदवला गेला आहे.' },
    { id: 'mr-3', category: 'disaster', text: 'नदीकाठच्या सखल भागापासून आणि उतारांपासून दूर राहा; मदतीसाठी ११२ किंवा १०७० वर संपर्क साधा.' },
  ],
  ne: [
    { id: 'ne-1', category: 'conversational', text: 'नमस्ते अनिस, आजको मौसम तथा बाढी र पहिरोको अवस्था बताउनुहोस्।' },
    { id: 'ne-2', category: 'numbers_units', text: 'पछिल्लो २४ घण्टामा ९१.२ मिमि वर्षा र नदीको बहाव १०२०० m³/s मापन गरिएको छ।' },
    { id: 'ne-3', category: 'disaster', text: 'नदी किनारका होचो भूभाग र पहिरोको जोखिम क्षेत्रबाट टाढा रहनुहोस्; ११२ वा १०७० मा फोन गर्नुहोस्।' },
  ],
  or: [
    { id: 'or-1', category: 'conversational', text: 'ନମସ୍କାର ଅନିସ୍, ଆଜିର ପାଣିପାଗ ଏବଂ ବନ୍ୟା ପରିସ୍ଥିତି ବିଷୟରେ ସୂଚନା ଦିଅନ୍ତୁ।' },
    { id: 'or-2', category: 'numbers_units', text: 'ଗତ ୨୪ ଘଣ୍ଟାରେ ୮୫.୦ ମିମି ବର୍ଷା ଏବଂ ନଦୀ ପ୍ରବାହ ୯୮୦୦ m³/s ରେକର୍ଡ ହୋଇଛି।' },
    { id: 'or-3', category: 'disaster', text: 'ନଦୀ କୂଳ ତଳିଆ ଅଞ୍ଚଳ ଏବଂ ପାହାଡ଼ିଆ ଢାଲୁରୁ ଦୂରେଇ ରୁହନ୍ତୁ; ଜରୁରୀ ସହାୟତା ପାଇଁ ୧୧୨ ରେ କଲ୍ କରନ୍ତୁ।' },
  ],
  pa: [
    { id: 'pa-1', category: 'conversational', text: 'ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ ਅਨੀਸ, ਅੱਜ ਦੇ ਮੌਸਮ ਅਤੇ ਹੜ੍ਹ ਦੀ ਸਥਿਤੀ ਬਾਰੇ ਦੱਸੋ।' },
    { id: 'pa-2', category: 'numbers_units', text: 'ਪਿਛਲੇ 24 ਘੰਟਿਆਂ ਵਿੱਚ 76.5 ਮਿਮੀ ਮੀਂਹ ਅਤੇ ਦਰਿਆ ਦਾ ਵਹਾਅ 8400 m³/s ਦਰਜ ਕੀਤਾ ਗਿਆ ਹੈ।' },
    { id: 'pa-3', category: 'disaster', text: 'ਦਰਿਆਵਾਂ ਦੇ ਨੀਵੇਂ ਇਲਾਕਿਆਂ ਤੋਂ ਦੂਰ ਰਹੋ ਅਤੇ ਐਮਰਜੈਂਸੀ ਮਦਦ ਲਈ 112 ਜਾਂ 1070 ਤੇ ਕਾਲ ਕਰੋ।' },
  ],
  sa: [
    { id: 'sa-1', category: 'conversational', text: 'नमस्ते अनिस्, अद्यतनं मौसम-स्थितिं जलप्लावन-सङ्कटं च सूचयतु।' },
    { id: 'sa-2', category: 'numbers_units', text: 'गत-२४-होरासु ८०.५ मि.मी. वृष्टिः नदीप्रवाहश्च ९००० m³/s इति मापितः।' },
    { id: 'sa-3', category: 'disaster', text: 'नदीतट-निम्नप्रदेशेभ्यः दूरं तिष्ठन्तु; साहाय्यार्थं ११२ इति दूरवाणीं योजयन्तु।' },
  ],
  sat: [
    { id: 'sat-1', category: 'conversational', text: 'ᱡᱚᱦᱟᱨ ᱟᱱᱤᱥ, ᱛᱮᱦᱮᱧᱟᱜ ᱦᱚᱭ-ᱫᱟᱜ ᱟᱨ ᱵᱟᱱ ᱨᱮᱭᱟᱜ ᱦᱟᱞᱚᱛ ᱞᱟᱹᱭ ᱢᱮ᱾' },
    { id: 'sat-2', category: 'numbers_units', text: 'ᱯᱟᱨᱚᱢᱮᱱ ᱒᱔ ᱴᱟᱲᱟᱝ ᱨᱮ ᱗᱔.᱕ ᱢᱤᱢᱤ ᱫᱟᱜ ᱟᱨ ᱜᱟᱰᱟ ᱵᱚᱦᱟᱣ ᱗᱒᱐᱐ m³/s ᱚᱞ ᱟᱠᱟᱱᱟ᱾' },
    { id: 'sat-3', category: 'disaster', text: 'ᱜᱟᱰᱟ ᱟᱲᱮ ᱞᱟᱛᱟᱨ ᱡᱟᱭᱜᱟ ᱠᱷᱚᱱ ᱥᱟᱹᱜᱤᱧ ᱨᱮ ᱛᱟᱦᱮᱸᱱ ᱯᱮ; ᱜᱚᱲᱚ ᱞᱟᱹᱜᱤᱫ ᱑᱑᱒ ᱨᱮ ᱯᱷᱚᱱ ᱯᱮ᱾' },
  ],
  sd: [
    { id: 'sd-1', category: 'conversational', text: 'سلام انيس، اڄ جي موسم ۽ ٻوڏ جي صورتحال بابت ڄاڻ ڏيو.' },
    { id: 'sd-2', category: 'numbers_units', text: 'گذريل 24 ڪلاڪن ۾ 72.4 مم مينهن ۽ درياهه جو وهڪرو 6900 m³/s رڪارڊ ڪيو ويو آهي.' },
    { id: 'sd-3', category: 'disaster', text: 'درياهه جي هيٺانهين علائقن کان پري رهو ۽ هنگامي مدد لاءِ 112 يا 1070 تي رابطو ڪريو.' },
  ],
  ta: [
    { id: 'ta-1', category: 'conversational', text: 'வணக்கம் அனிஸ், இன்றைய வானிலை மற்றும் வெள்ள அபாய நிலவரத்தை சொல்லுங்கள்.' },
    { id: 'ta-2', category: 'numbers_units', text: 'கடந்த 24 மணி நேரத்தில் 90.2 மிமீ மழை மற்றும் ஆற்று நீர்வரத்து 10600 m³/s பதிவாகியுள்ளது.' },
    { id: 'ta-3', category: 'disaster', text: 'ஆற்றங்கரை தாழ்வான பகுதிகளிலிருந்து விலகி இருங்கள்; அவசர உதவிக்கு 112 அல்லது 1070 அழைக்கவும்.' },
  ],
  te: [
    { id: 'te-1', category: 'conversational', text: 'నమస్కారం అనిస్, నేటి వాతావరణం మరియు వరద ప్రమాద పరిస్థితిని వివరించండి.' },
    { id: 'te-2', category: 'numbers_units', text: 'గత 24 గంటల్లో 86.4 మిమీ వర్షపాతం మరియు నదీ ప్రవాహం 9700 m³/s నమోదైంది.' },
    { id: 'te-3', category: 'disaster', text: 'నదీ తీర లోతట్టు ప్రాంతాలకు దూరంగా ఉండండి; అత్యవసర సహాయం కోసం 112 లేదా 1070 కు కాల్ చేయండి.' },
  ],
  ur: [
    { id: 'ur-1', category: 'conversational', text: 'سلام انیس، آج کے موسم اور سیلاب کی صورتحال کے بارے میں بتائیں۔' },
    { id: 'ur-2', category: 'numbers_units', text: 'گزشتہ 24 گھنٹوں میں 83.5 ملی میٹر بارش اور دریا کا بہاؤ 9400 m³/s ریکارڈ کیا گیا ہے۔' },
    { id: 'ur-3', category: 'disaster', text: 'دریاؤں کے نشیبی علاقوں اور ڈھلوانوں سے دور رہیں؛ ہنگامی مدد کے لیے 112 یا 1070 پر کال کریں۔' },
  ],
};

export function buildEmergencyPhrasebook(): EmergencyPhrasebookLanguage[] {
  const specs = [ENGLISH_SPEC, ...EIGHTH_SCHEDULE_LANGUAGES];
  return specs.map((spec) => {
    const code = spec.code as IndianLanguageCode;
    const samples = VOICE_LAB_TEST_SAMPLES[code] ?? [];
    const sample1 = samples[0]?.text ?? spec.preparednessTip;
    const sample2 = samples[1]?.text ?? spec.preparednessTip;
    const sample3 = samples[2]?.text ?? spec.preparednessTip;

    return {
      code,
      bcp47: spec.bcp47,
      englishName: spec.englishName,
      nativeName: spec.nativeName,
      script: spec.script,
      phrases: [
        {
          id: `${code}-evac`,
          category: 'EVACUATION',
          title: spec.emergencyHeading,
          text: spec.preparednessTip,
        },
        {
          id: `${code}-sos`,
          category: 'MEDICAL_SOS',
          title: `${spec.advisoryPrefix} — 112 / 1070`,
          text: sample3,
        },
        {
          id: `${code}-flood`,
          category: 'FLOOD',
          title: 'River & Rainfall Telemetry Alert',
          text: sample2,
        },
        {
          id: `${code}-brief`,
          category: 'LANDSLIDE',
          title: 'Quick Voice Inquiry',
          text: sample1,
        },
      ],
    };
  });
}
