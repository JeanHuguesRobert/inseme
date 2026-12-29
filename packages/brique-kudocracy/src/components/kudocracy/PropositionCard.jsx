import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { getSupabase, canWrite } from "@inseme/cop-host";
import { PetitionLinkSimple } from "../common/PetitionLink";
import { useVoteRecommendation } from "../../hooks/useVoteRecommendation.js";
import ReframingPanel from "./ReframingPanel.jsx";
import VoteButton from "./VoteButton.jsx";
import { parseObservedTally } from "../../lib/vote-observation.js";

export default function PropositionCard({ proposition, user }) {
  const [tally, setTally] = useState(null);
  const votes = tally?.propositionId === proposition.id ? tally.votes : null;
  const [observedVote, setUserVote] = useState(null);
  const userVote =
    observedVote?.user_id === user?.id &&
    observedVote?.proposition_id === proposition.id &&
    observedVote?.instance_id === proposition.instance_id
      ? observedVote
      : null;

  // Hook for Liquid Democracy Recommendation
  const { recommendation } = useVoteRecommendation(
    proposition.id,
    user?.id,
    proposition.proposition_tags,
    proposition.instance_id
  );

  useEffect(() => {
    loadVotes();
    if (user) {
      loadUserVote();
    }
  }, [proposition.id, user]);

  const loadVotes = async () => {
    setTally(null);
    try {
      const response = await fetch(`/api/tally/${proposition.id}`);
      if (!response.ok) throw new Error(`Tally HTTP ${response.status}`);
      setTally({ propositionId: proposition.id, votes: parseObservedTally(await response.json()) });
    } catch (err) {
      console.error("Error loading tally:", err);
    }
  };

  const loadUserVote = async () => {
    setUserVote(null);
    if (!user || !getSupabase() || !proposition.instance_id) return;
    const { data, error } = await getSupabase()
      .from("votes")
      .select("*")
      .eq("instance_id", proposition.instance_id)
      .eq("proposition_id", proposition.id)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!error) {
      setUserVote(data);
    }
  };

  const totalVotes = votes ? votes.approve + votes.disapprove + votes.blank + votes.falseChoice : 0;
  const approvePercent = totalVotes > 0 ? (votes.approve / totalVotes) * 100 : 0;
  const blankPercent = totalVotes > 0 ? (votes.blank / totalVotes) * 100 : 0;
  const disapprovePercent = totalVotes > 0 ? (votes.disapprove / totalVotes) * 100 : 0;
  const falseChoicePercent = totalVotes > 0 ? ((votes.falseChoice || 0) / totalVotes) * 100 : 0;

  return (
    <div className="theme-card p-6">
      <div className="flex justify-between items-start mb-4">
        {/* ... Header content unchanged ... */}
        <div className="flex-1">
          <Link to={`/propositions/${proposition.id}`} className="group">
            <h3 className="text-xl font-bold text-gray-800 mb-2 group-hover:text-primary transition-colors font-brand">
              {proposition.title}
            </h3>
          </Link>
          <p className="text-gray-600 mb-4 line-clamp-3">{proposition.description}</p>

          <div className="flex flex-wrap gap-2 mb-4">
            {proposition.proposition_tags.map((pt) => (
              <span
                key={pt.tag.id}
                className="filter-chip filter-chip--yellow active cursor-default"
              >
                {pt.tag.name}
              </span>
            ))}
          </div>

          <p className="text-sm text-gray-500">
            Par {proposition.author?.display_name || "Anonyme"} •{" "}
            {new Date(proposition.created_at).toLocaleDateString("fr-FR")}
          </p>

          {/* Petition Link */}
          {proposition.metadata?.petition_url && (
            <div className="mt-2">
              <PetitionLinkSimple url={proposition.metadata.petition_url} />
            </div>
          )}

          <Link
            to={`/propositions/${proposition.id}`}
            className="inline-block mt-2 text-sm text-primary font-bold hover:underline  tracking-wide"
          >
            Voir les détails →
          </Link>
        </div>
      </div>

      {votes ? (
        <div className="mb-4">
          <div className="flex justify-between text-sm font-semibold mb-2">
            <span className="text-green-700">
              {votes.approve} Pour ({approvePercent.toFixed(1)}%)
            </span>
            <span className="text-gray-600">
              {votes.blank} Neutre ({blankPercent.toFixed(1)}%)
            </span>
            <span className="text-red-700">
              {votes.disapprove} Contre ({disapprovePercent.toFixed(1)}%)
            </span>
            {(votes.falseChoice || 0) > 0 && (
              <span className="text-purple-700">
                {votes.falseChoice} F.D. ({falseChoicePercent.toFixed(1)}%)
              </span>
            )}
          </div>
          <div className="vote-bar flex h-2 rounded-full overflow-hidden bg-gray-100">
            <div
              className="bg-green-500"
              style={{ width: `${approvePercent}%` }}
              title={`Pour: ${approvePercent.toFixed(1)}%`}
            ></div>
            <div
              className="bg-gray-400"
              style={{ width: `${blankPercent}%` }}
              title={`Neutre: ${blankPercent.toFixed(1)}%`}
            ></div>
            <div
              className="bg-red-500"
              style={{ width: `${disapprovePercent}%` }}
              title={`Contre: ${disapprovePercent.toFixed(1)}%`}
            ></div>
            <div
              className="bg-purple-500"
              style={{ width: `${falseChoicePercent}%` }}
              title={`Faux Dilemme: ${falseChoicePercent.toFixed(1)}%`}
            ></div>
          </div>
          {votes.proxyCount > 0 && (
            <div className="text-right text-xs text-blue-800 dark:text-blue-300 mt-1">
              Dont {votes.proxyCount} votes par procuration
            </div>
          )}
        </div>
      ) : (
        <p className="text-sm text-gray-500 mb-4">Décompte non disponible.</p>
      )}

      {user && canWrite(user) && (
        <div>
          {userVote ? (
            <div className="vote-status">
              <p>
                Vous avez voté :{" "}
                <strong>
                  {userVote.vote_value === "approve" && "Pour"}
                  {userVote.vote_value === "disapprove" && "Contre"}
                  {userVote.vote_value === "neutral" && "Neutre"}
                  {userVote.vote_value === "false_choice" && "Faux Dilemme"}
                  {/* Fallback for booleans */}
                  {userVote.vote_value === true && "Pour"}
                  {userVote.vote_value === false && "Contre"}
                </strong>
              </p>
            </div>
          ) : recommendation ? (
            <div className="vote-status vote-status--delegated">
              <p>
                Vote observé de votre délégué {recommendation.delegateName} :{" "}
                <strong>
                  {recommendation.voteValue === "approve" && "Pour"}
                  {recommendation.voteValue === "disapprove" && "Contre"}
                  {recommendation.voteValue === "neutral" && "Neutre"}
                  {recommendation.voteValue === "false_choice" && "Faux Dilemme"}
                  {/* Fallback */}
                  {recommendation.voteValue === true && "Pour"}
                  {recommendation.voteValue === false && "Contre"}
                </strong>
              </p>
            </div>
          ) : null}

          <VoteButton
            instanceId={proposition.instance_id}
            propositionId={proposition.id}
            userId={user.id}
            currentVote={userVote}
            onVoteChange={() => {
              loadVotes();
              loadUserVote();
            }}
          />
        </div>
      )}

      <ReframingPanel key={proposition.id} proposition={proposition} />

      {(!user || !canWrite(user)) && (
        <div className="vote-status vote-status--info text-center">
          <p>
            {user ? "Les utilisateurs anonymes ne peuvent pas voter" : "Connectez-vous pour voter"}
          </p>
        </div>
      )}
    </div>
  );
}
