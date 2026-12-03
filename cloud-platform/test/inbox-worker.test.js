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
      if (table === "webhook_inbox") return {
        update(values) { updates.push(values); return this; },
        async eq() { return { error: null }; }
      };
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
  assert.equal(updates[0].status, "processed");
});

test("worker rejects missing database client", async () => {
  await assert.rejects(() => runInboxBatch(null), /configured database client/);
});

test("STOP is persisted even when the bot is paused", async () => {
  const writes = [];
  const supabase = {
    from(table) {
      if (table === "whatsapp_connections") return {
        select() { return this; }, eq() { return this; },
        async maybeSingle() {
          return { data: { bot_id: "bot-1", bots: { id: "bot-1", status: "paused" } }, error: null };
        }
      };
      if (table === "bot_rules") return {
        select() { return this; }, eq() { return this; }, order() {
          return Promise.resolve({ data: [], error: null });
        }
      };
      if (table === "contact_consents") return {
        async upsert(row) { writes.push({ table, row }); return { error: null }; }
      };
      if (table === "webhook_inbox") return {
        update(row) { writes.push({ table, row }); return this; },
        async eq() { return { error: null }; }
      };
      throw new Error("Unexpected table " + table);
    }
  };
  const { processClaimedMessage } = require("../src/inbox-worker");
  const result = await processClaimedMessage(supabase, {
    id: "inbox-stop", phone_number_id: "phone-1", sender_wa_id: "user-1",
    provider_message_id: "wamid-stop", message_text: "STOP", attempt_count: 1
  });
  assert.equal(result.status, "processed");
  assert.equal(writes[0].row.consent_status, "opted_out");
  assert.equal(writes.some((write) => write.table === "outbound_jobs"), false);
});
