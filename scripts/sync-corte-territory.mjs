#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = new URL("..", import.meta.url).pathname;
const BARONS_RAW = "https://raw.githubusercontent.com/JeanHuguesRobert/barons-Mariani/main/projects/corti/atlas/lieux.json";
const MANIFEST_RAW = "https://raw.githubusercontent.com/JeanHuguesRobert/barons-Mariani/main/projects/corti/territory-manifest.yml";
const OUTPUT = path.join(ROOT, "packages/brique-oleole/src/data/corte-memory-places.js");
const REGISTRY = path.join(ROOT, "packages/brique-oleole/src/data/corte-place-links.json");
const CHECK = process.argv.includes("--check");

// Explicit links are declared by the Living Book manifest, never inferred here.

function slug(id) {
  return id.split(":").at(-1).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

const [atlasResponse, manifestResponse] = await Promise.all([fetch(BARONS_RAW), fetch(MANIFEST_RAW)]);
if (!atlasResponse.ok) throw new Error(`atlas_fetch_failed:${atlasResponse.status}`);
if (!manifestResponse.ok) throw new Error(`manifest_fetch_failed:${manifestResponse.status}`);
const atlas = await atlasResponse.json();
const manifestText = await manifestResponse.text();
const places = atlas.places || [];
const manifestLinks = new Map();
const linkPattern = /source_place_id:\s*["']?([^"'\n]+)["']?[\s\S]*?target_place_ref:\s*["']?([^"'\n]+)["']?[\s\S]*?basis:\s*["']([^"'\n]+)["']\s*status:\s*(\w+)/g;
for (const match of manifestText.matchAll(linkPattern)) {
  const [, source, target, basis, status] = match;
  if (status === "verified") manifestLinks.set(source.trim(), { oleole_place_ref: target.trim(), basis: basis.trim() });
}
const sourceHash = crypto.createHash("sha256").update(JSON.stringify({ atlas, manifestText })).digest("hex");
const georeferenced = places.filter((p) => p.geometry?.type === "Point");

const memoryPlaces = georeferenced.map((p) => ({
  id: p.id,
  name: p.name,
  type: p.type,
  status: p.status,
  lat: p.geometry.coordinates[1],
  lng: p.geometry.coordinates[0],
  url: `https://corti.acorsica.org/ressources/atlas.html#atlas-corti-place-${slug(p.id)}`,
  oleole_place_ref: manifestLinks.get(p.id)?.oleole_place_ref ?? null,
  events: p.events || [],
  manuscript_chapters: p.manuscript_chapters || [],
  sources: p.sources || [],
  note: p.note || null,
  protection: p.protection || null,
}));

const links = places.map((p) => ({
  corti_place_id: p.id,
  oleole_place_ref: manifestLinks.get(p.id)?.oleole_place_ref ?? null,
  state: manifestLinks.has(p.id) ? "linked" : "unlinked",
  basis: manifestLinks.get(p.id)?.basis ?? "not yet explicitly established",
  geometry_in_source: Boolean(p.geometry),
}));

const generated = `// GENERATED FROM the Corti Living Book atlas.\n// Do not edit by hand; run: node scripts/sync-corte-territory.mjs\nexport const CORTE_MEMORY_PLACES = ${JSON.stringify(memoryPlaces, null, 2)};\n`;
const registry = JSON.stringify({
  schema: "living-territory-place-links/v1",
  source: { atlas: BARONS_RAW, manifest: MANIFEST_RAW },
  source_sha256: sourceHash,
  policy: "Only explicit, verified identities become linked; no proximity inference.",
  links,
}, null, 2) + "\n";

console.log(JSON.stringify({
  places: places.length,
  georeferenced: georeferenced.length,
  linked: links.filter((x) => x.state === "linked").length,
  unlinked: links.filter((x) => x.state === "unlinked").length,
  outputs: [OUTPUT, REGISTRY],
}, null, 2));

if (CHECK) {
  const currentOutput = await fs.readFile(OUTPUT, "utf8").catch(() => null);
  const currentRegistry = await fs.readFile(REGISTRY, "utf8").catch(() => null);
  if (currentOutput !== generated || currentRegistry !== registry) {
    console.error("corte_territory_drift_detected");
    process.exit(2);
  }
  console.log("corte_territory_check=clean");
} else {
  await fs.writeFile(OUTPUT, generated);
  await fs.writeFile(REGISTRY, registry);
}
