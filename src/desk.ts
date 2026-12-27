import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { change, encode, land, memo, read, result, rpc, sol, units, USDC, type Funds, type Meta, type Rpc } from "./solana.ts";

export const modes = ["paper", "devnet", "mainnet"] as const;
export type Mode = (typeof modes)[number];
/** `usd` and `raw` come from the live quote. A buy pays `usd`, a sell gives `raw` units. */
export type Order = { side: "buy" | "sell"; mint: string; symbol: string; usd: number; raw: string };
/** A signed transaction. It is on the disk before it goes to the network, so a restart finds it. */
export type Sent = Order & { tx: string; sig: string; last: number };
export type Fill = { usd: number; raw: string };
export type Desk = {
	mode: Exclude<Mode, "paper">; address: string;
	funds(): Promise<Funds>;
	/** Units of the token in the wallet. */
	held(mint: string): Promise<bigint>;
	/** Signs, but does not send. An error here means that nothing occurred. */
	make(o: Order): Promise<Sent>;
	/** Sends and waits. `null`: the order did not go through and no token moved. An error: not known, call it again. */
	finish(s: Sent): Promise<Fill | null>;
};
export type Wallet = { address: string; sign(message: Uint8Array): Uint8Array };

const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");
/** Reads a key file of `solana-keygen`. `make`: write a new key if the file does not exist. */
export function wallet(file: string, make = false): Wallet {
	let text: string | null = null; try { text = readFileSync(file, "utf8"); } catch (e) { if (!make || (e as NodeJS.ErrnoException).code !== "ENOENT") throw new Error(`I cannot read the key file ${file}.`); }
	if (text === null) {
		const { d, x } = generateKeyPairSync("ed25519").privateKey.export({ format: "jwk" }); text = JSON.stringify([...Buffer.from(d!, "base64url"), ...Buffer.from(x!, "base64url")]);
		mkdirSync(dirname(file), { recursive: true, mode: 0o700 }); writeFileSync(file, text, { mode: 0o600, flag: "wx" });
	}
	if (process.platform !== "win32" && statSync(file).mode & 0o077) throw new Error(`Other users can read ${file}. Run: chmod 600 ${file}`);
	const bad = () => new Error(`${file} is not a key file of solana-keygen.`);
	let n: unknown; try { n = JSON.parse(text); } catch { throw bad(); }
	if (!Array.isArray(n) || n.length !== 64 || n.some((v) => !Number.isInteger(v) || v < 0 || v > 255)) throw bad();
	const b = Buffer.from(n), x = b.subarray(32).toString("base64url"); let key: KeyObject;
	// Node 22 accepts two halves that do not agree, so compare the public half here.
	try { key = createPrivateKey({ key: { kty: "OKP", crv: "Ed25519", d: b.subarray(0, 32).toString("base64url"), x }, format: "jwk" }); } catch { throw bad(); }
	if (createPublicKey(key.export({ type: "pkcs8", format: "pem" })).export({ format: "jwk" }).x !== x) throw bad();
	return { address: encode(b.subarray(32)), sign: (m) => sign(null, m, key) };
}
function signed(w: Wallet, tx: Uint8Array) { const s = w.sign(read(tx).message), out = Uint8Array.from(tx); out.set(s, 1); return { tx: b64(out), sig: encode(s) }; }

/** Devnet does not have the tokens. The order is a real transaction with a memo, and the live quote gives the result. */
export function devnet(w: Wallet, url: string, call: Rpc = rpc(url)): Desk {
	return {
		mode: "devnet", address: w.address, funds: async () => ({ sol: await sol(call, w.address), usdc: 0 }), held: async () => 1n << 64n,
		async make(o) {
			if ((await sol(call, w.address)) < 0.00001) throw new Error("The devnet wallet has no test SOL. Get it at faucet.solana.com.");
			const { value } = await call<{ value: { blockhash: string; lastValidBlockHeight: number } }>("getLatestBlockhash", [{ commitment: "confirmed" }]);
			return { ...o, ...signed(w, memo(w.address, `calydra ${o.side} ${o.mint} ${o.raw} units for $${o.usd.toFixed(2)}`, value.blockhash)), last: value.lastValidBlockHeight };
		},
		finish: async (s) => ((await land(call, s.tx, s.sig, s.last)) ? { usd: s.usd, raw: s.raw } : null),
	};
}

const JUP = "https://lite-api.jup.ag/swap/v1";
/** Compute budget, token account and Jupiter. A swap from USDC to a token needs no other program. */
const allowed = ["ComputeBudget111111111111111111111111111111", "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4"];
/** Most SOL that one order can use: network fee, priority fee and the rent of a new token account. */
const MAX_FEE = 0.01;

