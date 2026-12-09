---
title: Hosted Cogentia Personal Twin onboarding
document_role: specification
document_kind: architecture
visibility: public
lifecycle_state: active
language: en
date: '2026-11-21'
last_modified_at: '2026-12-09'
---

# Hosted Cogentia Personal Twin onboarding

A hosted Personal Twin models a **human** Subject. It is not a digital-native
original such as a Minesteggio agent, and its host (John / instance JHN)
is not the human Principal of the modeled person.

## General lifecycle

1. **Ensure** the canonical identity in `instances` using an immutable UUID,
   `subject_ref`, `subject_root_ref=twin:<slug>`, and
   `host_instance_id` linked to JHN. The status is `provisional`,
   `principal_id=null`, `is_claimable=true` until an authenticated claim.
   An existing matching identity is enriched, never duplicated or reset.
2. Allocate unique aliases through `instance_aliases`. Reject collisions
   instead of reassigning another person's aliases.
3. Keep per-instance nonsecret resources in `instance_config`:
   - `personal_twin_services`: versioned Gmail, ChatGPT, Unix and hosted-browser
     account references, separately recording declaration/verification
     from delegated access.
   - `personal_twin_maturity`: hosted deployment, Principal-claim status,
     future own-Supabase and own-GitHub-memory states.
   These keys do **not** inherit through `host_instance_id`.
4. Hosted-infrastructure configuration may inherit normally from JHN, but
   identities, subject data, delegated authority, secrets and memory do not.
5. John reads the registry through the private `cogentia_instances_directory`
   MCP tool, or the symmetric `cogentia.js instances` CLI. No Gmail or
   ChatGPT connector is implicitly authorized by the existence of an account.
6. Later promotion preserves canonical semantic identity and aliases while
   moving physical storage and the memory repository. The Principal must be
   separately claimed before representing an actual human mandate.

## Inaugural alpha/beta field validation (2026-11-21)

JHN, Maguy and Frédéric are **real people using, or preparing to use, an
incomplete Cogentia system**. Their everyday work provides the first field
validation of the Personal Twin, not merely a demonstration of database
provisioning. *Alpha/beta tester* here describes a participant in iterative
real-world development; it does **not** mean Maguy or Frédéric has already
completed onboarding, exercised MCP, consented to publication of private
material, or joined an officially released public beta.

For each participant, distinguish these independent milestones, with dated
and attributable evidence when actually observed:

1. **Represented:** provisional Personal Twin and stable identity created.
2. **Interface declared:** ChatGPT child agent recorded as a LogicalAgent.
3. **Principal claimed:** the real person authenticated and bound to their
   own Principal (not to the hosting JHN Principal).
4. **Interface connected:** the participant's ChatGPT account actually
   reaches their own Twin through the appropriate per-Principal MCP/OAuth route.
5. **Reality-tested:** a useful task of that person's choosing is completed,
   interrupted/resumed or fails in an observable way; note what was tested,
   the user's experience, any assistance and appropriate receipts.
6. **Learning assimilated:** a demonstrably useful improvement from the
   observation is reapplied to a comparable later task; provisioning and
   logging alone are not learning.

These are **descriptive checkpoints**, not a mandatory workflow or additional
COP state machine. Their status is per-person, per-capability; no label
implies all previous stages passed unless evidenced. Normal activity should
supply tests wherever possible: no requirement for a user to learn internal
architecture or expend attention manufacturing test cases. A person's
private usage traces remain local by default. Cross-user consolidation
extracts justified, non-identifying lessons; sharing their personal
correspondence or account contents requires their own authority and does not
follow from JHN hosting.

