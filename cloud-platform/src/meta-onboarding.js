const express = require("express");
const { createClient } = require("@supabase/supabase-js");

const GRAPH_API_BASE = "https://graph.facebook.com";

function validateRegistrationPayload(body) {
  const input = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  if (typeof input.botId !== "string" || !/^[0-9a-f-]{36}$/i.test(input.botId)) return { error: "invalid_bot_id" };
  if (typeof input.pin !== "string" || !/^\\d{6}$/.test(input.pin)) return { error: "invalid_registration_pin" };
  return { value: { botId: input.botId, pin: input.pin } };
}

function validateSignupPayload(body) {
  const input = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const code = input.code;
  const botId = input.botId;
  const wabaId = input.wabaId;
  const phoneNumberId = input.phoneNumberId;
  if (typeof code !== "string" || code.length < 20 || code.length > 4096) return { error: "invalid_authorization_code" };
  if (typeof botId !== "string" || !/^[0-9a-f-]{36}$/i.test(botId)) return { error: "invalid_bot_id" };
  if (typeof wabaId !== "string" || !/^\d{5,32}$/.test(wabaId)) return { error: "invalid_waba_id" };
  if (typeof phoneNumberId !== "string" || !/^\d{5,32}$/.test(phoneNumberId)) return { error: "invalid_phone_number_id" };
  return { value: { code, botId, wabaId, phoneNumberId } };
}

async function graphRequest({ version, path, accessToken, fetchImpl, method = "GET", body }) {
  const url = new URL(GRAPH_API_BASE + "/" + version + "/" + path);
  const response = await fetchImpl(url, {
    method,
    headers: {
      authorization: "Bearer " + accessToken,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15_000),
  });
  let payload = {};
  try { payload = await response.json(); } catch { /* Meta may return a non-JSON error */ }
  if (!response.ok) {
    const code = payload && payload.error && payload.error.code;
    const error = new Error("META_GRAPH_REQUEST_FAILED");
    error.providerCode = Number.isInteger(code) ? code : null;
    throw error;
  }
  return payload;
}

