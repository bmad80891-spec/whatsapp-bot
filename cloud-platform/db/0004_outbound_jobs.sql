-- Durable outbound queue. This stores replies for a separate, policy-aware sender.
CREATE TABLE outbound_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id UUID NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  phone_number_id TEXT NOT NULL REFERENCES whatsapp_connections(phone_number_id) ON DELETE CASCADE,
  recipient_wa_id TEXT NOT NULL,
  inbound_provider_message_id TEXT NOT NULL REFERENCES webhook_inbox(provider_message_id) ON DELETE CASCADE,
  message_text TEXT NOT NULL CHECK (char_length(message_text) BETWEEN 1 AND 4096),
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'sending', 'sent', 'failed', 'cancelled')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 8),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_at TIMESTAMPTZ,
  provider_outbound_message_id TEXT,
  last_error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at TIMESTAMPTZ,
  UNIQUE (inbound_provider_message_id)
);

CREATE INDEX outbound_jobs_ready_idx
  ON outbound_jobs(next_attempt_at, created_at)
  WHERE status IN ('queued', 'failed') AND attempt_count < 8;

ALTER TABLE outbound_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON outbound_jobs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON outbound_jobs TO service_role;

COMMENT ON TABLE outbound_jobs IS
  'Private durable reply queue. A separate sender must enforce WhatsApp policy and consent before delivery.';
