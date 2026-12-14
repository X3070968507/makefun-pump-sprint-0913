// Offline checks: synthetic hello/batch flow through the real shim state.
// Run with: node test_entry.ts

import assert from 'node:assert';
import { BotState, LAMPORTS_PER_SOL, type Batch, type Hello } from './vendor/makefun-bot.ts';
import { onBatch, resetTracks } from './strategy.ts';

const MINT = '7xKz9mQp4vN2sR8tW3yB6cD5fG1hJ4kL9nP2qS5vX8zA';
const SOL = LAMPORTS_PER_SOL;

function hello(): Hello {
  return {
    protocol: 'agent-fun/replay/v2',
    seed: '7',
    capital: { lamports: String(10n * SOL) },
    caps: {
      max_open_positions: 5,
      max_order_bps_of_real_reserve: 100,
      max_orders_per_batch: 16,
      shorts: false,
      leverage: false,
    },
    fees: { base_fee_lamports: '5000', priority_fee_lamports: '100000' },
  } as Hello;
}

function batch(seq: number, slot: number, events: Batch['events']): Batch {
  return {
    seq,
    slot,
    fills: [],
    marks: [],
    events,
    account: { cash_lamports: String(10n * SOL), positions: [] },
  } as Batch;
}

function create(slot: number): Batch['events'][number] {
  return {
    event: 'CreateEvent',
    mint: MINT,
    slot,
    virtual_token_reserves: '1000000000000',
    virtual_quote_reserves: String(30n * SOL),
    real_token_reserves: '1000000000000',
  } as Batch['events'][number];
}

function trade(slot: number, virtualQuoteSol: bigint, realQuoteSol: bigint): Batch['events'][number] {
  return {
    event: 'TradeEvent',
    mint: MINT,
    slot,
    virtual_token_reserves: '900000000000',
    virtual_quote_reserves: String(virtualQuoteSol * SOL),
    real_token_reserves: '900000000000',
    real_quote_reserves: String(realQuoteSol * SOL),
  } as Batch['events'][number];
}

function replay(): string {
  resetTracks();
  const state = new BotState(hello());
  const seen: string[] = [];
  const steps: Array<[number, Batch['events']]> = [
    [100, [create(100)]],
    [130, Array.from({ length: 12 }, (_, i) => trade(110 + i, 45n, 20n))],
    [200, [trade(200, 40n, 18n)]],
  ];
  steps.forEach(([slot, events], seq) => {
    const b = batch(seq, slot, events);
    state.applyBatch(b);
    seen.push(JSON.stringify(onBatch(state, b), (_, v) => (typeof v === 'bigint' ? String(v) : v)));
  });
  return seen.join('\n');
}

// No proof yet, no buy; a young coin with early lift buys at target stake.
resetTracks();
{
  const state = new BotState(hello());
  const b0 = batch(0, 100, [create(100)]);
  state.applyBatch(b0);
  assert.deepEqual(onBatch(state, b0), []);
  const b1 = batch(1, 130, Array.from({ length: 12 }, (_, i) => trade(110 + i, 45n, 20n)));
  state.applyBatch(b1);
  const orders = onBatch(state, b1);
  assert.equal(orders.length, 1);
  assert.equal(orders[0].side, 'buy');
  if (orders[0].side === 'buy') assert.equal(BigInt(orders[0].quote_lamports), (SOL * 15n) / 100n);
}

// A vertical candle is never chased.
resetTracks();
{
  const state = new BotState(hello());
  const b0 = batch(0, 100, [create(100)]);
  state.applyBatch(b0);
  onBatch(state, b0);
  const b1 = batch(1, 130, Array.from({ length: 12 }, (_, i) => trade(110 + i, 900n, 20n)));
  state.applyBatch(b1);
  assert.deepEqual(onBatch(state, b1), []);
}

// Same data twice, byte-identical orders.
assert.equal(replay(), replay());

console.log('all checks passed');
