/**
 * Solana JSON-RPC Client
 * Supports getSlot, getRecentPrioritizationFees (p50/p75/p95 in microlamports, SOL & USD),
 * getBalance, and getTokenAccountsByOwner for SPL holdings valuation.
 */

export const DEFAULT_SOLANA_RPC_URL = 'https://api.mainnet-beta.solana.com';
export const SPL_TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
// Active writable Solana DEX pool state accounts (Raydium SOL/USDC, Orca Whirlpool SOL/USDC, Meteora DLMM SOL/USDC)
// so getRecentPrioritizationFees returns real write-lock priority fees paid by DEX swaps
export const DEX_PRIORITY_FEE_ACCOUNTS = [
  '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2',
  'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE',
  'BGm1tav58oGcsQJehL9WXBFXF7D27vZsKefj4xJKD5Y',
];
export const BASE_TX_FEE_LAMPORTS = 5_000;
export const SINGLE_DEX_COMPUTE_UNITS = 200_000;
export const SPLIT_ROUTE_COMPUTE_UNITS = 340_000;

const BASE58_PUBKEY_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

// Representative recent mainnet priority-fee sample distribution (microLamports / CU) for graceful fallback
const FALLBACK_PRIORITY_FEES = [
  0, 1000, 2500, 5000, 8000, 10000, 12500, 15000, 18000, 22000,
  25000, 30000, 40000, 50000, 65000, 85000, 110000, 145000, 220000, 350000
];

export function isValidSolanaPubkey(pubkey) {
  return typeof pubkey === 'string' && BASE58_PUBKEY_RE.test(pubkey.trim());
}

export function percentile(sortedValues, p) {
  if (!Array.isArray(sortedValues) || sortedValues.length === 0) return 0;
  const idx = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.ceil((p / 100) * sortedValues.length) - 1)
  );
  return sortedValues[idx];
}

export function computeFeeCost({ microLamportsPerCU, computeUnits, solPriceUsd }) {
  const priorityLamports = Math.ceil((microLamportsPerCU * computeUnits) / 1_000_000);
  const totalLamports = BASE_TX_FEE_LAMPORTS + priorityLamports;
  const sol = totalLamports / 1e9;
  const usd = sol * solPriceUsd;
  return {
    microLamportsPerCU,
    computeUnits,
    baseLamports: BASE_TX_FEE_LAMPORTS,
    priorityLamports,
    totalLamports,
    sol: Number(sol.toFixed(9)),
    usd: Number(usd.toFixed(6)),
  };
}

export function summarizePriorityFees(rawEntries, solPriceUsd) {
  const fees = (Array.isArray(rawEntries) ? rawEntries : [])
    .map((entry) => Number(entry?.prioritizationFee ?? entry))
    .filter((v) => Number.isFinite(v) && v >= 0)
    .sort((a, b) => a - b);

  const nonZero = fees.filter((v) => v > 0);
  const sample = nonZero.length >= 4 ? nonZero : (fees.length ? fees : FALLBACK_PRIORITY_FEES);

  const p50 = percentile(sample, 50);
  const p75 = percentile(sample, 75);
  const p95 = percentile(sample, 95);

  return {
    sampleCount: fees.length || sample.length,
    nonZeroSamples: nonZero.length,
    minMicroLamports: sample[0] || 0,
    maxMicroLamports: sample[sample.length - 1] || 0,
    tiers: {
      standard: {
        label: 'Standard (p50)',
        percentile: 'p50',
        microLamportsPerCU: p50,
        singleSwap: computeFeeCost({ microLamportsPerCU: p50, computeUnits: SINGLE_DEX_COMPUTE_UNITS, solPriceUsd }),
        splitSwap: computeFeeCost({ microLamportsPerCU: p50, computeUnits: SPLIT_ROUTE_COMPUTE_UNITS, solPriceUsd }),
      },
      fast: {
        label: 'Fast (p75)',
        percentile: 'p75',
        microLamportsPerCU: p75,
        singleSwap: computeFeeCost({ microLamportsPerCU: p75, computeUnits: SINGLE_DEX_COMPUTE_UNITS, solPriceUsd }),
        splitSwap: computeFeeCost({ microLamportsPerCU: p75, computeUnits: SPLIT_ROUTE_COMPUTE_UNITS, solPriceUsd }),
      },
      turbo: {
        label: 'Turbo (p95)',
        percentile: 'p95',
        microLamportsPerCU: p95,
        singleSwap: computeFeeCost({ microLamportsPerCU: p95, computeUnits: SINGLE_DEX_COMPUTE_UNITS, solPriceUsd }),
        splitSwap: computeFeeCost({ microLamportsPerCU: p95, computeUnits: SPLIT_ROUTE_COMPUTE_UNITS, solPriceUsd }),
      },
    },
  };
}

