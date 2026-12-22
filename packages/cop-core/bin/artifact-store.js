#!/usr/bin/env node
// Local batch adapter for non-JS COP handlers. The physical binding is explicit;
// the bytes (base64 transport only) and the existing ArtifactStore own identity.
import { readFileSync } from "node:fs";
import { createFsArtifactStore } from "../src/cop-event-artifacts.js";
try {
  const [operation, bindingJson] = process.argv.slice(2);
  if (!["put", "get"].includes(operation)) throw Error("invalid_operation");
  const binding = JSON.parse(bindingJson);
  const store = createFsArtifactStore({ ...binding, readOnly: operation === "get" });
  const batch = JSON.parse(readFileSync(0, "utf8"));
  if (!Array.isArray(batch)) throw Error("invalid_batch");
  const result = batch.map((item) => {
    if (operation === "put") {
      if (typeof item !== "string") throw Error("invalid_body");
      return store.put(Buffer.from(item, "base64"));
    }
    const a = store.get(item);
    if (!a) throw Error("artifact_missing");
    return { ...a, body: a.body.toString("base64") };
  });
  process.stdout.write(JSON.stringify(result) + "\n");
} catch (e) {
  process.stderr.write((e.code || e.message || "artifact_store_failed") + "\n");
  process.exitCode = 1;
}
