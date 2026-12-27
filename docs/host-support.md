# Host support

Codex and Claude Code receive the same six skills and shared runtime in generated packages. Host manifest locations differ. Node.js must be available to execute the bundled hooks; ordinary Hames work needs no Git.

Use a fresh session after installing or updating a package. The startup hook can invite first-use setup; if hooks are unavailable or untrusted, `/setup` starts the same conversation explicitly. Do not treat manifest discovery as proof that hooks ran.

- Codex: `.codex-plugin/plugin.json`, `skills/`, and `hooks/hooks.json`. The host reports apply_patch arguments in `tool_input.command` and post-tool output in `tool_response`. Plugin hook trust belongs to the host.
- Claude Code: `.claude-plugin/plugin.json`, `skills/`, and `hooks/hooks.json`. `--plugin-dir` can load the package for a test session without installing it globally.

[Official Codex hook reference](https://learn.chatgpt.com/docs/hooks) describes tool coverage and trust separately. Hames diagnostics report wiring, local observations and unverified trust independently. Neither shell nor unstructured UI enforcement is a complete security sandbox.

## Windows and macOS

The runtime and hooks are plain Node.js with no shell scripts, and project paths are stored with forward slashes on every system. Install Git and Node.js and make sure `git` and `node` run in a new terminal before installing the plugin: the hosts fetch the marketplace with Git, and every hook runs with Node.js. On Windows, install Git for Windows and reopen the terminal after installing Node.js so the hooks can find it; a host that cannot start `node` may refuse tool calls until it can. Write workspace paths with forward slashes (`reports/2026`) in setup on Windows too. File permission bits used for local state have no effect on Windows. Managed blocks are written with LF line endings; how a file converted to CRLF by another tool behaves on the next managed update has not been tested.

Windows has been reviewed in code only. No Windows installation or hook run has been observed yet.

Other hosts are not officially supported. Actual tested versions, operating system, result artifacts and any blocked checks are recorded in [verification](verification.md). Do not infer Windows or Linux validation from portable path code alone.
