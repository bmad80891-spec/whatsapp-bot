(() => {
  const $ = (id) => document.getElementById(id);
  let client, token, currentBot = null, language = "ar";
  let metaConfig = null, pendingMetaSession = null, pendingMetaCode = null, metaFlowBotId = null, metaCompleting = false, metaPendingRegistration = false, metaSdkReady = false;
  const words = {
    ar:{logout:"تسجيل الخروج",eyebrow:"منصة بناء بوتات واتساب",headline:"أنشئ بوتك. اضبطه. وأدره من مكان واحد.",subhead:"لوحة تحكم بسيطة لإعداد الردود وإدارة البوتات المتصلة رسمياً بواتساب للأعمال.",welcome:"مرحباً بك",loginTitle:"الدخول إلى مساحة العمل",email:"البريد الإلكتروني",sendLink:"أرسل رابط الدخول",magicNote:"سنرسل رابط دخول آمن إلى بريدك الإلكتروني.",workspace:"مساحة العمل",yourBots:"بوتاتك",newBot:"+ بوت جديد",configure:"إعدادات البوت",close:"إغلاق",ruleType:"نوع الرد",trigger:"الكلمة أو السؤال (اختياري)",reply:"نص الرد",saveRule:"حفظ الرد",footer:"خدمة مستقلة · الربط الرسمي عبر Meta WhatsApp Cloud API",empty:"لا توجد بوتات بعد. أنشئ أول بوت للبدء.",draft:"مسودة",paused:"متوقف",active:"نشط",edit:"إدارة الردود",pause:"إيقاف",namePrompt:"اسم البوت؟",descPrompt:"وصف مختصر (اختياري):",saved:"تم حفظ الرد.",deleted:"تم حذف الرد.",delete:"حذف",ruleTypes:{welcome:"ترحيب",keyword:"كلمة مفتاحية",faq:"سؤال شائع",fallback:"رد احتياطي",handoff:"تحويل لموظف"},error:"تعذر إكمال الطلب. تحقق من الإعدادات وحاول مجدداً.",sent:"تحقق من بريدك لفتح رابط الدخول.",loginFirst:"أدخل بريدك الإلكتروني.",noRules:"لا توجد ردود مضافة بعد.",connectWhatsApp:"ربط واتساب",metaNotReady:"إعداد ربط Meta غير مكتمل بعد.",metaWorking:"جارٍ إكمال ربط واتساب...",connected:"تم ربط واتساب بنجاح.",phoneSecurity:"حماية الرقم",pinTitle:"تفعيل التحقق بخطوتين",pinNote:"اختر رمزاً من 6 أرقام لتأمين رقم واتساب. سيُرسل إلى Meta لإتمام التسجيل ولن نخزنه في المنصة.",pinLabel:"رمز التحقق المكوّن من 6 أرقام",confirmConnect:"تأكيد وربط الرقم",cancel:"إلغاء",pinTryAgain:"لم يكتمل تسجيل الرقم. جرّب رمزاً آخر؛ بيانات الربط المؤقتة محفوظة بأمان."},
    en:{logout:"Sign out",eyebrow:"WHATSAPP BOT BUILDER",headline:"Create your bot. Configure it. Run it from one place.",subhead:"A simple workspace to configure replies and manage bots connected through the official WhatsApp Business platform.",welcome:"WELCOME",loginTitle:"Sign in to your workspace",email:"Email address",sendLink:"Send sign-in link",magicNote:"We’ll email you a secure sign-in link.",workspace:"WORKSPACE",yourBots:"Your bots",newBot:"+ New bot",configure:"BOT SETTINGS",close:"Close",ruleType:"Reply type",trigger:"Keyword or question (optional)",reply:"Reply text",saveRule:"Save reply",footer:"Independent service · Official Meta WhatsApp Cloud API",empty:"No bots yet. Create your first bot to begin.",draft:"Draft",paused:"Paused",active:"Active",edit:"Manage replies",pause:"Pause",namePrompt:"Bot name?",descPrompt:"Short description (optional):",saved:"Reply saved.",deleted:"Reply deleted.",delete:"Delete",ruleTypes:{welcome:"Welcome",keyword:"Keyword",faq:"FAQ",fallback:"Fallback",handoff:"Human handoff"},error:"Request failed. Check setup and try again.",sent:"Check your email for the sign-in link.",loginFirst:"Enter your email address.",noRules:"No replies added yet.",connectWhatsApp:"Connect WhatsApp",metaNotReady:"Meta onboarding is not configured yet.",metaWorking:"Completing WhatsApp connection...",connected:"WhatsApp connected successfully.",phoneSecurity:"PHONE SECURITY",pinTitle:"Enable two-step verification",pinNote:"Choose a 6-digit PIN to secure this WhatsApp number. It is sent to Meta to complete registration and is never stored by this platform.",pinLabel:"6-digit verification PIN",confirmConnect:"Confirm and connect",cancel:"Cancel",pinTryAgain:"Phone registration did not finish. Try another PIN; the pending encrypted connection is saved securely."}
  };
  const t = (key) => words[language][key] || key;
  function setLanguage(next) { language = next; document.documentElement.lang = next; document.documentElement.dir = next === "ar" ? "rtl" : "ltr"; document.querySelectorAll("[data-i18n]").forEach(el => el.textContent = t(el.dataset.i18n)); $("langBtn").textContent = next === "ar" ? "English" : "العربية"; if (client) loadBots(); }
  async function api(path, options={}) {
    const response = await fetch("/api"+path,{...options,headers:{...(options.headers||{}),Authorization:"Bearer "+token,...(options.body?{"Content-Type":"application/json"}:{})}});
    if (response.status === 204) return null;
    const data = await response.json().catch(()=>({}));
    if (!response.ok) throw new Error(data.error || "request_failed");
    return data;
  }
  function showSignedIn(on) { $("authPanel").classList.toggle("hidden",on); $("appPanel").classList.toggle("hidden",!on); $("logoutBtn").classList.toggle("hidden",!on); }
  function loadMetaSdk(config) {
    if (!config.metaAppId || !config.metaConfigId || !config.graphApiVersion) return Promise.resolve(false);
    return new Promise((resolve, reject) => {
      window.fbAsyncInit = () => {
        window.FB.init({ appId: config.metaAppId, cookie: true, xfbml: false, version: config.graphApiVersion });
        resolve(true);
      };
      const script = document.createElement("script");
      script.src = "https://connect.facebook.net/en_US/sdk.js";
      script.async = true;
      script.defer = true;
      script.onerror = () => reject(new Error("meta_sdk_unavailable"));
      document.head.appendChild(script);
    });
  }
  async function completeMetaSignup() {
    if (metaCompleting || !pendingMetaCode || !pendingMetaSession || !metaFlowBotId) return;
    const { waba_id: wabaId, phone_number_id: phoneNumberId } = pendingMetaSession;
    if (!/^\d{5,32}$/.test(String(wabaId || "")) || !/^\d{5,32}$/.test(String(phoneNumberId || ""))) {
      alert(t("error")); return;
    }
    $("metaPinPanel").classList.remove("hidden");
    $("metaPin").value = "";
    $("metaPin").focus();
    $("metaPinPanel").scrollIntoView({ behavior: "smooth", block: "center" });
  }
  window.addEventListener("message", event => {
    let host = "";
    try { host = new URL(event.origin).hostname; } catch { return; }
    if (host !== "facebook.com" && !host.endsWith(".facebook.com")) return;
    let message;
    try { message = typeof event.data === "string" ? JSON.parse(event.data) : event.data; } catch { return; }
    if (!message || message.type !== "WA_EMBEDDED_SIGNUP") return;
    if (message.event === "FINISH") {
      pendingMetaSession = message.data || null;
      completeMetaSignup();
    } else if (message.event === "CANCEL" || message.event === "ERROR") {
      pendingMetaCode = null; pendingMetaSession = null; metaFlowBotId = null;
      alert(t("error"));
    }
  });
  function launchMetaSignup(botId) {
    if (!window.FB || !metaConfig?.metaConfigId) { alert(t("metaNotReady")); return; }
    pendingMetaSession = null; pendingMetaCode = null; metaFlowBotId = botId; metaCompleting = false; metaPendingRegistration = false;
    window.FB.login(response => {
      const code = response && response.authResponse && response.authResponse.code;
      if (typeof code !== "string" || !code) {
        pendingMetaCode = null; pendingMetaSession = null; metaFlowBotId = null;
        alert(t("error")); return;
      }
      pendingMetaCode = code;
      completeMetaSignup();
    }, {
      config_id: metaConfig.metaConfigId,
      response_type: "code",
      override_default_response_type: true,
      extras: { setup: {}, version: 4, sessionInfoVersion: 4 }
    });
  }
  async function init() {
    try {
      const config = await fetch("/api/config").then(r=>r.json());
      if (!config.supabaseUrl || !config.supabaseAnonKey || !window.supabase) throw new Error("dashboard_not_configured");
      client = window.supabase.createClient(config.supabaseUrl,config.supabaseAnonKey);
      loadMetaSdk(config).then(ready => { metaSdkReady = ready; if (token) loadBots(); }).catch(() => { metaSdkReady = false; if (token) loadBots(); });
      const {data:{session}} = await client.auth.getSession();
      if (session) { token=session.access_token; showSignedIn(true); await loadBots(); }
      client.auth.onAuthStateChange(async (_event,sessionNow) => { token=sessionNow?.access_token||null; showSignedIn(Boolean(token)); if(token) await loadBots(); });
    } catch { $("authMessage").textContent=t("error"); }
  }
  $("loginForm").addEventListener("submit",async e=>{
    e.preventDefault(); const email=$("email").value.trim(); if(!email){$("authMessage").textContent=t("loginFirst");return;}
    if(!client){$("authMessage").textContent=t("error");return;}
    const {error}=await client.auth.signInWithOtp({email,options:{emailRedirectTo:location.origin+"/dashboard"}});
    $("authMessage").textContent=error?t("error"):t("sent");
  });
  $("logoutBtn").addEventListener("click",async()=>{await client.auth.signOut();token=null;showSignedIn(false);});
  $("langBtn").addEventListener("click",()=>setLanguage(language==="ar"?"en":"ar"));
  $("newBotBtn").addEventListener("click",async()=>{
    const name=prompt(t("namePrompt")); if(!name||name.trim().length<2)return;
    const description=prompt(t("descPrompt"))||"";
    try{await api("/bots",{method:"POST",body:JSON.stringify({name,description})});await loadBots();}catch{$("botsList").innerHTML='<p class="notice">'+t("error")+'</p>';}
  });
  async function loadBots(){
    if(!token)return;
    try{
      const {bots}=await api("/bots");
      $("botsList").innerHTML="";
      if(!bots.length){$("botsList").innerHTML='<div class="empty">'+t("empty")+'</div>';return;}
      for(const bot of bots){
        const card=document.createElement("article");card.className="bot-card";
        const title=document.createElement("h3");title.textContent=bot.name;
        const desc=document.createElement("p");desc.className="muted";desc.textContent=bot.description||"";
        const status=document.createElement("span");status.className="status";status.textContent=({draft:t("draft"),paused:t("paused"),active:t("active")})[bot.status]||bot.status;
        const actions=document.createElement("div");actions.className="bot-actions";
        const edit=document.createElement("button");edit.className="primary";edit.textContent=t("edit");edit.addEventListener("click",()=>openBot(bot));
        const pause=document.createElement("button");pause.className="ghost";pause.textContent=t("pause");pause.disabled=bot.status==="paused";pause.addEventListener("click",async()=>{try{await api("/bots/"+encodeURIComponent(bot.id)+"/pause",{method:"POST"});await loadBots();}catch{alert(t("error"));}});
        const connect=document.createElement("button");connect.className="ghost";connect.textContent=t("connectWhatsApp");connect.disabled=!metaSdkReady;connect.addEventListener("click",()=>launchMetaSignup(bot.id));
        actions.append(edit,pause,connect);card.append(title,desc,status,actions);$("botsList").append(card);
      }
    }catch{$("botsList").innerHTML='<div class="empty">'+t("error")+'</div>';}
  }
  async function openBot(bot){currentBot=bot;$("editorTitle").textContent=bot.name;$("editor").classList.remove("hidden");await loadRules();$("editor").scrollIntoView({behavior:"smooth",block:"start"});}
  async function loadRules(){
    if(!currentBot)return;
    try{const {rules}=await api("/bots/"+encodeURIComponent(currentBot.id)+"/rules");$("rulesList").innerHTML="";
      if(!rules.length){$("rulesList").textContent=t("noRules");return;}
      for(const rule of rules){const item=document.createElement("div");item.className="rule-item";const title=document.createElement("strong");title.textContent=(t("ruleTypes")[rule.rule_type]||rule.rule_type)+" · "+(rule.trigger_text||"—");const body=document.createElement("p");body.textContent=rule.response_text;const del=document.createElement("button");del.className="ghost";del.textContent=t("delete");del.addEventListener("click",async()=>{try{await api("/rules/"+encodeURIComponent(rule.id),{method:"DELETE"});await loadRules();}catch{alert(t("error"));}});item.append(title,body,del);$("rulesList").append(item);}
    }catch{$("rulesList").textContent=t("error");}
  }
  $("ruleForm").addEventListener("submit",async e=>{e.preventDefault();if(!currentBot)return;try{await api("/bots/"+encodeURIComponent(currentBot.id)+"/rules",{method:"POST",body:JSON.stringify({rule_type:$("ruleType").value,trigger_text:$("trigger").value,response_text:$("reply").value,priority:100,enabled:true})});$("trigger").value="";$("reply").value="";await loadRules();}catch{alert(t("error"));}});
  $("metaPinForm").addEventListener("submit", async e => {
    e.preventDefault();
    if (metaCompleting || !metaFlowBotId) return;
    const pin = $("metaPin").value.trim();
    if (!/^\d{6}$/.test(pin)) { alert(t("pinLabel")); return; }
    metaCompleting = true;
    $("confirmMetaPin").disabled = true;
    try {
      if (!metaPendingRegistration) {
        if (!pendingMetaCode || !pendingMetaSession) throw new Error("signup_session_missing");
        const { waba_id: wabaId, phone_number_id: phoneNumberId } = pendingMetaSession;
        await api("/meta/exchange", {
          method: "POST",
          body: JSON.stringify({ code: pendingMetaCode, botId: metaFlowBotId, wabaId: String(wabaId), phoneNumberId: String(phoneNumberId) })
        });
        metaPendingRegistration = true;
        pendingMetaCode = null;
        pendingMetaSession = null;
      }
      const result = await api("/meta/register", {
        method: "POST",
        body: JSON.stringify({ botId: metaFlowBotId, pin })
      });
      alert(t("connected") + (result.displayPhoneNumber ? " " + result.displayPhoneNumber : ""));
      pendingMetaCode = null; pendingMetaSession = null; metaFlowBotId = null; metaPendingRegistration = false;
      $("metaPinPanel").classList.add("hidden");
      $("metaPin").value = "";
      await loadBots();
    } catch (error) {
      alert(error.message === "phone_registration_failed" ? t("pinTryAgain") : t("error"));
      $("metaPin").value = "";
    } finally {
      metaCompleting = false;
      $("confirmMetaPin").disabled = false;
    }
  });
  $("cancelMetaPin").addEventListener("click", () => {
    pendingMetaCode = null; pendingMetaSession = null; metaFlowBotId = null; metaPendingRegistration = false;
    $("metaPin").value = "";
    $("metaPinPanel").classList.add("hidden");
  });
  $("closeEditor").addEventListener("click",()=>{$("editor").classList.add("hidden");currentBot=null;});
  setLanguage("ar"); init();
})();