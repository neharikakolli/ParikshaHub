CREATE TABLE IF NOT EXISTS scoring.publication_audit (
    version TEXT PRIMARY KEY,
    revision INTEGER NOT NULL UNIQUE,
    previous_version TEXT,
    reason TEXT NOT NULL,
    normalization JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS scoring.mark_trace (
    version TEXT NOT NULL,
    candidate_id TEXT NOT NULL,
    sheet_object_key TEXT,
    key_version TEXT NOT NULL,
    shift TEXT,
    raw NUMERIC,
    wrong INTEGER,
    normalized NUMERIC,
    merit_rank INTEGER,
    previous_rank INTEGER,
    PRIMARY KEY(version,candidate_id)
);