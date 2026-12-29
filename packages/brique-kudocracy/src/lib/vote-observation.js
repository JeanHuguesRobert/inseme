// Legacy row observations, not COP receipts or proof of voting authority.
const orientations = new Set(["approve", "disapprove", "neutral", "false_choice"]);

export async function changeObservedVote(
  client,
  { instanceId, propositionId, userId, currentVote, voteValue, metadata = {} }
) {
  if (!client || !instanceId || !propositionId || !userId || !orientations.has(voteValue))
    throw new Error("Vote context unavailable");
  const scope = { instance_id: instanceId, proposition_id: propositionId, user_id: userId };
  if (
    currentVote &&
    (!currentVote.id || Object.entries(scope).some(([k, v]) => currentVote[k] !== v))
  )
    throw new Error("Vote context changed");
  const removing = currentVote?.vote_value === voteValue;
  let query = client.from("votes");
  if (currentVote) {
    query = removing
      ? query.delete()
      : query.update({ vote_value: voteValue, metadata, updated_at: new Date().toISOString() });
    query = query.eq("id", currentVote.id).eq("vote_value", currentVote.vote_value);
    for (const [k, v] of Object.entries(scope)) query = query.eq(k, v);
  } else {
    query = query.insert({ ...scope, vote_value: voteValue, metadata });
  }
  const { data, error } = await query
    .select("id,instance_id,proposition_id,user_id,vote_value")
    .single();
  if (error) throw error;
  if (
    !data?.id ||
    Object.entries(scope).some(([k, v]) => data[k] !== v) ||
    data.vote_value !== voteValue ||
    (currentVote && data.id !== currentVote.id)
  )
    throw new Error("Vote effect not observed");
  return {
    status: "row_observed",
    operation: removing ? "remove" : currentVote ? "update" : "insert",
    row: data,
  };
}

// A single explicit, active topical delegate with an observed direct vote.
// Multiple possible delegates are not resolved by arbitrary database row order.
export async function observeDelegateVote(client, { instanceId, propositionId, userId, tagIds }) {
  if (!client || !instanceId || !propositionId || !userId || !tagIds.length) return null;
  const { data: grants, error: grantError } = await client
    .from("delegations")
    .select("delegate_id,tag_id,tag:tags(name)")
    .eq("instance_id", instanceId)
    .eq("delegator_id", userId)
    .eq("status", "active")
    .in("tag_id", tagIds);
  if (grantError) throw grantError;
  const ids = [...new Set((grants || []).map((g) => g.delegate_id))];
  if (ids.length !== 1 || !ids[0] || ids[0] === userId) return null;
  const { data: votes, error: voteError } = await client
    .from("votes")
    .select("user_id,vote_value,users!votes_user_id_fkey(display_name)")
    .eq("instance_id", instanceId)
    .eq("proposition_id", propositionId)
    .eq("user_id", ids[0])
    .is("delegated_from_user_id", null);
  if (voteError) throw voteError;
  if (votes?.length !== 1 || votes[0].user_id !== ids[0] || !orientations.has(votes[0].vote_value))
    return null;
  const vote = votes[0];
  return {
    delegateId: vote.user_id,
    delegateName: vote.users?.display_name || "Délégué",
    voteValue: vote.vote_value,
    tagName:
      [...new Set(grants.map((g) => g.tag?.name).filter(Boolean))].sort().join(", ") || "un sujet",
  };
}

export function parseObservedTally(data) {
  const keys = ["approve", "disapprove", "blank", "falseChoice", "proxyCount"];
  if (!data || !keys.every((key) => Number.isSafeInteger(data[key]) && data[key] >= 0))
    throw new Error("Tally not observed");
  return Object.fromEntries(keys.map((key) => [key, data[key]]));
}

// Counts visible direct rows; never resolves a delegation or certifies a tally.
export function countVoteOrientations(votes) {
  const result = { approve: 0, disapprove: 0, blank: 0, falseChoice: 0, total: 0 };
  for (const { vote_value: value } of votes) {
    if (value === "approve" || value === true) result.approve++;
    else if (value === "disapprove" || value === false) result.disapprove++;
    else if (value === "neutral" || value === "blank" || value === null) result.blank++;
    else if (value === "false_choice") result.falseChoice++;
    else throw new Error("Unknown vote orientation");
    result.total++;
  }
  return result;
}
