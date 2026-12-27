#!/usr/bin/env node
"use strict";

// PreToolUse hook. Inside a configured project it stops shell commands that can destroy work
// beyond recovery and tells the agent to get the user's approval first. The approval marker is
// text the agent adds, so this is a safety net against accidents and haste, not an enforced
// permission prompt. The rules live in command-rules.js.

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { findProjectRoot } = require("./scope-guard.js");
const { findDangerousCommand, isDeletion } = require("./command-rules.js");

const APPROVAL_MARKER = "HAMES:USER-APPROVED";

// Shell tools pass the command as text or as an argument list. A patch body is file content.
function commandText(event) {
  const command = event?.tool_input?.command;
  const text = Array.isArray(command) ? command.join(" ") : command;
  if (typeof text !== "string" || !text.trim()) return null;
  if (/apply_patch/i.test(String(event.tool_name || "")) || /^\s*\*\*\* Begin Patch/.test(text)) return null;
  return text;
}

// A session that is executing an approved task contract has a pointer file; the scope guard
// then checks deletions against that contract, including its own execution-time confirmation.
function contractGoverned(root, sessionId) {
  if (typeof sessionId !== "string" || !sessionId) return false;
  const name = crypto.createHash("sha256").update(sessionId).digest("hex");
  return fs.existsSync(path.join(root, ".hames/state/sessions", `${name}.json`));
}

function guardCommand(event) {
  const command = commandText(event);
  const root = command ? findProjectRoot(event.cwd) : null;
  if (!root) return { allowed: true, reason: "not_applicable" };
  const label = findDangerousCommand(command);
  if (!label) return { allowed: true, reason: "ordinary_command" };
  if (isDeletion(label) && contractGoverned(root, event.session_id)) return { allowed: true, reason: "contract_governed" };
  if (command.includes(APPROVAL_MARKER)) return { allowed: true, reason: "user_approved" };
  return {
    allowed: false,
    reason: `Hames command guard: ${label}. This can destroy work that cannot be recovered. Show the user the exact command and what it removes or rewrites, and ask for approval of that command. Only after the user approves it in this conversation, run the same command again with the comment "# ${APPROVAL_MARKER}" at the end (in cmd.exe use "& rem ${APPROVAL_MARKER}"). If the user's current request already names this action and target, that is the approval. Never add the marker on your own judgment.`,
  };
}

function readStdin() {
  return new Promise((resolve, reject) => {
    let input = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => { input += chunk; });
    process.stdin.on("end", () => {
      try { resolve(JSON.parse(input || "{}")); } catch (error) { reject(error); }
    });
    process.stdin.on("error", reject);
  });
}

if (require.main === module) {
  // A hook that cannot read its input stays silent: this guard must never break ordinary work.
  readStdin().then((event) => {
    const result = guardCommand(event);
    if (!result.allowed) {
      console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: result.reason } }));
    }
  }).catch(() => {});
}

module.exports = { APPROVAL_MARKER, findDangerousCommand, guardCommand };
