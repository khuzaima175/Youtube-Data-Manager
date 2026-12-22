-- ==============================================================================
-- YT Tracker — Simplified Schema Migration
-- Run this in Supabase SQL Editor. Safe to run more than once.
-- ==============================================================================

-- 1. Clear "this is my channel" flag on channels
ALTER TABLE channels
  ADD COLUMN IF NOT EXISTS is_mine BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE channels
  SET is_mine = COALESCE(is_primary, FALSE)
  WHERE is_mine IS FALSE AND is_primary IS TRUE;

-- 1b. Per-video cache table (in case schema_v2.sql was never run)
CREATE TABLE IF NOT EXISTS videos (
  video_id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  published_at TIMESTAMPTZ NOT NULL,
  duration_seconds INT,
  views BIGINT NOT NULL DEFAULT 0,
  likes BIGINT DEFAULT 0,
  comments BIGINT DEFAULT 0,
  thumbnail_url TEXT,
  thumbnail_width INT,
  thumbnail_height INT,
  is_short BOOLEAN DEFAULT FALSE,
  first_synced_at TIMESTAMPTZ DEFAULT NOW(),
  last_synced_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_videos_channel ON videos(channel_id);
CREATE INDEX IF NOT EXISTS idx_videos_published ON videos(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_videos_is_short ON videos(is_short);

-- 2. Saved video plan (replaces browser localStorage My Pipeline)
CREATE TABLE IF NOT EXISTS plan_items (
  id TEXT PRIMARY KEY,
  idea_id TEXT,
  idea_name TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  stage TEXT NOT NULL DEFAULT 'ideas' CHECK (stage IN ('ideas', 'making', 'published')),
  format TEXT NOT NULL DEFAULT 'tutorial',
  outline JSONB DEFAULT '{}'::jsonb,
  notes TEXT NOT NULL DEFAULT '',
  linked_video_id TEXT,
  linked_video_title TEXT,
  linked_video_published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_plan_items_stage ON plan_items(stage);
CREATE INDEX IF NOT EXISTS idx_plan_items_updated ON plan_items(updated_at DESC);

-- 3. Ideas you clicked "Not interested" on
CREATE TABLE IF NOT EXISTS dismissed_ideas (
  idea_id TEXT PRIMARY KEY,
  idea_name TEXT NOT NULL DEFAULT '',
  dismissed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. App settings in database (replaces settings.json on disk)
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Daily view snapshots for videos younger than 60 days
CREATE TABLE IF NOT EXISTS video_snapshots (
  video_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  snapshot_date DATE NOT NULL DEFAULT CURRENT_DATE,
  views BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (video_id, snapshot_date)
);

CREATE INDEX IF NOT EXISTS idx_video_snapshots_date ON video_snapshots(snapshot_date DESC);

-- 6. Daily YouTube API quota tracker
CREATE TABLE IF NOT EXISTS quota_ledger (
  ledger_date TEXT PRIMARY KEY,
  units_spent INT NOT NULL DEFAULT 0,
  circuit_breaker_active BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
