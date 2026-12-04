const GRAPH_API_BASE = "https://graph.facebook.com";

function isWithinCustomerServiceWindow(providerTimestamp, now = Date.now()) {
  if (!providerTimestamp) return false;
  const inboundMs = new Date(providerTimestamp).getTime();
  if (!Number.isFinite(inboundMs)) return false;
  const age = now - inboundMs;
  return age >= 0 && age < 24 * 60 * 60 * 1000;
}

function retryDelayMs(attemptCount) {
  const attempt = Math.max(1, Math.min(Number(attemptCount) || 1, 8));
  return Math.min(60_000 * (2 ** (attempt - 1)), 60 * 60 * 1000);
}

async function loadOutboundContext(supabase, job) {
  const { data, error } = await supabase.from("outbound_jobs")
    .select("id,bot_id,phone_number_id,recipient_wa_id,message_text,attempt_count,webhook_inbox!inner(provider_timestamp),whatsapp_connections!inner(phone_number_id,access_token_ciphertext,token_key_version,connection_status),bots!inner(status)")
    .eq("id", job.id).maybeSingle();
  if (error || !data) throw new Error("OUTBOUND_CONTEXT_LOOKUP_FAILED");

  const { data: consent, error: consentError } = await supabase.from("contact_consents")
    .select("consent_status")
    .eq("bot_id", data.bot_id)
    .eq("wa_id", data.recipient_wa_id)
    .maybeSingle();
  if (consentError) throw new Error("CONSENT_LOOKUP_FAILED");

  return {
    ...data,
    inboundTimestamp: data.webhook_inbox && data.webhook_inbox.provider_timestamp,
    connection: data.whatsapp_connections,
    bot: data.bots,
    consentStatus: consent && consent.consent_status,
  };
}

async function updateJob(supabase, id, values) {
  const { error } = await supabase.from("outbound_jobs").update(values).eq("id", id);
  if (error) throw new Error("OUTBOUND_JOB_UPDATE_FAILED");
}

async function processOutboundJob(supabase, job, options = {}) {
  const now = options.now === undefined ? Date.now() : options.now;
  let providerAccepted = false;
  try {
    const context = await loadOutboundContext(supabase, job);
    const blockedReason =
      context.consentStatus === "opted_out" ? "CONTACT_OPTED_OUT" :
      context.bot.status !== "active" ? "BOT_NOT_ACTIVE" :
      context.connection.connection_status !== "connected" ? "WHATSAPP_NOT_CONNECTED" :
      !isWithinCustomerServiceWindow(context.inboundTimestamp, now) ? "CUSTOMER_SERVICE_WINDOW_CLOSED" :
      null;

    if (blockedReason) {
      await updateJob(supabase, job.id, {
        status: "cancelled", locked_at: null, last_error_code: blockedReason,
      });
      return { status: "cancelled", reason: blockedReason };
    }

    if (typeof options.tokenResolver !== "function") throw new Error("TOKEN_RESOLVER_NOT_CONFIGURED");
    const accessToken = await options.tokenResolver({
      ciphertext: context.connection.access_token_ciphertext,
      keyVersion: context.connection.token_key_version,
    });
    if (typeof accessToken !== "string" || accessToken.length < 20) throw new Error("TOKEN_RESOLUTION_FAILED");

    const graphVersion = options.graphApiVersion;
    if (!/^v\d+\.\d+$/.test(graphVersion || "")) throw new Error("META_GRAPH_API_VERSION_INVALID");
    const fetchImpl = options.fetchImpl || globalThis.fetch;
    if (typeof fetchImpl !== "function") throw new Error("FETCH_NOT_AVAILABLE");

    const response = await fetchImpl(
      GRAPH_API_BASE + "/" + graphVersion + "/" + context.phone_number_id + "/messages",
      {
        method: "POST",
        headers: {
          authorization: "Bearer " + accessToken,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: context.recipient_wa_id,
          type: "text",
          text: { preview_url: false, body: context.message_text },
        }),
      }
    );

    // Once Meta returns success, never retry automatically: the provider may
    // have accepted the message even if parsing or persisting its ID fails.
    providerAccepted = response.ok;
    let payload = {};
    try { payload = await response.json(); } catch { /* provider returned no JSON */ }

    if (!response.ok) {
      if (response.status !== 429 && response.status < 500) {
        await updateJob(supabase, job.id, {
          status: "failed", locked_at: null, last_error_code: "META_HTTP_" + response.status,
        });
        return { status: "failed", reason: "META_HTTP_" + response.status };
      }
      throw new Error("META_TEMPORARY_HTTP_" + response.status);
    }

    const providerId = payload && payload.messages && payload.messages[0] && payload.messages[0].id;
    if (typeof providerId !== "string" || !providerId) {
      await updateJob(supabase, job.id, {
        status: "unknown", locked_at: null, last_error_code: "META_ACCEPTED_ID_MISSING",
      });
      return { status: "unknown", reason: "META_ACCEPTED_ID_MISSING" };
    }

    await updateJob(supabase, job.id, {
      status: "sent", locked_at: null, sent_at: new Date(now).toISOString(),
      provider_outbound_message_id: providerId, last_error_code: null,
    });
    return { status: "sent" };
  } catch (error) {
    if (providerAccepted) {
      // A DB outage after provider acceptance must not cause a duplicate send.
      try {
        await updateJob(supabase, job.id, {
          status: "unknown", locked_at: null, last_error_code: "DELIVERY_STATUS_UNKNOWN",
        });
      } catch { /* stale sending lease is quarantined by the claim function */ }
      return { status: "unknown", reason: "DELIVERY_STATUS_UNKNOWN" };
    }

    const exhausted = Number(job.attempt_count) >= 8;
    await updateJob(supabase, job.id, {
      status: "failed",
      locked_at: null,
      next_attempt_at: new Date(now + retryDelayMs(job.attempt_count)).toISOString(),
      last_error_code: String(error && error.message || "OUTBOUND_SEND_FAILED").slice(0, 80),
    });
    return { status: exhausted ? "exhausted" : "retry_scheduled" };
  }
}

async function runOutboundBatch(supabase, options = {}) {
  if (!supabase || typeof supabase.rpc !== "function") throw new TypeError("A configured database client is required.");
  const { data: jobs, error } = await supabase.rpc("claim_outbound_jobs", {
    p_batch_size: options.batchSize || 20,
  });
  if (error) throw new Error("OUTBOUND_CLAIM_FAILED");
  const results = [];
  for (const job of jobs || []) results.push(await processOutboundJob(supabase, job, options));
  return { claimed: (jobs || []).length, results };
}

module.exports = {
  isWithinCustomerServiceWindow,
  retryDelayMs,
  processOutboundJob,
  runOutboundBatch,
};
