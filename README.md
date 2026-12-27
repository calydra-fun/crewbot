# calydra-crew

Four agents that trade Solana tokens on paper, on your own computer. You set the rules. The crew does the work and shows each check.

![The page of the crew: agents and rules, chat, positions and cases](docs/screen.webp)

| Agent | Job |
| --- | --- |
| Scout | Finds tokens that agree with your rules. |
| Skeptic | Does eight checks and rejects a token that fails one. |
| Trader | Sends the paper order. It obeys the order size and the daily loss limit. |
| Keeper | Closes a position at the stop loss or at the profit target. |

**Paper mode only.** Prices and quotes are live. There is no wallet, no private key and no real order.

## Start

You need Node 22.18 or later.

```sh
npx -y github:calydra-fun/calydra-crew
```

Open http://127.0.0.1:3420 and press **Start**. No account and no key are necessary.

```sh
npx -y github:calydra-fun/calydra-crew --start --style Careful   # start immediately with careful rules
npx -y github:calydra-fun/calydra-crew --help
```

| Option | Function |
| --- | --- |
| `--port` | Port of the page. The default is 3420. |
| `--data` | Folder of the books. The default is `~/.calydra`. |
| `--start` | Start the crew immediately. |
| `--style` | `Careful`, `Balanced` or `Bold` rules. |

## Chat with your own AI

The crew trades without an AI. Connect one to ask questions. Use any service that accepts the chat completions format with tools.

```sh
# a model on your computer, for example with Ollama
export AI_URL=http://127.0.0.1:11434/v1/chat/completions AI_MODEL=<model>

# a service with a key
export AI_URL=https://<service>/v1/chat/completions AI_MODEL=<model>
read -rs AI_KEY && export AI_KEY
```

Start the crew again after you set these values. Your questions, rules, positions and recent cases go to the service that you choose. The key stays in the program and does not go to the page.

The AI cannot buy a token and cannot change a rule. It can ask the Skeptic to check a token. If you turn on **Ask me before each order**, you press the button for each buy.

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
- `journal.jsonl` holds one line for each decision and each close.

To delete everything, stop the crew and delete the folder.

## Safety

- The page answers this computer only. It has no login, so do not put it on the internet.
- For a crew on a server, use an SSH tunnel: `ssh -L 3420:127.0.0.1:3420 <server>`.
- The program sends requests to `jup.ag` (tokens, prices, quotes), `rugcheck.xyz` (risk flags) and your AI service.
- A paper result does not include a failed transaction, a network fee or a price that moves before your order.
- New tokens can go to zero in minutes. This is not financial advice.

## Use it in code

```ts
import { Crew } from "calydra-crew";
import { scout, skeptic } from "calydra-crew/rules";
import { solana, type Market } from "calydra-crew/market";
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
