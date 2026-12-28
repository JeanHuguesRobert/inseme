---
title: Olé Olé (`apps/oleole`)
author: Jean Hugues Noël Robert, baron Mariani
affiliation: Institut Mariani / C.O.R.S.I.C.A., 1 cours Paoli, F-20250 Corte, Corsica
date: '2026-09-15'
last_modified_at: '2026-12-28'
version: '0.1'
status: production-verified
license: CC BY-SA 4.0
language: en
document_role: archive
document_kind: software-doc
update_policy: UP-DEFAULT-REVIEWED
provenance:
  origin_type: repository
  origin_repository: unknown
  origin_ref: unknown
  origin_date: '2026-09-15'
  derived_from: []
review:
  status: unreviewed
  reviewed_by: []
---

# Olé Olé (`apps/oleole`)

Public Presence / discovery surface for Corsica.

> **Architecture (2026-08-12):** Olé Olé is a **façade of Agent JHN**, not a separate product.
> Canonical host app is **platform + profil JHN** (`HomeRoute` + host discrimination). See
> [`docs/oleole-as-jhn-facade.md`](../../docs/oleole-as-jhn-facade.md). This `apps/oleole` tree
> remains an optional standalone shell / smoke target.

- Spec: [`docs/oleole-mvp-spec.md`](../../docs/oleole-mvp-spec.md)
- Issue: [#42](https://github.com/JeanHuguesRobert/inseme/issues/42)
- Canonical production: `https://oleole.acorsica.org` on **Fracta2/Caddy**; frontend `dist-fracta-public`, API via Magistral Fracta. Netlify remains an auxiliary/legacy substrate.
- Package: `@inseme/brique-oleole`
- Local façade test on platform: `/?facade=oleole` or `/oleole`

## Dev

```bash
# from monorepo root
pnpm install
pnpm oleole:dev
# or
pnpm --filter @inseme/app-oleole run dev
```

Vite: `http://localhost:5190`. Netlify dev remains available for substrate experiments, but is not the production path.

## Build

```bash
pnpm oleole:build
```

## Production deployment

Build the public-domain artifact with `pnpm build:fracta-public`. The canonical runtime is Fracta2: Caddy serves the static artifact and proxies `/api/oleole/*` and `/api/corsica/context` to the existing Magistral Fracta HTTP service.

The persistent Caddy installation is represented by [`fracta/install-oleole-fracta2-edge.sh`](./fracta/install-oleole-fracta2-edge.sh). Netlify remains available for auxiliary compute and historical compatibility testing.
