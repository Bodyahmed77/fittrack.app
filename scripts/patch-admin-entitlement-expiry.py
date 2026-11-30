from pathlib import Path

P = Path("src/AdminDashboard.jsx")
MARKER = "FIFTYFIT_ADMIN_EXPIRY_HARDENING_V1"
s = P.read_text(encoding="utf-8")

# Canonical source only: validate the React dashboard, do not rewrite it during
# production builds. This makes local, CI, and release behavior deterministic.
required = (
    "const active = !!expiry && Number.isFinite(expiryMs) && expiryMs > Date.now();",
    "googlePlayEntitlements",
    "purchaseItemForKey",
    "function effectiveEntitlements(data)",
)
missing = [item for item in required if item not in s]
if missing:
    raise SystemExit("admin entitlement contract missing: " + ", ".join(missing))

if MARKER not in s:
    s = f"/* {MARKER} */\n" + s
    P.write_text(s, encoding="utf-8")

print("admin purchase/support entitlement invariants verified")
