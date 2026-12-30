-- #30 / #59: a public civic User is the existing situated membership plus
-- the person's explicit choice of public participation. Technical Auth/host
-- accounts, other application profiles and personal Twins remain distinct.
ALTER TABLE public.civic_memberships
  ADD COLUMN public_email text,
  ADD COLUMN public_terms_version text,
  ADD COLUMN public_terms_accepted_at timestamptz,
  ADD COLUMN public_terms_withdrawn_at timestamptz,
  ADD CONSTRAINT civic_public_participation_consistent CHECK ((
    (public_terms_version IS NULL AND public_terms_accepted_at IS NULL
      AND public_email IS NULL AND public_terms_withdrawn_at IS NULL)
    OR
    (public_terms_version = 'platform-public-v1'
      AND public_terms_accepted_at IS NOT NULL
      AND ((public_email IS NOT NULL AND public_terms_withdrawn_at IS NULL)
        OR (public_email IS NULL AND public_terms_withdrawn_at >= public_terms_accepted_at)))
  ) IS TRUE);

-- Existing historical membership declarations are not evidence of agreement
-- to the new public-email terms. Only the authenticated holder may enroll.
-- Reuse the private schema introduced for the optional personal Twin link.
CREATE FUNCTION civic_identity.set_public_participation(
  p_instance_id uuid, p_action text, p_declared_name text,
  p_email text, p_terms_version text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_account uuid := auth.uid();
  v_email text;
  v_member public.civic_memberships%ROWTYPE;
BEGIN
  IF v_account IS NULL OR auth.jwt()->>'client_id' IS NOT NULL
    OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false'
    OR lower(coalesce(auth.jwt()->>'email','')) = 'anonymous@lepp.com'
    THEN RAISE EXCEPTION 'human_session_required' USING ERRCODE='42501';
  END IF;
  SELECT u.email INTO v_email FROM auth.users u
    WHERE u.id = v_account AND NOT coalesce(u.is_anonymous,false)
      AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until <= now());
  IF NOT FOUND OR lower(coalesce(v_email,'')) = 'anonymous@lepp.com'
    THEN RAISE EXCEPTION 'human_session_required' USING ERRCODE='42501';
  END IF;

  -- Withdrawal remains available even if the email has changed, the
  -- collective is archived, or the membership is suspended.
  IF p_action = 'withdraw' THEN
    IF p_declared_name IS NOT NULL OR p_email IS NOT NULL OR p_terms_version IS NOT NULL
      THEN RAISE EXCEPTION 'invalid_withdrawal' USING ERRCODE='22023';
    END IF;
    UPDATE public.civic_memberships SET public_email=NULL,
      public_terms_withdrawn_at=clock_timestamp()
      WHERE instance_id=p_instance_id AND account_id=v_account AND public_email IS NOT NULL;
    RETURN;
  END IF;

  IF p_action IS DISTINCT FROM 'publish'
    OR p_terms_version IS DISTINCT FROM 'platform-public-v1'
    OR p_declared_name IS NULL OR p_declared_name<>btrim(p_declared_name)
    OR char_length(p_declared_name) NOT BETWEEN 1 AND 160
    OR p_declared_name ~ '[[:cntrl:]@]'
    THEN RAISE EXCEPTION 'explicit_public_participation_required' USING ERRCODE='22023';
  END IF;
  IF p_email IS NULL OR p_email IS DISTINCT FROM v_email OR nullif(btrim(v_email),'') IS NULL
    OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id=v_account AND u.email=v_email
      AND u.email_confirmed_at IS NOT NULL)
    OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id=v_account)
    THEN RAISE EXCEPTION 'confirmed_email_required' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.instances i WHERE i.id=p_instance_id
      AND i.deployment_kind='civic' AND i.subject_kind='collective'
      AND i.status<>'archived' AND i.metadata->>'documentary_only' IS DISTINCT FROM 'true')
    THEN RAISE EXCEPTION 'civic_instance_required' USING ERRCODE='42501';
  END IF;

  -- The unique key serializes concurrent declarations without a new registry.
  INSERT INTO public.civic_memberships(instance_id,account_id,declared_name)
    VALUES(p_instance_id,v_account,p_declared_name)
    ON CONFLICT(instance_id,account_id) DO NOTHING;
  SELECT * INTO STRICT v_member FROM public.civic_memberships
    WHERE instance_id=p_instance_id AND account_id=v_account FOR UPDATE;
  IF v_member.status<>'registered_member' OR v_member.effective_from>now()
    OR (v_member.effective_until IS NOT NULL AND v_member.effective_until<=now())
    THEN RAISE EXCEPTION 'membership_inactive' USING ERRCODE='42501';
  END IF;
  -- Same declaration is idempotent. Explicitly choosing a changed address
  -- or name updates the projection; a retry does not invent a new decision.
  IF v_member.public_email IS NOT DISTINCT FROM v_email
    AND v_member.public_terms_version=p_terms_version
    AND v_member.public_terms_withdrawn_at IS NULL
    AND v_member.declared_name=p_declared_name THEN RETURN; END IF;
  UPDATE public.civic_memberships SET declared_name=p_declared_name,public_email=v_email,
    public_terms_version=p_terms_version,public_terms_accepted_at=clock_timestamp(),
    public_terms_withdrawn_at=NULL WHERE id=v_member.id;
