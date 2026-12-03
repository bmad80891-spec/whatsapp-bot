function extractIncomingMessages(payload) {
  if (!payload || payload.object !== "whatsapp_business_account" || !Array.isArray(payload.entry)) {
    return [];
  }

  const messages = [];
  for (const entry of payload.entry) {
    if (!Array.isArray(entry?.changes)) continue;
    for (const change of entry.changes) {
      const value = change?.value;
      if (!value || !Array.isArray(value.messages)) continue;
      const phoneNumberId = value.metadata?.phone_number_id || null;

      for (const message of value.messages) {
        if (!message || typeof message.id !== "string" || typeof message.from !== "string") continue;
        let text = null;
        if (message.type === "text" && typeof message.text?.body === "string") {
          text = message.text.body;
        } else if (message.type === "button" && typeof message.button?.text === "string") {
          text = message.button.text;
        } else if (message.type === "interactive") {
          const interactive = message.interactive;
          if (typeof interactive?.button_reply?.title === "string") {
            text = interactive.button_reply.title;
          } else if (typeof interactive?.list_reply?.title === "string") {
            text = interactive.list_reply.title;
          }
        }

        messages.push({
          providerMessageId: message.id,
          senderWaId: message.from,
          phoneNumberId,
          messageType: typeof message.type === "string" ? message.type : "unknown",
          text,
          timestamp: typeof message.timestamp === "string" ? message.timestamp : null,
        });
      }
    }
  }
  return messages;
}

module.exports = { extractIncomingMessages };
