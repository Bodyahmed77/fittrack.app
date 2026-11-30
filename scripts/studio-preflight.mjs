import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
function read(file) { return fs.readFileSync(path.join(root, file), "utf8"); }
function assert(condition, message) { if (!condition) throw new Error(`[studio-preflight] ${message}`); }

const packageJson = JSON.parse(read("package.json"));
const capacitor = JSON.parse(read("capacitor.config.json"));
const firebase = read("src/firebase.js");
const aiCoach = read("src/aiCoach.js");
const aiReport = read("supabase/functions/ai-report/index.ts");
const health = read("supabase/functions/ai-coach-health/index.ts");
const adminApi = read("supabase/functions/admin-api/index.ts");
const billingHealthWorkflow = read(".github/workflows/check-billing-backend.yml");
const billingHealth = read("supabase/functions/billing-health/index.ts");
const adminBillingFeed = read("supabase/functions/admin-billing-feed/index.ts");
const legacyAdmin = read("admin/app.js");
const adminEntitlementsApi = read("supabase/functions/admin-entitlements/index.ts");
const verifyPurchase = read("supabase/functions/verify-purchase/index.ts");
const entitlementOverlayPatch = read("scripts/patch-admin-entitlement-overlay.py");
const productionFinal = read("scripts/patch-production-final.py");
const accountDeletion = read("src/deleteAccount.js");
const deleteAccountFunction = read("supabase/functions/delete-account/index.ts");
const adminDashboard = read("src/AdminDashboard.jsx");
const adminClient = read("src/adminApi.js");
const app = read("src/App.jsx");
const main = read("src/main.jsx");
const adminBoot = read("admin/boot.js");
const adminBootV2 = read("admin/boot-v2.js");
const adminCommandCenter = read("admin/command-center-v3.js");
const docsAdminBoot = read("docs/admin/boot.js");
const adminExpiryPatch = read("scripts/patch-admin-entitlement-expiry.py");
const privacyPolicy = read("src/privacy.js");
const publicPrivacyPolicy = read("docs/privacy-policy.html");
const accountDeletionPage = read("docs/account-deletion.html");

assert(packageJson.type === "module", "package must use ESM");
assert(
  privacyPolicy.includes("compact summary of relevant app context") &&
    publicPrivacyPolicy.includes("today's workout plan and exercise progress") &&
    publicPrivacyPolicy.includes("Google's Gemini API"),
  "in-app and public privacy policies must disclose the actual AI Coach context sent to Gemini",
);
assert(
  privacyPolicy.includes("billing-event metadata") &&
    publicPrivacyPolicy.includes("billing-event metadata") &&
    accountDeletionPage.includes("billing-event metadata"),
  "privacy and deletion disclosures must match the account-linked billing metadata cleanup",
);
assert(
  privacyPolicy.includes("August 11, 2026") &&
    publicPrivacyPolicy.includes("August 11, 2026") &&
    accountDeletionPage.includes("Request account deletion"),
  "public legal pages must retain a visible effective date and external account deletion request path",
);
assert(capacitor.appId === "com.bodyahmed77.fiftyfit", "Android applicationId drift detected");
assert(firebase.includes('projectId: "fittrack-698fa"'), "Firebase projectId drift detected");
assert(!aiCoach.includes("ensurePlayCatalogLoaded()"), "AI Coach must not load Play Billing during module startup");
assert(!aiCoach.includes("ensureNativeKeyboardResize();\n\nlet __playCatalogPromise"), "AI Coach contains an unexpected startup side effect");
assert(aiCoach.includes("await ensureNativeKeyboardResize();"), "AI Coach keyboard preparation must remain feature-scoped");
assert(aiReport.includes("MAX_REPORTS_PER_HOUR = 10"), "AI report rate limit missing");
assert(aiReport.includes('status: "open"'), "AI report review status missing");
assert(health.includes("FIFTYFIT_HEALTH_PROBE_SECRET"), "AI health probe is not operator-gated");
assert(health.includes('return json(200, { ok: true });'), "AI health public response must stay minimal");

