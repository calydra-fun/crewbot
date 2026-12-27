import { useLayoutEffect, useRef, useState } from "react";
import { agents, type Room } from "../src/chat.ts";
import { useApi, type View } from "./api.ts";
import { CaseCard, face, names, Press } from "./parts.tsx";

// The names are here again because src/local.ts starts programs, and the page cannot load it.
const brains: Record<NonNullable<View["app"]>, string> = { codex: "Codex", opencode: "OpenCode" };
const quick: Record<Room, string[]> = { crew: ["Which tokens match the rules now?", "How are my positions?", "What did you reject, and why?"], scout: ["Which tokens match the rules now?", "What trends now?"], skeptic: ["What did you reject, and why?", "Which rule rejects the most?"], trader: ["How much can I lose today?", "Do orders wait for me?"], keeper: ["How are my positions?", "What was the result today?"] };

export function Chat({ room, go, shown }: { room: Room; go: (r: Room) => void; shown: boolean }) {
	const { v, send } = useApi(), [text, set] = useState(""), box = useRef<HTMLDivElement>(null), low = useRef(true), msgs = v.chat.filter((m) => m.room === room), typing = v.typing?.room === room ? v.typing.agent : null, last = msgs.at(-1)?.id;
	useLayoutEffect(() => { low.current = true; }, [room, shown]);
	// Follow new messages only when the reader is at the end.
	useLayoutEffect(() => { if (low.current && box.current) box.current.scrollTop = box.current.scrollHeight; }, [room, shown, last, typing]);
	return (
		<section id="chat" aria-label="Chat">
			<nav className="rooms" aria-label="Rooms">{(["crew", ...agents] as Room[]).map((r) => <button key={r} type="button" aria-current={r === room} onClick={() => go(r)}><img src={face(r)} alt="" />{names[r]}</button>)}</nav>
			<div className="log" ref={box} role="log" tabIndex={0} aria-label="Messages" onScroll={(e) => { const b = e.currentTarget; low.current = b.scrollHeight - b.scrollTop - b.clientHeight < 80; }}>
				{!msgs.length && !typing && <div className="empty"><img src={face(room)} alt="" /><b>{room === "crew" ? "Talk to the crew" : `Talk to the ${names[room]}`}</b>Paste a token address. The Skeptic does eight checks.{v.ai ? ` ${v.ai} answers your questions.` : " To ask questions, connect an AI program of this computer. It uses your subscription."}</div>}
				{msgs.map((m) => {
					if (m.who === "you" || m.who === "app") return <p key={m.id} className={m.who}>{m.text}</p>;
					const c = m.case && v.cases.find((x) => x.id === m.case);
					return <div key={m.id} className="msg"><img src={face(m.who)} alt="" /><div><b className={m.who}>{names[m.who]}</b><p>{m.text}</p>{c && <CaseCard c={c} />}</div></div>;
				})}
				{typing && <p className="app">{names[typing]} writes…</p>}
			</div>
			<div className="quick">{v.ai ? quick[room].map((q) => <Press key={q} run={() => send("chat", { room, text: q })}>{q}</Press>) : (Object.keys(brains) as (keyof typeof brains)[]).map((app) => <Press key={app} run={() => send("ai", { app })}>Connect {brains[app]}</Press>)}{v.app && <Press run={() => send("ai", { app: null })}>Disconnect {v.ai}</Press>}</div>
			<form className="send" onSubmit={async (e) => { e.preventDefault(); const line = text.trim(); if (!line) return; set(""); if (!(await send("chat", { room, text: line }))) set((t) => t || line); }}>
				<input value={text} onChange={(e) => set(e.target.value)} maxLength={1500} autoComplete="off" aria-label="Message" placeholder={v.ai ? "Message or token address" : "Token address"} /><button className="btn main">Send</button>
			</form>
		</section>
	);
}
