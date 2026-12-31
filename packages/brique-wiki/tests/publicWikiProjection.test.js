import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { GitWikiRepository } from "../src/lib/gitWikiRepository.js";
import { readPublicWikiProjection } from "../src/lib/publicWikiProjection.js";
const id = "00000000-0000-0000-0000-000000000010";
const binding = {
  instanceId: id,
  supabaseUrl: "https://fixture.invalid",
  supabaseAnonKey: "sb_publishable_fixture",
  metadata: {
    instance_id: id,
    deployment_kind: "civic",
    application_profile: "civic-platform",
    canonical_url: "https://pertitellu.baronsmariani.org",
  },
};
test("current local Wiki revisions are readable without GitHub, with exact situated public projection", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "public-wiki-projection-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync("git", ["init", "--bare", "--initial-branch=main", dir], { stdio: "ignore" });
  const repo = new GitWikiRepository({ gitDir: dir, instanceId: id });
  let rev = null,
    rows;
  for (const [i, content] of [
    "# Réunion\nConvocation initiale.",
    "# Réunion\nConvocation modifiée sans archive GitHub.",
  ].entries()) {
    const proposal = repo.proposeRevision(
      {
        slug: "reunion",
        title: "Réunion",
        content,
        proposalRef: "fixture:p" + i,
        subjectRef: "fixture:subject",
        authorName: "Fixture",
      },
      rev
    );
    rev = repo.commitRevision(proposal, {
      actRef: "fixture:a" + i,
      proposalRef: proposal.proposalRef,
      mandateRef: "fixture:m",
      actorRef: "fixture:actor",
    }).revision;
  }
  await repo.rebuildProjection((snapshot) => {
    rows = snapshot.rows;
  });
  const fetcher = async (url, opts) => {
    assert.equal(url.pathname, "/rest/v1/wiki_pages");
    assert.equal(url.searchParams.get("instance_id"), "eq." + id);
    assert.equal(opts.headers.apikey, "sb_publishable_fixture");
    assert.equal(opts.headers.Authorization, undefined);
    return Response.json(rows);
  };
  const result = await readPublicWikiProjection(binding, { fetcher });
  assert.equal(result.length, 1);
  assert.equal(result[0].revision, rev);
  assert.match(result[0].content, /modifiée sans archive/);
  assert.equal(result[0].url, "https://pertitellu.baronsmariani.org/wiki/reunion");
  assert.equal(result[0].author_name, undefined);
  const good = rows;
  for (const patch of [
    { instance_id: "other" },
    { content: "altered" },
    { projection_status: "draft" },
    { git_path: "../secret" },
  ]) {
    rows = [{ ...good[0], ...patch }];
    await assert.rejects(readPublicWikiProjection(binding, { fetcher }), /mismatch/);
  }
  await assert.rejects(
    readPublicWikiProjection({ ...binding, supabaseAnonKey: "sb_secret_fixture" }, { fetcher }),
    /public_key/
  );
  await assert.rejects(
    readPublicWikiProjection(binding, { fetcher: async () => new Response(null, { status: 404 }) }),
    /unavailable/
  );
  assert.equal(repo.git(["remote", "-v"]), "");
});
