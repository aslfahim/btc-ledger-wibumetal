# Core-Grid Accumulator — Strategy

A BTC Ledger (btc-ledger/v1) trading bot for the make.fun bounty
"BTC Ledger: Trade 14 Assets, Keep the Most". The bot starts with
1,000,000,000,000 pBTC, trades the quoted assets candle by candle,
and is scored on final holdings discounted by maximum drawdown.

## Mechanism

Each asset is handled independently, with the same frozen rules:

- **Core position** — the first candle seen for an asset buys a core
  of **20% of total holdings E** (BTC plus all positions valued at
  their latest closes). The core fill price — the open of the candle
  on which the core position first exists — is remembered as the
  anchor for the catastrophic stop.
- **Grid tranches** — while holding, up to **3 additional tranches of
  20% of E each** are bought when the close dips at least **200 bps
  (2.00%)** below the highest of the **last 32 closes** for that
  asset. A **cooldown of 3 steps** separates tranche buys. Each
  tranche remembers its own fill price (the open of its fill
  candle), in FIFO order.
- **Tranche take-profit** — the **oldest** open tranche is sold
  (**20% of E**) once the close reaches **+250 bps (2.50%)** above
  that tranche's fill price. The core is not sold by this rule.
- **Catastrophic stop** — if the close falls to **600 bps (6.00%)**
  below the core fill price, the **entire position (100%)** in that
  asset is sold and the tranche list is cleared.

Orders fill at the open of the next candle for the same asset, with
a 0.3% fee. The bot mirrors the server ledger internally (BigInt
floor arithmetic throughout) so its balance, positions, and pending
orders always match the engine. It is fully deterministic: no
imports, no network, no randomness, no clock.

## Parameters

| Parameter | Value |
| --- | --- |
| Core buy | 20% of E |
| Tranche buy / tranche take-profit sell | 20% of E |
| Grid dip threshold | 200 bps below the 32-candle high |
| Lookback | 32 closes |
| Tranche take-profit | +250 bps over the tranche fill |
| Catastrophic stop | 600 bps below the core fill |
| Max tranches | 3 |
| Cooldown between tranche buys | 3 steps |

## Local practice results

Scored locally with the corrected BTC-quoted replay scorer
(`scorer_btc.py --halves`) on the practice window:

- Full: score **1,042,711,790,096**
- First half: **1,006,651,545,871**
- Second half: **1,005,467,253,718**
- Max drawdown: **2.459%**
- Trades: **22**

(Practice-window numbers; the final window is unseen.)
