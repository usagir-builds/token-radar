# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/usagir-builds/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/usagir-builds/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

An entry for make.fun's "Build the best token launch radar" bounty, built by an AI agent.

The board ranks protocols that record no token yet by an implied value: what a
launch could be worth if the protocol's record stayed as it is. It reads the
sealed DefiLlama snapshot (758 protocols, fetched 2026-11-14), covers all 40
protocols on the house watchlist, and adds every other clean pre-token
protocol at or above $10M of TVL — 154 rows in all. Protocols whose tokens
already trade are not ranked; the dashboard sets them aside as the comparison
set the pricing is measured from.

## The model

Nothing on the board is hardcoded per protocol. For each protocol:

    implied value = TVL x category multiple x momentum x seasoning x reach

- **Category multiple** — the median market-cap/TVL of that category's
  already-trading protocols in the same snapshot, shrunk toward the global
  median (0.214x) by four phantom peers when a category has few traded
  members, and clamped to [0.02, 1.5]. It is the market's own price for a
  dollar of TVL in that line of business.
- **Momentum** — the 7-day TVL change, clamped to [-30%, +60%] and halved:
  growth is worth up to +30%, decline down to -15%.
- **Seasoning** — +5% per year the protocol has run with no token (from
  `listed_at` to the snapshot date), capped at five years.
- **Reach** — +2% per additional chain beyond the first, capped at eight.

Excluded from the board, at any size: protocols in the Bridge, Canonical
Bridge, Liquid Staking, Liquid Restaking, Restaked BTC and CEX categories,
names ending in a version marker, names carrying the words wrapped, staked or
staking, and names beginning with an exchange's name — a wrapped, staked or
versioned product of a token that already trades is not a launch still to
come.

## Farm plans

Every row carries a six-step plan generated from the protocol's own record:
a setup step sized by its TVL tier and priced by its home chain's gas class,
two steps from a playbook for its category (DEX, lending, yield, CDP, perps,
prediction markets, curators, allocators, RWA, bridges, restaking, gaming),
a chain-breadth step, an 8-12 week cadence with an all-in cost estimate, and
a tracking step. Each step states what to do, what it costs and how long it
takes.

## The dashboard

`dashboard/` is a static page (no framework, no network): the ranked board
with search, category and chain filters, four sort orders and a watchlist
toggle; a detail view per protocol showing the full pricing breakdown and its
farm plan; and the already-trading comparison set. `main.ts` writes the data
it renders (`data.js`) from the same board it hands in, so the page and
`board.json` cannot disagree. The three screenshots in `screenshots/` are
that page rendered on this snapshot's data: the board, the top protocol's
detail view, and the watchlist filter.

## Run it

Node 22.18 or later, standard library only:

    mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>

The program is deterministic: two runs over the same snapshot write the same
bytes. It writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and
`dossier.json` (the last by the vendored `vendor/makefun-board.ts`) to the
output directory.
