-- ME04B2: Apply before enabling collaboration routes. Additive only.
CREATE TABLE IF NOT EXISTS public.agency_collaborations_me04b2 (
  id uuid PRIMARY KEY,
  request_space_id uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  offer_space_id uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  request_owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  offer_owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  proposer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected','cancelled')),
  chat_id uuid REFERENCES public.chats(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  CHECK (request_space_id <> offer_space_id AND request_owner_id <> offer_owner_id),
  CHECK (proposer_id IN (request_owner_id, offer_owner_id)),
  CHECK ((status = 'pending') = (decided_at IS NULL)),
  CHECK (status = 'accepted' OR chat_id IS NULL),
  UNIQUE (request_space_id, offer_space_id)
);
CREATE INDEX IF NOT EXISTS me04b2_request_owner_idx ON public.agency_collaborations_me04b2 (request_owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS me04b2_offer_owner_idx ON public.agency_collaborations_me04b2 (offer_owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS me04b2_admission_idx ON public.agency_collaborations_me04b2 (request_space_id, offer_owner_id) WHERE status = 'accepted';
CREATE INDEX IF NOT EXISTS me04b2_chat_idx ON public.agency_collaborations_me04b2 (chat_id) WHERE status = 'accepted';
