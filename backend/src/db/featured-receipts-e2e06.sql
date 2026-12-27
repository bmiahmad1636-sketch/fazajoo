-- Run inside one installer transaction, after HP03. Never infer a payment from an audit row.
SELECT pg_advisory_xact_lock(5731, 3003);
LOCK TABLE featured_showcase_bookings IN ACCESS EXCLUSIVE MODE;
LOCK TABLE featured_showcase_audit IN SHARE ROW EXCLUSIVE MODE;

CREATE OR REPLACE FUNCTION featured_ref_key_e2e06(ref text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT lower(regexp_replace(translate(ref,
     '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩كيى','01234567890123456789کیی'),
     U&'[[:space:]\00A0\200B-\200F\202A-\202F\2060\2066-\2069\FEFF]+','','g') COLLATE "C")
$$;

-- A set of reserved keys, not a financial ledger. Existing duplicates remain untouched.
CREATE TABLE IF NOT EXISTS featured_reserved_refs_e2e06 (ref_key text PRIMARY KEY CHECK (ref_key <> ''));
CREATE OR REPLACE VIEW featured_ref_sources_e2e06 AS
 SELECT featured_ref_key_e2e06(payment_reference) ref_key, false AS orphan
 FROM featured_showcase_bookings WHERE payment_mode='manual_verified'
 UNION ALL
 SELECT featured_ref_key_e2e06(metadata->>'reference'), true
 FROM featured_showcase_audit WHERE action='booking_created' AND booking_id IS NULL
 AND metadata->>'paymentMode'='manual_verified';

INSERT INTO featured_reserved_refs_e2e06(ref_key)
 SELECT DISTINCT ref_key FROM featured_ref_sources_e2e06 WHERE ref_key <> ''
 ON CONFLICT DO NOTHING;

-- Review only. No raw references, notes, owner identifiers or amounts in the report.
CREATE OR REPLACE VIEW featured_review_e2e06 AS
 SELECT count(*) FILTER (WHERE orphan)::int AS detached,
        count(*) FILTER (WHERE coalesce(ref_key,'')='')::int AS missing,
        (SELECT count(*)::int FROM (SELECT ref_key FROM featured_ref_sources_e2e06
          WHERE ref_key <> '' GROUP BY ref_key HAVING count(*)>1) repeated) AS duplicates
 FROM featured_ref_sources_e2e06;

ALTER TABLE featured_showcase_bookings
  ADD COLUMN IF NOT EXISTS deleted_space_id uuid,
  ALTER COLUMN space_id DROP NOT NULL,
  DROP CONSTRAINT IF EXISTS featured_showcase_bookings_space_id_fkey;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='featured_showcase_bookings'::regclass
           AND confrelid='spaces'::regclass AND contype='f') THEN
   RAISE EXCEPTION 'E2E06 unexpected legacy listing constraint';
 END IF;
END $$;
ALTER TABLE featured_showcase_bookings ADD CONSTRAINT featured_showcase_bookings_space_id_fkey
  FOREIGN KEY(space_id) REFERENCES spaces(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION featured_keep_e2e06() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE k text;
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.space_id IS NULL OR NEW.deleted_space_id IS NOT NULL THEN
      RAISE EXCEPTION 'E2E06 invalid booking target';
    END IF;
    IF NEW.payment_mode='manual_verified' THEN
      k := featured_ref_key_e2e06(NEW.payment_reference);
      IF coalesce(k,'')='' THEN RAISE EXCEPTION 'E2E06 missing reference' USING ERRCODE='P0601'; END IF;
      INSERT INTO featured_reserved_refs_e2e06(ref_key) VALUES(k) ON CONFLICT DO NOTHING;
      IF NOT FOUND THEN RAISE EXCEPTION 'E2E06 reference already recorded' USING ERRCODE='P0602'; END IF;
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.id,NEW.amount_rials,NEW.payment_mode,NEW.payment_reference,NEW.deleted_space_id)
      IS DISTINCT FROM (OLD.id,OLD.amount_rials,OLD.payment_mode,OLD.payment_reference,OLD.deleted_space_id)
      OR (NEW.space_id IS NOT NULL AND NEW.space_id IS DISTINCT FROM OLD.space_id) THEN
    RAISE EXCEPTION 'E2E06 booking identity is immutable';
  END IF;
  IF NEW.space_id IS NULL THEN
    IF OLD.space_id IS NOT NULL THEN
      NEW.deleted_space_id := OLD.space_id;
      NEW.updated_at := now();
    END IF;
    IF NEW.status IN ('active','queued') THEN NEW.status := 'cancelled'; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS featured_keep_e2e06 ON featured_showcase_bookings;
CREATE TRIGGER featured_keep_e2e06 BEFORE INSERT OR UPDATE ON featured_showcase_bookings
 FOR EACH ROW EXECUTE FUNCTION featured_keep_e2e06();

CREATE OR REPLACE FUNCTION featured_detach_e2e06() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO featured_showcase_audit(id,booking_id,action) VALUES(gen_random_uuid(),NEW.id,'space_deleted');
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS featured_detach_e2e06 ON featured_showcase_bookings;
CREATE TRIGGER featured_detach_e2e06 AFTER UPDATE OF space_id ON featured_showcase_bookings
 FOR EACH ROW WHEN (OLD.space_id IS NOT NULL AND NEW.space_id IS NULL)
 EXECUTE FUNCTION featured_detach_e2e06();
