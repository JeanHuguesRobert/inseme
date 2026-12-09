/** Supabase credential provenance, separate from a decision or mandate.
 * OAuth clients and direct sessions can represent the same human subject.
 * A delegated access token alone does not attest a human's specific intent.
 * No token or raw session UUID is returned or logged.
 */
const deny = () => ({ verified: false });
const uuid = (value) =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export function createJhnCredentialVerifier({ authClient, now = () => Date.now() } = {}) {
  return async function verifyCredential({ session } = {}) {
    const token = session?.accessToken;
    const auth = authClient?.auth;
    if (
      typeof token !== "string" ||
      !token ||
      token.length > 8192 ||
      typeof auth?.getUser !== "function" ||
      typeof auth?.getClaims !== "function"
    )
      return deny();
    try {
      // Both SDK operations receive the SAME explicit token. getClaims
      // verifies the JWT, getUser checks the current user at the configured
      // Auth service. Neither is a signed statement of decision intent.
      const { data: claimData, error: claimError } = await auth.getClaims(token);
      const c = claimData?.claims;
      if (
        claimError ||
        !c ||
        !uuid(c.sub) ||
        !uuid(c.session_id) ||
        c.role !== "authenticated" ||
        c.is_anonymous === true ||
        !Number.isSafeInteger(c.exp) ||
        !Number.isFinite(now()) ||
        c.exp * 1000 <= now() ||
        (c.client_id != null && !uuid(c.client_id))
      )
        return deny();
      const { data, error } = await auth.getUser(token);
      const user = data?.user;
      if (
        error ||
        user?.id !== c.sub ||
        !user.email_confirmed_at ||
        user.is_anonymous === true ||
        c.exp * 1000 <= now()
      )
        return deny();
      // The configured SDK validates its issuer/key. Match the direct
      // application audience explicitly; delegated resources may differ.
      const direct = c.client_id == null;
      const audience =
        typeof c.aud === "string"
          ? c.aud
          : Array.isArray(c.aud) && c.aud.length === 1
            ? c.aud[0]
            : null;
      if (!audience || (direct && audience !== "authenticated")) return deny();
      return Object.freeze({
        verified: true,
        user_id: user.id,
        credential_kind: direct ? "direct_session" : "delegated_oauth",
        oauth_client_id: direct ? null : c.client_id,
      });
    } catch {
      return deny();
    }
  };
}

// The existing JHN web consent surface has an explicit, direct-session
// intent contract. This is not a ranking of agents or providers. Other
// channels can authenticate the same subject, but must independently
// establish the exact human decision before exercising this authority.
export function createJhnAuthSessionVerifier(options = {}) {
  const credential = createJhnCredentialVerifier(options);
  return async function authenticateHuman(input = {}) {
    const c = await credential(input);
    if (!c.verified || c.credential_kind !== "direct_session") return deny();
    return {
      verified: true,
      user_id: c.user_id,
      principal_ref: "principal:jhn",
      audience: "cogentia:principal-issuer",
    };
  };
}
