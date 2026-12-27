const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { applySetup, planSetup } = require("../../src/runtime/setup.js");
const { activateContract, approveContract, createDraft } = require("../../src/runtime/contract.js");
const { findDangerousCommand } = require("../../src/hooks/command-rules.js");
const { guardCommand } = require("../../src/hooks/command-guard.js");

// Cases found by independent review of the first text-pattern version.
test("destructive commands are found inside shell wrappers, aliases, glued switches and pipes", () => {
  const dangerous = [
    'cmd /c "rd /s /q notes"',
    'cmd /c "del /s /q notes"',
    'bash -c "rm -rf notes"',
    "bash -lc 'rm -rf notes'",
    "cmd /c rd /s /q notes",
    "rd/s/q notes",
    "del/s/q *.*",
    "rmdir -Recurse -Force notes",
    "del -Recurse -Force notes",
    "ri -Recurse -Force notes",
    "Remove-Item notes -r -fo",
    "Get-ChildItem -Recurse -File | Remove-Item",
    'powershell -Command "rm -Recurse -Force notes"',
    "pwsh -c 'Remove-Item -Recurse notes'",
    "rm --recursive --force notes",
    "/bin/rm -rf notes",
    "find . -name '*.docx' -exec rm {} +",
    "find . -name '*.md' \\\n  -delete",
    "Remove-Item notes `\n  -Recurse",
    "ls *.tmp | xargs rm",
    "echo $(rm -rf build)",
    "git clean --force",
    "git clean -n && git clean -fd",
    "git clean -nd; git clean -fdx",
    "git push -fu origin main",
    "git push origin +main",
    "git checkout -- .",
    "git restore .",
    "git stash clear",
    "Format-Volume -DriveLetter D",
    "Clear-Disk -Number 1 -RemoveData",
    "mkfs.ext4 /dev/sdb1",
  ];
  for (const command of dangerous) assert.ok(findDangerousCommand(command), `should flag: ${command}`);
});

test("everyday commands that only mention or resemble deletion are left alone", () => {
  const ordinary = [
    "git rm -r --cached node_modules",
    "git rm -f old.txt",
    "npm rm -f lodash",
    "docker rm -f web",
    'git commit -m "fix: block git push --force"',
    'git log --grep="push --force"',
    'echo "run rm -rf build to clean"',
    "cat <<'EOF' > notes.md\nNever run rm -rf here.\ngit reset --hard is dangerous.\nEOF",
    "git clean -n",
    "git clean -nd",
    "git clean --dry-run -d",
    "git restore --staged .",
    "git push --follow-tags origin main",
    "git stash list",
    "rmdir /srv/empty",
    "rmdir old-empty-folder",
    "Remove-Item notes.tmp",
    "del notes.tmp",
    "node build.js 2>&1 | tee build.log",
    "scripts/run.sh --force",
  ];
  for (const command of ordinary) assert.equal(findDangerousCommand(command), null, `should allow: ${command}`);
});

test("very long command text is judged quickly", () => {
  const long = `${"git reset ".repeat(4000)}--soft HEAD`;
  const started = Date.now();
  findDangerousCommand(long);
  findDangerousCommand(`echo ${"a ".repeat(60000)}`);
  assert.ok(Date.now() - started < 2000, "command rules must stay linear");
});

test("during an approved contract, deletion is left to the scope guard and other destruction still stops", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hames-contract-"));
  applySetup(planSetup({ root, workspaces: [{ id: "default", path: ".", purpose: "Test workspace" }], projectName: "Contract", contractTracking: "untracked" }), { approved: true });
  fs.writeFileSync(path.join(root, "notes.md"), "note\n");
  const spec = {
    task_id: "command-contract",
    project: { id: "guard", root: ".", config_digest: `sha256:${"0".repeat(64)}` },
    goal: "Edit one file",
    targets: [{ id: "file", type: "file", locator: "notes.md" }],
    actions: [{ id: "edit", target: "file", kind: "update", mutation_mode: "patch", risk: "normal", required_evidence: ["diff"] }],
    scope: { allow: ["notes.md"], deny: [] },
    outputs: ["notes.md"],
    invariants: ["Stay in project"],
    acceptance_criteria: [{ id: "changed", description: "File changed", evidence_ids: ["diff"] }],
    required_evidence: [{ id: "diff", type: "file_diff", action_id: "edit", predicate: { changed: true } }],
    risk: { level: "normal", critical_actions: [] },
  };
  createDraft(root, spec, { sessionId: "ready" });
  approveContract(root, spec.task_id, { approved: true });
  activateContract(root, spec.task_id, { explicitGo: true, sessionId: "working" });

  const event = (command, sessionId) => ({ cwd: root, session_id: sessionId, tool_name: "Bash", tool_input: { command } });
  assert.equal(guardCommand(event("rm -rf build", "working")).reason, "contract_governed");
  assert.equal(guardCommand(event("git reset --hard", "working")).allowed, false);
  assert.equal(guardCommand(event("rm -rf build", "another-session")).allowed, false);
});
