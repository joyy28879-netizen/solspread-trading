# Superteam Long Tail Hackathon Submission — SolSpread Desk

**Track**: `long-tail-trading-and-financial-markets-with-coingecko-data` (Trading & Financial Markets)

---

## Project Title
**SolSpread Desk**

## One-Line Tagline / Pitch
Solana long-tail cross-DEX slippage estimator, live priority-fee monitor, and paper-trading execution desk powered by CoinGecko API + Solana JSON-RPC.

## Short Description (Copy-Paste Ready)
SolSpread Desk is a zero-dependency institutional execution terminal for Solana's long-tail token markets (`DRIFT`, `KMNO`, `TNSR`, `CLOUD`, `ORCA`, `POPCAT`, `FARTCOIN`, `MEW`, `JUP`, `RAY`, `HNT`, `BONK`). By combining live CoinGecko API pricing and onchain Solana pool liquidity with real-time Solana JSON-RPC priority-fee telemetry (`getSlot`, `getRecentPrioritizationFees`, `getBalance`, `getTokenAccountsByOwner`), SolSpread Desk models constant-product and concentrated-liquidity (CLMM/DLMM) depth curves across **Raydium, Orca, Meteora, and PumpSwap** and solves the exact convex KKT optimal multi-DEX split route in sub-millisecond time. Traders can inspect interactive SVG Slippage vs. Trade Size curves, check live SOL/SPL wallet valuations, and execute simulated `$100`–`$50,000` paper orders with full PnL tracking, execution quality scorecards (bps & USD saved vs. single-venue execution), and CSV/JSON blotter exports.

## Repository URL
`https://github.com/joyy28879-netizen/solspread-trading`

## Demo Video
`demo.mp4` (included in repository root — 1280×720 H.264 `avc1`, 43.0s, 2.72 MB, showing real application screens, SVG slippage curve, live Solana priority fees, paper execution blotter, and architecture/test verification)

## How CoinGecko API is Used
- **Supported Tiers**: CoinGecko Pro/Analyst API (`x-cg-pro-api-key` → `pro-api.coingecko.com/api/v3`), CoinGecko Demo API (`x-cg-demo-api-key` → `api.coingecko.com/api/v3`), and unauthenticated public API + GeckoTerminal/CoinGecko Onchain Solana pools.
- **Endpoints Used**:
  - `/api/v3/coins/markets?vs_currency=usd&category=solana-ecosystem` for Solana long-tail token spot prices, 1h/24h changes, market caps, and 24h volumes.
  - `/api/v3/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true` to price Solana priority fees (microlamports → SOL → USD) and native SOL wallet balances in real time.
  - `/onchain/networks/solana/trending_pools` (Pro) and GeckoTerminal `/api/v2/networks/solana/trending_pools` to enrich DEX pool liquidity reserves and volumes.
  - `/api/v3/ping` inside the in-memory API Key drawer (`POST /api/test-coingecko-key`) so judges can test their own CoinGecko Demo/Analyst key without ever writing secrets to disk, cookies, or `localStorage`.
- **Reliability**: Built-in 60s TTL cache, inflight request coalescing, and deterministic Solana long-tail fallback snapshots guarantee zero rate-limit breakage during judging.
- **Attribution**: Clear `Powered by CoinGecko API` links (`https://www.coingecko.com/en/api`) in the top bar, interactive SVG chart, REST responses, and footer.

## How Solana is Used
- **Live Solana JSON-RPC (`lib/solana.mjs`)**: Connects directly to `https://api.mainnet-beta.solana.com` (configurable via `SOLANA_RPC_URL`) using zero-dependency Node.js 22 `fetch`.
  - Calls `getSlot` for real-time confirmed slot telemetry.
  - Calls `getRecentPrioritizationFees` on active writable Solana DEX pool state accounts (Raydium, Orca Whirlpool, Meteora DLMM SOL/USDC pools) to compute live `p50` / `p75` / `p95` priority fee tiers in `µL/CU`, SOL, and USD for both Single-DEX (200k CU) and Split-Route (340k CU) transactions.
  - Calls `getBalance` and `getTokenAccountsByOwner` (SPL Token Program) for any pasted Solana base58 pubkey or connected Phantom/Solflare wallet (`window.solana`), valuing SPL holdings in USD via CoinGecko spot prices.
- **Cross-DEX Execution Engine (`lib/execution.mjs`)**: Models Raydium, Orca, Meteora, and PumpSwap liquidity curves and solves exact convex KKT multi-venue split allocations, reporting both gross DEX slippage savings and net all-in savings after Solana priority fee overhead.

## Key Technical Highlights
- **Zero External npm Dependencies**: Built purely on Node.js 22 built-ins (`node:http`, `node:crypto`, `node:test`, native `fetch`), Vanilla ES2022, and bespoke interactive SVG charts — runs instantaneously with `npm start` or `docker build`.
- **Automated Verification**: `npm test` executes 12 automated tests (`tests/solspread.test.mjs`) covering slippage math, convex KKT split-route optimality, monotonic slippage curves, Solana priority fee USD conversions, SPL wallet RPC parsing, CoinGecko TTL caching/coalescing/429 fallback, in-memory API key validation, paper PnL/CSV export, and full HTTP integration — **12/12 PASS (100%)**.
- **Security Hygiene**: `.env.example` only (zero committed keys); in-memory API key drawer never persists keys to disk, cookies, or browser storage.

## Setup & Verification Instructions for Judges
```bash
git clone https://github.com/joyy28879-netizen/solspread-trading.git
cd solspread-trading
npm test   # Verify 12/12 passing tests
npm start  # Opens institutional desk at http://127.0.0.1:3190
```
