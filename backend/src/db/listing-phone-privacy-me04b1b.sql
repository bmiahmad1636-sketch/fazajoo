-- Privacy-safe default for old and new listings. No phone values are modified.
ALTER TABLE public.spaces ADD COLUMN IF NOT EXISTS phone_visible BOOLEAN NOT NULL DEFAULT FALSE;
