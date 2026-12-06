CREATE TABLE IF NOT EXISTS scoring.objection_payments (
    objection_id TEXT PRIMARY KEY
        REFERENCES scoring.objections(id),
    amount INTEGER NOT NULL CHECK (amount=100),
    status TEXT NOT NULL
        CHECK (status IN ('paid','refunded')),
    created_at TIMESTAMPTZ DEFAULT NOW()
);