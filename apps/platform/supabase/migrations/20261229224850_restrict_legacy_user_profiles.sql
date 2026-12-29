-- #30 / #185: public.users is the private account profile on the shared host.
-- Public attribution is a separate, deliberately scoped contribution snapshot.
-- Do not infer publication consent from the historical public_profile default.
-- Preserve the existing profile, auth trigger and service-role administration.
DROP POLICY "Anyone can read user profiles" ON public.users;
CREATE POLICY "Users can read own profile" ON public.users
 FOR SELECT TO authenticated USING ((SELECT auth.uid()) = id);
-- The existing own-row INSERT/UPDATE and restrictive direct-session policies
-- remain in force. Row ownership alone does not protect privileged columns.
REVOKE ALL ON public.users FROM PUBLIC, anon, authenticated;
REVOKE ALL (id,email,display_name,created_at,updated_at,neighborhood,interests,
 rgpd_consent_accepted,rgpd_consent_date,metadata,role,public_profile,avatar_url)
 ON public.users FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.users TO authenticated;
GRANT INSERT (id,display_name,updated_at,neighborhood,interests,
 rgpd_consent_accepted,rgpd_consent_date,metadata,public_profile,avatar_url)
 ON public.users TO authenticated;
-- id is included for PostgREST UPSERT; existing RLS requires the old AND new
-- id to equal auth.uid(). No client may assign role, email or created_at.
GRANT UPDATE (id,display_name,updated_at,neighborhood,interests,
 rgpd_consent_accepted,rgpd_consent_date,metadata,public_profile,avatar_url)
 ON public.users TO authenticated;
COMMENT ON TABLE public.users IS
 'Private account profile. Own-row human-session read/write with column grants; role and email are controlled by trusted paths. Not a public civic directory.';
