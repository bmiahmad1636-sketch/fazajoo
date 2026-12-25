-- E2E04. Run in one transaction after CM03, ME04B2 and network schema.
-- Writers cannot race the receipt copy or a deletion during migration.
LOCK TABLE public.spaces, public.agency_network_unlocks,
  public.agency_collaborations_me04b2 IN SHARE ROW EXCLUSIVE MODE;

-- The original unlock UUID identifies a debit. History never authorizes contact.
CREATE TABLE IF NOT EXISTS public.network_receipts_e2e04 (
  id uuid PRIMARY KEY,
  agent_user_id uuid NOT NULL,
  request_space_id uuid NOT NULL,
  offer_space_id uuid NOT NULL,
  credit_source varchar(10) NOT NULL CHECK (credit_source IN ('free','paid')),
  created_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS network_receipts_agent_e2e04
  ON public.network_receipts_e2e04(agent_user_id,created_at DESC);
CREATE OR REPLACE FUNCTION public.record_network_receipt_e2e04()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.network_receipts_e2e04
    (id,agent_user_id,request_space_id,offer_space_id,credit_source,created_at)
  VALUES (NEW.id,NEW.agent_user_id,NEW.request_space_id,NEW.offer_space_id,NEW.credit_source,NEW.created_at);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS record_network_receipt_e2e04 ON public.agency_network_unlocks;
CREATE TRIGGER record_network_receipt_e2e04 AFTER INSERT ON public.agency_network_unlocks
  FOR EACH ROW EXECUTE FUNCTION public.record_network_receipt_e2e04();
INSERT INTO public.network_receipts_e2e04
  (id,agent_user_id,request_space_id,offer_space_id,credit_source,created_at)
SELECT id,agent_user_id,request_space_id,offer_space_id,credit_source,created_at
FROM public.agency_network_unlocks ON CONFLICT(id) DO NOTHING;
DO $$
BEGIN
  IF EXISTS (
    SELECT id,agent_user_id,request_space_id,offer_space_id,credit_source,created_at
      FROM public.agency_network_unlocks
    EXCEPT
    SELECT id,agent_user_id,request_space_id,offer_space_id,credit_source,created_at
      FROM public.network_receipts_e2e04
  ) THEN RAISE EXCEPTION 'E2E04 receipt mismatch'; END IF;
END $$;

-- Only an accepted decision moves to history. No phone, title, chat or media.
CREATE TABLE IF NOT EXISTS public.ended_collaborations_e2e04 (
  id uuid PRIMARY KEY, request_owner_id uuid NOT NULL, offer_owner_id uuid NOT NULL,
  request_space_id uuid NOT NULL, offer_space_id uuid NOT NULL, proposer_id uuid NOT NULL,
  created_at timestamptz NOT NULL, decided_at timestamptz NOT NULL, ended_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS ended_request_e2e04 ON public.ended_collaborations_e2e04(request_owner_id,created_at DESC);
CREATE INDEX IF NOT EXISTS ended_offer_e2e04 ON public.ended_collaborations_e2e04(offer_owner_id,created_at DESC);
CREATE OR REPLACE FUNCTION public.end_collaboration_e2e04()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.ended_collaborations_e2e04
    (id,request_owner_id,offer_owner_id,request_space_id,offer_space_id,proposer_id,created_at,decided_at,ended_at)
  VALUES (OLD.id,OLD.request_owner_id,OLD.offer_owner_id,OLD.request_space_id,OLD.offer_space_id,
          OLD.proposer_id,OLD.created_at,OLD.decided_at,clock_timestamp());
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS end_collaboration_e2e04 ON public.agency_collaborations_me04b2;
CREATE TRIGGER end_collaboration_e2e04 AFTER DELETE ON public.agency_collaborations_me04b2
 FOR EACH ROW WHEN (OLD.status='accepted') EXECUTE FUNCTION public.end_collaboration_e2e04();

-- A pre-migration snapshot has no publication proof. Retain the row but keep it
-- out of participant-facing titles. CM03 retains original_space_id and messages.
ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS deleted_space_was_public boolean NOT NULL DEFAULT false;
CREATE OR REPLACE FUNCTION public.snapshot_space_e2e04() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE visible boolean;
BEGIN
  visible := OLD.status IN ('active','rented') AND EXISTS (
    SELECT 1 FROM public.users u WHERE u.id=OLD.owner_id AND u.is_active IS TRUE
  );
  UPDATE public.chats SET original_space_id=OLD.id, deleted_space_was_public=visible IS TRUE,
    deleted_space_title=CASE WHEN visible THEN OLD.title END,
    deleted_space_city=CASE WHEN visible THEN OLD.city END,
    deleted_space_listing_type=OLD.listing_type, listing_deleted_at=NOW() WHERE space_id=OLD.id;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS cm03_snapshot_deleted_space ON public.spaces;
CREATE TRIGGER cm03_snapshot_deleted_space BEFORE DELETE ON public.spaces
 FOR EACH ROW EXECUTE FUNCTION public.snapshot_space_e2e04();
