-- B15. Run after B13 with all old writers stopped. Do not mix versions.
BEGIN;
SET LOCAL lock_timeout = '5s';
-- Smart search can be the first request, before either catalog or trust routes.
ALTER TABLE spaces ADD COLUMN IF NOT EXISTS price_type VARCHAR(20) NOT NULL DEFAULT 'monthly';
CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);

ALTER TABLE smart_search_notifications
  ADD COLUMN IF NOT EXISTS shared_delivery BOOLEAN NOT NULL DEFAULT FALSE;
-- Existing rows remain false. All subsequent inserts default to shared.
ALTER TABLE smart_search_notifications ALTER COLUMN shared_delivery SET DEFAULT TRUE;
-- Keep the original search id as a compatibility reference while it exists.
-- Never cascade a follow deletion into another follow's notification history.
DO $$
DECLARE old_fk name;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute
      WHERE attrelid='smart_searches'::regclass AND attname='notify_after' AND NOT attisdropped)
  THEN RAISE EXCEPTION 'Apply B13 first'; END IF;
  SELECT conname INTO STRICT old_fk FROM pg_constraint
    WHERE conrelid='smart_search_notifications'::regclass AND contype='f'
      AND confrelid='smart_searches'::regclass
      AND conkey=ARRAY[(SELECT attnum FROM pg_attribute
        WHERE attrelid='smart_search_notifications'::regclass AND attname='smart_search_id')];
  IF (SELECT confdeltype FROM pg_constraint WHERE conrelid='smart_search_notifications'::regclass
      AND conname=old_fk) <> 'n' THEN
    EXECUTE format('ALTER TABLE smart_search_notifications DROP CONSTRAINT %I', old_fk);
    ALTER TABLE smart_search_notifications ADD CONSTRAINT smart_notice_search_fk
      FOREIGN KEY (smart_search_id) REFERENCES smart_searches(id) ON DELETE SET NULL;
  END IF;
END $$;
ALTER TABLE smart_search_notifications ALTER COLUMN smart_search_id DROP NOT NULL;
-- Old rows keep all fields. Only deliveries from B15 participate in this index.
CREATE UNIQUE INDEX IF NOT EXISTS uq_smart_shared_delivery
  ON smart_search_notifications(user_id, space_id) WHERE shared_delivery;
CREATE INDEX IF NOT EXISTS idx_smart_legacy_delivery
  ON smart_search_notifications(user_id, space_id) WHERE NOT shared_delivery;

-- A search can be removed without erasing another search's delivery.
CREATE TABLE IF NOT EXISTS smart_search_notice_matches (
  notification_id UUID NOT NULL REFERENCES smart_search_notifications(id) ON DELETE CASCADE,
  smart_search_id UUID NOT NULL REFERENCES smart_searches(id) ON DELETE CASCADE,
  match_score INTEGER NOT NULL CHECK (match_score BETWEEN 0 AND 100),
  reasons JSONB NOT NULL,
  PRIMARY KEY (smart_search_id, notification_id)
);
CREATE INDEX IF NOT EXISTS idx_smart_matches_notification
  ON smart_search_notice_matches(notification_id);
COMMIT;
