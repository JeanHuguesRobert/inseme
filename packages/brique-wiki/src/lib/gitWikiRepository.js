// #32: local bare-Git implementation, independent of GitHub and Supabase.
// This is an internal storage adapter. COP admission/identity resolution and
// the production projection sink belong to its caller, not to this module.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REF = "refs/heads/main";
const INSTANCE_PATH = ".wiki/instance";
const ZERO = "0".repeat(40);
const sha256 = (value) => createHash("sha256").update(value, "utf8").digest("hex");
const isSha = (value) => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
const isSlug = (value) => typeof value === "string" && /^[a-z0-9][a-z0-9-]*$/.test(value);
const nonempty = (value) => typeof value === "string" && value.trim().length > 0;
const pagePath = (slug) => "pages/" + slug + ".md";
const pointerPath = (slug) => "pages/" + slug + ".ref";
const actPath = (key) => ".wiki/acts/" + key + ".json";

export class WikiConflict extends Error {
  constructor(message, observedRevision = null) {
    super(message);
    this.name = "WikiConflict";
    this.observedRevision = observedRevision;
  }
}

export class GitWikiRepository {
  constructor({ gitDir, instanceId }) {
    if (!nonempty(gitDir) || !nonempty(instanceId))
      throw new TypeError("Git repository and instance required");
    this.gitDir = gitDir;
    this.instanceId = instanceId;
  }

  git(args, options = {}) {
    return execFileSync("git", ["--git-dir=" + this.gitDir, ...args], {
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
      stdio: ["pipe", "pipe", "pipe"],
      ...options,
      env: { ...process.env, ...options.env },
    });
  }

  head() {
    try {
      return this.git(["rev-parse", "--verify", "--quiet", REF]).trim();
    } catch (error) {
      if (error.status === 1) return null;
      throw error;
    }
  }

  assertInstance(head) {
    if (head && this.fileAt(head, INSTANCE_PATH) !== this.instanceId + "\n") {
      throw new Error("Wiki repository belongs to another or uninitialized instance");
    }
  }

  snapshot(revision) {
    const head = this.head();
    this.assertInstance(head);
    if (revision === undefined || revision === head) return head;
    if (!head || !isSha(revision)) throw new TypeError("Expected reachable Git commit SHA");
    try {
      this.git(["merge-base", "--is-ancestor", revision, head]);
    } catch (error) {
      if (error.status === 1) throw new TypeError("Revision is not in this Wiki history");
      throw error;
    }
    return revision;
  }

  fileAt(revision, path) {
    if (!revision || !this.git(["ls-tree", revision, "--", path]).trim()) return null;
    return this.git(["show", revision + ":" + path]);
  }

  lastChange(revision, path) {
    if (!revision) return null;
    return this.git(["log", "-1", "--format=%H", revision, "--", path]).trim() || null;
  }

  readPage(slug, revision) {
    if (!isSlug(slug)) throw new TypeError("Invalid page slug");
    const at = this.snapshot(revision);
    if (!at) return null;
    const key = this.fileAt(at, pointerPath(slug))?.trim();
    if (!key) return null;
    if (!/^[a-f0-9]{64}$/.test(key)) throw new Error("Invalid page provenance pointer");
    const record = this.fileAt(at, actPath(key));
    if (!record) throw new Error("Missing Wiki Act provenance");
    const metadata = JSON.parse(record);
    const content = this.fileAt(at, pagePath(slug));
    if (
      metadata.instanceId !== this.instanceId ||
      metadata.slug !== slug ||
      content === null ||
      sha256(content) !== metadata.contentSha256
    )
      throw new Error("Inconsistent Wiki revision");
    return {
      ...metadata,
      content,
      revision: this.lastChange(at, pointerPath(slug)),
      repositoryHead: at,
    };
  }

  // A proposal does not mutate shared Git state. The caller durably records
  // its proposal/acceptance as the existing COP Acts, then calls commitRevision.
  proposeRevision(change, expectedRevision) {
    if (
      !isSlug(change.slug) ||
      !nonempty(change.title) ||
      typeof change.content !== "string" ||
      !nonempty(change.proposalRef) ||
      !nonempty(change.subjectRef) ||
      !nonempty(change.authorName) ||
      (expectedRevision !== null && !isSha(expectedRevision))
    ) {
      throw new TypeError("Invalid Wiki proposal or expected revision");
    }
    return Object.freeze({
      instanceId: this.instanceId,
      slug: change.slug,
      title: change.title,
      content: change.content,
      expectedRevision,
      proposalRef: change.proposalRef,
      subjectRef: change.subjectRef,
      authorName: change.authorName,
      ...(change.attribution ? { attribution: structuredClone(change.attribution) } : {}),
    });
  }

