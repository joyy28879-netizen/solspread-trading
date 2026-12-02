/**
 * SolSpread Cross-DEX Slippage & Optimal Split-Route Engine
 * Models constant-product + virtual-reserve depth curves across Raydium, Orca,
 * Meteora, and PumpSwap, and solves exact convex KKT optimal multi-venue routing.
 */

export const CURVE_SIZES_USD = [
  250, 500, 1_000, 2_500, 5_000, 7_500, 10_000,
  15_000, 20_000, 25_000, 30_000, 40_000, 50_000
];

export function effectiveReserveUsd(pool) {
  const liquidity = Math.max(1_000, Number(pool.liquidityUsd || 0));
  const concentration = Math.max(1.0, Number(pool.concentration || 1.0));
  return (liquidity / 2) * concentration;
}

/**
 * Evaluates execution metrics on a single DEX pool for a given USD notional.
 */
export function quoteSinglePool(pool, midPriceUsd, notionalUsd, side = 'buy') {
  const q = Math.max(0, Number(notionalUsd));
  const rEff = effectiveReserveUsd(pool);
  const feeBps = Number(pool.feeBps ?? 25);
  const impactFraction = q > 0 ? q / (rEff + q) : 0;
  const impactBps = impactFraction * 10_000;
  const totalSlippageBps = feeBps + impactBps;
  const slippageCostUsd = q * (totalSlippageBps / 10_000);
  const feeCostUsd = q * (feeBps / 10_000);
  const impactCostUsd = q * impactFraction;

  const isBuy = String(side).toLowerCase() !== 'sell';
  const effectivePriceUsd = isBuy
    ? midPriceUsd * (1 + totalSlippageBps / 10_000)
    : midPriceUsd * Math.max(0.01, 1 - totalSlippageBps / 10_000);

  const tokenQty = effectivePriceUsd > 0 ? q / effectivePriceUsd : 0;
  const utilizationPct = rEff > 0 ? (q / rEff) * 100 : 0;

  return {
    dex: pool.dex,
    poolType: pool.poolType || 'AMM',
    poolAddress: pool.poolAddress || '',
    liquidityUsd: pool.liquidityUsd,
    concentration: pool.concentration ?? 1.0,
    effectiveReserveUsd: Math.round(rEff),
    feeBps,
    impactBps: Number(impactBps.toFixed(2)),
    totalSlippageBps: Number(totalSlippageBps.toFixed(2)),
    feeCostUsd: Number(feeCostUsd.toFixed(4)),
    impactCostUsd: Number(impactCostUsd.toFixed(4)),
    slippageCostUsd: Number(slippageCostUsd.toFixed(4)),
    effectivePriceUsd: Number(effectivePriceUsd.toPrecision(7)),
    tokenQty: Number(tokenQty.toPrecision(7)),
    utilizationPct: Number(utilizationPct.toFixed(2)),
    onchainLive: Boolean(pool.onchainLive),
  };
}

/**
 * Computes the globally optimal cross-DEX split allocation via KKT convexity:
 * Minimizes sum_i q_i * (f_i + q_i / (R_i + q_i)) subject to sum_i q_i = Q, q_i >= 0.
 * Closed-form inverse marginal cost: q_i(lambda) = R_i * (1 / sqrt(1 - (lambda - f_i)) - 1).
 */
