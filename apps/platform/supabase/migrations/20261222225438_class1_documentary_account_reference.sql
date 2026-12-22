-- Cogentia #323: additive class-1 documentary reservation and account binding.
-- Preserve the existing class-1 allocation namespace and historical record_id.
-- Subject and verified account bindings are independent; only an already
-- authorized administrative caller may reserve a Subject or bind it to a
-- verified account. The supplied proof_ref is a reference, NOT a verifier.
ALTER TABLE identity_registry.identities ADD COLUMN account_ref uuid;
UPDATE identity_registry.identities SET account_ref=record_id;
ALTER TABLE identity_registry.identities
 ADD CONSTRAINT identities_account_ref_unique UNIQUE(account_ref),
 ADD CONSTRAINT identities_issuer_record_unique UNIQUE(issuer,record_id);

CREATE TABLE identity_registry.subject_links (
 issuer text NOT NULL,
 subject_ref text NOT NULL CHECK(length(subject_ref) BETWEEN 1 AND 2048),
 record_id uuid NOT NULL UNIQUE,
 PRIMARY KEY(issuer,subject_ref),
 FOREIGN KEY(issuer,record_id) REFERENCES identity_registry.identities(issuer,record_id)
);
ALTER TABLE identity_registry.subject_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON identity_registry.subject_links FROM PUBLIC,anon,authenticated,service_role,identity_registry_worker;

-- Keep the existing worker confined to account-backed identities and ordinary
-- authentication events; documentary provenance remains administrative.
ALTER POLICY registry_worker_select_identities ON identity_registry.identities
 USING (account_ref IS NOT NULL);
ALTER POLICY registry_worker_insert_identities ON identity_registry.identities
 WITH CHECK (account_ref IS NOT NULL AND account_ref=record_id);
ALTER POLICY registry_worker_select_addresses ON identity_registry.email_addresses
 USING (EXISTS(SELECT 1 FROM identity_registry.identities i
  WHERE i.record_id=email_addresses.record_id AND i.account_ref IS NOT NULL));
ALTER POLICY registry_worker_insert_addresses ON identity_registry.email_addresses
 WITH CHECK (EXISTS(SELECT 1 FROM identity_registry.identities i
  WHERE i.record_id=email_addresses.record_id AND i.account_ref IS NOT NULL));
ALTER POLICY registry_worker_select_events ON identity_registry.events
 USING (event_type IN ('allocated','email_linked') AND EXISTS(
  SELECT 1 FROM identity_registry.identities i
  WHERE i.record_id=events.record_id AND i.account_ref IS NOT NULL));
ALTER POLICY registry_worker_insert_events ON identity_registry.events
 WITH CHECK (event_type IN ('allocated','email_linked') AND EXISTS(
  SELECT 1 FROM identity_registry.identities i
  WHERE i.record_id=events.record_id AND i.account_ref IS NOT NULL));

-- All class-1 writes use one transaction-local registry lock in this initial
-- implementation. This is local serialization, not a federated global lock.
-- Retain the old parameter and return shapes. p_record_id is the account ID
-- on the authenticated interface, not the internal reservation ID.
CREATE OR REPLACE FUNCTION identity_registry.allocate(p_record_id uuid,p_issuer text,p_email text,p_proof_ref text)
RETURNS TABLE(code text,created boolean) LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path=pg_catalog AS $fn$
DECLARE existing identity_registry.identities%ROWTYPE; candidate text; attempt integer;
BEGIN
 p_email:=lower(btrim(p_email));
 IF p_record_id IS NULL OR p_issuer IS NULL OR p_issuer !~ '^https://[^/?#]+$' OR
    p_email IS NULL OR length(p_email)>254 OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' OR
    p_proof_ref IS NULL OR length(p_proof_ref)>256 OR p_proof_ref !~ '^[A-Za-z0-9:._-]+$'
 THEN RAISE EXCEPTION 'invalid_verified_identity'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('identity_registry.class1',0));
 SELECT i.* INTO existing FROM identity_registry.identities i WHERE i.account_ref=p_record_id;
 IF FOUND THEN
  IF existing.issuer<>p_issuer OR NOT EXISTS(SELECT 1 FROM identity_registry.email_addresses e
     WHERE e.record_id=existing.record_id AND e.is_primary AND e.email=p_email)
  THEN RAISE EXCEPTION 'identity_conflict'; END IF;
  RETURN QUERY SELECT existing.code,false; RETURN;
 END IF;
 FOR attempt IN 1..128 LOOP
  INSERT INTO identity_registry.identities(record_id,issuer,code,created_at,account_ref)
  VALUES(p_record_id,p_issuer,identity_registry.draw_code(),clock_timestamp(),p_record_id)
  ON CONFLICT DO NOTHING RETURNING identities.code INTO candidate;
  IF FOUND THEN
   INSERT INTO identity_registry.email_addresses(email,record_id,is_primary,proof_ref)
   VALUES(p_email,p_record_id,true,p_proof_ref);
   INSERT INTO identity_registry.events(event_id,record_id,event_type,occurred_at,proof_ref)
   VALUES(gen_random_uuid(),p_record_id,'allocated',clock_timestamp(),p_proof_ref);
   RETURN QUERY SELECT candidate,true; RETURN;
  END IF;
 END LOOP;
 RAISE EXCEPTION '3code_allocation_exhausted';
