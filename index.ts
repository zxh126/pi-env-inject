/**
 * pi-env-inject: inject environment variables into Pi's process environment
 * from the TUI without exposing their values to the LLM.
 *
 * - `/env set VAR` opens a masked input prompt; the value is written to
 *   `process.env` and inherited by subsequent bash child processes.
 * - `/env list` shows names and masks only; `/env unset VAR` restores/removes a
 *   variable managed by this extension.
 * - Values are held in memory only (never written to disk) and are redacted
 *   from tool results and `fullOutputPath` files as a best-effort guardrail.
 * - Exposes `globalThis.__piEnvInjectSet(name, value)` and
 *   `globalThis.__piEnvInjectUnset(name)` so other extensions (e.g. a chat
 *   bridge) can inject values into the same process env + redaction table.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Input, truncateToWidth } from "@earendil-works/pi-tui";

interface EnvStore {
	manual: Map<string, string>;
	previous: Map<string, string>;
}

const globalHooks = globalThis as typeof globalThis & {
	__piEnvInjectSet?: (name: string, value: string) => boolean;
	__piEnvInjectUnset?: (name: string) => void;
	__piEnvInjectStore?: EnvStore;
};

// Keep the store on globalThis so `/reload` (re-evaluating this module) does
// not forget which process.env variables this extension owns/redacts.
const store =
	globalHooks.__piEnvInjectStore ??
	(globalHooks.__piEnvInjectStore = { manual: new Map(), previous: new Map() });
const manualEnv = store.manual;
const previousEnv = store.previous;

const ENV_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const USAGE = "用法: /env set VAR_NAME | /env unset VAR_NAME | /env list";

/**
 * Environment variables that alter how Pi or its child processes start up,
 * load libraries/modules, or execute commands. Setting these from `/env set`
 * would turn a secret-injection feature into arbitrary code execution for all
 * later subprocesses (bash tool, git, node, python, ...), so reject them.
 */
const BLOCKED_ENV_NAMES = new Set<string>([
	// Node.js
	"NODE_OPTIONS",
	"NODE_PATH",
	"NODE_EXTRA_CA_CERTS",
	"NODE_TLS_REJECT_UNAUTHORIZED",
	"NODE_REPL_EXTERNAL_MODULE",
	// Shells / command lookup
	"PATH",
	"PATHEXT",
	"HOME",
	"SHELL",
	"USER",
	"LOGNAME",
	"PWD",
	"OLDPWD",
	"CDPATH",
	"TMPDIR",
	"TMP",
	"TEMP",
	"IFS",
	"PS4",
	"BASH_ENV",
	"ENV",
	"BASHOPTS",
	"SHELLOPTS",
	"PROMPT_COMMAND",
	"ZDOTDIR",
	// Interpreters / runtimes
	"PERL5OPT",
	"PERL5LIB",
	"PERL5DB",
	"RUBYOPT",
	"RUBYLIB",
	"LUA_INIT",
	"LUA_PATH",
	"LUA_CPATH",
	"JAVA_TOOL_OPTIONS",
	"_JAVA_OPTIONS",
	"JDK_JAVA_OPTIONS",
	"CLASSPATH",
	// git / ssh / pager / editor
	"GIT_SSH",
	"GIT_SSH_COMMAND",
	"GIT_EXEC_PATH",
	"GIT_ASKPASS",
	"GIT_PROXY_COMMAND",
	"GIT_PAGER",
	"GIT_EDITOR",
	"GIT_SEQUENCE_EDITOR",
	"GIT_EXTERNAL_DIFF",
	"GIT_CONFIG",
	"GIT_CONFIG_GLOBAL",
	"GIT_CONFIG_SYSTEM",
	"GIT_CONFIG_NOSYSTEM",
	"SSH_ASKPASS",
	"SSH_AUTH_SOCK",
	"PAGER",
	"MANPAGER",
	"LESSOPEN",
	"LESSCLOSE",
	"EDITOR",
	"VISUAL",
	"BROWSER",
	// glibc / Windows equivalents
	"GCONV_PATH",
	"LOCPATH",
	"NLSPATH",
	"HOSTALIASES",
	"COMSPEC",
	"SYSTEMROOT",
	"WINDIR",
]);
const BLOCKED_ENV_PREFIXES = [
	/^LD_/, // Linux dynamic linker (LD_PRELOAD, LD_LIBRARY_PATH, LD_AUDIT, ...)
	/^DYLD_/, // macOS dynamic linker (DYLD_INSERT_LIBRARIES, ...)
	/^BASH_FUNC_/,
	/^PYTHON/, // PYTHONSTARTUP, PYTHONPATH, PYTHONHOME, ...
	/^PERL5_/,
	/^GIT_CONFIG_/,
	/^NPM_CONFIG_/,
];

