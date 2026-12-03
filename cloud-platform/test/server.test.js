const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { safeEqual, isValidMetaSignature } = require("../src/server");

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