END $fn$;

CREATE OR REPLACE FUNCTION identity_registry.link_email(p_record_id uuid,p_email text,p_proof_ref text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path=pg_catalog AS $fn$
DECLARE target_id uuid; existing uuid;
BEGIN
 p_email:=lower(btrim(p_email));
 IF p_record_id IS NULL OR p_email IS NULL OR length(p_email)>254 OR
    p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' OR
    p_proof_ref IS NULL OR length(p_proof_ref)>256 OR p_proof_ref !~ '^[A-Za-z0-9:._-]+$'
 THEN RAISE EXCEPTION 'invalid_verified_contact'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('identity_registry.class1',0));
 SELECT i.record_id INTO target_id FROM identity_registry.identities i WHERE i.account_ref=p_record_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'verified_identity_required'; END IF;
 INSERT INTO identity_registry.email_addresses(email,record_id,is_primary,proof_ref)
 VALUES(p_email,target_id,false,p_proof_ref) ON CONFLICT(email) DO NOTHING;
 IF FOUND THEN
  INSERT INTO identity_registry.events(event_id,record_id,event_type,occurred_at,proof_ref)
  VALUES(gen_random_uuid(),target_id,'email_linked',clock_timestamp(),p_proof_ref);
  RETURN true;
 END IF;
 SELECT a.record_id INTO existing FROM identity_registry.email_addresses a WHERE a.email=p_email;
 IF existing IS DISTINCT FROM target_id THEN RAISE EXCEPTION 'email_already_linked'; END IF;
 RETURN false;
END $fn$;

CREATE OR REPLACE FUNCTION identity_registry.resolve_email(p_email text)
RETURNS TABLE(record_id uuid,issuer text,code text) LANGUAGE sql STABLE SECURITY INVOKER
SET search_path=pg_catalog AS $fn$
 SELECT i.account_ref,i.issuer,i.code FROM identity_registry.identities i
 JOIN identity_registry.email_addresses a USING(record_id)
 WHERE a.email=lower(btrim(p_email)) AND i.account_ref IS NOT NULL
$fn$;

-- No account, email, session, or authority is created by documentary reservation.
CREATE FUNCTION identity_registry.reserve_subject(p_issuer text,p_subject_ref text,p_proof_ref text)
RETURNS TABLE(code text,record_id uuid,created boolean) LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path=pg_catalog AS $fn$
DECLARE existing identity_registry.identities%ROWTYPE; candidate text; rid uuid; ts timestamptz; attempt integer;
BEGIN
 IF p_issuer IS NULL OR p_issuer !~ '^https://[^/?#]+$' OR
    p_subject_ref IS NULL OR length(p_subject_ref) NOT BETWEEN 1 AND 2048 OR
    p_proof_ref IS NULL OR length(p_proof_ref) NOT BETWEEN 1 AND 2048
 THEN RAISE EXCEPTION 'invalid_subject_reservation'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('identity_registry.class1',0));
 SELECT i.* INTO existing FROM identity_registry.subject_links s
 JOIN identity_registry.identities i ON i.record_id=s.record_id AND i.issuer=s.issuer
 WHERE s.issuer=p_issuer AND s.subject_ref=p_subject_ref;
 IF FOUND THEN RETURN QUERY SELECT existing.code,existing.record_id,false; RETURN; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.instances i WHERE i.subject_ref=p_subject_ref
  AND i.subject_kind IN ('living_person','deceased_person'))
 THEN RAISE EXCEPTION 'resolved_subject_required'; END IF;
 FOR attempt IN 1..128 LOOP
  rid:=gen_random_uuid(); ts:=clock_timestamp();
  INSERT INTO identity_registry.identities(record_id,issuer,code,created_at)
  VALUES(rid,p_issuer,identity_registry.draw_code(),ts)
  ON CONFLICT DO NOTHING RETURNING identities.code INTO candidate;
  IF FOUND THEN
   INSERT INTO identity_registry.subject_links VALUES(p_issuer,p_subject_ref,rid);
   INSERT INTO identity_registry.events(event_id,record_id,event_type,occurred_at,proof_ref)
   VALUES(gen_random_uuid(),rid,'subject_reserved',ts,p_proof_ref);
   RETURN QUERY SELECT candidate,rid,true; RETURN;
  END IF;
 END LOOP;
 RAISE EXCEPTION '3code_allocation_exhausted';
