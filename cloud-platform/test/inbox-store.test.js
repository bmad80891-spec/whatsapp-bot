const test = require("node:test");
const assert = require("node:assert/strict");
const { mapIncomingMessage, persistIncomingMessages, toProviderTimestamp } = require("../src/inbox-store");

const message = {
  providerMessageId: "wamid.123",
  senderWaId: "201000000000",
  phoneNumberId: "phone-123",
  messageType: "text",
  text: "Hello",
  timestamp: "1730000000"
};

test("maps an incoming message to minimal private inbox columns", () => {
  assert.deepEqual(mapIncomingMessage(message), {
    provider_message_id: "wamid.123",
    phone_number_id: "phone-123",
    sender_wa_id: "201000000000",
    message_type: "text",
    message_text: "Hello",
    provider_timestamp: "2024-10-27T03:33:20.000Z"
  });
});

test("rejects messages without tenant routing metadata", () => {
  assert.throws(() => mapIncomingMessage({ ...message, phoneNumberId: null }), /routing/);
});

test("normalizes unsupported message bodies and invalid timestamps safely", () => {
  assert.equal(mapIncomingMessage({ ...message, text: null, timestamp: "bad" }).message_text, null);
  assert.equal(toProviderTimestamp("bad"), null);
  assert.equal(toProviderTimestamp(null), null);
});

test("uses provider message ID as an idempotency key", async () => {
  let captured;
  const supabase = {
    from(table) {
      assert.equal(table, "webhook_inbox");
      return {
        async upsert(rows, options) {
          captured = { rows, options };
          return { error: null };
        }
      };
    }
  };
  const result = await persistIncomingMessages(supabase, [message]);
  assert.deepEqual(result, { submitted: 1 });
  assert.equal(captured.options.onConflict, "provider_message_id");
  assert.equal(captured.options.ignoreDuplicates, true);
  assert.equal(captured.rows[0].provider_message_id, "wamid.123");
});

test("does not write an empty message batch", async () => {
  const result = await persistIncomingMessages({ from() { throw new Error("must not run"); } }, []);
  assert.deepEqual(result, { inserted: 0 });
});
