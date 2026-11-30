import * as jose from "https://deno.land/x/jose@v4.15.5/index.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const PROJECT_ID = Deno.env.get("FIREBASE_PROJECT_ID") || "fittrack-698fa";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const ALLOWED_ORIGINS = new Set(["https://bodyahmed77.github.io", "http://localhost", "https://localhost"]);
function headers(req: Request) {
  const origin = req.headers.get("Origin") || "";
  return { "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin) ? origin : "https://bodyahmed77.github.io", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Vary": "Origin" };
}
const json = (req: Request, status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: { ...headers(req), "Content-Type": "application/json" } });
async function verify(idToken: string) {
  const jwks = jose.createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
  const { payload } = await jose.jwtVerify(idToken, jwks, { issuer: `https://securetoken.google.com/${PROJECT_ID}`, audience: PROJECT_ID });
  const uid = payload.sub || payload.user_id;
  if (!uid) throw new Error("No uid");
  return String(uid);
}
function fsString(v: any) { return v?.stringValue ? String(v.stringValue) : ""; }
async function isAdmin(firebaseToken: string, uid: string) {
  const res = await fetch(`${FIRESTORE_BASE}/admins/${encodeURIComponent(uid)}`, { headers: { Authorization: `Bearer ${firebaseToken}` } });
  if (!res.ok) return false;
  const body = await res.json();
  const role = fsString(body?.fields?.role);
  return role === "owner" || role === "staff" || role === "";
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: headers(req) });
  try {
    const auth = req.headers.get("Authorization") || "";
    const m = auth.match(/^Bearer\s+(.+)$/i);
    if (!m) return json(req, 401, { error: "missing_authorization" });
    const token = m[1];
    const callerUid = await verify(token);
    if (!(await isAdmin(token, callerUid))) return json(req, 403, { error: "admin_required" });
    const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await sb.from("billing_event_log").select("id,uid,product_key,event_type,purchase_state,expires_at,purchase_token_present,created_at").order("created_at", { ascending: false }).limit(50);
    if (error) return json(req, 500, { error: "billing_feed_failed" });
    return json(req, 200, { ok: true, events: data || [] });
  } catch (e) {
    return json(req, 500, { error: "internal_error", message: e instanceof Error ? e.message : "Unknown error" });
  }
});