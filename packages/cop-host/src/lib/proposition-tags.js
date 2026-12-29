// Both forms submit strings: existing UUIDs from the civic form,
// topic names from the chat form. Preserve explicit object and legacy numeric IDs.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function splitPropositionTags(selectedTags) {
  if (!Array.isArray(selectedTags)) throw new TypeError("Expected selected tags");
  const ids = new Set();
  const names = new Set();
  for (const tag of selectedTags) {
    if (typeof tag === "number" && Number.isSafeInteger(tag) && tag > 0) ids.add(tag);
    else if (typeof tag === "string" && uuid.test(tag)) ids.add(tag.toLowerCase());
    else if (tag && typeof tag === "object" && tag.id && !String(tag.id).startsWith("new-")) {
      if (
        !(typeof tag.id === "number" && Number.isSafeInteger(tag.id) && tag.id > 0) &&
        !(typeof tag.id === "string" && uuid.test(tag.id))
      )
        throw new TypeError("Invalid tag ID");
      ids.add(typeof tag.id === "string" ? tag.id.toLowerCase() : tag.id);
    } else {
      const name =
        typeof tag === "string" ? tag.trim() : typeof tag?.name === "string" ? tag.name.trim() : "";
      if (!name) throw new TypeError("Invalid tag name");
      names.add(name);
    }
  }
  return {
    existingTagIds: [...ids],
    tagsToCreate: [...names].map((name) => ({ name, description: "" })),
  };
}
