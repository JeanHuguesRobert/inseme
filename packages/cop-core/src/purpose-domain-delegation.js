/**
 * Experimental, non-authorizing model of a purpose/domain delegation.
 * Cogentia #324: test the proposed representation before adding it to
 * MandateScope, the issuer, or any effect admission path.
 *
 * The situated act must be classified by the applicable trusted runtime
 * from the actual operation, target and mission. This pure projection
 * cannot verify that classification, authenticate a principal, satisfy
 * commissioning, or issue authority. Do not mount it as an executor.
 */
export const PURPOSE_DOMAIN_DELEGATION_KIND = "cop.purpose-domain-delegation/v1";

const isRecord = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const ref = (x) => typeof x === "string" && /^[a-z][a-z0-9._:-]*$/.test(x);
const refs = (x) => Array.isArray(x) && x.every(ref) && new Set(x).size === x.length;
const pairKey = ({ domain_ref, purpose_ref }) => JSON.stringify([domain_ref, purpose_ref]);
const exactKeys = (x, keys) => Object.keys(x).every((key) => keys.includes(key));

export function validPurposeDomainDelegation(draft) {
  return (
    isRecord(draft) &&
    exactKeys(draft, ["kind", "entrusted", "prohibited", "reserved"]) &&
    draft.kind === PURPOSE_DOMAIN_DELEGATION_KIND &&
    Array.isArray(draft.entrusted) &&
    draft.entrusted.length > 0 &&
    draft.entrusted.every(
      (p) =>
        isRecord(p) &&
        exactKeys(p, ["domain_ref", "purpose_ref"]) &&
        ref(p.domain_ref) &&
        ref(p.purpose_ref)
    ) &&
    new Set(draft.entrusted.map(pairKey)).size === draft.entrusted.length &&
    refs(draft.prohibited) &&
    refs(draft.reserved) &&
    !draft.reserved.some((x) => draft.prohibited.includes(x))
  );
}

const projection = (decision, reason) => ({
  decision,
  reason,
  advisory_only: true,
  grants_authority: false,
  executes: false,
});

/**
 * No positive list of means. A new capability can pursue an already
 * entrusted purpose in an already entrusted domain. Semantic exceptions
 * take precedence over ordinary initiative, independent of tool names.
 */
export function projectPurposeDomainAct(draft, act) {
  if (!validPurposeDomainDelegation(draft)) return projection("unresolved", "invalid_delegation");
  if (
    !isRecord(act) ||
    !ref(act.capability) ||
    !ref(act.purpose_ref) ||
    !refs(act.domain_refs) ||
    act.domain_refs.length === 0 ||
    !refs(act.effect_classes) ||
    act.effect_classes.length === 0
  )
    return projection("unresolved", "incomplete_act_classification");
  if (act.effect_classes.some((x) => draft.prohibited.includes(x)))
    return projection("prohibited", "semantic_prohibition");
  const entrusted = new Set(draft.entrusted.map(pairKey));
  if (
    !act.domain_refs.every((domain_ref) =>
      entrusted.has(pairKey({ domain_ref, purpose_ref: act.purpose_ref }))
    )
  )
    return projection("outside_domain", "purpose_domain_not_entrusted");
  if (act.effect_classes.some((x) => draft.reserved.includes(x)))
    return projection("commission_required", "semantic_reservation");
  return projection("ordinary_candidate", "initiative_within_entrusted_domain");
}

/**
 * Conservative subset comparison of explicit purpose/domain pairs.
 * Exceptions may strengthen, not weaken. A reserved class may become
 * prohibited in the child, never ordinary. No assertion about a legacy
 * mandate, resource ceiling, validity, identity or actual issuer proof.
 */
export function comparePurposeDomainDelegations(parent, child) {
  if (!validPurposeDomainDelegation(parent) || !validPurposeDomainDelegation(child))
    return projection("unresolved", "incomparable_delegation");
  const pairs = new Set(parent.entrusted.map(pairKey));
  if (!child.entrusted.every((p) => pairs.has(pairKey(p))))
    return projection("widened", "purpose_domain_widened");
  if (!parent.prohibited.every((x) => child.prohibited.includes(x)))
    return projection("widened", "prohibition_weakened");
  if (!parent.reserved.every((x) => child.reserved.includes(x) || child.prohibited.includes(x)))
    return projection("widened", "reservation_weakened");
  return projection("attenuated_candidate", "purpose_domain_and_exceptions_preserved");
}
