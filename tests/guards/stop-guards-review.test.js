const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { applySetup, planSetup } = require("../../src/runtime/setup.js");
const { keepsKorean } = require("../../src/runtime/language.js");
const { findEvidenceClaim, reviewClaim } = require("../../src/hooks/claim-guard.js");
const { findOffLanguageLines, reviewLanguage } = require("../../src/hooks/language-guard.js");

// Regression cases from independent review of the first version of the stop hooks.

function project(replyLanguage) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hames-review-"));
  applySetup(planSetup({ root, workspaces: [{ id: "default", path: ".", purpose: "Test workspace" }], projectName: "Review", contractTracking: "untracked", replyLanguage }), { approved: true });
  return root;
}

function write(root, records) {
  const file = path.join(root, ".hames/state", `transcript-${Math.random().toString(16).slice(2)}.jsonl`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${records.map((record) => JSON.stringify(record)).join("\n")}\n`);
  return file;
}

const user = (content, extra = {}) => ({ type: "user", message: { role: "user", content }, ...extra });
const toolResult = (content = "ok") => user([{ type: "tool_result", tool_use_id: "t1", content }]);
const assistant = (text, extra = {}) => ({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] }, ...extra });

test("conversational and conditional sentences are not treated as claims", () => {
  for (const sentence of [
    "네, 문제없습니다.",
    "No problem, I'll do that.",
    "There is no need to restart the program.",
    "Make sure all tests pass before you merge.",
    "이 검사를 통과했다면 배포해도 됩니다.",
    "윈도우에서는 아직 확인하지 못했습니다.",
  ]) assert.equal(findEvidenceClaim(sentence), null, sentence);
  assert.ok(findEvidenceClaim("No problems were found in the report."));
  assert.ok(findEvidenceClaim("오류는 없습니다."));
});

test("host notes between the tool output and the answer do not hide the evidence", () => {
  const root = project();
  const answer = "There are no changes in the folder.";
  const input = (records) => ({ hook_event_name: "Stop", cwd: root, session_id: "s", last_assistant_message: answer, transcript_path: write(root, records) });

  assert.equal(reviewClaim(input([user("check"), toolResult(), user("Base directory for this skill: /x", { isMeta: true }), assistant(answer)])), null);
  assert.equal(reviewClaim(input([user("check"), toolResult(), user("<task-notification>\n<status>completed</status>\n</task-notification>"), assistant(answer)])), null);
  assert.equal(reviewClaim(input([toolResult("x".repeat(64)), assistant(answer)])), null, "a turn whose start was cut off is judged by what was read");
  assert.equal(reviewClaim(input([user("check"), assistant(answer)])).decision, "block");
});

test("a missing or unreadable transcript lets the answer stand", () => {
  const root = project();
  const base = { hook_event_name: "Stop", cwd: root, session_id: "s", last_assistant_message: "There are no changes in the folder." };
  assert.equal(reviewClaim(base), null);
  assert.equal(reviewClaim({ ...base, transcript_path: null }), null);
  assert.equal(reviewClaim({ ...base, transcript_path: path.join(root, "missing.jsonl") }), null);
});

test("Korean replies may carry titles, product names, quoted English and tables", () => {
  for (const text of [
    "## GitHub Actions Workflow 설정",
    "- Visual Studio Code\n- Google Chrome\n- Microsoft PowerPoint",
    "메일 첫 문장은 \"Dear Professor Kim, I am writing to ask about the deadline.\"로 시작합니다.",
    "| Name | Description of the item in English words |\n|---|---|",
    "~~~\nDear Professor Kim, I am writing to ask about the deadline.\n~~~\n위 내용으로 보내시면 됩니다.",
  ]) assert.equal(findOffLanguageLines([text]).length, 0, text);
  assert.equal(findOffLanguageLines(["Dear Professor Kim, I am writing to ask about the deadline."]).length, 1);
});

test("host error notices are not counted as English answers, and regional codes turn the guard on", () => {
  const root = project("ko-KR");
  assert.equal(keepsKorean(root), true);
  assert.equal(keepsKorean(project("en")), false);
  const korean = "파일을 수정했습니다.";
  const input = {
    hook_event_name: "Stop", cwd: root, session_id: `err-${Math.random()}`, last_assistant_message: korean,
    transcript_path: write(root, [user("고쳐 줘"), assistant("API Error: 529 the service is overloaded, please try again later", { isApiErrorMessage: true }), assistant(korean)]),
  };
  assert.equal(reviewLanguage(input), null);
});

test("when the retry count cannot be saved the language guard does not block", () => {
  const root = project("ko");
  const english = "I have updated the file and verified that everything works as expected.";
  // No session, conversation, transcript or folder identity means there is nowhere to keep a count.
  const input = { hook_event_name: "Stop", last_assistant_message: english };
  assert.equal(reviewLanguage({ ...input, cwd: undefined }), null);
  const blocked = reviewLanguage({ ...input, cwd: root, session_id: `ok-${Math.random()}` });
  assert.equal(blocked.decision, "block");
});
