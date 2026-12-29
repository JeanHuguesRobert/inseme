-- #30: align the existing situated membership boundary with the profile
-- client's legacy shared guest exclusion. The top-level email is a signed
-- Auth claim, not editable user_metadata. Public reading remains account-free.
ALTER POLICY civic_membership_self_read ON public.civic_memberships
  USING (account_id = (SELECT auth.uid())
    AND ((SELECT auth.jwt())->>'client_id') IS NULL
    AND coalesce((SELECT auth.jwt())->>'is_anonymous','false') = 'false'
    AND lower(coalesce((SELECT auth.jwt())->>'email','')) <> 'anonymous@lepp.com');

ALTER POLICY civic_membership_self_declare ON public.civic_memberships
  WITH CHECK (account_id = (SELECT auth.uid())
    AND ((SELECT auth.jwt())->>'client_id') IS NULL
    AND coalesce((SELECT auth.jwt())->>'is_anonymous','false') = 'false'
    AND lower(coalesce((SELECT auth.jwt())->>'email','')) <> 'anonymous@lepp.com'
    AND status = 'registered_member'
    AND effective_until IS NULL
    AND EXISTS (SELECT 1 FROM public.instances i
      WHERE i.id = instance_id AND i.deployment_kind = 'civic'
        AND i.subject_kind = 'collective' AND i.status <> 'archived'
        AND i.metadata->>'documentary_only' IS DISTINCT FROM 'true'));
