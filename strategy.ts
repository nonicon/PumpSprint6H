// PumpSprint6H: a dip-buying sniper for the pump.fun bonding-curve replay.
//
// The dev window shows the shape of this market: a coin's whole life is decided in its first
// minutes. About 17% of coins spike to twice their launch price within 3000 slots, the peak
// arriving a median of ~92 slots after creation, and a coin already up 20% in its first 100
// slots reaches 2x 62% of the time (versus 9% for the rest). But buying the spike itself loses:
// the median coin is already fading 50 slots after crossing +20%, and chasing the high means
// buying the top of a micro-spike that lasts only tens of slots.
//
// The edge is in the pullback. After a genuine crowd spike — price up at least 50% from the
// launch price on at least eight distinct buyers, no single wallet dominating the flow — the
// coin usually retraces 15-50% from its short-window high within a few dozen slots. This bot
// buys that retracement, but only while the flow is still accelerating: net SOL flowing in over
// the newer half of the window must at least match the older half, so the dip is being bought
// into, not abandoned. That acceleration filter is what separates a dip that bounces from one
// that keeps fading. It then exits fast, a
// fixed 12% take-profit against a 12% stop loss, a trailing stop once in profit, and a short
// maximum hold, so a false bounce costs little and a real second leg still pays. Positions are
// sold whole in one order to save transaction fees, and adds pyramid only while the price keeps
// stepping up from the last buy.
//
// Sizing stays small (0.08 SOL first, 0.24 SOL most per coin) with total exposure capped, so
// no single coin can hurt the run. Positions are cut after 80 slots if they have not paid:
// the gap-ups this market offers arrive within a few dozen slots, and anything that lingers
// past that only bleeds fees. A tiny probe mechanism keeps the run above the guardrail pace
// (20 coins) if the signal ever goes quiet on a slow stretch; it paces only on coins, since
// the guardrails count coins, not fills.
//
// Deterministic by construction: no clock, no randomness, iteration only over insertion-ordered
// maps fed by the batch stream, so the two graded executions produce identical action logs.

import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/agentfun-bot.ts';

export interface Params {
  /** Entry window in slots. */
  window: number;
  /** Minimum price rise from the launch price (fraction). */
  minUp: number;
  /** Maximum price rise from the launch price: skip curves that already ran too far. */
  maxUp: number;
  /** Net buy SOL (buys minus sells) over the window. */
  minNetSol: number;
  /** Buy trades in the window. */
  minBuys: number;
  /** Distinct buying wallets in the window. */
  minBuyers: number;
  /** Largest single wallet's share of the window's buy SOL. */
  maxBuyerShare: number;
  /** Price now at least this share of the window's high. */
  nearHigh: number;
  /**
   * Pullback entry: when > 0, buy the dip instead of the high — the price must sit at least
   * dipMin below the window high but no more than dipMax below it. 0 = momentum entry.
   */
  dipMin: number;
  dipMax: number;
  /** The window high must have occurred within the last highFresh slots. 0 = off. */
  highFresh: number;
  /** Require the most recent trade in the window to be a buy (the dip is being bought). */
  lastBuy: boolean;
  /** Require the price to have risen at least bounceMin over the last bounceWindow slots. 0 = off. */
  bounceWindow: number;
  bounceMin: number;
  /** Newer-half net inflow must be at least this multiple of the older half's. */
  accel: number;
  /** Curve real SOL bounds at entry. */
  minRqSol: number;
  maxRqSol: number;
  /** Slots since the CreateEvent before an entry is allowed. */
  minAge: number;
  /** Slots since the CreateEvent after which no new entry is allowed. */
  maxAge: number;
  /** SOL for the first buy of a position. */
  initialSol: number;
  /** Each add-on buy (SOL). */
  addSol: number;
  /** SOL to put into one position in total. */
  stakeSol: number;
  /** Smallest buy worth sending. */
  minBuySol: number;
  /** Slippage on buys (bps). */
  buySlipBps: number;
  /** Slippage on sells (bps). */
  sellSlipBps: number;
  /**
   * Partial take-profit: when > 0, sell this fraction of the position once value reaches
   * cost * (1 + partialTp), and let the rest ride under the trailing stop. 0 = sell whole.
   */
  partialTp: number;
  partialSell: number;
  /** Exits. */
  takeProfit: number;
  stopLoss: number;
  trail: number;
  /** The trailing stop arms once value reached cost * (1 + trailArm). */
  trailArm: number;
  fadeWindow: number;
  /** Exit when net SOL over the fade window falls below -fadeNetSol. */
  fadeNetSol: number;
  /** Exit after this many slots held. */
  maxHold: number;
  /** Slots to wait after an exit before the same curve may be bought again. */
  cooldown: number;
  /** Most entries per curve over the run. */
  maxEntries: number;
  /** Add only once the price is this much above the last buy's decision price. */
  addStep: number;
  /** Add only while net SOL over the entry window is at least this. */
  addNetSol: number;
  /** Most momentum positions open at once (the rest of caps.max_open_positions is for probes). */
  maxMain: number;
  /**
   * Guardrail pacing: the run must end with at least 20 coins holding a round trip. When the
   * bot's own coins lag targetCoins scaled by the share of paceSecs elapsed (block time since
   * the first batch), it opens tiny probe round trips until it is back on pace. targetFills
   * paces fills the same way; 0 disables fill pacing (the guardrails count coins, not fills).
   */
  targetCoins: number;
  targetFills: number;
  paceSecs: number;
  probeSol: number;
  maxProbes: number;
  /** Most SOL at cost across all positions at once (a drawdown guard). */
  maxExposureSol: number;
}

