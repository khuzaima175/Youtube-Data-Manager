-- ==============================================================================
-- YT Tracker v5 — Intelligence Engine Migration (pgvector 768-dim + AI Cache)
-- Run this in Supabase SQL Editor. Safe to run more than once (idempotent).
-- ==============================================================================

-- 1. Enable pgvector extension for Gemini Embedding 2 (768-dim MRL)
CREATE EXTENSION IF NOT EXISTS vector;

-- 2. Enrich videos table with free YouTube snippet metadata, embeddings & AI tags
ALTER TABLE videos
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS category_id TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS embedding vector(768),
  ADD COLUMN IF NOT EXISTS ai_topic TEXT,
  ADD COLUMN IF NOT EXISTS ai_angle TEXT,
  ADD COLUMN IF NOT EXISTS ai_audience TEXT,
  ADD COLUMN IF NOT EXISTS ai_hook TEXT,
  ADD COLUMN IF NOT EXISTS ai_tagged_at TIMESTAMPTZ;

-- If an older 384-dim embedding column existed from migration_pgvector.sql,
-- keep migration non-destructive and add embedding_768 if needed:
-- (Standard fresh/v4 tables get videos.embedding vector(768) directly above.)

CREATE INDEX IF NOT EXISTS idx_videos_ai_topic
  ON videos (ai_topic)
  WHERE ai_topic IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_videos_embedding_hnsw
  ON videos
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- 3. Semantic nearest-neighbor RPC for 768-dim Gemini Embedding 2 vectors
CREATE OR REPLACE FUNCTION match_videos_semantic(
  query_embedding vector(768),
  match_threshold float DEFAULT 0.68,
  match_count int DEFAULT 20,
  filter_channel_id text DEFAULT NULL
)
RETURNS TABLE (
  video_id text,
  channel_id text,
  title text,
  views bigint,
  similarity float
)
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN QUERY
  SELECT
    v.video_id,
    v.channel_id,
    v.title,
    v.views,
    (1 - (v.embedding <=> query_embedding))::float AS similarity
  FROM videos v
  WHERE v.embedding IS NOT NULL
    AND (filter_channel_id IS NULL OR v.channel_id = filter_channel_id)
    AND (1 - (v.embedding <=> query_embedding)) >= match_threshold
  ORDER BY v.embedding <=> query_embedding
  LIMIT match_count;
END;
$$;

-- 4. Cached deep idea teardowns (comment pain points, thumbnail autopsy, blueprint)
CREATE TABLE IF NOT EXISTS idea_analyses (
  idea_id TEXT PRIMARY KEY,
  idea_name TEXT NOT NULL DEFAULT '',
  analysis JSONB NOT NULL DEFAULT '{}'::jsonb,
  model TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_idea_analyses_updated
  ON idea_analyses (updated_at DESC);

-- 5. Cached YouTube Autocomplete search demand checks
CREATE TABLE IF NOT EXISTS search_demand_cache (
  query TEXT PRIMARY KEY,
  suggestions JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_search_demand_updated
  ON search_demand_cache (updated_at DESC);
