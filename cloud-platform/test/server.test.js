const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { app, safeEqual, isValidMetaSignature } = require("../src/server");

test("safeEqual accepts identical values", () => {
  assert.equal(safeEqual("same", "same"), true);
});

test("safeEqual rejects different values and different lengths", () => {
  assert.equal(safeEqual("first", "other"), false);
  assert.equal(safeEqual("short", "longer"), false);
});

test("Meta webhook signature accepts the matching raw-body HMAC", () => {
  const body = Buffer.from('{"object":"whatsapp_business_account"}');
  const secret = "test-app-secret";
  const signature = "sha256=" + crypto.createHmac("sha256", secret).update(body).digest("hex");
  assert.equal(isValidMetaSignature(body, signature, secret), true);
});

test("Meta webhook signature rejects altered body, wrong secret, and malformed header", () => {
  const body = Buffer.from('{"object":"whatsapp_business_account"}');
  const secret = "test-app-secret";
  const signature = "sha256=" + crypto.createHmac("sha256", secret).update(body).digest("hex");
  assert.equal(isValidMetaSignature(Buffer.from("{}"), signature, secret), false);
  assert.equal(isValidMetaSignature(body, signature, "wrong-secret"), false);
  assert.equal(isValidMetaSignature(body, "sha1=bad", secret), false);
});

test("homepage redirects visitors to the dashboard", async () => {
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise((resolve) => server.once("listening", resolve));
    const address = server.address();
    const response = await fetch(`http://127.0.0.1:${address.port}/`, { redirect: "manual" });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), "/dashboard");
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("dashboard route serves the dashboard document", async () => {
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise((resolve) => server.once("listening", resolve));
    const address = server.address();
    const response = await fetch(`http://127.0.0.1:${address.port}/dashboard`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") || "", /text\\/html/);
    assert.match(await response.text(), /SHADOW BOT/i);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
