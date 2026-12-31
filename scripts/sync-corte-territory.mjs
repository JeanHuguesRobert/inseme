#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { Buffer } from "node:buffer";
import { format, resolveConfig } from "prettier";

const ROOT = new URL("..", import.meta.url).pathname;
const BARONS_RAW =
  "https://github.com/JeanHuguesRobert/barons-Mariani/blob/main/projects/corti/atlas/lieux.json";
const MANIFEST_RAW =
  "https://github.com/JeanHuguesRobert/barons-Mariani/blob/main/projects/corti/territory-manifest.yml";
const OUTPUT = path.join(ROOT, "packages/brique-oleole/src/data/corte-memory-places.js");
const REGISTRY = path.join(ROOT, "packages/brique-oleole/src/data/corte-place-links.json");
const PLACE_SEEDS = path.join(ROOT, "packages/brique-oleole/src/data/corte-linked-place-seeds.js");
const CHECK = process.argv.includes("--check");

// Explicit links are declared by the Living Book manifest, never inferred here.

function slug(id) {
  return id
    .split(":")
    .at(-1)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const GITHUB_API = "https://api.github.com/repos/JeanHuguesRobert/barons-Mariani/contents/";
async function fetchGithubFile(file) {
  const response = await fetch(GITHUB_API + file + "?ref=main", {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "inseme-oleole-territory-sync",
    },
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
const linkPattern =
  /source_place_id:\s*["']?([^"'\n]+)["']?[\s\S]*?target_place_ref:\s*["']?([^"'\n]+)["']?[\s\S]*?basis:\s*["']([^"'\n]+)["']\s*status:\s*(\w+)/g;
for (const match of manifestText.matchAll(linkPattern)) {
  const [, source, target, basis, status] = match;
  if (status === "verified")
    manifestLinks.set(source.trim(), { oleole_place_ref: target.trim(), basis: basis.trim() });
}
const sourceHash = crypto
  .createHash("sha256")
  .update(JSON.stringify({ atlas, manifestText }))
  .digest("hex");
const georeferenced = places.filter((p) => p.geometry?.type === "Point");
const canonicalRef = (p) => `place:corte-${slug(p.id)}`;

const atlasById = new Map(places.map((p) => [p.id, p]));
const memoryPlaces = georeferenced.map((p) => ({
  id: p.id,
  name: p.name,
  type: p.type,
  status: p.status,
  lat: p.geometry.coordinates[1],
  lng: p.geometry.coordinates[0],
  url: `https://corti.acorsica.org/ressources/atlas.html#atlas-corti-place-${slug(p.id)}`,
  oleole_place_ref: manifestLinks.get(p.id)?.oleole_place_ref ?? canonicalRef(p),
  events: p.events || [],
  manuscript_chapters: p.manuscript_chapters || [],
  sources: p.sources || [],
  note: p.note || null,
  protection: p.protection || null,
}));

const existingExplicitRefs = new Set([...manifestLinks.values()].map((x) => x.oleole_place_ref));
const generatedRefs = new Map();
for (const p of places.filter((x) => x.geometry?.type === "Point")) {
  const ref = manifestLinks.get(p.id)?.oleole_place_ref ?? canonicalRef(p);
  const previous = generatedRefs.get(ref);
  if (previous && previous !== p.id)
    throw new Error(`place_ref_collision:${ref}:${previous}:${p.id}`);
  generatedRefs.set(ref, p.id);
}
const links = places.map((p) => {
  if (!p.geometry || p.geometry.type !== "Point") {
    return {
      corti_place_id: p.id,
      oleole_place_ref: null,
      state: "unmapped",
      basis: "no published point geometry",
      geometry_in_source: false,
    };
  }
  const explicit = manifestLinks.get(p.id);
  return {
    corti_place_id: p.id,
    oleole_place_ref: explicit?.oleole_place_ref ?? canonicalRef(p),
    state: explicit ? "verified" : "derived",
    basis: explicit?.basis ?? "deterministic territorial ref derived from corti place id",
    geometry_in_source: true,
  };
});

const generated = await format(
  `// GENERATED FROM the Corti Living Book atlas.\n// Do not edit by hand; run: node scripts/sync-corte-territory.mjs\nexport const CORTE_MEMORY_PLACES = ${JSON.stringify(memoryPlaces, null, 2)};\n`,
  { ...(await resolveConfig(OUTPUT)), filepath: OUTPUT }
);
const manualPlaceSeedText = await fs.readFile(
  path.join(ROOT, "packages/brique-oleole/src/lib/places-seed.js"),
  "utf8"
);
const manualPlaceIds = new Set(
  [...manualPlaceSeedText.matchAll(/id:\s*[\"]([^\"]+)[\"]/g)].map((m) => m[1])
);
const linkedSeeds = links
  .filter((link) => link.oleole_place_ref && !manualPlaceIds.has(link.oleole_place_ref))
  .map((link) => {
    const p = atlasById.get(link.corti_place_id);
    const type = String(p?.type || "poi");
    const classification = type.includes("voie") || type.includes("place") ? "place" : "poi";
    return {
      id: link.oleole_place_ref,
      name: p.name,
      lat: p.geometry.coordinates[1],
      lng: p.geometry.coordinates[0],
      classification,
      status: "open",
      precision_default: "poi",
      territory_source: p.id,
      territory_link_state: link.state,
    };
  });
const generatedSeeds = await format(
  `// GENERATED FROM the Corti Living Book territory manifest + atlas.\n// Do not edit by hand; run: node scripts/sync-corte-territory.mjs\nexport const CORTE_LINKED_PLACE_SEEDS = ${JSON.stringify(linkedSeeds, null, 2)};\n`,
  { ...(await resolveConfig(PLACE_SEEDS)), filepath: PLACE_SEEDS }
);
const registry =
  JSON.stringify(
    {
      schema: "living-territory-place-links/v1",
      source: { atlas: BARONS_RAW, manifest: MANIFEST_RAW },
      source_sha256: sourceHash,
      policy: "Only explicit, verified identities become linked; no proximity inference.",
      links,
    },
    null,
    2
  ) + "\n";

console.log(
  JSON.stringify(
    {
      places: places.length,
      georeferenced: georeferenced.length,
      verified: links.filter((x) => x.state === "verified").length,
      derived: links.filter((x) => x.state === "derived").length,
      unmapped: links.filter((x) => x.state === "unmapped").length,
      outputs: [OUTPUT, REGISTRY, PLACE_SEEDS],
    },
    null,
    2
  )
);

if (CHECK) {
  const currentOutput = await fs.readFile(OUTPUT, "utf8").catch(() => null);
  const currentRegistry = await fs.readFile(REGISTRY, "utf8").catch(() => null);
  const currentSeeds = await fs.readFile(PLACE_SEEDS, "utf8").catch(() => null);
  if (
    currentOutput !== generated ||
    currentRegistry !== registry ||
    currentSeeds !== generatedSeeds
  ) {
    console.error("corte_territory_drift_detected");
    process.exit(2);
  }
  console.log("corte_territory_check=clean");
} else {
  await fs.writeFile(OUTPUT, generated);
  await fs.writeFile(REGISTRY, registry);
  await fs.writeFile(PLACE_SEEDS, generatedSeeds);
}
