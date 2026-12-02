/**
 * SolSpread Desk Frontend (Vanilla ES2022, zero dependencies)
 */

const DEX_COLORS = {
  Meteora: '#14f195',
  Raydium: '#38bdf8',
  Orca: '#f59e0b',
  PumpSwap: '#9945ff',
};

// Public Solana Foundation / Squads-style mainnet reference wallet for one-click inspection
const SAMPLE_SOLANA_PUBKEY = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';

const state = {
  activeTab: 'desk',
  overview: null,
  selectedSymbol: 'DRIFT',
  tierFilter: 'all',
  searchQuery: '',
  // Slippage Lab state
  slipSide: 'buy',
  slipNotional: 15000,
  slipFeeTier: 'fast',
  currentQuoteData: null,
  // Paper Desk state
  paperSide: 'buy',
  paperMode: 'split',
  paperNotional: 10000,
  paperQuoteData: null,
  connectedWallet: null,
};

// Formatting helpers
function fmtUsd(v, digits = 2) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '$—';
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  return `${sign}$${abs.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

function fmtPrice(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '$—';
  if (n >= 100) return `$${n.toFixed(2)}`;
  if (n >= 1) return `$${n.toFixed(3)}`;
  if (n >= 0.01) return `$${n.toFixed(4)}`;
  if (n >= 0.0001) return `$${n.toFixed(5)}`;
  return `$${n.toFixed(7)}`;
}

function fmtPct(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
}

function fmtCompactUsd(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '$—';
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(0)}k`;
  return `$${n.toFixed(0)}`;
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function apiGet(url) {
  const res = await fetch(url);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function apiPost(url, payload) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
  return data;
}

// --- Tab Navigation ---
function switchTab(tab) {
  if (!['desk', 'slippage', 'paper'].includes(tab)) tab = 'desk';
  state.activeTab = tab;
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `panel-${tab}`);
  });

  const url = new URL(window.location.href);
  url.searchParams.set('tab', tab);
  window.history.replaceState({}, '', url);

  if (tab === 'slippage') refreshSlippageView();
  if (tab === 'paper') refreshPaperQuote();
}

function fmtMicroLamports(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}k`;
  return `${Math.round(n)}`;
}

// --- Render Top Bar & KPIs ---
function renderHeaderAndKpis() {
  const ov = state.overview;
  if (!ov) return;

  const cgPill = document.getElementById('cg-status-pill');
  const cgText = document.getElementById('cg-status-text');
  const isLiveCg = String(ov.markets.source || '').startsWith('coingecko_');
  cgPill.querySelector('.dot').className = `dot ${isLiveCg ? 'dot-green' : 'dot-amber'}`;
  cgText.textContent = isLiveCg
    ? `CG ${ov.coingeckoStatus.tier.toUpperCase()} Live`
    : 'CG Snapshot';

  const solText = document.getElementById('sol-status-text');
  solText.textContent = `Slot ${Number(ov.solana.slot).toLocaleString()}`;
  document.getElementById('footer-rpc-label').textContent =
    `Solana JSON-RPC: ${ov.solana.cluster} (${ov.solana.source === 'solana_mainnet_rpc' ? 'live' : 'fallback'})`;

  // KPI 1: SOL / USD
  document.getElementById('kpi-sol-price').textContent = fmtPrice(ov.solPrice.priceUsd);
  const solCh = document.getElementById('kpi-sol-change');
  solCh.textContent = fmtPct(ov.solPrice.change24hPct);
  solCh.className = `kpi-delta mono ${ov.solPrice.change24hPct >= 0 ? 'accent-green' : 'accent-red'}`;

  // KPI 2: Solana Priority Fees
  const t = ov.solana.tiers;
  document.getElementById('kpi-fee-tiers').textContent =
    `${fmtMicroLamports(t.standard.microLamportsPerCU)} / ${fmtMicroLamports(t.fast.microLamportsPerCU)} / ${fmtMicroLamports(t.turbo.microLamportsPerCU)} µL`;
  document.getElementById('kpi-fee-usd').textContent =
    `p75: $${t.fast.singleSwap.usd.toFixed(4)}`;

  // KPI 3: Best $25k Split Alpha
  const bestAlphaTok = [...ov.markets.tokens].sort((a, b) => b.savings25kBps - a.savings25kBps)[0];
  if (bestAlphaTok) {
    document.getElementById('kpi-top-alpha').textContent =
      `${bestAlphaTok.symbol} +${bestAlphaTok.savings25kBps.toFixed(1)} bps`;
    document.getElementById('kpi-top-alpha-usd').textContent =
      `Saves $${bestAlphaTok.savings25kUsd.toFixed(2)} / $25k`;
  }

  // KPI 4: Paper Desk Equity
  const pf = ov.portfolio;
  document.getElementById('kpi-equity').textContent = fmtUsd(pf.totalEquityUsd);
  const pnlEl = document.getElementById('kpi-equity-pnl');
  pnlEl.textContent = `${pf.totalPnlUsd >= 0 ? '+' : ''}${fmtUsd(pf.totalPnlUsd)} (${fmtPct(pf.totalPnlPct)})`;
  pnlEl.className = `kpi-delta mono ${pf.totalPnlUsd >= 0 ? 'accent-green' : 'accent-red'}`;
}

// --- Render Market Table (Tab 1) ---
function renderMarketTable() {
  const ov = state.overview;
  if (!ov) return;

  const q = state.searchQuery.trim().toLowerCase();
  const filtered = ov.markets.tokens.filter((t) => {
    if (state.tierFilter !== 'all' && t.tier !== state.tierFilter) return false;
    if (q) {
      const hay = `${t.symbol} ${t.name} ${t.category}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const tbody = document.getElementById('market-tbody');
  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">No matching Solana tokens.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered
    .map((t) => {
      const isSelected = t.symbol === state.selectedSymbol;
      const chCls = t.change24hPct >= 0 ? 'accent-green' : 'accent-red';
      const tierBadge = t.tier === 'Long-Tail'
        ? '<span class="badge-tier badge-lt">Long-Tail</span>'
        : '<span class="badge-tier badge-mc">Mid-Cap</span>';
      return `
        <tr data-symbol="${esc(t.symbol)}" class="${isSelected ? 'selected' : ''}">
          <td>
            <div class="tok-cell">
              <div>
                <span class="tok-sym">${esc(t.symbol)}</span> ${tierBadge}
                <div class="tok-cat">${esc(t.name)} · ${esc(t.category)}</div>
              </div>
            </div>
          </td>
          <td class="num mono">${fmtPrice(t.priceUsd)}</td>
          <td class="num mono ${chCls}">${fmtPct(t.change24hPct)}</td>
          <td class="num mono">${fmtCompactUsd(t.totalLiquidityUsd)}</td>
          <td class="mono"><span class="accent-amber">${t.bestSingle25kBps.toFixed(1)} bps</span> <span class="tok-cat">(${esc(t.bestDex25k)})</span></td>
          <td class="num mono accent-green">${t.splitRoute25kBps.toFixed(1)} bps</td>
          <td class="num mono accent-green">+${t.savings25kBps.toFixed(1)} bps <span class="tok-cat">($${t.savings25kUsd.toFixed(0)})</span></td>
        </tr>
      `;
    })
    .join('');

  tbody.querySelectorAll('tr[data-symbol]').forEach((row) => {
    row.addEventListener('click', () => {
      selectToken(row.dataset.symbol);
    });
  });
}

