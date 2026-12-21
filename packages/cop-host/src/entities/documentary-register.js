/**
 * Minimal documentary Subject register projection.
 * A deliberately public documentary seed is an immutable, versioned source; no account or agent is created.
 * The initial import is one semantic Act, persisted through the existing COP append RPC.
 * Deliberately rejects changes to an existing projection: correction requires a new governed act.
 */
import { randomUUID } from "node:crypto";
import { hashPayload } from "../../../cop-core/src/cop-event-envelope.js";
import {
  createFractalogActRecord,
  fractalogRecordToCopEnvelope,
} from "../../../cop-core/src/fractalog.js";

const token = /^[a-z0-9][a-z0-9-]*$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const documentaryKinds = new Set(["deceased_person", "living_person"]);
const pinned = /^https:\/\/github\.com\/[^/]+\/[^/]+\/blob\/[0-9a-f]{40}\//;
function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}

export function planDocumentaryRegister(seed, options) {
  const { observerRef, observerId, observerSlug, sourceUri, actorRef, recordedAt } = options;
  requireThat(
    seed.schema === "subject-directory.seed/v1" && seed.visibility === "open",
    "public seed required"
  );
  requireThat(
    token.test(seed.namespace) && token.test(seed.register) && token.test(observerSlug),
    "invalid namespace"
  );
  requireThat(
    uuid.test(observerId) && observerRef && actorRef && pinned.test(sourceUri),
    "observer, actor and pinned source required"
  );
  requireThat(Number.isFinite(Date.parse(recordedAt)), "recording time required");
  const subjects = new Map();
  const evidence = (a) =>
    requireThat(
      Object.hasOwn(seed.sources, a.source) && a.locator && a.status,
      "unresolved evidence"
    );
  for (const source of Object.values(seed.sources))
    requireThat(pinned.test(source.uri), "unpinned evidence");
  for (const s of seed.subjects) {
    requireThat(
      token.test(s.id) && !subjects.has(s.id) && s.name && documentaryKinds.has(s.subject_kind),
      "invalid or repeated documentary subject"
    );
    requireThat(s.assertions.length > 0, "source evidence required");
    s.assertions.forEach(evidence);
    subjects.set(s.id, s);
  }
  const previous = seed.extends ?? null;
  const previousIds = new Set();
  if (previous) {
    requireThat(
      uuid.test(previous.receipt_id) &&
        Array.isArray(previous.subject_ids) &&
        previous.subject_ids.length > 0,
      "invalid previous receipt"
    );
    for (const id of previous.subject_ids) {
      requireThat(
        token.test(id) && !subjects.has(id) && !previousIds.has(id),
        "invalid previous subject"
      );
      previousIds.add(id);
    }
  }
  const known = (id) => subjects.has(id) || previousIds.has(id);
  const relIds = new Set();
  for (const r of seed.relationships) {
    requireThat(
      token.test(r.id) &&
        !relIds.has(r.id) &&
        known(r.subject) &&
        known(r.object) &&
        (subjects.has(r.subject) || subjects.has(r.object)),
      "invalid relation"
    );
    evidence(r);
    relIds.add(r.id);
  }
  const ref = (id) => `subject:${seed.namespace}:${id}`;
  const datasetHash = hashPayload(seed);
  const scope = `${observerSlug}:${seed.namespace}:${seed.register}`;
  const key = `documentary-register:${scope}:${datasetHash}`;
  const rows = seed.subjects.map((s) => {
    const relations = seed.relationships
      .filter((r) => r.subject === s.id || r.object === s.id)
      .map((r) => ({
        ...r,
        subject_ref: ref(r.subject),
        object_ref: ref(r.object),
      }));
    return {
      canonical_slug: `${observerSlug}-${seed.namespace}-${s.id}`,
      display_name: s.name,
      bot_name: s.name, // required legacy column, no logical agent provisioned
      subject_ref: ref(s.id),
      subject_root_ref: `twin:${observerSlug}:documentary:${seed.namespace}:${s.id}`,
      host_instance_id: observerId,
      principal_id: null,
      status: "provisional",
      deployment_kind: "personal",
      subject_kind: s.subject_kind,
      is_claimable: false,
      metadata: {
        documentary_only: true,
        observer_ref: observerRef,
        documentary_register: {
          schema: seed.schema,
          register: seed.register,
          namespace: seed.namespace,
          source_uri: sourceUri,
          dataset_hash: datasetHash,
          subject: s,
          relationships: relations,
          sources: seed.sources,
        },
      },
    };
  });
  const record = createFractalogActRecord({
    record_id: `flr:${key}`,
    act_id: `act:${key}`,
    act_kind: previous
      ? "subject.documentary-register.extend"
      : "subject.documentary-register.seed",
    act_phase: "committed",
    owner_instance_ref: observerRef,
    owner_instance_id: observerId,
    time: { recorded_at: recordedAt },
    authority: {
      basis: "explicit principal request in conversation",
      execution_path: "authenticated Supabase administrative connector",
      cop_mandate_verified: false,
    },
    trace: { dataset_hash: datasetHash, source_uri: sourceUri, dataset: seed },
    effect: { projection: "public.instances", subject_refs: rows.map((r) => r.subject_ref), rows },
    ...(previous ? { links: [{ kind: "extends", event_id: previous.receipt_id }] } : {}),
    visibility: "open",
    idempotency_key: key,
  });
  const event = fractalogRecordToCopEnvelope(record, {
    topic_id: `subject-directory:${scope}`,
    actor_ref: actorRef,
    subject_ref: observerRef,
    ...(previous ? { causation_id: previous.receipt_id } : {}),
  });
  return {
    rows,
    event,
    datasetHash,
    observerId,
    ...(previous
      ? { previous: { receipt_id: previous.receipt_id, subject_refs: [...previousIds].map(ref) } }
      : {}),
  };
}

