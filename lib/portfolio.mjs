/**
 * Paper-Trading Execution Desk & Ledger
 * Tracks simulated cash balance, open positions, realized/unrealized PnL,
 * execution quality scorecard (bps & USD saved vs single-DEX), and CSV/JSON export.
 */

import { randomUUID } from 'node:crypto';
import { buildExecutionQuote } from './execution.mjs';

export const DEFAULT_STARTING_CASH_USD = 100_000;
export const MIN_ORDER_USD = 100;
export const MAX_ORDER_USD = 50_000;

export class PaperPortfolio {
  constructor(options = {}) {
    this.startingCashUsd = Number(options.startingCashUsd || DEFAULT_STARTING_CASH_USD);
    this.reset();
  }

  reset() {
    this.cashUsd = this.startingCashUsd;
    this.realizedPnlUsd = 0;
    this.positions = new Map(); // symbol -> { symbol, name, mint, qty, avgEntryUsd, costBasisUsd }
    this.trades = [];
    this.createdAt = new Date().toISOString();
  }

  /**
   * Executes a simulated BUY or SELL order against live/cached CoinGecko prices
   * and the SolSpread cross-DEX slippage engine.
   */
  executeOrder({
    token,
    side = 'buy',
    notionalUsd,
    routeMode = 'split',
    priorityFees = null,
    feeTier = 'fast',
    timestamp = null,
  }) {
    if (!token || !token.symbol) {
      const err = new Error('Unknown or missing Solana token.');
      err.status = 400;
      throw err;
    }

    const normalizedSide = String(side).toLowerCase();
    if (normalizedSide !== 'buy' && normalizedSide !== 'sell') {
      const err = new Error('Side must be "buy" or "sell".');
      err.status = 400;
      throw err;
    }

    const normalizedMode = String(routeMode).toLowerCase() === 'single' ? 'single' : 'split';
    const orderUsd = Number(notionalUsd);
    if (!Number.isFinite(orderUsd) || orderUsd < MIN_ORDER_USD || orderUsd > MAX_ORDER_USD) {
      const err = new Error(`Order notional must be between $${MIN_ORDER_USD} and $${MAX_ORDER_USD.toLocaleString()}.`);
      err.status = 400;
      throw err;
    }

    const quote = buildExecutionQuote({
      token,
      notionalUsd: orderUsd,
      side: normalizedSide,
      priorityFees,
      feeTier,
    });

    const chosen = normalizedMode === 'split' ? quote.splitRoute : quote.bestSingle;
    const fillPriceUsd = chosen.effectivePriceUsd;
    const slippageBps = chosen.totalSlippageBps;
    const priorityFeeUsd = chosen.priorityFeeUsd;
    const venuesSummary = normalizedMode === 'split'
      ? chosen.legs.map((l) => `${l.dex} ${l.sharePct}%`).join(' + ')
      : `${chosen.dex} 100%`;

    let qty = orderUsd / fillPriceUsd;
    let tradeRealizedPnlUsd = 0;

    if (normalizedSide === 'buy') {
      const totalDebit = orderUsd + priorityFeeUsd;
      if (totalDebit > this.cashUsd) {
        const err = new Error(`Insufficient paper USDC cash ($${this.cashUsd.toFixed(2)} available, $${totalDebit.toFixed(2)} required).`);
        err.status = 400;
        throw err;
      }
      this.cashUsd -= totalDebit;

      const existing = this.positions.get(token.symbol);
      if (existing) {
        const newQty = existing.qty + qty;
        const newCostBasis = existing.costBasisUsd + orderUsd;
        existing.qty = newQty;
        existing.costBasisUsd = newCostBasis;
        existing.avgEntryUsd = newCostBasis / newQty;
      } else {
        this.positions.set(token.symbol, {
          symbol: token.symbol,
          name: token.name,
          mint: token.mint,
          qty,
          costBasisUsd: orderUsd,
          avgEntryUsd: fillPriceUsd,
        });
      }
    } else {
      // SELL against open position
      const existing = this.positions.get(token.symbol);
      if (!existing || existing.qty <= 0) {
        const err = new Error(`No open ${token.symbol} position to sell. Buy ${token.symbol} first.`);
        err.status = 400;
        throw err;
      }
      const maxProceedsUsd = existing.qty * fillPriceUsd;
      if (orderUsd > maxProceedsUsd * 1.001) {
        const err = new Error(
          `Sell notional ($${orderUsd.toFixed(2)}) exceeds open ${token.symbol} position value (~$${maxProceedsUsd.toFixed(2)}).`
        );
        err.status = 400;
        throw err;
      }

      // Clamp full-close sells cleanly
      if (orderUsd >= maxProceedsUsd * 0.995) {
        qty = existing.qty;
      }
      const proceedsUsd = qty * fillPriceUsd;
      const costSoldUsd = qty * existing.avgEntryUsd;
      tradeRealizedPnlUsd = proceedsUsd - costSoldUsd - priorityFeeUsd;
      this.realizedPnlUsd += tradeRealizedPnlUsd;
      this.cashUsd += Math.max(0, proceedsUsd - priorityFeeUsd);

      existing.qty -= qty;
      existing.costBasisUsd = Math.max(0, existing.qty * existing.avgEntryUsd);
      if (existing.qty <= 1e-8) {
        this.positions.delete(token.symbol);
      }
    }

    const bpsSavedVsSingle = normalizedMode === 'split' ? quote.comparison.netSavingsBps : 0;
    const usdSavedVsSingle = normalizedMode === 'split' ? quote.comparison.netSavingsUsd : 0;

    const trade = {
      id: randomUUID().slice(0, 8),
      timestamp: timestamp || new Date().toISOString(),
      symbol: token.symbol,
      name: token.name,
      mint: token.mint,
      side: normalizedSide,
      routeMode: normalizedMode,
      venues: venuesSummary,
      notionalUsd: Number(orderUsd.toFixed(2)),
      qty: Number(qty.toPrecision(7)),
      midPriceUsd: token.priceUsd,
      fillPriceUsd: Number(fillPriceUsd.toPrecision(7)),
      slippageBps: Number(slippageBps.toFixed(2)),
      bestSingleBps: quote.bestSingle.totalSlippageBps,
      priorityFeeUsd: Number(priorityFeeUsd.toFixed(6)),
      bpsSavedVsSingle: Number(bpsSavedVsSingle.toFixed(2)),
      usdSavedVsSingle: Number(usdSavedVsSingle.toFixed(2)),
      realizedPnlUsd: Number(tradeRealizedPnlUsd.toFixed(2)),
    };

    this.trades.unshift(trade);
    return { trade, quote };
  }

