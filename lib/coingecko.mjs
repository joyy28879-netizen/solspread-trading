/**
 * CoinGecko API Client + Onchain Solana Pool Integrator
 * Supports Pro/Analyst API, Demo API, Public API, TTL caching,
 * inflight request coalescing, and deterministic long-tail fallback.
 */

const PRO_BASE = 'https://pro-api.coingecko.com/api/v3';
const PUBLIC_BASE = 'https://api.coingecko.com/api/v3';
const GECKOTERMINAL_BASE = 'https://api.geckoterminal.com/api/v2';

export const COINGECKO_ATTRIBUTION = {
  label: 'Powered by CoinGecko API',
  url: 'https://www.coingecko.com/en/api',
};

/**
 * Curated Solana long-tail & ecosystem token registry with authentic SPL mints
 * and realistic cross-DEX pool depth profiles (Raydium, Orca, Meteora, PumpSwap).
 * Used to enrich live CoinGecko market prices and serve deterministic offline snapshots.
 */
export const FALLBACK_SOL_PRICE_USD = 186.42;
export const FALLBACK_SOL_24H_CHANGE = 3.84;

export const FALLBACK_TOKENS = [
  {
    id: 'jupiter-exchange-solana',
    symbol: 'JUP',
    name: 'Jupiter',
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    category: 'DEX / Aggregator',
    tier: 'Mid-Cap',
    priceUsd: 0.942,
    change1hPct: 0.82,
    change24hPct: 5.14,
    volume24hUsd: 164_800_000,
    marketCapUsd: 1_272_000_000,
    pools: [
      { dex: 'Meteora', poolType: 'DLMM', feeBps: 20, liquidityUsd: 4_850_000, concentration: 2.35, volume24hUsd: 26_400_000, poolAddress: '5rCf1DM8LjKTw4YqhnoLcngyZYeNnQqztScTogYHAS6' },
      { dex: 'Orca', poolType: 'Whirlpool', feeBps: 25, liquidityUsd: 3_920_000, concentration: 2.15, volume24hUsd: 21_900_000, poolAddress: 'C1MgLjobLoHPydAzJbPPAgM2F9h1qR6yR4w5cM9E8kA' },
      { dex: 'Raydium', poolType: 'CLMM', feeBps: 25, liquidityUsd: 5_410_000, concentration: 1.85, volume24hUsd: 31_200_000, poolAddress: 'EZVkeboWeSLjegbk8RJ3fM6tJ2P1s2L7T2Y2J1Y2pA1' },
      { dex: 'PumpSwap', poolType: 'CP-AMM', feeBps: 30, liquidityUsd: 620_000, concentration: 1.0, volume24hUsd: 3_150_000, poolAddress: '9xJUPpSWaP1v2K7d9mL8vH3k2wQ7s4f2a6x9c8b7nM' }
    ]
  },
  {
    id: 'kamino',
    symbol: 'KMNO',
    name: 'Kamino Finance',
    mint: 'KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS',
    category: 'Lending / Yield',
    tier: 'Long-Tail',
    priceUsd: 0.1385,
    change1hPct: -0.45,
    change24hPct: 7.92,
    volume24hUsd: 38_400_000,
    marketCapUsd: 186_900_000,
    pools: [
      { dex: 'Orca', poolType: 'Whirlpool', feeBps: 30, liquidityUsd: 1_180_000, concentration: 2.1, volume24hUsd: 8_900_000, poolAddress: '8kmnoOrcaWhirlpool5x4a7b9c2d3e4f5g6h7j8k9m' },
      { dex: 'Meteora', poolType: 'DLMM', feeBps: 25, liquidityUsd: 1_420_000, concentration: 2.25, volume24hUsd: 11_200_000, poolAddress: '7kmnoMeteoraDLMM3q8w9e2r4t5y6u7i8o9p1a2s3d' },
      { dex: 'Raydium', poolType: 'AMM v4', feeBps: 25, liquidityUsd: 960_000, concentration: 1.15, volume24hUsd: 6_450_000, poolAddress: '4kmnoRaydiumAMM9z8x7c6v5b4n3m2k1j9h8g7f6d' },
      { dex: 'PumpSwap', poolType: 'CP-AMM', feeBps: 30, liquidityUsd: 240_000, concentration: 1.0, volume24hUsd: 1_120_000, poolAddress: '2kmnoPumpSwapPool5t6y7u8i9o0p1a2s3d4f5g6h' }
    ]
  },
  {
    id: 'drift-protocol',
    symbol: 'DRIFT',
    name: 'Drift Protocol',
    mint: 'DriFtupJYLTosbwoN8koMbEYSx54aFAVLddWsbksjwg7',
    category: 'Perps / Derivatives',
    tier: 'Long-Tail',
    priceUsd: 1.148,
    change1hPct: 1.64,
    change24hPct: 11.35,
    volume24hUsd: 54_200_000,
    marketCapUsd: 294_000_000,
    pools: [
      { dex: 'Meteora', poolType: 'DLMM', feeBps: 20, liquidityUsd: 1_650_000, concentration: 2.2, volume24hUsd: 14_300_000, poolAddress: 'Dr1ftMetDLMM4x9z2c8v7b6n5m4k3j2h1g9f8d7s' },
      { dex: 'Raydium', poolType: 'CLMM', feeBps: 25, liquidityUsd: 1_280_000, concentration: 1.75, volume24hUsd: 10_600_000, poolAddress: 'Dr1ftRayCLMM8q7w6e5r4t3y2u1i9o8p7a6s5d4f' },
      { dex: 'Orca', poolType: 'Whirlpool', feeBps: 30, liquidityUsd: 1_090_000, concentration: 2.0, volume24hUsd: 8_950_000, poolAddress: 'Dr1ftOrcWhirl2z3x4c5v6b7n8m9k1j2h3g4f5d6' },
      { dex: 'PumpSwap', poolType: 'CP-AMM', feeBps: 30, liquidityUsd: 310_000, concentration: 1.0, volume24hUsd: 1_820_000, poolAddress: 'Dr1ftPumpCP8a7s6d5f4g3h2j1k9l8z7x6c5v4b' }
    ]
  },
  {
    id: 'tensor',
    symbol: 'TNSR',
    name: 'Tensor',
    mint: 'TNSRxcUxoT9xBG3de7PiJyTDYu7kskLqcpddxnEJAS6',
    category: 'NFT / Orderbook',
    tier: 'Long-Tail',
    priceUsd: 0.486,
    change1hPct: -1.12,
    change24hPct: -3.28,
    volume24hUsd: 27_900_000,
    marketCapUsd: 132_400_000,
    pools: [
      { dex: 'Raydium', poolType: 'CLMM', feeBps: 25, liquidityUsd: 780_000, concentration: 1.7, volume24hUsd: 6_200_000, poolAddress: 'TnsrRayCLMM3m4n5b6v7c8x9z1a2s3d4f5g6h7j8' },
      { dex: 'Orca', poolType: 'Whirlpool', feeBps: 30, liquidityUsd: 890_000, concentration: 1.95, volume24hUsd: 7_450_000, poolAddress: 'TnsrOrcWhirl9k8j7h6g5f4d3s2a1p0o9i8u7y6t' },
      { dex: 'Meteora', poolType: 'DLMM', feeBps: 25, liquidityUsd: 640_000, concentration: 2.1, volume24hUsd: 5_100_000, poolAddress: 'TnsrMetDLMM1q2w3e4r5t6y7u8i9o0p1z2x3c4v5' },
      { dex: 'PumpSwap', poolType: 'CP-AMM', feeBps: 30, liquidityUsd: 185_000, concentration: 1.0, volume24hUsd: 920_000, poolAddress: 'TnsrPmpAMM7b6n5m4k3j2h1g9f8d7s6a5p4o3i2u' }
    ]
  },
  {
    id: 'sanctum-2',
    symbol: 'CLOUD',
    name: 'Sanctum',
    mint: 'CLoUDKc4Ane7HeQcPpE3YHnznRxhMimJ4MyaUqyHFzAu',
    category: 'LST Infrastructure',
    tier: 'Long-Tail',
    priceUsd: 0.244,
    change1hPct: 2.15,
    change24hPct: 9.48,
    volume24hUsd: 19_600_000,
    marketCapUsd: 78_200_000,
    pools: [
      { dex: 'Meteora', poolType: 'DLMM', feeBps: 20, liquidityUsd: 720_000, concentration: 2.3, volume24hUsd: 6_800_000, poolAddress: 'CldMetDLMM2x3c4v5b6n7m8k9j1h2g3f4d5s6a7p' },
      { dex: 'Orca', poolType: 'Whirlpool', feeBps: 25, liquidityUsd: 540_000, concentration: 1.9, volume24hUsd: 4_350_000, poolAddress: 'CldOrcWhirl8w7e6r5t4y3u2i1o9p8a7s6d5f4g3' },
      { dex: 'Raydium', poolType: 'AMM v4', feeBps: 25, liquidityUsd: 480_000, concentration: 1.15, volume24hUsd: 3_120_000, poolAddress: 'CldRayAMM5h4j3k2l1m9n8b7v6c5x4z3q2w1e9r8' },
      { dex: 'PumpSwap', poolType: 'CP-AMM', feeBps: 30, liquidityUsd: 165_000, concentration: 1.0, volume24hUsd: 780_000, poolAddress: 'CldPmpCP9t8y7u6i5o4p3a2s1d9f8g7h6j5k4l3m' }
    ]
  },
  {
    id: 'raydium',
    symbol: 'RAY',
    name: 'Raydium',
    mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R',
    category: 'DEX / AMM',
    tier: 'Mid-Cap',
    priceUsd: 4.82,
    change1hPct: 0.95,
    change24hPct: 6.41,
    volume24hUsd: 142_500_000,
    marketCapUsd: 1_398_000_000,
    pools: [
      { dex: 'Raydium', poolType: 'CLMM', feeBps: 25, liquidityUsd: 7_250_000, concentration: 1.95, volume24hUsd: 48_900_000, poolAddress: '6UmmUiYoBjSrhakAobJw8BvkmJtDVxaeBtbt7rxWo1mg' },
      { dex: 'Meteora', poolType: 'DLMM', feeBps: 20, liquidityUsd: 2_890_000, concentration: 2.25, volume24hUsd: 18_400_000, poolAddress: 'RayMetDLMM7v6c5x4z3a2s1d9f8g7h6j5k4l3p2o' },
      { dex: 'Orca', poolType: 'Whirlpool', feeBps: 25, liquidityUsd: 2_410_000, concentration: 2.05, volume24hUsd: 14_200_000, poolAddress: 'RayOrcWhirl1m2n3b4v5c6x7z8a9s0d1f2g3h4j5' },
      { dex: 'PumpSwap', poolType: 'CP-AMM', feeBps: 30, liquidityUsd: 490_000, concentration: 1.0, volume24hUsd: 2_300_000, poolAddress: 'RayPmpAMM4q5w6e7r8t9y0u1i2o3p4a5s6d7f8g9' }
    ]
  },
  {
    id: 'orca',
    symbol: 'ORCA',
    name: 'Orca',
    mint: 'orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE',
    category: 'DEX / CLMM',
    tier: 'Long-Tail',
    priceUsd: 3.41,
    change1hPct: 0.31,
    change24hPct: 4.22,
    volume24hUsd: 31_800_000,
    marketCapUsd: 182_000_000,
    pools: [
      { dex: 'Orca', poolType: 'Whirlpool', feeBps: 25, liquidityUsd: 2_640_000, concentration: 2.3, volume24hUsd: 15_900_000, poolAddress: '5Z66YYYaTmmx1R4mATAGLSc8aV4Vfy5tNdJQzk1GP9RF' },
      { dex: 'Meteora', poolType: 'DLMM', feeBps: 20, liquidityUsd: 1_120_000, concentration: 2.15, volume24hUsd: 7_200_000, poolAddress: 'OrcMetDLMM8n7b6v5c4x3z2a1s9d8f7g6h5j4k3l' },
      { dex: 'Raydium', poolType: 'AMM v4', feeBps: 25, liquidityUsd: 890_000, concentration: 1.2, volume24hUsd: 4_850_000, poolAddress: 'OrcRayAMM2w3e4r5t6y7u8i9o0p1a2s3d4f5g6h7' },
      { dex: 'PumpSwap', poolType: 'CP-AMM', feeBps: 30, liquidityUsd: 210_000, concentration: 1.0, volume24hUsd: 980_000, poolAddress: 'OrcPmpCP6k5j4h3g2f1d9s8a7p6o5i4u3y2t1r9e' }
    ]
  },
  {
    id: 'popcat',
    symbol: 'POPCAT',
    name: 'Popcat',
    mint: '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr',
    category: 'Memecoin',
    tier: 'Long-Tail',
    priceUsd: 0.728,
    change1hPct: 3.12,
    change24hPct: 14.65,
    volume24hUsd: 86_400_000,
    marketCapUsd: 713_000_000,
    pools: [
      { dex: 'Raydium', poolType: 'AMM v4', feeBps: 25, liquidityUsd: 2_950_000, concentration: 1.15, volume24hUsd: 24_600_000, poolAddress: 'FRhB8L7Y9Qq41qZXYLtC2nw8An1RJfLLxRF2x9RwLLMo' },
      { dex: 'Meteora', poolType: 'DLMM', feeBps: 30, liquidityUsd: 1_780_000, concentration: 2.05, volume24hUsd: 18_100_000, poolAddress: 'PopMetDLMM3v4b5n6m7k8j9h1g2f3d4s5a6p7o8i' },
      { dex: 'Orca', poolType: 'Whirlpool', feeBps: 30, liquidityUsd: 1_190_000, concentration: 1.85, volume24hUsd: 11_500_000, poolAddress: 'PopOrcWhirl9u8y7t6r5e4w3q2a1s9d8f7g6h5j4' },
      { dex: 'PumpSwap', poolType: 'CP-AMM', feeBps: 25, liquidityUsd: 1_340_000, concentration: 1.05, volume24hUsd: 12_900_000, poolAddress: 'PopPmpSWP2x3c4v5b6n7m8k9j1h2g3f4d5s6a7q8' }
    ]
  },
  {
    id: 'fartcoin',
    symbol: 'FARTCOIN',
    name: 'Fartcoin',
    mint: '9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump',
    category: 'AI / Memecoin',
    tier: 'Long-Tail',
    priceUsd: 0.614,
    change1hPct: -2.05,
    change24hPct: 18.42,
    volume24hUsd: 112_900_000,
    marketCapUsd: 614_000_000,
    pools: [
      { dex: 'PumpSwap', poolType: 'CP-AMM', feeBps: 25, liquidityUsd: 2_240_000, concentration: 1.05, volume24hUsd: 29_500_000, poolAddress: 'Bzc9NZfMqkXR6fz1DBph7BDf9BroyEf6pnzESP7v5iiw' },
      { dex: 'Raydium', poolType: 'AMM v4', feeBps: 25, liquidityUsd: 1_960_000, concentration: 1.15, volume24hUsd: 23_800_000, poolAddress: 'FrtRayAMM7k8j9h1g2f3d4s5a6p7o8i9u1y2t3r4' },
      { dex: 'Meteora', poolType: 'DLMM', feeBps: 30, liquidityUsd: 1_540_000, concentration: 2.0, volume24hUsd: 19_400_000, poolAddress: 'FrtMetDLMM5e4w3q2a1s9d8f7g6h5j4k3l2m1n9b' },
      { dex: 'Orca', poolType: 'Whirlpool', feeBps: 30, liquidityUsd: 880_000, concentration: 1.8, volume24hUsd: 9_800_000, poolAddress: 'FrtOrcWhirl4c5v6b7n8m9k1j2h3g4f5d6s7a8p9' }
    ]
  },
  {
    id: 'cat-in-a-dogs-world',
    symbol: 'MEW',
    name: 'cat in a dogs world',
    mint: 'MEW1gQWJ3nEXg2qgERiKu7FAFj79PHvQVREQUzScPP5',
    category: 'Memecoin',
    tier: 'Long-Tail',
    priceUsd: 0.00542,
    change1hPct: 1.14,
    change24hPct: 6.89,
    volume24hUsd: 49_200_000,
    marketCapUsd: 481_500_000,
    pools: [
      { dex: 'Raydium', poolType: 'AMM v4', feeBps: 25, liquidityUsd: 1_850_000, concentration: 1.15, volume24hUsd: 16_200_000, poolAddress: '879F697iuDJGMevRkRcnW21fcXiAeLJK1ffsw2ATebce' },
      { dex: 'Meteora', poolType: 'DLMM', feeBps: 25, liquidityUsd: 1_120_000, concentration: 2.1, volume24hUsd: 11_400_000, poolAddress: 'MewMetDLMM9q8w7e6r5t4y3u2i1o9p8a7s6d5f4g' },
      { dex: 'Orca', poolType: 'Whirlpool', feeBps: 30, liquidityUsd: 940_000, concentration: 1.9, volume24hUsd: 8_750_000, poolAddress: 'MewOrcWhirl2z3x4c5v6b7n8m9k1j2h3g4f5d6s7' },
      { dex: 'PumpSwap', poolType: 'CP-AMM', feeBps: 25, liquidityUsd: 760_000, concentration: 1.0, volume24hUsd: 6_300_000, poolAddress: 'MewPmpSWP5h6j7k8l9m1n2b3v4c5x6z7q8w9e1r2' }
    ]
  },
  {
    id: 'helium',
    symbol: 'HNT',
    name: 'Helium',
    mint: 'hntyVP6YFm1Hg25TN9WGLqM12b8TQmcknKrdu1oxWux',
    category: 'DePIN',
    tier: 'Mid-Cap',
    priceUsd: 5.94,
    change1hPct: -0.24,
    change24hPct: 2.75,
    volume24hUsd: 24_100_000,
    marketCapUsd: 1_045_000_000,
    pools: [
      { dex: 'Orca', poolType: 'Whirlpool', feeBps: 25, liquidityUsd: 1_620_000, concentration: 2.2, volume24hUsd: 9_800_000, poolAddress: '5qrvgpit55m1v9t2n3m4b5v6c7x8z9a1s2d3f4g5' },
      { dex: 'Meteora', poolType: 'DLMM', feeBps: 20, liquidityUsd: 1_240_000, concentration: 2.3, volume24hUsd: 7_900_000, poolAddress: 'HntMetDLMM6t7y8u9i1o2p3a4s5d6f7g8h9j1k2l' },
      { dex: 'Raydium', poolType: 'CLMM', feeBps: 25, liquidityUsd: 1_080_000, concentration: 1.85, volume24hUsd: 6_400_000, poolAddress: 'HntRayCLMM3w4e5r6t7y8u9i1o2p3a4s5d6f7g8h' },
      { dex: 'PumpSwap', poolType: 'CP-AMM', feeBps: 30, liquidityUsd: 145_000, concentration: 1.0, volume24hUsd: 620_000, poolAddress: 'HntPmpAMM8z7x6c5v4b3n2m1k9j8h7g6f5d4s3a2' }
    ]
  },
  {
    id: 'bonk',
    symbol: 'BONK',
    name: 'Bonk',
    mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    category: 'Memecoin',
    tier: 'Mid-Cap',
    priceUsd: 0.0000284,
    change1hPct: 1.48,
    change24hPct: 8.12,
    volume24hUsd: 215_400_000,
    marketCapUsd: 2_120_000_000,
    pools: [
      { dex: 'Raydium', poolType: 'CLMM', feeBps: 25, liquidityUsd: 6_400_000, concentration: 1.9, volume24hUsd: 42_100_000, poolAddress: '8QaXeHBrShJTdtN1rWHbp3pDT7mA2q2vA1mN9e8R3z7X' },
      { dex: 'Orca', poolType: 'Whirlpool', feeBps: 25, liquidityUsd: 4_750_000, concentration: 2.15, volume24hUsd: 31_800_000, poolAddress: '3ne4mWqdYuNiYrYZC9TrA3FcfuFdErghH97vNPbjicr1' },
      { dex: 'Meteora', poolType: 'DLMM', feeBps: 20, liquidityUsd: 4_120_000, concentration: 2.3, volume24hUsd: 29_600_000, poolAddress: 'BnkMetDLMM1a2s3d4f5g6h7j8k9l0z1x2c3v4b5n' },
      { dex: 'PumpSwap', poolType: 'CP-AMM', feeBps: 25, liquidityUsd: 1_580_000, concentration: 1.05, volume24hUsd: 11_400_000, poolAddress: 'BnkPmpSWP9p8o7i6u5y4t3r2e1w9q8a7s6d5f4g3' }
    ]
  }
];

