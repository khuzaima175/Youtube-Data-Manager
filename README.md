# YT Tracker

> YT Tracker watches channels like yours, finds the videos that did much better than usual, and turns them into video ideas you haven't made yet.

## What it does

- **Home:** shows your top 3 video ideas for this week, your last 10 videos compared to your usual views, and recent hits from channels you follow.
- **Ideas:** lists real video ideas backed by proof videos (never single random keywords, and never your own channel as proof).
- **Make a Video:** 3 simple steps — pick a **Title**, run the honest **Title Checker**, and write an **Outline** (with Gemini AI or a clearly labelled template).
- **My Plan:** 3-column board (**Ideas → Making → Published**) saved in Supabase. Link a published video to see how it did after 7 days.
- **Channels:** tracks your channel and channels like yours, with a 3-tab channel page (**Videos**, **Their hits**, **Upload habits**).

See [docs/HOW_IT_WORKS.md](docs/HOW_IT_WORKS.md) for how hits, proof strength, and labels work in plain English.

## Setup in 5 steps

1. **Install Python packages:**
   ```bash
   pip install -r requirements.txt
   ```
2. **Create `.env` from `.env.example`** and fill in `YOUTUBE_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `APP_PASSWORD`, and `JOB_SECRET` (plus optional `GEMINI_API_KEY`).
3. **Run the database migration:** paste [scripts/migration_simplify.sql](scripts/migration_simplify.sql) into the Supabase SQL Editor and run it.
4. **Start the app:**
   ```bash
   python server.py
   ```
   Open `http://localhost:5000` and follow the 3-step setup.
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
app.py              # Flask setup, login guard, route registration
server.py           # Thin WSGI entrypoint for gunicorn
db.py               # All Supabase reads/writes
youtube_client.py   # YouTube Data API v3 calls and quota counter
ideas.py            # The single brain (hits, groups, proof, Title Checker)
ai.py               # Optional Gemini helper with honest template fallbacks
routes/             # auth, channels, ideas, plan, settings, jobs
static/             # Plain HTML, 4 small CSS files, 1 JS file per screen
docs/HOW_IT_WORKS.md
docs/archive/       # Earlier specs and notes
```
