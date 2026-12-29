import test from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { GitWikiRepository, WikiConflict } from "../src/lib/gitWikiRepository.js";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "wiki-bare-fixture-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const make = (instanceId) => {
    const gitDir = join(root, instanceId + ".git");
    execFileSync("git", ["init", "--bare", "--initial-branch=main", gitDir], { stdio: "ignore" });
    return new GitWikiRepository({ instanceId, gitDir });
  };
  return { corte: make("corte-fixture"), national: make("national-fixture") };
}
const change = (n, content, slug = "actes") => ({
  slug,
  title: "Actes municipaux",
  content,
  proposalRef: "proposal:fixture:" + n,
  subjectRef: "subject:fixture:" + n,
  authorName: "Contributeur " + n,
});
const accept = (n) => ({
  actRef: "act:fixture:" + n,
  proposalRef: "proposal:fixture:" + n,
  mandateRef: "mandate:fixture:editor",
  actorRef: "subject:fixture:editor",
});

test("proposal, real Git commit, projection failure/reconstruction, conflict and replay", async (t) => {
  const { corte, national } = fixture(t);
  const first = corte.proposeRevision(change(1, "# Première version\n"), null);
  const concurrent = corte.proposeRevision(change(2, "# Proposition concurrente\n"), null);
  assert.equal(corte.head(), null);
  const r1 = corte.commitRevision(first, accept(1));
  assert.match(r1.revision, /^[a-f0-9]{40}$/);
  assert.equal(r1.replayed, false);
  assert.equal(corte.readPage("actes").subjectRef, "subject:fixture:1");
  assert.equal(corte.readPage("actes").actorRef, "subject:fixture:editor");
  let projected = [];
  await assert.rejects(
    corte.rebuildProjection(() => {
      throw new Error("projection offline");
    }),
    /projection offline/
  );
  assert.equal(corte.head(), r1.revision);
  assert.deepEqual(projected, []);
  assert.throws(
    () => corte.commitRevision(concurrent, accept(2)),
    (err) => err instanceof WikiConflict && err.observedRevision === r1.revision
  );
  const replay = corte.commitRevision(first, accept(1));
  assert.deepEqual(replay, { revision: r1.revision, replayed: true });
  assert.equal(corte.history("actes").length, 1);
  const second = corte.proposeRevision(change(2, "# Seconde version\n"), r1.revision);
  const r2 = corte.commitRevision(second, accept(2));
  assert.notEqual(r2.revision, r1.revision);
  assert.equal(corte.readPage("actes", r1.revision).content, first.content);
  assert.equal(corte.readPage("actes").content, second.content);
  assert.deepEqual(
    corte.history("actes").map((p) => p.revision),
    [r2.revision, r1.revision]
  );
  assert.match(corte.compareRevisions("actes", r1.revision, r2.revision), /\+.*Seconde version/);
  assert.deepEqual(corte.commitRevision(first, accept(1)), {
    revision: r1.revision,
    replayed: true,
  });
  assert.throws(
    () => corte.commitRevision(corte.proposeRevision(change(1, "other"), null), accept(1)),
    WikiConflict
  );
  await corte.rebuildProjection((snapshot) => {
    projected = snapshot.rows;
  });
  assert.equal(projected.length, 1);
  assert.equal(projected[0].git_head_sha, r2.revision);
  assert.equal(projected[0].content, second.content);
  assert.equal(projected[0].act_ref, accept(2).actRef);
  assert.equal(projected[0].subject_ref, second.subjectRef);
  assert.match(projected[0].content_sha256, /^[a-f0-9]{64}$/);
  assert.equal(national.head(), null);
  assert.equal(national.readPage("actes"), null);
  assert.throws(() => national.commitRevision(first, accept(1)), /Wrong Wiki instance/);
  const nationalProposal = national.proposeRevision(change(3, "# National\n"), null);
  national.commitRevision(nationalProposal, accept(3));
  assert.equal(national.readPage("actes").content, "# National\n");
  assert.equal(corte.readPage("actes").content, second.content);
  assert.throws(() => national.readPage("actes", r1.revision));
  const misbound = new GitWikiRepository({ instanceId: national.instanceId, gitDir: corte.gitDir });
  assert.throws(() => misbound.readPage("actes"), /another or uninitialized instance/);
  assert.throws(
    () =>
      misbound.commitRevision(
        misbound.proposeRevision(change(4, "wrong", "new-page"), null),
        accept(4)
      ),
    /another or uninitialized instance/
  );
  assert.equal(corte.readPage("new-page"), null);
});

test("independent page modifications do not make a page revision stale", (t) => {
  const { corte } = fixture(t);
  const first = corte.commitRevision(corte.proposeRevision(change(1, "A"), null), accept(1));
  const other = corte.commitRevision(
    corte.proposeRevision(change(2, "B", "budget"), null),
    accept(2)
  );
  const page = corte.readPage("actes");
  assert.equal(page.revision, first.revision);
  assert.equal(page.repositoryHead, other.revision);
  const second = corte.commitRevision(
    corte.proposeRevision(change(3, "A2"), first.revision),
    accept(3)
  );
  assert.equal(corte.readPage("actes").revision, second.revision);
  assert.equal(corte.readPage("budget").content, "B");
});

test("two actual processes cannot overwrite the same expected revision", async (t) => {
  const { corte } = fixture(t);
  const moduleUrl = new URL("../src/lib/gitWikiRepository.js", import.meta.url).href;
  const worker =
    "import { GitWikiRepository } from " +
    JSON.stringify(moduleUrl) +
    "; const [config, change, act] = process.argv.slice(1).map(JSON.parse); const repo = new GitWikiRepository(config);" +
    "try { console.log(JSON.stringify(repo.commitRevision(repo.proposeRevision(change, null), act))); } catch (e) { console.log(JSON.stringify({error:e.name})); }";
  const run = (n) =>
    promisify(execFile)(process.execPath, [
      "--input-type=module",
      "-e",
      worker,
      JSON.stringify({ gitDir: corte.gitDir, instanceId: corte.instanceId }),
      JSON.stringify(change(n, "Version " + n)),
      JSON.stringify(accept(n)),
    ]).then((r) => JSON.parse(r.stdout));
  const results = await Promise.all([run(1), run(2)]);
  assert.equal(results.filter((r) => r.revision && !r.replayed).length, 1);
  assert.equal(results.filter((r) => r.error === "WikiConflict").length, 1);
  assert.equal(corte.history("actes").length, 1);
  assert.ok(["Version 1", "Version 2"].includes(corte.readPage("actes").content));
});