assert(
  adminBillingFeed.includes("jwtVerify") &&
    adminBillingFeed.includes("async function isAdmin") &&
    adminBillingFeed.includes('return json(req, 403, { error: "admin_required" })') &&
    adminBillingFeed.includes('purchase_token_present'),
  "legacy admin billing feed must remain tracked and admin-authenticated without exposing purchase tokens",
);
assert(adminApi.includes("assertAdmin"), "admin API must enforce admin authorization");
assert(
  billingHealth.includes("async function firebaseUid") &&
    billingHealth.includes("async function assertAdmin") &&
    billingHealth.includes('return json(req, 401, { ok: false, error: "unauthenticated" })') &&
    billingHealth.includes('return json(req, 403, { ok: false, error: "admin_required" })'),
  "billing-health diagnostics must require a valid Firebase admin identity",
);
assert(
  billingHealth.includes("purchaseVerificationPermission") &&
    billingHealth.includes("purchases/subscriptionsv2/tokens"),
  "billing-health must verify purchase-token API permission, not only product-list access",
);
assert(
  billingHealth.includes("isTrustedGitHubActionsToken") &&
    billingHealth.includes("token.actions.githubusercontent.com/.well-known/jwks") &&
    billingHealth.includes('audience: "fiftyfit-billing-health"') &&
    billingHealth.includes('String(payload.repository_id) === "1313547470"') &&
    billingHealth.includes('String(payload.repository_owner_id) === "185298550"') &&
    billingHealth.includes('payload.sub === "repo:Bodyahmed77@185298550/fittrack.app@1313547470:ref:refs/heads/main"') &&
    billingHealth.includes('payload.workflow_ref === "Bodyahmed77/fittrack.app/.github/workflows/check-billing-backend.yml@refs/heads/main"'),
  "billing-health must only allow the pinned main-branch GitHub Actions workflow as a non-Firebase caller",
);
assert(
  billingHealthWorkflow.includes("id-token: write") &&
    billingHealthWorkflow.includes("audience=fiftyfit-billing-health") &&
    billingHealthWorkflow.includes('Authorization: Bearer ${BILLING_HEALTH_OIDC_TOKEN}'),
  "billing health CI must use a scoped OIDC token rather than a public unauthenticated probe",
);
assert(adminApi.includes("ALLOWED_ORIGINS"), "admin API CORS must use an explicit allowlist");
assert(adminApi.includes("firestoreSearchTerm"), "admin API centralized UID/email/phone search missing");
assert(adminApi.includes("admin_audit_log"), "admin API must produce an audit trail");
assert(adminApi.includes("user_pro_update"), "admin Pro management action missing");
assert(adminApi.includes("send_notification"), "admin notification action missing");
assert(adminApi.includes("function parseExpiry"), "admin expiry parser missing");
assert(adminApi.includes("verified_entitlements_lookup_failed") && adminApi.includes("unavailable?503:400"), "verified purchase source failures must return HTTP 503, not a client error");
assert(adminApi.includes("body.id||body.reportId"), "admin report updates must accept current and legacy ID field names");
assert(adminApi.includes("body.body||body.message"), "admin notifications must accept current and legacy body field names");
assert(adminApi.includes("effectiveEntitlements"), "admin API must enrich customers with paid + support entitlement sources");
assert(adminApi.includes('.gt("expires_at", now)'), "admin paid customer metrics must require future expiry");
assert(
  adminApi.includes("expiry.valid && expiry.ms > Date.now()"),
  "admin support expiry must fail closed",
);

