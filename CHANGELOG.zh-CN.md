# 变更日志

本文件记录 `pi-env-inject` 的版本变更。格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [SemVer](https://semver.org/lang/zh-CN/)。

> 英文版：[CHANGELOG.md](CHANGELOG.md)

## [1.0.3] - 2026-12-29

### 变更

- 与 `pi-qqbot` 统一危险变量黑名单：32 个精确名单 + 13 个前缀族（`LD_`、`DYLD_`、`BASH`、`SHELL`、`PATH`、`TMP`、`NODE_`、`PYTHON`、`PERL5`、`RUBY`、`LUA_`、`GIT_`、`NPM_CONFIG_`），完整覆盖两边原名单的并集。
- 补充 `BASH_FUNC`、`BASHOPTS`、`PYTHONPATH`、`GIT_CONFIG_*`（由 `GIT_` 覆盖）等原先仅在 QQ 侧或需要精确列出的变量。

### 测试

- 扩充危险变量测试，覆盖 Shell、Python、Perl、Git 和 npm 前缀族。

## [1.0.2] - 2026-12-29

### 安全

- `/env set` 现在会在弹出密码框前拒绝会影响 Pi 及子进程启动、动态库加载或命令执行的变量（如 `NODE_OPTIONS`、`NODE_PATH`、`PATH`、`HOME`、`LD_*`、`DYLD_*`、`BASH_ENV`、`ENV`、`ZDOTDIR`、`PYTHON*`、`PERL5_*`、`GIT_CONFIG_*`、`NPM_CONFIG_*`、`GIT_SSH_COMMAND`、`PAGER`、`EDITOR`），并给出错误提示。
- 全局钩子 `__piEnvInjectSet(name, value)` 执行相同校验，对拒绝或非法的变量名返回 `false`。

### 测试

- 新增危险变量拒绝测试（TUI 命令与全局钩子），并确认普通凭据变量仍可正常注入。

## [1.0.1] - 2026-12-29

### 修复

- `/env unset VAR` 现在只移除本扩展注入的变量；如果变量在 `/env set` 之前已存在于 `process.env`，会恢复注入前的值，不再误删未托管的进程环境变量（如 `PATH`）。
- `/env` 对未知子命令和多余参数返回用法错误，不再静默列出变量或忽略尾部参数。
- `tool_result` 脱敏在结果没有变化时不再返回新的 `content` 数组（按 Pi 的处理器约定，这会导致工具 `structuredContent` 被丢弃）；现在只在确实有变化时返回部分 patch，并在替换 content 时保留/脱敏 `structuredContent`。
- 脱敏除工具文本内容和 `fullOutputPath` 文件外，现在也覆盖 `structuredContent` 和 `details` 中的字符串（包括 edit 工具的 diff/patch）。
- 注入变量表和原值表挂在 `globalThis` 上，扩展 `/reload` 后不会丢失已注入变量的 `/env list`、`/env unset` 与脱敏追踪。

### 测试

- 扩充单元测试：未知/多余参数、只移除托管变量并恢复原值、`structuredContent` 保留与脱敏、`details` diff 脱敏。

## [1.0.0] - 2026-12-29

### 新增

- 初始版本：从原 `klef-env` 扩展中抽取出的独立 Pi 扩展，不包含任何 klef/保险库相关功能。
- `/env set VAR_NAME` TUI 命令：弹出 `pi-tui` 掩码输入框，值只写入 `process.env` 和内存 `Map`，不发送给 LLM，也不写入磁盘。
- `/env list` 命令：只显示已注入变量名和掩码。
- `/env unset VAR_NAME` 命令：从 `process.env` 和内存表中移除变量。
- 拒绝在命令参数里内联写值（例如 `/env set VAR_NAME value`），避免明文进入命令历史。
- `/env set` 在非 TUI 模式下的保护提示。
- 对注入值（长度 >= 5）在 `tool_result` 文本内容和 `details.fullOutputPath` 文件中做尽力而为的脱敏。
- 暴露全局扩展钩子 `__piEnvInjectSet(name, value)` 和 `__piEnvInjectUnset(name)`，让其他扩展（如聊天桥接）可以把值写入同一张脱敏表。
- 故意不覆盖内置 `bash` 工具，利用 `process.env` 继承实现注入，以便与其他覆盖 bash 的扩展共存。
- 单元测试覆盖掩码输入渲染、`process.env` 注入、列表/移除、拒绝内联值、非 TUI 保护、全局钩子与输出脱敏。
- 中英文 README 和 CHANGELOG。
