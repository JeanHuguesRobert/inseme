---
title: Inseme
author: unknown
date: '2026-06-22'
last_modified_at: '2026-12-31'
document_role: source
document_kind: documentation
visibility: public
lifecycle_state: working
update_policy: UP-DEFAULT-REVIEWED
provenance:
  origin_type: repository
  origin_repository: JeanHuguesRobert/inseme
  origin_ref: e40bdb9
  origin_date: '2026-06-22'
  derived_from: []
review:
  status: unreviewed
  reviewed_by: []
license: CC BY-SA 4.0
affiliation: Institut Mariani / C.O.R.S.I.C.A., 1 cours Paoli, F-20250 Corte, Corsica
language: en
status: working-paper
---


# Inseme

Inseme is an open-source monorepo for civic participation, collective intelligence, and durable
cognitive orchestration. It contains deployable applications, reusable civic modules ("briques"),
the Cognitive Orchestration Protocol (COP), AI mediation and routing components, and the research
documents that explain how those pieces fit together.

**Continuity with Survey — Principal clarification, 2026-12-10.** Inseme is the
second generation of [Survey](https://github.com/JeanHuguesRobert/survey), not a
replacement of its civic purpose. Recover its useful features incrementally as
reusable briques, on the stronger foundation of COP's durable, attributable acts,
mandates and strict resource accounting. Preserve functional continuity while
replacing obsolete persistence and authority mechanisms. Living Books provide
concrete early cooperative use cases; they do not create a separate social
platform. See the [parity matrix and first contribution slice](apps/platform/docs/LEPP_SURVEY_TO_INSEME_PARITY.md)
and [COP/Accounting](packages/cop-core/COP_ACCOUNTING.md).

The repository is not a single finished product. It is an active engineering and research workspace:
the three host applications are usable development surfaces, the brique ecosystem has mixed
maturity, COP Core is the protocol specification, and `cop-kernel` is still a prototype
reference-runtime candidate.

Inseme is developed in Corte, Corsica, in connection with the **#PERTITELLU** civic initiative and
with support from **C.O.R.S.I.C.A.** and the **Institut Mariani**. Its software is intended to
remain politically neutral: it provides infrastructure for citizens, collectives, and institutions
rather than supporting a party, candidate, or electoral campaign.

## Start Here

**U Pertitellu — Corte (23 December 2026):** the [public documentary site](https://pertitellu.baronsmariani.org/) is back online, hosted on Fracta2. It provides access to 41 historical municipal PDF documents and four documentary studies. Interactive civic capabilities are not yet restored; their migration from Survey to Inseme is tracked in [issue #59](https://github.com/JeanHuguesRobert/inseme/issues/59). This civic initiative is distinct from the neutral software infrastructure.

**Public web entry points (13 November 2026):** [John / Agent JHN](https://jhn.baronsmariani.org/) presents a reachable public landing page; authenticated functions must be tested separately. The planned [Olé Olé presence service](docs/oleole-mvp-spec.md) is tracked by [issue #47](https://github.com/JeanHuguesRobert/inseme/issues/47): `oleole.acorsica.org` responds, but currently presents a page titled “John”, so the Olé Olé deployment is **not verified as such**.


| Need                                 | Entry point                                                                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Understand the repository            | [`research/index.md`](research/index.md) and [`docs/MODULAR_SYSTEM.md`](docs/MODULAR_SYSTEM.md)                                             |
| Run the broad civic platform         | [`apps/platform`](apps/platform) with `pnpm platform:dev`                                                                                   |
| Run the Inseme Agora                 | [`apps/inseme`](apps/inseme) with `pnpm inseme:dev`                                                                                         |
| Run Cyrnea                           | [`apps/cyrnea`](apps/cyrnea) with `pnpm cyrnea:dev`                                                                                         |
| Read the COP specification           | [`packages/cop-core/README.md`](packages/cop-core/README.md)                                                                                |
| Inspect the COP runtime profile      | [`packages/cop-kernel/PROFILE.md`](packages/cop-kernel/PROFILE.md)                                                                          |
| Exercise COP continuations           | [`sandbox/cop-continuation-bac-a-sable`](sandbox/cop-continuation-bac-a-sable)                                                              |
| Inspect AI routing                   | [`packages/magistral/README.md`](packages/magistral/README.md) and [`CAPABILITY_RESOLUTION.md`](packages/magistral/CAPABILITY_RESOLUTION.md)                                                                              |
| Review current implementation status | [`research/COP_STATE_OF_PLAY.md`](research/COP_STATE_OF_PLAY.md) and [`research/CYRNEA_STATE_OF_PLAY.md`](research/CYRNEA_STATE_OF_PLAY.md) |
| Navigate the corpus                  | [`research/corpus-status.md`](research/corpus-status.md) and [`research/concepts.md`](research/concepts.md)                                 |

## Repository Architecture

### Host applications

- **`apps/platform`**: the broad civic platform (Kudocracy.Survey), including consultations, groups,
  social publishing, civic acts, maps, biodiversity, wiki/RAG, multi-instance operation,
  administration, and federation experiments.
- **`apps/inseme`**: the Agora and assembly-oriented application, focused on direct and liquid
  democracy, shared rooms, voting, wiki integration, and Ophélia mediation.
- **`apps/cyrnea`**: a PWA for bars, cafes, and community venues, combining presence, conversation,
  games, music, a local gazette, and a venue-specific Ophélia experience.

All three applications use React and Vite. Supabase supplies PostgreSQL, authentication, realtime,
and storage. Fracta2 is the current principal application server, with Caddy and existing Operium-managed runtimes. Netlify function and edge-function adapters remain available for historical compatibility and optional execution profiles, not as the ordinary production deployment path.

### Briques

Briques are reusable functional modules composed into host applications by `cop-host`. Important
current modules include:

- `brique-actes`: civic acts, requests, proofs, responsibility, and publication workflows;
- `brique-communes`: communes, territorial data, and consultation ingestion;
- `brique-kudocracy`: voting and delegation interfaces;
- `brique-map`: GIS, citizen mapping, and biodiversity layers;
- `brique-ophelia`: AI mediation, prompts, tools, RAG, and provider integration;
- `brique-wiki`, `brique-blog`, `brique-fil`, and `brique-group`: knowledge and social publishing;
- `brique-cyrnea`: the principal venue and conviviality feature package;
- `brique-tasks` and `brique-auxilia`: task surfaces and digital hospitality experiments.

See [`packages/cop-host/BRIQUE_SPEC.md`](packages/cop-host/BRIQUE_SPEC.md) for the brique contract.
The maturity of individual briques varies; some are active application dependencies while others
remain experimental or skeletal.

### Cognitive Orchestration Protocol

COP is the repository's protocol for durable, replayable, and auditable cognitive work. Its main
concepts are **Event**, **Topic**, **Task**, **Step**, **Artifact**, and **Continuation**.

- **`packages/cop-core`** contains the canonical data model, invariants, schemas, and interfaces. It
  is a protocol specification and intentionally does not execute workflows.
- **`packages/cop-kernel`** experiments with runtime concerns: buses, schedulers, jobs, artifacts,
  continuations, storage adapters, and agent/node helpers. Its implementation profile explicitly
  classifies it as a prototype/reference-runtime candidate rather than a complete conformant
  runtime.
- **`packages/cop-host`** composes briques into applications and generates application registries.
- **`packages/cop-cli`**, `cop-prolog`, and related directories provide integration and tooling
  surfaces.
- **`sandbox/cop-continuation-bac-a-sable`** runs real `cop-kernel` primitives through resumable,
  traceable scenarios. It is the main implementation laboratory for continuations, federation,
  schedulers, and long-lived workflows.

The current gaps and priorities are maintained in
[`research/COP_STATE_OF_PLAY.md`](research/COP_STATE_OF_PLAY.md), not hidden behind a product-ready
claim.

### AI and model routing

- **Ophélia** is the neutral AI mediator used by the applications and briques. It supports
  provider-neutral prompts, tools, RAG, local-model paths, and role-specific behavior.
- **`packages/models`** manages local and remote model definitions and the Sovereign node.
- **`packages/magistral`** resolves and presents heterogeneous capabilities across the
  Judgment and Compute Fabrics; model routing and its operator UI remain a
  specialization. See the [protocol README](packages/magistral/README.md)
  and [capability-resolution boundary](packages/magistral/CAPABILITY_RESOLUTION.md)
  for architecture, and [Operium's Guide routing runbook](https://github.com/JeanHuguesRobert/operium/blob/main/docs/magistral-coding-agent-routing.md)
  for its scoped deployment evidence. The May 2026 [status report](packages/magistral/STATUS.md)
  is historical.

## Current Functional Surface

The monorepo currently includes:

- consultations, proposals, voting, delegation, and assemblies;
- citizen publishing, groups, gazettes, wiki, and collaborative knowledge tools;
- civic acts, demands, proofs, deadlines, responsibility, and transparency views;
- GIS, IGN/Leaflet integration, territorial data, and a biodiversity atlas with GBIF ingestion;
- multi-instance configuration for communes, organizations, and venues;
- AI mediation, multi-provider model access, RAG, Prolog experiments, and local model routing;
- COP event, artifact, task, step, continuation, scheduler, storage, and federation experiments;
- a scenario-driven laboratory for replayable long-running human/AI workflows.

This feature inventory describes code present in the repository. It does not imply equal production
maturity across every surface.

## Development

### Prerequisites

- **Node.js >=24** (the root `.node-version` selects the Node 24 baseline; the main CI and Fracta2 also use Node 26);
- **pnpm 12.26.0** (declared by the root `packageManager` field);
- Netlify CLI only for optional local compatibility work on the retained function/edge-function adapters;
- Supabase CLI only when working on local database migrations or services.

### Install

```bash
git clone https://github.com/JeanHuguesRobert/inseme.git
cd inseme
corepack enable
pnpm install
```

Installation runs the repository's Git-hook setup through the root `prepare` script.

### Deno remote-module locks

PNPM owns the workspace NPM dependency graph. The root and the Cyrnea, Inseme
and Platform `deno.lock` files retain remote URL integrity hashes, not a second
resolution of the application manifests. Refresh their metadata from the owning
directory with Deno 2.9.6:

```bash
DENO_NO_PACKAGE_JSON=1 deno install --lockfile-only --node-modules-dir=manual --lock=deno.lock --frozen-lockfile=false
```

Use the same environment setting when maintaining these remote-only locks.
Do not apply this policy to Magistral's separate Deno lock, which contains
explicit Deno-managed npm specifiers. Do not discard remote integrity hashes. The CI runs
`node scripts/ops/check-deno-remote-locks.mjs` to enforce this separation.


### Run applications

```bash
# Frontend development servers
pnpm platform:dev
pnpm inseme:dev
pnpm cyrnea:dev

# Optional Netlify-backed local compatibility environments (not production deployment)
pnpm platform:backend
pnpm inseme:backend
pnpm cyrnea:backend

# Cyrnea environment diagnostics
pnpm cyrnea:doctor
```

Configuration is application-specific. Do not commit local `.env` files or provider credentials.
Start from the relevant app documentation and examples, including
[`apps/platform/.env.example`](apps/platform/.env.example) and
[`apps/platform/instances/QUICKSTART.md`](apps/platform/instances/QUICKSTART.md).

### Build

```bash
pnpm platform:build
pnpm inseme:build
pnpm cyrnea:build
```

Application builds compile their selected briques before invoking Vite.

### Focused verification

```bash
# Repository-wide JavaScript lint
pnpm lint

# COP specification and kernel
pnpm --filter @inseme/cop-core exec vitest run
pnpm --filter @inseme/cop-kernel test

# Continuation laboratory
pnpm --dir sandbox/cop-continuation-bac-a-sable test

# Cyrnea unit and integration suites
pnpm --filter @inseme/app-cyrnea test

# Magistral router
pnpm --filter @inseme/magistral test
```

Some suites require browsers, local services, credentials, or provider access. Prefer targeted
package tests while working, then broaden verification according to the changed surface.

## Biodiversity and GIS

The biodiversity module combines Leaflet/React-Leaflet, IGN layers, Supabase/PostGIS-oriented data,
GBIF imports, citizen observations, validation, filtering, and GeoJSON-facing APIs.

- [Getting started](docs/biodiversite-guide-demarrage.md)
- [Tests and validation](docs/biodiversite-tests-validation.md)
- [GIS and territorial context](docs/atlas-biodiversite-contexte-sig.md)

## Research and Corpus Context

Inseme is the deployable software surface of a larger public corpus. The neighboring repositories
carry complementary responsibilities:

| Repository                                                           | Primary role                                                                        |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| [Cogentia](https://github.com/JeanHuguesRobert/cogentia)             | Corpus tooling, continuations, local indexing, and Cogentia Commons methodology     |
| [MareNostrum](https://github.com/JeanHuguesRobert/marenostrum)       | Strategic framework, DHITL, CXU, and Mediterranean commons research                 |
| [FractaVolta](https://github.com/JeanHuguesRobert/FractaVolta)       | Engineering, physical/digital node infrastructure, and Fractanet deployment context |
| [barons-Mariani](https://github.com/JeanHuguesRobert/barons-Mariani) | Political, institutional, and methodological source documents                       |
| [Inox](https://github.com/JeanHuguesRobert/Inox)                     | Language and runtime substrate; possible future native implementation path          |
| [Ubikia](https://github.com/JeanHuguesRobert/ubikia)                 | Derived products, editorial transformation, and publication traces                  |

The common methodological reference is the
[_Discours de la seconde méthode_](https://github.com/JeanHuguesRobert/barons-Mariani/blob/main/research/second_method.md).
The institutional boundary between Inseme, C.O.R.S.I.C.A., and the Institut Mariani is documented in
[`research/acorsica-institut-mariani.md`](research/acorsica-institut-mariani.md).

## Governance and Licensing

Inseme's civic infrastructure is intended to remain neutral, inspectable, and reusable. Human
validation and responsibility must remain explicit in civic, legal, institutional, and public
workflows; AI output is not automatically an enacted decision.

Licensing is declared per package and document. Most software packages use the MIT license, while
research documents commonly carry CC BY-SA 4.0 frontmatter. Check the relevant package or file
before redistribution.

**Author:** Jean Hugues Noël Robert

**Location:** Corte, Corsica

---

**#PERTITELLU | CORTI CAPITALE**
