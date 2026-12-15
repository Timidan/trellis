# Trellis

Trade calls from X and Telegram, timed against whoever called it first.

**Live:** https://trellis.timidan.xyz

When one trader posts a long or short and others post the same trade later, did the later traders get a worse price? Trellis answers that for every call [Centaur](https://www.centaur.io) serves, currently about the last 90 days. It lines up each join (a later call) with the earliest call before it on the same asset and side, and compares the two entry prices.

The home page plots every join by how far its entry was from the first caller's: above the line is worse, below is better. Each dot opens the call, with the original posts and Centaur's price at the time of each one.

You can also pick 3 to 10 traders you follow as a **pod**. Trellis shows how often each one called first, and how often they only repeated someone else in the pod. It suggests one swap that makes the pod more independent, and lists every **quorum**: two or more of them opening the same asset and side within 24 hours. Quorums that form after you make the pod build a record, using Centaur's price when each quorum formed and its 7-day result.

## Run it in 10 minutes

You need Node 22 or later, pnpm (`corepack enable` gives you the right version) and a Centaur API key. From a fresh clone to a working page took under two minutes in a timed run on 15 Dec, most of it installs and the first sync.

```bash
git clone https://github.com/Timidan/trellis.git && cd trellis
pnpm install
pnpm --dir web --ignore-workspace install
pnpm --dir web --ignore-workspace build
```

Save your key without it showing on screen or in your shell history:

```bash
read -rsp "Centaur API key: " k; printf 'CENTAUR_API_KEY=%s\n' "$k" > .env.local; unset k
```

Start the server:

```bash
pnpm start
```

Open http://localhost:3000. On first start the server pulls Centaur's calls, positions, traders and assets into `data/trellis.db` (it creates the folder). The pages fill in after about a minute, which takes about 75 Centaur requests. Links to the original posts follow a minute or two later. After that it keeps itself up to date on the schedule below.

To work on the front end with hot reload, keep `pnpm start` running and in a second terminal run `pnpm --dir web --ignore-workspace dev`, then open http://localhost:5173. It forwards `/api` and `/og` to the server on port 3000.

Run the checks:

```bash
pnpm typecheck
pnpm test
```

## What it reads from Centaur

All reads go to `https://api.centaur.io/v2`. The server stays under 650 requests an hour, below Centaur's limit of 1,000.

| Centaur endpoint | How often | What Trellis uses it for |
|---|---|---|
| `/events?types=open` | Every 2 min, full read hourly | When each trade was opened, by whom, on which asset and side |
| `/positions` | Every 2 min, full read hourly | Entry price at the time of the post, and 1, 7 and 30 day returns |
| `/traders` | Hourly | Names, handles, avatars and audience size |
| `/assets` | Hourly | Asset names, symbols and logos |
| `/feed` | Every 5 min | Links from each call back to its original post |
| `/messages` | Every 30 s, only for calls on screen | The original post for a call when the feed did not have it |

## How a call is matched

- A call **joins** the earliest earlier call by a **different trader** on the **same asset and side** within the **24 hours** before it.
- The **entry gap** is `direction × (later entry ÷ first entry − 1)`, with direction +1 for a long and −1 for a short. A positive gap means the later trader got a worse price.
- Prices are Centaur's quote at the time of each post. Calls Centaur inferred later, or that were posted after the fact, have no known entry time, so they are left out.
- A join priced at more than twice, or less than half, the first call's price within 24 hours is left unpriced. Centaur sometimes quotes a different instrument under one asset, such as an ETF against its spot price, and those pairs would show gaps of hundreds of percent.
- Assets called more than once a day on average (BTC, ETH and ZEC at the moment) are left out of the home page headline, because nearly every call on them has someone before it. The **All assets** switch puts them back.

The rules live in `server/src/calls.ts`, and `server/src/calls.test.ts` checks them.

## How the pod works

- **Called first** counts a trader's calls outside BTC, ETH and ZEC that started a comparison, against all their calls there that had one.
- **Repeats** counts a member's timed calls that came within 24 hours of another member's call on the same asset and side.
- **The swap** drops the member who repeats the pod most (or, if nobody repeats, the one who called first least). Candidates have at least 8 timed calls, one call in the last 30 days, at least 3 comparable calls outside the majors, and no more than twice the dropped member's timed calls (30 at least), so a busy trader can't lower the rate just by adding calls. Of the 25 who called first most often, it picks the one that leaves the fewest repeats, and only offers a swap that doesn't raise them.
- **A quorum** forms at the first call that has another member's call on the same asset and side in the 24 hours before it. Members who call it in the next 24 hours join the same quorum.
- **The record** only counts quorums formed after the pod was made, which the browser stores with the picks. Each row shows Centaur's entry price for the call that formed the quorum. Earlier quorums are listed but not averaged, because a pod picked today with hindsight would flatter them.

## Trellis's own API

Every response carries `asOf` (when the data was last synced) and `stale`.

| Route | Returns |
|---|---|
| `GET /api/status` | Sync state and how many calls, traders and threads are loaded |
| `GET /api/pairs` | Every join with its gap, for the home chart |
| `GET /api/live?limit=10` | The latest calls that someone joined |
| `GET /api/threads/:id` | One call: the first caller, everyone who joined, prices and post links |
| `GET /api/traders` | Every trader with at least one call, and how many of their calls are timed |
| `GET /api/traders/:id` | One trader's calls and whether each was first or joined |
| `GET /api/set?traderIds=1,2,3` | For 3 to 10 traders: how often they repeat each other |
| `GET /api/pod?traderIds=1,2,3` | The same traders as a pod: each member's first and repeat counts, a suggested swap, and every quorum |
| `GET /og/t/:id.png`, `GET /og/s/:ids.png` | Share images for a call or a set of traders |

## Where things are

```
server/src/centaur.ts   Centaur client with the hourly request budget
server/src/sync.ts      What is read from Centaur and when
server/src/calls.ts     Matching rules and the headline numbers
server/src/views.ts     The queries behind each API route
server/src/share.ts     Share images and link previews
web/src/                The React front end (Vite)
```

## Deploy

`compose.yaml` builds one container that serves both the API and the built front end at http://localhost:3000, with the database in `./data`. Put `CENTAUR_API_KEY` in `.env.local`, then run the command below. On a server with a public address, start it with `PUBLIC_ORIGIN=https://your.domain` in front so share links and images point there.

```bash
docker compose up -d --build
```

## Limits

Trade data by Centaur. Trellis is not affiliated with or endorsed by Centaur. Trades, positions and returns are Centaur's automated estimates: not audited, not confirmed with the traders, and possibly incomplete or wrong. Comparing two entry prices does not show that waiting caused a loss. Informational only, not financial advice.
