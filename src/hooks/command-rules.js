"use strict";

// Decides whether shell command text can destroy work beyond recovery.
// The text is cut into command segments and each segment is read as words, so a harmless
// preview in one segment never excuses a deletion in the next, and time stays linear.
// It reads text only: a command inside a script file or built from variables is not seen.

const MAX_LENGTH = 100_000;
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh", "cmd", "powershell", "pwsh"]);
const SHELL_COMMAND_FLAGS = /^(?:-[a-z]*c|\/c|\/k|-command|-encodedcommand)$/i;
const PREFIXES = new Set(["sudo", "doas", "command", "env", "time", "nohup", "exec", "builtin", "start-process", "call"]);
const DELETERS = new Set(["rm", "rmdir", "rd", "del", "erase", "ri", "remove-item", "unlink"]);
const POWERSHELL_BULK = /^-(?:r|rec[a-z]*|f|fo[a-z]*)$/i;

function commandName(word) {
  return String(word || "").replace(/^.*[\\/]/, "").replace(/\.(?:exe|com|cmd|bat)$/i, "").toLowerCase();
}

// Heredoc bodies and quoted text are data, except the quoted command handed to a shell.
function prepare(command) {
  let text = String(command || "").slice(0, MAX_LENGTH);
  text = text.replace(/\\\r?\n/g, " ").replace(/`\r?\n/g, " ");
  text = text.replace(/<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)/g, " ");
  for (let pass = 0; pass < 3; pass += 1) {
    text = text.replace(/((?:^|[\s;&|(])(?:[^\s;&|"']*[\\/])?(?:bash|sh|zsh|dash|ksh|cmd|powershell|pwsh)(?:\.exe)?\b[^\n;&|"']*?\s(?:-[A-Za-z]*c|\/[cCkK]|-[Cc]ommand)\s+)(["'])([\s\S]*?)\2/g,
      (_, head, __, inner) => `${head} ; ${inner} ; `);
  }
  text = text.replace(/"(?:[^"\\\n]|\\.)*"|'[^'\n]*'/g, " QUOTED ");
  return text.replace(/\$\(|[`()]/g, " ; ");
}

function segments(text) {
  const output = [];
  let piped = false;
  for (const part of text.split(/(\|\||&&|[;&|\n])/)) {
    if (part === "|") { piped = true; continue; }
    if (/^(?:\|\||&&|[;&\n])$/.test(part)) { piped = false; continue; }
    const words = part.trim().split(/\s+/).filter(Boolean);
    if (words.length) output.push({ words, piped });
    piped = false;
  }
  return output;
}

function gitRule(args) {
  let index = 0;
  while (index < args.length && args[index].startsWith("-")) index += /^(?:-C|-c|--git-dir|--work-tree|--namespace)$/.test(args[index]) ? 2 : 1;
  const sub = (args[index] || "").toLowerCase();
  const rest = args.slice(index + 1);
  if (sub === "reset" && rest.includes("--hard")) return "discarding local changes (git reset --hard)";
  if (sub === "clean" && !rest.some((arg) => arg === "--dry-run" || /^-[A-Za-z]*n[A-Za-z]*$/.test(arg))) return "deleting untracked files (git clean)";
  if (sub === "push" && rest.some((arg) => /^--force(?:-with-lease|-if-includes)?(?:=|$)/.test(arg) || /^-[A-Za-z]*f[A-Za-z]*$/.test(arg) || /^\+\S/.test(arg))) return "forced push (git push --force)";
  if ((sub === "checkout" || sub === "restore") && rest.some((arg) => arg === "." || arg === ":/") && !rest.includes("--staged")) return `discarding local changes (git ${sub} .)`;
  if (sub === "stash" && /^(?:clear|drop)$/.test(rest[0] || "")) return "deleting stashed changes (git stash)";
  return null;
}

function wordsRule(words, piped) {
  let index = 0;
  while (index < words.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[index]) || PREFIXES.has(commandName(words[index])))) index += 1;
  if (index >= words.length) return null;
  // cmd.exe accepts switches glued to the command: `rd/s/q notes`, `del/s *.*`.
  const glued = words[index].match(/^([A-Za-z-]+)(\/[A-Za-z].*)$/);
  const name = commandName(glued ? glued[1] : words[index]);
  const args = [...(glued ? glued[2].match(/\/[A-Za-z]+/g) || [] : []), ...words.slice(index + 1)];

  if (SHELLS.has(name)) {
    const at = args.findIndex((arg) => SHELL_COMMAND_FLAGS.test(arg));
    return at >= 0 ? wordsRule(args.slice(at + 1), false) : null;
  }
  if (name === "git") return gitRule(args);
  if (name === "xargs") return args.some((arg) => DELETERS.has(commandName(arg))) ? "bulk deletion (xargs)" : null;
  if (name === "find") {
    if (args.includes("-delete")) return "bulk deletion (find -delete)";
    const exec = args.findIndex((arg) => /^-(?:exec|execdir|ok|okdir)$/.test(arg));
    return exec >= 0 && DELETERS.has(commandName(args[exec + 1])) ? "bulk deletion (find -exec)" : null;
  }
  if (DELETERS.has(name)) {
    if (piped) return `piped bulk deletion (${name})`;
    const bulk = args.some((arg) => POWERSHELL_BULK.test(arg) || /^--(?:recursive|force)$/.test(arg)
      || (name === "rm" && /^-[A-Za-z]*[rRf][A-Za-z]*$/.test(arg))
      || (name !== "rm" && /^\/[sqf]$/i.test(arg)));
    return bulk ? `recursive or forced deletion (${name})` : null;
  }
  if (name === "format" && args.some((arg) => /^[A-Za-z]:$/.test(arg))) return "disk formatting";
  if (/^mkfs(?:\.|$)/.test(name) || name === "format-volume" || name === "clear-disk") return "disk formatting";
  if (name === "dd" && args.some((arg) => /^of=\/dev\//.test(arg))) return "raw disk write (dd)";
  return null;
}

// Returns a short description of the destructive action, or null for an ordinary command.
function findDangerousCommand(command) {
  for (const { words, piped } of segments(prepare(command))) {
    const label = wordsRule(words, piped);
    if (label) return label;
  }
  return null;
}

// Deletion is a file action that an approved task contract already governs; the rest is not.
function isDeletion(label) {
  return /deletion/.test(label || "");
}

module.exports = { findDangerousCommand, isDeletion };
