# SolSpread Desk

**Solana long-tail cross-DEX slippage estimator, live priority-fee monitor, and paper-trading execution desk powered by [CoinGecko API](https://www.coingecko.com/en/api) + Solana JSON-RPC.**

Built for the **Superteam Long Tail Hackathon — Track: Trading & Financial Markets**.

> **Attribution**: Market prices, SOL/USD conversion rates, and onchain Solana trending pool data are [**Powered by CoinGecko API**](https://www.coingecko.com/en/api).

---

## Why SolSpread Desk?

Trading long-tail Solana SPL tokens (`DRIFT`, `KMNO`, `TNSR`, `CLOUD`, `ORCA`, `POPCAT`, `FARTCOIN`, `MEW`, etc.) with institutional size (`$5,000`–`$50,000+`) suffers from fragmented liquidity across **Raydium**, **Orca**, **Meteora**, and **PumpSwap**. Sending an entire order to a single pool routinely costs **100–350+ bps** in unnecessary price impact, while blindly splitting tiny orders can waste Solana priority fees on extra compute units.

**SolSpread Desk** solves this pre-trade and post-trade execution problem in a zero-dependency Node.js 22 institutional terminal:

- **Live Long-Tail Market Screener**: Ranks Solana long-tail tokens by **$25k split-route alpha** (bps & USD saved vs. best single DEX).
- **Exact Convex KKT Split-Route Solver**: Models constant-product + CLMM/DLMM virtual-reserve depth curves across 4 Solana DEX venues and solves the globally optimal split allocation in `< 0.1 ms`.
- **Live Solana Priority-Fee & Wallet Inspector**: Queries real Solana mainnet slots (`getSlot`), active DEX pool write-lock priority fees (`getRecentPrioritizationFees` → `p50` / `p75` / `p95` in µL/CU, SOL & USD), and live SPL wallet balances (`getBalance` + `getTokenAccountsByOwner`).
- **Interactive Paper-Trading Execution Desk**: Simulate `$100`–`$50,000` `BUY`/`SELL` fills (Split Route vs. Single DEX) against CoinGecko spot prices, track realized/unrealized PnL and execution quality scorecard, and export trade blotters to **CSV** or **JSON**.

---

## Screenshots

### 1. Market Desk, Cross-DEX Pool Comparator & Solana Priority-Fee Inspector
![SolSpread Market Desk](docs/screenshot-desk.png)

### 2. Interactive SVG Slippage vs. Trade Size Curve & Optimal Split Allocation
![SolSpread Slippage & Routing Lab](docs/screenshot-slippage.png)

### 3. Paper-Trading Order Ticket, Open Positions & Execution Blotter
![SolSpread Paper Execution Desk](docs/screenshot-paper.png)

---

## Architecture

```mermaid
flowchart LR
  subgraph External["Live External Data Feeds"]
    CG["CoinGecko API\n(Pro / Demo / Public + Onchain Pools)"]
    SOL["Solana JSON-RPC\n(getSlot, getRecentPrioritizationFees,\ngetBalance, getTokenAccountsByOwner)"]
  end

  subgraph Backend["Zero-Dependency Node.js 22 Backend (lib/)"]
    CGC["lib/coingecko.mjs\n60s TTL Cache + Coalescing\n+ Deterministic Fallback\n+ In-Memory Key Tester"]
    SOLC["lib/solana.mjs\np50/p75/p95 Fee Engine\n+ SPL Wallet Valuator"]
    EXEC["lib/execution.mjs\nConvex KKT Split Solver\n(Raydium, Orca, Meteora, PumpSwap)"]
    PORT["lib/portfolio.mjs\nPaper Ledger + PnL\n+ Scorecard + CSV/JSON"]
    SRV["lib/server.mjs\nREST API + Static UI"]
  end

  subgraph UI["Vanilla ES2022 Institutional Terminal (public/)"]
    DESK["Market Desk & Pool Comparator"]
    CURVE["Interactive SVG Slippage Curve"]
    PAPER["Paper Order Ticket & Blotter"]
    KEY["In-Memory API Key Drawer"]
  end

  CG --> CGC
  SOL --> SOLC
  CGC --> EXEC
  SOLC --> EXEC
  EXEC --> PORT
  CGC --> SRV
  SOLC --> SRV
  EXEC --> SRV
  PORT --> SRV
  SRV --> DESK
  SRV --> CURVE
  SRV --> PAPER
  SRV --> KEY
```

---

## How CoinGecko API is Used

All CoinGecko integration lives in [`lib/coingecko.mjs`](lib/coingecko.mjs) with explicit **`Powered by CoinGecko API`** attribution in the top bar, SVG slippage chart, API payloads, and footer:

1. **Multi-Tier Authentication (Pro / Demo / Public)**:
   - **Pro / Analyst API**: sends `x-cg-pro-api-key` to `https://pro-api.coingecko.com/api/v3/...` (including `/onchain/networks/solana/trending_pools`).
   - **Demo API (`CG-...`)**: sends `x-cg-demo-api-key` to `https://api.coingecko.com/api/v3/...`.
   - **Public API**: zero-config unauthenticated calls to `https://api.coingecko.com/api/v3/...` + GeckoTerminal onchain Solana trending pools (`https://api.geckoterminal.com/api/v2/networks/solana/trending_pools`).
2. **Endpoints Consumed**:
   - `GET /api/v3/coins/markets?vs_currency=usd&category=solana-ecosystem&order=volume_desc&per_page=50&price_change_percentage=1h,24h` — powers spot prices, 1h/24h returns, market caps, and 24h volumes for Solana ecosystem & long-tail tokens.
   - `GET /api/v3/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true` — converts Solana priority fees (lamports → SOL → USD) and native SOL wallet balances into real-time USD.
   - `GET /networks/solana/trending_pools` — enriches Raydium, Orca, Meteora, and PumpSwap pool liquidity reserves and 24h DEX volumes when matched onchain.
   - `GET /api/v3/ping` — validates user-provided API keys in the in-memory API Key drawer (`POST /api/test-coingecko-key`).
3. **Production Resilience & Security**:
   - **60-second TTL cache** + **inflight request coalescing** deduplicates concurrent requests and stays well within rate limits.
   - **Deterministic Solana long-tail fallback snapshot** guarantees judges can evaluate every feature offline or under public API rate limits with zero errors.
   - **In-Memory API Key Drawer**: tests and activates Demo/Pro keys strictly in Node.js server RAM — never written to disk, cookies, or `localStorage`.

---

## How Solana is Used

All Solana integration lives in [`lib/solana.mjs`](lib/solana.mjs) and [`lib/execution.mjs`](lib/execution.mjs):

1. **Real Solana JSON-RPC Client (`SOLANA_RPC_URL`, defaults to `https://api.mainnet-beta.solana.com`)**:
   - `getSlot` (`commitment: "confirmed"`) — live mainnet slot telemetry in the top bar.
   - `getRecentPrioritizationFees` queried against active writable Solana DEX pool state accounts (Raydium SOL/USDC `58oQChx4...`, Orca Whirlpool SOL/USDC `Czfq3xZZ...`, Meteora DLMM SOL/USDC `BGm1tav5...`) — computes live `p50` (Standard), `p75` (Fast), and `p95` (Turbo) priority fee tiers in `µL/CU`, then converts **Single-DEX swaps (200,000 CU)** and **Split-Route swaps (340,000 CU)** plus the 5,000-lamport base signature fee into exact **SOL and USD** using CoinGecko's SOL/USD price.
   - `getBalance` + `getTokenAccountsByOwner` (`TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`, `jsonParsed`) — inspects any pasted base58 Solana public key or connected **Phantom / Solflare** browser wallet (`window.solana`) and values all recognized SPL holdings in USD via CoinGecko spot prices.
2. **Solana Cross-DEX Execution Modeling (`lib/execution.mjs`)**:
   - Models concentrated liquidity (Meteora DLMM, Orca Whirlpool, Raydium CLMM) and constant-product pools (Raydium AMM v4, PumpSwap CP-AMM) using virtual-reserve depth $R_i = \frac{L_i}{2} \cdot c_i$.
   - Solves exact KKT optimality for convex execution cost $C_i(q_i) = q_i \left(f_i + \frac{q_i}{R_i + q_i}\right)$ via closed-form inverse marginal cost $q_i(\lambda) = R_i\left(\frac{1}{\sqrt{1-(\lambda - f_i)}} - 1\right)$.
   - Compares gross slippage savings against net all-in savings after Solana priority fee overhead (340k CU vs. 200k CU).

---

## Quick Start

### Prerequisites
- **Node.js 22+** (zero external npm packages required — no `npm install` needed!)
- Or **Docker**

### 1. Run Locally
```bash
git clone git@github.com:joyy28879-netizen/solspread-trading.git
cd solspread-trading

# Optional: copy env template (works immediately without any API key)
cp .env.example .env

# Start the server (default http://127.0.0.1:3190)
npm start
```

Open `http://127.0.0.1:3190` in your browser.

### 2. Run with Docker
```bash
docker build -t solspread-desk .
docker run --rm -p 3190:3190 --env-file .env.example solspread-desk
```

### 3. Run Automated Tests
```bash
npm test
# Runs: node --test tests/solspread.test.mjs (12 tests, 0 external deps)
```

---

## Configuration (`.env.example`)

Never commit secrets or real `.env` files. All configuration is optional:

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3190` | HTTP port |
| `HOST` | `127.0.0.1` | Bind host (`0.0.0.0` in Docker) |
| `COINGECKO_API_KEY` | *(blank)* | Optional CoinGecko Demo (`CG-...`) or Pro/Analyst key |
| `COINGECKO_API_TIER` | `auto` | `auto`, `demo`, `pro`, or `public` |
| `COINGECKO_CACHE_TTL_MS` | `60000` | Cache TTL in milliseconds |
| `SOLANA_RPC_URL` | `https://api.mainnet-beta.solana.com` | Solana JSON-RPC endpoint |
| `SOLANA_CACHE_TTL_MS` | `15000` | Solana RPC telemetry cache TTL |
| `OFFLINE_SNAPSHOT_MODE` | `false` | Set `true` to force deterministic offline mode |

---

## REST API Endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/health` | Service health, CoinGecko tier/cache stats, Solana RPC URL |
| `GET` | `/api/overview` | Combined SOL price, long-tail markets with $25k split alpha, Solana priority fees, and paper portfolio |
| `GET` | `/api/quote?symbol=DRIFT&notional=15000&side=buy&feeTier=fast` | Cross-DEX quote, optimal KKT split legs, and slippage curve points |
| `GET` | `/api/solana/wallet?pubkey=<BASE58>` | Live Solana SOL + SPL token accounts valued via CoinGecko prices |
| `POST` | `/api/paper/order` | Execute simulated `buy`/`sell` (`$100`–`$50,000`, `split` or `single`) |
| `GET` | `/api/portfolio` | Marked-to-market positions, realized/unrealized PnL, and execution scorecard |
| `GET` | `/api/portfolio/export?format=csv\|json` | Download trade blotter as CSV or JSON |
| `POST` | `/api/portfolio/reset` | Reset paper portfolio to `$100,000` USDC |
| `POST` | `/api/test-coingecko-key` | Test and optionally activate a CoinGecko Demo/Pro key in-memory only |

---

## Demo Video

A 43-second 1280×720 H.264 walkthrough video is included at [`demo.mp4`](demo.mp4).

## License

MIT
