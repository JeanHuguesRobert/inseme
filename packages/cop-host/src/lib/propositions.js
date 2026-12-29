import { splitPropositionTags } from "./proposition-tags.js";
import { getSupabase, getInstance } from "../client/supabase.js";
import { appendOrMergeLastModifiedBy } from "./socialMetadata.js";
import { validatePetitionUrl } from "@inseme/kudocracy";

export async function createPropositionWithTags(input) {
  return createObservedProposition(getSupabase(), getInstance()?.instanceId, input);
}

export async function createObservedProposition(
  client,
  instanceId,
  {
    userId,
    userDisplayName = null,
    title,
    description,
    status = "active",
    selectedTags = [],
    petitionUrl = null,
  }
) {
  if (!userId) throw new Error("userId is required");
  if (!title?.trim() || !description?.trim()) throw new Error("title and description are required");

  const { existingTagIds, tagsToCreate } = splitPropositionTags(selectedTags);
  if (!instanceId) throw new Error("Instance de la proposition non déterminée");

  // Validate petition URL if provided
  if (petitionUrl) {
    const validation = validatePetitionUrl(petitionUrl);
    if (!validation.valid) {
      throw new Error(validation.error);
    }
  }

  // Build metadata object with lastModifiedBy
  let metadata = {
    schemaVersion: 1,
  };

  // Add petition_url to metadata if provided
  if (petitionUrl && petitionUrl.trim()) {
    metadata.petition_url = petitionUrl.trim();
  }

  // Stamp lastModifiedBy for audit trail
  metadata = appendOrMergeLastModifiedBy(metadata, {
    id: userId,
    displayName: userDisplayName,
  });

  // Check existing IDs before creating a proposition; never silently drop a topic.
  if (existingTagIds.length) {
    const { data, error } = await client
      .from("tags")
      .select("id")
      .eq("instance_id", instanceId)
      .in("id", existingTagIds);
    if (error) throw error;
    if (
      !Array.isArray(data) ||
      existingTagIds.some((id) => !data.some((row) => String(row.id) === String(id)))
    )
      throw new Error("Un sujet sélectionné est introuvable dans cette instance");
  }

  let createdTagIds = [];
  if (tagsToCreate.length > 0) {
    // Chat topic names can refer to an existing tag. Reuse scoped matches.
    const { data: known, error: lookupError } = await client
      .from("tags")
      .select("id,name,instance_id")
      .eq("instance_id", instanceId)
      .in(
        "name",
        tagsToCreate.map((tag) => tag.name)
      );
    if (lookupError) throw lookupError;
    if (!Array.isArray(known) || known.some((tag) => !tag.id || tag.instance_id !== instanceId))
      throw new Error("Recherche des sujets non confirmée");
    createdTagIds = known.map((tag) => tag.id);
    const missing = tagsToCreate.filter((tag) => !known.some((row) => row.name === tag.name));
    if (missing.length) {
      const { data: insertedTags, error: tagsInsertError } = await client
        .from("tags")
        .insert(missing.map((tag) => ({ ...tag, instance_id: instanceId })))
        .select();
      if (tagsInsertError) throw tagsInsertError;
      if (
        !Array.isArray(insertedTags) ||
        insertedTags.length !== missing.length ||
        insertedTags.some((tag) => !tag.id || tag.instance_id !== instanceId) ||
        missing.some((tag) => !insertedTags.some((row) => row.name === tag.name))
      )
        throw new Error("Création des sujets non confirmée");
      createdTagIds.push(...insertedTags.map((tag) => tag.id));
    }
  }

  const { data: proposition, error: propError } = await client
    .from("propositions")
    .insert({
      instance_id: instanceId,
      title: title.trim(),
      description: description.trim(),
      author_id: userId,
      status,
      metadata,
    })
    .select()
    .single();
  if (propError) throw propError;
  if (
    !proposition?.id ||
    proposition.instance_id !== instanceId ||
    proposition.author_id !== userId
  )
    throw new Error("Création de la proposition non confirmée");

  const tagIdsToLink = [...new Set([...existingTagIds, ...createdTagIds])];

  if (tagIdsToLink.length > 0) {
    const linkPayload = tagIdsToLink.map((tagId) => ({
      proposition_id: proposition.id,
      tag_id: tagId,
    }));

    const { data: links, error: linkError } = await client
      .from("proposition_tags")
      .insert(linkPayload)
      .select("proposition_id,tag_id");
    if (
      linkError ||
      !Array.isArray(links) ||
      links.length !== linkPayload.length ||
      linkPayload.some(
        (link) =>
          !links.some(
            (row) => row.proposition_id === link.proposition_id && row.tag_id === link.tag_id
          )
      )
    ) {
      const error = new Error(
        "Proposition créée, association des sujets non confirmée. Vérifiez avant de réessayer.",
        { cause: linkError }
      );
      error.propositionId = proposition.id;
      throw error;
    }
  }

  return proposition;
}
