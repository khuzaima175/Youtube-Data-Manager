# YT Tracker

> YT Tracker watches channels like yours, finds the videos that did much better than usual, and turns them into video ideas you haven't made yet.

## What it does

- **Home:** shows your top 3 video ideas for this week, your last 10 videos compared to your usual views, and recent hits from channels you follow.
- **Ideas:** lists real video ideas backed by proof videos (never single random keywords, and never your own channel as proof), with earned stacked labels (**Gap**, **Getting popular**, **Always popular**, **Do it again**), **Win Rate** vs total attempts, and optional AI deep teardowns.
- **Make a Video:** 3 simple steps — pick a **Title**, run the honest **Title Checker**, and write an **Outline** (with Gemini AI or a clearly labelled template).
- **My Plan:** 3-column board (**Ideas → Making → Published**) saved in Supabase, with **1-click Save to Plan** and **Ready-to-Plan** starter picks from your top ideas. Link a published video to see how it did after 7 days.
- **Channels:** tracks your channel and channels like yours across a wide `1600px` studio layout, with sortable benchmarks (hit rate, views/sub, velocity, latest hit) and a full channel page featuring a **6-card KPI strip** (Channel Views, Views/Sub, Hit Rate, Fastest Pace, Engagement, Cadence & Length), **All Videos** (default **4-column visual card grid** with a **Cards ↔ List** toggle, recessed 3-column Views/Likes/Comments + pace/like%/eng.% trays, full dates/age, live filtered slice summary, multi-metric sorting, and show-all pagination), **Their hits** (4-column hit cards using the same prominent stats tray), and **Analytics & Habits** (performance/growth charts, length sweet-spot buckets, and upload schedule).

See [docs/HOW_IT_WORKS.md](docs/HOW_IT_WORKS.md) for how hits, win rates, embeddings, proof strength, and labels work in plain English.

## AI & Intelligence Stack (Optional)

YT Tracker works cleanly without an AI key using lexical clustering and honest template fallbacks. When `GEMINI_API_KEY` is configured (or saved in Settings), [ai.py](ai.py) uses free-tier Google AI Studio models:

- **Embeddings:** `gemini-embedding-2` (768-dim MRL via `pgvector`, with `gemini-embedding-001` fallback) — mean-centered per niche to prevent topic collapse.
- **Fast bulk worker:** `gemini-3.5-flash-lite` (batched topic, angle, audience, and hook extraction).
- **Deep strategist:** `gemini-helium` (or user-selected `gemini-3.8-flash` / `gemini-3.5-flash-lite`) with automatic fallback for deep idea teardowns, comment pain points, thumbnail notes, and outlines.

## Setup in 5 steps

1. **Install Python packages:**
   ```bash
   pip install -r requirements.txt
   ```
2. **Create `.env` from `.env.example`** and fill in `YOUTUBE_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `APP_PASSWORD`, and `JOB_SECRET` (plus optional `GEMINI_API_KEY`).
3. **Run the database migrations** in the Supabase SQL Editor (both are safe to re-run):
   - [scripts/migration_simplify.sql](scripts/migration_simplify.sql)
   - [scripts/migration_v5_intelligence.sql](scripts/migration_v5_intelligence.sql) (enables `pgvector` 768-dim embeddings, metadata/AI columns, `match_videos_semantic` RPC, `idea_analyses`, and `search_demand_cache`)
4. **Start the app:**
   ```bash
   python server.py
   ```
   Open `http://localhost:5000` and follow the 3-step setup.
   - For production (`Procfile`), the app runs with `gunicorn server:app --bind 0.0.0.0:$PORT --workers 1 --threads 4 --timeout 120`, gzip response compression, slim channel payloads, server/client caching, parallel boot, and boot warmup.
5. **Daily updates (optional):** point a daily cron job (Railway Cron or GitHub Actions) at:
   ```http
   POST /api/jobs/daily-update
   X-Job-Secret: <your JOB_SECRET>
   ```

## Run tests

```bash
pytest -q
```

## Project layout

```text
app.py              # Flask setup, login guard, gzip compression, route registration
server.py           # Thin WSGI entrypoint for gunicorn
Procfile            # Production gunicorn command (1 worker, 4 threads, 120s timeout)
db.py               # All Supabase reads/writes, snapshots, and vector/analysis caches
youtube_client.py   # YouTube Data API v3 calls, metadata/tags, and quota counter
ideas.py            # The v5 intelligence brain (hits, lift, clustering, win rate, Title Checker)
ai.py               # Gemini Embedding 2 / 3.5-Flash-Lite / Helium helper with honest fallbacks
routes/             # auth, channels, ideas, jobs, plan, settings, shared
static/             # Plain HTML, 4 CSS files, 1 JS file per screen + client caching
scripts/            # Database migrations (including v5 pgvector) and backfill helpers
docs/HOW_IT_WORKS.md
docs/archive/       # Earlier specs and notes
```
