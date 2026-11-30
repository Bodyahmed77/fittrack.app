from pathlib import Path

P = Path("src/AdminDashboard.jsx")
MARKER = "FIFTYFIT_ADMIN_EXPIRY_HARDENING_V2"

s = P.read_text(encoding="utf-8")

# The canonical Admin Dashboard now reads purchase-backed access only from
# admin-api's Supabase entitlement hydration. Firestore admin support grants
# are a separate overlay and must have a valid, future expiry.
required = [
    "const active = !!expiry && Number.isFinite(expiryMs) && expiryMs > Date.now();",
    "const paid = user?.data?.paidEntitlements || null;",
    'paid?.source === "supabase_entitlements"',
    "const clearSupportEntitlements = async () => {",
    "onClick={clearSupportEntitlements}",
    'proExpiresAt: anyGrant ? expiry : null',
]
missing = [item for item in required if item not in s]
if missing:
    raise SystemExit("admin entitlement expiry contract missing: " + ", ".join(missing))

if MARKER not in s:
    s = f"/* {MARKER} */\\n" + s

P.write_text(s, encoding="utf-8")
print("Admin entitlement source-of-truth and fail-closed support expiry verified")
