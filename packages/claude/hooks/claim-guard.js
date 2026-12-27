#!/usr/bin/env node
"use strict";

// Stop hook. When an answer states that something is absent, unchanged, clean, passing or
// in sync, and the current turn shows no tool output at all, ask once for the evidence.
// It never judges whether the evidence is sufficient; that remains the agent's work.

const fs = require("node:fs");
const { findProjectRoot } = require("./scope-guard.js");
const { blockPayload, captureResponse, contentText, isHostNote, isSyntheticPrompt, loopAlreadyActive, readEventAsync, responseText, transcriptTail } = require("./stop-hook-host.js");

const FEEDBACK = "Hames claim guard: this answer states an absence, a past action, a current state or a check result, and this turn shows no tool output as evidence. Review the relevant file, search or command output once. The previous answer is still on the user's screen, so do not rewrite it: name the sentence you correct and what it becomes, then show the evidence. If nothing needs correcting, show only the evidence. If the checked scope cannot settle the question, say it was not found in the checked scope or was not verified. Do not answer with an apology alone. This is a continuation of the user's request, not a new task: finish any remaining steps after the correction. Reply in the user's language.";

const EXEMPT_CLAIMS = [
  /확인(?:한|된)\s*범위(?:에서|에서는|\s*내에서|\s*내에서는)[^.!?。！？\n]{0,40}(?:찾지|발견하지|확인하지)\s*못/u,
  /확인(?:할\s*수\s*있는|\s*가능한)\s*범위(?:에서|에서는|\s*내에서|\s*내에서는)[^.!?。！？\n]{0,40}(?:찾지|발견하지|확인하지)\s*못/u,
  /(?:검색|조회|확인)\s*결과(?:에서|에서는)[^.!?。！？\n]{0,40}(?:찾지|발견하지|확인하지)\s*못/u,
  /(?:는지|인지|여부)(?:는|가)?\s*확인되지\s*않/u,
  /(?:변경|수정|삭제|추가)할\s*(?:필요|이유)(?:가|는)?\s*없어서[^.!?。！？\n]{0,60}(?:변경|수정|삭제|추가)하지\s*않/u,
  /(?:검증|확인)하지\s*못/u,
  /통과(?:했다면|하면|해야|하는지|할\s*때|하도록|시키)/u,
  /^(?:네|예|아니요|알겠습니다)?[,\s]*문제\s*없(?:습니다|어요)$/u,
  /\bno\s+problem\b(?!s)/i,
  /\bno\s+need\b/i,
  /\b(?:if|when|once|until|before|after|unless|make\s+sure|ensure|should|must)\b[^.!?\n]{0,80}\bpass/i,
  /\bnot\s+verified\b/i,
  /\b(?:could|did|was)\s+not\s+(?:be\s+)?verif(?:y|ied)\b/i,
  /\bnot\s+found\s+(?:in|within)\s+(?:the\s+)?checked\s+scope\b/i,
];

const EVIDENCE_CLAIMS = [
  /(?:변경(?:\s*사항)?|파일|메시지|기록|이슈|문제|오류|누락|불일치|차이|충돌|항목|대상|내용|데이터|증거|흔적|미반영|이상)(?:은|는|이|가|도)?\s*(?:전혀\s*)?없(?:습니다|음|다|었습니다|었다)(?=$|[\s,.;:!?)}\]])/u,
  /(?:존재|발견|검출|확인)되지\s*않(?:습니다|음|는다|았다|았습니다)/u,
  /(?:찾|발견하)지\s*못(?:했습니다|함|했다|합니다)/u,
  /(?:변경|수정|삭제|추가)되지\s*않(?:았습니다|음|았다|습니다)/u,
  /(?:변경|수정|삭제|추가)하지\s*않(?:았습니다|음|았다)/u,
  /적(?:은|이)?\s*없(?:습니다|음|다|었습니다|었다)(?=$|[\s,.;:!?)}\]])/u,
  /비어\s*있(?:습니다|음|다)/u,
  /빈\s*(?:폴더|디렉터리|목록|결과|출력)(?:입니다|임|이다)/u,
  /깨끗(?:합니다|함)/u,
  /(?:테스트|검사|검증|빌드|린트|체크)[^.!?。！？\n]{0,30}(?:모두\s*)?통과(?:했습니다|함|했다|합니다)/u,
  /(?:결과|상태|값|목록|구성)[^.!?。！？\n]{0,30}일치(?:합니다|함|했다)/u,
  /(?:동기화|싱크)(?:가|는|은)?\s*(?:완료(?:되었습니다|됨)?|됐습니다|됨)/u,
  /\bno\s+(?:changes?|files?|messages?|records?|issues?|problems?|errors?|omissions?|mismatches?|differences?|conflicts?|items?|data|evidence|results?)\b/i,
  /\bthere\s+(?:is|are|was|were)\s+no\b/i,
  /\b(?:does|do|did)\s+not\s+exist\b/i,
  /\b(?:was|were|is|are)\s+not\s+found\b/i,
  /\bnothing\s+(?:changed|missing|found|wrong)\b/i,
  /\b(?:working\s+tree|repository|repo|status|output|result|folder|directory)\s+(?:is|was)\s+(?:clean|empty|unchanged)\b/i,
  /\b(?:tests?|checks?|build|lint|validation)\b[^.!?\n]{0,30}\b(?:all\s+)?pass(?:ed|es)?\b/i,
  /\b(?:fully\s+)?synchroni[sz]ed\b|\bin\s+sync\b/i,
];

