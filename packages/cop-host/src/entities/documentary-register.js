/**
 * Minimal documentary Subject register projection.
 * A deliberately public documentary seed is an immutable, versioned source; no account or agent is created.
 * The initial import is one semantic Act, persisted through the existing COP append RPC.
 * Deliberately rejects changes to an existing projection: correction requires a new governed act.
 */
import { createHash, randomUUID } from "node:crypto";
import { hashPayload } from "../../../cop-core/src/cop-event-envelope.js";
import {
  createFractalogActRecord,
  fractalogRecordToCopEnvelope,
} from "../../../cop-core/src/fractalog.js";

const token = /^[a-z0-9][a-z0-9-]*$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Subject nature is orthogonal to the situated representation and its class-2 code.
// The current instances constraint admits collective documentary subjects.
const documentaryKinds = new Set(["deceased_person", "living_person", "collective"]);
const pinned = /^https:\/\/github\.com\/[^/]+\/[^/]+\/blob\/[0-9a-f]{40}\//;
function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}

// An explicit representation key is stable across revisions, independent of
// both the Subject and the observer. Preserve all legacy default references.
function documentaryIdentity(observerSlug, namespace, subjectId, representationId) {
  const base = `twin:${observerSlug}:documentary:${namespace}:${subjectId}`;
  if (representationId === undefined) {
    return { slug: `${observerSlug}-${namespace}-${subjectId}`, ref: base };
  }
  requireThat(
    typeof representationId === "string" &&
      representationId.length <= 64 &&
      token.test(representationId),
    "invalid representation id"
  );
  const ref = `${base}:representation:${representationId}`;
  return { slug: `doc-${hashPayload(ref).slice(7)}`, ref };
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
    const identity = documentaryIdentity(observerSlug, seed.namespace, s.id, s.representation_id);
    return {
      canonical_slug: identity.slug,
      display_name: s.name,
      bot_name: s.name, // required legacy column, no logical agent provisioned
      subject_ref: ref(s.id),
      subject_root_ref: identity.ref,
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
      IF EXISTS(SELECT 1 FROM public.instances WHERE subject_root_ref=r->>'subject_root_ref')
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

/**
 * A directory projection is a view of immutable source references, not a
 * second Subject registry. The caller supplies only sources it is entitled
 * to read, and a verified observer scope for an owner's view. This pure
 * projection is NOT an access-control boundary for storage or transport.
 * Public projection excludes restricted records before grouping, counting,
 * or comparing identities. Private sources cannot establish a public name,
 * public existence, or disclose even the fact of a restricted attachment.
 */
export function projectDocumentaryReferences(entries, { observerRef, view = "public" } = {}) {
  requireThat(typeof observerRef === "string" && observerRef.length > 0, "observer scope required");
  requireThat(view === "public" || view === "owner", "invalid documentary view");
  requireThat(Array.isArray(entries), "documentary references required");
  const groups = new Map();
  for (const entry of entries) {
    if (entry?.observer_ref !== observerRef) continue;
    if (entry.visibility !== "open" && entry.visibility !== "restricted")
      throw new Error("explicit documentary visibility required");
    if (view === "public" && entry.visibility !== "open") continue;
    const { representation_ref, subject_ref, source_ref, kind, visibility } = entry;
    requireThat(
      [representation_ref, subject_ref, source_ref].every(
        (v) => typeof v === "string" && v.length > 0
      ),
      "documentary reference required"
    );
    requireThat(
      kind === "identity" || kind === "own_interaction",
      "unsupported documentary reference kind"
    );
    let g = groups.get(representation_ref);
    if (!g) {
      g = {
        representation_ref,
        subject_ref,
        observer_ref: observerRef,
        identities: new Map(),
        references: new Map(),
      };
      groups.set(representation_ref, g);
    }
    requireThat(
      g.subject_ref === subject_ref,
      "documentary subject conflict requires reconciliation"
    );
    const key = JSON.stringify([kind, source_ref]);
    const prior = g.references.get(key);
    if (prior)
      requireThat(
        prior.visibility === visibility,
        "reference visibility conflict requires reconciliation"
      );
    else g.references.set(key, { kind, source_ref, visibility });
    if (kind === "identity") {
      requireThat(
        typeof entry.display_name === "string" && entry.display_name.trim(),
        "documentary identity label required"
      );
      const existing = g.identities.get(key);
      if (existing)
        requireThat(
          existing.display_name === entry.display_name,
          "identity label conflict requires reconciliation"
        );
      else g.identities.set(key, { display_name: entry.display_name, visibility });
    }
  }
  const result = [];
  for (const g of groups.values()) {
    // An interaction does not itself authorize creation of a representation.
    if (!g.identities.size) continue;
    const names = [...new Set([...g.identities.values()].map((x) => x.display_name))].sort();
    result.push({
      representation_ref: g.representation_ref,
      subject_ref: g.subject_ref,
      observer_ref: g.observer_ref,
      display_names: names,
      references: [...g.references.values()].sort((a, b) =>
        JSON.stringify(a).localeCompare(JSON.stringify(b))
      ),
    });
  }
  return result.sort((a, b) => a.representation_ref.localeCompare(b.representation_ref));
}

/**
 * Reference-only documentary import. Separate batches by disclosure scope.
 * The operator must verify source custody, identity resolution and the
 * explicit disclosure decision before invoking this administrative planner.
 * Mixed declared visibility is rejected; actual source custody is checked by the operator.
 */
export function planSituatedDocumentaryImport(seed, options) {
  const { observerRef, observerId, observerSlug, actorRef, recordedAt } = options;
  requireThat(seed?.schema === "subject-directory.references/v1", "reference seed required");
  requireThat(["open", "restricted"].includes(seed.visibility), "explicit visibility required");
  requireThat(
    token.test(observerSlug) &&
      observerSlug !== "restricted" &&
      uuid.test(observerId) &&
      typeof observerRef === "string" &&
      observerRef &&
      actorRef &&
      Number.isFinite(Date.parse(recordedAt)),
    "verified observer options required"
  );
  const s = seed.subject;
  requireThat(
    s &&
      token.test(s.namespace) &&
      token.test(s.id) &&
      documentaryKinds.has(s.subject_kind) &&
      typeof s.name === "string" &&
      s.name.trim() &&
      s.name.length <= 200,
    "invalid documentary identity"
  );
  const keyIdentity = documentaryIdentity(observerSlug, s.namespace, s.id, s.representation_id);
  const slug = keyIdentity.slug;
  requireThat(slug.length <= 79, "documentary slug too long");
  const subject_ref = `subject:${s.namespace}:${s.id}`;
  const representation_ref = keyIdentity.ref;
  requireThat(
    Array.isArray(seed.references) && seed.references.length > 0 && seed.references.length <= 100,
    "documentary references required"
  );
  const refs = new Map();
  for (const r of seed.references) {
    requireThat(
      ["identity", "own_interaction"].includes(r.kind) &&
        r.visibility === seed.visibility &&
        typeof r.source_ref === "string" &&
        r.source_ref.length <= 2048 &&
        pinned.test(r.source_ref),
      "reference scope or provenance mismatch"
    );
    const ref = { kind: r.kind, source_ref: r.source_ref, visibility: r.visibility };
    refs.set(JSON.stringify([ref.kind, ref.source_ref]), ref);
  }
  const references = [...refs.values()].sort((a, b) =>
    JSON.stringify(a).localeCompare(JSON.stringify(b))
  );
  const identityEvidence = references.some((r) => r.kind === "identity");
  const openIdentity = seed.open_identity === true;
  requireThat(
    !openIdentity || (seed.visibility === "open" && identityEvidence),
    "open identity evidence required"
  );
  const identity = {
    canonical_slug: slug,
    display_name: s.name,
    subject_ref,
    representation_ref,
    subject_kind: s.subject_kind,
    observer_ref: observerRef,
  };
  const dataset = {
    identity,
    visibility: seed.visibility,
    open_identity: openIdentity,
    references,
  };
  const datasetHash = hashPayload(dataset);
  const scope =
    seed.visibility === "restricted"
      ? `restricted:${observerSlug}:references`
      : `${observerSlug}:references`;
  const key = `documentary-reference-import:${scope}:${datasetHash}`;
  const record = createFractalogActRecord({
    record_id: `flr:${key}`,
    act_id: `act:${key}`,
    act_kind: "subject.documentary-reference.import",
    act_phase: "committed",
    owner_instance_ref: observerRef,
    owner_instance_id: observerId,
    time: { recorded_at: recordedAt },
    authority: {
      basis: "explicit principal request",
      execution_path: "authenticated Supabase administrative connector",
      cop_mandate_verified: false,
    },
    trace: { dataset_hash: datasetHash, references },
    effect: {
      projection: "public.instances+documentary_references",
      identity,
      visibility: seed.visibility,
      open_identity: openIdentity,
    },
    visibility: seed.visibility,
    idempotency_key: key,
  });
  const event = fractalogRecordToCopEnvelope(record, {
    topic_id: `subject-directory:${scope}`,
    actor_ref: actorRef,
    subject_ref: observerRef,
  });
  return {
    identity,
    references,
    identityEvidence,
    openIdentity,
    visibility: seed.visibility,
    observerId,
    datasetHash,
    event,
  };
}

/** One atomic, replayable reference import; never recopy source text. */
export function renderSituatedDocumentaryImportSql(plan) {
  const {
    identity,
    references,
    identityEvidence,
    openIdentity,
    visibility,
    observerId,
    datasetHash,
    event,
  } = plan;
  const literal = (x) => "'" + String(x).replaceAll("'", "''") + "'";
  const json = (x) => literal(JSON.stringify(x)) + "::jsonb";
  return `DO $situated$
DECLARE
  input jsonb := ${json(identity)};
  refs jsonb := ${json(references)};
  owner_id uuid;
  instance public.instances;
  e public.cop_event_log;
  r jsonb;
  receipt_meta jsonb := ${json(event.meta)};
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(input->>'representation_ref',0));
  SELECT i.principal_id INTO owner_id FROM public.instances i JOIN public.users u ON u.id=i.principal_id
   WHERE i.id=${literal(observerId)}::uuid AND i.subject_root_ref=input->>'observer_ref'
     AND i.status='autonomous';
  IF owner_id IS NULL THEN RAISE EXCEPTION 'observer account binding missing'; END IF;
  SELECT * INTO instance FROM public.instances WHERE canonical_slug=input->>'canonical_slug';
  IF NOT FOUND THEN
    IF EXISTS(SELECT 1 FROM public.instances WHERE subject_root_ref=input->>'representation_ref')
    THEN RAISE EXCEPTION 'documentary identity conflict requires reconciliation'; END IF;
    IF NOT ${identityEvidence ? "true" : "false"} OR
      (${literal(visibility)}='open' AND NOT ${openIdentity ? "true" : "false"})
    THEN RAISE EXCEPTION 'identity creation requires explicit evidence'; END IF;
    INSERT INTO public.instances(host_instance_id,canonical_slug,display_name,bot_name,
      subject_ref,subject_root_ref,status,deployment_kind,subject_kind,is_claimable,metadata,
      documentary_visibility,documentary_owner_id)
    VALUES(${literal(observerId)}::uuid,input->>'canonical_slug',input->>'display_name',input->>'display_name',
      input->>'subject_ref',input->>'representation_ref','provisional','personal',input->>'subject_kind',
      false,jsonb_build_object('documentary_only',true,'observer_ref',input->>'observer_ref'),
      ${literal(visibility)},owner_id) RETURNING * INTO instance;
  ELSE
    IF instance.subject_ref IS DISTINCT FROM input->>'subject_ref'
      OR instance.subject_root_ref IS DISTINCT FROM input->>'representation_ref'
      OR instance.display_name IS DISTINCT FROM input->>'display_name'
      OR instance.subject_kind IS DISTINCT FROM input->>'subject_kind'
      OR instance.metadata->>'observer_ref' IS DISTINCT FROM input->>'observer_ref'
      OR instance.metadata->>'documentary_only' IS DISTINCT FROM 'true'
      OR instance.principal_id IS NOT NULL OR instance.is_claimable OR instance.status<>'provisional'
      OR (instance.documentary_owner_id IS NOT NULL AND instance.documentary_owner_id<>owner_id)
      OR (instance.documentary_owner_id IS NULL AND instance.host_instance_id IS DISTINCT FROM ${literal(observerId)}::uuid)
    THEN RAISE EXCEPTION 'existing documentary identity requires reconciliation'; END IF;
    IF instance.documentary_visibility='restricted' AND ${literal(visibility)}='open' THEN
      IF NOT ${openIdentity ? "true" : "false"} THEN RAISE EXCEPTION 'explicit open identity evidence required'; END IF;
      UPDATE public.instances SET documentary_visibility='open' WHERE id=instance.id;
    END IF;
    IF instance.documentary_owner_id IS NULL THEN
      UPDATE public.instances SET documentary_owner_id=owner_id WHERE id=instance.id;
    END IF;
  END IF;
  FOR r IN SELECT value FROM jsonb_array_elements(refs) LOOP
    IF r->>'kind'='own_interaction' AND EXISTS(
      SELECT 1 FROM public.documentary_references d
      WHERE d.instance_id=instance.id AND d.kind='own_interaction'
      AND regexp_replace(d.source_ref,'/blob/[0-9a-f]{40}/','/blob/@/')
        = regexp_replace(r->>'source_ref','/blob/[0-9a-f]{40}/','/blob/@/')
      AND d.source_ref<>r->>'source_ref')
    THEN RAISE EXCEPTION 'interaction source revision requires reconciliation'; END IF;
    INSERT INTO public.documentary_references(instance_id,kind,source_ref,visibility)
     VALUES(instance.id,r->>'kind',r->>'source_ref',r->>'visibility') ON CONFLICT DO NOTHING;
    IF NOT EXISTS(SELECT 1 FROM public.documentary_references d WHERE d.instance_id=instance.id
       AND d.kind=r->>'kind' AND d.source_ref=r->>'source_ref' AND d.visibility=r->>'visibility')
    THEN RAISE EXCEPTION 'reference visibility conflict requires reconciliation'; END IF;
  END LOOP;
  IF ${literal(visibility)}='restricted' THEN
    receipt_meta := receipt_meta || jsonb_build_object('documentary_owner_id',owner_id::text);
  END IF;
  SELECT * INTO e FROM public.cop_event_log WHERE idempotency_key=${literal(event.idempotency_key)};
  IF NOT FOUND THEN
    SELECT * INTO e FROM public.cop_event_append(
      p_topic_id=>${literal(event.topic.id)},p_event_type=>${literal(event.event_type)},
      p_actor_id=>${literal(event.actor_ref)},p_epistemic_status=>${literal(event.epistemic_status)},
      p_origin_ref=>${literal(event.origin_ref)},p_payload=>${json(event.payload)},
      p_meta=>receipt_meta,p_idempotency_key=>${literal(event.idempotency_key)},
      p_payload_hash=>${literal(event.payload_hash)},p_visibility=>${literal(visibility)},
      p_event_id=>${literal(event.event_id)}::uuid);
  END IF;
  IF e.payload #>> '{trace,dataset_hash}' IS DISTINCT FROM ${literal(datasetHash)}
    OR e.payload #> '{trace,references}' IS DISTINCT FROM refs
    OR e.payload #> '{effect,identity}' IS DISTINCT FROM input
    OR e.visibility IS DISTINCT FROM ${literal(visibility)}
    OR e.topic_id IS DISTINCT FROM ${literal(event.topic.id)}
    OR (${literal(visibility)}='restricted' AND e.meta->>'documentary_owner_id' IS DISTINCT FROM owner_id::text)
  THEN RAISE EXCEPTION 'documentary receipt conflict'; END IF;
END
$situated$;
SELECT jsonb_build_object('instance_id',(SELECT id FROM public.instances WHERE canonical_slug=${literal(identity.canonical_slug)}),
  'receipt_id',(SELECT event_id FROM public.cop_event_log WHERE idempotency_key=${literal(event.idempotency_key)}),
  'receipt_count',(SELECT count(*) FROM public.cop_event_log WHERE idempotency_key=${literal(event.idempotency_key)}),
  'identity_visibility',(SELECT documentary_visibility FROM public.instances WHERE canonical_slug=${literal(identity.canonical_slug)}),
  'references_count',(SELECT count(*) FROM public.documentary_references d JOIN public.instances i ON i.id=d.instance_id
    WHERE i.canonical_slug=${literal(identity.canonical_slug)})) AS verification;`;
}

/** Reconcile an explicitly retained, already resolved own contribution.
 * Source readers are injected by the operator and must verify Git revision
 * and repository custody. The output contains references, never prose.
 * No creation, promotion, identity inference or automatic disclosure.
 */
export async function planRetainedOwnInteraction(
  { instance, source, readPacket, readEvidence },
  options
) {
  requireThat(typeof readPacket === "function", "verified packet reader required");
  requireThat(
    instance?.documentary_only === true &&
      !instance.principal_bound &&
      instance.is_claimable === false &&
      instance.status === "provisional" &&
      instance.observer_ref === options.observerRef,
    "existing situated identity required"
  );
  const parts = /^subject:([a-z0-9][a-z0-9-]*):([a-z0-9][a-z0-9-]*)$/.exec(
    instance.subject_ref || ""
  );
  requireThat(parts, "resolved identity mismatch");
  const base = documentaryIdentity(options.observerSlug, parts[1], parts[2]);
  const prefix = `${base.ref}:representation:`;
  const representationId = instance.subject_root_ref?.startsWith(prefix)
    ? instance.subject_root_ref.slice(prefix.length)
    : undefined;
  const expected = documentaryIdentity(options.observerSlug, parts[1], parts[2], representationId);
  requireThat(
    instance.subject_root_ref === expected.ref && instance.canonical_slug === expected.slug,
    "resolved identity mismatch"
  );
  const locator =
    /^https:\/\/github\.com\/([a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+)\/blob\/([0-9a-f]{40})\/(interaction_packets\/packets\/\d{4}\/[a-zA-Z0-9_.-]+\.yaml)$/;
  const parse = (ref) => {
    const m = locator.exec(ref || "");
    requireThat(m, "pinned interaction packet required");
    return { repository: m[1], revision: m[2], path: m[3], stable: m[1] + "/" + m[3] };
  };
  const loc = parse(source);
  const current = await readPacket(loc);
  const packet = current?.packet;
  requireThat(
    current?.verified === true && ["public", "private"].includes(current.repositoryVisibility),
    "source custody not verified"
  );
  const visibility =
    packet?.visibility === "public"
      ? "open"
      : packet?.visibility === "restricted"
        ? "restricted"
        : null;
  requireThat(
    visibility &&
      packet.source_register === current.repositoryVisibility &&
      (visibility === "open") === (current.repositoryVisibility === "public"),
    "packet custody mismatch"
  );
  requireThat(
    packet.type === "interaction_packet" &&
      packet.status === "sent" &&
      !packet.superseded_by &&
      packet.direction === "outbound" &&
      packet.interaction?.publication_actor === options.principalRef &&
      packet.subject_ref === instance.subject_ref &&
      packet.representation_ref === instance.subject_root_ref &&
      typeof packet.id === "string" &&
      packet.id.length > 0,
    "retained own interaction not resolved"
  );
  const nonempty = (value) => typeof value === "string" && value.trim().length > 0;
  const httpsLocator = (value) => {
    if (!nonempty(value)) return false;
    try {
      const u = new URL(value);
      return u.protocol === "https:" && !u.username && !u.password;
    } catch {
      return false;
    }
  };
  const digest = (bytes) => "sha256:" + createHash("sha256").update(bytes).digest("hex");
  const isDigest = (value) => typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value);
  // Only pinned, purpose-specific evidence paths. The injected reader is
  // responsible for actual repository custody and access, not a URL fetch.
  const readPinnedEvidence = async (ref, kind) => {
    const m =
      /^https:\/\/github\.com\/([a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+)\/blob\/([0-9a-f]{40})\/(.+)$/.exec(
        ref || ""
      );
    const allowed =
      kind === "appearance"
        ? /^appearance-log\/[a-z][a-z0-9-]{0,30}\/\d{4}\/(?:0[1-9]|1[0-2])\/segment-\d{4}\.jsonl$/
        : /^interaction_packets\/evidence\/\d{4}\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/;
    requireThat(
      m && allowed.test(m[3]) && typeof readEvidence === "function",
      "pinned evidence reader required"
    );
    const result = await readEvidence({
      repository: m[1],
      revision: m[2],
      path: m[3],
      visibility,
      kind,
    });
    requireThat(
      result?.verified === true &&
        ["public", "private"].includes(result.repositoryVisibility) &&
        (visibility !== "open" || result.repositoryVisibility === "public") &&
        Buffer.isBuffer(result.bytes) &&
        result.bytes.length > 0,
      "evidence custody or availability mismatch"
    );
    return result;
  };
  const exactEvidence = async (p) => {
    const i = p.interaction;
    requireThat(
      nonempty(i.appearance_ref) &&
        nonempty(i.publisher) &&
        isDigest(i.text_snapshot_sha256) &&
        isDigest(i.integrity_sha256),
      "exact copy identity required"
    );
    const copy = await readPinnedEvidence(i.exact_copy_ref, "appearance");
    // Validate the observed record, not a regenerated text. The Ubikia
    // v0.1 integrity contract hashes the JSON representation excluding the
    // integrity field, in its stored field order.
    let rows;
    try {
      rows = copy.bytes
        .toString("utf8")
        .split("\n")
        .filter((l) => l.trim())
        .map((l) => JSON.parse(l));
    } catch {
      throw new Error("invalid appearance evidence");
    }
    const matches = rows.filter((a) => a?.id === i.appearance_ref);
    requireThat(matches.length === 1, "appearance identity missing or ambiguous");
    const { integrity_sha256, ...record } = matches[0];
    requireThat(
      record.schema === "ubikia.observed-appearance.v0.1" &&
        record.kind === "comment" &&
        record.platform === (p.primary_channel ?? p.channel) &&
        record.publisher === i.publisher &&
        record.visibility === (copy.repositoryVisibility === "public" ? "public" : "restricted") &&
        record.locator?.canonical_url === i.contribution_url &&
        (i.parent_url === undefined || record.parent_context?.url === i.parent_url) &&
        nonempty(record.observed_by) &&
        Number.isFinite(Date.parse(record.observed_at)) &&
        nonempty(record.text_snapshot) &&
        digest(record.text_snapshot) === record.text_snapshot_sha256 &&
        record.text_snapshot_sha256 === i.text_snapshot_sha256 &&
        integrity_sha256 === i.integrity_sha256 &&
        digest(JSON.stringify(record)) === integrity_sha256,
      "exact copy identity or integrity mismatch"
    );
    // P4 is the selected retention regime, not an automated legal verdict.
    // Check supplemental artifacts' actual bytes and custody; never infer
    // independence, admissibility or the truth of their content from hashes.
    const extra = i.evidence_refs ?? [];
    requireThat(
      Array.isArray(extra) &&
        extra.length <= 16 &&
        (i.retention_level !== "P4" || extra.length > 0),
      "supplemental evidence required"
    );
    const seen = new Set(),
      proofs = [];
    for (const e of extra) {
      requireThat(
        nonempty(e?.kind) && isDigest(e?.sha256) && !seen.has(e.source_ref),
        "invalid supplemental evidence reference"
      );
      seen.add(e.source_ref);
      const material = await readPinnedEvidence(e.source_ref, "supplemental");
      requireThat(digest(material.bytes) === e.sha256, "supplemental evidence digest mismatch");
      proofs.push({ source_ref: e.source_ref, sha256: e.sha256, kind: e.kind });
    }
    return {
      copy: i.exact_copy_ref,
      integrity: i.integrity_sha256,
      publisher: i.publisher,
      proofs: proofs.sort((a, b) => a.source_ref.localeCompare(b.source_ref)),
    };
  };
  const snapshot = async (p) => {
    const i = p?.interaction;
    const text = p?.public_text_projection?.text_snapshot ?? i?.own_text_snapshot;
    const level = i?.retention_level;
    requireThat(httpsLocator(i?.contribution_url), "own published contribution evidence required");
    requireThat(
      level === undefined || ["P1", "P2", "P3", "P4"].includes(level),
      "invalid interaction retention level"
    );
    // Keep the historical exact-text contract. A new light packet is an
    // observed event, not an assertion that its historical text is available.
    if (typeof text === "string" && text.length > 0) {
      requireThat(
        visibility === "open"
          ? i.observation_status === "verified" &&
              p.public_text_projection?.archive_visibility === "public" &&
              nonempty(p.public_text_projection?.authorization)
          : nonempty(i.retention_authority),
        "explicit retention evidence required"
      );
      return { id: p.id, actor: i.publication_actor, url: i.contribution_url, text };
    }
    requireThat(
      text == null &&
        ["P1", "P2", "P3", "P4"].includes(level) &&
        i.observation_status === "verified" &&
        nonempty(i.observed_at) &&
        Number.isFinite(Date.parse(i.observed_at)) &&
        typeof p.date === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(p.date) &&
        Number.isFinite(Date.parse(p.date)) &&
        nonempty(p.primary_channel ?? p.channel) &&
        (i.parent_url === undefined || httpsLocator(i.parent_url)) &&
        (i.appearance_ref === undefined || nonempty(i.appearance_ref)) &&
        (i.text_snapshot_sha256 === undefined ||
          (typeof i.text_snapshot_sha256 === "string" &&
            /^sha256:[0-9a-f]{64}$/.test(i.text_snapshot_sha256))) &&
        (level === "P1" || nonempty(p.memory_descriptor?.summary)),
      "own published contribution evidence required"
    );
    requireThat(
      nonempty(i.retention_authority) &&
        (visibility !== "open" || i.archive_visibility === "public"),
      "explicit retention evidence required"
    );
    // Descriptor edits and repeat observations do not change event identity.
    // Missing digests remain missing: no textual equivalence is inferred.
    // Changing evidence mode or a recorded digest needs reconciliation.
    const exact = ["P3", "P4"].includes(level) ? await exactEvidence(p) : null;
    requireThat(
      exact || (i.exact_copy_ref === undefined && i.evidence_refs === undefined),
      "exact evidence requires P3/P4"
    );
    return {
      id: p.id,
      actor: i.publication_actor,
      url: i.contribution_url,
      mode: exact ? "exact-reference" : "reference",
      ...(exact ? { exact } : {}),
      date: p.date,
      channel: p.primary_channel ?? p.channel,
      parent: i.parent_url ?? null,
      appearance: i.appearance_ref ?? null,
      digest: i.text_snapshot_sha256 ?? null,
    };
  };
  const actual = await snapshot(packet);
  requireThat(
    visibility !== "open" || instance.documentary_visibility === "open",
    "identity disclosure is a separate decision"
  );
  requireThat(Array.isArray(instance.documentary_references), "targeted reference lookup required");
  const candidates = instance.documentary_references.filter((r) => r.kind === "own_interaction");
  // Check only same repository/path revisions. Cross-custody transfer and
  // changes to the observed contribution require a separate reconciliation.
  requireThat(
    !candidates.some((r) => {
      const prior = parse(r.source_ref);
      return prior.path === loc.path && prior.repository !== loc.repository;
    }),
    "cross-custody transfer requires explicit reconciliation"
  );
  const same = candidates.filter((r) => parse(r.source_ref).stable === loc.stable);
  requireThat(same.length <= 1, "duplicate source reference requires reconciliation");
  if (same.length === 1) {
    const r = same[0];
    requireThat(r.visibility === visibility, "reference disclosure conflict");
    if (r.source_ref !== source) {
      const old = await readPacket(parse(r.source_ref));
      requireThat(
        old?.verified === true &&
          old.repositoryVisibility === current.repositoryVisibility &&
          old.packet?.visibility === packet.visibility &&
          old.packet?.source_register === packet.source_register &&
          old.packet?.subject_ref === packet.subject_ref &&
          old.packet?.representation_ref === packet.representation_ref &&
          old.packet?.type === "interaction_packet" &&
          old.packet?.status === "sent" &&
          old.packet?.direction === "outbound" &&
          !old.packet?.superseded_by &&
          hashPayload(await snapshot(old.packet)) === hashPayload(actual),
        "observed contribution revision conflict"
      );
    }
    return { status: "already_referenced", source_ref: r.source_ref, visibility };
  }
  const plan = planSituatedDocumentaryImport(
    {
      schema: "subject-directory.references/v1",
      visibility,
      subject: {
        namespace: parts[1],
        id: parts[2],
        ...(representationId === undefined ? {} : { representation_id: representationId }),
        name: instance.display_name,
        subject_kind: instance.subject_kind,
      },
      references: [{ kind: "own_interaction", source_ref: source, visibility }],
    },
    options
  );
  return { status: "ready", visibility, plan };
}
