-- Inseme #204: one situated identity; independent documentary disclosure.
ALTER TABLE public.instances
  ADD COLUMN documentary_visibility text NOT NULL DEFAULT 'open',
  ADD COLUMN documentary_owner_id uuid,
  ADD CONSTRAINT instances_documentary_visibility_check CHECK(documentary_visibility IN ('open','restricted')),
  ADD CONSTRAINT instances_documentary_owner_check CHECK(
    (documentary_owner_id IS NULL AND documentary_visibility='open') OR
    (documentary_owner_id IS NOT NULL AND metadata->>'documentary_only' IS NOT DISTINCT FROM 'true'
     AND coalesce(metadata->>'observer_ref','')<>'' AND principal_id IS NULL AND NOT is_claimable
     AND status='provisional' AND subject_kind IN ('living_person','deceased_person','collective'))),
  ADD CONSTRAINT instances_documentary_private_metadata_check CHECK(
    documentary_visibility='open' OR
    metadata=jsonb_build_object('documentary_only',true,'observer_ref',metadata->>'observer_ref'));

-- Preserve legacy visibility, but do not expose aliases or configuration of
-- managed documentary representations even when their identity becomes open.
CREATE POLICY documentary_instance_visibility ON public.instances
 AS RESTRICTIVE FOR SELECT TO anon, authenticated
 USING(documentary_visibility='open' OR documentary_owner_id=(SELECT auth.uid()));
CREATE POLICY documentary_alias_parent_visibility ON public.instance_aliases
 AS RESTRICTIVE FOR SELECT TO anon, authenticated
 USING(EXISTS(SELECT 1 FROM public.instances i WHERE i.id=instance_aliases.instance_id
 AND (i.documentary_owner_id IS NULL OR i.documentary_owner_id=(SELECT auth.uid()))));
CREATE POLICY documentary_config_parent_visibility ON public.instance_config
 AS RESTRICTIVE FOR SELECT TO anon, authenticated
 USING(EXISTS(SELECT 1 FROM public.instances i WHERE i.id=instance_config.instance_id
 AND (i.documentary_owner_id IS NULL OR i.documentary_owner_id=(SELECT auth.uid()))));
ALTER FUNCTION public.resolve_instance_id(text) SECURITY INVOKER;

