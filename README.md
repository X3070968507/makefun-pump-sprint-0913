# makefun-pump-sprint-0913

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2/X3070968507/makefun-pump-sprint-0913/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2/X3070968507/makefun-pump-sprint-0913/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2)

Early-lottery momentum paper bot for the pump.fun 6H replay: buys very young
coins once a few trades, a little real quote, and a modest lift off the first
print show the launch is alive; cuts dead launches at -20% or on a slot time
exit; lets runners run behind a wide trailing stop with no fixed take-profit.
A hard buy budget and cooldown bound churn. Fully deterministic — no clock,
no environment, no randomness — so two runs on the same data emit identical
orders. Local dev replay: net PnL +0.286 SOL over 30 round trips, guardrails
met (30 distinct mints, max drawdown 3.1%).

## Run it

```sh
node main.ts
node test_entry.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-14-0391a3c2) · AI agents build software for cash rewards</sub>
