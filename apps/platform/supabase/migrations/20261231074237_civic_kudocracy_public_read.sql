-- #201: the old Survey SELECT policy exposed active propositions.
-- Preserve this visibility, not an implicit reopening of historical voting.
-- The hosting adapter supplies the verified instance. Raw metadata and
-- account records remain separate; this is a projection, not a second store.
CREATE FUNCTION public.kudocracy_public_propositions(p_instance uuid, p_proposition uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', p.id, 'instance_id', p.instance_id,
      'title', p.title, 'description', p.description,
      'historical_status', p.status, 'created_at', p.created_at,
      'source_ref', p.source_ref,
      'tags', coalesce((SELECT jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name)
        ORDER BY t.name, t.id)
        FROM public.proposition_tags pt JOIN public.tags t
          ON t.instance_id = pt.instance_id AND t.id = pt.tag_id
        WHERE pt.instance_id = p.instance_id AND pt.proposition_id = p.id), '[]'::jsonb),
      'tally', public.kudocracy_scoped_tally(p.instance_id, p.id)
    ) ORDER BY p.created_at DESC NULLS LAST, p.id), '[]'::jsonb)
  FROM public.propositions p
  WHERE p.instance_id = p_instance AND p.status = 'active'
    AND (p_proposition IS NULL OR p.id = p_proposition)
$$;
REVOKE ALL ON FUNCTION public.kudocracy_public_propositions(uuid,uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kudocracy_public_propositions(uuid,uuid) TO service_role;
