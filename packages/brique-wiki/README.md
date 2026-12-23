---
title: 📖 @inseme/brique-wiki - Collaborative Knowledge Base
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


# 📖 @inseme/brique-wiki - Collaborative Knowledge Base

**@inseme/brique-wiki** is the collective memory and documentation module for the Inseme monorepo.
It enables federated knowledge sharing and collaborative editing.

This module allows communities to build a shared repository of information, ranging from municipal
reports to neighborhood guides and practical local knowledge.

> For an overview of the ecosystem (Agora, IA, Multi-instances), see the
> [global repository README](../../README.md).

---

## 🎯 What is it for?

It serves as the "Common Memory" of the community, ensuring that information is accessible,
verifiable, and persistent.

### 1. 🤝 Collaborative Editing

Enables multi-user documentation with version tracking and AI-assisted title optimization and
proposal generation.

### 2. 🌐 Wiki Federation

Supports knowledge sharing across different instances, allowing communities to subscribe to and sync
relevant pages from other wikis.

### 3. 🤖 AI-Powered Research

Deeply integrated with Ophélia for semantic search and automated summaries, making it easy to find
information within thousands of pages.

---

## 🚀 Key Features

- **Wiki Dashboard**: Overview of recent changes, popular pages, and community contributions.
- **AI Proposals**: Ophélia can suggest new pages or improvements based on ongoing discussions.
- **Federated Sync**: Synchronize content between local and global wiki instances.
- **Rich Media Support**: Integration of charts, maps, and multimedia content within wiki pages.

---

## 🛠️ Project Structure

```
packages/brique-wiki/
├── src/
│   ├── components/    # Shared UI elements and modals
│   ├── edge/          # AI tools for wiki search and proposals
│   ├── functions/     # Backend logic for syncing and optimization
│   ├── lib/           # Federation and link management
│   ├── pages/         # Wiki viewing and editing pages
│   └── styles/        # Wiki-specific styling
├── tests/             # Wiki logic specification tests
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
