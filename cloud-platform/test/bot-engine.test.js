const test = require("node:test");
const assert = require("node:assert/strict");
const { matchBotRule, consentCommand, normalizeText } = require("../src/bot-engine");

const rules = [
  { rule_type: "fallback", response_text: "fallback", priority: 100 },
  { rule_type: "keyword", trigger_text: "price", response_text: "pricing", priority: 10 },
  { rule_type: "keyword", trigger_text: "hello", response_text: "welcome", priority: 20 },
  { rule_type: "keyword", trigger_text: "disabled", response_text: "no", enabled: false, priority: 1 },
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
