DO $$
DECLARE
    s text;
    r text;
BEGIN
    FOREACH s IN ARRAY ARRAY[
        'application',
        'allocation',
        'scoring',
        'simulator'
    ]
    LOOP
        r := 'ph_' || s;
        IF NOT EXISTS(
            SELECT 1 FROM pg_roles
            WHERE rolname=r
        ) THEN
            EXECUTE format(
                'CREATE ROLE %I NOLOGIN',r
            );
        END IF;
        EXECUTE format(
            'GRANT USAGE ON SCHEMA %I TO %I',s,r
        );
        EXECUTE format(
            'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA %I TO %I',s,r
        );
        EXECUTE format(
            'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA %I TO %I',s,r
        );
        EXECUTE format(
            'ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I',s,r
        );
        EXECUTE format(
            'ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT USAGE, SELECT ON SEQUENCES TO %I',s,r
        );
    END LOOP;
END
$$;
DO $$
BEGIN
    IF NOT EXISTS(
        SELECT 1 FROM pg_roles
        WHERE rolname='ph_results'
    ) THEN
        CREATE ROLE ph_results NOLOGIN;
    END IF;
END
$$;
GRANT USAGE ON SCHEMA scoring TO ph_results;
GRANT SELECT ON scoring.result_read_model
TO ph_results;
REVOKE ALL ON SCHEMA application FROM ph_results;
REVOKE ALL ON SCHEMA allocation FROM ph_results;
REVOKE ALL ON SCHEMA simulator FROM ph_results;