const { buildMessagePlan } = require("./bot-engine");

function retryDelayMs(attemptCount) {
  const attempt = Math.max(1, Math.min(Number(attemptCount) || 1, 8));
  return Math.min(60_000 * (2 ** (attempt - 1)), 60 * 60 * 1000);
}

async function loadBotContext(supabase, phoneNumberId) {
  const { data: connection, error: connectionError } = await supabase
    .from("whatsapp_connections")
    .select("bot_id, bots!inner(id,status)")
    .eq("phone_number_id", phoneNumberId)
    .maybeSingle();

  if (connectionError) throw new Error("CONNECTION_LOOKUP_FAILED");
  if (!connection) return null;

  const { data: rules, error: rulesError } = await supabase
    .from("bot_rules")
    .select("rule_type,trigger_text,response_text,enabled,priority")
    .eq("bot_id", connection.bot_id)
    .eq("enabled", true)
    .order("priority", { ascending: true });

  if (rulesError) throw new Error("BOT_RULE_LOOKUP_FAILED");
  return { botId: connection.bot_id, botStatus: connection.bots.status, rules: rules || [] };
}

async function persistConsent(supabase, plan, botId) {
  const { error } = await supabase.from("contact_consents").upsert({
    bot_id: botId,
    wa_id: plan.senderWaId,
    consent_status: plan.consentStatus,
    consent_source: "whatsapp_inbound_command",
    recorded_at: new Date().toISOString(),
  }, { onConflict: "bot_id,wa_id" });
  if (error) throw new Error("CONSENT_WRITE_FAILED");
}

async function enqueueReply(supabase, row, botId, replyText) {
  if (typeof replyText !== "string" || !replyText.trim()) return;
  const { error } = await supabase.from("outbound_jobs").upsert({
    bot_id: botId,
    phone_number_id: row.phone_number_id,
    recipient_wa_id: row.sender_wa_id,
    inbound_provider_message_id: row.provider_message_id,
    message_text: replyText.trim(),
  }, { onConflict: "inbound_provider_message_id", ignoreDuplicates: true });
  if (error) throw new Error("OUTBOUND_QUEUE_WRITE_FAILED");
}

async function markProcessed(supabase, id) {
  const { error } = await supabase.from("webhook_inbox").update({
    status: "processed",
    locked_at: null,
    processed_at: new Date().toISOString(),
    last_error_code: null,
  }).eq("id", id);
  if (error) throw new Error("INBOX_ACK_WRITE_FAILED");
}

async function markFailed(supabase, row, error) {
  const exhausted = Number(row.attempt_count) >= 8;
  const { error: updateError } = await supabase.from("webhook_inbox").update({
    status: "failed",
    locked_at: null,
    next_attempt_at: new Date(Date.now() + retryDelayMs(row.attempt_count)).toISOString(),
    last_error_code: String(error && error.message || "PROCESSING_FAILED").slice(0, 80),
  }).eq("id", row.id);
  if (updateError) throw new Error("INBOX_RETRY_WRITE_FAILED");
  return { status: exhausted ? "exhausted" : "retry_scheduled" };
}

async function processClaimedMessage(supabase, row) {
  try {
    const context = await loadBotContext(supabase, row.phone_number_id);
    if (!context) {
      await markProcessed(supabase, row.id);
      return { status: "ignored", reason: "no_active_bot_connection" };
    }

    const message = {
      providerMessageId: row.provider_message_id,
      phoneNumberId: row.phone_number_id,
      senderWaId: row.sender_wa_id,
      text: row.message_text,
    };
    const plan = buildMessagePlan(message, context.rules);

    if (plan.action === "record_consent") {
      await persistConsent(supabase, plan, context.botId);
      if (plan.replyText && context.botStatus === "active") await enqueueReply(supabase, row, context.botId, plan.replyText);
    } else if (plan.action === "reply" && context.botStatus === "active") {
      await enqueueReply(supabase, row, context.botId, plan.replyText);
    } else if (plan.action === "human_handoff" && context.botStatus === "active") {
      const { error } = await supabase.from("audit_events").insert({
        bot_id: context.botId,
        action: "human_handoff_requested",
        metadata: { inbound_provider_message_id: row.provider_message_id },
      });
      if (error) throw new Error("HANDOFF_AUDIT_WRITE_FAILED");
    }

    await markProcessed(supabase, row.id);
    return { status: "processed", action: plan.action };
  } catch (error) {
    return markFailed(supabase, row, error);
  }
}

async function runInboxBatch(supabase, batchSize = 20) {
  if (!supabase || typeof supabase.rpc !== "function") {
    throw new TypeError("A configured database client is required.");
  }
  const { data: rows, error } = await supabase.rpc("claim_webhook_inbox", {
    p_batch_size: batchSize,
  });
  if (error) throw new Error("INBOX_CLAIM_FAILED");
  const results = [];
  for (const row of rows || []) results.push(await processClaimedMessage(supabase, row));
  return { claimed: (rows || []).length, results };
}

module.exports = {
  retryDelayMs,
  loadBotContext,
  processClaimedMessage,
  runInboxBatch,
};