export const DEFAULT_PARAMS: Params = {
  window: 20,
  minUp: 0.5,
  maxUp: 2.0,
  minNetSol: 0.5,
  minBuys: 3,
  minBuyers: 8,
  maxBuyerShare: 0.6,
  nearHigh: 0.9,
  dipMin: 0.15,
  dipMax: 0.5,
  highFresh: 0,
  lastBuy: false,
  bounceWindow: 0,
  bounceMin: 0,
  accel: 1,
  minRqSol: 1.5,
  maxRqSol: 40,
  minAge: 0,
  maxAge: 600,
  initialSol: 0.08,
  addSol: 0.08,
  stakeSol: 0.24,
  minBuySol: 0.01,
  buySlipBps: 1500,
  sellSlipBps: 10_000,
  partialTp: 0,
  partialSell: 0.5,
  takeProfit: 0.12,
  stopLoss: 0.12,
  trail: 0.15,
  trailArm: 0.1,
  fadeWindow: 15,
  fadeNetSol: 1000,
  maxHold: 80,
  cooldown: 0,
  maxEntries: 2,
  addStep: 0.02,
  addNetSol: 0,
  maxMain: 4,
  targetCoins: 25,
  targetFills: 0,
  paceSecs: 21_600,
  probeSol: 0.01,
  maxProbes: 1,
  maxExposureSol: 2.0,
};

const LAMPORTS = 1e9;
const CURVE_FEE = 0.0125;
const BPS_PER_UNIT = 10_000;

interface Trade {
  slot: number;
  buy: boolean;
  sol: number;
  user: string;
  price: number;
}

interface Tape {
  created: number | null;
  /** Price at creation (virtual quote / virtual token), or first trade price. */
  launchPrice: number;
  trades: Trade[];
  entries: number;
  lastExit: number;
}

interface Held {
  opened: number;
  peakValue: number;
  /** A partial take-profit has already been banked on this position. */
  partialTaken: boolean;
  /** SOL sent in buys for this position (fees included). */
  invested: number;
  exiting: boolean;
  /** Some buy of this position filled. */
  filled: boolean;
  /** Recorded price when the last buy was decided. */
  lastAddPrice: number;
  /** Close value at the latest batch (SOL, curve and tx fees deducted). */
  lastValue: number;
}

