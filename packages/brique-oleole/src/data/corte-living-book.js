/**
 * First instance of the generic living-territory/v1 bridge.
 * This is a linkage layer only: authoritative history remains in the Living Book.
 */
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
  places: Object.freeze({
    "place:corte-citadelle":
      "https://corti.acorsica.org/ressources/atlas.html#atlas-corti-place-citadelle",
    "place:corte": "https://corti.acorsica.org/ressources/atlas.html",
  }),
});

export function livingBookPlaceUrl(placeId) {
  return CORTE_TERRITORY.places[placeId] || null;
}
