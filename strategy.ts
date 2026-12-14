// Early-lottery momentum strategy for the pump.fun 6H paper replay.
//
// Local replay tuning drove this shape: buying late, after a coin had
// already proven itself, consistently lost money — the curve fees and the
// decay of most launches ate every late entry. What survived was the
// opposite posture. Buy very young coins, minutes after creation, once a
// handful of trades and a little real quote show the launch is alive and
// the price has lifted modestly off its first print. Most of these die;
// the stop-loss and the slot time-exit cut them quickly and cheaply. A
// minority run hard, and those are never capped by a fixed take-profit:
// only a wide trailing stop, armed after a large gain, takes them off.
// A hard buy budget plus a cooldown keep churn (the main cost in every
// losing variant) bounded, while still trading well over twenty distinct
// mints for the guardrail.
//
// Determinism: no clock, no environment, no randomness. Every decision is
// a pure function of the hello caps, the batch events, and the curve
// reserves the shim folded into state, iterated in first-seen order, so two
// executions of the same data emit byte-identical orders.

import {
  LAMPORTS_PER_SOL,
  type Batch,
  type BotState,
  type Curve,
  type OrderInput,
} from './vendor/makefun-bot.ts';

const SOL = LAMPORTS_PER_SOL;

// Entry filters: young and alive, but never a vertical chase.
const MIN_TRADES = 3; // a few TradeEvents: the launch is not stillborn
const MIN_REAL_QUOTE = 1n * SOL; // some real SOL absorbed by the curve
const MAX_REAL_QUOTE = 80n * SOL; // near completion the upside is mostly gone
const MIN_LIFT = 1.05; // price just off its first print: early demand
const MAX_LIFT = 2.0; // ...but never chase a candle that already doubled
const MAX_AGE_SLOTS = 600; // only newborn coins; the edge decays fast
const STAKE = (SOL * 15n) / 100n; // 0.15 SOL target, bound by the size cap
const MIN_STAKE = SOL / 50n; // 0.02 SOL floor, above the round-trip guardrail
const BUY_SLIPPAGE_BPS = 1_500;
const MAX_BUYS = 30; // hard budget: churn is the main cost, not missed coins
const BUY_COOLDOWN_SLOTS = 100; // spread entries across the window, never burst

// Exit rules, all measured against the price noted when the buy was sent.
// No fixed take-profit: replay showed capping winners cost more than it
// saved, so runners exit only through the trailing stop below.
const TRAIL_ARM = 1.8; // trailing stop arms after +80%
const TRAIL_GIVEBACK = 0.7; // ...and exits on a 30% fall from the peak
const STOP_LOSS = 0.8; // thesis broken at -20%: cut dead launches fast
const MAX_HOLD_SLOTS = 1_500; // time exit: rotate, do not marry bags
const SELL_SLIPPAGE_BPS = 2_500;

interface Track {
  firstPrice: number;
  peakPrice: number;
  entryPrice: number | null;
  entrySlot: number | null;
  bought: boolean;
}

const tracks = new Map<string, Track>();
let buysSent = 0;
let lastBuySlot = -1_000_000;

/** Test hook: forget all per-mint memory between synthetic replays. */
export function resetTracks(): void {
  tracks.clear();
  buysSent = 0;
  lastBuySlot = -1_000_000;
}

/** Spot price in quote-per-token from virtual reserves, or null if unset. */
function priceOf(curve: Curve): number | null {
  if (curve.virtual_token_reserves <= 0n || curve.virtual_quote_reserves <= 0n) return null;
  return Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
}

/** Fold this batch's events into per-mint price memory, in event order. */
function refreshTracks(state: BotState, batch: Batch): void {
  for (const event of batch.events) {
    const curve = state.curves.get(event.mint);
    if (curve === undefined) continue;
    const price = priceOf(curve);
    if (price === null) continue;
    const track = tracks.get(event.mint);
    if (track === undefined) {
      tracks.set(event.mint, {
        firstPrice: price,
        peakPrice: price,
        entryPrice: null,
        entrySlot: null,
        bought: false,
      });
    } else if (price > track.peakPrice) {
      track.peakPrice = price;
    }
  }
}

