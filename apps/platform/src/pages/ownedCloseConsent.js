// Only an explicitly labelled, hash-bound owned-close link initiates the
// existing authenticated POST. Historical consent pages remain observational.
export function shouldApplyOwnedClose({ challengeId, hash, request, authenticated, busy = false }) {
  return (
    authenticated === true &&
    !busy &&
    /^sha256:[a-f0-9]{64}$/.test(hash || "") &&
    request?.challenge_id === challengeId &&
    request.payload_hash === hash &&
    request.proposal?.kind === "cop.mandate-amendment.proposal/v1" &&
    request.proposal?.scope?.chatgpt_turn_policy?.operations?.includes("close_owned_tab") ===
      true &&
    ["pending", "approved"].includes(request.status)
  );
}
