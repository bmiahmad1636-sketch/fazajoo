CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,

  phone VARCHAR(20)
    NOT NULL
    UNIQUE,

  password_hash VARCHAR(100)
    NOT NULL,

  auth_version INTEGER
    NOT NULL
    DEFAULT 1,

  full_name VARCHAR(120),

  account_type VARCHAR(20)
    NOT NULL
    DEFAULT 'user',

  system_role VARCHAR(20)
    NOT NULL
    DEFAULT 'user',

  agency_status VARCHAR(20)
    NOT NULL
    DEFAULT 'none',

  is_active BOOLEAN
    NOT NULL
    DEFAULT TRUE,

  created_at TIMESTAMPTZ
    NOT NULL
    DEFAULT NOW(),

  updated_at TIMESTAMPTZ
    NOT NULL
    DEFAULT NOW(),

  CONSTRAINT users_account_type_check
    CHECK (
      account_type IN (
        'user',
        'agent'
      )
    ),

  CONSTRAINT users_system_role_check
    CHECK (
      system_role IN (
        'user',
        'admin'
      )
    ),

  CONSTRAINT users_agency_status_check
    CHECK (
      agency_status IN (
        'none',
        'pending',
        'approved',
        'rejected'
      )
    )
);


CREATE INDEX IF NOT EXISTS
  idx_users_phone
ON users (
  phone
);


CREATE INDEX IF NOT EXISTS
  idx_users_agency_status
ON users (
  agency_status
);


CREATE INDEX IF NOT EXISTS
  idx_users_account_type
