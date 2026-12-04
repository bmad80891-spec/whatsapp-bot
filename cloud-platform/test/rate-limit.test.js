const test = require("node:test");
const assert = require("node:assert/strict");
const { createRateLimiter } = require("../src/rate-limit");
function response() {
  return { headers: {}, statusCode: 200, body: null,
    set(k, v) { this.headers[k] = v; return this; },
    status(n) { this.statusCode = n; return this; },
    json(v) { this.body = v; return this; } };
}
test("rate limiter allows requests up to the configured limit", () => {
  let now = 1000; const limit = createRateLimiter({ windowMs: 10000, max: 2, now: () => now });
  for (let i = 0; i < 2; i++) { const res = response(); let called = false; limit({ ip: "a" }, res, () => { called = true; }); assert.equal(called, true); }
  const res = response(); limit({ ip: "a" }, res, () => assert.fail("must be limited"));
  assert.equal(res.statusCode, 429); assert.equal(res.body.error, "rate_limit_exceeded");
  now += 10001; const next = response(); let called = false; limit({ ip: "a" }, next, () => { called = true; }); assert.equal(called, true);
});
test("rate limiter tracks clients independently", () => {
  const limit = createRateLimiter({ max: 1 });
  let called = false; limit({ ip: "a" }, response(), () => { called = true; }); assert.equal(called, true);
  called = false; limit({ ip: "b" }, response(), () => { called = true; }); assert.equal(called, true);
});

test("rate limiter bounds memory for high-cardinality client addresses", () => {
  const limit = createRateLimiter({ max: 2, maxKeys: 2, windowMs: 10000, now: () => 1000 });
  const call = (ip) => {
    const res = response(); let called = false;
    limit({ ip }, res, () => { called = true; });
    return { res, called };
  };
  assert.equal(call("client-a").called, true);
  assert.equal(call("client-b").called, true);
  assert.equal(call("client-c").called, false);
  assert.equal(call("client-d").res.statusCode, 429);
});

test("rate limiter rejects unsafe configuration", () => {
  assert.throws(() => createRateLimiter({ max: 0 }), /max/);
  assert.throws(() => createRateLimiter({ maxKeys: 1 }), /maxKeys/);
});
