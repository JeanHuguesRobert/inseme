-- Cogentia #323: unify the binding lookup in one snapshot, add private listing,
-- qualify collision redraw against the real allocator without a persistent test hook.
CREATE FUNCTION identity_registry.draw_representation_code()
RETURNS text LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT '2'||substr(identity_registry.draw_code(),2)
$fn$;
REVOKE ALL ON FUNCTION identity_registry.draw_representation_code()
 FROM PUBLIC,anon,authenticated,service_role,identity_registry_worker;

CREATE OR REPLACE FUNCTION identity_registry.allocate_representation(p_issuer text,p_representation_ref text,p_proof_ref text)
RETURNS TABLE(code text,created boolean) LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path=pg_catalog AS $fn$
DECLARE target public.instances%ROWTYPE; existing identity_registry.representation_codes%ROWTYPE;
 candidate text; rid uuid; ts timestamptz; attempt integer;
BEGIN
 IF p_issuer IS NULL OR p_issuer !~ '^https://[^/?#]+$' OR
    p_representation_ref IS NULL OR length(p_representation_ref)=0 OR
    p_proof_ref IS NULL OR length(p_proof_ref) NOT BETWEEN 1 AND 2048
 THEN RAISE EXCEPTION 'invalid_representation_request'; END IF;
 SELECT i.* INTO STRICT target FROM public.instances i
 WHERE i.subject_root_ref=p_representation_ref FOR SHARE;
 IF NOT (coalesce(target.metadata->>'documentary_only','false')='true'
     AND coalesce(target.metadata->>'observer_ref','')<>'' OR
     target.status='autonomous' AND target.principal_id IS NOT NULL)
 THEN RAISE EXCEPTION 'representation_not_qualified'; END IF;
 FOR attempt IN 1..128 LOOP
  SELECT c.* INTO existing FROM identity_registry.representation_codes c
    WHERE c.issuer=p_issuer AND
          (c.representation_ref=p_representation_ref OR c.instance_id=target.id)
    LIMIT 1;
  IF FOUND THEN
   IF existing.instance_id<>target.id OR existing.representation_ref<>p_representation_ref OR NOT EXISTS(
      SELECT 1 FROM identity_registry.representation_events e
      WHERE e.record_id=existing.record_id AND e.event_type='allocated')
   THEN RAISE EXCEPTION 'representation_binding_conflict'; END IF;
   RETURN QUERY SELECT existing.code,false; RETURN;
  END IF;
  candidate:=identity_registry.draw_representation_code();
  rid:=gen_random_uuid(); ts:=clock_timestamp();
  INSERT INTO identity_registry.representation_codes
    (record_id,issuer,code,instance_id,representation_ref,created_at)
    VALUES(rid,p_issuer,candidate,target.id,p_representation_ref,ts)
    ON CONFLICT DO NOTHING;
  IF FOUND THEN
   INSERT INTO identity_registry.representation_events(event_id,record_id,event_type,occurred_at,proof_ref)
     VALUES(gen_random_uuid(),rid,'allocated',ts,p_proof_ref);
   RETURN QUERY SELECT candidate,true; RETURN;
  END IF;
 END LOOP;
 RAISE EXCEPTION '3code_allocation_exhausted';
END $fn$;


