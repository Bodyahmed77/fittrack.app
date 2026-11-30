import * as jose from "https://deno.land/x/jose@v4.15.5/index.ts";

const PACKAGE_NAME = Deno.env.get("ANDROID_PACKAGE_NAME") || "com.bodyahmed77.fiftyfit";
const PROJECT_ID = Deno.env.get("FIREBASE_PROJECT_ID") || "fittrack-698fa";

type ServiceAccountKey = {
  client_email: string;
  private_key: string;
  token_uri?: string;
};

const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const ALLOWED_ORIGINS = new Set(["https://bodyahmed77.github.io", "http://localhost", "https://localhost"]);

function headers(req: Request) {
  const origin = req.headers.get("Origin") || "";
  return {
    ...(ALLOWED_ORIGINS.has(origin) ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}),
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Cache-Control": "no-store",
  };
}

function json(req: Request, status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers(req), "Content-Type": "application/json" },
  });
}

async function firebaseUid(idToken: string) {
  const jwks = jose.createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
  const { payload } = await jose.jwtVerify(idToken, jwks, {
    issuer: `https://securetoken.google.com/${PROJECT_ID}`,
    audience: PROJECT_ID,
  });
  const uid = payload.sub || payload.user_id;
  if (!uid) throw new Error("missing_uid");
  return String(uid);
}

async function assertAdmin(firebaseToken: string, uid: string) {
  const response = await fetch(`${FIRESTORE_BASE}/admins/${encodeURIComponent(uid)}`, {
    headers: { Authorization: `Bearer ${firebaseToken}` },
  });
  if (response.status === 404) return false;
  if (!response.ok) throw new Error(`admin_check_failed:${response.status}`);
  const body = await response.json();
  const role = body?.fields?.role?.stringValue;
  return role == null || role === "" || role === "owner" || role === "staff";
}

async function isTrustedGitHubActionsToken(token: string) {
  try {
    const jwks = jose.createRemoteJWKSet(new URL("https://token.actions.githubusercontent.com/.well-known/jwks"));
    const { payload } = await jose.jwtVerify(token, jwks, {
      issuer: "https://token.actions.githubusercontent.com",
      audience: "fiftyfit-billing-health",
    });
    // Repositories created on/after 2026-07-15 use immutable subject claims.
    return payload.repository === "Bodyahmed77/fittrack.app"
      && String(payload.repository_id) === "1313547470"
      && String(payload.repository_owner_id) === "185298550"
      && payload.ref === "refs/heads/main"
      && payload.sub === "repo:Bodyahmed77@185298550/fittrack.app@1313547470:ref:refs/heads/main"
      && payload.workflow_ref === "Bodyahmed77/fittrack.app/.github/workflows/check-billing-backend.yml@refs/heads/main";
  } catch {
    return false;
  }
}

function parseServiceAccount(): { ok: true; key: ServiceAccountKey; rawLength: number } | { ok: false; rawLength: number; reason: string } {
  const raw = Deno.env.get("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON") || "";
  const rawLength = raw.length;
  if (!raw.trim()) return { ok: false, rawLength, reason: "secret_empty" };

  const candidates = [
    raw.trim(),
    raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim(),
  ];
  for (const candidate of candidates) {
    try {
      let value: unknown = JSON.parse(candidate);
      if (typeof value === "string") value = JSON.parse(value);
      const key = value as ServiceAccountKey;
      if (key && typeof key.client_email === "string" && typeof key.private_key === "string" && key.client_email && key.private_key) {
        return { ok: true, key, rawLength };
      }
    } catch (_) {}
  }
  return { ok: false, rawLength, reason: "json_parse_failed" };
}

