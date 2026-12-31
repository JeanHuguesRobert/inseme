-- #208: restore the historical consultation_imports relation as an explicit
-- aggregate-sharing association, not a second store of responses.
-- No link is inferred from geography, identical slugs, hosting or old config.
CREATE TABLE public.consultation_imports (
  source_instance_id uuid NOT NULL,
  source_consultation_id uuid NOT NULL,
  local_instance_id uuid NOT NULL,
  local_consultation_id uuid NOT NULL,
  schema_version integer NOT NULL,
  status text NOT NULL CHECK(status IN ('active','paused','revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(source_consultation_id,local_consultation_id),
  CHECK(source_instance_id<>local_instance_id),
  FOREIGN KEY(source_instance_id,source_consultation_id,schema_version)
    REFERENCES public.consultations(instance_id,id,schema_version),
  FOREIGN KEY(local_instance_id,local_consultation_id,schema_version)
    REFERENCES public.consultations(instance_id,id,schema_version)
);
ALTER TABLE public.consultation_imports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.consultation_imports FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.consultation_imports TO service_role;

-- Trusted management, invoked only for an explicitly agreed sharing
-- relationship. Both sites retain their own definition and response rows.
CREATE FUNCTION public.consultation_share_aggregates(
  p_source_instance uuid,p_source uuid,p_local_instance uuid,p_local uuid,p_status text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
  src public.consultations%ROWTYPE;
  loc public.consultations%ROWTYPE;
  link public.consultation_imports%ROWTYPE;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('active','paused','revoked')
    OR p_source_instance IS NULL OR p_local_instance IS NULL OR p_source_instance=p_local_instance
  THEN RAISE EXCEPTION 'invalid_consultation_share' USING ERRCODE='22023'; END IF;
  SELECT * INTO link FROM public.consultation_imports WHERE source_instance_id=p_source_instance
    AND source_consultation_id=p_source AND local_instance_id=p_local_instance AND local_consultation_id=p_local;
  IF p_status<>'active' THEN
    IF NOT FOUND THEN RETURN NULL; END IF;
    UPDATE public.consultation_imports SET status=p_status,changed_at=now()
      WHERE source_consultation_id=p_source AND local_consultation_id=p_local AND status IS DISTINCT FROM p_status;
  ELSE
    SELECT * INTO src FROM public.consultations WHERE instance_id=p_source_instance AND id=p_source
      AND status IN ('active','closed') FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'consultation_share_source_unavailable' USING ERRCODE='22023'; END IF;
    SELECT * INTO loc FROM public.consultations WHERE instance_id=p_local_instance AND id=p_local
      AND status IN ('active','closed') FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'consultation_share_local_unavailable' USING ERRCODE='22023'; END IF;
    IF src.schema IS DISTINCT FROM loc.schema OR src.participation IS DISTINCT FROM loc.participation
    THEN RAISE EXCEPTION 'consultation_share_incompatible' USING ERRCODE='22023'; END IF;
    INSERT INTO public.consultation_imports(source_instance_id,source_consultation_id,
      local_instance_id,local_consultation_id,schema_version,status)
      VALUES(p_source_instance,p_source,p_local_instance,p_local,src.schema_version,'active')
      ON CONFLICT(source_consultation_id,local_consultation_id) DO UPDATE SET status='active',changed_at=now()
        WHERE consultation_imports.status<>'active';
  END IF;
  SELECT * INTO link FROM public.consultation_imports WHERE source_instance_id=p_source_instance
    AND source_consultation_id=p_source AND local_instance_id=p_local_instance AND local_consultation_id=p_local;
  RETURN to_jsonb(link);
END $$;

-- The existing scoped result RPC remains the only source of question
-- distributions. Recombine histograms, not averages, and count each source
-- questionnaire once. Never transport raw answers, contact or account IDs.
CREATE FUNCTION public.consultation_federated_results(p_instance uuid,p_consultation uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  WITH root AS (
    SELECT * FROM public.consultations
    WHERE instance_id=p_instance AND id=p_consultation AND status IN ('active','closed')
  ), local_members AS (
    SELECT c.* FROM root r
    JOIN public.consultation_imports l ON l.source_instance_id=r.instance_id AND l.source_consultation_id=r.id AND l.status='active'
    JOIN public.consultations c ON c.instance_id=l.local_instance_id AND c.id=l.local_consultation_id
      AND c.schema_version=l.schema_version AND c.status IN ('active','closed')
      AND c.schema=r.schema AND c.participation=r.participation
  ), members AS (
    SELECT * FROM root WHERE EXISTS(SELECT 1 FROM local_members)
    UNION ALL SELECT * FROM local_members
  ), stats AS (
    SELECT m.id,m.instance_id,m.scope,m.title,i.display_name,
      public.consultation_scoped_results(m.instance_id,m.id) AS result
    FROM members m JOIN public.instances i ON i.id=m.instance_id
  ), counts AS (
    SELECT f.key AS field,v.key AS value,(f.value->>'_isNumeric')::boolean AS numeric,
      sum((v.value#>>'{}')::bigint) AS n
    FROM stats s CROSS JOIN LATERAL jsonb_each(s.result->'byField') f
      CROSS JOIN LATERAL jsonb_each(f.value->'values') v
    GROUP BY f.key,v.key,(f.value->>'_isNumeric')::boolean
  ), fields AS (
    SELECT field,jsonb_build_object('values',jsonb_object_agg(value,n),'_isNumeric',numeric)
      || CASE WHEN numeric THEN jsonb_build_object(
        '_sum',sum(CASE WHEN numeric THEN value::numeric*n END),
        '_count',sum(n),
        '_min',min(CASE WHEN numeric THEN value::numeric END),
        '_max',max(CASE WHEN numeric THEN value::numeric END),
        '_average',sum(CASE WHEN numeric THEN value::numeric*n END)/sum(n))
        ELSE '{}'::jsonb END AS summary
    FROM counts GROUP BY field,numeric
  )
  SELECT jsonb_build_object(
    'source_instance_id',p_instance,'source_consultation_id',p_consultation,
    'totalResponses',(SELECT sum((result->>'totalResponses')::bigint) FROM stats),
    'completeResponses',(SELECT sum((result->>'completeResponses')::bigint) FROM stats),
    'anonymousResponses',(SELECT sum((result->>'anonymousResponses')::bigint) FROM stats),
    'byField',coalesce((SELECT jsonb_object_agg(field,summary) FROM fields),'{}'::jsonb),
    'sources',(SELECT jsonb_agg(jsonb_build_object('instance_id',instance_id,'consultation_id',id,
      'display_name',display_name,'scope',scope,'title',title,'results',result)
      ORDER BY (id=p_consultation) DESC,display_name,id) FROM stats)
  ) WHERE EXISTS(SELECT 1 FROM local_members)
$$;
REVOKE EXECUTE ON FUNCTION public.consultation_share_aggregates(uuid,uuid,uuid,uuid,text),
  public.consultation_federated_results(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.consultation_share_aggregates(uuid,uuid,uuid,uuid,text),
  public.consultation_federated_results(uuid,uuid) TO service_role;
