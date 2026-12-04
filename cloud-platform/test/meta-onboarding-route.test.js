const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { createMetaOnboardingRouter } = require("../src/meta-onboarding");

const signup = {
  code: "a-valid-authorization-code-with-enough-length",
  botId: "123e4567-e89b-12d3-a456-426614174000",
  wabaId: "123456789012345",
  phoneNumberId: "987654321098765",
};

function makeApp(options) {
  const app = express();
  app.use(express.json());
  app.use("/api/meta", createMetaOnboardingRouter(options));
  return app;
}

test("Meta onboarding exchange requires an authenticated user", async () => {
  const app = makeApp({});
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise(resolve => server.once("listening", resolve));
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/meta/exchange`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(signup),
    });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "authentication_required" });
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test("Meta onboarding stores encrypted pending credentials and supports retryable phone registration", async () => {
  const ownerId = "owner-user-id";
  const saved = [];
  let savedConnection = null;
  const serviceDb = {
    from(table) {
      const filters = [];
      const query = {
        select() { return query; },
        eq(field, value) { filters.push([field, value]); return query; },
        async maybeSingle() {
          if (table === "bots") return { data: { id: signup.botId, owner_user_id: ownerId }, error: null };
          if (table === "whatsapp_connections" && filters.some(([field]) => field === "phone_number_id")) return { data: null, error: null };
          if (table === "whatsapp_connections" && filters.some(([field]) => field === "bot_id")) return { data: savedConnection, error: null };
          return { data: null, error: null };
        },
        async upsert(values, options) {
          savedConnection = values;
          saved.push({ table, values, options });
          return { error: null };
        },
        update(values) {
          return { async eq() { savedConnection = { ...savedConnection, ...values }; saved.push({ table, values }); return { error: null }; } };
        },
      };
      return query;
    },
  };
  const createClientImpl = (_url, key) => key === "service-key"
    ? serviceDb
    : { auth: { async getUser() { return { data: { user: { id: ownerId, email_confirmed_at: "2026-01-01T00:00:00Z" } }, error: null }; } } };
  const graphCalls = [];
  const accessToken = "a-long-meta-system-user-token-value";
  const fetchImpl = async (url, options = {}) => {
    const parsed = new URL(url);
    graphCalls.push({ path: parsed.pathname, method: options.method || "GET", body: options.body });
    if (parsed.pathname.endsWith("/oauth/access_token")) {
      return { ok: true, async json() { return { access_token: accessToken, token_type: "bearer" }; } };
    }
    if (parsed.pathname.endsWith("/" + signup.wabaId)) {
      return { ok: true, async json() { return { id: signup.wabaId, name: "Demo Business" }; } };
    }
    if (parsed.pathname.endsWith("/" + signup.phoneNumberId)) {
      return { ok: true, async json() { return { id: signup.phoneNumberId, display_phone_number: "+10000000000", verified_name: "Demo Business" }; } };
    }
    if (parsed.pathname.endsWith("/" + signup.phoneNumberId + "/register")) {
      assert.deepEqual(JSON.parse(options.body), { messaging_product: "whatsapp", pin: "123456" });
      return { ok: true, async json() { return { success: true }; } };
    }
    if (parsed.pathname.endsWith("/" + signup.wabaId + "/subscribed_apps")) {
      return { ok: true, async json() { return { success: true }; } };
    }
    throw new Error("Unexpected Meta request");
  };
  const app = makeApp({
    supabaseUrl: "https://example.supabase.co",
    supabaseAnonKey: "anon-key",
    supabaseServiceRoleKey: "service-key",
    appId: "123456789",
    appSecret: "server-side-secret",
    graphApiVersion: "v26.0",
    tokenAdapter: {
      async encryptAccessToken(token) { assert.equal(token, accessToken); return { ciphertext: "\\x656e63727970746564", keyVersion: "v1" }; },
      async resolveAccessToken(input) { assert.equal(input.ciphertext, "\\x656e63727970746564"); return accessToken; },
    },
    fetchImpl,
    createClientImpl,
  });
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise(resolve => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}/api/meta`;
    const headers = { "content-type": "application/json", authorization: "Bearer valid-session-token" };
    const exchange = await fetch(base + "/exchange", { method: "POST", headers, body: JSON.stringify(signup) });
    assert.equal(exchange.status, 200);
    assert.deepEqual(await exchange.json(), {
      pendingRegistration: true, botId: signup.botId, displayPhoneNumber: "+10000000000", businessName: "Demo Business",
    });
    assert.equal(saved.length, 1);
    assert.equal(saved[0].table, "whatsapp_connections");
    assert.equal(saved[0].values.access_token_ciphertext, "\\x656e63727970746564");
    assert.equal(saved[0].values.connection_status, "pending");

    const registration = await fetch(base + "/register", {
      method: "POST", headers, body: JSON.stringify({ botId: signup.botId, pin: "123456" }),
    });
    assert.equal(registration.status, 200);
    assert.deepEqual(await registration.json(), {
      connected: true, displayPhoneNumber: "+10000000000", businessName: "Demo Business",
    });
    assert.equal(savedConnection.connection_status, "connected");
    assert.equal(graphCalls.length, 5);
    assert.match(graphCalls[3].path, /register$/);
    assert.match(graphCalls[4].path, /subscribed_apps$/);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