// --- Render Cross-DEX Pool Comparator & Priority Fee Matrix (Tab 1 Right) ---
function renderPoolComparator(quoteData) {
  if (!quoteData || !quoteData.quote) return;
  const q = quoteData.quote;
  document.getElementById('comp-title').textContent = `${q.symbol} Cross-DEX Pool Comparator`;
  document.getElementById('comp-sub').textContent =
    `${fmtCompactUsd(q.notionalUsd)} ${q.side.toUpperCase()} execution · Mid ${fmtPrice(q.midPriceUsd)}`;

  const list = document.getElementById('comp-pools');
  list.innerHTML = q.venues
    .map((v, idx) => {
      const color = DEX_COLORS[v.dex] || '#38bdf8';
      return `
        <div class="pool-row ${idx === 0 ? 'best' : ''}">
          <div class="pool-top">
            <div>
              <span class="pool-dex" style="color:${color}">${esc(v.dex)}</span>
              <span class="pool-type">${esc(v.poolType)}</span>
              ${idx === 0 ? '<span class="badge-tier badge-mc" style="margin-left:4px">Best Single</span>' : ''}
            </div>
            <span class="mono ${idx === 0 ? 'accent-green' : ''}"><strong>${v.totalSlippageBps.toFixed(1)} bps</strong></span>
          </div>
          <div class="pool-meta mono">
            <span>Liq: ${fmtCompactUsd(v.liquidityUsd)} (${v.concentration.toFixed(1)}x eff.)</span>
            <span>Fee ${v.feeBps} + Impact ${v.impactBps.toFixed(1)} bps</span>
          </div>
        </div>
      `;
    })
    .join('');

  const summary = document.getElementById('comp-summary');
  summary.innerHTML = `
    <span><strong>Optimal Split (${q.splitRoute.venuesUsed} DEXs):</strong> ${q.splitRoute.allInBps.toFixed(1)} bps all-in</span>
    <span class="mono accent-green"><strong>Saves +${q.comparison.netSavingsBps.toFixed(1)} bps ($${q.comparison.netSavingsUsd.toFixed(2)})</strong></span>
  `;
}

function renderPriorityFeeMatrix() {
  const sol = state.overview?.solana;
  if (!sol) return;
  const el = document.getElementById('fee-matrix');
  if (!el) return;
  const tiers = [sol.tiers.standard, sol.tiers.fast, sol.tiers.turbo];
  el.innerHTML = tiers
    .map(
      (t) => `
      <div class="fee-box">
        <div class="fee-box-title">${esc(t.label)}</div>
        <div class="fee-box-val mono">${t.microLamportsPerCU.toLocaleString()} µL/CU</div>
        <div class="fee-box-sub mono">1-DEX: $${t.singleSwap.usd.toFixed(4)}</div>
        <div class="fee-box-sub mono">Split: $${t.splitSwap.usd.toFixed(4)}</div>
      </div>
    `
    )
    .join('');
}

