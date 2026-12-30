import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { complete, Refused } from "./ai.ts";
import { MINT, type Action, type Agent, type Room, type Turn } from "./chat.ts";
import type { Desk, Fill, Order, Sent } from "./desk.ts";
import { apps, ask, isApp, ready, type App } from "./local.ts";
import type { Market } from "./market.ts";
import { blocked, clean, day, defaults, exit, mark, moved, open, profit, reportLine, room as left, scout, skeptic, styles, today, usd, value, type Check, type Facts, type Position, type Rules, type Token } from "./rules.ts";

export type Case = { id: string; at: number; mint: string; symbol: string; name: string; reasons: string[]; checks: Check[]; mcap: number; state: "rejected" | "waiting" | "sent" | "bought" | "failed" | "held" | "declined"; note: string };
export type Msg = { id: string; at: number; room: Room; who: "you" | "app" | Agent; text: string; case?: string };
type Job = { buy: Position; case: string } | { sell: string; why: string };
/** `owner` names the wallet of the books. `order` is on its way to the network. */
export type Saved = { rules: Rules; on: boolean; ask: boolean; cases: Case[]; positions: Position[]; chat: Msg[]; owner: string; order: (Sent & { job: Job }) | null; ai: App | null; /** The last UTC day with a report. */ told: string };
/** Any address that accepts the chat completions format with tools, or an AI program on this computer. */
export type Ai = { url: string; model: string; key?: string } | { app: App; model?: string };

const id = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
export const BY_YOU = "you closed it";
const failed = (c: Check[]) => c.filter((x) => !x.ok).map((x) => x.name.toLowerCase()).join(", ");
const text = (e: unknown) => (e instanceof Error ? e.message : "The request failed.");

/** The crew: it reads the market, applies the rules and writes the books. With no `Desk` it works on paper: no wallet and no transaction. */
export class Crew {
	saved: Saved = { rules: defaults, on: false, ask: false, cases: [], positions: [], chat: [], owner: "paper", order: null, ai: null, told: "" };
	funds: Awaited<ReturnType<Desk["funds"]>> | null = null;
	says: Record<Agent, string> = { scout: "I look for tokens.", skeptic: "I look for problems.", trader: "I send the orders.", keeper: "I watch the exits." };
	voice: Agent = "scout"; error: string | null = null; typing: { room: Room; agent: Agent } | null = null; /** An order that waits, a buy, a close, or a sell that fails. */ notify: (line: string) => void = () => {}; board: Token[] = [];
	private market: Market; private dir: string; private ai: Ai | null; private desk: Desk | null; private sending = false; private counted = 0; private working = false; private closing = new Set<string>(); private quoted = new Map<string, number>();

