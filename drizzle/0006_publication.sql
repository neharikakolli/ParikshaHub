ALTER TABLE scoring.publications
ADD COLUMN IF NOT EXISTS release_at TIMESTAMPTZ
NOT NULL DEFAULT NOW();
ALTER TABLE scoring.publications
ADD COLUMN IF NOT EXISTS reason TEXT
DEFAULT 'Initial publication';