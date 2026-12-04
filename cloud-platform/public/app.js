(() => {
  const $ = (id) => document.getElementById(id);
  const state = { client: null, session: null, bots: [], selectedBot: null, rules: [] };
  const labels = { draft: "مسودة", pending_connection: "بانتظار الربط", active: "نشط", paused: "متوقف", suspended: "معلّق", welcome: "ترحيب", keyword: "كلمة مفتاحية", faq: "سؤال شائع", fallback: "رد افتراضي", handoff: "تحويل لموظف" };
  function show(id) { $(id).classList.remove("hidden"); }
  function hide(id) { $(id).classList.add("hidden"); }
  function message(target, text, type = "") { const el = $(target); el.textContent = text; el.className = "notice " + type; }
  function toast(text) { const el = $("toast"); el.textContent = text; el.classList.add("show"); setTimeout(() => el.classList.remove("show"), 2600); }
  async function api(path, options = {}) {
    if (!state.session?.access_token) throw new Error("انتهت الجلسة، سجّل الدخول مرة أخرى.");
    const response = await fetch("/api" + path, { ...options, headers: { "Content-Type": "application/json", Authorization: "Bearer " + state.session.access_token, ...(options.headers || {}) } });
    if (response.status === 204) return {};
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || "تعذر تنفيذ الطلب.");
    return body;
  }
  function setBusy(form, busy) { const button = form.querySelector("button[type=submit]"); if (button) button.disabled = busy; }
  async function loadDashboard() {
    const me = await api("/me");
    $("profile-name").textContent = "مرحباً " + me.profile.display_name + " — أدر بوتاتك من مكان واحد.";
    await loadBots();
    hide("loading"); hide("auth"); show("dashboard"); show("logout");
  }
  async function loadBots() {
    const result = await api("/bots");
    state.bots = result.bots || [];
    $("bot-count").textContent = state.bots.length;
    const list = $("bot-list"); list.replaceChildren();
    if (!state.bots.length) {
      const note = document.createElement("p"); note.className = "muted"; note.textContent = "لم تنشئ أي بوت بعد."; list.append(note);
    }
    state.bots.forEach((bot) => {
      const button = document.createElement("button"); button.type = "button"; button.className = "bot-item" + (state.selectedBot?.id === bot.id ? " active" : "");
      const name = document.createElement("strong"); name.textContent = bot.name;
      const status = document.createElement("small"); status.textContent = labels[bot.status] || bot.status;
      button.append(name, status); button.addEventListener("click", () => selectBot(bot.id)); list.append(button);
    });
    if (state.selectedBot) {
      const still = state.bots.find((bot) => bot.id === state.selectedBot.id);
      if (still) { state.selectedBot = still; renderSelected(); await loadRules(); }
      else { state.selectedBot = null; hide("bot-workspace"); show("empty-state"); }
    }
  }
  async function selectBot(id) {
    state.selectedBot = state.bots.find((bot) => bot.id === id) || null;
    renderSelected(); await loadRules(); await loadBotsListOnly();
  }
  function renderSelected() {
    if (!state.selectedBot) return;
    hide("empty-state"); show("bot-workspace");
    $("selected-name").textContent = state.selectedBot.name;
    $("selected-description").textContent = state.selectedBot.description || "لا يوجد وصف.";
    $("selected-status").textContent = labels[state.selectedBot.status] || state.selectedBot.status;
  }
  async function loadBotsListOnly() {
    const list = $("bot-list"); [...list.querySelectorAll(".bot-item")].forEach((button, index) => button.classList.toggle("active", state.bots[index]?.id === state.selectedBot?.id));
  }
  async function loadRules() {
    if (!state.selectedBot) return;
    const result = await api("/bots/" + encodeURIComponent(state.selectedBot.id) + "/rules");
    state.rules = result.rules || []; renderRules();
  }
  function renderRules() {
    const list = $("rule-list"); list.replaceChildren();
    if (!state.rules.length) { const p = document.createElement("p"); p.className = "muted"; p.textContent = "لا توجد قواعد بعد. أضف أول رد من النموذج أعلاه."; list.append(p); return; }
    state.rules.forEach((rule) => {
      const item = document.createElement("article"); item.className = "rule-item";
      const content = document.createElement("div"); const title = document.createElement("strong"); title.textContent = labels[rule.rule_type] || rule.rule_type;
      const meta = document.createElement("div"); meta.className = "rule-meta"; meta.textContent = (rule.trigger_text || "بدون كلمة محددة") + " • " + (rule.enabled ? "مفعّل" : "معطّل");
      const response = document.createElement("p"); response.textContent = rule.response_text;
      content.append(title, meta, response);
      const remove = document.createElement("button"); remove.type = "button"; remove.className = "delete"; remove.textContent = "حذف";
      remove.addEventListener("click", async () => { if (!confirm("هل تريد حذف هذه القاعدة؟")) return; try { await api("/rules/" + encodeURIComponent(rule.id), { method: "DELETE" }); await loadRules(); toast("تم حذف القاعدة"); } catch (e) { toast(e.message); } });
      item.append(content, remove); list.append(item);
    });
  }
  $("login-form").addEventListener("submit", async (event) => {
    event.preventDefault(); const form = event.currentTarget; setBusy(form, true); message("auth-message", "جارٍ إرسال رابط الدخول…");
    try { const { error } = await state.client.auth.signInWithOtp({ email: $("email").value.trim(), options: { emailRedirectTo: location.origin } }); if (error) throw error; message("auth-message", "تم الإرسال. افتح بريدك واضغط رابط الدخول، ثم ارجع لهذه الصفحة.", "success"); }
    catch (e) { message("auth-message", e.message || "تعذر إرسال الرابط.", "error"); } finally { setBusy(form, false); }
  });
  $("bot-form").addEventListener("submit", async (event) => {
    event.preventDefault(); const form = event.currentTarget; setBusy(form, true);
    try { const result = await api("/bots", { method: "POST", body: JSON.stringify({ name: $("bot-name").value, description: $("bot-description").value }) }); $("bot-name").value = ""; $("bot-description").value = ""; await loadBots(); await selectBot(result.bot.id); toast("تم إنشاء البوت كمسودة"); }
    catch (e) { toast(e.message); } finally { setBusy(form, false); }
  });
  $("rule-form").addEventListener("submit", async (event) => {
    event.preventDefault(); if (!state.selectedBot) return; const form = event.currentTarget; setBusy(form, true);
    try { await api("/bots/" + encodeURIComponent(state.selectedBot.id) + "/rules", { method: "POST", body: JSON.stringify({ rule_type: $("rule-type").value, trigger_text: $("rule-trigger").value, response_text: $("rule-response").value, priority: 100, enabled: true }) }); $("rule-trigger").value = ""; $("rule-response").value = ""; await loadRules(); toast("تم حفظ القاعدة"); }
    catch (e) { toast(e.message); } finally { setBusy(form, false); }
  });
  $("logout").addEventListener("click", async () => { await state.client.auth.signOut(); state.session = null; hide("dashboard"); hide("logout"); show("auth"); });
  async function init() {
    try {
      const response = await fetch("/api/config"); if (!response.ok) throw new Error("لوحة التحكم لم تُجهّز بعد: يلزم ضبط Supabase URL وAnon Key.");
      const config = await response.json();
      if (!window.supabase?.createClient) throw new Error("تعذر تحميل مكتبة تسجيل الدخول. تحقق من اتصال الإنترنت.");
      state.client = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey);
      const { data } = await state.client.auth.getSession(); state.session = data.session;
      state.client.auth.onAuthStateChange((_event, session) => { state.session = session; if (session) loadDashboard().catch((e) => { hide("loading"); show("auth"); message("auth-message", e.message, "error"); }); });
      if (state.session) await loadDashboard(); else { hide("loading"); show("auth"); }
    } catch (e) { hide("loading"); show("auth"); message("auth-message", e.message, "error"); }
  }
  init();
})();