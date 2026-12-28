/**
 * First instance of the generic living-territory/v1 bridge.
 * The Living Book manifest is authoritative; this module derives the
 * current Olé Olé -> memory links from the generated synchronization data.
 */
import placeLinks from "./corte-place-links.json";
import { CORTE_MEMORY_PLACES } from "./corte-memory-places.js";

const places = Object.fromEntries(
  placeLinks.links
    .filter((link) => link.state === "linked" && link.oleole_place_ref)
    .map((link) => {
      const memory = CORTE_MEMORY_PLACES.find((place) => place.id === link.corti_place_id);
      return [link.oleole_place_ref, memory?.url || null];
    })
    .filter(([, url]) => url)
);

export const CORTE_TERRITORY = Object.freeze({
  schema: "living-territory/v1",
  territory_id: "corte",
  book_id: "corti",
  name: "Corte",
  name_co: "Corti",
  insee: "2B096",
  canonical_url: "https://corti.acorsica.org/",
  atlas_url: "https://corti.acorsica.org/ressources/atlas.html",
  manifest_url:
    "https://github.com/JeanHuguesRobert/barons-Mariani/blob/main/projects/corti/territory-manifest.yml",
  places: Object.freeze(places),
});
