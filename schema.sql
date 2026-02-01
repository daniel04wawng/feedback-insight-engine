-- Feedback Insight Engine: D1 Schema
-- Single table design: raw + enriched fields in one row
-- Nullable enriched fields indicate "pending analysis" state

CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    
    -- Raw input fields (populated on ingest)
    source TEXT NOT NULL,           -- e.g., "slack", "github", "discord"
    source_id TEXT,                 -- original ID from source system (for dedup)
    raw_text TEXT NOT NULL,         -- original feedback text
    created_at TEXT DEFAULT (datetime('now')),
    
    -- Enriched fields (populated by Workers AI analysis)
    theme TEXT,                     -- canonical theme: performance|reliability|dx|pricing|docs|other
    urgency INTEGER,                -- 1-5 scale (5 = blocking)
    impact INTEGER,                 -- 1-5 scale (5 = many users affected)
    evidence_quote TEXT,            -- LLM-extracted key quote for exec summaries
    analyzed_at TEXT                -- timestamp when AI analysis completed
);

-- Index for fast aggregation queries
CREATE INDEX IF NOT EXISTS idx_feedback_theme ON feedback(theme);
CREATE INDEX IF NOT EXISTS idx_feedback_source ON feedback(source);
