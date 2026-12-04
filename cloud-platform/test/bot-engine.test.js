const test = require("node:test");
const assert = require("node:assert/strict");
const { matchBotRule, consentCommand, normalizeText, buildMessagePlan } = require("../src/bot-engine");

const rules = [
  { rule_type: "fallback", response_text: "fallback", priority: 100 },
  { rule_type: "keyword", trigger_text: "price", response_text: "pricing", priority: 10 },
  { rule_type: "keyword", trigger_text: "hello", response_text: "welcome", priority: 20 },
  { rule_type: "keyword", trigger_text: "disabled", response_text: "no", enabled: false, priority: 1 },
  { rule_type: "handoff", trigger_text: "agent", response_text: "A human will help you.", priority: 5 },
];

test("normalizes case and surrounding whitespace", () => {
  assert.equal(normalizeText("  HELLO "), "hello");
});

test("matches exact keyword and chooses priority", () => {
  assert.equal(matchBotRule("HELLO", rules).response_text, "welcome");
  assert.equal(matchBotRule("what is the price?", rules).response_text, "pricing");
});

test("uses fallback only when no keyword or FAQ matches", () => {
  assert.equal(matchBotRule("something else", rules).response_text, "fallback");
});

test("ignores disabled rules and empty messages", () => {
  assert.equal(matchBotRule("disabled", rules).response_text, "fallback");
  assert.equal(matchBotRule(" ", rules), null);
});

test("recognizes opt-out and opt-in commands", () => {
  assert.equal(consentCommand("STOP"), "opted_out");
  assert.equal(consentCommand("إيقاف"), "opted_out");
  assert.equal(consentCommand("START"), "opted_in");
  assert.equal(consentCommand("hello"), null);
});

test("builds opt-out plan without sending a reply", () => {
  const plan = buildMessagePlan({
    text: "STOP", senderWaId: "123", phoneNumberId: "phone", providerMessageId: "msg"
  }, rules);
  assert.equal(plan.action, "record_consent");
  assert.equal(plan.consentStatus, "opted_out");
  assert.equal(plan.replyText, null);
});

test("builds reply and handoff plans from configured rules", () => {
  const reply = buildMessagePlan({ text: "hello", senderWaId: "123" }, rules);
  assert.equal(reply.action, "reply");
  assert.equal(reply.replyText, "welcome");

  const handoff = buildMessagePlan({ text: "agent please", senderWaId: "123" }, rules);
  assert.equal(handoff.action, "human_handoff");
  assert.equal(handoff.replyText, "A human will help you.");
});

test("ignores non-text messages and messages without a matching rule", () => {
  assert.equal(buildMessagePlan({ text: null }, rules).action, "ignore");
  assert.equal(buildMessagePlan({ text: "unknown" }, []).action, "ignore");
});