export function solveOptimalSplit(pools, midPriceUsd, notionalUsd, side = 'buy') {
  const Q = Math.max(0, Number(notionalUsd));
  if (!Array.isArray(pools) || pools.length === 0 || Q <= 0) {
    return { legs: [], totalSlippageBps: 0, totalCostUsd: 0, effectivePriceUsd: midPriceUsd, tokenQty: 0 };
  }

  const enriched = pools.map((pool) => ({
    pool,
    rEff: effectiveReserveUsd(pool),
    feeFrac: Number(pool.feeBps ?? 25) / 10_000,
  }));

  const minFee = Math.min(...enriched.map((e) => e.feeFrac));
  let lo = minFee;
  let hi = minFee + 0.999999;

  // Expand upper bound if needed (staying strictly below 1 + feeFrac for every active pool)
  const allocationAt = (lambda) => {
    let total = 0;
    const amounts = enriched.map((e) => {
      const alpha = lambda - e.feeFrac;
      if (alpha <= 0) return 0;
      const clampedAlpha = Math.min(0.9999999, alpha);
      const qi = e.rEff * (1 / Math.sqrt(1 - clampedAlpha) - 1);
      total += qi;
      return qi;
    });
    return { total, amounts };
  };

  for (let iter = 0; iter < 64; iter++) {
    const mid = (lo + hi) / 2;
    const { total } = allocationAt(mid);
    if (total < Q) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const { amounts, total } = allocationAt((lo + hi) / 2);
  const norm = total > 0 ? Q / total : 0;

  // Filter out dust allocations (< 0.5% of Q) and renormalize cleanly
  let filtered = amounts.map((a) => {
    const val = a * norm;
    return val / Q >= 0.005 ? val : 0;
  });
  const filteredSum = filtered.reduce((s, v) => s + v, 0);
  if (filteredSum > 0) {
    filtered = filtered.map((v) => (v / filteredSum) * Q);
  } else {
    // Fallback: allocate 100% to lowest-fee / deepest pool
    const bestIdx = enriched.reduce(
      (best, cur, idx) => (cur.feeFrac < enriched[best].feeFrac ? idx : best),
      0
    );
    filtered = enriched.map((_, idx) => (idx === bestIdx ? Q : 0));
  }

  let totalCostUsd = 0;
  let totalFeeUsd = 0;
  let totalImpactUsd = 0;
  const legs = [];

  for (let i = 0; i < enriched.length; i++) {
    const allocUsd = filtered[i];
    if (allocUsd <= 0) continue;
    const legQuote = quoteSinglePool(enriched[i].pool, midPriceUsd, allocUsd, side);
    totalCostUsd += legQuote.slippageCostUsd;
    totalFeeUsd += legQuote.feeCostUsd;
    totalImpactUsd += legQuote.impactCostUsd;
    legs.push({
      dex: legQuote.dex,
      poolType: legQuote.poolType,
      poolAddress: legQuote.poolAddress,
      allocationUsd: Number(allocUsd.toFixed(2)),
      sharePct: Number(((allocUsd / Q) * 100).toFixed(1)),
      feeBps: legQuote.feeBps,
      impactBps: legQuote.impactBps,
      totalSlippageBps: legQuote.totalSlippageBps,
      slippageCostUsd: legQuote.slippageCostUsd,
    });
  }

  legs.sort((a, b) => b.allocationUsd - a.allocationUsd);

  const totalSlippageBps = Q > 0 ? (totalCostUsd / Q) * 10_000 : 0;
  const avgFeeBps = Q > 0 ? (totalFeeUsd / Q) * 10_000 : 0;
  const avgImpactBps = Q > 0 ? (totalImpactUsd / Q) * 10_000 : 0;

  const isBuy = String(side).toLowerCase() !== 'sell';
  const effectivePriceUsd = isBuy
    ? midPriceUsd * (1 + totalSlippageBps / 10_000)
    : midPriceUsd * Math.max(0.01, 1 - totalSlippageBps / 10_000);
  const tokenQty = effectivePriceUsd > 0 ? Q / effectivePriceUsd : 0;

  return {
    legs,
    venuesUsed: legs.length,
    avgFeeBps: Number(avgFeeBps.toFixed(2)),
    avgImpactBps: Number(avgImpactBps.toFixed(2)),
    totalSlippageBps: Number(totalSlippageBps.toFixed(2)),
    totalCostUsd: Number(totalCostUsd.toFixed(4)),
    effectivePriceUsd: Number(effectivePriceUsd.toPrecision(7)),
    tokenQty: Number(tokenQty.toPrecision(7)),
  };
}

/**
 * Produces a complete institutional execution quote comparing all single DEXs
 * against the optimal cross-DEX split route, including Solana priority fee impact.
 */
export function buildExecutionQuote({
  token,
  notionalUsd = 10_000,
  side = 'buy',
  priorityFees = null,
  feeTier = 'fast',
}) {
  const clampedNotional = Math.min(250_000, Math.max(100, Number(notionalUsd) || 10_000));
  const normalizedSide = String(side).toLowerCase() === 'sell' ? 'sell' : 'buy';

  const venueQuotes = token.pools
    .map((pool) => quoteSinglePool(pool, token.priceUsd, clampedNotional, normalizedSide))
    .sort((a, b) => a.totalSlippageBps - b.totalSlippageBps);

  const bestSingle = venueQuotes[0];
  const worstSingle = venueQuotes[venueQuotes.length - 1];
  const splitRoute = solveOptimalSplit(token.pools, token.priceUsd, clampedNotional, normalizedSide);

  const tierObj = priorityFees?.tiers?.[feeTier] || priorityFees?.tiers?.fast;
  const singlePriorityFeeUsd = Number(tierObj?.singleSwap?.usd ?? 0.0022);
  const splitPriorityFeeUsd = Number(
    (splitRoute.venuesUsed > 1 ? tierObj?.splitSwap?.usd : tierObj?.singleSwap?.usd) ?? 0.0036
  );

  const singlePriorityBps = (singlePriorityFeeUsd / clampedNotional) * 10_000;
  const splitPriorityBps = (splitPriorityFeeUsd / clampedNotional) * 10_000;

  const grossSavingsBps = Math.max(0, bestSingle.totalSlippageBps - splitRoute.totalSlippageBps);
  const grossSavingsUsd = Math.max(0, bestSingle.slippageCostUsd - splitRoute.totalCostUsd);

  const singleAllInUsd = bestSingle.slippageCostUsd + singlePriorityFeeUsd;
  const splitAllInUsd = splitRoute.totalCostUsd + splitPriorityFeeUsd;
  const netSavingsUsd = singleAllInUsd - splitAllInUsd;
  const netSavingsBps = (netSavingsUsd / clampedNotional) * 10_000;

  const recommendedMode = netSavingsUsd > 0 && splitRoute.venuesUsed > 1 ? 'split' : 'single';

  return {
    symbol: token.symbol,
    name: token.name,
    mint: token.mint,
    side: normalizedSide,
    notionalUsd: clampedNotional,
    midPriceUsd: token.priceUsd,
    feeTier,
    totalLiquidityUsd: token.pools.reduce((sum, p) => sum + p.liquidityUsd, 0),
    venues: venueQuotes,
    bestSingle: {
      ...bestSingle,
      priorityFeeUsd: Number(singlePriorityFeeUsd.toFixed(6)),
      priorityFeeBps: Number(singlePriorityBps.toFixed(4)),
      allInCostUsd: Number(singleAllInUsd.toFixed(4)),
      allInBps: Number((bestSingle.totalSlippageBps + singlePriorityBps).toFixed(2)),
    },
    worstSingle,
    splitRoute: {
      ...splitRoute,
      priorityFeeUsd: Number(splitPriorityFeeUsd.toFixed(6)),
      priorityFeeBps: Number(splitPriorityBps.toFixed(4)),
      allInCostUsd: Number(splitAllInUsd.toFixed(4)),
      allInBps: Number((splitRoute.totalSlippageBps + splitPriorityBps).toFixed(2)),
    },
    comparison: {
      grossSavingsBps: Number(grossSavingsBps.toFixed(2)),
      grossSavingsUsd: Number(grossSavingsUsd.toFixed(2)),
      netSavingsBps: Number(netSavingsBps.toFixed(2)),
      netSavingsUsd: Number(netSavingsUsd.toFixed(2)),
      singleVsWorstSpreadBps: Number((worstSingle.totalSlippageBps - bestSingle.totalSlippageBps).toFixed(2)),
      recommendedMode,
    },
  };
}

/**
 * Generates Slippage vs. Trade Size curve data for SVG charting.
 */
export function buildSlippageCurve({ token, side = 'buy', priorityFees = null, feeTier = 'fast', sizes = CURVE_SIZES_USD }) {
  const points = sizes.map((notionalUsd) => {
    const q = buildExecutionQuote({ token, notionalUsd, side, priorityFees, feeTier });
    const medianIdx = Math.floor(q.venues.length / 2);
    return {
      notionalUsd,
      bestSingleBps: q.bestSingle.allInBps,
      bestSingleDex: q.bestSingle.dex,
      splitRouteBps: q.splitRoute.allInBps,
      medianVenueBps: q.venues[medianIdx]?.totalSlippageBps ?? q.bestSingle.totalSlippageBps,
      worstVenueBps: q.worstSingle.totalSlippageBps,
      savingsBps: q.comparison.netSavingsBps,
      savingsUsd: q.comparison.netSavingsUsd,
      venuesUsed: q.splitRoute.venuesUsed,
    };
  });

  return {
    symbol: token.symbol,
    side,
    feeTier,
    points,
  };
}