  /**
   * Seeds realistic historical paper trades so the desk starts with live analytics.
   */
  seedSampleTrades(tokens, priorityFees = null) {
    if (this.trades.length > 0) return;
    const bySym = new Map(tokens.map((t) => [t.symbol, t]));
    const now = Date.now();
    const seeds = [
      { sym: 'DRIFT', side: 'buy', notionalUsd: 15_000, routeMode: 'split', offsetMs: -42 * 60_000 },
      { sym: 'KMNO', side: 'buy', notionalUsd: 12_500, routeMode: 'split', offsetMs: -24 * 60_000 },
      { sym: 'POPCAT', side: 'buy', notionalUsd: 18_000, routeMode: 'split', offsetMs: -11 * 60_000 },
    ];

    for (const s of seeds) {
      const tok = bySym.get(s.sym);
      if (!tok) continue;
      // Slightly vary entry price by -0.6% to +0.4% to reflect realistic intraday mark-to-market drift
      const driftFactor = s.sym === 'DRIFT' ? 0.986 : s.sym === 'KMNO' ? 0.991 : 1.004;
      const entryToken = { ...tok, priceUsd: Number((tok.priceUsd * driftFactor).toPrecision(7)) };
      this.executeOrder({
        token: entryToken,
        side: s.side,
        notionalUsd: s.notionalUsd,
        routeMode: s.routeMode,
        priorityFees,
        timestamp: new Date(now + s.offsetMs).toISOString(),
      });
    }
  }

