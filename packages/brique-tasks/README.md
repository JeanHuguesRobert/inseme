---
title: ✅ @inseme/brique-tasks - Missions & Collaborative Kanban
author: unknown
date: "2026-01-09"
document_role: source
document_kind: documentation
visibility: public
lifecycle_state: working
update_policy: UP-DEFAULT-REVIEWED
provenance:
  origin_type: repository
  origin_repository: JeanHuguesRobert/inseme
  origin_ref: abb374c
  origin_date: "2026-01-09"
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

## Survey restoration and contributive campaigns

Tracked by [#209](https://github.com/JeanHuguesRobert/inseme/issues/209), under
[#59](https://github.com/JeanHuguesRobert/inseme/issues/59). Survey's durable representations are
groups with metadata type `mission` or `task_project`, and posts with metadata type `task` and
`group_id`. A project can link to a mission by `linked_mission_id`; the mission's
`linked_task_project_ids` is a legacy inverse reference. Membership and task assignment are not
evidence of contribution or accomplishment.

| Survey page           | Inseme reuse / remaining integration                                                  |
| --------------------- | ------------------------------------------------------------------------------------- |
| MissionsPage          | MissionCard; situated public listing in ProjectList                                   |
| MissionCreate         | MissionForm and situated creation route restored                                      |
| MissionDetail         | Situated group lookup and linked projects restored; participation write pending       |
| TaskProjectsPage      | ProjectList / TaskProjectCard; situated public listing restored                       |
| TaskProjectCreate     | Situated creation with optional mission link restored                                 |
| TaskProjectDetail     | KanbanBoardPage / KanbanBoard; situated tasks and workflow restored in read-only mode |
| TaskCreate / TaskEdit | TaskForm creation restored; edition/assignment pending                                |
| TaskDetail            | TaskCard and read-only detail restored; commands pending                              |

The first source-level slice, `src/lib/missionContribution.js`, adapts an already resolved,
instance-local project and linked mission to the existing
[Contributive Service](https://github.com/JeanHuguesRobert/cogentia/tree/main/apps/contributive-service)
([generic contract #319](https://github.com/JeanHuguesRobert/cogentia/issues/319),
[#320](https://github.com/JeanHuguesRobert/cogentia/issues/320)). The service's current HTTP
implementation uses a copy reference to accept a contribution; this is an implementation constraint,
not a requirement of the generic Campaign protocol. The caller must resolve the binding and both
group records from the same authorized instance, using trusted configuration. The adapter verifies
the campaign/mission/copy association and returns the registrar's pending receipt. It neither
creates a store nor authenticates a contributor, records a commitment, changes task status, nor
invents accounting. The caller must not retry a submission automatically after an ambiguous
response.

Run the fixture tests from the Inseme root:

```sh
node --test packages/brique-tasks/test/missionContribution.test.js
CONTRIBUTIVE_SERVICE_MODULE=/absolute/path/to/cogentia/apps/contributive-service/server.mjs \
  node --test packages/brique-tasks/test/missionContribution.service.mjs
```

The latter starts the actual service on loopback with a temporary SQLite database and two fictitious
campaigns. No production campaign is used. The tests establish source-level association and receipt
semantics, not live civic authorization or tenant isolation. The adapter is not yet exposed by a
civic route. Bind the adapter to the qualified civic instance backend before enabling participation;
do not substitute globally visible legacy group queries. Use #78 as a biodiversity application, not
a separate mission engine.

### Situated public read slice

The ordered migration `20261229225406_civic_scoped_groups_posts.sql` restores the original generic
groups/posts representations with explicit instance references and a composite group foreign key. It
is not a second social, campaign or task store; coordinate reuse with #207 (social/groups). Full
metadata is retained. The public Tasks projection is explicit: a public row's content and metadata
are published together; legacy private metadata must not be imported as public by default. Internal
author IDs are not exposed as columns. Private and deleted rows are excluded, including public tasks
under private or deleted projects. Other public collectives' published rows remain public;
application reads are situated by instance. No automatic import, publication, authoring,
participation or membership is implied.

The existing /projects routes and the historical /missions and /tasks links are included in the
Corte brique profile. The public read-only Kanban shows observed tasks, including actual statuses
omitted from an old workflow definition. Directory counts and membership counts are not invented
when unavailable. The adapter distinguishes an unavailable backend from an empty directory.

```sh
node --test packages/brique-tasks/test/taskDirectory.test.js
PGLITE_MODULE=/path/to/pglite/dist/index.js \
  node apps/platform/scripts/test-civic-scoped-groups-posts.mjs
ESBUILD_MODULE=/path/to/esbuild/lib/main.js PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs \
  node --test apps/platform/scripts/civic-tasks.browser.test.mjs
```

The SQL test uses temporary PostgreSQL (PGlite) with two fixture instances. The browser test uses
Chromium, the actual React components and Supabase client with intercepted HTTP, not production
credentials or data. It exercises the profile-selected routes and a missing-table response. The
migration has not been applied to JHN by this slice; live qualification belongs to the coordinated
#59/#93 integration. Next: use #30 situated attribution for creation, membership and task writes,
and bind the existing contribution adapter to a trusted situated campaign reference. No new campaign
engine is needed.

---

### Situated creation slice

The ordered migration `20261230223102_civic_tasks_creation.sql` builds on the restored generic
groups/posts contract and the situated membership of #30. It restores the historical generic
`group_members` relation for #209/#207 reuse. Creating a mission or project atomically creates the
original organizer/admin membership. A task is created by a member of its project. These are
group-local roles, not civic offices or global application roles.

The existing MissionForm and TaskForm are reused with a scoped creation operation; ProjectCreate
restores a project with an optional existing mission reference. New creation is an explicit
publication of the object and its attribution. The creator, instance and attribution are resolved
from the existing session and membership, not arbitrary fields supplied by the form. The stable
object UUID plus the creation fingerprint ensures exact replay without overwriting later edits. The
returned receipt identifies the persisted object, not a COP Act, completed contribution or Kudos
valuation.

`group_members` is generic, not a second registry of Usagers or Campaigns. Voluntary mission
applications, withdrawal, project member management, assignment, edition and workflow transitions
remain to be reconnected. The historical data import must reconcile its own provenance and source
identities; this creation path must not be used to impersonate historical authors.

```sh
node --test packages/brique-tasks/test/taskCreation.test.js
PGLITE_MODULE=/path/to/pglite/dist/index.js \
  node --test apps/platform/scripts/test-civic-tasks-creation.mjs
```

The existing Chromium route fixture now also exercises the three creation forms, the fixed Auth
bearer and the returned object navigation, with intercepted HTTP. The PostgreSQL fixture
independently exercises the real creation SQL, ownership, replay and cross-instance constraints.
Neither fixture creates a production object; the two Tasks migrations are still pending on JHN at
the source qualification checkpoint.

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
