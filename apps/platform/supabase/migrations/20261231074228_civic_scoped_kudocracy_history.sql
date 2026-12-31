-- Inseme #201 / #59: restore the relational Kudocracy substrate for historical
-- Survey facts first. No live import, authorization, re-opening or COP receipt.
-- Historical author/user references are preserved source identifiers, not
-- foreign keys into John's technical account directory or new memberships.
CREATE TABLE public.tags (
  id uuid PRIMARY KEY,
  instance_id uuid NOT NULL REFERENCES public.instances(id),
  name text NOT NULL,
  description text,
  created_at timestamptz,
  updated_at timestamptz NOT NULL,
  metadata jsonb NOT NULL,
  source_ref text NOT NULL,
  UNIQUE (instance_id, id),
  UNIQUE (instance_id, name),
  UNIQUE (instance_id, source_ref)
);
CREATE TABLE public.propositions (
  id uuid PRIMARY KEY,
  instance_id uuid NOT NULL REFERENCES public.instances(id),
  title text NOT NULL,
  description text NOT NULL,
  author_id uuid,
  status text CHECK (status IN ('active', 'closed', 'draft')),
  created_at timestamptz,
  updated_at timestamptz,
  metadata jsonb NOT NULL,
  source_ref text NOT NULL,
  UNIQUE (instance_id, id),
  UNIQUE (instance_id, source_ref)
);
CREATE TABLE public.proposition_tags (
  instance_id uuid NOT NULL,
  proposition_id uuid NOT NULL,
  tag_id uuid NOT NULL,
  source_ref text NOT NULL,
  PRIMARY KEY (instance_id, proposition_id, tag_id),
  UNIQUE (instance_id, source_ref),
  FOREIGN KEY (instance_id, proposition_id) REFERENCES public.propositions(instance_id, id),
  FOREIGN KEY (instance_id, tag_id) REFERENCES public.tags(instance_id, id)
);
CREATE TABLE public.votes (
  id uuid PRIMARY KEY,
  instance_id uuid NOT NULL,
  user_id uuid NOT NULL,
  proposition_id uuid NOT NULL,
  vote_value text CHECK (vote_value IN ('approve', 'disapprove', 'neutral', 'blank', 'false_choice')),
  created_at timestamptz,
  updated_at timestamptz,
  metadata jsonb,
  source_ref text NOT NULL,
  UNIQUE (instance_id, user_id, proposition_id),
  UNIQUE (instance_id, source_ref),
  FOREIGN KEY (instance_id, proposition_id) REFERENCES public.propositions(instance_id, id)
);
CREATE TABLE public.delegations (
  id uuid PRIMARY KEY,
  instance_id uuid NOT NULL,
  delegator_id uuid NOT NULL,
  delegate_id uuid NOT NULL,
  tag_id uuid NOT NULL,
  created_at timestamptz,
  updated_at timestamptz NOT NULL,
  metadata jsonb NOT NULL,
  source_ref text NOT NULL,
  CHECK (delegator_id <> delegate_id),
  UNIQUE (instance_id, delegator_id, tag_id),
  UNIQUE (instance_id, source_ref),
  FOREIGN KEY (instance_id, tag_id) REFERENCES public.tags(instance_id, id)
);

-- No direct Data API access to historical identities, metadata or mutations.
-- The import role is the trusted service, not an ordinary civic participant.
ALTER TABLE public.tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.propositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposition_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delegations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tags, public.propositions, public.proposition_tags, public.votes, public.delegations
  FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.tags, public.propositions, public.proposition_tags, public.votes, public.delegations
  TO service_role;

