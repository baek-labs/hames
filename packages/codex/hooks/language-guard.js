#!/usr/bin/env node
"use strict";

// Stop hook for projects whose setup chose Korean as the reply language
// (`extensions.language.reply: "ko"`). It checks the text shown to the user in the current
// turn and asks for Korean when whole lines are English. Code, paths, links and quotations
// are left as written. Projects without that choice are never checked.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { keepsKorean } = require("../runtime/language.js");
const { blockPayload, captureResponse, contentText, isHostNote, isSyntheticPrompt, loopAlreadyActive, readEventAsync, responseText, stateKey, transcriptTail } = require("./stop-hook-host.js");

const MIN_LATIN = 20;  // shorter runs of Latin letters are treated as terms
const MIN_WORDS = 5;   // fewer words are a name, a title or a list item, not a sentence
const MAX_RETRIES = 3;
const RETRY_STATE_DIR = path.join(os.tmpdir(), "hames-language-guard");

// Assistant text of the current turn: everything after the user's last real message.
function turnAssistantTexts(transcriptPath) {
  const records = transcriptTail(transcriptPath);
  const texts = [];
  for (let index = records.length - 1; index >= 0; index -= 1) {
    const record = records[index];
    if (record?.type === "api-request-blob") continue;
    const payload = record?.payload;
    if (record?.type === "response_item" && payload?.type === "message") {
      const text = contentText(payload.content);
      if (payload.role === "user" && text.trim() && !isSyntheticPrompt(text)) break;
      if (payload.role === "assistant" && text.trim()) texts.push(text);
      continue;
    }
    const role = record?.message?.role || record?.type;
    const content = record?.message?.content;
    if (role === "user") {
      const blocks = Array.isArray(content) ? content : [];
      const toolResult = blocks.some((block) => block?.type === "tool_result");
      const text = typeof content === "string" ? content : contentText(blocks);
      if (!toolResult && !isHostNote(record) && text.trim() && !isSyntheticPrompt(text)) break;
      continue;
    }
    if (role === "assistant") {
      // A host-written error notice ("API Error: ...") is not the agent's answer.
      if (record?.isApiErrorMessage === true) continue;
      const text = contentText(content);
      if (text.trim()) texts.push(text);
    }
  }
  return texts.reverse();
}

function stripAllowed(text) {
  return String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/~~~[\s\S]*?~~~/g, " ")
    .replace(/"[^"\n]*"|“[^”\n]*”/g, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\]\([^)]*\)/g, "]")
    .replace(/(?:~|\.{0,2})?[\\/]?(?:[\w.@-]+[\\/])+[\w.@-]*/g, " ")
    .replace(/\b[\w-]+\.(?:md|js|py|ps1|json|toml|sh|ts|yaml|yml|html|txt|docx|xlsx|pptx|pdf)\b/g, " ");
}

function findOffLanguageLines(texts) {
  const hits = [];
  for (const text of texts) {
    for (const raw of stripAllowed(text).split("\n")) {
      const line = raw.trim();
      if (!line || line.startsWith(">") || line.startsWith("|")) continue;
      // Only a line with no Korean at all, long enough to be a sentence, counts as English.
      if (/[가-힣]/.test(line)) continue;
      const latin = (line.match(/[A-Za-z]/g) || []).length;
      const words = (line.match(/[A-Za-z][A-Za-z'’-]*/g) || []).length;
      if (latin >= MIN_LATIN && words >= MIN_WORDS) hits.push(line.slice(0, 80));
    }
  }
  return hits;
}

function retryFile(input) {
  const id = [input.session_id, input.conversation_id, input.transcript_path, input.cwd]
    .find((value) => typeof value === "string" && value.trim());
  return id ? path.join(RETRY_STATE_DIR, `${stateKey(id)}.json`) : null;
}

function readRetries(file) {
  if (!file) return 0;
  try { return Number(JSON.parse(fs.readFileSync(file, "utf8")).count) || 0; } catch { return 0; }
}

// Returns false when the count could not be saved; the guard then lets the answer stand,
// because without a count it could not tell when to stop asking.
function writeRetries(file, count) {
  if (!file) return false;
  try {
    fs.mkdirSync(RETRY_STATE_DIR, { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, JSON.stringify({ count }), { mode: 0o600 });
    return true;
  } catch { return false; }
}

// Returns the retry request for the host, or null to let the answer stand.
// A retried answer is checked again, up to MAX_RETRIES requests in one flow.
function reviewLanguage(input) {
  if (!input || typeof input !== "object" || captureResponse(input)) return null;
  if (!keepsKorean(input.cwd)) return null;

  const file = retryFile(input);
  const retrying = loopAlreadyActive(input);
  const retries = retrying ? readRetries(file) : 0;
  if (retrying && retries >= MAX_RETRIES) {
    writeRetries(file, 0);
    return null;
  }

  // First stop: the whole turn. Retry stop: only the answer just written.
  const last = responseText(input);
  let texts;
  if (retrying) texts = last ? [last] : turnAssistantTexts(input.transcript_path).slice(-1);
  else {
    texts = turnAssistantTexts(input.transcript_path);
    if (last && !texts.includes(last)) texts.push(last);
  }
  const hits = findOffLanguageLines(texts);
  if (!hits.length) {
    writeRetries(file, 0);
    return null;
  }
  if (!writeRetries(file, retries + 1)) return null;

  const sample = hits.slice(0, 3).map((hit) => `- "${hit}"`).join("\n");
  return blockPayload(input,
    `이 폴더는 응답 언어를 한국어로 정해 두었습니다. 이번 턴에 사용자에게 보인 글 중 영어로 쓴 문장이 ${hits.length}줄 있습니다.\n${sample}\n`
      + "최종 답변이 영어였다면 그 답변 전체를 한국어로 다시 제시하십시오. 도구 호출 사이의 설명만 영어였다면 그 내용을 한국어로 짧게 덧붙이십시오. "
      + "명령, 경로, 코드, 원문 인용, 고유명사만 원문으로 둡니다. 사용자가 영어로 된 글(이메일, 과제, 번역 등)을 요청한 경우에는 그 글을 코드 블록 안에 그대로 두고 설명만 한국어로 씁니다. 사과만 단독으로 출력하지 말고, 원래 작업에 남은 단계가 있으면 이어서 진행하십시오.");
}

if (require.main === module) {
  readEventAsync().then((event) => {
    let result = null;
    try { result = reviewLanguage(event); } catch { result = null; }
    if (result) console.log(JSON.stringify(result));
  });
}

module.exports = { findOffLanguageLines, reviewLanguage, turnAssistantTexts };
