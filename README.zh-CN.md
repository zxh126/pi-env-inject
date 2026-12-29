# pi-env-inject

[English](README.md) | [简体中文](README.zh-CN.md)

一个 [Pi](https://github.com/earendil-works/pi-coding-agent) 扩展：在 TUI 中把环境变量注入当前 Pi 进程的 `process.env`，同时避免变量值进入模型上下文、会话记录或 shell 历史。

> **主仓库：** https://github.com/zxh126/pi-env-inject  
> **备用仓库：** https://gitee.com/zxh126/pi-env-inject

## 功能

- **掩码输入机密**：`/env set VAR_NAME` 弹出密码输入框，值只写入 `process.env` 和内存。
- **子进程自动继承**：之后 Pi 执行的 bash 命令会自动继承注入的变量。
- **输出脱敏**：长度 >= 5 的注入值会在工具结果和 `details.fullOutputPath` 文件中被尽量替换为 `***`。
- **不落盘**：Pi 退出后值即消失，不写入配置文件或日志。
- **可组合**：暴露全局钩子，其他扩展（例如聊天桥接扩展）也能把值注入同一张脱敏表。
- **无外部依赖**：不依赖钥匙串、保险库或网络服务。

## 命令

| 命令 | 说明 |
| --- | --- |
| `/env set VAR_NAME` | 弹出掩码输入框，把值写入 `process.env`（仅内存）。不接受 `/env set VAR_NAME value` 这种把值写在命令参数里的形式，避免明文进入历史。 |
| `/env list` | 列出已注入的变量名和掩码（`•`），不显示值。 |
| `/env unset VAR_NAME` | 只移除通过 `/env` 注入的变量；如果该变量注入前已存在于 `process.env`，会恢复原值；不是 `/env` 注入的变量不会被删除。别名：`/env rm`、`/env delete`。 |

`/env set` 仅支持 TUI 模式。变量名必须符合 `[A-Za-z_][A-Za-z0-9_]*`；值会去掉首尾空白，空值会被拒绝。未知子命令或多余参数会返回用法错误。

会影响宿主 Pi 及子进程启动/执行的变量会在弹出密码框前直接拒绝并提示（匹配不区分大小写）：精确名单覆盖 Shell/系统/编辑器/SSH 变量（如 `HOME`、`ENV`、`IFS`、`ZDOTDIR`、`JAVA_TOOL_OPTIONS`、`EDITOR`、`PAGER`、`GCONV_PATH`），前缀匹配覆盖 `LD_`、`DYLD_`、`BASH`、`SHELL`、`PATH`、`TMP`、`NODE_`、`PYTHON`、`PERL5`、`RUBY`、`LUA_`、`GIT_`、`NPM_CONFIG_`。本扩展只面向凭据/API key 注入；全局钩子 `__piEnvInjectSet` 对拒绝的变量名也会返回 `false`。

## 工作原理

1. `/env set VAR_NAME` 渲染一个自定义的 `pi-tui` `Input` 子类，其 `render()` 只显示标签和 `•` 掩码。
2. 提交时把值写入 `process.env[VAR_NAME]`，记录到内存 `Map`，同时记住注入前的原值，供 `/env unset` 恢复。存储挂在 `globalThis` 上，因此 `/reload` 后仍保留。
3. Pi 的 bash 工具从 `process.env` 构建子进程环境，因此后续命令可以直接读取 `$VAR_NAME`。
4. `tool_result` 处理器扫描文本结果、`structuredContent`、`details`（包括 edit 的 diff/patch）和 `fullOutputPath` 文件，将注入值替换为 `***`；结果没有变化时不返回 patch，避免丢弃 `structuredContent`。
5. 本扩展**不覆盖** `bash` 工具，因此可以与其他覆盖 bash 的扩展共存。

## 供其他扩展调用的接口

其他扩展可以通过同一张表注入值（同样享受脱敏）：

```ts
(globalThis as any).__piEnvInjectSet?.("VAR_NAME", "value");
(globalThis as any).__piEnvInjectUnset?.("VAR_NAME");
```

如果钩子不存在，调用方仍可直接写 `process.env[VAR_NAME]`，但这样设置的值不会被纳入脱敏表。

## 安全说明

本扩展用于防止变量值意外泄漏到模型上下文、工具结果、日志和 shell 历史，但**不是**针对恶意或失控模型的硬安全边界：任何能执行 shell 命令的实体都可以编码或通过其他方式外传变量值。请把注入的值视为宿主机上运行的任何程序都能访问。

其他限制：

- 用户手动输入的 `!` 命令不走 `tool_result`，其终端输出不会被自动脱敏。
- 只对长度 >= 5 的值做脱敏，避免过度替换短字符串。
- 脱敏只匹配原始明文，不识别编码或变形后的形式。

## 安装

### 作为本地扩展

把 `index.ts` 复制或软链到 `~/.pi/agent/extensions/`：

```sh
ln -s /path/to/pi-env-inject/index.ts ~/.pi/agent/extensions/pi-env-inject.ts
```

然后执行 `/reload` 或重启 Pi。

### 作为 Pi 包

发布到 npm 后可通过 `pi install npm:pi-env-inject` 安装；也可以直接用本 Git 仓库或本地路径按 Pi 的包流程安装。

## 开发

```sh
npm test
```

测试使用 `jiti` 加载 TypeScript 扩展，并用 mock 的 Pi 扩展 API 覆盖掩码输入、`process.env` 注入、列表/移除、拒绝内联值、非 TUI 保护、全局钩子和输出脱敏。

## 变更日志

英文：[CHANGELOG.md](CHANGELOG.md)；中文：[CHANGELOG.zh-CN.md](CHANGELOG.zh-CN.md)。

## 许可证

MIT
