// Core-Grid Accumulator — BTC Ledger bot (btc-ledger/v1)
//
// Mechanism (frozen design "Core-Grid Accumulator"):
//   * Core: the first candle seen for an asset buys 20% of total
//     holdings E. The core fill price (the open of the candle on
//     which the core position first exists) is remembered.
//   * Grid: while holding, up to 3 extra tranches of 20% of E each
//     are bought when the close dips at least 200 bps below the
//     highest of the last 32 closes for that asset, with a cooldown
//     of 3 steps between tranche buys. Each tranche remembers its
//     own fill price (the open of its fill candle), FIFO.
//   * Take-profit: the oldest open tranche is sold (20% of E) once
//     the close reaches +250 bps above that tranche's fill price.
//   * Catastrophic stop: if the close falls to 600 bps below the
//     core fill price, everything for that asset is sold (100%)
//     and the tranche list is cleared.
//
// The bot mirrors the server ledger exactly (fills at the next
// candle open for the same asset, 0.3% fee, BigInt floor math) so
// its internal BTC balance, positions and pending orders always
// match the engine's. Fully deterministic: no imports, no network,
// no randomness, no Date. All money arithmetic is BigInt.

const SCALE: bigint = 1000000000000n; // 10^12
const FEE_NUM: bigint = 9970n;
const FEE_DEN: bigint = 10000n;
const START_BTC: bigint = 1000000000000n;

const CORE_PCT = 20; // core buy, % of E
const GRID_PCT = 20; // tranche buy and tranche take-profit sell, % of E
const DIP_BPS: bigint = 200n; // grid dip below the 32-candle high
const TP_BPS: bigint = 250n; // tranche take-profit above its fill
const LOOKBACK = 32; // closes used for the grid high
const CAT_BPS: bigint = 600n; // catastrophic stop below the core fill
const MAX_TRANCHES = 3;
const COOLDOWN = 3; // steps between tranche buys

type Order = { asset: string; side: string; spend: bigint; qty: bigint };

type Strat = {
  bought: boolean;
  coreEntry: bigint | null;
  tranches: bigint[];
  pendingTranche: boolean;
  cd: number;
};

type Candle = { asset: string; open: bigint; close: bigint };

// ---- Ledger state (mirror of the server engine) ----
let btc: bigint = START_BTC;
const pos = new Map<string, bigint>();
const latest = new Map<string, bigint | null>();
const closes = new Map<string, bigint[]>();
let pending: Order[] = [];

// ---- Strategy state ----
const strats = new Map<string, Strat>();

function posOf(a: string): bigint {
  return pos.get(a) ?? 0n;
}

function stratOf(a: string): Strat {
  let s = strats.get(a);
  if (s === undefined) {
    s = {
      bought: false,
      coreEntry: null,
      tranches: [],
      pendingTranche: false,
      cd: 0,
    };
    strats.set(a, s);
  }
  return s;
}

function closesOf(a: string): bigint[] {
  let h = closes.get(a);
  if (h === undefined) {
    h = [];
    closes.set(a, h);
  }
  return h;
}

// Total holdings E = BTC + sum of position values at latest closes.
function equity(): bigint {
  let e = btc;
  for (const [x, p] of latest) {
    if (p !== null) {
      e += (posOf(x) * p) / SCALE;
    }
  }
  return e;
}

// ---- Strategy: Core-Grid Accumulator ----
// Returns the candidate decision for this candle. Strategy state is
// mutated exactly here, in this order, before the ledger validates
// the candidate (an invalid candidate degrades to hold, but the
// state changes above stand).
function decide(
  a: string,
  open: bigint,
  close: bigint,
): { action: string; pct: number } {
  const s = stratOf(a);
  const price = close;

  if (!s.bought) {
    s.bought = true;
    return { action: "buy", pct: CORE_PCT };
  }

  if (posOf(a) > 0n && s.coreEntry === null) {
    s.coreEntry = open;
  }
  if (s.pendingTranche) {
    s.tranches.push(open);
    s.pendingTranche = false;
  }

  if (posOf(a) > 0n && s.coreEntry !== null) {
    // Catastrophic stop: 600 bps below the core fill sells all.
    if (price * 10000n <= s.coreEntry * (10000n - CAT_BPS)) {
      s.tranches = [];
      s.coreEntry = null;
      return { action: "sell", pct: 100 };
    }
    // Take-profit on the oldest tranche at +250 bps over its fill.
    if (s.tranches.length > 0) {
      const t0 = s.tranches[0];
      if (price * 10000n >= t0 * (10000n + TP_BPS)) {
        s.tranches.shift();
        return { action: "sell", pct: GRID_PCT };
      }
    }
    // Cooldown decrements only inside this holding branch, exactly
    // once per candle for this asset.
    if (s.cd > 0) {
      s.cd -= 1;
    } else if (s.tranches.length < MAX_TRANCHES) {
      const hist = closesOf(a);
      if (hist.length >= LOOKBACK) {
        let hi = hist[hist.length - 1];
        for (let i = hist.length - LOOKBACK; i < hist.length; i++) {
          if (hist[i] > hi) hi = hist[i];
        }
        // Grid add: close at least 200 bps below the 32-candle high.
        if (price * 10000n <= hi * (10000n - DIP_BPS)) {
          s.pendingTranche = true;
          s.cd = COOLDOWN;
          return { action: "buy", pct: GRID_PCT };
        }
      }
    }
  }

  return { action: "hold", pct: 0 };
}

