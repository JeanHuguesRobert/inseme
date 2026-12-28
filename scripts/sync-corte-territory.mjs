#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { Buffer } from "node:buffer";

const ROOT = new URL("..", import.meta.url).pathname;
const BARONS_RAW = "https://github.com/JeanHuguesRobert/barons-Mariani/blob/main/projects/corti/atlas/lieux.json";
const MANIFEST_RAW = "https://github.com/JeanHuguesRobert/barons-Mariani/blob/main/projects/corti/territory-manifest.yml";
const OUTPUT = path.join(ROOT, "packages/brique-oleole/src/data/corte-memory-places.js");
const REGISTRY = path.join(ROOT, "packages/brique-oleole/src/data/corte-place-links.json");
const PLACE_SEEDS = path.join(ROOT, "packages/brique-oleole/src/data/corte-linked-place-seeds.js");
const CHECK = process.argv.includes("--check");

// Explicit links are declared by the Living Book manifest, never inferred here.

function slug(id) {
  return id.split(":").at(-1).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

const GITHUB_API = "https://api.github.com/repos/JeanHuguesRobert/barons-Mariani/contents/";
async function fetchGithubFile(file) {
  const response = await fetch(GITHUB_API + file + "?ref=main", {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "inseme-oleole-territory-sync" },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`github_fetch_failed:${response.status}:${file}`);
  const body = await response.json();
  return Buffer.from(body.content.replace(/\s/g, ""), "base64").toString("utf8");
}
const [atlasText, manifestText] = await Promise.all([
  fetchGithubFile("projects/corti/atlas/lieux.json"),
  fetchGithubFile("projects/corti/territory-manifest.yml"),
]);
const atlas = JSON.parse(atlasText);
const places = atlas.places || [];
const manifestLinks = new Map();
const linkPattern = /source_place_id:\s*["']?([^"'\n]+)["']?[\s\S]*?target_place_ref:\s*["']?([^"'\n]+)["']?[\s\S]*?basis:\s*["']([^"'\n]+)["']\s*status:\s*(\w+)/g;
for (const match of manifestText.matchAll(linkPattern)) {
  const [, source, target, basis, status] = match;
  if (status === "verified") manifestLinks.set(source.trim(), { oleole_place_ref: target.trim(), basis: basis.trim() });
}
const sourceHash = crypto.createHash("sha256").update(JSON.stringify({ atlas, manifestText })).digest("hex");
const georeferenced = places.filter((p) => p.geometry?.type === "Point");

const atlasById = new Map(places.map((p) => [p.id, p]));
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
const linkedSeeds = [...manifestLinks.entries()].map(([sourceId, link]) => {
  const p = atlasById.get(sourceId);
  if (!p?.geometry || p.geometry.type !== "Point") return null;
  const type = String(p.type || "poi");
  const classification = type.includes("voie") ? "place" : type.includes("édifice") || type.includes("fortification") || type.includes("gare") ? "poi" : "poi";
  return {
    id: link.oleole_place_ref,
    name: p.name,
    lat: p.geometry.coordinates[1],
    lng: p.geometry.coordinates[0],
    classification,
    status: "open",
    precision_default: "poi",
    territory_source: p.id,
  };
}).filter(Boolean);
const generatedSeeds = `// GENERATED FROM the Corti Living Book territory manifest + atlas.\n// Do not edit by hand; run: node scripts/sync-corte-territory.mjs\nexport const CORTE_LINKED_PLACE_SEEDS = ${JSON.stringify(linkedSeeds, null, 2)};\n`;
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
  outputs: [OUTPUT, REGISTRY, PLACE_SEEDS],
}, null, 2));

if (CHECK) {
  const currentOutput = await fs.readFile(OUTPUT, "utf8").catch(() => null);
  const currentRegistry = await fs.readFile(REGISTRY, "utf8").catch(() => null);
  const currentSeeds = await fs.readFile(PLACE_SEEDS, "utf8").catch(() => null);
  if (currentOutput !== generated || currentRegistry !== registry || currentSeeds !== generatedSeeds) {
    console.error("corte_territory_drift_detected");
    process.exit(2);
  }
  console.log("corte_territory_check=clean");
} else {
  await fs.writeFile(OUTPUT, generated);
  await fs.writeFile(REGISTRY, registry);
  await fs.writeFile(PLACE_SEEDS, generatedSeeds);
}
