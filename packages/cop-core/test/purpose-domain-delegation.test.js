import { describe, it, expect } from "vitest";
import {
  PURPOSE_DOMAIN_DELEGATION_KIND,
  validPurposeDomainDelegation,
  projectPurposeDomainAct,
  comparePurposeDomainDelegations,
} from "../src/purpose-domain-delegation.js";

const pair = (domain_ref, purpose_ref) => ({ domain_ref, purpose_ref });
const draft = {
  kind: PURPOSE_DOMAIN_DELEGATION_KIND,
  entrusted: [
    pair("domain:owned-corpus", "purpose:maintain"),
    pair("domain:owned-browser", "purpose:research"),
    pair("domain:owned-mailbox", "purpose:correspondence"),
  ],
  prohibited: ["effect:disclose-private"],
  reserved: ["effect:send-correspondence", "effect:commit-third-party"],
};
const ordinary = {
  capability: "browser.tab.open",
  purpose_ref: "purpose:research",
  domain_refs: ["domain:owned-browser"],
  effect_classes: ["effect:navigate"],
};
const project = (patch, policy = draft) =>
  projectPurposeDomainAct(policy, { ...ordinary, ...patch });

describe("Purpose/domain delegation, experimental projection only", () => {
  it("admits novel ordinary means without listing capabilities", () => {
    for (const capability of ["browser.tab.open", "new.research.instrument"]) {
      const result = project({ capability });
      expect(result.decision).toBe("ordinary_candidate");
      expect(result.grants_authority).toBe(false);
      expect(result.executes).toBe(false);
    }
  });
  it("pairs purpose with domain, not a Cartesian product", () => {
    expect(project({ purpose_ref: "purpose:maintain" }).decision).toBe("outside_domain");
    expect(project({ domain_refs: ["domain:owned-browser", "domain:other"] }).decision).toBe(
      "outside_domain"
    );
  });
  it("reserves the semantic effect regardless of the instrument used", () => {
    for (const capability of ["gmail.send", "browser.hosted.interact", "host.process.run"]) {
      expect(
        project({
          capability,
          purpose_ref: "purpose:correspondence",
          domain_refs: ["domain:owned-mailbox"],
          effect_classes: ["effect:send-correspondence"],
        }).decision
      ).toBe("commission_required");
    }
  });
  it("allows draft preparation as an ordinary candidate, not transmission", () => {
    expect(
      project({
        capability: "mail.draft",
        purpose_ref: "purpose:correspondence",
        domain_refs: ["domain:owned-mailbox"],
        effect_classes: ["effect:prepare-draft"],
      }).decision
    ).toBe("ordinary_candidate");
  });
  it("prohibition prevails over a reservation and a legitimate purpose", () => {
    expect(
      project({
        effect_classes: ["effect:navigate", "effect:commit-third-party", "effect:disclose-private"],
      }).decision
    ).toBe("prohibited");
  });
  it("does not mistake unclassified acts for ordinary acts", () => {
    for (const patch of [{ effect_classes: [] }, { domain_refs: [] }, { purpose_ref: "" }])
      expect(project(patch).decision).toBe("unresolved");
  });
  it("does not accept an empty or wildcard domain as a general delegation", () => {
    expect(validPurposeDomainDelegation({ ...draft, entrusted: [] })).toBe(false);
    expect(
      validPurposeDomainDelegation({ ...draft, entrusted: [pair("*", "purpose:maintain")] })
    ).toBe(false);
    expect(validPurposeDomainDelegation({ ...draft, allowed_actions: ["*"] })).toBe(false);
  });
  it("a claimed commission cannot turn the advisory projection into a grant", () => {
    const result = project({ effect_classes: ["effect:commit-third-party"], commissioned: true });
    expect(result.decision).toBe("commission_required");
    expect(result.grants_authority).toBe(false);
  });
  it("attenuates by removing pairs or strengthening exceptions", () => {
    const child = {
      ...draft,
      entrusted: [draft.entrusted[0]],
      prohibited: [...draft.prohibited, draft.reserved[0]],
      reserved: [draft.reserved[1]],
    };
    expect(comparePurposeDomainDelegations(draft, child).decision).toBe("attenuated_candidate");
  });
  it("cannot add a domain/purpose pair or weaken either type of exception", () => {
    for (const child of [
      {
        ...draft,
        entrusted: [...draft.entrusted, pair("domain:owned-browser", "purpose:maintain")],
      },
      { ...draft, prohibited: [] },
      { ...draft, reserved: [] },
    ])
      expect(comparePurposeDomainDelegations(draft, child).decision).toBe("widened");
  });
  it("does not pretend a legacy list is comparable to a new delegation", () => {
    expect(comparePurposeDomainDelegations({ allowed_actions: ["fixture"] }, draft).decision).toBe(
      "unresolved"
    );
  });
});
