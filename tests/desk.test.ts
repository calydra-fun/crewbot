import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { Crew } from "../src/crew.ts";
import { devnet, examine, wallet, type Desk, type Fill, type Order } from "../src/desk.ts";
import type { Market } from "../src/market.ts";
import type { Token } from "../src/rules.ts";
import { change, decode, encode, land, memo, read, USDC, type Meta, type Rpc } from "../src/solana.ts";

const dirs: string[] = [], dir = () => { const d = mkdtempSync(join(tmpdir(), "crewbot-")); dirs.push(d); return d; }; after(() => dirs.forEach((d) => rmSync(d, { recursive: true })));
const mint = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", hash = encode(new Uint8Array(32).fill(7));

test("addresses change to bytes and back", () => {
	for (const a of [mint, USDC, "11111111111111111111111111111111"]) { assert.equal(decode(a).length, 32); assert.equal(encode(decode(a)), a); }
	assert.throws(() => decode("0OIl"), /not a Solana address/);
});
test("the wallet makes one key, keeps it private and signs", async () => {
	const f = join(dir(), "w", "key.json"); assert.throws(() => wallet(f), /cannot read/); const w = wallet(f, true);
	assert.equal(statSync(f).mode & 0o777, 0o600); assert.equal(wallet(f, true).address, w.address);
	const tx = memo(w.address, "hello", hash), r = read(tx); assert.equal(r.payer, w.address); assert.deepEqual([r.signatures, r.signers, r.programs.length], [1, 1, 1]);
	const key = await crypto.subtle.importKey("raw", decode(w.address) as BufferSource, "Ed25519", false, ["verify"]); assert.ok(await crypto.subtle.verify("Ed25519", key, w.sign(r.message) as BufferSource, r.message as BufferSource));
	const n = JSON.parse(readFileSync(f, "utf8")); n[40] ^= 1; writeFileSync(f, JSON.stringify(n)); assert.throws(() => wallet(f), /not a key file/);
	writeFileSync(f, "secret-words"); assert.throws(() => wallet(f), (e: Error) => /not a key file/.test(e.message) && !e.message.includes("secret"));
	chmodSync(f, 0o644); assert.throws(() => wallet(f), /Other users can read/);
});

const me = wallet(join(dir(), "k"), true).address, other = encode(new Uint8Array(32).fill(9));
/** A transaction with one instruction for `program`. */
const tx = (program: string, signers = 1, payer = me) => Uint8Array.from([signers, ...new Array(64 * signers).fill(0), 128, signers, 0, 1, 2, ...decode(payer), ...decode(program), ...decode(hash), 1, 1, 1, 0, 1, 5, 0]);
const meta = (usdc: [number, number], units: [number, number], p: Partial<Meta> = {}): Meta => { const b = (i: 0 | 1) => [{ mint: USDC, owner: me, uiTokenAmount: { amount: String(usdc[i]) } }, { mint, owner: me, uiTokenAmount: { amount: String(units[i]) } }, { mint, owner: other, uiTokenAmount: { amount: String(1e6 * i) } }]; return { err: null, preBalances: [2e9, 1], postBalances: [2e9 - 100_000, 1], preTokenBalances: b(0), postTokenBalances: b(1), ...p }; };
const JUP = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", buy: Order = { side: "buy", mint, symbol: "JUP", usd: 5, raw: "1000" }, sell: Order = { ...buy, side: "sell" };
test("a swap gets a signature only if the simulation shows the order", () => {
	const good = meta([9e6, 4e6], [0, 990]); examine(tx(JUP), good, me, buy, 980n); examine(tx(JUP), meta([0, 49e5], [1000, 0]), me, sell, 48n * 10n ** 5n);
	assert.equal(change(good, me, mint), 990n, "tokens of a different owner do not count");
	const no = (t: Uint8Array, m: Meta, o: Order, least: bigint, why: RegExp) => assert.throws(() => examine(t, m, me, o, least), why);
	no(tx("11111111111111111111111111111111"), good, buy, 980n, /unknown program/);
	no(tx(JUP, 2), good, buy, 980n, /different signer|damaged/); no(tx(JUP, 1, other), good, buy, 980n, /different signer/);
	no(tx(JUP), { ...good, err: { InstructionError: [0, "x"] } }, buy, 980n, /simulation of the swap failed/);
	no(tx(JUP), meta([9e6, 3e6], [0, 990]), buy, 980n, /does not agree/); no(tx(JUP), good, buy, 991n, /does not agree/);
	no(tx(JUP), meta([0, 49e5], [2000, 0]), sell, 1n, /does not agree/); no(tx(JUP), meta([0, 47e5], [1000, 0]), sell, 48n * 10n ** 5n, /does not agree/);
	no(tx(JUP), { ...good, postBalances: [1e9, 1] }, buy, 980n, /network fee/); no(tx(JUP), { ...good, preTokenBalances: null }, buy, 980n, /does not show/);
	const stray = { mint: other, owner: me, uiTokenAmount: { amount: "5" } }; no(tx(JUP), { ...good, preTokenBalances: [...good.preTokenBalances!, stray] }, buy, 980n, /does not agree/);
});
test("the network result: confirmed, failed, too old and not known", async () => {
	const net = (status: object | null, height: number): Rpc => async <T,>(m: string) => (m === "getBlockHeight" ? height : m === "getSignatureStatuses" ? { value: [status] } : "") as T;
	assert.equal(await land(net({ err: null, confirmationStatus: "confirmed" }, 5), "", "", 100, 1), true);
	assert.equal(await land(net({ err: "x", confirmationStatus: "finalized" }, 5), "", "", 100, 1), false);
	assert.equal(await land(net(null, 131), "", "", 100, 1), false);
});
test("devnet without test SOL sends nothing", async () => {
	const seen: string[] = [], call: Rpc = async <T,>(m: string) => { seen.push(m); return { value: 0 } as T; };
	await assert.rejects(devnet(wallet(join(dir(), "k"), true), "", call).make(buy), /faucet\.solana\.com/); assert.deepEqual(seen, ["getBalance"]);
});

