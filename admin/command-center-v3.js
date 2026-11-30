/* FIFTYFIT_ADMIN_COMMAND_CENTER_V3 */
import { getApp } from "https://www.gstatic.com/firebasejs/11.2.0/firebase-app.js";
import { getAuth, signOut } from "https://www.gstatic.com/firebasejs/11.2.0/firebase-auth.js";

const app = getApp();
const auth = getAuth(app);
const ADMIN_API = "https://zemqiedqcujevyewfpld.supabase.co/functions/v1/admin-api";
const AI_HEALTH = "https://zemqiedqcujevyewfpld.supabase.co/functions/v1/ai-coach-health";
const IDLE_MS = 30 * 60 * 1000;
const state = { page: "overview", users: [], totalCustomers: null, main: null, booted: false, idleTimer: null };

const EXERCISES = [
  ["bench_press", "Bench Press", "ضغط البنش"], ["incline_db_press", "Incline Dumbbell Press", "ضغط دمبل مائل"], ["chest_fly", "Chest Fly", "فراشة الصدر"],
  ["dips", "Dips", "ديبس"], ["tricep_pushdown", "Triceps Pushdown", "ضغط الترايسبس"], ["overhead_ext", "Overhead Tricep Extension", "تمديد الترايسبس فوق الرأس"],
  ["push_up", "Push Up", "ضغط"], ["lat_pulldown", "Lat Pulldown", "سحب عالي"], ["seated_row", "Seated Row", "سحب أرضي"],
  ["hammer_curl", "Hammer Curl", "هامر كيرل"], ["squat", "Smith Machine Squat", "سكوات سميث"], ["hack_squat", "Hack Squat", "هاك سكوات"],
  ["leg_press", "Leg Press", "ضغط الأرجل"], ["leg_extension", "Leg Extension", "تمديد الأرجل"], ["face_pull", "Face Pull", "فيس بول"],
  ["lunges", "Bulgarian Split Squat", "سكوات بلغاري"], ["leg_curl", "Leg Curl", "خلفيات"], ["calf_raise", "Standing Calf Raise", "سمانة واقف"],
  ["ohp", "Shoulder Press Machine", "ضغط كتف"], ["lateral_raise", "Lateral Raise", "رفرفة جانبية"], ["rear_delt_fly", "Rear Delt Fly", "فراشة كتف خلفي"],
  ["deadlift", "Romanian Deadlift", "ديد ليفت روماني"], ["pull_up", "Pull Up", "عقلة"], ["plank", "Plank", "بلانك"],
];

