import assert from "node:assert/strict";
import { test } from "node:test";
import { blocked, clean, defaults as r, exit, mark, moved, open, profit, scout, skeptic, today, type Facts, type Quote, type Token } from "../src/rules.ts";

const now = Date.UTC(2026, 11, 26, 12), h = 36e5;
const t: Token = { id: "A", name: "A", symbol: "A", icon: null, decimals: 6, launchpad: null, price: 1, mcap: 1e6, liq: 50_000, holders: 900, created: now - 5 * h, canMint: false, canFreeze: false, top: 20, dev: null, devMints: 1, ch5m: 1, ch1h: 5, ch6h: 7, ch24h: 9, vol1h: 9000, vol24h: 1e5, buys1h: 9, sells1h: 4, net1h: 7, checked: false };
const q: Quote = { usd: 50, raw: "49000000", tokens: 49, back: 49 };
const f = (x: Partial<Facts> = {}, y: Partial<Token> = {}): Facts => ({ token: { ...t, ...y }, risks: [], rugged: false, quote: q, ...x });
const bad = (x: Facts) => skeptic(x, r).filter((c) => !c.ok).map((c) => c.name);

test("scout ignores wrong age, falling price and empty data", () => {
	assert.ok(scout(t, r, now));
	for (const x of [{ created: 0 }, { created: now - h / 2 }, { created: now - 31 * 24 * h }, { ch1h: -1 }, { net1h: 0 }, { price: 0 }, { liq: 100 }, { holders: 2 }, { price: NaN }]) assert.equal(scout({ ...t, ...x }, r, now), null, JSON.stringify(x));
});
test("skeptic passes a clean token and rejects each problem", () => {
	assert.deepEqual(bad(f()), []);
	assert.deepEqual(bad(f({}, { liq: 100 })), ["Liquidity"]);
	assert.deepEqual(bad(f({}, { canMint: true, canFreeze: true })), ["New supply", "Freeze"]);
	assert.deepEqual(bad(f({ risks: [{ name: "X", level: "danger", text: "" }] })), ["Contract risks"]);
	assert.deepEqual(bad(f({ quote: { ...q, back: 40 } })), ["Exit cost"]);
});
test("skeptic rejects when data is missing", () => assert.deepEqual(bad(f({ risks: null, quote: null }, { top: null })), ["Top holders", "Contract risks", "Exit cost"]));
test("trader stays inside the limits", () => {
	const p = open(t, q, now);
	assert.equal(blocked([], "B", r, now), null);
	assert.match(blocked([p], "A", r, now)!, /already/);
	assert.match(blocked([p, p, p, p], "B", r, now)!, /limit/);
	const lost = { ...p, closed: { at: now, usd: -45, why: "" } }; // 95 lost today, one more stop is 10
	assert.match(blocked([lost], "B", r, now)!, /daily loss/);
	assert.equal(blocked([{ ...lost, closed: { ...lost.closed, at: now - 24 * h } }], "B", r, now), null);
	// ten positions at the limit size cannot lose more than the daily limit at the stop
	let ps = [] as ReturnType<typeof open>[]; const wide = { ...r, maxOpen: 10, stop: 50 };
	for (let i = 0; i < 10; i++) if (!blocked(ps, `T${i}`, wide, now)) ps = [...ps, open({ ...t, id: `T${i}` }, q, now)];
	assert.equal(ps.length, 4);
});
test("keeper closes at the stop and at the target", () => {
	assert.equal(profit(open({ ...t, price: 9 }, q, now)), -1); // a new position is worth its sell quote, not the board price
	const p = open(t, q, now), at = (price: number) => exit({ ...p, price }, r, now);
	assert.equal(at(p.entry), null); assert.equal(at(p.entry * 0.79), "stop loss"); assert.equal(at(p.entry * 1.41), "profit target");
	assert.ok(Math.abs(profit({ ...p, price: p.entry })) < 1e-9);
	assert.equal(today([{ ...p, closed: { at: now, usd: 60, why: "" } }], now), 10);
});
test("the newer limits: trailing stop, longest hold, a wait before the next buy, and the price rise", () => {
	const p = open(t, q, now), at = (x: number, y: number, over = {}, later = 0) => exit(mark(mark(p, p.entry * x), p.entry * y), { ...r, ...over }, now + later);
	assert.equal(at(1.3, 1.12), null); assert.equal(at(1.3, 1.1), "trailing stop"); assert.equal(at(1.14, 0.9), null, "the gain was too small");
	assert.equal(at(1.3, 1.1, { trail: 0 }), null); assert.equal(at(1.3, 0.7), "stop loss");
	assert.equal(at(1, 1, {}, 23.9 * h), null); assert.equal(at(1, 1, {}, 24 * h), "time limit"); assert.equal(at(1, 1, { hold: 0 }, 999 * h), null);
	const done = { ...p, closed: { at: now - 2 * h, usd: 50, why: "" } };
	assert.match(blocked([done], p.mint, r, now)!, /again in 10 h/); assert.equal(blocked([done], "B", r, now), null);
	assert.equal(blocked([done], p.mint, { ...r, cool: 0 }, now), null); assert.equal(blocked([done], p.mint, r, now + 10 * h), null);
	assert.match(moved(1, 1.06, r)!, /6\.0%/); assert.equal(moved(1, 1.04, r), null); assert.equal(moved(1, 0.5, r), null); assert.equal(moved(1, 9, { ...r, move: 0 }), null);
	const { trail, hold, cool, move, ...old } = r; // rules from before these limits do not change
	assert.deepEqual(clean(old), { ...r, trail: 0, hold: 0, cool: 0, move: 0 }); assert.deepEqual(clean(r), r); assert.deepEqual(clean({}), r);
});
test("rules stay in range", () => {
	assert.deepEqual(clean({ ...r, size: 1e9, stop: NaN, maxOpen: -3 }), { ...r, size: 1000, maxOpen: 1 });
});
