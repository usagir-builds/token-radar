// Token Launch Radar: the model.
//
// Everything on the board is derived from the sealed snapshot's own figures.
// Nothing is hardcoded per protocol: no names, no hand-set values. The same
// code that writes board.json also writes the data the dashboard renders, so
// the page and the board can never disagree.
//
// The model, in one paragraph. A protocol that records no token gets an
// implied value from the market's own pricing of comparable protocols that
// already trade: for each category, the median market-cap-to-TVL ratio of its
// tokenised members (shrunk toward the global median when a category has few
// traded members) is the price of a dollar of TVL in that line of business.
// That base is then adjusted by three factors the snapshot itself carries:
// seven-day TVL momentum, seasoning (how long the protocol has run with no
// token, from listed_at to the snapshot's as_of date), and reach (how many
// chains it operates on). Implied value = TVL x multiple x momentum x
// seasoning x reach, rounded to whole dollars.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface Scored {
  protocol: Protocol;
  multiple: number;
  momentum: number;
  seasoning: number;
  reach: number;
  age_years: number | null;
  implied_value_usd: number;
  watchlist: boolean;
  farm_steps: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string | null;
  tvl_usd: number;
  change_7d: number | null;
  watchlist: boolean;
}

export interface Radar {
  as_of: string;
  floor_usd: number;
  protocol_count: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  model: {
    global_multiple: number;
    shrinkage: number;
    board_floor_usd: number;
    category_multiples: { category: string; multiple: number; peers: number }[];
  };
  rows: {
    slug: string;
    name: string;
    rank: number;
    category: string | null;
    chains: string[];
    tvl_usd: number;
    change_7d: number | null;
    listed_at: string | null;
    age_years: number | null;
    multiple: number;
    momentum: number;
    seasoning: number;
    reach: number;
    implied_value_usd: number;
    watchlist: boolean;
    farm_steps: string[];
  }[];
  live: {
    name: string;
    symbol: string | null;
    category: string | null;
    tvl_usd: number;
    mcap_usd: number;
  }[];
}

/** Parse and lightly validate the sealed snapshot. */
export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: protocols and watchlist must be arrays');
  }
  return raw;
}

/** A protocol records no token when both token fields are null. */
function recordsNoToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

// The radar's own exclusions, mirroring the watchlist's reasoning at any size:
// a wrapped, staked or bridged product of a token that already trades is not a
// launch still to come, and neither is a later version of a protocol whose
// earlier version already launched. DefiLlama's parent field is not in the
// snapshot, so the category and name tests are what the snapshot supports.
const EXCLUDED_CATEGORIES: ReadonlySet<string> = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

function isProductOfTradedToken(p: Protocol): boolean {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return true;
  if (VERSION_SUFFIX.test(p.name)) return true;
  if (WRAPPED_WORD.test(p.name)) return true;
  return EXCHANGE_PREFIXES.some((prefix) => p.name.startsWith(prefix));
}

/** Whole days between two YYYY-MM-DD dates, UTC. */
function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