const esc = (v = "") => String(v).replace(/[&<>'"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[c]));
const uidShort = (v) => { const s = String(v || ""); return s.length > 18 ? `${s.slice(0, 8)}…${s.slice(-7)}` : s; };
const dateText = (v) => { const d = new Date(v); return Number.isFinite(d.getTime()) ? d.toLocaleString() : "—"; };
const nameOf = (u) => String(u?.data?.account?.name || u?.account?.name || "Unnamed user");
const emailOf = (u) => String(u?.data?.account?.email || u?.account?.email || "").trim();
const dataOf = (u) => u?.data || u || {};
const validSupport = (raw) => {
  const value = raw && typeof raw === "object" ? raw : {};
  const expiry = value.proExpiresAt ? String(value.proExpiresAt).trim() : "";
  const expiryMs = /^\d{4}-\d{2}-\d{2}$/.test(expiry)
    ? Date.parse(`${expiry}T23:59:59.999Z`)
    : Date.parse(expiry);
  const active = !!expiry && Number.isFinite(expiryMs) && expiryMs > Date.now();
  return {
    trainingPro: active && value.trainingPro === true,
    nutritionPro: active && value.nutritionPro === true,
    aiCoachPro: active && value.aiCoachPro === true,
  };
};
const paidVerified = (u) => dataOf(u)?.paidEntitlements?.source === "supabase_entitlements" && !!dataOf(u)?.paidEntitlements?.checkedAt;
const effectivePro = (u) => {
  const data = dataOf(u), paid = data.paidEntitlements || {}, support = validSupport(data.adminEntitlements);
  return {
    trainingPro: !!paid.trainingPro || support.trainingPro,
    nutritionPro: !!paid.nutritionPro || support.nutritionPro,
    aiCoachPro: !!paid.aiCoachPro || support.aiCoachPro,
  };
};
const hasPro = (u) => { const e = effectivePro(u); return !!(e.trainingPro || e.nutritionPro || e.aiCoachPro); };
const hasRequest = (u) => !!(dataOf(u)?.trainingPlanRequestedAt || dataOf(u)?.nutritionPlanRequestedAt);
const requestType = (u) => dataOf(u)?.nutritionPlanRequestedAt ? "Nutrition plan" : "Training plan";
const requestAt = (u) => dataOf(u)?.nutritionPlanRequestedAt || dataOf(u)?.trainingPlanRequestedAt || "";
const badges = (u) => {
  const data = dataOf(u), paid = data.paidEntitlements || {}, support = validSupport(data.adminEntitlements);
  const out = [];
  if (paid.trainingPro) out.push("Training Pro · Google Play");
  if (paid.nutritionPro) out.push("Nutrition Pro · Google Play");
  if (paid.aiCoachPro) out.push("AI Coach · Google Play");
  if (support.trainingPro) out.push("Training Pro · Admin grant");
  if (support.nutritionPro) out.push("Nutrition Pro · Admin grant");
  if (support.aiCoachPro) out.push("AI Coach · Admin grant");
  if (!paidVerified(u)) out.push("Paid status not verified");
  return out;
};

function injectStyle() {
  if (document.getElementById("ffcc-v3-style")) return;
  const s = document.createElement("style"); s.id = "ffcc-v3-style"; s.textContent = `
  .ff3{display:grid;gap:18px}.ff3-head{display:flex;justify-content:space-between;gap:18px;align-items:flex-end;flex-wrap:wrap}.ff3-title{font-size:34px;font-weight:950;letter-spacing:-.7px;margin:6px 0}.ff3-eyebrow{font-size:10px;letter-spacing:1.8px;color:#777;font-weight:900}.ff3-sub{font-size:12px;color:#777;line-height:1.55}.ff3-actions{display:flex;gap:8px;flex-wrap:wrap}.ff3-btn{border:1px solid rgba(255,255,255,.12);background:#101010;color:#fff;border-radius:10px;padding:10px 13px;font-weight:850;cursor:pointer}.ff3-btn.primary{background:#fff;color:#050505;border-color:#fff}.ff3-btn.danger{color:#ff7b7b;border-color:rgba(239,68,68,.24)}.ff3-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}.ff3-stat{padding:16px;border:1px solid rgba(255,255,255,.08);border-radius:16px;background:linear-gradient(180deg,#101010,#0a0a0a)}.ff3-stat small{display:block;color:#777;font-weight:850;font-size:10px}.ff3-stat strong{display:block;font-size:30px;margin-top:9px}.ff3-layout{display:grid;grid-template-columns:1.2fr .8fr;gap:12px}.ff3-panel{border:1px solid rgba(255,255,255,.09);border-radius:16px;background:linear-gradient(180deg,#0d0d0d,#090909);padding:18px}.ff3-panel h2{margin:0;font-size:16px}.ff3-list{display:grid;gap:8px}.ff3-row{display:flex;align-items:center;gap:10px;padding:11px;border:1px solid rgba(255,255,255,.07);border-radius:11px;background:#0b0b0b}.ff3-main{flex:1;min-width:0}.ff3-main b,.ff3-main span{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ff3-main span{color:#777;font-size:11px;margin-top:3px}.ff3-avatar{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;background:#fff;color:#050505;font-weight:950;flex:0 0 auto}.ff3-chip{display:inline-flex;padding:4px 7px;border-radius:999px;background:#171717;border:1px solid rgba(255,255,255,.08);color:#bbb;font-size:9px;font-weight:850;margin:2px}.ff3-chip.gold{color:#f0c400;border-color:rgba(234,179,8,.24);background:rgba(234,179,8,.08)}.ff3-toolbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px}.ff3-search{flex:1;min-width:260px}.ff3-input,.ff3-select{width:100%;box-sizing:border-box;background:#101010;color:#fff;border:1px solid rgba(255,255,255,.12);border-radius:10px;padding:11px 12px;outline:none}.ff3-table{width:100%;border-collapse:collapse}.ff3-table th,.ff3-table td{padding:9px 8px;border-bottom:1px solid rgba(255,255,255,.07);font-size:10.5px;text-align:left;vertical-align:top}.ff3-table th{font-size:9px;color:#666;text-transform:uppercase;letter-spacing:.5px}.ff3-wrap{overflow:auto}.ff3-health{display:grid;grid-template-columns:repeat(3,1fr);gap:9px}.ff3-health-card{padding:14px;border:1px solid rgba(255,255,255,.08);border-radius:13px;background:#0b0b0b}.ff3-health-line{display:flex;justify-content:space-between;gap:8px;margin-top:9px;color:#777;font-size:11px}.ff3-ok{color:#22c55e}.ff3-warn{color:#eab308}.ff3-bad{color:#ef4444}.ff3-empty{padding:36px 10px;text-align:center;color:#666}.ff3-note{padding:11px 12px;border:1px solid rgba(239,68,68,.2);background:rgba(239,68,68,.06);border-radius:10px;color:#f87171;font-size:11px;line-height:1.5}.ff3-ex-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.ff3-ex{padding:11px;border:1px solid rgba(255,255,255,.07);border-radius:12px;background:#0b0b0b}.ff3-ex b{font-size:11px}.ff3-ex span{display:block;font-size:10px;color:#777;margin-top:4px}.ff3-section{font-size:9px;letter-spacing:1.2px;color:#555;font-weight:900;padding:13px 12px 4px;text-transform:uppercase}.ff3-nav{position:relative}.ff3-count{position:absolute;right:9px;top:7px;min-width:17px;height:17px;border-radius:999px;display:grid;place-items:center;background:#eab308;color:#050505;font-size:9px;font-weight:950}@media(max-width:1050px){.ff3-grid{grid-template-columns:repeat(2,1fr)}.ff3-layout{grid-template-columns:1fr}}@media(max-width:680px){.ff3-title{font-size:27px}.ff3-health,.ff3-ex-grid{grid-template-columns:repeat(2,1fr)}.ff3-search{min-width:100%}.ff3-panel{padding:14px}}@media(max-width:440px){.ff3-grid,.ff3-health,.ff3-ex-grid{grid-template-columns:1fr}.ff3-stat strong{font-size:25px}}
  `; document.head.appendChild(s);
}

async function api(action, payload = {}) {
  const user = auth.currentUser; if (!user) throw new Error("Authentication required");
  const call = async (force = false) => {
    const token = await user.getIdToken(force);
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const r = await fetch(ADMIN_API, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ action, ...payload }), signal: controller.signal });
      let data = null; try { data = await r.json(); } catch (_) {}
      if (!r.ok || !data?.ok) { const e = new Error(String(data?.message || data?.error || `Admin request failed (${r.status})`)); e.status = r.status; throw e; }
      return data.data;
    } finally { clearTimeout(timer); }
  };
  try { return await call(false); } catch (e) { if (e?.status === 401) return call(true); throw e; }
}

