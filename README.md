# pi-env-inject

[English](README.md) | [简体中文](README.zh-CN.md)

A [Pi](https://github.com/earendil-works/pi-coding-agent) extension that injects environment variables into Pi's `process.env` from the TUI without exposing their values to the LLM, the conversation transcript, or shell history.

> **Primary repository:** https://github.com/zxh126/pi-env-inject  
> **Backup mirror:** https://gitee.com/zxh126/pi-env-inject

## Features

- **Masked secret prompt**: `/env set VAR_NAME` opens a masked input box; the value is only stored in `process.env` and in memory.
- **Child process inheritance**: subsequent bash commands run by Pi inherit the injected variables automatically.
- **Output redaction**: injected values (length >= 5) are replaced with `***` in tool results and `details.fullOutputPath` files on a best-effort basis.
- **No disk persistence**: values disappear when Pi exits; nothing is written to config files or logs.
- **Composable**: exposes global hooks so other extensions (e.g. a chat bridge) can inject values into the same redaction table.
- **No external services**: no dependency on keychains, vaults, or network services.

## Commands

| Command | Description |
| --- | --- |
| `/env set VAR_NAME` | Opens a masked prompt and stores the value in `process.env` (memory only). Inline values such as `/env set VAR_NAME value` are rejected so plaintext does not enter command history. |
| `/env list` | Lists injected variable names with masks (`•`), never values. |
| `/env unset VAR_NAME` | Removes a variable injected by `/env` and restores its previous `process.env` value if it existed before injection. Variables not injected by `/env` are left untouched. Aliases: `/env rm`, `/env delete`. |

`/env set` requires TUI mode. Variable names must match `[A-Za-z_][A-Za-z0-9_]*`. Values are trimmed at both ends; empty values are rejected. Unknown subcommands and extra arguments return a usage error.

Subprocess-affecting variables are rejected with an error notification before prompting for a value. Matching is case-insensitive: exact names cover shell/system/editor/SSH variables (e.g. `HOME`, `ENV`, `IFS`, `ZDOTDIR`, `JAVA_TOOL_OPTIONS`, `EDITOR`, `PAGER`, `GCONV_PATH`), and prefixes cover families `LD_`, `DYLD_`, `BASH`, `SHELL`, `PATH`, `TMP`, `NODE_`, `PYTHON`, `PERL5`, `RUBY`, `LUA_`, `GIT_`, `NPM_CONFIG_`. The extension is intended for credentials/API keys only; the `__piEnvInjectSet` hook also returns `false` for rejected names.

## How it works

1. `/env set VAR_NAME` renders a custom `pi-tui` `Input` subclass whose `render()` only shows a label and `•` masks.
2. On submit, the extension sets `process.env[VAR_NAME] = value`, records the value in an in-memory `Map`, and remembers the pre-existing value so `/env unset` can restore it. The store lives on `globalThis`, so its contents survive `/reload`.
3. Pi's bash tool builds the child environment from `process.env`, so future commands see `$VAR_NAME` normally.
4. A `tool_result` handler scans text results, `structuredContent`, `details` (including edit diffs/patches), and `fullOutputPath` files for injected values and redacts them to `***`. Unchanged results are returned untouched so `structuredContent` is never dropped.
5. The extension does **not** override the `bash` tool, so it can coexist with extensions that do.

## Extension API

Other extensions can inject values through the same table (so they are also redacted):

```ts
(globalThis as any).__piEnvInjectSet?.("VAR_NAME", "value");
(globalThis as any).__piEnvInjectUnset?.("VAR_NAME");
```

If the hooks are not present, callers can still set `process.env[VAR_NAME]` directly, but values set that way are not tracked for redaction.

## Security notes

This extension prevents accidental leakage of values into the model context, tool results, logs, and shell history. It is **not** a hard security boundary against a malicious or compromised model: anything that can run shell commands can encode or otherwise exfiltrate the value. Treat injected values as available to anything running on the host.

Additional limitations:

- User-typed `!` commands bypass the `tool_result` hook, so their terminal output is not automatically scrubbed.
- Only values with length >= 5 are considered for redaction, to avoid over-redacting short strings.
- Redaction matches the literal value; encoded or transformed forms are not detected.

## Install

### As a local extension

Copy or symlink `index.ts` into `~/.pi/agent/extensions/`:

```sh
ln -s /path/to/pi-env-inject/index.ts ~/.pi/agent/extensions/pi-env-inject.ts
```

Then reload Pi (`/reload`) or restart it.

### As a Pi package

Once published to npm, install with `pi install npm:pi-env-inject`; or install from this Git repository / a local path using Pi's package workflow.

## Development

```sh
npm test
```

Tests use `jiti` to load the TypeScript extension and mock Pi's extension API, covering masked input, `process.env` injection, list/unset, inline-value rejection, dangerous-variable rejection, non-TUI guard, global hooks, and output redaction.

## Changelog

See [CHANGELOG.md](CHANGELOG.md) (English) and [CHANGELOG.zh-CN.md](CHANGELOG.zh-CN.md) (Chinese).

## License

MIT
