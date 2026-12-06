CREATE TABLE IF NOT EXISTS application.domain_outbox(
    event_id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    schema_version INTEGER NOT NULL DEFAULT 2,
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    dispatched_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS allocation.domain_outbox
(LIKE application.domain_outbox INCLUDING ALL);
CREATE TABLE IF NOT EXISTS scoring.domain_outbox
(LIKE application.domain_outbox INCLUDING ALL);
CREATE OR REPLACE FUNCTION public.capture_domain_event()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    data JSONB;
    event_id TEXT;
BEGIN
    IF TG_ARGV[0]='PaymentConfirmed' THEN
        data=jsonb_build_object(
            'candidateId',NEW.id
        );
    ELSIF TG_ARGV[0]='SeatAllocated' THEN
        data=jsonb_build_object(
            'candidateId',NEW.id,
            'centre',NEW.centre,
            'shift',NEW.shift,
            'revision',NEW.revision
        );
    ELSIF TG_ARGV[0]='SheetCompleted' THEN
        data=jsonb_build_object(
            'candidateId',NEW.id,
            'shift',NEW.shift,
            'objectKey',NEW.object_key
        );
    ELSIF TG_ARGV[0]='KeyCreated' THEN
        data=jsonb_build_object(
            'version',NEW.version
        );
    ELSIF TG_ARGV[0]='PublicationCreated' THEN
        data=jsonb_build_object(
            'version',NEW.version,
            'releaseAt',NEW.release_at,
            'reason',NEW.reason
        );
    ELSE
        RAISE EXCEPTION 'Unknown event type';
    END IF;
    event_id=md5(TG_ARGV[0] || data::text);
    EXECUTE format(
        'INSERT INTO %I.domain_outbox
        (event_id,event_type,schema_version,payload)
        VALUES($1,$2,2,$3)
        ON CONFLICT DO NOTHING',
        TG_TABLE_SCHEMA
    )
    USING event_id,TG_ARGV[0],
        jsonb_build_object('data',data);
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS payment_domain_event
ON application.payments;
CREATE TRIGGER payment_domain_event
AFTER INSERT ON application.payments
FOR EACH ROW EXECUTE FUNCTION
public.capture_domain_event('PaymentConfirmed');
DROP TRIGGER IF EXISTS allocation_domain_event
ON allocation.seats;
CREATE TRIGGER allocation_domain_event
AFTER INSERT OR UPDATE ON allocation.seats
FOR EACH ROW EXECUTE FUNCTION
public.capture_domain_event('SeatAllocated');
DROP TRIGGER IF EXISTS sheet_domain_event
ON scoring.sheets;
CREATE TRIGGER sheet_domain_event
AFTER INSERT ON scoring.sheets
FOR EACH ROW EXECUTE FUNCTION
public.capture_domain_event('SheetCompleted');
DROP TRIGGER IF EXISTS key_domain_event
ON scoring.keys;
CREATE TRIGGER key_domain_event
AFTER INSERT ON scoring.keys
FOR EACH ROW EXECUTE FUNCTION
public.capture_domain_event('KeyCreated');
DROP TRIGGER IF EXISTS publication_domain_event
ON scoring.publications;
CREATE TRIGGER publication_domain_event
AFTER INSERT ON scoring.publications
FOR EACH ROW EXECUTE FUNCTION
public.capture_domain_event('PublicationCreated');