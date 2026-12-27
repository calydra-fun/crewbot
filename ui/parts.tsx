import { useState, type ReactNode } from "react";
import { MINT, type Room } from "../src/chat.ts";
import type { Case } from "../src/crew.ts";
import { usd } from "../src/rules.ts";
import { useApi, type View } from "./api.ts";

export const names = { crew: "Crew", scout: "Scout", skeptic: "Skeptic", trader: "Trader", keeper: "Keeper" }, face = (r: Room) => (r === "crew" ? "/logo-white.svg" : `/crew/${r}.svg`);
export const plus = (n: number) => (n > 0 ? "+" : "") + usd(n), tone = (n: number) => (n > 0.005 ? "up" : n < -0.005 ? "down" : "mute");
const when = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const states = { sent: "On its way", failed: "No order", bought: "Bought", rejected: "Rejected", waiting: "Waits for you", held: "Held", declined: "Declined" };

export function Press({ cls = "", run, children }: { cls?: string; run: () => Promise<unknown>; children: ReactNode }) {
	const [busy, set] = useState(false);
	return <button type="button" className={`btn ${cls}`} disabled={busy} onClick={async () => { set(true); await run(); set(false); }}>{children}</button>;
}
export function CaseCard({ c }: { c: Case }) {
	const { v, send } = useApi(), bad = c.checks.filter((x) => !x.ok).length;
	return (
		<article className="case">
			<div className="row"><strong>{c.symbol}</strong><span className="mute num">{usd(c.mcap)} cap</span><span className={`state ${c.state}`}>{states[c.state]}</span></div>
			<p className="note">{when(c.at)} · {c.note}</p>
			<details>
				<summary>{bad ? `${bad} of ${c.checks.length} checks failed` : `${c.checks.length} checks passed`}</summary>
				<ul className="checks">{c.checks.map((x) => <li key={x.name}><span role="img" aria-label={x.ok ? "Passed" : "Failed"} className={x.ok ? "up" : "down"}>{x.ok ? "✓" : "✕"}</span><span>{x.name}</span><span className="num">{x.value} <span className="mute">/ {x.limit}</span></span></li>)}</ul>
				<p className="note">{c.reasons.join(" · ")}</p>
				{MINT.test(c.mint) && <a className="addr" href={`https://solscan.io/token/${c.mint}`} target="_blank" rel="noreferrer">Open on Solscan</a>}
			</details>
			{c.state === "waiting" && <div className="act"><Press cls="main" run={() => send("approve", { id: c.id })}>{{ paper: "Paper buy", devnet: "Devnet buy", mainnet: "Buy with real money" }[v.mode]}</Press><Press run={() => send("decline", { id: c.id })}>Decline</Press></div>}
		</article>
	);
}
export function PositionRow({ p }: { p: View["positions"][number] }) {
	const { v, send } = useApi(), sig = p.closed?.sig ?? p.sig;
	return (
		<article className="case">
			<div className="row"><strong>{p.symbol}</strong><span className={`num ${tone(p.result)}`}>{plus(p.result)}</span></div>
			<div className="row note num"><span>{usd(p.usd)} → {usd(p.worth)}</span>{p.closed ? <span>{p.closed.why}, {when(p.closed.at)}</span> : <Press cls="small" run={() => send("close", { id: p.id })}>Close</Press>}</div>
			{sig && <a className="addr" href={`https://solscan.io/tx/${sig}${v.mode === "devnet" ? "?cluster=devnet" : ""}`} target="_blank" rel="noreferrer">{p.closed?.sig ? "Sell" : "Buy"} transaction</a>}
		</article>
	);
}
