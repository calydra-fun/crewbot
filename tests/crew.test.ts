import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { serve } from "@hono/node-server";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { Crew } from "../src/crew.ts";
import type { Market } from "../src/market.ts";
import { mcp } from "../src/mcp.ts";
import type { Token } from "../src/rules.ts";
import { app } from "../src/server.ts";

const mint = "So11111111111111111111111111111111111111112", dirs: string[] = [], dir = () => { const d = mkdtempSync(join(tmpdir(), "calydra-")); dirs.push(d); return d; };
after(() => dirs.forEach((d) => rmSync(d, { recursive: true })));
const t: Token = { id: mint, name: "A", symbol: "AAA", icon: null, decimals: 6, launchpad: null, price: 1, mcap: 1e6, liq: 50_000, holders: 900, created: Date.now() - 5 * 36e5, canMint: false, canFreeze: false, top: 20, dev: null, devMints: 1, ch5m: 1, ch1h: 5, ch6h: 7, ch24h: 9, vol1h: 9000, vol24h: 1e5, buys1h: 9, sells1h: 4, net1h: 7, checked: false };
/** A market that a test can change. */
const fake = () => { const m = { t: { ...t }, get: 49, async board() { return [m.t]; }, async tokens() { return [m.t]; }, async facts(_: string, size: number) { return { token: m.t, risks: [], rugged: false, quote: { usd: size, raw: "50", tokens: 50, back: size * 0.98 } }; }, async sell() { return m.get; } }; return m satisfies Market; };

