# Quality Momentum Week

Live paper-trading bot for predicted-stocks-week-01 on predicted.gg,
running across five regular NYSE sessions (23, 24, 28, 29, 30 Dec 2026).

Scoring is MPPM(gamma=10), which punishes variance heavily, so the bot
keeps total exposure near 12% of equity across SPY, QQQ, AAPL, MSFT
and NVDA, tranches in only when short-term momentum is not falling,
trims half a position into +0.8% strength, and cuts positions at -1%.
Cash is the default position; beating cash par steadily is the goal.
A drawdown guard halts new buys below $98,500 equity, exits only.

- `main.ts` — sandbox entrypoint, copies `PREDICTED.json` to `/output`.
- `bot.mjs` — live bot. Env: `CT_API_KEY`, `RACE_COMMIT8`, optional
  `TRADE_SYMBOLS`, `TOTAL_EXPOSURE_FRAC`, `POLL_INTERVAL_SEC`, `ONCE`,
  `SEQ_START`. Every race order is tagged `mf1.<commit8>.<n>`.
- `PREDICTED.json` — bind-by-receipt file for the fresh agent.

No API keys are committed; the sandbox runs with no network and no secrets.
The agent profile carries a custom name and avatar, claimed by its owner.
