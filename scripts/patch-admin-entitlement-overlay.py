from pathlib import Path
import re

p = Path("src/App.jsx")
s = p.read_text(encoding="utf-8")
MARKER = "FIFTYFIT_ADMIN_ENTITLEMENT_OVERLAY_V2"


def replace_once(text: str, old: str, new: str, label: str) -> str:
    if new in text:
        return text
    count = text.count(old)
    if count != 1:
        raise SystemExit(f"admin-entitlement-overlay: {label}: expected 1 match, found {count}")
    return text.replace(old, new, 1)

helper = '''
function normalizeAdminEntitlementOverlay(raw) {
  const overlay = raw && typeof raw === "object" ? raw : {};
  const trainingPro = overlay.trainingPro === true;
  const nutritionPro = overlay.nutritionPro === true;
  const aiCoachPro = overlay.aiCoachPro === true;
  const proExpiresAt = overlay.proExpiresAt ? String(overlay.proExpiresAt).trim() : null;
  if (!trainingPro && !nutritionPro && !aiCoachPro) {
    return { trainingPro: false, nutritionPro: false, aiCoachPro: false, proExpiresAt: null };
  }
  if (!proExpiresAt) {
    return { trainingPro: false, nutritionPro: false, aiCoachPro: false, proExpiresAt: null };
  }
  const expiryMs = /^\\d{4}-\\d{2}-\\d{2}$/.test(proExpiresAt)
    ? Date.parse(`${proExpiresAt}T23:59:59.999Z`)
    : Date.parse(proExpiresAt);
  if (!Number.isFinite(expiryMs) || expiryMs <= Date.now()) {
    return { trainingPro: false, nutritionPro: false, aiCoachPro: false, proExpiresAt: null };
  }
  return { trainingPro, nutritionPro, aiCoachPro, proExpiresAt };
}

function mergeEntitlementSources(base, admin) {
  const paid = base && typeof base === "object" ? base : {};
  const support = normalizeAdminEntitlementOverlay(admin);
  const candidates = [paid.proExpiresAt, support.proExpiresAt].filter(Boolean).map(String);
  const latestExpiry = candidates.reduce((latest, value) => {
    const latestMs = latest ? Date.parse(String(latest).length === 10 ? `${latest}T23:59:59.999Z` : String(latest)) : -Infinity;
    const valueMs = Date.parse(String(value).length === 10 ? `${value}T23:59:59.999Z` : String(value));
    return Number.isFinite(valueMs) && valueMs > latestMs ? value : latest;
  }, null);
  return {
    trainingPro: !!paid.trainingPro || support.trainingPro,
    nutritionPro: !!paid.nutritionPro || support.nutritionPro,
    aiCoachPro: !!paid.aiCoachPro || support.aiCoachPro,
    proExpiresAt: latestExpiry || null,
  };
}

'''

if helper not in s:
    anchor = "function useAppData(uid) {"
    if anchor not in s:
        raise SystemExit("admin-entitlement-overlay: useAppData anchor not found")
    s = s.replace(anchor, helper + anchor, 1)

if "const adminEntitlementsRef = useRef(null);" not in s:
    s = replace_once(
        s,
        "  const firestoreEntitlementsRef = useRef(null);",
        "  const firestoreEntitlementsRef = useRef(null);\n  const adminEntitlementsRef = useRef(null);",
        "admin entitlement ref",
    )

if "adminEntitlementsRef.current = null;" not in s:
    s = replace_once(
        s,
        "      firestoreEntitlementsRef.current = null;\n      setLoadError(null);",
        "      firestoreEntitlementsRef.current = null;\n      adminEntitlementsRef.current = null;\n      setLoadError(null);",
        "admin entitlement reset",
    )

if "adminEntitlementsRef.current = normalizeAdminEntitlementOverlay(parsed.adminEntitlements);" not in s:
    capture_anchor = """        firestoreEntitlementsRef.current = {
          ...fresh.entitlements,
          ...(parsed.entitlements || {}),
        };"""
    if capture_anchor not in s:
        raise SystemExit("admin-entitlement-overlay: snapshot entitlement source anchor not found")
    s = s.replace(
        capture_anchor,
        capture_anchor + "\n        adminEntitlementsRef.current = normalizeAdminEntitlementOverlay(parsed.adminEntitlements);",
        1,
    )

if "merged.entitlements = mergeEntitlementSources(verifiedEntitlementsRef.current || {}, adminEntitlementsRef.current);" not in s:
    if "        setDataRaw(merged);" not in s:
        raise SystemExit("admin-entitlement-overlay: snapshot commit anchor not found")
    s = s.replace(
        "        setDataRaw(merged);",
        "        merged.googlePlayEntitlements = verifiedEntitlementsRef.current || {};\n        merged.entitlements = mergeEntitlementSources(verifiedEntitlementsRef.current || {}, adminEntitlementsRef.current);\n        setDataRaw(merged);",
        1,
    )


