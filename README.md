# Interview Prep Hub

A zero-backend static interview preparation web application synced with [Job_Bot](https://github.com/Vishnu1562/Job_Bot) (`profiles.json` + `jobs.json`), built in Vanilla TypeScript + HTML/CSS and deployed from `docs/`.

## Features (V1 — Power Platform 3–8 Years)

- **Job Radar Profile Sync:** Loads `profiles.json` and `jobs.json` from Job Radar GitHub Pages with bundled offline snapshots (`src/data/fallback-profiles.json`, `src/data/fallback-jobs.json`).
- **Topic & Drill Arena:** Filter across all 10 Power Platform profile tags (`[Canvas Apps]`, `[Power Automate]`, `[Dataverse]`, `[SharePoint Online]`, `[M365 / PL-400]`, `[Copilot Studio]`, `[Model-Driven]`, `[Power Pages]`, `[PCF]`, `[Dynamics 365]`), difficulty, format (`follow-up`, `spot-bug`, `architecture`, `concept`), and mastery status.
- **Junior Trap vs. Senior Answer + Follow-Up Chains:** Compare common red-flag answers against 3–8 yr senior depth, inspect code/Power Fx snippets, and drill 3-level interview follow-ups.
- **Verified Free Study Links:** Every topic includes free public YouTube and Microsoft Learn references (no members-only paywalls) plus personal bookmark saving (`localStorage`).
- **Live JD Prep Matcher:** Market Demand Tag Heatmap + "Prep for This Job" checklist & skill gap detector for live or pasted JDs.
- **Interview Retro Vault:** Log real interview questions and export/import JSON backups.
- **Optional BYO-Key Gemini AI Mock Coach:** Browser-only Gemini evaluation & JD question generation (key stored only in `localStorage`).

## Commands

```bash
npm test      # Run Node native test suite
npm run build # Build static GitHub Pages bundle into docs/
npm run preview # Serve docs/ locally at http://localhost:4173
```
