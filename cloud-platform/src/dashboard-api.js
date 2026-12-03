const express = require("express");
const { createClient } = require("@supabase/supabase-js");
const RULE_TYPES = new Set(["welcome", "keyword", "faq", "fallback", "handoff"]);
function isValidTimezone(value) {
  if (typeof value !== "string" || value.length < 1 || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
function validateBotPayload(body, partial = false) {
  const input = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const output = {};
  if (!partial || Object.hasOwn(input, "name")) {
    if (typeof input.name !== "string" || input.name.trim().length < 2 || input.name.trim().length > 80) return { error: "name_must_be_2_to_80_characters" };
    output.name = input.name.trim();
  }
  if (!partial || Object.hasOwn(input, "description")) {
    if (input.description !== undefined && (typeof input.description !== "string" || input.description.length > 500)) return { error: "description_must_be_under_500_characters" };
    output.description = (input.description || "").trim();
  }
  if (!partial || Object.hasOwn(input, "timezone")) {
    if (input.timezone !== undefined && !isValidTimezone(input.timezone)) return { error: "invalid_timezone" };
    output.timezone = input.timezone || "UTC";
  }
  if (!Object.keys(output).length) return { error: "no_valid_fields" };
  return { value: output };
}
function validateRulePayload(body, partial = false) {
  const input = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const output = {};
  if (!partial || Object.hasOwn(input, "rule_type")) {
    if (!RULE_TYPES.has(input.rule_type)) return { error: "invalid_rule_type" };
    output.rule_type = input.rule_type;
  }
  if (!partial || Object.hasOwn(input, "trigger_text")) {
    if (input.trigger_text !== undefined && (typeof input.trigger_text !== "string" || input.trigger_text.length > 1200)) return { error: "invalid_trigger_text" };
    output.trigger_text = input.trigger_text || "";
  }
  if (!partial || Object.hasOwn(input, "response_text")) {
    if (typeof input.response_text !== "string" || input.response_text.trim().length < 1 || input.response_text.length > 4096) return { error: "response_must_be_1_to_4096_characters" };
    output.response_text = input.response_text.trim();
  }
  if (!partial || Object.hasOwn(input, "priority")) {
    const priority = input.priority === undefined ? 100 : input.priority;
    if (!Number.isInteger(priority) || priority < 0 || priority > 1000) return { error: "priority_must_be_0_to_1000" };
    output.priority = priority;
  }
  if (!partial || Object.hasOwn(input, "enabled")) {
    if (input.enabled !== undefined && typeof input.enabled !== "boolean") return { error: "enabled_must_be_boolean" };
    output.enabled = input.enabled === undefined ? true : input.enabled;
  }
  if (!Object.keys(output).length) return { error: "no_valid_fields" };
  return { value: output };
}
function createDashboardRouter({ supabaseUrl, supabaseAnonKey, createClientImpl = createClient }) {
  const router = express.Router();
  router.use(async (req, res, next) => {
    const match = (req.get("authorization") || "").match(/^Bearer\s+([A-Za-z0-9._~-]+)$/);
    if (!match) return res.status(401).json({ error: "authentication_required" });
    if (!supabaseUrl || !supabaseAnonKey) return res.status(503).json({ error: "dashboard_not_configured" });
    const client = createClientImpl(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: "Bearer " + match[1] } },
    });
    const { data, error } = await client.auth.getUser(match[1]);
    if (error || !data || !data.user) return res.status(401).json({ error: "invalid_session" });
    req.user = data.user;
    req.userDb = client;
    return next();
  });
  router.get("/me", async (req, res) => {
    const email = typeof req.user.email === "string" ? req.user.email : null;
    if (!email || !req.user.email_confirmed_at) return res.status(422).json({ error: "verified_email_required" });
    const metadataName = req.user.user_metadata && (req.user.user_metadata.full_name || req.user.user_metadata.name);
    const displayName = typeof metadataName === "string" && metadataName.trim() ? metadataName.trim().slice(0, 100) : email.split("@")[0].slice(0, 100);
    const { data, error } = await req.userDb.from("platform_users").upsert({ id: req.user.id, email, display_name: displayName }, { onConflict: "id" }).select("id,email,display_name,created_at").single();
    if (error) return res.status(500).json({ error: "profile_unavailable" });
    return res.json({ profile: data });
  });
  router.get("/bots", async (req, res) => {
    const { data, error } = await req.userDb.from("bots").select("id,name,description,status,timezone,created_at,updated_at").order("created_at", { ascending: false });
    if (error) return res.status(500).json({ error: "bots_unavailable" });
    return res.json({ bots: data || [] });
  });
  router.post("/bots", async (req, res) => {
    const v = validateBotPayload(req.body);
    if (v.error) return res.status(400).json({ error: v.error });
    const { data, error } = await req.userDb.from("bots").insert({ ...v.value, owner_user_id: req.user.id, status: "draft" }).select("id,name,description,status,timezone,created_at,updated_at").single();
    if (error) return res.status(400).json({ error: "bot_creation_failed" });
    return res.status(201).json({ bot: data });
  });
  router.patch("/bots/:botId", async (req, res) => {
    const v = validateBotPayload(req.body, true);
    if (v.error) return res.status(400).json({ error: v.error });
    const { data, error } = await req.userDb.from("bots").update({ ...v.value, updated_at: new Date().toISOString() }).eq("id", req.params.botId).select("id,name,description,status,timezone,created_at,updated_at").maybeSingle();
    if (error) return res.status(400).json({ error: "bot_update_failed" });
    if (!data) return res.status(404).json({ error: "bot_not_found" });
    return res.json({ bot: data });
  });
  router.post("/bots/:botId/pause", async (req, res) => {
    const { data, error } = await req.userDb.from("bots").update({ status: "paused", updated_at: new Date().toISOString() }).eq("id", req.params.botId).select("id,name,status").maybeSingle();
    if (error) return res.status(400).json({ error: "bot_pause_failed" });
    if (!data) return res.status(404).json({ error: "bot_not_found" });
    return res.json({ bot: data });
  });
  router.get("/bots/:botId/rules", async (req, res) => {
    const { data, error } = await req.userDb.from("bot_rules").select("id,rule_type,trigger_text,response_text,enabled,priority,created_at").eq("bot_id", req.params.botId).order("priority", { ascending: true });
    if (error) return res.status(500).json({ error: "rules_unavailable" });
    return res.json({ rules: data || [] });
  });
  router.post("/bots/:botId/rules", async (req, res) => {
    const v = validateRulePayload(req.body);
    if (v.error) return res.status(400).json({ error: v.error });
    const { data, error } = await req.userDb.from("bot_rules").insert({ ...v.value, bot_id: req.params.botId }).select("id,rule_type,trigger_text,response_text,enabled,priority,created_at").single();
    if (error) return res.status(400).json({ error: "rule_creation_failed" });
    return res.status(201).json({ rule: data });
  });
  router.patch("/rules/:ruleId", async (req, res) => {
    const v = validateRulePayload(req.body, true);
    if (v.error) return res.status(400).json({ error: v.error });
    const { data, error } = await req.userDb.from("bot_rules").update(v.value).eq("id", req.params.ruleId).select("id,rule_type,trigger_text,response_text,enabled,priority,created_at").maybeSingle();
    if (error) return res.status(400).json({ error: "rule_update_failed" });
    if (!data) return res.status(404).json({ error: "rule_not_found" });
    return res.json({ rule: data });
  });
  router.delete("/rules/:ruleId", async (req, res) => {
    const { data, error } = await req.userDb.from("bot_rules").delete().eq("id", req.params.ruleId).select("id").maybeSingle();
    if (error) return res.status(400).json({ error: "rule_delete_failed" });
    if (!data) return res.status(404).json({ error: "rule_not_found" });
    return res.sendStatus(204);
  });
  return router;
}
module.exports = { RULE_TYPES, isValidTimezone, validateBotPayload, validateRulePayload, createDashboardRouter };
