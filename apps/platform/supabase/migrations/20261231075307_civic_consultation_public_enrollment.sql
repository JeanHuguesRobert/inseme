-- #208/#30: align the existing service-only submission boundary with the
-- current public Usager contract. The directory is already public; grant
-- the trusted service the same projection, not access to private Auth rows.
GRANT USAGE ON SCHEMA civic_identity TO service_role;
GRANT EXECUTE ON FUNCTION civic_identity.public_users(uuid),public.civic_public_users(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.consultation_member_submit(
  p_instance uuid, p_consultation uuid, p_version integer, p_account uuid,
  p_attribution jsonb, p_responses jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  c public.consultations%ROWTYPE;
  r public.consultation_responses%ROWTYPE;
  actual jsonb;
BEGIN
  IF p_account IS NULL OR p_responses IS NULL OR jsonb_typeof(p_responses)<>'object' THEN
    RAISE EXCEPTION 'invalid_response' USING ERRCODE='22023';
  END IF;
  SELECT * INTO c FROM public.consultations WHERE instance_id=p_instance
    AND id=p_consultation AND schema_version=p_version FOR SHARE;
  IF NOT FOUND OR c.participation<>'qualified' OR
     c.schema->>'qualification' IS DISTINCT FROM 'active_situated_membership' THEN
    RAISE EXCEPTION 'consultation_not_available' USING ERRCODE='22023';
  END IF;
  -- Reuse the canonical public enrollment predicate, including withdrawal,
  -- current confirmed email and effective situated membership. No second
  -- approximation of #30 in the commit boundary.
  SELECT jsonb_build_object('instance_id',u.instance_id,'membership_ref',u.membership_ref,
    'subject_ref',u.subject_ref,'declared_name',u.declared_name,
    'subject_kind','unknown_or_unverified','attribution_basis','authenticated_account_self_declaration')
    INTO actual FROM public.civic_public_users(p_instance) u WHERE u.user_id=p_account;
  IF actual IS NULL OR actual IS DISTINCT FROM p_attribution THEN
    RAISE EXCEPTION 'situated_membership_required' USING ERRCODE='42501';
  END IF;
  SELECT * INTO r FROM public.consultation_responses WHERE instance_id=p_instance
    AND consultation_id=p_consultation AND user_id=p_account;
  IF FOUND THEN
    IF r.responses IS DISTINCT FROM p_responses THEN
      RAISE EXCEPTION 'response_conflict' USING ERRCODE='23505';
    END IF;
    RETURN r.id;
  END IF;
  IF c.status<>'active' OR c.starts_at>now() OR (c.ends_at IS NOT NULL AND c.ends_at<now()) THEN
    RAISE EXCEPTION 'consultation_not_open' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.consultation_responses(instance_id,consultation_id,schema_version,user_id,attribution,responses)
    VALUES(p_instance,p_consultation,p_version,p_account,actual,p_responses)
    ON CONFLICT(instance_id,consultation_id,user_id) WHERE user_id IS NOT NULL DO NOTHING
    RETURNING * INTO r;
  IF NOT FOUND THEN
    SELECT * INTO STRICT r FROM public.consultation_responses WHERE instance_id=p_instance
      AND consultation_id=p_consultation AND user_id=p_account;
    IF r.responses IS DISTINCT FROM p_responses THEN
      RAISE EXCEPTION 'response_conflict' USING ERRCODE='23505';
    END IF;
  END IF;
  RETURN r.id;
END $$;

REVOKE EXECUTE ON FUNCTION public.consultation_member_submit(uuid,uuid,integer,uuid,jsonb,jsonb)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.consultation_member_submit(uuid,uuid,integer,uuid,jsonb,jsonb)
 TO service_role;
