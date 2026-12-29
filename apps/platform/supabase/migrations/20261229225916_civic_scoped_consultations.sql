-- #208 / #59: Survey questionnaire/response model in a shared host.
-- No data import, publication or reopening. The civic server resolves the
-- instance from its verified origin and validates the questionnaire before
-- invoking this service-only storage contract.
CREATE TABLE public.consultations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id uuid NOT NULL REFERENCES public.instances(id),
  slug text NOT NULL CHECK (slug <> ''),
  title text NOT NULL,
  description text,
  scope text NOT NULL DEFAULT 'local' CHECK (scope IN ('local', 'regional', 'national', 'custom')),
  participation text NOT NULL DEFAULT 'open' CHECK (participation IN ('open', 'qualified')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'closed', 'archived')),
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz CHECK (ends_at IS NULL OR ends_at >= starts_at),
  schema jsonb NOT NULL CHECK ((jsonb_typeof(schema) = 'object'
    AND jsonb_typeof(schema->'sections') = 'array'
    AND (schema->>'version')::integer > 0) IS TRUE),
  schema_version integer GENERATED ALWAYS AS ((schema->>'version')::integer) STORED NOT NULL,
  source_ref text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (instance_id, slug),
  UNIQUE (instance_id, id, schema_version)
);

CREATE TABLE public.consultation_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id uuid NOT NULL,
  consultation_id uuid NOT NULL,
  schema_version integer NOT NULL,
  user_id uuid,
  session_hash bytea,
  responses jsonb NOT NULL CHECK (jsonb_typeof(responses) = 'object'),
  is_complete boolean NOT NULL DEFAULT true,
  source text NOT NULL DEFAULT 'web',
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((user_id IS NULL) <> (session_hash IS NULL)),
  FOREIGN KEY (instance_id, consultation_id, schema_version)
    REFERENCES public.consultations(instance_id, id, schema_version)
);
CREATE UNIQUE INDEX consultation_responses_open_once
  ON public.consultation_responses(instance_id, consultation_id, session_hash)
  WHERE session_hash IS NOT NULL;
CREATE UNIQUE INDEX consultation_responses_account_once
  ON public.consultation_responses(instance_id, consultation_id, user_id)
  WHERE user_id IS NOT NULL;

-- The original JSON is preserved; a published version cannot be silently
-- replaced or transferred to another collective.
CREATE FUNCTION public.consultation_preserve_published_schema()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.status <> 'draft' AND
    (OLD.schema IS DISTINCT FROM NEW.schema OR
     OLD.instance_id IS DISTINCT FROM NEW.instance_id OR
     OLD.slug IS DISTINCT FROM NEW.slug OR OLD.scope IS DISTINCT FROM NEW.scope OR
     OLD.participation IS DISTINCT FROM NEW.participation OR NEW.status = 'draft') THEN
    RAISE EXCEPTION 'published_consultation_immutable' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER consultation_preserve_published_schema
BEFORE UPDATE ON public.consultations FOR EACH ROW
EXECUTE FUNCTION public.consultation_preserve_published_schema();

ALTER TABLE public.consultations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consultation_responses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.consultations, public.consultation_responses FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.consultations TO service_role;
GRANT SELECT, INSERT ON public.consultation_responses TO service_role;

