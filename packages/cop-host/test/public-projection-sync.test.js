import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { syncPublicProjection } from "../src/public-projection-sync.js";

test("physical projection refresh is idempotent and preserves extra files", (t) => {
  const root = mkdtempSync(join(tmpdir(), "projection-sync-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const src = join(root, "source"),
    dst = join(root, "dest");
  mkdirSync(join(src, "prompts"), { recursive: true });
  const file = join(src, "prompts", "oracle.md");
  writeFileSync(file, "original");
  assert.equal(syncPublicProjection(src, dst), 1);
  writeFileSync(file, "updated");
  writeFileSync(join(dst, "extra"), "preserve");
  assert.equal(syncPublicProjection(src, dst), 1);
  assert.equal(readFileSync(join(dst, "prompts", "oracle.md"), "utf8"), "updated");
  assert.equal(syncPublicProjection(src, dst), 0);
  assert.equal(readFileSync(join(dst, "extra"), "utf8"), "preserve");
  const link = join(root, "link");
  symlinkSync(src, link, process.platform === "win32" ? "junction" : "dir");
  assert.equal(syncPublicProjection(src, link), 0);
});
