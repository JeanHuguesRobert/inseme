import { useState, useEffect } from "react";
import { getSupabase } from "@inseme/cop-host";
import { observeDelegateVote } from "../lib/vote-observation.js";

export function useVoteRecommendation(propositionId, userId, tags, instanceId) {
  const tagKey = JSON.stringify(
    [...new Set((tags || []).map((t) => t.tag?.id).filter(Boolean))].sort()
  );
  const scopeKey = JSON.stringify([instanceId, propositionId, userId, tagKey]);
  const [observation, setObservation] = useState(null);
  useEffect(() => {
    let cancelled = false;
    const tagIds = JSON.parse(tagKey);
    if (!instanceId || !userId || !propositionId || !tagIds.length) return;
    observeDelegateVote(getSupabase(), { instanceId, propositionId, userId, tagIds })
      .then((recommendation) => {
        if (!cancelled) setObservation({ scopeKey, recommendation });
      })
      .catch((error) => {
        console.error("Error fetching delegate vote:", error);
        if (!cancelled) setObservation({ scopeKey, recommendation: null });
      });
    return () => {
      cancelled = true;
    };
  }, [scopeKey, instanceId, propositionId, userId, tagKey]);
  const current = observation?.scopeKey === scopeKey;
  return {
    recommendation: current ? observation.recommendation : null,
    loading: !current && Boolean(instanceId && userId && propositionId && tagKey !== "[]"),
  };
}
