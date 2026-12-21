-- Apply once with the old writers stopped, before accepting B13 traffic.
-- No historical activation timestamps exist. Establish a conservative cutoff
-- for existing rows, leaving all pre-existing fields and notifications alone.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE smart_searches
  ADD COLUMN IF NOT EXISTS notify_after TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp();
COMMIT;