// Only for the explicit administrative import of an already authorized public documentary seed.
// One transaction, no DDL, no users changes, no destructive writes, no automatic correction.
export function renderDocumentaryRegisterSql(plan) {
  const { rows, event, observerId, datasetHash, previous } = plan;
  const literal = (x) => "'" + String(x).replaceAll("'", "''") + "'";
  const json = (x) => literal(JSON.stringify(x)) + "::jsonb";
  const eventId = randomUUID();
  return `DO $documentary$
DECLARE
  input jsonb := ${json(rows)};
  e public.cop_event_log;
  r jsonb;
  existing public.instances;
  expected_metadata jsonb;
  seen integer := 0;
  prior_ref text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(${literal(event.topic.id)}, 0));
  IF NOT EXISTS (SELECT 1 FROM public.instances i JOIN public.users u ON u.id=i.principal_id
                 WHERE i.id=${literal(observerId)}::uuid AND i.status='autonomous') THEN
    RAISE EXCEPTION 'observer account binding missing';
  END IF;
  ${
    previous
      ? `IF NOT EXISTS (
    SELECT 1 FROM public.cop_event_log
     WHERE event_id=${literal(previous.receipt_id)}::uuid AND topic_id=${literal(event.topic.id)}
       AND event_type='fractalog.act-record/v1'
       AND payload->>'owner_instance_id'=${literal(observerId)}
  ) THEN RAISE EXCEPTION 'previous register receipt missing'; END IF;
  FOR prior_ref IN SELECT value FROM jsonb_array_elements_text(${json(previous.subject_refs)}) LOOP
    IF (SELECT count(*) FROM public.instances
         WHERE host_instance_id=${literal(observerId)}::uuid AND subject_ref=prior_ref
           AND metadata->>'recording_event_id'=${literal(previous.receipt_id)}
           AND metadata->>'documentary_only'='true') <> 1
    THEN RAISE EXCEPTION 'previous subject missing or ambiguous: %',prior_ref; END IF;
  END LOOP;`
      : ""
  }
  SELECT * INTO e FROM public.cop_event_log WHERE idempotency_key=${literal(event.idempotency_key)};
  IF NOT FOUND THEN
    SELECT * INTO e FROM public.cop_event_append(
      p_topic_id=>${literal(event.topic.id)}, p_event_type=>${literal(event.event_type)},
      p_actor_id=>${literal(event.actor_ref)}, p_epistemic_status=>${literal(event.epistemic_status)},
      p_origin_ref=>${literal(event.origin_ref)}, p_payload=>${json(event.payload)},
      p_meta=>${json(previous ? { ...event.meta, causation_id: previous.receipt_id } : event.meta)}, p_idempotency_key=>${literal(event.idempotency_key)},
      p_payload_hash=>${literal(event.payload_hash)}, p_visibility=>'open',
      p_event_id=>${literal(eventId)}::uuid);
  END IF;
  IF e.payload #>> '{trace,dataset_hash}' IS DISTINCT FROM ${literal(datasetHash)}
     OR e.payload #> '{effect,rows}' IS DISTINCT FROM input THEN
    RAISE EXCEPTION 'existing event does not match planned projection';
  END IF;
  FOR r IN SELECT value FROM jsonb_array_elements(input) LOOP
    expected_metadata := (r->'metadata') || jsonb_build_object('recording_event_id',e.event_id);
    SELECT * INTO existing FROM public.instances WHERE canonical_slug=r->>'canonical_slug';
    IF NOT FOUND THEN
      IF EXISTS(SELECT 1 FROM public.instances WHERE subject_ref=r->>'subject_ref' AND host_instance_id=${literal(observerId)}::uuid)
      THEN RAISE EXCEPTION 'identity conflict requires reconciliation: %',r->>'subject_ref'; END IF;
      INSERT INTO public.instances (host_instance_id,canonical_slug,display_name,bot_name,subject_ref,
        subject_root_ref,principal_id,status,deployment_kind,subject_kind,is_claimable,metadata)
      VALUES (${literal(observerId)}::uuid,r->>'canonical_slug',r->>'display_name',r->>'bot_name',
        r->>'subject_ref',r->>'subject_root_ref',NULL,'provisional','personal',r->>'subject_kind',false,expected_metadata);
    ELSE
      IF existing.subject_ref IS DISTINCT FROM r->>'subject_ref'
        OR existing.subject_root_ref IS DISTINCT FROM r->>'subject_root_ref'
        OR existing.host_instance_id IS DISTINCT FROM ${literal(observerId)}::uuid
        OR existing.display_name IS DISTINCT FROM r->>'display_name'
        OR existing.bot_name IS DISTINCT FROM r->>'bot_name'
        OR existing.deployment_kind IS DISTINCT FROM 'personal'
        OR existing.principal_id IS NOT NULL OR existing.is_claimable
        OR existing.status IS DISTINCT FROM 'provisional'
        OR existing.subject_kind IS DISTINCT FROM r->>'subject_kind'
        OR existing.metadata IS DISTINCT FROM expected_metadata
      THEN RAISE EXCEPTION 'existing projection differs; explicit correction required: %',r->>'canonical_slug'; END IF;
    END IF;
    seen := seen + 1;
  END LOOP;
  IF seen <> jsonb_array_length(input) THEN RAISE EXCEPTION 'incomplete projection'; END IF;
END
$documentary$;
SELECT jsonb_build_object(
  'register_rows',(SELECT count(*) FROM public.instances WHERE metadata->'documentary_register'->>'dataset_hash'=${literal(datasetHash)} AND host_instance_id=${literal(observerId)}::uuid),
  'receipt_count',(SELECT count(*) FROM public.cop_event_log WHERE idempotency_key=${literal(event.idempotency_key)}),
  'receipt_id',(SELECT event_id FROM public.cop_event_log WHERE idempotency_key=${literal(event.idempotency_key)}),
  'users',(SELECT count(*) FROM public.users),
  'instances',(SELECT count(*) FROM public.instances)
) AS verification;`;
}
