# YT Tracker — Creator Intelligence Studio: Comprehensive Technical & Product Summary

> **An end-to-end YouTube competitive intelligence platform, statistical topic engine, and AI-assisted production studio.**  
> Engineered to take creators seamlessly from *"What should I make next?"* to a click-tested title, 15-second spoken hook, thumbnail visual brief, chapter outline, and tracked production pipeline — backed by transparent competitor data and zero fabricated metrics.

---

## 1. Executive Vision & Core Problems Solved

Growing on YouTube rarely fails because of camera gear; it fails because creators lose momentum to four structural blind spots:

1. **Topic Guesswork & Sample-Size Traps:** One-off viral videos confuse creators into chasing topics whose apparent "high average views" come from a single outlier or a massive channel's baseline subscriber advantage.
2. **Complexity & Dashboard Fatigue:** Most creator analytics tools bury beginner-friendly decisions beneath unreadable acronyms (`VRPI`, `RPI`), broken widgets, or noisy placeholder numbers (`0.0% Niche Share`, fake surge alerts).
3. **Packaging Disconnect:** Even strong video ideas fail when the title truncates awkwardly past YouTube's **~50-character mobile browse cutoff**, lacks a clear curiosity hook, or ships without a coherent thumbnail focal concept.
4. **Fragmented Toolchains:** Researching competitors in browser tabs, scoring titles in notes apps, scripting hooks in docs, and tracking uploads in spreadsheets breaks creative flow.

**YT Tracker (Studio Edition)** unifies all four stages inside a cohesive **Warm Obsidian & Studio Vermilion** cinema-editorial web app built on a zero-build **Flask + Vanilla ES6+ JS + Supabase** stack.

---

## 2. The 4-Screen Creator Workflow (`Overview` → `Competitors` → `Ideas` → `Studio`)

```mermaid
flowchart LR
    A["1. Overview<br/>KPIs, Trajectory & AI Channel Coach"] --> B["2. Competitors<br/>Niche Starters, Cohort Table & Deep Dive"]
    B --> C["3. Ideas<br/>Untapped Gems, Proven Hits & Heat Matrix"]
    C --> D["4. Studio<br/>Title Sculptor, Video Blueprint & Pipeline"]
    D --> A
```

### 2.1 Overview (`dashboard.js`)
- **Cinema Hero Command Center:** Uses a bespoke dark architectural studio backdrop (`static/img/hero-cinema-backdrop.jpg`) with rAF-throttled scroll parallax, active channel identity, one-click sync, and **Inspect Channel** entry into Deep Dive.
- **Honest KPI Cards:**
  - **Subscribers** (with exact cohort rank)
  - **Typical Video Views** (median of recent long-form uploads rather than outlier-skewed means)
  - **Lifetime Views** (explicitly labeled across published catalog, never mislabeled as 30-day velocity)
  - **Upload Rhythm** (days since last upload and trailing 30-day count)
- **Asymmetric Command Row:**
  - **Reactive Recent Upload Performance (`#dashGrowthCanvas`):** Chart.js 4.x trajectory that **never** redirects unexpectedly — clicking any data point in **Views** mode opens an inline **Video Spotlight** drawer (`#dashChartPreview`) with its 16:9 thumbnail, views, `% vs typical` badge, engagement %, **Build Follow-Up Blueprint**, **Sculpt Title**, and explicit **Watch on YouTube ↗**. Switching to **Uploads / Month** renders clickable bars: tapping a month highlights its bar, shows that month's thumbnails inline, and filters **Your Recent Uploads** below to those exact uploads (`Show All Months ×` to reset).
  - **Smart Next Move + Ask AI Coach:** Highlights a real untapped niche topic backed by clickable competitor video examples, alongside **Ask AI Coach** (`POST /api/ai/channel-coach`) for 3 personalized next uploads tailored to channel size and goal.
- **Breaking Out Across Your Niche:** 16:9 card grid surfacing recent competitor uploads (≤ 45 days old) performing ≥ 1.25× above their own median baseline, with 1-click **Draft Similar →** launch into Studio.
- **Your Recent Uploads:** Visual 16:9 upload cards synchronized with chart month filters, complete with performance ratio pills (`Above usual`, `Steady`, `Below usual`) and verified proxy thumbnails.

