-- Enforce the verified subscription expiry at the database boundary.
-- Edge Functions verify Google Play, but the privileged grant RPC must not
-- accept NULL, malformed, or already-expired timestamps from any caller.

CREATE OR REPLACE FUNCTION public.claim_and_grant_entitlements(
  p_uid text,
  p_purchase_token text,
  p_product_keys text[],
  p_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_existing_uid text;
  v_key text;
  v_activated text[] := ARRAY[]::text[];
BEGIN
  IF p_uid IS NULL OR length(trim(p_uid)) = 0 THEN
    RAISE EXCEPTION 'p_uid required';
  END IF;

  IF p_purchase_token IS NULL OR length(trim(p_purchase_token)) = 0 THEN
    RAISE EXCEPTION 'p_purchase_token required';
  END IF;

  IF p_product_keys IS NULL OR coalesce(array_length(p_product_keys, 1), 0) = 0 THEN
    RAISE EXCEPTION 'p_product_keys required';
  END IF;

  -- Validate expiry before claiming a token or writing any entitlement.
  IF p_expires_at IS NULL OR p_expires_at <= now() THEN
    RAISE EXCEPTION 'p_expires_at must be in the future'
      USING ERRCODE = '22023';
  END IF;

  FOREACH v_key IN ARRAY p_product_keys LOOP
    IF v_key IS NULL
       OR (v_key <> 'ai_coach_pro'
           AND v_key <> 'training_pro'
           AND v_key <> 'nutrition_pro') THEN
      RAISE EXCEPTION 'unknown product_key: %', v_key;
    END IF;
  END LOOP;

  -- First verified account to claim this purchase token owns it.
  -- A retry from the same uid is allowed; another uid is rejected.
  INSERT INTO public.purchase_token_claims (purchase_token, uid)
  VALUES (p_purchase_token, p_uid)
  ON CONFLICT (purchase_token) DO NOTHING;

  SELECT uid
    INTO v_existing_uid
    FROM public.purchase_token_claims
   WHERE purchase_token = p_purchase_token;

  IF v_existing_uid IS DISTINCT FROM p_uid THEN
    RETURN jsonb_build_object(
      'ok', false,
      'claimed', false,
      'error', 'purchase_already_claimed'
    );
  END IF;

  -- The validated expiry is always written; never retain a stale NULL expiry.
  FOREACH v_key IN ARRAY p_product_keys LOOP
    INSERT INTO public.entitlements AS e
      (uid, product_key, purchase_token, purchase_state, expires_at, updated_at)
    VALUES
      (p_uid, v_key, p_purchase_token, 'active', p_expires_at, now())
    ON CONFLICT (uid, product_key)
    DO UPDATE SET
      purchase_state = 'active',
      purchase_token = coalesce(EXCLUDED.purchase_token, e.purchase_token),
      expires_at = EXCLUDED.expires_at,
      updated_at = now();

    v_activated := array_append(v_activated, v_key);
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'claimed', true,
    'activated', to_jsonb(v_activated)
  );
END;
$function$;

-- This function is only called by server-side Edge Functions with service_role.
REVOKE ALL PRIVILEGES
ON FUNCTION public.claim_and_grant_entitlements(text, text, text[], timestamp with time zone)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE
ON FUNCTION public.claim_and_grant_entitlements(text, text, text[], timestamp with time zone)
TO service_role;


-- The legacy single-product RPC is also privileged and writes to the same
-- ledger. Keep it safe for any older server-side caller that still uses it.
CREATE OR REPLACE FUNCTION public.set_entitlement(
  p_uid text,
  p_product_key text,
  p_activate boolean,
  p_purchase_token text DEFAULT NULL::text,
  p_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF p_uid IS NULL OR length(trim(p_uid)) = 0 THEN
    RAISE EXCEPTION 'p_uid required';
  END IF;

  IF p_product_key IS NULL
     OR (p_product_key <> 'ai_coach_pro'
         AND p_product_key <> 'training_pro'
         AND p_product_key <> 'nutrition_pro') THEN
    RAISE EXCEPTION 'unknown product_key';
  END IF;

  IF p_activate IS NULL THEN
    RAISE EXCEPTION 'p_activate required';
  END IF;

  IF p_activate THEN
    IF p_expires_at IS NULL OR p_expires_at <= now() THEN
      RAISE EXCEPTION 'p_expires_at must be in the future'
        USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.entitlements AS e
      (uid, product_key, purchase_token, purchase_state, expires_at, updated_at)
    VALUES
      (p_uid, p_product_key, p_purchase_token, 'active', p_expires_at, now())
    ON CONFLICT (uid, product_key)
    DO UPDATE SET
      purchase_state = 'active',
      purchase_token = coalesce(EXCLUDED.purchase_token, e.purchase_token),
      expires_at = EXCLUDED.expires_at,
      updated_at = now();
  ELSE
    UPDATE public.entitlements
       SET purchase_state = 'cancelled',
           updated_at = now()
     WHERE uid = p_uid
       AND product_key = p_product_key;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$function$;

REVOKE ALL PRIVILEGES
ON FUNCTION public.set_entitlement(text, text, boolean, text, timestamp with time zone)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE
ON FUNCTION public.set_entitlement(text, text, boolean, text, timestamp with time zone)
TO service_role;
