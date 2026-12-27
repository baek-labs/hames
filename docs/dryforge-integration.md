# DryForge integration

Hames includes an adapted intent-to-execution workflow from [DryForge](https://github.com/prekuter/dryforge), pinned to commit `c950599d463d083a48e49c6dc1207904cf0c4374`.

Original ready, go and migration skill texts are retained for provenance under `src/integrations/dryforge/upstream/`. They are not registered as executable skills. `provenance.json` records original paths and SHA-256 digests; `LICENSE` retains the upstream MIT notice. Both generated packages include this provenance.

| Upstream behavior | Hames adaptation |
|---|---|
| Intent extraction and explicit decisions | Built into ready with `references/intent.md` |
| Spec, plan and handoff | One human-readable contract bound to the existing machine specification |
| Dependency-aware execution and proportional review | Existing contract runtime and go workflow |
| Standalone migration | Setup preview and in-place preservation |
| Git/worktree-based execution | No Git prerequisite; Git mutations only on explicit request |
| Full docs generation and broad reads | Needed shared-root documents and scope-based loading |
| `.dryforge/` state | One `.hames/contracts/` state store |

## License of the pinned material

The pinned commit (2026-08-31) was published under the MIT License, and the retained `LICENSE` file matches that commit byte for byte (SHA-256 in `provenance.json`). DryForge relicensed to Apache-2.0 on 2026-09-25 (release v1.3.5), and its repository now lives at `dryforge-ai/dryforge-plugin`; the old address redirects there. Hames contains no DryForge text from after the pinned commit. Bringing in later DryForge material would require carrying the Apache-2.0 license text and a statement of changes, so it needs a deliberate decision first.

The questioning order, guess hunt, acceptance-criteria check and cold read in `/ready` are written for Hames and are not copied from DryForge.

Hames is not the unmodified DryForge distribution. No separate DryForge installation, automatic download or upstream self-update is required. Future updates must be deliberately reviewed against Hames rules before incorporation.
