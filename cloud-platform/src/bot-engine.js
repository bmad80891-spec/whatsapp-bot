const STOP_WORDS = new Set(["stop", "unsubscribe", "cancel", "إيقاف", "توقف", "الغاء", "إلغاء"]);
const START_WORDS = new Set(["start", "subscribe", "ابدأ", "ابدا"]);

function normalizeText(value) {
  return String(value || "").trim().toLocaleLowerCase();
}

function matchBotRule(messageText, rules = []) {
  const message = normalizeText(messageText);
  if (!message) return null;

  const enabled = rules
    .filter((rule) => rule && rule.enabled !== false && typeof rule.response_text === "string")
    .sort((a, b) => Number(a.priority || 100) - Number(b.priority || 100));

  const exact = enabled.find((rule) =>
    rule.rule_type === "keyword" &&
    normalizeText(rule.trigger_text) === message
  );
  if (exact) return exact;

  const keyword = enabled.find((rule) => {
    if (rule.rule_type !== "keyword") return false;
    const trigger = normalizeText(rule.trigger_text);
    return trigger.length > 0 && message.includes(trigger);
  });
  if (keyword) return keyword;

  const handoff = enabled.find((rule) => {
    if (rule.rule_type !== "handoff") return false;
    const trigger = normalizeText(rule.trigger_text);
    return trigger.length > 0 && (trigger === message || message.includes(trigger));
  });
  if (handoff) return handoff;

  const faq = enabled.find((rule) =>
    rule.rule_type === "faq" &&
    normalizeText(rule.trigger_text) === message
  );
  if (faq) return faq;

  return enabled.find((rule) => rule.rule_type === "fallback") || null;
}

function consentCommand(messageText) {
  const message = normalizeText(messageText);
  if (STOP_WORDS.has(message)) return "opted_out";
  if (START_WORDS.has(message)) return "opted_in";
  return null;
}

// Build a deterministic processing plan. Persistence and outbound delivery
// are intentionally delegated to authenticated server-side adapters.
function buildMessagePlan(message, rules = []) {
  if (!message || typeof message.text !== "string" || !message.text.trim()) {
    return { action: "ignore", reason: "unsupported_or_empty_message" };
  }

  const consent = consentCommand(message.text);
  if (consent === "opted_out") {
    return {
      action: "record_consent",
      consentStatus: "opted_out",
      senderWaId: message.senderWaId,
      phoneNumberId: message.phoneNumberId,
      providerMessageId: message.providerMessageId,
      replyText: null,
    };
  }

  if (consent === "opted_in") {
    return {
      action: "record_consent",
      consentStatus: "opted_in",
      senderWaId: message.senderWaId,
      phoneNumberId: message.phoneNumberId,
      providerMessageId: message.providerMessageId,
      replyText: "You are subscribed to messages from this business.",
    };
  }

  const rule = matchBotRule(message.text, rules);
  if (!rule) return { action: "ignore", reason: "no_matching_rule" };

  return {
    action: rule.rule_type === "handoff" ? "human_handoff" : "reply",
    senderWaId: message.senderWaId,
    phoneNumberId: message.phoneNumberId,
    providerMessageId: message.providerMessageId,
    replyText: rule.response_text,
    matchedRuleType: rule.rule_type,
  };
}

module.exports = { normalizeText, matchBotRule, consentCommand, buildMessagePlan };