// --- Render Interactive SVG Slippage Curve (Tab 2) ---
function renderSlippageLab(quoteData) {
  if (!quoteData) return;
  const { quote, curve } = quoteData;

  document.getElementById('chart-title').textContent =
    `${quote.symbol} Slippage vs. Trade Size Curve (${quote.side.toUpperCase()})`;
  document.getElementById('route-savings-pill').textContent =
    `Save +${quote.comparison.netSavingsBps.toFixed(1)} bps ($${quote.comparison.netSavingsUsd.toFixed(2)})`;
  document.getElementById('route-rec-sub').textContent =
    quote.comparison.recommendedMode === 'split'
      ? `Recommended: Split across ${quote.splitRoute.venuesUsed} Solana DEXs`
      : `Recommended: Single-DEX (${quote.bestSingle.dex}) — priority fee outweighs split gain`;

  // Stacked Allocation Bar
  const bar = document.getElementById('alloc-bar');
  bar.innerHTML = quote.splitRoute.legs
    .map(
      (leg) =>
        `<div class="alloc-seg" style="width:${leg.sharePct}%;background:${DEX_COLORS[leg.dex] || '#38bdf8'}" title="${esc(leg.dex)} ${leg.sharePct}%"></div>`
    )
    .join('');

  // Leg Rows
  const legsEl = document.getElementById('alloc-legs');
  legsEl.innerHTML = quote.splitRoute.legs
    .map(
      (leg) => `
      <div class="alloc-leg-row">
        <span><strong style="color:${DEX_COLORS[leg.dex] || '#fff'}">${esc(leg.dex)}</strong> <span class="tok-cat">${esc(leg.poolType)}</span></span>
        <span class="mono">${leg.sharePct.toFixed(1)}% · ${fmtUsd(leg.allocationUsd, 0)}</span>
        <span class="mono accent-green">${leg.totalSlippageBps.toFixed(1)} bps</span>
      </div>
    `
    )
    .join('');

  // Cost Breakdown
  const cb = document.getElementById('cost-breakdown');
  cb.innerHTML = `
    <div class="cb-item">
      <span>Best Single (${esc(quote.bestSingle.dex)}) All-In</span>
      <strong class="mono accent-amber">${quote.bestSingle.allInBps.toFixed(1)} bps ($${quote.bestSingle.allInCostUsd.toFixed(2)})</strong>
    </div>
    <div class="cb-item">
      <span>Optimal Split All-In</span>
      <strong class="mono accent-green">${quote.splitRoute.allInBps.toFixed(1)} bps ($${quote.splitRoute.allInCostUsd.toFixed(2)})</strong>
    </div>
    <div class="cb-item">
      <span>SOL Priority Fee (200k vs 340k CU)</span>
      <strong class="mono">$${quote.bestSingle.priorityFeeUsd.toFixed(4)} vs $${quote.splitRoute.priorityFeeUsd.toFixed(4)}</strong>
    </div>
    <div class="cb-item">
      <span>Effective Split Fill Price</span>
      <strong class="mono">${fmtPrice(quote.splitRoute.effectivePriceUsd)}</strong>
    </div>
  `;

  // Venue comparison table
  const vBody = document.getElementById('slip-venue-tbody');
  vBody.innerHTML =
    quote.venues
      .map(
        (v) => `
        <tr>
          <td><strong style="color:${DEX_COLORS[v.dex] || '#fff'}">${esc(v.dex)}</strong> <span class="tok-cat">${esc(v.poolType)}</span></td>
          <td class="num mono">${fmtCompactUsd(v.liquidityUsd)}</td>
          <td class="num mono">${v.feeBps} bps</td>
          <td class="num mono">${v.impactBps.toFixed(1)} bps</td>
          <td class="num mono">${v.totalSlippageBps.toFixed(1)} bps</td>
        </tr>
      `
      )
      .join('') +
    `<tr class="selected">
      <td><strong class="accent-green">SolSpread Split</strong> <span class="tok-cat">${quote.splitRoute.venuesUsed} venues</span></td>
      <td class="num mono">${fmtCompactUsd(quote.totalLiquidityUsd)}</td>
      <td class="num mono">${quote.splitRoute.avgFeeBps.toFixed(1)} bps</td>
      <td class="num mono">${quote.splitRoute.avgImpactBps.toFixed(1)} bps</td>
      <td class="num mono accent-green"><strong>${quote.splitRoute.allInBps.toFixed(1)} bps</strong></td>
    </tr>`;

  // Render SVG Curve
  renderSlippageSvg(curve.points, quote.notionalUsd, quote.symbol);
}

