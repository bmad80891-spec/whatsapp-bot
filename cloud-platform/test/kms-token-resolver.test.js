const test = require("node:test");
const assert = require("node:assert/strict");
const { EncryptCommand, DecryptCommand } = require("@aws-sdk/client-kms");
const { createKmsTokenAdapter, toBuffer, ENCRYPTION_CONTEXT } = require("../src/kms-token-resolver");

test("encodes KMS ciphertext for PostgreSQL bytea and decrypts using the same context", async () => {
  const token = "a-valid-meta-access-token-long-enough";
  const encrypted = Buffer.from("ciphertext-bytes");
  const calls = [];
  const client = {
    async send(command) {
      calls.push(command);
      if (command instanceof EncryptCommand) return { CiphertextBlob: encrypted };
      if (command instanceof DecryptCommand) return { Plaintext: Buffer.from(token) };
      throw new Error("Unexpected KMS command");
    }
  };
  const adapter = createKmsTokenAdapter({ client, keyId: "alias/platform-token-key", keyVersion: "v1" });
  const stored = await adapter.encryptAccessToken(token);
  assert.equal(stored.ciphertext, "\\x" + encrypted.toString("hex"));
  assert.equal(stored.keyVersion, "v1");
  assert.equal(await adapter.resolveAccessToken(stored), token);
  assert.deepEqual(calls[0].input.EncryptionContext, ENCRYPTION_CONTEXT);
  assert.deepEqual(calls[1].input.EncryptionContext, ENCRYPTION_CONTEXT);
  assert.equal(calls[1].input.KeyId, "alias/platform-token-key");
});

test("rejects ciphertext with an unexpected key version", async () => {
  const adapter = createKmsTokenAdapter({
    client: { async send() { throw new Error("must not call KMS"); } },
    keyId: "alias/key", keyVersion: "v2"
  });
  await assert.rejects(() => adapter.resolveAccessToken({
    ciphertext: "\\x1234", keyVersion: "v1"
  }), /KMS_KEY_VERSION_MISMATCH/);
});

test("accepts only explicit byte buffers and PostgreSQL bytea hex strings", () => {
  assert.deepEqual(toBuffer("\\x616263"), Buffer.from("abc"));
  assert.deepEqual(toBuffer(Buffer.from("abc")), Buffer.from("abc"));
  assert.throws(() => toBuffer("not-ciphertext"), /PostgreSQL bytea/);
});
