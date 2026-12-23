---
title: 🗞️ @inseme/brique-fil - Hyperlocal News & Discussion Feed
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


# 🗞️ @inseme/brique-fil - Hyperlocal News & Discussion Feed

**@inseme/brique-fil** is the real-time social and information hub for the Inseme monorepo. It
manages the flow of community news, alerts, and discussions.

This module provides a streamlined, chronological feed of events and posts, allowing citizens to
stay informed and engage with their local community.

> For an overview of the ecosystem (Agora, IA, Multi-instances), see the
> [global repository README](../../README.md).

---

## 🎯 What is it for?

It acts as the "Digital Town Square," facilitating immediate communication and awareness within the
neighborhood.

### 1. 📢 Real-Time Alerts

Fast dissemination of important local information, from municipal notices to community alerts.

### 2. 🗣️ Community Engagement

Allows citizens to post updates, share news, and react to community events through a simple,
intuitive interface.

### 3. 🤖 AI Moderation & Curation

Integrated with Ophélia for content classification, automated summaries, and helpful context
provision for feed items.

---

## 🚀 Key Features

- **Page Feed**: A clean, chronological view of all community activity.
- **Submission Form**: Easy-to-use interface for contributing new items to the feed.
- **AI Tooling**: Tools for reading, posting, and voting on feed items via the AI assistant.
- **Item Details**: Dedicated pages for deep-diving into specific news or discussion topics.

---

## 🛠️ Project Structure

```
packages/brique-fil/
├── public/
│   └── prompts/       # AI system prompts for feed management
├── src/
│   ├── components/    # UI elements (Item cards, etc.)
│   ├── edge/          # AI logic for creation, voting, and reading
│   └── pages/         # Feed viewing and submission pages
├── tests/             # Feed logic specification tests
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