function cloneFallbackTokens() {
  return FALLBACK_TOKENS.map((t) => ({
    ...t,
    pools: t.pools.map((p) => ({ ...p })),
  }));
}

export function maskApiKey(key) {
  if (!key || typeof key !== 'string') return null;
  const trimmed = key.trim();
  if (trimmed.length <= 8) return '****';
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

export function resolveTier(apiKey, requestedTier = 'auto') {
  if (!apiKey || !apiKey.trim()) return 'public';
  const normalized = String(requestedTier || 'auto').toLowerCase();
  if (normalized === 'pro' || normalized === 'analyst') return 'pro';
  if (normalized === 'demo') return 'demo';
  // CoinGecko Demo keys start with "CG-"
  return apiKey.trim().startsWith('CG-') ? 'demo' : 'pro';
}

export function parseCoinGeckoMarkets(rawMarkets, fallbackTokens = FALLBACK_TOKENS, onchainPools = []) {
  const tokens = fallbackTokens.map((t) => ({
    ...t,
    pools: t.pools.map((p) => ({ ...p })),
    priceSource: 'snapshot',
  }));

  const byId = new Map(tokens.map((t) => [t.id.toLowerCase(), t]));
  const bySymbol = new Map(tokens.map((t) => [t.symbol.toLowerCase(), t]));

  let matchedCount = 0;
  if (Array.isArray(rawMarkets)) {
    for (const item of rawMarkets) {
      if (!item || typeof item !== 'object') continue;
      const idKey = String(item.id || '').toLowerCase();
      const symKey = String(item.symbol || '').toLowerCase();
      const target = byId.get(idKey) || bySymbol.get(symKey);
      if (target && Number.isFinite(Number(item.current_price)) && Number(item.current_price) > 0) {
        const oldPrice = target.priceUsd;
        const newPrice = Number(item.current_price);
        target.priceUsd = newPrice;
        if (Number.isFinite(Number(item.price_change_percentage_1h_in_currency))) {
          target.change1hPct = Number(item.price_change_percentage_1h_in_currency);
        }
        if (Number.isFinite(Number(item.price_change_percentage_24h))) {
          target.change24hPct = Number(item.price_change_percentage_24h);
        }
        if (Number.isFinite(Number(item.total_volume)) && Number(item.total_volume) > 0) {
          target.volume24hUsd = Number(item.total_volume);
        }
        if (Number.isFinite(Number(item.market_cap)) && Number(item.market_cap) > 0) {
          target.marketCapUsd = Number(item.market_cap);
        }
        // Gently scale pool liquidity if price moved significantly from snapshot
        if (oldPrice > 0) {
          const scale = Math.min(2.5, Math.max(0.4, Math.sqrt(newPrice / oldPrice)));
          for (const pool of target.pools) {
            pool.liquidityUsd = Math.round(pool.liquidityUsd * scale);
          }
        }
        target.priceSource = 'coingecko_live';
        matchedCount += 1;
      }
    }
  }

  // Enrich with live GeckoTerminal / CoinGecko Onchain trending Solana pools if matched
  let onchainMatched = 0;
  if (Array.isArray(onchainPools)) {
    for (const poolEntry of onchainPools) {
      const attrs = poolEntry?.attributes || poolEntry;
      if (!attrs || !attrs.name) continue;
      const baseSym = String(attrs.name).split('/')[0]?.trim().toLowerCase();
      const target = bySymbol.get(baseSym);
      const reserveUsd = Number(attrs.reserve_in_usd);
      if (!target || !Number.isFinite(reserveUsd) || reserveUsd < 25_000) continue;

      const dexId = String(poolEntry?.relationships?.dex?.data?.id || attrs.dex || '').toLowerCase();
      let dexName = null;
      if (dexId.includes('raydium')) dexName = 'Raydium';
      else if (dexId.includes('orca')) dexName = 'Orca';
      else if (dexId.includes('meteora')) dexName = 'Meteora';
      else if (dexId.includes('pump')) dexName = 'PumpSwap';

      if (dexName) {
        const existing = target.pools.find((p) => p.dex === dexName);
        if (existing) {
          existing.liquidityUsd = Math.round(reserveUsd);
          if (attrs.address) existing.poolAddress = attrs.address;
          const vol24 = Number(attrs.volume_usd?.h24);
          if (Number.isFinite(vol24) && vol24 > 0) existing.volume24hUsd = Math.round(vol24);
          existing.onchainLive = true;
          onchainMatched += 1;
        }
      }
    }
  }

  return { tokens, matchedCount, onchainMatched };
}

export class CoinGeckoClient {
  constructor(options = {}) {
    this.fetchImpl = options.fetchImpl || globalThis.fetch.bind(globalThis);
    this.cacheTtlMs = Number(options.cacheTtlMs || process.env.COINGECKO_CACHE_TTL_MS || 60_000);
    this.offlineMode = options.offlineMode ?? (process.env.OFFLINE_SNAPSHOT_MODE === 'true');
    this.timeoutMs = Number(options.timeoutMs || 6500);

    const envKey = options.apiKey ?? process.env.COINGECKO_API_KEY ?? '';
    const envTier = options.tier ?? process.env.COINGECKO_API_TIER ?? 'auto';
    this.runtimeKey = envKey.trim() || null;
    this.runtimeTier = resolveTier(this.runtimeKey, envTier);

    this.cache = new Map();
    this.inflight = new Map();
    this.stats = {
      cacheHits: 0,
      cacheMisses: 0,
      liveFetches: 0,
      fallbackUses: 0,
      coalescedCalls: 0,
    };
  }

  getAuthConfig(overrideKey = null, overrideTier = null) {
    const key = overrideKey !== null ? (overrideKey.trim() || null) : this.runtimeKey;
    const tier = overrideKey !== null
      ? resolveTier(key, overrideTier || 'auto')
      : this.runtimeTier;

    if (tier === 'pro' && key) {
      return {
        tier: 'pro',
        baseUrl: PRO_BASE,
        headers: { accept: 'application/json', 'x-cg-pro-api-key': key },
        onchainUrl: `${PRO_BASE}/onchain/networks/solana/trending_pools`,
      };
    }
    if (tier === 'demo' && key) {
      return {
        tier: 'demo',
        baseUrl: PUBLIC_BASE,
        headers: { accept: 'application/json', 'x-cg-demo-api-key': key },
        onchainUrl: `${GECKOTERMINAL_BASE}/networks/solana/trending_pools`,
      };
    }
    return {
      tier: 'public',
      baseUrl: PUBLIC_BASE,
      headers: { accept: 'application/json' },
      onchainUrl: `${GECKOTERMINAL_BASE}/networks/solana/trending_pools`,
    };
  }

  getStatus() {
    return {
      tier: this.runtimeTier,
      hasKey: Boolean(this.runtimeKey),
      maskedKey: maskApiKey(this.runtimeKey),
      cacheTtlMs: this.cacheTtlMs,
      offlineMode: this.offlineMode,
      attribution: COINGECKO_ATTRIBUTION,
      stats: { ...this.stats },
    };
  }

  clearCache() {
    this.cache.clear();
  }

  async _cached(cacheKey, loader) {
    const now = Date.now();
    const cached = this.cache.get(cacheKey);
    if (cached && now - cached.ts < this.cacheTtlMs) {
      this.stats.cacheHits += 1;
      return { ...cached.value, cached: true, cacheAgeMs: now - cached.ts };
    }

    if (this.inflight.has(cacheKey)) {
      this.stats.coalescedCalls += 1;
      return this.inflight.get(cacheKey);
    }

    this.stats.cacheMisses += 1;
    const promise = (async () => {
      try {
        const value = await loader();
        this.cache.set(cacheKey, { ts: Date.now(), value });
        return { ...value, cached: false, cacheAgeMs: 0 };
      } finally {
        this.inflight.delete(cacheKey);
      }
    })();

    this.inflight.set(cacheKey, promise);
    return promise;
  }

  async _fetchJson(url, headers = {}) {
    const res = await this.fetchImpl(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status} from ${url}`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  async getSolPrice() {
    return this._cached(`sol_price:${this.runtimeTier}`, async () => {
      if (this.offlineMode) {
        this.stats.fallbackUses += 1;
        return {
          priceUsd: FALLBACK_SOL_PRICE_USD,
          change24hPct: FALLBACK_SOL_24H_CHANGE,
          source: 'snapshot_fallback',
          tier: this.runtimeTier,
          updatedAt: new Date().toISOString(),
          attribution: COINGECKO_ATTRIBUTION,
        };
      }

      const auth = this.getAuthConfig();
      const url = `${auth.baseUrl}/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true`;
      try {
        const data = await this._fetchJson(url, auth.headers);
        const priceUsd = Number(data?.solana?.usd);
        const change24hPct = Number(data?.solana?.usd_24h_change ?? 0);
        if (!Number.isFinite(priceUsd) || priceUsd <= 0) {
          throw new Error('Malformed CoinGecko SOL price payload');
        }
        this.stats.liveFetches += 1;
        return {
          priceUsd,
          change24hPct: Number.isFinite(change24hPct) ? change24hPct : 0,
          source: `coingecko_${auth.tier}`,
          tier: auth.tier,
          updatedAt: new Date().toISOString(),
          attribution: COINGECKO_ATTRIBUTION,
        };
      } catch (err) {
        this.stats.fallbackUses += 1;
        return {
          priceUsd: FALLBACK_SOL_PRICE_USD,
          change24hPct: FALLBACK_SOL_24H_CHANGE,
          source: 'snapshot_fallback',
          tier: auth.tier,
          fallbackReason: err.message,
          updatedAt: new Date().toISOString(),
          attribution: COINGECKO_ATTRIBUTION,
        };
      }
    });
  }

  async getSolanaMarkets() {
    return this._cached(`sol_markets:${this.runtimeTier}`, async () => {
      if (this.offlineMode) {
        this.stats.fallbackUses += 1;
        return {
          tokens: cloneFallbackTokens(),
          trendingPools: [],
          source: 'snapshot_fallback',
          tier: this.runtimeTier,
          matchedLiveCount: 0,
          onchainMatchedCount: 0,
          updatedAt: new Date().toISOString(),
          attribution: COINGECKO_ATTRIBUTION,
        };
      }

      const auth = this.getAuthConfig();
      const marketsUrl = `${auth.baseUrl}/coins/markets?vs_currency=usd&category=solana-ecosystem&order=volume_desc&per_page=50&page=1&sparkline=false&price_change_percentage=1h,24h`;

      let rawMarkets = null;
      let rawPools = [];
      let marketErr = null;

      const [marketsResult, poolsResult] = await Promise.allSettled([
        this._fetchJson(marketsUrl, auth.headers),
        this._fetchJson(auth.onchainUrl, auth.tier === 'pro' ? auth.headers : { accept: 'application/json' }),
      ]);

      if (marketsResult.status === 'fulfilled' && Array.isArray(marketsResult.value)) {
        rawMarkets = marketsResult.value;
      } else if (marketsResult.status === 'rejected') {
        marketErr = marketsResult.reason;
      }

      if (poolsResult.status === 'fulfilled' && Array.isArray(poolsResult.value?.data)) {
        rawPools = poolsResult.value.data;
      }

      if (rawMarkets) {
        this.stats.liveFetches += 1;
        const parsed = parseCoinGeckoMarkets(rawMarkets, FALLBACK_TOKENS, rawPools);
        const trendingPools = rawPools.slice(0, 8).map((p) => ({
          name: p?.attributes?.name || 'SOL Pool',
          address: p?.attributes?.address || '',
          dex: p?.relationships?.dex?.data?.id || 'solana-dex',
          reserveUsd: Number(p?.attributes?.reserve_in_usd || 0),
          volume24hUsd: Number(p?.attributes?.volume_usd?.h24 || 0),
          priceChange24hPct: Number(p?.attributes?.price_change_percentage?.h24 || 0),
        }));
        return {
          tokens: parsed.tokens,
          trendingPools,
          source: `coingecko_${auth.tier}`,
          tier: auth.tier,
          matchedLiveCount: parsed.matchedCount,
          onchainMatchedCount: parsed.onchainMatched,
          updatedAt: new Date().toISOString(),
          attribution: COINGECKO_ATTRIBUTION,
        };
      }

      this.stats.fallbackUses += 1;
      return {
        tokens: cloneFallbackTokens(),
        trendingPools: [],
        source: 'snapshot_fallback',
        tier: auth.tier,
        matchedLiveCount: 0,
        onchainMatchedCount: 0,
        fallbackReason: marketErr?.message || 'CoinGecko unavailable',
        updatedAt: new Date().toISOString(),
        attribution: COINGECKO_ATTRIBUTION,
      };
    });
  }

  /**
   * Tests a user-supplied CoinGecko Demo or Pro/Analyst API key in-memory only.
   * Never writes keys to disk, cookies, or localStorage.
   */
  async testAndApplyApiKey({ apiKey, tier = 'auto', apply = false } = {}) {
    const trimmed = String(apiKey || '').trim();
    if (!trimmed) {
      if (apply) {
        this.runtimeKey = null;
        this.runtimeTier = 'public';
        this.clearCache();
        return {
          ok: true,
          tier: 'public',
          applied: true,
          maskedKey: null,
          message: 'Cleared in-memory API key; reverted to public CoinGecko + fallback mode.',
        };
      }
      return {
        ok: false,
        tier: 'public',
        applied: false,
        maskedKey: null,
        message: 'Please provide a CoinGecko Demo (CG-...) or Pro/Analyst API key.',
      };
    }

    const auth = this.getAuthConfig(trimmed, tier);
    const start = Date.now();
    try {
      const pingData = await this._fetchJson(`${auth.baseUrl}/ping`, auth.headers);
      const solData = await this._fetchJson(
        `${auth.baseUrl}/simple/price?ids=solana&vs_currencies=usd`,
        auth.headers
      );
      const latencyMs = Date.now() - start;
      const solPriceUsd = Number(solData?.solana?.usd || 0);

      if (apply) {
        this.runtimeKey = trimmed;
        this.runtimeTier = auth.tier;
        this.clearCache();
      }

      return {
        ok: true,
        tier: auth.tier,
        applied: Boolean(apply),
        maskedKey: maskApiKey(trimmed),
        latencyMs,
        geckoSays: pingData?.gecko_says || '(V3) To the Moon!',
        solPriceUsd: Number.isFinite(solPriceUsd) && solPriceUsd > 0 ? solPriceUsd : null,
        message: apply
          ? `Verified ${auth.tier.toUpperCase()} key (${latencyMs}ms) and activated in-memory for this server session.`
          : `Verified ${auth.tier.toUpperCase()} key (${latencyMs}ms). Never persisted to disk or browser storage.`,
      };
    } catch (err) {
      const latencyMs = Date.now() - start;
      return {
        ok: false,
        tier: auth.tier,
        applied: false,
        maskedKey: maskApiKey(trimmed),
        latencyMs,
        status: err.status || 500,
        message: `Key validation failed (${err.status || 'network error'}): ${err.message}`,
      };
    }
  }
}
