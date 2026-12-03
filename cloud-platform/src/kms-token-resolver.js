const {
  KMSClient,
  EncryptCommand,
  DecryptCommand,
} = require("@aws-sdk/client-kms");

const ENCRYPTION_CONTEXT = Object.freeze({
  application: "cloud-whatsapp-bot-platform",
  purpose: "whatsapp-cloud-api-access-token",
});

function toBuffer(ciphertext) {
  if (Buffer.isBuffer(ciphertext)) return ciphertext;
  if (ciphertext instanceof Uint8Array) return Buffer.from(ciphertext);
  if (typeof ciphertext === "string" && /^\\x[0-9a-f]+$/i.test(ciphertext) && ciphertext.length % 2 === 0) {
    return Buffer.from(ciphertext.slice(2), "hex");
  }
  throw new TypeError("Ciphertext must be a PostgreSQL bytea value or byte buffer.");
}

function createKmsTokenAdapter({ client, keyId, keyVersion }) {
  if (!client || typeof client.send !== "function") throw new TypeError("A KMS client is required.");
  if (typeof keyId !== "string" || !keyId.trim()) throw new TypeError("A KMS key ID is required.");
  if (typeof keyVersion !== "string" || !keyVersion.trim()) throw new TypeError("A KMS key version is required.");

  return {
    async encryptAccessToken(accessToken) {
      if (typeof accessToken !== "string" || accessToken.length < 20) {
        throw new TypeError("A valid access token is required.");
      }
      const result = await client.send(new EncryptCommand({
        KeyId: keyId,
        Plaintext: Buffer.from(accessToken, "utf8"),
        EncryptionContext: ENCRYPTION_CONTEXT,
      }));
      if (!result.CiphertextBlob) throw new Error("KMS_ENCRYPTION_FAILED");
      return {
        ciphertext: "\\x" + Buffer.from(result.CiphertextBlob).toString("hex"),
        keyVersion,
      };
    },

    async resolveAccessToken({ ciphertext, keyVersion: storedVersion }) {
      if (storedVersion !== keyVersion) throw new Error("KMS_KEY_VERSION_MISMATCH");
      const result = await client.send(new DecryptCommand({
        KeyId: keyId,
        CiphertextBlob: toBuffer(ciphertext),
        EncryptionContext: ENCRYPTION_CONTEXT,
      }));
      const token = result.Plaintext ? Buffer.from(result.Plaintext).toString("utf8") : "";
      if (token.length < 20) throw new Error("KMS_DECRYPTION_FAILED");
      return token;
    },
  };
}

function createKmsClient(region) {
  if (typeof region !== "string" || !region.trim()) throw new TypeError("AWS_REGION is required.");
  return new KMSClient({ region });
}

module.exports = { ENCRYPTION_CONTEXT, toBuffer, createKmsTokenAdapter, createKmsClient };