function renderSlippageSvg(points, selectedNotional, symbol) {
  const wrap = document.getElementById('slippage-svg-wrap');
  const W = 740;
  const H = 370;
  const pad = { top: 24, right: 28, bottom: 52, left: 56 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const maxX = Math.max(...points.map((p) => p.notionalUsd), 50000);
  const rawMaxY = Math.max(...points.map((p) => Math.max(p.medianVenueBps, p.bestSingleBps)), 100);
  const maxY = Math.ceil((rawMaxY * 1.15) / 50) * 50;

  const xScale = (val) => pad.left + (val / maxX) * plotW;
  const yScale = (val) => pad.top + plotH - (val / maxY) * plotH;

  const pathFor = (key) =>
    points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xScale(p.notionalUsd).toFixed(1)} ${yScale(p[key]).toFixed(1)}`)
      .join(' ');

  // Shaded alpha area between Best Single DEX and Optimal Split Route
  const upperPath = points.map((p) => `${xScale(p.notionalUsd).toFixed(1)},${yScale(p.bestSingleBps).toFixed(1)}`).join(' ');
  const lowerPath = [...points]
    .reverse()
    .map((p) => `${xScale(p.notionalUsd).toFixed(1)},${yScale(p.splitRouteBps).toFixed(1)}`)
    .join(' ');

  // Grid lines
  const yTicks = 5;
  let gridHtml = '';
  for (let i = 0; i <= yTicks; i++) {
    const val = (maxY / yTicks) * i;
    const y = yScale(val);
    gridHtml += `
      <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="#1a263b" stroke-width="1"/>
      <text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#7f93b0" font-size="11" font-family="ui-monospace, monospace">${Math.round(val)}</text>
    `;
  }

  const xTicks = [0, 10000, 20000, 30000, 40000, 50000];
  for (const val of xTicks) {
    const x = xScale(val);
    gridHtml += `
      <line x1="${x.toFixed(1)}" y1="${pad.top}" x2="${x.toFixed(1)}" y2="${pad.top + plotH}" stroke="#142033" stroke-width="1"/>
      <text x="${x.toFixed(1)}" y="${pad.top + plotH + 18}" text-anchor="middle" fill="#7f93b0" font-size="11" font-family="ui-monospace, monospace">$${val === 0 ? '0' : `${val / 1000}k`}</text>
    `;
  }

  // Highlight nearest point to selectedNotional
  const nearest = points.reduce((best, p) =>
    Math.abs(p.notionalUsd - selectedNotional) < Math.abs(best.notionalUsd - selectedNotional) ? p : best
  );
  const selX = xScale(nearest.notionalUsd);
  const selYSingle = yScale(nearest.bestSingleBps);
  const selYSplit = yScale(nearest.splitRouteBps);

  const tooltipX = selX > W - 230 ? selX - 205 : selX + 12;
  const tooltipY = Math.max(pad.top + 8, Math.min(selYSplit - 20, pad.top + plotH - 86));

  const interactiveDots = points
    .map(
      (p) => `
      <circle cx="${xScale(p.notionalUsd).toFixed(1)}" cy="${yScale(p.splitRouteBps).toFixed(1)}" r="4"
        fill="#14f195" stroke="#070b12" stroke-width="1.5" class="curve-pt" data-size="${p.notionalUsd}" style="cursor:pointer">
        <title>${esc(symbol)} $${p.notionalUsd.toLocaleString()}: Split ${p.splitRouteBps.toFixed(1)} bps vs Single ${p.bestSingleBps.toFixed(1)} bps (Saves $${p.savingsUsd.toFixed(2)})</title>
      </circle>
      <circle cx="${xScale(p.notionalUsd).toFixed(1)}" cy="${yScale(p.bestSingleBps).toFixed(1)}" r="3.2"
        fill="#f59e0b" stroke="#070b12" stroke-width="1.2" class="curve-pt" data-size="${p.notionalUsd}" style="cursor:pointer"/>
    `
    )
    .join('');

  wrap.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Slippage vs Trade Size Curve">
      <defs>
        <linearGradient id="alphaFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#14f195" stop-opacity="0.24"/>
          <stop offset="100%" stop-color="#14f195" stop-opacity="0.03"/>
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="${W}" height="${H}" rx="8" fill="#09101c"/>
      ${gridHtml}
      <text x="15" y="${pad.top + plotH / 2}" transform="rotate(-90 15 ${pad.top + plotH / 2})" text-anchor="middle" fill="#8ea1be" font-size="11">All-In Slippage (bps)</text>
      <text x="${pad.left + plotW / 2}" y="${H - 12}" text-anchor="middle" fill="#8ea1be" font-size="11">Trade Size (USD Notional) — Click any point to inspect</text>
      <text x="${W - pad.right}" y="${H - 12}" text-anchor="end" fill="#a3e635" font-size="10.5" font-weight="600">Powered by CoinGecko API</text>

      <!-- Alpha savings area -->
      <polygon points="${upperPath} ${lowerPath}" fill="url(#alphaFill)"/>

      <!-- Lines -->
      <path d="${pathFor('medianVenueBps')}" fill="none" stroke="#f87171" stroke-width="1.7" stroke-dasharray="5 4" opacity="0.85"/>
      <path d="${pathFor('bestSingleBps')}" fill="none" stroke="#f59e0b" stroke-width="2.4"/>
      <path d="${pathFor('splitRouteBps')}" fill="none" stroke="#14f195" stroke-width="2.9"/>

      <!-- Selected Size Marker -->
      <line x1="${selX.toFixed(1)}" y1="${pad.top}" x2="${selX.toFixed(1)}" y2="${pad.top + plotH}" stroke="#38bdf8" stroke-width="1.2" stroke-dasharray="3 3"/>
      ${interactiveDots}

      <!-- Callout Card -->
      <g transform="translate(${tooltipX.toFixed(1)}, ${tooltipY.toFixed(1)})">
        <rect width="194" height="76" rx="7" fill="#0d1728" stroke="#2b3f63" stroke-width="1"/>
        <text x="10" y="18" fill="#ffffff" font-size="11.5" font-weight="700" font-family="ui-monospace, monospace">${esc(symbol)} @ $${nearest.notionalUsd.toLocaleString()}</text>
        <text x="10" y="36" fill="#f59e0b" font-size="11" font-family="ui-monospace, monospace">Best Single: ${nearest.bestSingleBps.toFixed(1)} bps</text>
        <text x="10" y="51" fill="#14f195" font-size="11" font-family="ui-monospace, monospace">Split Route: ${nearest.splitRouteBps.toFixed(1)} bps</text>
        <text x="10" y="67" fill="#38bdf8" font-size="11" font-weight="700" font-family="ui-monospace, monospace">Alpha: +${nearest.savingsBps.toFixed(1)} bps ($${nearest.savingsUsd.toFixed(2)})</text>
      </g>
    </svg>
  `;

  wrap.querySelectorAll('.curve-pt').forEach((pt) => {
    pt.addEventListener('click', () => {
      const sz = Number(pt.dataset.size);
      if (sz >= 500 && sz <= 50000) {
        state.slipNotional = sz;
        document.getElementById('slip-size-slider').value = String(sz);
        document.getElementById('slip-size-label').textContent = fmtUsd(sz, 0);
        refreshSlippageView();
      }
    });
  });
}

