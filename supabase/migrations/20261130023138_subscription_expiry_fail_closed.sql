-- Subscription entitlements must always have a valid future expiry.
-- Google Play subscriptions use lineItems.expiryTime; NULL/invalid expiry must fail closed.

CREATE OR REPLACE FUNCTION public.get_ai_entitlement(p_uid text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_row record;
BEGIN
  IF p_uid IS NULL OR length(trim(p_uid)) = 0 THEN
    RAISE EXCEPTION 'p_uid required';
  END IF;

  SELECT e.*
    INTO v_row
    FROM public.entitlements e
   WHERE e.uid = p_uid
     AND e.product_key = 'ai_coach_pro'
     AND e.purchase_state = 'active'
     AND e.expires_at IS NOT NULL
     AND e.expires_at > now();

  IF v_row IS NULL THEN
    RETURN jsonb_build_object('has_ai_pro', false);
  END IF;

  RETURN jsonb_build_object(
    'has_ai_pro', true,
    'purchase_state', v_row.purchase_state,
    'expires_at', v_row.expires_at
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_entitlements(p_uid text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_keys text[];
BEGIN
  IF p_uid IS NULL OR length(trim(p_uid)) = 0 THEN
    RAISE EXCEPTION 'p_uid required';
  END IF;

  SELECT coalesce(array_agg(e.product_key ORDER BY e.product_key), ARRAY[]::text[])
    INTO v_keys
    FROM public.entitlements e
   WHERE e.uid = p_uid
     AND e.purchase_state = 'active'
     AND e.expires_at IS NOT NULL
     AND e.expires_at > now();

  RETURN jsonb_build_object('keys', v_keys);
END;
$function$;
