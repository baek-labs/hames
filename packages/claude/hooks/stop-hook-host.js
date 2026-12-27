"use strict";

// Host differences for end-of-answer hooks, kept in one place.
//   answer text: `last_assistant_message` (Claude Code, Codex), `prompt_response`, `text`
//   retry marker: `stop_hook_active`, or `loop_count` on a lowercase `stop` event
//   retry request: `Stop`/`SubagentStop` take decision "block"; other shapes are best-effort

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const STATE_DIR = path.join(os.tmpdir(), "hames-stop-hook-text");
const CAPTURE_EVENTS = ["afterAgentResponse", "PostInvocation"];
const MAX_TRANSCRIPT_TAIL_BYTES = 4 * 1024 * 1024;

function directText(input) {
  return [input?.last_assistant_message, input?.prompt_response, input?.text]
    .find((value) => typeof value === "string" && value.trim()) || "";
}

function identifiers(input = {}) {
  const pairs = [
    ["turn", input.turn_id],
    ["session", input.session_id],
    ["conversation", input.conversation_id],
    ["generation", input.generation_id],
    ["transcript", input.transcript_path],
  ].filter(([, value]) => typeof value === "string" && value.trim());
  if (!pairs.length && input.cwd) pairs.push(["cwd", path.resolve(input.cwd)]);
  return pairs.map(([kind, value]) => `${kind}:${value}`);
}

function stateKey(identifier) {
  return crypto.createHash("sha256").update(identifier).digest("hex").slice(0, 32);
}

// Some hosts report the answer on a separate event. Store it and return true so the caller passes.
function captureResponse(input) {
  if (!CAPTURE_EVENTS.includes(input?.hook_event_name)) return false;
  const text = directText(input);
  if (!text) return true;
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
    for (const id of identifiers(input)) {
      const destination = path.join(STATE_DIR, `${stateKey(id)}.txt`);
      const temporary = `${destination}.${process.pid}.tmp`;
      fs.writeFileSync(temporary, text, { encoding: "utf8", mode: 0o600 });
      fs.renameSync(temporary, destination);
    }
  } catch { /* a failed save only means the later check is skipped */ }
  return true;
}

function responseText(input) {
  const direct = directText(input);
  if (direct) return direct;
  for (const id of identifiers(input)) {
    try {
      const text = fs.readFileSync(path.join(STATE_DIR, `${stateKey(id)}.txt`), "utf8");
      if (text.trim()) return text;
    } catch { /* try the next identifier */ }
  }
  return "";
}

function loopAlreadyActive(input) {
  return input?.stop_hook_active === true
    || (input?.hook_event_name === "stop" && Number(input.loop_count || 0) > 0);
}

function blockPayload(input, feedback) {
  const event = input?.hook_event_name || "";
  if (event === "stop") return { followup_message: feedback };
  if (event === "AfterAgent") return { decision: "deny", reason: feedback };
  if (event === "Stop" || event === "SubagentStop" || event === "") return { decision: "block", reason: feedback };
  return { decision: "block", reason: feedback, followup_message: feedback };
}

// The last part of a transcript as parsed JSON lines, oldest first. Unreadable input gives [].
function transcriptTail(transcriptPath) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return [];
  let descriptor;
  try {
    const size = fs.statSync(transcriptPath).size;
    const length = Math.min(size, MAX_TRANSCRIPT_TAIL_BYTES);
    const buffer = Buffer.allocUnsafe(length);
    descriptor = fs.openSync(transcriptPath, "r");
    const read = fs.readSync(descriptor, buffer, 0, length, size - length);
    let text = buffer.subarray(0, read).toString("utf8");
    if (size > length) text = text.slice(text.indexOf("\n") + 1);
    const records = [];
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try { records.push(JSON.parse(line.replace(/^\uFEFF/, ""))); } catch { /* skip a cut or foreign line */ }
    }
    return records;
  } catch {
    return [];
  } finally {
    if (descriptor !== undefined) { try { fs.closeSync(descriptor); } catch { /* nothing to release */ } }
  }
}

function contentText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((block) => block && typeof block === "object" && typeof block.text === "string")
    .map((block) => block.text)
    .join("\n");
}

// Hook feedback and host reminders arrive as user messages; they do not start a new user turn.
function isSyntheticPrompt(text) {
  if (/<hook_prompt\s+hook_run_id=/.test(text || "")) return true;
  const rest = String(text || "").replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim();
  return !rest || /^(?:Stop hook feedback|\[Request interrupted|<task-notification>|<local-command-)/.test(rest);
}

// A record the host wrote on the user's side that is not something the user typed.
function isHostNote(record) {
  return record?.isMeta === true || record?.isCompactSummary === true;
}

function readEventAsync() {
  return new Promise((resolve) => {
    let input = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => { input += chunk; });
    process.stdin.on("end", () => {
      try {
        const value = JSON.parse(input.replace(/^\uFEFF/, "").trim() || "{}");
        resolve(value && typeof value === "object" ? value : null);
      } catch { resolve(null); }
    });
    process.stdin.on("error", () => resolve(null));
  });
}

module.exports = { blockPayload, captureResponse, contentText, isHostNote, isSyntheticPrompt, loopAlreadyActive, readEventAsync, responseText, stateKey, transcriptTail };
