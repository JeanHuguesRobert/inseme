// Generate a rollback-only, real-schema test for Cogentia #323.
// Administrative fixture only: one existing owner is reused as FK target;
// no account is created, no existing row changes, no identifier is printed.
import {randomUUID} from "node:crypto";
import {planSituatedDocumentaryImport,renderSituatedDocumentaryImportSql} from "../packages/cop-host/src/entities/documentary-register.js";
const observerId=randomUUID(), outsiderId=randomUUID(), slug="fixture-"+observerId.replaceAll("-","").slice(0,20);
const observerRef="twin:"+slug, issuer="https://"+slug+".invalid";
const opts={observerId,observerRef,observerSlug:slug,actorRef:"assistant:fixture",recordedAt:new Date().toISOString()};
const source="https://github.com/example/corpus/blob/"+"a".repeat(40)+"/fixture.json";
const subject={namespace:slug,id:"person",name:"Synthetic subject",subject_kind:"living_person"};
function plan(key,visibility,suffix,kind="identity"){
 return planSituatedDocumentaryImport({schema:"subject-directory.references/v1",subject:{...subject,representation_id:key},visibility,open_identity:visibility==="open"&&kind==="identity",references:[{kind,visibility,source_ref:source+"#"+suffix}]},opts);
}
const a=plan("a","restricted","a"), b=plan("b","open","b"), rev=plan("a","restricted","revision","own_interaction");
const lit=s=>"'"+s.replaceAll("'","''")+"'";
const sr=lit(a.identity.subject_ref), ra=lit(a.identity.representation_ref), rb=lit(b.identity.representation_ref);
const q=lit(issuer), ob=lit(observerId), out=lit(outsiderId), or=lit(observerRef), sl=lit(slug);
const receipts=[a,b,rev].map(p=>lit(p.event.idempotency_key)).join(",");
const run=p=>"EXECUTE $plan$"+renderSituatedDocumentaryImportSql(p).split("\nSELECT jsonb_build_object(")[0]+"$plan$;";
const instances="(SELECT count(*) FROM public.instances WHERE subject_ref="+sr+")";
const refs="(SELECT count(*) FROM public.documentary_references d JOIN public.instances i ON i.id=d.instance_id WHERE i.subject_ref="+sr+")";
const events="(SELECT count(*) FROM public.cop_event_log WHERE idempotency_key IN ("+receipts+"))";
const test=(label,i,r,e)=>" IF "+instances+"<>"+i+" OR "+refs+"<>"+r+" OR "+events+"<>"+e+" THEN RAISE EXCEPTION '"+label+": instances=%, references=%, receipts=%',"+instances+","+refs+","+events+"; END IF;";
const lines=[
"DO $qualification$",
"DECLARE owner_id uuid; code_a text; code_b text; replay record;",
"BEGIN",
" BEGIN",
" SELECT i.principal_id INTO STRICT owner_id FROM identity_registry.representation_codes c JOIN public.instances i ON i.id=c.instance_id AND i.subject_root_ref=c.representation_ref JOIN public.users u ON u.id=i.principal_id WHERE i.status='autonomous';",
" INSERT INTO public.instances(id,canonical_slug,display_name,subject_ref,subject_root_ref,status,principal_id,is_claimable) VALUES("+ob+"::uuid,"+sl+",'Synthetic observer','subject:'||replace("+ob+",'-',''),"+or+",'autonomous',owner_id,false);",
run(a),run(b),run(a),test("import_multiplicity_failed",2,2,2),
" SELECT code INTO STRICT code_a FROM identity_registry.allocate_representation("+q+","+ra+",'fixture:source');",
" SELECT code INTO STRICT code_b FROM identity_registry.allocate_representation("+q+","+rb+",'fixture:source');",
" IF code_a=code_b OR (SELECT count(*) FROM identity_registry.list_representations("+q+","+sr+"))<>2 THEN RAISE EXCEPTION 'code_multiplicity_failed'; END IF;",
run(rev),
" SELECT * INTO replay FROM identity_registry.allocate_representation("+q+","+ra+",'fixture:revision');",
" IF replay.created OR replay.code<>code_a THEN RAISE EXCEPTION 'stable_revision_failed'; END IF;",test("revision_or_replay_failed",2,3,3),
" PERFORM set_config('request.jwt.claim.sub','',true); PERFORM set_config('request.jwt.claims','{\"role\":\"anon\"}',true); EXECUTE 'SET LOCAL ROLE anon';",
test("anon_visibility_failed",1,1,0),
" IF EXISTS(SELECT 1 FROM public.instances WHERE subject_root_ref="+ra+") THEN RAISE EXCEPTION 'anon_private_identity_leak'; END IF;",
" EXECUTE 'RESET ROLE';",
" PERFORM set_config('request.jwt.claim.sub',"+out+",true); PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',"+out+")::text,true); EXECUTE 'SET LOCAL ROLE authenticated';",
test("outsider_visibility_failed",1,1,1),
" IF EXISTS(SELECT 1 FROM public.instances WHERE subject_root_ref="+ra+") THEN RAISE EXCEPTION 'outsider_private_identity_leak'; END IF;",
" EXECUTE 'RESET ROLE';",
" PERFORM set_config('request.jwt.claim.sub',owner_id::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',owner_id)::text,true); EXECUTE 'SET LOCAL ROLE authenticated';",
" IF auth.uid() IS DISTINCT FROM owner_id THEN RAISE EXCEPTION 'owner_binding_failed'; END IF;",test("owner_visibility_failed",2,3,3),
" EXECUTE 'RESET ROLE';",
" RAISE SQLSTATE 'PZ009' USING MESSAGE='rollback successful multi-Double qualification';",
" EXCEPTION WHEN SQLSTATE 'PZ009' THEN NULL;",
" END;",
" IF EXISTS(SELECT 1 FROM public.instances WHERE id="+ob+"::uuid OR subject_ref="+sr+") OR EXISTS(SELECT 1 FROM identity_registry.representation_codes WHERE issuer="+q+") OR EXISTS(SELECT 1 FROM public.cop_event_log WHERE idempotency_key IN ("+receipts+")) THEN RAISE EXCEPTION 'fixture_residue'; END IF;",
"END $qualification$;",
"SELECT 'PASS: multiple imports, idempotent replay, distinct codes, stable revision, anon/outsider/owner visibility, no residue' AS qualification;"
];
console.log(lines.join("\n"));
