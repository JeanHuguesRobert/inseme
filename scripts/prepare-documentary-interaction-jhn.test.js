import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  prepareRetainedInteraction,
  createGithubPacketReader,
} from "./prepare-documentary-interaction-jhn.js";

const repository = "JeanHuguesRobert/JeanHuguesRobert";
const path = "interaction_packets/packets/2026/fixture.yaml";
const revision = "a".repeat(40);
const source = "https://github.com/" + repository + "/blob/" + revision + "/" + path;
const instance = {
  documentary_only: true,
  principal_bound: false,
  is_claimable: false,
  status: "provisional",
  observer_ref: "twin:jhn",
  subject_ref: "subject:fixture:one",
  subject_root_ref: "twin:jhn:documentary:fixture:one",
  canonical_slug: "jhn-fixture-one",
  display_name: "Fixture",
  subject_kind: "living_person",
  documentary_visibility: "open",
  documentary_references: [],
};
const packet = {
  id: "fixture",
  type: "interaction_packet",
  status: "sent",
  direction: "outbound",
  visibility: "public",
  source_register: "public",
  subject_ref: instance.subject_ref,
  representation_ref: instance.subject_root_ref,
  interaction: {
    publication_actor: "principal:jhn",
    contribution_url: "https://example.invalid/fixture",
    observation_status: "verified",
  },
  public_text_projection: {
    text_snapshot: "OWN_PRIVATE_FIXTURE_TEXT",
    archive_visibility: "public",
    authorization: "explicit fixture consent",
  },
};
function api({ visibility = "public", stale = false, sourcePacket = packet } = {}) {
  return async (route) => {
    if (route === "repos/" + repository)
      return { full_name: repository, visibility, default_branch: "main" };
    if (route.startsWith("repos/" + repository + "/contents/" + path + "?ref="))
      return {
        type: "file",
        path,
        encoding: "base64",
        sha: stale && route.endsWith("main") ? "c".repeat(40) : "b".repeat(40),
        content: Buffer.from(JSON.stringify(sourcePacket)).toString("base64"),
      };
    throw Error("unexpected fixture route");
  };
}
test("prepares reference-only SQL from current pinned packet with explicit custody", async () => {
  const r = await prepareRetainedInteraction({ source, instance }, { api: api() });
  assert.equal(r.status, "ready");
  assert.equal(r.visibility, "open");
  assert.match(r.sql, /public.documentary_references/);
  assert.doesNotMatch(r.sql, /OWN_PRIVATE_FIXTURE_TEXT/);
});
test("rejects stale candidate, wrong custody, arbitrary path and arbitrary repository", async () => {
  await assert.rejects(
    prepareRetainedInteraction({ source, instance }, { api: api({ stale: true }) }),
    /not the current/
  );
  await assert.rejects(
    prepareRetainedInteraction({ source, instance }, { api: api({ visibility: "private" }) }),
    /custody mismatch/
  );
  const read = createGithubPacketReader(api());
  await assert.rejects(read({ repository, revision, path: "private.txt" }), /outside authorized/);
  await assert.rejects(
    read({ repository: "example/elsewhere", revision, path }),
    /outside authorized/
  );
});

test("operator path admits a P2 descriptor with no retained text or remote dereference", async () => {
  const { public_text_projection: _projection, ...base } = packet;
  const sourcePacket = {
    ...base,
    date: "2026-12-26",
    primary_channel: "forum",
    interaction: {
      ...packet.interaction,
      observed_at: "2026-12-26T10:00:00Z",
      retention_level: "P2",
      retention_authority: "explicit fixture consent",
      archive_visibility: "public",
    },
    memory_descriptor: { summary: "PRIVATE_DESCRIPTOR_FIXTURE" },
  };
  const r = await prepareRetainedInteraction({ source, instance }, { api: api({ sourcePacket }) });
  assert.equal(r.status, "ready");
  assert.doesNotMatch(r.sql, /PRIVATE_DESCRIPTOR_FIXTURE|example\.invalid/);
  const attached = {
    ...instance,
    documentary_references: [{ kind: "own_interaction", source_ref: source, visibility: "open" }],
  };
  assert.deepEqual(
    await prepareRetainedInteraction(
      { source, instance: attached },
      { api: api({ sourcePacket }) }
    ),
    { status: "already_referenced", visibility: "open" }
  );
  await assert.rejects(
    prepareRetainedInteraction(
      { source, instance },
      {
        api: api({
          sourcePacket: {
            ...sourcePacket,
            interaction: { ...sourcePacket.interaction, retention_authority: "" },
          },
        }),
      }
    ),
    /retention evidence/
  );
});

