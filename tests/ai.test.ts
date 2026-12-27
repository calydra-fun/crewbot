import assert from "node:assert/strict";
import { test } from "node:test";
import { complete, Refused } from "../src/ai.ts";
import type { Ask } from "../src/chat.ts";

const ask: Ask = { room: "crew", turns: [{ who: "you", text: "hi" }], data: "{}", last: false };
const run = async (answers: [number, unknown][]) => {
	const sent: { key: string | null; body: Record<string, unknown> }[] = [], real = globalThis.fetch;
	globalThis.fetch = (async (_: string, i: RequestInit) => { sent.push({ key: new Headers(i.headers).get("authorization"), body: JSON.parse(i.body as string) }); const [status, d] = answers.shift()!; return Response.json(d, { status }); }) as typeof fetch;
	try { return { sent, out: await complete("https://ai.test", { authorization: "Bearer k" }, { model: "m" }, ask).catch((e: unknown) => e) }; } finally { globalThis.fetch = real; }
};
const tool = (x: unknown) => ({ choices: [{ message: { tool_calls: [{ function: { arguments: JSON.stringify(x) } }] } }] });

test("the crew answers with the key and the model of the request, and cannot buy", async () => {
	const { sent, out } = await run([[200, tool({ say: [{ agent: "keeper", text: "ok" }], actions: [{ do: "buy" }] })]]);
	assert.deepEqual(out, { say: [{ agent: "keeper", text: "ok", tokens: [] }], actions: [] });
	assert.equal(sent[0].key, "Bearer k"); assert.equal(sent[0].body.model, "m");
});
test("a model that refuses a forced tool gets one more request", async () => {
	const { sent, out } = await run([[400, { error: { message: "no forced tool" } }], [200, { choices: [{ message: { content: "Plain text." } }] }]]);
	assert.deepEqual(sent.map((s) => s.body.tool_choice), [{ type: "function", function: { name: "reply" } }, "auto"]);
	assert.deepEqual((out as { say: unknown }).say, [{ agent: "scout", text: "Plain text.", tokens: [] }]);
});
test("a refusal keeps its status and an empty answer is an error", async () => {
	const no = await run([[401, { error: { message: "bad key" } }]]); assert.ok(no.out instanceof Refused && no.out.status === 401); assert.equal(no.sent.length, 1);
	const empty = await run([[200, { choices: [] }]]); assert.ok(empty.out instanceof Refused && empty.out.status === 0);
});
