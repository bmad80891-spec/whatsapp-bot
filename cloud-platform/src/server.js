require("dotenv").config();

const crypto = require("node:crypto");
const express = require("express");
const helmet = require("helmet");
const { createClient } = require("@supabase/supabase-js");
const { extractIncomingMessages } = require("./webhook-parser");
const { persistIncomingMessages } = require("./inbox-store");
const { createDashboardRouter } = require("./dashboard-api");

const app = express();
const port = Number(process.env.PORT || 8080);
const verifyToken = process.env.META_VERIFY_TOKEN;
const appSecret = process.env.META_APP_SECRET;
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;
const supabase = supabaseUrl && supabaseServiceRoleKey
  ? createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
  : null;

app.disable("x-powered-by");
app.use(helmet());

app.get("/health", (_req, res) => {
  res.status(200).json({
    status: "ok",
    service: "cloud-whatsapp-bot-platform",
    integration: "meta-whatsapp-cloud-api",
    databaseConfigured: Boolean(supabase),
  });
});

// Meta webhook verification handshake.
app.get("/webhooks/whatsapp", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (
    mode === "subscribe" &&
    typeof token === "string" &&
    typeof verifyToken === "string" &&
    verifyToken.length >= 32 &&
    safeEqual(token, verifyToken) &&
    typeof challenge === "string"
  ) {
    return res.status(200).type("text/plain").send(challenge);
  }
  return res.sendStatus(403);
});

// Keep the exact raw body for Meta's X-Hub-Signature-256 validation.
app.post(
  "/webhooks/whatsapp",
  express.raw({ type: "application/json", limit: "1mb" }),
  async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !isValidMetaSignature(req.body, req.get("x-hub-signature-256"))) {
      return res.sendStatus(401);
    }

    let event;
    try {
      event = JSON.parse(req.body.toString("utf8"));
    } catch {
      return res.sendStatus(400);
    }

    // Persist normalized messages before acknowledging so Meta can retry on storage failures.
    // Never log message contents, sender identifiers, or access tokens.
    const incomingMessages = extractIncomingMessages(event);
    if (incomingMessages.length > 0) {
      if (!supabase) return res.sendStatus(503);
      try {
        await persistIncomingMessages(supabase, incomingMessages);
      } catch (error) {
        console.error("Webhook inbox persistence failed", { code: error.code || "UNKNOWN" });
        return res.sendStatus(503);
      }
    }

    console.log("Verified WhatsApp webhook received", {
      object: event.object,
      entries: Array.isArray(event.entry) ? event.entry.length : 0,
      incomingMessages: incomingMessages.length,
    });
    return res.sendStatus(200);
  }
);

app.use(express.json({ limit: "32kb" }));

app.use("/api", createDashboardRouter({ supabaseUrl, supabaseAnonKey }));

app.use((_req, res) => {
  res.status(404).json({ error: "not_found" });
});

function safeEqual(left, right) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function isValidMetaSignature(rawBody, header, secret = appSecret) {
  if (!secret || !header || !/^sha256=[a-f0-9]{64}$/i.test(header)) return false;
  const expected = "sha256=" + crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  return safeEqual(header.toLowerCase(), expected.toLowerCase());
}

if (require.main === module) {
  if (!verifyToken || verifyToken.length < 32) {
    console.error("META_VERIFY_TOKEN must be configured with at least 32 characters.");
    process.exit(1);
  }
  if (!appSecret) {
    console.error("META_APP_SECRET must be configured before accepting webhooks.");
    process.exit(1);
  }
  app.listen(port, "0.0.0.0", () => {
    console.log(`Cloud WhatsApp Bot Platform listening on port ${port}`);
  });
}

module.exports = { app, safeEqual, isValidMetaSignature };
