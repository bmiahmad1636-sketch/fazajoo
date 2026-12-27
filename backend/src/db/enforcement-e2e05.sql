-- Run under BEGIN/COMMIT after the E2E04 migration. No fabricated past actions.
CREATE TABLE IF NOT EXISTS enforcement_e2e05 (
  domain text NOT NULL, target text NOT NULL,
  source text NOT NULL CHECK (source IN ('legal','direct','report')),
  source_ref text NOT NULL, effect text NOT NULL,
  baseline jsonb NOT NULL, actor uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(domain,target,source,source_ref)
);
CREATE TABLE IF NOT EXISTS credit_grants_e2e05 (
  request_id uuid PRIMARY KEY, actor uuid NOT NULL REFERENCES users(id),
  agent uuid NOT NULL REFERENCES users(id), reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 3 AND 500),
  amount int NOT NULL CHECK(amount BETWEEN 1 AND 10000),
  before_balance int NOT NULL, after_balance int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(after_balance = before_balance + amount)
);
CREATE INDEX IF NOT EXISTS grants_agent_e2e05 ON credit_grants_e2e05(agent,created_at DESC);
-- A pre-existing administrative pause has no reliable owner baseline. Quarantine
-- only ambiguous pauses with management history, once, for separate review.
DO $$
BEGIN
 IF NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid='spaces'::regclass
                AND attname='enforcement_paused' AND NOT attisdropped) THEN
   ALTER TABLE spaces ADD COLUMN enforcement_paused boolean NOT NULL DEFAULT false;
   IF to_regclass('admin_direct_actions') IS NOT NULL THEN
     UPDATE spaces s SET enforcement_paused=true WHERE status='inactive' AND EXISTS
       (SELECT FROM admin_direct_actions d WHERE d.target_space_id=s.id AND d.action_type='listing_disable');
   END IF;
   IF to_regclass('moderation_actions') IS NOT NULL THEN
     UPDATE spaces s SET enforcement_paused=true WHERE status='inactive' AND EXISTS
       (SELECT FROM moderation_actions m WHERE m.metadata->>'targetId'=s.id::text AND m.action_type='listing_disable');
   END IF;
 END IF;
END $$;

CREATE TABLE IF NOT EXISTS video_drafts_e2e05(
 object_key text PRIMARY KEY, owner uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now()
);