async function oauth(key: ServiceAccountKey) {
  const pemBody = key.private_key
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\\n/g, "\n")
    .replace(/\s+/g, "");
  let der: Uint8Array;
  try {
    der = Uint8Array.from(atob(pemBody), (c) => c.charCodeAt(0));
  } catch (_) {
    return { ok: false as const, reason: "private_key_base64_invalid" };
  }
  let cryptoKey: CryptoKey;
  try {
    cryptoKey = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  } catch (_) {
    return { ok: false as const, reason: "private_key_import_failed" };
  }
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new jose.SignJWT({ scope: "https://www.googleapis.com/auth/androidpublisher" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(key.client_email)
    .setAudience(key.token_uri || "https://oauth2.googleapis.com/token")
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(cryptoKey);
  const res = await fetch(key.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    return { ok: false as const, reason: `oauth_http_${res.status}`, detail: detail.slice(0, 160) };
  }
  const body = await res.json().catch(() => ({}));
  return body?.access_token ? { ok: true as const, accessToken: body.access_token as string } : { ok: false as const, reason: "oauth_access_token_missing" };
}

// A syntactically-plausible but definitely-nonexistent purchase token.
// Used only to probe whether the service account has permission to call
// the purchases/subscriptionsv2 endpoint at all. Google distinguishes:
//   404/400 -> service account CAN read purchase data; token just doesn't exist (expected, healthy)
//   401/403 -> service account CANNOT read purchase data; this is the real failure mode
// that the plain "list products" probe below cannot detect, because listing
// product metadata and reading purchase/order data are separately granted
// permissions in Play Console (Users & permissions -> App access).
const PROBE_TOKEN = "billing-health-probe-token-does-not-exist";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: headers(req) });
  if (req.method !== "GET") return json(req, 405, { ok: false, error: "method_not_allowed" });

  const match = (req.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!match) return json(req, 401, { ok: false, error: "unauthenticated" });

  const bearerToken = match[1].trim();
  // Detailed billing diagnostics are available only to an authorized Firebase
  // admin or the trusted main-branch GitHub Actions health workflow.
  if (await isTrustedGitHubActionsToken(bearerToken)) {
    // Trusted CI caller; continue with the same Google Play probes.
  } else {
    let callerUid = "";
    try {
      callerUid = await firebaseUid(bearerToken);
    } catch {
      return json(req, 401, { ok: false, error: "unauthenticated" });
    }
    try {
      if (!(await assertAdmin(bearerToken, callerUid))) {
        return json(req, 403, { ok: false, error: "admin_required" });
      }
    } catch {
      return json(req, 503, { ok: false, error: "admin_verification_unavailable" });
    }
  }

  const parsed = parseServiceAccount();
  if (!parsed.ok) {
    return json(req, 200, {
      ok: false,
      packageName: PACKAGE_NAME,
      projectId: PROJECT_ID,
      secretPresent: parsed.rawLength > 0,
      rawLength: parsed.rawLength,
      credentialParseable: false,
      credentialReason: parsed.reason,
      oauthExchange: false,
      playApiReachable: false,
      purchaseVerificationPermission: false,
    });
  }

  const auth = await oauth(parsed.key);
  if (!auth.ok) {
    return json(req, 200, {
      ok: false,
      packageName: PACKAGE_NAME,
      projectId: PROJECT_ID,
      secretPresent: true,
      rawLength: parsed.rawLength,
      credentialParseable: true,
      oauthExchange: false,
      oauthReason: auth.reason,
      playApiReachable: false,
      purchaseVerificationPermission: false,
    });
  }

  const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(PACKAGE_NAME)}/subscriptions?pageSize=1`;
  const play = await fetch(url, { headers: { Authorization: `Bearer ${auth.accessToken}` } });
  if (!play.ok) {
    const detail = await play.text().catch(() => "");
    return json(req, 200, {
      ok: false,
      packageName: PACKAGE_NAME,
      projectId: PROJECT_ID,
      secretPresent: true,
      rawLength: parsed.rawLength,
      credentialParseable: true,
      oauthExchange: true,
      playApiReachable: false,
      playApiStatus: play.status,
      playApiDetail: detail.slice(0, 200),
      purchaseVerificationPermission: false,
    });
  }

  // Second probe: the ACTUAL endpoint verify-purchase depends on. This is
  // the check that would have caught the real production failure, since
  // the product-listing probe above can pass while this one fails.
  const probeUrl = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(PACKAGE_NAME)}/purchases/subscriptionsv2/tokens/${encodeURIComponent(PROBE_TOKEN)}`;
  const probe = await fetch(probeUrl, { headers: { Authorization: `Bearer ${auth.accessToken}` } });
  const probeDetail = probe.ok ? "" : await probe.text().catch(() => "");
  // 404/400 = permission is fine, this fake token just doesn't exist (expected).
  // 401/403 = the service account lacks purchase-verification permission (real failure).
  const purchaseVerificationPermission = probe.status === 404 || probe.status === 400 || probe.ok;

  return json(req, 200, {
    ok: purchaseVerificationPermission,
    packageName: PACKAGE_NAME,
    projectId: PROJECT_ID,
    secretPresent: true,
    rawLength: parsed.rawLength,
    credentialParseable: true,
    oauthExchange: true,
    playApiReachable: true,
    playApiStatus: play.status,
    purchaseVerificationPermission,
    purchaseVerificationProbeStatus: probe.status,
    purchaseVerificationProbeDetail: purchaseVerificationPermission ? undefined : probeDetail.slice(0, 300),
  });
});
