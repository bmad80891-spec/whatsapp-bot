-- Durable, tenant-routable inbox for verified WhatsApp Cloud API messages.
-- Apply after 0001_platform_schema.sql and 0002_supabase_auth_rls.sql.
-- The server inserts normalized fields only; never persist the complete webhook payload.

CREATE TABLE webhook_inbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_message_id TEXT NOT NULL UNIQUE,
  phone_number_id TEXT NOT NULL
    REFERENCES whatsapp_connections(phone_number_id) ON DELETE CASCADE,
  sender_wa_id TEXT NOT NULL,
  message_type TEXT NOT NULL,
  message_text TEXT,
  provider_timestamp TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'processing', 'processed', 'failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 8),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_at TIMESTAMPTZ,
  processed_at TIMESTAMPTZ,
  last_error_code TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (status = 'processing' AND locked_at IS NOT NULL)
    OR (status <> 'processing' AND locked_at IS NULL)
  )
);

CREATE INDEX webhook_inbox_ready_idx
  ON webhook_inbox(next_attempt_at, received_at)
  WHERE status IN ('queued', 'failed') AND attempt_count < 8;
CREATE INDEX webhook_inbox_stale_lease_idx
  ON webhook_inbox(locked_at)
  WHERE status = 'processing';

-- Atomic worker claim: concurrent workers cannot claim the same row.
-- Stale processing leases become claimable after five minutes.
CREATE OR REPLACE FUNCTION claim_webhook_inbox(p_batch_size INTEGER DEFAULT 20)
RETURNS SETOF webhook_inbox
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH candidates AS (
    SELECT id
    FROM webhook_inbox
    WHERE attempt_count < 8
      AND (
        (status IN ('queued', 'failed') AND next_attempt_at <= now())
        OR (status = 'processing' AND locked_at < now() - interval '5 minutes')
      )
    ORDER BY received_at
    FOR UPDATE SKIP LOCKED
    LIMIT LEAST(GREATEST(COALESCE(p_batch_size, 20), 1), 100)
  )
  UPDATE webhook_inbox AS inbox
  SET status = 'processing',
      attempt_count = inbox.attempt_count + 1,
      locked_at = now()
  FROM candidates
  WHERE inbox.id = candidates.id
  RETURNING inbox.*;
$$;

ALTER TABLE webhook_inbox ENABLE ROW LEVEL SECURITY;
-- No client-facing policies: inbox content and sender identifiers are server-only.
REVOKE ALL ON webhook_inbox FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION claim_webhook_inbox(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON webhook_inbox TO service_role;
GRANT EXECUTE ON FUNCTION claim_webhook_inbox(INTEGER) TO service_role;

COMMENT ON TABLE webhook_inbox IS
  'Private durable inbox; normalized inbound events only, deduplicated by provider message ID.';
COMMENT ON FUNCTION claim_webhook_inbox(INTEGER) IS
  'Atomically leases a bounded batch to a worker; leases expire after five minutes.';
