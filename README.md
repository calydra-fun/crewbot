# crewbot

Four agents that trade Solana tokens on your own computer: on paper, on devnet or with real money. You set the rules. The crew does the work and shows each check.

![The page of the crew: agents and rules, chat, positions and cases](docs/screen.webp)

| Agent | Job |
| --- | --- |
| Scout | Finds tokens that agree with your rules. |
| Skeptic | Does eight checks and rejects a token that fails one. |
| Trader | Sends the order. It obeys the order size and the daily loss limit. |
| Keeper | Closes a position at the stop loss or at the profit target. |

**Paper mode is the default.** Prices and quotes are live. Paper mode has no wallet, no private key and no real order.

## Install and start

1. Run this command. It needs [Node](https://nodejs.org) 22.18 or later, or Docker. It does not use sudo:

```sh
curl -fsSL https://calydra.fun/sh/install | sh
```

2. Start the crew with `crewbot`.
3. Open http://127.0.0.1:3420 and press **Start**. No account and no key are necessary.
4. Optional: [connect your AI subscription](#chat-with-your-ai-subscription) to ask the crew questions. This needs Node.

Press Ctrl+C in the terminal to stop the crew. Run `crewbot` to start it again with the same books. Run the install command again to update.

You can read [the script](install.sh) first. To run crewbot and install nothing, use `npx -y github:calydra-fun/crewbot`.

```sh
crewbot --start --style Careful   # start immediately with careful rules
crewbot --help
```

### Docker

```sh
docker run --rm --name crewbot -p 127.0.0.1:3420:3420 -v crewbot:/data ghcr.io/calydra-fun/crewbot
```

Keep `127.0.0.1:` in the command. The page has no login, so do not open it to your network. In a container, `--port` does not change the port of your computer. Change the first `3420` in the command, or set `CREWBOT_PORT` if the install script made your `crewbot` command. Codex and OpenCode do not run in the container.

| Option | Function |
| --- | --- |
| `--mode` | `paper`, `devnet` or `mainnet`. The default is `paper`. |
| `--key` | Key file of the wallet, for `devnet` or `mainnet`. |
| `--port` | Port of the page. The default is 3420. |
| `--data` | Folder of the books. The default is `~/.calydra`. |
| `--ai` | `codex` or `opencode`: the AI program that answers in the chat. |
| `--start` | Start the crew immediately. |
| `--style` | `Careful`, `Balanced` or `Bold` rules. |

## Three modes

| `--mode` | Wallet | Transactions | Money |
| --- | --- | --- | --- |
| `paper` | None | None | None |
| `devnet` | Test key | Real, on the Solana test network | Test SOL, no value |
| `mainnet` | Your key | Real swaps through Jupiter | **Real USDC and SOL** |

```sh
crewbot --mode devnet
crewbot --mode mainnet --key ./trading-wallet.json
```

**Devnet.** The tokens of mainnet are not on devnet. Thus, the crew signs and sends a small transaction with the order as a memo, and the live mainnet quote gives the result. You see the real path: key, signature, confirmation, explorer. Get test SOL at [faucet.solana.com](https://faucet.solana.com).

**Mainnet.** The crew buys with USDC and sells for USDC. It also needs some SOL for the fees.

- It starts with the `Careful` rules and asks you before each buy. You can change this on the page.
- The stop loss and the profit target sell with no question.
- Before it signs, it simulates the swap. It signs only if the swap has one signer, calls only Jupiter and the token account programs, and gives the result of the order.
- It sends one order at a time and saves it first. After a restart it finds the result and does not send the order again.
- The maximum network fee is 0.01 SOL for each swap. The maximum price change is 1% for a buy and 3% for a sale.

**The key.** Use a new wallet that holds only what you can lose. `--key` reads a key file of `solana-keygen`. With no `--key`, the crew makes a new wallet in the data folder and shows its address. The key does not go to the page, the journal or the AI. Make a copy of the file: nobody can get it back for you.

**Your own node.** The public Solana nodes are slow and refuse many requests. Set `SOLANA_RPC_URL` to a different node. The crew does not show this address, because it can contain a key.

## Chat with your AI subscription

The crew trades without an AI. Connect one to ask questions. The crew can use an AI program that is on your computer and signed in. That program uses your subscription. You give no key to the crew.

| Program | Use it with | Install | Sign in |
| --- | --- | --- | --- |
| [Codex](https://learn.chatgpt.com/docs/non-interactive-mode) | ChatGPT plan | `npm install -g @openai/codex` | `codex login` |
| [OpenCode](https://opencode.ai/docs/providers/) | ChatGPT plan, GitHub Copilot and more | `npm install -g opencode-ai` | `opencode auth login` |

1. Install one program and sign in.
2. Start the crew.
3. Press **Connect Codex** or **Connect OpenCode** below the chat.

Or connect in the start command:

```sh
crewbot --ai codex
AI_MODEL=<provider/model> crewbot --ai opencode   # AI_MODEL is optional
```

The crew keeps this selection for the next start. Press **Disconnect** to remove it. Each question uses the limits of your plan. This function works on macOS and Linux. On Windows, use WSL.

**What the AI program gets.** It gets your questions, rules, positions and recent cases, and it sends them to its service. The crew turns off its shell, web search and plugins, and starts it in an empty folder. The key of your wallet and the address of your Solana node do not go to it.

**Claude.** Use an API key, as shown below. Anthropic does not permit other apps to send requests through a Free, Pro or Max plan for their users: see [their rules](https://code.claude.com/docs/en/legal-and-compliance).

## Chat with a local model or an API key

Use any service that accepts the chat completions format with tools.

```sh
# a model on your computer, for example with Ollama
export AI_URL=http://127.0.0.1:11434/v1/chat/completions AI_MODEL=<model>

# a service with a key
export AI_URL=https://<service>/v1/chat/completions AI_MODEL=<model>
read -rs AI_KEY && export AI_KEY
```

Start the crew again after you set these values. Your questions, rules, positions and recent cases go to the service that you choose. The key stays in the program and does not go to the page.

## What the AI can do

The AI cannot buy a token and cannot change a rule. It can ask the Skeptic to check a token, and it can start or stop the crew. If you turn on **Ask me before each order**, you press the button for each buy.

## The rules

Change the rules on the page. The three styles are start points.

| Rule | Balanced |
| --- | --- |
| Order size | $50 |
| Daily loss limit | $100 |
| Open positions | 4 |
| Stop loss | 20% |
| Profit target | 40% |
| Lowest liquidity | $15,000 |
| Fewest holders | 300 |
| Top holders | 35% |
| Developer share | 5% |
| Exit cost | 5% |
| Lowest age | 1 hour |
| Highest age | 30 days |

The code makes each trade decision, not the AI: see [`src/rules.ts`](src/rules.ts).

## Your data

The books are in the data folder.

- `crew.json` holds the rules, positions, cases and chat.
- `journal.jsonl` holds one line for each decision, each order and each close.
- `devnet/` and `mainnet/` hold the books of these modes, and `key.json` if the crew made the wallet.

To delete everything, stop the crew and delete the folder. **First move your money out of the wallet:** `key.json` is in this folder.

## Safety

- The page answers this computer only. It has no login, so do not put it on the internet.
- For a crew on a server, use an SSH tunnel: `ssh -L 3420:127.0.0.1:3420 <server>`.
- The program sends requests to `jup.ag` (tokens, prices, quotes), `rugcheck.xyz` (risk flags), your AI service, and a Solana node in devnet and mainnet mode.
- A paper result does not include a failed transaction, a network fee or a price that moves before your order.
- No person outside the project has audited this code. Read [`src/desk.ts`](src/desk.ts) before you use real money.
- A stop loss is not a guarantee. The price can fall quickly, or nobody buys the token.
- The crew sells only while the program runs. If you stop it, nobody watches your positions.
- New tokens can go to zero in minutes. This is not financial advice.

## Use it in code

```ts
import { Crew } from "crewbot";
import { scout, skeptic } from "crewbot/rules";
import { solana, type Market } from "crewbot/market";
```

`Market` is one small interface. Write your own to use a different data source.

## Develop

```sh
npm ci          # installs and builds
npm test
npm start       # the crew and its API on port 3420
npm run dev     # the page with fast reload on port 3421
```

The engine is TypeScript with [Hono](https://hono.dev) for the API. The page is React and Vite, in [`ui`](ui).

## License

Apache-2.0. The fonts have the SIL Open Font License: see [`ui/public/fonts`](ui/public/fonts).