  // acceptedAct is the already admitted COP Act, supplied by the internal
  // caller. Its references are provenance/idempotency data, not authorization
  // issued by this storage adapter. No public write endpoint is provided here.
  commitRevision(proposal, acceptedAct) {
    if (proposal.instanceId !== this.instanceId) throw new TypeError("Wrong Wiki instance");
    const normalized = this.proposeRevision(proposal, proposal.expectedRevision);
    for (const field of ["actRef", "mandateRef", "actorRef"]) {
      if (!nonempty(acceptedAct?.[field]))
        throw new TypeError("Missing accepted Act provenance: " + field);
    }
    if (acceptedAct.proposalRef !== normalized.proposalRef)
      throw new TypeError("Act/proposal mismatch");
    const { content, ...provenance } = normalized;
    const metadata = {
      ...provenance,
      contentSha256: sha256(content),
      actRef: acceptedAct.actRef,
      mandateRef: acceptedAct.mandateRef,
      actorRef: acceptedAct.actorRef,
    };
    const key = sha256(acceptedAct.actRef);
    const record = JSON.stringify(metadata) + "\n";
    // Reconcile independent-page changes after an actual ref race; same-page
    // stale expected revisions fail explicitly rather than silently overwrite.
    for (let attempt = 0; attempt < 4; attempt++) {
      const head = this.head();
      this.assertInstance(head);
      const previous = this.fileAt(head, actPath(key));
      if (previous !== null) {
        if (previous !== record)
          throw new WikiConflict("Act reference already used for a different revision");
        return { revision: this.lastChange(head, actPath(key)), replayed: true };
      }
      const observed = this.lastChange(head, pointerPath(normalized.slug));
      if (observed !== normalized.expectedRevision) {
        throw new WikiConflict("Expected page revision is stale", observed);
      }

      const temp = mkdtempSync(join(tmpdir(), "git-wiki-index-"));
      let commit;
      try {
        const env = {
          GIT_INDEX_FILE: join(temp, "index"),
          GIT_AUTHOR_NAME: "Inseme Wiki",
          GIT_AUTHOR_EMAIL: "wiki@localhost",
          GIT_COMMITTER_NAME: "Inseme Wiki",
          GIT_COMMITTER_EMAIL: "wiki@localhost",
        };
        this.git(head ? ["read-tree", head] : ["read-tree", "--empty"], { env });
        for (const [path, value] of [
          ...(!head ? [[INSTANCE_PATH, this.instanceId + "\n"]] : []),
          [pagePath(normalized.slug), content],
          [pointerPath(normalized.slug), key + "\n"],
          [actPath(key), record],
        ]) {
          const blob = this.git(["hash-object", "-w", "--stdin"], { input: value }).trim();
          this.git(["update-index", "--add", "--cacheinfo", "100644," + blob + "," + path], {
            env,
          });
        }
        const tree = this.git(["write-tree"], { env }).trim();
        commit = this.git(["commit-tree", tree, ...(head ? ["-p", head] : [])], {
          env,
          input: "Wiki revision: " + normalized.slug + "\n\nAct: " + key + "\n",
        }).trim();
        try {
          this.git(["update-ref", REF, commit, head || ZERO]);
        } catch (error) {
          if (this.head() !== head) continue;
          throw error;
        }
        return { revision: commit, replayed: false };
      } finally {
        rmSync(temp, { recursive: true, force: true });
      }
    }
    throw new WikiConflict("Git ref changed repeatedly; retry the same accepted Act");
  }

  history(slug) {
    if (!isSlug(slug)) throw new TypeError("Invalid page slug");
    const head = this.snapshot();
    if (!head) return [];
    return this.git(["log", "--format=%H", head, "--", pointerPath(slug)])
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((revision) => this.readPage(slug, revision));
  }

  compareRevisions(slug, left, right) {
    if (!isSlug(slug) || !isSha(left) || !isSha(right)) throw new TypeError("Invalid comparison");
    return this.git(["diff", this.snapshot(left), this.snapshot(right), "--", pagePath(slug)]);
  }

  // The projection is replaceable; a sink failure cannot undo the Git commit.
  // The sink receives the exact snapshot revision (including for empty Wikis)
  // and is responsible for atomic, non-regressing publication in its instance.
  async rebuildProjection(writeSnapshot, revision) {
    if (typeof writeSnapshot !== "function") throw new TypeError("Projection sink required");
    const head = this.snapshot(revision);
    const rows = [];
    if (head) {
      const files = this.git(["ls-tree", "-r", "--name-only", head, "pages"]).trim().split("\n");
      for (const file of files) {
        const slug = /^pages\/([a-z0-9][a-z0-9-]*)\.ref$/.exec(file)?.[1];
        if (!slug) continue;
        const page = this.readPage(slug, head);
        rows.push({
          instance_id: this.instanceId,
          slug,
          title: page.title,
          content: page.content,
          git_repository: this.instanceId,
          git_path: pagePath(slug),
          git_head_sha: page.revision,
          content_sha256: page.contentSha256,
          projection_status: "projected",
          subject_ref: page.subjectRef,
          author_name: page.authorName,
          membership_ref: page.attribution?.membership_ref ?? null,
          attribution_basis: page.attribution?.attribution_basis ?? null,
          act_ref: page.actRef,
        });
      }
    }
    await writeSnapshot({ instanceId: this.instanceId, repositoryHead: head, rows });
    return { repositoryHead: head, count: rows.length };
  }
}
