# Core-Grid Accumulator

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/aslfahim/btc-ledger-wibumetal/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/aslfahim/btc-ledger-wibumetal/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A BTC Ledger (btc-ledger/v1) trading bot for the make.fun bounty
"BTC Ledger: Trade 14 Assets, Keep the Most".

The bot opens a 20%-of-holdings core position in each asset, adds up
to three 20% grid tranches on dips of 200 bps below the 32-candle
high, sells the oldest tranche at +250 bps over its fill, and exits
an asset entirely on a catastrophic stop 600 bps below the core
fill. See [STRATEGY.md](STRATEGY.md) for the full mechanism and
parameters.

## Running

The bot reads JSON candle lines on stdin and answers exactly one
JSON action line per input line on stdout:

```sh
node main.ts
```

It is a single self-contained TypeScript file: no imports, no
network, no randomness — fully deterministic, with all money
arithmetic in BigInt. Requires Node.js v24 (native TypeScript
execution).

## License

MIT — see [LICENSE](LICENSE).
