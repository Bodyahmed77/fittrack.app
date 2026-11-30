import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import * as jose from "https://deno.land/x/jose@v4.15.5/index.ts";

const PROJECT_ID = Deno.env.get("FIREBASE_PROJECT_ID") || "fittrack-698fa";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const FIRESTORE_BASE = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID + "/databases/(default)/documents";
const PRODUCT_FLAG: Record<string, "trainingPro" | "nutritionPro" | "aiCoachPro"> = {
  training_pro: "trainingPro",
  nutrition_pro: "nutritionPro",
  ai_coach_pro: "aiCoachPro",
};
const ALLOWED_ORIGINS = new Set(["https://bodyahmed77.github.io", "http://localhost", "https://localhost"]);

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") || "";
  const allowed = ALLOWED_ORIGINS.has(origin) ? origin : "https://bodyahmed77.github.io";
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Cache-Control": "no-store",
  };
}
function json(req: Request, status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(req), "Content-Type": "application/json" } });
}
async function verifyFirebaseIdToken(idToken: string) {
  const JWKS = jose.createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
  const { payload } = await jose.jwtVerify(idToken, JWKS, { issuer: "https://securetoken.google.com/" + PROJECT_ID, audience: PROJECT_ID });
  const uid = payload.sub || payload.user_id;
  if (!uid) throw new Error("No uid in token");
  return String(uid);
}
function firestoreString(value: unknown): string {
  if (value && typeof value === "object" && "stringValue" in (value as Record<string, unknown>)) return String((value as Record<string, unknown>).stringValue || "");
  return "";
}
function firestoreBoolean(value: unknown): boolean {
  return !!(value && typeof value === "object" && "booleanValue" in (value as Record<string, unknown>) && (value as Record<string, unknown>).booleanValue === true);
}
function parseExpiry(value: unknown): { raw: string | null; valid: boolean; ms: number } {
  const raw = value == null ? "" : String(value).trim();
  if (!raw) return { raw: null, valid: false, ms: NaN };
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? Date.parse(raw + "T23:59:59.999Z") : Date.parse(raw);
  return { raw, valid: Number.isFinite(ms), ms };
}
function inactiveFlags() {
  return { trainingPro: false, nutritionPro: false, aiCoachPro: false, proExpiresAt: null as string | null };
}
function normalizeSupportSource(fields: Record<string, unknown> | undefined) {
  const expiry = parseExpiry(firestoreString(fields?.proExpiresAt));
  const active = expiry.valid && expiry.ms > Date.now();
  if (!active) return inactiveFlags();
  return {
    trainingPro: firestoreBoolean(fields?.trainingPro),
    nutritionPro: firestoreBoolean(fields?.nutritionPro),
    aiCoachPro: firestoreBoolean(fields?.aiCoachPro),
    proExpiresAt: expiry.raw,
  };
}
function normalizeAdminEntitlements(fields: Record<string, unknown> | undefined) {
  // Current admin grants are stored in adminEntitlements. The legacy entitlements
  // map is accepted only with its own valid future expiry; raw booleans never grant access.
  const primary = (fields?.adminEntitlements || {}) as Record<string, unknown>;
  const legacy = (fields?.entitlements || {}) as Record<string, unknown>;
  const current = normalizeSupportSource((primary?.mapValue?.fields || {}) as Record<string, unknown>);
  const old = normalizeSupportSource((legacy?.mapValue?.fields || {}) as Record<string, unknown>);
  const expiries = [current.proExpiresAt, old.proExpiresAt].filter(Boolean) as string[];
  expiries.sort((a, b) => parseExpiry(b).ms - parseExpiry(a).ms);
  return {
    trainingPro: current.trainingPro || old.trainingPro,
    nutritionPro: current.nutritionPro || old.nutritionPro,
    aiCoachPro: current.aiCoachPro || old.aiCoachPro,
    proExpiresAt: expiries[0] || null,
  };
}
async function readUserDocument(firebaseToken: string, uid: string) {
  const response = await fetch(FIRESTORE_BASE + "/users/" + encodeURIComponent(uid), { headers: { Authorization: "Bearer " + firebaseToken } });
  if (response.status === 404) return {};
  if (!response.ok) throw new Error("firestore_user_read_failed:" + response.status);
  const body = await response.json();
  return body?.fields || {};
}
async function assertAdmin(firebaseToken: string, uid: string) {
  const response = await fetch(FIRESTORE_BASE + "/admins/" + encodeURIComponent(uid), { headers: { Authorization: "Bearer " + firebaseToken } });
  if (response.status === 404) return false;
  if (!response.ok) throw new Error("firestore_admin_check_failed:" + response.status);
  const body = await response.json();
  const role = firestoreString(body?.fields?.role);
  return !body?.fields || role === "" || role === "owner" || role === "staff";
}
function purchaseState(rows: any[]) {
  const now = Date.now();
  const history = (Array.isArray(rows) ? rows : []).map((row) => {
    const expiry = parseExpiry(row?.expires_at);
    const active = row?.purchase_state === "active" && expiry.valid && expiry.ms > now;
    const status = active ? "active" : (row?.purchase_state === "active" ? "expired" : String(row?.purchase_state || "unknown"));
    return {
      productKey: String(row?.product_key || ""),
      purchaseState: String(row?.purchase_state || "unknown"),
      status,
      expiresAt: row?.expires_at || null,
      updatedAt: row?.updated_at || null,
      active,
    };
  });
  const flags = inactiveFlags();
  const activeRows = history.filter((row) => row.active);
  for (const row of activeRows) {
    const flag = PRODUCT_FLAG[row.productKey];
    if (flag) flags[flag] = true;
    const expiry = parseExpiry(row.expiresAt);
    const current = parseExpiry(flags.proExpiresAt);
    if (expiry.valid && (!current.valid || expiry.ms > current.ms)) flags.proExpiresAt = expiry.raw;
  }
  return { ...flags, items: history, activeItems: activeRows };
}
function effectiveFlags(paid: ReturnType<typeof purchaseState>, support: ReturnType<typeof normalizeAdminEntitlements>) {
  const sources = {
    trainingPro: [...(paid.trainingPro ? ["google_play"] : []), ...(support.trainingPro ? ["admin_support"] : [])],
    nutritionPro: [...(paid.nutritionPro ? ["google_play"] : []), ...(support.nutritionPro ? ["admin_support"] : [])],
    aiCoachPro: [...(paid.aiCoachPro ? ["google_play"] : []), ...(support.aiCoachPro ? ["admin_support"] : [])],
  };
  const expiries = [paid.proExpiresAt, support.proExpiresAt].filter(Boolean) as string[];
  expiries.sort((a, b) => parseExpiry(b).ms - parseExpiry(a).ms);
  return {
    trainingPro: paid.trainingPro || support.trainingPro,
    nutritionPro: paid.nutritionPro || support.nutritionPro,
    aiCoachPro: paid.aiCoachPro || support.aiCoachPro,
    proExpiresAt: expiries[0] || null,
    sources,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, 405, { error: "method_not_allowed" });
  try {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return json(req, 503, { error: "backend_not_configured" });
    const match = (req.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
    if (!match) return json(req, 401, { error: "missing_authorization" });
    const firebaseToken = match[1].trim();
    const callerUid = await verifyFirebaseIdToken(firebaseToken);
    const body = await req.json().catch(() => ({}));
    const targetUid = typeof body?.uid === "string" ? body.uid.trim() : "";
    if (!targetUid) return json(req, 400, { error: "uid_required" });
    if (targetUid !== callerUid && !(await assertAdmin(firebaseToken, callerUid))) return json(req, 403, { error: "admin_required" });

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const [purchaseResult, firestoreFields] = await Promise.all([
      supabase.from("entitlements").select("product_key,purchase_state,expires_at,updated_at").eq("uid", targetUid).order("updated_at", { ascending: false }),
      readUserDocument(firebaseToken, targetUid),
    ]);
    if (purchaseResult.error) {
      console.error("admin-entitlements purchase lookup failed", purchaseResult.error.code || "unknown");
      return json(req, 500, { error: "entitlement_lookup_failed" });
    }
    const purchaseEntitlements = purchaseState(purchaseResult.data || []);
    const adminEntitlements = normalizeAdminEntitlements(firestoreFields);
    const effectiveEntitlements = effectiveFlags(purchaseEntitlements, adminEntitlements);
    return json(req, 200, {
      ok: true,
      uid: targetUid,
      source: "google_play_and_admin_support_separately_verified",
      // Compatibility aliases represent EFFECTIVE access; use purchaseEntitlements for paid-only status.
      trainingPro: effectiveEntitlements.trainingPro,
      nutritionPro: effectiveEntitlements.nutritionPro,
      aiCoachPro: effectiveEntitlements.aiCoachPro,
      purchaseEntitlements,
      adminEntitlements,
      effectiveEntitlements,
      entitlements: purchaseEntitlements.items,
    });
  } catch (error) {
    console.error("admin-entitlements error", error instanceof Error ? error.message : "unknown");
    return json(req, 500, { error: "internal_error" });
  }
});
