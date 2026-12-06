CREATE TABLE IF NOT EXISTS scoring.normalization_versions(
    normalization_id BIGSERIAL PRIMARY KEY,
    publication_version TEXT NOT NULL UNIQUE,
    parameters JSONB NOT NULL,
    reason TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
INSERT INTO scoring.normalization_versions(
    publication_version,parameters,reason
)
SELECT version,normalization,reason
FROM scoring.publication_audit
ORDER BY revision
ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION scoring.capture_normalization()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO scoring.normalization_versions(
        publication_version,parameters,reason
    )
    VALUES(
        NEW.version,NEW.normalization,NEW.reason
    )
    ON CONFLICT DO NOTHING;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS normalization_version_capture
ON scoring.publication_audit;
CREATE TRIGGER normalization_version_capture
AFTER INSERT ON scoring.publication_audit
FOR EACH ROW
EXECUTE FUNCTION scoring.capture_normalization();
CREATE OR REPLACE VIEW scoring.versioned_mark_trace AS
SELECT
    t.*,
    n.normalization_id
FROM scoring.mark_trace t
JOIN scoring.normalization_versions n
ON n.publication_version=t.version;
CREATE TABLE IF NOT EXISTS public.system_clock(
    id INTEGER PRIMARY KEY CHECK(id=1),
    fixed_time TIMESTAMPTZ
);
INSERT INTO public.system_clock(id,fixed_time)
VALUES(1,NULL)
ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION public.exam_now()
RETURNS TIMESTAMPTZ
LANGUAGE sql STABLE
AS $$
    SELECT COALESCE(
        (SELECT fixed_time
         FROM public.system_clock WHERE id=1),
        NOW()
    );
$$;
GRANT SELECT ON public.system_clock TO ph_results;
GRANT EXECUTE ON FUNCTION public.exam_now() TO ph_results;