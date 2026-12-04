-- Outbound jobs whose provider acceptance cannot be confirmed must never auto-retry.
ALTER TABLE outbound_jobs DROP CONSTRAINT outbound_jobs_status_check;
ALTER TABLE outbound_jobs ADD CONSTRAINT outbound_jobs_status_check CHECK (status IN ('queued', 'sending', 'sent', 'failed', 'cancelled', 'unknown'));
ALTER TABLE outbound_jobs DROP CONSTRAINT IF EXISTS outbound_jobs_sending_lock_check;
CREATE OR REPLACE FUNCTION claim_outbound_jobs(p_batch_size INTEGER DEFAULT 20)
RETURNS SETOF outbound_jobs LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH stale_leases AS (
    UPDATE outbound_jobs SET status='unknown', locked_at=NULL, last_error_code='DELIVERY_STATUS_UNKNOWN'
    WHERE status='sending' AND locked_at < now() - interval '5 minutes'
    RETURNING id
  ),
  candidates AS (
    SELECT id FROM outbound_jobs WHERE attempt_count < 8 AND status IN ('queued','failed') AND next_attempt_at <= now()
    ORDER BY created_at FOR UPDATE SKIP LOCKED
    LIMIT LEAST(GREATEST(COALESCE(p_batch_size,20),1),100)
  )
  UPDATE outbound_jobs AS jobs SET status='sending', attempt_count=jobs.attempt_count+1, locked_at=now()
  FROM candidates WHERE jobs.id=candidates.id RETURNING jobs.*;
$$;
ALTER TABLE outbound_jobs ADD CONSTRAINT outbound_jobs_sending_lock_check CHECK ((status='sending' AND locked_at IS NOT NULL) OR (status<>'sending' AND locked_at IS NULL));
REVOKE ALL ON FUNCTION claim_outbound_jobs(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_outbound_jobs(INTEGER) TO service_role;
COMMENT ON FUNCTION claim_outbound_jobs(INTEGER) IS 'Atomically leases a bounded outbound batch. Stale sending leases become unknown and are never automatically resent.';