### 2.2 Competitors (`channels.js` + `deep-dive.js`)
- **Competitor Radar Cinema Hero & Clickable Cohort Cards:** Matches Overview, Ideas, and Studio with an architectural hero banner, CSV/refresh controls, and interactive Cohort Summary cards that jump directly into Deep Dive tabs.
- **Unified Search, Add & Niche Starter Packs:**
  - Single search/add shell (`#addInput` + `#addDropdown` layered above toolbars, with Escape and click-outside dismissal) supporting channel names, `@handles`, and URLs via `/api/channels/search-suggest`.
  - **Niche Starter Chips:** One-click starter tags (`Tech & Coding`, `CAD & Engineering`, `Gaming`, `Personal Finance`, `Video Editing`, `Fitness`) populate `#addInput` and open live autocomplete suggestions in seconds.
- **Table ↔ Cards Switcher & Focus-Preserving Filter:** Toggle smoothly between an upgraded benchmark **Table** (subscriber reach bars + mini 16:9 latest-upload previews) and visual **Cards**, while `#compTableFilter` preserves cursor focus on every keystroke and toggles channels into the floating glass **Compare Dock** (`#compareDock`).
- **Channel Deep Dive Overlay (`#page-channel`) — Full Catalog (Up to 500 Videos):** Automatically loads the full channel catalog via `ensureFullChannelVideos()` (`/api/channels/<id>/videos/full`, cached 4h server-side and in `localStorage`) across 5 interactive tabs:
  1. **Overview:** Top 5 long-form videos, engagement/cadence metrics, and an **interactive 90-Day Upload Pulse** with accurate 90-day upload & view counts — click any week bar to isolate **only that week's uploads** directly below (`Show Top Performing ×` to reset).
  2. **Videos:** Complete full-catalog grid (`All | Long-form | Shorts` powered by `classify_is_short`), live in-catalog search (`#ddVidSearchInput`), sorting (`Newest`, `Most Viewed`, `Velocity`), Series Detector franchises, and fallback-safe 16:9 thumbnails.
  3. **Growth:** Compact timeline notice above **Publishing Timing Forensics** and the **Upload Activity Heatmap**.
  4. **Compare:** Interactive metric selector pills (`Subscribers`, `Typical Views`, `Lifetime Views`, `Videos`, `Engagement %`), animated cohort leaderboard bars, Head-to-Head spotlight cards, and scrollable matrix.
  5. **Topics:** Interactive `.dd-topic-grid` topic cards (`Untapped Gap`, `You Lead`, `Shared Topic`); clicking any topic filters `#ddTopicVideosMount` below to show **only matching channel videos** alongside 1-click **Build Blueprint →** and **Craft Title**.

### 2.3 Ideas (`nlp-topics.js`)
- **Editorial Header (`radar-editorial-bg.jpg`), 3-Step Quick Guide & Hover Tooltips:** Opens directly with `Ideas Worth Making`, a 3-pillar **Quick Guide Strip** (`.guide-strip-3`), and rich hover/focus tooltips (`[data-tip]`) explaining **Untapped Gems**, **Proven Hits**, **Rising Now**, and performance multipliers (`typical_multiplier`) in plain English.
- **Evidence-First Cards:** Each card displays a plain-English rationale, Avg Views, Creator & video count, Your Videos coverage, clickable reference video thumbnails, and direct actions: **Craft Title →**, **Blueprint**, and **AI Title Ideas** (`sparkles`).
- **Stop-Word & Noise Sanitization:** Expanded `TOPIC_STOP` list, token length/digit filters, and unigram deduplication against matching bigrams eliminate non-topics (`"000"`, `"entire"`, HTML entities).
- **Collapsible Competition Map (`#radarMatrixPanel`):** Toggles the Topic Radar **Heat Matrix** (aligned `display: table-cell` empty and colored intensity cells across the top 8 channels) + strategic Gap/Moat chips without cluttering the initial view.

### 2.4 Creator Studio (`studio.js`)
Unified 3-tab creative suite (`Title Sculptor` | `Video Blueprint` | `My Pipeline`) with a top **How Creator Studio Works** 3-step guide strip:
1. **Title Sculptor:**
   - Instant local scoring (`0–100`) plus asynchronous backend refinement (`/api/intelligence/score-title` with `AbortController` cancellation) across **Length (25 pts)**, **Niche Fit (35 pts)**, **Curiosity Hook (25 pts)**, and **Clarity (15 pts)** — each wired with plain-English hover tooltips.
   - Always-populated clickable `+ keyword` niche chips (`#tlMissingTokensWrap`), clean wrapping **YouTube Mobile Feed Preview** (`#ytMobileThumbText` + **50-Character Mobile Fold** indicator), and **Concept Starters** synthesized from real niche topics.
