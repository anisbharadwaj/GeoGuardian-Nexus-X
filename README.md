# GeoGuardian Nexus X — AI-Powered 3D Flood, Landslide & Multi-Hazard Intelligence Platform

**Tagline:** Predict. Visualize. Protect. Save Lives.  
**Target Region:** Assam, Brahmaputra Basin, Barak Basin & Northeast India (13 Districts).

---

## System Architecture

```text
+-------------------------------------------------------------------+
|                   React 19 + TypeScript + Tailwind v4             |
|  CommandHeader | HydroTelemetryWing | IntelligenceWing | Monsoon  |
|  AssamTerrain3D (Three.js + Copernicus DEM) / 2D SVG Fallback     |
+---------------------------------+---------------------------------+
                                  | REST (/api/*)
+---------------------------------v---------------------------------+
|               Express Server (server.ts, Port 3000)               |
|  Security Middleware (CORS, Rate Limiter, Zod Validation, Helmet) |
|  +-----------------------+  +----------------------------------+  |
|  | Hydrology Service     |  | Risk & Landslide Engine          |  |
|  | Open-Meteo Weather    |  | Flood + Slope/Geo Susceptibility |  |
|  | Open-Meteo Flood      |  | Compound De-correlated Formula   |  |
|  | Copernicus DEM GLO-90 |  | Baseline vs Simulation Delta     |  |
|  +-----------------------+  +----------------------------------+  |
|  +-----------------------+  +----------------------------------+  |
|  | Gemini AI Advisor     |  | SQLite Cache & History (node:db) |  |
|  | @google/genai (4-Hyd) |  | Cache, Risk History, Alerts,     |  |
|  | + EN/AS/HI Fallback   |  | Saved Monsoon Lab Scenarios      |  |
|  +-----------------------+  +----------------------------------+  |
+-------------------------------------------------------------------+
```

---

## Core Capabilities
1. **Interactive 3D Assam & Brahmaputra Terrain Engine (`AssamTerrain3D.tsx`)**:
   - Real Copernicus DEM GLO-90 elevation grid (`GET /api/terrain/grid`) across `24.4°N–27.9°N`, `89.6°E–95.6°E`.
   - Geographically aligned Brahmaputra, Barak, Subansiri, and Manas-Beki river channels.
   - 13 interactive 3D District Beacons with smooth camera focus, layer toggles, adaptive rain particles, software-WebGL protection, and automatic 2D SVG tactical map fallback.
2. **Hydrological & Landslide Intelligence**:
   - Live Open-Meteo Weather forecast + 72h rainfall accumulation + climatological baseline comparison.
   - Open-Meteo Flood (GloFAS v4) modelled river discharge with explicit disclosure that official physical CWC river gauge feeds are not connected.
   - Configurable Landslide Susceptibility model (Slope 25%, Rainfall 25%, Geology 15%, Soil 10%, Land Cover 10%, Drainage 10%, History 5%) physically constrained on flat alluvial floodplains.
3. **Bilingual AI Disaster Intelligence Advisor**:
   - Server-side `@google/genai` (`gemini-4-hydrogen`) structured JSON briefings in **English**, **অসমীয়া (Assamese)**, and **हिन्दी (Hindi)**, with Web Speech API audio reader and deterministic rule-based offline fallback.
4. **Monsoon Lab What-If Simulator**:
   - 6 presets + real-time sliders comparing `Baseline` vs `Simulated Scenario` with SQLite scenario bookmarking.
5. **Reports, Community Shield & Competition Live Demo**:
   - Downloadable PDF Situation Reports (`jsPDF`), CSV Telemetry, GeoJSON Features, 3D PNG Snapshots, Verified ASDMA/ERSS/NDRF Helplines, and a 10-scene `Nexus Live Demonstration` presenter mode.

