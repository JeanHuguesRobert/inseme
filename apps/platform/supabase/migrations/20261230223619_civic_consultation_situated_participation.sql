-- #208 / #30: explicit situated participation, without inferred electoral
-- qualification or mandatory membership for an open questionnaire.
-- The service verifies the human bearer and the existing attribution RPC.
-- The database independently matches that attribution to its current membership.
ALTER TABLE public.consultation_responses ADD COLUMN attribution jsonb
  CHECK (attribution IS NULL OR (jsonb_typeof(attribution)='object' AND user_id IS NOT NULL));

CREATE FUNCTION public.consultation_member_submit(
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
  SELECT jsonb_build_object('instance_id',m.instance_id,'membership_ref','membership:'||m.id::text,
    'subject_ref',m.subject_ref,'declared_name',m.declared_name,
    'subject_kind','unknown_or_unverified','attribution_basis','authenticated_account_self_declaration')
    INTO actual FROM public.civic_memberships m JOIN public.instances i ON i.id=m.instance_id
    WHERE m.account_id=p_account AND m.instance_id=p_instance AND m.status='registered_member'
      AND m.effective_from<=now() AND (m.effective_until IS NULL OR m.effective_until>now())
      AND i.deployment_kind='civic' AND i.subject_kind='collective' AND i.status<>'archived'
      AND i.metadata->>'documentary_only' IS DISTINCT FROM 'true';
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

-- A respondent can read their own original answer even after membership ends.
-- No public attribution list, and no contact or account in public aggregates.
CREATE FUNCTION public.consultation_account_response(p_instance uuid,p_consultation uuid,p_account uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT jsonb_build_object('id',r.id,'schema_version',r.schema_version,
    'responses',r.responses,'completed_at',r.completed_at)
  FROM public.consultation_responses r WHERE r.instance_id=p_instance
    AND r.consultation_id=p_consultation AND r.user_id=p_account
$$;

REVOKE EXECUTE ON FUNCTION public.consultation_member_submit(uuid,uuid,integer,uuid,jsonb,jsonb),
  public.consultation_account_response(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.consultation_member_submit(uuid,uuid,integer,uuid,jsonb,jsonb),
  public.consultation_account_response(uuid,uuid,uuid) TO service_role;
