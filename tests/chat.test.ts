import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanReply } from "../src/chat.ts";

const mint = "So11111111111111111111111111111111111111112";
test("the AI cannot buy, change a rule or use a wrong address", () => {
	const r = cleanReply({ say: [{ agent: "boss", text: "x" }, { agent: "scout", text: "ok", tokens: [mint, "bad", 3] }], actions: [{ do: "buy", token: mint }, { do: "rules" }, { do: "check", token: "../x" }, { do: "check" }, { do: "check", token: mint }, { do: "stop", token: "x" }] }, "crew");
	assert.deepEqual(r, { say: [{ agent: "scout", text: "ok", tokens: [mint] }], actions: [{ do: "check", token: mint }, { do: "stop" }] });
	assert.equal(cleanReply({ say: [{ agent: "scout", text: "x" }] }, "keeper").say[0].agent, "keeper");
	assert.deepEqual(cleanReply("text", "crew"), { say: [], actions: [] });
	assert.deepEqual(cleanReply({ say: [null], actions: [null] }, "crew"), { say: [], actions: [] });
});
