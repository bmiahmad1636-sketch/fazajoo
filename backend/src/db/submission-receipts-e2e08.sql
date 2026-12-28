-- A receipt and its target commit together. Keep the reservation on target
-- deletion to prevent a delayed retry from recreating a removed listing.
CREATE TABLE IF NOT EXISTS submission_receipts_e2e08 (
  actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope = 'space' OR scope ~ '^chat:[0-9a-f-]{36}$'),
  submission_id uuid NOT NULL,
  fingerprint bytea NOT NULL CHECK (octet_length(fingerprint)=32),
  result_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(actor_id, scope, submission_id)
);
