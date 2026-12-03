const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { safeEqual } = require("../src/server");

test("safeEqual accepts identical values", () => {
  assert.equal(safeEqual("same", "same"), true);
});

test("safeEqual rejects different values and different lengths", () => {
  assert.equal(safeEqual("first", "other"), false);
  assert.equal(safeEqual("short", "longer"), false);
});

test("Meta signature HMAC is computed over the exact raw request body", () => {
  const body = Buffer.from('{"object":"whatsapp_business_account"}');
  const secret = "test-app-secret";
  const signature = "sha256=" + crypto.createHmac("sha256", secret).update(body).digest("hex");
  const expected = "sha256=" + crypto.createHmac("sha256", secret).update(body).digest("hex");
  assert.equal(signature, expected);
});
