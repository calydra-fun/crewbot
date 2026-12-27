#!/usr/bin/env node
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { serve } from "@hono/node-server";
import { Crew, type Ai } from "./crew.ts";
import { connect, modes, wallet, type Desk, type Mode } from "./desk.ts";
import { apps, isApp } from "./local.ts";
import { solana } from "./market.ts";
import { send, wrong } from "./notify.ts";
import { defaults, styles } from "./rules.ts";
import { app } from "./server.ts";

const help = `crewbot: four trading agents for Solana on your computer. Live prices.

  crewbot [options]

  --port <number>   Port of the page on 127.0.0.1 (default 3420)
  --data <folder>   Folder for the books and the journal (default ~/.calydra)
  --mode <name>     paper: no wallet (default). devnet: real transactions with test SOL.
                    mainnet: real swaps with real money
  --key <file>      Key file of solana-keygen for devnet or mainnet. With no file, the crew makes a new wallet
  --start           Start the crew immediately
  --style <name>    Set all rules: ${Object.keys(styles).join(", ")}
  --ai <name>       Connect an AI program of this computer: codex or opencode
  --version, --help

Each mode has its own books. SOLANA_RPC_URL sets your own Solana node.
NOTIFY_URL sends you a message for each order that waits, each buy and each close.
It takes a Discord or Slack webhook, or https://api.telegram.org/bot<token>/sendMessage?chat_id=<number>

Chat with your AI subscription (optional). Install and sign in to one of these programs:
  codex      ChatGPT plan. Then add --ai codex, or press Connect on the page
  opencode   GitHub Copilot and more. Then add --ai opencode, or press Connect

Or use any address that accepts the chat completions format, also a local model:
  AI_URL     for example http://127.0.0.1:11434/v1/chat/completions
  AI_MODEL   name of the model. It also selects the model of codex or opencode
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

let o; try { o = parseArgs({ options: { port: { type: "string", default: "3420" }, data: { type: "string", default: join(homedir(), ".calydra") }, mode: { type: "string", default: "paper" }, key: { type: "string" }, ai: { type: "string" }, start: { type: "boolean" }, style: { type: "string" }, version: { type: "boolean" }, help: { type: "boolean", short: "h" } } }).values; } catch (e) { stop(`${(e as Error).message}\n\n${help}`); }
const v = o!;
if (v.help) { console.log(help); process.exit(0); }
if (v.version) { console.log(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version); process.exit(0); }
const port = Number(v.port), mode = v.mode as Mode, dir = mode === "paper" ? resolve(v.data!) : join(resolve(v.data!), mode), { SOLANA_RPC_URL, AI_URL, AI_MODEL, AI_KEY, NOTIFY_URL } = process.env;
if (!Number.isInteger(port) || port < 1 || port > 65535) stop("Set --port from 1 to 65535.");
if (!modes.includes(mode)) stop(`Set --mode to ${modes.join(", ")}.`);
if (v.key && mode === "paper") stop("Paper mode does not use a wallet. Remove --key, or set --mode to devnet or mainnet.");
if (v.style && !Object.hasOwn(styles, v.style)) stop(`Set --style to ${Object.keys(styles).join(", ")}.`);
if (AI_URL && !AI_MODEL) stop("Set AI_MODEL together with AI_URL.");
if (AI_URL && v.ai) stop("Use --ai or AI_URL, not the two together.");
if (v.ai && !isApp(v.ai)) stop(`Set --ai to ${Object.keys(apps).join(" or ")}.`);
if (AI_URL && !URL.canParse(AI_URL)) stop("AI_URL is not an address. Example: http://127.0.0.1:11434/v1/chat/completions");
if (NOTIFY_URL && wrong(NOTIFY_URL)) stop(wrong(NOTIFY_URL)!);
const ai: Ai | null = AI_URL && AI_MODEL ? { url: AI_URL, model: AI_MODEL, key: AI_KEY } : null;

lock(dir);
let crew!: Crew, desk: Desk | null = null; const key = v.key ? resolve(v.key) : join(dir, "key.json");
try { if (mode !== "paper") desk = await connect(mode, wallet(key, !v.key), SOLANA_RPC_URL); crew = new Crew(solana, dir, ai, desk); } catch (e) { stop((e as Error).message); }
if (NOTIFY_URL) crew.notify = (line) => void send(NOTIFY_URL, `Calydra crew (${mode}): ${line}`).then((bad) => bad && console.error(bad));
if (v.style) crew.setRules({ ...defaults, ...styles[v.style] });
if (isApp(v.ai)) try { await crew.connect(v.ai); } catch (e) { stop((e as Error).message); }
if (v.start) crew.start();
serve({ fetch: app(crew).fetch, port, hostname: process.env.CREWBOT_HOST ?? "127.0.0.1" }, () => {
	console.log(`Calydra crew: http://127.0.0.1:${port}\nBooks: ${dir}\nAI: ${crew.aiName ?? "none (press Connect on the page)"}\n${desk ? `${mode === "mainnet" ? "MAINNET: real money" : "Devnet: real transactions, test SOL, no real money"}\nWallet: ${desk.address}\nKey file: ${key}. Make a copy of it. Do not show it to anybody` : "Paper mode: live prices, no wallet, no real orders"}. The crew ${crew.saved.on ? "runs" : "is stopped. Press Start on the page"}.`);
	let last = ""; const loop = async () => { await crew.tick(); const line = `${crew.voice}: ${crew.error ?? crew.says[crew.voice]}`; if (crew.saved.on && line !== last) console.log(`${new Date().toISOString().slice(11, 19)} ${last = line}`); setTimeout(loop, 12_000); }; void loop();
}).on("error", (e: NodeJS.ErrnoException) => stop(e.code === "EADDRINUSE" ? `Port ${port} is in use. Set --port to a different number.` : e.message));
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => process.exit(0));
