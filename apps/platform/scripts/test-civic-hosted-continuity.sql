-- Inseme #185 — live PostgreSQL continuity/isolation qualification.
-- Synthetic accounts and instances only. No actual collective authority is enacted.
-- Run as database operator, in one session, including ROLLBACK.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.instances WHERE canonical_slug LIKE 'fixture-185-%')
    OR EXISTS (SELECT 1 FROM auth.users WHERE id IN
      ('18500000-0000-4000-8000-000000000001','18500000-0000-4000-8000-000000000002',
       '18500000-0000-4000-8000-000000000003')) THEN
    RAISE EXCEPTION 'fixture collision';
  END IF;
END $$;
INSERT INTO auth.users(id,email,raw_user_meta_data,email_confirmed_at,is_anonymous)
VALUES
 ('18500000-0000-4000-8000-000000000001','fixture185-a@example.invalid','{"display_name":"Fixture A"}',now(),false),
 ('18500000-0000-4000-8000-000000000002','fixture185-b@example.invalid','{"display_name":"Fixture B"}',now(),false),
 ('18500000-0000-4000-8000-000000000003','fixture185-c@example.invalid','{"display_name":"Fixture C"}',now(),false);
INSERT INTO public.instances(id,canonical_slug,display_name,subject_ref,subject_root_ref,
 principal_id,status,deployment_kind,subject_kind,is_claimable)
VALUES
 ('18500000-0000-4000-8000-000000000011','fixture-185-host-a','Fixture Host A','subject:fixture185-a','twin:fixture185-a',
  '18500000-0000-4000-8000-000000000001','autonomous','personal','living_person',false),
 ('18500000-0000-4000-8000-000000000012','fixture-185-host-b','Fixture Host B','subject:fixture185-c','twin:fixture185-c',
  '18500000-0000-4000-8000-000000000003','autonomous','personal','living_person',false);
INSERT INTO public.instances(id,host_instance_id,canonical_slug,display_name,subject_ref,subject_root_ref,
 status,deployment_kind,subject_kind,is_claimable,metadata)
VALUES
 ('18500000-0000-4000-8000-000000000021','18500000-0000-4000-8000-000000000011',
 'fixture-185-community','Fixture Community','collective:fixture185','twin:fixture185-community',
 'provisional','civic','collective',false,'{"storage_isolation":"shared"}'),
 ('18500000-0000-4000-8000-000000000022','18500000-0000-4000-8000-000000000011',
 'fixture-185-sibling','Fixture Sibling','collective:fixture185-sibling','twin:fixture185-sibling',
 'provisional','civic','collective',false,'{"storage_isolation":"shared"}');
INSERT INTO public.instance_config(instance_id,key,value,is_public,is_secret)
VALUES
 ('18500000-0000-4000-8000-000000000011','magistral_embedding_model','fixture-model-A',true,false),
 ('18500000-0000-4000-8000-000000000012','magistral_embedding_model','fixture-model-B',true,false),
 ('18500000-0000-4000-8000-000000000011','party_name','fixture-host-party',true,false),
 ('18500000-0000-4000-8000-000000000012','party_name','fixture-other-party',true,false),
 ('18500000-0000-4000-8000-000000000011','fixture_private','fixture-nonsecret-private',false,false),
 ('18500000-0000-4000-8000-000000000021','community_name','Fixture Community',true,false),
 ('18500000-0000-4000-8000-000000000022','community_name','Fixture Sibling',true,false);
CREATE TEMP TABLE fixture185_snapshots(scope text PRIMARY KEY, attribution jsonb);
-- A is the infrastructure Principal, not automatically a participant.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"18500000-0000-4000-8000-000000000001","role":"authenticated"}',true);
DO $$
DECLARE n integer;
BEGIN
  IF EXISTS(SELECT 1 FROM public.civic_contribution_attribution('18500000-0000-4000-8000-000000000021')) THEN
    RAISE EXCEPTION 'host automatically attributed';
  END IF;
  BEGIN
    UPDATE public.instances SET principal_id='18500000-0000-4000-8000-000000000001'
      WHERE id='18500000-0000-4000-8000-000000000021';
    GET DIAGNOSTICS n=ROW_COUNT;
    IF n<>0 THEN RAISE EXCEPTION 'host acquired collective authority'; END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM public.civic_set_public_participation('18500000-0000-4000-8000-000000000021','publish','Fixture A','fixture185-a@example.invalid','platform-public-v1');
