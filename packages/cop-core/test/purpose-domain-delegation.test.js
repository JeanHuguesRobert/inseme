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

describe("Express management powers without a list of technical means", () => {
  const power = {
    ...draft,
    entrusted: [{ ...draft.entrusted[1], included_classes: ["effect:navigate", "effect:consult"] }],
  };
  it("express power covers a class of effects through alternative means without a commission", () => {
    for (const capability of [ordinary.capability, "new.research.instrument"]) {
      const result = project({ capability }, power);
      expect(result.decision).toBe("express_candidate");
      expect(result.grants_authority).toBe(false);
      expect(result.executes).toBe(false);
    }
  });
  it("an unlisted effect is outside that special power, not an ordinary initiative", () => {
    expect(project({ effect_classes: ["effect:navigate", "effect:other"] }, power).decision).toBe(
      "outside_power"
    );
    expect(project({ effect_classes: ["effect:commit-third-party"] }, power).decision).toBe(
      "outside_power"
    );
    expect(project({ effect_classes: ["effect:disclose-private"] }, power).decision).toBe(
      "prohibited"
    );
  });
  it("a commission is necessary only when an otherwise covered effect is reserved", () => {
    expect(project({}, { ...power, reserved: ["effect:navigate"] }).decision).toBe(
      "commission_required"
    );
  });
  it("an empty or malformed express list cannot turn into a general power", () => {
    for (const included_classes of [[], ["*"], null, "effect:navigate"]) {
      expect(
        validPurposeDomainDelegation({
          ...power,
          entrusted: [{ ...power.entrusted[0], included_classes }],
        })
      ).toBe(false);
    }
  });
  it("a child may narrow a general power or a specific power but not broaden a specific power", () => {
    const child = {
      ...power,
      entrusted: [{ ...power.entrusted[0], included_classes: ["effect:navigate"] }],
    };
    const general = { ...power, entrusted: [draft.entrusted[1]] };
    expect(comparePurposeDomainDelegations(general, power).decision).toBe("attenuated_candidate");
    expect(comparePurposeDomainDelegations(power, child).decision).toBe("attenuated_candidate");
    expect(comparePurposeDomainDelegations(power, general).decision).toBe("widened");
    expect(comparePurposeDomainDelegations(child, power).decision).toBe("widened");
  });
});
