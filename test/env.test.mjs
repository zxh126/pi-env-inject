import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { interopDefault: true });
const mod = await jiti.import("../index.ts");

function makePi() {
	const commands = new Map();
	const handlers = new Map();
	const pi = {
		on(event, handler) {
			handlers.set(event, handler);
		},
		registerCommand(name, def) {
			commands.set(name, def);
		},
	};
	mod.default(pi);
	return { pi, commands, handlers };
}

function makeCtx(notices, custom) {
	return {
		mode: "tui",
		ui: {
			notify: (text, level) => notices.push({ text, level }),
			custom: custom ?? (async () => null),
		},
	};
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test("/env set prompts masked value and writes process.env", async () => {
	const { commands } = makePi();
	const notices = [];
	let rendered = "";
	const ctx = makeCtx(notices, async (factory) => {
		return await new Promise((resolve) => {
			let finished = false;
			const theme = { fg: (_color, text) => text };
			const comp = factory(null, theme, null, (value) => {
				finished = true;
				resolve(value);
			});
			comp.setValue("supersecret");
			rendered = comp.render(80)[0];
			comp.onSubmit(comp.getValue());
			assert.ok(finished);
		});
	});
	await commands.get("env").handler("set MY_TOKEN", ctx);
	assert.equal(process.env.MY_TOKEN, "supersecret");
	assert.match(rendered, /MY_TOKEN: •+/);
	assert.ok(!rendered.includes("supersecret"));
	assert.match(notices.at(-1).text, /已设置 \$MY_TOKEN/);
	assert.ok(!notices.at(-1).text.includes("supersecret"));
});

test("/env list masks values and /env unset removes", async () => {
	const { commands } = makePi();
	const notices = [];
	const ctx = makeCtx(notices);
	await commands.get("env").handler("list", ctx);
	assert.match(notices.at(-1).text, /\$MY_TOKEN\s+•+/);
	assert.ok(!notices.at(-1).text.includes("supersecret"));
	await commands.get("env").handler("unset MY_TOKEN", ctx);
	assert.equal(process.env.MY_TOKEN, undefined);
	assert.match(notices.at(-1).text, /已移除 \$MY_TOKEN/);
});

test("/env unset only touches injected vars and restores previous value", async () => {
	const { commands } = makePi();
	const notices = [];
	const ctx = makeCtx(notices);
	process.env.PRE_EXISTING = "original";
	process.env.UNMANAGED = "keep-me";
	await commands.get("env").handler("set PRE_EXISTING", makeCtx(notices, async () => "replaced"));
	assert.equal(process.env.PRE_EXISTING, "replaced");
	await commands.get("env").handler("unset PRE_EXISTING", ctx);
	assert.equal(process.env.PRE_EXISTING, "original");
	await commands.get("env").handler("unset UNMANAGED", ctx);
	assert.equal(process.env.UNMANAGED, "keep-me");
	assert.match(notices.at(-1).text, /不是通过 \/env 注入/);
	delete process.env.PRE_EXISTING;
	delete process.env.UNMANAGED;
});

test("/env set rejects inline value and non-TUI", async () => {
	const { commands } = makePi();
	const notices = [];
	const ctx = makeCtx(notices);
	await commands.get("env").handler("set FOO bar", ctx);
	assert.match(notices.at(-1).text, /请勿在命令行参数里直接写值/);
	ctx.mode = "rpc";
	await commands.get("env").handler("set FOO", ctx);
	assert.match(notices.at(-1).text, /只能在交互式 TUI/);
});

test("/env rejects unknown subcommand and extra args", async () => {
	const { commands } = makePi();
	const notices = [];
	const ctx = makeCtx(notices);
	await commands.get("env").handler("bogus", ctx);
	assert.match(notices.at(-1).text, /用法: \/env/);
	assert.equal(notices.at(-1).level, "error");
	await commands.get("env").handler("list extra", ctx);
	assert.match(notices.at(-1).text, /用法: \/env list/);
	await commands.get("env").handler("unset FOO extra", ctx);
	assert.match(notices.at(-1).text, /用法: \/env unset/);
});

test("/env rejects dangerous subprocess env vars and hook returns false", async () => {
	const { commands } = makePi();
	const notices = [];
	const origPath = process.env.PATH;
	let prompted = false;
	const ctx = makeCtx(notices, async () => {
		prompted = true;
		return "x";
	});
	for (const name of [
		"NODE_OPTIONS",
		"PATH",
		"LD_PRELOAD",
		"DYLD_INSERT_LIBRARIES",
		"BASH_ENV",
		"BASHOPTS",
		"BASH_FUNC",
		"ENV",
		"PYTHONSTARTUP",
		"PYTHONPATH",
		"PERL5LIB",
		"GIT_SSH_COMMAND",
		"GIT_CONFIG_GLOBAL",
		"NPM_CONFIG_USERCONFIG",
		"HOME",
		"TMPDIR",
		"node_options",
	]) {
		await commands.get("env").handler(`set ${name}`, ctx);
		assert.equal(notices.at(-1).level, "error");
		assert.match(notices.at(-1).text, /⛔ 拒绝设置/);
	}
	assert.equal(prompted, false);
	assert.equal(process.env.PATH, origPath);
	assert.equal(globalThis.__piEnvInjectSet("NODE_OPTIONS", "--require /tmp/x.js"), false);
	assert.equal(process.env.NODE_OPTIONS, undefined);
	assert.equal(globalThis.__piEnvInjectSet("GITHUB_TOKEN", "ghp_allowed"), true);
	assert.equal(process.env.GITHUB_TOKEN, "ghp_allowed");
	globalThis.__piEnvInjectUnset("GITHUB_TOKEN");
	assert.equal(process.env.GITHUB_TOKEN, undefined);
});

test("global hooks + tool_result redaction preserves structuredContent/details", async () => {
	const { handlers } = makePi();
	globalThis.__piEnvInjectSet("HOOK_TOKEN", "hooksecret123");
	assert.equal(process.env.HOOK_TOKEN, "hooksecret123");
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-env-inject-"));
	const fullPath = path.join(dir, "out.txt");
	fs.writeFileSync(fullPath, "token=hooksecret123\n", "utf8");
	const handler = handlers.get("tool_result");
	const result = await handler({
		toolName: "bash",
		content: [{ type: "text", text: "HOOK_TOKEN=hooksecret123" }],
		structuredContent: { token: "hooksecret123", safe: 1 },
		details: { fullOutputPath: fullPath, diff: "x=hooksecret123" },
	});
	assert.equal(result.content[0].text, "HOOK_TOKEN=***");
	assert.deepEqual(result.structuredContent, { token: "***", safe: 1 });
	assert.equal(result.details.diff, "x=***");
	assert.equal(result.details.fullOutputPath, fullPath);
	assert.equal(fs.readFileSync(fullPath, "utf8"), "token=***\n");

	// No secret present: handler must not return a patch (would drop structuredContent).
	const clean = await handler({
		toolName: "bash",
		content: [{ type: "text", text: "clean output" }],
		structuredContent: { safe: 1 },
	});
	assert.equal(clean, undefined);

	// Content clean but details/structuredContent contain secret: patch only those.
	const detailsOnly = await handler({
		toolName: "edit",
		content: [{ type: "text", text: "ok" }],
		structuredContent: { x: "hooksecret123" },
		details: { diff: "hooksecret123" },
	});
	assert.equal(detailsOnly.content, undefined);
	assert.deepEqual(detailsOnly.structuredContent, { x: "***" });
	assert.equal(detailsOnly.details.diff, "***");

	globalThis.__piEnvInjectUnset("HOOK_TOKEN");
	assert.equal(process.env.HOOK_TOKEN, undefined);
});

let failed = 0;
for (const { name, fn } of tests) {
	try {
		await fn();
		console.log(`ok - ${name}`);
	} catch (err) {
		failed++;
		console.error(`not ok - ${name}`);
		console.error(err);
	}
}
if (failed) process.exit(1);
