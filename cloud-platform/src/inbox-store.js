function toProviderTimestamp(timestamp) {
  if (typeof timestamp !== "string" || !/^\\d{1,12}$/.test(timestamp)) return null;
  const milliseconds = Number(timestamp) * 1000;
  if (!Number.isSafeInteger(milliseconds)) return null;
  const date = new Date(milliseconds);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function mapIncomingMessage(message) {
  if (
    !message ||
    typeof message.providerMessageId !== "string" ||
    typeof message.senderWaId !== "string" ||
    typeof message.phoneNumberId !== "string" ||
    message.phoneNumberId.length === 0
  ) {
    throw new TypeError("Incoming message is missing required routing or identity fields.");
  }

  return {
    provider_message_id: message.providerMessageId,
    phone_number_id: message.phoneNumberId,
    sender_wa_id: message.senderWaId,
    message_type: typeof message.messageType === "string" ? message.messageType : "unknown",
    message_text: typeof message.text === "string" ? message.text : null,
    provider_timestamp: toProviderTimestamp(message.timestamp),
  };
}

async function persistIncomingMessages(supabase, messages) {
  if (!supabase || typeof supabase.from !== "function") {
    throw new TypeError("A configured database client is required.");
  }
  if (!Array.isArray(messages)) throw new TypeError("Messages must be an array.");
  if (messages.length === 0) return { inserted: 0 };

  const rows = messages.map(mapIncomingMessage);
  const { error } = await supabase
    .from("webhook_inbox")
    .upsert(rows, { onConflict: "provider_message_id", ignoreDuplicates: true });

  if (error) {
    const safeError = new Error("Unable to persist verified WhatsApp webhook messages.");
    safeError.code = typeof error.code === "string" ? error.code : "DATABASE_WRITE_FAILED";
    throw safeError;
  }
  return { submitted: rows.length };
}

module.exports = { mapIncomingMessage, persistIncomingMessages, toProviderTimestamp };
