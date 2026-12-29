-- Inseme #185: hosted civic config resolves its own rows first. Only the
-- observed public technical capacity keys may inherit along the real host chain.
-- Keep the key set aligned with CIVIC_SHARED_CAPACITY_KEYS in cop-host.
-- Preserve the invoker/RLS boundary restored in 20261126204216.
CREATE OR REPLACE FUNCTION public.get_effective_instance_config(p_instance_id uuid,p_key text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_val jsonb;
  v_host_id uuid;
  v_kind text;
  v_k text := LOWER(TRIM(p_key));
  v_seen uuid[] := ARRAY[p_instance_id];
BEGIN
  SELECT deployment_kind,host_instance_id INTO v_kind,v_host_id
    FROM public.instances WHERE id=p_instance_id;
  SELECT COALESCE(value_json,to_jsonb(value)) INTO v_val
    FROM public.instance_config WHERE instance_id=p_instance_id AND LOWER(key)=v_k;
  IF v_kind='civic' THEN
    IF v_val IS NOT NULL AND v_val <> 'null'::jsonb AND v_val <> '""'::jsonb THEN
      RETURN v_val;
    END IF;
    IF NOT v_k=ANY(ARRAY[
      'db_ssl_mode','magistral_embedding_dimensions','magistral_embedding_model',
      'magistral_embedding_provider','magistral_embedding_timeout_ms','magistral_embeddings_enabled'
    ]) THEN
      RETURN NULL;
    END IF;
    WHILE v_host_id IS NOT NULL AND NOT v_host_id=ANY(v_seen) LOOP
      v_seen := array_append(v_seen,v_host_id);
      SELECT COALESCE(value_json,to_jsonb(value)) INTO v_val
        FROM public.instance_config WHERE instance_id=v_host_id AND LOWER(key)=v_k
          AND is_public IS TRUE AND is_secret IS FALSE;
      IF v_val IS NOT NULL AND v_val <> 'null'::jsonb AND v_val <> '""'::jsonb THEN
        RETURN v_val;
      END IF;
      SELECT host_instance_id INTO v_host_id FROM public.instances WHERE id=v_host_id;
    END LOOP;
    RETURN NULL;
  END IF;
  -- Preserve the existing non-civic resolution behavior.
  IF v_val IS NOT NULL THEN RETURN v_val; END IF;
  IF v_host_id IS NOT NULL THEN
    SELECT COALESCE(value_json,to_jsonb(value)) INTO v_val
      FROM public.instance_config WHERE instance_id=v_host_id AND LOWER(key)=v_k;
  END IF;
  RETURN v_val;
END;
$$;
