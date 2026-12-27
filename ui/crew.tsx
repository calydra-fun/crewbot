import { useEffect, useState } from "react";
import { agents, type Room } from "../src/chat.ts";
import { defaults, ruleInfo, styles, usd, type Rules } from "../src/rules.ts";
import { useApi } from "./api.ts";
import { names, plus, Press, tone } from "./parts.tsx";

export function CrewPanel({ go }: { go: (r: Room) => void }) {
	const { v, send } = useApi(), sums = [["Result", plus(v.total), tone(v.total)], ["Today", plus(v.today), tone(v.today)], ["Can lose today", usd(Math.max(0, v.room)), ""]];
	return (
		<section id="crew" aria-label="Crew">
			<div className="stage"><div className="agents">{agents.map((a) => (
				<button key={a} type="button" className="agent" onClick={() => go(a)}><img src={`/crew/${a}.svg`} alt="" className={(v.on && v.voice === a) || v.typing?.agent === a ? "busy" : ""} /><p><b>{names[a]}</b>{v.says[a]}</p></button>
			))}</div></div>
			<div className="sums">{sums.map(([k, n, c]) => <div key={k}><span>{k}</span><b className={`num ${c}`}>{n}</b></div>)}</div>
			{v.address && <div className="wallet"><p><b>Wallet</b>{v.funds && <span className="num">{v.funds.sol.toFixed(4)} {v.mode === "devnet" ? "test SOL" : `SOL · ${usd(v.funds.usdc)} USDC`}</span>}</p><code>{v.address}</code><small>{v.mode === "devnet" ? "Get test SOL at faucet.solana.com. The transactions are real. The results come from live mainnet quotes." : "Real money. Send only what you can lose: USDC for the orders and some SOL for the fees."}</small>{v.order && <small role="status">The {v.order.side} of {v.order.symbol} is on its way.</small>}</div>}
			<details className="rules" open={matchMedia("(min-width: 64rem)").matches}><summary>Rules</summary>
				<div className="styles">{Object.keys(styles).map((s) => <Press key={s} run={() => send("rules", { ...defaults, ...styles[s] })}>{s}</Press>)}</div>
				<label className="ask"><input type="checkbox" checked={v.ask} onChange={(e) => send("ask", { on: e.target.checked })} />Ask me before each order</label>
				{(Object.keys(ruleInfo) as (keyof Rules)[]).map((k) => <Rule key={k} name={k} />)}
			</details>
		</section>
	);
}
function Rule({ name }: { name: keyof Rules }) {
	const { v, send } = useApi(), now = v.rules[name], [label, unit, min, max, help] = ruleInfo[name], [text, set] = useState(String(now)); useEffect(() => set(String(now)), [now]);
	// An empty or wrong value goes back to the last rule. The program puts a value that is too large inside the limits.
	const save = async () => { const n = Number(text); if (!text.trim() || !Number.isFinite(n) || n === now) return set(String(now)); if (!(await send("rules", { [name]: n }))) set(String(now)); else set(String(Math.min(max, Math.max(min, n)))); };
	return <label className="rule"><span>{label}{unit && ` (${unit})`}</span><input inputMode="decimal" value={text} onChange={(e) => set(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /><small>{help}</small></label>;
}
