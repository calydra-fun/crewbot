/** The crew rules. Pure functions: no network, no storage, no model. A limit here cannot be changed by a prompt. */
export type Token = {
	id: string; name: string; symbol: string; icon: string | null; decimals: number; launchpad: string | null;
	price: number; mcap: number; liq: number; holders: number; created: number;
	canMint: boolean; canFreeze: boolean; top: number | null; dev: number | null; devMints: number | null;
	ch5m: number; ch1h: number; ch6h: number; ch24h: number; vol1h: number; vol24h: number; buys1h: number; sells1h: number; net1h: number; checked: boolean;
};
export type Risk = { name: string; level: string; text: string };
export type Quote = { usd: number; raw: string; tokens: number; back: number };
export type Facts = { token: Token; risks: Risk[] | null; rugged: boolean; quote: Quote | null };
export type Rules = { size: number; maxLoss: number; maxOpen: number; minLiq: number; minHolders: number; maxTop: number; maxDev: number; maxExit: number; minAge: number; maxAge: number; stop: number; target: number };
export type Check = { name: string; ok: boolean; value: string; limit: string };
export type Position = { id: string; mint: string; symbol: string; at: number; usd: number; raw: string; tokens: number; entry: number; price: number; sig?: string; closed?: { at: number; usd: number; why: string; sig?: string } };

export const defaults: Rules = { size: 50, maxLoss: 100, maxOpen: 4, minLiq: 15_000, minHolders: 300, maxTop: 35, maxDev: 5, maxExit: 5, minAge: 1, maxAge: 30, stop: 20, target: 40 };
export const styles: Record<string, Partial<Rules>> = {
	Careful: { size: 25, maxOpen: 3, maxLoss: 25, minLiq: 50_000, minHolders: 1000, maxTop: 25, maxDev: 2, maxExit: 3, stop: 15, target: 25 },
	Balanced: {},
	Bold: { size: 100, maxOpen: 6, maxLoss: 250, minLiq: 8000, minHolders: 150, maxTop: 45, maxDev: 10, maxExit: 8, stop: 30, target: 80 },
};
/** name, unit, lowest, highest, help */
export const ruleInfo: Record<keyof Rules, [string, string, number, number, string]> = {
	size: ["Order size", "$", 5, 1000, "The Trader never sends a larger order."],
	maxLoss: ["Daily loss limit", "$", 5, 5000, "The Trader stops for the day at this loss."],
	maxOpen: ["Open positions", "", 1, 10, "The most tokens the crew can hold."],
	stop: ["Stop loss", "%", 5, 90, "The Keeper closes a position at this loss."],
	target: ["Profit target", "%", 5, 500, "The Keeper closes a position at this profit."],
	minLiq: ["Lowest liquidity", "$", 1000, 1_000_000, "The Skeptic rejects a smaller pool."],
	minHolders: ["Fewest holders", "", 10, 100_000, "The Skeptic rejects a token with fewer holders."],
	maxTop: ["Top holders", "%", 5, 100, "The largest share that the top holders can own."],
	maxDev: ["Developer share", "%", 0, 100, "The largest share that the developer can own."],
	maxExit: ["Exit cost", "%", 1, 50, "The most you can lose if you buy and sell immediately."],
	minAge: ["Lowest age", "hours", 0, 720, "The Scout ignores younger tokens."],
	maxAge: ["Highest age", "days", 1, 3650, "The Scout ignores older tokens."],
};