assert(adminDashboard.includes("Admin support entitlements"), "admin support entitlement view missing");
assert(adminDashboard.includes("Google Play entitlements"), "paid entitlement separation view missing");
assert(adminDashboard.includes("AI Reports"), "admin dashboard reports view missing");
assert(adminDashboard.includes("Billing"), "admin dashboard billing view missing");
assert(adminDashboard.includes("Audit"), "admin dashboard audit view missing");
assert(adminDashboard.includes("googlePlayEntitlements"), "admin dashboard must use server-enriched Google Play purchase state");
assert(adminDashboard.includes("purchaseItemForKey"), "admin dashboard purchase history/status detail missing");
assert(adminDashboard.includes("future expiry date before granting access"), "admin support grants must require explicit future expiry");
assert(adminDashboard.includes("Date.parse(expiry)"), "admin support expiry must accept validated timestamps");
assert(adminExpiryPatch.includes("const active = !!expiry && Number.isFinite(expiryMs) && expiryMs > Date.now();"), "admin support expiry patch must assert strict expiry semantics");
assert(adminExpiryPatch.includes("purchaseItemForKey"), "admin expiry gate must validate canonical purchase details");
assert(adminClient.includes("/functions/v1/admin-api"), "admin API client endpoint missing");
assert(adminClient.includes("searchUsers"), "admin API client user-search method missing");
assert(adminClient.includes('request("user_pro_update", { targetUid, changes })'), "admin support grant payload must match backend contract");
assert(adminClient.includes("body: message"), "admin notification payload must match backend contract");

assert(app.includes("FIFTYFIT_ADMIN_DASHBOARD_V1"), "lazy admin dashboard integration missing");
assert(app.includes("FIFTYFIT_ACCOUNT_RECOVERY_V1"), "account recovery hardening is missing from transformed App source");
assert(accountDeletion.includes("export async function deleteUserFirestoreNotifications"), "account deletion must clean Firestore notification subcollections");
assert(accountDeletion.includes('collection(db, "users", targetUid, "notifications")'), "account deletion must target only the user's notification subcollection");
assert(accountDeletion.includes("limit(400)") && accountDeletion.includes("writeBatch(db)"), "Firestore notification cleanup must use bounded batch deletes");
const serverDeleteIndex = app.indexOf("await deleteAccountServerData();");
const notificationDeleteIndex = app.indexOf("await deleteUserFirestoreNotifications(firebaseUser.uid);");
const profileDeleteIndex = app.indexOf('await deleteDoc(doc(db, "users", firebaseUser.uid));');
const authDeleteIndex = app.indexOf("await deleteUser(firebaseUser);");
assert(notificationDeleteIndex >= 0 && serverDeleteIndex > notificationDeleteIndex && profileDeleteIndex > serverDeleteIndex && authDeleteIndex > profileDeleteIndex, "account deletion order must clean notification subcollection, server data, profile, then Firebase Auth");
assert(deleteAccountFunction.includes("payload.auth_time"), "delete-account backend must inspect Firebase authentication time");
assert(deleteAccountFunction.includes("nowSeconds - identity.authTime > 300"), "delete-account backend must reject Firebase ID tokens older than five minutes");
assert(deleteAccountFunction.includes("identity.authTime > nowSeconds + 60"), "delete-account backend must reject future authentication timestamps");
assert(deleteAccountFunction.includes("recent_login_required"), "delete-account backend must require recent reauthentication");
assert(adminEntitlementsApi.includes("expiry.valid && expiry.ms > now"), "server entitlement API must require a valid future purchase expiry");
assert(
  adminEntitlementsApi.includes("function normalizeSupportSource")
    && adminEntitlementsApi.includes("const active = expiry.valid && expiry.ms > Date.now();")
    && adminEntitlementsApi.includes("return inactiveFlags();"),
  "server support grants must fail closed on invalid or expired dates",
);
assert(adminEntitlementsApi.includes("purchaseEntitlements") && adminEntitlementsApi.includes("effectiveEntitlements"), "server entitlement API must return paid and effective access separately");
assert(verifyPurchase.includes("if (!expiryTime) return false;"), "purchase verification must reject missing expiry");
assert(verifyPurchase.includes("expiryMs <= Date.now()"), "purchase verification must reject invalid and expired expiry");
assert(app.includes("FIFTYFIT_PRODUCTION_FINAL_V1"), "production final hardening is missing from transformed App source");
assert(app.includes("USER_ENTITLEMENTS_ENDPOINT") && app.includes("fetchServerEntitlements"), "app must hydrate authoritative entitlements");
assert(app.includes("scheduleAtNextExpiry"), "app must refresh entitlement state at expiry");
assert(app.includes("FIFTYFIT_PLAY_STORE_RENEWAL_REVALIDATION_V1"), "verified Play renewal revalidation must remain in canonical App source");
assert(
  app.includes("FIFTYFIT_LOCAL_EXPIRY_EFFECTIVE_ACCESS_V1") &&
    app.includes("trainingPro: paidFlags.trainingPro || nextSupport.trainingPro") &&
    app.includes("nutritionPro: paidFlags.nutritionPro || nextSupport.nutritionPro") &&
    app.includes("aiCoachPro: paidFlags.aiCoachPro || nextSupport.aiCoachPro"),
  "local subscription expiry must recompute top-level effective access without conflating paid and support sources",
);
assert(
  app.includes("FIFTYFIT_PLAY_STORE_REVALIDATION_EXCEPTION_RETRY_V1") &&
    app.includes('lastPlayStoreSyncAt = Date.now() - PLAY_STORE_REVALIDATION_COOLDOWN_MS;'),
  "Play store unexpected errors must be retryable on the next foreground event",
);
assert(app.includes("deleteUserFirestoreNotifications"), "account deletion must clean the user's Firestore notification subcollection");
assert(app.includes("fetchServerEntitlements"), "app must hydrate its server-authoritative entitlement state");
assert(app.includes("FIFTYFIT_PLAY_STORE_RENEWAL_REVALIDATION_V1")
  && app.includes("PLAY_STORE_REVALIDATION_COOLDOWN_MS")
  && app.includes("syncPlayStoreAndRefresh(true)")
  && app.includes("await registerServerEntitlement("),
  "Play subscription tokens must be re-verified on foreground and at the previous expiry to capture automatic renewals");
