# Changelog

All notable changes to `pi-env-inject` are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versioning follows [SemVer](https://semver.org/spec/v2.0.0.html).

> Chinese changelog: [CHANGELOG.zh-CN.md](CHANGELOG.zh-CN.md)

## [1.0.3] - 2026-12-29

### Changed

- Unified the dangerous-variable blacklist with `pi-qqbot`: exact names (32) plus prefix families (13: `LD_`, `DYLD_`, `BASH`, `SHELL`, `PATH`, `TMP`, `NODE_`, `PYTHON`, `PERL5`, `RUBY`, `LUA_`, `GIT_`, `NPM_CONFIG_`), covering the full union of both previous lists.
- Added `BASH_FUNC`, `BASHOPTS`, `PYTHONPATH`, `GIT_CONFIG_*` (via `GIT_`), and other previously QQ-only entries to the shared rules.

### Tests

- Expanded dangerous-variable coverage for shell, Python, Perl, Git and npm families.

## [1.0.2] - 2026-12-29

### Security

- `/env set` now rejects environment variables that affect how Pi and its child processes start up, load libraries, or execute commands (e.g. `NODE_OPTIONS`, `NODE_PATH`, `PATH`, `HOME`, `LD_*`, `DYLD_*`, `BASH_ENV`, `ENV`, `ZDOTDIR`, `PYTHON*`, `PERL5_*`, `GIT_CONFIG_*`, `NPM_CONFIG_*`, `GIT_SSH_COMMAND`, `PAGER`, `EDITOR`), with an error notification, before prompting for a value.
- Global `__piEnvInjectSet(name, value)` hook now enforces the same validation and returns `false` for rejected/invalid names.

### Tests

- Added coverage for dangerous variable rejection (TUI command and global hook) while confirming normal credential variables still work.

## [1.0.1] - 2026-12-29

### Fixed

- `/env unset VAR` now only removes variables managed by this extension and restores the pre-injection `process.env` value if the variable existed before `/env set`; it no longer deletes unmanaged process env vars (e.g. `PATH`).
- `/env` now rejects unknown subcommands and extra arguments with a usage error instead of silently listing variables or ignoring trailing args.
- `tool_result` redaction no longer returns a replacement `content` array when nothing changed (which dropped tool `structuredContent` per Pi's handler contract); it now returns partial patches only when something actually changed, and preserves/redacts `structuredContent` when content is replaced.
- Redaction now also covers `structuredContent` and `details` strings (including edit tool diffs/patches) in addition to tool text content and `fullOutputPath` files.
- The injected-variable store and previous-value map are kept on `globalThis`, so `/reload` of the extension no longer loses track of already-injected variables for `/env list`, `/env unset`, or redaction.

### Tests

- Expanded unit tests for unknown/extra arguments, managed-only unset with previous-value restoration, `structuredContent` preservation/redaction, and `details` diff redaction.

## [1.0.0] - 2026-12-29

### Added

- Initial release as a standalone Pi extension, extracted from the former `klef-env` extension without any klef/vault-specific functionality.
- `/env set VAR_NAME` TUI command with a masked `pi-tui` input prompt; the value is written to `process.env` and an in-memory map only (never sent to the LLM and never written to disk).
- `/env list` command that shows injected variable names with masks only.
- `/env unset VAR_NAME` command that removes a variable from `process.env` and the in-memory map.
- Rejection of inline values in command arguments (e.g. `/env set VAR_NAME value`) so plaintext does not enter command history.
- Non-TUI mode guard for `/env set`.
- Best-effort redaction of injected values (length >= 5) in `tool_result` text content and `details.fullOutputPath` files.
- Global extension hooks `__piEnvInjectSet(name, value)` and `__piEnvInjectUnset(name)` so other extensions (e.g. chat bridges) can inject values into the same redaction table.
- Deliberately does not override the built-in `bash` tool, relying on `process.env` inheritance so it can coexist with other bash-overriding extensions.
- Unit tests covering masked prompt rendering, `process.env` injection, list/unset, inline-value rejection, non-TUI guard, global hooks, and output redaction.
- English and Chinese README and changelog.
