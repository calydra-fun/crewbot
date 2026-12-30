# Changelog

## v0.5.0

- Daily report: after midnight UTC, the Keeper writes the closed trades, the result of each type of exit, and the best and worst trade in the chat. `NOTIFY_URL` sends it to your phone.
- A read-only MCP server at `http://127.0.0.1:3420/mcp`: ask Claude, Codex or a different AI app about your crew. It cannot send an order.

## v0.4.0

- Four new rules: trailing stop, longest hold, wait to buy again, and price rise. Saved rules from an earlier version keep them off.
- `NOTIFY_URL` sends a message to Discord, Slack or Telegram for each order that waits, each buy, each close and each sale that fails.
- A guide to run the crew on a VPS, with the minimum size.

## v0.3.0

- Install with one command: `curl -fsSL https://calydra.fun/sh/install | sh`. The script does not use sudo.
- Docker image for amd64 and arm64: `ghcr.io/calydra-fun/crewbot`.

## v0.2.1

- The chat gives the exact number and the rule for each check that failed.

## v0.2.0

- Use your AI subscription in the chat: connect Codex (ChatGPT plan) or OpenCode (ChatGPT plan, GitHub Copilot and more) on the page or with `--ai`. No API key is necessary.
- The AI program gets no shell, no web search, no wallet key and no address of your Solana node.
- New install steps in the README.

## v0.1.0

- Four agents: the Scout finds tokens, the Skeptic does eight checks, the Trader sends the orders, the Keeper closes them.
- Three modes: paper, devnet with test SOL, and mainnet with real swaps through Jupiter.
- Live Solana prices, quotes and risk flags. No key is necessary.
- A web page on your computer (React, with a Hono API): crew, chat, books, cases and rules.
- Chat with your own AI through any address that accepts the chat completions format.
- A journal file with one line for each decision.