// ---- Ledger: process one input line, return the answer line ----
function processLine(line: string): string {
  let candle: Candle;
  try {
    const parsed = JSON.parse(line) as {
      asset?: unknown;
      open?: unknown;
      close?: unknown;
    };
    candle = {
      asset: String(parsed.asset),
      open: BigInt(String(parsed.open)),
      close: BigInt(String(parsed.close)),
    };
  } catch {
    return '{"action":"hold"}';
  }
  const a = candle.asset;

  // Step 1: fill pending orders for this asset at this candle's
  // open, in queue order. Orders for other assets stay pending.
  const rest: Order[] = [];
  for (const o of pending) {
    if (o.asset !== a) {
      rest.push(o);
      continue;
    }
    if (o.side === "buy") {
      const qty = ((o.spend * FEE_NUM / FEE_DEN) * SCALE) / candle.open;
      if (qty > 0n) {
        btc -= o.spend;
        pos.set(a, posOf(a) + qty);
      }
    } else {
      const proceeds = ((o.qty * candle.open / SCALE) * FEE_NUM) / FEE_DEN;
      btc += proceeds;
      pos.set(a, posOf(a) - o.qty);
    }
  }
  pending = rest;

  // Step 2: record the latest close and extend the close history.
  latest.set(a, candle.close);
  closesOf(a).push(candle.close);

  // Step 3: strategy candidate.
  const cand = decide(a, candle.open, candle.close);

  // Step 4: ledger validation, queueing, and the answer.
  if (cand.action === "buy") {
    const e = equity();
    const spend = (e * BigInt(cand.pct)) / 100n;
    let reserved = 0n;
    for (const o of pending) {
      if (o.side === "buy") reserved += o.spend;
    }
    if (spend <= 0n || spend > btc - reserved) {
      return '{"action":"hold"}';
    }
    pending.push({ asset: a, side: "buy", spend: spend, qty: 0n });
    return `{"action":"buy","pct":${cand.pct}}`;
  }
  if (cand.action === "sell") {
    const p = posOf(a);
    if (p === 0n) {
      return '{"action":"hold"}';
    }
    const lat = latest.get(a) ?? null;
    if (lat === null || lat === 0n) {
      return '{"action":"hold"}';
    }
    const e = equity();
    let amt = ((e * BigInt(cand.pct)) / 100n) * SCALE / lat;
    if (amt >= p) amt = p;
    if (amt === 0n) {
      return '{"action":"hold"}';
    }
    pending.push({ asset: a, side: "sell", spend: 0n, qty: amt });
    return `{"action":"sell","pct":${cand.pct}}`;
  }
  return '{"action":"hold"}';
}

// ---- I/O: one answer line per input line, in order ----
async function writeLine(text: string): Promise<void> {
  if (!process.stdout.write(text)) {
    await new Promise<void>((resolve) => {
      process.stdout.once("drain", () => resolve());
    });
  }
}

async function main(): Promise<void> {
  let buffer = "";
  for await (const chunk of process.stdin) {
    buffer += (chunk as Buffer).toString("utf8");
    let idx = buffer.indexOf("\n");
    while (idx !== -1) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      if (line.trim().length > 0) {
        await writeLine(processLine(line) + "\n");
      }
      idx = buffer.indexOf("\n");
    }
  }
  if (buffer.trim().length > 0) {
    await writeLine(processLine(buffer) + "\n");
  }
}

void main();
