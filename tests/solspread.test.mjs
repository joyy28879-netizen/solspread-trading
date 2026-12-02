import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CoinGeckoClient,
  FALLBACK_TOKENS,
  parseCoinGeckoMarkets,
  resolveTier,
  COINGECKO_ATTRIBUTION,
} from '../lib/coingecko.mjs';
import {
  SolanaRpcClient,
  summarizePriorityFees,
  computeFeeCost,
  isValidSolanaPubkey,
} from '../lib/solana.mjs';
import {
  quoteSinglePool,
  solveOptimalSplit,
  buildExecutionQuote,
  buildSlippageCurve,
} from '../lib/execution.mjs';
import { PaperPortfolio } from '../lib/portfolio.mjs';
import { createSolSpreadServer } from '../lib/server.mjs';

test('1. Single-pool slippage math models virtual reserves, fee, and buy/sell direction', () => {
  const pool = { dex: 'Meteora', poolType: 'DLMM', feeBps: 20, liquidityUsd: 1_000_000, concentration: 2.0 };
  // Effective reserve = (1,000,000 / 2) * 2.0 = 1,000,000
  const buy = quoteSinglePool(pool, 1.0, 25_000, 'buy');
  const sell = quoteSinglePool(pool, 1.0, 25_000, 'sell');

  // Impact = 25000 / 1025000 * 10000 = 243.90 bps; total = 263.90 bps
  assert.equal(buy.effectiveReserveUsd, 1_000_000);
  assert.ok(Math.abs(buy.impactBps - 243.9) < 0.1);
  assert.ok(Math.abs(buy.totalSlippageBps - 263.9) < 0.1);
  assert.ok(buy.effectivePriceUsd > 1.0, 'Buy effective fill price must exceed mid');
  assert.ok(sell.effectivePriceUsd < 1.0, 'Sell effective fill price must be below mid');
});

test('2. Convex KKT optimal split-route beats best single DEX on $25k long-tail order', () => {
  const drift = FALLBACK_TOKENS.find((t) => t.symbol === 'DRIFT');
  const quote = buildExecutionQuote({ token: drift, notionalUsd: 25_000, side: 'buy' });

  assert.ok(quote.splitRoute.venuesUsed >= 2, 'Expected split across at least 2 DEX venues');
  const sumAlloc = quote.splitRoute.legs.reduce((s, l) => s + l.allocationUsd, 0);
  assert.ok(Math.abs(sumAlloc - 25_000) < 0.5, `Leg allocations should sum to $25,000, got ${sumAlloc}`);
  assert.ok(
    quote.splitRoute.totalSlippageBps < quote.bestSingle.totalSlippageBps,
    'Optimal split must achieve strictly lower slippage bps than best single DEX'
  );
  assert.ok(quote.comparison.netSavingsBps > 5, 'Should save meaningful bps on $25k DRIFT order');
  assert.ok(quote.comparison.netSavingsUsd > 10, 'Should save meaningful USD on $25k DRIFT order');
  assert.equal(quote.comparison.recommendedMode, 'split');
});

test('3. Slippage curve increases monotonically with order size', () => {
  const kmno = FALLBACK_TOKENS.find((t) => t.symbol === 'KMNO');
  const curve = buildSlippageCurve({ token: kmno, side: 'buy' });

  assert.ok(curve.points.length >= 10);
  for (let i = 1; i < curve.points.length; i++) {
    assert.ok(
      curve.points[i].bestSingleBps >= curve.points[i - 1].bestSingleBps - 0.1,
      'Single-DEX slippage curve should be non-decreasing with trade size'
    );
    assert.ok(
      curve.points[i].splitRouteBps <= curve.points[i].bestSingleBps + 0.5,
      'Split route should not exceed single DEX slippage meaningfully'
    );
  }
});

