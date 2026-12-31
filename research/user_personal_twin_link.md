---
title: User ↔ Personal Twin link on collective instances
author: unknown
date: '2026-08-08'
version: '0.4'
last_modified_at: 2026-12-31
license: CC BY-SA 4.0
document_role: operational
document_kind: design-note
visibility: public
status: working-paper — hosted same-project backend and browser fixture qualified; public activation pending
github_issue: https://github.com/JeanHuguesRobert/inseme/issues/34
related:
  - research/instance_map.md
  - research/personal_instance_democracy_and_non_capturable_match.md
  - research/cop_identity_kudocracy_profile.md
  - apps/platform/docs/ARCHITECTURE_MULTI_INSTANCE.md
  - apps/platform/docs/RUNBOOK_JHN_PERSONAL_INSTANCE.md
  - JeanHuguesRobert/inseme#34
  - JeanHuguesRobert/inseme#17
  - JeanHuguesRobert/inseme#30
  - JeanHuguesRobert/inseme#33
lifecycle_state: active
classification_source: cogentia.js
classification_version: '1'
classification_rule: explicit-metadata
classification_confidence: medium
affiliation: Institut Mariani / C.O.R.S.I.C.A., 1 cours Paoli, F-20250 Corte, Corsica
language: en
update_policy: UP-DEFAULT-REVIEWED
review:
  status: unreviewed
  reviewed_by: []
provenance:
  origin_type: unknown
  origin_repository: unknown
  origin_ref: unknown
  origin_date: unknown
  derived_from: []
---


# User ↔ Personal Twin link on collective instances

**Tracking:** [inseme#34](https://github.com/JeanHuguesRobert/inseme/issues/34) (FixBugsFirst
backlog / planned enhancement).

**Audience:** all coding / research / review agents working in the Inseme corpus (and siblings that
federate with it). This note is the shared memory for a planned feature; **do not invent schema
columns or migrations from this alone until an explicit implement task.**

## 1. Intent

On a **collective** instance (e.g. Pertitellu Corte / lepp.fr), an **authenticated user** may
**optionally** associate the **address / name of a Cogentia Personal Twin instance** with their
local membership account.

Canonical story:

- As an inhabitant of Corte, a person is a natural **member** of the Corte Pertitellu collective
  instance (and may also be founder, administrator, etc.).
- Separately, the same person may run a **personal TwinRoot** (e.g. `jhn` at
  `https://jhn.baronsmariani.org`, `twin:jhn`, `subject:jhn`).
- The link says: _this collective account points at that personal twin_ — not that the collective
  owns the twin, and not that a personal twin is required for civic membership.

## 2. Federation context (do not confuse layers)

| Layer                                | Role                                                                                                                                                                                                                                                               |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Pertitellu**                       | Informal (not a formal _personne morale_) future **federation** of **citizen-managed collective digital twin instances**. Historically rooted in Corte.                                                                                                            |
| **`pertitellu-corte` (lepp.fr)**     | First (and currently only) collective node: **city twin for Corte** and, by history + uniqueness, legitimate **bootstrap hub** for future city peers (e.g. Bastia).                                                                                                |
| **Central / instance registry**      | Federation **discovery** of _instances_ (subdomain → Supabase URL, metadata). Dual-role on the hub instance when enabled. **Not** person↔twin binding. Design default was a master `instance_registry`; live registry API is not required for mono-instance day-1. |
| **Personal TwinRoot (`jhn`)**        | Founding **personal** instance. Must **not** be the steady-state Pertitellu hub/registry.                                                                                                                                                                          |
| **Agent JHN / John**                 | COP logical agent **inside** a personal instance — not a DNS tenant and not the registry.                                                                                                                                                                          |
| **This link (user ↔ personal twin)** | Membership plane on a **collective** DB: optional claim that a **local user** corresponds to a **personal twin address**.                                                                                                                                          |

Instance registry answers: _where is instance X?_  
This link answers: _which personal twin (if any) does this collective member claim?_

## 3. What to store (when schema is added)

Prefer stable **addresses**, not credentials:

```text
personal_instance_id     e.g. jhn
canonical_url            e.g. https://jhn.baronsmariani.org
twin_root_ref            e.g. twin:jhn
represented_subject_ref  e.g. subject:jhn   (optional)
status                   claimed | verified | revoked | disputed
verification_method      email_match | dns | well-known | signed_claim | admin_attested | …
verified_at / claimed_at
metadata jsonb
```

