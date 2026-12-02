/**
 * SolSpread Desk — Zero-Dependency Node.js 22 HTTP Server
 * Serves the institutional trading UI and REST APIs backed by CoinGecko API + Solana JSON-RPC.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CoinGeckoClient, COINGECKO_ATTRIBUTION } from './coingecko.mjs';
import { SolanaRpcClient } from './solana.mjs';
import { buildExecutionQuote, buildSlippageCurve } from './execution.mjs';
import { PaperPortfolio } from './portfolio.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function loadDotEnvIfPresent(envPath = path.join(ROOT_DIR, '.env')) {
  try {
    if (!fs.existsSync(envPath)) return;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore optional .env read errors
  }
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = 64 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error('Request body too large');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('Invalid JSON payload');
    err.status = 400;
    throw err;
  }
}

export function createSolSpreadServer(options = {}) {
  const coingecko = options.coingecko || new CoinGeckoClient(options.coingeckoOptions);
  const solana = options.solana || new SolanaRpcClient(options.solanaOptions);
  const portfolio = options.portfolio || new PaperPortfolio(options.portfolioOptions);
  const seedDemoTrades = options.seedDemoTrades ?? true;
  let seeded = false;

  async function ensureSeeded(tokens, solanaTelemetry) {
    if (seedDemoTrades && !seeded) {
      seeded = true;
      portfolio.seedSampleTrades(tokens, solanaTelemetry);
    }
  }

  function enrichMarketTokens(tokens, solanaTelemetry) {
    return tokens.map((token) => {
      const refQuote = buildExecutionQuote({
        token,
        notionalUsd: 25_000,
        side: 'buy',
        priorityFees: solanaTelemetry,
        feeTier: 'fast',
      });
      return {
        ...token,
        totalLiquidityUsd: refQuote.totalLiquidityUsd,
        bestDex25k: refQuote.bestSingle.dex,
        bestSingle25kBps: refQuote.bestSingle.allInBps,
        splitRoute25kBps: refQuote.splitRoute.allInBps,
        savings25kBps: refQuote.comparison.netSavingsBps,
        savings25kUsd: refQuote.comparison.netSavingsUsd,
        spreadWide25kBps: refQuote.comparison.singleVsWorstSpreadBps,
      };
    });
  }

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = reqUrl.pathname;

    try {
      // --- API Routes ---
      if (pathname === '/api/health' && req.method === 'GET') {
        return sendJson(res, 200, {
          ok: true,
          service: 'solspread-desk',
          version: '1.0.0',
          nodeVersion: process.version,
          uptimeSec: Math.round(process.uptime()),
          coingecko: coingecko.getStatus(),
          solanaRpcUrl: solana.rpcUrl,
          attribution: COINGECKO_ATTRIBUTION,
        });
      }

      if (pathname === '/api/overview' && req.method === 'GET') {
        const [solPrice, markets] = await Promise.all([
          coingecko.getSolPrice(),
          coingecko.getSolanaMarkets(),
        ]);
        const solanaTelemetry = await solana.getNetworkTelemetry(solPrice.priceUsd);
        await ensureSeeded(markets.tokens, solanaTelemetry);

        const enrichedTokens = enrichMarketTokens(markets.tokens, solanaTelemetry);
        const portfolioSnap = portfolio.getSnapshot(markets.tokens);

        return sendJson(res, 200, {
          solPrice,
          markets: {
            ...markets,
            tokens: enrichedTokens,
          },
          solana: solanaTelemetry,
          portfolio: portfolioSnap,
          coingeckoStatus: coingecko.getStatus(),
          attribution: COINGECKO_ATTRIBUTION,
        });
      }

      if (pathname === '/api/quote' && req.method === 'GET') {
        const symbol = String(reqUrl.searchParams.get('symbol') || 'DRIFT').toUpperCase();
        const notionalUsd = Number(reqUrl.searchParams.get('notional') || 15_000);
        const side = String(reqUrl.searchParams.get('side') || 'buy').toLowerCase();
        const feeTier = String(reqUrl.searchParams.get('feeTier') || 'fast').toLowerCase();

        const [solPrice, markets] = await Promise.all([
          coingecko.getSolPrice(),
          coingecko.getSolanaMarkets(),
        ]);
        const solanaTelemetry = await solana.getNetworkTelemetry(solPrice.priceUsd);
        const token = markets.tokens.find((t) => t.symbol.toUpperCase() === symbol) || markets.tokens[0];

        const quote = buildExecutionQuote({
          token,
          notionalUsd,
          side,
          priorityFees: solanaTelemetry,
          feeTier,
        });
        const curve = buildSlippageCurve({
          token,
          side,
          priorityFees: solanaTelemetry,
          feeTier,
        });

        return sendJson(res, 200, {
          quote,
          curve,
          solPriceUsd: solPrice.priceUsd,
          solana: solanaTelemetry,
          attribution: COINGECKO_ATTRIBUTION,
        });
      }

      if (pathname === '/api/solana/wallet' && req.method === 'GET') {
        const pubkey = reqUrl.searchParams.get('pubkey') || '';
        const [solPrice, markets] = await Promise.all([
          coingecko.getSolPrice(),
          coingecko.getSolanaMarkets(),
        ]);
        const wallet = await solana.inspectWallet(pubkey, markets.tokens, solPrice.priceUsd);
        return sendJson(res, 200, {
          wallet,
          solPriceUsd: solPrice.priceUsd,
          attribution: COINGECKO_ATTRIBUTION,
        });
      }

      if (pathname === '/api/portfolio' && req.method === 'GET') {
        const [solPrice, markets] = await Promise.all([
          coingecko.getSolPrice(),
          coingecko.getSolanaMarkets(),
        ]);
        const solanaTelemetry = await solana.getNetworkTelemetry(solPrice.priceUsd);
        await ensureSeeded(markets.tokens, solanaTelemetry);
        return sendJson(res, 200, {
          portfolio: portfolio.getSnapshot(markets.tokens),
          attribution: COINGECKO_ATTRIBUTION,
        });
      }

      if (pathname === '/api/paper/order' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const symbol = String(body.symbol || '').toUpperCase();
        const [solPrice, markets] = await Promise.all([
          coingecko.getSolPrice(),
          coingecko.getSolanaMarkets(),
        ]);
        const solanaTelemetry = await solana.getNetworkTelemetry(solPrice.priceUsd);
        await ensureSeeded(markets.tokens, solanaTelemetry);

        const token = markets.tokens.find((t) => t.symbol.toUpperCase() === symbol);
        if (!token) {
          return sendJson(res, 404, { error: `Unknown Solana token symbol: ${symbol}` });
        }

        const result = portfolio.executeOrder({
          token,
          side: body.side,
          notionalUsd: body.notionalUsd,
          routeMode: body.routeMode || 'split',
          priorityFees: solanaTelemetry,
          feeTier: body.feeTier || 'fast',
        });

        return sendJson(res, 201, {
          trade: result.trade,
          quote: result.quote,
          portfolio: portfolio.getSnapshot(markets.tokens),
        });
      }

      if (pathname === '/api/portfolio/reset' && req.method === 'POST') {
        portfolio.reset();
        seeded = true; // Do not auto-reseed after explicit user reset
        const markets = await coingecko.getSolanaMarkets();
        return sendJson(res, 200, {
          ok: true,
          portfolio: portfolio.getSnapshot(markets.tokens),
        });
      }

      if (pathname === '/api/portfolio/export' && req.method === 'GET') {
        const format = String(reqUrl.searchParams.get('format') || 'csv').toLowerCase();
        const markets = await coingecko.getSolanaMarkets();
        const snap = portfolio.getSnapshot(markets.tokens);

        if (format === 'json') {
          res.writeHead(200, {
            'content-type': 'application/json; charset=utf-8',
            'content-disposition': 'attachment; filename="solspread-blotter.json"',
            'cache-control': 'no-store',
          });
          res.end(JSON.stringify({ exportedAt: new Date().toISOString(), attribution: COINGECKO_ATTRIBUTION, ...snap }, null, 2));
          return;
        }

        const csv = portfolio.exportBlotterCsv();
        res.writeHead(200, {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': 'attachment; filename="solspread-blotter.csv"',
          'cache-control': 'no-store',
        });
        res.end(csv);
        return;
      }

      if (pathname === '/api/test-coingecko-key' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = await coingecko.testAndApplyApiKey({
          apiKey: body.apiKey,
          tier: body.tier || 'auto',
          apply: Boolean(body.apply),
        });
        return sendJson(res, result.ok ? 200 : 400, {
          ...result,
          coingeckoStatus: coingecko.getStatus(),
        });
      }

      if (pathname.startsWith('/api/')) {
        return sendJson(res, 404, { error: `API route not found: ${req.method} ${pathname}` });
      }

      // --- Static File Serving ---
      const safePath = pathname === '/' ? '/index.html' : pathname;
      const resolved = path.resolve(PUBLIC_DIR, `.${safePath}`);
      if (!resolved.startsWith(PUBLIC_DIR) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('404 Not Found');
        return;
      }

      const ext = path.extname(resolved).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      const content = fs.readFileSync(resolved);
      res.writeHead(200, {
        'content-type': mime,
        'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
      });
      res.end(content);
    } catch (err) {
      const status = Number(err.status) || 500;
      sendJson(res, status, { error: err.message || 'Internal Server Error' });
    }
  });

  return { server, coingecko, solana, portfolio };
}

// Start directly when executed as main entry point
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  loadDotEnvIfPresent();
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 3190);
  const { server } = createSolSpreadServer();

  server.listen(port, host, () => {
    console.log(`[SolSpread Desk] Listening on http://${host}:${port}`);
    console.log(`[SolSpread Desk] Powered by CoinGecko API (https://www.coingecko.com/en/api) + Solana JSON-RPC`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
