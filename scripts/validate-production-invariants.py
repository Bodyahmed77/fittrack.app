from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def read(path: str) -> str:
    return (ROOT / path).read_text(encoding="utf-8")


def require(condition: bool, message: str) -> None:
    if not condition:
        raise SystemExit(f"PRODUCTION INVARIANT FAILED: {message}")


package = read("package.json")
billing = read("src/billing.js")
register_purchase = read("src/registerPurchase.js")
google_auth = read("src/googleAuth.js")
app = read("src/App.jsx")
production_final = read("scripts/patch-production-final.py")
production_final2 = read("scripts/patch-production-final-2.py")
load_fallback = read("scripts/patch-load-fallback.py")
admin_hardening = read("scripts/patch-admin-save-hardening.py")
verify_purchase = read("supabase/functions/verify-purchase/index.ts")
grant_migration = " ".join(read("supabase/migrations/20261130052257_enforce_future_expiry_on_entitlement_grants.sql").lower().split())
ai = read("src/aiCoach.js")
ai_backend = read("supabase/functions/ai-coach/index.ts")
r8_config = read("scripts/enable-r8-release.py")
r8_verifier = read("scripts/verify-r8-optimization.py")
release_workflow = read(".github/workflows/build-android.yml")
pr_workflow = read(".github/workflows/validate-pr.yml")

require("repair-google-auth-after-runtime-mutations.py" not in package,
        "retired Google auth repair script is still in package scripts")
require(not (ROOT / "scripts/repair-google-auth-after-runtime-mutations.py").exists(),
        "retired Google auth repair script still exists")

require('if (!isNoCredentialError(mapped)) {' in google_auth,
        "Google auth no-credential branch is missing")
require('mapped?.code !== "developer_error"' not in google_auth,
        "Google auth still hides developer_error")

require("sendAck" not in billing and "acknowledgePurchase" not in billing,
        "billing.js still acknowledges purchases on client")
require("sendAck" not in register_purchase and "acknowledgePurchase" not in register_purchase,
        "registerPurchase.js still acknowledges purchases on client")
require("await postPurchase(endpoint, idToken, serverProductId, purchaseToken)" in register_purchase,
        "purchase server verification request missing")

require("const shouldUnlock = result?.success === true;" in app,
        "Paywall native-success handoff missing")
require("registerServerEntitlement(" in app,
        "Paywall server entitlement registration missing")
require("offer_token_missing" in billing,
        "missing subscription offer is not handled deterministically")
require("offerToken: selectedOfferToken" in billing,
        "selected offer token is not forwarded to native billing")

require("firestoreEntitlementsRef" in production_final,
        "production transform does not keep Firestore entitlement state separate")
require("setLoadError" in production_final and "setLoaded(false)" in production_final,
        "production transform does not protect failed Firestore reads")
require('key !== "entitlements"' in production_final,
        "production transform does not protect Play entitlement fields")
require('setPhase("dataError")' in production_final,
        "production transform does not provide retryable account-load handling")
require("function daysUntil(iso)" in production_final and "Math.ceil((ms - Date.now()) / 86400000)" in production_final,
        "production transform does not contain the robust Pro expiry countdown")
require("serverVerification?.expiresAt" in production_final or "serverVerification?.expiresAt" in production_final2,
        "purchase transform does not persist server-verified expiry")
require("FIFTYFIT_PLAY_STORE_RENEWAL_REVALIDATION_V1" in app
        and "PLAY_STORE_REVALIDATION_COOLDOWN_MS" in app
        and "syncPlayStoreAndRefresh(true)" in app,
        "Play subscription renewals must be re-verified on app resume and at the previous expiry")
require("FIFTYFIT_PRO_EXPIRY_WATCHDOG_V3" in production_final
        and "fiftyfit-refresh-entitlements" in production_final,
        "production transform must refresh the server entitlement ledger at expiry")
require("fiftyfit:account-cache:" in load_fallback,
        "startup cache fallback is missing")
require("setLoaded(hasCachedAccount || !!data?.account?.email)" in load_fallback,
        "startup cache fallback does not retain returning users on Firestore errors")

require("patch-admin-save-hardening.py" in package,
        "Admin field-scoped hardening script is not part of the release build")
require("admin_grant" in admin_hardening and "user_save" in admin_hardening,
        "Admin hardening script does not define separate grant and profile writes")
require('"account.name": next.account.name' in admin_hardening and '"account.phone": next.account.phone' in admin_hardening,
        "Admin profile write is not field-scoped")
