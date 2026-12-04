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
test("retry delay is bounded", () => { assert.equal(retryDelayMs(1), 60000); assert.equal(retryDelayMs(8), 3600000); });
function makeSupabase(consentStatus, failUpdates = false) {
  const updates = [];
  return {
    updates,
    from(table) {
      if (table === "outbound_jobs") return {
        select() { return this; }, eq() { return this; },
        async maybeSingle() { return { data: { id: "job-1", bot_id: "bot-1", phone_number_id: "phone-1", recipient_wa_id: "contact-1", message_text: "Hello", webhook_inbox: { provider_timestamp: "2026-12-03T11:00:00Z" }, whatsapp_connections: { connection_status: "connected", access_token_ciphertext: "cipher", token_key_version: "v1" }, bots: { status: "active" } }, error: null }; },
        update(values) { updates.push(values); return { eq: async () => ({ error: failUpdates ? new Error("DB unavailable") : null }) }; },
      };
      if (table === "contact_consents") return { select() { return this; }, eq() { return this; }, async maybeSingle() { return { data: consentStatus ? { consent_status: consentStatus } : null, error: null }; } };
      throw new Error("Unexpected table " + table);
    }
  };
}
test("sender cancels opted-out contacts before token resolution or network access", async () => {
  const supabase = makeSupabase("opted_out"); let resolved = false, fetched = false;
  const result = await processOutboundJob(supabase, { id: "job-1", attempt_count: 1 }, {
    now: Date.parse("2026-12-03T12:00:00Z"),
    tokenResolver: async () => { resolved = true; return "a-long-enough-access-token"; },
    graphApiVersion: "v99.0", fetchImpl: async () => { fetched = true; }
  });
  assert.deepEqual(result, { status: "cancelled", reason: "CONTACT_OPTED_OUT" });
  assert.equal(resolved, false); assert.equal(fetched, false); assert.equal(supabase.updates[0].status, "cancelled");
});
test("accepted Meta delivery is quarantined rather than retried if the database update fails", async () => {
  const supabase = makeSupabase("opted_in", true); let fetchCount = 0;
  const result = await processOutboundJob(supabase, { id: "job-1", attempt_count: 1 }, {
    now: Date.parse("2026-12-03T12:00:00Z"),
    tokenResolver: async () => "a-long-enough-access-token", graphApiVersion: "v99.0",
    fetchImpl: async () => { fetchCount += 1; return { ok: true, json: async () => ({ messages: [{ id: "wamid.123" }] }) }; }
  });
  assert.deepEqual(result, { status: "unknown", reason: "DELIVERY_STATUS_UNKNOWN" });
  assert.equal(fetchCount, 1);
  assert.deepEqual(supabase.updates.map((row) => row.status), ["sent", "unknown"]);
});