## v2.0 Expansion — ANIS AI, 22 Indian Languages & Offline Field Mode
6. **ANIS AI Companion (`AnisSidebar.tsx`, `anisService.ts`, `anisMonitor.ts`)**:
   - Persistent expandable/collapsible command companion with 8 operational states (`IDLE`, `LISTENING`, `UNDERSTANDING`, `ANALYSING`, `SPEAKING`, `MONITORING`, `OFFLINE`, `ERROR`).
   - Understands and responds across **English + all 22 official Eighth Schedule Indian languages** (`as`, `bn`, `brx`, `doi`, `gu`, `hi`, `kn`, `ks`, `kok`, `mai`, `ml`, `mni`, `mr`, `ne`, `or`, `pa`, `sa`, `sat`, `sd`, `ta`, `te`, `ur`) with script/Romanized auto-detection, 4 tone styles, proactive 5-mode briefings, and allowlisted UI control actions.
   - Autonomous change-detection monitor scanning all 13 Assam districts with 15-minute deduplication cooldown.
7. **Honest Multilingual Voice Engine (`voiceService.ts`)**:
   - Uses Web Speech API (`SpeechRecognition` & `SpeechSynthesis`) with explicit microphone permission and checks `speechSynthesis.getVoices()` natively before playback—reporting `VOICE_MODEL_UNAVAILABLE` rather than pretending English voices speak regional Indian languages.
8. **Offline-First Resilience, Comparison Lab & Knowledge Centre**:
   - Browser Service Worker (`public/sw.js`) + per-district downloadable offline datasets (~12–20 KB/district) + deterministic client-side risk simulation fallback (`offlineEngine.ts`) + Hardware Profiler (`LOW_RESOURCE` / `BALANCED` / `HIGH_PERFORMANCE`).
   - Multi-District Comparison Lab (`DistrictComparisonLab.tsx`) and searchable NDMA/ASDMA Knowledge & Household Preparedness Checklist (`KnowledgeAndPrepPanel.tsx`) with native speaker translation feedback (`POST /api/languages/feedback`).

---

## Hardware & Browser Requirements
- **Low Resource Profile (`LOW_RESOURCE`)**: Any 2+ core laptop/mobile browser without hardware WebGL; automatically defaults to the crisp 2D tactical SVG map and low-overhead telemetry charts.
- **Balanced / High Performance (`BALANCED` / `HIGH_PERFORMANCE`)**: Hardware WebGL2 browser (Chrome/Edge/Firefox/Safari) with 4+ CPU cores for 60fps 3D Copernicus DEM terrain, rain particles, and orbital camera controls.

---

## Quick Start (Local Development)

### Linux / macOS
```bash
cp .env.example .env
# Optional: Add GEMINI_API_KEY in .env for live Gemini briefings (works offline with deterministic fallback without a key)
npm install
npm run test
npm run dev
```
Open `http://localhost:3000`.

### Windows 11 (PowerShell)
```powershell
./scripts/setup.ps1
./scripts/test.ps1
./scripts/start.ps1
```

---

## Production Build & Deployment
```bash
npm run build
npm run start
```
Set `NODE_ENV=production`, `APP_URL`, `ALLOWED_ORIGINS`, and `GEMINI_API_KEY` securely in your host environment secrets.

---

