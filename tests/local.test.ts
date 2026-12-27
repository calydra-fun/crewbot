import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, test } from "node:test";
import { Crew } from "../src/crew.ts";
import type { Market } from "../src/market.ts";

const market = { board: async () => [] } as unknown as Market, dirs: string[] = [], dir = () => { dirs.push(mkdtempSync(join(tmpdir(), "crew-"))); return dirs.at(-1)!; }, bin = dir();
after(() => dirs.forEach((d) => rmSync(d, { recursive: true })));
process.env.PATH = [bin, dirname(process.execPath), "/usr/bin", "/bin"].join(delimiter); process.env.AI_KEY = "secret"; process.env.SOLANA_RPC_URL = "secret";
/** An AI program that writes down what it got, and then does `body`. */
const fake = (name: string, body: string) => { const file = join(bin, name); writeFileSync(file, `#!/usr/bin/env node\nconst a = process.argv.slice(2), text = a[0] === "exec" || a[0] === "run" ? require("node:fs").readFileSync(0, "utf8") : ""; if (text) require("node:fs").writeFileSync(${JSON.stringify(join(bin, "seen.json"))}, JSON.stringify({ a, text, env: process.env, cwd: process.cwd() }));\n${body}\n`); chmodSync(file, 0o755); };
const seen = () => JSON.parse(readFileSync(join(bin, "seen.json"), "utf8")) as { a: string[]; text: string; env: Record<string, string>; cwd: string };
const answer = { say: [{ agent: "keeper", text: "No positions.", tokens: [] }], actions: [{ do: "buy", token: "x" }] };

test("an AI program that is absent or not signed in gives the next step", async () => {
	const c = new Crew(market, dir());
	await assert.rejects(c.connect("opencode"), /npm install -g opencode-ai/);
	fake("opencode", `console.log("0 credentials")`); await assert.rejects(c.connect("opencode"), /opencode auth login/);
	fake("codex", "process.exit(1)"); await assert.rejects(c.connect("codex"), /codex login/); assert.equal(c.aiName, null);
});
test("Codex answers in the chat, sees no key, and the connection stays after a new start", async () => {
	fake("codex", `if (text) console.log(${JSON.stringify(JSON.stringify(answer))})`);
	const d = dir(), c = new Crew(market, d); await c.connect("codex");
	c.saved.cases = [{ id: "1", at: 1, mint: "m", symbol: "ZOGE", name: "Z", reasons: [], checks: [{ name: "Exit cost", ok: false, value: "8.6%", limit: "at most 8%" }], mcap: 1, state: "rejected", note: "Failed: exit cost." }] as typeof c.saved.cases;
	await c.talk("crew", "How are my positions?");
	assert.deepEqual([c.saved.chat.at(-1)!.who, c.saved.chat.at(-1)!.text, c.saved.chat.length], ["keeper", "No positions.", 2]);
	const s = seen(); assert.match(s.text, /user: How are my positions\?/); assert.match(s.text, /Exit cost: 8\.6%, rule at most 8%/); assert.ok(!Object.values(s.env).includes("secret")); assert.ok(s.a.includes("read-only") && s.a.includes("features.shell_tool=false")); assert.notEqual(s.cwd, process.cwd());
	assert.equal(new Crew(market, d).aiName, "Codex"); await c.connect(null); assert.equal(new Crew(market, d).aiName, null);
});
test("OpenCode answers through its events, with all tools denied", async () => {
	fake("opencode", `if (text) for (const x of ${JSON.stringify([{ type: "step_start" }, { type: "text", part: { text: JSON.stringify(answer) } }])}) console.log(JSON.stringify(x))`);
	const c = new Crew(market, dir()); await c.connect("opencode"); await c.talk("keeper", "Hello"); assert.equal(c.saved.chat.at(-1)!.text, "No positions.");
	assert.deepEqual(JSON.parse(seen().env.OPENCODE_CONFIG_CONTENT).agent.crew.permission, { "*": "deny" });
});
test("a failed answer shows the reason of the AI program", async () => {
	fake("codex", `if (text) { console.error("ERROR: You are at your usage limit."); process.exit(1); }`);
	const c = new Crew(market, dir()); await c.connect("codex"); await c.talk("crew", "Hello"); assert.match(c.saved.chat.at(-1)!.text, /Codex gave no answer\. ERROR: You are at your usage limit\./); assert.equal(c.typing, null);
});
