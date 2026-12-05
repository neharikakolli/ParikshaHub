CREATE SCHEMA IF NOT EXISTS application;
CREATE SCHEMA IF NOT EXISTS allocation;
CREATE SCHEMA IF NOT EXISTS scoring;

-- Application service

CREATE TABLE IF NOT EXISTS application.candidates (
    id TEXT PRIMARY KEY,
    data JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS application.payments (
    id TEXT PRIMARY KEY,
    gateway TEXT UNIQUE NOT NULL
);

CREATE TABLE IF NOT EXISTS application.users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (
        role IN ('candidate', 'admin', 'evaluator')
    ),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Allocation service

CREATE TABLE IF NOT EXISTS allocation.seats (
    id TEXT PRIMARY KEY,
    centre TEXT
);

CREATE TABLE IF NOT EXISTS allocation.cards (
    id TEXT PRIMARY KEY,
    object_key TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS allocation.outbox (
    id TEXT PRIMARY KEY,
    payload JSONB NOT NULL,
    sent BOOLEAN DEFAULT FALSE
);

-- Scoring service

CREATE TABLE IF NOT EXISTS scoring.uploads (
    id TEXT,
    part INT,
    data JSONB,
    PRIMARY KEY (id, part)
);

CREATE TABLE IF NOT EXISTS scoring.sheets (
    id TEXT PRIMARY KEY,
    shift TEXT,
    object_key TEXT,
    answers JSONB
);

CREATE TABLE IF NOT EXISTS scoring.keys (
    version TEXT PRIMARY KEY,
    data JSONB
);

CREATE TABLE IF NOT EXISTS scoring.marks (
    version TEXT,
    id TEXT,
    shift TEXT,
    raw NUMERIC,
    wrong INT,
    PRIMARY KEY (version, id)
);

CREATE TABLE IF NOT EXISTS scoring.outbox (
    id TEXT PRIMARY KEY,
    payload JSONB NOT NULL,
    sent BOOLEAN DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS scoring.publications (
    version TEXT PRIMARY KEY,
    data JSONB NOT NULL,
    published_at TIMESTAMPTZ DEFAULT NOW()
);

-- Performance indexes

CREATE INDEX IF NOT EXISTS idx_allocation_outbox_pending
ON allocation.outbox (sent)
WHERE sent = FALSE;

CREATE INDEX IF NOT EXISTS idx_scoring_outbox_pending
ON scoring.outbox (sent)
WHERE sent = FALSE;

CREATE INDEX IF NOT EXISTS idx_scoring_marks_shift
ON scoring.marks (version, shift);