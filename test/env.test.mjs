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

test("global hooks + tool_result redaction", async () => {
	const { handlers } = makePi();
	globalThis.__piEnvInjectSet("HOOK_TOKEN", "hooksecret123");
	assert.equal(process.env.HOOK_TOKEN, "hooksecret123");
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-env-inject-"));
	const fullPath = path.join(dir, "out.txt");
	fs.writeFileSync(fullPath, "token=hooksecret123\n", "utf8");
	const result = await handlers.get("tool_result")({
		toolName: "bash",
		content: [{ type: "text", text: "HOOK_TOKEN=hooksecret123" }],
		details: { fullOutputPath: fullPath },
	});
	assert.equal(result.content[0].text, "HOOK_TOKEN=***");
	assert.equal(fs.readFileSync(fullPath, "utf8"), "token=***\n");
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
