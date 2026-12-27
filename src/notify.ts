/** Messages to your own chat app. They only go out: nothing that comes back can move the crew. */
export function message(to: string, line: string): [url: string, body: object] {
	const u = new URL(to), host = u.hostname;
	// A token name is untrusted text, so it must not call a whole channel.
	if (host === "discord.com" || host === "discordapp.com") return [to, { content: line, allowed_mentions: { parse: [] }, flags: 4 }];
	if (host === "api.telegram.org") { const chat_id = u.searchParams.get("chat_id"); u.search = ""; return [u.href, { chat_id, text: line, link_preview_options: { is_disabled: true } }]; }
	return [to, { text: line.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;") }];
}
/** The address holds a secret, so no error shows it. */
export function wrong(to: string): string | null {
	const u = URL.canParse(to) ? new URL(to) : null;
	if (u?.protocol !== "https:" && !(u?.protocol === "http:" && ["127.0.0.1", "localhost"].includes(u.hostname))) return "NOTIFY_URL is not an https address.";
	return u.hostname === "api.telegram.org" && !(u.pathname.endsWith("/sendMessage") && u.searchParams.get("chat_id")) ? "For Telegram, NOTIFY_URL must be https://api.telegram.org/bot<token>/sendMessage?chat_id=<number>" : null;
}
/** A chat app that is down must not stop the crew. */
export async function send(to: string, line: string): Promise<string | null> {
	try {
		const [url, body] = message(to, line), r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
		return r.ok ? null : `Your chat app refused the message (${r.status}).`;
	} catch { return "Your chat app did not answer."; }
}
