-- #209/#207. Restore the original generic group_members relation and Tasks
-- creation, with a situated attribution snapshot. No COP event or Kudos is
-- inferred from a row receipt. Historical imports use their own provenance.
CREATE TABLE public.group_members (
  instance_id uuid NOT NULL,
  group_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES public.users(id),
  metadata jsonb NOT NULL DEFAULT '{"schemaVersion":1}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  PRIMARY KEY (group_id,user_id),
  FOREIGN KEY (instance_id,group_id) REFERENCES public.groups(instance_id,id)
);
ALTER TABLE public.group_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.group_members FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.group_members TO service_role;
-- A stable object UUID is also the retry key. Retain the creation fingerprint
-- separately from evolving metadata so a replay cannot overwrite an edit.
ALTER TABLE public.groups ADD COLUMN creation_request_hash bytea;
ALTER TABLE public.posts ADD COLUMN creation_request_hash bytea;

CREATE SCHEMA civic_tasks;
REVOKE ALL ON SCHEMA civic_tasks FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA civic_tasks TO authenticated;

-- Private implementation: the protected creator/account and membership rows
-- are needed for transactional creation/replay, but are not public columns.
-- Public entrypoint below is invoker, no raw table-write grant to clients.
CREATE FUNCTION civic_tasks.create_object(
  p_instance_id uuid, p_id uuid, p_kind text, p_parent_id uuid, p_data jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_account uuid := auth.uid();
  v_attribution jsonb;
  v_hash bytea;
  v_meta jsonb;
  v_group public.groups%ROWTYPE;
  v_post public.posts%ROWTYPE;
  v_parent public.groups%ROWTYPE;
  v_name text;
  v_description text;
BEGIN
  -- Same exclusion as #30 RLS, explicit here because this private function
  -- must read protected owner columns without widening their public grants.
  IF v_account IS NULL OR auth.jwt()->>'client_id' IS NOT NULL
      OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false'
      OR lower(coalesce(auth.jwt()->>'email','')) = 'anonymous@lepp.com' THEN
    RAISE EXCEPTION 'situated_membership_required' USING ERRCODE='42501';
  END IF;
  SELECT to_jsonb(a) INTO v_attribution
    FROM public.civic_contribution_attribution(p_instance_id) a;
  IF v_attribution IS NULL THEN
    RAISE EXCEPTION 'situated_membership_required' USING ERRCODE='42501';
  END IF;
  IF p_id IS NULL OR p_kind IS NULL OR p_kind NOT IN ('mission','task_project','task')
    OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR
    (p_kind='mission' AND p_parent_id IS NOT NULL) OR
    (p_kind='task' AND p_parent_id IS NULL) THEN
    RAISE EXCEPTION 'invalid_creation' USING ERRCODE='22023';
  END IF;
  v_name := btrim(p_data->>'title');
  v_description := coalesce(p_data->>'description','');
  IF v_name IS NULL OR v_name='' THEN
    RAISE EXCEPTION 'title_required' USING ERRCODE='22023';
  END IF;
  -- Only domain input is accepted; actor, publication, membership, role,
  -- task history and instance are resolved by the operation, not the form.
  IF (p_kind='mission' AND (p_data - ARRAY['title','description','location','start_date','end_date','max_volunteers','tags']) <> '{}'::jsonb)
    OR (p_kind='task_project' AND (p_data - ARRAY['title','description','color','icon','workflow_states']) <> '{}'::jsonb)
    OR (p_kind='task' AND (p_data - ARRAY['title','description','status','priority','due_date','estimate','labels']) <> '{}'::jsonb) THEN
    RAISE EXCEPTION 'invalid_creation_fields' USING ERRCODE='22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_each(p_data) x
    WHERE CASE
      WHEN x.key IN ('tags','labels','workflow_states') THEN
        jsonb_typeof(x.value) <> 'array' OR EXISTS (
          SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(x.value)='array' THEN x.value ELSE '[]'::jsonb END) e
          WHERE jsonb_typeof(e) <> 'string')
      WHEN x.key='max_volunteers' THEN jsonb_typeof(x.value) NOT IN ('number','null')
      ELSE jsonb_typeof(x.value) NOT IN ('string','null')
    END
  ) THEN RAISE EXCEPTION 'invalid_creation_values' USING ERRCODE='22023'; END IF;
  IF p_kind='task_project' AND p_data ? 'workflow_states' AND
    (jsonb_array_length(p_data->'workflow_states')=0 OR EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(p_data->'workflow_states') x
      WHERE x NOT IN ('todo','in_progress','review','done','blocked'))) THEN
    RAISE EXCEPTION 'invalid_workflow' USING ERRCODE='22023';
  END IF;
  v_hash := sha256(convert_to(jsonb_build_object('kind',p_kind,'parent',p_parent_id,'data',p_data)::text,'UTF8'));
  IF p_kind = 'task' THEN
    SELECT * INTO v_post FROM public.posts WHERE id=p_id;
    IF FOUND THEN
      IF v_post.instance_id=p_instance_id AND v_post.author_id=v_account AND v_post.creation_request_hash=v_hash THEN
        RETURN jsonb_build_object('id',p_id,'instance_id',p_instance_id,'kind',p_kind,'status','created');
      END IF;
      RAISE EXCEPTION 'creation_conflict' USING ERRCODE='23505';
    END IF;
  ELSE
    SELECT * INTO v_group FROM public.groups WHERE id=p_id;
    IF FOUND THEN
      IF v_group.instance_id=p_instance_id AND v_group.created_by=v_account AND v_group.creation_request_hash=v_hash THEN
        RETURN jsonb_build_object('id',p_id,'instance_id',p_instance_id,'kind',p_kind,'status','created');
      END IF;
      RAISE EXCEPTION 'creation_conflict' USING ERRCODE='23505';
    END IF;
  END IF;

  IF p_parent_id IS NOT NULL THEN
    SELECT * INTO v_parent FROM public.groups WHERE id=p_parent_id AND instance_id=p_instance_id
      AND visibility='public' AND metadata->>'isDeleted' IS DISTINCT FROM 'true'
      AND metadata->>'type' = CASE WHEN p_kind='task' THEN 'task_project' ELSE 'mission' END
      FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'parent_unavailable' USING ERRCODE='22023'; END IF;
  END IF;

  v_meta := jsonb_build_object('schemaVersion',1,'type',p_kind,'creation_attribution',v_attribution);
  IF p_kind='mission' THEN
    v_meta := v_meta || jsonb_build_object('location',p_data->'location','tags',coalesce(p_data->'tags','[]'::jsonb),
      'mission_details',jsonb_build_object('status','open','location',p_data->'location',
        'start_date',p_data->'start_date','end_date',p_data->'end_date','max_volunteers',p_data->'max_volunteers'));
  ELSIF p_kind='task_project' THEN
    v_meta := v_meta || jsonb_build_object('linked_mission_id',p_parent_id,
      'project_details',jsonb_build_object('workflow_states',coalesce(p_data->'workflow_states','["todo","in_progress","review","done","blocked"]'::jsonb),
      'default_view','kanban','color',p_data->'color','icon',p_data->'icon'));
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.group_members m WHERE m.instance_id=p_instance_id
      AND m.group_id=p_parent_id AND m.user_id=v_account
      AND coalesce(m.metadata->>'status','confirmed')='confirmed') THEN
      RAISE EXCEPTION 'project_membership_required' USING ERRCODE='42501';
    END IF;
    IF NOT coalesce((coalesce(v_parent.metadata->'project_details'->'workflow_states','["todo","in_progress","review","done","blocked"]'::jsonb) ? (p_data->>'status')),false)
      OR coalesce(p_data->>'priority','') NOT IN ('low','medium','high','urgent') THEN
      RAISE EXCEPTION 'invalid_task_state' USING ERRCODE='22023';
    END IF;
    v_meta := v_meta || jsonb_build_object('group_id',p_parent_id,'status_history','[]'::jsonb,
      'task_details',jsonb_build_object('status',p_data->'status','priority',p_data->'priority',
      'due_date',p_data->'due_date','estimate',p_data->'estimate','labels',coalesce(p_data->'labels','[]'::jsonb),
      'assignees','[]'::jsonb));
  END IF;

  IF p_kind='task' THEN
    INSERT INTO public.posts(id,instance_id,group_id,author_id,content,metadata,visibility,creation_request_hash)
      VALUES(p_id,p_instance_id,p_parent_id,v_account,'# '||v_name||CASE WHEN v_description='' THEN '' ELSE E'\n\n'||v_description END,v_meta,'public',v_hash)
      ON CONFLICT(id) DO NOTHING;
    SELECT * INTO v_post FROM public.posts WHERE id=p_id;
    IF NOT (v_post.instance_id=p_instance_id AND v_post.author_id=v_account AND v_post.creation_request_hash=v_hash) IS TRUE THEN
      RAISE EXCEPTION 'creation_conflict' USING ERRCODE='23505';
    END IF;
  ELSE
    INSERT INTO public.groups(id,instance_id,name,description,created_by,metadata,visibility,creation_request_hash)
      VALUES(p_id,p_instance_id,v_name,v_description,v_account,v_meta,'public',v_hash)
      ON CONFLICT(id) DO NOTHING;
    SELECT * INTO v_group FROM public.groups WHERE id=p_id;
    IF NOT (v_group.instance_id=p_instance_id AND v_group.created_by=v_account AND v_group.creation_request_hash=v_hash) IS TRUE THEN
      RAISE EXCEPTION 'creation_conflict' USING ERRCODE='23505';
    END IF;
    INSERT INTO public.group_members(instance_id,group_id,user_id,metadata)
      VALUES(p_instance_id,p_id,v_account,jsonb_build_object('schemaVersion',1,'role',
        CASE WHEN p_kind='mission' THEN 'organizer' ELSE 'admin' END,'status','confirmed',
        'joined_at',now(),'attribution',v_attribution))
      ON CONFLICT(group_id,user_id) DO NOTHING;
  END IF;
  RETURN jsonb_build_object('id',p_id,'instance_id',p_instance_id,'kind',p_kind,'status','created');
END $$;
REVOKE ALL ON FUNCTION civic_tasks.create_object(uuid,uuid,text,uuid,jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION civic_tasks.create_object(uuid,uuid,text,uuid,jsonb) TO authenticated;
CREATE FUNCTION public.civic_tasks_create(
  p_instance_id uuid, p_id uuid, p_kind text, p_parent_id uuid, p_data jsonb
) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$
  SELECT civic_tasks.create_object(p_instance_id,p_id,p_kind,p_parent_id,p_data)
$$;
REVOKE ALL ON FUNCTION public.civic_tasks_create(uuid,uuid,text,uuid,jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.civic_tasks_create(uuid,uuid,text,uuid,jsonb) TO authenticated;
