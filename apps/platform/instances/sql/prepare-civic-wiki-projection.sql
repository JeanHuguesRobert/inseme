-- #32: candidate, intentionally not a production migration.
-- Packet-backed projection: Git repository + page commit retain full source
-- and provenance; the SQL projection is disposable and never a write source.
-- No public Data API grant. Origin-scoped server reads can be wired separately.
CREATE TABLE public.wiki_projection_heads (
  instance_id uuid PRIMARY KEY REFERENCES public.instances(id),
  repository_head text CHECK (repository_head ~ '^[0-9a-f]{40}$')
);
CREATE TABLE public.wiki_pages (
  instance_id uuid NOT NULL REFERENCES public.instances(id),
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9-]*$'),
  title text NOT NULL CHECK (btrim(title) <> ''),
  content text NOT NULL,
  git_repository text NOT NULL,
  git_path text NOT NULL,
  git_head_sha text NOT NULL CHECK (git_head_sha ~ '^[0-9a-f]{40}$'),
  content_sha256 text NOT NULL CHECK (content_sha256 = encode(sha256(convert_to(content,'UTF8')),'hex')),
  projection_status text NOT NULL CHECK (projection_status = 'projected'),
  subject_ref text NOT NULL,
  author_name text NOT NULL,
  act_ref text NOT NULL,
  membership_ref text,
  attribution_basis text,
  PRIMARY KEY (instance_id, slug),
  CHECK (git_repository = instance_id::text AND git_path = 'pages/' || slug || '.md')
);
ALTER TABLE public.wiki_projection_heads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wiki_pages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.wiki_projection_heads, public.wiki_pages FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.wiki_projection_heads TO service_role;
GRANT SELECT, INSERT, DELETE ON public.wiki_pages TO service_role;

-- The trusted Wiki adapter validates Git ancestry. CAS prevents an older
-- reconstruction from replacing a newer snapshot after a concurrent write.
-- A malformed page or a conflict aborts the entire replacement.
CREATE FUNCTION public.wiki_replace_projection(
  p_instance uuid, p_expected text, p_head text, p_rows jsonb
) RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  observed text;
  inserted integer;
BEGIN
  IF p_instance IS NULL OR jsonb_typeof(p_rows) IS DISTINCT FROM 'array'
    OR (p_head IS NOT NULL AND p_head !~ '^[0-9a-f]{40}$')
    OR (p_head IS NULL AND (p_expected IS NOT NULL OR jsonb_array_length(p_rows) <> 0)) THEN
    RAISE EXCEPTION 'invalid_wiki_projection';
  END IF;
  INSERT INTO public.wiki_projection_heads(instance_id) VALUES(p_instance)
    ON CONFLICT DO NOTHING;
  SELECT repository_head INTO STRICT observed FROM public.wiki_projection_heads
    WHERE instance_id = p_instance FOR UPDATE;
  IF observed IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'wiki_projection_conflict' USING ERRCODE = '40001';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_rows) r
    WHERE r->>'instance_id' IS DISTINCT FROM p_instance::text) THEN
    RAISE EXCEPTION 'wiki_projection_wrong_instance';
  END IF;
  DELETE FROM public.wiki_pages WHERE instance_id = p_instance;
  INSERT INTO public.wiki_pages SELECT * FROM jsonb_populate_recordset(NULL::public.wiki_pages, p_rows);
  GET DIAGNOSTICS inserted = ROW_COUNT;
  UPDATE public.wiki_projection_heads SET repository_head = p_head WHERE instance_id = p_instance;
  RETURN inserted;
END $$;
REVOKE ALL ON FUNCTION public.wiki_replace_projection(uuid,text,text,jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.wiki_replace_projection(uuid,text,text,jsonb) TO service_role;