## Scientific Integrity, Licenses & Limitations
- **Data Licenses**: Weather & GloFAS Flood feeds via [Open-Meteo](https://open-meteo.com/) (CC BY 4.0) and Copernicus DEM GLO-90. Static NDMA/ASDMA safety guides are public-interest references.
- **River Gauges**: Modelled GloFAS discharge (`m³/s`) is a ~5 km gridded hydrological estimate and **not** a physical Central Water Commission (CWC) river stage gauge.
- **Advisories**: Risk scores (`0–100`) and landslide weights are provisional decision-support estimates and **not** official government warnings from ASDMA, IMD, or CWC.
- **22-Language Support Honesty**: Major scheduled languages (`as`, `bn`, `gu`, `hi`, `kn`, `ml`, `mr`, `pa`, `ta`, `te`, `ur`) are `FULLY_TESTED` for native generation and offline templates; Bodo, Manipuri, Nepali, Odia are `PARTIALLY_TESTED`; low-resource script languages (`doi`, `ks`, `kok`, `mai`, `sa`, `sat`, `sd`) are `TEXT_ONLY` offline. Native speaker corrections can be submitted directly in the Knowledge tab.

---

## v3.0 Expansion — ANIS AI OMEGA & VOICE CORE X
9. **ANIS VOICE CORE X (`server/services/voiceCore/`, `src/services/voiceService.ts`, `AnisVoiceLabPanel.tsx`)**:
   - **5-Stage Decoupled Speech Pipeline**: Audio Language Detection (`gemini-3.5-transcribe` + Unicode/lexicon verification), Speech Recognition (Web Speech API + MediaRecorder `/api/voice/transcribe` fallback), Native-Language Intelligence (`anisService.ts` idiomatic constraints), Speech Normalization (`textNormalizer.ts` expanding `m³/s`, `mm`, `km/h`, `24h`, `ASDMA`, `112`), and Multi-Adapter Speech Synthesis (`gemini-3.8-flash-lite-tts` returning validated 24kHz RIFF WAV + strict native OS voice fallback + honest `MODEL_NOT_INSTALLED` / `UNSUPPORTED_BY_INDICF5` disclosures).
   - **Root-Cause Repairs Completed**: Fixed `Permissions-Policy: microphone=(self)` in `server/security.ts`, fixed `IntelligenceWing.tsx` bypassing native voice verification, fixed Chrome/Edge async `voiceschanged` race condition, and unified dual language state.
   - **22-Language Verification Lab**: Tests 3 curated samples per language (conversational, numbers/units, disaster) across all 23 codes (`en` + 22 Eighth Schedule languages) with CSV/JSON verification export and zero fabricated MOS/WER scores.
10. **Geointelligence Ecosystem Suite (`GeointelligenceSuitePanel.tsx`, `geointelligenceService.ts`)**:
    - **Watershed & DEM Cross-Sections**: Live 90m Copernicus DEM transect sampling, drainage gradient, topographic wetness proxy, and two-district corridor profiles.
    - **Flood Extent Provenance Separation**: Explicitly separates Observed Extent / Gauge Status, Modelled Hydrological Proxy, and Hypothetical Simulated Scenario.
    - **Community Reports & UNVERIFIED Queue**: Consent-gated citizen observations defaulting strictly to `UNVERIFIED` until moderated.
    - **Historical Assam Replay (2012–2024) & Forecast Accuracy Lab**: Documented ASDMA/CWC/IMD/GSI archive plus live paired precipitation MAE, RMSE, Bias, Pearson r, POD, and FAR (strictly withheld when `< 5` matched pairs).
    - **Global Search (`Ctrl+K`), Community Safe Mode, 3D Camera Presets, Quiet Hours Monitor, and Audit Trail**.

### Speech & AI Model Inventory
| Model / Adapter | Task | Disk / RAM | Language Coverage | Host Status |
| :--- | :--- | :--- | :--- | :--- |
| Gemini 3.8 Flash Lite TTS | Online Neural TTS (`audio/wav`) | Cloud API (0 MB) | 22 Indian Languages + EN | Active when `GEMINI_API_KEY` set |
| Gemini 3.5 Transcribe | Online Multilingual ASR | Cloud API (0 MB) | Multilingual Indian Audio | Active when `GEMINI_API_KEY` set |
| AI4Bharat IndicConformer 600M | Offline ASR | ~2.4 GB / 4 GB RAM | 22 Indian Languages | External worker required |
| AI4Bharat IndicF5 | Offline Neural TTS | ~1.3 GB / 6 GB RAM | 11 Languages (`as`, `bn`, `gu`, `hi`, `kn`, `ml`, `mr`, `or`, `pa`, `ta`, `te`) | External worker required |
| Indic-Speak / Piper / Whisper.cpp | Lightweight Edge Voice | 65–488 MB / 1–2 GB RAM | Tiered (13 Prod + 9 Preview / EN-HI) | External worker / OS packs |

