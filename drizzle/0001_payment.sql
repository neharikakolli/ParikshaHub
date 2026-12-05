CREATE SCHEMA IF NOT EXISTS simulator;
CREATE TABLE IF NOT EXISTS simulator.charges (
    id TEXT PRIMARY KEY,
    gateway TEXT UNIQUE NOT NULL,
    amount INTEGER NOT NULL CHECK (amount IN (0, 500)),
    status TEXT NOT NULL DEFAULT 'success',
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS application.fee_waivers (
    id TEXT PRIMARY KEY,
    approved_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS simulator.pending_callbacks (
    id TEXT PRIMARY KEY,
    payload JSONB NOT NULL,
    due_at TIMESTAMPTZ NOT NULL,
    delivered INTEGER NOT NULL DEFAULT 0
);
