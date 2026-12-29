-- Inseme #34 / #59: explicit association of a situated civic membership
-- with an already enrolled personal Twin in the SAME Auth project.
-- No identity enrollment, membership/role change, mandate or public listing.
-- The relation is itself an original declaration, not a projection of a
-- pre-existing Packet. Keep prior associations as dated revocation records;
-- no credentials, email addresses or unverifiable client proof are stored.
CREATE SCHEMA civic_identity;
REVOKE ALL ON SCHEMA civic_identity FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA civic_identity TO authenticated;

CREATE TABLE civic_identity.personal_twin_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_id uuid NOT NULL REFERENCES public.civic_memberships(id) ON DELETE CASCADE,
  personal_instance_id uuid NOT NULL REFERENCES public.instances(id),
  subject_ref text NOT NULL,
  twin_root_ref text NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  revoked_at timestamptz CHECK (revoked_at >= verified_at)
);
CREATE UNIQUE INDEX personal_twin_one_current ON civic_identity.personal_twin_links(membership_id)
  WHERE revoked_at IS NULL;
ALTER TABLE civic_identity.personal_twin_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON civic_identity.personal_twin_links FROM PUBLIC, anon, authenticated, service_role;

-- The narrow privileged lookup is necessary to read current Auth confirmation
-- and principal bindings without disclosing Auth emails or privileged rows.
-- Access is tied to auth.uid(), never to a user-supplied account/role/subject.
CREATE FUNCTION civic_identity.personal_twin_link(
  p_instance_id uuid, p_action text, p_personal_instance_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE
  v_account uuid := auth.uid();
  v_membership public.civic_memberships%ROWTYPE;
  v_twin public.instances%ROWTYPE;
  v_link civic_identity.personal_twin_links%ROWTYPE;
  v_verified boolean;
  v_url text;
BEGIN
  IF v_account IS NULL OR auth.jwt()->>'client_id' IS NOT NULL
     OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false'
     OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_account
       AND NOT coalesce(u.is_anonymous,false)) THEN
    RAISE EXCEPTION 'human_session_required' USING ERRCODE = '42501';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('get','candidates','associate','revoke')
     OR (p_action = 'associate') IS DISTINCT FROM (p_personal_instance_id IS NOT NULL) THEN
    RAISE EXCEPTION 'invalid_link_action' USING ERRCODE = '22023';
  END IF;

  -- Serialize changes only to this situated membership. A revoked or
  -- suspended member may still remove their own association.
  SELECT m.* INTO v_membership
  FROM public.civic_memberships m
  WHERE m.instance_id = p_instance_id AND m.account_id = v_account
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status','membership_required');
  END IF;
  IF p_action = 'revoke' THEN
    UPDATE civic_identity.personal_twin_links SET revoked_at = clock_timestamp()
    WHERE membership_id = v_membership.id AND revoked_at IS NULL;
    RETURN jsonb_build_object('status','unlinked');
  END IF;
  IF v_membership.status <> 'registered_member'
     OR v_membership.effective_from > now()
     OR (v_membership.effective_until IS NOT NULL AND v_membership.effective_until <= now())
     OR NOT EXISTS (SELECT 1 FROM public.instances i WHERE i.id=p_instance_id
        AND i.deployment_kind='civic' AND i.subject_kind='collective' AND i.status<>'archived'
        AND i.metadata->>'documentary_only' IS DISTINCT FROM 'true') THEN
    RETURN jsonb_build_object('status','membership_required');
  END IF;

  -- Discover only already enrolled personal instances controlled by this
  -- confirmed account. No global name/email search, and no UUID to retype.
  IF p_action = 'candidates' THEN
    RETURN jsonb_build_object('status','candidates','instances',coalesce((
      SELECT jsonb_agg(jsonb_build_object('personal_instance_id',i.id,
        'canonical_slug',i.canonical_slug,'twin_root_ref',i.subject_root_ref,
        'canonical_url',c.value) ORDER BY i.canonical_slug)
      FROM public.instances i
      JOIN auth.users u ON u.id=i.principal_id
      LEFT JOIN public.instance_config c ON c.instance_id=i.id AND c.key='app_url'
        AND c.is_public AND NOT c.is_secret
      WHERE i.principal_id=v_account AND i.deployment_kind='personal'
        AND i.subject_kind='living_person' AND i.status IN ('claimed','autonomous')
        AND i.metadata->>'documentary_only' IS DISTINCT FROM 'true'
        AND u.email_confirmed_at IS NOT NULL AND nullif(btrim(u.email),'') IS NOT NULL
        AND NOT coalesce(u.is_anonymous,false)
    ),'[]'::jsonb));
  END IF;

  SELECT l.* INTO v_link FROM civic_identity.personal_twin_links l
    WHERE l.membership_id=v_membership.id AND l.revoked_at IS NULL;
  IF p_action = 'associate' THEN
    -- Same-project account continuity is stronger than comparing email strings:
    -- the confirmed Auth account must already be the enrolled personal Principal.
    -- Do not use the legacy resolver's fallback to JHN on an unknown address.
    SELECT i.* INTO v_twin FROM public.instances i
    JOIN auth.users u ON u.id=i.principal_id
    WHERE i.id=p_personal_instance_id AND i.principal_id=v_account
      AND i.deployment_kind='personal' AND i.subject_kind='living_person'
      AND i.status IN ('claimed','autonomous')
      AND i.metadata->>'documentary_only' IS DISTINCT FROM 'true'
      AND u.email_confirmed_at IS NOT NULL AND nullif(btrim(u.email),'') IS NOT NULL
      AND NOT coalesce(u.is_anonymous,false);
    IF NOT FOUND THEN
      RETURN jsonb_build_object('status','verification_required');
    END IF;
    IF v_link.id IS NULL OR v_link.personal_instance_id<>v_twin.id
       OR v_link.subject_ref<>v_twin.subject_ref OR v_link.twin_root_ref<>v_twin.subject_root_ref THEN
      UPDATE civic_identity.personal_twin_links SET revoked_at=clock_timestamp()
        WHERE membership_id=v_membership.id AND revoked_at IS NULL;
      INSERT INTO civic_identity.personal_twin_links
        (membership_id,personal_instance_id,subject_ref,twin_root_ref)
      VALUES (v_membership.id,v_twin.id,v_twin.subject_ref,v_twin.subject_root_ref)
      RETURNING * INTO v_link;
    END IF;
  END IF;
  IF v_link.id IS NULL THEN
    RETURN jsonb_build_object('status','unlinked');
  END IF;

  -- Re-evaluate the evidence on every observation. An old association is
  -- not an enduring proof if the Principal relation or Twin identity changed.
  SELECT i.* INTO v_twin FROM public.instances i
  JOIN auth.users u ON u.id=i.principal_id
  WHERE i.id=v_link.personal_instance_id AND i.principal_id=v_account
    AND i.subject_ref=v_link.subject_ref AND i.subject_root_ref=v_link.twin_root_ref
    AND i.deployment_kind='personal' AND i.subject_kind='living_person'
    AND i.status IN ('claimed','autonomous')
    AND i.metadata->>'documentary_only' IS DISTINCT FROM 'true'
    AND u.email_confirmed_at IS NOT NULL AND nullif(btrim(u.email),'') IS NOT NULL
    AND NOT coalesce(u.is_anonymous,false);
  v_verified := FOUND;
  IF NOT v_verified THEN
    RETURN jsonb_build_object('status','verification_required',
      'personal_instance_id',v_link.personal_instance_id);
  END IF;
  SELECT c.value INTO v_url FROM public.instance_config c
  WHERE c.instance_id=v_twin.id AND c.key='app_url' AND c.is_public AND NOT c.is_secret;
  RETURN jsonb_build_object('status','verified','link_id',v_link.id,
    'personal_instance_id',v_twin.id,'canonical_slug',v_twin.canonical_slug,
    'canonical_url',v_url,'twin_root_ref',v_link.twin_root_ref,
    'verification_method','same_confirmed_auth_account','verified_at',v_link.verified_at);
END;
$$;
REVOKE ALL ON FUNCTION civic_identity.personal_twin_link(uuid,text,uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION civic_identity.personal_twin_link(uuid,text,uuid) TO authenticated;

-- Public Data API wrapper: no elevated privileges; no direct access to the
-- private relation. One explicit action on the caller's own membership.
CREATE FUNCTION public.civic_personal_twin_link(
  p_instance_id uuid, p_action text DEFAULT 'get', p_personal_instance_id uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog
AS $$ SELECT civic_identity.personal_twin_link(p_instance_id,p_action,p_personal_instance_id) $$;
REVOKE ALL ON FUNCTION public.civic_personal_twin_link(uuid,text,uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.civic_personal_twin_link(uuid,text,uuid) TO authenticated;
COMMENT ON TABLE civic_identity.personal_twin_links IS
  'Private explicit association with an enrolled personal instance. No civic privilege, principal enrollment, or authority to act follows.';
