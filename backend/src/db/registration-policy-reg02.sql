-- Apply after schema, otp-migration, otp-hash-varchar128-migration and site-content-cms01.
BEGIN;

-- Existing sign-in and password-recovery challenges keep NULL.
ALTER TABLE auth_otp_codes
  ADD COLUMN IF NOT EXISTS registration_policy_version varchar(64)
  CHECK (registration_policy_version ~ '^[0-9a-f]{64}$');

-- Keep the published texts even when CMS editors replace them.
CREATE TABLE IF NOT EXISTS registration_policy_versions (
  version varchar(64) PRIMARY KEY CHECK (version ~ '^[0-9a-f]{64}$'),
  terms_body text NOT NULL CHECK (length(btrim(terms_body)) BETWEEN 1 AND 6000),
  privacy_body text NOT NULL CHECK (length(btrim(privacy_body)) BETWEEN 1 AND 6000),
  statement text NOT NULL CHECK (length(btrim(statement)) > 0)
);

-- Absence of a receipt for an older user is intentional.
CREATE TABLE IF NOT EXISTS registration_acceptances (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  policy_version varchar(64) NOT NULL REFERENCES registration_policy_versions(version),
  accepted_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS registration_acceptances_version_idx
  ON registration_acceptances(policy_version);

COMMIT;
