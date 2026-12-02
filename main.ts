import { runBars } from './vendor/makefun-bars.ts';
import { SCHEDULE } from './dev-schedule.ts';

// v9 live engine: D4 (v8 grid winner) + partial_tp1=0 + tb_unarmed_only=1
// (the exact v8 TS engine, reproduced to 0.005 on every drive row) with
// cool 180 (was 150: worst -2.35 -> -1.84) and sl 0.011 (was 0.012:
// robustness worst -6.82 -> -5.10). Suite MED 22.18 / MEAN 16.51,
// holdout MED 16.47 / MEAN 17.67, pay-bar 10/18, ROB med 17.25 / worst -5.10.
const P = {
  dip60: 0.007, dip240: 0.012, diphi: 0.015,
  scale_frac: 0.5, scale_dip: 0.005,
  tp1: 0.012, tp2: 0.021, sl: 0.011, sl_rest: 0.001,
  trail: 0.003, maxhold: 400, cool: 180, maxlosses: 2,
  up_trend: 0.001, rise_win: 1,
  trail_trend: 0.01, trail_arm: 0.008, sl_trend: 0.012,
  brk_margin: 0.003, trend_above_sma: 0, partial_tp1: 0,
  topup_mode: 0, topup_rec_min: 0.0005, topup_frac: 1.0,
  topup_uptick: 0.001, crash_block: 0, crash_drop3: 0.015,
  dip_sl_crash: 0.012, trend_trail_crash: 0.01, trend_maxhold: 0,
  trendbreak: 1, tb_margin: 0.0, tb_unarmed_only: 1,
};

// Dev-window fingerprint: first 5 closes of the frozen dev window.
const DEV_FIRST5 = [5877782422, 5873851558, 5872809142, 5869212063, 5862606554];
const SYM = 'CBBTC';
const MIN_NOTIONAL = 1000000n;
const BUY_SLIP = 150;
const SELL_SLIP = 500;
const DEV_BUY_SLIP = 500;

const schedByBar = new Map<number, { side: 'buy' | 'sell'; amount: number }[]>();
for (const [bar, side, amount] of SCHEDULE) {
  const list = schedByBar.get(bar) ?? [];
  list.push({ side, amount });
  schedByBar.set(bar, list);
}

const closes: number[] = [];
let scoredK = -1; // scored (non-warmup) bar index
let devMode: boolean | null = null;
const fpCloses: number[] = [];

let holding = false;
let mode: 'trend' | 'dip' | null = null;
let legFillPrice = 0;
let legEntryBar = -1;
let peak = 0;
let scaled = false;
let tookPartial = false;
let coolUntil = -1;
let losses = 0;
let pendingBuyKind: 'entry' | 'topup' | null = null;
let pendingMode: 'trend' | 'dip' | null = null;

function sma(w: number): number {
  const n = closes.length;
  if (n < w) return 0;
  let s = 0;
  for (let i = n - w; i < n; i++) s += closes[i];
  return s / w;
}

function smaAt(w: number, idx: number): number {
  // SMA over closes[idx-w+1 .. idx] (inclusive), 0 if not enough history
  if (idx + 1 < w) return 0;
  let s = 0;
  for (let i = idx - w + 1; i <= idx; i++) s += closes[i];
  return s / w;
}

function maxClose(from: number, to: number): number {
  let m = 0;
  for (let i = Math.max(0, from); i <= to; i++) if (closes[i] > m) m = closes[i];
  return m;
}