ON users (
  account_type
);
CREATE TABLE IF NOT EXISTS spaces (
  id UUID PRIMARY KEY,
  listing_type VARCHAR(20) NOT NULL DEFAULT 'offer' CHECK (listing_type IN ('offer','wanted')),
  category VARCHAR(30) NOT NULL DEFAULT 'parking' CHECK (category IN ('parking','residential','storage','warehouse','shop','land','garden','villa','other')),
  custom_category VARCHAR(80), category_label VARCHAR(80),
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','rented')),
  title VARCHAR(160) NOT NULL, city VARCHAR(100) NOT NULL,
  area NUMERIC(12,2) NOT NULL DEFAULT 0, price VARCHAR(100) NOT NULL,
  phone VARCHAR(20) NOT NULL, image_url TEXT, image_urls JSONB NOT NULL DEFAULT '[]'::jsonb, residential_details JSONB NOT NULL DEFAULT '{}'::jsonb, villa_details JSONB NOT NULL DEFAULT '{}'::jsonb, garden_details JSONB NOT NULL DEFAULT '{}'::jsonb, shop_details JSONB NOT NULL DEFAULT '{}'::jsonb, space_attributes JSONB NOT NULL DEFAULT '{}'::jsonb, description TEXT,
  agency_network_consent BOOLEAN NOT NULL DEFAULT FALSE,
  phone_visible BOOLEAN NOT NULL DEFAULT FALSE,
  location_lat NUMERIC(9,6),
  location_lng NUMERIC(9,6),
  media_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_spaces_owner_id ON spaces(owner_id);
CREATE INDEX IF NOT EXISTS idx_spaces_created_at ON spaces(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_spaces_status ON spaces(status);
CREATE INDEX IF NOT EXISTS idx_spaces_city ON spaces(city);
CREATE INDEX IF NOT EXISTS idx_spaces_media_items_gin ON spaces USING GIN (media_items);

CREATE TABLE IF NOT EXISTS favorites (
  user_id UUID NOT NULL
    REFERENCES users(id)
    ON DELETE CASCADE,

  space_id UUID NOT NULL
    REFERENCES spaces(id)
    ON DELETE CASCADE,

  created_at TIMESTAMPTZ
    NOT NULL
    DEFAULT NOW(),

  PRIMARY KEY (user_id, space_id)
);

CREATE INDEX IF NOT EXISTS
  idx_favorites_user_created_at
ON favorites (
  user_id,
  created_at DESC
);

CREATE INDEX IF NOT EXISTS
  idx_favorites_space_id
ON favorites (
  space_id
);

CREATE TABLE IF NOT EXISTS chats (
  id UUID PRIMARY KEY,
  space_id UUID NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requester_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chat_type VARCHAR(20) NOT NULL DEFAULT 'personal' CHECK (chat_type IN ('personal','agency')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chats_different_users CHECK (owner_id <> requester_id),
  CONSTRAINT chats_space_requester_type_unique UNIQUE (space_id, requester_id, chat_type)
);

CREATE INDEX IF NOT EXISTS idx_chats_owner_updated ON chats(owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_chats_requester_updated ON chats(requester_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_chats_space_id ON chats(space_id);

CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY,
  chat_id UUID NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text VARCHAR(2000) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_messages_chat_created ON messages(chat_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_messages_unread ON messages(chat_id, read_at) WHERE read_at IS NULL;

-- Smart saved searches and in-app notifications
-- Smart search can be the first request, before either catalog or trust routes.
ALTER TABLE spaces ADD COLUMN IF NOT EXISTS price_type VARCHAR(20) NOT NULL DEFAULT 'monthly';
CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);

CREATE TABLE IF NOT EXISTS smart_searches (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  raw_text TEXT NOT NULL,
  criteria JSONB NOT NULL DEFAULT '{}'::jsonb,
  threshold INTEGER NOT NULL DEFAULT 70 CHECK (threshold BETWEEN 1 AND 100),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  best_seen_score INTEGER NOT NULL DEFAULT 0,
  last_notified_at TIMESTAMPTZ,
  notify_after TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_smart_searches_user_active
ON smart_searches(user_id, is_active, created_at DESC);

CREATE TABLE IF NOT EXISTS smart_search_notifications (
  id UUID PRIMARY KEY,
  smart_search_id UUID REFERENCES smart_searches(id) ON DELETE SET NULL,
  shared_delivery BOOLEAN NOT NULL DEFAULT TRUE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  space_id UUID NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  match_score INTEGER NOT NULL CHECK (match_score BETWEEN 0 AND 100),
  reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (smart_search_id, space_id)
);

CREATE INDEX IF NOT EXISTS idx_smart_notifications_user_read
ON smart_search_notifications(user_id, is_read, created_at DESC);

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

-- Legal / judicial response infrastructure
ALTER TABLE chats ADD COLUMN IF NOT EXISTS intro_pending BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE chats ADD COLUMN IF NOT EXISTS legal_mode VARCHAR(20) NOT NULL DEFAULT 'active';
ALTER TABLE chats ADD COLUMN IF NOT EXISTS legal_hold BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE spaces ADD COLUMN IF NOT EXISTS legal_hold BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE IF NOT EXISTS legal_cases (
  id UUID PRIMARY KEY, case_number VARCHAR(120) NOT NULL, authority VARCHAR(255) NOT NULL,
  order_date DATE, subject TEXT NOT NULL, scope_text TEXT, order_document_ref TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open','archived')),
  created_by UUID NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS legal_actions (
  id UUID PRIMARY KEY, case_id UUID NOT NULL REFERENCES legal_cases(id) ON DELETE CASCADE,
  action_type VARCHAR(40) NOT NULL, target_type VARCHAR(20) NOT NULL, target_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb, created_by UUID NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS legal_audit_log (
  id UUID PRIMARY KEY, case_id UUID REFERENCES legal_cases(id) ON DELETE SET NULL,
  admin_id UUID NOT NULL REFERENCES users(id), action VARCHAR(80) NOT NULL,
  target_type VARCHAR(30), target_id TEXT, metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


-- Fazajoo video evidentiary/action history.
-- Append-only audit trail for moderation/legal actions; do not delete rows during ordinary video replacement/removal.
CREATE TABLE IF NOT EXISTS video_action_history (
  id UUID PRIMARY KEY,
  space_id UUID NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  video_url TEXT,
  action_type VARCHAR(40) NOT NULL,
  source VARCHAR(30) NOT NULL,
  source_ref TEXT,
  previous_status VARCHAR(30),
  new_status VARCHAR(30),
  reason_code VARCHAR(120),
  note TEXT,
  actor_id UUID REFERENCES users(id),
  video_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_video_action_history_space ON video_action_history(space_id, created_at DESC);


-- OTP codes (included in baseline schema for fresh production deployments)
CREATE TABLE IF NOT EXISTS auth_otp_codes (
  id UUID PRIMARY KEY,
  phone VARCHAR(11) NOT NULL,
  code_hash VARCHAR(128) NOT NULL,
  purpose VARCHAR(30) NOT NULL DEFAULT 'login',
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT auth_otp_codes_phone_format CHECK (phone ~ '^09[0-9]{9}$'),
  CONSTRAINT auth_otp_codes_attempts_nonnegative CHECK (attempts >= 0),
  CONSTRAINT auth_otp_codes_max_attempts_positive CHECK (max_attempts > 0)
);

CREATE INDEX IF NOT EXISTS idx_auth_otp_codes_phone_purpose_created
  ON auth_otp_codes (phone, purpose, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auth_otp_codes_expires_at
  ON auth_otp_codes (expires_at);
