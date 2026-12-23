---
title: ⚖️ @inseme/kudocracy - Governance Models & Logic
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


# ⚖️ @inseme/kudocracy - Governance Models & Logic

**@inseme/kudocracy** is the core logic and model definition package for the governance systems in
the Inseme monorepo. It defines the fundamental rules and structures that drive the platform's
democratic processes.

> For an overview of the ecosystem (Agora, IA, Multi-instances), see the
> [global repository README](../../README.md).

---

## 🎯 What is it for?

It serves as the "Rulebook" for the Inseme platform, defining how governance is structured and how
collective decisions are reached.

### 1. 🏗️ Governance Model Definitions

Defines the structure of various governance models (e.g., Liquid Democracy, Consensus-based) and
their associated parameters.

### 2. 🧩 Collective Logic

Implements the core logic for processing votes, managing delegations, and determining outcomes based
on community-defined rules.

### 3. 🛡️ Integrity Verification

Provides tools for ensuring the integrity and auditability of the decision-making process.

---

## 🛠️ Project Structure

The core is dependency-free. The UI brique and COP Host depend on it, not the reverse.

```
packages/kudocracy/
├── src/
│   ├── governance.js # Governance models and vote calculation
│   ├── Kudocracytasks.js # Task commands and statuses
│   ├── petitions.js # Petition URL validation and extraction
│   └── index.js       # Main entry point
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