**v0 (acceptable before migration):** same fields under `users.metadata.personal_twin` or
`civic_user_profile.metadata`.

**v1 table sketch (collective instance only):**

```text
user_personal_twin_link
  id
  user_id → local public.users / auth.users
  personal_instance_id
  canonical_url
  twin_root_ref
  status
  verification_method
  verified_at
  claimed_at
  metadata
  -- v1: UNIQUE(user_id) for one primary twin per member
  -- optional: UNIQUE(twin_root_ref) WHERE status = verified
```

Do **not**:

- merge `auth.users` across Supabase projects;
- store personal service_role / vault secrets on the collective;
- require a personal twin to vote or consult on the collective;
- treat Agent JHN as infrastructure for the registry or the link table.

## 4. Verification — email correlation (Principal decision 2026-08-08)

**Primary easy check for claim security:** correlate the **email** of the authenticated user on the
**collective** instance with the **email** associated with the **personal twin** instance.

```text
collective auth email  ≈  personal twin account email
→ claim can be treated as verified (or strongly attested) by email_match
```

### Authoritative email (follow changes later)

When emails diverge or change over time:

- The **email address of the Personal Twin** is the **authoritative** one for the natural person in
  this binding model.
- Collective-side email may lag; long-term we will need to **follow** personal-twin email changes
  (re-sync / re-verify). **Not implemented yet** — only design intent.
- Do not invent a full email-lifecycle system until a dedicated task; when implementing, prefer
  “personal twin email wins” over “last edit on collective wins.”

Other verification methods (well-known URL, DNS, COP-signed claim, admin attestation) remain
optional complements, not replacements for the email story above unless product changes.

## 5. Semantics

| Rule                            | Why                                                                                 |
| ------------------------------- | ----------------------------------------------------------------------------------- |
| Optional                        | Many collective members have no personal twin                                       |
| Claim ≠ control                 | Collective membership stays local; twin stays sovereign                             |
| Verification levels             | Self-asserted vs email-matched vs stronger proofs                                   |
| One person, many agents         | Still one political person on the collective; agents live under mandate on the twin |
| Not party ownership of the twin | Link is address association, not capture of TwinRoot                                |

## 6. Flows (planned, not built)

1. **Claim** — authenticated collective user asserts personal twin id/URL.
2. **Verify** — email match (primary); optional stronger proofs later.
3. **Display** — profile badge / public pointer to personal twin (respect visibility).
4. **I2I later** — collective → personal under mandate (notify, request, never free write).
5. **Revoke** — user or admin clears link; history remains in COP traces if any.
6. **Email follow** (later) — when personal twin email changes, re-bind or re-verify per §4.

## 7. Pilot

First natural pilot member: **JHN** on **Pertitellu Corte** (inhabitant + admin/founder of the
collective instance) linking to personal TwinRoot **`jhn`**.

## 8. Implementation status

| Item                              | Status                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------- |
| Doctrine / agent-shared plan      | **This document (2026-08-08)**                                                        |
| Schema migration                  | **Hosted same-project profile applied (§8.1)**                                                                       |
| UI claim/verify                   | **RPC and browser fixture qualified; public activation pending**                                                                       |
| Email follow / authority sync     | **Deferred** (design only)                                                            |
| Live instance registry on lepp.fr | **Not serving** `/api/instance/*` as of 2026-08-08 probes; site itself is operational |

### 8.1 Hosted same-project implementation (2026-12-29, #34 / #59)

Migration [20261229220818](../apps/platform/supabase/migrations/20261229220818_civic_personal_twin_link.sql)
implements the optional relationship on top of the situated membership from #30.
It is an association with an **already enrolled personal instance**, not an
enrollment of its Principal or a resolution of civil identity. Since the three
civic incarnations initially share John’s Supabase Auth project, equality of
the authenticated account ID with the existing personal instance’s
`principal_id` plus current confirmed Auth email is stronger than comparing
two email strings. The method is explicitly `same_confirmed_auth_account`.
A foreign project must later use verified inter-instance evidence of control
and the email-correlation contract in §4; no trust is inferred from a public
contact address, a display name, a registry entry or a global profile role.

The private relation `civic_identity.personal_twin_links` is keyed by the
situated membership; it stores stable instance, Subject and TwinRoot references,
verification and revocation timestamps, but no email or credentials. The
authenticated, invoker-rights RPC `public.civic_personal_twin_link` delegates
only to the bounded private function. Pass the civic instance UUID obtained
from the origin-resolved bootstrap, not a user-entered instance or default
host. Operations:

- `get`: current private link, `unlinked`, `membership_required` or
  `verification_required`; evidence is re-evaluated on each observation.
- `candidates`: only already enrolled personal living-person Twins controlled
  by this confirmed Auth account, with scoped public URL if present. No
  manual UUID entry or search of other persons is needed.
- `associate`: explicit selection by `p_personal_instance_id`; idempotent
  for the same verified target. No persisted unverified claim or auto-link.
- `revoke`: removes the current association only for this membership; retains
  dated revocation history and leaves other civic memberships and contribution
  attribution untouched.

This relation is the original narrow declaration, not a closed projection of a
richer Packet. No mandate, electoral eligibility, public badge, account merge,
automatic historical-account migration or access to personal contents follows.

**Qualification:** applied to the JHN project at migration version
`20261229220818`. PGlite test
[`test-civic-personal-twin-link.mjs`](../apps/platform/scripts/test-civic-personal-twin-link.mjs)
and a transaction on the live database (two fictitious Auth accounts, two
existing civic instances, a fictitious personal Twin; rolled back) passed.
The real JHN principal binding is eligible; no real civic association was
created. #207 owns the situated citizen profile and #93 its public activation.
The situated profile integration reuses its origin resolver and exact
initiating Auth JWT (no second session). The component
[`CivicTwinLink.jsx`](../apps/platform/src/components/user/CivicTwinLink.jsx)
shows the current private association or discovered candidates, with explicit
associate/revoke controls. No candidate is automatically linked. An inactive
member can still explicitly remove an association. Success is based on
server readback, including ambiguous transport responses; the component
distinguishes unlinked, missing proof, no candidate, and backend failure.

Client tests [`civic-twin-link.test.mjs`](../apps/platform/scripts/civic-twin-link.test.mjs)
and [browser fixture](../apps/platform/scripts/civic-twin-link.browser.test.mjs)
exercise situated actions, session switches, revoked proof, and an unavailable
backend. The browser test mounts the real situated `CivicProfile` page with
the actual association component and Supabase client, a fixture session
context and intercepted HTTP (not production credentials); unauthenticated
and unregistered users do not see association controls. Run with the existing
Playwright/esbuild installations (or their module paths via
`PLAYWRIGHT_MODULE` / `ESBUILD_MODULE`) and Chromium (`CHROMIUM` if needed).
The authenticated public route and real voluntary JHN pilot remain to be
observed under #93. Cross-project email matching and email-follow remain
separate, deferred work.

### 8.2 Public participation and regression qualification (2026-12-31)

The existing personal sign-in dialogue is now available from the situated
profile (67d4d5f). A guest cannot use this association flow. The subsequent
[#30 public participation migration](../apps/platform/supabase/migrations/20261230224537_civic_public_participation.sql)
makes the existing effective civic attribution contract the prerequisite for
reading, discovering and associating a personal Twin. A historical
declaration alone does not establish acceptance of public participation.
The public directory exposes the explicitly published situated User, not
the private Twin association.

Withdrawing public participation or changing the confirmed account email
makes that instance's association unavailable until participation is
explicitly established again. This does not itself revoke the separately
chosen Twin association; its explicit revocation remains available, even
while participation is inactive. Re-enrollment restores visibility of a
still-valid, non-revoked link; it does not create one. Publication and
revocation are independent per instance. These are observed semantics of
the existing implementation, not a new identity or email-follow protocol.

The #34 PGlite regression now applies the actual public participation
migration after the original link migration and tests legacy links, explicit
public participation, withdrawal, re-enrollment, independent revocation,
and confirmed email change across two instances, in addition to the prior
proof and confidentiality cases. The #30 SQL fixture, 14 client tests
and integrated Chromium fixture also pass. On the live JHN project the
RPC uses civic attribution, authenticated execution remains enabled,
anonymous execution and direct table reads are denied, and zero real
associations were observed. No new SQL migration or account is required
for this increment. The public route still depends on #93.

## 9. See also

- [Instance map](instance_map.md)
- [Personal instance democracy & non-capturable match](personal_instance_democracy_and_non_capturable_match.md)
- [COP Identity / Kudocracy Profile](cop_identity_kudocracy_profile.md)
- [Multi-instance architecture](../apps/platform/docs/ARCHITECTURE_MULTI_INSTANCE.md)
- [JHN personal instance runbook](../apps/platform/docs/RUNBOOK_JHN_PERSONAL_INSTANCE.md)
- [JHN go-live](../docs/JHN_GO_LIVE.md)  
  )
