import test from "node:test";
import assert from "node:assert/strict";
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
  const { public_text_projection, ...base } = packet;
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
