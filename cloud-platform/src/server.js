require("dotenv").config();

const crypto = require("node:crypto");
const path = require("node:path");
const express = require("express");
const helmet = require("helmet");
const { createClient } = require("@supabase/supabase-js");
const { extractIncomingMessages } = require("./webhook-parser");
const { persistIncomingMessages } = require("./inbox-store");
const { createDashboardRouter } = require("./dashboard-api");
const { createRateLimiter } = require("./rate-limit");
const { createKmsClient, createKmsTokenAdapter } = require("./kms-token-resolver");
const { createMetaOnboardingRouter } = require("./meta-onboarding");

const app = express();
const port = Number(process.env.PORT || 8080);
const verifyToken = process.env.META_VERIFY_TOKEN;
const appSecret = process.env.META_APP_SECRET;
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;
const metaAppId = process.env.META_APP_ID;
const metaConfigId = process.env.META_EMBEDDED_SIGNUP_CONFIG_ID;
const graphApiVersion = process.env.META_GRAPH_API_VERSION;
const kmsConfigured = Boolean(process.env.AWS_REGION && process.env.META_TOKEN_KMS_KEY_ID && process.env.META_TOKEN_KMS_KEY_VERSION);
const tokenAdapter = kmsConfigured ? createKmsTokenAdapter({
  client: createKmsClient(process.env.AWS_REGION),
  keyId: process.env.META_TOKEN_KMS_KEY_ID,
  keyVersion: process.env.META_TOKEN_KMS_KEY_VERSION,
}) : null;
const supabase = supabaseUrl && supabaseServiceRoleKey
  ? createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
  : null;

app.disable("x-powered-by");
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "https://cdn.jsdelivr.net", "https://connect.facebook.net"],
      styleSrc: ["'self'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
      connectSrc: ["'self'", "https://*.supabase.co", "https://*.supabase.in", "wss://*.supabase.co", "https://graph.facebook.com", "https://connect.facebook.net"],
      frameSrc: ["https://www.facebook.com", "https://web.facebook.com"],
      imgSrc: ["'self'", "data:"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
    },
  },
}));

app.get("/", (_req, res) => res.redirect(302, "/dashboard"));

app.get("/health", (_req, res) => {
  res.status(200).json({
    status: "ok",
    service: "cloud-whatsapp-bot-platform",
    integration: "meta-whatsapp-cloud-api",
    databaseConfigured: Boolean(supabase),
    metaWebhookConfigured: Boolean(verifyToken && verifyToken.length >= 32 && appSecret),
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
app.get("/dashboard", (_req, res) => res.sendFile(path.join(__dirname, "../public/dashboard.html")));
app.use(express.static(path.join(__dirname, "../public"), { index: "index.html", etag: true, maxAge: "5m" }));

// The browser receives only the public Supabase URL and anon key.
app.get("/api/config", (_req, res) => {
  if (!supabaseUrl || !supabaseAnonKey) {
    return res.status(503).json({ error: "dashboard_not_configured" });
  }
  return res.json({ supabaseUrl, supabaseAnonKey, metaAppId: metaAppId || null, metaConfigId: metaConfigId || null, graphApiVersion: graphApiVersion || null });
});

// Per-process protection for dashboard APIs. /api/config is registered above.
app.use("/api", createRateLimiter({ windowMs: 60_000, max: 120 }));
app.use("/api/meta", createMetaOnboardingRouter({
  supabaseUrl, supabaseAnonKey, supabaseServiceRoleKey,
  appId: metaAppId, appSecret, graphApiVersion, tokenAdapter,
}));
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
  if (!verifyToken || verifyToken.length < 32 || !appSecret) {
    console.warn("Meta webhooks are disabled until META_VERIFY_TOKEN (32+ chars) and META_APP_SECRET are configured.");
  }
  app.listen(port, "0.0.0.0", () => {
    console.log(`Cloud WhatsApp Bot Platform listening on port ${port}`);
  });
}

module.exports = { app, safeEqual, isValidMetaSignature };