function blockedEnvReason(name: string): string | null {
	const upper = name.toUpperCase();
	if (BLOCKED_ENV_NAMES.has(upper) || BLOCKED_ENV_PREFIXES.some((re) => re.test(upper))) {
		return "该变量会影响 Pi 及子进程的启动、动态库加载或命令执行（如 NODE_OPTIONS、PATH、LD_*、DYLD_*、BASH_ENV、ENV、PYTHONSTARTUP）";
	}
	return null;
}

function hasOwnEnv(name: string): boolean {
	return Object.prototype.hasOwnProperty.call(process.env, name);
}

function setEnvVar(name: string, value: string): boolean {
	if (!ENV_NAME_RE.test(name) || blockedEnvReason(name)) return false;
	if (!manualEnv.has(name)) {
		// Remember the pre-existing value so `/env unset` can restore it instead
		// of permanently clobbering e.g. PATH or a parent-shell variable.
		if (hasOwnEnv(name)) previousEnv.set(name, process.env[name] ?? "");
		else previousEnv.delete(name);
	}
	process.env[name] = value;
	manualEnv.set(name, value);
	return true;
}

function unsetEnvVar(name: string): boolean {
	if (!manualEnv.has(name)) return false;
	manualEnv.delete(name);
	if (previousEnv.has(name)) {
		process.env[name] = previousEnv.get(name) ?? "";
		previousEnv.delete(name);
	} else {
		delete process.env[name];
	}
	return true;
}

globalHooks.__piEnvInjectSet = setEnvVar;
globalHooks.__piEnvInjectUnset = (name: string) => {
	unsetEnvVar(name);
};

/** Masked single-line input for secrets (extends pi-tui Input, hides value). */
class SecretPrompt extends Input {
	private readonly label: string;
	private readonly themeFg: (text: string) => string;

	constructor(label: string, themeFg: (text: string) => string, done: (value: string | null) => void) {
		super({ prompt: "" });
		this.label = label;
		this.onSubmit = (raw) => {
			const value = raw.trim();
			done(value.length > 0 ? value : null);
		};
		this.onEscape = () => done(null);
		this.themeFg = themeFg;
	}

	render(width: number): string[] {
		const value = this.getValue();
		const count = [...value].length;
		const masked =
			count === 0 ? "(paste secret)" : "•".repeat(Math.min(count, 64)) + (count > 64 ? ` (${count})` : "");
		const line = `${this.themeFg(this.label)}: ${masked}`;
		return [truncateToWidth(line, Math.max(1, width), "…")];
	}
}

function redactValues(values: string[]): string[] {
	return [...new Set(values)].filter((v) => v.length >= 5).sort((a, b) => b.length - a.length);
}

function allEnvValues(): string[] {
	return [...manualEnv.values()];
}

function redactText(text: string, secrets: string[]): string {
	let out = text;
	for (const s of secrets) {
		if (out.includes(s)) out = out.split(s).join("***");
	}
	return out;
}

/** Recursively redact string leaves in JSON-like values (structuredContent/details). */
function redactJson(value: unknown, secrets: string[], seen = new WeakSet<object>()): { value: unknown; changed: boolean } {
	if (typeof value === "string") {
		const next = redactText(value, secrets);
		return { value: next, changed: next !== value };
	}
	if (value === null || typeof value !== "object") return { value, changed: false };
	if (seen.has(value as object)) return { value, changed: false };
	seen.add(value as object);

	if (Array.isArray(value)) {
		let changed = false;
		const next = value.map((item) => {
			const result = redactJson(item, secrets, seen);
			if (result.changed) changed = true;
			return result.value;
		});
		return { value: changed ? next : value, changed };
	}

	const obj = value as Record<string, unknown>;
	let changed = false;
	const next: Record<string, unknown> = {};
	for (const [key, item] of Object.entries(obj)) {
		const result = redactJson(item, secrets, seen);
		next[key] = result.value;
		if (result.changed) changed = true;
	}
	return { value: changed ? next : value, changed };
}

function redactFile(filePath: string, secrets: string[]): void {
	try {
		if (!existsSync(filePath)) return;
		const text = readFileSync(filePath, "utf8");
		const redacted = redactText(text, secrets);
		if (redacted !== text) writeFileSync(filePath, redacted, "utf8");
	} catch {
		// best effort
	}
}

