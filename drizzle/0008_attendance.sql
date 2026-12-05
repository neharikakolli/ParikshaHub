CREATE TABLE IF NOT EXISTS scoring.attendance (
    candidate_id TEXT PRIMARY KEY,
    centre TEXT NOT NULL,
    shift TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('present','absent')),
    sequence BIGINT NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL,
    synced_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS scoring.attendance_events (
    event_id TEXT PRIMARY KEY,
    payload JSONB NOT NULL,
    received_at TIMESTAMPTZ DEFAULT NOW()
);