export const usd = (n: number) => { const a = Math.abs(n), s = n < 0 ? "-" : ""; return s + "$" + (a >= 1e9 ? (a / 1e9).toFixed(1) + "B" : a >= 1e6 ? (a / 1e6).toFixed(1) + "M" : a >= 1e4 ? (a / 1e3).toFixed(0) + "K" : a >= 1e3 ? (a / 1e3).toFixed(1) + "K" : a.toFixed(a >= 100 || a === 0 ? 0 : 2)); };
export const pct = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(Math.abs(n) >= 100 ? 0 : 1)}%`;
export const exitCost = (q: Quote) => (1 - q.back / q.usd) * 100;

/** Scout: null when the token does not match, else a score and the reasons. */
export function scout(t: Token, r: Rules, now: number): { score: number; reasons: string[] } | null {
	const hours = (now - t.created) / 36e5;
	if (!t.created || hours < r.minAge || hours > r.maxAge * 24) return null;
	if (t.liq < r.minLiq || t.holders < r.minHolders || !(t.price > 0) || t.net1h <= 0 || t.ch1h <= 0 || t.vol1h < 1000) return null;
	const turnover = t.vol1h / Math.max(t.liq, 1);
	return { score: Math.min(turnover, 3) * 20 + Math.min(t.net1h, 200) / 5 + Math.min(t.ch1h, 50) / 2, reasons: [`${usd(t.vol1h)} traded in the last hour`, `${t.net1h} more buyers than sellers`, `price ${pct(t.ch1h)} in one hour`] };
}

/** Skeptic: missing data fails. One failed check rejects the token. */
export function skeptic(f: Facts, r: Rules): Check[] {
	const t = f.token, no = "No data", c = (name: string, v: number | null, ok: (v: number) => boolean, show: (v: number) => string, limit: string): Check => v === null || !Number.isFinite(v) ? { name, ok: false, value: no, limit } : { name, ok: ok(v), value: show(v), limit };
	const danger = f.risks?.filter((x) => x.level === "danger") ?? [], p1 = (v: number) => `${v.toFixed(1)}%`;
	return [
		c("Liquidity", t.liq, (v) => v >= r.minLiq, usd, `at least ${usd(r.minLiq)}`),
		c("Holders", t.holders, (v) => v >= r.minHolders, (v) => v.toLocaleString("en-US"), `at least ${r.minHolders.toLocaleString("en-US")}`),
		c("Top holders", t.top, (v) => v <= r.maxTop, p1, `at most ${r.maxTop}%`),
		// Jupiter leaves this field out when the developer holds nothing.
		c("Developer share", t.dev ?? 0, (v) => v <= r.maxDev, p1, `at most ${r.maxDev}%`),
		{ name: "New supply", ok: !t.canMint, value: t.canMint ? "Can be minted" : "Locked", limit: "locked" },
		{ name: "Freeze", ok: !t.canFreeze, value: t.canFreeze ? "Wallets can be frozen" : "Off", limit: "off" },
		{ name: "Contract risks", ok: !!f.risks && !danger.length && !f.rugged, value: !f.risks ? no : f.rugged ? "Marked as a rug" : danger.length ? danger.map((x) => x.name).join(", ") : "None found", limit: "no danger flag" },
		c("Exit cost", f.quote ? exitCost(f.quote) : null, (v) => v <= r.maxExit, p1, `at most ${r.maxExit}%`),
	];
}

const day = (n: number) => new Date(n).toISOString().slice(0, 10);
export const value = (p: Position) => p.closed ? p.closed.usd : p.tokens * p.price;
export const profit = (p: Position) => value(p) - p.usd;
/** Closed results of today (UTC) plus the open result now. */
export const today = (ps: Position[], now: number) => ps.filter((p) => !p.closed || day(p.closed.at) === day(now)).reduce((s, p) => s + profit(p), 0);

/** The loss that is still possible today if each open position falls to its stop loss. Below zero: no room. */
export function room(ps: Position[], r: Rules, now: number): number {
	const risk = ps.filter((p) => !p.closed).reduce((s, p) => s + p.usd * r.stop / 100, 0), done = ps.filter((p) => p.closed && day(p.closed.at) === day(now)).reduce((s, p) => s + profit(p), 0);
	return r.maxLoss + done - risk;
}

/** Trader: the reason to not send the order, or null. */
export function blocked(ps: Position[], mint: string, r: Rules, now: number): string | null {
	const open = ps.filter((p) => !p.closed);
	if (open.some((p) => p.mint === mint)) return "The crew already holds this token.";
	if (open.length >= r.maxOpen) return `The crew holds ${open.length} tokens. That is your limit.`;
	// The worst case counts: every open position, and this order, can fall to the stop loss.
	if (r.size * r.stop / 100 > room(ps, r, now)) return `This order can go past your daily loss limit of ${usd(r.maxLoss)}.`;
	return null;
}
export const open = (t: Token, q: Quote, at: number): Position => ({ id: `${t.id}-${at}`, mint: t.id, symbol: t.symbol, at, usd: q.usd, raw: q.raw, tokens: q.tokens, entry: q.usd / q.tokens, price: q.back / q.tokens });

/** Keeper: why to close now, or null. */
export function exit(p: Position, r: Rules): string | null {
	const c = (value(p) / p.usd - 1) * 100;
	return c <= -r.stop ? "stop loss" : c >= r.target ? "profit target" : null;
}
/** Keep a rule inside its range. NaN gives the default. */
export const clean = (r: Partial<Rules>): Rules => Object.fromEntries(Object.entries(ruleInfo).map(([k, [, , lo, hi]]) => { const v = Number(r[k as keyof Rules] ?? NaN); return [k, Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : defaults[k as keyof Rules]]; })) as Rules;