// --- Render Paper Execution Desk (Tab 3) ---
function renderPortfolio() {
  const pf = state.overview?.portfolio;
  if (!pf) return;

  document.getElementById('ticket-cash-pill').textContent = `Cash: ${fmtUsd(pf.cashUsd)}`;
  document.getElementById('sc-equity').textContent = fmtUsd(pf.totalEquityUsd);
  const scPnl = document.getElementById('sc-pnl');
  scPnl.textContent = `PnL: ${pf.totalPnlUsd >= 0 ? '+' : ''}${fmtUsd(pf.totalPnlUsd)} (${fmtPct(pf.totalPnlPct)})`;
  scPnl.className = `st-sub mono ${pf.totalPnlUsd >= 0 ? 'accent-green' : 'accent-red'}`;

  document.getElementById('sc-slip').textContent = `${pf.scorecard.weightedAvgSlippageBps.toFixed(1)} bps`;
  document.getElementById('sc-vol').textContent = `Vol: ${fmtUsd(pf.scorecard.totalNotionalUsd, 0)}`;
  document.getElementById('sc-bps-saved').textContent = `+${pf.scorecard.avgBpsSavedVsSingle.toFixed(1)} bps`;
  document.getElementById('sc-splits').textContent =
    `Split trades: ${pf.scorecard.splitTradeCount} / ${pf.scorecard.tradeCount}`;
  document.getElementById('sc-usd-saved').textContent = fmtUsd(pf.scorecard.totalUsdSavedVsSingle);
  document.getElementById('sc-prio').textContent = `SOL Fees: $${pf.scorecard.totalPriorityFeesUsd.toFixed(4)}`;

  // Open Positions
  const posBody = document.getElementById('positions-tbody');
  if (pf.positions.length === 0) {
    posBody.innerHTML = '<tr><td colspan="7" class="empty-cell">No open positions. Execute a BUY ticket on the left.</td></tr>';
  } else {
    posBody.innerHTML = pf.positions
      .map((p) => {
        const cls = p.unrealizedPnlUsd >= 0 ? 'accent-green' : 'accent-red';
        return `
          <tr>
            <td><strong>${esc(p.symbol)}</strong> <span class="tok-cat">${esc(p.name)}</span></td>
            <td class="num mono">${Number(p.qty).toLocaleString('en-US', { maximumFractionDigits: 2 })}</td>
            <td class="num mono">${fmtPrice(p.avgEntryUsd)}</td>
            <td class="num mono">${fmtPrice(p.markPriceUsd)}</td>
            <td class="num mono">${fmtUsd(p.marketValueUsd)}</td>
            <td class="num mono ${cls}">${p.unrealizedPnlUsd >= 0 ? '+' : ''}${fmtUsd(p.unrealizedPnlUsd)} (${fmtPct(p.unrealizedPnlPct)})</td>
            <td class="num">
              <button class="btn btn-xs btn-danger close-pos-btn" data-symbol="${esc(p.symbol)}" data-val="${Math.min(50000, Math.max(100, Math.floor(p.marketValueUsd)))}">Close</button>
            </td>
          </tr>
        `;
      })
      .join('');

    posBody.querySelectorAll('.close-pos-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedSymbol = btn.dataset.symbol;
        state.paperSide = 'sell';
        state.paperNotional = Number(btn.dataset.val);
        syncTokenSelectors();
        document.getElementById('paper-notional-input').value = String(state.paperNotional);
        updatePaperToggleUI();
        refreshPaperQuote();
      });
    });
  }

  // Trade Blotter
  const blotBody = document.getElementById('blotter-tbody');
  if (pf.trades.length === 0) {
    blotBody.innerHTML = '<tr><td colspan="8" class="empty-cell">No paper trades executed yet.</td></tr>';
  } else {
    blotBody.innerHTML = pf.trades
      .map((t) => {
        const dt = new Date(t.timestamp);
        const hhmm = dt.toISOString().slice(11, 19);
        const sideCls = t.side === 'buy' ? 'accent-green' : 'accent-red';
        return `
          <tr>
            <td class="mono tok-cat">${hhmm}Z</td>
            <td class="mono ${sideCls}"><strong>${t.side.toUpperCase()}</strong></td>
            <td><strong>${esc(t.symbol)}</strong></td>
            <td class="tok-cat" title="${esc(t.venues)}">${t.routeMode === 'split' ? 'Split' : 'Single'} · ${esc(t.venues.slice(0, 28))}</td>
            <td class="num mono">${fmtUsd(t.notionalUsd, 0)}</td>
            <td class="num mono">${fmtPrice(t.fillPriceUsd)}</td>
            <td class="num mono">${t.slippageBps.toFixed(1)} bps</td>
            <td class="num mono accent-green">${t.routeMode === 'split' ? `+${t.bpsSavedVsSingle.toFixed(1)} bps ($${t.usdSavedVsSingle.toFixed(2)})` : '—'}</td>
          </tr>
        `;
      })
      .join('');
  }
}

