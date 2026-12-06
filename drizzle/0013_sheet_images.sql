CREATE TABLE IF NOT EXISTS scoring.sheet_images (
    candidate_id TEXT PRIMARY KEY,
    object_key TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    media_type TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);