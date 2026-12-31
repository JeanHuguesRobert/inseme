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
        exactKeys(p, ["domain_ref", "purpose_ref", "included_classes"]) &&
        ref(p.domain_ref) &&
        ref(p.purpose_ref) &&
        (!Object.hasOwn(p, "included_classes") ||
          (refs(p.included_classes) && p.included_classes.length > 0))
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
 * entrusted purpose in an already entrusted domain. A special power may
 * expressly delimit covered effect classes; general management need not. Semantic exceptions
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
  const entrusted = new Map(draft.entrusted.map((p) => [pairKey(p), p]));
  const powers = act.domain_refs.map((domain_ref) =>
    entrusted.get(pairKey({ domain_ref, purpose_ref: act.purpose_ref }))
  );
  if (powers.some((p) => !p)) return projection("outside_domain", "purpose_domain_not_entrusted");
  // Omission means general management in the entrusted pair. A specified
  // list instead describes an express special power, not a list of tools.
  const express = powers.filter((p) => Object.hasOwn(p, "included_classes"));
  if (express.some((p) => !act.effect_classes.every((x) => p.included_classes.includes(x))))
    return projection("outside_power", "effect_not_covered_by_express_power");
  if (act.effect_classes.some((x) => draft.reserved.includes(x)))
    return projection("commission_required", "semantic_reservation");
  return express.length
    ? projection("express_candidate", "effect_within_express_power")
    : projection("ordinary_candidate", "initiative_within_entrusted_domain");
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
  const pairs = new Map(parent.entrusted.map((p) => [pairKey(p), p]));
  if (!child.entrusted.every((p) => pairs.has(pairKey(p))))
    return projection("widened", "purpose_domain_widened");
  if (
    child.entrusted.some((p) => {
      const upper = pairs.get(pairKey(p));
      return (
        Object.hasOwn(upper, "included_classes") &&
        (!Object.hasOwn(p, "included_classes") ||
          !p.included_classes.every((x) => upper.included_classes.includes(x)))
      );
    })
  )
    return projection("widened", "express_power_widened");
  if (!parent.prohibited.every((x) => child.prohibited.includes(x)))
    return projection("widened", "prohibition_weakened");
  if (!parent.reserved.every((x) => child.reserved.includes(x) || child.prohibited.includes(x)))
    return projection("widened", "reservation_weakened");
  return projection("attenuated_candidate", "purpose_domain_and_exceptions_preserved");
}
