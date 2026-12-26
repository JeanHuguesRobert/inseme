---
title: Provisional Twins & Fractal Multi-Instance Architecture
author: unknown
document_role: source
canonical_url: https://github.com/JeanHuguesRobert/inseme/blob/main/docs/provisional-twins-multi-instance.md
document_kind: architecture
visibility: public
lifecycle_state: approved
language: en
update_policy: UP-DEFAULT-REVIEWED
issue: https://github.com/JeanHuguesRobert/inseme/issues/57
license: CC BY-SA 4.0
affiliation: Institut Mariani / C.O.R.S.I.C.A., 1 cours Paoli, F-20250 Corte, Corsica
date: '2026-09-15'
last_modified_at: '2026-12-21'
status: working-paper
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


# Provisional Twins & Fractal Multi-Instance Architecture

## 1. Overview & Problem Statement

Inseme originally assumed a heavy 1:1 mapping between a Digital Twin instance and a dedicated
Supabase/infrastructure deployment:

```text
Instance ──► Dedicated Supabase Project ──► Dedicated instance_config Table
```

While required for high-autonomy Personal Digital Twins, this model is too heavy for large fleets of
lightweight agents, sub-agents, or provisional community representations.

The **Provisional Twin** pattern introduces a **fractal, multi-instance hosting model**:

- A lightweight Twin instance may exist initially with **no verified Principal**
  (`principal_id = null`).
- It is **hosted by another Twin/instance** (e.g. Agent JHN / Corsica Twin) from which it inherits
  capacity and configuration defaults.
- It represents a Subject using only bounded public/provisioned information.
- It can be progressively hydrated with traces and later **claimed / promoted** toward a sovereign
  Personal Twin without changing its semantic identity.

---

**2026-11-19 extension:** Digital-native agents are not provisional Twins.
The canonical distinction, schema and migration are in
[Digital-native hosted agents](digital-native-hosted-agents.md).
The following historical Twin-specific workflow continues to apply to
representations of external referents, not to digital-native subjects.

### 1.1. Situated representation — Principal clarification, 2026-12-10

A Provisional Twin is first of all the representation of an external Subject
**as seen from here** (*vu depuis ici*). It need not be the embryonic stage of
a future sovereign Personal Twin. It may represent a living person, a
deceased person, a collective or an institution, independently of whether
that Subject ever becomes a Principal of a Twin.

Distinguish the referent, the observing Subject/instance, the representation,
its current infrastructure host, and its accountable Principal. Hosting
and observation often coincide initially but are independent relations:
reparenting infrastructure does not change the historical standpoint.
Different observers may hold different, corrigible representations of
the same referent. A verified common identity does not authorize merging
their evidence, private observations or authority. Names alone do not prove
that two records refer to one person.

### 1.2. Fractal plurality of maps — Principal decision, 2026-12-10

The person or collective is the territory; each Twin representation is a map.
The Principal explicitly requires the architecture to preserve the plurality
of these maps and rejects a centralized solution. Even a sovereign Personal
Twin is a self-representation, not the referent itself. A self-description
has its own provenance and authority; it does not erase others' documented
observations or confer authority over their independent representations.

The common protocol is shared; the directory is not globally authoritative.
Each observing Twin can maintain its own directory, including Subjects not
yet known elsewhere. One Supabase deployment may host many such directories,
and multiple independent databases may federate. Physical co-hosting,
synchronization and identity correspondence do not imply central ownership,
mandatory disclosure, or a single canonical biography.

Implementation consequences (proposed):
- Keep Subject references namespace-scoped, globally addressable where
  possible, and distinguish them from representation identifiers.
- Identify each representation by its observing standpoint and stable
  referent reference (with explicit scope where multiple maps are useful).
  Hosting is not the standpoint. Preserve IDs through migration.
- Represent cross-directory identity correspondences as attributable,
  source-backed, revisable assertions. A matching Wikidata, GEDCOM or other
  external identifier is evidence, not a mandatory global primary key.
- Exchange source references, selected assertions and corrections under
  applicable access rules. Preserve disagreements, dates, context,
  originator and source lineage. No global last-writer-wins record and
  no unconditional transitive merging of identity candidates.
- Local deduplication and consolidated views are useful, but a consolidated
  view is another map, not the authoritative replacement of its inputs.
  COP records each actual observation, exchange and resource posting once;
  replicas and derived projections reference that origin rather than
  duplicate the act or its accounting.

Acceptance: two independently controlled directories can represent one
historical person with different birth assertions; exchange their references
and corrections; establish a revisable identity correspondence without
overwriting either map; and rebuild their own projections independently.
One can operate when the other is unavailable. Reparenting, withdrawal of
access or a failed correspondence must not erase the other directory's
identity or legitimate history. Use the existing Gaffory case, including
the 1704/1710 disagreement and distinct François-Antoine homonyms, to test
this contract. No production schema or authority change follows from this
documentary decision.

**Living Book contributors:** represent an identified contributor in the
existing Supabase instance/Subject model, at least as a minimal Provisional
Twin if no appropriate representation or sovereign Twin already exists.
A contribution is an attributable act, not consent to an autonomous agent,
an account on behalf of the contributor, or a mandate to speak for them.
The reference is nominative in the contributive context; authentication,
identity assurance, contact details, public attribution and claimability
remain distinct. A deceased referent is not claimable as a living Principal;
a custodian of a historical corpus acts in their own accountable role.

