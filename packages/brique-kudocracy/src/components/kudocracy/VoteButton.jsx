import React, { useState, useMemo } from "react";
import { getSupabase } from "@inseme/cop-host";
import { getGovernanceModel } from "@inseme/kudocracy";
import { changeObservedVote } from "../../lib/vote-observation.js";

export default function VoteButton({
  instanceId,
  propositionId,
  userId,
  currentVote,
  onVoteChange,
  modelId = "democratie_directe",
}) {
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);

  const model = useMemo(() => getGovernanceModel(modelId), [modelId]);

  const options = useMemo(() => {
    return (model?.propositionVoteOptions || []).map((opt) => ({
      value: opt.id,
      label: opt.label,
      color: opt.color,
      displayClass: `bg-${opt.color}-600 text-white`,
      hoverClass: `bg-${opt.color}-100 text-${opt.color}-700 hover:bg-${opt.color}-200`,
    }));
  }, [model]);

  const [showRefusalOptions, setShowRefusalOptions] = useState(false);

  const refusalReasons = [
    { value: "biased", label: "Biaisée" },
    { value: "incomplete", label: "Incomplète" },
    { value: "ambiguous", label: "Ambiguë" },
    { value: "other", label: "Autre" },
  ];

  const handleVote = async (voteValue, metadata = {}) => {
    setLoading(true);
    setShowRefusalOptions(false); // Reset UI

    setErrorMessage(null);
    try {
      await changeObservedVote(getSupabase(), {
        instanceId,
        propositionId,
        userId,
        currentVote,
        voteValue,
        metadata,
      });
      onVoteChange?.();
    } catch (error) {
      console.error("Erreur lors du vote:", error);
      setErrorMessage(
        "Modification du vote non confirmée. Actualisez la proposition avant de réessayer."
      );
    } finally {
      setLoading(false);
    }
  };

  const onOptionClick = (opt) => {
    if (opt.value === "false_choice") {
      // If already selected, regular toggle logic (which leads to delete)
      if (currentVote?.vote_value === "false_choice") {
        handleVote("false_choice");
      } else {
        // Show options to qualify
        setShowRefusalOptions(!showRefusalOptions);
      }
    } else {
      handleVote(opt.value);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {options.map((opt) => (
          <button
            key={opt.value}
            onClick={() => onOptionClick(opt)}
            disabled={loading || !instanceId}
            className={`flex-1 min-w-[100px] py-2 px-3 text-sm font-semibold transition-colors disabled:opacity-50 rounded shadow-sm ${
              currentVote?.vote_value === opt.value ? opt.displayClass : opt.hoverClass
            }`}
            title={opt.value === "false_choice" ? "Je refuse les termes de la question" : ""}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {errorMessage && (
        <p role="alert" className="text-sm text-red-700">
          {errorMessage}
        </p>
      )}
      {showRefusalOptions && (
        <div className="bg-purple-50 p-2 rounded border border-purple-200 animate-in fade-in slide-in-from-top-2">
          <p className="text-xs text-purple-800 mb-2 font-semibold">
            Pourquoi refusez-vous ce choix ?
          </p>
          <div className="flex flex-wrap gap-2">
            {refusalReasons.map((reason) => (
              <button
                key={reason.value}
                disabled={loading || !instanceId}
                onClick={() => handleVote("false_choice", { refusal_reason: reason.value })}
                className="text-xs px-2 py-1 bg-white border border-purple-200 text-purple-700 hover:bg-purple-100 rounded"
              >
                {reason.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