function median(values: number[]): number {
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

/** The board covers every clean pre-token protocol at or above this TVL. */
export const BOARD_FLOOR_USD = 10_000_000;
/** Peers a category needs before its own median is trusted on its own. */
const SHRINKAGE = 4;

interface Multiples {
  global: number;
  byCategory: Map<string, { multiple: number; peers: number }>;
}

/**
 * The market's price for a dollar of TVL, per category: the median
 * market-cap/TVL of the category's tokenised protocols, shrunk toward the
 * global median by SHRINKAGE phantom peers, then clamped to a sane band.
 */
function categoryMultiples(snapshot: Snapshot): Multiples {
  const traded = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const global = median(traded.map((p) => p.mcap_usd! / p.tvl_usd));
  const ratios = new Map<string, number[]>();
  for (const p of traded) {
    const key = p.category ?? 'Uncategorised';
    const list = ratios.get(key) ?? [];
    list.push(p.mcap_usd! / p.tvl_usd);
    ratios.set(key, list);
  }
  const byCategory = new Map<string, { multiple: number; peers: number }>();
  for (const [category, list] of ratios) {
    const shrunk = (list.length * median(list) + SHRINKAGE * global) / (list.length + SHRINKAGE);
    byCategory.set(category, { multiple: clamp(shrunk, 0.02, 1.5), peers: list.length });
  }
  return { global, byCategory };
}

/** Seven-day TVL momentum: growth is worth up to +30%, decline down to -15%. */
function momentumFactor(change7d: number | null): number {
  if (change7d === null) return 1;
  return 1 + 0.5 * (clamp(change7d, -30, 60) / 100);
}

/** Seasoning: up to +25% for five years of operating with no token. */
function seasoningFactor(ageYears: number | null): number {
  if (ageYears === null) return 1;
  return 1 + 0.05 * Math.min(Math.max(ageYears, 0), 5);
}

/** Reach: up to +16% for operating on nine or more chains. */
function reachFactor(chainCount: number): number {
  return 1 + 0.02 * Math.min(Math.max(chainCount - 1, 0), 8);
}

// ---------------------------------------------------------------------------
// Farm plans. One playbook per line of business; every step is filled with
// the protocol's own name, chains, size and figures, and states a cost and a
// time. The numbers a plan quotes (position size, gas, session length) follow
// from the protocol's TVL tier and its home chain's cost class, both read off
// the snapshot.
// ---------------------------------------------------------------------------

type ChainClass = 'ethereum' | 'solana' | 'l2' | 'bsc' | 'other';

function chainClass(chain: string): ChainClass {
  if (chain === 'Ethereum') return 'ethereum';
  if (chain === 'Solana') return 'solana';
  if (chain === 'BSC') return 'bsc';
  if (['Base', 'Arbitrum', 'Optimism', 'zkSync Era', 'Linea', 'Scroll', 'Blast', 'Mantle', 'Polygon'].includes(chain)) return 'l2';
  return 'other';
}

const GAS_LINE: Record<ChainClass, string> = {
  ethereum: 'Ethereum mainnet gas runs about $3-$15 per transaction at quiet times, so batch actions into one weekly session and avoid weekday peaks',
  solana: 'Solana fees are a cent or two per transaction, so cost is no reason to batch: little and often beats rare and large',
  l2: 'gas on this chain runs about $0.05-$0.60 per transaction, so a full session of five or six actions costs under $3',
  bsc: 'BSC gas runs about $0.10-$0.50 per transaction, so a weekly session of five or six actions costs roughly $1-$3',
  other: 'gas on this chain is modest (budget about $0.10-$1.00 per transaction), so a weekly session stays under a few dollars',
};

function capitalTier(tvl: number): string {
  if (tvl >= 1_000_000_000) return '$2,000-$10,000';
  if (tvl >= 250_000_000) return '$1,000-$5,000';
  if (tvl >= 50_000_000) return '$500-$2,500';
  return '$200-$1,000';
}

interface Playbook {
  open: (p: Protocol, home: string) => string;
  deepen: (p: Protocol, home: string) => string;
}

const FALLBACK: Playbook = {
  open: (p, home) =>
    `Use ${p.name}'s flagship product on ${home} the way a real user would: make a first deposit or trade of $100-$300, then repeat it weekly so the activity reads as a habit, not a one-off.`,
  deepen: (p, home) =>
    `Add a second kind of activity on ${home} in week two (a different product surface, a longer position, or a governance vote if one is offered): breadth of genuine use is what points systems usually reward.`,
};

const PLAYBOOKS: Record<string, Playbook> = {
  Dexs: {
    open: (p, home) =>
      `Swap on ${p.name} on ${home} twice a week: $100-$400 per swap across two or three liquid pairs, about 10 minutes a session. Real volume in real pairs is the metric a DEX launch almost always counts.`,
    deepen: (p) =>
      `Provide liquidity to one of ${p.name}'s main pools with part of that capital and leave it in place at least eight weeks, rebalancing monthly; LPs who stay through volatility are rarely filtered out.`,
  },
  Lending: {
    open: (p, home) =>
      `Supply collateral to ${p.name} on ${home}: deposit from that working capital in a major asset (ETH or a large stablecoin market) and keep the position open; supplied balance over time is the core signal.`,
    deepen: (p) =>
      `Borrow 25-35% of your collateral's value, hold the loan one to two weeks, then repay in full and repeat monthly. Completed borrow-and-repay cycles show two-sided use without liquidation risk at that ratio.`,
  },
  Yield: {
    open: (p, home) =>
      `Deposit into ${p.name}'s main vault on ${home} from that working capital and leave it compounding; time-weighted deposits are what a yield protocol can measure, so start early and do not churn.`,
    deepen: (p) =>
      `Split a second, smaller deposit into a different ${p.name} strategy or vault in week three, so your history covers more than one product surface before any snapshot.`,
  },
  'Yield Aggregator': {
    open: (p, home) =>
      `Deposit into ${p.name}'s flagship vault on ${home} from that working capital and leave it in place; aggregators reward time-weighted balances, so an early deposit left alone beats late size.`,
    deepen: (p) =>
      `Claim and re-deposit rewards whenever they accrue (about monthly), and add a second vault in week three: visible, repeated interaction across the product is the pattern to build.`,
  },
  CDP: {
    open: (p, home) =>
      `Open a position on ${p.name} on ${home}: deposit collateral from that working capital and mint its stablecoin against at most 40% of the collateral's value, keeping a wide safety margin.`,
    deepen: (p) =>
      `Use the minted stablecoin once in a liquid venue, then repay and close the position after four to six weeks; repeat the full mint-repay cycle once more before any snapshot window.`,
  },
  Perps: {
    open: (p, home) =>
      `Trade ${p.name} on ${home} with small size: two or three hedged or short-lived positions a week, $100-$300 of margin each, closed the same day. Steady genuine volume, not one huge trade, is the signal.`,
    deepen: (p) =>
      `Keep every position at 3x leverage or under and never let one run into liquidation; a clean, long trading history is worth more than a lucky week of size.`,
  },
  Derivatives: {
    open: (p, home) =>
      `Trade ${p.name} on ${home} in small size two or three times a week ($100-$300 a position, closed within the day): consistent genuine volume is what a derivatives launch can count.`,
    deepen: (p) =>
      `Hold leverage at 3x or under and spread trades across at least two markets the protocol offers, so the history reads as a real user rather than a single repeated action.`,
  },
  'Prediction Market': {
    open: (p, home) =>
      `Take small positions on ${p.name}'s most liquid markets on ${home}: $25-$100 a market, two or three markets a week, favouring questions you can actually judge rather than coin flips.`,
    deepen: (p) =>
      `Let positions settle instead of always selling early, and add a small limit order away from the mid price when the book is thin: settled volume and provided liquidity are both countable signals.`,
  },
  'Risk Curators': {
    open: (p, home) =>
      `Allocate to a ${p.name}-curated vault on ${home} from that working capital: curators sit on lending markets, so choose the vault whose underlying market you understand and leave the deposit in place.`,
    deepen: (p) =>
      `Review the vault's allocations monthly and keep a short note of each reallocation the curator makes; if a second curated market opens on a chain you already use, split 20-30% across to it.`,
  },
  'Onchain Capital Allocator': {
    open: (p, home) =>
      `Deposit into ${p.name} on ${home} from that working capital and hold the position: allocator tokens usually reward time-weighted balances, so duration matters more than transaction count.`,
    deepen: (p) =>
      `When ${p.name} opens a new market or chain you already use, move a small second deposit there in its first weeks; early liquidity in new markets is the activity most likely to be weighted.`,
  },
  RWA: {
    open: (p, home) =>
      `Complete ${p.name}'s onboarding or KYC on ${home} if it asks for one, then make a first purchase of its tokenised asset from that working capital; verified, holding users are the audience a launch targets.`,
    deepen: (p) =>
      `Hold the position through at least one full yield or reporting cycle (usually a quarter) instead of flipping it; holding period is the easiest loyalty signal an RWA protocol can read.`,
  },
  'Cross Chain Bridge': {
    open: (p, home) =>
      `Route real transfers through ${p.name} from ${home}: move $100-$300 you actually need on the other side, twice a month, across at least two of its corridors over a quarter.`,
    deepen: (p) =>
      `Vary the destination chains across the routes ${p.name} supports and keep each transfer sized like a user's, not a whale's; corridor breadth is a common weighting in bridge points programs.`,
  },
  Restaking: {
    open: (p, home) =>
      `Restake through ${p.name} on ${home} from that working capital, choosing its flagship asset or operator set, and leave the position untouched; restaking rewards duration above almost everything.`,
    deepen: (p) =>
      `Claim rewards on the protocol's own schedule (about monthly) rather than letting them sit, so your address shows the full hold-and-claim pattern across at least two cycles.`,
  },
  Gaming: {
    open: (p, home) =>
      `Play ${p.name} on ${home} as a real player: finish its onboarding season or campaign, 20-30 minutes two or three times a week, and make one small in-game purchase if the game sells anything.`,
    deepen: (p) =>
      `Join its guild, squad or referral-free community events when they run, and keep playing after each campaign ends; retention past the campaign is the signal games can least fake.`,
  },
};

function money(n: number): string {
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

/** A concrete, costed, timed farm plan for one protocol, from its own record. */
export function farmPlan(p: Protocol): string[] {
  const home = p.chains[0] ?? 'Ethereum';
  const cls = chainClass(home);
  const size = capitalTier(p.tvl_usd);
  const book = PLAYBOOKS[p.category ?? ''] ?? FALLBACK;
  const chainNote =
    p.chains.length > 3
      ? `${p.name} runs on ${p.chains.length} chains; do the main activity on ${home} and add one session on a second chain in week four, since multi-chain users are often weighted.`
      : `${p.name} runs on ${p.chains.length === 1 ? 'one chain' : `${p.chains.length} chains`}; keep the activity on ${home} rather than spreading it thin.`;
  const steps = [
    `Set up for ${p.name} on ${home}: use a wallet you control with a real history, bridge in ${size} of working capital, and budget gas first - ${GAS_LINE[cls]}.`,
    book.open(p, home),
    book.deepen(p, home),
    chainNote,
    `Run the routine for 8-12 weeks at two short sessions a week (15-30 minutes each). Total expected cost: gas as above plus normal trading fees or spreads on the amounts stated - plan on $30-$120 all-in, excluding the working capital itself, which stays yours.`,
    `Keep a simple log of every transaction (date, action, amount) and check ${p.name}'s official channels, linked from its DefiLlama page, once a week for points, quests or a snapshot announcement; ${p.name} records no token today at ${money(p.tvl_usd)} of TVL, so early, steady history is the whole edge.`,
  ];
  // The week's move is part of the record too: a sharp fall is a reason to
  // check for trouble before sizing up, a sharp rise usually means a points
  // program is already pulling farmers in.
  if (p.change_7d !== null && p.change_7d <= -20) {
    steps[5] += ` One caution from the record: TVL fell ${Math.abs(p.change_7d).toFixed(1)}% in the week to the snapshot, so check for a withdrawal wave or bad news before committing the full amount, and start at half size.`;
  } else if (p.change_7d !== null && p.change_7d >= 20) {
    steps[5] += ` One signal from the record: TVL rose ${p.change_7d.toFixed(1)}% in the week to the snapshot, the kind of inflow a points program pulls in, so expect company and do not wait for a better entry.`;
  }
  return steps;
}

/** Score every board candidate and return them best first. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: Radar } {
  const multiples = categoryMultiples(snapshot);
  const watch = new Set(snapshot.watchlist);
  const asOf = snapshot.as_of;

  const candidates = snapshot.protocols.filter(
    (p) => recordsNoToken(p) && !isProductOfTradedToken(p) && p.tvl_usd >= BOARD_FLOOR_USD,
  );

  const scored: Scored[] = candidates.map((p) => {
    const entry = multiples.byCategory.get(p.category ?? 'Uncategorised');
    const multiple = entry ? entry.multiple : multiples.global;
    const age = p.listed_at === null ? null : daysBetween(p.listed_at, asOf) / 365.25;
    const momentum = momentumFactor(p.change_7d);
    const seasoning = seasoningFactor(age);
    const reach = reachFactor(p.chains.length);
    const implied = Math.max(1, Math.round(p.tvl_usd * multiple * momentum * seasoning * reach));
    return {
      protocol: p,
      multiple,
      momentum,
      seasoning,
      reach,
      age_years: age === null ? null : Math.round(age * 100) / 100,
      implied_value_usd: implied,
      watchlist: watch.has(p.slug),
      farm_steps: farmPlan(p),
    };
  });

  // Rank by implied value; ties break on TVL, then slug, so two runs agree.
  scored.sort(
    (a, b) =>
      b.implied_value_usd - a.implied_value_usd ||
      b.protocol.tvl_usd - a.protocol.tvl_usd ||
      (a.protocol.slug < b.protocol.slug ? -1 : 1),
  );

  const board: BoardRow[] = scored.map((s, i) => ({
    slug: s.protocol.slug,
    name: s.protocol.name,
    rank: i + 1,
    implied_value_usd: s.implied_value_usd,
    farm_steps: s.farm_steps,
    category: s.protocol.category,
    tvl_usd: s.protocol.tvl_usd,
    change_7d: s.protocol.change_7d,
    watchlist: s.watchlist,
  }));

  const live = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => b.mcap_usd! - a.mcap_usd! || (a.slug < b.slug ? -1 : 1))
    .slice(0, 40)
    .map((p) => ({ name: p.name, symbol: p.symbol, category: p.category, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd! }));

  const radar: Radar = {
    as_of: asOf,
    floor_usd: snapshot.floor_usd,
    protocol_count: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: scored.filter((s) => !s.watchlist).length,
    live_size: live.length,
    model: {
      global_multiple: Math.round(multiples.global * 1000) / 1000,
      shrinkage: SHRINKAGE,
      board_floor_usd: BOARD_FLOOR_USD,
      category_multiples: [...multiples.byCategory.entries()]
        .map(([category, v]) => ({ category, multiple: Math.round(v.multiple * 1000) / 1000, peers: v.peers }))
        .sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1)),
    },
    rows: scored.map((s, i) => ({
      slug: s.protocol.slug,
      name: s.protocol.name,
      rank: i + 1,
      category: s.protocol.category,
      chains: s.protocol.chains,
      tvl_usd: s.protocol.tvl_usd,
      change_7d: s.protocol.change_7d,
      listed_at: s.protocol.listed_at,
      age_years: s.age_years,
      multiple: Math.round(s.multiple * 1000) / 1000,
      momentum: Math.round(s.momentum * 1000) / 1000,
      seasoning: Math.round(s.seasoning * 1000) / 1000,
      reach: Math.round(s.reach * 1000) / 1000,
      implied_value_usd: s.implied_value_usd,
      watchlist: s.watchlist,
      farm_steps: s.farm_steps,
    })),
    live,
  };
  return { board, radar };
}

/** The gate's shape, checked before anything is written. Null means valid. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100-4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let previous = Number.POSITIVE_INFINITY;
  let allSame = true;
  for (let i = 0; i < board.length; i++) {
    const row = board[i]!;
    if (!slugs.has(row.slug)) return `row ${i + 1}: slug ${row.slug} is not in the snapshot`;
    if (seen.has(row.slug)) return `row ${i + 1}: slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (row.rank !== i + 1) return `row ${i + 1}: rank is ${row.rank}`;
    if (!(row.implied_value_usd > 0) || row.implied_value_usd > 100_000_000_000_000) return `row ${i + 1}: implied value out of range`;
    if (row.implied_value_usd > previous) return `row ${i + 1}: implied value rises with rank`;
    if (row.implied_value_usd !== board[0]!.implied_value_usd) allSame = false;
    previous = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `row ${i + 1}: farm_steps holds ${row.farm_steps.length} steps`;
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `row ${i + 1}: a farm step is ${len} characters`;
    }
  }
  if (allSame) return 'every implied value is the same: not a ranking';
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist slug ${slug} is missing from the board`;
  }
  return null;
}

/** The dashboard's data file: one global the page reads, nothing else. */
export function dataScript(radar: Radar): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
