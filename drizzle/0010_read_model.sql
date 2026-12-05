CREATE TABLE IF NOT EXISTS scoring.result_read_model (
    version TEXT NOT NULL,
    candidate_id TEXT NOT NULL,
    data JSONB NOT NULL,
    release_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY(version,candidate_id)
);
INSERT INTO scoring.result_read_model
(version,candidate_id,data,release_at)
SELECT p.version, r->>'id', r, p.release_at
FROM scoring.publications p
CROSS JOIN LATERAL jsonb_array_elements(p.data) r
ON CONFLICT DO NOTHING;