function legacyCustomers(uid = "") {
  const b = document.querySelector('[data-nav="customers"]'); if (!b) return; b.click(); if (!uid) return;
  const started = Date.now(); const timer = setInterval(() => { const input = document.getElementById("customer-search"); if (input) { clearInterval(timer); input.value = uid; input.dispatchEvent(new Event("input", { bubbles: true })); input.focus(); } else if (Date.now() - started > 5000) clearInterval(timer); }, 100);
}
function countBadge(n) { const b = document.querySelector("[data-ff3-count]"); if (!b) return; b.textContent = String(n || 0); b.style.display = n ? "grid" : "none"; }
function nav() {
  const host = document.querySelector(".sidebar nav"); if (!host || host.dataset.ff3Installed === "1") return; host.dataset.ff3Installed = "1";
  host.insertAdjacentHTML("afterbegin", `<div class="ff3-section">Operations</div><button class="nav-btn ff3-nav active" data-ff3="overview">Overview</button><button class="nav-btn ff3-nav" data-ff3="users">Users</button><button class="nav-btn ff3-nav" data-ff3="requests">Plan Requests<span class="ff3-count" data-ff3-count style="display:none">0</span></button><button class="nav-btn ff3-nav" data-ff3="reports">AI Reports</button><button class="nav-btn ff3-nav" data-ff3="billing">Billing</button><button class="nav-btn ff3-nav" data-ff3="health">System Health</button><button class="nav-btn ff3-nav" data-ff3="content">Content</button><button class="nav-btn ff3-nav" data-ff3="audit">Audit Log</button><div class="ff3-section">Existing Workspaces</div>`);
  host.querySelectorAll("[data-ff3]").forEach((b) => b.onclick = () => { state.page = b.dataset.ff3; host.querySelectorAll("[data-ff3]").forEach((x) => x.classList.remove("active")); b.classList.add("active"); render(); });
}
function frame(title, eyebrow, sub, actions = "") { return `<div class="ff3"><div class="ff3-head"><div><div class="ff3-eyebrow">${esc(eyebrow)}</div><div class="ff3-title">${esc(title)}</div><div class="ff3-sub">${esc(sub)}</div></div><div class="ff3-actions">${actions}</div></div><div id="ff3-body"></div></div>`; }
function bodyFor(html) { state.main.innerHTML = html; return document.getElementById("ff3-body"); }
function stat(label, value) { return `<div class="ff3-stat"><small>${esc(label)}</small><strong>${esc(value)}</strong></div>`; }

