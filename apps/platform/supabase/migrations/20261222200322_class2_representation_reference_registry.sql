-- 3Code #323: private reference-only class-2 allocation; no change to class 1.
CREATE TABLE identity_registry.representation_codes (
 record_id uuid PRIMARY KEY,
 issuer text NOT NULL CHECK (issuer ~ '^https://[^/?#]+$'),
 code text NOT NULL CHECK (code ~ '^2[0123456789ABCDEFGHJKMNPQRSTVWXYZ]{8}$'),
 instance_id uuid NOT NULL,
 representation_ref text NOT NULL CHECK (length(representation_ref)>0),
 created_at timestamptz NOT NULL,
 UNIQUE (issuer,code), UNIQUE (issuer,representation_ref), UNIQUE (issuer,instance_id)
);
COMMENT ON TABLE identity_registry.representation_codes IS
 'Stable reservations; retain even if the represented instance disappears. No documentary content copied.';
CREATE TABLE identity_registry.representation_events (
 event_id uuid PRIMARY KEY,
 record_id uuid NOT NULL REFERENCES identity_registry.representation_codes(record_id),
 event_type text NOT NULL CHECK (event_type='allocated'),
 occurred_at timestamptz NOT NULL,
 proof_ref text NOT NULL CHECK (length(proof_ref) BETWEEN 1 AND 2048),
 UNIQUE (record_id,event_type)
);
ALTER TABLE identity_registry.representation_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity_registry.representation_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON identity_registry.representation_codes,identity_registry.representation_events
 FROM PUBLIC,anon,authenticated,service_role,identity_registry_worker;

CREATE FUNCTION identity_registry.allocate_representation(p_issuer text,p_representation_ref text,p_proof_ref text)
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
    WHERE c.issuer=p_issuer AND c.representation_ref=p_representation_ref;
  IF FOUND THEN
   IF existing.instance_id<>target.id OR NOT EXISTS(
      SELECT 1 FROM identity_registry.representation_events e
      WHERE e.record_id=existing.record_id AND e.event_type='allocated')
   THEN RAISE EXCEPTION 'representation_binding_conflict'; END IF;
   RETURN QUERY SELECT existing.code,false; RETURN;
  END IF;
  IF EXISTS(SELECT 1 FROM identity_registry.representation_codes c
     WHERE c.issuer=p_issuer AND c.instance_id=target.id)
  THEN RAISE EXCEPTION 'representation_binding_conflict'; END IF;
  candidate:='2'||substr(identity_registry.draw_code(),2);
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

CREATE FUNCTION identity_registry.resolve_representation(p_issuer text,p_code text)
RETURNS TABLE(code text,representation_ref text,subject_ref text,observer_ref text,visibility text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
 SELECT c.code,c.representation_ref,i.subject_ref,
   CASE WHEN i.metadata->>'documentary_only'='true' THEN i.metadata->>'observer_ref'
        WHEN i.status='autonomous' AND i.principal_id IS NOT NULL THEN i.subject_root_ref END,
   i.documentary_visibility
 FROM identity_registry.representation_codes c
 JOIN public.instances i ON i.id=c.instance_id AND i.subject_root_ref=c.representation_ref
 WHERE c.issuer=p_issuer
   AND c.code=regexp_replace(upper(translate(p_code,'oilOIL','011011')),'[[:space:]-]','','g')
   AND (i.metadata->>'documentary_only'='true' AND coalesce(i.metadata->>'observer_ref','')<>''
        OR i.status='autonomous' AND i.principal_id IS NOT NULL)
$fn$;
REVOKE ALL ON FUNCTION identity_registry.allocate_representation(text,text,text),
 identity_registry.resolve_representation(text,text)
 FROM PUBLIC,anon,authenticated,service_role,identity_registry_worker;

-- Qualification: roll back fixtures, preserve no synthetic subject or code.
DO $test$
DECLARE iid1 uuid:=gen_random_uuid(); iid2 uuid:=gen_random_uuid();
 s text:='subject:fixture:'||gen_random_uuid()::text;
 r1 text:='twin:fixture:'||iid1::text; r2 text:='twin:fixture:'||iid2::text;
 owner_id uuid:=gen_random_uuid(); a record; b record; replay record;
 fixture_issuer text:='https://class2-fixture.invalid';
BEGIN
 BEGIN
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
  IF NOT a.created OR NOT b.created OR replay.created OR a.code<>replay.code OR a.code=b.code
   OR NOT EXISTS(SELECT 1 FROM identity_registry.resolve_representation(fixture_issuer,a.code) x
      WHERE x.subject_ref=s AND x.representation_ref=r1 AND x.visibility='restricted')
   OR NOT EXISTS(SELECT 1 FROM identity_registry.resolve_representation(fixture_issuer,
      lower(substr(b.code,1,3)||' '||substr(b.code,4,3)||'-'||substr(b.code,7))) x
      WHERE x.subject_ref=s AND x.representation_ref=r2)
   OR EXISTS(SELECT 1 FROM identity_registry.resolve_representation('https://other.invalid',a.code))
   OR (SELECT count(*) FROM identity_registry.representation_events e
       JOIN identity_registry.representation_codes c USING(record_id) WHERE c.issuer=fixture_issuer)<>2
  THEN RAISE EXCEPTION 'class2_qualification_failed'; END IF;
  UPDATE public.instances SET display_name='Synthetic map revised' WHERE id=iid1;
  SELECT * INTO replay FROM identity_registry.allocate_representation(fixture_issuer,r1,'fixture-revision');
  IF replay.created OR replay.code<>a.code THEN RAISE EXCEPTION 'class2_revision_failed'; END IF;
  IF has_table_privilege('anon','identity_registry.representation_codes','SELECT')
   OR has_table_privilege('authenticated','identity_registry.representation_codes','SELECT')
   OR has_table_privilege('service_role','identity_registry.representation_codes','SELECT')
   OR has_table_privilege('identity_registry_worker','identity_registry.representation_codes','SELECT')
   OR has_function_privilege('anon','identity_registry.resolve_representation(text,text)','EXECUTE')
   OR has_function_privilege('authenticated','identity_registry.resolve_representation(text,text)','EXECUTE')
   OR has_function_privilege('service_role','identity_registry.resolve_representation(text,text)','EXECUTE')
   OR has_function_privilege('identity_registry_worker','identity_registry.allocate_representation(text,text,text)','EXECUTE')
  THEN RAISE EXCEPTION 'class2_acl_failed'; END IF;
  RAISE SQLSTATE 'PZ002' USING MESSAGE='rollback successful class2 qualification';
 EXCEPTION WHEN SQLSTATE 'PZ002' THEN NULL;
 END;
 IF EXISTS(SELECT 1 FROM public.instances WHERE id IN (iid1,iid2))
  OR EXISTS(SELECT 1 FROM identity_registry.representation_codes c WHERE c.issuer=fixture_issuer)
 THEN RAISE EXCEPTION 'class2_fixture_residue'; END IF;
END $test$;
