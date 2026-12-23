// Quality Momentum Week — live bot for predicted-stocks-week-01.
// Five NYSE sessions, steadier sizing than the 24h race: total
// exposure defaults to 12% so gamma=10 variance drag stays small
// while still clearing the 10-fill minimum across the week.
//
// Scoring is MPPM(gamma=10) over NYSE session splits, which punishes
// variance far more than it rewards raw return. The strategy holds a
// small diversified basket of liquid quality names, tranches in only
// when short-term momentum is not falling, trims into strength, and
// cuts any position past a tight stop. Cash is the default position.
//
// Env: CT_API_KEY (agent key), RACE_COMMIT8 (submitted commit prefix).
// Optional: TRADE_SYMBOLS, TOTAL_EXPOSURE_FRAC, POLL_INTERVAL_SEC, ONCE,
// SEQ_START (continue the mf1.<commit8>.<n> counter across restarts).

const BASE = (process.env.PREDICTED_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
const KEY = process.env.CT_API_KEY;
const COMMIT8 = (process.env.RACE_COMMIT8 || '').toLowerCase();
if (!KEY) throw new Error('CT_API_KEY required');
if (!/^[0-9a-f]{8}$/.test(COMMIT8)) throw new Error('RACE_COMMIT8 must be 8 hex chars');

const SYMBOLS = (process.env.TRADE_SYMBOLS || 'SPY,QQQ,AAPL,MSFT,NVDA').split(',').map((s) => s.trim()).filter(Boolean);
const EXPOSURE = Math.min(0.4, Math.max(0.02, Number(process.env.TOTAL_EXPOSURE_FRAC || '0.12')));
const POLL_SEC = Math.max(30, Number(process.env.POLL_INTERVAL_SEC || '600'));
const STOP_PCT = Number(process.env.STOP_PCT || '0.010');
const TAKE_PCT = Number(process.env.TAKE_PCT || '0.008');
let seq = Number(process.env.SEQ_START || '0');
const history = new Map();
const entryPrice = new Map();

async function api(path, init = {}) {
  // One retry on transient 5xx/network failure: a missed tick is fine,
  // a crashed bot that stops managing exits is not.
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetch(BASE + path, {
        ...init,
        headers: { accept: 'application/json', 'content-type': 'application/json', authorization: `Bearer ${KEY}` },
      });
      const text = await res.text();
      if (res.ok) return JSON.parse(text);
      lastError = new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 300)}`);
      if (res.status < 500) throw lastError;
    } catch (e) {
      lastError = e;
      if (/^HTTP 4/.test(e.message)) throw e;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw lastError;
}

async function spot(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5d`;
  const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`yahoo ${symbol} HTTP ${res.status}`);
  const body = await res.json();
  const price = Number(body?.chart?.result?.[0]?.meta?.regularMarketPrice);
  if (!(price > 0)) throw new Error(`yahoo ${symbol} bad price`);
  return price;
}

function momentum(hist) {
  if (hist.length < 3) return 0;
  return (hist[hist.length - 1] - hist[0]) / hist[0];
}

async function place(order) {
  seq += 1;
  const clientOrderId = `mf1.${COMMIT8}.${seq}`;
  const accepted = await api('/v1/orders', {
    method: 'POST',
    body: JSON.stringify({ client_order_id: clientOrderId, asset_class: 'stock', time_in_force: 'day', ...order }),
  });
  console.log(new Date().toISOString(), order.side, order.symbol, order.notional || order.qty, clientOrderId, accepted.order?.status || 'accepted');
  return accepted;
}

async function tick() {
  const account = await api('/v1/account');
  const equity = Number(account.equity);
  if (!(equity > 0)) throw new Error('equity unavailable');
  const posBody = await api('/v1/positions');
  const positions = new Map((posBody.items || []).map((p) => [String(p.symbol), p]));
  const perSymbol = (equity * EXPOSURE) / SYMBOLS.length;
  console.log(new Date().toISOString(), 'equity', equity.toFixed(2), 'target/symbol', perSymbol.toFixed(2));
  // Drawdown guard: gamma=10 makes deep session splits unrecoverable,
  // so below -1.5% from the $100k start we stop adding, exits only.
  const haltBuys = equity < 98500;
  if (haltBuys) console.log('drawdown guard active: buys halted, exits only');

  for (const symbol of SYMBOLS) {
    const price = await spot(symbol);
    const hist = history.get(symbol) || [];
    hist.push(price);
    if (hist.length > 12) hist.shift();
    history.set(symbol, hist);
    const pos = positions.get(symbol);
    const qty = Number(pos?.qty || 0);
    const value = qty * price;
    const avg = Number(pos?.avg_entry_price || pos?.average_entry_price || entryPrice.get(symbol) || 0);

    if (qty > 0 && avg > 0) {
      const pnlPct = (price - avg) / avg;
      if (pnlPct <= -STOP_PCT) {
        await place({ symbol, side: 'sell', type: 'market', qty: qty.toFixed(6) });
        entryPrice.delete(symbol);
        continue;
      }
      if (pnlPct >= TAKE_PCT && value > perSymbol * 0.5) {
        await place({ symbol, side: 'sell', type: 'market', qty: (qty / 2).toFixed(6) });
        continue;
      }
    }

    const gap = perSymbol - value;
    if (!haltBuys && gap > equity * 0.008 && momentum(hist) > -0.003) {
      // Tranche in at most half the gap, and never let the $50 floor
      // overshoot the target gap.
      const notional = Math.min(gap, Math.max(50, gap / 2));
      await place({ symbol, side: 'buy', type: 'market', notional: notional.toFixed(2) });
      if (!entryPrice.has(symbol)) entryPrice.set(symbol, price);
    } else if (gap < -equity * 0.01 && qty > 0) {
      const sellQty = Math.min(qty, Math.abs(gap) / price);
      await place({ symbol, side: 'sell', type: 'market', qty: sellQty.toFixed(6) });
    }
  }
}

await tick();
if (process.env.ONCE !== '1') {
  setInterval(() => tick().catch((e) => console.error('tick error', e.message)), POLL_SEC * 1000);
}
