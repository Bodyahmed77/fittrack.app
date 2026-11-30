from pathlib import Path

P = Path("src/AdminDashboard.jsx")
MARKER = "FIFTYFIT_ADMIN_EXPIRY_HARDENING_V1"

s = P.read_text(encoding="utf-8")

# The dashboard source is now canonical: do not rewrite entitlement logic at
# build time. A patcher that silently mutates UI code made production behavior
# hard to reason about. Keep this script as a deterministic release invariant.
required = (
    "FIFTYFIT_ADMIN_EXPIRY_HARDENING_V1",
    "const active = !!expiry && Number.isFinite(expiryMs) && expiryMs > Date.now();",
    "googlePlayEntitlements",
    "purchaseItemForKey",
    "function effectiveEntitlements(data)",
)
missing = [item for item in required if item not in s]
if missing:
    raise SystemExit("admin entitlement contract missing: " + ", ".join(missing))

if MARKER not in s:
    s = f"/* {MARKER} */\\n" + s
    P.write_text(s, encoding="utf-8")

print("admin purchase/support entitlement invariants verified")
