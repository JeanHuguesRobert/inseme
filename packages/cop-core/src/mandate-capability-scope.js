/**
 * Shared capability-membership rule for existing COP scope projections.
 * This is a predicate, not an authority grant. Callers resolve their own
 * legacy field aliases; identity, validity, attenuation, budget and
 * exposure remain the responsibility of their existing evaluators.
 *
 * Preserve the historical semantics of absent/empty lists and wildcard
 * entries. Changing the representation of a standing delegation belongs
 * to the explicit, versioned mandate migration (Cogentia #324).
 */
export function capabilityScopeViolation(capability, allowed, forbidden = []) {
  if (!capability) return null;
  if (forbidden.includes(capability)) return "capability_forbidden";
  if (
    Array.isArray(allowed) &&
    allowed.length > 0 &&
    !allowed.includes(capability) &&
    !allowed.includes("*")
  ) {
    return "capability_out_of_scope";
  }
  return null;
}
