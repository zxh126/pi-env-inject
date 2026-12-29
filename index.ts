/**
 * pi-env-inject: inject environment variables into Pi's process environment
 * from the TUI without exposing their values to the LLM.
 *
 * - `/env set VAR` opens a masked input prompt; the value is written to
 *   `process.env` and inherited by subsequent bash child processes.
 * - `/env list` shows names and masks only; `/env unset VAR` removes a var.
 * - Values are held in memory only (never written to disk) and are redacted
 *   from tool results and `fullOutputPath` files as a best-effort guardrail.
 * - Exposes `globalThis.__piEnvInjectSet(name, value)` and
 *   `globalThis.__piEnvInjectUnset(name)` so other extensions (e.g. a chat
 *   bridge) can inject values into the same process env + redaction table.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Input, truncateToWidth } from "@earendil-works/pi-tui";

// Values entered via `/env` or the global hooks (memory only).
const manualEnv = new Map<string, string>();

const globalHooks = globalThis as typeof globalThis & {
	__piEnvInjectSet?: (name: string, value: string) => void;
	__piEnvInjectUnset?: (name: string) => void;
};

function setEnvVar(name: string, value: string): void {
	process.env[name] = value;
	manualEnv.set(name, value);
}

function unsetEnvVar(name: string): boolean {
	const hadManual = manualEnv.delete(name);
	const hadProcess = Object.prototype.hasOwnProperty.call(process.env, name);
	delete process.env[name];
	return hadManual || hadProcess;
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
		const content = event.content?.map((item) => {
			if (item.type === "text") {
				return { ...item, text: redactText(item.text, secrets) };
			}
			return item;
		});
		const fullPath = (event.details as { fullOutputPath?: string } | undefined)?.fullOutputPath;
		if (fullPath) redactFile(fullPath, secrets);
		if (content) return { content };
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
			const parts = args.trim().split(/\s+/).filter(Boolean);
			const sub = (parts[0] ?? "list").toLowerCase();

			if (sub === "set") {
				const name = parts[1];
				if (!name || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
					ctx.ui.notify("用法: /env set VAR_NAME（变量名需符合 [A-Za-z_][A-Za-z0-9_]*）", "error");
					return;
				}
				if (parts.length > 2) {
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
				setEnvVar(name, secret);
				ctx.ui.notify(`已设置 $${name}（已注入 process.env，长度 ${secret.length}，值不会发送给模型）`, "info");
				return;
			}

			if (sub === "unset" || sub === "rm" || sub === "delete") {
				const name = parts[1];
				if (!name) {
					ctx.ui.notify("用法: /env unset VAR_NAME", "error");
					return;
				}
				const existed = unsetEnvVar(name);
				ctx.ui.notify(existed ? `已移除 $${name}` : `$${name} 当前未设置`, "info");
				return;
			}

			// list / default
			const lines: string[] = [];
			for (const [name, value] of manualEnv) {
				lines.push(`$${name}  ${"•".repeat(Math.min(value.length, 16))}  [manual]`);
			}
			ctx.ui.notify(lines.length === 0 ? "当前没有通过 /env 注入的环境变量" : lines.join("\n"), "info");
		},
	});
}