END
$$;
REVOKE ALL ON FUNCTION civic_identity.set_public_participation(uuid,text,text,text,text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION civic_identity.set_public_participation(uuid,text,text,text,text)
  TO authenticated;

CREATE FUNCTION public.civic_set_public_participation(
  p_instance_id uuid, p_action text, p_declared_name text DEFAULT NULL,
  p_email text DEFAULT NULL, p_terms_version text DEFAULT NULL
) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT civic_identity.set_public_participation(p_instance_id,p_action,p_declared_name,p_email,p_terms_version)
$$;
REVOKE ALL ON FUNCTION public.civic_set_public_participation(uuid,text,text,text,text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.civic_set_public_participation(uuid,text,text,text,text)
  TO authenticated;

-- Public User projection, not a second registry. Expose only the civic
-- declaration and the explicitly published, still-confirmed address.
-- user_id preserves the users UUID used by historical civic relations.
CREATE FUNCTION civic_identity.public_users(p_instance_id uuid)
RETURNS TABLE(instance_id uuid,user_id uuid,membership_ref text,subject_ref text,
  declared_name text,email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT m.instance_id,m.account_id,'membership:'||m.id::text,m.subject_ref,
    m.declared_name,m.public_email
  FROM public.civic_memberships m
  JOIN public.instances i ON i.id=m.instance_id
  JOIN auth.users a ON a.id=m.account_id
  JOIN public.users u ON u.id=m.account_id
  WHERE m.instance_id=p_instance_id AND m.status='registered_member'
    AND m.effective_from<=now() AND (m.effective_until IS NULL OR m.effective_until>now())
    AND m.public_terms_version='platform-public-v1'
    AND m.public_terms_accepted_at IS NOT NULL AND m.public_terms_withdrawn_at IS NULL
    AND m.public_email IS NOT NULL AND m.public_email=a.email
    AND a.email_confirmed_at IS NOT NULL AND NOT coalesce(a.is_anonymous,false)
    AND a.deleted_at IS NULL AND (a.banned_until IS NULL OR a.banned_until<=now())
    AND lower(a.email)<>'anonymous@lepp.com'
    AND i.deployment_kind='civic' AND i.subject_kind='collective'
    AND i.status<>'archived' AND i.metadata->>'documentary_only' IS DISTINCT FROM 'true'
$$;
REVOKE ALL ON FUNCTION civic_identity.public_users(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA civic_identity TO anon;
GRANT EXECUTE ON FUNCTION civic_identity.public_users(uuid) TO anon,authenticated;

CREATE FUNCTION public.civic_public_users(p_instance_id uuid)
RETURNS TABLE(instance_id uuid,user_id uuid,membership_ref text,subject_ref text,
  declared_name text,email text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
  SELECT * FROM civic_identity.public_users(p_instance_id)
$$;
REVOKE ALL ON FUNCTION public.civic_public_users(uuid)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.civic_public_users(uuid) TO anon,authenticated;

-- All existing contribution consumers use this same contract. Do not change
-- its signature or snapshot shape. Without public enrollment, no civic actor.
CREATE OR REPLACE FUNCTION public.civic_contribution_attribution(p_instance_id uuid)
RETURNS TABLE(instance_id uuid,membership_ref text,subject_ref text,
  declared_name text,subject_kind text,attribution_basis text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
  SELECT p.instance_id,p.membership_ref,p.subject_ref,p.declared_name,
    'unknown_or_unverified'::text,'authenticated_account_self_declaration'::text
  FROM public.civic_public_users(p_instance_id) p
  WHERE p.user_id=(SELECT auth.uid())
    AND ((SELECT auth.jwt())->>'client_id') IS NULL
    AND coalesce((SELECT auth.jwt())->>'is_anonymous','false')='false'
    AND lower(coalesce((SELECT auth.jwt())->>'email',''))<>'anonymous@lepp.com'
$$;

-- No direct enrollment bypass after the new public-participation contract.
REVOKE INSERT(instance_id,declared_name) ON public.civic_memberships FROM authenticated;
DROP POLICY civic_membership_self_declare ON public.civic_memberships;

COMMENT ON FUNCTION public.civic_public_users(uuid) IS
  'Public situated Users (documentary view), including verified explicitly published email; no host accounts, personal Twin or inferred authority.';
COMMENT ON FUNCTION public.civic_set_public_participation(uuid,text,text,text,text) IS
  'Explicit public participation or withdrawal by the account holder. No party membership, electoral eligibility, mandate or Twin follows.';

-- Association remains optional and does not create participation; allow
-- withdrawal of an old link, but use the same public enrollment for other actions.
CREATE OR REPLACE FUNCTION civic_identity.personal_twin_link(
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
  IF NOT EXISTS (SELECT 1 FROM public.civic_contribution_attribution(p_instance_id))
     OR v_membership.status <> 'registered_member'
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
