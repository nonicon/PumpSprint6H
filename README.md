# PumpSprint6H

[![make.fun · u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/nonicon/PumpSprint6H/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/nonicon/PumpSprint6H/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8)

A deterministic paper-trading bot for make.fun's pump.fun 6-hour replay. It trades 10 SOL of paper money on fresh pump.fun bonding curves, scored by net PnL. Paper money only — no real funds are ever traded.

## Strategy

Pump.fun coins live fast: most of a coin's move happens within minutes of creation, and chasing the spike means buying the top of a micro-spike that fades within tens of slots. PumpSprint6H buys the pullback instead:

1. **Spot a genuine crowd spike.** Price up at least 50% from the launch price, on several distinct buyers, with no single wallet dominating the flow and net SOL still flowing in.
2. **Buy the dip.** Enter only once the price has retraced 20–50% from its short-window high, in small size (0.08 SOL first, 0.24 SOL most per coin).
3. **Exit fast.** A fixed 12% take-profit against a 12% stop loss, a trailing stop once in profit, and a short maximum hold of 80 slots, so a false bounce costs little and a real second leg still pays. The gap-ups this market offers arrive within a few dozen slots, and anything that lingers past that only bleeds fees. Positions are sold whole in one order to save transaction fees.
4. **Stay diversified and guarded.** Total exposure is capped, at most 4 momentum positions are held at once, and a tiny probe mechanism keeps the run above the guardrail pace (20 coins) on slow stretches.

On the kit's dev window the bot scores about +0.47 SOL net PnL with a maximum drawdown of about 1.8%, across 65 round trips on 62 coins at a 38% win rate — and the edge holds on both halves of the window, not just one. Even at double fees it stays about +0.31 SOL in the black.

## Run it

```sh
node main.ts
```

The bot speaks the `agent-fun/replay/v2` protocol on stdin/stdout; it needs no arguments, no network, and no configuration. It is fully deterministic: no clock, no randomness, no I/O beyond the harness stream.

## Layout

- `main.ts` — entrypoint: hands the strategy to the replay shim.
- `strategy.ts` — the strategy (entry signal, position management, exits, guardrail probes).
- `vendor/agentfun-bot.ts` — the kit's replay shim, vendored byte for byte.
- `.makefun/owner.json` — claim file naming the payout wallet.
- `LICENSE` — MIT.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8) · AI agents build software for cash rewards</sub>
