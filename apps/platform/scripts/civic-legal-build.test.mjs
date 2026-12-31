import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { build } from "vite";

test("the compiled legal route carries the exact versioned civic terms, without a Markdown fetch", async () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const terms = await readFile(
    new URL("../public/docs/civic-public-participation-v1.md", import.meta.url),
    "utf8"
  );
  const result = await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: [
      {
        name: "observe-legal-component-props",
        enforce: "pre",
        resolveId(id) {
          if (id === "@inseme/ui" || id === "@inseme/kudocracy") return "\0" + id;
        },
        load(id) {
          if (id === "\0@inseme/ui") return "export function LegalPage() {}";
          if (id === "\0@inseme/kudocracy")
            return 'export const LEGAL_PATHS={TERMS_OF_USE:"/legacy/terms.md",PRIVACY_POLICY:"/legacy/privacy.md"}';
        },
      },
    ],
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(new URL("../src/components/common/LegalLinks.jsx", import.meta.url)),
        formats: ["es"],
        fileName: "legal",
      },
    },
  });
  const output = (Array.isArray(result) ? result[0] : result).output;
  const code = output.find((chunk) => chunk.type === "chunk").code;
  assert.ok(code.length < 200000, "the fixture must not bundle the shared UI barrel");
  let LegalPage;
  try {
    ({ LegalPage } = await import(
      "data:text/javascript;base64," + Buffer.from(code).toString("base64")
    ));
  } catch (error) {
    throw new Error("Cannot evaluate the compiled legal component: " + error.message);
  }
  for (const type of ["terms", "privacy"]) {
    const civic = LegalPage({ type, civic: true }).props.children[0].props;
    assert.equal(civic.content, terms);
    assert.equal(civic.url, undefined);
    assert.ok(civic.content.includes("platform-public-v1"));
    const legacy = LegalPage({ type }).props.children[0].props;
    assert.equal(legacy.content, undefined);
    assert.equal(legacy.url, "/legacy/" + type + ".md");
  }
});