This is a minimal documentary representation, not a requirement to create
a new logical agent, prompt, database, domain, account or running process
per Subject. Hydration and execution remain on demand. A derived
representation cannot be attributed to the referent as first-person
testimony. See [the existing COP Subject schema](../packages/cop-core/schemas/identity.subject.schema.json)
and [the identity and membership work](https://github.com/JeanHuguesRobert/inseme/issues/30).

*Provenance: Principal's explicit clarification on 2026-12-10; technical
consequences are an implementation-oriented editorial synthesis. No new
authority or database schema is granted by this text.*

---

**Principal clarification, 2026-12-21 (JHN):** standpoint and visibility are independent. JHN chooses maximal transparency for his documentary directory, with explicitly open, source-backed representations when appropriate. This preference is not a universal default for other observers, and does not authorize disclosure of protected third-party information. A public documentary representation of a living person is neither a claimable Personal Twin nor an agent. The existing public documentary register supports living and deceased persons; restricted seeds remain refused until an appropriate access-controlled projection is qualified.

## 2. Definitional Taxonomies

To prevent semantic conflation, the following concepts are strictly distinguished:

| Concept                                           | Definition                                                                                                      | Invariant                                                                |
| :------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------- |
| **Physical Deployment Instance**                  | The underlying computing/database infrastructure (e.g., Supabase project, Node process, Netlify host).          | Multiple logical twins can share one physical deployment.                |
| **Logical Twin Instance**                         | Durable identity of an instance representing a referent (`subject_ref`), identified by canonical UUID; not interchangeable with its child conversational agent or its account. | Identity survives hosting migration and infrastructure promotion. |
| **Host Relationship (`host_instance_id`)**        | The directed link from a hosted instance to the parent instance providing execution capacity and configuration. | Recursive/fractal. Cycle-detected and fails closed.                      |
| **Principal Binding (`principal_id`)**            | The verified human, legal entity, or authority that owns and commands the Twin.                                 | For provisional twins, `principal_id = null`.                            |
| **Subject Representation (`subject_ref`)**        | The real-world person, collective, or entity that the Twin represents or models.                                | Representation does not imply personal authority or mandate.             |
| **External Source Identity (`ExternalIdentity`)** | The identity record on an external network (e.g., provider `'x'`, numeric ID `'12345'`).                        | Independent of Twin provisioning. Discovery does not equal provisioning. |
| **Hydration Depth (H0–H3)**                       | The depth and coverage of information ingested about the Subject.                                               | Orthogonal to infrastructure promotion level.                            |
| **Promotion Isolation Level (L0–L4)**             | The level of physical/storage isolation of the Twin.                                                            | Orthogonal to hydration depth.                                           |

### 2.1. Situated Documentary Twin (*jumeau documentaire situé*) — Principal decision, 2026-12-21

A **Situated Documentary Twin** (SDT) is an evolving, source-backed digital representation of a Subject, constituted from an explicitly identified observing standpoint. Its documentary purpose is to preserve and organize what is known of the referent, including the observer's own attributable encounters, without equating this knowledge with the referent or asserting authority to speak for them.

This names the documentary form of the existing Provisional Twin pattern (§1.1–1.2), not a new identity type or a mandatory transitional stage. The minimal SDT may be a stable Subject reference and a single source-backed observation; it can remain documentary indefinitely. A richer representation does not thereby become sovereign, claimable or agentic. A referent's sovereign Personal Twin is their own governed self-representation, not the same map as an SDT maintained by another observer.

The classification is multidimensional: standpoint (self or another observer), documentary or operational purpose, referent kind (living, deceased, collective, institutional), hydration and coupling, visibility, hosting, mandate and maturity are distinct axes. In particular, a posthumous twin may also be documentary and situated; a living person may be represented by several independently governed SDTs. Visibility does not follow from standpoint. Preserve provenance, correction and disagreement without compulsory fusion. No account or running agent is required for an SDT.

This is the personal-scale application of [COP Memory — Map and Territory](../research/cop_memory_map_territory.md): the referent is the territory, each twin a map. A map selects traces according to purpose, scale, circumstances and available evidence. Even the referent's self-representation is a map. More faithful maps do not become the territory, nor does the existence of multiple maps establish a single authoritative representation. They may help orient renewed encounters with the Real and be corrected by their results.

The first live public living-person example was verified on 2026-12-21 through the documentary register (Inseme commit `455429e`, [#204](https://github.com/JeanHuguesRobert/inseme/issues/204)). Reuse the existing `subject_ref`, situated `subject_root_ref`, `documentary_only` and `observer_ref` metadata; the name is a semantic classification, not a new database enum, claimability status or runtime requirement. For JHN, the [contextual-discussion-contribution Skill](https://github.com/JeanHuguesRobert/cogentia/blob/main/skills/contextual-discussion-contribution/SKILL.md) proposes, but does not automatically create, such a representation when preparing a contribution.

### 2.2. Visibility of the map and its documentary elements — Principal decision, 2026-12-21

A situated representation is identified by its observer and referent, not by its disclosure level. Its existence and each source-backed identity assertion or reference to an own interaction have separate visibility decisions. One SDT may be initially restricted and later have an open projection, retaining the same representation reference. Adding open evidence must not disclose earlier restricted evidence, its locators, the fact that it exists, or counts derived from it. An open identity requires independently authorized open identity evidence; an interaction alone does not establish one. A source's audience and authorization to retain or disclose a reference are separate.

The public view filters authorized open source references **before** grouping or deduplicating. The owner's view can include restricted references only within the authenticated observer scope and actual source permissions. Neither view is a second Subject registry. Source packets remain canonical; projections preserve references rather than duplicate content. The pure `projectDocumentaryReferences` function in `documentary-register.js` is the tested reference projection, not a storage access-control boundary. The SQL boundary is now qualified by migration `20261222050354_situated_documentary_reference_visibility.sql` (JHN database, 2026-12-22). The same `instances` identity has a separately governed `documentary_visibility` and explicit `documentary_owner_id` (not the represented person's Principal and not inherited from a change of host). `documentary_references` stores only individually disclosed source references attached to that identity; it is not a second directory. Restricted identity rows use minimal metadata, not private source text. RLS protects identities, references, aliases and configuration, and the identifier resolver now runs as invoker. Restricted documentary COP receipts use their own topic partition and an immutable observer-owner binding; open sequences cannot reveal private-event gaps. Existing non-documentary COP topics are unchanged. Managed documentary aliases and configuration are owner-only even after the identity opens. The migration's synthetic tests exercised anonymous, unrelated authenticated, owner, and explicit later disclosure paths and rolled back the fixture rows. The legacy seed importer remains open-only. `planSituatedDocumentaryImport` and `renderSituatedDocumentaryImportSql` add a reference-only administrative path with separate disclosure batches, stable observer/identity binding, explicit evidence for opening an identity, idempotent reference attachment and a partitioned FractaLog receipt. An SQL transaction on synthetic input verified creation, replay, explicit opening of the same identity and replay in both directions (one identity, three references, two receipts, then rollback). Source custody and authorization are operator inputs, not inferred from a URL. Operational configuration caches exclude documentary-only identities; they are not executable twins. The private directory reader must explicitly bind the verified owner when using service credentials. For an already resolved identity and an explicitly retained own contribution, `planRetainedOwnInteraction` reconciles the current Interaction Packet with the existing reference(s). The JHN operator entry point is `node scripts/prepare-documentary-interaction-jhn.js`, taking JSON on stdin with `source` (current pinned GitHub packet URI) and `instance` (the row returned by the attested targeted directory lookup). It verifies GitHub repository custody and the candidate's blob against current main, checks the explicit subject/representation link and retention evidence, and compares historical immutable revisions of the same packet path without copying text into SQL. Default execution prepares a summary only; `--sql` emits the reference-only administrative plan for separately authorized dispatch, on the private operator channel. Same-path metadata revisions with unchanged own contribution reuse the old reference. A changed contribution, cross-custody transfer of the same path or unresolved identity needs reconciliation; no automatic identity creation or disclosure. The importer also checks same-path revision collisions under its existing identity lock. This does not resolve duplicate packets filed under different paths. See [#204](https://github.com/JeanHuguesRobert/inseme/issues/204).

**Proportionate retention (2026-12-26, #204).** The operator planner also accepts an explicitly retained P1/P2 own contribution without an inline snapshot, in accordance with the [Interaction Packets method](https://github.com/JeanHuguesRobert/cogentia/blob/main/interaction_packets/PACKAGE.md). Use the existing packet fields (sent status, outbound direction, subject and representation, source custody, date and channel), plus `interaction.contribution_url` (HTTPS), `publication_actor`, `observation_status: verified`, `observed_at`, `retention_level: P1|P2` and explicit `retention_authority`. Open retention also requires `interaction.archive_visibility: public`. P2 adds `memory_descriptor.summary`; parent URL, appearance reference, observed SHA-256 and useful reconstruction references are optional when applicable. The existing inline exact-text contract is preserved. No remote publication fetch, generation, full-text SQL projection, new table or new COP event type is introduced. The verified Git source and explicit observation establish the retained event at the stated evidentiary level; they do not prove historical text without a source. Reconciliation compares event identity and recorded digest when present, not summary prose; descriptor edits and repeated observations do not create a new interaction. A changed event locator, digest or evidence mode requires distinct reconciliation. The original pinned reference remains immutable; this is not an automatic refresh of a later descriptor revision. P3/P4 also admit an already retained exact copy by reference. In the initial qualified profile, extend the snapshot-free packet with `interaction.exact_copy_ref` (Git commit-pinned Ubikia `appearance-log/<platform>/<year>/<month>/segment-NNNN.jsonl` in an authorized register), `appearance_ref`, `publisher`, `text_snapshot_sha256`, and `integrity_sha256`. P2/P3/P4 require a concise `memory_descriptor.summary`. The operator reads only the referenced segment, verifies a unique observed comment, its attribution, permalink, channel, custody, text digest and record integrity; a supplied parent locator must also match. It does not duplicate the text in the packet, SQL, or directory. P4 additionally requires one or more already retained complementary artifacts in `interaction.evidence_refs` (objects with `kind`, commit-pinned `source_ref` under `interaction_packets/evidence/YYYY/`, and raw-byte `sha256`). The initial operator profile accepts at most sixteen such artifacts through the existing GitHub contents reader. The operator must judge what evidence is sufficient; digest verification establishes byte identity, not legal admissibility or independence. Evidence from a private register cannot be read on behalf of an open packet. Unavailable, ambiguous, or conflicting evidence blocks the new exact-reference admission rather than silently downgrading it. Older inline packets remain compatible; already retained evidence is not removed or rewritten. Other artifact stores and record formats can be connected when needed through an authorized reader; this implementation only qualifies the named Git formats. The focused planner and operator fixture tests qualify the no-inline-text path; a first ordinary real P1/P2 attachment remains a separate Reality Test.

---

## 3. Configuration & Capacity Inheritance

Effective configuration resolution traverses recursively upwards through the `host_instance_id`
chain:

```text
resolve(instance, key):
  1. Look for key scoped to instance in instance_config
  2. If absent and key is inheritable, resolve(host_instance_id, key)
  3. Continue recursively up to root sentinel ('00000000-0000-0000-0000-000000000001')
  4. Fallback to default
```

### Core Invariants

> **Capacity Invariant:** A Twin inherits capacity (LLM models, embeddings, tool definitions,
> quotas, service endpoints) from its host until it acquires its own.

> **Authority Invariant:** Hosting is **not authority-transitive**. Configuration and capacity are
> inherited; **authority, mandates, identities, and private memory are never inherited** merely
> because one Twin hosts another.

### Non-Inheritable Configuration Keys

Certain identity-bound configuration keys are strictly isolated and never leak to child instances:

- `bot_name`
- `community_name`
- `community_code`
- `app_url`
- `canonical_slug`
- Identity lives in `instances.subject_ref` and
  `instances.subject_root_ref`, not in `instance_config`.
- `owner_email`
- `owner_subject_ref`

---

## 4. Discovery vs. Provisioning vs. Hydration

```text
External Source (e.g. X / RSS / Mastodon)
    │
    ▼
ExternalIdentity (provider, provider_subject_id, handle)
    │
    ▼ [Relevance Filter & Policy]
ensureProvisionalTwin(external_identity, host_instance, policy)
    │
    ▼ [Lazy Materialization]
Provisional Twin (status: 'provisional', principal_id: null)
    │
    ├──► PublicTrace (Evidence: source-backed observations)
    └──► DerivedClaim (Inferences: model_id, confidence, provenance)
```

1. **Discovery is Cheap and Broad:** Crawlers can discover thousands of `ExternalIdentity` records
   without creating logical Twins.
2. **Provisioning is Lazy:** `ensureProvisionalTwin(...)` is idempotent and creates a minimal
   logical instance only when relevance thresholds are met.
3. **Public Traces are Evidence, NOT Beliefs:** Public posts and interactions are stored in
   `public_traces`. Derived topics or stances are stored in `derived_claims` with explicit model
   attribution and confidence. Imported public content is never presented as first-person assertions
   of the Twin.

---

### 4.1. Consolidation from the existing Corpus — proposed first increment

Reuse the existing documentary sources instead of creating parallel
biographical dossiers:

- [Napoléon](https://github.com/JeanHuguesRobert/barons-Mariani/blob/main/projects/napoleon/README.md):
  an explicit hosted historical Provisional Twin whose reasoning profile
  [already exists](https://github.com/JeanHuguesRobert/JeanHuguesRobert/blob/main/twin/profiles/napoleon-provisional.md).
  Preserve its status as a specialization, not a separate LogicalAgent.
- [Musée Mariani persons index](https://github.com/JeanHuguesRobert/barons-Mariani/blob/main/musee-mariani/personnes/README.md):
  source-backed genealogical notices with qualified, sometimes conflicting
  evidence. Begin with documented historical persons; an index entry alone
  does not establish identity equivalence.
- [Corti](https://github.com/JeanHuguesRobert/barons-Mariani/tree/main/projects/corti)
  and other Living Books: named contributors and documentary subjects
  (persons and collective entities) linked to relevant acts and sources.
- [Pertitellu](https://github.com/JeanHuguesRobert/inseme/issues/59):
  collective identity and institutional continuity, distinct from any
  individual officeholder or infrastructure host.

Read-only Reality Check, 2026-12-10, JHN Supabase: `public.instances` is
deployed with `subject_ref`, `subject_root_ref`, `host_instance_id`,
`principal_id`, `subject_kind`, `is_claimable` and `metadata`.
The historical `twin_root_ref` column name has been superseded here.
A documentary Napoleon profile exists, but no matching Napoleon row was
found by slug or subject reference. The existing external-source
provisioning helpers use provider identity and in-memory registries;
they do not yet implement a general standpoint-scoped consolidation
contract. The current public read policy admits non-digital-native
instances; it is not sufficient for arbitrary private situated
representations. Do not copy private observations into public metadata.

First deliver a read-only reconciliation plan from reviewed source
references and existing rows: match on established Subject references
and explicit identity evidence; preserve stable instance IDs; distinguish
create, reuse, unresolved identity and conflicting evidence; never infer
identity from name or email alone. Keep the observing standpoint explicit
in the plan even when JHN is also the host. Decide on a stable,
standpoint-scoped uniqueness contract before applying concurrent writes;
the existing unique slug constraint alone is not that contract.

Then use the existing COP event/artifact substrate (#28) for accountable
creation, evidence linkage and corrections, with Supabase as the current
projection; account for actual resources via COP/Accounting, without
duplicating postings for each view. A contributor biography and a book
biography refer to the same act. A source change or disagreement does not
rewrite earlier observations. Retain the source's visibility and the
observer's standpoint; never infer mandate from a representation.
Avoid bulk import of every mention or speculative psychological profiling.

### 4.2. The growing Subject directory — Principal clarification, 2026-12-10

The Supabase persistence layer also serves as a progressively growing
directory of the natural persons (living or deceased), legal persons,
institutions and informal collectives known from the local standpoint.
It grows as nominative information is ingested into the Corpus, rather
than depending on account registration or a social-network import.
This is a situated directory, not the universal identity registry excluded
by #30.

For implementation, distinguish a named mention in a source, a resolved
Subject, a situated representation and an authenticated Account.
Ingestion should yield source-addressable mentions and evidence, not
unconditionally create one instance per extracted string. A relevant
resolved Subject is linked to an existing representation or materialized
minimally when needed, including for contributors as specified in §1.1.
Unresolved mentions remain documentary evidence pending disambiguation.
Corrections, conflicting identities and aliases preserve provenance;
neither a name nor a shared email is sufficient evidence of equivalence.

The directory is a rebuildable projection of documentary references and
accountable COP events. It may expose a deliberately selected public
nominative view, distinct from private observations and contact channels.
Keep source text in its existing documentary store rather than duplicating
entire dossiers in instance metadata. Preserve the visibility of the
source and the context of the observation. No new account, agent,
authority or claimability follows from being represented.

The same directory can serve Living Books, historical research, interaction
registers, Wiki attribution and cooperative discovery. A subject mentioned
in multiple sources can be connected to those sources by references,
without re-recording the underlying acts or resource postings.

*Principal decision: the directory grows with nominative Corpus ingestion.
The distinction between discovery, resolution and provisioning is the
proposed implementation of this decision, consistent with §4.*

Acceptance: reproduce the plan idempotently; reuse an existing representation
when appropriate; show that Napoleon is a nonclaimable documentary
representation and not an autonomous agent; distinguish two homonyms and
two observers of one referent; reconstruct the projection from source
references and event receipts; demonstrate that private data cannot appear
in the public view. Use #30 for identity, #32 for Wiki revisions, #59 for
Survey V2, and [Cogentia #353](https://github.com/JeanHuguesRobert/cogentia/issues/353)
for Living Book biographies. #57 remains the historical hosting owner.

---

### 4.3. Documentary civil register and genealogy — proposed first functional slice, 2026-12-10

The Principal proposes beginning the growing Subject directory with a
documentary civil register, useful for biographies, historical subjects and
genealogy. It is the local, corrigible representation of civil-status facts,
not a new issuing civil authority. Reuse the COP Subject identity, situated
Provisional Twin and event/artifact substrate; do not make a parallel
person identity. A civil-status view is the first hydration layer for a
natural person, not a complete cognitive profile.

**Model:** a Subject reference is stable across changing names and uncertain
dates. Distinguish the historical event (birth, baptism, marriage, adoption,
death, burial, change of name, etc.), the documentary assertion about it
and the COP act that records or corrects that assertion today. A relationship
has its own typed, directed or symmetric semantics, and can itself be
supported by multiple assertions. A source may be evidence for more than
one fact. A source reference identifies a document version and locator;
a secondary-source assertion is not promoted to an official act by ingestion.

| Queryable projection (candidate, not SQL DDL) | Rich source/Packet state |
| --- | --- |
| Subject ref, representation ref, name, name variants | Original spellings, identity evidence and disagreements |
| Event ref, kind, participant refs, date bounds and precision, place ref where resolved | Original date wording and calendar, alternative assertions, event-specific sources and role assignments |
| Relationship ref, kind, subject and object refs | Filiation type, source assertions, disputed links, relevant temporal bounds |
| Assertion ref, source locator, epistemic status, observer and visibility | Original transcription, source type, evidence and correction lineage |
| Current civil-status summary, projection revision | References to the selected assertions and reproducible projection |

Dates may be exact, approximate, ranges, before/after, alternatives, or
unknown. Do not substitute January 1 for a year-only date or convert a
baptism into a birth. Preserve original language, punctuation and calendar.
An unspecific list of places does not establish a birthplace or death place.
Absence of a death record does not establish that a person is alive.
Keep an unresolved choice unresolved; record additional evidence and explicit
revisions instead of destructively replacing the past. Apply the
[Packet-Backed Projection pattern](https://github.com/JeanHuguesRobert/cogentia/blob/main/patterns/packet-backed-projection/PATTERN.md):
index only the fields needed for search and traversal, retain richer
source/Packet state. A family tree, chronology and biography are views,
not three different stores of the same asserted facts.

**Existing evidence and interoperability.** The
[Musée Mariani person index](https://github.com/JeanHuguesRobert/barons-Mariani/blob/main/musee-mariani/personnes/README.md)
and [evidence qualification method](https://github.com/JeanHuguesRobert/barons-Mariani/blob/main/musee-mariani/notes-critiques/preuves-et-incertitudes.md)
already distinguish documented, probable, secondary and conflicting claims.
The three branch datasets (Mariani, de Casabianca, d'Angelis) contain
`personnes.tsv` and `relations.tsv`. A read-only count at Corpus revision
[77290f1](https://github.com/JeanHuguesRobert/barons-Mariani/tree/77290f1ef3ca5852a960c127f88fbbdc800be3eb/musee-mariani)
on 2026-12-10 found 83 person rows, 76 distinct source IDs (6 IDs repeated
across files; 1 has differing name/date fields), 60 IDs with a nonempty
birth field and 51 with a nonempty death field. There are 80 relationship
rows, 75 distinct directed triples, and no missing endpoint ID within
the union of the three datasets. These are source identifiers, not a
verified count of unique natural persons. Some relations are reciprocal,
some assertions repeated; distinct assertions are not necessarily
distinct relationships. No personal data has been imported into Supabase.

[FamilySearch GEDCOM 7](https://gedcom.io/specifications/FamilySearchGEDCOMv7.html)
is an existing exchange specification with individual and family records,
events, dates of varying precision and source citations, including
conflicting events. Consider a GEDCOM adapter for interoperability with
genealogists rather than adopt its file layout as the COP persistence model.
Do not require every researcher to use a Cogentia account.

**Delivery sequence (proposal):** first produce a deterministic, read-only
reconciliation plan from the versioned TSVs: source ID mapping, references
to exact file/row, dates kept verbatim, separate relationship assertions,
repeated IDs, candidate aliases and conflicts. Keep local source namespaces;
never auto-merge different IDs just because names or dates coincide.
Then test the projection and COP recording contract on historical fixtures,
including a conflicting year, reciprocal relationship, homonym, missing
date, retry, and correction. Only after verifying access policy and
standpoint-scoped identity resolution should any live projection be
populated. Use existing issue #30 and genealogy issue Barons-Mariani #64;
no schema migration or live data write is authorized by this proposal.

---

### 4.4. GEDCOM interoperability — research and proposed adapter contract, 2026-12-10

Use GEDCOM as a bidirectional exchange boundary, not the canonical identity
registry or COP ledger. Support 5.5.1 for existing genealogical tools and
FamilySearch GEDCOM 7 for richer exchange (the [changelog](https://gedcom.io/changelog/)
lists 7.0.18 at research time). GEDCOM X is a distinct JSON/XML model and
a later API adapter candidate; its
[genealogical research process](https://gedcomx.org/GEDCOM-X-and-the-Genealogical-Research-Process.html)
explicitly separates source information, evidence and conclusions, close
to our documentary civil-register semantics.

| GEDCOM structure | Proposed internal correspondence |
| --- | --- |
| INDI, NAME | Source-scoped person record, name assertions, resolved Subject when justified |
| FAM, FAMC, FAMS, CHIL, PEDI | Family context, typed kinship assertions, not proof of biological parentage by default |
| BIRT, BAPM, DEAT, MARR, DATE, PLAC | Life events, precision, calendar, event-specific locations |
| SOUR, PAGE, DATA, QUAY, REPO, OBJE | Evidence references, locator, source reliability as reported, repositories, media |
| UID, REFN, EXID | Durable structure identifiers, local reference numbers, external subject identifiers (with namespace/type) |
| CHAN, CREA | Source record metadata, not our COP act history |

A file-local XREF such as @I1@ is not a permanent person ID. UID identifies
a structure and its continuity, not independently verified identity of
the represented person. EXID with its TYPE identifies an external resource;
matching EXIDs are evidence of possible correspondence, not authority to
merge. See the [GEDCOM 7 HTML specification](https://gedcom.io/specifications/FamilySearchGEDCOMv7.html).
Keep competing BIRT/DEAT assertions and original date phrases; do not
invent dates, rank conflicting years without evidence, or infer spouses
from a parent-child edge. Note and report any representation that loses
semantics on export. Preserve unsupported tags/extensions in the retained
original and structured import report. For GEDZIP (.gdz), preserve media
references and validate archive paths and limits before extraction.

Proposed sequence:
1. Import an immutable source artifact (hash, source, version, visibility),
   parse and validate without writes to the live directory.
2. Build an identity/evidence reconciliation plan with candidates,
   conflicts and explicit unresolved references. Reuse existing Subjects.
3. Record authorized acceptances/corrections as COP acts; project to
   Supabase; do not duplicate historical events or resource postings.
4. Export selected scope as GEDCOM 5.5.1 and 7, with source citations and
   explicit loss report; optional COP companion manifest for evidence
   hashes and event lineage. The manifest is not part of GEDCOM.
5. Round-trip test import/export/reimport against original assertion
   semantics, not raw byte equality, and test two independent applications.

Reuse existing code where practical: the
[GEDCOM tools catalogue](https://gedcom.io/tools/) lists
[js-gedcom](https://github.com/gedcom7code/js-gedcom) (MIT/Unlicense,
parser, serializer and validator), JS parser and 5.5.1-to-7 converters,
plus test datasets including maximal70.ged and maximal70.gdz. Prefer a
pinned, locally tested adapter for the Inseme JS runtime; no dependency
chosen or installed yet. Use a legacy-format fixture and a historical
Musée Mariani subset with competing birth dates, repeated source IDs,
reciprocal relations and uncertain parentage. Check UTF-8 accents,
missing dates, source citations, identifiers, extension preservation
and retry idempotency. Validate offline, not by uploading real records
to third-party validators.

Practical interoperability targets: [Geneanet](https://www.geneanet.org/aide/comment-sauvegarder-mon-arbre),
[Heredis](https://help.heredis.com/en/what-is-a-gedcom-file/),
[Gramps](https://gramps-project.org/wiki/index.php/GEDCOM_7_support)
and [Gramps Web](https://www.grampsweb.org/administration/import/).
These have differing versions and feature coverage; do not equate
successful import with lossless exchange. Gramps is a useful independent
open-source test tool, not a required UI or database backend. Use the
[official compatibility guide](https://gedcom.io/compatibility/) and
report observed capabilities per tested version.

No external account, tree publication, live database write or dependency
installation follows from this research proposal.

---

### 4.5. Provenance and fractal act history — Principal clarification, 2026-12-10

The Principal requires preservation of the sources of knowledge in each
situated map. The writes that create or change documentary knowledge are
semantic Acts and should reuse COP and its fractal event journals, rather
than introduce a genealogy-specific audit log. This is an application of
the existing [COP FractaLog profile](../research/cop_fractalog_profile.md)
and [Act catalogue](fractalog-act-catalog.md), not a new protocol.

Keep four objects distinguishable: the historical event or referent,
the source document, the assertion derived from that source, and the
present Act of acquiring, interpreting, accepting or correcting that
assertion. The historical date is not the time of the recording Act.
An assertion about a person is not an act performed by that person.

For implementation, preserve a navigable chain from a projected field
or relation to its assertion, exact source reference and recording Act.
Use existing COP event-envelope references (actor, subject, origin,
artifact, packet, mandate where applicable, causal links, visibility,
epistemic status and time) and the FractaLog canonical act record.
A reference to a source should identify its version or observed snapshot,
locator (page, folio, row, section or equivalent) and access regime;
retain original bytes or content-addressed artifacts when appropriate
and permitted. A mutable URL alone is not a reproducible snapshot.
A digest attests integrity of retained content, not historical truth.

When a Cognitive Packet is processed, its source trace belongs to that
Packet or a directly referenced content-addressed object, as specified by
COP/FractaLog. Higher-level journals of a person, family, book, observer
or institution are federated views over those local facts. Supabase
projects the queryable state and references; it is not a second source
ledger. Distinguish the original act from subsequent observations,
imports, interpretations and exchanges, which may themselves be new
acts. Replication and reprojection must not recreate the original act
or double-count its resource postings. Preserve independent journal
ordering and explicit causal references rather than invent a global
event order.

Corrections, revised identity correspondences, disputes and withdrawals
are attributable new acts referring to prior assertions or acts. Do
not silently overwrite the documentary lineage. A receiving Twin may
accept, contest or merely retain another Twin's assertion, preserving
its original provenance and its own standpoint. Sharing one assertion
does not transfer authority over the source map or disclose unrelated
private records. The public projection respects the access regime of
the evidence, including redaction or delayed transparency as applicable.

**Dogfooding acceptance (Gaffory):** from either birth-year assertion
(1704 or 1710), navigate to the corresponding documentary source and
the local recording act; distinguish the dates of the alleged birth,
source production, observation and recording when known; retain both
assertions and their independent origins; exchange one between two
autonomous maps and replay the import without duplication; append a
correction with its supporting evidence, rebuild the affected views,
and reconcile COP resource accounting without double imputation.
Reuse the existing event/artifact/FractaLog machinery and test with
historical fixtures before any production projection. No new event
vocabulary, schema migration or live data change is introduced here.

---

## 5. Relational Layer: Cogentigram, Relatogram & Cognitive Interpreter

The multi-twin ecosystem connects individual representations via explicit relational primitives
defined in Cogentia research:

```text
┌───────────────────────────┐                     ┌───────────────────────────┐
│       Twin A (Host)       │                     │    Twin B (Provisional)   │
│  Cogentigram_A (Internal) │                     │  Cogentigram_B (Internal) │
└─────────────┬─────────────┘                     └─────────────┬─────────────┘
              │                                                 │
              └────────────────► ┌─────────────┐ ◄──────────────┘
                                 │ Relatogram  │
                                 │   R_AB(t)   │
                                 └──────┬──────┘
                                        │
                                        ▼
                           ┌─────────────────────────┐
                           │   Cognitive Interpreter │
                           │  (Impedance Matching)   │
                           └─────────────────────────┘
```

1. **Cogentigram vs. Relatogram:**
   - A **Cogentigram** models the intrinsic cognitive structure and beliefs of a single Twin. For a
     Provisional Twin, this is initially sparse and bounded by ingested `PublicTrace` evidence
     ($H_1$–$H_2$).
   - A **Relatogram ($R_{AB}(t)$)** models the **interface and accumulated interaction history
     between two specific Twins** ($A$ and $B$). It is not a unilateral dossier of $B$ stored by
     $A$; it records bidirectional communication parameters:
     - Established shared vocabulary and local definitions.
     - Asymmetric cognitive impedance ($Z(A \rightarrow B) \neq Z(B \rightarrow A)$).
     - **Successful repair history:** prior misunderstandings and the exact reformulations that
       successfully resolved them.
2. **Cognitive Interpreter across Multi-Instance Nodes:**
   - The Cognitive Interpreter uses the Relatogram to adapt representations (granularity,
     vocabulary, intermediate reasoning steps) during agent-to-agent exchanges (e.g. Agent John
     interacting with a provisional municipal twin in Olé Olé), ensuring semantic fidelity while
     minimizing communication impedance.
3. **Identity & Relational Persistence:**
   - When a Provisional Twin is claimed and promoted ($L_0 \rightarrow L_4$), its accumulated
     Relatograms with sibling and host twins survive the infrastructure migration, preserving
     relational continuity.

---

## 6. Promotion (L0–L4) & Hydration (H0–H3) Dimensions

### Infrastructure Promotion Levels

- **L0:** Row/config only within host execution loop.
- **L1:** Logical instance in shared multi-tenant database (`instances` + `instance_config`).
- **L2:** Dedicated schema / stronger tenant isolation.
- **L3:** Dedicated Supabase / Postgres database project.
- **L4:** Autonomous physical host deployment.

### Information Hydration Depth

- **H0:** External identity pointer only.
- **H1:** Public profile metadata (bio, name, avatars).
- **H2:** Bounded recent public traces (posts, public interactions).
- **H3:** Extended corpus, interaction history, and relational graph.

---

## 7. Majority, emancipation and hosting — 9 December 2026

The Principal recalls the previously discussed **coming-of-age event**:
acquiring increased independence through resources of one's own, typically
a Supabase project and a GitHub account or organization under the control of
the represented person's Principal. No transition of a hosted experimental
Twin through this event has yet occurred, according to the Principal.
The founding Twin's existing independence is not evidence of such a transition.

The following vocabulary is an editorial proposal to refine the existing
model, not new database status values or automatic authority grants.

| Qualification | Independent property |
| --- | --- |
| Provisional | Subject represented; Principal not yet claimed. |
| Claimed | Verified Principal bound to the existing semantic identity. |
| Hosted | Uses infrastructure or services supplied by another Twin. |
| Major (of age) | Foundational data and memory resources under its own Principal's effective control; coming-of-age event attested. |
| Autonomous | Can maintain continuity independently of its initial host. |
| Founding | Historical role in establishing a hosting lineage or ecosystem. |

These properties are not mutually exclusive and do not replace L0–L4,
H0–H3, domain maturity profiles, or effective mandates. Alpha/beta status
is an independent field-trial designation. A claimed hosted Twin may
remain hosted indefinitely. A major Twin may still purchase, borrow or
share compute and inference with John or other hosts. Independence is
not a requirement to stop cooperating. Founding status confers no authority
over other Principals.

### Proposed coming-of-age acceptance event

The human Principal chooses the transition. A candidate milestone is
verified control by that Principal of the canonical persistence and memory
resources, initially a dedicated Supabase project and GitHub memory
repository under their own account or organization. Account creation
alone does not demonstrate control or continuity. Verify access/recovery,
complete transfer or independently usable export of the relevant authorized
state, preservation of identity and provenance, and an actual read/write
and restore or continuity exercise. Account credentials remain with their
proper holders; hosting and delegated access are separate decisions.

Record the transition as an attributable lifecycle event with references
to the Twin, decision, resource-control and continuity evidence. Reuse the
existing COP journal and instance projections rather than add a second
registry. Preserve TwinRoot, legitimate mandates, memory and relational
history; distinguish changes in execution bindings or resource budgets.
No automatic mandate expansion follows from greater independence.

The milestone is not an entitlement to a particular commercial provider:
the initial Supabase/GitHub combination is a concrete implementation
profile. An equivalent independently controlled persistence and versioned
memory arrangement may meet the same criterion. Emancipation from the
original host can be partial, gradual or complete; later hosting or
reparenting does not create a new Twin. Current resource control and
historical coming-of-age evidence must remain distinguishable.

See the [Digital Twin Trust Model](https://github.com/JeanHuguesRobert/cogentia/blob/main/research/digital_twin_trust_model.md)
for maturity by domain and [Hosted Personal Twin onboarding](hosted-personal-twin-onboarding.md)
for the multi-user entry path.

### Sub-agents and private correspondence

A sub-agent reporting to a parent remains a minor until a coming-of-age
decision is explicitly recorded. The parent may read that sub-agent's
correspondence under the parent's own effective mail-read mandate. The read
is attributed to the parent. Once the sub-agent is declared major, this
parental access ends. Other access requires its own authority.

The LogicalAgent journal records the decision independently of availability
and execution mandates. The host must verify the exact decision and its
source before recording it. A majority declaration grants no new mandate.

---

## 8. Security, RLS & Multi-Tenancy

- **Secret Isolation:** Shared `instance_config` rows with `is_secret = true` are inaccessible to
  unauthorized roles and can only be read by the authenticated Principal of that specific instance.
- **Fail-Closed Cycle Protection:** Circular host graphs are detected and broken immediately,
  falling back safely to default configuration.
- **Cache Invalidation:** Effective configuration caches must be keyed by
  `(instance_id, effective_config_version)` and invalidated upon instance reparenting or
  configuration mutation.