function renderPaperQuotePreview(quoteData) {
  if (!quoteData?.quote) return;
  const q = quoteData.quote;
  const chosen = state.paperMode === 'split' ? q.splitRoute : q.bestSingle;

  document.getElementById('qp-mid').textContent = fmtPrice(q.midPriceUsd);
  document.getElementById('qp-fill').textContent = fmtPrice(chosen.effectivePriceUsd);
  document.getElementById('qp-slip').textContent = `${chosen.totalSlippageBps.toFixed(1)} bps ($${(chosen.totalCostUsd ?? chosen.slippageCostUsd).toFixed(2)})`;
  document.getElementById('qp-prio').textContent = `$${chosen.priorityFeeUsd.toFixed(4)} (${chosen.priorityFeeBps.toFixed(3)} bps)`;
  document.getElementById('qp-save').textContent = state.paperMode === 'split'
    ? `+${q.comparison.netSavingsBps.toFixed(1)} bps ($${q.comparison.netSavingsUsd.toFixed(2)})`
    : 'Switch to Split Route to save';
  document.getElementById('qp-route').textContent = state.paperMode === 'split'
    ? `Route: ${chosen.legs.map((l) => `${l.dex} ${l.sharePct}%`).join(' + ')}`
    : `Route: ${chosen.dex} 100%`;

  const btn = document.getElementById('paper-submit-btn');
  btn.textContent = `Execute Simulated ${state.paperSide.toUpperCase()} (${fmtUsd(state.paperNotional, 0)} ${q.symbol})`;
}

// --- Data Loaders ---
function syncTokenSelectors() {
  const tokens = state.overview?.markets?.tokens || [];
  const optionsHtml = tokens
    .map((t) => `<option value="${esc(t.symbol)}">${esc(t.symbol)} — ${esc(t.name)} (${fmtPrice(t.priceUsd)})</option>`)
    .join('');

  const slipSel = document.getElementById('slip-token-select');
  const paperSel = document.getElementById('paper-token-select');
  slipSel.innerHTML = optionsHtml;
  paperSel.innerHTML = optionsHtml;
  slipSel.value = state.selectedSymbol;
  paperSel.value = state.selectedSymbol;
}

async function selectToken(symbol) {
  state.selectedSymbol = symbol;
  renderMarketTable();
  syncTokenSelectors();
  await Promise.all([refreshSlippageView(), refreshPaperQuote()]);
}

async function loadOverview() {
  try {
    const data = await apiGet('/api/overview');
    state.overview = data;
    if (!data.markets.tokens.some((t) => t.symbol === state.selectedSymbol)) {
      state.selectedSymbol = data.markets.tokens[0]?.symbol || 'DRIFT';
    }
    renderHeaderAndKpis();
    renderMarketTable();
    renderPriorityFeeMatrix();
    syncTokenSelectors();
    renderPortfolio();
    await Promise.all([refreshSlippageView(), refreshPaperQuote()]);
  } catch (err) {
    console.error('Overview load failed:', err);
  }
}

