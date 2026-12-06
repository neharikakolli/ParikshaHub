CREATE TABLE IF NOT EXISTS scoring.republication_workflow(
    version TEXT PRIMARY KEY,
    state TEXT NOT NULL DEFAULT 'SCORING',
    expected_count INTEGER DEFAULT 0,
    scored_count INTEGER DEFAULT 0,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE OR REPLACE FUNCTION scoring.refresh_workflows()
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO scoring.republication_workflow(version)
    SELECT payload->>'version'
    FROM scoring.domain_event_inbox
    WHERE event_type='KeyCreated'
      AND payload->>'version' IS NOT NULL
    ON CONFLICT DO NOTHING;
    UPDATE scoring.republication_workflow w
    SET expected_count=(
        SELECT COUNT(*)
        FROM scoring.sheets s
        WHERE NOT EXISTS(
            SELECT 1 FROM scoring.attendance a
            WHERE a.candidate_id=s.id
              AND a.status='absent'
        )
    ),
    scored_count=(
        SELECT COUNT(*)
        FROM scoring.marks m
        JOIN scoring.sheets s ON s.id=m.id
        WHERE m.version=w.version
          AND NOT EXISTS(
              SELECT 1 FROM scoring.attendance a
              WHERE a.candidate_id=s.id
                AND a.status='absent'
          )
    ),
    updated_at=NOW()
    WHERE state NOT IN ('RELEASED');
    UPDATE scoring.republication_workflow w
    SET state=CASE
        WHEN EXISTS(
            SELECT 1 FROM scoring.publications p
            WHERE p.version=w.version
              AND p.release_at<=NOW()
        ) THEN 'RELEASED'
        WHEN EXISTS(
            SELECT 1 FROM scoring.publications p
            WHERE p.version=w.version
        ) THEN 'SCHEDULED'
        WHEN expected_count>0
         AND expected_count=scored_count
        THEN 'READY_FOR_APPROVAL'
        ELSE 'SCORING'
    END,
    updated_at=NOW()
    WHERE state<>'RELEASED';
END;
$$;