#!/usr/bin/env node
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { serve } from "@hono/node-server";
import { Crew, type Ai } from "./crew.ts";
import { solana } from "./market.ts";
import { defaults, styles } from "./rules.ts";
import { app } from "./server.ts";

const help = `calydra-crew: four trading agents for Solana on your computer. Live prices, paper orders.

  calydra-crew [options]

  --port <number>   Port of the page on 127.0.0.1 (default 3420)
  --data <folder>   Folder for the books and the journal (default ~/.calydra)
  --start           Start the crew immediately
  --style <name>    Set all rules: ${Object.keys(styles).join(", ")}
  --version, --help

Chat with your own AI (optional). Use any address that accepts the chat completions format:
  AI_URL     for example http://127.0.0.1:11434/v1/chat/completions
  AI_MODEL   name of the model
  AI_KEY     key of the service. A local model does not use one`;

const stop = (line: string): never => { console.error(line); process.exit(1); };
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; } };

/** Two crews on the same books would send each order two times. */
function lock(dir: string) {
	const file = join(dir, "crew.lock"); mkdirSync(dir, { recursive: true, mode: 0o700 });
	const take = () => writeFileSync(file, String(process.pid), { flag: "wx" });
	try { take(); } catch (e) {
		if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
		const pid = Number(readFileSync(file, "utf8")); if (pid && pid !== process.pid && alive(pid)) stop(`A crew already uses ${dir} (process ${pid}). Stop it, or use --data with a different folder.`);
		rmSync(file); take();
	}
	process.on("exit", () => rmSync(file, { force: true }));
}

let o; try { o = parseArgs({ options: { port: { type: "string", default: "3420" }, data: { type: "string", default: join(homedir(), ".calydra") }, start: { type: "boolean" }, style: { type: "string" }, version: { type: "boolean" }, help: { type: "boolean", short: "h" } } }).values; } catch (e) { stop(`${(e as Error).message}\n\n${help}`); }
const v = o!;
if (v.help) { console.log(help); process.exit(0); }
if (v.version) { console.log(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version); process.exit(0); }
const port = Number(v.port), dir = resolve(v.data!), { AI_URL, AI_MODEL, AI_KEY } = process.env;
if (!Number.isInteger(port) || port < 1 || port > 65535) stop("Set --port from 1 to 65535.");
if (v.style && !Object.hasOwn(styles, v.style)) stop(`Set --style to ${Object.keys(styles).join(", ")}.`);
if (!!AI_URL !== !!AI_MODEL) stop("Set AI_URL and AI_MODEL together.");
if (AI_URL && !URL.canParse(AI_URL)) stop("AI_URL is not an address. Example: http://127.0.0.1:11434/v1/chat/completions");
const ai: Ai | null = AI_URL && AI_MODEL ? { url: AI_URL, model: AI_MODEL, key: AI_KEY } : null;

lock(dir);
let crew!: Crew; try { crew = new Crew(solana, dir, ai); } catch (e) { stop((e as Error).message); }
if (v.style) crew.setRules({ ...defaults, ...styles[v.style] });
if (v.start) crew.start();
serve({ fetch: app(crew).fetch, port, hostname: "127.0.0.1" }, () => {
	console.log(`Calydra crew: http://127.0.0.1:${port}\nBooks: ${dir}\nAI: ${ai ? ai.model : "none (set AI_URL and AI_MODEL to chat)"}\nPaper mode: live prices, no wallet, no real orders. The crew ${crew.saved.on ? "runs" : "is stopped. Press Start on the page"}.`);
	let last = ""; const loop = async () => { await crew.tick(); const line = `${crew.voice}: ${crew.error ?? crew.says[crew.voice]}`; if (crew.saved.on && line !== last) console.log(`${new Date().toISOString().slice(11, 19)} ${last = line}`); setTimeout(loop, 12_000); }; void loop();
}).on("error", (e: NodeJS.ErrnoException) => stop(e.code === "EADDRINUSE" ? `Port ${port} is in use. Set --port to a different number.` : e.message));
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => process.exit(0));
