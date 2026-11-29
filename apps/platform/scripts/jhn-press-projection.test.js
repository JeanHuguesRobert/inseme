import test from "node:test";
import assert from "node:assert/strict";
import { projectPressMarkdown, fetchPressProjection } from "./jhn-press-projection.js";
const fixture = "---\ntitle: Test\n---\n# Dossier de presse\n[Bio](README.md#bio) [Lien](https://example.org/) [Ancre](#ici)\n";
test("projects public Markdown, removing metadata and resolving relative source links", () => {
  const result = projectPressMarkdown(fixture);
  assert.equal(result, "# Dossier de presse\n[Bio](https://github.com/JeanHuguesRobert/JeanHuguesRobert/blob/main/README.md#bio) [Lien](https://example.org/) [Ancre](#ici)\n");
  assert.throws(() => projectPressMarkdown("<html>404</html>"), /frontmatter/);
});
test("fails before projection on an unavailable source", async () => {
  await assert.rejects(fetchPressProjection({ fetcher: async () => ({ ok: false, status: 404 }) }), /HTTP 404/);
});
