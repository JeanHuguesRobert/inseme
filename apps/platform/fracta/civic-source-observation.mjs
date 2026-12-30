import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Standalone historical transformation, its dedicated test and strategy note are not inputs
// of the civic HTTP server or its runtime dependency qualification. This is
// deliberately an exact exception, not a suffix or directory exclusion.
const independentEntrypoints = new Set([
  "apps/platform/scripts/migrate-survey-to-pertitellu.js",
  "apps/platform/scripts/test-migrate-survey.test.js",
  "apps/platform/docs/LEPP_DATA_MIGRATION_STRATEGY.md",
]);
export function classifyCivicWorktree(status) {
  const rows = status.split("\0").filter(Boolean);
  const relevant = rows.filter((row) =>
    row[2] !== " " || !/^(?: M|M |MM)$/.test(row.slice(0, 2)) ||
    !independentEntrypoints.has(row.slice(3))
  );
  return { dirty: relevant.length > 0, execution_dirty: relevant.length > 0,
    worktree_dirty: rows.length > 0, independent_work_count: rows.length - relevant.length };
}
export function observeCivicSource(root = fileURLToPath(new URL("../../..", import.meta.url))) {
  const git = (...args) => execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8", timeout: 5000,
  }).trimEnd();
  const revision = git("rev-parse", "HEAD");
  const branch = git("branch", "--show-current");
  const state = classifyCivicWorktree(git("status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"));
  if (git("rev-parse", "HEAD") !== revision) throw Error("civic_source_advanced");
  return { revision, branch, ...state };
}
export function observeCivicStartup(root = fileURLToPath(new URL("../../..", import.meta.url))) {
  try {
    const source = observeCivicSource(root);
    const published = execFileSync("git", ["-C", root, "rev-parse", "refs/remotes/origin/main"], {encoding:"utf8",timeout:5000}).trim();
    if (!/^[a-f0-9]{40}$/.test(source.revision) || source.branch !== "main" || source.dirty || published !== source.revision) return null;
    // dirty denotes the execution inputs; whole-checkout WIP remains visible.
    return { inseme: source };
  } catch { return null; }
}