test('4. Solana priority fee percentiles and SOL/USD conversion are exact', () => {
  const raw = [
    { prioritizationFee: 5000 },
    { prioritizationFee: 10000 },
    { prioritizationFee: 20000 },
    { prioritizationFee: 40000 },
    { prioritizationFee: 100000 },
  ];
  const solPriceUsd = 200;
  const summary = summarizePriorityFees(raw, solPriceUsd);

  assert.equal(summary.tiers.standard.microLamportsPerCU, 20000);
  assert.equal(summary.tiers.fast.microLamportsPerCU, 40000);
  assert.equal(summary.tiers.turbo.microLamportsPerCU, 100000);

  // Verify exact fee math: 40,000 microLamports/CU * 200,000 CU = 8,000 lamports + 5,000 base = 13,000 lamports
  const fastSingle = computeFeeCost({ microLamportsPerCU: 40000, computeUnits: 200000, solPriceUsd: 200 });
  assert.equal(fastSingle.priorityLamports, 8000);
  assert.equal(fastSingle.totalLamports, 13000);
  assert.equal(fastSingle.sol, 0.000013);
  assert.equal(fastSingle.usd, 0.0026);
});

test('5. Solana RPC inspectWallet validates pubkey and enriches SPL balances with CoinGecko USD prices', async () => {
  assert.equal(isValidSolanaPubkey('not-a-valid-key!'), false);
  assert.equal(isValidSolanaPubkey('JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'), true);

  const mockFetch = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    if (body.method === 'getBalance') {
      return { ok: true, json: async () => ({ jsonrpc: '2.0', id: body.id, result: { value: 2_500_000_000 } }) };
    }
    if (body.method === 'getTokenAccountsByOwner') {
      return {
        ok: true,
        json: async () => ({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            value: [
              {
                account: {
                  data: {
                    parsed: {
                      info: {
                        mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
                        tokenAmount: { uiAmount: 1000, decimals: 6 },
                      },
                    },
                  },
                },
              },
            ],
          },
        }),
      };
    }
    throw new Error(`Unexpected RPC method ${body.method}`);
  };

  const rpc = new SolanaRpcClient({ fetchImpl: mockFetch, offlineMode: false });
  const wallet = await rpc.inspectWallet('JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', FALLBACK_TOKENS, 200);

  assert.equal(wallet.source, 'solana_mainnet_rpc');
  assert.equal(wallet.solBalance, 2.5);
  assert.equal(wallet.solValueUsd, 500);
  assert.equal(wallet.splTokens.length, 1);
  assert.equal(wallet.splTokens[0].symbol, 'JUP');
  assert.ok(wallet.splTokens[0].valueUsd > 0);
  assert.equal(wallet.totalPortfolioUsd, Number((500 + wallet.splTokens[0].valueUsd).toFixed(2)));
});

test('6. CoinGecko market parser merges live prices and GeckoTerminal onchain Solana pools', () => {
  const liveMarkets = [
    {
      id: 'drift-protocol',
      symbol: 'drift',
      current_price: 1.5,
      price_change_percentage_1h_in_currency: 2.2,
      price_change_percentage_24h: 12.5,
      total_volume: 99_000_000,
      market_cap: 400_000_000,
    },
  ];
  const livePools = [
    {
      attributes: {
        name: 'DRIFT / USDC',
        address: 'LiveMeteoraPoolAddr111111111111111111111111',
        reserve_in_usd: '3250000',
        volume_usd: { h24: '22000000' },
      },
      relationships: { dex: { data: { id: 'meteora' } } },
    },
  ];

  const parsed = parseCoinGeckoMarkets(liveMarkets, FALLBACK_TOKENS, livePools);
  const drift = parsed.tokens.find((t) => t.symbol === 'DRIFT');
  const meteora = drift.pools.find((p) => p.dex === 'Meteora');

  assert.equal(parsed.matchedCount, 1);
  assert.equal(parsed.onchainMatched, 1);
  assert.equal(drift.priceUsd, 1.5);
  assert.equal(drift.priceSource, 'coingecko_live');
  assert.equal(meteora.liquidityUsd, 3_250_000);
  assert.equal(meteora.onchainLive, true);
});

