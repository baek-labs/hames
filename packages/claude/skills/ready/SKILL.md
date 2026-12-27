---
name: ready
description: Prepare and present a bounded task contract for same-session approval by /go when the user invokes /ready.
---

# Ready

Read `references/intent.md` for the integrated intent-to-execution procedure. This is a Hames adaptation of DryForge, already included in this plugin.

Use the user's language. Ordinary file work does not require a contract or Git. Never initialize Git or install another DryForge plugin.

Turn the user's intent into a complete, readable Hames contract. Do not start execution.

Read `.hames/config.yaml` and load the selected workspace through the bundled `runtime/context.js`. Read common rules, its index and relevant registered root `docs/` only. Switch the session selection when the task moves to another workspace; ask only if the target is unclear. Never force-load all docs.

Use project evidence and choices already stated by the user before asking questions. Ask only about unresolved choices that would change the result. Ask the choices with the widest effect first; related choices may be asked together. Never ask the user to confirm a fact they already stated, and check what a file, tool or search can answer instead of asking. Stop asking when the remaining choices would not change the outcome.

Record the goal, targets, actions, allowed and denied scope, outputs, invariants, acceptance criteria, evidence, and risk. Also record deliverable locations, work steps and dependencies, review policy, and durable-knowledge destinations. Require independent review for behavior, API, permission, data-processing, external-state, or complex judgment-heavy work; use direct verification for simple reversible work.

For a new document, record, web resource, or external resource, use the location and name already stated by the user. Ask only for a missing `parent` or `planned_name`; do not ask again when both are known.

Require before, action, and after evidence for external changes unless the contract records a reason and explicit exception approval. Mark critical actions; `/ready` approval does not authorize executing them.

Keep spec, work plan, and handoff in one readable contract, backed by the existing machine specification. Put long-lived knowledge only in approved shared root `docs/` destinations. Automatic index bookkeeping for approved file writes is derived maintenance, not permission for other document edits.

Before presenting, run three checks on the draft and fix what they find:

1. Guess hunt. List every statement in the draft that the user did not say and project evidence does not show. Settle each one from evidence, by asking, or by recording it as a named assumption the user can reject. For work that needs independent review, give this check to a separate reviewer with fresh context: hand over the draft and the user's own words unsummarized, without this session's reasoning. When no separate reviewer is available, do the check yourself and tell the user it was not independent.
2. Acceptance criteria. Apply the `mandela` skill to them: each criterion needs evidence that enters from outside the agent's own judgment, such as a command result, a file state or the user's decision. Replace a criterion the agent would both define and grade.
3. Cold read. Reread the contract as a reader who saw none of this conversation. That reader must be able to carry it out and tell when it is done.

Show goal, scope, outputs, work order, review policy, and acceptance criteria before the complete machine specification. List any assumptions that remain. Use `present` to tie the display to the project, session, task, revision, specification hash, and display digest, then move it to `READY` without recording approval.

Tell the user that `/go` in the same conversation approves and activates exactly this presented contract. Do not request a separate approval reply. A changed contract must be presented again.

Use the bundled `runtime/contract.js` `draft`, `amend`, and `present` commands. Retain `approve` only for compatible explicit-approval flows. Stage machine input only under ignored `.hames/state/` and include no secret values.