END $fn$;

-- Administrative binding only. A trusted caller must independently verify the
-- account, email and Subject linkage; this function validates only the data
-- contract and the atomic consistency of the already verified claim.
CREATE FUNCTION identity_registry.bind_verified_subject(p_issuer text,p_subject_ref text,p_account_ref uuid,p_email text,p_proof_ref text)
RETURNS TABLE(code text,record_id uuid,created boolean) LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path=pg_catalog AS $fn$
DECLARE s identity_registry.identities%ROWTYPE; a identity_registry.identities%ROWTYPE; target uuid;
BEGIN
 p_email:=lower(btrim(p_email));
 IF p_issuer IS NULL OR p_issuer !~ '^https://[^/?#]+$' OR
    p_subject_ref IS NULL OR length(p_subject_ref) NOT BETWEEN 1 AND 2048 OR
    p_account_ref IS NULL OR p_email IS NULL OR length(p_email)>254 OR
    p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' OR
    p_proof_ref IS NULL OR length(p_proof_ref) NOT BETWEEN 1 AND 2048
 THEN RAISE EXCEPTION 'verified_binding_required'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('identity_registry.class1',0));
 IF NOT EXISTS(SELECT 1 FROM public.instances i WHERE i.subject_ref=p_subject_ref
  AND i.subject_kind IN ('living_person','deceased_person'))
 THEN RAISE EXCEPTION 'resolved_subject_required'; END IF;
 SELECT i.* INTO s FROM identity_registry.subject_links r
 JOIN identity_registry.identities i ON i.record_id=r.record_id AND i.issuer=r.issuer
 WHERE r.issuer=p_issuer AND r.subject_ref=p_subject_ref;
 SELECT i.* INTO a FROM identity_registry.identities i WHERE i.account_ref=p_account_ref;
 IF a.record_id IS NOT NULL AND a.issuer<>p_issuer THEN RAISE EXCEPTION 'issuer_conflict'; END IF;
 IF s.record_id IS NOT NULL AND s.account_ref IS NOT NULL AND s.account_ref<>p_account_ref
 THEN RAISE EXCEPTION 'subject_account_conflict'; END IF;
 IF s.record_id IS NOT NULL AND a.record_id IS NOT NULL AND s.record_id<>a.record_id
 THEN RAISE EXCEPTION 'allocation_conflict'; END IF;
 IF s.record_id IS NULL AND a.record_id IS NULL THEN RAISE EXCEPTION 'existing_allocation_required'; END IF;
 IF a.record_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM identity_registry.email_addresses e
  WHERE e.email=p_email AND e.record_id=a.record_id)
 THEN RAISE EXCEPTION 'verified_email_conflict'; END IF;
 IF s.record_id IS NOT NULL AND a.record_id IS NOT NULL THEN
  RETURN QUERY SELECT s.code,s.record_id,false; RETURN;
 END IF;
 target:=coalesce(s.record_id,a.record_id);
 IF a.record_id IS NULL THEN
  UPDATE identity_registry.identities i SET account_ref=p_account_ref
  WHERE i.record_id=target AND i.account_ref IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'account_binding_conflict'; END IF;
  INSERT INTO identity_registry.email_addresses(email,record_id,is_primary,proof_ref)
  VALUES(p_email,target,true,p_proof_ref);
 ELSE
  IF EXISTS(SELECT 1 FROM identity_registry.subject_links r WHERE r.record_id=target)
  THEN RAISE EXCEPTION 'subject_binding_conflict'; END IF;
  INSERT INTO identity_registry.subject_links VALUES(p_issuer,p_subject_ref,target);
 END IF;
 INSERT INTO identity_registry.events(event_id,record_id,event_type,occurred_at,proof_ref)
 VALUES(gen_random_uuid(),target,'subject_account_bound',clock_timestamp(),p_proof_ref);
 RETURN QUERY SELECT i.code,i.record_id,true FROM identity_registry.identities i WHERE i.record_id=target;
END $fn$;
REVOKE ALL ON FUNCTION identity_registry.reserve_subject(text,text,text),
 identity_registry.bind_verified_subject(text,text,uuid,text,text)
 FROM PUBLIC,anon,authenticated,service_role,identity_registry_worker;
