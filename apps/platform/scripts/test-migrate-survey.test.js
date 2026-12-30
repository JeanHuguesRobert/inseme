import test from "node:test";
import assert from "node:assert/strict";
import {
  transformWikiRow,
  prepareWikiImport,
  transformPropositionRow,
  transformVoteRow,
  transformDelegationRow,
} from "./migrate-survey-to-pertitellu.js";

const PERTITELLU_INSTANCE_ID = "00000000-0000-0000-0000-000000000010";

test("transformWikiRow scopes to pertitellu instance and preserves UUID", () => {
  const legacy = {
    id: "11111111-1111-1111-1111-111111111111",
    slug: "Histoire-De-Corte",
    title: "Histoire de Corte",
    content: "Contenu historique...",
    author_id: "22222222-2222-2222-2222-222222222222",
  };
  const transformed = transformWikiRow(legacy, PERTITELLU_INSTANCE_ID);
  assert.equal(transformed.id, legacy.id);
  assert.equal(transformed.instance_id, PERTITELLU_INSTANCE_ID);
  assert.equal(transformed.slug, legacy.slug);
  assert.equal(transformed.created_at, null);
  assert.throws(() => transformWikiRow(legacy), /destination required/);
  assert.equal(transformed.title, legacy.title);
  assert.equal(transformed.author_id, legacy.author_id);
});

test("transformVoteRow maps legacy booleans/strings to canonical values", () => {
  const legacyTrue = {
    id: "33333333-3333-3333-3333-333333333333",
    user_id: "22222222-2222-2222-2222-222222222222",
    proposition_id: "44444444-4444-4444-4444-444444444444",
    vote_value: true,
  };
  const transformedTrue = transformVoteRow(legacyTrue, PERTITELLU_INSTANCE_ID);
  assert.equal(transformedTrue.vote_value, "approve");
  assert.equal(transformedTrue.instance_id, PERTITELLU_INSTANCE_ID);

  const legacyFalse = { ...legacyTrue, vote_value: false };
  assert.equal(transformVoteRow(legacyFalse, PERTITELLU_INSTANCE_ID).vote_value, "disapprove");

  const legacyFor = { ...legacyTrue, vote_value: "for" };
  assert.equal(transformVoteRow(legacyFor, PERTITELLU_INSTANCE_ID).vote_value, "approve");
});

test("transformDelegationRow preserves delegator and delegate IDs", () => {
  const legacy = {
    id: "55555555-5555-5555-5555-555555555555",
    delegator_id: "22222222-2222-2222-2222-222222222222",
    delegate_id: "66666666-6666-6666-6666-666666666666",
    tag_id: "77777777-7777-7777-7777-777777777777",
    status: "active",
  };
  const transformed = transformDelegationRow(legacy, PERTITELLU_INSTANCE_ID);
  assert.equal(transformed.id, legacy.id);
  assert.equal(transformed.instance_id, PERTITELLU_INSTANCE_ID);
  assert.equal(transformed.delegator_id, legacy.delegator_id);
  assert.equal(transformed.delegate_id, legacy.delegate_id);
});

test("historical facts require explicit scope and preserve uncertainty", () => {
  const national = "56cc64dd-56a9-452d-8bac-d0fdd8b179e7";
  const legacy = { id: "historic", title: "Test", created_at: "2025-11-01T10:00:00Z" };
  const proposal = transformPropositionRow(legacy, national);
  assert.equal(proposal.instance_id, national);
  assert.equal(proposal.created_at, legacy.created_at);
  assert.equal(proposal.updated_at, null);
  assert.equal(proposal.status, null);
  assert.throws(
    () => transformPropositionRow(legacy, "00000000-0000-0000-0000-000000000001"),
    /destination required/
  );
  assert.throws(
    () => transformVoteRow({ ...legacy, vote_value: "unrecognized" }, national),
    /Unrecognized/
  );
  assert.throws(() => transformVoteRow(legacy, national), /Unrecognized/);
  assert.equal(transformVoteRow({ ...legacy, vote_value: null }, national).vote_value, null);
  assert.equal(transformDelegationRow(legacy, national).status, null);
});

test("prepare historical Wiki import preserves source slug, unknown author and sync references", () => {
  const source = {
    id: "historical-a",
    slug: "Paul-Félix",
    title: "Paul-Félix",
    content: "abc",
    author_id: null,
    metadata: { origin: "Survey" },
    summary: "Résumé",
    created_at: "2025-11-01T10:00:00Z",
  };
  const sync = { page_id: source.id, commit_sha: "a".repeat(40), last_sync_date: "2025-11-02" };
  const destinations = new Map([[source.id, PERTITELLU_INSTANCE_ID]]);
  const [page] = prepareWikiImport([source], [sync], destinations);
  assert.equal(page.slug, source.slug);
  assert.equal(page.canonical_slug, "paul-felix");
  assert.equal(page.author_id, null);
  assert.equal(page.updated_at, null);
  assert.deepEqual(page.metadata, source.metadata);
  assert.equal(
    page.content_sha256,
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
  );
  assert.deepEqual(page.sync_history, [{ ...sync, created_at: null }]);
  assert.equal(page.act_ref, undefined);
  assert.equal(source.canonical_slug, undefined);
});

test("historical Wiki import rejects collisions and incomplete reconciliation", () => {
  const a = { id: "a", slug: "Accueil", title: "A", content: "A" };
  const b = { id: "b", slug: "accueil", title: "B", content: "B" };
  const local = new Map([
    [a.id, PERTITELLU_INSTANCE_ID],
    [b.id, PERTITELLU_INSTANCE_ID],
  ]);
  assert.throws(() => prepareWikiImport([a, b], [], local), /slug collision/);
  assert.throws(() => prepareWikiImport([a], [], new Map()), /destination required/);
  assert.throws(() => prepareWikiImport([a, a], [], local), /duplicate/);
  assert.throws(() => prepareWikiImport([a], [{ page_id: "missing" }], local), /Orphan/);
  assert.throws(() => prepareWikiImport([a], [{ page_id: a.id, commit_sha: "bad" }], local), /SHA/);
  const separate = new Map([
    [a.id, PERTITELLU_INSTANCE_ID],
    [b.id, "56cc64dd-56a9-452d-8bac-d0fdd8b179e7"],
  ]);
  assert.deepEqual(
    prepareWikiImport([a, b], [], separate),
    prepareWikiImport([b, a], [], separate)
  );
});