export default function (pi: ExtensionAPI) {
	// Guardrail: keep injected values out of model-visible tool results.
	pi.on("tool_result", async (event) => {
		const values = allEnvValues();
		if (values.length === 0) return;
		const secrets = redactValues(values);
		if (secrets.length === 0) return;

		let contentChanged = false;
		const content = event.content?.map((item) => {
			if (item.type !== "text") return item;
			const text = redactText(item.text, secrets);
			if (text === item.text) return item;
			contentChanged = true;
			return { ...item, text };
		});

		const fullPath = (event.details as { fullOutputPath?: string } | undefined)?.fullOutputPath;
		if (fullPath) redactFile(fullPath, secrets);

		const patch: {
			content?: typeof event.content;
			structuredContent?: typeof event.structuredContent;
			details?: unknown;
		} = {};

		if (contentChanged && content) patch.content = content;

		// Replacing `content` without returning `structuredContent` drops it, so
		// preserve/redact structuredContent whenever content changes too.
		if (event.structuredContent !== undefined) {
			const structured = redactJson(event.structuredContent, secrets);
			if (contentChanged || structured.changed) {
				patch.structuredContent = structured.value as typeof event.structuredContent;
			}
		}

		if (event.details !== undefined && typeof event.details === "object" && event.details !== null) {
			const details = redactJson(event.details, secrets);
			if (details.changed) patch.details = details.value;
		}

		if (Object.keys(patch).length > 0) return patch;
	});

	pi.registerCommand("env", {
		description:
			"Inject environment variables into process.env without showing them to the model: /env set VAR, /env unset VAR, /env list",
		getArgumentCompletions: (prefix: string) => {
			const subs = ["set", "unset", "list"];
			const items = subs.filter((s) => s.startsWith(prefix.trim())).map((s) => ({ value: s, label: s }));
			return items.length > 0 ? items : null;
		},
		handler: async (args, ctx) => {
			const trimmed = args.trim();
			const parts = trimmed ? trimmed.split(/\s+/).filter(Boolean) : [];
			const sub = (parts[0] ?? "list").toLowerCase();

			if (sub === "set") {
				const rawName = parts[1];
				const name = rawName?.includes("=") ? rawName.slice(0, rawName.indexOf("=")) : rawName;
				if (!name || !ENV_NAME_RE.test(name)) {
					ctx.ui.notify(`用法: /env set VAR_NAME（变量名需符合 [A-Za-z_][A-Za-z0-9_]*）`, "error");
					return;
				}
				const blockedReason = blockedEnvReason(name);
				if (blockedReason) {
					ctx.ui.notify(`⛔ 拒绝设置 $${name}：${blockedReason}。只允许注入凭据/API key 类变量。`, "error");
					return;
				}
				if (parts.length > 2 || rawName?.includes("=")) {
					ctx.ui.notify("请勿在命令行参数里直接写值，请使用 /env set VAR_NAME 后在密码框输入", "error");
					return;
				}
				if (ctx.mode !== "tui") {
					ctx.ui.notify("/env set 只能在交互式 TUI 下输入密码", "error");
					return;
				}
				const secret = await ctx.ui.custom<string | null>((_tui, theme, _kb, done) => {
					return new SecretPrompt(name, (t) => theme.fg("accent", t), done);
				});
				if (secret === null || secret === undefined) {
					ctx.ui.notify(`已取消设置 ${name}`, "info");
					return;
				}
				if (!setEnvVar(name, secret)) {
					ctx.ui.notify(`⛔ 拒绝设置 $${name}`, "error");
					return;
				}
				ctx.ui.notify(`已设置 $${name}（已注入 process.env，长度 ${secret.length}，值不会发送给模型）`, "info");
				return;
			}

			if (sub === "unset" || sub === "rm" || sub === "delete") {
				const name = parts[1];
				if (!name || !ENV_NAME_RE.test(name) || parts.length !== 2) {
					ctx.ui.notify("用法: /env unset VAR_NAME", "error");
					return;
				}
				if (!unsetEnvVar(name)) {
					ctx.ui.notify(
						hasOwnEnv(name)
							? `$${name} 存在于 process.env，但不是通过 /env 注入的，未删除`
							: `$${name} 当前未设置`,
						"info",
					);
					return;
				}
				ctx.ui.notify(`已移除 $${name}`, "info");
				return;
			}

			if (sub === "list") {
				if (parts.length > 1) {
					ctx.ui.notify("用法: /env list", "error");
					return;
				}
				const lines: string[] = [];
				for (const [name, value] of manualEnv) {
					lines.push(`$${name}  ${"•".repeat(Math.min(value.length, 16))}  [manual]`);
				}
				ctx.ui.notify(lines.length === 0 ? "当前没有通过 /env 注入的环境变量" : lines.join("\n"), "info");
				return;
			}

			ctx.ui.notify(USAGE, "error");
		},
	});
}
