-- Cogentia #323: qualify installed class-2 allocation on session-local
-- copies of actual function definitions, with a deterministic draw fixture.
-- No production records, ACLs, schema or generator are modified.
DO $qualification$
DECLARE
 definition text; a record; b record; c record; replay record;
 ia uuid:=gen_random_uuid(); ib uuid:=gen_random_uuid(); ic uuid:=gen_random_uuid();
 ra text:='twin:fixture:a'; rb text:='twin:fixture:b'; rc text:='twin:fixture:c';
 v_issuer text:='https://class2-fixture.invalid';
 v_other text:='https://other-fixture.invalid';
BEGIN
 BEGIN
  CREATE TEMP TABLE fixture_instances (
    id uuid PRIMARY KEY, subject_root_ref text NOT NULL, metadata jsonb NOT NULL,
    status text NOT NULL, principal_id uuid, subject_ref text NOT NULL,
    documentary_visibility text NOT NULL
  ) ON COMMIT DROP;
  CREATE TEMP TABLE fixture_codes (LIKE identity_registry.representation_codes INCLUDING ALL) ON COMMIT DROP;
  CREATE TEMP TABLE fixture_events (LIKE identity_registry.representation_events INCLUDING ALL) ON COMMIT DROP;
  ALTER TABLE pg_temp.fixture_events ADD FOREIGN KEY(record_id) REFERENCES pg_temp.fixture_codes(record_id);
  ALTER TABLE pg_temp.fixture_events ADD CHECK(proof_ref <> 'fixture-fail');
  CREATE TEMP TABLE fixture_draws (n integer PRIMARY KEY, code text NOT NULL) ON COMMIT DROP;
  EXECUTE $draw$
    CREATE FUNCTION pg_temp.draw_code() RETURNS text LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog AS $fn$
    DECLARE result text;
    BEGIN
      DELETE FROM pg_temp.fixture_draws WHERE n=(SELECT min(n) FROM pg_temp.fixture_draws) RETURNING code INTO STRICT result;
      RETURN result;
    END $fn$
  $draw$;
  -- The allocator may use the dedicated class-2 draw helper introduced by
  -- migration 20261222215706, or the original common class-1 draw.
  EXECUTE $draw2$
    CREATE FUNCTION pg_temp.draw_representation_code() RETURNS text LANGUAGE sql VOLATILE SET search_path=pg_catalog AS $fn$
      SELECT '2'||substr(pg_temp.draw_code(),2)
    $fn$
  $draw2$;
  -- Clone current deployed logic; only relation/function names are remapped.
  SELECT pg_get_functiondef('identity_registry.allocate_representation(text,text,text)'::regprocedure) INTO STRICT definition;
  definition:=replace(replace(replace(replace(replace(replace(definition,
    'identity_registry.allocate_representation','pg_temp.allocate_representation'),
    'identity_registry.representation_codes','pg_temp.fixture_codes'),
    'identity_registry.representation_events','pg_temp.fixture_events'),
    'identity_registry.draw_code','pg_temp.draw_code'),
    'identity_registry.draw_representation_code','pg_temp.draw_representation_code'),
    'public.instances','pg_temp.fixture_instances');
  IF definition LIKE '%identity_registry.%' OR definition LIKE '%public.instances%' THEN
    RAISE EXCEPTION 'fixture_remapping_incomplete';
  END IF;
  EXECUTE definition;
  SELECT pg_get_functiondef('identity_registry.resolve_representation(text,text)'::regprocedure) INTO STRICT definition;
  definition:=replace(replace(replace(definition,
    'identity_registry.resolve_representation','pg_temp.resolve_representation'),
    'identity_registry.representation_codes','pg_temp.fixture_codes'),
    'public.instances','pg_temp.fixture_instances');
  IF definition LIKE '%identity_registry.%' OR definition LIKE '%public.instances%' THEN
    RAISE EXCEPTION 'fixture_resolver_remapping_incomplete';
  END IF;
  EXECUTE definition;
  INSERT INTO pg_temp.fixture_instances VALUES
    (ia,ra,'{"documentary_only":true,"observer_ref":"twin:fixture"}','provisional',NULL,'subject:fixture:s','restricted'),
    (ib,rb,'{"documentary_only":true,"observer_ref":"twin:fixture"}','provisional',NULL,'subject:fixture:s','restricted'),
    (ic,rc,'{"documentary_only":true,"observer_ref":"twin:fixture"}','provisional',NULL,'subject:fixture:s','restricted');
  INSERT INTO pg_temp.fixture_draws VALUES
    (1,'100000001'),(2,'100000001'),(3,'100000002'),(4,'100000003'),(5,'100000001');
  SELECT * INTO a FROM pg_temp.allocate_representation(v_issuer,ra,'fixture-a');
  SELECT * INTO b FROM pg_temp.allocate_representation(v_issuer,rb,'fixture-b');
  IF a.code<>'200000001' OR b.code<>'200000002' OR NOT a.created OR NOT b.created
     OR (SELECT count(*) FROM pg_temp.fixture_draws)<>2 THEN
    RAISE EXCEPTION 'forced_collision_retry_failed';
  END IF;
  SELECT * INTO replay FROM pg_temp.allocate_representation(v_issuer,ra,'fixture-replay');
  IF replay.created OR replay.code<>a.code OR (SELECT count(*) FROM pg_temp.fixture_draws)<>2 THEN
    RAISE EXCEPTION 'idempotent_replay_failed';
  END IF;
  BEGIN
    PERFORM pg_temp.allocate_representation(v_issuer,rc,'fixture-fail');
    RAISE EXCEPTION 'journal_failure_not_detected';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF EXISTS(SELECT 1 FROM pg_temp.fixture_codes WHERE representation_ref=rc)
     OR (SELECT count(*) FROM pg_temp.fixture_events)<>2
     OR (SELECT count(*) FROM pg_temp.fixture_draws)<>2 THEN
    RAISE EXCEPTION 'journal_rollback_failed';
  END IF;
  SELECT * INTO c FROM pg_temp.allocate_representation(v_issuer,rc,'fixture-c');
  IF c.code<>'200000003' OR NOT c.created THEN RAISE EXCEPTION 'recovery_failed'; END IF;
  SELECT * INTO replay FROM pg_temp.allocate_representation(v_other,ra,'fixture-other-issuer');
  IF replay.code<>a.code OR NOT replay.created THEN RAISE EXCEPTION 'issuer_scope_failed'; END IF;
  DELETE FROM pg_temp.fixture_instances WHERE id=ia;
  IF EXISTS(SELECT 1 FROM pg_temp.resolve_representation(v_issuer,a.code))
     OR NOT EXISTS(SELECT 1 FROM pg_temp.fixture_codes f WHERE f.code=a.code AND f.issuer=v_issuer)
     OR (SELECT count(*) FROM pg_temp.fixture_events)<>4 THEN
    RAISE EXCEPTION 'historical_reservation_failed';
  END IF;
  -- Reuse the old textual reference with a different instance must not acquire its code.
  INSERT INTO pg_temp.fixture_instances VALUES
    (gen_random_uuid(),ra,'{"documentary_only":true,"observer_ref":"twin:fixture"}','provisional',NULL,'subject:fixture:s','restricted');
  BEGIN
    PERFORM pg_temp.allocate_representation(v_issuer,ra,'fixture-conflict');
    RAISE EXCEPTION 'binding_conflict_not_detected';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'representation_binding_conflict' THEN RAISE; END IF;
  END;
  RAISE SQLSTATE 'PZ003' USING MESSAGE='rollback successful isolated class2 qualification';
 EXCEPTION WHEN SQLSTATE 'PZ003' THEN NULL;
 END;
 IF to_regclass('pg_temp.fixture_codes') IS NOT NULL OR to_regprocedure('pg_temp.allocate_representation(text,text,text)') IS NOT NULL THEN
   RAISE EXCEPTION 'fixture_residue';
 END IF;
END $qualification$;
SELECT 'PASS: forced collision/retry; idempotent replay; journal failure rollback; recovery; issuer isolation; historical reservation; binding conflict; no fixture residue' AS qualification;
