import { fileURLToPath } from "node:url";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import { agents, MINT, type Room } from "./chat.ts";
import { BY_YOU, type Crew } from "./crew.ts";
import { isApp } from "./local.ts";
import { mcp } from "./mcp.ts";
import type { Rules } from "./rules.ts";

type Body = Record<string, unknown>;

/** The page and its API. There is no login, so it answers only this computer: another website cannot read it (Host) or send a command (Origin). */
export function app(crew: Crew) {
	const a = new Hono(), self = ["'self'"], none = ["'none'"];
	a.onError((e, c) => c.json({ error: e.message || "The request failed." }, 400));
	a.notFound((c) => c.json({ error: "This address does not exist." }, 404));
	a.use(secureHeaders({ strictTransportSecurity: false, contentSecurityPolicy: { defaultSrc: none, scriptSrc: self, styleSrc: self, imgSrc: self, fontSrc: self, connectSrc: self, baseUri: none, formAction: none, frameAncestors: none } }));
	a.use(async (c, next) => {
		const host = c.req.header("host") ?? "";
		if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return c.json({ error: "Open the page at http://127.0.0.1." }, 403);
		// An AI program sends no Origin. A website always does, and /mcp only reads.
		const from = c.req.header("origin"); if (c.req.method !== "GET" && from !== `http://${host}` && !(c.req.path === "/mcp" && from === undefined)) return c.json({ error: "Use the page of the crew." }, 403);
		c.header("cache-control", "no-store"); await next();
	});
	a.get("/api/view", (c) => c.json(crew.view()));

	const small = bodyLimit({ maxSize: 20_000, onError: (c) => c.json({ error: "The request is too large." }, 413) });
	a.get("/mcp", (c) => c.text("This is an MCP server. Add this address to your AI app.", 405, { allow: "POST" }));
	a.post("/mcp", small, async (c) => { const r = await mcp(await c.req.json().catch(() => null), crew); return r ? c.json(r) : c.body(null, 202); });

	const post = (path: string, run: (d: Body) => unknown) => a.post(`/api/${path}`, small, async (c) => {
		const text = await c.req.text(); let d: unknown = null; try { d = JSON.parse(text || "{}"); } catch { /* The next line answers. */ }
		if (!d || typeof d !== "object" || Array.isArray(d)) throw new Error("Send a JSON object.");
		await run(d as Body); return c.json(crew.view());
	});
	post("start", () => { crew.start(); void crew.tick(); });
	post("stop", () => crew.stop());
	post("rules", (d) => crew.setRules(d as Partial<Rules>));
	post("ask", (d) => crew.setAsk(d.on === true));
	post("approve", (d) => crew.approve(String(d.id)));
	post("decline", (d) => crew.decline(String(d.id)));
	post("close", (d) => crew.close(String(d.id), BY_YOU));
	post("check", (d) => { if (!MINT.test(String(d.mint))) throw new Error("Use a Solana token address."); return crew.check(String(d.mint)); });
	post("ai", (d) => { if (d.app !== null && !isApp(d.app)) throw new Error("This AI program is not in the list."); return crew.connect(d.app); });
	post("clear", () => crew.clearChat());
	// The answer can take a minute. The page sees it in the next view.
	post("chat", (d) => {
		const line = typeof d.text === "string" ? d.text.trim().slice(0, 1500) : ""; if (!line) throw new Error("Write a message.");
		if (crew.typing) throw new Error("The crew writes an answer. Wait for it.");
		void crew.talk((agents.includes(d.room as never) ? d.room : "crew") as Room, line);
	});
	a.use(serveStatic({ root: fileURLToPath(new URL("../dist/ui", import.meta.url)) }));
	return a;
}