test("the crew buys one time, sells at the stop loss and keeps the books", async () => {
	const m = fake(), d = dir(), c = new Crew(m, d);
	await c.tick(); assert.equal(c.saved.cases.length, 0, "a stopped crew does nothing");
	c.start(); await c.tick(); await c.tick();
	assert.equal(c.saved.positions.length, 1); assert.equal(c.saved.cases[0].state, "bought");
	m.get = 39; await c.tick();
	assert.deepEqual([c.saved.positions[0].closed!.usd, c.saved.positions[0].closed!.why], [39, "stop loss"]);
	assert.equal(c.view().total, -11);
	const again = new Crew(m, d); assert.equal(again.saved.positions[0].closed!.usd, 39); assert.equal(again.saved.on, true);
	assert.deepEqual(readFileSync(join(d, "journal.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l).what), ["start", "buy", "case", "sell"]);
});
test("a check by you waits, and a worse token fails the second check", async () => {
	const m = fake(), c = new Crew(m, dir()), one = await c.check(mint);
	assert.equal(one.state, "waiting"); m.t.canMint = true; await c.approve(one.id);
	assert.equal(c.saved.cases[0].state, "rejected"); assert.equal(c.saved.positions.length, 0);
	await assert.rejects(c.approve(one.id), /does not wait/);
	m.t.canMint = false; const two = await c.check(mint); await Promise.all([c.approve(two.id), c.approve(two.id)]);
	assert.equal(c.saved.positions.length, 1, "two answers send one order");
	c.stop(); await c.close(c.saved.positions[0].id, "you closed it"); assert.ok(c.saved.positions[0].closed);
});
test("a stop during a check sends no order", async () => {
	const m = fake(), c = new Crew(m, dir()), facts = m.facts; m.facts = async (a, b) => { c.stop(); return facts(a, b); };
	c.start(); await c.tick(); assert.equal(c.saved.positions.length, 0);
});
test("a source that fails shows an error and the next round works", async () => {
	const m = fake(), c = new Crew(m, dir()), board = m.board; c.start();
	m.board = async () => { throw new Error("busy"); }; await c.tick(); assert.equal(c.error, "busy");
	m.board = board; await c.tick(); assert.equal(c.error, null); assert.equal(c.saved.positions.length, 1);
});
test("damaged books stop the start and stay on the disk", () => {
	const d = dir(); writeFileSync(join(d, "crew.json"), "{oops"); assert.throws(() => new Crew(fake(), d), /damaged/); assert.equal(readFileSync(join(d, "crew.json"), "utf8"), "{oops");
});
test("chat with no AI: an address gets a check, words get help", async () => {
	const c = new Crew(fake(), dir()); await c.talk("crew", "hello"); assert.match(c.saved.chat.at(-1)!.text, /press Connect/i); 
	await c.talk("skeptic", `look at ${mint}`); assert.equal(c.saved.chat.at(-1)!.case, c.saved.cases[0].id);
});

test("the Keeper reports a day one time, also after a restart", async () => {
	const m = fake(), d = dir(), at = Date.now() - 864e5, on = new Date(at).toISOString().slice(0, 10), p = { mint, at, usd: 50, raw: "1", tokens: 50, entry: 1, price: 1 };
	const c = new Crew(m, d), lines: string[] = []; c.notify = (l) => lines.push(l);
	c.saved.positions = [{ ...p, id: "a", symbol: "AAA", closed: { at, usd: 40, why: "stop loss" } }, { ...p, id: "b", symbol: "BBB", closed: { at, usd: 75, why: "profit target" } }, { ...p, id: "c", symbol: "OLD", closed: { at: at - 864e5, usd: 1, why: "stop loss" } }];
	await c.tick(); await c.tick();
	assert.deepEqual(lines, [`Report for ${on} (UTC): 2 trades closed, 1 with a profit. Result: $15.00. profit target: 1, $25.00; stop loss: 1, -$10.00. Best: BBB $25.00. Worst: AAA -$10.00.`]);
	assert.equal(c.saved.chat.at(-1)!.who, "keeper");
	const again = new Crew(m, d); again.notify = (l) => lines.push(l); await again.tick(); assert.equal(lines.length, 1);
	const quiet = new Crew(m, dir()); await quiet.tick(); assert.equal(quiet.saved.chat.length, 0, "no trades, no report");
});
test("the MCP server reads the books and changes nothing", async () => {
	const c = new Crew(fake(), dir()); c.start(); await c.tick(); c.stop(); const before = JSON.stringify(c.saved);
	const ask = async (method: string, params?: object, id: unknown = 1) => (await mcp({ jsonrpc: "2.0", id, method, params }, c)) as any, call = async (name: string, args?: object) => (await ask("tools/call", { name, arguments: args })).result;
	assert.equal((await ask("initialize", { protocolVersion: "2025-06-18" })).result.protocolVersion, "2025-06-18"); assert.equal(await ask("notifications/initialized", undefined, null), null);
	assert.deepEqual((await ask("tools/list")).result.tools.map((x: any) => [x.name, x.annotations.readOnlyHint]), [["crew_status", true], ["daily_report", true], ["check_token", true]]);
	assert.equal(JSON.parse((await call("crew_status")).content[0].text).open[0].symbol, "AAA"); assert.equal(JSON.parse((await call("daily_report")).content[0].text).closed, 0);
	assert.equal(JSON.parse((await call("check_token", { mint })).content[0].text).checks.length, 8);
	assert.equal((await call("check_token", { mint: "../x" })).isError, true); assert.equal((await call("daily_report", { day: "x" })).isError, true);
	assert.equal((await ask("tools/call", { name: "buy" })).error.code, -32602); assert.equal(((await mcp([], c)) as any).error.code, -32600);
	assert.equal(JSON.stringify(c.saved), before);
});
test("the page answers this computer only", async () => {
	const c = new Crew(fake(), dir()), s = serve({ fetch: app(c).fetch, port: 0, hostname: "127.0.0.1" }); await new Promise<void>((ok) => s.once("listening", ok)); const { port } = s.address() as AddressInfo, own = `127.0.0.1:${port}`;
	const call = (method: string, path: string, headers: Record<string, string>, body = "") => new Promise<{ status: number; text: string }>((ok, no) => { const r = request({ host: "127.0.0.1", port, method, path, headers: { host: own, ...headers } }, (res) => { let text = ""; res.on("data", (x) => (text += x)).on("end", () => ok({ status: res.statusCode!, text })); }); r.on("error", no).end(body); });
	try {
		assert.equal((await call("GET", "/", {})).status, 200); assert.equal((await call("GET", "/api/view", {})).status, 200);
		assert.equal((await call("GET", "/api/view", { host: "evil.example" })).status, 403);
		assert.equal((await call("POST", "/api/start", {})).status, 403); assert.equal((await call("POST", "/api/start", { origin: "https://evil.example" })).status, 403); assert.equal(c.saved.on, false);
		for (const p of ["/../package.json", "/%2e%2e/package.json", "/..%2fcli.js", "/api/constructor", "/server.js"]) { const r = await call("GET", p, {}); assert.ok([400, 404].includes(r.status), p); assert.doesNotMatch(r.text, /crewbot|import /, p); }
		const ping = '{"jsonrpc":"2.0","id":1,"method":"ping"}';
		assert.equal((await call("POST", "/mcp", {}, ping)).status, 200); assert.equal((await call("GET", "/mcp", {})).status, 405); assert.equal((await call("POST", "/mcp", {}, "x")).status, 200);
		assert.equal((await call("POST", "/mcp", { origin: "https://evil.example" }, ping)).status, 403); assert.equal((await call("POST", "/mcp", { host: "evil.example" }, ping)).status, 403); assert.equal((await call("POST", "/mcp/../api/start", {})).status, 403);
		const mine = { origin: `http://${own}` };
		assert.equal((await call("POST", "/api/rules", mine, '{"size":1e9,"x":1}')).status, 200); assert.equal(c.saved.rules.size, 1000); assert.ok(!("x" in c.saved.rules));
		assert.equal((await call("POST", "/api/rules", mine, "[]")).status, 400); assert.equal((await call("POST", "/api/check", mine, '{"mint":"../x"}')).status, 400);
		assert.equal((await call("POST", "/api/rules", mine, `{"a":"${"x".repeat(30_000)}"}`)).status, 413);
		assert.equal((await call("POST", "/api/start", mine)).status, 200); assert.equal(c.saved.on, true);
	} finally { s.close(); }
});