	constructor(market: Market, dir: string, ai: Ai | null = null, desk: Desk | null = null) {
		this.market = market; this.dir = dir; this.ai = ai; this.desk = desk; const owner = desk ? `${desk.mode} ${desk.address}` : "paper"; mkdirSync(dir, { recursive: true, mode: 0o700 });
		let old: string | null = null; try { old = readFileSync(this.file, "utf8"); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
		// A damaged file stops the start. A silent new start would write over your books.
		if (old !== null) try { const d = JSON.parse(old) as Partial<Saved>; this.saved = { ...this.saved, ...d, rules: clean(d.rules ?? {}) }; } catch { throw new Error(`${this.file} is damaged. Repair it, or move it to a different folder.`); }
		else if (this.mode === "mainnet") this.saved = { ...this.saved, rules: clean({ ...defaults, ...styles.Careful }), ask: true };
		if (old !== null && this.saved.owner !== owner) throw new Error(`The books in ${dir} belong to: ${this.saved.owner}. Now you use: ${owner}. Use --data with a different folder.`);
		this.saved.owner = owner;
	}
	get file() { return join(this.dir, "crew.json"); }
	/** The name of the AI that answers. An address from the start command goes first. */
	get aiName() { const ai = this.brain; return ai ? ("app" in ai ? apps[ai.app].name : ai.model) : null; }
	private get brain(): Ai | null { return this.ai ?? (isApp(this.saved.ai) ? { app: this.saved.ai, model: process.env.AI_MODEL } : null); }
	/** Connects an AI program of this computer, or disconnects it. */
	async connect(app: App | null) { if (app) await ready(app, process.env.AI_MODEL); this.set({ ai: app }); }
	get mode() { return this.desk?.mode ?? "paper"; }

	private set(p: Partial<Saved>) {
		this.saved = { ...this.saved, ...p }; const tmp = `${this.file}.tmp`;
		writeFileSync(tmp, JSON.stringify(this.saved), { mode: 0o600 }); renameSync(tmp, this.file);
	}
	/** One line for each decision. The crew only adds to this file. */
	private log(what: string, data: object) { appendFileSync(join(this.dir, "journal.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), what, ...data })}\n`, { mode: 0o600 }); }
	private say(agent: Agent, line: string) { this.says = { ...this.says, [agent]: line }; this.voice = agent; }
	private post(m: Omit<Msg, "id" | "at">) { this.set({ chat: [...this.saved.chat, { ...m, at: Date.now(), id: id() }].slice(-300) }); }
	private edit(key: string, p: Partial<Case>) { this.set({ cases: this.saved.cases.map((c) => (c.id === key ? { ...c, ...p } : c)) }); }

	start() { if (this.saved.on) return; this.set({ on: true }); this.log("start", {}); this.say("scout", "I look at the boards."); }
	stop() {
		this.set({ on: false, cases: this.saved.cases.map((c) => (c.state === "waiting" ? { ...c, state: "declined", note: "You stopped the crew." } : c)) });
		this.log("stop", {}); this.say("keeper", "Stopped. I do not watch the exits now.");
	}
	setRules(p: Partial<Rules>) { this.set({ rules: clean({ ...this.saved.rules, ...p }) }); this.log("rules", { rules: this.saved.rules }); }
	setAsk(ask: boolean) { this.set({ ask }); }
	clearChat() { this.set({ chat: [] }); }

	/** One case from start to decision. A `manual` case always waits for you. */
	private async run(t: Token, reasons: string[], manual: boolean, room?: Room): Promise<Case | null> {
		this.say("skeptic", `I check ${t.symbol}.`);
		const f = await this.market.facts(t.id, this.saved.rules.size); if (!manual && !this.saved.on) return null;
		const { rules, positions } = this.saved, checks = skeptic(f, rules), bad = checks.filter((c) => !c.ok), at = Date.now();
		const c: Case = { id: id(), at, mint: t.id, symbol: t.symbol, name: t.name, reasons, checks, mcap: f.token.mcap, state: "rejected", note: `Failed: ${failed(checks)}.` };
		if (bad.length) this.say("skeptic", `No to ${t.symbol}. ${bad[0].name}: ${bad[0].value}.`);
		else {
			const why = blocked(positions, t.id, rules, at);
			if (why) { c.state = "held"; c.note = why; this.say("trader", `No order for ${t.symbol}. ${why}`); }
			else if (manual || this.saved.ask) { c.state = "waiting"; c.note = "The Trader waits for your answer."; const line = `Can I buy ${usd(rules.size)} of ${t.symbol}?`; this.say("trader", line); if (!manual) this.notify(`${line} Answer on the page.`); }
			else { c.state = "sent"; c.note = "The order is on its way."; }
		}
		this.set({ cases: [c, ...this.saved.cases].slice(0, 200) });
		if (c.state === "sent") { await this.buy(c.id, f, () => this.saved.on); Object.assign(c, this.saved.cases.find((x) => x.id === c.id)); }
		this.log("case", { case: c });
		if (room || c.state !== "rejected" && c.state !== "held") this.post({ room: room ?? "crew", case: c.id, who: bad.length ? "skeptic" : "trader", text: bad.length ? `No to ${t.symbol}. ${bad.length} of ${checks.length} checks failed.` : c.state === "waiting" ? `${t.symbol} passed ${checks.length} checks. Do you want ${this.kind} of ${usd(rules.size)}?` : c.state === "held" ? `${t.symbol} passed, but I send no order. ${c.note}` : `${t.symbol} passed. ${c.note}` });
		return c;
	}
	private get kind() { return { paper: "a paper buy", devnet: "a devnet buy with no real money", mainnet: "a real buy" }[this.mode]; }
	private async buy(key: string, f: Facts, go = () => true) {
		const p = open(f.token, f.quote!, Date.now());
		try { await this.trade({ side: "buy", mint: p.mint, symbol: p.symbol, usd: p.usd, raw: p.raw }, { buy: p, case: key }, go); }
		catch (e) { if (!this.saved.order) this.edit(key, { state: "failed", note: text(e) }); this.say("trader", `${p.symbol}: ${text(e)}`); }
	}
	/** One order at a time. A signed order goes to the disk first, so a restart cannot send a second one. */
	private async trade(o: Order, job: Job, go = () => true) {
		if (!this.desk) return this.settle(job, o);
		if (this.sending || this.saved.order) throw new Error("An order is on its way. Wait for it."); this.sending = true;
		try {
			const sent = await this.desk.make(o); if (!go()) throw new Error("You stopped the crew. No order.");
			this.set({ order: { ...sent, job } }); this.log("send", { side: o.side, mint: o.mint, usd: o.usd, sig: sent.sig }); this.settle(job, await this.desk.finish(sent), sent.sig);
		} finally { this.sending = false; }
	}
	/** An order from before a restart or a lost connection: find its result. */
	private async resume() {
		const s = this.saved.order; if (!s || !this.desk || this.sending) return; this.sending = true;
		try { this.settle(s.job, await this.desk.finish(s), s.sig); } finally { this.sending = false; }
	}
	private settle(job: Job, fill: Fill | null, sig?: string) {
		const lost = "The network did not take the order. No token moved."; this.counted = 0;
		if ("buy" in job) {
			if (!fill) { this.set({ order: null }); this.edit(job.case, { state: "failed", note: lost }); this.log("failed", { sig }); return this.say("trader", lost); }
			const q = job.buy, tokens = (q.tokens * Number(fill.raw)) / Number(q.raw), p: Position = { ...q, usd: fill.usd, raw: fill.raw, tokens, entry: fill.usd / tokens, ...(sig && { sig }) }, note = `${this.desk ? "Order" : "Paper order"}: ${usd(p.usd)} of ${p.symbol}.`;
			this.set({ order: null, positions: [p, ...this.saved.positions], cases: this.saved.cases.map((c) => (c.id === job.case ? { ...c, state: "bought", note } : c)) }); this.log("buy", { position: p }); this.notify(note); return this.say("trader", note);
		}
		const p = this.saved.positions.find((x) => x.id === job.sell); if (!fill || !p) { this.set({ order: null }); this.log("failed", { sig }); return this.say("keeper", lost); }
		const closed = { at: Date.now(), usd: fill.usd, why: job.why, ...(sig && { sig }) }; this.set({ order: null, positions: this.saved.positions.map((x) => (x.id === p.id ? { ...x, closed } : x)) }); this.log("sell", { position: p.id, closed });
		const line = `Closed ${p.symbol}: ${job.why}. ${closed.usd >= p.usd ? "Profit" : "Loss"} ${usd(Math.abs(closed.usd - p.usd))}.`; this.say("keeper", line); this.notify(line); this.post({ room: "crew", who: "keeper", text: line });
	}
	async check(mint: string, room?: Room): Promise<Case> {
		const [t] = await this.market.tokens([mint]); if (!t) throw new Error("Jupiter does not list this token.");
		return (await this.run(t, ["You asked for this check"], true, room))!;
	}
	/** The price can move while a case waits, so the Skeptic checks it again. */
	async approve(key: string) {
		const c = this.saved.cases.find((x) => x.id === key); if (c?.state !== "waiting") throw new Error("This order does not wait for an answer.");
		const f = await this.market.facts(c.mint, this.saved.rules.size), cur = this.saved.cases.find((x) => x.id === key); if (cur?.state !== "waiting") return;
		const checks = skeptic(f, this.saved.rules), why = blocked(this.saved.positions, c.mint, this.saved.rules, Date.now()) ?? moved(c.mcap, f.token.mcap, this.saved.rules), n: Case = { ...cur, checks };
		if (checks.some((x) => !x.ok)) { n.state = "rejected"; n.note = `Failed the second check: ${failed(checks)}.`; } else if (why) { n.state = "held"; n.note = why; } else { n.state = "sent"; n.note = "The order is on its way."; }
		this.edit(key, n); if (n.state === "sent") await this.buy(key, f); this.log("answer", { case: this.saved.cases.find((x) => x.id === key) });
	}
	decline(key: string) { if (this.saved.cases.find((x) => x.id === key)?.state === "waiting") { this.edit(key, { state: "declined", note: "You said no." }); this.log("answer", { case: key, state: "declined" }); } }

	async close(key: string, why: string) {
		const p = this.saved.positions.find((x) => x.id === key); if (!p || p.closed || this.closing.has(key)) return; this.closing.add(key);
		try {
			let raw = p.raw;
			if (this.desk) {
				const held = await this.desk.held(p.mint);
				if (!held) { if (why !== BY_YOU) throw new Error(`The wallet does not hold ${p.symbol}. Close it on the page.`); return this.settle({ sell: key, why: "the tokens are not in the wallet" }, { usd: 0, raw: "0" }); }
				if (held < BigInt(raw)) raw = String(held);
			}
			await this.trade({ side: "sell", mint: p.mint, symbol: p.symbol, usd: await this.market.sell(p.mint, raw), raw }, { sell: key, why });
		} finally { this.closing.delete(key); }
	}

	/** One round: read the board, value the positions, close, then look at one new token. */
	async tick() {
		if (this.working) return; this.working = true;
		try {
			await this.resume(); if (this.desk && Date.now() - this.counted > 60_000) { this.funds = await this.desk.funds(); this.counted = Date.now(); }
			this.board = await this.market.board(); this.error = null; await this.marks(); this.tell(day(Date.now() - 864e5));
			if (!this.saved.on) return;
			for (const p of this.saved.positions) { const why = !p.closed && exit(p, this.saved.rules, Date.now()); if (why && this.saved.on) await this.close(p.id, why).catch((e) => { const line = `I cannot sell ${p.symbol} now. ${text(e)}`; if (this.says.keeper !== line) this.notify(line); this.say("keeper", line); }); }
			if (this.sending || this.saved.order) return;
			const now = Date.now(), full = blocked(this.saved.positions, "", this.saved.rules, now); if (full) return this.say("scout", `I wait. ${full}`);
			const seen = new Set(this.saved.cases.filter((c) => now - c.at < 6 * 36e5).map((c) => c.mint)), best = this.matches(now).filter((x) => !seen.has(x.t.id))[0];
			if (!best) return this.say("scout", `I looked at ${this.board.length} tokens. No new match.`);
			this.say("scout", `Look at ${best.t.symbol}. ${best.s.reasons[0]}.`); await this.run(best.t, best.s.reasons, false);
		} catch (e) { this.error = text(e); } finally { this.working = false; }
	}
	/** The Keeper reports each UTC day one time, also after a restart. */
	private tell(on: string) {
		if (this.saved.told >= on) return; const line = reportLine(this.saved.positions, on); this.set({ told: on });
		if (line) { this.log("report", { day: on, line }); this.post({ room: "crew", who: "keeper", text: line }); this.notify(line); }
	}
	/** The checks of one token. It makes no case. */
	async look(mint: string) { const f = await this.market.facts(mint, this.saved.rules.size); return { token: f.token, checks: skeptic(f, this.saved.rules) }; }
	matches(now: number) {
		return [...new Map(this.board.map((t) => [t.id, t])).values()].flatMap((t) => { const s = scout(t, this.saved.rules, now); return s ? [{ t, s }] : []; }).sort((a, b) => b.s.score - a.s.score);
	}
	/** An open position is worth what a sell gives now. A board price can show a profit that does not exist.
	 *  shortcut: four quotes in one round, the longest wait first. Raise it when the quote source has an API key. */
	private async marks() {
		const next = this.saved.positions.filter((p) => !p.closed).sort((a, b) => (this.quoted.get(a.id) ?? 0) - (this.quoted.get(b.id) ?? 0)).slice(0, 4), at = new Map<string, number>();
		await Promise.all(next.map(async (p) => { this.quoted.set(p.id, Date.now()); try { at.set(p.id, (await this.market.sell(p.mint, p.raw)) / p.tokens); } catch { /* the last price stays */ } }));
		if (at.size) this.set({ positions: this.saved.positions.map((p) => (!p.closed && at.has(p.id) ? mark(p, at.get(p.id)!) : p)) });
	}

	/** What the AI can see: the rules, the books, the last cases and the board. */
	private snapshot() {
		const { on, ask, rules, positions, cases } = this.saved, now = Date.now(), short = (t: Token) => ({ a: t.id, sym: t.symbol, mcap: Math.round(t.mcap), liq: Math.round(t.liq), holders: t.holders, ageH: Math.round((now - t.created) / 36e4) / 10, ch1h: Math.round(t.ch1h * 10) / 10, vol1h: Math.round(t.vol1h), net1h: t.net1h });
		return JSON.stringify({
			mode: this.mode, crewRuns: on, askFirst: ask, rules, todayUsd: +today(positions, now).toFixed(2), roomTodayUsd: +left(positions, rules, now).toFixed(2),
			open: positions.filter((p) => !p.closed).map((p) => ({ a: p.mint, sym: p.symbol, paid: p.usd, now: +value(p).toFixed(2) })), closed: positions.filter((p) => p.closed).slice(0, 8).map((p) => ({ sym: p.symbol, result: +profit(p).toFixed(2), why: p.closed!.why })),
			cases: cases.slice(0, 12).map((c) => ({ a: c.mint, sym: c.symbol, state: c.state, note: c.note.slice(0, 120), ...(c.state === "rejected" ? { fails: c.checks.filter((x) => !x.ok).map((x) => `${x.name}: ${x.value}, rule ${x.limit}`) } : {}) })),
			match: this.matches(now).slice(0, 8).map((x) => short(x.t)), trending: [...this.board].sort((a, b) => b.vol1h - a.vol1h).slice(0, 12).map(short),
		}).slice(0, 12_000);
	}
	private async act(a: Action, room: Room): Promise<string> {
		if (a.do === "start") { if (this.mode === "mainnet") return "Not done. The crew uses real money, so only the user can press Start."; this.start(); return "The crew runs."; }
		if (a.do === "stop") { this.stop(); return "The crew stopped. Waiting orders are declined."; }
		if (a.do === "look") { const { token: t, checks } = await this.look(a.token!); return JSON.stringify({ token: t.symbol, mcap: t.mcap, liq: t.liq, holders: t.holders, ch1h: t.ch1h, ch24h: t.ch24h, vol1h: t.vol1h, checks: checks.map((c) => `${c.name}: ${c.value} (${c.ok ? "ok" : `fails, rule ${c.limit}`})`) }); }
		const c = await this.check(a.token!, room);
		return `Check of ${c.symbol}: ${c.state}. ${c.note} ${c.checks.map((x) => `${x.name}: ${x.value} (${x.ok ? "ok" : `fails, rule ${x.limit}`})`).join("; ")}. The user sees this result as a card.`;
	}
	/** A token address needs no AI: the Skeptic checks it. All other messages go to your AI. */
	async talk(room: Room, line: string) {
		if (this.typing) throw new Error("The crew writes an answer. Wait for it.");
		const mint = line.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/)?.[0], first: Agent = room === "crew" ? "scout" : room;
		this.post({ room, who: "you", text: line }); this.typing = { room, agent: first };
		try {
			const ai = this.brain;
			if (!ai) {
				if (mint && MINT.test(mint)) await this.check(mint, room); else this.post({ room, who: "app", text: "No AI is connected. Press Connect below. Token addresses work without an AI." });
				return;
			}
			const notes: string[] = [];
			for (let i = 0; i < 3; i++) {
				const turns: Turn[] = [...this.saved.chat.filter((m) => m.room === room && m.who !== "app").slice(-16).map((m) => ({ who: m.who, text: m.text })), ...notes.map((n) => ({ who: "app" as const, text: n }))];
				const q = { room, turns, data: this.snapshot(), last: i === 2 };
				const r = "app" in ai ? await ask(ai.app, ai.model, q) : await complete(ai.url, ai.key ? { authorization: `Bearer ${ai.key}` } : {}, { model: ai.model }, q, 120_000);
				for (const m of r.say) this.post({ room, who: m.agent, text: m.text });
				if (!r.actions.length) break;
				for (const a of r.actions) notes.push(await this.act(a, room).catch((e) => `${a.do} failed: ${text(e)}`));
			}
		} catch (e) { this.post({ room, who: "app", text: e instanceof Refused ? (e.status === 401 || e.status === 403 ? "The AI service refused the key. Examine AI_KEY." : `The AI service gave no answer${e.status ? ` (${e.status})` : ""}. ${e.message.slice(0, 200)}`.trim()) : text(e) }); } finally { this.typing = null; }
	}
	/** All that the page shows. */
	view() {
		const { positions, rules, order, owner: _, ...s } = this.saved, now = Date.now(), sum = (ps: Position[]) => ps.reduce((a, p) => a + profit(p), 0);
		return { ...s, rules, positions: positions.slice(0, 100).map((p) => ({ ...p, worth: value(p), result: profit(p) })), total: sum(positions), today: today(positions, now), room: left(positions, rules, now), says: this.says, voice: this.voice, error: this.error, typing: this.typing, looked: this.board.length, ai: this.aiName, app: this.ai ? null : this.saved.ai, mode: this.mode, address: this.desk?.address ?? null, funds: this.funds, order: order && { side: order.side, symbol: order.symbol, sig: order.sig } };
	}
}