CREATE FUNCTION public.consultation_scoped_get(p_instance uuid, p_slug text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT to_jsonb(c) || jsonb_build_object('response_count',
    (SELECT count(*) FROM public.consultation_responses r
     WHERE r.instance_id = c.instance_id AND r.consultation_id = c.id AND r.is_complete))
  FROM public.consultations c
  WHERE c.instance_id = p_instance AND c.slug = p_slug AND c.status IN ('active', 'closed')
$$;

-- An opaque random UUID per questionnaire is a retry/receipt capability, not
-- a civil identity or proof of one-person-one-vote. Only its hash is stored.
CREATE FUNCTION public.consultation_open_submit(
  p_instance uuid, p_consultation uuid, p_version integer, p_session uuid, p_responses jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  c public.consultations%ROWTYPE;
  r public.consultation_responses%ROWTYPE;
  token_hash bytea;
BEGIN
  IF p_session IS NULL OR p_responses IS NULL OR jsonb_typeof(p_responses) <> 'object' THEN
    RAISE EXCEPTION 'invalid_response' USING ERRCODE = '22023';
  END IF;
  token_hash := sha256(convert_to(p_session::text, 'UTF8'));
  SELECT * INTO c FROM public.consultations
    WHERE instance_id = p_instance AND id = p_consultation AND schema_version = p_version
    FOR SHARE;
  IF NOT FOUND OR c.participation <> 'open' THEN
    RAISE EXCEPTION 'consultation_not_available' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM public.consultation_responses
    WHERE instance_id = p_instance AND consultation_id = p_consultation AND session_hash = token_hash;
  IF FOUND THEN
    IF r.responses IS DISTINCT FROM p_responses THEN
      RAISE EXCEPTION 'response_conflict' USING ERRCODE = '23505';
    END IF;
    RETURN r.id;
  END IF;
  IF c.status <> 'active' OR c.starts_at > now() OR (c.ends_at IS NOT NULL AND c.ends_at < now()) THEN
    RAISE EXCEPTION 'consultation_not_open' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.consultation_responses
    (instance_id, consultation_id, schema_version, session_hash, responses)
  VALUES (p_instance, p_consultation, p_version, token_hash, p_responses)
  ON CONFLICT (instance_id, consultation_id, session_hash) WHERE session_hash IS NOT NULL
    DO NOTHING
  RETURNING * INTO r;
  IF NOT FOUND THEN
    SELECT * INTO STRICT r FROM public.consultation_responses
      WHERE instance_id = p_instance AND consultation_id = p_consultation AND session_hash = token_hash;
    IF r.responses IS DISTINCT FROM p_responses THEN
      RAISE EXCEPTION 'response_conflict' USING ERRCODE = '23505';
    END IF;
  END IF;
  RETURN r.id;
END $$;

CREATE FUNCTION public.consultation_open_response(
  p_instance uuid, p_consultation uuid, p_session uuid
) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT jsonb_build_object('id', r.id, 'schema_version', r.schema_version,
    'responses', r.responses, 'completed_at', r.completed_at)
  FROM public.consultation_responses r
  WHERE r.instance_id = p_instance AND r.consultation_id = p_consultation
    AND r.session_hash = sha256(convert_to(p_session::text, 'UTF8'))
$$;

-- Publish only schema-declared closed choices and scales, not arbitrary
-- respondent text or identifying data. Derive counts from persisted rows.
CREATE FUNCTION public.consultation_scoped_results(p_instance uuid, p_consultation uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  WITH c AS (
    SELECT * FROM public.consultations
    WHERE instance_id = p_instance AND id = p_consultation AND status IN ('active', 'closed')
  ), r AS (
    SELECT r.* FROM public.consultation_responses r JOIN c
      ON r.instance_id = c.instance_id AND r.consultation_id = c.id
    WHERE r.is_complete
  ), questions AS (
    SELECT q->>'id' AS field, q
    FROM c, LATERAL jsonb_array_elements(c.schema->'sections') s,
      LATERAL jsonb_array_elements(s->'questions') q
    WHERE q->>'type' IN ('radio', 'select', 'checkbox', 'scale')
  ), allowed AS (
    SELECT DISTINCT r.id, field,
      CASE WHEN q->>'type' = 'scale' AND v.value ~ '^-?[0-9]{1,9}$'
        THEN v.value::integer::text ELSE v.value END AS value,
      q->>'type' AS kind
    FROM r CROSS JOIN questions
    CROSS JOIN LATERAL jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(r.responses->field) = 'array' THEN r.responses->field
           ELSE jsonb_build_array(r.responses->field) END
    ) v(value)
    WHERE CASE WHEN q->>'type' = 'scale' THEN
      CASE WHEN v.value ~ '^-?[0-9]{1,9}$' THEN
        v.value::integer BETWEEN coalesce((q->>'min')::integer, 1)
          AND coalesce((q->>'max')::integer, 5)
      ELSE false END
    ELSE coalesce(q->'options' ? v.value, false) END
  ), counts AS (
    SELECT field, value, kind, count(*) AS n FROM allowed GROUP BY field, value, kind
  ), fields AS (
    SELECT field, jsonb_build_object('values', jsonb_object_agg(value, n),
      '_isNumeric', kind = 'scale') ||
      CASE WHEN kind = 'scale' THEN jsonb_build_object(
        '_sum', sum(CASE WHEN kind = 'scale' THEN value::numeric * n END),
        '_count', sum(n),
        '_min', min(CASE WHEN kind = 'scale' THEN value::numeric END),
        '_max', max(CASE WHEN kind = 'scale' THEN value::numeric END),
        '_average', sum(CASE WHEN kind = 'scale' THEN value::numeric * n END) / sum(n))
      ELSE '{}'::jsonb END AS summary
    FROM counts GROUP BY field, kind
  )
  SELECT jsonb_build_object(
    'totalResponses', (SELECT count(*) FROM r),
    'completeResponses', (SELECT count(*) FROM r),
    'anonymousResponses', (SELECT count(*) FROM r WHERE user_id IS NULL),
    'byField', coalesce((SELECT jsonb_object_agg(field, summary) FROM fields), '{}'::jsonb)
  ) FROM c
$$;

REVOKE EXECUTE ON FUNCTION public.consultation_preserve_published_schema() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.consultation_scoped_get(uuid,text),
  public.consultation_open_submit(uuid,uuid,integer,uuid,jsonb),
  public.consultation_open_response(uuid,uuid,uuid),
  public.consultation_scoped_results(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consultation_scoped_get(uuid,text),
  public.consultation_open_submit(uuid,uuid,integer,uuid,jsonb),
  public.consultation_open_response(uuid,uuid,uuid),
  public.consultation_scoped_results(uuid,uuid) TO service_role;