2. **1-Click Video Blueprint (`POST /api/ai/video-blueprint`):**
   - Accepts any topic or working draft and targets **Long-Form Tutorial**, **Story / Challenge**, or **YouTube Short (≤ 60s)**.
   - Produces **3 Title Options** (each loadable into Title Sculptor in 1 click), a **First 15-Second Spoken Hook**, a **Thumbnail Visual Brief** (visual scene, 2–3 word bold overlay badge, color contrast), a timestamped **Retention Chapter Outline**, and an **SEO Description & Tags** pack — with **Copy Full Brief** and **Save to Pipeline**.
3. **My Pipeline:**
   - 4-column drag-and-drop production board (`Ideas` → `Production` → `Scheduled` → `Published`), inline quick-add form (`#quickIdeaTitle` + `#quickIdeaTopic`), live header badge count (`#studioPipelineTabCount`), best publishing slot hints for scheduled videos, and automatic published-video matching (`syncPipelineWithPublishedVideos`).

---

## 3. Optional Free-Tier Google Gemini AI Co-Pilot

YT Tracker treats external LLMs as an **optional power multiplier** rather than a hard requirement:

- **Modern SDK & Models (`google-genai >= 3.5.0`):** Uses the official `google-genai` `Interactions API` (`client.interactions.create(..., store=False)`) via `_call_gemini_json()` in [server.py](server.py), supporting:
  - `gemini-3.5-flash-lite` *(default, fastest free-tier option)*
  - `gemini-4-hydrogen` *(deeper creative/strategic synthesis)*
- **Two Easy Ways to Connect:**
  1. Set `GEMINI_API_KEY` in `.env` (takes priority as `source: "env"`).
  2. Open **Studio Settings → Gemini AI** (`#settingsModal`), click **Get free key** (`https://aistudio.google.com/apikey`), paste your `AIza...` key into the masked password input, pick a model, and click **Save & Test Connection**.
- **Security & Privacy Controls:**
  - `GET /api/settings/ai` and `GET /api/settings/get-webhook` **never** expose raw API keys (only a masked preview like `AIza...x9kQ`, `configured` boolean, and `source`).
  - `settings.json` is listed in [.gitignore](.gitignore) so locally saved credentials do not leak into future commits.
- **Zero-Key Resilience:** When no API key is configured (or if an upstream request times out/errors), `/api/ai/video-blueprint`, `/api/ai/channel-coach`, and `/api/llm/generate-titles` cleanly return structured, format-aware built-in strategy outputs (`"powered_by": "builtin"`).

---

## 4. Statistical, Mathematical & Algorithmic Foundations

### 4.1 Relative Performance Index ($\text{RPI}$) & Empirical Bühlmann Credibility ($K=15$)
YouTube topic averages suffer from extreme heavy-tailed viral variance: a topic covered once with a breakout can mislead creators. YT Tracker shrinks topic expectations toward a neutral niche prior ($\mu_0 = 1.0$) using actuarial Bühlmann credibility weighting:

$$\text{RPI}_{\text{raw}}(t) = \frac{1}{n_t} \sum_{v \in t} \frac{\text{Views}(v)}{\text{ChannelMedian}(v)}$$

$$Z = \frac{n}{n + K}, \quad K = 15$$

$$\text{RPI}_{\text{shrunken}} = Z \cdot \text{RPI}_{\text{raw}} + (1 - Z) \cdot 1.0$$

- **Empirical Estimator (`server.py:estimate_buhlmann_k` / `/api/topics/estimate-credibility`):** Computes within-cluster process variance ($\widehat{\text{EPV}}$) and between-cluster variance ($\widehat{\text{VHM}}$); when heavy-tailed viral variance drives $\widehat{\text{VHM}} \le 0$, it safely anchors on the domain prior $K = 15$.

### 4.2 Blue Ocean Discovery & Strict Zero-Decay Invariant

$$\text{Blue Ocean Score} = \frac{\text{RPI}_{\text{shrunken}}}{1 + \text{Supply}_{14\text{d}}}$$

Every topic with $n \ge 2$ is classified into a 2×2 demand/supply quadrant (`blue_ocean`, `red_ocean`, `emerging`, `saturated`). Crucially, **age decay is strictly excluded** from `blueOceanScore` and `shrunkenRpi` so proven evergreen topics never lose opportunity rank over time — enforced by AST and source assertions in `test_phase1_6.py::test_blue_ocean_production_code_invariant`.