  getSnapshot(tokens = []) {
    const bySym = new Map(tokens.map((t) => [t.symbol, t]));

    const openPositions = [];
    let positionsMarketValueUsd = 0;
    let unrealizedPnlUsd = 0;

    for (const pos of this.positions.values()) {
      const markPriceUsd = bySym.get(pos.symbol)?.priceUsd ?? pos.avgEntryUsd;
      const marketValueUsd = pos.qty * markPriceUsd;
      const uPnl = marketValueUsd - pos.costBasisUsd;
      const uPnlPct = pos.costBasisUsd > 0 ? (uPnl / pos.costBasisUsd) * 100 : 0;

      positionsMarketValueUsd += marketValueUsd;
      unrealizedPnlUsd += uPnl;

      openPositions.push({
        symbol: pos.symbol,
        name: pos.name,
        mint: pos.mint,
        qty: Number(pos.qty.toPrecision(7)),
        avgEntryUsd: Number(pos.avgEntryUsd.toPrecision(7)),
        markPriceUsd: Number(markPriceUsd.toPrecision(7)),
        costBasisUsd: Number(pos.costBasisUsd.toFixed(2)),
        marketValueUsd: Number(marketValueUsd.toFixed(2)),
        unrealizedPnlUsd: Number(uPnl.toFixed(2)),
        unrealizedPnlPct: Number(uPnlPct.toFixed(2)),
      });
    }

    openPositions.sort((a, b) => b.marketValueUsd - a.marketValueUsd);

    const totalEquityUsd = this.cashUsd + positionsMarketValueUsd;
    const totalPnlUsd = totalEquityUsd - this.startingCashUsd;
    const totalPnlPct = (totalPnlUsd / this.startingCashUsd) * 100;

    // Execution Quality Scorecard
    const totalNotionalUsd = this.trades.reduce((s, t) => s + t.notionalUsd, 0);
    const weightedSlippageBps = totalNotionalUsd > 0
      ? this.trades.reduce((s, t) => s + t.slippageBps * t.notionalUsd, 0) / totalNotionalUsd
      : 0;
    const totalUsdSaved = this.trades.reduce((s, t) => s + t.usdSavedVsSingle, 0);
    const splitTrades = this.trades.filter((t) => t.routeMode === 'split');
    const avgBpsSavedOnSplit = splitTrades.length > 0
      ? splitTrades.reduce((s, t) => s + t.bpsSavedVsSingle, 0) / splitTrades.length
      : 0;
    const totalPriorityFeesUsd = this.trades.reduce((s, t) => s + t.priorityFeeUsd, 0);

    return {
      startingCashUsd: this.startingCashUsd,
      cashUsd: Number(this.cashUsd.toFixed(2)),
      positionsMarketValueUsd: Number(positionsMarketValueUsd.toFixed(2)),
      totalEquityUsd: Number(totalEquityUsd.toFixed(2)),
      realizedPnlUsd: Number(this.realizedPnlUsd.toFixed(2)),
      unrealizedPnlUsd: Number(unrealizedPnlUsd.toFixed(2)),
      totalPnlUsd: Number(totalPnlUsd.toFixed(2)),
      totalPnlPct: Number(totalPnlPct.toFixed(2)),
      positions: openPositions,
      trades: this.trades,
      scorecard: {
        tradeCount: this.trades.length,
        splitTradeCount: splitTrades.length,
        totalNotionalUsd: Number(totalNotionalUsd.toFixed(2)),
        weightedAvgSlippageBps: Number(weightedSlippageBps.toFixed(2)),
        avgBpsSavedVsSingle: Number(avgBpsSavedOnSplit.toFixed(2)),
        totalUsdSavedVsSingle: Number(totalUsdSaved.toFixed(2)),
        totalPriorityFeesUsd: Number(totalPriorityFeesUsd.toFixed(4)),
      },
      createdAt: this.createdAt,
    };
  }

  exportBlotterCsv() {
    const headers = [
      'id', 'timestamp', 'symbol', 'side', 'routeMode', 'venues',
      'notionalUsd', 'qty', 'midPriceUsd', 'fillPriceUsd',
      'slippageBps', 'bestSingleBps', 'priorityFeeUsd',
      'bpsSavedVsSingle', 'usdSavedVsSingle', 'realizedPnlUsd'
    ];
    const escape = (val) => {
      const str = String(val ?? '');
      return str.includes(',') || str.includes('"') || str.includes('\n')
        ? `"${str.replace(/"/g, '""')}"`
        : str;
    };
    const rows = [headers.join(',')];
    for (const t of this.trades) {
      rows.push(headers.map((h) => escape(t[h])).join(','));
    }
    return rows.join('\n') + '\n';
  }
}
