import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { Crew } from "../src/crew.ts";

export type View = ReturnType<Crew["view"]>;
export type Send = (path: string, body?: object) => Promise<boolean>;
export const Api = createContext<{ v: View; send: Send }>(null!);
export const useApi = () => useContext(Api);

async function load(path: string, body?: object): Promise<View> {
	const r = await fetch(`/api/${path}`, body && { method: "POST", body: JSON.stringify(body) }), d = await r.json(); if (!r.ok) throw new Error(d.error); return d;
}
const words = (e: unknown) => (e instanceof TypeError || e instanceof SyntaxError ? "The crew does not answer. Is the program open?" : (e as Error).message);

/** The crew works in the program, not in the page. The page reads it again and again. */
export function useCrew() {
	const [v, set] = useState<View | null>(null), [lost, setLost] = useState(""), [error, setError] = useState("");
	useEffect(() => {
		let stop = false, timer = 0; const next = async () => { try { const d = await load("view"); if (!stop) { set(d); setLost(""); } } catch (e) { if (!stop) setLost(words(e)); } if (!stop) timer = window.setTimeout(next, document.hidden ? 10_000 : 1500); };
		void next(); return () => { stop = true; clearTimeout(timer); };
	}, []);
	const send = useCallback<Send>(async (path, body = {}) => { try { set(await load(path, body)); setError(""); return true; } catch (e) { setError(words(e)); return false; } }, []);
	return { v, send, error: lost || error || v?.error || "" };
}