async function exchangeEmbeddedSignupCode({ code, appId, appSecret, graphApiVersion, fetchImpl = globalThis.fetch }) {
  if (!/^\d+$/.test(appId || "") || typeof appSecret !== "string" || appSecret.length < 8) {
    throw new Error("META_APP_NOT_CONFIGURED");
  }
  if (!/^v\d+\.\d+$/.test(graphApiVersion || "")) throw new Error("META_GRAPH_API_VERSION_INVALID");
  if (typeof fetchImpl !== "function") throw new Error("FETCH_NOT_AVAILABLE");

  const url = new URL(GRAPH_API_BASE + "/" + graphApiVersion + "/oauth/access_token");
  url.searchParams.set("client_id", appId);
  url.searchParams.set("client_secret", appSecret);
  url.searchParams.set("code", code);
  const response = await fetchImpl(url, { method: "GET", signal: AbortSignal.timeout(15_000) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || typeof payload.access_token !== "string" || payload.access_token.length < 20) {
    throw new Error("META_CODE_EXCHANGE_FAILED");
  }
  return payload.access_token;
}

function createMetaOnboardingRouter({
  supabaseUrl,
  supabaseAnonKey,
  supabaseServiceRoleKey,
  appId,
  appSecret,
  graphApiVersion,
  tokenAdapter,
  fetchImpl = globalThis.fetch,
  createClientImpl = createClient,
}) {
  const router = express.Router();
  const serverDb = supabaseUrl && supabaseServiceRoleKey
    ? createClientImpl(supabaseUrl, supabaseServiceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      })
    : null;

  router.use(async (req, res, next) => {
    const match = (req.get("authorization") || "").match(/^Bearer\s+([A-Za-z0-9._~-]+)$/);
    if (!match) return res.status(401).json({ error: "authentication_required" });
    if (!supabaseUrl || !supabaseAnonKey || !serverDb) return res.status(503).json({ error: "onboarding_not_configured" });
    try {
      const callerDb = createClientImpl(supabaseUrl, supabaseAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: { headers: { Authorization: "Bearer " + match[1] } },
      });
      const { data, error } = await callerDb.auth.getUser(match[1]);
      if (error || !data || !data.user) return res.status(401).json({ error: "invalid_session" });
      if (!data.user.email_confirmed_at) return res.status(403).json({ error: "verified_email_required" });
      req.user = data.user;
      return next();
    } catch {
      return res.status(503).json({ error: "authentication_unavailable" });
    }
  });

  router.post("/exchange", async (req, res) => {
    const validated = validateSignupPayload(req.body);
    if (validated.error) return res.status(400).json({ error: validated.error });
    if (!appId || !appSecret || !graphApiVersion || !tokenAdapter) {
      return res.status(503).json({ error: "meta_onboarding_not_configured" });
    }

    const { code, botId, wabaId, phoneNumberId } = validated.value;
    try {
      const { data: bot, error: botError } = await serverDb.from("bots")
        .select("id,owner_user_id").eq("id", botId).eq("owner_user_id", req.user.id).maybeSingle();
      if (botError) return res.status(503).json({ error: "bot_ownership_check_failed" });
      if (!bot) return res.status(404).json({ error: "bot_not_found" });

      const { data: existing, error: existingError } = await serverDb.from("whatsapp_connections")
        .select("bot_id").eq("phone_number_id", phoneNumberId).maybeSingle();
      if (existingError) return res.status(503).json({ error: "connection_check_failed" });
      if (existing && existing.bot_id !== botId) return res.status(409).json({ error: "phone_number_already_linked" });

      const accessToken = await exchangeEmbeddedSignupCode({
        code, appId, appSecret, graphApiVersion, fetchImpl,
      });

      const [waba, phone] = await Promise.all([
        graphRequest({ version: graphApiVersion, path: wabaId + "?fields=id,name", accessToken, fetchImpl }),
        graphRequest({ version: graphApiVersion, path: phoneNumberId + "?fields=id,display_phone_number,verified_name", accessToken, fetchImpl }),
      ]);
      if (String(waba.id) !== wabaId || String(phone.id) !== phoneNumberId) {
        return res.status(422).json({ error: "meta_asset_verification_failed" });
      }

      const encrypted = await tokenAdapter.encryptAccessToken(accessToken);
      const { error: saveError } = await serverDb.from("whatsapp_connections").upsert({
        bot_id: botId,
        waba_id: wabaId,
        phone_number_id: phoneNumberId,
        display_phone_number: typeof phone.display_phone_number === "string" ? phone.display_phone_number.slice(0, 40) : null,
        business_name: typeof phone.verified_name === "string" ? phone.verified_name.slice(0, 120) : (typeof waba.name === "string" ? waba.name.slice(0, 120) : null),
        access_token_ciphertext: encrypted.ciphertext,
        token_key_version: encrypted.keyVersion,
        connection_status: "pending",
        connected_at: null,
      }, { onConflict: "bot_id" });
      if (saveError) return res.status(503).json({ error: "connection_save_failed" });

      return res.status(200).json({
        pendingRegistration: true,
        botId,
        displayPhoneNumber: typeof phone.display_phone_number === "string" ? phone.display_phone_number : null,
        businessName: typeof phone.verified_name === "string" ? phone.verified_name : null,
      });
    } catch (error) {
      const providerCode = Number.isInteger(error && error.providerCode) ? error.providerCode : undefined;
      console.error("Meta WhatsApp asset exchange failed", { code: error && error.message || "UNKNOWN", providerCode });
      const known = new Set(["META_CODE_EXCHANGE_FAILED", "META_GRAPH_REQUEST_FAILED", "META_APP_NOT_CONFIGURED", "META_GRAPH_API_VERSION_INVALID"]);
      return res.status(502).json({ error: known.has(error.message) ? error.message.toLowerCase() : "meta_onboarding_failed" });
    }
  });

  router.post("/register", async (req, res) => {
    const validated = validateRegistrationPayload(req.body);
    if (validated.error) return res.status(400).json({ error: validated.error });
    if (!graphApiVersion || !tokenAdapter) return res.status(503).json({ error: "meta_onboarding_not_configured" });
    const { botId, pin } = validated.value;
    try {
      const { data: bot, error: botError } = await serverDb.from("bots")
        .select("id").eq("id", botId).eq("owner_user_id", req.user.id).maybeSingle();
      if (botError) return res.status(503).json({ error: "bot_ownership_check_failed" });
      if (!bot) return res.status(404).json({ error: "bot_not_found" });

      const { data: connection, error: connectionError } = await serverDb.from("whatsapp_connections")
        .select("waba_id,phone_number_id,access_token_ciphertext,token_key_version,connection_status,display_phone_number,business_name")
        .eq("bot_id", botId).maybeSingle();
      if (connectionError) return res.status(503).json({ error: "connection_lookup_failed" });
      if (!connection) return res.status(404).json({ error: "pending_connection_not_found" });
      if (connection.connection_status === "connected") {
        return res.json({ connected: true, displayPhoneNumber: connection.display_phone_number || null, businessName: connection.business_name || null });
      }

      const accessToken = await tokenAdapter.resolveAccessToken({
        ciphertext: connection.access_token_ciphertext,
        keyVersion: connection.token_key_version,
      });

      await graphRequest({
        version: graphApiVersion, path: connection.phone_number_id + "/register",
        accessToken, fetchImpl, method: "POST",
        body: { messaging_product: "whatsapp", pin },
      });
      await graphRequest({
        version: graphApiVersion, path: connection.waba_id + "/subscribed_apps",
        accessToken, fetchImpl, method: "POST",
      });

      const { error: updateError } = await serverDb.from("whatsapp_connections")
        .update({ connection_status: "connected", connected_at: new Date().toISOString() })
        .eq("bot_id", botId);
      if (updateError) return res.status(503).json({ error: "connection_status_update_failed" });
      return res.json({
        connected: true,
        displayPhoneNumber: connection.display_phone_number || null,
        businessName: connection.business_name || null,
      });
    } catch (error) {
      const providerCode = Number.isInteger(error && error.providerCode) ? error.providerCode : undefined;
      console.error("Meta WhatsApp phone registration failed", { code: error && error.message || "UNKNOWN", providerCode });
      return res.status(502).json({ error: "phone_registration_failed" });
    }
  });

  return router;
}

module.exports = { validateSignupPayload, validateRegistrationPayload, exchangeEmbeddedSignupCode, createMetaOnboardingRouter };
