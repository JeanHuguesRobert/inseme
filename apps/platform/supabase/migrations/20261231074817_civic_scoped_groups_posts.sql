-- #209 / #59: restore Survey's generic groups/posts on the shared host.
-- This is the original local object with its full JSON metadata, not a
-- separate campaign or COP task store. No import, publication or client writes.
-- A public row's name/content and metadata are intentionally public; private
-- historical material must not be made public merely by importing it.
CREATE TABLE public.groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id uuid NOT NULL REFERENCES public.instances(id),
  name text NOT NULL,
  description text,
  created_by uuid NOT NULL REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{"schemaVersion":1}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'),
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','public')),
  UNIQUE(instance_id,id)
);
CREATE TABLE public.posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id uuid NOT NULL REFERENCES public.instances(id),
  group_id uuid,
  author_id uuid NOT NULL REFERENCES public.users(id),
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{"schemaVersion":1}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'),
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','public')),
  FOREIGN KEY(instance_id,group_id) REFERENCES public.groups(instance_id,id),
  CHECK (metadata->>'type' IS DISTINCT FROM 'task' OR
    (group_id IS NOT NULL AND metadata->>'group_id' IS NOT DISTINCT FROM group_id::text))
);
CREATE INDEX groups_instance_type ON public.groups(instance_id,(metadata->>'type'));
CREATE INDEX posts_instance_group ON public.posts(instance_id,group_id);
ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.groups, public.posts FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.groups, public.posts TO service_role;
-- Only the explicit public read surface for Tasks is opened in this slice.
-- Internal author/account IDs are not exposed as columns. The metadata of a
-- published row is part of the publication, so do not import private metadata
-- as public. Other group/post types remain available to their future owners.
GRANT SELECT(id,instance_id,name,description,created_at,metadata,visibility)
  ON public.groups TO anon, authenticated;
GRANT SELECT(id,instance_id,group_id,content,created_at,metadata,visibility)
  ON public.posts TO anon, authenticated;
CREATE POLICY groups_public_tasks_read ON public.groups FOR SELECT TO anon, authenticated
  USING (visibility = 'public' AND metadata->>'type' IN ('mission','task_project')
    AND metadata->>'isDeleted' IS DISTINCT FROM 'true');
CREATE POLICY posts_public_tasks_read ON public.posts FOR SELECT TO anon, authenticated
  USING (visibility = 'public' AND metadata->>'type' = 'task'
    AND metadata->>'isDeleted' IS DISTINCT FROM 'true'
    AND EXISTS (SELECT 1 FROM public.groups g
      WHERE g.instance_id = posts.instance_id AND g.id = posts.group_id
        AND g.metadata->>'type' = 'task_project' AND g.visibility = 'public'
        AND g.metadata->>'isDeleted' IS DISTINCT FROM 'true'));