async function refreshSlippageView() {
  try {
    const url = `/api/quote?symbol=${encodeURIComponent(state.selectedSymbol)}&notional=${state.slipNotional}&side=${state.slipSide}&feeTier=${state.slipFeeTier}`;
    const data = await apiGet(url);
    state.currentQuoteData = data;
    renderPoolComparator(data);
    renderSlippageLab(data);
  } catch (err) {
    console.error('Slippage quote failed:', err);
  }
}

async function refreshPaperQuote() {
  try {
    const clamped = Math.min(50000, Math.max(100, Number(state.paperNotional) || 10000));
    const url = `/api/quote?symbol=${encodeURIComponent(state.selectedSymbol)}&notional=${clamped}&side=${state.paperSide}&feeTier=fast`;
    const data = await apiGet(url);
    state.paperQuoteData = data;
    renderPaperQuotePreview(data);
  } catch (err) {
    console.error('Paper quote failed:', err);
  }
}

async function inspectSolanaWallet(pubkey) {
  const resEl = document.getElementById('wallet-result');
  resEl.innerHTML = '<div class="wallet-summary mono">Querying Solana JSON-RPC...</div><div class="fee-matrix" id="fee-matrix"></div>';
  renderPriorityFeeMatrix();

  try {
    const data = await apiGet(`/api/solana/wallet?pubkey=${encodeURIComponent(pubkey)}`);
    const w = data.wallet;
    const splHtml = w.splTokens.length
      ? w.splTokens
          .slice(0, 5)
          .map(
            (t) => `
          <div class="spl-item mono">
            <span>${esc(t.symbol)}</span>
            <span>${t.uiAmount.toLocaleString('en-US', { maximumFractionDigits: 3 })} ${t.valueUsd !== null ? `(${fmtUsd(t.valueUsd)})` : ''}</span>
          </div>`
          )
          .join('')
      : '<div class="spl-item">No non-zero SPL token accounts returned.</div>';

    resEl.innerHTML = `
      <div class="wallet-summary">
        <div class="wallet-bal-row">
          <span class="mono tok-cat">${esc(w.pubkey.slice(0, 6))}...${esc(w.pubkey.slice(-6))} (${esc(w.source === 'solana_mainnet_rpc' ? 'RPC Live' : 'Fallback')})</span>
          <strong class="mono accent-green">${fmtUsd(w.totalPortfolioUsd)}</strong>
        </div>
        <div class="wallet-bal-row mono">
          <span>SOL Balance</span>
          <span>${w.solBalance.toFixed(4)} SOL (${fmtUsd(w.solValueUsd)})</span>
        </div>
        <div class="spl-list">${splHtml}</div>
      </div>
      <div class="fee-matrix" id="fee-matrix"></div>
    `;
    renderPriorityFeeMatrix();
  } catch (err) {
    resEl.innerHTML = `<div class="wallet-summary accent-red">${esc(err.message)}</div><div class="fee-matrix" id="fee-matrix"></div>`;
    renderPriorityFeeMatrix();
  }
}

function updatePaperToggleUI() {
  document.querySelectorAll('#paper-side-toggle .seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.side === state.paperSide);
  });
  document.querySelectorAll('#paper-mode-toggle .seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.mode === state.paperMode);
  });
}