As of this note: JHN's own Twin is autonomous and a real-world working
installation; Maguy and Frédéric have hosted provisional Twins and declared
ChatGPT child agents. Neither latter account has yet passed an authenticated
per-Principal Cogentia MCP and useful-task Reality Test. See
[Hosted Conversational Agents](hosted-conversational-agents.md) and
[FractaCognition's real-user field learning](https://github.com/JeanHuguesRobert/cogentia/blob/main/research/fractacognition_principles.md#9-validated-learning-and-selective-propagation).

## Multi-user MCP enrollment — Principal direction, 2026-12-09

The inaugural alpha/beta service is a multi-user hosting arrangement, not
merely several conversational clients of the founder's Twin. John provides
shared infrastructure and capabilities to the initial hosted Personal Twins.
Each participating person has their own semantic Twin identity and, upon
verified claim, their own Principal binding. Several independently enrolled
client installations can access the same Twin; installing another client
does not provision another Twin. Client authentication must resolve the
correct Principal and Twin, not default to John.

The existing Provisional Twin pattern is the starting point for onboarding.
In the current lifecycle vocabulary, `provisional` with `principal_id=null`
means unclaimed. After an authenticated claim the Twin may remain hosted,
with the same root identity and its own authority; becoming a user does not
require a dedicated server, database or memory repository. Alpha/beta
participation, claim status, hosting isolation and maturity of capabilities
are separate dimensions. Promotion to independent infrastructure is optional.

Capacity inheritance does not transmit John's private memory, credentials,
mandate or authority. Keep per-Twin data and acts separately attributable;
allocate and account for shared resources explicitly. A hosting Principal
may govern the resources they provide, but does not thereby become the
represented person's Principal. Enrollment, revocation of a client, and
migration of the Twin are distinct operations. A revoked client must not
invalidate the Twin or its other enrolled clients.

The implementation follow-up is [Cogentia #368](https://github.com/JeanHuguesRobert/cogentia/issues/368),
with [#325](https://github.com/JeanHuguesRobert/cogentia/issues/325) for the
unified MCP endpoint and [#342](https://github.com/JeanHuguesRobert/cogentia/issues/342)
for the multi-agent capability gateway. Acceptance includes two users with
different hosted Twins on the same infrastructure, and two independent
client installations for one user. These are intended acceptance cases,
not a claim that the multi-user OAuth service is deployed.

### Individual-first enrollment and later collective Principals

Principal direction, 2026-12-09: for the initial alpha/beta service, enroll
ChatGPT accounts as conversational interfaces associated with identified
natural persons. Each user has a Personal Twin; multiple independently
authenticated client connections or accounts can attach to that same Twin.
This is the initial Cogentia admission model, not an assertion that every
external ChatGPT account proves a unique civil identity. Bind the verified
local human identity and the external authentication evidence explicitly;
never infer ownership from a display name or a self-declared client ID.

Keep the general Principal/Subject/TwinRoot model compatible with collective
subjects. A later collective Twin (for example a Corsica Twin acquiring
independent governance) may have one or more conversational interfaces.
An authenticated natural person acting for a collective must be distinguished
from the collective Principal and from its agent: resolve membership,
representative qualification and effective mandate through the collective's
own governance. One person's login does not itself constitute collective
authority. Do not equate emancipation of a collective Twin's infrastructure
with legitimacy of its collective Principal. See [Inseme #30](https://github.com/JeanHuguesRobert/inseme/issues/30).

Implement and test the natural-person enrollment path first in
[Cogentia #368](https://github.com/JeanHuguesRobert/cogentia/issues/368).
Collective enrollment remains a subsequent case-driven extension, not a
prerequisite to the first multi-user MCP pilot. Do not hardwire a one-to-one
relationship between an external account and a Twin, nor require a new
identity registry for the collective extension.

## Coming of age and optional emancipation

The first hosted alpha/beta Twins are intended to be able to acquire their
own durable infrastructure progressively. The existing `personal_twin_maturity`
projection already distinguishes `principal_claim`, `dedicated_supabase`
and `github_memory`. Keep these independent; do not treat an OAuth login,
a newly created account, or an infrastructure allocation as a completed
coming-of-age event. The proposed milestone requires verified effective
control and continuity by the Twin's own Principal, normally through an
own Supabase project and GitHub memory repository. See the [refined
fractal typology and acceptance proposal](provisional-twins-multi-instance.md#7-majority-emancipation-and-hosting--9-december-2026).
No hosted experimental Twin has yet undergone that transition (Principal's
observation, 2026-12-09). Do not require it for the first multi-user MCP
trial or claim it has been implemented merely because the fields exist.

## Implementation

- Pure generic reconciliation: `packages/cop-host/src/instances/hostedPersonalTwin.js`.
- Service-role adapter/CLI: `apps/platform/scripts/hosted-personal-twins.js`;
  run `--manifest <private.json>` for a read-only plan, and append `--apply`
  to create/reconcile. No dedicated Supabase project is created here.
- Private manifests contain account addresses and Unix handles; do not commit
  them to public GitHub, and do not store credentials in either manifest or
  database config. The source of truth for user sessions is the actual
  external provider. State labels are observations, not authority.
- Supabase RLS: nonpublic, nonsecret instance configuration is visible only
  to the represented Principal (when claimed) or to the verified human
  Principal of the current hosting instance. Public configuration remains
  publicly readable; secrets remain private to the service-side vault.

## Acceptance test

Provision a new hosted Personal Twin, reconcile an already-provisioned one,
run the same inputs a second time, and verify: stable UUIDs, no duplicate
aliases/config rows, original bot names preserved, Principal unclaimed,
private account bindings accessible to John but not arbitrary authenticated
users, and no new Unix account, browser workspace, Gmail account, ChatGPT
session, GitHub repository, or standalone Supabase database.
