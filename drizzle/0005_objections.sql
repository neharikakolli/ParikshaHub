CREATE TABLE IF NOT EXISTS scoring.objections (
    id TEXT PRIMARY KEY,
    candidate_id TEXT NOT NULL,
    key_version TEXT NOT NULL,
    question INTEGER NOT NULL CHECK (question BETWEEN 1 AND 150),
    reason TEXT NOT NULL,
    amount INTEGER NOT NULL DEFAULT 100 CHECK (amount=100),
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(candidate_id, key_version, question)
);
CREATE TABLE IF NOT EXISTS scoring.refunds (
    objection_id TEXT PRIMARY KEY
        REFERENCES scoring.objections(id),
    amount INTEGER NOT NULL CHECK (amount=100),
    created_at TIMESTAMPTZ DEFAULT NOW()
);