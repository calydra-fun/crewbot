import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Room } from "../src/chat.ts";
import { Api, useCrew } from "./api.ts";
import { Chat } from "./chat.tsx";
import { CrewPanel } from "./crew.tsx";
import { CaseCard, PositionRow, Press } from "./parts.tsx";
import "./style.css";

const tabs = ["Crew", "Chat", "Books", "Cases"] as const;

function App() {
	const { v, send, error } = useCrew(), [tab, setTab] = useState<(typeof tabs)[number]>("Chat"), [room, setRoom] = useState<Room>("crew"), go = (r: Room) => { setRoom(r); setTab("Chat"); };
	const wait = v?.cases.filter((c) => c.state === "waiting").length ?? 0; useEffect(() => { document.title = `${wait ? `(${wait}) ` : ""}Calydra crew`; }, [wait]);
	return (
		<div className="page" data-tab={tab}>
			<header><img src="/logo-white.svg" alt="" width="36" height="36" /><h1>calydra</h1><span className={`tag ${v?.mode ?? ""}`}>{{ paper: "Paper", devnet: "Devnet", mainnet: "Mainnet" }[v?.mode ?? "paper"]}</span><p className="error" role="alert">{error}</p>{v && <Press cls={v.on ? "" : "main"} run={() => send(v.on ? "stop" : "start")}>{v.on ? "Stop" : "Start"}</Press>}</header>
			{v ? <Api value={{ v, send }}><main>
				<CrewPanel go={go} />
				<Chat room={room} go={go} shown={tab === "Chat"} />
				<section id="work" aria-label="Work">
					<div className="block books"><h2>Positions</h2>{v.positions.length ? v.positions.toSorted((a, b) => Number(!!a.closed) - Number(!!b.closed)).map((p) => <PositionRow key={p.id} p={p} />) : <p className="none">No positions. The Trader opens one when a token passes all checks.</p>}</div>
					<div className="block cases"><h2>Cases</h2>{v.cases.length ? v.cases.map((c) => <CaseCard key={c.id} c={c} />) : <p className="none">No cases. Press Start, and the Scout brings the first token.</p>}</div>
				</section>
			</main></Api> : <main />}
			<nav className="tabs" aria-label="Pages">{tabs.map((t) => <button key={t} type="button" aria-current={t === tab} onClick={() => setTab(t)}>{t}{t === "Cases" && wait > 0 && ` (${wait})`}</button>)}</nav>
		</div>
	);
}
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