async function fetchUsers() { const rows = await api("users_list", { limit: 200 }); state.users = Array.isArray(rows) ? rows : []; return state.users; }
async function fetchTotalUsers() { try { const n = await api("users_count"); return Number(n || 0); } catch (_) { return null; } }

async function renderOverview() {
  const body = bodyFor(frame("Admin Overview", "CONTROL CENTER", "Operational dashboard for support, AI, billing, plan requests, and release safety.", `<button class="ff3-btn" data-refresh>Refresh</button><button class="ff3-btn primary" data-open-builder>Customer workspace</button>`));
  body.innerHTML = `<div class="ff3-grid">${stat("Customers", "…")}${stat("Active Pro", "…")}${stat("Open AI Reports", "…")}${stat("Plan Requests", "…")}</div><div style="height:12px"></div><div class="ff3-layout"><section class="ff3-panel"><h2>Latest AI reports</h2><div id="recent-reports" class="ff3-list"><div class="ff3-empty">Loading…</div></div></section><section class="ff3-panel"><h2>Key signals</h2><div id="signals" class="ff3-list"><div class="ff3-empty">Loading…</div></div></section></div>`;
  document.querySelector("[data-refresh]").onclick = renderOverview; document.querySelector("[data-open-builder]").onclick = () => legacyCustomers();
  try {
    const [o, reports, users, total] = await Promise.all([api("overview"), api("reports_list", { status: "open", limit: 5 }), fetchUsers(), fetchTotalUsers()]);
    state.totalCustomers = total; const exact = total ?? o?.stats?.customers ?? users.length; const active = o?.stats?.activeEntitlements ?? users.filter(hasPro).length; const requests = o?.stats?.planRequests ?? users.filter(hasRequest).length;
    document.querySelector(".ff3-grid").innerHTML = [stat("Customers", exact), stat("Active Pro", active), stat("Open AI Reports", o?.stats?.openReports ?? 0), stat("Plan Requests", requests)].join("");
    document.getElementById("signals").innerHTML = `<div class="ff3-row"><div class="ff3-main"><b>AI messages today</b><span>Recorded server usage</span></div><strong>${esc(o?.stats?.aiMessagesToday ?? 0)}</strong></div><div class="ff3-row"><div class="ff3-main"><b>Billing events / 24h</b><span>Server billing event log</span></div><strong>${esc(o?.stats?.billing24h ?? 0)}</strong></div><div class="ff3-row"><div class="ff3-main"><b>Audit events / 7d</b><span>Administrative history</span></div><strong>${esc(o?.stats?.audit7d ?? 0)}</strong></div>`;
    const host = document.getElementById("recent-reports"); if (!reports?.length) host.innerHTML = '<div class="ff3-empty">No reports found.</div>'; else host.innerHTML = reports.map((r) => `<div class="ff3-row"><div class="ff3-main"><b>${esc(r.reason || "AI report")}</b><span>${esc(uidShort(r.uid))} · ${esc(dateText(r.created_at))}</span><span>${esc(r.response_text || "")}</span></div></div>`).join("");
    countBadge(requests);
  } catch (e) { body.insertAdjacentHTML("afterbegin", `<div class="ff3-note">${esc(e.message || e)}</div>`); }
}

