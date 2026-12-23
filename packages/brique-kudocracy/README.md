---
title: 🗳️ @inseme/brique-kudocracy - Voting & Liquid Democracy
author: unknown
date: '2026-01-09'
document_role: source
document_kind: documentation
visibility: public
lifecycle_state: working
update_policy: UP-DEFAULT-REVIEWED
provenance:
  origin_type: repository
  origin_repository: JeanHuguesRobert/inseme
  origin_ref: abb374c
  origin_date: '2026-01-09'
  derived_from: []
review:
  status: unreviewed
  reviewed_by: []
license: CC BY-SA 4.0
affiliation: Institut Mariani / C.O.R.S.I.C.A., 1 cours Paoli, F-20250 Corte, Corsica
language: en
status: working-paper
---


# 🗳️ @inseme/brique-kudocracy - Voting & Liquid Democracy

**@inseme/brique-kudocracy** is the core governance and decision-making engine for the Inseme
monorepo. It implements advanced voting systems and liquid democracy principles.

This module allows communities to propose ideas, debate them, and reach consensus through various
voting mechanisms and delegation systems.

> For an overview of the ecosystem (Agora, IA, Multi-instances), see the
> [global repository README](../../README.md).

---

## 🎯 What is it for?

It provides the tools necessary for modern, transparent, and scalable collective decision-making.

### 1. 💡 Proposition Management

Citizens can create, edit, and search for propositions. Each proposition serves as a focal point for
debate and consensus-building.

### 2. 💧 Liquid Democracy

Implements dynamic vote delegation, allowing citizens to trust experts or peers on specific topics
while retaining the ability to vote directly at any time.

### 3. 🛡️ Rule-Based Governance

Uses a logic-based engine (Prolog-compatible) to manage complex governance rules, ensuring that
every vote and delegation follows the community's established charter.

---

## 🚀 Key Features

- **Voting Dashboard**: Real-time visualization of ongoing consultations and voting trends.
- **Delegation Manager**: Interface to manage trusted delegates and topical delegations.
- **AI Recommendation**: Ophélia-assisted voting recommendations based on past preferences and group
  consensus.
- **Governance Settings**: Customizable rules for voting thresholds, periods, and delegation chains.

---

## 🛠️ Project Structure

```
packages/brique-kudocracy/
├── src/
│   ├── components/    # Voting buttons, proposition cards, and dashboards
│   ├── edge/          # AI tools for search, voting, and delegation
│   ├── hooks/         # Voting and recommendation logic
│   ├── lib/           # Propositions and consultations management
│   └── pages/         # Main governance and proposition pages
├── tests/             # Democracy logic specification tests
├── brique.config.js   # Module configuration
└── package.json       # Dependencies and metadata
```

---

## ⚖️ Neutrality & Commitment

This infrastructure is a **neutral** technological tool. It is designed to ensure digital
independence and does not support any specific ideology or candidate.

---

## 📜 License & Author

This project is licensed under the **MIT License**.

**Author: Jean Hugues Noël Robert**

- Project supported by the **C.O.R.S.I.C.A.** association.
- Corte civic initiative: [U Pertitellu — documentary site](https://pertitellu.baronsmariani.org/).

---

### #PERTITELLU | CORTI CAPITALE

## Experimental status — truthful results and reframing (issue #201)

The five experimental conversational handlers (search, vote, delegation,
official recommendation and Prolog) currently return
`success: false, status: "not_implemented", effect: "none"`.
Their declarations describe intended capabilities, not operational availability.
No example data or successful civic effect is returned by these stubs.

The proposition card offers a local "Faux dilemme — explorer d'autres
formulations" panel independently of the visitor's voting status. It prepares
an explicitly non-binding prompt from the displayed proposition's identifier,
title, description, observed modification timestamp and voluntarily selected
reframing reason. No vote records, user identities or unrelated metadata are
copied. The timestamp is not a certified revision. The original snapshot is
retained if the displayed proposition changes. Copying is explicit; there is
no provider call, publication, database write or implicit decision.

This is a first user-controlled exploration surface, not yet a versioned
deliberation ledger, a vote aggregation engine or an implementation of the
COP/Kudocracy public-decision profile. Existing voting UI, RLS and migrations
are outside this slice. Follow [#201](https://github.com/JeanHuguesRobert/inseme/issues/201)
for verified revision lineage, effect receipts and governance tests.

Run the deterministic regression suite (also registered in CI):

```sh
node --test packages/brique-kudocracy/tests/reframing.test.js
```

### Experimental proposal lineage and delegation exploration (issue #201, increment C)

Two pure local research modules implement a candidate, non-authoritative
model on synthetic fixtures:

- `src/lib/proposal-lineage.js`: instantiate, revise (same logical ID),
  fork and merge (new logical ID), immutable local drafts with SHA-256
  identity over the JSON encoding of an ordered record containing the
  instance, proposition ID, operation, parents, title, description and tags.
  Parents/tags are canonical sorted sets. The digest is not a signature,
  certified revision or proof of consent. The in-memory graph accepts only
  locally known parents in the same instance, and does not elect a canonical
  head among concurrent revisions. It persists nothing.
- `src/lib/delegation-exploration.js`: examine an explicit snapshot of eligible
  humans, direct orientations scoped to a precise version and instance,
  and current topical grants. Active grants with matching single tags can
  be followed transitively. Revoked/paused/off-topic grants do not propagate;
  conflicting or incomplete input is not resolved by selecting the first
  delegate. Cycles, ineligible delegates and missing votes are reported.
  Duplicate grant snapshots are rejected (not a historical-event reducer).
  The neutral policy is explicit: direct neutral blocks delegation or
  permits fallback. A direct non-neutral vote terminates traversal.
  The result contains observed candidate orientations, terminal subjects,
  traversed edges and obstacles; it is **not a vote or a tally**.

Historical reference: virteal/kudocracy, revision
[efec8539](https://github.com/virteal/kudocracy/blob/efec8539a0f696009b182b84240bc2bd0db6408b/lib/main.js),
Persona.find_applicable_delegations, Persona.delegates_to,
Delegation.includes_tags, Vote.update. The historical implementation matches
sets of tags and does not override a direct non-neutral orientation; this
experiment deliberately uses the Inseme single-tag model and retains
unresolved conflicts rather than reproducing every historic convention.
Neutral fallback here is a candidate convention, not a normative decision.

The superseded civic baseline contains proposition IDs, mutable votes and
delegation statuses, but no verified active version registry was established
in this inspection. The deployed schema and authority of eligibility,
revocation, current snapshot and decision procedure remain to be verified.
Do not feed unverified database rows into the model as official votes. No
UI hook, existing aggregation, database migration, RLS or COP protocol is
changed by this increment. Version lineage and vote scope are tested
together; a revision and a fork both require their own explicit votes.
A subsequent integration must use authoritative evidence and the existing
COP/Kudocracy profile rather than make this local draft graph sovereign.

Run both deterministic suites:

```sh
node --test packages/brique-kudocracy/tests/reframing.test.js packages/brique-kudocracy/tests/lineage-delegation.test.js
```
