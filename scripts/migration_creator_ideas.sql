-- Optional cloud persistence for the creator plan. Local saves work without it.
-- Workspace keys are random browser capabilities, hashed by the Flask server.
CREATE TABLE IF NOT EXISTS creator_ideas (
  workspace_key TEXT NOT NULL,
  id TEXT NOT NULL,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (workspace_key, id)
);
ALTER TABLE creator_ideas ENABLE ROW LEVEL SECURITY;
-- The existing server's service-role client owns access; no anonymous policies.
