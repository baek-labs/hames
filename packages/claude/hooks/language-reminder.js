#!/usr/bin/env node
"use strict";

// PostToolUse hook for projects whose setup chose Korean as the reply language.
// After each tool result it reminds the agent to keep writing in Korean, because English
// tool output tends to pull the next explanation into English. It never blocks a tool.

const { keepsKorean } = require("../runtime/language.js");
const { readEventAsync } = require("./stop-hook-host.js");

const REMINDER = "이 폴더는 응답 언어를 한국어로 정해 두었습니다. 지금부터 쓰는 설명, 질문, 보고는 모두 한국어로 씁니다. "
  + "방금 읽은 도구 결과가 영어여도 같습니다. 명령, 경로, 코드, 원문 인용, 고유명사만 원문으로 둡니다.";

function languageReminder(input) {
  if (!input || typeof input !== "object" || !keepsKorean(input.cwd)) return null;
  return { hookSpecificOutput: { hookEventName: input.hook_event_name || "PostToolUse", additionalContext: REMINDER } };
}

if (require.main === module) {
  readEventAsync().then((event) => {
    let result = null;
    try { result = languageReminder(event); } catch { result = null; }
    if (result) console.log(JSON.stringify(result));
  });
}

module.exports = { languageReminder };
