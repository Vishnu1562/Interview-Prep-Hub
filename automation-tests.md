# Automation Test Specification — Interview Prep Hub

## Feature / Change
Standalone **Interview Prep Hub** web application (`d:\Projects\Interview-Prep-Hub`) built with **Vanilla TypeScript + HTML/CSS**, compiled to static `docs/` for GitHub Pages. Designed around the synced Job Radar profiles exported by `Job_Bot` (`profiles.json` + `jobs.json`), launching with a deep **Power Platform (3–8 years)** interview preparation bank, verified free YouTube & Microsoft Learn resource links, live JD-to-question matching, personal Interview Retro Vault, and an optional BYO-key Gemini AI Mock Coach.

---

## Desired Behavior
1. **Job Radar Profile & Feed Sync (`profiles.json` + `jobs.json`):**
   - Loads live profile metadata (`id`, `name`, `accentColor`, `experience`, `queryTerms`, `skillTags`, `defaultTag`) and active job listings from `https://vishnu1562.github.io/Job_Bot/` (`profiles.json` and `jobs.json`).
   - Defaults to `power-platform` and renders all synced profiles in the profile selector; profiles without an active question pack yet (`full-stack`, `java-backend`, `plsql-developer`) display a clean "Coming Soon" roadmap while still exposing their live job-demand heatmap from `jobs.json`.
   - Falls back automatically to bundled offline JSON snapshots when remote fetches fail or the app is opened offline (`file://`).
2. **Power Platform Topic & Drill Arena (3–8 Years):**
   - Filters curated questions across all 10 Power Platform skill tags (`[Canvas Apps]`, `[Power Automate]`, `[Dataverse]`, `[SharePoint Online]`, `[M365 / PL-400]`, `[Copilot Studio]`, `[Model-Driven]`, `[Power Pages]`, `[PCF]`, `[Dynamics 365]`), difficulty (`mid` 3–5y / `senior` 5–8y), format (`concept`, `follow-up`, `spot-bug`, `architecture`), mastery state (`all`, `needs-work`, `confident`, `mastered`, `unseen`), and keyword search.
   - Displays **TL;DR Senior Answer**, **Junior Trap vs. Senior Answer**, optional **Power Fx / OData / Architecture Code Snippet**, and interactive **3-level Follow-Up Trap Chains**.
   - Tracks per-question mastery in `localStorage`, calculates overall and per-tag readiness %, and offers a 1-click **"Drill Weak Spots"** mode.
