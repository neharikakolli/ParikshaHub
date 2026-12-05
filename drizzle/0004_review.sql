CREATE TABLE IF NOT EXISTS scoring.manual_review (
    id TEXT PRIMARY KEY,
    shift TEXT NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    reviewed_by TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    reviewed_at TIMESTAMPTZ
);