const test = require("node:test");
const assert = require("node:assert/strict");
const { isWithinCustomerServiceWindow, retryDelayMs, processOutboundJob } = require("../src/outbound-worker");

test("customer service window accepts only valid inbound timestamps younger than 24 hours", () => {
  const now = Date.parse("2026-12-03T12:00:00Z");
  assert.equal(isWithinCustomerServiceWindow("2026-12-03T00:00:00Z", now), true);
  assert.equal(isWithinCustomerServiceWindow("2026-12-02T11:59:59Z", now), false);
  assert.equal(isWithinCustomerServiceWindow(null, now), false);
  assert.equal(isWithinCustomerServiceWindow("invalid", now), false);
  assert.equal(isWithinCustomerServiceWindow("2026-12-03T13:00:00Z", now), false);
});

test("retry delay is bounded", () => {
  assert.equal(retryDelayMs(1), 60000);
  assert.equal(retryDelayMs(8), 3600000);
});

test("sender cancels opted-out contacts before token resolution or network access", async () => {
  const updates = [];
  const supabase = {
    from(table) {
      if (table === "outbound_jobs") return {
        select() { return this; }, eq() { return this; },
        async maybeSingle() {
          return { data: {
            id: "job-1", bot_id: "bot-1", phone_number_id: "phone-1",
            recipient_wa_id: "contact-1", message_text: "Hello",
            webhook_inbox: { provider_timestamp: "2026-12-03T11:00:00Z" },
            whatsapp_connections: { connection_status: "connected" },
            bots: { status: "active" },
          }, error: null };
        },
        update(values) { updates.push(values); return this; },
        async then(resolve) { resolve({ error: null }); },
      };
      if (table === "contact_consents") return {
        select() { return this; }, eq() { return this; },
        async maybeSingle() { return { data: { consent_status: "opted_out" }, error: null }; }
      };
      throw new Error("Unexpected table " + table);
    }
  };
  let resolved = false, fetched = false;
  const result = await processOutboundJob(supabase, { id: "job-1", attempt_count: 1 }, {
    now: Date.parse("2026-12-03T12:00:00Z"),
    tokenResolver: async () => { resolved = true; return "token"; },
    graphApiVersion: "v99.0",
    fetchImpl: async () => { fetched = true; }
  });
  assert.deepEqual(result, { status: "cancelled", reason: "CONTACT_OPTED_OUT" });
  assert.equal(resolved, false);
  assert.equal(fetched, false);
  assert.equal(updates[0].status, "cancelled");
});
