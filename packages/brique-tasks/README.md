---
title: ✅ @inseme/brique-tasks - Missions & Collaborative Kanban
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


# ✅ @inseme/brique-tasks - Missions & Collaborative Kanban

**@inseme/brique-tasks** is the project management and task tracking module for the Inseme monorepo.
It organizes collective efforts into actionable missions and visualizes progress through Kanban
boards.

This module is designed for community projects, volunteer coordination, and municipal task
management, ensuring that collective goals are met with transparency.

> For an overview of the ecosystem (Agora, IA, Multi-instances), see the
> [global repository README](../../README.md).

---

## 🎯 What is it for?

It turns discussion into action by providing a structured environment for managing tasks and
responsibilities.

### 1. 📋 Mission & Task Management

Create, assign, and track tasks within the context of larger community missions.

### 2. 📊 Kanban Visualization

An interactive Kanban board for real-time visualization of task statuses (To Do, In Progress, Done).

### 3. 🤖 AI-Assisted Coordination

Integrated with Ophélia for searching tasks, providing status updates, and helping users find
missions that match their interests.

---

## 🚀 Key Features

- **Kanban Board**: Drag-and-drop interface for managing task flow.
- **Mission Dashboard**: Overview of ongoing community projects and their progress.
- **AI Tooling**: Tools for interacting with tasks via the AI assistant (`tool-search-tasks`,
  `tool-get-task-status`).
- **Interactive UI**: Smooth animations and transitions powered by Framer Motion.

---

## 🛠️ Project Structure

```
packages/brique-tasks/
├── src/
│   ├── components/    # Kanban board, task cards, and mission lists
│   ├── edge/          # AI tools for task search and coordination
│   ├── lib/           # Task logic and data management
│   └── pages/         # Main task board and mission pages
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
