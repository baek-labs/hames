"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { parseConfig } = require("./config.js");

const LANGUAGE_TAG = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

function validLanguage(value) {
  return typeof value === "string" && LANGUAGE_TAG.test(value);
}

// The reply language a project chose in setup, stored as `extensions.language.reply`
// in the nearest `.hames/config.yaml`. Null when nothing was chosen or the file is unreadable.
function replyLanguage(start) {
  let current = path.resolve(start || process.cwd());
  while (true) {
    const file = path.join(current, ".hames/config.yaml");
    if (fs.existsSync(file)) {
      try {
        const value = parseConfig(fs.readFileSync(file, "utf8")).extensions?.language?.reply;
        return validLanguage(value) ? value : null;
      } catch { return null; }
    }
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

// True when the project asked for Korean replies (`ko`, `ko-KR`, ...).
function keepsKorean(start) {
  return /^ko(?:-|$)/i.test(replyLanguage(start) || "");
}

module.exports = { keepsKorean, replyLanguage, validLanguage };
