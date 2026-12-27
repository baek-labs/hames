const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { spawnSync } = require("node:child_process");

const { applySetup, planSetup } = require("../../src/runtime/setup.js");
const { findDangerousCommand, guardCommand, APPROVAL_MARKER } = require("../../src/hooks/command-guard.js");

const HOOK = path.resolve(__dirname, "../../src/hooks/command-guard.js");

function project() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hames-command-"));
  applySetup(planSetup({ root, workspaces: [{ id: "default", path: ".", purpose: "Test workspace" }], projectName: "Command test", contractTracking: "untracked" }), { approved: true });
  return root;
}

test("command guard recognizes destructive POSIX, Windows, PowerShell and Git commands", () => {
  const dangerous = [
    "rm -rf build",
    "cd work && rm -fr ./notes",
    "sudo rm -r /var/data",
    "find . -name '*.md' -delete",
    "rmdir /s /q C:\\work\\notes",
    "rd /s notes",
    "del /s /q *.docx",
    "Remove-Item -Recurse -Force .\\notes",
    "Remove-Item notes -Force",
    "format D:",
    "git reset --hard HEAD~1",
    "git -C repo clean -fd",
    "git push --force origin main",
    "git push -f",
    "git push --force-with-lease",
  ];
  for (const command of dangerous) assert.ok(findDangerousCommand(command), `should flag: ${command}`);
});

test("command guard leaves ordinary commands alone", () => {
  const ordinary = [
    "ls -la",
    "rm notes.tmp",
    "git status --short",
    "git push origin main",
    "git clean -n",
    "git reset HEAD notes.md",
    "node --test",
    "npm run format",
    "Get-ChildItem -Recurse -Force",
    "mkdir -p reports/final",
    "grep -rf patterns.txt src",
  ];
  for (const command of ordinary) assert.equal(findDangerousCommand(command), null, `should allow: ${command}`);
});

test("command guard blocks inside a configured project until the user approval marker is present", () => {
  const root = project();
  const blocked = guardCommand({ cwd: root, tool_name: "Bash", tool_input: { command: "rm -rf reports" } });
  assert.equal(blocked.allowed, false);
  assert.match(blocked.reason, /approval/i);
  assert.match(blocked.reason, new RegExp(APPROVAL_MARKER));

  const approved = guardCommand({ cwd: root, tool_name: "Bash", tool_input: { command: `rm -rf reports  # ${APPROVAL_MARKER}` } });
  assert.equal(approved.allowed, true);

  const argv = guardCommand({ cwd: root, tool_name: "shell", tool_input: { command: ["bash", "-lc", "git reset --hard"] } });
  assert.equal(argv.allowed, false);
});

test("command guard stays out of folders without Hames and ignores patch bodies", () => {
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), "hames-plain-"));
  assert.equal(guardCommand({ cwd: plain, tool_name: "Bash", tool_input: { command: "rm -rf reports" } }).allowed, true);

  const root = project();
  const patch = "*** Begin Patch\n*** Update File: notes.md\n@@\n-old\n+run rm -rf build to clean\n*** End Patch\n";
  assert.equal(guardCommand({ cwd: root, tool_name: "apply_patch", tool_input: { command: patch } }).allowed, true);
  assert.equal(guardCommand({ cwd: root, tool_name: "Read", tool_input: { file_path: "notes.md" } }).allowed, true);
});

test("command guard hook process emits a PreToolUse denial", () => {
  const root = project();
  const run = spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ cwd: root, tool_name: "Bash", tool_input: { command: "git clean -fdx" } }), encoding: "utf8" });
  assert.equal(run.status, 0);
  const output = JSON.parse(run.stdout);
  assert.equal(output.hookSpecificOutput.hookEventName, "PreToolUse");
  assert.equal(output.hookSpecificOutput.permissionDecision, "deny");

  const quiet = spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ cwd: root, tool_name: "Bash", tool_input: { command: "git status" } }), encoding: "utf8" });
  assert.equal(quiet.stdout.trim(), "");
});
