/** Test-only SDK getClaims fixture. Does not verify actual tokens. */
export const fixtureDirectClaims =
  (sub, overrides = {}) =>
  async () => ({
    data: {
      claims: {
        sub,
        session_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        aud: "authenticated",
        role: "authenticated",
        is_anonymous: false,
        exp: Math.floor(Date.now() / 1000) + 3600,
        ...overrides,
      },
    },
  });
