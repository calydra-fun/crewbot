import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Crew } from "../src/crew.ts";
import { message, send, wrong } from "../src/notify.ts";
import type { Token } from "../src/rules.ts";

test("each chat app gets its own format, and a token name cannot call a channel", () => {
	assert.deepEqual(message("https://discord.com/api/webhooks/1/x", "@everyone")[1], { content: "@everyone", allowed_mentions: { parse: [] }, flags: 4 });
	assert.deepEqual(message("https://hooks.slack.com/services/x", "<!channel> & A")[1], { text: "&lt;!channel&gt; &amp; A" });
	const [url, body] = message("https://api.telegram.org/bot1:x/sendMessage?chat_id=-42", "hi"); assert.equal(url, "https://api.telegram.org/bot1:x/sendMessage"); assert.equal((body as { chat_id: string }).chat_id, "-42");
	for (const bad of ["x", "http://example.com/a", "file:///etc/passwd", "https://api.telegram.org/bot1:SECRET/sendMessage"]) { assert.ok(wrong(bad), bad); assert.doesNotMatch(wrong(bad)!, /SECRET/); }
	assert.equal(wrong("https://discord.com/api/webhooks/1/x"), null); assert.equal(wrong("http://127.0.0.1:9/a"), null);
});
test("the crew tells you about an order that waits, a buy and a close. A dead chat app does not stop it", async () => {
	const got: string[] = [], s = createServer((q, r) => { let b = ""; q.on("data", (d) => (b += d)).on("end", () => { got.push(JSON.parse(b).text); r.writeHead(got.length > 1 ? 500 : 200).end(); }); }); await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
	const to = `http://127.0.0.1:${(s.address() as AddressInfo).port}/x`;
	assert.equal(await send(to, "one"), null); assert.match((await send(to, "two"))!, /500/); assert.deepEqual(got, ["one", "two"]); await new Promise((ok) => s.close(ok));
	assert.match((await send(to, "three"))!, /did not answer/);

	const mint = "So11111111111111111111111111111111111111112", dir = mkdtempSync(join(tmpdir(), "calydra-")), lines: string[] = [];
	const t: Token = { id: mint, name: "A", symbol: "AAA", icon: null, decimals: 6, launchpad: null, price: 1, mcap: 1e6, liq: 50_000, holders: 900, created: Date.now() - 5 * 36e5, canMint: false, canFreeze: false, top: 20, dev: null, devMints: 1, ch5m: 1, ch1h: 5, ch6h: 7, ch24h: 9, vol1h: 9000, vol24h: 9000, buys1h: 90, sells1h: 40, net1h: 50, checked: false };
	let sell = async () => 49; const c = new Crew({ async board() { return [t]; }, async tokens() { return [t]; }, async facts(_, size) { return { token: t, risks: [], rugged: false, quote: { usd: size, raw: "50", tokens: 50, back: size * 0.98 } }; }, sell: () => sell() }, dir);
	c.notify = (line) => lines.push(line); c.setAsk(true); c.start();
	try {
		await c.tick(); assert.deepEqual(lines, ["Can I buy $50.00 of AAA? Answer on the page."]);
		t.mcap = 1.06e6; await c.approve(c.saved.cases[0].id); assert.equal(c.saved.cases[0].state, "held"); assert.match(c.saved.cases[0].note, /price rose \+6\.0%/); assert.equal(c.saved.positions.length, 0);
		await c.approve((await c.check(mint)).id); assert.deepEqual(lines.slice(1), ["Paper order: $50.00 of AAA."], "your own check sends no question");
		sell = async () => 60; await c.tick(); sell = async () => 50; await c.tick();
		assert.equal(c.saved.positions[0].closed!.why, "trailing stop"); assert.match(lines[2], /Closed AAA: trailing stop/); assert.equal(lines.length, 3);
		assert.match((await c.check(mint)).note, /again in 12 h/);
	} finally { rmSync(dir, { recursive: true }); }
});
