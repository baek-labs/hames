const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { spawnSync } = require("node:child_process");

const { applySetup, planSetup } = require("../../src/runtime/setup.js");
const { replyLanguage } = require("../../src/runtime/language.js");
const { findEvidenceClaim, reviewClaim } = require("../../src/hooks/claim-guard.js");
const { findOffLanguageLines, reviewLanguage } = require("../../src/hooks/language-guard.js");
const { languageReminder } = require("../../src/hooks/language-reminder.js");

const HOOKS = path.resolve(__dirname, "../../src/hooks");

function project(replyLanguageChoice) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hames-stop-"));
  applySetup(planSetup({ root, workspaces: [{ id: "default", path: ".", purpose: "Test workspace" }], projectName: "Stop test", contractTracking: "untracked", replyLanguage: replyLanguageChoice }), { approved: true });
  return root;
}

// One Claude Code style transcript: a real user message, then optional tool evidence, then the answer.
function transcript(root, { evidence, answer, user = "check the folder" }) {
  const lines = [{ type: "user", message: { role: "user", content: user } }];
  if (evidence) {
    lines.push({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "git status" } }] } });
    lines.push({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "nothing to commit" }] } });
  }
  lines.push({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: answer }] } });
  const file = path.join(root, ".hames/state", `transcript-${lines.length}-${Date.now()}.jsonl`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`);
  return file;
}

test("claim guard finds unsupported absence and result claims in English and Korean", () => {
  assert.ok(findEvidenceClaim("There are no errors in the report."));
  assert.ok(findEvidenceClaim("All tests passed."));
  assert.ok(findEvidenceClaim("The working tree is clean."));
  assert.ok(findEvidenceClaim("변경 사항은 없습니다."));
  assert.ok(findEvidenceClaim("테스트는 모두 통과했습니다."));
  assert.equal(findEvidenceClaim("I updated the heading and saved the file."), null);
  assert.equal(findEvidenceClaim("확인한 범위에서는 찾지 못했습니다."), null);
  assert.equal(findEvidenceClaim("This was not verified."), null);
  assert.equal(findEvidenceClaim("Example: there are no errors."), null);
  assert.equal(findEvidenceClaim("```\nno changes\n```\nI ran the command above."), null);
});

test("claim guard asks once for evidence, and accepts a turn that already has tool output", () => {
  const root = project();
  const answer = "There are no changes in the folder.";
  const bare = reviewClaim({ hook_event_name: "Stop", cwd: root, session_id: "s1", last_assistant_message: answer, transcript_path: transcript(root, { answer }) });
  assert.equal(bare.decision, "block");
  assert.match(bare.reason, /evidence/i);

  const evidenced = reviewClaim({ hook_event_name: "Stop", cwd: root, session_id: "s1", last_assistant_message: answer, transcript_path: transcript(root, { answer, evidence: true }) });
  assert.equal(evidenced, null);

  const retry = reviewClaim({ hook_event_name: "Stop", cwd: root, session_id: "s1", stop_hook_active: true, last_assistant_message: answer, transcript_path: transcript(root, { answer }) });
  assert.equal(retry, null);
});

test("claim guard stays out of folders without Hames", () => {
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), "hames-plain-"));
  assert.equal(reviewClaim({ hook_event_name: "Stop", cwd: plain, last_assistant_message: "There are no changes." }), null);
});

test("setup records the reply language as an extension and keeps it on later setup runs", () => {
  const root = project("ko");
  assert.equal(replyLanguage(root), "ko");
  assert.equal(replyLanguage(path.join(root, ".hames")), "ko");
  const again = planSetup({ root, workspaces: [{ id: "default", path: ".", purpose: "Changed purpose" }], projectName: "Renamed", contractTracking: "untracked" });
  applySetup(again, { approved: true });
  assert.equal(replyLanguage(root), "ko");
  assert.equal(replyLanguage(project()), null);
  assert.throws(() => planSetup({ root: fs.mkdtempSync(path.join(os.tmpdir(), "hames-lang-")), workspaces: [{ id: "default", path: ".", purpose: "x" }], contractTracking: "untracked", replyLanguage: "Korean please" }), /replyLanguage/);
});

test("language guard flags English sentences but not code, paths, quotes or short terms", () => {
  assert.equal(findOffLanguageLines(["파일을 수정했습니다. `npm test`를 실행했고 README.md를 고쳤습니다."]).length, 0);
  assert.equal(findOffLanguageLines(["```\nThis is a long English code comment inside a block\n```\n결과를 정리했습니다."]).length, 0);
  assert.equal(findOffLanguageLines(["> The quoted original sentence stays in English as written.\n원문을 인용했습니다."]).length, 0);
  assert.equal(findOffLanguageLines(["I have updated the file and verified that everything works as expected."]).length, 1);
  assert.equal(findOffLanguageLines(["Claude Code와 Codex에서 씁니다."]).length, 0);
});

test("language guard runs only where the project chose Korean, and gives up after repeated retries", () => {
  const english = "I have updated the file and verified that everything works as expected.";
  const korean = project("ko");
  const input = { hook_event_name: "Stop", cwd: korean, session_id: `lang-${Date.now()}`, last_assistant_message: english, transcript_path: transcript(korean, { answer: english, user: "파일을 고쳐 줘" }) };
  const first = reviewLanguage(input);
  assert.equal(first.decision, "block");
  assert.match(first.reason, /한국어/);
  assert.equal(reviewLanguage({ ...input, stop_hook_active: true }).decision, "block");
  assert.equal(reviewLanguage({ ...input, stop_hook_active: true }).decision, "block");
  assert.equal(reviewLanguage({ ...input, stop_hook_active: true }), null);

  const fixed = "파일을 수정했고 정상 동작을 확인했습니다.";
  assert.equal(reviewLanguage({ ...input, session_id: "lang-fixed", last_assistant_message: fixed, transcript_path: transcript(korean, { answer: fixed, user: "파일을 고쳐 줘" }) }), null);

  const neutral = project();
  assert.equal(reviewLanguage({ hook_event_name: "Stop", cwd: neutral, session_id: "lang-neutral", last_assistant_message: english, transcript_path: transcript(neutral, { answer: english }) }), null);
  assert.equal(languageReminder({ cwd: neutral }), null);
  assert.match(languageReminder({ cwd: korean }).hookSpecificOutput.additionalContext, /한국어/);
});

test("stop hook processes print a block decision or stay silent", () => {
  const root = project("ko");
  const english = "There are no problems and everything is finished as requested.";
  const input = JSON.stringify({ hook_event_name: "Stop", cwd: root, session_id: `proc-${Date.now()}`, last_assistant_message: english, transcript_path: transcript(root, { answer: english }) });
  for (const name of ["claim-guard.js", "language-guard.js"]) {
    const run = spawnSync(process.execPath, [path.join(HOOKS, name)], { input, encoding: "utf8" });
    assert.equal(run.status, 0, name);
    assert.equal(JSON.parse(run.stdout).decision, "block", name);
  }
  const bad = spawnSync(process.execPath, [path.join(HOOKS, "claim-guard.js")], { input: "not json", encoding: "utf8" });
  assert.equal(bad.status, 0);
  assert.equal(bad.stdout.trim(), "");
  const reminder = spawnSync(process.execPath, [path.join(HOOKS, "language-reminder.js")], { input: JSON.stringify({ hook_event_name: "PostToolUse", cwd: root }), encoding: "utf8" });
  assert.equal(JSON.parse(reminder.stdout).hookSpecificOutput.hookEventName, "PostToolUse");
});