const EXAMPLE_LINE = /^\s*(?:(?:[-*+]\s+|\d+[.)]\s+))?(?:예시|예문|example|sample)\s*[:：-]/iu;

function stripInlinePresentation(text) {
  return text
    .replace(/(`+)[^`\n]*?\1/gu, "")
    .replace(/“[^”\n]*”/gu, "")
    .replace(/"[^"\n]*"/gu, "")
    .replace(/「[^」\n]*」/gu, "")
    .replace(/『[^』\n]*』/gu, "");
}

// Code blocks, quotations and example lines show material; they are not the answer's own conclusion.
function conclusionText(message) {
  const kept = [];
  let fence = null;
  for (const line of String(message || "").split(/\r?\n/u)) {
    const marker = line.trim().match(/^(`{3,}|~{3,})/u)?.[1];
    if (marker) {
      if (!fence) fence = marker[0];
      else if (marker[0] === fence) fence = null;
      continue;
    }
    if (fence || /^\s*>/u.test(line) || EXAMPLE_LINE.test(line)) continue;
    kept.push(stripInlinePresentation(line));
  }
  return kept.join("\n");
}

function findEvidenceClaim(message) {
  for (const part of conclusionText(message).split(/[\n.!?。！？]+/)) {
    const segment = part.trim();
    if (!segment || EXEMPT_CLAIMS.some((pattern) => pattern.test(segment))) continue;
    if (EVIDENCE_CLAIMS.some((pattern) => pattern.test(segment))) return segment;
  }
  return null;
}

function hasOutput(value) {
  if (value == null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.some(hasOutput);
  if (typeof value === "object") return Object.values(value).some(hasOutput);
  return true;
}

// True when a tool returned output after the user's last real message.
function turnHasToolOutput(transcriptPath) {
  const records = transcriptTail(transcriptPath);
  let evidenced = false;
  for (let index = records.length - 1; index >= 0; index -= 1) {
    const record = records[index];
    const payload = record?.payload;
    if (record?.type === "response_item" && payload?.type === "message" && payload.role === "user") {
      const text = contentText(payload.content);
      if (text.trim() && !isSyntheticPrompt(text)) return evidenced;
      continue;
    }
    if (record?.type === "response_item"
        && /(?:function_call_output|custom_tool_call_output|tool_result)$/.test(payload?.type || "")
        && hasOutput(payload.output ?? payload.content ?? payload.result)) {
      evidenced = true;
      continue;
    }
    const role = record?.message?.role || (record?.type === "user" ? "user" : null);
    if (role !== "user" || isHostNote(record)) continue;
    const content = record?.message?.content;
    const blocks = Array.isArray(content) ? content : [];
    if (blocks.some((block) => block?.type === "tool_result" && hasOutput(block.content))) evidenced = true;
    const text = typeof content === "string" ? content : contentText(blocks);
    if (text.trim() && !isSyntheticPrompt(text)) return evidenced;
  }
  // The start of the turn lies before the part that was read: judge by what was seen.
  return evidenced;
}

// Returns the retry request for the host, or null to let the answer stand.
function reviewClaim(input) {
  if (!input || typeof input !== "object" || captureResponse(input) || loopAlreadyActive(input)) return null;
  if (!findProjectRoot(input.cwd)) return null;
  if (!findEvidenceClaim(responseText(input))) return null;
  // Without a readable transcript there is no way to tell whether evidence exists: let it stand.
  if (typeof input.transcript_path !== "string" || !fs.existsSync(input.transcript_path)) return null;
  if (turnHasToolOutput(input.transcript_path)) return null;
  return blockPayload(input, FEEDBACK);
}

if (require.main === module) {
  readEventAsync().then((event) => {
    let result = null;
    try { result = reviewClaim(event); } catch { result = null; }
    if (result) console.log(JSON.stringify(result));
  });
}

module.exports = { findEvidenceClaim, reviewClaim, turnHasToolOutput };
