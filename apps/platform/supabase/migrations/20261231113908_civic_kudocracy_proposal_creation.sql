-- #201: situated proposal creation, its initial version and its projection
-- commit together through the existing COP append boundary. Historical rows
-- are left unchanged. Requires the represented-instance COP append overload.
DO $$
BEGIN
 IF to_regprocedure('public.cop_event_append(text,text,text,text,text,jsonb,jsonb,text,text,text,text,uuid,uuid)') IS NULL
 OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public'
   AND table_name='cop_event_log' AND column_name='on_behalf_of_instance_id') THEN
   RAISE EXCEPTION 'situated_cop_append_missing';
 END IF;
END $$;
CREATE SCHEMA civic_kudocracy;
REVOKE ALL ON SCHEMA civic_kudocracy FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA civic_kudocracy TO authenticated;

-- Canonical JSON for this fixed-key, string/array/object payload; matches
-- COP's stableStringify on this domain (no arbitrary numeric or object keys).
CREATE FUNCTION civic_kudocracy.canonical_json(value jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT CASE jsonb_typeof(value)
   WHEN 'object' THEN '{'||coalesce((SELECT string_agg(to_jsonb(k)::text||':'||
     civic_kudocracy.canonical_json(v),',' ORDER BY k COLLATE "C") FROM jsonb_each(value) AS e(k,v)),'')||'}'
   WHEN 'array' THEN '['||coalesce((SELECT string_agg(civic_kudocracy.canonical_json(v),',' ORDER BY n)
     FROM jsonb_array_elements(value) WITH ORDINALITY AS e(v,n)),'')||']'
   ELSE value::text END
$$;
REVOKE ALL ON FUNCTION civic_kudocracy.canonical_json(jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION civic_kudocracy.create_proposal(p_instance uuid,p_id uuid,p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  account uuid := auth.uid();
  attribution jsonb;
  body jsonb;
  names jsonb;
  tag_name text;
  tag_id uuid;
  tag_refs jsonb := '[]'::jsonb;
  version jsonb;
  payload jsonb;
  version_ref text;
  ev public.cop_event_log%ROWTYPE;
  prop public.propositions%ROWTYPE;
  event_key text;
  topic text;
  petition text;
  title text;
  description text;
BEGIN
  SELECT to_jsonb(a) INTO attribution FROM public.civic_contribution_attribution(p_instance) a;
  IF account IS NULL OR attribution IS NULL THEN
    RAISE EXCEPTION 'situated_membership_required' USING ERRCODE='42501';
  END IF;
  IF p_id IS NULL OR jsonb_typeof(p_data) IS DISTINCT FROM 'object'
    OR p_data - ARRAY['title','description','tags','petition_url'] <> '{}'::jsonb
    OR jsonb_typeof(p_data->'title') IS DISTINCT FROM 'string'
    OR jsonb_typeof(p_data->'description') IS DISTINCT FROM 'string'
    OR jsonb_typeof(p_data->'tags') IS DISTINCT FROM 'array'
    OR coalesce(jsonb_typeof(p_data->'petition_url'),'null') NOT IN ('string','null')
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_data->'tags') e
      WHERE jsonb_typeof(e)<>'string' OR btrim(e#>>'{}')='') THEN
    RAISE EXCEPTION 'invalid_proposal' USING ERRCODE='22023';
  END IF;
  title := btrim(p_data->>'title');
  description := btrim(p_data->>'description');
  petition := nullif(btrim(p_data->>'petition_url'),'');
  IF title='' OR description='' OR (petition IS NOT NULL AND petition !~* '^https?://[^[:space:]/]+[^[:space:]]*$') THEN
    RAISE EXCEPTION 'invalid_proposal' USING ERRCODE='22023';
  END IF;
  SELECT coalesce(jsonb_agg(name ORDER BY name COLLATE "C"),'[]'::jsonb) INTO names
    FROM (SELECT DISTINCT lower(btrim(value)) AS name FROM jsonb_array_elements_text(p_data->'tags')) s;
  body := jsonb_build_object('title',title,'description',description,'tags',names,'petition_url',petition);
  event_key := 'kudocracy:create:'||p_instance||':'||p_id;
  topic := 'kudocracy:proposal:'||p_instance||':'||p_id;
  -- Same proposal ID serializes retries, including collisions across instances.
  PERFORM pg_advisory_xact_lock(hashtextextended('kudocracy:proposal:'||p_id,0));
  SELECT * INTO prop FROM public.propositions WHERE id=p_id;
  IF FOUND THEN
    SELECT * INTO ev FROM public.cop_event_log WHERE idempotency_key=event_key;
    IF prop.instance_id IS DISTINCT FROM p_instance OR prop.author_id IS DISTINCT FROM account
      OR ev.id IS NULL OR ev.on_behalf_of_instance_id IS DISTINCT FROM p_instance
      OR ev.actor_id IS DISTINCT FROM attribution->>'subject_ref'
      OR ev.payload->'request' IS DISTINCT FROM body OR prop.source_ref IS DISTINCT FROM 'cop:event:'||ev.event_id THEN
      RAISE EXCEPTION 'creation_conflict' USING ERRCODE='23505';
    END IF;
    RETURN jsonb_build_object('id',p_id,'instance_id',p_instance,'event_id',ev.event_id,
      'version_ref',ev.payload->>'version_ref','status','created');
  END IF;

  FOR tag_name IN SELECT value FROM jsonb_array_elements_text(names) LOOP
    INSERT INTO public.tags(id,instance_id,name,created_at,updated_at,metadata,source_ref)
      VALUES(gen_random_uuid(),p_instance,tag_name,now(),now(),'{}','cop:proposal:'||p_id||'/tag/'||tag_name)
      ON CONFLICT(instance_id,name) DO NOTHING;
    SELECT id INTO STRICT tag_id FROM public.tags WHERE instance_id=p_instance AND name=tag_name;
    tag_refs := tag_refs || jsonb_build_array(jsonb_build_object('id',tag_id,'name',tag_name));
  END LOOP;
  version := jsonb_build_object('schema','kudocracy.proposal-version/v1','instance_id',p_instance,
    'proposition_id',p_id,'operation','instantiate','parents','[]'::jsonb,'title',title,
    'description',description,'tags',tag_refs,'petition_url',petition);
  version_ref := 'sha256:'||encode(sha256(convert_to(civic_kudocracy.canonical_json(version),'UTF8')),'hex');
  payload := jsonb_build_object('version',version,'version_ref',version_ref,'request',body,
    'attribution',attribution,'capacity','situated_usager','mandate_context','self');
  SELECT * INTO ev FROM public.cop_event_append(
    p_topic_id=>topic,p_event_type=>'kudocracy/proposal-version',p_actor_id=>attribution->>'subject_ref',
    p_epistemic_status=>'published',p_payload=>payload,p_idempotency_key=>event_key,
    p_payload_hash=>'sha256:'||encode(sha256(convert_to(civic_kudocracy.canonical_json(payload),'UTF8')),'hex'),
    p_visibility=>'open',p_on_behalf_of_instance_id=>p_instance);
  IF ev.event_id IS NULL OR ev.on_behalf_of_instance_id IS DISTINCT FROM p_instance
    OR ev.payload IS DISTINCT FROM payload OR ev.topic_id IS DISTINCT FROM topic
    OR ev.actor_id IS DISTINCT FROM attribution->>'subject_ref' THEN
    RAISE EXCEPTION 'cop_receipt_mismatch' USING ERRCODE='23505';
  END IF;
  INSERT INTO public.propositions(id,instance_id,title,description,author_id,status,created_at,updated_at,metadata,source_ref)
    VALUES(p_id,p_instance,title,description,account,'active',now(),now(),
      jsonb_build_object('schemaVersion',1,'version_ref',version_ref,'attribution',attribution,'petition_url',petition),
      'cop:event:'||ev.event_id);
  INSERT INTO public.proposition_tags(instance_id,proposition_id,tag_id,source_ref)
    SELECT p_instance,p_id,(t->>'id')::uuid,'cop:event:'||ev.event_id||'/tag/'||(t->>'id')
    FROM jsonb_array_elements(tag_refs) t;
  RETURN jsonb_build_object('id',p_id,'instance_id',p_instance,'event_id',ev.event_id,
    'version_ref',version_ref,'status','created');
END $$;
REVOKE ALL ON FUNCTION civic_kudocracy.create_proposal(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION civic_kudocracy.create_proposal(uuid,uuid,jsonb) TO authenticated;
CREATE FUNCTION public.civic_kudocracy_create_proposal(p_instance uuid,p_id uuid,p_data jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT civic_kudocracy.create_proposal(p_instance,p_id,p_data)
$$;
REVOKE ALL ON FUNCTION public.civic_kudocracy_create_proposal(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.civic_kudocracy_create_proposal(uuid,uuid,jsonb) TO authenticated;

-- Extend the same public projection, preserving old records and making the
-- current proposal's version/author visible, never counting it as history.
CREATE OR REPLACE FUNCTION public.kudocracy_public_propositions(p_instance uuid,p_proposition uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object(
   'id',p.id,'instance_id',p.instance_id,'title',p.title,'description',p.description,
   'historical_status',CASE WHEN p.source_ref LIKE 'cop:event:%' THEN NULL ELSE p.status END,
   'status',p.status,'created_at',p.created_at,'source_ref',p.source_ref,
   'version_ref',CASE WHEN p.source_ref LIKE 'cop:event:%' THEN p.metadata->>'version_ref' END,
   'author_name',CASE WHEN p.source_ref LIKE 'cop:event:%' THEN p.metadata->'attribution'->>'declared_name' END,
   'petition_url',CASE WHEN p.source_ref LIKE 'cop:event:%' THEN p.metadata->>'petition_url' END,
   'tags',coalesce((SELECT jsonb_agg(jsonb_build_object('id',t.id,'name',t.name) ORDER BY t.name,t.id)
     FROM public.proposition_tags pt JOIN public.tags t ON t.instance_id=pt.instance_id AND t.id=pt.tag_id
     WHERE pt.instance_id=p.instance_id AND pt.proposition_id=p.id),'[]'::jsonb),
   'tally',CASE WHEN p.source_ref LIKE 'cop:event:%' THEN
     jsonb_build_object('instance_id',p.instance_id,'proposition_id',p.id,'authoritative',false,
       'basis','voting_not_open','delegation_status','not_evaluated')
     ELSE public.kudocracy_scoped_tally(p.instance_id,p.id) END
   ) ORDER BY p.created_at DESC NULLS LAST,p.id),'[]'::jsonb)
 FROM public.propositions p WHERE p.instance_id=p_instance AND p.status='active'
   AND (p_proposition IS NULL OR p.id=p_proposition)
$$;
