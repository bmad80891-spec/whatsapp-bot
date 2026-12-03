const test = require("node:test");
const assert = require("node:assert/strict");
const { retryDelayMs, runInboxBatch } = require("../src/inbox-worker");

test("retry delay grows exponentially and is capped", () => {
  assert.equal(retryDelayMs(1), 60_000);
  assert.equal(retryDelayMs(2), 120_000);
  assert.equal(retryDelayMs(8), 3_600_000);
});

test("worker claims rows and safely ignores messages for inactive or unknown bots", async () => {
  const updates = [];
  const supabase = {
    async rpc(name, args) {
      assert.equal(name, "claim_webhook_inbox");
      assert.equal(args.p_batch_size, 5);
      return { data: [{ id: "inbox-1", phone_number_id: "phone-1", attempt_count: 1 }], error: null };
    },
    from(table) {
      assert.equal(table, "whatsapp_connections");
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() { return { data: null, error: null }; }
      };
    }
  };
  const result = await runInboxBatch(supabase, 5);
  assert.equal(result.claimed, 1);
  assert.deepEqual(result.results, [{ status: "ignored", reason: "no_active_bot_connection" }]);
});

test("worker rejects missing database client", async () => {
  await assert.rejects(() => runInboxBatch(null), /configured database client/);
});