-- All five source tables in one transaction. The exact legacy shape is
-- checked against the typed row; source_ref is computed, not caller supplied.
-- An exact replay is a no-op; a changed row or a collision fails the entire
-- batch. The caller must resolve provenance and destination before invoking.
CREATE FUNCTION public.kudocracy_import_survey(p_instance uuid, p_source text, p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  tbl text;
  item jsonb;
  candidate jsonb;
  actual jsonb;
  ref text;
  identity text;
  result jsonb := '{}'::jsonb;
  n integer;
  seen text[];
BEGIN
  IF p_instance IS NULL OR p_source IS NULL OR btrim(p_source) = ''
     OR jsonb_typeof(p_rows) IS DISTINCT FROM 'object'
     OR (SELECT count(*) FROM jsonb_object_keys(p_rows)) <> 5 THEN
    RAISE EXCEPTION 'invalid_kudocracy_batch' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.instances
    WHERE id = p_instance AND deployment_kind = 'civic' AND subject_kind = 'collective'
      AND status <> 'archived' AND metadata->>'documentary_only' IS DISTINCT FROM 'true';
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown_kudocracy_instance' USING ERRCODE = '22023'; END IF;

  FOREACH tbl IN ARRAY ARRAY['tags','propositions','proposition_tags','votes','delegations'] LOOP
    IF jsonb_typeof(p_rows->tbl) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'invalid_kudocracy_batch' USING ERRCODE = '22023';
    END IF;
    n := 0;
    seen := ARRAY[]::text[];
    FOR item IN SELECT value FROM jsonb_array_elements(p_rows->tbl) LOOP
      IF jsonb_typeof(item) <> 'object' OR item ? 'instance_id' OR item ? 'source_ref' THEN
        RAISE EXCEPTION 'invalid_kudocracy_source_row' USING ERRCODE = '22023';
      END IF;
      identity := CASE WHEN tbl = 'proposition_tags'
        THEN (item->>'proposition_id') || '/' || (item->>'tag_id')
        ELSE item->>'id' END;
      IF identity IS NULL THEN RAISE EXCEPTION 'missing_kudocracy_source_identity' USING ERRCODE = '22023'; END IF;
      IF identity = ANY(seen) THEN
        RAISE EXCEPTION 'duplicate_kudocracy_source_identity' USING ERRCODE = '22023';
      END IF;
      seen := array_append(seen, identity);
      ref := p_source || '/' || tbl || '/' || identity;
      -- Table names come only from the fixed list above. Conversion is done
      -- by PostgreSQL, including nullable historical values and timestamps.
      EXECUTE format('SELECT to_jsonb(r) FROM jsonb_populate_record(NULL::public.%I, $1) r', tbl)
        INTO candidate USING item || jsonb_build_object('instance_id', p_instance, 'source_ref', ref);
      IF (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(item) k)
         IS DISTINCT FROM
         (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(candidate - 'instance_id' - 'source_ref') k) THEN
        RAISE EXCEPTION 'invalid_kudocracy_source_columns' USING ERRCODE = '22023';
      END IF;
      EXECUTE format('INSERT INTO public.%I SELECT * FROM jsonb_populate_record(NULL::public.%I, $1) ON CONFLICT DO NOTHING', tbl, tbl)
        USING candidate;
      EXECUTE format('SELECT to_jsonb(r) FROM public.%I r WHERE instance_id = $1 AND source_ref = $2', tbl)
        INTO actual USING p_instance, ref;
      IF actual IS DISTINCT FROM candidate THEN
        RAISE EXCEPTION 'kudocracy_source_conflict' USING ERRCODE = '23505';
      END IF;
      n := n + 1;
    END LOOP;
    result := result || jsonb_build_object(tbl, n);
  END LOOP;
  RETURN result;
END $$;

-- Historical direct rows only. A non-existent/wrong-instance proposal is not
-- a zero tally. Delegations are intentionally not evaluated: the old schema
-- contains neither qualified voters nor an authoritative delegation policy.
-- No identity, arbitrary metadata or private profile is returned.
CREATE FUNCTION public.kudocracy_scoped_tally(p_instance uuid, p_proposition uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'instance_id', p.instance_id, 'proposition_id', p.id,
    'basis', 'historical_direct_rows', 'authoritative', false,
    'delegation_status', 'not_evaluated',
    'approve', count(v.id) FILTER (WHERE v.vote_value = 'approve'),
    'disapprove', count(v.id) FILTER (WHERE v.vote_value = 'disapprove'),
    'blank', count(v.id) FILTER (WHERE v.vote_value IN ('neutral','blank') OR v.vote_value IS NULL),
    'falseChoice', count(v.id) FILTER (WHERE v.vote_value = 'false_choice'),
    'directCount', count(v.id))
  FROM public.propositions p
  LEFT JOIN public.votes v ON v.instance_id = p.instance_id AND v.proposition_id = p.id
  WHERE p.instance_id = p_instance AND p.id = p_proposition
  GROUP BY p.instance_id, p.id
$$;
REVOKE ALL ON FUNCTION public.kudocracy_import_survey(uuid,text,jsonb),
  public.kudocracy_scoped_tally(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kudocracy_import_survey(uuid,text,jsonb),
  public.kudocracy_scoped_tally(uuid,uuid) TO service_role;
COMMENT ON FUNCTION public.kudocracy_import_survey(uuid,text,jsonb) IS
  'Atomic import of legacy facts; returned counts are observations, not COP receipts or authority to publish.';
