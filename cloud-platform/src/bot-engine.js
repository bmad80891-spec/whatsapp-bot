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

module.exports = { normalizeText, matchBotRule, consentCommand };
