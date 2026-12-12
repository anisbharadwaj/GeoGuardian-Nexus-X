# GeoGuardian Nexus X — Codex Evidence Pack

## Project

GeoGuardian Nexus X is a disaster-risk dashboard focused on Assam. It combines forecast and modelled hydrology, terrain and landslide indicators, preparedness resources, and scenario exploration. The UI labels simulated and cached information; it does not claim to issue official warnings or report connected CWC gauges.

## Lifecycle record

| Stage | Evidence recorded |
| --- | --- |
| Understand | Reviewed the project README, engineering notes, navigation, and global search. The problem context and data limitations are described in the README. |
| Plan | Followed the existing React/TypeScript client plus Express API structure and the project standards in `AGENTS.md`; the architecture and feature areas are documented in the README. |
| Build | Expanded Ctrl+K search to cover all nine workspace modules and increased the visible district results from six to eight. |
| Test | The GitHub Actions workflow runs TypeScript checking, the existing test suite, and a Vite build on Node.js 22. The latest workflow was reported passing in the Codex session. This pack does not claim a separate local test run. |
| Review | CI surfaced the missing lockfile and incompatible esbuild range on the first push; both were corrected in the follow-up commit. The README also documents data provenance and limitations. |
| Document | Updated the README and this evidence pack; `AGENTS.md` records architecture, commands, and safety/integrity constraints. |
| Ship | Public repository: https://github.com/anisbharadwaj/GeoGuardian-Nexus-X. The repository's downloadable source archive is linked in the submission guide as a runnable release with setup instructions. No hosted live URL is claimed. |
| Automate | GitHub Actions runs the verify workflow on pushes to `main` and pull requests targeting `main`. |

## Codex use and models

- Coding assistant: Codex, identified in this session as powered by OpenAI GPT-6.
- Work included reading project files, editing the search implementation and submission documentation, reviewing Git status/history, and using the GitHub Actions result as CI evidence.
- No agent delegation is claimed. The reasoning-effort setting was not recorded.
- Gemini AI features are optional server-side project features and need a user-supplied `GEMINI_API_KEY`; the preview used deterministic fallback behavior without that key.

## Preview observations and limits

- The local app previously rendered the Guwahati dashboard at `http://localhost:3000`.
- At that preview, the dashboard disclosed unavailable official gauge feeds and used cached/fallback values where applicable.
- This evidence pack does not claim a public deployment, current live source data, or official disaster alerts.
- Screenshots should be captured from the running application before submission if the form later requests them. The current project form asks for links, not image uploads.

## Repository and runnable release

- Repository: https://github.com/anisbharadwaj/GeoGuardian-Nexus-X
- Runnable source archive: https://github.com/anisbharadwaj/GeoGuardian-Nexus-X/archive/refs/heads/main.zip
- Setup: install Node.js 22 or newer, unzip the archive, run `npm install`, then `npm run dev` and open `http://localhost:3000`. An API key is optional; without it the deterministic advisor fallback is used.
- CI: `.github/workflows/ci.yml` runs `npm ci`, `npm run lint`, `npm run test`, and `npm run build`.
