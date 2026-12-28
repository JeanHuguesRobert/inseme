# JHN — publication and auxiliary compute

## Canonical publication

`https://jhn.baronsmariani.org` is currently published directly from Fracta2.

The operational path is:

```text
inseme/apps/platform/dist-jhn
        ↓
fractafunction-jhn-preview.service :8795
        ↓
Caddy on Fracta2
        ↓
https://jhn.baronsmariani.org
```

A normal JHN source change therefore follows the Super Agile path:

```bash
cd /srv/cogentia/repos/inseme/apps/platform
pnpm build:jhn
```

No Netlify deployment, GitHub Actions run, or external publishing step is required for ordinary JHN publication.

## Netlify is still an instrument

Netlify is deliberately **not** removed from the project. Its configuration remains a reusable execution profile for auxiliary work: remote builds, disposable previews, experiments, compatibility checks, or other compute-intensive tasks where an external runner is useful.

The Netlify configuration must therefore not be read as evidence that Netlify is the canonical JHN host.

In particular:

- `apps/platform/netlify.toml` is an auxiliary execution/deployment profile.
- `.github/workflows/` may use Netlify credentials for explicitly requested auxiliary work.
- `jhn.baronsmariani.org` must not depend on those credentials or on Netlify availability.
- A failure of an auxiliary Netlify job must not be interpreted as a JHN publication failure.

## Rule for future automation

Prefer the shortest capable path.

For an ordinary JHN source correction: build locally on Fracta2 and let Caddy serve the result.

For work whose purpose is to obtain external compute, isolation, reproducibility, or an auxiliary artifact: use the appropriate external runner, including Netlify when it is the useful instrument.

Do not make an external publishing service a dependency merely because it can also host the artifact.
