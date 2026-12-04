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


test("dashboard API rejects requests without a bearer session", async (t) => {
  const express = require("express");
  const { createDashboardRouter } = require("../src/dashboard-api");
  const app = express();
  app.use(express.json());
  app.use("/api", createDashboardRouter({
    supabaseUrl: "https://example.supabase.co",
    supabaseAnonKey: "public-test-key",
    createClientImpl: () => ({ auth: { getUser: async () => ({ data: { user: null }, error: new Error("invalid") }) } }),
  }));
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  const response = await fetch(`http://127.0.0.1:${address.port}/api/bots`);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "authentication_required" });
});

test("bot creation derives tenant ownership from the verified session, not request data", async (t) => {
  const express = require("express");
  const { createDashboardRouter } = require("../src/dashboard-api");
  const verifiedUser = { id: "11111111-1111-4111-8111-111111111111", email: "owner@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" };
  let inserted;
  const fakeClient = {
    auth: { getUser: async (token) => token === "valid-session"
      ? { data: { user: verifiedUser }, error: null }
      : { data: { user: null }, error: new Error("invalid") } },
    from(table) {
      assert.equal(table, "bots");
      return {
        insert(value) { inserted = value; return this; },
        select() { return this; },
        single: async () => ({ data: { id: "bot-1", ...inserted }, error: null }),
      };
    },
  };
  const app = express();
  app.use(express.json());
  app.use("/api", createDashboardRouter({
    supabaseUrl: "https://example.supabase.co",
    supabaseAnonKey: "public-test-key",
    createClientImpl: () => fakeClient,
  }));
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  const response = await fetch(`http://127.0.0.1:${address.port}/api/bots`, {
    method: "POST",
    headers: { authorization: "Bearer valid-session", "content-type": "application/json" },
    body: JSON.stringify({ name: "Tenant Bot", owner_user_id: "99999999-9999-4999-8999-999999999999", status: "active" }),
  });
  assert.equal(response.status, 201);
  assert.equal(inserted.owner_user_id, verifiedUser.id);
  assert.equal(inserted.status, "draft");
  assert.equal(inserted.name, "Tenant Bot");
  assert.equal(Object.hasOwn(inserted, "status"), true);
  assert.notEqual(inserted.owner_user_id, "99999999-9999-4999-8999-999999999999");
});

test("dashboard API rejects invalid bearer sessions", async (t) => {
  const express = require("express");
  const { createDashboardRouter } = require("../src/dashboard-api");
  const app = express();
  app.use("/api", createDashboardRouter({
    supabaseUrl: "https://example.supabase.co",
    supabaseAnonKey: "public-test-key",
    createClientImpl: () => ({ auth: { getUser: async () => ({ data: { user: null }, error: new Error("invalid") }) } }),
  }));
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  const response = await fetch(`http://127.0.0.1:${address.port}/api/bots`, { headers: { authorization: "Bearer invalid-session" } });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "invalid_session" });
});


test("rule creation binds the rule to the URL bot and keeps the caller JWT on the database client", async (t) => {
  const express = require("express");
  const { createDashboardRouter } = require("../src/dashboard-api");
  const user = { id: "22222222-2222-4222-8222-222222222222", email: "member@example.com" };
  let inserted;
  let clientOptions;
  const fakeClient = {
    auth: { getUser: async (token) => token === "valid-session"
      ? { data: { user }, error: null }
      : { data: { user: null }, error: new Error("invalid") } },
    from(table) {
      assert.equal(table, "bot_rules");
      return {
        insert(value) { inserted = value; return this; },
        select() { return this; },
        single: async () => ({ data: { id: "rule-1", ...inserted }, error: null }),
      };
    },
  };
  const app = express();
  app.use(express.json());
  app.use("/api", createDashboardRouter({
    supabaseUrl: "https://example.supabase.co",
    supabaseAnonKey: "public-test-key",
    createClientImpl: (_url, _key, options) => { clientOptions = options; return fakeClient; },
  }));
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  const response = await fetch(`http://127.0.0.1:${address.port}/api/bots/33333333-3333-4333-8333-333333333333/rules`, {
    method: "POST",
    headers: { authorization: "Bearer valid-session", "content-type": "application/json" },
    body: JSON.stringify({
      rule_type: "keyword",
      trigger_text: "hello",
      response_text: "Welcome",
      bot_id: "99999999-9999-4999-8999-999999999999",
      owner_user_id: "99999999-9999-4999-8999-999999999999",
    }),
  });
  assert.equal(response.status, 201);
  assert.equal(inserted.bot_id, "33333333-3333-4333-8333-333333333333");
  assert.equal(inserted.rule_type, "keyword");
  assert.equal(Object.hasOwn(inserted, "owner_user_id"), false);
  assert.equal(clientOptions.global.headers.Authorization, "Bearer valid-session");
});

test("rule update validation strips attempts to move rules between tenants", () => {
  const result = validateRulePayload({
    response_text: "Updated reply",
    bot_id: "attacker-selected-bot",
    owner_user_id: "attacker",
    rule_type: "admin",
  }, true);
  assert.deepEqual(result, { value: { response_text: "Updated reply" } });
});