3. **Verified Free Learning Resources + Personal Bookmarks:**
   - Every topic/question attaches curated, **verified free** (`isFree: true`) YouTube video/playlist/search references and Microsoft Learn documentation links (explicitly avoiding members-only paywalled videos like Reza Dorrani's paid tiers, while surfacing free public videos from Reza Dorrani, Shane Young, Lisa Crosbie, April Dunnam, and Microsoft Learn).
   - Users can attach personal study links (`https://...`) and personal notes to any question/topic (`localStorage` + JSON backup).
4. **Live JD Prep Matcher:**
   - Computes a **Market Demand Tag Heatmap** from active `jobs.json` roles for the active profile.
   - Selecting any live job ("Prep for This Job") or pasting custom JD text extracts matching skill tags/keywords, ranks matching interview questions, and flags uncovered skill gaps.
5. **Interview Retro Vault:**
   - Allows logging real interview rounds (company, round, tags, difficulty, self-rating, question text, answer notes), searching/filtering entries, and exporting/importing JSON backups.
6. **Optional BYO-Key Gemini AI Mock Coach:**
   - Stores a user-provided Gemini API key strictly in browser `localStorage` (optional, disabled by default).
   - Evaluates a user's typed answer against the question's senior rubric or generates tailored follow-up questions from a selected/pasted JD via direct browser `fetch` to Gemini API.

---

## Preconditions
- Node.js 22+ (uses `--experimental-strip-types` and `node:test`).
- Zero heavy runtime npm dependencies; static output built to `docs/`.
- `Job_Bot` exports `docs/profiles.json` and `docs/jobs.json` publicly on GitHub Pages (`https://vishnu1562.github.io/Job_Bot/`).

---

## Test Data
- **Synced Profiles Snapshot:** 4 profiles matching `Job_Bot/docs/profiles.json` (`power-platform`, `full-stack`, `java-backend`, `plsql-developer`).
- **Live/Snapshot Jobs:** Sample `PortalJobItem[]` entries across profiles with `title`, `company`, `location`, `tags`, `description`, `url`, `tier`.
- **Power Platform Question Bank:** Curated questions covering all 10 tags, each with `id`, `profileId`, `tags`, `difficulty`, `format`, `frequency` (`high` | `medium`), `question`, `seniorAnswer`, `juniorTrap`, `followUps` (optional 3-level chain), `codeSnippet` (optional), and `resources` (verified free `https://` links).

---

## Happy Flows

### [HF-001] Live Bridge Sync & Offline Snapshot Fallback
- **Preconditions**: App initializes in browser or data loader module runs.
- **Action**: Requests `profiles.json` and `jobs.json` from configured `Job_Bot` base URL; falls back to bundled snapshot JSON if remote fails.
- **Expected Result**: Profile list and active jobs hydrate cleanly; sync indicator reflects `Live Synced` on remote success or `Offline Snapshot` on fallback.
- **Final State**: App ready with 4 profiles and job listings loaded.

### [HF-002] Profile Switcher & Coming Soon Roadmap
- **Preconditions**: 4 synced profiles loaded (`power-platform` active, others without question packs).
- **Action**: User selects `power-platform` (default) vs `full-stack` / `java-backend` / `plsql-developer`.
- **Expected Result**: `power-platform` shows full Topic & Drill Arena + Readiness KPIs; profiles without question packs display a clean Coming Soon pack notice while still rendering their live `jobs.json` demand heatmap in JD Matcher.
- **Final State**: Clean multi-profile navigation with zero errors.

### [HF-003] Topic & Drill Arena Multi-Facet Filtering
- **Preconditions**: Power Platform question bank loaded.
- **Action**: User filters by skill tag (`[Canvas Apps]`, `[Power Automate]`, etc.), difficulty (`mid` / `senior`), format (`concept`, `follow-up`, `spot-bug`, `architecture`), mastery status, or search text.
- **Expected Result**: Question list updates immediately to exact intersection of active filters; visible count badge updates.
- **Final State**: Filtered drill set displayed.

### [HF-004] Junior Trap vs. Senior Answer & Follow-Up Chain Drill-Down
- **Preconditions**: Question card displayed in Topic & Drill Arena.
- **Action**: User clicks "Reveal Answer" and steps through Follow-Up Levels 1 → 2 → 3.
- **Expected Result**: Displays Senior 3–8 yr answer, Junior Trap comparison, optional Power Fx/OData snippet, and progressive follow-up prompts + answers.
- **Final State**: Full depth drill completed for the card.

### [HF-005] Verified Free Learning Resources & Personal Bookmark Attachment
- **Preconditions**: Question card or topic drawer open.
- **Action**: User inspects curated free YouTube/Microsoft Learn resources (`Free` badge) and adds a personal `https://` link + study note.
- **Expected Result**: Curated links open safely in new tab (`rel="noopener noreferrer"`), and personal bookmark persists in `localStorage` across reloads.
- **Final State**: Topic enriched with personal free resources.

### [HF-006] Mastery Tracking, Readiness % & Drill Weak Spots
- **Preconditions**: User marks questions with mastery status (`needs-work`, `confident`, `mastered`).
- **Action**: Updates mastery status on cards and clicks "Drill Weak Spots".
- **Expected Result**: Overall readiness % and per-tag readiness bars recalculate immediately; "Drill Weak Spots" filters to `needs-work` and high-frequency unseen items.
- **Final State**: Persisted mastery state in `localStorage`.

### [HF-007] Live JD Prep Matcher & Market Demand Heatmap
- **Preconditions**: Jobs loaded for active profile (`jobs.json` or snapshot) or user pastes custom JD text.
- **Action**: User views Market Demand Tag Heatmap, clicks "Prep for This Job" on a job card, or submits custom JD text.
- **Expected Result**: Matcher extracts matching skill tags and high-signal Power Platform keywords, ranks relevant questions by overlap score, and highlights uncovered tags/gaps.
- **Final State**: Tailored JD prep checklist ready.

### [HF-008] Interview Retro Vault (Create, Filter, Export/Import)
- **Preconditions**: User navigates to Interview Retro Vault tab.
- **Action**: User logs a real interview question (Company, Round, Tags, Difficulty, Rating, Notes), searches entries, and exports/imports JSON backup.
- **Expected Result**: Retro entry saves to `localStorage`, renders immediately, filters accurately, and round-trips cleanly via JSON export/import.
- **Final State**: Personal interview history preserved.

### [HF-009] Optional BYO-Key Gemini AI Mock Coach
- **Preconditions**: User opens AI Mock Coach drawer (`#ai-coach-drawer`), which separates **Practice** (`#coach-tab-practice`) and **API Key** (`#coach-tab-settings`) into two clean tabs and keeps `#coach-output` hidden when empty.
- **Action**: User submits a typed answer for rubric grading or submits a JD to generate extra practice questions starting with `models/gemini-3.8-flash:generateContent`.
- **Expected Result**: Calls Gemini `gemini-3.8-flash` endpoint with `x-goog-api-key` header (filtering out `thought` parts), parses structured feedback (score, strengths, gaps, follow-up) or JD questions (question, focusTag, seniorAnswer, juniorTrap, whatInterviewerTests), and renders safely escaped output. If `gemini-3.8-flash` returns `503`/`429`/`404`/empty content, dynamically queries `/v1beta/models` and cascades down active `flash` models for that request only, resetting back to `gemini-3.8-flash` on the next click.
- **Final State**: Immediate, resilient AI coaching feedback without any backend server or manual model dropdown.

### [HF-010] Static Build Pipeline (`docs/` GitHub Pages Output)
- **Preconditions**: TypeScript source modules in `src/` and data files in `src/data/`.
- **Action**: Execute `npm run build`.
- **Expected Result**: Emits valid static `docs/index.html`, `docs/styles.css`, `docs/app.js`, `docs/data/power-platform.json`, `docs/data/fallback-profiles.json`, `docs/data/fallback-jobs.json`, `docs/favicon.svg`, `docs/manifest.webmanifest`, `docs/sw.js`, and `docs/.nojekyll` with zero raw template placeholders, and `#theme-toggle` renders a vector SVG sun/moon icon button.
- **Final State**: Ready for `file://` preview, local HTTP preview, and GitHub Pages deployment.

### [HF-011] Promote Retro & AI Questions to Personal Study Bank
- **Preconditions**: User has logged an entry in Interview Retro Vault or generated questions via AI Extra Questions in Live JD Prep Matcher.
- **Action**: User clicks `"Add to Study Bank"` on a Retro Vault entry or AI-generated question card.
- **Expected Result**: Question is persisted to `customQuestions` in browser storage (`localStorage` + JSON export/import backup), appears immediately in Topic & Drill Arena with a `Custom` badge, supports mastery tracking/filtering/personal links, and can be removed cleanly without affecting curated questions.
- **Final State**: Study bank grows organically from real interviews and AI-generated JD drills.

### [HF-012] GitHub Gist Cloud Sync (Save & Auto-Find Load)
- **Preconditions**: User enters their own GitHub Personal Access Token (with Gists read/write scope) into Cloud Sync settings (`localStorage` only).
- **Action**:
  1. User clicks `"Save to Cloud"`: discovers any existing secret Gist containing `interview-prep-hub-backup.json` (`GET /gists`) and updates it (`PATCH /gists/{id}`), or creates a new secret Gist (`public: false` via `POST /gists`) containing `exportBackupJson()`.
  2. User opens another browser/device, enters their GitHub token, and clicks `"Load from Cloud"`: auto-discovers `interview-prep-hub-backup.json`, fetches full content (`GET /gists/{id}` if truncated), validates, and merges/restores via `importBackupJson()`.
- **Expected Result**: User progress, bookmarks, Retro Vault, and custom questions sync privately via the user's own GitHub account without requiring any Gist ID copy-paste.
- **Final State**: Multi-device personal sync preserved privately in the user's GitHub Gist.

### [HF-013] Multi-Provider Fast AI Support (Gemini, Groq, OpenAI / OpenRouter)
- **Preconditions**: User opens AI Coach `API Key` tab and selects a provider (`gemini`, `groq`, or `openai`) with their personal API key (and optional custom endpoint/model for `openai`).
- **Action**: User runs `"Evaluate My Answer"` or `"AI Extra Questions"`.
- **Expected Result**: Routes request to the active provider (`https://api.groq.com/openai/v1/chat/completions` for `groq`, configurable endpoint for `openai`, or Gemini cascade for `gemini`), parses structured JSON response cleanly, and displays `modelUsed`.
- **Final State**: Sub-second inference available via Groq/OpenAI-compatible providers in addition to Gemini.

### [HF-014] Per-JD AI Question Cache (0ms Repeat Load & Cloud Sync)
- **Preconditions**: User previously generated AI Extra Questions for a job or pasted JD text.
- **Action**: User revisits/clicks `"AI Extra Questions"` on the same job/JD, clicks `"Regenerate"`, or backs up/restores via `"Save to Cloud"` / `"Load from Cloud"`.
- **Expected Result**: Repeat clicks return cached questions immediately (`fromCache: true`, zero network calls); `"Regenerate"` bypasses cache and updates the cached entry; `exportBackupJson()` and `importBackupJson()` persist `jdAiCache` so GitHub Gist Cloud Sync carries cached JD questions across devices alongside `customQuestions`.
- **Final State**: Instant repeat access across devices without redundant API calls.

### [HF-015] Compact Tag Chips & Paginated Topic Arena
- **Preconditions**: Power Platform question bank (67+ items) loaded in Topic & Drill Arena.
- **Action**: User views compact clickable skill tag chips (`#readiness-bars`) and navigates pages via `#pagination-bar` (`10` per page default, `Prev` / `Next` / page buttons).
- **Expected Result**: Renders compact tag chips with readiness %, displays 1 page of questions at a time (`Page 1 of N`), and resets cleanly to page `1` whenever filters or search change.
- **Final State**: Scannable, uncluttered paginated question list.

### [HF-016] Centered Focus Study Modal (2-Column Reader Layout & Prev/Next Stepper)
- **Preconditions**: User clicks `"Study →"` on any question card.
- **Action**: Opens centered wide `#study-drawer.study-modal` (`min(1040px, 94vw)` × `min(88vh, 840px)`) displaying a compact 1-row header (`← Prev`, `Next →`, `Close`), a left context column (`38%` on desktop: tags, readable Question prompt, and mastery pills — without duplicate AI Coach button), and a full-height right reading column (`62%` on desktop) with tabs (`Answer`, `Follow-Ups`, `Free Links`, `AI Coach`).
- **Expected Result**: Answer tab renders scannable bulleted Senior Answer (`1rem` / comfortable line-height), optional code snippet, and an expanded `Junior Trap / Red Flag` callout card directly below; bookmark form stays hidden behind `+ Add My Link` until clicked; background page scroll is locked while open; `Escape` or overlay closes the modal cleanly and restores page scroll.
- **Final State**: Spacious, distraction-free single-question focus workspace.

### [HF-017] Inline AI Coach Practice Inside Study Modal
- **Preconditions**: Study Modal (`#study-drawer`) is open on any question.
- **Action**: User clicks `#study-tab-coach` (`AI Coach`).
- **Expected Result**: `#study-drawer` stays open with the Question Prompt, tags, and mastery pills visible in the left column while the right column switches to `#study-panel-coach`, allowing the user to draft an answer, run `"Evaluate My Answer"`, inspect score/strengths/missing points/follow-up, and switch freely back to `Answer`, `Follow-Ups`, or `Free Links` without losing their place.
- **Final State**: Seamless AI mock practice alongside the study question without dismissing the Study Modal.

### [HF-018] Exclude Java Backend & PL/SQL Profiles From Profile Dropdown
- **Preconditions**: Both bundled snapshot (`fallback-profiles.json`) and live `Job_Bot/profiles.json` sync data are loaded; `Job_Bot` may still emit `java-backend` and `plsql-developer`.
- **Action**: App initializes from bootstrap snapshot, runs `loadBridgeData(...)`, or parses `?profile=...` query parameter.
- **Expected Result**: `filterHubProfiles(...)` removes `java-backend` and `plsql-developer`, keeping only `power-platform` and `full-stack` in `#profile-select` across both offline snapshot and live sync (`Job_Bot` itself untouched); `?profile=java-backend` falls back safely to `power-platform`.
- **Final State**: Dropdown displays only Power Platform and Full Stack profiles.

---

## Negative Flows

### [NF-001] Remote Data Fetch Failure / Timeout
- **Preconditions**: Network offline or `Job_Bot` URL returns HTTP 404/500 or invalid JSON.
- **Action**: App initialization fetches `profiles.json` and `jobs.json`.
- **Expected Result**: Gracefully falls back to bundled snapshot JSON without unhandled rejections; status badge indicates `Offline Snapshot`.
- **Final State**: Full offline functionality maintained.

### [NF-002] Missing or Rejected Gemini API Key
- **Preconditions**: AI Coach invoked with empty key, or Gemini API returns HTTP 400/401/403/429.
- **Action**: User clicks "Evaluate Answer" or "Generate Questions".
- **Expected Result**: Missing key displays inline guidance without issuing a network request; API error displays user-friendly message and preserves user's typed input.
- **Final State**: Zero data loss; predictable error state.

### [NF-003] Malformed JSON Import in Retro Vault / Bookmarks
- **Preconditions**: User selects or pastes invalid JSON or wrong-schema backup payload.
- **Action**: Import parser validates structure before committing.
- **Expected Result**: Rejects invalid payload with clear toast error and leaves existing `localStorage` state untouched.
- **Final State**: Existing user records remain intact.

### [NF-004] Zero Matching Questions for Combined Filters
- **Preconditions**: User selects restrictive tag + difficulty + search query matching 0 questions.
- **Action**: Filter engine evaluates dataset.
- **Expected Result**: Renders friendly empty state with 1-click "Reset Filters" button.
- **Final State**: Easy recovery to full list.

### [NF-005] Unsafe URL Rejection
- **Preconditions**: User attempts to save a custom resource link with `javascript:alert(1)`, `data:`, or malformed text.
- **Action**: URL validator runs on resource save and before rendering external links.
- **Expected Result**: Rejects non-`http(s)://` URLs with validation feedback; never renders unsafe `href`.
- **Final State**: XSS-safe link handling.

### [NF-006] Missing or Rejected GitHub Gist Token
- **Preconditions**: Cloud Sync invoked with empty GitHub token, invalid token (`401`/`403`), or no backup Gist found on Load.
- **Action**: User clicks `"Save to Cloud"` or `"Load from Cloud"`.
- **Expected Result**: Empty token prompts inline without making a network request; `401`/`403` displays actionable permission guidance; missing Gist on Load displays clear friendly message without touching existing `localStorage`.
- **Final State**: Safe recovery and zero local data loss.

### [NF-007] Inline Study Modal AI Coach Without API Key or Answer
- **Preconditions**: Study Modal (`#study-drawer`) is open on `#study-tab-coach` (`AI Coach`), and no API key is saved or answer textarea is blank.
- **Action**: User views `#study-panel-coach` or clicks `"Evaluate My Answer"`.
- **Expected Result**: Shows provider readiness badge inline plus a `"Configure API Key"` action (which restores Study Modal context or lets the user return easily); empty answer or missing key shows clear inline validation error in `#study-coach-output` without clearing the question prompt.
- **Final State**: Safe validation and preserved study context.

---

## Edge Cases

### [EC-001] Restricted `localStorage` Resilience
- **Preconditions**: Browser throws `SecurityError` or `QuotaExceededError` on `localStorage` access.
- **Action**: App reads/writes mastery state, retro logs, personal links, or API key.
- **Expected Result**: Safe `try/catch` wrapper falls back to in-memory state without crashing UI.
- **Final State**: App remains usable in private/restricted contexts.

### [EC-002] XSS-Safe Rendering Across All Dynamic Text
- **Preconditions**: Custom JD text, retro notes, job descriptions, or AI responses contain `<script>`, `<img onerror=...>`, or HTML entities.
- **Action**: Escaping utility sanitizes all interpolated strings before DOM insertion.
- **Expected Result**: Displayed as harmless plain text; zero script execution.
- **Final State**: XSS-safe DOM.

### [EC-003] Skill & Keyword Boundary Matching in JD Matcher
- **Preconditions**: JD contains `"JavaScript"` (should not match `[Java]`), `"PL-400"`, `"Power Automate"`, `"D365"`, `"PCF"`, `"CDS"`.
- **Action**: `matchJobToQuestions` tokenizes and applies word-boundary matching.
- **Expected Result**: Accurately matches Power Platform tags/keywords without false substring positives.
- **Final State**: High-precision JD-to-question ranking.

### [EC-004] Question Bank & Free Resource Integrity Contract
- **Preconditions**: Curated question bank JSON loaded in tests/build.
- **Action**: Schema validator inspects all questions and attached resources.
- **Expected Result**: Every question has unique `id`, valid `profileId`, `tags.length >= 1`, non-empty `question`, `seniorAnswer`, `juniorTrap`; every curated resource has `isFree === true`, valid `https://` URL, non-empty `title` and `creator`.
- **Final State**: Guaranteed clean, zero-paywall curated dataset.

### [EC-005] Responsive Mobile Layout & Escape Key Drawer Handling
- **Preconditions**: Mobile viewport (`<= 640px` / `390×844`) or Study Modal / AI Coach / Cloud Sync drawer open.
- **Action**: User swipes skill-tag chips, filters/paginates questions, opens `#study-drawer` or `#ai-coach-drawer`, scrolls, or presses `Escape` / clicks overlay.
- **Expected Result**: Navbar controls and filter selects fit within viewport with zero horizontal page overflow (`scrollWidth <= innerWidth`); `.readiness-grid` renders as a horizontal swipeable row (`flex-wrap: nowrap; overflow-x: auto`); Study Modal expands to full-screen `100dvh` with single unified scroll (`overflow-y: auto` on `.study-body-split`), compact header, `2×2` tab grid, `>=16px` input text (no iOS zoom), and clean `Escape`/backdrop close.
- **Final State**: Comfortable single-handed mobile UX with zero horizontal overflow or nested scroll traps.

### [EC-006] Truncated Gist Content & Stale Cached Gist ID Recovery
- **Preconditions**: Cached `gistId` was deleted on GitHub (`404` on `PATCH`), or `GET /gists` returns `truncated: true`.
- **Action**: Save/Load runs against GitHub Gist API.
- **Expected Result**: `404` on cached `PATCH` clears stale ID, searches/creates a fresh secret Gist; `Load` fetches `GET /gists/{id}` when `truncated: true` so large backups never truncate.
- **Final State**: Reliable sync even for large backups or deleted Gists.

### [EC-007] Pagination Boundary Clamping & Filter Reset
- **Preconditions**: Filtered question list shrinks below previously active page number, or list is empty.
- **Action**: `paginateItems(items, page, pageSize)` computes slice and page bounds.
- **Expected Result**: Clamps `page` into `[1, Math.max(1, totalPages)]` and returns empty slice cleanly when `items.length === 0`.
- **Final State**: Never renders blank out-of-range pages.

### [EC-008] Background Page Scroll Lock While Modal or Drawer Is Open
- **Preconditions**: Any modal or side drawer (`#study-drawer`, `#ai-coach-drawer`, `#cloud-sync-drawer`) is opened or closed.
- **Action**: User scrolls inside or outside the active overlay; later closes the modal/drawer (`Close`, backdrop click, or `Escape`).
- **Expected Result**: Root `html`/`body` gets `.modal-open` (`overflow: hidden`) while any overlay drawer/modal is open so the background list cannot scroll behind it; closing restores normal scrolling cleanly.
- **Final State**: Zero background scroll bleed while any overlay is open.

### [EC-009] Atomic Cache-Busted Assets & Same-Origin Service Worker Scope
- **Preconditions**: Site rebuilt (`npm run build`) and deployed over GitHub Pages / static HTTP hosting where previous browser/SW caches exist.
- **Action**: User reloads (`F5`) right after deployment; `sw.js` intercepts requests and `syncRemote()` runs.
- **Expected Result**: Built `index.html` references versioned `styles.css?v=<hash>` and `app.js?v=<hash>` matching the build hash in `sw.js`, preventing HTML/JS version skew; `sw.js` only intercepts same-origin requests with `{ cache: 'no-cache' }` and never stalls cross-origin `Job_Bot` or AI API calls.
- **Final State**: Zero mixed-version JS/HTML crashes on refresh; answers render cleanly and sync settles quickly.

---

## Validation Rules
- `VR-001`: Custom resource URLs must parse via `new URL(...)` with protocol `http:` or `https:`.
- `VR-002`: Retro Vault entries require non-empty `company`, `question`, and valid rating (`1`–`5`).
- `VR-003`: Question IDs in a profile bank must be unique non-empty slugs.
- `VR-004`: Gemini API key is never written to build artifacts, git files, or URL query params in logs; stored only in client `localStorage`.

## Loading / State Transitions
- `ST-001`: `INIT` -> `LOADING_BRIDGE` -> (`LIVE_SYNCED` | `OFFLINE_SNAPSHOT`) -> `READY`.
- `ST-002`: AI Coach request: `IDLE` -> `SUBMITTING` -> (`SUCCESS` | `ERROR`).

## Recovery / Retry
- `RR-001`: Remote `fetch` to `profiles.json` / `jobs.json` uses a short (`2500ms`) timeout + `try/catch/finally` guard and offline short-circuit so it falls back silently to bundled snapshot without ever leaving `#sync-badge` stuck on `"Loading..."` or `"Syncing..."`; user can click "Sync" manually.
- `RR-002`: Gemini AI requests start at `gemini-3.8-flash` on every click and automatically cascade through active `flash` and `pro` models from `/v1beta/models` upon `503`, `429`, `404`, `5xx`, or empty responses without persisting fallback state across clicks.
- `RR-003`: Models returning `503`/`429` enter a temporary 2-minute in-memory cooldown so immediate follow-up clicks skip overloaded models in `0ms` and recover automatically after cooldown expiry; Gemini requests send `thinkingBudget: 0` (retrying without it if a model rejects the field with `400`) and enforce a per-model request timeout.

## Authentication / Authorization
- `AUTH-001`: Public static site requires no login; Gemini AI Coach uses optional user-supplied BYO API key via header/endpoint (`x-goog-api-key`) solely from browser `localStorage`.

## Regression Requirements
- `REG-001`: Running `npm run build` followed by `npm test` passes 100% of unit, integrity, and build artifact checks with zero TypeScript type errors (`tsc --noEmit`).

## Priority
- **P0 (V1 Core):** `HF-001`–`HF-008`, `HF-010`, `NF-001`, `NF-003`–`NF-005`, `EC-001`–`EC-004`, `VR-001`–`VR-004`.
- **P1 (V1 Enhanced):** `HF-009`, `NF-002`, `EC-005`.

## Implementation Notes
- Build script (`src/build.ts`) uses Node's `stripTypeScriptTypes` to compile modular TypeScript (`src/core/*`, `src/client/*`) into a single browser-safe `docs/app.js` that works both on GitHub Pages (`https://`) and local `file://` / `localhost`.
- Power Platform curated bank covers all 10 tags from `Job_Bot/src/profiles/powerPlatformProfile.ts`.

## Unverified Decisions
- Exact GitHub Pages URL for `Job_Bot` (`https://vishnu1562.github.io/Job_Bot/`) is inferred from the repository URL in `Job_Bot/README.md`; configurable via UI settings / constant and resiliently backed by bundled offline snapshots.
