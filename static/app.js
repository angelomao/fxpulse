(() => {
  "use strict";

  const MATRIX_CODES = ["USD", "EUR", "GBP", "JPY", "CNY", "CHF", "AUD", "CAD", "SGD", "HKD"];
  const STORAGE_KEYS = {
    watchlist: "fxpulse.watchlist.v1",
    alerts: "fxpulse.alerts.v1",
  };

  function loadStoredJson(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : fallback;
    } catch {
      return fallback;
    }
  }

  function saveStoredJson(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage quota / private-mode errors
    }
  }

  const state = {
    currencies: [],
    currencyMap: new Map(),
    base: "USD",
    chartTarget: "EUR",
    chartRange: "1M",
    amount: 1000,
    refreshSeconds: 30,
    countdown: 30,
    rates: {},
    changes24h: {},
    sparklines: {},
    watchlist: ["EUR", "GBP", "JPY", "CNY", "CHF", "AUD", "CAD", "SGD", "HKD", "KRW"],
    alerts: [],
    triggeredAlertIds: new Set(),
    activeTab: "all",
    searchQuery: "",
    regionFilter: "ALL",
    historyPoints: [],
    source: "connecting",
    upstream: "",
    fetchedAt: null,
  };

  let timerId = null;

  const els = {
    baseSelect: document.getElementById("baseCurrencySelect"),
    amountInput: document.getElementById("amountInput"),
    refreshSelect: document.getElementById("refreshIntervalSelect"),
    refreshBtn: document.getElementById("refreshNowBtn"),
    sourceDot: document.getElementById("sourceDot"),
    sourceLabel: document.getElementById("sourceLabel"),
    lastUpdatedLabel: document.getElementById("lastUpdatedLabel"),
    countdownLabel: document.getElementById("countdownLabel"),
    toastContainer: document.getElementById("toastContainer"),
    watchlistCountBadge: document.getElementById("watchlistCountBadge"),
    watchlistGrid: document.getElementById("watchlistGrid"),
    chartPairTitle: document.getElementById("chartPairTitle"),
    swapPairBtn: document.getElementById("swapPairBtn"),
    chartTargetSelect: document.getElementById("chartTargetSelect"),
    rangePills: Array.from(document.querySelectorAll(".range-pill")),
    statCurrent: document.getElementById("statCurrent"),
    statChange: document.getElementById("statChange"),
    statHigh: document.getElementById("statHigh"),
    statLow: document.getElementById("statLow"),
    chartWrap: document.getElementById("chartWrap"),
    historyChartSvg: document.getElementById("historyChartSvg"),
    chartTooltip: document.getElementById("chartTooltip"),
    chartSourceNote: document.getElementById("chartSourceNote"),
    chartAvgNote: document.getElementById("chartAvgNote"),
    alertsCountBadge: document.getElementById("alertsCountBadge"),
    alertForm: document.getElementById("alertForm"),
    alertBaseSelect: document.getElementById("alertBaseSelect"),
    alertTargetSelect: document.getElementById("alertTargetSelect"),
    alertConditionSelect: document.getElementById("alertConditionSelect"),
    alertThresholdInput: document.getElementById("alertThresholdInput"),
    alertsList: document.getElementById("alertsList"),
    tabAllRates: document.getElementById("tabAllRates"),
    tabMatrix: document.getElementById("tabMatrix"),
    marketFilters: document.getElementById("marketFilters"),
    searchInput: document.getElementById("searchCurrencyInput"),
    regionSelect: document.getElementById("regionFilterSelect"),
    allRatesView: document.getElementById("allRatesView"),
    ratesTableBody: document.getElementById("ratesTableBody"),
    matrixView: document.getElementById("matrixView"),
    crossMatrixTable: document.getElementById("crossMatrixTable"),
  };

  async function apiJson(url, options = {}) {
    const resp = await fetch(url, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`HTTP ${resp.status}: ${errText}`);
    }
    return resp.json();
  }

  function formatRate(val, code) {
    if (val === undefined || val === null || Number.isNaN(val)) return "—";
    const meta = state.currencyMap.get(code);
    const decimals = val >= 100 ? 2 : meta?.decimals ?? 4;
    return Number(val).toLocaleString(undefined, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  function formatMoney(val) {
    if (val === undefined || val === null || Number.isNaN(val)) return "—";
    const decimals = val >= 1000 ? 2 : val >= 10 ? 2 : 4;
    return Number(val).toLocaleString(undefined, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  function formatDelta(pct) {
    if (pct === undefined || pct === null || Number.isNaN(pct)) {
      return { text: "0.00%", cls: "flat" };
    }
    const num = Number(pct);
    if (Math.abs(num) < 0.005) return { text: "0.00%", cls: "flat" };
    const sign = num > 0 ? "+" : "";
    return {
      text: `${sign}${num.toFixed(2)}%`,
      cls: num > 0 ? "up" : "down",
    };
  }

  function buildSparklineSvg(values, changePct) {
    if (!Array.isArray(values) || values.length < 2) {
      return `<svg class="sparkline-svg" viewBox="0 0 84 26"></svg>`;
    }
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1e-9;
    const pts = values.map((v, i) => {
      const x = (i / (values.length - 1)) * 80 + 2;
      const y = 24 - ((v - min) / span) * 20 - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const stroke = changePct > 0.005 ? "#22c55e" : changePct < -0.005 ? "#f43f5e" : "#94a3b8";
    return `
      <svg class="sparkline-svg" viewBox="0 0 84 26" aria-hidden="true">
        <polyline fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${pts.join(" ")}" />
      </svg>
    `;
  }

  function populateCurrencySelects() {
    const optionsHtml = state.currencies
      .map((c) => `<option value="${c.code}">${c.flag} ${c.code} — ${c.name}</option>`)
      .join("");
    const shortOptionsHtml = state.currencies
      .map((c) => `<option value="${c.code}">${c.flag} ${c.code}</option>`)
      .join("");

    els.baseSelect.innerHTML = optionsHtml;
    els.baseSelect.value = state.base;

    els.chartTargetSelect.innerHTML = shortOptionsHtml;
    if (state.chartTarget === state.base) {
      state.chartTarget = state.base === "EUR" ? "USD" : "EUR";
    }
    els.chartTargetSelect.value = state.chartTarget;

    els.alertBaseSelect.innerHTML = shortOptionsHtml;
    els.alertBaseSelect.value = state.base;

    els.alertTargetSelect.innerHTML = shortOptionsHtml;
    els.alertTargetSelect.value = state.chartTarget;
  }

  function updateStatusStrip() {
    els.sourceDot.className = `status-dot ${state.source === "live" ? "live" : "offline"}`;
    const modeText =
      state.source === "live"
        ? `Live Market Feed (${state.upstream})`
        : `Offline Fallback (${state.upstream || "Simulated"})`;
    els.sourceLabel.textContent = modeText;

    if (state.fetchedAt) {
      const d = new Date(state.fetchedAt);
      els.lastUpdatedLabel.textContent = `Last updated: ${d.toLocaleTimeString()}`;
    }

    els.countdownLabel.textContent =
      state.refreshSeconds > 0
        ? `Next refresh in ${state.countdown}s`
        : "Auto-refresh paused";
  }

  function updateHeaderSpans() {
    document.querySelectorAll(".base-code-text").forEach((el) => {
      el.textContent = state.base;
    });
    const amtText = Number(state.amount || 0).toLocaleString();
    document.querySelectorAll(".amount-text").forEach((el) => {
      el.textContent = amtText;
    });
  }

  function renderWatchlist() {
    const pinned = state.watchlist.filter((code) => code !== state.base && state.currencyMap.has(code));
    els.watchlistCountBadge.textContent = `${pinned.length} pinned`;

    if (pinned.length === 0) {
      els.watchlistGrid.innerHTML = `<div class="empty-state">No currencies pinned. Click ☆ in the table below to pin currencies here.</div>`;
      return;
    }

    els.watchlistGrid.innerHTML = pinned
      .map((code) => {
        const meta = state.currencyMap.get(code);
        const rate = state.rates[code];
        const delta = formatDelta(state.changes24h[code]);
        const converted = (state.amount || 0) * (rate || 0);
        const spark = buildSparklineSvg(state.sparklines[code], state.changes24h[code]);
        const selectedCls = code === state.chartTarget ? "selected" : "";
        return `
          <article class="rate-card ${selectedCls}" data-code="${code}">
            <div class="card-top">
              <div class="card-pair">
                <span class="flag">${meta.flag}</span>
                <div>
                  <div class="pair-code">${state.base}/${code}</div>
                  <div class="pair-name" title="${meta.name}">${meta.name}</div>
                </div>
              </div>
              <button class="pin-btn" data-pin="${code}" title="Unpin from watchlist" type="button">★</button>
            </div>
            <div class="card-mid">
              <div class="rate-main">${formatRate(rate, code)}</div>
              <span class="delta-badge ${delta.cls}">${delta.text}</span>
            </div>
            <div class="card-bottom">
              <div class="converted-val">${formatMoney(converted)} ${meta.symbol}</div>
              ${spark}
            </div>
          </article>
        `;
      })
      .join("");
  }

  function renderAllRatesTable() {
    const q = state.searchQuery.trim().toLowerCase();
    const region = state.regionFilter;
    const rows = state.currencies.filter((c) => {
      if (c.code === state.base) return false;
      if (region !== "ALL" && c.region !== region) return false;
      if (q && !c.code.toLowerCase().includes(q) && !c.name.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    if (rows.length === 0) {
      els.ratesTableBody.innerHTML = `<tr><td colspan="8" class="empty-state">No matching currencies found.</td></tr>`;
      return;
    }

    els.ratesTableBody.innerHTML = rows
      .map((c) => {
        const isPinned = state.watchlist.includes(c.code);
        const rate = state.rates[c.code];
        const converted = (state.amount || 0) * (rate || 0);
        const delta = formatDelta(state.changes24h[c.code]);
        const spark = buildSparklineSvg(state.sparklines[c.code], state.changes24h[c.code]);
        return `
          <tr>
            <td>
              <button
                class="pin-btn ${isPinned ? "" : "unpinned"}"
                data-pin="${c.code}"
                title="${isPinned ? "Unpin" : "Pin to watchlist"}"
                type="button"
              >${isPinned ? "★" : "☆"}</button>
            </td>
            <td>
              <div class="currency-cell">
                <span class="flag">${c.flag}</span>
                <div>
                  <strong>${c.code}</strong>
                  <div class="pair-name">${c.name}</div>
                </div>
              </div>
            </td>
            <td><span class="region-tag">${c.region}</span></td>
            <td class="num">${formatRate(rate, c.code)}</td>
            <td class="num">${formatMoney(converted)} ${c.symbol}</td>
            <td class="num"><span class="delta-badge ${delta.cls}">${delta.text}</span></td>
            <td class="center">${spark}</td>
            <td class="center">
              <button class="btn btn-ghost btn-sm" data-inspect="${c.code}" type="button">Chart</button>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  function renderCrossMatrix() {
    const codes = MATRIX_CODES.filter((c) => state.rates[c] !== undefined);
    const headerCells = codes
      .map((c) => {
        const meta = state.currencyMap.get(c);
        return `<th>${meta ? meta.flag : ""} ${c}</th>`;
      })
      .join("");

    const bodyRows = codes
      .map((rowCode) => {
        const rowMeta = state.currencyMap.get(rowCode);
        const rowRateFromBase = state.rates[rowCode] || 1;
        const cells = codes
          .map((colCode) => {
            if (rowCode === colCode) {
              return `<td class="diag">1.0000</td>`;
            }
            const colRateFromBase = state.rates[colCode] || 1;
            const cross = colRateFromBase / rowRateFromBase;
            return `<td data-matrix-base="${rowCode}" data-matrix-target="${colCode}" title="1 ${rowCode} = ${formatRate(cross, colCode)} ${colCode}">${formatRate(cross, colCode)}</td>`;
          })
          .join("");
        return `<tr><th>${rowMeta ? rowMeta.flag : ""} ${rowCode}</th>${cells}</tr>`;
      })
      .join("");

    els.crossMatrixTable.innerHTML = `
      <thead>
        <tr>
          <th>Base \\ Quote</th>
          ${headerCells}
        </tr>
      </thead>
      <tbody>${bodyRows}</tbody>
    `;
  }

  function renderHistoryChart(payload) {
    const points = payload.points || [];
    state.historyPoints = points;

    els.chartPairTitle.textContent = `${payload.base} / ${payload.target}`;
    els.statCurrent.textContent = formatRate(payload.stats.current, payload.target);
    els.statHigh.textContent = formatRate(payload.stats.high, payload.target);
    els.statLow.textContent = formatRate(payload.stats.low, payload.target);

    const delta = formatDelta(payload.stats.change_pct);
    els.statChange.textContent = delta.text;
    els.statChange.className = `stat-value ${delta.cls}`;

    els.chartSourceNote.textContent = `History source: ${payload.source}`;
    els.chartAvgNote.textContent = `Period Avg: ${formatRate(payload.stats.avg, payload.target)}`;

    const svg = els.historyChartSvg;
    if (points.length < 2) {
      svg.innerHTML = "";
      return;
    }

    const W = 760;
    const H = 280;
    const padL = 58;
    const padR = 16;
    const padT = 16;
    const padB = 30;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const vals = points.map((p) => p.rate);
    const minVal = Math.min(...vals);
    const maxVal = Math.max(...vals);
    const range = maxVal - minVal || minVal * 0.01 || 1;
    const yMin = minVal - range * 0.08;
    const yMax = maxVal + range * 0.08;
    const ySpan = yMax - yMin || 1;

    const coords = points.map((p, idx) => {
      const x = padL + (idx / (points.length - 1)) * plotW;
      const y = padT + (1 - (p.rate - yMin) / ySpan) * plotH;
      return { x, y, date: p.date, rate: p.rate };
    });

    const isPositive = payload.stats.change_pct >= 0;
    const lineColor = isPositive ? "#22c55e" : "#f43f5e";
    const areaTop = isPositive ? "rgba(34, 197, 94, 0.28)" : "rgba(244, 63, 94, 0.28)";
    const areaBottom = isPositive ? "rgba(34, 197, 94, 0.0)" : "rgba(244, 63, 94, 0.0)";

    // Gridlines & Y labels
    const yTicks = 4;
    let gridMarkup = "";
    for (let i = 0; i <= yTicks; i++) {
      const frac = i / yTicks;
      const y = padT + frac * plotH;
      const labelVal = yMax - frac * ySpan;
      gridMarkup += `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#1e293b" stroke-dasharray="3 4" />
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="11" font-family="monospace">${formatRate(labelVal, payload.target)}</text>
      `;
    }

    // X labels (first, middle, last)
    const xIndices = [0, Math.floor((coords.length - 1) / 2), coords.length - 1];
    const xLabels = [...new Set(xIndices)]
      .map((idx) => {
        const c = coords[idx];
        const anchor = idx === 0 ? "start" : idx === coords.length - 1 ? "end" : "middle";
        return `<text x="${c.x.toFixed(1)}" y="${H - 8}" text-anchor="${anchor}" fill="#64748b" font-size="11" font-family="monospace">${c.date}</text>`;
      })
      .join("");

    const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(" ");
    const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(2)},${(padT + plotH).toFixed(2)} L${coords[0].x.toFixed(2)},${(padT + plotH).toFixed(2)} Z`;

    svg.innerHTML = `
      <defs>
        <linearGradient id="chartGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${areaTop}" />
          <stop offset="100%" stop-color="${areaBottom}" />
        </linearGradient>
      </defs>
      ${gridMarkup}
      ${xLabels}
      <path d="${areaPath}" fill="url(#chartGrad)" />
      <path d="${linePath}" fill="none" stroke="${lineColor}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />
      <line id="hoverGuideLine" x1="0" y1="${padT}" x2="0" y2="${padT + plotH}" stroke="#38bdf8" stroke-width="1" stroke-dasharray="3 3" opacity="0" />
      <circle id="hoverDot" cx="0" cy="0" r="4.5" fill="#38bdf8" stroke="#0b101b" stroke-width="2" opacity="0" />
    `;

    svg._chartCoords = coords;
    svg._chartTarget = payload.target;
  }

  function getCrossRate(baseCode, targetCode) {
    const rBase = state.rates[baseCode];
    const rTarget = state.rates[targetCode];
    if (!rBase || !rTarget) return null;
    return rTarget / rBase;
  }

  function evaluateAlerts() {
    let triggeredCount = 0;
    state.alerts.forEach((alert) => {
      const liveRate = getCrossRate(alert.base, alert.target);
      if (liveRate === null) return;
      const hit =
        (alert.condition === "above" && liveRate >= alert.threshold) ||
        (alert.condition === "below" && liveRate <= alert.threshold);
      alert._liveRate = liveRate;
      alert._hit = hit;
      if (hit) {
        triggeredCount++;
        if (!state.triggeredAlertIds.has(alert.id)) {
          state.triggeredAlertIds.add(alert.id);
          showToast(
            `Alert triggered: ${alert.base}/${alert.target} is ${formatRate(liveRate, alert.target)} (${alert.condition} ${alert.threshold})`
          );
        }
      }
    });
    els.alertsCountBadge.textContent = `${state.alerts.length} active${triggeredCount ? ` • ${triggeredCount} hit` : ""}`;
  }

  function renderAlerts() {
    evaluateAlerts();
    if (state.alerts.length === 0) {
      els.alertsList.innerHTML = `<div class="empty-state">No alerts configured yet.</div>`;
      return;
    }

    els.alertsList.innerHTML = state.alerts
      .map((a) => {
        const op = a.condition === "above" ? "≥" : "≤";
        const liveText = a._liveRate ? `Now: ${formatRate(a._liveRate, a.target)}` : "Waiting";
        return `
          <div class="alert-item ${a._hit ? "triggered" : ""}">
            <div class="alert-item-main">
              <div class="alert-pair">
                ${a.base}/${a.target} ${op} ${a.threshold}
                <span class="alert-badge ${a._hit ? "triggered" : "watching"}">${a._hit ? "Triggered" : "Watching"}</span>
              </div>
              <div class="alert-meta">${liveText}</div>
            </div>
            <button class="btn btn-ghost btn-sm" data-delete-alert="${a.id}" type="button" title="Remove alert">✕</button>
          </div>
        `;
      })
      .join("");
  }

  function showToast(message) {
    const el = document.createElement("div");
    el.className = "toast";
    el.innerHTML = `<span>🔔 ${message}</span><button class="btn btn-ghost btn-sm" type="button">Dismiss</button>`;
    el.querySelector("button").addEventListener("click", () => el.remove());
    els.toastContainer.prepend(el);
    setTimeout(() => {
      if (el.isConnected) el.remove();
    }, 10000);
  }

  async function loadRates(force = false) {
    try {
      const data = await apiJson(
        `/api/rates?base=${encodeURIComponent(state.base)}&refresh=${force ? "1" : "0"}`
      );
      state.rates = data.rates || {};
      state.changes24h = data.changes_24h || {};
      state.sparklines = data.sparklines || {};
      state.source = data.source || "offline-sim";
      state.upstream = data.upstream || "";
      state.fetchedAt = data.fetched_at || new Date().toISOString();
      state.countdown = state.refreshSeconds;

      updateHeaderSpans();
      updateStatusStrip();
      renderWatchlist();
      renderAllRatesTable();
      renderCrossMatrix();
      renderAlerts();
    } catch (err) {
      console.error("Failed to fetch rates:", err);
      state.source = "offline";
      state.upstream = "Connection error";
      updateStatusStrip();
    }
  }

  async function loadHistory() {
    try {
      const data = await apiJson(
        `/api/history?base=${encodeURIComponent(state.base)}&target=${encodeURIComponent(state.chartTarget)}&range=${encodeURIComponent(state.chartRange)}`
      );
      renderHistoryChart(data);
    } catch (err) {
      console.error("Failed to load history:", err);
      els.chartSourceNote.textContent = "Failed to load history";
    }
  }

  async function togglePin(code) {
    if (state.watchlist.includes(code)) {
      state.watchlist = state.watchlist.filter((c) => c !== code);
    } else {
      state.watchlist = [...state.watchlist, code];
    }
    saveStoredJson(STORAGE_KEYS.watchlist, state.watchlist);
    renderWatchlist();
    renderAllRatesTable();
  }

  function startRefreshTimer() {
    if (timerId) clearInterval(timerId);
    state.countdown = state.refreshSeconds;
    updateStatusStrip();
    if (state.refreshSeconds <= 0) return;

    timerId = setInterval(() => {
      state.countdown -= 1;
      if (state.countdown <= 0) {
        state.countdown = state.refreshSeconds;
        loadRates(true);
      } else {
        updateStatusStrip();
      }
    }, 1000);
  }

  function setupChartHover() {
    const svg = els.historyChartSvg;
    svg.addEventListener("mousemove", (evt) => {
      const coords = svg._chartCoords;
      if (!coords || coords.length === 0) return;
      const rect = svg.getBoundingClientRect();
      const relX = ((evt.clientX - rect.left) / rect.width) * 760;

      let closest = coords[0];
      let minDist = Infinity;
      for (const c of coords) {
        const d = Math.abs(c.x - relX);
        if (d < minDist) {
          minDist = d;
          closest = c;
        }
      }

      const guide = document.getElementById("hoverGuideLine");
      const dot = document.getElementById("hoverDot");
      if (guide && dot) {
        guide.setAttribute("x1", closest.x.toFixed(2));
        guide.setAttribute("x2", closest.x.toFixed(2));
        guide.setAttribute("opacity", "1");
        dot.setAttribute("cx", closest.x.toFixed(2));
        dot.setAttribute("cy", closest.y.toFixed(2));
        dot.setAttribute("opacity", "1");
      }

      const wrapRect = els.chartWrap.getBoundingClientRect();
      const leftPx = (closest.x / 760) * rect.width + 10;
      const topPx = (closest.y / 280) * rect.height;
      els.chartTooltip.classList.remove("hidden");
      els.chartTooltip.innerHTML = `<div>${closest.date}</div><strong>${formatRate(closest.rate, svg._chartTarget)} ${svg._chartTarget}</strong>`;
      els.chartTooltip.style.left = `${Math.min(wrapRect.width - 140, Math.max(12, leftPx + 12))}px`;
      els.chartTooltip.style.top = `${Math.max(12, topPx - 28)}px`;
    });

    svg.addEventListener("mouseleave", () => {
      els.chartTooltip.classList.add("hidden");
      const guide = document.getElementById("hoverGuideLine");
      const dot = document.getElementById("hoverDot");
      if (guide) guide.setAttribute("opacity", "0");
      if (dot) dot.setAttribute("opacity", "0");
    });
  }

  function bindEvents() {
    els.baseSelect.addEventListener("change", async (e) => {
      state.base = e.target.value;
      if (state.chartTarget === state.base) {
        state.chartTarget = state.base === "EUR" ? "USD" : "EUR";
      }
      els.chartTargetSelect.value = state.chartTarget;
      await Promise.all([loadRates(false), loadHistory()]);
    });

    els.amountInput.addEventListener("input", (e) => {
      const val = parseFloat(e.target.value);
      state.amount = Number.isFinite(val) && val >= 0 ? val : 0;
      updateHeaderSpans();
      renderWatchlist();
      renderAllRatesTable();
    });

    els.refreshSelect.addEventListener("change", (e) => {
      state.refreshSeconds = parseInt(e.target.value, 10) || 0;
      startRefreshTimer();
    });

    els.refreshBtn.addEventListener("click", async () => {
      await Promise.all([loadRates(true), loadHistory()]);
    });

    els.chartTargetSelect.addEventListener("change", (e) => {
      state.chartTarget = e.target.value;
      renderWatchlist();
      loadHistory();
    });

    els.swapPairBtn.addEventListener("click", async () => {
      const prevBase = state.base;
      state.base = state.chartTarget;
      state.chartTarget = prevBase;
      els.baseSelect.value = state.base;
      els.chartTargetSelect.value = state.chartTarget;
      await Promise.all([loadRates(false), loadHistory()]);
    });

    els.rangePills.forEach((btn) => {
      btn.addEventListener("click", () => {
        els.rangePills.forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.chartRange = btn.dataset.range;
        loadHistory();
      });
    });

    els.watchlistGrid.addEventListener("click", (e) => {
      const pinBtn = e.target.closest("[data-pin]");
      if (pinBtn) {
        e.stopPropagation();
        togglePin(pinBtn.dataset.pin);
        return;
      }
      const card = e.target.closest(".rate-card");
      if (card) {
        state.chartTarget = card.dataset.code;
        els.chartTargetSelect.value = state.chartTarget;
        renderWatchlist();
        loadHistory();
      }
    });

    els.ratesTableBody.addEventListener("click", (e) => {
      const pinBtn = e.target.closest("[data-pin]");
      if (pinBtn) {
        togglePin(pinBtn.dataset.pin);
        return;
      }
      const inspectBtn = e.target.closest("[data-inspect]");
      if (inspectBtn) {
        state.chartTarget = inspectBtn.dataset.inspect;
        els.chartTargetSelect.value = state.chartTarget;
        renderWatchlist();
        loadHistory();
        els.chartWrap.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });

    els.crossMatrixTable.addEventListener("click", async (e) => {
      const cell = e.target.closest("td[data-matrix-base]");
      if (!cell) return;
      state.base = cell.dataset.matrixBase;
      state.chartTarget = cell.dataset.matrixTarget;
      els.baseSelect.value = state.base;
      els.chartTargetSelect.value = state.chartTarget;
      await Promise.all([loadRates(false), loadHistory()]);
      els.chartWrap.scrollIntoView({ behavior: "smooth", block: "center" });
    });

    els.tabAllRates.addEventListener("click", () => {
      state.activeTab = "all";
      els.tabAllRates.classList.add("active");
      els.tabMatrix.classList.remove("active");
      els.allRatesView.classList.remove("hidden");
      els.matrixView.classList.add("hidden");
      els.marketFilters.classList.remove("hidden");
    });

    els.tabMatrix.addEventListener("click", () => {
      state.activeTab = "matrix";
      els.tabMatrix.classList.add("active");
      els.tabAllRates.classList.remove("active");
      els.matrixView.classList.remove("hidden");
      els.allRatesView.classList.add("hidden");
      els.marketFilters.classList.add("hidden");
    });

    els.searchInput.addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderAllRatesTable();
    });

    els.regionSelect.addEventListener("change", (e) => {
      state.regionFilter = e.target.value;
      renderAllRatesTable();
    });

    els.alertForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const base = els.alertBaseSelect.value;
      const target = els.alertTargetSelect.value;
      const condition = els.alertConditionSelect.value;
      const threshold = parseFloat(els.alertThresholdInput.value);

      if (base === target) {
        showToast("Base and target currency for an alert must differ.");
        return;
      }
      if (!Number.isFinite(threshold) || threshold <= 0) {
        showToast("Please enter a valid positive threshold rate.");
        return;
      }

      const newAlert = {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        base,
        target,
        condition,
        threshold,
        created_at: new Date().toISOString(),
      };
      state.alerts = [...state.alerts, newAlert];
      saveStoredJson(STORAGE_KEYS.alerts, state.alerts);
      els.alertThresholdInput.value = "";
      renderAlerts();
    });

    els.alertsList.addEventListener("click", async (e) => {
      const delBtn = e.target.closest("[data-delete-alert]");
      if (!delBtn) return;
      const id = delBtn.dataset.deleteAlert;
      state.alerts = state.alerts.filter((a) => a.id !== id);
      saveStoredJson(STORAGE_KEYS.alerts, state.alerts);
      state.triggeredAlertIds.delete(id);
      renderAlerts();
    });

    setupChartHover();
  }

  async function init() {
    try {
      const currData = await apiJson("/api/currencies");
      state.currencies = currData.currencies || [];
      state.currencyMap = new Map(state.currencies.map((c) => [c.code, c]));

      const storedWatchlist = loadStoredJson(STORAGE_KEYS.watchlist, null);
      if (Array.isArray(storedWatchlist) && storedWatchlist.length > 0) {
        state.watchlist = storedWatchlist.filter((c) => state.currencyMap.has(c));
      }
      state.alerts = loadStoredJson(STORAGE_KEYS.alerts, []);

      populateCurrencySelects();
      bindEvents();
      await Promise.all([loadRates(false), loadHistory()]);
      startRefreshTimer();
    } catch (err) {
      console.error("Initialization error:", err);
      els.sourceLabel.textContent = "Failed to initialize app";
    }
  }

  init();
})();
