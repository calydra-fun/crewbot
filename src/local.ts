import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GUIDE, read, Refused, schema, who } from "./ai.ts";
import type { Ask, Reply } from "./chat.ts";

/** AI programs on this computer. They use their own sign-in, so your subscription answers and the crew sees no key. */
export const apps = {
	codex: { name: "Codex", install: "npm install -g @openai/codex", signIn: "codex login", check: ["login", "status"] },
	opencode: { name: "OpenCode", install: "npm install -g opencode-ai", signIn: "opencode auth login", check: ["auth", "list"] },
} as const;
export type App = keyof typeof apps;
export const isApp = (v: unknown): v is App => typeof v === "string" && Object.hasOwn(apps, v);

// The market data has text from strangers. So the AI gets no shell, no web, no plugin and no file: it can only write an answer.
const off = ["shell_tool", "unified_exec", "apps", "plugins", "hooks", "multi_agent", "browser_use", "computer_use", "image_generation", "view_image"].flatMap((f) => ["-c", `features.${f}=false`]);
const codex = (model?: string) => ["exec", "--ephemeral", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check", "-s", "read-only", "--color", "never", "-c", 'web_search="disabled"', "-c", 'model_reasoning_effort="low"', ...off, ...(model ? ["-m", model] : []), "--output-schema", "schema.json", "-"];
const opencode = (model?: string) => ["run", "--pure", "--agent", "crew", "--title", "Calydra crew", "--format", "json", ...(model ? ["-m", model] : [])];
const agent = JSON.stringify({ share: "disabled", agent: { crew: { mode: "primary", prompt: GUIDE, permission: { "*": "deny" } } } });

// Only these go to the AI program. The wallet, the Solana node and all other keys of your shell stay here.
const pass = ["PATH", "HOME", "USER", "LOGNAME", "LANG", "TMPDIR", "CODEX_HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy", "SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS"];
const running = new Set<() => void>(); process.on("exit", () => running.forEach((kill) => kill()));

function run(app: App, args: string[], input: string, ms: number, cwd = tmpdir()) {
	return new Promise<{ code: number | null; out: string; err: string }>((ok, no) => {
		// Its own process group: a stop also reaches the programs that it starts.
		const p = spawn(app, args, { cwd, detached: true, env: { ...Object.fromEntries(pass.map((k) => [k, process.env[k]])), OPENCODE_CONFIG_CONTENT: agent } });
		let out = "", err = "", late = false; const kill = () => { try { process.kill(-p.pid!, "SIGKILL"); } catch { /* It stopped before. */ } }, timer = setTimeout(() => { late = true; kill(); }, ms), done = () => { clearTimeout(timer); running.delete(kill); };
		running.add(kill);
		p.stdout.setEncoding("utf8").on("data", (x) => { out += x; if (out.length > 2e6) kill(); }); p.stderr.setEncoding("utf8").on("data", (x) => { err = (err + x).slice(-20_000); });
		p.on("error", (e: NodeJS.ErrnoException) => { done(); no(e.code === "ENOENT" || e.code === "EACCES" ? new Error(`${apps[app].name} is not on this computer. Install it: ${apps[app].install}. Then sign in: ${apps[app].signIn}.`) : e); });
		p.on("close", (code) => { done(); if (late) no(new Error(`${apps[app].name} gave no answer in ${ms / 1000} seconds.`)); else ok({ code, out, err }); });
		p.stdin.on("error", () => { /* It closed before it read all. The exit code tells more. */ }).end(input);
	});
}

/** Stops with the next step for the user when the program is absent or not signed in. */
export async function ready(app: App, model?: string) {
	const r = await run(app, [...apps[app].check], "", 20_000);
	// With no sign-in, OpenCode sends the chat to its own free models. The user did not select them.
	if (r.code || (app === "opencode" && !model && /\b0 credentials/.test(r.out + r.err))) throw new Error(`${apps[app].name} is not signed in. Run this command: ${apps[app].signIn}. Then connect again.`);
}

export async function ask(app: App, model: string | undefined, a: Ask, ms = 120_000): Promise<Reply> {
	const dir = mkdtempSync(join(tmpdir(), "crewbot-"));
	try {
		writeFileSync(join(dir, "schema.json"), JSON.stringify(schema));
		const talk = a.turns.map((t) => (t.who === "app" ? `<app_result>${t.text}</app_result>` : `${t.who === "you" ? "user" : t.who}: ${t.text}`)).join("\n");
		const input = `${app === "codex" ? `${GUIDE}\n\n` : ""}The conversation:\n${talk}\n\n${who(a)} Answer with one JSON object and no other text. It must agree with this JSON schema: ${JSON.stringify(schema)}`;
		const r = await run(app, app === "codex" ? codex(model) : opencode(model), input, ms, dir);
		if (r.code) throw new Error(`${apps[app].name} gave no answer. ${(r.err.match(/^.*error.*$/gim)?.at(-1) ?? "").trim().slice(0, 300)}`.trim());
		return read(app === "codex" ? r.out : events(r.out), a);
	} catch (e) { throw e instanceof Refused ? new Error(`${apps[app].name} sent an answer that the crew cannot read. Send the message again.`) : e; } finally { rmSync(dir, { recursive: true, force: true }); }
}
/** OpenCode writes one JSON event on each line. The answer is in the text events. */
const events = (out: string) => out.split("\n").map((l) => { try { const d = JSON.parse(l); return d.type === "text" ? String(d.part?.text ?? "") : ""; } catch { return ""; } }).join("");