CREATE FUNCTION identity_registry.list_representations(p_issuer text,p_subject_ref text)
RETURNS TABLE(code text,representation_ref text,subject_ref text,observer_ref text,visibility text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT r.code,r.representation_ref,r.subject_ref,r.observer_ref,r.visibility
 FROM identity_registry.representation_codes c
 JOIN public.instances i ON i.id=c.instance_id AND i.subject_root_ref=c.representation_ref
 CROSS JOIN LATERAL identity_registry.resolve_representation(c.issuer,c.code) r
 WHERE c.issuer=p_issuer AND i.subject_ref=p_subject_ref
 ORDER BY r.code
$fn$;
REVOKE ALL ON FUNCTION identity_registry.list_representations(text,text)
 FROM PUBLIC,anon,authenticated,service_role,identity_registry_worker;

DO $test$
DECLARE iid1 uuid:=gen_random_uuid(); iid2 uuid:=gen_random_uuid();
 s text:='subject:fixture:'||gen_random_uuid()::text;
 r1 text:='twin:fixture:'||iid1::text; r2 text:='twin:fixture:'||iid2::text;
 owner_id uuid:=gen_random_uuid(); a record; b record; replay record;
 fixture_issuer text:='https://class2-collision-fixture.invalid';
BEGIN
 BEGIN
  -- This substitute exists only within the subtransaction being rolled back.
  EXECUTE $ddl$
   CREATE OR REPLACE FUNCTION identity_registry.draw_representation_code()
   RETURNS text LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $draw$
   DECLARE n integer:=current_setting('class2_fixture.draws')::integer;
   BEGIN
    PERFORM set_config('class2_fixture.draws',(n+1)::text,true);
    RETURN CASE WHEN n<2 THEN '200000000' ELSE '200000001' END;
   END $draw$
  $ddl$;
  PERFORM set_config('class2_fixture.draws','0',true);
  INSERT INTO public.instances(id,canonical_slug,display_name,bot_name,subject_ref,
   subject_root_ref,status,deployment_kind,subject_kind,is_claimable,metadata,
   documentary_visibility,documentary_owner_id)
  VALUES(iid1,'fixture-2-'||replace(iid1::text,'-',''),'Synthetic map A','Synthetic map A',s,
   r1,'provisional','personal','living_person',false,
   '{"documentary_only":true,"observer_ref":"twin:fixture"}','restricted',owner_id),
   (iid2,'fixture-2-'||replace(iid2::text,'-',''),'Synthetic map B','Synthetic map B',s,
   r2,'provisional','personal','living_person',false,
   '{"documentary_only":true,"observer_ref":"twin:fixture"}','restricted',owner_id);
  SELECT * INTO a FROM identity_registry.allocate_representation(fixture_issuer,r1,'fixture');
  SELECT * INTO b FROM identity_registry.allocate_representation(fixture_issuer,r2,'fixture');
  SELECT * INTO replay FROM identity_registry.allocate_representation(fixture_issuer,r1,'fixture-replay');
  IF NOT a.created OR NOT b.created OR replay.created OR a.code<>replay.code
   OR a.code<>'200000000' OR b.code<>'200000001'
   OR current_setting('class2_fixture.draws')::integer<>3
   OR (SELECT count(*) FROM identity_registry.list_representations(fixture_issuer,s))<>2
   OR EXISTS(SELECT 1 FROM identity_registry.list_representations('https://other.invalid',s))
   OR EXISTS(SELECT 1 FROM identity_registry.list_representations(fixture_issuer,'subject:missing'))
   OR (SELECT count(*) FROM identity_registry.representation_events e
       JOIN identity_registry.representation_codes c USING(record_id) WHERE c.issuer=fixture_issuer)<>2
  THEN RAISE EXCEPTION 'class2_collision_or_list_failed'; END IF;
  IF has_function_privilege('anon','identity_registry.list_representations(text,text)','EXECUTE')
    OR has_function_privilege('authenticated','identity_registry.list_representations(text,text)','EXECUTE')
    OR has_function_privilege('service_role','identity_registry.list_representations(text,text)','EXECUTE')
    OR has_function_privilege('identity_registry_worker','identity_registry.list_representations(text,text)','EXECUTE')
  THEN RAISE EXCEPTION 'class2_list_acl_failed'; END IF;
  RAISE SQLSTATE 'PZ002' USING MESSAGE='rollback successful collision qualification';
 EXCEPTION WHEN SQLSTATE 'PZ002' THEN NULL;
 END;
 IF EXISTS(SELECT 1 FROM public.instances WHERE id IN (iid1,iid2))
  OR EXISTS(SELECT 1 FROM identity_registry.representation_codes c WHERE c.issuer=fixture_issuer)
  OR position('class2_fixture' IN pg_get_functiondef('identity_registry.draw_representation_code()'::regprocedure))<>0
 THEN RAISE EXCEPTION 'class2_fixture_residue'; END IF;
END $test$;