assert(app.includes("setVerifiedEntitlements(snapshot)"), "app must update paid access only from server responses");
assert(productionFinal.includes("fiftyfit-refresh-entitlements"), "verified purchase patch must refresh authoritative server entitlements");
const emptyRestoreIndex = app.indexOf("FIFTYFIT_SERVER_LEDGER_EMPTY_RESTORE_V1");
const emptyRestoreEnd = app.indexOf("// Server-verify each purchase token.", emptyRestoreIndex);
const emptyRestoreBlock = emptyRestoreIndex >= 0 && emptyRestoreEnd > emptyRestoreIndex
  ? app.slice(emptyRestoreIndex, emptyRestoreEnd)
  : "";
assert(
  emptyRestoreBlock.includes('window.dispatchEvent(new Event("fiftyfit-refresh-entitlements"))') &&
    !emptyRestoreBlock.includes("setVerifiedEntitlements"),
  "empty Play restore must refresh authoritative server entitlements without changing Pro locally",
);
assert(!emptyRestoreBlock.includes("setVerifiedEntitlements("), "client restore must not write or clear entitlement flags");
assert(productionFinal.includes("const effective = entitlements?.effectiveEntitlements || entitlements;"), "production setter must unwrap the effective entitlement API payload");
assert(app.includes("purchaseEntitlements: {") && app.includes("adminEntitlements: nextSupport"), "local expiry updates must keep Play purchases and support grants in separate payloads");
assert(app.includes("scheduleAtNextExpiry(updatedSnapshot)"), "next local expiry must remain scheduled after an offline expiry event");
assert(app.includes("let retryTimer = null;") && app.includes("retryTimer = window.setTimeout"), "network retries must use a timer separate from local entitlement expiry");
assert(!app.includes("paidFlags.trainingPro || (supportActive"), "support grants must never be promoted into the Google Play verified cache");
assert(entitlementOverlayPatch.includes("const purchase = payload?.purchaseEntitlements || payload || {};"), "client overlay must hydrate paid flags from the purchase source only");
assert(entitlementOverlayPatch.includes("payload?.adminEntitlements"), "client overlay must hydrate support grants from their separate source");
assert(app.includes("const paidFlags = { trainingPro: false, nutritionPro: false, aiCoachPro: false };"), "expiry refresh must recompute paid access per product");
assert(app.includes("isFutureExpiry(item?.expiresAt)"), "expiry refresh must close expired purchase rows locally");
assert(app.includes("supportActive && support.trainingPro === true"), "expiry refresh must preserve independently valid support access");
assert(app.includes("proExpiresAt: latestPaidExpiry"), "expiry refresh must recompute the next active Google Play expiry");
assert(app.includes("proExpiresAt: supportActive ? support.proExpiresAt : null"), "expiry refresh must recompute the admin support expiry separately");
assert(app.includes("fiftyfit-refresh-entitlements"), "purchase/restore must trigger authoritative entitlement refresh");
assert(entitlementOverlayPatch.includes("FIFTYFIT_ADMIN_ENTITLEMENT_OVERLAY_V2"), "app must use server-only paid entitlement overlay");
assert(entitlementOverlayPatch.includes('key !== "entitlements"'), "client profile writes must not persist calculated entitlement flags");
assert(entitlementOverlayPatch.includes("googlePlayEntitlements: nextVerified"), "paid Play source must be exposed separately from support access");
assert(entitlementOverlayPatch.includes('key !== "googlePlayEntitlements"'), "verified Play source must not be persisted to the client profile");
assert(entitlementOverlayPatch.includes('key !== "adminEntitlements"'), "admin support grants must never be persisted by ordinary client profile writes");
assert(app.includes("data.googlePlayEntitlements?.trainingPro"), "Play subscription management must be gated by a verified purchase");
assert(app.includes("package=com.bodyahmed77.fiftyfit"), "Google Play subscription management link must use the production package ID");
assert(!app.includes("package=com.fittrack.app"), "Google Play subscription management still targets the retired package ID");
assert(main.includes("function StartupGate"), "startup gate is missing");
assert(!/^\s*import\s+\{[^}]*Keyboard[^}]*\}\s+from\s+[\"']@capacitor\/keyboard[\"'];?/m.test(main), "Capacitor Keyboard must not be statically imported at app startup");
assert(main.includes('import("@capacitor/keyboard")'), "Capacitor Keyboard native import must remain lazy");
assert(!main.includes('"Your data was not deleted."'), "ErrorBoundary still contains an unverifiable data-deletion claim");
assert(!main.includes('"Your data was not deleted. Restart the app and try again."'), "ErrorBoundary still contains the old data-deletion claim");

assert(adminCommandCenter.includes("FIFTYFIT_ADMIN_COMMAND_CENTER_V3"), "large admin command center v3 is missing");
assert(adminCommandCenter.includes("Plan Requests"), "large admin plan request workspace is missing");
assert(adminCommandCenter.includes("System Health"), "large admin system health workspace is missing");
assert(adminCommandCenter.includes("Export CSV"), "large admin export action is missing");
assert(legacyAdmin.includes("u?.entitlementStatusAvailable === true"), "legacy admin must require verified purchase source before showing Free");
assert(legacyAdmin.includes("Paid status not verified"), "legacy admin must distinguish unavailable purchase verification from Free");
assert(legacyAdmin.includes("!!customerAccess(u)&&!customerIsSubscribed(u)"), "legacy admin Free filter must exclude unverified users");
assert(adminCommandCenter.includes("data?.entitlementStatusAvailable === false"), "command center must honor unavailable entitlement-source status");
assert(adminCommandCenter.includes("Paid status not verified"), "command center must label missing purchase verification explicitly");
assert(adminCommandCenter.includes("fetchTotalUsers"), "large admin exact customer count action is missing");
assert(adminCommandCenter.includes('api("users_count")'), "large admin must use centralized users_count API");
assert(adminBoot.includes("command-center-v3.js"), "canonical admin boot is not loading command center v3");
assert(adminBootV2.includes("command-center-v3.js"), "deployed /admin boot-v2 must load command center v3");
assert(adminBootV2.includes("publish-any-plan.js"), "deployed /admin boot-v2 must load plan publishing controls");
assert(docsAdminBoot.includes("command-center-v3.js"), "GitHub Pages admin boot is not loading command center v3");

for (const file of ["src/firebase.js", "src/aiCoach.js", "src/aiReport.js", "capacitor.config.json"]) {
  assert(!read(file).includes("com.fittrack.app"), `${file} contains the retired Android package id`);
}

// Keep this marker in the validator so PR merge refs can be unambiguously tied
// to the current preflight contract instead of a stale cached merge result.
console.log("[studio-preflight] PR80_MERGE_REF_REFRESH_V2");
console.log("[studio-preflight] PASS");
