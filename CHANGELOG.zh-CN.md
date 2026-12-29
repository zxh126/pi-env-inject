# 变更日志

本文件记录 `pi-env-inject` 的版本变更。格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [SemVer](https://semver.org/lang/zh-CN/)。

> 英文版：[CHANGELOG.md](CHANGELOG.md)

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