async function renderUsers() {
  const body = bodyFor(frame("Users", "CUSTOMER SUPPORT", "Search the server-mediated customer set and hand off to the full plan workspace.", `<button class="ff3-btn" data-refresh>Refresh</button><button class="ff3-btn" data-export>Export CSV</button><button class="ff3-btn primary" data-open-builder>Full plan builder</button>`));
  body.innerHTML = `<div class="ff3-toolbar"><div class="ff3-search"><input id="ff3-user-search" class="ff3-input" placeholder="Search name, email, phone, or UID" /></div><select id="ff3-user-filter" class="ff3-select" style="width:190px"><option value="all">All users</option><option value="pro">Pro users</option><option value="free">Verified Free users</option><option value="unverified">Paid status unverified</option><option value="requests">Plan requests</option><option value="training">Training Pro</option><option value="nutrition">Nutrition Pro</option><option value="ai">AI Coach Pro</option></select></div><div id="ff3-users" class="ff3-list"><div class="ff3-empty">Loading…</div></div>`;
  try {
    await fetchUsers();
    const draw = () => { let rows = [...state.users]; const f = document.getElementById("ff3-user-filter").value; const q = document.getElementById("ff3-user-search").value.trim().toLowerCase(); if (f === "pro") rows = rows.filter(hasPro); if (f === "free") rows = rows.filter((u) => paidVerified(u) && !hasPro(u)); if (f === "unverified") rows = rows.filter((u) => !paidVerified(u)); if (f === "requests") rows = rows.filter(hasRequest); if (f === "training") rows = rows.filter((u) => !!effectivePro(u).trainingPro); if (f === "nutrition") rows = rows.filter((u) => !!effectivePro(u).nutritionPro); if (f === "ai") rows = rows.filter((u) => !!effectivePro(u).aiCoachPro); if (q) rows = rows.filter((u) => [u.uid, nameOf(u), emailOf(u), dataOf(u)?.account?.phone || ""].some((v) => String(v).toLowerCase().includes(q))); rows = rows.slice(0, 300); const host = document.getElementById("ff3-users"); host.innerHTML = rows.length ? rows.map((u) => `<div class="ff3-row"><div class="ff3-avatar">${esc(nameOf(u).slice(0,1).toUpperCase())}</div><div class="ff3-main"><b>${esc(nameOf(u))}</b><span>${esc(emailOf(u) || "No email")} · ${esc(dataOf(u)?.account?.phone || "No phone")}</span><span>${badges(u).map((x) => `<span class="ff3-chip gold">${esc(x)}</span>`).join("")}${hasRequest(u) ? `<span class="ff3-chip gold">${esc(requestType(u))} requested</span>` : ""}</span></div><button class="ff3-btn" data-open-user="${esc(u.uid)}">Open</button></div>`).join("") : '<div class="ff3-empty">No users match.</div>'; document.querySelectorAll("[data-open-user]").forEach((b) => b.onclick = () => legacyCustomers(b.dataset.openUser)); countBadge(state.users.filter(hasRequest).length); };
    document.getElementById("ff3-user-search").oninput = draw; document.getElementById("ff3-user-filter").onchange = draw; document.querySelector("[data-refresh]").onclick = async () => { await fetchUsers(); draw(); }; document.querySelector("[data-open-builder]").onclick = () => legacyCustomers(); document.querySelector("[data-export]").onclick = () => exportCSV(state.users); draw();
  } catch (e) { document.getElementById("ff3-users").innerHTML = `<div class="ff3-note">${esc(e.message || e)}</div>`; }
}

