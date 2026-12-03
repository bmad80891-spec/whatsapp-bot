const test = require("node:test");
const assert = require("node:assert/strict");
const { isValidTimezone, validateBotPayload, validateRulePayload } = require("../src/dashboard-api");
test("validates and normalizes bot input without accepting arbitrary fields", () => {
  assert.deepEqual(validateBotPayload({ name: "  Shop Bot  ", description: "Help customers", owner_user_id: "attacker" }), { value: { name: "Shop Bot", description: "Help customers", timezone: "UTC" } });
  assert.equal(validateBotPayload({ name: "x" }).error, "name_must_be_2_to_80_characters");
  assert.equal(validateBotPayload({ name: "Valid", status: "active" }).value.status, undefined);
});
test("validates bot partial updates and rejects empty updates", () => {
  assert.deepEqual(validateBotPayload({ description: "Updated" }, true), { value: { description: "Updated" } });
  assert.equal(validateBotPayload({}, true).error, "no_valid_fields");
});
test("validates bot rules and prevents invalid types or priorities", () => {
  assert.deepEqual(validateRulePayload({ rule_type: "keyword", trigger_text: "hello", response_text: "Welcome", priority: 10 }), { value: { rule_type: "keyword", trigger_text: "hello", response_text: "Welcome", priority: 10, enabled: true } });
  assert.equal(validateRulePayload({ rule_type: "unknown", response_text: "x" }).error, "invalid_rule_type");
  assert.equal(validateRulePayload({ rule_type: "faq", response_text: "x", priority: 1001 }).error, "priority_must_be_0_to_1000");
});

test("validates IANA timezones before storing bot settings", () => {
  assert.equal(isValidTimezone("UTC"), true);
  assert.equal(isValidTimezone("Africa/Khartoum"), true);
  assert.equal(isValidTimezone("Not/A_Real_Zone"), false);
  assert.equal(validateBotPayload({ name: "Shop", timezone: "Mars/Olympus" }).error, "invalid_timezone");
});
