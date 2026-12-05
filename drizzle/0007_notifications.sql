CREATE TABLE IF NOT EXISTS scoring.notifications (
    id TEXT PRIMARY KEY,
    candidate_id TEXT NOT NULL,
    version TEXT NOT NULL,
    channel TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(candidate_id,version,channel)
);
CREATE TABLE IF NOT EXISTS simulator.deliveries (
    id TEXT PRIMARY KEY,
    channel TEXT NOT NULL,
    delivered BOOLEAN NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);