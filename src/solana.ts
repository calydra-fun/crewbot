/** Small Solana tools that work in a browser and in Node: addresses, transactions, RPC. */
const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const MEMO = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

export function encode(b: Uint8Array): string {
	let n = 0n, s = ""; for (const x of b) n = n * 256n + BigInt(x);
	for (; n > 0n; n /= 58n) s = A[Number(n % 58n)] + s;
	for (const x of b) { if (x) break; s = `1${s}`; }
	return s;
}
export function decode(s: string): Uint8Array {
	let n = 0n; const out: number[] = []; for (const c of s) { const i = A.indexOf(c); if (i < 0) throw new Error("This is not a Solana address."); n = n * 58n + BigInt(i); }
	for (; n > 0n; n /= 256n) out.unshift(Number(n % 256n));
	for (const c of s) { if (c !== "1") break; out.unshift(0); }
	return Uint8Array.from(out);
}
const size = (n: number) => { const out = []; for (; n > 127; n >>= 7) out.push((n & 127) | 128); return [...out, n]; };

/** A transaction with one memo and no signature. The memo program checks that `owner` signs. */
export function memo(owner: string, text: string, blockhash: string): Uint8Array {
	const data = new TextEncoder().encode(text);
	return Uint8Array.from([1, ...new Array(64).fill(0), 1, 0, 1, 2, ...decode(owner), ...decode(MEMO), ...decode(blockhash), 1, 1, 1, 0, ...size(data.length), ...data]);
}
/** The parts of a transaction that you must know before you sign it. */
export function read(tx: Uint8Array): { signatures: number; signers: number; message: Uint8Array; payer: string; programs: string[] } {
	let i = 0; const byte = () => { if (i >= tx.length) throw new Error("The transaction is damaged."); return tx[i++]; };
	const len = () => { let n = 0, b = 0, s = 0; do { b = byte(); n |= (b & 127) << s; s += 7; } while (b & 128); return n; }, take = (n: number) => { if (i + n > tx.length) throw new Error("The transaction is damaged."); return tx.slice(i, (i += n)); };
	const signatures = len(); take(64 * signatures); const message = tx.slice(i);
	if (tx[i] & 128) byte();
	const signers = byte(); take(2); const keys = Array.from({ length: len() }, () => encode(take(32))); take(32);
	const programs = Array.from({ length: len() }, () => { const p = keys[byte()]; take(len()); take(len()); if (!p) throw new Error("The transaction is damaged."); return p; });
	return { signatures, signers, message, payer: keys[0], programs };
}

type Held = { mint: string; owner?: string; uiTokenAmount: { amount: string } };
/** The balances before and after a transaction. A simulation and a confirmed transaction have the same fields. */
export type Meta = { err: unknown; preBalances: number[]; postBalances: number[]; preTokenBalances: Held[] | null; postTokenBalances: Held[] | null };
/** Units of `mint` that `owner` got (or gave, below zero). */
export function change(m: Meta, owner: string, mint: string): bigint {
	const sum = (l: Held[] | null) => (l ?? []).filter((x) => x.owner === owner && x.mint === mint).reduce((a, x) => a + BigInt(x.uiTokenAmount.amount), 0n);
	return sum(m.postTokenBalances) - sum(m.preTokenBalances);
}

export type Rpc = <T>(method: string, params: unknown[]) => Promise<T>;
/** The address can contain a key, so no error shows it. */
export const rpc = (url: string): Rpc => async <T>(method: string, params: unknown[]) => {
	for (let i = 0; ; i++) {
		const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(15_000) }).catch(() => { throw new Error("The Solana node does not answer."); });
		if (r.status === 429 && i < 2) { await r.body?.cancel(); await wait(1500 * (i + 1)); continue; }
		const d = (await r.json().catch(() => null)) as { result?: T; error?: { message?: string } } | null;
		if (!r.ok || !d || d.error) throw new Error(`The Solana node refused ${method}${d?.error?.message ? `: ${d.error.message.slice(0, 160)}` : ` (${r.status})`}.`);
		return d.result as T;
	}
};
export const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export type Funds = { sol: number; usdc: number };
export async function units(call: Rpc, owner: string, mint: string): Promise<bigint> {
	const { value } = await call<{ value: { account: { data: { parsed: { info: { tokenAmount: { amount: string } } } } } }[] }>("getTokenAccountsByOwner", [owner, { mint }, { encoding: "jsonParsed", commitment: "confirmed" }]);
	return value.reduce((a, x) => a + BigInt(x.account.data.parsed.info.tokenAmount.amount), 0n);
}
export const sol = async (call: Rpc, owner: string) => (await call<{ value: number }>("getBalance", [owner, { commitment: "confirmed" }])).value / 1e9;

/** Sends the same signed transaction until the network has it. `false`: it failed or it is too old, so nothing changed.
 *  An error means that the result is not known. Do not send a new order then. Call this function again. */
export async function land(call: Rpc, tx: string, sig: string, last: number, pause = 2000): Promise<boolean> {
	for (const end = Date.now() + 180_000; Date.now() < end; ) {
		await call("sendTransaction", [tx, { encoding: "base64", skipPreflight: true, maxRetries: 0 }]).catch(() => {});
		await wait(pause);
		try {
			// Read the height first. A transaction in a block after `last` cannot exist, and the margin is for a node that is behind.
			const height = await call<number>("getBlockHeight", [{ commitment: "finalized" }]);
			const [s] = (await call<{ value: ({ err: unknown; confirmationStatus: string } | null)[] }>("getSignatureStatuses", [[sig], { searchTransactionHistory: true }])).value;
			if (s && s.confirmationStatus !== "processed") return !s.err;
			if (!s && height > last + 30) return false;
		} catch { /* A node that is busy gives no result. Try again. */ }
	}
	throw new Error("The network did not show the transaction. The crew looks for it again.");
}
export async function result(call: Rpc, sig: string, pause = 1500): Promise<Meta> {
	for (let i = 0; i < 12; i++) {
		const t = await call<{ meta: Meta } | null>("getTransaction", [sig, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]); if (t?.meta) return t.meta;
		await wait(pause);
	}
	throw new Error("The transaction is on the network, but the node did not show it. The crew looks again.");
}