END $$;
-- B declares separately in two collectives; identities cannot cross scopes.
SELECT set_config('request.jwt.claims','{"sub":"18500000-0000-4000-8000-000000000002","role":"authenticated","user_metadata":{"role":"admin"}}',true);
DO $$
DECLARE a jsonb; b jsonb; n integer;
BEGIN
  PERFORM public.civic_set_public_participation('18500000-0000-4000-8000-000000000021','publish','Fixture B','fixture185-b@example.invalid','platform-public-v1');
  IF EXISTS(SELECT 1 FROM public.civic_contribution_attribution('18500000-0000-4000-8000-000000000022')) THEN
    RAISE EXCEPTION 'attribution crossed scope';
  END IF;
  PERFORM public.civic_set_public_participation('18500000-0000-4000-8000-000000000022','publish','Fixture B','fixture185-b@example.invalid','platform-public-v1');
  SELECT to_jsonb(x) INTO a FROM public.civic_contribution_attribution('18500000-0000-4000-8000-000000000021') x;
  SELECT to_jsonb(x) INTO b FROM public.civic_contribution_attribution('18500000-0000-4000-8000-000000000022') x;
  IF a IS NULL OR b IS NULL OR a->>'subject_ref'=b->>'subject_ref' OR a->>'membership_ref'=b->>'membership_ref'
    OR a ? 'role' OR a ? 'principal_id' THEN RAISE EXCEPTION 'bad situated attribution'; END IF;
  SELECT count(*) INTO n FROM public.civic_memberships;
  IF n<>2 THEN RAISE EXCEPTION 'another account membership visible'; END IF;
  BEGIN
    UPDATE public.civic_memberships SET status='revoked' WHERE instance_id='18500000-0000-4000-8000-000000000021';
    RAISE EXCEPTION 'unqualified role mutated membership';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
-- C declines the first community and voluntarily joins only the sibling.
SELECT set_config('request.jwt.claims','{"sub":"18500000-0000-4000-8000-000000000003","role":"authenticated"}',true);
DO $$
BEGIN
  PERFORM public.civic_set_public_participation('18500000-0000-4000-8000-000000000022','publish','Fixture C','fixture185-c@example.invalid','platform-public-v1');
  IF EXISTS(SELECT 1 FROM public.civic_contribution_attribution('18500000-0000-4000-8000-000000000021')) THEN
    RAISE EXCEPTION 'nonparticipant received attribution';
  END IF;
END $$;
RESET ROLE;
-- Capture B's attribution before technical lifecycle transitions.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"18500000-0000-4000-8000-000000000002","role":"authenticated"}',true);
-- The operator reads snapshots into the temp relation after resetting role below;
-- authenticated receives only its own attribution via the invoker RPC.
RESET ROLE;
INSERT INTO fixture185_snapshots
SELECT 'community',jsonb_build_object('id',i.id,'subject_ref',i.subject_ref,'root',i.subject_root_ref,
 'membership',m.id,'member_subject',m.subject_ref,'name',m.declared_name)
FROM public.instances i JOIN public.civic_memberships m ON m.instance_id=i.id
WHERE i.id='18500000-0000-4000-8000-000000000021' AND m.account_id='18500000-0000-4000-8000-000000000002';
-- Fixture operator projects a hypothetical autonomy decision. This does not
-- prove a constitution, vote or COP mandate. It must not move storage or host.
UPDATE public.instances SET status='autonomous' WHERE id='18500000-0000-4000-8000-000000000021';
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.instances WHERE id='18500000-0000-4000-8000-000000000021'
    AND host_instance_id='18500000-0000-4000-8000-000000000011' AND principal_id IS NULL
    AND status='autonomous' AND metadata->>'storage_isolation'='shared') THEN RAISE EXCEPTION 'autonomy moved storage/host'; END IF;
  IF public.get_effective_instance_config('18500000-0000-4000-8000-000000000021','magistral_embedding_model') IS DISTINCT FROM '"fixture-model-A"'::jsonb
    OR public.get_effective_instance_config('18500000-0000-4000-8000-000000000021','party_name') IS NOT NULL
    OR public.get_effective_instance_config('18500000-0000-4000-8000-000000000021','fixture_private') IS NOT NULL THEN
    RAISE EXCEPTION 'bad host inheritance'; END IF;