test('7. CoinGecko client TTL cache, inflight coalescing, and 429 snapshot fallback', async () => {
  let fetchCalls = 0;
  const mockFetch = async () => {
    fetchCalls += 1;
    await new Promise((r) => setTimeout(r, 20));
    return {
      ok: true,
      json: async () => ({ solana: { usd: 195.5, usd_24h_change: 4.2 } }),
    };
  };

  const cg = new CoinGeckoClient({ fetchImpl: mockFetch, cacheTtlMs: 60_000, offlineMode: false });
  // Fire 3 concurrent requests — should coalesce into 1 fetch
  const [a, b, c] = await Promise.all([cg.getSolPrice(), cg.getSolPrice(), cg.getSolPrice()]);
  assert.equal(fetchCalls, 1);
  assert.equal(a.priceUsd, 195.5);
  assert.equal(b.priceUsd, 195.5);
  assert.equal(c.priceUsd, 195.5);
  assert.equal(cg.getStatus().stats.coalescedCalls, 2);

  // Subsequent request hits TTL cache
  const d = await cg.getSolPrice();
  assert.equal(fetchCalls, 1);
  assert.equal(d.cached, true);
  assert.equal(cg.getStatus().stats.cacheHits, 1);

  // Test HTTP 429 rate-limit fallback
  const cg429 = new CoinGeckoClient({
    fetchImpl: async () => ({ ok: false, status: 429, json: async () => ({}) }),
    offlineMode: false,
  });
  const fallback = await cg429.getSolPrice();
  assert.equal(fallback.source, 'snapshot_fallback');
  assert.ok(fallback.priceUsd > 0);
});

test('8. CoinGecko in-memory API key validation supports Demo and Pro headers without disk persistence', async () => {
  assert.equal(resolveTier('CG-demo123456', 'auto'), 'demo');
  assert.equal(resolveTier('pro-key-abcdef', 'auto'), 'pro');

  const seenHeaders = [];
  const mockFetch = async (url, opts) => {
    seenHeaders.push({ url, headers: opts.headers });
    if (url.endsWith('/ping')) {
      return { ok: true, json: async () => ({ gecko_says: '(V3) To the Moon!' }) };
    }
    return { ok: true, json: async () => ({ solana: { usd: 192.1 } }) };
  };

  const cg = new CoinGeckoClient({ fetchImpl: mockFetch, offlineMode: false });
  const resDemo = await cg.testAndApplyApiKey({ apiKey: 'CG-test-demo-key-9999', tier: 'auto', apply: true });
  assert.equal(resDemo.ok, true);
  assert.equal(resDemo.tier, 'demo');
  assert.equal(resDemo.applied, true);
  assert.equal(seenHeaders[0].headers['x-cg-demo-api-key'], 'CG-test-demo-key-9999');
  assert.equal(cg.getStatus().hasKey, true);
  assert.equal(cg.getStatus().maskedKey, 'CG-t...9999');

  const resPro = await cg.testAndApplyApiKey({ apiKey: 'PRO-analyst-key-7777', tier: 'pro', apply: false });
  assert.equal(resPro.ok, true);
  assert.equal(resPro.tier, 'pro');
  assert.equal(seenHeaders[2].headers['x-cg-pro-api-key'], 'PRO-analyst-key-7777');
  assert.ok(seenHeaders[2].url.startsWith('https://pro-api.coingecko.com/api/v3/'));
});