async function renderRequests() {
  const body = bodyFor(frame("Plan Requests", "CUSTOMER SUCCESS", "Customers waiting for custom training or nutrition plans.", `<button class="ff3-btn" data-refresh>Refresh</button><button class="ff3-btn primary" data-open-builder>Open plan builder</button>`));
  body.innerHTML = '<div id="ff3-requests" class="ff3-list"><div class="ff3-empty">Loading…</div></div>';
  try { await fetchUsers(); const rows = state.users.filter(hasRequest).sort((a,b) => String(requestAt(b)).localeCompare(String(requestAt(a)))); const host = document.getElementById("ff3-requests"); host.innerHTML = rows.length ? rows.map((u) => `<div class="ff3-row"><div class="ff3-avatar">${esc(nameOf(u).slice(0,1).toUpperCase())}</div><div class="ff3-main"><b>${esc(nameOf(u))}</b><span>${esc(emailOf(u) || "No email")} · ${esc(requestType(u))}</span><span>Requested ${esc(dateText(requestAt(u)))}</span></div><button class="ff3-btn primary" data-request-user="${esc(u.uid)}">Handle</button></div>`).join("") : '<div class="ff3-empty">No active requests.</div>'; document.querySelector("[data-refresh]").onclick = renderRequests; document.querySelector("[data-open-builder]").onclick = () => legacyCustomers(); document.querySelectorAll("[data-request-user]").forEach((b) => b.onclick = () => legacyCustomers(b.dataset.requestUser)); countBadge(rows.length); } catch(e) { document.getElementById("ff3-requests").innerHTML = `<div class="ff3-note">${esc(e.message || e)}</div>`; }
}

async function renderReports() {
  const body = bodyFor(frame("AI Reports", "AI SAFETY", "Moderate user-reported AI responses and keep actions auditable.", `<button class="ff3-btn" data-refresh>Refresh</button>`));
  body.innerHTML = '<div class="ff3-toolbar"><select id="ff3-report-filter" class="ff3-select" style="width:180px"><option value="open">Open</option><option value="reviewed">Reviewed</option><option value="dismissed">Dismissed</option></select></div><div id="ff3-reports" class="ff3-list"><div class="ff3-empty">Loading…</div></div>';
  const load = async () => { const rows = await api("reports_list", { status: document.getElementById("ff3-report-filter").value, limit: 100 }); const host = document.getElementById("ff3-reports"); host.innerHTML = rows?.length ? rows.map((r) => `<div class="ff3-row"><div class="ff3-main"><b>${esc(r.reason || "AI report")}</b><span>${esc(uidShort(r.uid))} · ${esc(dateText(r.created_at))} · ${esc(r.model || "unknown")}</span><span>${esc(r.response_text || "")}</span></div><div class="ff3-actions"><button class="ff3-btn" data-report="reviewed" data-id="${esc(r.id)}">Reviewed</button><button class="ff3-btn danger" data-report="dismissed" data-id="${esc(r.id)}">Dismiss</button>${r.status !== "open" ? `<button class="ff3-btn" data-report="open" data-id="${esc(r.id)}">Re-open</button>` : ""}</div></div>`).join("") : '<div class="ff3-empty">No reports in this state.</div>'; host.querySelectorAll("[data-report]").forEach((b) => b.onclick = async () => { b.disabled = true; try { await api("report_update", { reportId: b.dataset.id, status: b.dataset.report }); await load(); } catch(e) { alert(e.message || e); b.disabled = false; } }); };
  document.querySelector("[data-refresh]").onclick = () => load().catch(console.error); document.getElementById("ff3-report-filter").onchange = () => load().catch(console.error); try { await load(); } catch(e) { document.getElementById("ff3-reports").innerHTML = `<div class="ff3-note">${esc(e.message || e)}</div>`; }
}

