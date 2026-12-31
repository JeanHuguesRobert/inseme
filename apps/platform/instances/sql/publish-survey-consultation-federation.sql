-- #208 / #59: explicit territorial publication of the two historical Corte
-- questionnaires. Run after import-survey-consultations.sql in the same
-- transaction. New publications have their own IDs and local response rows;
-- no responses or membership rights are copied. Source provenance stays Corte.
DO $publish$
DECLARE
  corte uuid; corse uuid; national uuid;
  bar public.consultations%ROWTYPE; qua public.consultations%ROWTYPE;
  plan record; existing public.consultations%ROWTYPE;
  bar_corse constant uuid := 'b1b03766-1f3a-41f0-9cbf-671367e18a21';
  bar_national constant uuid := '92abcc01-ec53-4f2e-8d7f-79a4d95e53cf';
  qua_corse constant uuid := '7688f091-9910-46fa-a31e-0b1c194c81d2';
BEGIN
  SELECT id INTO STRICT corte FROM public.instances WHERE canonical_slug='pertitellu-corte' AND deployment_kind='civic' AND subject_kind='collective' AND status<>'archived';
  SELECT id INTO STRICT corse FROM public.instances WHERE canonical_slug='corsica2038' AND deployment_kind='civic' AND subject_kind='collective' AND status<>'archived';
  SELECT id INTO STRICT national FROM public.instances WHERE canonical_slug='lepp-national' AND deployment_kind='civic' AND subject_kind='collective' AND status<>'archived';
  SELECT * INTO STRICT bar FROM public.consultations WHERE id='08d0ee63-a6f4-4205-b307-642852750d0a' AND instance_id=corte AND scope='national' AND status='active' FOR SHARE;
  SELECT * INTO STRICT qua FROM public.consultations WHERE id='722cff1d-e42b-406c-a797-5bd5c5e550e0' AND instance_id=corte AND scope='regional' AND status='active' FOR SHARE;
  FOR plan IN
    SELECT bar_corse AS id,corse AS target,bar.id AS origin
    UNION ALL SELECT bar_national,national,bar.id
    UNION ALL SELECT qua_corse,corse,qua.id
  LOOP
    INSERT INTO public.consultations(id,instance_id,slug,title,description,scope,participation,status,starts_at,ends_at,schema,source_ref)
      SELECT plan.id,plan.target,c.slug,c.title,c.description,c.scope,c.participation,c.status,c.starts_at,c.ends_at,c.schema,'consultation:'||c.id
      FROM public.consultations c WHERE c.id=plan.origin AND c.instance_id=corte
      ON CONFLICT DO NOTHING;
    SELECT * INTO STRICT existing FROM public.consultations WHERE id=plan.id AND instance_id=plan.target FOR SHARE;
    IF NOT EXISTS(SELECT 1 FROM public.consultations c WHERE c.id=plan.origin AND
      (existing.slug,existing.title,existing.description,existing.scope,existing.participation,existing.status,existing.starts_at,existing.ends_at,existing.schema,existing.source_ref)
      IS NOT DISTINCT FROM
      (c.slug,c.title,c.description,c.scope,c.participation,c.status,c.starts_at,c.ends_at,c.schema,'consultation:'||c.id))
    THEN RAISE EXCEPTION 'consultation territorial publication conflict: %',plan.id; END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM public.consultation_imports WHERE status<>'active'
    AND (source_consultation_id,local_consultation_id) IN
      ((bar_corse,bar.id),(bar_national,bar_corse),(bar_national,bar.id),(qua_corse,qua.id)))
  THEN RAISE EXCEPTION 'consultation territorial publication links intentionally changed'; END IF;
  -- Each result uses the raw scoped aggregate of its explicitly associated
  -- questionnaires, never a recursively aggregated regional total.
  PERFORM public.consultation_share_aggregates(corse,bar_corse,corte,bar.id,'active');
  PERFORM public.consultation_share_aggregates(national,bar_national,corse,bar_corse,'active');
  PERFORM public.consultation_share_aggregates(national,bar_national,corte,bar.id,'active');
  PERFORM public.consultation_share_aggregates(corse,qua_corse,corte,qua.id,'active');
END $publish$;
