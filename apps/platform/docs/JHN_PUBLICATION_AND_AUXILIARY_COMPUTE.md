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

## Netlify is an optional instrument, not a current dependency

Principal clarification (2026-12-31): Fracta2 is our principal server in Super Agile and Lean Mode. The ordinary publication and development path does not use Netlify. Retained profiles are not proof of an active external deployment. See the [shared engineering placement decision](https://github.com/JeanHuguesRobert/cogentia/blob/main/instructions/AGENTS.policy-engineering.md#super-agile--forward-only-development-live-reality-tests).

Netlify is deliberately **not** removed from the project. Its configuration remains a reusable execution profile for auxiliary work: remote builds, disposable previews, experiments, compatibility checks, or other compute-intensive tasks where an external runner is useful.

The architectural intent is distributed Compute, not Netlify itself. Serverless/FaaS is one possible placement model within the Compute Fabric. Preserve the existing [FractaFunction contract and host adapters](https://github.com/JeanHuguesRobert/operium/tree/main/runtimes/serverless) so portable functions can run on Fracta2 or another qualified substrate. Persistent workers and non-HTTP computation remain complementary. See the [Compute Fabric doctrine](https://github.com/JeanHuguesRobert/barons-Mariani/blob/main/research/the_network_is_the_learning_computer.md). The Netlify configuration must therefore not be read as evidence that Netlify is the canonical JHN host.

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
