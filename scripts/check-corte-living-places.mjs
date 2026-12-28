#!/usr/bin/env node
import { CORTE_LINKED_PLACE_SEEDS } from "../packages/brique-oleole/src/data/corte-linked-place-seeds.js";
import { CORTE_MEMORY_PLACES } from "../packages/brique-oleole/src/data/corte-memory-places.js";
import links from "../packages/brique-oleole/src/data/corte-place-links.json" with { type: "json" };

const errors = [];
const linked = links.links.filter((x) => x.state === "linked");
const memoryByRef = new Map(
  CORTE_MEMORY_PLACES.filter((x) => x.oleole_place_ref).map((x) => [x.oleole_place_ref, x]),
);
const seedsById = new Map(CORTE_LINKED_PLACE_SEEDS.map((x) => [x.id, x]));

for (const link of linked) {
  const seed = seedsById.get(link.oleole_place_ref);
  const memory = memoryByRef.get(link.oleole_place_ref);
  if (!seed) errors.push(`missing_seed:${link.oleole_place_ref}`);
  if (!memory) errors.push(`missing_memory:${link.oleole_place_ref}`);
  if (seed && memory && (Math.abs(seed.lat - memory.lat) > 1e-9 || Math.abs(seed.lng - memory.lng) > 1e-9)) {
    errors.push(`geometry_mismatch:${link.oleole_place_ref}`);
  }
  if (memory && !memory.url) errors.push(`missing_memory_url:${link.oleole_place_ref}`);
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(JSON.stringify({ linked: linked.length, seeds: seedsById.size, memory: memoryByRef.size, status: "ok" }, null, 2));