export class SolanaRpcClient {
  constructor(options = {}) {
    this.rpcUrl = options.rpcUrl || process.env.SOLANA_RPC_URL || DEFAULT_SOLANA_RPC_URL;
    this.fetchImpl = options.fetchImpl || globalThis.fetch.bind(globalThis);
    this.cacheTtlMs = Number(options.cacheTtlMs || process.env.SOLANA_CACHE_TTL_MS || 15_000);
    this.timeoutMs = Number(options.timeoutMs || 5500);
    this.offlineMode = options.offlineMode ?? (process.env.OFFLINE_SNAPSHOT_MODE === 'true');
    this.cache = new Map();
    this.inflight = new Map();
    this.reqId = 1;
  }

  async rpcCall(method, params = []) {
    const id = this.reqId++;
    const res = await this.fetchImpl(this.rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      const err = new Error(`Solana RPC HTTP ${res.status} on ${method}`);
      err.status = res.status;
      throw err;
    }
    const payload = await res.json();
    if (payload.error) {
      const err = new Error(`Solana RPC error (${payload.error.code}): ${payload.error.message}`);
      err.rpcCode = payload.error.code;
      throw err;
    }
    return payload.result;
  }

  async getNetworkTelemetry(solPriceUsd = 186.42) {
    const cacheKey = `telemetry:${Math.round(solPriceUsd * 100)}`;
    const now = Date.now();
    const cached = this.cache.get(cacheKey);
    if (cached && now - cached.ts < this.cacheTtlMs) {
      return { ...cached.value, cached: true };
    }
    if (this.inflight.has(cacheKey)) {
      return this.inflight.get(cacheKey);
    }

    const promise = (async () => {
      try {
        if (this.offlineMode) {
          return this._buildFallbackTelemetry(solPriceUsd, 'offline_snapshot_mode');
        }
        const [slot, feeEntries] = await Promise.all([
          this.rpcCall('getSlot', [{ commitment: 'confirmed' }]),
          this.rpcCall('getRecentPrioritizationFees', [DEX_PRIORITY_FEE_ACCOUNTS]),
        ]);
        const summary = summarizePriorityFees(feeEntries, solPriceUsd);
        const result = {
          cluster: this.rpcUrl.includes('devnet') ? 'devnet' : 'mainnet-beta',
          rpcUrl: this.rpcUrl,
          source: 'solana_mainnet_rpc',
          slot: Number(slot),
          solPriceUsd,
          ...summary,
          updatedAt: new Date().toISOString(),
        };
        this.cache.set(cacheKey, { ts: Date.now(), value: result });
        return { ...result, cached: false };
      } catch (err) {
        const fallback = this._buildFallbackTelemetry(solPriceUsd, err.message);
        this.cache.set(cacheKey, { ts: Date.now(), value: fallback });
        return { ...fallback, cached: false };
      } finally {
        this.inflight.delete(cacheKey);
      }
    })();

    this.inflight.set(cacheKey, promise);
    return promise;
  }

  _buildFallbackTelemetry(solPriceUsd, reason) {
    const summary = summarizePriorityFees(FALLBACK_PRIORITY_FEES, solPriceUsd);
    // Deterministic monotonic-looking mainnet slot estimate
    const baseSlot = 318_420_000 + Math.floor((Date.now() % 86_400_000) / 400);
    return {
      cluster: this.rpcUrl.includes('devnet') ? 'devnet' : 'mainnet-beta',
      rpcUrl: this.rpcUrl,
      source: 'solana_rpc_fallback',
      fallbackReason: reason,
      slot: baseSlot,
      solPriceUsd,
      ...summary,
      updatedAt: new Date().toISOString(),
    };
  }

