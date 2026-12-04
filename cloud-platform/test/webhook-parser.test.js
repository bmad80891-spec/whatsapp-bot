const test = require("node:test");
const assert = require("node:assert/strict");
const { extractIncomingMessages } = require("../src/webhook-parser");

test("extracts text messages with tenant-routing metadata", () => {
  const result = extractIncomingMessages({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ value: {
      metadata: { phone_number_id: "phone-123" },
      messages: [{
        id: "wamid.1", from: "201000000000", type: "text",
        text: { body: "Hello" }, timestamp: "1730000000"
      }]
    } }] }]
  });
  assert.deepEqual(result, [{
    providerMessageId: "wamid.1",
    senderWaId: "201000000000",
    phoneNumberId: "phone-123",
    messageType: "text",
    text: "Hello",
    timestamp: "1730000000"
  }]);
});

test("extracts supported interactive replies and ignores unsupported message bodies", () => {
  const result = extractIncomingMessages({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ value: { messages: [
      { id: "1", from: "a", type: "button", button: { text: "Confirm" } },
      { id: "2", from: "b", type: "interactive", interactive: { list_reply: { title: "Orders" } } },
      { id: "3", from: "c", type: "image", image: { id: "media" } }
    ] } }] }]
  });
  assert.deepEqual(result.map((item) => item.text), ["Confirm", "Orders", null]);
});

test("ignores delivery-status notifications and malformed webhook structures", () => {
  assert.deepEqual(extractIncomingMessages({ object: "other", entry: [] }), []);
  assert.deepEqual(extractIncomingMessages({ object: "whatsapp_business_account", entry: [
    { changes: [{ value: { statuses: [{ id: "wamid.status" }] } }] }
  ] }), []);
  assert.deepEqual(extractIncomingMessages(null), []);
});