require('"entitlements.trainingPro"' in admin_hardening and '"entitlements.aiCoachPro"' in admin_hardening,
        "Admin entitlement write is not field-scoped")

require("acknowledgeSubscription(" in verify_purchase,
        "server-side Google Play acknowledgement is missing")
require("acknowledgementState" in verify_purchase,
        "Google Play acknowledgement state is not checked")
require(
    "SUBSCRIPTION_STATE_CANCELED" in verify_purchase
    and "if (!expiryTime) return false;" in verify_purchase
    and "expiryMs <= Date.now()" in verify_purchase
    and 'state === "SUBSCRIPTION_STATE_CANCELED"' in verify_purchase,
        "canceled subscriptions must remain valid only with a valid future expiry")
require("expiresAt" in verify_purchase,
        "server does not return/track subscription expiry")
require("acknowledgementPending" in verify_purchase,
        "verified purchase does not remain successful when acknowledgement is pending")
require("const matchingLineItem = lineItems.find" in verify_purchase
        and "String(lineItem?.productId || \"\") === productId" in verify_purchase,
        "Google Play expiry must be selected from the requested product line item")

require("if p_expires_at is null or p_expires_at <= now()" in grant_migration
        and "p_expires_at must be in the future" in grant_migration
        and "expires_at = excluded.expires_at" in grant_migration,
        "database entitlement grants must reject missing/expired expiry and never preserve a stale expiry")
require("revoke all privileges on function public.claim_and_grant_entitlements" in grant_migration
        and "from public, anon, authenticated" in grant_migration
        and "grant execute on function public.claim_and_grant_entitlements" in grant_migration
        and "to service_role" in grant_migration,
        "entitlement grant RPC must remain service-role-only")
require("create or replace function public.set_entitlement" in grant_migration
        and "if p_product_key is null" in grant_migration
        and "if p_expires_at is null or p_expires_at <= now()" in grant_migration
        and "revoke all privileges on function public.set_entitlement" in grant_migration
        and "grant execute on function public.set_entitlement" in grant_migration,
        "legacy entitlement writer must also reject missing/expired expiry and stay service-role-only")
require("fields?.entitlements?.mapValue?.fields" in ai_backend
        and "isActiveExpiry(firestoreString(grant?.proExpiresAt))" in ai_backend,
        "legacy AI support grants must require their own valid future expiry")
require("timeZone" in ai, "AI client does not send timezone context")
require(("dateInTimeZone(" in ai_backend) and ("localDate = dateInTimeZone(" in ai_backend),
        "AI backend does not compute local date from timezone")
require("FREE_LIMIT = 3" in ai_backend or "FREE_LIMIT=3" in ai_backend,
        "AI free daily limit is not enforced server-side")
require("PRO_LIMIT = 50" in ai_backend or "PRO_LIMIT=50" in ai_backend,
        "AI Pro daily limit is not enforced server-side")
require("reserve_ai_usage" in ai_backend and "refund_ai_usage" in ai_backend,
        "AI atomic usage reserve/refund is missing")
require("getIdToken(true)" in ai,
        "AI client does not recover from expired Firebase tokens")

# Release-only R8 configuration and exact final-AAB metrics are mandatory.
require('AGP_VERSION = "8.13.2"' in r8_config and 'GRADLE_VERSION = "8.13"' in r8_config,
        "R8 build toolchain is not pinned to the validated AGP/Gradle pair")
require("minifyEnabled true" in r8_config and "shrinkResources true" in r8_config,
        "R8 code and resource shrinking are not enabled for Release")
require("proguard-android-optimize.txt" in r8_config,
        "Release does not use Android's optimized default R8 rules")
require("shrinkingRatio" in r8_verifier and "optimizationRatio" in r8_verifier
        and "obfuscationRatio" in r8_verifier and "MINIMUM = 0.25" in r8_verifier,
        "final AAB verifier does not enforce all three 25% DEX metrics")
for workflow_name, workflow_text in (("release", release_workflow), ("PR", pr_workflow)):
    require("scripts/enable-r8-release.py" in workflow_text,
            f"{workflow_name} workflow does not apply the generated Android R8 configuration")
    require("android analyze --format=json" in workflow_text
            and "scripts/verify-r8-optimization.py" in workflow_text,
            f"{workflow_name} workflow does not inspect final DEX metrics")
require("fifty-fit-r8-symbols-" in release_workflow and "retention-days: 90" in release_workflow,
        "private R8 retrace mapping artifact retention is missing")


print("Production invariants passed")
