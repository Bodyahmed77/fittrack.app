from pathlib import Path

ROOT = Path(".")
api = (ROOT / "supabase/functions/admin-api/index.ts").read_text(encoding="utf-8")
client = (ROOT / "src/adminApi.js").read_text(encoding="utf-8")
dashboard = (ROOT / "src/AdminDashboard.jsx").read_text(encoding="utf-8")
overlay = (ROOT / "scripts/patch-admin-entitlement-overlay.py").read_text(encoding="utf-8")
production_patch = (ROOT / "scripts/patch-production-final.py").read_text(encoding="utf-8")
public_admin = (ROOT / "admin/command-center-v3.js").read_text(encoding="utf-8")
production_patch = (ROOT / "scripts/patch-production-final.py").read_text(encoding="utf-8")

checks = {
    "paid entitlement query is server-side": '.from("entitlements")' in api and '.select("uid,product_key,purchase_state,expires_at")' in api,
    "paid entitlement query is scoped to displayed UIDs": '.in("uid", uids)' in api,
    "purchase tokens are not returned by admin hydration": '.select("uid,product_key,purchase_state,expires_at,purchase_token")' not in api,
    "admin API marks authoritative source": 'source: "supabase_entitlements"' in api,
    "admin API returns authoritative users list": 'hydrateEntitlements(await firestoreListUsers' in api,
    "admin API returns authoritative user search": 'return await hydrateEntitlements(users)' in api,
    "server supports canonical and legacy admin request payloads": 'body.id||body.reportId' in api and 'body.changes&&typeof body.changes==="object"' in api and 'body.body||body.message' in api,
    "client sends backward-compatible report IDs": 'id: reportId, reportId, status' in client,
    "client sends both nested and legacy grant payloads": 'changes: normalized' in client and '...normalized' in client,
    "client sends both notification body names": 'body: message' in client and 'message' in client,
    "dashboard reads paid access from Supabase hydration": 'user?.data?.paidEntitlements || null' in dashboard,
    "dashboard does not read Firestore entitlements as purchase truth": 'const purchased = user?.data?.entitlements' not in dashboard,
    "dashboard fails closed on missing or expired support expiry": 'const active = !!expiry && Number.isFinite(expiryMs) && expiryMs > Date.now();' in dashboard,
    "support grants require a valid future expiry": 'anyGrant && (!expiry || !Number.isFinite(expiryMs) || expiryMs <= Date.now())' in dashboard,
    "admin can persist support revocation": 'const clearSupportEntitlements = async () =>' in dashboard and 'onClick={clearSupportEntitlements}' in dashboard,
    "app support overlay fails closed": 'if (!proExpiresAt || !Number.isFinite(expiryMs) || expiryMs <= Date.now())' in overlay,
    "app support grants expire while the session remains open": "adminEntitlementTimerRef" in overlay and "scheduleAdminEntitlementExpiry" in overlay and "adminSupportExpiryMillis" in overlay,
    "support expiry recomputes from paid sources, not prior merged state": "const verified = verifiedEntitlementsRef.current || {};" in overlay and "entitlements: mergeEntitlementSources(base, normalized)" in overlay,
    "client saves never overwrite support or paid entitlements": 'key !== "entitlements"' in production_patch and 'key !== "adminEntitlements"' in production_patch,
    "public admin uses verified paid plus support access": 'data.paidEntitlements || {}' in public_admin and 'validSupport(data.adminEntitlements)' in public_admin,
    "public admin distinguishes unverified paid status": "Paid status not verified" in public_admin and 'f === "unverified"' in public_admin,
    "public admin only labels verified free users as Free": 'paidVerified(u) && !hasPro(u)' in public_admin,
    "admin API returns 503 when verified purchase source is unavailable": 'unavailable?503:400' in api and 'admin_backend_unavailable' in api,
    "client persistence excludes protected admin grants": 'key !== "adminEntitlements"' in production_patch,
    "app support grants expire during active sessions": "scheduleAdminEntitlementExpiry" in overlay and "adminEntitlementTimerRef" in overlay,
}
failed = [name for name, passed in checks.items() if not passed]
for name, passed in checks.items():
    print(("PASS" if passed else "FAIL") + " " + name)
if failed:
    raise SystemExit(f"{len(failed)} admin entitlement checks failed: {', '.join(failed)}")
print(f"Admin entitlement source-of-truth checks passed ({len(checks)} checks)")