const sha256 = (value) => "sha256:" + createHash("sha256").update(value).digest("hex");
const appearancePath = "appearance-log/forum/2026/12/segment-0001.jsonl";
const evidencePath = "interaction_packets/evidence/2026/fixture.txt";
const evidenceRevision = "d".repeat(40);
const pinned = (p) => "https://github.com/" + repository + "/blob/" + evidenceRevision + "/" + p;
const observed = {
  schema: "ubikia.observed-appearance.v0.1",
  id: "forum:comment:1",
  platform: "forum",
  kind: "comment",
  text_snapshot: "EXACT_ARCHIVED_TEXT_NOT_FOR_PROJECTION",
  text_snapshot_sha256: sha256("EXACT_ARCHIVED_TEXT_NOT_FOR_PROJECTION"),
  visibility: "public",
  observed_at: "2026-12-26T10:00:00Z",
  observed_at_precision: "exact",
  observed_by: "assistant:fixture",
  publisher: "Fixture author",
  locator: {
    canonical_url: packet.interaction.contribution_url,
    retrieval_locator: null,
    platform_id: "1",
  },
  parent_context: { kind: "publication", url: "https://example.invalid/post/1" },
};
const appearance = { ...observed, integrity_sha256: sha256(JSON.stringify(observed)) };
const supplemental = Buffer.from("SUPPLEMENTAL_EVIDENCE_NOT_FOR_PROJECTION");
const { public_text_projection: _unusedProjection, ...basePacket } = packet;
const p3 = {
  ...basePacket,
  date: "2026-12-26",
  primary_channel: "forum",
  interaction: {
    ...packet.interaction,
    parent_url: observed.parent_context.url,
    observed_at: observed.observed_at,
    retention_level: "P3",
    retention_authority: "explicit fixture consent",
    archive_visibility: "public",
    appearance_ref: appearance.id,
    publisher: appearance.publisher,
    exact_copy_ref: pinned(appearancePath),
    text_snapshot_sha256: appearance.text_snapshot_sha256,
    integrity_sha256: appearance.integrity_sha256,
  },
  memory_descriptor: { summary: "A concise account." },
};
const p4 = {
  ...p3,
  interaction: {
    ...p3.interaction,
    retention_level: "P4",
    evidence_refs: [
      {
        kind: "independent observation as declared by operator",
        source_ref: pinned(evidencePath),
        sha256: sha256(supplemental),
      },
    ],
  },
};
function evidenceApi({
  sourcePacket = p3,
  records = [appearance],
  extra = supplemental,
  calls = [],
} = {}) {
  const ordinary = api({ sourcePacket });
  return async (route) => {
    calls.push(route);
    const prefix = "repos/" + repository + "/contents/";
    const artifact =
      route === prefix + appearancePath + "?ref=" + evidenceRevision
        ? {
            path: appearancePath,
            bytes: Buffer.from(records.map((a) => JSON.stringify(a)).join("\n") + "\n"),
          }
        : route === prefix + evidencePath + "?ref=" + evidenceRevision
          ? { path: evidencePath, bytes: extra }
          : null;
    if (artifact)
      return {
        type: "file",
        path: artifact.path,
        sha: "e".repeat(40),
        encoding: "base64",
        content: artifact.bytes.toString("base64"),
      };
    return ordinary(route);
  };
}
test("P3 reuses a pinned exact appearance without copying its body or dereferencing the platform", async () => {
  const calls = [];
  const r = await prepareRetainedInteraction({ source, instance }, { api: evidenceApi({ calls }) });
  assert.equal(r.status, "ready");
  assert.doesNotMatch(r.sql, /EXACT_ARCHIVED_TEXT|concise account|example\.invalid|appearance-log/);
  assert.equal(calls.filter((s) => s.includes(appearancePath)).length, 1);
  assert.ok(calls.every((s) => s.startsWith("repos/")));
  const attached = {
    ...instance,
    documentary_references: [{ kind: "own_interaction", source_ref: source, visibility: "open" }],
  };
  assert.deepEqual(
    await prepareRetainedInteraction({ source, instance: attached }, { api: evidenceApi() }),
    { status: "already_referenced", visibility: "open" }
  );
});
test("P4 verifies supplementary artifact bytes without asserting their legal strength", async () => {
  const r = await prepareRetainedInteraction(
    { source, instance },
    { api: evidenceApi({ sourcePacket: p4 }) }
  );
  assert.equal(r.status, "ready");
  assert.doesNotMatch(
    r.sql,
    /EXACT_ARCHIVED_TEXT|SUPPLEMENTAL_EVIDENCE|independent observation|appearance-log|evidence\/2026/
  );
  await assert.rejects(
    prepareRetainedInteraction(
      { source, instance },
      {
        api: evidenceApi({ sourcePacket: p4, extra: Buffer.from("changed") }),
      }
    ),
    /digest mismatch/
  );
  const missing = { ...p4, interaction: { ...p4.interaction, evidence_refs: [] } };
  await assert.rejects(
    prepareRetainedInteraction(
      { source, instance },
      {
        api: evidenceApi({ sourcePacket: missing }),
      }
    ),
    /supplemental evidence required/
  );
  const dup = {
    ...p4,
    interaction: {
      ...p4.interaction,
      evidence_refs: [...p4.interaction.evidence_refs, ...p4.interaction.evidence_refs],
    },
  };
  await assert.rejects(
    prepareRetainedInteraction(
      { source, instance },
      {
        api: evidenceApi({ sourcePacket: dup }),
      }
    ),
    /invalid supplemental evidence/
  );
});
test("external exact-copy admission rejects mismatched, missing or ambiguous observations and private custody", async () => {
  const run = (sourcePacket = p3, records = [appearance], calls = []) =>
    prepareRetainedInteraction(
      { source, instance },
      { api: evidenceApi({ sourcePacket, records, calls }) }
    );
  const change = (fields) => ({ ...p3, interaction: { ...p3.interaction, ...fields } });
  for (const fields of [
    { publisher: "Other author" },
    { contribution_url: "https://example.invalid/another" },
    { text_snapshot_sha256: sha256("another") },
    { integrity_sha256: sha256("another") },
    { parent_url: "https://example.invalid/another-parent" },
  ])
    await assert.rejects(run(change(fields)), /identity or integrity mismatch/);
  await assert.rejects(
    run(p3, [{ ...appearance, text_snapshot: "tampered" }]),
    /integrity mismatch/
  );
  await assert.rejects(run(p3, []), /custody or availability mismatch|appearance identity/);
  await assert.rejects(run(p3, [appearance, appearance]), /ambiguous/);
  await assert.rejects(
    run(change({ exact_copy_ref: "https://example.invalid/unstable" })),
    /pinned evidence/
  );
  await assert.rejects(run(change({ exact_copy_ref: pinned("private.txt") })), /pinned evidence/);
  const privateRef = pinned(appearancePath).replace(
    repository,
    "JeanHuguesRobert/registre-mariani"
  );
  const calls = [];
  await assert.rejects(
    run(change({ exact_copy_ref: privateRef }), [appearance], calls),
    /custody mismatch/
  );
  assert.ok(calls.every((s) => !s.includes("registre-mariani")));
  const privateExtra = {
    ...p4,
    interaction: {
      ...p4.interaction,
      evidence_refs: [
        {
          ...p4.interaction.evidence_refs[0],
          source_ref: pinned(evidencePath).replace(repository, "JeanHuguesRobert/registre-mariani"),
        },
      ],
    },
  };
  await assert.rejects(run(privateExtra, [appearance], calls), /custody mismatch/);
  assert.ok(calls.every((s) => !s.includes("registre-mariani")));
});