/** Examines the transaction from Jupiter before the key signs it. The simulation must show the order and nothing more. */
export function examine(tx: Uint8Array, m: Meta, owner: string, o: Order, least: bigint) {
	const t = read(tx), extra = t.programs.find((p) => !allowed.includes(p));
	if (t.signatures !== 1 || t.signers !== 1 || t.payer !== owner) throw new Error("The swap asks for a different signer. No order.");
	if (extra) throw new Error(`The swap uses an unknown program (${extra}). No order.`);
	if (m.err) throw new Error(`The simulation of the swap failed (${JSON.stringify(m.err).slice(0, 120)}). No order.`);
	if (!m.preBalances?.length || !m.postBalances?.length || !m.preTokenBalances || !m.postTokenBalances) throw new Error("This Solana node does not show the balances of a simulation. Use a different node.");
	const usdc = change(m, owner, USDC), units = change(m, owner, o.mint), fee = (m.preBalances[0] - m.postBalances[0]) / 1e9;
	if (!(fee <= MAX_FEE)) throw new Error(`The network fee is ${fee.toFixed(4)} SOL. The limit is ${MAX_FEE} SOL. No order.`);
	const others = m.preTokenBalances.some((b) => b.owner === owner && b.mint !== USDC && b.mint !== o.mint && change(m, owner, b.mint) < 0n);
	if (others || (o.side === "buy" ? usdc < -BigInt(Math.round(o.usd * 1e6)) || units < least : units < -BigInt(o.raw) || usdc < least)) throw new Error("The simulation does not agree with the order. No order.");
}

/** Real swaps through Jupiter. The wallet pays with USDC and needs some SOL for the fees. */
export function mainnet(w: Wallet, url: string, call: Rpc = rpc(url)): Desk {
	const jup = async <T>(path: string, body?: object): Promise<T> => {
		const r = await fetch(`${JUP}/${path}`, { ...(body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), signal: AbortSignal.timeout(12_000) }); if (!r.ok) throw new Error(`Jupiter gave no swap (${r.status}).`); return r.json() as Promise<T>;
	};
	const funds = async () => { const [s, u] = await Promise.all([sol(call, w.address), units(call, w.address, USDC)]); return { sol: s, usdc: Number(u) / 1e6 }; };
	return {
		mode: "mainnet", address: w.address, funds, held: (mint) => units(call, w.address, mint),
		async make(o) {
			const f = await funds(), buy = o.side === "buy", amount = buy ? String(Math.round(o.usd * 1e6)) : o.raw;
			if (f.sol < MAX_FEE) throw new Error(`The wallet has ${f.sol.toFixed(4)} SOL. An order needs ${MAX_FEE} SOL for the fees.`);
			if (buy && f.usdc < o.usd) throw new Error(`The wallet has $${f.usdc.toFixed(2)} of USDC. The order needs $${o.usd.toFixed(2)}.`);
			// A stop loss must get out, so a sell accepts a larger price move.
			const q = await jup<{ outAmount: string; otherAmountThreshold: string }>(`quote?inputMint=${buy ? USDC : o.mint}&outputMint=${buy ? o.mint : USDC}&amount=${amount}&slippageBps=${buy ? 100 : 300}`);
			if (buy && BigInt(q.outAmount) * 100n < BigInt(o.raw) * 97n) throw new Error("The price moved more than 3% after the checks. No order.");
			const s = await jup<{ swapTransaction: string; lastValidBlockHeight: number }>("swap", { quoteResponse: q, userPublicKey: w.address, wrapAndUnwrapSol: false, dynamicComputeUnitLimit: true, prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 1_000_000, priorityLevel: "high" } } });
			const tx = Uint8Array.from(Buffer.from(s.swapTransaction, "base64")), sim = await call<{ value: Meta }>("simulateTransaction", [s.swapTransaction, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed" }]);
			examine(tx, sim.value, w.address, o, BigInt(q.otherAmountThreshold));
			return { ...o, ...signed(w, tx), last: s.lastValidBlockHeight };
		},
		async finish(s) {
			if (!(await land(call, s.tx, s.sig, s.last))) return null;
			const m = await result(call, s.sig), abs = (n: bigint) => (n < 0n ? -n : n);
			return { usd: Number(abs(change(m, w.address, USDC))) / 1e6, raw: String(abs(change(m, w.address, s.mint))) };
		},
	};
}

const chains = { devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG", mainnet: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d" };
/** Stops if the node is on a different network than the mode. */
export async function connect(mode: Desk["mode"], w: Wallet, url?: string): Promise<Desk> {
	const at = url ?? `https://api.${mode === "devnet" ? "devnet" : "mainnet-beta"}.solana.com`;
	if ((await rpc(at)<string>("getGenesisHash", [])) !== chains[mode]) throw new Error(`The Solana node is not on ${mode}. Examine SOLANA_RPC_URL.`);
	return mode === "devnet" ? devnet(w, at) : mainnet(w, at);
}