-- Restricted documentary receipts cannot leave gaps in public topic sequences.
-- Other COP topics retain their existing contract.
ALTER TABLE public.cop_event_log ADD CONSTRAINT documentary_event_partition_check CHECK(
 topic_id NOT LIKE 'subject-directory:%' OR
 ((topic_id LIKE 'subject-directory:restricted:%' AND visibility='restricted'
 AND coalesce(meta->>'documentary_owner_id','') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
 OR (topic_id NOT LIKE 'subject-directory:restricted:%' AND visibility='open')));
CREATE POLICY documentary_event_visibility ON public.cop_event_log
 AS RESTRICTIVE FOR SELECT TO anon, authenticated
 USING(topic_id NOT LIKE 'subject-directory:%' OR visibility='open'
 OR meta->>'documentary_owner_id'=(SELECT auth.uid())::text);

-- References belong to the existing instance; this is not another directory.
CREATE TABLE public.documentary_references (
 instance_id uuid NOT NULL REFERENCES public.instances(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('identity','own_interaction')),
 source_ref text NOT NULL CHECK(length(source_ref) BETWEEN 1 AND 2048),
 visibility text NOT NULL CHECK(visibility IN ('open','restricted')),
 PRIMARY KEY(instance_id,kind,source_ref)
);
ALTER TABLE public.documentary_references ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.documentary_references FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.documentary_references TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.documentary_references TO service_role;
CREATE POLICY documentary_reference_read ON public.documentary_references
 FOR SELECT TO anon, authenticated USING(EXISTS(
 SELECT 1 FROM public.instances i WHERE i.id=documentary_references.instance_id
 AND i.metadata->>'documentary_only'='true' AND
 ((documentary_references.visibility='open' AND i.documentary_visibility='open')
 OR i.documentary_owner_id=(SELECT auth.uid()))));
CREATE POLICY documentary_reference_direct_session ON public.documentary_references
 AS RESTRICTIVE FOR SELECT TO authenticated
 USING(((SELECT auth.jwt())->>'client_id') IS NULL);
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.instances,public.instance_aliases,
 public.instance_config,public.cop_event_log FROM PUBLIC,anon,authenticated;

-- Fail the entire migration unless anonymous, unrelated authenticated, owner,
-- and subsequent explicit identity disclosure behave correctly. Roll back fixtures.
DO $qualification$
DECLARE
 owner_id uuid:=gen_random_uuid(); outsider_id uuid:=gen_random_uuid();
 private_id uuid:=gen_random_uuid(); open_id uuid:=gen_random_uuid();
 private_slug text:='fixture-private-'||replace(private_id::text,'-','');
 open_slug text:='fixture-open-'||replace(open_id::text,'-','');
 event_topic text:='subject-directory:restricted:fixture:'||private_id::text;
 marker jsonb:='{"documentary_only":true,"observer_ref":"twin:fixture"}';
BEGIN
 BEGIN
  INSERT INTO public.instances(id,canonical_slug,display_name,bot_name,subject_ref,
   subject_root_ref,status,deployment_kind,subject_kind,is_claimable,metadata,
   documentary_visibility,documentary_owner_id)
  VALUES(private_id,private_slug,'Synthetic private','Synthetic private','subject:fixture:'||private_id,
   'twin:fixture:documentary:'||private_id,'provisional','personal','living_person',false,marker,'restricted',owner_id),
   (open_id,open_slug,'Synthetic open','Synthetic open','subject:fixture:'||open_id,
   'twin:fixture:documentary:'||open_id,'provisional','personal','living_person',false,marker,'open',owner_id);
  INSERT INTO public.instance_aliases(alias,instance_id,alias_kind) VALUES(private_slug||'-alias',private_id,'alternative');
  INSERT INTO public.instance_config(instance_id,key,value,is_public,is_secret)
   VALUES(private_id,'synthetic-audience-probe','fixture',true,false);
  INSERT INTO public.documentary_references VALUES
   (private_id,'identity','fixture:private:identity','restricted'),
   (open_id,'identity','fixture:open:identity','open'),
   (open_id,'own_interaction','fixture:private:interaction','restricted');
  INSERT INTO public.cop_event_log(topic_id,topic_seq,event_type,payload,meta,visibility,event_id)
   VALUES(event_topic,1,'fixture.documentary','{}'::jsonb,
    jsonb_build_object('documentary_owner_id',owner_id::text),'restricted',gen_random_uuid());
  PERFORM set_config('request.jwt.claim.sub','',true);
  PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
  EXECUTE 'SET LOCAL ROLE anon';
  IF current_user<>'anon' OR EXISTS(SELECT 1 FROM public.instances WHERE id=private_id)
   OR NOT EXISTS(SELECT 1 FROM public.instances WHERE id=open_id)
   OR EXISTS(SELECT 1 FROM public.instance_aliases WHERE instance_id=private_id)
   OR EXISTS(SELECT 1 FROM public.instance_config WHERE instance_id=private_id)
   OR public.resolve_instance_id(private_slug)=private_id
   OR public.resolve_instance_id(private_slug||'-alias')=private_id
   OR public.resolve_instance_id(private_id::text)=private_id
   OR public.resolve_instance_id(open_slug) IS DISTINCT FROM open_id
   OR (SELECT count(*) FROM public.documentary_references WHERE instance_id IN(private_id,open_id))<>1
   OR EXISTS(SELECT 1 FROM public.cop_event_log WHERE topic_id=event_topic)
   OR has_table_privilege('public.instances','TRUNCATE')
  THEN RAISE EXCEPTION 'documentary anonymous qualification failed'; END IF;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub',outsider_id::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',outsider_id)::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF current_user<>'authenticated' OR auth.uid() IS DISTINCT FROM outsider_id
   OR EXISTS(SELECT 1 FROM public.instances WHERE id=private_id)
   OR EXISTS(SELECT 1 FROM public.instance_aliases WHERE instance_id=private_id)
   OR EXISTS(SELECT 1 FROM public.instance_config WHERE instance_id=private_id)
   OR public.resolve_instance_id(private_slug)=private_id
   OR public.resolve_instance_id(private_id::text)=private_id
   OR (SELECT count(*) FROM public.documentary_references WHERE instance_id IN(private_id,open_id))<>1
   OR EXISTS(SELECT 1 FROM public.cop_event_log WHERE topic_id=event_topic)
  THEN RAISE EXCEPTION 'documentary outsider qualification failed'; END IF;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',owner_id)::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF auth.uid() IS DISTINCT FROM owner_id
   OR (SELECT count(*) FROM public.instances WHERE id IN(private_id,open_id))<>2
   OR public.resolve_instance_id(private_slug) IS DISTINCT FROM private_id
   OR public.resolve_instance_id(private_slug||'-alias') IS DISTINCT FROM private_id
   OR (SELECT count(*) FROM public.documentary_references WHERE instance_id IN(private_id,open_id))<>3
   OR NOT EXISTS(SELECT 1 FROM public.cop_event_log WHERE topic_id=event_topic)
  THEN RAISE EXCEPTION 'documentary owner qualification failed'; END IF;
  EXECUTE 'RESET ROLE';
  -- A separate open identity source authorizes opening the identity only.
  INSERT INTO public.documentary_references VALUES(private_id,'identity','fixture:open:later-identity','open');
  UPDATE public.instances SET documentary_visibility='open' WHERE id=private_id;
  PERFORM set_config('request.jwt.claim.sub','',true);
  PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
  EXECUTE 'SET LOCAL ROLE anon';
  IF NOT EXISTS(SELECT 1 FROM public.instances WHERE id=private_id)
   OR public.resolve_instance_id(private_slug) IS DISTINCT FROM private_id
   OR public.resolve_instance_id(private_slug||'-alias')=private_id
   OR EXISTS(SELECT 1 FROM public.instance_config WHERE instance_id=private_id)
   OR (SELECT count(*) FROM public.documentary_references WHERE instance_id=private_id)<>1
   OR EXISTS(SELECT 1 FROM public.documentary_references WHERE instance_id=private_id AND visibility='restricted')
  THEN RAISE EXCEPTION 'documentary independent disclosure qualification failed'; END IF;
  EXECUTE 'RESET ROLE';
  RAISE SQLSTATE 'PZ001' USING MESSAGE='rollback successful synthetic qualification';
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL;
 END;
 IF EXISTS(SELECT 1 FROM public.instances WHERE id IN(private_id,open_id))
 OR EXISTS(SELECT 1 FROM public.cop_event_log WHERE topic_id=event_topic)
 THEN RAISE EXCEPTION 'documentary qualification residue'; END IF;
END
$qualification$;
