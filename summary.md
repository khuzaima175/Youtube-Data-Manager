# YT Tracker — Creator Intelligence Studio Summary

> **An honest, high-craft competitive intelligence engine and creative workspace for YouTube creators.**  
> Built to answer one question clearly: *"What video should I make next, why is it worth making, and how should I title, hook, and shoot it?"*

---

## Executive Summary

**YT Tracker** is a self-hosted, full-stack YouTube strategy and production workspace designed for solo creators, growing channels, and content strategists.

Instead of fake viral scores or overwhelming analytics jargon, YT Tracker combines **statistical discipline, transparent video evidence, and creator workflow ergonomics** inside a **Warm Obsidian & Studio Vermilion** cinema-editorial interface:
- Continuous competitor ingestion & outlier detection (WebSub push + automated polling fallback)
- Bayesian-stabilized topic & whitespace discovery (**Untapped Gems**, **Proven Hits**, **Rising Now**)
- Optional free-tier **Google Gemini AI Co-Pilot** (`google-genai` Interactions API) with structured built-in fallbacks
- Real-time packaging (**Title Sculptor**, **1-Click Video Blueprint**, and **My Pipeline** production tracker)

---

## Core Creator Workflow (`Overview` → `Competitors` → `Ideas` → `Studio`)

1. **Overview (Studio Command Center)**
   - **Honest KPIs & Upload Trajectory**: Subscribers, median long-form views, lifetime views, and 30-day upload cadence (displays neutral dashes instead of fake zeros when telemetry is building).
   - **Smart Next Move & AI Channel Coach**: Surfaces an untapped niche opportunity with competitor video examples, plus **"Ask AI Coach"** (`/api/ai/channel-coach`) to get 3 concrete next uploads (Tutorial, Story/Challenge, and YouTube Short) with opening hook lines.
   - **Breaking Out Across Your Niche**: 16:9 breakout cards showing recent competitor videos outperforming their usual channel baseline.

2. **Competitors (Discovery, Benchmarking & Forensics)**
   - **Unified Search + Niche Starter Chips**: Search by channel name, `@handle`, or URL, or click starter chips (`Tech & Coding`, `CAD & Engineering`, `Gaming`, `Personal Finance`, `Video Editing`, `Fitness`) to browse and track niche channels in two clicks.
   - **Cohort Benchmark & Floating Compare Dock**: Focus-preserving table search, recent trend sparklines, cohort activity strip, and multi-channel comparison dock.
   - **Channel Deep Dive**: Full-viewport inspector with 16:9 video cards, accurate Shorts vs. long-form classification, publishing timing forensics, and upload activity heatmap.

3. **Ideas (Topic Opportunity Engine)**
   - **Plain-English Filtering**: Browse **All Ideas**, **Untapped Gems**, **Proven Hits**, and **Rising Now**, backed by clickable reference videos and real channel view averages.
   - **Statistical Rigor**: Uses Empirical Bühlmann Credibility Shrinkage ($K=15$) and un-decayed Relative Performance Index ($\text{RPI}$) so one-off flukes never skew long-term topic rankings, paired with a collapsible **Competition Heat Matrix**.
   - **One Click to Production**: Jump directly from any topic card into **Craft Title →** or **Blueprint**.

4. **Studio (`Title Sculptor` | `Video Blueprint` | `My Pipeline`)**
   - **Title Sculptor**: Live 0–100 scoring across Length, Niche Fit, Curiosity Hook, and Clarity, plus a **50-Character Mobile Feed Preview** so hooks appear before mobile truncation.
   - **1-Click Video Blueprint (`/api/ai/video-blueprint`)**: Generates 3 title options, a spoken 15-second intro hook, thumbnail visual brief, timestamped retention chapter outline (Long-Form Tutorial, Story/Challenge, or YouTube Short ≤ 60s), and SEO description + tags.
   - **My Pipeline**: Visual production board (`Ideas` → `Production` → `Scheduled` → `Published`) with quick-add cards and live tab counters.

---

## Free-Tier Gemini AI Integration (`Settings → Gemini AI`)

- **Model Support**: Built on the `google-genai` Python SDK (`Interactions API`) supporting `gemini-3.5-flash-lite` (fast free-tier default) and `gemini-4-hydrogen`.
- **Flexible Configuration**: Configure via `GEMINI_API_KEY` in `.env` or paste a free key from Google AI Studio directly in **Settings → Gemini AI** and verify with **Save & Test Connection**. Stored API keys are masked in UI responses and excluded from git via `.gitignore`.
- **Zero-Key Graceful Fallback**: Every Co-Pilot endpoint (`/api/ai/channel-coach`, `/api/ai/video-blueprint`, `/api/ai/synthesize-titles`) automatically delivers crisp, format-aware built-in blueprints even without an external key configured.

---

## Architecture & Key Modules

```text
Youtube Data Manager/
├── server.py                      # Flask API, Hybrid WebSub + Polling, Gemini AI Co-Pilot, Outlier Radar
├── test_phase1_6.py               # Automated suite (22/22 backend & statistical invariant tests passing)
├── requirements.txt               # Python deps (Flask, supabase, fastembed, google-genai, etc.)
├── scripts/                       # Supabase PostgreSQL + pgvector HNSW schemas
└── static/
    ├── index.html                 # 4-Tab Studio Shell, Modals (Settings, AI Coach, Synthesizer, Glossary)
    ├── style.css                  # Stylesheet entry point
    ├── img/                       # Generated 16:9 studio & editorial backdrops
    ├── css/
    │   ├── variables.css          # Warm Obsidian & Studio Vermilion design tokens
    │   ├── studio-overhaul.css    # Cinema hero parallax, View Transitions, scroll reveals, glass modals
    │   └── ...                    # Modular UI, dashboard, studio, modal & print stylesheets
    └── js/
        ├── api.js                 # API client, cache hydration & Gemini/Co-Pilot endpoints
        ├── state.js               # DeepReactiveStore (WeakMap Proxy + rAF), thumbnail fallback & pipeline state
        ├── dashboard.js           # Overview command center & AI Channel Coach modal
        ├── channels.js            # Unified channel search, Niche Starters, benchmark table & 16:9 releases
        ├── nlp-topics.js          # Topic extraction, Bühlmann K=15 shrinkage, Blue Ocean & Heat Matrix
        ├── studio.js              # Title Sculptor, Video Blueprint Generator, AI Synthesizer & Kanban
        ├── deep-dive.js           # Channel forensics inspector, 16:9 video grid & growth timing
        ├── settings-inbox.js      # Studio Settings (Gemini AI, Workspace, Backup) & inbox popover
        ├── main.js                # View Transitions router, Command Palette (Ctrl+K) & Compare Dock
        └── ui/                    # reveal.js (scroll/parallax/spotlight), countup, tooltip, sheet, glossary
```

---

## Verification & Quality Status

- **Backend Tests**: `python -m pytest -v` passes **22/22 tests** in `test_phase1_6.py`, covering WebSub discovery, fallback polling, Bühlmann $K=15$ credibility shrinkage, mathematical invariants (`test_blue_ocean_production_code_invariant`), safe Gemini settings redaction, Video Blueprint generation, and AI Channel Coach responses.
- **Frontend Validation**: All 19 JavaScript modules pass `node --check` cleanly.
- **Browser QA**: Verified on both desktop (`1440×900`) and mobile (`390×844`) viewports with zero console errors, zero failed asset requests, verified image fallbacks, aligned matrices, unobstructed dropdowns, and zero horizontal overflow.