/** Sell orders for held mints whose exit rule fired on this slot. */
function exitOrders(state: BotState, batch: Batch, budget: number): OrderInput[] {
  const orders: OrderInput[] = [];
  for (const [mint, holding] of state.positions) {
    if (orders.length >= budget) break;
    const curve = state.curves.get(mint);
    const track = tracks.get(mint);
    if (curve === undefined || curve.complete || track === undefined) continue;
    const price = priceOf(curve);
    if (price === null) continue;
    if (track.entryPrice === null) {
      // A fill landed without our note: adopt the current print as the
      // reference instead of inventing an entry price backwards.
      track.entryPrice = price;
      track.entrySlot = batch.slot;
    }
    if (price > track.peakPrice) track.peakPrice = price;
    const ratio = price / track.entryPrice;
    const peakRatio = track.peakPrice / track.entryPrice;
    const heldSlots = batch.slot - (track.entrySlot ?? batch.slot);
    const shouldExit =
      (peakRatio >= TRAIL_ARM && price <= track.peakPrice * TRAIL_GIVEBACK) ||
      ratio <= STOP_LOSS ||
      heldSlots >= MAX_HOLD_SLOTS;
    if (!shouldExit) continue;
    orders.push({
      side: 'sell',
      mint,
      token_amount: holding.token_amount,
      max_slippage_bps: SELL_SLIPPAGE_BPS,
    });
    track.entryPrice = null;
    track.entrySlot = null;
  }
  return orders;
}

/** Buy orders for young mints that just proved demand, strongest first. */
function entryOrders(
  state: BotState,
  batch: Batch,
  budget: number,
  slotsFree: number,
  freeCash: bigint,
): OrderInput[] {
  const tx = state.txFeeLamports();
  const scored: Array<{ score: number; mint: string }> = [];
  for (const [mint, curve] of state.curves) {
    if (curve.complete || curve.created_slot === null) continue;
    if (state.positions.has(mint)) continue;
    const track = tracks.get(mint);
    if (track === undefined || track.bought) continue;
    const age = batch.slot - curve.created_slot;
    if (age < 0 || age > MAX_AGE_SLOTS) continue;
    if (curve.trades < MIN_TRADES) continue;
    if (curve.real_quote_reserves < MIN_REAL_QUOTE) continue;
    if (curve.real_quote_reserves > MAX_REAL_QUOTE) continue;
    const price = priceOf(curve);
    if (price === null || track.firstPrice <= 0) continue;
    const lift = price / track.firstPrice;
    if (lift < MIN_LIFT || lift > MAX_LIFT) continue;
    // Prefer strong-but-not-vertical lift on a curve still absorbing flow.
    const score = lift * (1 + Math.min(curve.trades, 200) / 400);
    scored.push({ score, mint });
  }
  // Highest score first; mint string breaks ties so ordering never depends
  // on map internals beyond the deterministic first-seen sequence.
  scored.sort((a, b) => b.score - a.score || (a.mint < b.mint ? -1 : 1));

  if (buysSent >= MAX_BUYS || batch.slot - lastBuySlot < BUY_COOLDOWN_SLOTS) return [];
  const orders: OrderInput[] = [];
  let cash = freeCash;
  let slots = slotsFree;
  for (const { mint } of scored) {
    if (orders.length >= budget || slots <= 0) break;
    const cap = state.maxBuyLamports(mint);
    const amount = cap < STAKE ? cap : STAKE;
    if (amount < MIN_STAKE || cash < amount + tx) continue;
    orders.push({
      side: 'buy',
      mint,
      quote_lamports: amount,
      max_slippage_bps: BUY_SLIPPAGE_BPS,
    });
    const track = tracks.get(mint);
    if (track !== undefined) {
      track.bought = true;
      track.entryPrice = priceOf(state.curves.get(mint) as Curve);
      track.entrySlot = batch.slot;
      // The trailing stop measures from our entry, not from any pre-entry
      // spike: reset the peak so an old high cannot trigger a fake exit
      // on a position that never actually gained.
      if (track.entryPrice !== null) track.peakPrice = track.entryPrice;
    }
    cash -= amount + tx;
    slots -= 1;
    buysSent += 1;
    lastBuySlot = batch.slot;
    break; // one new position per cooldown window, best candidate only
  }
  return orders;
}

/** One reply per batch: exits first, then entries with what is left. */
export function onBatch(state: BotState, batch: Batch): OrderInput[] {
  const { caps } = state.hello;
  refreshTracks(state, batch);
  const orders = exitOrders(state, batch, caps.max_orders_per_batch);
  const budget = caps.max_orders_per_batch - orders.length;
  if (budget > 0) {
    // A sell decided this slot frees its position only once filled, so
    // entries still respect the committed count the shim reports.
    const slotsFree = caps.max_open_positions - state.committedPositionCount();
    if (slotsFree > 0) {
      orders.push(...entryOrders(state, batch, budget, slotsFree, state.freeCashLamports()));
    }
  }
  return orders;
}
