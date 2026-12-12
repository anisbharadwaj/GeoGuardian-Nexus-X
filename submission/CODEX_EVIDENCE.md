# Codex Evidence Pack

## Project

GeoGuardian Nexus X is a flood and landslide risk dashboard for Assam. Its source is a React/TypeScript client with an Express/TypeScript server.

## Work recorded in this session

### Understand

- Read the project engineering notes and README before changing the app.
- Reviewed the global search in `src/App.tsx` and the module navigation in `src/components/CommandHeader.tsx`.

### Build

- Expanded the Ctrl+K search so it lists all nine workspace modules, including Compare, Satellite, Reports, and Command.
- Increased the visible district search results from six to eight.

### Preview and observed behavior

- Installed the declared dependencies for this GeoGuardian project and opened the local app at `http://localhost:3000`.
- The Guwahati dashboard rendered. The app labeled unavailable feeds and used cached/fallback values where applicable.
- npm required `--legacy-peer-deps` because the manifest resolves Vite 8.4 with esbuild 0.25, while Vite declares an optional esbuild peer range beginning at 0.27.

## Models and fallback behavior

- Coding assistant: Codex in this session (the session identifies as GPT-6).
- The project can call Gemini server-side when a valid `GEMINI_API_KEY` is configured. No API key was added for this preview; the dashboard showed its rule-based fallback.
- Do not describe the displayed weather or discharge as live official gauge data. The UI reported cached weather and an unavailable official gauge source.

## Evidence still to add before submission

- Capture a screenshot of the running dashboard and the updated Ctrl+K results.
- Record any additional Codex lifecycle stages actually completed, with truthful screenshots or notes.
- Add the public GitHub repository URL after the source is pushed.
- Add the deployed public app URL, or include final local run instructions if submitting a runnable release.

This file records only work observed in this session. It does not claim that automated tests, deployment, or all workshop lifecycle stages have been completed.