# Never persist client-calculated/effective entitlement flags to Firestore and
# never promote ordinary profile state into the server-verified paid cache.
persist_filter = '''        ([key]) =>
            key !== "customTrainingPlan" &&
            key !== "customNutritionPlan" &&
            key !== "entitlements" &&
            key !== "googlePlayEntitlements" &&
            key !== "adminEntitlements",'''
persist_filter_after_production = '''        ([key]) =>
            key !== "customTrainingPlan" &&
            key !== "customNutritionPlan" &&
            key !== "entitlements",'''
persist_filter_legacy = '''        ([key]) =>
            key !== "customTrainingPlan" &&
            key !== "customNutritionPlan" &&
            key !== "entitlements" &&
            key !== "googlePlayEntitlements" &&
            key !== "adminEntitlements",'''
if persist_filter not in s:
    if persist_filter_after_production in s:
        s = s.replace(persist_filter_after_production, persist_filter, 1)
    elif persist_filter_legacy in s:
        s = s.replace(persist_filter_legacy, persist_filter, 1)
    else:
        raise SystemExit("admin-entitlement-overlay: profile persistence filter anchor not found")

# Earlier production hardening scripts may already have removed this assignment
# or changed its formatting. Remove any remaining promotion from profile state
# without requiring one historical source spelling to exist.
s, removed_profile_entitlement_assignments = re.subn(
    r"^\s*verifiedEntitlementsRef\.current\s*=\s*(?:next|data)\.entitlements(?:\s*\|\|\s*\{\})?;\s*$",
    "      // Paid entitlement state is updated only by server verification.",
    s,
    flags=re.MULTILINE,
)
if re.search(r"verifiedEntitlementsRef\.current\s*=\s*(?:next|data)\.entitlements", s):
    raise SystemExit("profile entitlement state must never populate the server-verified cache")


# Clear both sources in the actual signed-out / UID-reset branch.
uid_reset = re.compile(
    r"(if\s*\(!uid\)\s*\{[\s\S]*?verifiedEntitlementsRef\.current\s*=\s*null;)"
)
if "adminEntitlementsRef.current = null;" not in s:
    s, reset_count = uid_reset.subn(
        r"\1\n      adminEntitlementsRef.current = null;",
        s,
        count=1,
    )
    if reset_count != 1:
        raise SystemExit("admin-entitlement-overlay: could not locate the UID reset branch")


# Replace the entire verified-entitlement callback rather than matching a fragile
# historical body. Keep the existing API contract and preserve support grants.
setter_pattern = re.compile(
    r'  const setVerifiedEntitlements = useCallback\(\(entitlements\) => \{[\s\S]*?\n  \}, \[\]\);',
)
new_setter = '''  const setVerifiedEntitlements = useCallback((payload) => {
    const purchase = payload?.purchaseEntitlements || payload || {};
    if (payload?.adminEntitlements) {
      adminEntitlementsRef.current = normalizeAdminEntitlementOverlay(payload.adminEntitlements);
    }
    const items = Array.isArray(purchase.items) ? purchase.items : null;
    const hasActiveProduct = (productKey) => {
      if (!items) return false;
      return items.some((item) => {
        if (item?.productKey !== productKey || item?.status !== "active") return false;
        const expiry = item?.expiresAt ? Date.parse(String(item.expiresAt)) : NaN;
        return Number.isFinite(expiry) && expiry > Date.now();
      });
    };
    const nextVerified = {
      trainingPro: items ? hasActiveProduct("training_pro") : purchase.trainingPro === true,
      nutritionPro: items ? hasActiveProduct("nutrition_pro") : purchase.nutritionPro === true,
      aiCoachPro: items ? hasActiveProduct("ai_coach_pro") : purchase.aiCoachPro === true,
      proExpiresAt: purchase.proExpiresAt || null,
      items: items || [],
      activeItems: Array.isArray(purchase.activeItems) ? purchase.activeItems : [],
    };
    verifiedEntitlementsRef.current = nextVerified;
    setDataRaw((current) => ({
      ...current,
      googlePlayEntitlements: nextVerified,
      entitlements: mergeEntitlementSources(nextVerified, adminEntitlementsRef.current),
    }));
  }, []);'''

matches = setter_pattern.findall(s)
if len(matches) != 1:
    raise SystemExit(f"admin-entitlement-overlay: verified entitlement callback count={len(matches)}")
s = setter_pattern.sub(new_setter, s, count=1)

if MARKER not in s:
    s = f"/* {MARKER} */\n" + s

p.write_text(s, encoding="utf-8")
print("admin entitlement overlay applied")
