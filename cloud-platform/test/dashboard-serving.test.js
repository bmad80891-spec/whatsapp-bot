const test = require("node:test");
const assert = require("node:assert/strict");
const { app } = require("../src/server");

test("serves dashboard page and browser assets", async (t) => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const page = await fetch(base + "/dashboard");
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type") || "", /text\/html/);
  const html = await page.text();
  assert.match(html, /SHADOW/);
  assert.match(html, /dashboard\.js/);
  const script = await fetch(base + "/dashboard.js");
  assert.equal(script.status, 200);
  assert.match(await script.text(), /signInWithOtp/);
});

test("public dashboard config fails closed when environment is not configured", async (t) => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/config`);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "dashboard_not_configured" });
});
