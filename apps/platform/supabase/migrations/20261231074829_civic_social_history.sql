-- #207: historical social objects use the same groups/posts/group_members
-- as Tasks. Source identity is evidence, not a new account or membership.
ALTER TABLE public.groups ALTER COLUMN created_by DROP NOT NULL,
  ADD COLUMN source_ref text UNIQUE, ADD COLUMN source_row jsonb,
  ADD CHECK (created_by IS NOT NULL OR source_ref IS NOT NULL);
ALTER TABLE public.posts ALTER COLUMN author_id DROP NOT NULL,
  ADD COLUMN source_ref text UNIQUE, ADD COLUMN source_row jsonb,
  ADD CHECK (author_id IS NOT NULL OR source_ref IS NOT NULL),
  ADD UNIQUE(instance_id,id);
ALTER TABLE public.group_members DROP CONSTRAINT group_members_pkey,
  ALTER COLUMN user_id DROP NOT NULL,
  ADD UNIQUE (group_id,user_id),
  ADD COLUMN source_ref text UNIQUE, ADD COLUMN source_row jsonb,
  ADD COLUMN created_at timestamptz, ADD COLUMN updated_at timestamptz,
  ADD CHECK (user_id IS NOT NULL OR source_ref IS NOT NULL);

CREATE TABLE public.comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id uuid NOT NULL REFERENCES public.instances(id),
  post_id uuid NOT NULL,
  user_id uuid REFERENCES public.users(id),
  content text NOT NULL,
  created_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}',
  source_ref text UNIQUE, source_row jsonb,
  CHECK (user_id IS NOT NULL OR source_ref IS NOT NULL),
  UNIQUE(instance_id,id),
  FOREIGN KEY(instance_id,post_id) REFERENCES public.posts(instance_id,id)
);
CREATE TABLE public.reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id uuid NOT NULL REFERENCES public.instances(id),
  user_id uuid REFERENCES public.users(id),
  target_type text NOT NULL CHECK(target_type IN ('post','comment')),
  target_id uuid NOT NULL,
  emoji text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz,
  source_ref text UNIQUE, source_row jsonb,
  CHECK (user_id IS NOT NULL OR source_ref IS NOT NULL),
  post_id uuid GENERATED ALWAYS AS (CASE WHEN target_type='post' THEN target_id END) STORED,
  comment_id uuid GENERATED ALWAYS AS (CASE WHEN target_type='comment' THEN target_id END) STORED,
  FOREIGN KEY(instance_id,post_id) REFERENCES public.posts(instance_id,id),
  FOREIGN KEY(instance_id,comment_id) REFERENCES public.comments(instance_id,id)
);
CREATE TABLE public.content_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id uuid NOT NULL REFERENCES public.instances(id),
  user_id uuid REFERENCES public.users(id),
  content_type text NOT NULL CHECK(content_type IN ('post','group')),
  content_id uuid NOT NULL,
  created_at timestamptz,
  source_ref text UNIQUE, source_row jsonb,
  CHECK (user_id IS NOT NULL OR source_ref IS NOT NULL),
  post_id uuid GENERATED ALWAYS AS (CASE WHEN content_type='post' THEN content_id END) STORED,
  group_id uuid GENERATED ALWAYS AS (CASE WHEN content_type='group' THEN content_id END) STORED,
  FOREIGN KEY(instance_id,post_id) REFERENCES public.posts(instance_id,id),
  FOREIGN KEY(instance_id,group_id) REFERENCES public.groups(instance_id,id)
);
ALTER TABLE public.comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.content_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.comments,public.reactions,public.content_subscriptions
  FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.comments,public.reactions,public.content_subscriptions TO service_role;
GRANT SELECT(id,instance_id,post_id,content,created_at,metadata) ON public.comments TO anon,authenticated;
GRANT SELECT(id,instance_id,target_type,target_id,emoji,created_at) ON public.reactions TO anon,authenticated;

-- General public social reads; retain Tasks' specialized parent constraint.
CREATE POLICY groups_public_social_read ON public.groups FOR SELECT TO anon,authenticated
  USING (visibility='public' AND metadata->>'isDeleted' IS DISTINCT FROM 'true');
CREATE POLICY posts_public_social_read ON public.posts FOR SELECT TO anon,authenticated
  USING (visibility='public' AND metadata->>'type' IS DISTINCT FROM 'task'
    AND metadata->>'isDeleted' IS DISTINCT FROM 'true'
    AND (group_id IS NULL OR EXISTS (SELECT 1 FROM public.groups g
      WHERE g.instance_id=posts.instance_id AND g.id=posts.group_id
        AND g.visibility='public' AND g.metadata->>'isDeleted' IS DISTINCT FROM 'true')));
CREATE POLICY comments_public_social_read ON public.comments FOR SELECT TO anon,authenticated
  USING (metadata->>'isDeleted' IS DISTINCT FROM 'true' AND EXISTS (
    SELECT 1 FROM public.posts p WHERE p.instance_id=comments.instance_id AND p.id=comments.post_id));
CREATE POLICY reactions_public_social_read ON public.reactions FOR SELECT TO anon,authenticated
  USING ((target_type='post' AND EXISTS (SELECT 1 FROM public.posts p
      WHERE p.instance_id=reactions.instance_id AND p.id=reactions.target_id))
    OR (target_type='comment' AND EXISTS (SELECT 1 FROM public.comments c
      WHERE c.instance_id=reactions.instance_id AND c.id=reactions.target_id)));

