-- PostgreSQL schema for the hosted multi-tenant WhatsApp bot platform.
-- Apply only to a dedicated platform database.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE platform_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE bots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_connection', 'active', 'paused', 'suspended')),
  timezone TEXT NOT NULL DEFAULT 'UTC',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX bots_owner_created_idx ON bots(owner_user_id, created_at DESC);

CREATE TABLE whatsapp_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id UUID NOT NULL UNIQUE REFERENCES bots(id) ON DELETE CASCADE,
  waba_id TEXT NOT NULL,
  phone_number_id TEXT NOT NULL UNIQUE,
  display_phone_number TEXT,
  business_name TEXT,
  -- Store only authenticated ciphertext produced by the server-side KMS envelope.
  access_token_ciphertext BYTEA NOT NULL,
  token_key_version TEXT NOT NULL,
  connection_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (connection_status IN ('pending', 'connected', 'needs_reauth', 'disconnected')),
  connected_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE bot_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id UUID NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  rule_type TEXT NOT NULL CHECK (rule_type IN ('welcome', 'keyword', 'faq', 'fallback', 'handoff')),
  trigger_text TEXT NOT NULL DEFAULT '',
  response_text TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT true,
  priority INTEGER NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX bot_rules_lookup_idx ON bot_rules(bot_id, enabled, priority);

CREATE TABLE contact_consents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id UUID NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  wa_id TEXT NOT NULL,
  consent_status TEXT NOT NULL CHECK (consent_status IN ('opted_in', 'opted_out')),
  consent_source TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (bot_id, wa_id)
);

CREATE TABLE message_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id UUID NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  provider_message_id TEXT,
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  event_type TEXT NOT NULL,
  delivery_status TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX message_events_bot_created_idx ON message_events(bot_id, created_at DESC);
CREATE UNIQUE INDEX message_events_provider_id_unique
  ON message_events(provider_message_id) WHERE provider_message_id IS NOT NULL;

CREATE TABLE usage_counters (
  bot_id UUID NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  period_start DATE NOT NULL,
  inbound_count BIGINT NOT NULL DEFAULT 0 CHECK (inbound_count >= 0),
  outbound_count BIGINT NOT NULL DEFAULT 0 CHECK (outbound_count >= 0),
  PRIMARY KEY (bot_id, period_start)
);

CREATE TABLE audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID REFERENCES platform_users(id) ON DELETE SET NULL,
  bot_id UUID REFERENCES bots(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_owner_created_idx ON audit_events(owner_user_id, created_at DESC);