END $$;
-- Reparent without changing Subject/TwinRoot, instance or stored membership.
UPDATE public.instances SET host_instance_id='18500000-0000-4000-8000-000000000012'
 WHERE id='18500000-0000-4000-8000-000000000021';
DO $$
DECLARE after_state jsonb;
BEGIN
  SELECT jsonb_build_object('id',i.id,'subject_ref',i.subject_ref,'root',i.subject_root_ref,
    'membership',m.id,'member_subject',m.subject_ref,'name',m.declared_name) INTO after_state
  FROM public.instances i JOIN public.civic_memberships m ON m.instance_id=i.id
  WHERE i.id='18500000-0000-4000-8000-000000000021' AND m.account_id='18500000-0000-4000-8000-000000000002';
  IF after_state IS DISTINCT FROM (SELECT attribution FROM fixture185_snapshots WHERE scope='community') THEN
    RAISE EXCEPTION 'reparent changed identity or membership'; END IF;
  IF public.get_effective_instance_config('18500000-0000-4000-8000-000000000021','magistral_embedding_model') IS DISTINCT FROM '"fixture-model-B"'::jsonb
    OR public.get_effective_instance_config('18500000-0000-4000-8000-000000000022','magistral_embedding_model') IS DISTINCT FROM '"fixture-model-A"'::jsonb
    OR public.get_effective_instance_config('18500000-0000-4000-8000-000000000021','party_name') IS NOT NULL THEN
    RAISE EXCEPTION 'reparent changed sibling or imported host identity'; END IF;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"18500000-0000-4000-8000-000000000003","role":"authenticated"}',true);
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM public.civic_contribution_attribution('18500000-0000-4000-8000-000000000021')) THEN
    RAISE EXCEPTION 'new host automatically enrolled'; END IF;
END $$;
RESET ROLE;
-- Detaching the host (same database, no claim of a physical migration)
-- must remove inherited capacity without falling back to JHN.
UPDATE public.instances SET host_instance_id=NULL WHERE id='18500000-0000-4000-8000-000000000021';
DO $$
BEGIN
  IF public.get_effective_instance_config('18500000-0000-4000-8000-000000000021','magistral_embedding_model') IS NOT NULL
    OR public.get_effective_instance_config('18500000-0000-4000-8000-000000000021','community_name') IS DISTINCT FROM '"Fixture Community"'::jsonb THEN
    RAISE EXCEPTION 'detached host fallback or lost local config'; END IF;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"18500000-0000-4000-8000-000000000002","role":"authenticated"}',true);
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.civic_contribution_attribution('18500000-0000-4000-8000-000000000021')) THEN
    RAISE EXCEPTION 'detachment lost attribution'; END IF;
END $$;
RESET ROLE;
-- Archive fixture, without deleting evidence; sibling keeps its own participation.
UPDATE public.instances SET status='archived' WHERE id='18500000-0000-4000-8000-000000000021';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"18500000-0000-4000-8000-000000000002","role":"authenticated"}',true);
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM public.civic_contribution_attribution('18500000-0000-4000-8000-000000000021'))
    OR NOT EXISTS(SELECT 1 FROM public.civic_contribution_attribution('18500000-0000-4000-8000-000000000022')) THEN
    RAISE EXCEPTION 'archive crossed scope or accepted new attribution'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
SELECT 'PASS fixture: three accounts, scoped attribution, no host authority, autonomy, reparent, detach, archive; rolled back' AS result,
 (SELECT count(*) FROM public.instances WHERE canonical_slug LIKE 'fixture-185-%') AS residual_instances,
 (SELECT count(*) FROM auth.users WHERE id IN ('18500000-0000-4000-8000-000000000001','18500000-0000-4000-8000-000000000002','18500000-0000-4000-8000-000000000003')) AS residual_accounts;
