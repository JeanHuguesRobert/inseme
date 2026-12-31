-- #208: the trusted, situated publication boundary. No new administrator
-- registry, no inherited host authority, no public draft read or write grant.
-- Only an already authorized publisher's server-side handler may call this.
-- Drafts can be revised; a published questionnaire is not rewritten in place.
CREATE FUNCTION public.consultation_validate_definition(p_schema jsonb, p_participation text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
  s jsonb; q jsonb; v jsonb; sid text; qid text; kind text;
  sections text[] := ARRAY[]::text[]; questions text[] := ARRAY[]::text[];
  low integer; high integer; choices text[];
BEGIN
  IF jsonb_typeof(p_schema) IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_schema->'version') IS DISTINCT FROM 'number'
    OR NOT coalesce((p_schema->>'version') ~ '^[1-9][0-9]{0,8}$',false)
    OR jsonb_typeof(p_schema->'sections') IS DISTINCT FROM 'array'
    OR p_participation IS NULL OR p_participation NOT IN ('open','qualified')
  THEN RAISE EXCEPTION 'invalid_questionnaire' USING ERRCODE='22023'; END IF;
  IF p_participation='qualified' AND p_schema->>'qualification' IS DISTINCT FROM 'active_situated_membership'
  THEN RAISE EXCEPTION 'unsupported_qualification' USING ERRCODE='22023'; END IF;
  FOR s IN SELECT value FROM jsonb_array_elements(p_schema->'sections') LOOP
    sid := s->>'id';
    IF jsonb_typeof(s) IS DISTINCT FROM 'object'
      OR jsonb_typeof(s->'id') IS DISTINCT FROM 'string' OR nullif(btrim(sid),'') IS NULL OR sid=ANY(sections)
      OR jsonb_typeof(s->'title') IS DISTINCT FROM 'string' OR nullif(btrim(s->>'title'),'') IS NULL
      OR jsonb_typeof(s->'questions') IS DISTINCT FROM 'array'
      OR (s ? 'optional' AND jsonb_typeof(s->'optional') IS DISTINCT FROM 'boolean')
    THEN RAISE EXCEPTION 'invalid_questionnaire_section' USING ERRCODE='22023'; END IF;
    sections := array_append(sections,sid);
    FOR q IN SELECT value FROM jsonb_array_elements(s->'questions') LOOP
      qid:=q->>'id'; kind:=q->>'type';
      IF jsonb_typeof(q) IS DISTINCT FROM 'object'
        OR jsonb_typeof(q->'id') IS DISTINCT FROM 'string' OR nullif(btrim(qid),'') IS NULL OR qid=ANY(questions)
        OR jsonb_typeof(q->'label') IS DISTINCT FROM 'string' OR nullif(btrim(q->>'label'),'') IS NULL
        OR kind IS NULL OR kind NOT IN ('radio','select','checkbox','scale','text','textarea','email')
        OR (q ? 'required' AND jsonb_typeof(q->'required') IS DISTINCT FROM 'boolean')
        OR (q ? 'conditionalOn' AND (jsonb_typeof(q->'conditionalOn') IS DISTINCT FROM 'string'
          OR NOT coalesce((q->>'conditionalOn')=ANY(questions),false)))
      THEN RAISE EXCEPTION 'invalid_questionnaire_question' USING ERRCODE='22023'; END IF;
      questions:=array_append(questions,qid);
      IF kind IN ('radio','select') OR (kind='checkbox' AND q ? 'options') THEN
        IF jsonb_typeof(q->'options') IS DISTINCT FROM 'array'
        THEN RAISE EXCEPTION 'invalid_questionnaire_options' USING ERRCODE='22023'; END IF;
        choices:=ARRAY[]::text[];
        FOR v IN SELECT value FROM jsonb_array_elements(q->'options') LOOP
          IF jsonb_typeof(v) IS DISTINCT FROM 'string' OR nullif(btrim(v#>>'{}'),'') IS NULL OR (v#>>'{}')=ANY(choices)
          THEN RAISE EXCEPTION 'invalid_questionnaire_options' USING ERRCODE='22023'; END IF;
          choices:=array_append(choices,v#>>'{}');
        END LOOP;
        IF cardinality(choices)=0 THEN RAISE EXCEPTION 'invalid_questionnaire_options' USING ERRCODE='22023'; END IF;
      ELSIF kind='scale' THEN
        IF (q ? 'min' AND (jsonb_typeof(q->'min') IS DISTINCT FROM 'number' OR NOT coalesce((q->>'min')~'^-?[0-9]{1,9}$',false)))
          OR (q ? 'max' AND (jsonb_typeof(q->'max') IS DISTINCT FROM 'number' OR NOT coalesce((q->>'max')~'^-?[0-9]{1,9}$',false)))
        THEN RAISE EXCEPTION 'invalid_questionnaire_scale' USING ERRCODE='22023'; END IF;
        low:=coalesce((q->>'min')::integer,1); high:=coalesce((q->>'max')::integer,5);
        -- Match the finite selectable scale rendered by Platform; avoid an
        -- unbounded DOM allocation from an invalid authoring definition.
        IF high<low OR high::bigint-low::bigint>100
        THEN RAISE EXCEPTION 'invalid_questionnaire_scale' USING ERRCODE='22023'; END IF;
      END IF;
      IF q ? 'maxLength' AND (jsonb_typeof(q->'maxLength') IS DISTINCT FROM 'number'
        OR NOT coalesce((q->>'maxLength')~'^[1-9][0-9]{0,8}$',false))
      THEN RAISE EXCEPTION 'invalid_questionnaire_length' USING ERRCODE='22023'; END IF;
    END LOOP;
  END LOOP;
  IF cardinality(questions)=0 THEN RAISE EXCEPTION 'empty_questionnaire' USING ERRCODE='22023'; END IF;
END $$;

CREATE FUNCTION public.consultation_manage(
  p_instance uuid, p_id uuid, p_action text, p_revision text DEFAULT NULL,
  p_definition jsonb DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
  c public.consultations%ROWTYPE;
  wanted public.consultations%ROWTYPE;
  current_revision text;
  present boolean;
  patch jsonb;
BEGIN
  IF p_instance IS NULL OR p_id IS NULL OR p_action IS NULL
    OR p_action NOT IN ('get','create','edit','publish','close')
  THEN RAISE EXCEPTION 'invalid_consultation_operation' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.instances i WHERE i.id=p_instance
      AND i.deployment_kind='civic' AND i.subject_kind='collective' AND i.status<>'archived'
      AND i.metadata->>'documentary_only' IS DISTINCT FROM 'true')
  THEN RAISE EXCEPTION 'consultation_instance_unavailable' USING ERRCODE='22023'; END IF;
  IF p_action IN ('create','edit') THEN
    IF jsonb_typeof(p_definition) IS DISTINCT FROM 'object' OR
      (p_definition-ARRAY['slug','title','description','scope','participation','starts_at','ends_at','schema','source_ref']) <> '{}'::jsonb
      OR (p_action='edit' AND p_definition ? 'source_ref')
    THEN RAISE EXCEPTION 'invalid_consultation_definition' USING ERRCODE='22023'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_each(p_definition) e WHERE e.key<>'schema'
      AND jsonb_typeof(e.value) NOT IN ('string','null'))
    THEN RAISE EXCEPTION 'invalid_consultation_definition' USING ERRCODE='22023'; END IF;
  ELSIF p_definition IS NOT NULL THEN
    RAISE EXCEPTION 'invalid_consultation_operation' USING ERRCODE='22023';
  END IF;

  SELECT * INTO c FROM public.consultations WHERE instance_id=p_instance AND id=p_id FOR UPDATE;
  present:=FOUND;
  IF p_action='create' THEN
    IF p_revision IS NOT NULL THEN RAISE EXCEPTION 'invalid_consultation_operation' USING ERRCODE='22023'; END IF;
    -- The stable caller-generated UUID serves as creation retry key.
    -- Defaults are resolved only once. Never overwrite an existing row.
    patch:=jsonb_build_object('id',p_id,'instance_id',p_instance,'status','draft',
      'scope','local','participation','open','starts_at',CASE WHEN present THEN c.starts_at ELSE now() END,
      'created_at',CASE WHEN present THEN c.created_at ELSE now() END,'schema','{"version":1,"sections":[]}'::jsonb)
      || p_definition;
    SELECT * INTO wanted FROM jsonb_populate_record(NULL::public.consultations,patch);
  ELSE
    IF NOT present THEN RETURN NULL; END IF;
    IF p_action='get' THEN
      RETURN to_jsonb(c)||jsonb_build_object('revision',encode(sha256(convert_to(to_jsonb(c)::text,'UTF8')),'hex'));
    END IF;
    current_revision:=encode(sha256(convert_to(to_jsonb(c)::text,'UTF8')),'hex');
    IF p_revision IS DISTINCT FROM current_revision
    THEN RAISE EXCEPTION 'consultation_revision_conflict' USING ERRCODE='40001'; END IF;
    IF p_action='edit' THEN
      IF c.status<>'draft' THEN RAISE EXCEPTION 'published_consultation_immutable' USING ERRCODE='22023'; END IF;
      SELECT * INTO wanted FROM jsonb_populate_record(c,p_definition);
    ELSE
      IF (p_action='publish' AND c.status<>'draft') OR (p_action='close' AND c.status<>'active')
      THEN RAISE EXCEPTION 'invalid_consultation_transition' USING ERRCODE='22023'; END IF;
      IF p_action='publish' THEN
        PERFORM public.consultation_validate_definition(c.schema,c.participation);
        IF c.ends_at IS NOT NULL AND c.ends_at<now()
        THEN RAISE EXCEPTION 'consultation_already_ended' USING ERRCODE='22023'; END IF;
      END IF;
      UPDATE public.consultations SET status=CASE WHEN p_action='publish' THEN 'active' ELSE 'closed' END
        WHERE id=p_id AND instance_id=p_instance RETURNING * INTO c;
      RETURN to_jsonb(c)||jsonb_build_object('revision',encode(sha256(convert_to(to_jsonb(c)::text,'UTF8')),'hex'));
    END IF;
  END IF;
  IF wanted.slug IS NULL OR wanted.slug !~ '^[a-z0-9][a-z0-9-]{0,127}$'
    OR nullif(btrim(wanted.title),'') IS NULL OR wanted.scope IS NULL OR wanted.scope NOT IN ('local','regional','national','custom')
    OR wanted.participation IS NULL OR wanted.participation NOT IN ('open','qualified')
    OR wanted.starts_at IS NULL OR (wanted.ends_at IS NOT NULL AND wanted.ends_at<wanted.starts_at)
    OR jsonb_typeof(wanted.schema) IS DISTINCT FROM 'object' OR jsonb_typeof(wanted.schema->'sections') IS DISTINCT FROM 'array'
    OR jsonb_typeof(wanted.schema->'version') IS DISTINCT FROM 'number'
    OR NOT coalesce((wanted.schema->>'version') ~ '^[1-9][0-9]{0,8}$',false)
  THEN RAISE EXCEPTION 'invalid_consultation_definition' USING ERRCODE='22023'; END IF;
  IF p_action='create' THEN
    INSERT INTO public.consultations(id,instance_id,slug,title,description,scope,participation,status,starts_at,ends_at,schema,source_ref,created_at)
      VALUES(wanted.id,wanted.instance_id,wanted.slug,wanted.title,wanted.description,wanted.scope,wanted.participation,'draft',
        wanted.starts_at,wanted.ends_at,wanted.schema,wanted.source_ref,wanted.created_at)
      ON CONFLICT DO NOTHING;
    SELECT * INTO c FROM public.consultations WHERE instance_id=p_instance AND id=p_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'consultation_creation_conflict' USING ERRCODE='23505'; END IF;
    -- The winning insert supplies implicit timestamps, including concurrent
    -- identical creation attempts. Explicit timestamps still must agree.
    wanted.created_at:=c.created_at;
    IF NOT (p_definition ? 'starts_at') THEN wanted.starts_at:=c.starts_at; END IF;
    wanted.schema_version:=(wanted.schema->>'version')::integer;
    IF to_jsonb(c) IS DISTINCT FROM to_jsonb(wanted)
    THEN RAISE EXCEPTION 'consultation_creation_conflict' USING ERRCODE='23505'; END IF;
  ELSE
    UPDATE public.consultations SET slug=wanted.slug,title=wanted.title,description=wanted.description,
      scope=wanted.scope,participation=wanted.participation,starts_at=wanted.starts_at,ends_at=wanted.ends_at,schema=wanted.schema
      WHERE instance_id=p_instance AND id=p_id RETURNING * INTO c;
  END IF;
  RETURN to_jsonb(c)||jsonb_build_object('revision',encode(sha256(convert_to(to_jsonb(c)::text,'UTF8')),'hex'));
END $$;
REVOKE EXECUTE ON FUNCTION public.consultation_validate_definition(jsonb,text),
  public.consultation_manage(uuid,uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.consultation_validate_definition(jsonb,text),
  public.consultation_manage(uuid,uuid,text,text,jsonb) TO service_role;