### 4.3 Velocity-Weighted RPI ($\text{VRPI}$) for Fresh Drop Ranking
To compare a 2-day-old upload fairly against a 20-day-old upload in live activity feeds and Outlier Radar:

$$V = \frac{\text{Views}}{\max(0.04,\ \text{DaysSincePublish})}, \qquad \text{VRPI}_{\text{raw}} = \frac{V}{\max(1,\ \text{BaselineViews} / 30)}$$

$$\text{VRPI} = \text{VRPI}_{\text{raw}} \cdot \begin{cases} 1.0 & \text{if Age} \le 7\text{d} \\ \dfrac{1}{\sqrt{1 + (\text{Age} - 7) / 21}} & \text{if Age} > 7\text{d} \end{cases}$$

### 4.4 Competitive Moats, Copycats & Timing Forensics
- **Jaccard Moat & Overlap (`nlp-topics.js`):** Compares normalized title tokens across tracked channels to identify **Shared Overlap**, **Competitor Monopoly Topics**, **Unique Moats**, and **Traffic Shadow / Collision** windows ($\pm 24\text{h}$ overlaps from larger competitors).
- **Shorts Classification (`server.py:classify_is_short` + `state.js:isYouTubeShort`):** Accounts for YouTube Data API's letterboxed `1280×720` Shorts thumbnails by inspecting duration (`≤ 62s`), `#short`/`#shorts` tags (up to `183s`), and portrait thumbnail aspect ratios.
- **Publishing Timing Forensics (`timing.js`):** Filters out immature launch spikes (`< 3d`) and old SEO decay (`> 180d`), progressively unlocking a 7-day strip (≥ 10 uploads) and 7×12 timezone-normalized hourly heatmap (≥ 30 uploads with confidence hatching).

---

## 5. Backend Resilience & Hybrid Data Pipeline

- **Hybrid Drop Discovery:** Combines zero-quota Google WebSub (PubSubHubbub Atom XML webhooks on `/api/webhooks/youtube-sub`) with a resilient uploads-playlist polling fallback (`/api/cron/poll-channels-fallback`, 1 unit per channel poll).
- **Pacific Time Quota Ledger & 85% Circuit Breaker:** Tracks API unit consumption on US Pacific Time (`America/Los_Angeles` via Python `zoneinfo`, handling PST/PDT automatically) and throttles non-essential background backfills above 85% daily quota while protecting T+24h and T+168h milestone snapshots against survivorship bias.
- **Supabase Cloud Persistence + `pgvector` HNSW:** Stores channels, videos, snapshot schedules (`T+2h`, `T+24h`, `T+168h`), range-partitioned `video_snapshots_v4`, materialized views (`channel_baselines_v2m_168h`), and 384-d FastEmbed (`all-MiniLM-L6-v2`) embeddings indexed with HNSW (`m=16`, `ef_construction=64`).
- **Thumbnail Proxy & Fallback Chain (`server.py:/api/img-proxy` + `state.js:ytThumbError` + avatar fallback):** Server-side `/api/img-proxy` caches thumbnails for 1 hour and automatically falls back from `404` `maxresdefault.jpg` to `hqdefault.jpg` before responding; on client error, `ytThumbError` steps through `hqdefault.jpg` → `mqdefault.jpg` → styled `.vid-thumb-fallback` placeholder, while creator avatars fall back to styled initial badges.

---

## 6. Design System, Motion & Frontend Architecture

- **Visual Tokens ([variables.css](static/css/variables.css), [studio-overhaul.css](static/css/studio-overhaul.css)):**
  - Surfaces: Warm Obsidian `#08080a`, `#111114`, `#17171c` with crisp subtle hairline borders.
  - Accents: Studio Vermilion (`#ff3b30`), Amber (`#f59e0b`), Emerald (`#10b981`).
  - Typography: `Instrument Serif` (italic display emphasis), `Plus Jakarta Sans` (clean UI & copy), `JetBrains Mono` (tabular metrics & timestamps).
- **Cinema Motion Engine ([reveal.js](static/js/ui/reveal.js), [main.js](static/js/main.js)):**
  - `document.startViewTransition()` on primary route navigation (`sp()`).
  - Top `#scrollProgressBar`, hero backdrop `--py` parallax, masked `.scroll-text` reveals, progressive `.scroll-fill-text` illumination, pointer-tracked `.spot-card` radial spotlights, `.btn-acc` diagonal hover sheen, and spring/slide modal transitions — all honoring `@media (prefers-reduced-motion: reduce)`.