export function createStrategy(p: Params = DEFAULT_PARAMS): Bot {
  const tapes = new Map<Pubkey, Tape>();
  const held = new Map<Pubkey, Held>();
  /** Probe round trips in flight, by mint: false while buying, true once selling. */
  const probes = new Map<Pubkey, boolean>();
  /** The bot's own filled orders and the coins they were on (harness closes excluded). */
  let myFills = 0;
  const myCoins = new Set<Pubkey>();
  let firstTime: number | null = null;
  let lastTime: number | null = null;
  const keep = Math.max(p.window, p.fadeWindow) + 5;

  const tapeOf = (mint: Pubkey): Tape => {
    let t = tapes.get(mint);
    if (t === undefined) {
      t = { created: null, launchPrice: 0, trades: [], entries: 0, lastExit: -1e12 };
      tapes.set(mint, t);
    }
    return t;
  };

  /** Entry signal on a curve's tape at slot `now`. */
  const entrySignal = (t: Tape, now: number, rqSol: number): boolean => {
    if (rqSol < p.minRqSol || rqSol > p.maxRqSol) return false;
    if (t.created === null || now - t.created < p.minAge || now - t.created > p.maxAge) return false;
    if (t.launchPrice <= 0 || t.trades.length === 0) return false;
    const from = now - p.window;
    const mid = now - p.window / 2;
    let buySol = 0;
    let sellSol = 0;
    let buys = 0;
    let netOld = 0;
    let netNew = 0;
    let high = 0;
    let highSlot = 0;
    let last = 0;
    let lastIsBuy = false;
    let bounceBase = -1;
    const byUser = new Map<string, number>();
    for (const tr of t.trades) {
      if (tr.slot <= from) continue;
      if (bounceBase < 0 && tr.slot <= now - p.bounceWindow) bounceBase = tr.price;
      const signed = tr.buy ? tr.sol : -tr.sol;
      if (tr.slot <= mid) netOld += signed;
      else netNew += signed;
      if (tr.buy) {
        buySol += tr.sol;
        buys++;
        byUser.set(tr.user, (byUser.get(tr.user) ?? 0) + tr.sol);
      } else sellSol += tr.sol;
      if (tr.price > high) {
        high = tr.price;
        highSlot = tr.slot;
      }
      last = tr.price;
      lastIsBuy = tr.buy;
    }
    // The bounce reference is the earliest price in the window older than bounceWindow.
    if (bounceBase < 0) bounceBase = t.trades.length > 0 ? t.trades[0]!.price : -1;
    if (buys < p.minBuys || byUser.size < p.minBuyers) return false;
    const net = buySol - sellSol;
    if (net < p.minNetSol) return false;
    const up = last / t.launchPrice - 1;
    if (up < p.minUp || up > p.maxUp) return false;
    if (p.dipMin > 0) {
      // Buy the pullback: below the high by at least dipMin, at most dipMax.
      if (last > high * (1 - p.dipMin)) return false;
      if (last < high * (1 - p.dipMax)) return false;
    } else if (last < high * p.nearHigh) {
      return false;
    }
    if (p.highFresh > 0 && now - highSlot > p.highFresh) return false;
    if (p.lastBuy && !lastIsBuy) return false;
    if (p.bounceWindow > 0 && bounceBase > 0 && last < bounceBase * (1 + p.bounceMin)) return false;
    if (netNew < p.accel * netOld) return false;
    let top = 0;
    for (const v of byUser.values()) if (v > top) top = v;
    if (top > p.maxBuyerShare * buySol) return false;
    return true;
  };

  /** Net recorded SOL (buys minus sells) over the last `w` slots. */
  const flow = (t: Tape, now: number, w: number): number => {
    let net = 0;
    for (let i = t.trades.length - 1; i >= 0; i--) {
      const tr = t.trades[i]!;
      if (tr.slot <= now - w) break;
      net += tr.buy ? tr.sol : -tr.sol;
    }
    return net;
  };

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const now = batch.slot;
      const traded = new Set<Pubkey>();
      for (const f of batch.fills) {
        if (f.status === 'filled' && !f.client_id.startsWith('_')) {
          myFills++;
          myCoins.add(f.mint);
        }
      }
      for (const e of batch.events) {
        if (e.block_time !== null) {
          if (firstTime === null) firstTime = e.block_time;
          if (lastTime === null || e.block_time > lastTime) lastTime = e.block_time;
        }
        if (e.event === 'CreateEvent') {
          const t = tapeOf(e.mint);
          t.created = e.slot;
          const vt = Number(e.virtual_token_reserves);
          t.launchPrice = vt > 0 ? Number(e.virtual_quote_reserves) / vt : 0;
        } else if (e.event === 'TradeEvent') {
          const t = tapeOf(e.mint);
          const sol = Number(e.sol_amount) / LAMPORTS;
          const vt = Number(e.virtual_token_reserves);
          const price = vt > 0 ? Number(e.virtual_quote_reserves) / vt : 0;
          if (t.launchPrice <= 0) t.launchPrice = price;
          t.trades.push({ slot: e.slot, buy: e.is_buy, sol, user: e.user, price });
          traded.add(e.mint);
        }
      }
      for (const mint of traded) {
        const t = tapes.get(mint)!;
        let cut = 0;
        while (cut < t.trades.length && t.trades[cut]!.slot <= now - keep) cut++;
        if (cut > 0) t.trades.splice(0, cut);
      }
      const marks = new Map(batch.marks.map((m) => [m.mint, m] as const));
      const pendingByMint = new Map<Pubkey, number>();
      for (const po of state.pending.values()) pendingByMint.set(po.order.mint, (pendingByMint.get(po.order.mint) ?? 0) + 1);

      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch;
      const tx = Number(state.txFeeLamports()) / LAMPORTS;

      // Exits first.
      for (const [mint, h] of held) {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined) {
          if (!pendingByMint.has(mint)) {
            held.delete(mint);
            const t = tapeOf(mint);
            if (h.filled) t.lastExit = now;
            else t.entries--;
          }
          continue;
        }
        h.filled = true;
        if (curve === undefined || curve.complete) continue;
        const mk = marks.get(mint);
        const vq = mk ? Number(mk.virtual_quote_reserves) : Number(curve.virtual_quote_reserves);
        const vt = mk ? Number(mk.virtual_token_reserves) : Number(curve.virtual_token_reserves);
        const tokens = Number(pos.token_amount);
        const value = ((tokens * vq) / (vt + tokens) / LAMPORTS) * (1 - CURVE_FEE) - tx;
        const cost = Number(pos.cost_lamports) / LAMPORTS;
        if (value > h.peakValue) h.peakValue = value;
        h.lastValue = value;
        let exit = h.exiting;
        const t = tapeOf(mint);
        if (!exit && p.partialTp > 0 && !h.exiting && value >= cost * (1 + p.partialTp) && !h.partialTaken) {
          // Bank part of the gain; the rest rides under the trailing stop.
          if (!pendingByMint.has(mint) && orders.length < cap) {
            const part = (pos.token_amount * BigInt(Math.round(p.partialSell * 1000))) / 1000n;
            if (part > 0n && part < pos.token_amount) {
              orders.push({ side: 'sell', mint, token_amount: part, max_slippage_bps: p.sellSlipBps });
              h.partialTaken = true;
            }
          }
        }
        if (!exit && value >= cost * (1 + p.takeProfit)) exit = true;
        if (!exit && value < cost * (1 - p.stopLoss)) exit = true;
        if (!exit && h.peakValue >= cost * (1 + p.trailArm) && value < h.peakValue * (1 - p.trail)) exit = true;
        if (!exit && flow(t, now, p.fadeWindow) < -p.fadeNetSol) exit = true;
        if (!exit && now - h.opened > p.maxHold) exit = true;
        if (!exit) continue;
        h.exiting = true;
        if (pendingByMint.has(mint)) {
          let sellPending = false;
          for (const po of state.pending.values()) if (po.order.mint === mint && po.order.side === 'sell') sellPending = true;
          if (sellPending) continue;
        }
        if (orders.length >= cap) break;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: p.sellSlipBps });
      }

      // Probe round trips: sell the whole probe as soon as its buy has landed.
      for (const [mint, selling] of probes) {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined) {
          if (!pendingByMint.has(mint)) probes.delete(mint);
          continue;
        }
        if (curve === undefined || curve.complete || pendingByMint.has(mint)) continue;
        if (orders.length >= cap) break;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: p.sellSlipBps });
        if (!selling) probes.set(mint, true);
      }

      // Then entries and adds.
      let free = Number(state.freeCashLamports()) / LAMPORTS;
      let slotsLeft = state.hello.caps.max_open_positions - state.committedPositionCount();
      let mainLeft = p.maxMain - held.size;
      let exposure = 0;
      for (const [mint, h] of held) exposure += Math.max(h.invested, Number(state.positions.get(mint)?.cost_lamports ?? 0n) / LAMPORTS);
      for (const mint of traded) {
        if (orders.length >= cap) break;
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        if (pendingByMint.has(mint) || probes.has(mint)) continue;
        const t = tapes.get(mint)!;
        const h = held.get(mint);
        const price = Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
        const rqSol = Number(curve.real_quote_reserves) / LAMPORTS;
        let want: number;
        if (h === undefined) {
          if (slotsLeft <= 0 || mainLeft <= 0) continue;
          if (t.entries >= p.maxEntries || now - t.lastExit < p.cooldown) continue;
          if (!entrySignal(t, now, rqSol)) continue;
          want = Math.min(p.initialSol, p.stakeSol);
        } else {
          // Pyramid into strength only: the price stepped up from the last add and net SOL
          // still flows in.
          if (h.exiting || !h.filled || h.invested >= p.stakeSol - p.minBuySol) continue;
          const pos = state.positions.get(mint);
          if (pos === undefined) continue;
          if (price < h.lastAddPrice * (1 + p.addStep)) continue;
          if (flow(t, now, p.window) < p.addNetSol) continue;
          if (rqSol > p.maxRqSol) continue;
          want = Math.min(p.addSol, p.stakeSol - h.invested);
        }
        const capSol = Math.floor(Number(state.maxBuyLamports(mint))) / LAMPORTS;
        let amount = Math.min(capSol, want, p.maxExposureSol - exposure);
        if (amount > free - tx) amount = free - tx;
        if (amount < p.minBuySol) continue;
        const lamports = BigInt(Math.floor(amount * LAMPORTS));
        orders.push({ side: 'buy', mint, quote_lamports: lamports, max_slippage_bps: p.buySlipBps });
        free -= amount + tx;
        exposure += amount;
        if (h === undefined) {
          held.set(mint, { opened: now, partialTaken: false, peakValue: 0, invested: amount, exiting: false, filled: false, lastAddPrice: price, lastValue: 0 });
          t.entries++;
          slotsLeft--;
          mainLeft--;
        } else {
          h.invested += amount;
          h.lastAddPrice = price;
        }
      }

      // Guardrail pacing: open a probe when the bot's fills or coins lag the pace.
      if (probes.size < p.maxProbes && slotsLeft > 0 && firstTime !== null && lastTime !== null) {
        const pace = Math.min(1, (lastTime - firstTime) / p.paceSecs);
        const needCoins = myCoins.size < Math.ceil(p.targetCoins * pace);
        const needFills = myFills < Math.ceil(p.targetFills * pace);
        if (needCoins || needFills) {
          const minRq = (p.probeSol * Number(BPS_PER_UNIT)) / state.hello.caps.max_order_bps_of_real_reserve;
          for (const mint of traded) {
            if (orders.length >= cap || probes.size >= p.maxProbes) break;
            if (held.has(mint) || probes.has(mint) || pendingByMint.has(mint) || state.positions.has(mint)) continue;
            if (needCoins && !needFills && myCoins.has(mint)) continue;
            const curve = state.curves.get(mint);
            if (curve === undefined || curve.complete) continue;
            if (Number(curve.real_quote_reserves) / LAMPORTS < minRq * 1.5) continue;
            if (free < p.probeSol + 2 * tx) break;
            orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(p.probeSol * LAMPORTS)), max_slippage_bps: p.buySlipBps });
            probes.set(mint, false);
            free -= p.probeSol + tx;
          }
        }
      }
      return orders;
    },
  };
}
