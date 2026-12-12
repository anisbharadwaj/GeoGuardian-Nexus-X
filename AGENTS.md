# AGENTS.md — GeoGuardian Nexus X Engineering Standards

## Architecture Overview
- **Runtime**: Node.js + Express (`server.ts`) + React 19 + TypeScript + Three.js (`src/`) on port `3000`.
- **Persistence**: SQLite via Node built-in `node:sqlite` (`server/db.ts`) stored at `data/geoguardian.sqlite`.
- **AI**: Server-side `@google/genai` (`server/services/geminiAdvisor.ts`) using `gemini-4-hydrogen` with strict Zod validation and deterministic English/Assamese/Hindi fallback.
- **Geospatial Data**: Open-Meteo Weather, Open-Meteo Flood (GloFAS), and Open-Meteo Elevation (Copernicus DEM GLO-90) with timeouts, retries, and stale-cache fallback.

## Verification Commands
- `npm run lint` — TypeScript strict check (`tsc --noEmit`).
- `npm run test` — Automated backend, risk engine, security, and API tests (`tsx --test tests/*.test.ts`).
- `npm run build` — Production Vite bundle build (`vite build`).
- `npm run dev` — Start full-stack Express + Vite server on port `3000`.

## Security & Scientific Integrity Rules
1. Never expose `GEMINI_API_KEY` or `TELEGRAM_BOT_TOKEN` in client code (`src/`).
2. Always label official river gauge status honestly (`DATA UNAVAILABLE — GAUGE SOURCE NOT CONNECTED` when unlinked).
3. Always distinguish `LIVE_OBSERVATION`, `WEATHER_FORECAST`, `MODELLED_ESTIMATE`, `SIMULATED_SCENARIO`, and `CACHED_FALLBACK`.