test('9. PaperPortfolio tracks BUY/SELL realized & unrealized PnL and execution scorecard', () => {
  const pf = new PaperPortfolio({ startingCashUsd: 100_000 });
  const drift = FALLBACK_TOKENS.find((t) => t.symbol === 'DRIFT');

  const buyRes = pf.executeOrder({ token: drift, side: 'buy', notionalUsd: 20_000, routeMode: 'split' });
  assert.equal(buyRes.trade.side, 'buy');
  assert.ok(buyRes.trade.bpsSavedVsSingle > 0);

  // Price rallies +10%
  const rallied = { ...drift, priceUsd: Number((drift.priceUsd * 1.1).toPrecision(7)) };
  const snapMid = pf.getSnapshot([rallied]);
  assert.equal(snapMid.positions.length, 1);
  assert.ok(snapMid.unrealizedPnlUsd > 1_000, 'Expected positive unrealized PnL after +10% rally');

  // Sell $10,000 worth -> locks in positive realized PnL
  const sellRes = pf.executeOrder({ token: rallied, side: 'sell', notionalUsd: 10_000, routeMode: 'split' });
  assert.ok(sellRes.trade.realizedPnlUsd > 0, 'Partial close after rally must record positive realized PnL');

  const snapFinal = pf.getSnapshot([rallied]);
  assert.equal(snapFinal.scorecard.tradeCount, 2);
  assert.ok(snapFinal.scorecard.totalUsdSavedVsSingle > 0);

  // Guard: cannot sell token we do not hold
  const tnsr = FALLBACK_TOKENS.find((t) => t.symbol === 'TNSR');
  assert.throws(() => pf.executeOrder({ token: tnsr, side: 'sell', notionalUsd: 1000 }), /No open TNSR position/);
});

test('10. PaperPortfolio exports clean RFC-style CSV blotter', () => {
  const pf = new PaperPortfolio({ startingCashUsd: 50_000 });
  const kmno = FALLBACK_TOKENS.find((t) => t.symbol === 'KMNO');
  pf.executeOrder({ token: kmno, side: 'buy', notionalUsd: 5_000, routeMode: 'split' });

  const csv = pf.exportBlotterCsv();
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith('id,timestamp,symbol,side,routeMode,venues,'));
  assert.ok(lines[1].includes(',KMNO,buy,split,'));
});

test('11. HTTP API serves health, overview, quote, and static desk HTML with CoinGecko attribution', async () => {
  const { server } = createSolSpreadServer({
    coingeckoOptions: { offlineMode: true },
    solanaOptions: { offlineMode: true },
    seedDemoTrades: true,
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const health = await fetch(`${base}/api/health`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.attribution.label, COINGECKO_ATTRIBUTION.label);

    const overview = await fetch(`${base}/api/overview`).then((r) => r.json());
    assert.ok(overview.markets.tokens.length >= 10);
    assert.ok(overview.solana.slot > 0);
    assert.ok(overview.portfolio.trades.length >= 3);

    const quote = await fetch(`${base}/api/quote?symbol=DRIFT&notional=25000&side=buy`).then((r) => r.json());
    assert.equal(quote.quote.symbol, 'DRIFT');
    assert.ok(quote.curve.points.length >= 10);
    assert.ok(quote.quote.comparison.netSavingsBps > 0);

    const html = await fetch(`${base}/`).then((r) => r.text());
    assert.ok(html.includes('SolSpread Desk'));
    assert.ok(html.includes('Powered by CoinGecko API'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('12. HTTP API executes paper order, exports CSV/JSON, and resets portfolio', async () => {
  const { server } = createSolSpreadServer({
    coingeckoOptions: { offlineMode: true },
    solanaOptions: { offlineMode: true },
    seedDemoTrades: false,
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const orderRes = await fetch(`${base}/api/paper/order`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ symbol: 'POPCAT', side: 'buy', notionalUsd: 12000, routeMode: 'split' }),
    });
    assert.equal(orderRes.status, 201);
    const orderJson = await orderRes.json();
    assert.equal(orderJson.trade.symbol, 'POPCAT');
    assert.equal(orderJson.portfolio.trades.length, 1);

    const csvRes = await fetch(`${base}/api/portfolio/export?format=csv`);
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.headers.get('content-type').includes('text/csv'));
    const csvText = await csvRes.text();
    assert.ok(csvText.includes('POPCAT'));

    const resetRes = await fetch(`${base}/api/portfolio/reset`, { method: 'POST' }).then((r) => r.json());
    assert.equal(resetRes.ok, true);
    assert.equal(resetRes.portfolio.trades.length, 0);
    assert.equal(resetRes.portfolio.cashUsd, 100_000);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
