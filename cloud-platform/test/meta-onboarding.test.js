const test = require("node:test");
const assert = require("node:assert/strict");
const { validateSignupPayload, validateRegistrationPayload, exchangeEmbeddedSignupCode } = require("../src/meta-onboarding");

const valid = {
  code: "a-valid-authorization-code-with-enough-length",
  botId: "123e4567-e89b-12d3-a456-426614174000",
  wabaId: "123456789012345",
  phoneNumberId: "987654321098765",
};

test("validates the Meta signup code and selected WhatsApp assets", () => {
  assert.deepEqual(validateSignupPayload(valid), { value: valid });
});

test("rejects missing, malformed, and oversized signup fields", () => {
  assert.equal(validateSignupPayload({ ...valid, code: "" }).error, "invalid_authorization_code");
  assert.equal(validateSignupPayload({ ...valid, botId: "not-a-uuid" }).error, "invalid_bot_id");
  assert.equal(validateSignupPayload({ ...valid, wabaId: "not-numeric" }).error, "invalid_waba_id");
  assert.equal(validateSignupPayload({ ...valid, phoneNumberId: "12" }).error, "invalid_phone_number_id");
  assert.equal(validateRegistrationPayload({ botId: valid.botId, pin: "12345" }).error, "invalid_registration_pin");
  assert.deepEqual(validateRegistrationPayload({ botId: valid.botId, pin: "123456" }), { value: { botId: valid.botId, pin: "123456" } });
  assert.equal(validateSignupPayload({ ...valid, code: "x".repeat(4097) }).error, "invalid_authorization_code");
});

test("exchanges an embedded signup code server-side without exposing app credentials to the client", async () => {
  let requested;
  const token = "a-valid-meta-system-user-token-long-enough";
  const result = await exchangeEmbeddedSignupCode({
    code: valid.code,
    appId: "123456789012345",
    appSecret: "server-only-app-secret",
    graphApiVersion: "v26.0",
    fetchImpl: async (url, options) => {
      requested = { url: new URL(url), options };
      return { ok: true, async json() { return { access_token: token, token_type: "bearer" }; } };
    },
  });
  assert.equal(result, token);
  assert.equal(requested.url.pathname, "/v26.0/oauth/access_token");
  assert.equal(requested.url.searchParams.get("client_id"), "123456789012345");
  assert.equal(requested.url.searchParams.get("client_secret"), "server-only-app-secret");
  assert.equal(requested.url.searchParams.get("code"), valid.code);
  assert.equal(requested.options.method, "GET");
});

test("rejects failed code exchanges and invalid Graph API versions", async () => {
  await assert.rejects(() => exchangeEmbeddedSignupCode({
    code: valid.code, appId: "123456", appSecret: "server-secret", graphApiVersion: "latest",
    fetchImpl: async () => ({ ok: true, async json() { return { access_token: "short" }; } }),
  }), /META_GRAPH_API_VERSION_INVALID/);
  await assert.rejects(() => exchangeEmbeddedSignupCode({
    code: valid.code, appId: "123456", appSecret: "server-secret", graphApiVersion: "v26.0",
    fetchImpl: async () => ({ ok: false, async json() { return { error: { message: "invalid code" } }; } }),
  }), /META_CODE_EXCHANGE_FAILED/);
});
