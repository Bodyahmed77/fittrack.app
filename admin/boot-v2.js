const root = document.getElementById("app");

function showBootError(error) {
  const message = error instanceof Error ? error.message : String(error || "Unknown error");
  const safe = message.replace(/[&<>\\"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\\"": "&quot;", "'": "&#39;",
  }[c]));
  root.innerHTML = `<div class="login-page"><div class="login-card"><div class="brand center"><div class="brand-mark big">F</div><div><b>Fifty Fit</b><span>Admin Console</span></div></div><h1>Admin could not start</h1><p class="muted">The page loaded, but the Firebase admin module could not start.</p><div class="error">${safe}</div><p class="muted">Refresh this page once. If this message remains, send this exact error to the developer.</p></div></div>`;
}

// Canonical /admin entry point. Load the original customer/plan workspaces
// first, then the operations command center which extends the same shell.
const CACHE_VERSION = "20261130-admin-entitlements-v1";
Promise.resolve()
  .then(() => import(`./app.js?v=${CACHE_VERSION}`))
  .then(() => import(`./cardio.js?v=${CACHE_VERSION}`))
  .then(() => import(`./nutrition-builder.js?v=${CACHE_VERSION}`))
  .then(() => import(`./publish-any-plan.js?v=${CACHE_VERSION}`))
  .then(() => import(`./command-center-v3.js?v=${CACHE_VERSION}`))
  .catch(showBootError);
