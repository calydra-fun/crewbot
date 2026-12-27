import type { Facts, Quote, Risk, Token } from "./rules.ts";

/** Everything the crew knows about the market. Give your own object to `Crew` to use a different source. */
export type Market = {
	board(): Promise<Token[]>;
	tokens(ids: string[]): Promise<Token[]>;
	facts(mint: string, usd: number): Promise<Facts>;
	/** USD that a sell of `raw` units gives now. */
	sell(mint: string, raw: string): Promise<number>;
};

const JUP = "https://lite-api.jup.ag", RUG = "https://api.rugcheck.xyz/v1/tokens", USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0), opt = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

// shortcut: sources with no key and a small rate limit. Add API keys if one crew needs more than one tick in 12 seconds.
async function get<T>(url: string, tries = 3): Promise<T> {
	const r = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
	if (r.status === 429 && tries > 1) {
		const wait = Number(r.headers.get("x-ratelimit-reset")) * 1000 - Date.now(); await r.body?.cancel();
		await new Promise((ok) => setTimeout(ok, wait > 0 && wait < 6000 ? wait + 200 : 2500)); return get(url, tries - 1);
	}
	if (!r.ok) throw new Error(r.status === 429 ? "The data source is busy. The crew tries again." : `The data source answered ${r.status}.`);
	return r.json() as Promise<T>;
}

type Stats = { priceChange?: number; buyVolume?: number; sellVolume?: number; numBuys?: number; numSells?: number; numNetBuyers?: number };
type Jup = { id: string; name: string; symbol: string; icon?: string; decimals: number; launchpad?: string; usdPrice?: number; mcap?: number; liquidity?: number; holderCount?: number; isVerified?: boolean; firstPool?: { createdAt?: string }; stats5m?: Stats; stats1h?: Stats; stats6h?: Stats; stats24h?: Stats; audit?: { mintAuthorityDisabled?: boolean; freezeAuthorityDisabled?: boolean; topHoldersPercentage?: number; devBalancePercentage?: number; devMints?: number } };
export const token = (t: Jup): Token => { const h = t.stats1h ?? {}, d = t.stats24h ?? {}, a = t.audit ?? {}; return {
	id: t.id, name: String(t.name).slice(0, 60), symbol: String(t.symbol).slice(0, 20), icon: t.icon ?? null, decimals: t.decimals, launchpad: t.launchpad ?? null,
	price: num(t.usdPrice), mcap: num(t.mcap), liq: num(t.liquidity), holders: num(t.holderCount), created: Date.parse(t.firstPool?.createdAt ?? "") || 0,
	canMint: a.mintAuthorityDisabled !== true, canFreeze: a.freezeAuthorityDisabled !== true, top: opt(a.topHoldersPercentage), dev: opt(a.devBalancePercentage), devMints: opt(a.devMints),
	ch5m: num(t.stats5m?.priceChange), ch1h: num(h.priceChange), ch6h: num(t.stats6h?.priceChange), ch24h: num(d.priceChange), vol1h: num(h.buyVolume) + num(h.sellVolume), vol24h: num(d.buyVolume) + num(d.sellVolume), buys1h: num(h.numBuys), sells1h: num(h.numSells), net1h: num(h.numNetBuyers), checked: t.isVerified === true,
}; };

const route = async (from: string, to: string, raw: string) => BigInt((await get<{ outAmount: string }>(`${JUP}/swap/v1/quote?inputMint=${from}&outputMint=${to}&amount=${raw}&slippageBps=100`)).outAmount);
async function quote(mint: string, decimals: number, size: number): Promise<Quote> {
	const raw = await route(USDC, mint, String(Math.round(size * 1e6)));
	return { usd: size, raw: String(raw), tokens: Number(raw) / 10 ** decimals, back: Number(await route(mint, USDC, String(raw))) / 1e6 };
}
async function report(mint: string): Promise<{ risks: Risk[]; rugged: boolean }> {
	const d = await get<{ risks?: { name: string; level: string; description?: string }[]; rugged?: boolean }>(`${RUG}/${mint}/report`);
	return { risks: (d.risks ?? []).map((r) => ({ name: r.name, level: r.level, text: r.description ?? "" })), rugged: d.rugged === true };
}

/** Jupiter for prices, holders and quotes. RugCheck for risk flags. No key. */
export const solana: Market = {
	async board() {
		const [hot, fresh] = await Promise.all([get<Jup[]>(`${JUP}/tokens/v2/toptrending/1h?limit=100`), get<Jup[]>(`${JUP}/tokens/v2/recent`)]);
		return [...hot, ...fresh].map(token);
	},
	tokens: async (ids) => (await get<Jup[]>(`${JUP}/tokens/v2/search?query=${ids.join(",")}`)).filter((t) => ids.includes(t.id)).map(token),
	async facts(mint, usd) {
		const [t] = await this.tokens([mint]); if (!t) throw new Error("Jupiter does not list this token.");
		// A source that fails gives no data, and the Skeptic says no to missing data.
		const [rep, q] = await Promise.all([report(mint).catch(() => null), quote(mint, t.decimals, usd).catch(() => null)]);
		return { token: t, risks: rep?.risks ?? null, rugged: rep?.rugged ?? false, quote: q };
	},
	sell: async (mint, raw) => Number(await route(mint, USDC, raw)) / 1e6,
};
