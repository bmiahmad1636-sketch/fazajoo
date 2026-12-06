-- Existing conversations retain their previous behavior.
ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS intro_pending BOOLEAN NOT NULL DEFAULT FALSE;
