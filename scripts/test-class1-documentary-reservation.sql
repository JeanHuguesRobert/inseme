-- Cogentia #323: isolated proof of the class-1 storage design.
-- This is a qualification prototype, NOT a migration or an authentication path.
-- A single allocation namespace retains code + record identity; private links
-- associate a Subject and a verified account independently. No production data.
DO $qualification$
DECLARE
 v_issuer text:='https://class1-fixture.invalid';
 legacy_id uuid:=gen_random_uuid(); doc_account uuid:=gen_random_uuid();
 other_account uuid:=gen_random_uuid(); conflicting_account uuid:=gen_random_uuid();
 doc record; again record; linked record; old record; before_count integer;
BEGIN
 BEGIN
  CREATE TEMP TABLE f1_identities (
    LIKE identity_registry.identities INCLUDING ALL,
    account_ref uuid UNIQUE
  ) ON COMMIT DROP;
  ALTER TABLE pg_temp.f1_identities ADD UNIQUE(issuer,record_id);
  CREATE TEMP TABLE f1_subjects (
    issuer text NOT NULL, subject_ref text NOT NULL, record_id uuid NOT NULL UNIQUE,
    PRIMARY KEY(issuer,subject_ref),
    FOREIGN KEY(issuer,record_id) REFERENCES pg_temp.f1_identities(issuer,record_id)
  ) ON COMMIT DROP;
  CREATE TEMP TABLE f1_email (
    email text PRIMARY KEY, record_id uuid NOT NULL REFERENCES pg_temp.f1_identities(record_id)
  ) ON COMMIT DROP;
  CREATE TEMP TABLE f1_events (
    event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    record_id uuid NOT NULL REFERENCES pg_temp.f1_identities(record_id),
    event_type text NOT NULL, proof_ref text NOT NULL
  ) ON COMMIT DROP;
  CREATE TEMP TABLE f1_draws (n integer PRIMARY KEY, code text NOT NULL) ON COMMIT DROP;

  -- Candidate reference reservation; the caller must already have resolved an
  -- authorized Subject in Inseme. The draw source is deterministic here only.
  EXECUTE $reserve$
    CREATE FUNCTION pg_temp.reserve_subject(p_issuer text,p_subject text,p_proof text)
    RETURNS TABLE(code text,record_id uuid,created boolean)
    LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
    DECLARE v_record pg_temp.f1_identities%ROWTYPE; v_draw text; v_id uuid; attempt integer;
    BEGIN
      IF coalesce(p_subject,'')='' OR coalesce(p_proof,'')='' THEN RAISE EXCEPTION 'missing_reference_or_proof'; END IF;
      SELECT i.* INTO v_record FROM pg_temp.f1_subjects s JOIN pg_temp.f1_identities i USING(record_id)
        WHERE s.issuer=p_issuer AND s.subject_ref=p_subject;
      IF FOUND THEN RETURN QUERY SELECT v_record.code,v_record.record_id,false; RETURN; END IF;
      FOR attempt IN 1..128 LOOP
        DELETE FROM pg_temp.f1_draws WHERE n=(SELECT min(n) FROM pg_temp.f1_draws) RETURNING f1_draws.code INTO STRICT v_draw;
        v_id:=gen_random_uuid();
        INSERT INTO pg_temp.f1_identities(record_id,issuer,code,created_at)
          VALUES(v_id,p_issuer,v_draw,clock_timestamp()) ON CONFLICT DO NOTHING;
        IF FOUND THEN
          INSERT INTO pg_temp.f1_subjects VALUES(p_issuer,p_subject,v_id);
          INSERT INTO pg_temp.f1_events(record_id,event_type,proof_ref) VALUES(v_id,'subject_reserved',p_proof);
          RETURN QUERY SELECT v_draw,v_id,true; RETURN;
        END IF;
      END LOOP;
      RAISE EXCEPTION 'allocation_exhausted';
    END $fn$
  $reserve$;

  -- Candidate verified link; this function deliberately does not verify a
  -- credential. Only the trusted caller may establish the proof beforehand.
  -- If both sides have different allocations, preserve both and report conflict.
  EXECUTE $bind$
    CREATE FUNCTION pg_temp.bind_account(p_issuer text,p_subject text,p_account uuid,p_email text,p_proof text)
    RETURNS TABLE(code text,record_id uuid,created boolean)
    LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
    DECLARE s pg_temp.f1_identities%ROWTYPE; a pg_temp.f1_identities%ROWTYPE; target uuid;
    BEGIN
      IF p_account IS NULL OR coalesce(p_proof,'')='' OR coalesce(p_email,'')='' THEN RAISE EXCEPTION 'verified_binding_required'; END IF;
      SELECT i.* INTO s FROM pg_temp.f1_subjects r JOIN pg_temp.f1_identities i USING(record_id)
        WHERE r.issuer=p_issuer AND r.subject_ref=p_subject;
      SELECT i.* INTO a FROM pg_temp.f1_identities i WHERE i.account_ref=p_account;
      IF a.record_id IS NOT NULL AND a.issuer<>p_issuer THEN RAISE EXCEPTION 'issuer_conflict'; END IF;
      IF s.record_id IS NOT NULL AND s.account_ref IS NOT NULL AND s.account_ref<>p_account THEN RAISE EXCEPTION 'subject_account_conflict'; END IF;
      IF s.record_id IS NOT NULL AND a.record_id IS NOT NULL AND s.record_id<>a.record_id THEN RAISE EXCEPTION 'allocation_conflict'; END IF;
      IF s.record_id IS NULL AND a.record_id IS NULL THEN RAISE EXCEPTION 'existing_allocation_required'; END IF;
      IF a.record_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM pg_temp.f1_email e WHERE e.email=p_email AND e.record_id=a.record_id) THEN RAISE EXCEPTION 'verified_email_conflict'; END IF;
      IF s.record_id IS NOT NULL AND a.record_id IS NOT NULL THEN RETURN QUERY SELECT s.code,s.record_id,false; RETURN; END IF;
      target:=coalesce(s.record_id,a.record_id);
      IF a.record_id IS NULL THEN
        UPDATE pg_temp.f1_identities i SET account_ref=p_account WHERE i.record_id=target AND i.account_ref IS NULL;
        IF NOT FOUND THEN RAISE EXCEPTION 'account_binding_conflict'; END IF;
        INSERT INTO pg_temp.f1_email VALUES(p_email,target);
      ELSE
        INSERT INTO pg_temp.f1_subjects VALUES(p_issuer,p_subject,target);
      END IF;
      INSERT INTO pg_temp.f1_events(record_id,event_type,proof_ref) VALUES(target,'subject_account_bound',p_proof);
      RETURN QUERY SELECT i.code,i.record_id,true FROM pg_temp.f1_identities i WHERE i.record_id=target;
    END $fn$
  $bind$;

  -- Existing authenticated allocation (synthetic), preserved without rewriting.
  INSERT INTO pg_temp.f1_identities(record_id,issuer,code,created_at,account_ref)
    VALUES(legacy_id,v_issuer,'100000001',clock_timestamp(),legacy_id);
  INSERT INTO pg_temp.f1_email VALUES('legacy@example.invalid',legacy_id);
  INSERT INTO pg_temp.f1_events(record_id,event_type,proof_ref) VALUES(legacy_id,'allocated','fixture-legacy');
  INSERT INTO pg_temp.f1_draws VALUES(1,'100000001'),(2,'100000002'),(3,'100000003');
  SELECT * INTO doc FROM pg_temp.reserve_subject(v_issuer,'subject:fixture:documentary','fixture-source');
  IF doc.code<>'100000002' OR NOT doc.created OR
     EXISTS(SELECT 1 FROM pg_temp.f1_identities i WHERE i.record_id=doc.record_id AND i.account_ref IS NOT NULL) OR
     EXISTS(SELECT 1 FROM pg_temp.f1_email e WHERE e.record_id=doc.record_id) THEN RAISE EXCEPTION 'documentary_reservation_failed'; END IF;
  SELECT * INTO again FROM pg_temp.reserve_subject(v_issuer,'subject:fixture:documentary','fixture-replay');
  IF again.created OR again.code<>doc.code OR again.record_id<>doc.record_id OR (SELECT count(*) FROM pg_temp.f1_draws)<>1 THEN RAISE EXCEPTION 'subject_replay_failed'; END IF;
  -- Documentary first: verified account linkage reuses record and code.
  SELECT * INTO linked FROM pg_temp.bind_account(v_issuer,'subject:fixture:documentary',doc_account,'documentary@example.invalid','fixture-verified');
  IF NOT linked.created OR linked.record_id<>doc.record_id OR linked.code<>doc.code THEN RAISE EXCEPTION 'documentary_first_failed'; END IF;
  SELECT * INTO again FROM pg_temp.bind_account(v_issuer,'subject:fixture:documentary',doc_account,'documentary@example.invalid','fixture-replay');
  IF again.created OR again.code<>doc.code THEN RAISE EXCEPTION 'binding_replay_failed'; END IF;
  -- Authenticated first: attach a Subject to the previously issued code.
  SELECT * INTO old FROM pg_temp.bind_account(v_issuer,'subject:fixture:legacy',legacy_id,'legacy@example.invalid','fixture-verified');
  IF NOT old.created OR old.record_id<>legacy_id OR old.code<>'100000001' THEN RAISE EXCEPTION 'legacy_binding_failed'; END IF;
  -- Independently allocated identities must not be silently merged.
  SELECT * INTO again FROM pg_temp.reserve_subject(v_issuer,'subject:fixture:conflict','fixture-source');
  INSERT INTO pg_temp.f1_identities(record_id,issuer,code,created_at,account_ref)
    VALUES(conflicting_account,v_issuer,'100000004',clock_timestamp(),conflicting_account);
  INSERT INTO pg_temp.f1_email VALUES('conflict@example.invalid',conflicting_account);
  SELECT count(*) INTO before_count FROM pg_temp.f1_events;
  BEGIN
    PERFORM pg_temp.bind_account(v_issuer,'subject:fixture:conflict',conflicting_account,'conflict@example.invalid','fixture-verified');
    RAISE EXCEPTION 'conflict_not_detected';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'allocation_conflict' THEN RAISE; END IF;
  END;
  -- Failed email insertion rolls back the account link and its journal.
  BEGIN
    PERFORM pg_temp.bind_account(v_issuer,'subject:fixture:conflict',other_account,'legacy@example.invalid','fixture-verified');
    RAISE EXCEPTION 'email_conflict_not_detected';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  IF (SELECT count(*) FROM pg_temp.f1_identities)<>4 OR (SELECT count(*) FROM pg_temp.f1_events)<>before_count OR
     EXISTS(SELECT 1 FROM pg_temp.f1_identities i WHERE i.account_ref=other_account) OR
     NOT EXISTS(SELECT 1 FROM pg_temp.f1_identities i WHERE i.record_id=legacy_id AND i.code='100000001') OR
     NOT EXISTS(SELECT 1 FROM pg_temp.f1_identities i WHERE i.record_id=again.record_id AND i.code=again.code AND i.account_ref IS NULL) THEN
    RAISE EXCEPTION 'conflict_atomicity_failed';
  END IF;
  RAISE SQLSTATE 'PZ004' USING MESSAGE='rollback successful class1 prototype';
 EXCEPTION WHEN SQLSTATE 'PZ004' THEN NULL;
 END;
 IF to_regclass('pg_temp.f1_identities') IS NOT NULL OR to_regprocedure('pg_temp.bind_account(text,text,uuid,text,text)') IS NOT NULL THEN
   RAISE EXCEPTION 'fixture_residue';
 END IF;
END $qualification$;
SELECT 'PASS: shared class1 namespace; no account on documentary reservation; replay; documentary-first link; account-first link; preserved historical code; conflict without merge; rollback on email conflict; no fixture residue' AS qualification;
