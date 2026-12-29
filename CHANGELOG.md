# Changelog

All notable changes to `pi-env-inject` are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versioning follows [SemVer](https://semver.org/spec/v2.0.0.html).

> Chinese changelog: [CHANGELOG.zh-CN.md](CHANGELOG.zh-CN.md)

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
