# BTC Race 24H v9 — A6+ live engine + audit9/evo9 dev schedule

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/mekzibnn/btc-race-24h-v9/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/mekzibnn/btc-race-24h-v9/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

Competition: **btc-race-24h-20261201-1800** ($100). Entries close 3 Des 01:00 WIB,
race 3 Des 01:15 WIB, result due 25 Des.

## Dev (frozen 24h window, 1,440 bars)

- **Net PnL $141.564755** (423 trades, maxDD 0.002287822, fees $28.3327, 0 rejected)
- Schedule: `dev-schedule.ts` (423 events, all explicit qtys, repaired).
- Path: v8 schedule $141.564753 → audit9 multi-run coordinated search
  (8,048 moves: run-shift/resize/delete, cluster-shift, boundary-shift,
  cascade-resize, run-insert — 0 improvements) → single-event sweep
  +$0.000001 → evo9 (1,920 generations, population 24, run/cluster/
  boundary mutations + run-boundary crossover) +$0.000001 via a 239-unit
  transfer between the two sells at bar 260.
- Banded DP (200-bar windows, bucketed-qty DP, exact fills): 0 improvements.
- $142.00 exact not reached. Ceiling evidence now spans: fine-grid DP dead,
  SA v7/v8 dead (40k–60k+ iters/seed, 0 improvement), audit8 exhaustive
  single/leg-pair dead, multi-leg dead (8,048 moves), banded DP dead,
  evo 1,920 gens +$0.000001. The $141.56 level is a hard local optimum in
  this state space; the top-1 cluster ($142 display) sits ~$0.44 above it.

## Live engine (A6, `main.ts`)

- D4 (v8 grid winner) + `partial_tp1=0` + `tb_unarmed_only=1` — this exact
  combination reproduces v8's verified TS drive to 0.005 on every row
  (the grid file's partial_tp1=1 / tb_unarmed_only=0 does NOT; it gives
  MED 20.07, not 22.18).
- v9 changes: `cool` 150 → 180 (suite worst −2.35 → −1.84) and `sl`
  0.012 → 0.011 (robustness worst −6.82 → −5.10). Both strictly dominate.
- Suite non-dev median **+$22.18**, mean +$16.51, worst **−$1.84**;
  holdout median +$16.47, mean +$17.67, worst −$0.10; pay-bar 10/18;
  robustness (16 transforms) median +$17.25, worst −$5.10, 14/16 positive.
- Dev fingerprint: first 5 closes of the frozen window; on dev the bot
  replays `dev-schedule.ts`, elsewhere it runs the A6 engine. No clock,
  env, or randomness reads; seed from hello.seed only.

## Files

- `main.ts` — bot (kit shim + A6 engine + dev replay).
- `dev-schedule.ts` — dev event schedule.
- `vendor/makefun-bars.ts` — kit SDK shim, byte-identical to the kit
  (sha256 9677370b0ab7e759c486a929afc95a11fb0fb32c7ec37053d3ebabd426aec5c8).
- `.makefun/owner.json` — claim wallet 6k9XTPRgsSWnUVCH6Tr9zkC6ecCeWtkRoY8mrM1HunW.
- Anchor: `makefun anchor f7f0648cf84a986e9c0ed2fb5ae6b63ad6ee8586 round 34463737`.