async function renderBilling() { const body = bodyFor(frame("Billing", "REVENUE OPERATIONS", "Read-only server billing events.", `<button class="ff3-btn" data-refresh>Refresh</button>`)); body.innerHTML = '<div class="ff3-panel"><div class="ff3-wrap"><table class="ff3-table"><thead><tr><th>Time</th><th>Event</th><th>Product</th><th>User</th><th>State</th><th>Expiry</th></tr></thead><tbody id="ff3-billing"><tr><td colspan="6">Loading…</td></tr></tbody></table></div></div>'; const load = async () => { const rows = await api("billing_recent", { limit: 100 }); document.getElementById("ff3-billing").innerHTML = rows?.length ? rows.map((e) => `<tr><td>${esc(dateText(e.created_at))}</td><td>${esc(e.event_type || "—")}</td><td>${esc(e.product_key || "—")}</td><td>${esc(uidShort(e.uid))}</td><td>${esc(e.purchase_state || "—")}</td><td>${esc(e.expires_at ? dateText(e.expires_at) : "—")}</td></tr>`).join("") : '<tr><td colspan="6"><div class="ff3-empty">No billing events.</div></td></tr>'; }; document.querySelector("[data-refresh]").onclick = () => load().catch(console.error); try { await load(); } catch(e) { document.getElementById("ff3-billing").innerHTML = `<tr><td colspan="6"><div class="ff3-note">${esc(e.message || e)}</div></td></tr>`; } }
async function renderAudit() { const body = bodyFor(frame("Audit Log", "ADMIN GOVERNANCE", "Recent server-side administration actions.", `<button class="ff3-btn" data-refresh>Refresh</button>`)); body.innerHTML = '<div class="ff3-panel"><div class="ff3-wrap"><table class="ff3-table"><thead><tr><th>Time</th><th>Admin</th><th>Action</th><th>Target</th><th>Metadata</th></tr></thead><tbody id="ff3-audit"><tr><td colspan="5">Loading…</td></tr></tbody></table></div></div>'; const load = async () => { const rows = await api("audit_recent", { limit: 100 }); document.getElementById("ff3-audit").innerHTML = rows?.length ? rows.map((e) => `<tr><td>${esc(dateText(e.created_at))}</td><td>${esc(uidShort(e.admin_uid))}</td><td><b>${esc(e.action || "—")}</b></td><td>${esc(e.target_type || "—")} · ${esc(uidShort(e.target_id))}</td><td>${esc(JSON.stringify(e.metadata || {}))}</td></tr>`).join("") : '<tr><td colspan="5"><div class="ff3-empty">No audit events.</div></td></tr>'; }; document.querySelector("[data-refresh]").onclick = () => load().catch(console.error); try { await load(); } catch(e) { document.getElementById("ff3-audit").innerHTML = `<tr><td colspan="5"><div class="ff3-note">${esc(e.message || e)}</div></td></tr>`; } }
async function renderHealth() { const body = bodyFor(frame("System Health", "OPERATIONS", "Liveness and release-safety checks.", `<button class="ff3-btn" data-refresh>Refresh</button>`)); body.innerHTML = '<div class="ff3-health"><div class="ff3-health-card"><b>Admin API</b><div id="h-admin" class="ff3-health-line"><span>Checking…</span></div></div><div class="ff3-health-card"><b>AI Coach endpoint</b><div id="h-ai" class="ff3-health-line"><span>Checking…</span></div></div><div class="ff3-health-card"><b>Customer count</b><div id="h-db" class="ff3-health-line"><span>Checking…</span></div></div></div><div style="height:12px"></div><div class="ff3-panel"><h2>Release safety</h2><div class="ff3-list" style="margin-top:12px"><div class="ff3-row"><div class="ff3-main"><b>Support access is separate from Play purchases</b><span>Manual support flags never overwrite verified purchase state.</span></div></div><div class="ff3-row"><div class="ff3-main"><b>Customer plans stay in the established workspace</b><span>Existing Training/Nutrition builders remain the write surface.</span></div></div><div class="ff3-row"><div class="ff3-main"><b>Real Play testing remains required</b><span>CI cannot prove purchase, restore, renewal, cancellation, expiry, or update continuity.</span></div></div></div></div>'; const load = async () => { const started = performance.now(); try { await api("overview"); document.getElementById("h-admin").innerHTML = `<span>Response</span><b class="ff3-ok">OK · ${Math.round(performance.now()-started)}ms</b>`; } catch(_) { document.getElementById("h-admin").innerHTML = '<span>Response</span><b class="ff3-bad">FAIL</b>'; } try { const r = await fetch(`${AI_HEALTH}?v=${Date.now()}`, { cache: "no-store" }); document.getElementById("h-ai").innerHTML = `<span>Liveness</span><b class="${r.ok ? "ff3-ok" : "ff3-bad"}">${r.ok ? "OK" : `HTTP ${r.status}`}</b>`; } catch(_) { document.getElementById("h-ai").innerHTML = '<span>Liveness</span><b class="ff3-bad">FAIL</b>'; } try { const n = state.totalCustomers ?? await fetchTotalUsers(); state.totalCustomers = n; document.getElementById("h-db").innerHTML = `<span>Customers</span><b class="ff3-ok">${esc(n ?? "—")}</b>`; } catch(_) { document.getElementById("h-db").innerHTML = '<span>Customers</span><b class="ff3-warn">UNKNOWN</b>'; } }; document.querySelector("[data-refresh]").onclick = () => load().catch(console.error); try { await load(); } catch(_) {} }
function renderContent() { const body = bodyFor(frame("Content Library", "CONTENT OPERATIONS", "Read-only inventory of the customer exercise catalog.")); body.innerHTML = '<div class="ff3-toolbar"><div class="ff3-search"><input id="ff3-content-search" class="ff3-input" placeholder="Search exercise / ابحث" /></div></div><div id="ff3-content" class="ff3-ex-grid"></div>'; const draw = () => { const q = document.getElementById("ff3-content-search").value.trim().toLowerCase(); document.getElementById("ff3-content").innerHTML = EXERCISES.filter(([id,en,ar]) => !q || `${id} ${en} ${ar}`.toLowerCase().includes(q)).map(([id,en,ar]) => `<div class="ff3-ex"><b>${esc(en)}</b><span>${esc(ar)} · ${esc(id)}</span></div>`).join(""); }; document.getElementById("ff3-content-search").oninput = draw; draw(); }
function exportCSV(rows) {
  const h=["uid","name","email","phone","paidTrainingPro","paidNutritionPro","paidAiCoachPro","supportTrainingPro","supportNutritionPro","supportAiCoachPro","paidExpiresTraining","paidExpiresNutrition","paidExpiresAI","supportExpiresAt","paidCheckedAt"];
  const q=(v)=>`"${String(v??"").replace(/"/g,'""')}"`;
  const csv=[h.join(","),...rows.map((u)=>{
    const d=dataOf(u),paid=d.paidEntitlements||{},support=validSupport(d.adminEntitlements),expiry=paid.expiresAtByProduct||{};
    return [u.uid||u.id,nameOf(u),emailOf(u),d.account?.phone||"",!!paid.trainingPro,!!paid.nutritionPro,!!paid.aiCoachPro,support.trainingPro,support.nutritionPro,support.aiCoachPro,expiry.trainingPro||"",expiry.nutritionPro||"",expiry.aiCoachPro||"",d.adminEntitlements?.proExpiresAt||"",paid.checkedAt||""].map(q).join(",");
  })].join("\n");
  const blob=new Blob([csv],{type:"text/csv;charset=utf-8"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`fifty-fit-users-${new Date().toISOString().slice(0,10)}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),800);
}
function render() { if(!state.main)return; if(state.page === "overview") return renderOverview(); if(state.page === "users") return renderUsers(); if(state.page === "requests") return renderRequests(); if(state.page === "reports") return renderReports(); if(state.page === "billing") return renderBilling(); if(state.page === "health") return renderHealth(); if(state.page === "content") return renderContent(); if(state.page === "audit") return renderAudit(); }
function installIdle() { if(state.initialized)return; state.initialized=true; const reset=()=>{clearTimeout(state.idleTimer);state.idleTimer=setTimeout(()=>signOut(auth).catch(()=>{}),IDLE_MS);}; ["pointerdown","keydown","mousemove","touchstart"].forEach((e)=>window.addEventListener(e,reset,{passive:true})); reset(); }
function ready() { const shell=document.querySelector(".admin-shell"); if(!shell)return false; injectStyle(); state.main=shell.querySelector(".main"); nav(); installIdle(); if(!state.booted){state.booted=true;render();} return true; }
const mo=new MutationObserver(()=>ready()); mo.observe(document.body,{subtree:true,childList:true});
(function start(){if(!ready())setTimeout(start,100);})();
