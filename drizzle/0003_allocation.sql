CREATE TABLE IF NOT EXISTS allocation.candidates (
    id TEXT PRIMARY KEY,
    data JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS allocation.centres (
    id TEXT PRIMARY KEY,
    data JSONB NOT NULL,
    cancelled BOOLEAN DEFAULT FALSE
);
CREATE SEQUENCE IF NOT EXISTS allocation.card_revision
START WITH 2;
ALTER TABLE allocation.seats
ADD COLUMN IF NOT EXISTS photo TEXT;