---
canonical_url: https://github.com/JeanHuguesRobert/inseme/blob/main/packages/cop-core/ROADMAP.md
author: Jean Hugues Noël Robert, baron Mariani
affiliation: Institut Mariani / C.O.R.S.I.C.A., 1 cours Paoli, F-20250 Corte, Corsica
license: CC BY-SA 4.0
last_stamped_at: 2026-06-01T00:00:00.000Z
language: en
date: '2026-09-15'
last_modified_at: '2026-12-31'
document_role: source
document_kind: roadmap
visibility: public
lifecycle_state: working
title: COP ecosystem roadmap
update_policy: UP-DEFAULT-REVIEWED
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


# ROADMAP — Cognitive Orchestration Protocol (COP)

This roadmap describes the **evolution of the COP ecosystem**, not a product delivery plan.

COP is a protocol. Its roadmap prioritizes **stability, correctness, and adoption** over feature
velocity.

---

## Guiding Principles

All roadmap items follow these principles:

- **Core before tooling** — the protocol must stabilize before ecosystems grow
- **Specification before implementation** — behavior is defined first, coded second
- **Additive evolution** — no breaking changes without a major version
- **Replaceable runtimes** — no dependency on a single kernel or vendor

---

## Reading contract — 2026-12-31

The September roadmap below is a historical baseline, not a current backlog. COP evolves through existing specifications, actual implementations and Reality Tests; implementation feedback can correct the specification. Consult [ImplementationProfiles](ImplementationProfiles.md), [COP Core](README.md), [Mandated Agent Security](COP_MANDATED_AGENT_SECURITY.md) and the owning packets. The existing reference primitives now include SQLite event commitments, governed claims and result receipts, native resource accounting and agent composition. Current work on sufficient mandates, durable re-entry and connected result delivery belongs respectively to [Cogentia #285](https://github.com/JeanHuguesRobert/cogentia/issues/285), [#336](https://github.com/JeanHuguesRobert/cogentia/issues/336) and [#305](https://github.com/JeanHuguesRobert/cogentia/issues/305). Do not restart their implementations from this roadmap. A protocol specification, an implemented profile and a qualified operational service have distinct maturity.

## September baseline (v0.x)

### Specification

- Core data model: **stable**
- Protocol invariants: **formalized**
- Execution model: **specified**
- Continuations: **first-class, specified**
- CloudEvents mapping: **defined**
- JSON-LD semantic layer: **defined**
- Integrity and ledger model: **defined**

The September baseline recorded these abstractions as specified; subsequent feedback has extended and corrected them. Architectural completeness was not demonstrated.

---

## Reference Implementation: cop-kernel

`cop-kernel` is the **reference implementation** of COP/Core.

Its role is:

- to validate the specification,
- to surface ambiguities or missing constraints,
- to provide a concrete execution model for adopters.

### Current focus

- Event ingestion and replay
- Deterministic projection engine
- COPStore / COPReadOnlyStore separation
- Scheduler and continuation resumption
- Agent execution contracts

The reference kernel is **not normative**.

Alternative kernels are expected and encouraged.

---

## Original short-term roadmap (v0.x)

### 1. Specification hardening

- Freeze COP/Core v0 specification
- Clarify edge cases discovered via cop-kernel
- Add conformance tests and invariants checks

### 2. Reference kernel maturation

- Stabilize cop-kernel APIs
- Improve replay performance (snapshots, checkpoints)
- Harden failure and retry semantics

### 3. Tooling for adopters

- Minimal test harness for COP compliance
- Reference schemas and validators
- Documentation examples (non-normative)

---

## Mid-Term Roadmap (v1.0)

### 1. COP/Core v1.0

- Declare COP/Core stable
- Guarantee backward compatibility
- Establish versioning and migration rules

### 2. Profiles

- COP/HITL (human-in-the-loop)
- COP/AI (agent orchestration patterns)
- COP/Legal (audit, evidence, ledger usage)

Profiles remain optional and additive.

---

## Long-Term Roadmap

### Ecosystem

- Multiple independent COP kernels
- Framework adapters (LangGraph, Temporal, etc.)
- Visualization and inspection tools

### Institutional adoption

- Governance workflows
- Regulatory-grade audit trails
- Long-term archival of cognitive processes

### Research

- Comparative analysis of agent behavior
- Reproducible cognitive experiments
- Longitudinal studies of AI decision systems

---

## Explicit Non-Goals

The COP roadmap explicitly excludes:

- building a monolithic platform,
- competing with agent frameworks,
- embedding proprietary services,
- rapid feature churn.

COP evolves slowly by design.

---

## Final Note

The success of COP is measured by:

- how long cognitive traces remain interpretable,
- how easily systems can be replaced underneath them,
- how little the protocol needs to change over time.

The reference kernel will evolve.

The protocol should not.
<!-- BEGIN_AUTO: backlinks -->
### Backlinks

*These documents link to this file:*
- [Research Index — Inseme](../../research/index.md)
<!-- END_AUTO: backlinks -->
