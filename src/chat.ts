/** The limits of the crew chat. The AI is untrusted: its answer goes through cleanReply before the crew uses it. */
export const agents = ["scout", "skeptic", "trader", "keeper"] as const;
export type Agent = (typeof agents)[number];
export type Room = "crew" | Agent;
export type Turn = { who: "you" | "app" | Agent; text: string };
export type Ask = { room: Room; turns: Turn[]; data: string; last: boolean };
export const actions = ["look", "check", "start", "stop"] as const;
export type Action = { do: (typeof actions)[number]; token?: string };
export type Reply = { say: { agent: Agent; text: string; tokens: string[] }[]; actions: Action[] };

export const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const isAgent = (v: unknown): v is Agent => agents.includes(v as Agent), str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown) => (Array.isArray(v) ? v : []) as Record<string, unknown>[];

/** Keep only what the crew can do. There is no buy action and no action that changes a rule. */
export function cleanReply(x: unknown, room: Room): Reply {
	const b = (x ?? {}) as Record<string, unknown>;
	return {
		say: list(b.say).filter((m) => m && isAgent(m.agent) && str(m.text, 1)).slice(0, 4).map((m) => ({ agent: room === "crew" ? (m.agent as Agent) : room, text: str(m.text, 900), tokens: (Array.isArray(m.tokens) ? m.tokens : []).filter((t): t is string => typeof t === "string" && MINT.test(t)).slice(0, 4) })),
		actions: list(b.actions).filter((a) => a && actions.includes(a.do as Action["do"]) && (a.do === "start" || a.do === "stop" || MINT.test(String(a.token)))).slice(0, 2).map((a) => ({ do: a.do as Action["do"], ...(a.do === "start" || a.do === "stop" ? {} : { token: String(a.token) }) })),
	};
}
