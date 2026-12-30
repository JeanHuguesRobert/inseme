import test from "node:test";
import assert from "node:assert/strict";
import { classifyCivicWorktree } from "../fracta/civic-source-observation.mjs";
const migration = "apps/platform/scripts/migrate-survey-to-pertitellu.js";
const fixture = "apps/platform/scripts/test-migrate-survey.test.js";
const note = "apps/platform/docs/LEPP_DATA_MIGRATION_STRATEGY.md";
test("only ordinary modifications to exact independent migration entrypoints are excluded", () => {
  assert.deepEqual(classifyCivicWorktree(` M ${migration}\0MM ${fixture}\0 M ${note}\0`), {
    dirty:false, execution_dirty:false, worktree_dirty:true, independent_work_count:3,
  });
  for (const row of [`?? ${migration}`, ` D ${migration}`, ` T ${migration}`, `UU ${migration}`, ` M ${migration}.js`,
    " M apps/platform/fracta/pertitellu-server.ts", " M apps/platform/fracta/civic-platform-server.mjs", " M pnpm-lock.yaml", " M packages/cop-host/src/lib/instanceResolver.js"]) {
    assert.equal(classifyCivicWorktree(row+"\0").dirty,true,row);
  }
  assert.equal(classifyCivicWorktree("").worktree_dirty,false);
});