-- Import source rows, not asserted present-day memberships. Scope and
-- publication of roots are explicit; parent foreign keys enforce continuity.
-- Original rows remain intact in restricted columns. Exact replay is a no-op;
-- conflicts never overwrite later edits.
CREATE FUNCTION public.civic_social_import(p_instance uuid,p_source text,p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
  tbl text; item jsonb; src jsonb; ref text; identity text; actual jsonb;
  actual_scope uuid; n integer; result jsonb:='{}'; seen text[];
  pub text; meta jsonb; grp uuid;
BEGIN
  IF p_source IS NULL OR btrim(p_source)='' OR jsonb_typeof(p_rows) IS DISTINCT FROM 'object'
    OR (SELECT count(*) FROM jsonb_object_keys(p_rows))<>6 THEN
    RAISE EXCEPTION 'invalid_social_batch' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM public.instances WHERE id=p_instance AND deployment_kind='civic'
    AND subject_kind='collective' AND status<>'archived'
    AND metadata->>'documentary_only' IS DISTINCT FROM 'true';
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown_social_instance' USING ERRCODE='22023'; END IF;
  FOREACH tbl IN ARRAY ARRAY['groups','posts','group_members','comments','reactions','content_subscriptions'] LOOP
    IF jsonb_typeof(p_rows->tbl) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'invalid_social_batch' USING ERRCODE='22023';
    END IF;
    n:=0; seen:=ARRAY[]::text[];
    FOR item IN SELECT value FROM jsonb_array_elements(p_rows->tbl) LOOP
      src:=item->'source';
      IF jsonb_typeof(src) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'invalid_social_source' USING ERRCODE='22023';
      END IF;
      identity:=CASE WHEN tbl='group_members' THEN (src->>'group_id')||'/'||(src->>'user_id')
        ELSE src->>'id' END;
      IF identity IS NULL OR identity=ANY(seen) THEN
        RAISE EXCEPTION 'duplicate_or_missing_social_identity' USING ERRCODE='22023';
      END IF;
      seen:=array_append(seen,identity);
      ref:=p_source||'/'||tbl||'/'||identity;
      SELECT NULL::jsonb,NULL::uuid INTO actual,actual_scope;
      EXECUTE format('SELECT source_row,instance_id FROM public.%I WHERE source_ref=$1',tbl)
        INTO actual,actual_scope USING ref;
      IF actual IS NOT NULL THEN
        IF actual IS DISTINCT FROM src OR actual_scope IS DISTINCT FROM p_instance THEN
          RAISE EXCEPTION 'social_source_conflict' USING ERRCODE='23505';
        END IF;
        n:=n+1; CONTINUE;
      END IF;
      pub:=item->>'visibility';
      meta:=coalesce(nullif(src->'metadata','null'::jsonb),'{}'::jsonb);
      IF tbl IN ('groups','posts') AND (pub IS NULL OR pub NOT IN ('public','private')) THEN
        RAISE EXCEPTION 'social_visibility_required' USING ERRCODE='22023';
      END IF;
      IF tbl='groups' THEN
        IF meta->>'groupType'='mission' AND NOT meta ? 'type' THEN
          meta:=meta||'{"type":"mission"}'::jsonb;
        END IF;
        INSERT INTO public.groups(id,instance_id,name,description,created_at,updated_at,metadata,visibility,source_ref,source_row)
          VALUES((src->>'id')::uuid,p_instance,src->>'name',src->>'description',(src->>'created_at')::timestamptz,
            (src->>'updated_at')::timestamptz,meta,pub,ref,src);
      ELSIF tbl='posts' THEN
        grp:=(meta->>'groupId')::uuid;
        IF grp IS NOT NULL AND pub='public' AND NOT EXISTS (SELECT 1 FROM public.groups g
          WHERE g.id=grp AND g.instance_id=p_instance AND g.visibility='public') THEN
          RAISE EXCEPTION 'social_parent_not_public' USING ERRCODE='22023';
        END IF;
        INSERT INTO public.posts(id,instance_id,group_id,content,created_at,updated_at,metadata,visibility,source_ref,source_row)
          VALUES((src->>'id')::uuid,p_instance,grp,src->>'content',(src->>'created_at')::timestamptz,
            (src->>'updated_at')::timestamptz,meta,pub,ref,src);
      ELSIF tbl='group_members' THEN
        INSERT INTO public.group_members(instance_id,group_id,metadata,created_at,updated_at,source_ref,source_row)
          VALUES(p_instance,(src->>'group_id')::uuid,(meta-'role'-'status')||'{"status":"historical"}'::jsonb,
            (src->>'created_at')::timestamptz,(src->>'updated_at')::timestamptz,ref,src);
      ELSIF tbl='comments' THEN
        INSERT INTO public.comments(id,instance_id,post_id,content,created_at,updated_at,metadata,source_ref,source_row)
          VALUES((src->>'id')::uuid,p_instance,(src->>'post_id')::uuid,src->>'content',
            (src->>'created_at')::timestamptz,(src->>'updated_at')::timestamptz,meta,ref,src);
      ELSIF tbl='reactions' THEN
        INSERT INTO public.reactions(id,instance_id,target_type,target_id,emoji,metadata,created_at,source_ref,source_row)
          VALUES((src->>'id')::uuid,p_instance,src->>'target_type',(src->>'target_id')::uuid,
            src->>'emoji',meta,(src->>'created_at')::timestamptz,ref,src);
      ELSE
        INSERT INTO public.content_subscriptions(id,instance_id,content_type,content_id,created_at,source_ref,source_row)
          VALUES((src->>'id')::uuid,p_instance,src->>'content_type',(src->>'content_id')::uuid,
            (src->>'created_at')::timestamptz,ref,src);
      END IF;
      n:=n+1;
    END LOOP;
    result:=result||jsonb_build_object(tbl,n);
  END LOOP;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.civic_social_import(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.civic_social_import(uuid,text,jsonb) TO service_role;