const t: Token = { id: mint, name: "A", symbol: "AAA", icon: null, decimals: 6, launchpad: null, price: 1, mcap: 1e6, liq: 5e5, holders: 9000, created: Date.now() - 30 * 36e5, canMint: false, canFreeze: false, top: 10, dev: null, devMints: 1, ch5m: 1, ch1h: 5, ch6h: 7, ch24h: 9, vol1h: 9e4, vol24h: 1e6, buys1h: 9, sells1h: 4, net1h: 70, checked: false };
const market = () => ({ get: 24.5, async board() { return [t]; }, async tokens() { return [t]; }, async facts(_: string, usd: number) { return { token: t, risks: [], rugged: false, quote: { usd, raw: "1000", tokens: 10, back: usd * 0.99 } }; }, async sell() { return this.get; } }) satisfies Market & { get: number };
type Fake = Desk & { sent: Order[]; units: bigint; fill: Fill | null; lost: boolean };
const fake = (mode: Desk["mode"] = "mainnet", address = me) => { const d: Fake = { mode, address, sent: [] as Order[], units: 990n, fill: { usd: 24.9, raw: "990" } as Fill | null, lost: false, async funds() { return { sol: 1, usdc: 100 }; }, async held() { return d.units; }, async make(o: Order) { d.sent.push(o); return { ...o, tx: "tx", sig: `sig${d.sent.length}`, last: 1 }; }, async finish() { if (d.lost) throw new Error("not known"); return d.fill; } }; return d; };

test("mainnet starts careful, asks first and writes the real result", async () => {
	const d = dir(), desk = fake(), m = market(), c = new Crew(m, d, null, desk); assert.equal(c.saved.ask, true); assert.equal(c.saved.rules.size, 25);
	c.start(); await c.tick(); assert.equal(desk.sent.length, 0); assert.equal(c.saved.cases[0].state, "waiting");
	await Promise.all([c.approve(c.saved.cases[0].id), c.approve(c.saved.cases[0].id)]); assert.equal(desk.sent.length, 1);
	const p = c.saved.positions[0]; assert.deepEqual([p.usd, p.raw, p.tokens, p.sig], [24.9, "990", 9.9, "sig1"]); assert.equal(c.saved.cases[0].state, "bought");
	desk.fill = { usd: 20, raw: "990" }; m.get = 15; await c.tick(); assert.deepEqual([c.saved.positions[0].closed!.usd, c.saved.positions[0].closed!.why, c.saved.positions[0].closed!.sig], [20, "stop loss", "sig2"]);
	assert.throws(() => new Crew(m, d), /belong to/); assert.throws(() => new Crew(m, d, null, fake("mainnet", other)), /belong to/);
});
test("a lost connection or a restart never sends the order again", async () => {
	const d = dir(), desk = fake("devnet"), m = market(), c = new Crew(m, d, null, desk); desk.lost = true; c.start(); await c.tick();
	assert.equal(c.saved.cases[0].state, "sent"); assert.equal(c.saved.positions.length, 0); await c.tick(); assert.equal(desk.sent.length, 1); assert.match(c.error!, /not known/);
	const again = new Crew(m, d, null, desk); desk.lost = false; await again.tick(); assert.equal(desk.sent.length, 1); assert.equal(again.saved.positions.length, 1); assert.equal(again.saved.cases[0].state, "bought"); assert.equal(again.saved.order, null);
});
test("an order that the network refuses changes no position", async () => {
	const desk = fake("devnet"), c = new Crew(market(), dir(), null, desk); desk.fill = null; c.start(); await c.tick(); assert.equal(c.saved.cases[0].state, "failed"); assert.equal(c.saved.positions.length, 0); assert.equal(c.saved.order, null);
	desk.make = async () => { throw new Error("no SOL"); }; const k = await c.check(mint); await c.approve(k.id); assert.equal(c.saved.cases[0].note, "no SOL");
});
test("only you can write off tokens that left the wallet", async () => {
	const desk = fake("devnet"), m = market(), c = new Crew(m, dir(), null, desk); c.start(); await c.tick(); desk.units = 0n; m.get = 1; await c.tick(); assert.equal(c.saved.positions[0].closed, undefined);
	await c.close(c.saved.positions[0].id, "you closed it"); assert.equal(c.saved.positions[0].closed!.usd, 0); assert.equal(desk.sent.length, 1);
});
