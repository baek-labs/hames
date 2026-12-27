# Changelog

## 3.1.0 — Guards, mandela and Korean

- `/ready` asks the widest-effect choices first and runs a guess hunt, an acceptance-criteria check and a cold read before presenting.
- New `/mandela` skill from paperthin (MIT), kept with its license and provenance.
- Claim guard: an answer asserting absence, no change, a pass or synchronization with no tool output in the turn is asked once for evidence.
- Command guard: bulk or forced deletion, `git reset --hard`, `git clean`, `git checkout .` and forced pushes stop until the agent has shown the command and the user approved it, in common POSIX, cmd.exe and PowerShell forms. The approval marker is agent-written text, not an enforced prompt.
- Optional reply language recorded by setup; `ko` turns on hooks that keep replies in Korean.
- Setup keeps existing `extensions` when it rewrites the configuration.
- Korean README. DryForge license history documented; pinned material stays MIT.
- Windows reviewed in code only; not yet installed or run there.

## 3.0.0 — Workspace renewal

- User-chosen first-use workspace and folder rules.
- Automatic managed indexes and read-only inventory auditing.
- Shared root documents with scoped context selection.
- Integrated DryForge-derived intent and execution; no separate install or Git prerequisite.
- Preservation, recovery and host-observation diagnostics.


Notable Hames changes are recorded here.

## Unreleased

### Changed

- Same-session `/go` now approves and activates the exact contract just presented without a repeated task ID or approval prompt.
- Contracts can carry dependency-aware work plans, proportional independent-review policy, and approved durable-knowledge destinations.
- Active work can resume in the same session, while cross-session handoff requires explicit confirmation that the previous session ended or yielded safely.
- Human contract displays lead with goal, scope, outputs, work order, review policy, and acceptance criteria before the machine specification.

## [2.0.0] - 2026-09-03

### Added

- Installable Codex and Claude Code plugin packages built from one `src/` source of truth.
- `/setup`, `/ready`, `/go`, and `/doctor` as the complete Core command surface.
- General contracts for file, document, record, web, and external-service work.
- Specification hashing, session isolation, evidence metadata, critical-action confirmation, project-scope guards, and read-only diagnosis.
- Automated setup, lifecycle, guard, distribution, and documentation tests.
- Same-folder transition for supported public Hames distributions, using checked-in Git-history manifests and secret-first preservation rules.

### Changed

- Reframed Hames from a repository-cloning personal operating-system template into a general-purpose agent harness.
- Replaced fixed identities, workspaces, role teams, personal tools, and host-specific source copies with project configuration and generated host packages.

### Removed

- Clone-and-token-replacement installers, fixed workspace scaffolds, bundled personal tools, duplicated host rules, and the Cockpit submodule.

Earlier releases remain available through Git history.
