-- Inseme #30 / #59: explicit civic application participation, not party
-- affiliation, electoral eligibility, office, representation or a mandate.
-- One local declaration per account and instance. The provisional Subject
-- reference identifies the declaration, NOT a verified natural-person identity.
-- An existing verified Subject/class-1 link can be reconciled separately.
-- This is the original narrow declaration, not a projection of a richer
-- existing Packet. A contribution must preserve its own attribution snapshot.
CREATE TABLE public.civic_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id uuid NOT NULL REFERENCES public.instances(id),
  account_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  subject_ref text GENERATED ALWAYS AS ('subject:declared:' || id::text) STORED,
  declared_name text NOT NULL CHECK (declared_name = btrim(declared_name)
    AND char_length(declared_name) BETWEEN 1 AND 160
    AND declared_name !~ '[[:cntrl:]@]'),
  status text NOT NULL DEFAULT 'registered_member'
    CHECK (status IN ('registered_member','suspended','revoked')),
  effective_from timestamptz NOT NULL DEFAULT now(),
  effective_until timestamptz CHECK (effective_until >= effective_from),
  UNIQUE (instance_id, account_id)
);

ALTER TABLE public.civic_memberships ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.civic_memberships FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.civic_memberships TO authenticated, service_role;
GRANT INSERT (instance_id, declared_name) ON public.civic_memberships TO authenticated;

CREATE POLICY civic_membership_self_read ON public.civic_memberships
  FOR SELECT TO authenticated
  USING (account_id = (SELECT auth.uid())
    AND ((SELECT auth.jwt())->>'client_id') IS NULL
    AND coalesce((SELECT auth.jwt())->>'is_anonymous','false') = 'false');

CREATE POLICY civic_membership_self_declare ON public.civic_memberships
  FOR INSERT TO authenticated
  WITH CHECK (account_id = (SELECT auth.uid())
    AND ((SELECT auth.jwt())->>'client_id') IS NULL
    AND coalesce((SELECT auth.jwt())->>'is_anonymous','false') = 'false'
    AND status = 'registered_member'
    AND effective_until IS NULL
    AND EXISTS (SELECT 1 FROM public.instances i
      WHERE i.id = instance_id AND i.deployment_kind = 'civic'
        AND i.subject_kind = 'collective' AND i.status <> 'archived'
        AND i.metadata->>'documentary_only' IS DISTINCT FROM 'true'));

-- The trusted caller supplies the target instance resolved from the origin,
-- not from a contribution's mutable payload. Never return account/email,
-- global profile role, host principal or an inferred electoral qualification.
-- This does not authorize an act: the consumer applies its own policy.
CREATE FUNCTION public.civic_contribution_attribution(p_instance_id uuid)
RETURNS TABLE(instance_id uuid, membership_ref text, subject_ref text,
  declared_name text, subject_kind text, attribution_basis text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog
AS $$
  SELECT m.instance_id, 'membership:' || m.id::text, m.subject_ref,
    m.declared_name, 'unknown_or_unverified'::text,
    'authenticated_account_self_declaration'::text
  FROM public.civic_memberships m
  JOIN public.instances i ON i.id = m.instance_id
  WHERE m.instance_id = p_instance_id AND m.account_id = (SELECT auth.uid())
    AND m.status = 'registered_member' AND m.effective_from <= now()
    AND (m.effective_until IS NULL OR m.effective_until > now())
    AND i.deployment_kind = 'civic' AND i.subject_kind = 'collective'
    AND i.status <> 'archived'
    AND i.metadata->>'documentary_only' IS DISTINCT FROM 'true'
$$;
REVOKE ALL ON FUNCTION public.civic_contribution_attribution(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.civic_contribution_attribution(uuid) TO authenticated;

COMMENT ON TABLE public.civic_memberships IS
  'Situated self-declared participation in a civic application. Not a verified Subject registry or political affiliation. No public listing; no role or electoral right implied.';
