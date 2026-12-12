# Publish GeoGuardian Nexus X

## 1. Create an empty public repository

On GitHub, create a new repository named `GeoGuardian-Nexus-X` under `anisbharadwaj`. Set it to **Public**. Do not add a README, license, or `.gitignore` on GitHub; this project already has those files. Then copy the repository's HTTPS URL.

## 2. Review the source before publishing

From PowerShell, open this project folder and review the files to be committed. The `.gitignore` excludes `node_modules`, local SQLite databases and journals, AI Studio logs, and real `.env` files. Keep `.env.example`; it contains placeholders only. Never commit API keys or bot tokens.

## 3. Initialize and push

Run these commands from the project folder after replacing `<REPOSITORY-URL>` with the HTTPS URL GitHub shows:

```powershell
git init -b main
git add .
git status --short
```

Review the staged file list. If it contains secrets, `.env` files, `node_modules`, or database files, stop and remove them from staging. Then commit and push:

```powershell
git commit -m "Prepare GeoGuardian Nexus X submission"
git remote add origin <REPOSITORY-URL>
git push -u origin main
```

If Git asks for your identity, configure the name and email you want associated with public commits before committing. Do not share a password or personal access token in chat.

## 4. Provide a runnable release or live URL

For a local runnable release, use a supported Node.js version, then run:

```powershell
npm install --legacy-peer-deps
npm run dev
```

Open `http://localhost:3000`. The legacy peer option is currently needed by the dependency versions in this project. A localhost address is not a public demo URL; for a live URL, deploy the app to a host that supports its Express server and set secrets such as `GEMINI_API_KEY` in the host's secret settings.

## 5. Finish the submission

Add the GitHub URL and either the public deployment URL or runnable release instructions to the workshop's project submission form. Attach the Codex Evidence Pack and genuine screenshots of the app and Codex work. Keep activation-form submissions separate from project submission.
