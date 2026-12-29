import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
for (const path of [
  "../../../apps/platform/src/components/bob/v2/useChatLogic.js",
  "../../room/components/chat/useChatLogic.js",
]) {
  test("chat creation never returns a synthetic proposal: " + path, () => {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    const block = source
      .split("const createProposition = useCallback(")[1]
      .split("// Determine if a real conversation")[0];
    assert.match(block, /if \(created\?\.id\)/);
    assert.doesNotMatch(block, /const fake|return fake|p-\$\{Date\.now/);
    assert.match(block, /Création de la proposition non confirmée/);
  });
}
