-- The application accesses these ledgers only through authenticated Edge Functions
-- using the service_role key. No browser/mobile client should have table grants.
-- RLS remains enabled with no client policies; this removes unnecessary grants
-- so a future policy change cannot accidentally expose billing or AI usage data.

REVOKE ALL PRIVILEGES
ON TABLE
  public.entitlements,
  public.ai_usage,
  public.purchase_token_claims
FROM PUBLIC, anon, authenticated;