// --- Event Wiring ---
function wireEvents() {
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('market-search').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderMarketTable();
  });

  document.querySelectorAll('#tier-filter .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tierFilter = btn.dataset.tier;
      document.querySelectorAll('#tier-filter .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      renderMarketTable();
    });
  });

  document.getElementById('btn-open-slippage').addEventListener('click', () => switchTab('slippage'));
  document.getElementById('btn-open-paper').addEventListener('click', () => switchTab('paper'));

  // Slippage Lab Controls
  document.getElementById('slip-token-select').addEventListener('change', (e) => selectToken(e.target.value));
  document.querySelectorAll('#slip-side-toggle .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.slipSide = btn.dataset.side;
      document.querySelectorAll('#slip-side-toggle .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      refreshSlippageView();
    });
  });
  document.getElementById('slip-size-slider').addEventListener('input', (e) => {
    state.slipNotional = Number(e.target.value);
    document.getElementById('slip-size-label').textContent = fmtUsd(state.slipNotional, 0);
    refreshSlippageView();
  });
  document.querySelectorAll('#slip-fee-tier .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.slipFeeTier = btn.dataset.tier;
      document.querySelectorAll('#slip-fee-tier .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      refreshSlippageView();
    });
  });
  document.getElementById('slip-send-to-paper').addEventListener('click', () => {
    state.paperSide = state.slipSide;
    state.paperNotional = state.slipNotional;
    document.getElementById('paper-notional-input').value = String(state.paperNotional);
    updatePaperToggleUI();
    switchTab('paper');
  });

  // Paper Trading Ticket
  document.getElementById('paper-token-select').addEventListener('change', (e) => selectToken(e.target.value));
  document.querySelectorAll('#paper-side-toggle .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.paperSide = btn.dataset.side;
      updatePaperToggleUI();
      refreshPaperQuote();
    });
  });
  document.querySelectorAll('#paper-mode-toggle .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.paperMode = btn.dataset.mode;
      updatePaperToggleUI();
      refreshPaperQuote();
    });
  });
  document.getElementById('paper-notional-input').addEventListener('input', (e) => {
    state.paperNotional = Number(e.target.value) || 1000;
    refreshPaperQuote();
  });
  document.querySelectorAll('.quick-sizes .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.paperNotional = Number(chip.dataset.size);
      document.getElementById('paper-notional-input').value = String(state.paperNotional);
      refreshPaperQuote();
    });
  });

  document.getElementById('paper-order-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fb = document.getElementById('paper-feedback');
    fb.textContent = 'Submitting simulated order...';
    fb.className = 'feedback-msg accent-cyan';
    try {
      const res = await apiPost('/api/paper/order', {
        symbol: state.selectedSymbol,
        side: state.paperSide,
        notionalUsd: state.paperNotional,
        routeMode: state.paperMode,
        feeTier: 'fast',
      });
      state.overview.portfolio = res.portfolio;
      renderHeaderAndKpis();
      renderPortfolio();
      fb.textContent = `Filled ${res.trade.side.toUpperCase()} ${res.trade.symbol} @ ${fmtPrice(res.trade.fillPriceUsd)} (${res.trade.slippageBps} bps, saved $${res.trade.usdSavedVsSingle.toFixed(2)})`;
      fb.className = 'feedback-msg accent-green';
    } catch (err) {
      fb.textContent = err.message;
      fb.className = 'feedback-msg accent-red';
    }
  });

  document.getElementById('btn-reset-portfolio').addEventListener('click', async () => {
    try {
      const res = await apiPost('/api/portfolio/reset', {});
      state.overview.portfolio = res.portfolio;
      renderHeaderAndKpis();
      renderPortfolio();
    } catch (err) {
      console.error(err);
    }
  });

  // Wallet Inspector & Phantom/Solflare Connect
  document.getElementById('btn-inspect-wallet').addEventListener('click', () => {
    const val = document.getElementById('wallet-pubkey-input').value.trim();
    if (val) inspectSolanaWallet(val);
  });

  document.getElementById('btn-sample-wallet').addEventListener('click', () => {
    document.getElementById('wallet-pubkey-input').value = SAMPLE_SOLANA_PUBKEY;
    inspectSolanaWallet(SAMPLE_SOLANA_PUBKEY);
  });

  document.getElementById('connect-wallet-btn').addEventListener('click', async () => {
    const provider = window.solana || window.solflare;
    if (provider && typeof provider.connect === 'function') {
      try {
        const resp = await provider.connect();
        const pk = resp?.publicKey?.toString?.() || provider.publicKey?.toString?.();
        if (pk) {
          state.connectedWallet = pk;
          document.getElementById('connect-wallet-btn').textContent = `${pk.slice(0, 4)}...${pk.slice(-4)}`;
          document.getElementById('wallet-pubkey-input').value = pk;
          switchTab('desk');
          inspectSolanaWallet(pk);
          return;
        }
      } catch (err) {
        console.warn('Wallet connection declined:', err);
      }
    }
    // Graceful fallback when no browser wallet extension is installed
    switchTab('desk');
    const inp = document.getElementById('wallet-pubkey-input');
    inp.focus();
    inp.placeholder = 'No Phantom/Solflare detected — paste any Solana pubkey';
  });

  // CoinGecko API Key Drawer
  const backdrop = document.getElementById('key-drawer-backdrop');
  const openDrawer = () => backdrop.classList.remove('hidden');
  const closeDrawer = () => backdrop.classList.add('hidden');

  document.getElementById('open-key-drawer-btn').addEventListener('click', openDrawer);
  document.getElementById('close-key-drawer-btn').addEventListener('click', closeDrawer);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeDrawer();
  });

  async function runKeyAction(apply, clear = false) {
    const out = document.getElementById('key-test-result');
    out.textContent = 'Contacting CoinGecko API...';
    const apiKey = clear ? '' : document.getElementById('cg-key-input').value.trim();
    const tier = document.getElementById('cg-key-tier').value;
    try {
      const res = await apiPost('/api/test-coingecko-key', { apiKey, tier, apply });
      out.textContent = `${res.message}${res.solPriceUsd ? ` | SOL/USD: $${res.solPriceUsd}` : ''}`;
      out.style.color = '#14f195';
      if (apply) await loadOverview();
    } catch (err) {
      out.textContent = err.message;
      out.style.color = '#f87171';
    }
  }

  document.getElementById('btn-test-key').addEventListener('click', () => runKeyAction(false));
  document.getElementById('btn-apply-key').addEventListener('click', () => runKeyAction(true));
  document.getElementById('btn-clear-key').addEventListener('click', () => {
    document.getElementById('cg-key-input').value = '';
    runKeyAction(true, true);
  });
}

// --- Boot ---
const initialTab = new URLSearchParams(window.location.search).get('tab') || 'desk';
wireEvents();
switchTab(initialTab);
loadOverview();
setInterval(loadOverview, 45_000);