- **Zero-Build Reactive State ([state.js](static/js/state.js), [api.js](static/js/api.js)):**
  - `DeepReactiveStore` uses a `WeakMap` Proxy and `requestAnimationFrame` batching for glitch-free 60fps updates; `_hydrateEnrichRecord()` restores `localStorage` metrics and `_fullVidsCache` preserves full 500-video channel catalogs across refreshes.
- **Accessible & Mobile-Ready:** Full keyboard navigation (`⌘K`/`Ctrl+K`, `1–4`, `?`, `Esc` from any focused input or open dropdown) and responsive layout verified down to `390×844` with zero horizontal overflow.

---

## 7. API & Codebase Reference

### Key Backend Endpoints (`server.py`)
| Category | Endpoints | Purpose |
| :--- | :--- | :--- |
| **Channels & Videos** | `GET /api/channels`, `POST /api/channels/add`, `DELETE /api/channels/<id>`, `POST /api/channels/<id>/refresh`, `POST /api/channels/<id>/set-primary`, `GET /api/channels/<id>/videos`, `GET /api/channels/<id>/videos/full`, `GET /api/channels/search-suggest` | Cohort management, cached ingestion, autocomplete & full video catalogs |
| **Gemini AI & Settings** | `GET/POST /api/settings/ai`, `POST /api/settings/ai/test`, `GET/POST /api/settings/get-webhook` & `/save-webhook`, `POST /api/settings/test-webhook` | Free-tier Gemini API config (masked key reads), connection verification & Discord/Slack alerts |
| **Creator Co-Pilot** | `POST /api/ai/video-blueprint`, `POST /api/ai/channel-coach`, `POST /api/llm/generate-titles`, `POST /api/intelligence/score-title`, `POST /api/mine-voids-batch` | Format-aware blueprints, 3-move coaching, archetype synthesis, CTR scoring & void mining |
| **Analytics & Topics** | `POST /api/topics/semantic-clusters`, `POST /api/topics/estimate-credibility`, `POST /api/recalculate-topic-metrics`, `GET /api/velocity/trending`, `GET /api/channel-baselines`, `POST /api/videos/sync` | FastEmbed clustering, Bühlmann $K$ estimation, Blue Ocean metrics & Supabase syncing |
| **Discovery & Cron** | `GET/POST /api/webhooks/youtube-sub`, `GET/POST /api/cron/poll-channels-fallback`, `GET/POST /api/cron/process-snapshots`, `GET/POST /api/cron/refresh-baselines`, `GET/POST /api/cron/check-outliers`, `POST /api/cron/snapshot-velocity` | WebSub push, playlist poll fallback, snapshot workers & automated breakout webhooks |
| **Utilities** | `GET /api/img-proxy`, `GET /api/export/csv`, `GET /api/snapshots`, `GET /ping` | Cached image proxy, CSV export, longitudinal snapshots & health check |

### Repository Map
- `server.py` — Flask server, YouTube Data API v3 integration, Supabase persistence, WebSub/cron workers, Gemini AI & statistical estimators.
- `test_phase1_6.py` — Automated pytest suite (**22/22 tests**) validating WebSub, polling fallback, Bühlmann $K=15$ credibility shrinkage, mathematical invariants, safe AI key redaction, Video Blueprints, and AI Channel Coach.
- `scripts/` — SQL migrations (`schema_v2.sql`, `migration_pgvector.sql`, `migration_v4_schema.sql`) and utility scripts (`apply_phase1_skin.py`, `backfill_videos.py`, `build_inventory.py`).
- `static/index.html`, `static/style.css`, `static/img/*`, `static/css/*`, `static/js/*` — Modular frontend shell, Studio Overhaul styling, custom 16:9 studio assets, and 19 ES6 JavaScript modules.

---

## 8. Verification Status

| Check | Result | Scope |
| :--- | :--- | :--- |
| **JavaScript Syntax (`node --check`)** | **19 / 19 Passed** | Every file under `static/js/` |
| **Backend Automated Suite (`pytest`)** | **22 / 22 Passed** | `test_phase1_6.py` (including statistical invariant + AI Co-Pilot tests) |
| **Live Browser QA (`1440×900` & `390×844`)** | **0 Console Errors · 0 HTTP ≥ 400** | Overview, Competitors + Deep Dive, Ideas + Heat Matrix, Studio (Title Sculptor, Video Blueprint, Pipeline), Settings (`Gemini AI`), AI Channel Coach, Command Palette (`Ctrl+K`), and Mobile `390×844` responsiveness |