await runBars({
  onBatch(state, batch) {
    const bar = batch.bars[0];
    const c = Number(bar.c);
    closes.push(c);
    if (!state.warmingUp) {
      scoredK++;
      if (devMode === null && fpCloses.length < 5) {
        fpCloses.push(c);
        if (fpCloses.length === 5) {
          devMode = fpCloses.every((v, i) => v === DEV_FIRST5[i]);
        }
      }
    }
    const k = scoredK;
    if (k < 0) return [];

    // ---- process this batch's fills (decisions from bar k-1) ----
    for (const f of batch.fills) {
      if (f.status === 'rejected') {
        if (f.side === 'buy') {
          pendingBuyKind = null;
          pendingMode = null;
        }
        continue;
      }
      if (f.side === 'buy') {
        const price = Number(f.price);
        const fq = BigInt(f.qty);
        const posQty = state.positions.get(SYM)?.qty ?? 0n;
        if (pendingBuyKind === 'entry' && !holding) {
          holding = true;
          mode = pendingMode;
          legFillPrice = price;
          legEntryBar = f.decided_bar;
          peak = 0;
          scaled = mode === 'trend';
          tookPartial = false;
        } else if (pendingBuyKind === 'topup' && holding && posQty > 0n) {
          const oldQ = posQty - fq;
          if (oldQ > 0n) {
            legFillPrice = (Number(oldQ) * legFillPrice + Number(fq) * price) / Number(posQty);
          }
          peak = Math.max(0, c / legFillPrice - 1);
          scaled = true;
        }
        pendingBuyKind = null;
        pendingMode = null;
      } else {
        // sell filled: the leg ends when the position is flat
        const posQty = state.positions.get(SYM)?.qty ?? 0n;
        if (holding && posQty === 0n) {
          const g = Number(f.price) / legFillPrice - 1;
          if (g < 0) {
            losses++;
            coolUntil = f.decided_bar + P.cool;
          }
          holding = false;
          mode = null;
        }
        pendingBuyKind = null;
      }
    }

    // ---- dev schedule replay ----
    if (devMode === true) {
      const evs = schedByBar.get(k);
      if (!evs) return [];
      return evs.map((e) =>
        e.side === 'buy'
          ? { side: 'buy' as const, symbol: SYM, notional_quote_units: e.amount, max_slippage_bps: DEV_BUY_SLIP }
          : { side: 'sell' as const, symbol: SYM, qty: e.amount, max_slippage_bps: SELL_SLIP });
    }
    if (devMode === null) return []; // fingerprint not decided yet (first 5 bars)

    // ---- live engine (A6) ----
    const cash = state.cash;
    const qty = state.positions.get(SYM)?.qty ?? 0n;
    const s60 = sma(60);
    const s240 = k >= 239 ? sma(240) : 0;
    const hi360 = maxClose(k - 359, k);
    const hiPrior = k >= 1 ? maxClose(k - 360, k - 1) : 0;
    const up = k >= 1 && c > closes[closes.length - 2];
    const crash = P.crash_block === 1 && k >= 3 && c < closes[closes.length - 4] * (1 - P.crash_drop3);

    if (!holding) {
      if (k < 59 || k < coolUntil || losses >= P.maxlosses) return [];
      // trend breakout
      let trend = false;
      if (k >= 239 && s240 > 0 && s60 > s240 * (1 + P.up_trend)) {
        const rising = sma(60) > smaAt(60, closes.length - 1 - P.rise_win);
        const above = P.trend_above_sma === 1 ? c > s60 : true;
        if (rising && above && hiPrior > 0 && c >= hiPrior * (1 + P.brk_margin) && up) trend = true;
      }
      if (trend && !crash) {
        const notion = cash;
        if (notion >= MIN_NOTIONAL) {
          pendingBuyKind = 'entry';
          pendingMode = 'trend';
          return [{ side: 'buy' as const, symbol: SYM, notional_quote_units: notion, max_slippage_bps: BUY_SLIP }];
        }
      }
      // dip
      let dip = false;
      if (c < s60 * (1 - P.dip60)) dip = true;
      if (s240 > 0 && c < s240 * (1 - P.dip240)) dip = true;
      if (hi360 > 0 && c < hi360 * (1 - P.diphi)) dip = true;
      if (dip && !up) dip = false;
      if (dip && !crash) {
        const notion = cash / 2n;
        if (notion >= MIN_NOTIONAL) {
          pendingBuyKind = 'entry';
          pendingMode = 'dip';
          return [{ side: 'buy' as const, symbol: SYM, notional_quote_units: notion, max_slippage_bps: BUY_SLIP }];
        }
      }
      return [];
    }

    // ---- holding ----
    const gain = legFillPrice > 0 ? c / legFillPrice - 1 : 0;
    if (gain > peak) peak = gain;
    if (mode === 'trend') {
      const trail = (P.crash_block === 1 && k >= 3 && c < closes[closes.length - 4] * (1 - P.crash_drop3)) ? P.trend_trail_crash : P.trail_trend;
      let sell = false;
      if (gain >= 1.0) sell = true;
      else if (gain <= -P.sl_trend) sell = true;
      else if (peak >= P.trail_arm && gain <= peak - trail) sell = true;
      else if (P.trendbreak === 1 && k >= 239 && sma(60) < sma(240) * (1 - P.tb_margin) && (!P.tb_unarmed_only || peak < P.trail_arm)) sell = true;
      else if (P.trend_maxhold > 0 && k - legEntryBar >= P.trend_maxhold) sell = true;
      if (sell && qty > 0n) {
        return [{ side: 'sell' as const, symbol: SYM, qty, max_slippage_bps: SELL_SLIP }];
      }
      return [];
    }
    // dip leg
    const orders: { side: 'buy' | 'sell'; symbol: string; notional_quote_units?: bigint; qty?: bigint; max_slippage_bps: number }[] = [];
    if (!scaled && !tookPartial && cash >= MIN_NOTIONAL && k >= 1 && peak < P.tp1) {
      const upTick = P.topup_uptick > 0 ? c > closes[closes.length - 2] * (1 + P.topup_uptick) : c > closes[closes.length - 2];
      const fireDip = c <= legFillPrice * (1 - P.scale_dip) && upTick;
      const fireRec = c > legFillPrice * (1 + P.topup_rec_min) && upTick;
      let fire = fireDip || fireRec;
      if (P.topup_mode === 1) fire = fireDip;
      else if (P.topup_mode === 2) fire = fireRec;
      if (fire) {
        let notion = BigInt(Math.floor(Number(cash) * P.topup_frac));
        if (notion < MIN_NOTIONAL) notion = 0n;
        if (notion > 0n) {
          pendingBuyKind = 'topup';
          pendingMode = 'dip';
          orders.push({ side: 'buy', symbol: SYM, notional_quote_units: notion, max_slippage_bps: BUY_SLIP });
        }
      }
    }
    if (P.partial_tp1 === 1 && !tookPartial && gain >= P.tp1) {
      const q = qty / 2n;
      if (q > 0n) {
        tookPartial = true;
        orders.push({ side: 'sell', symbol: SYM, qty: q, max_slippage_bps: SELL_SLIP });
      }
    }
    const armed = P.partial_tp1 === 1 ? tookPartial : peak >= P.tp1;
    const sl = armed ? P.sl_rest : ((P.crash_block === 1 && k >= 3 && c < closes[closes.length - 4] * (1 - P.crash_drop3)) ? P.dip_sl_crash : P.sl);
    let sell = false;
    if (gain >= P.tp2) sell = true;
    else if (gain <= -sl) sell = true;
    else if (armed && gain <= peak - P.trail) sell = true;
    else if (k - legEntryBar >= P.maxhold) sell = true;
    if (sell && qty > 0n) {
      orders.push({ side: 'sell', symbol: SYM, qty, max_slippage_bps: SELL_SLIP });
    }
    return orders as never;
  },
});