  async inspectWallet(pubkey, marketTokens = [], solPriceUsd = 186.42) {
    const trimmed = String(pubkey || '').trim();
    if (!isValidSolanaPubkey(trimmed)) {
      const err = new Error('Invalid Solana base58 public key (expected 32–44 base58 characters).');
      err.status = 400;
      throw err;
    }

    const tokenByMint = new Map(marketTokens.map((t) => [t.mint, t]));

    if (this.offlineMode) {
      return {
        pubkey: trimmed,
        source: 'solana_rpc_fallback',
        fallbackReason: 'offline_snapshot_mode',
        solBalance: 14.25,
        solValueUsd: Number((14.25 * solPriceUsd).toFixed(2)),
        splTokens: [
          {
            mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
            symbol: 'JUP',
            name: 'Jupiter',
            uiAmount: 1850,
            decimals: 6,
            priceUsd: tokenByMint.get('JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN')?.priceUsd ?? 0.942,
            valueUsd: Number((1850 * (tokenByMint.get('JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN')?.priceUsd ?? 0.942)).toFixed(2)),
          },
          {
            mint: 'KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS',
            symbol: 'KMNO',
            name: 'Kamino Finance',
            uiAmount: 6400,
            decimals: 6,
            priceUsd: tokenByMint.get('KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS')?.priceUsd ?? 0.1385,
            valueUsd: Number((6400 * (tokenByMint.get('KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS')?.priceUsd ?? 0.1385)).toFixed(2)),
          },
        ],
        totalPortfolioUsd: Number((14.25 * solPriceUsd + 1850 * 0.942 + 6400 * 0.1385).toFixed(2)),
        updatedAt: new Date().toISOString(),
      };
    }

    try {
      const [balRes, tokRes] = await Promise.all([
        this.rpcCall('getBalance', [trimmed, { commitment: 'confirmed' }]),
        this.rpcCall('getTokenAccountsByOwner', [
          trimmed,
          { programId: SPL_TOKEN_PROGRAM_ID },
          { encoding: 'jsonParsed', commitment: 'confirmed' },
        ]),
      ]);

      const lamports = Number(balRes?.value ?? 0);
      const solBalance = lamports / 1e9;
      const solValueUsd = solBalance * solPriceUsd;

      const accounts = Array.isArray(tokRes?.value) ? tokRes.value : [];
      const aggregated = new Map();

      for (const acc of accounts) {
        const info = acc?.account?.data?.parsed?.info;
        const mint = info?.mint;
        const uiAmount = Number(info?.tokenAmount?.uiAmount ?? 0);
        const decimals = Number(info?.tokenAmount?.decimals ?? 0);
        if (!mint || !Number.isFinite(uiAmount) || uiAmount <= 0) continue;

        const prev = aggregated.get(mint) || { mint, uiAmount: 0, decimals };
        prev.uiAmount += uiAmount;
        aggregated.set(mint, prev);
      }

      const splTokens = [...aggregated.values()]
        .map((entry) => {
          const market = tokenByMint.get(entry.mint);
          const priceUsd = market ? market.priceUsd : (entry.mint === 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' ? 1.0 : null);
          const valueUsd = priceUsd !== null ? entry.uiAmount * priceUsd : null;
          return {
            mint: entry.mint,
            symbol: market ? market.symbol : (entry.mint === 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' ? 'USDC' : `${entry.mint.slice(0, 4)}..${entry.mint.slice(-3)}`),
            name: market ? market.name : (entry.mint === 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' ? 'USD Coin' : 'SPL Token'),
            uiAmount: Number(entry.uiAmount.toFixed(6)),
            decimals: entry.decimals,
            priceUsd,
            valueUsd: valueUsd !== null ? Number(valueUsd.toFixed(2)) : null,
          };
        })
        .sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1))
        .slice(0, 15);

      const knownSplUsd = splTokens.reduce((sum, t) => sum + (t.valueUsd || 0), 0);

      return {
        pubkey: trimmed,
        source: 'solana_mainnet_rpc',
        solBalance: Number(solBalance.toFixed(6)),
        solValueUsd: Number(solValueUsd.toFixed(2)),
        tokenAccountCount: accounts.length,
        splTokens,
        totalPortfolioUsd: Number((solValueUsd + knownSplUsd).toFixed(2)),
        updatedAt: new Date().toISOString(),
      };
    } catch (err) {
      return {
        pubkey: trimmed,
        source: 'solana_rpc_fallback',
        fallbackReason: err.message,
        solBalance: 0,
        solValueUsd: 0,
        tokenAccountCount: 0,
        splTokens: [],
        totalPortfolioUsd: 0,
        updatedAt: new Date().toISOString(),
      };
    }
  }
}
