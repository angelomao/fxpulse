# FX Pulse — Multi-Currency Exchange Rate Monitor

A lightweight, real-time multi-currency exchange rate monitoring dashboard built with Python 3 (`http.server`) and vanilla HTML/CSS/JavaScript.

## Features
- **Live Market Feed**: Fetches live FX rates from `open.er-api.com` and historical ECB series from `api.frankfurter.dev` with a 30-second TTL cache and graceful offline fallback.
- **Watchlist Monitor**: Pinned currency cards showing spot rates, converted amounts, 24h percentage changes, and 7-day sparklines.
- **Interactive Historical Chart**: SVG line/area chart (`7D`, `1M`, `3M`, `1Y`) with period high/low/average stats and interactive hover tooltips.
- **Rate Alerts**: Configurable above/below threshold alerts across any currency pair, persisted to `data/alerts.json`, with live toast notifications when triggered.
- **24-Currency Table & Cross-Rate Matrix**: Searchable, region-filterable full currency table plus a 10×10 cross-rate matrix.

## Running Locally

```powershell
py server.py
```

Then open [http://127.0.0.1:8765](http://127.0.0.1:8765) in your browser. Set `PORT` in the environment to use a custom port.

## Running Tests

```powershell
py -m unittest -v test_server.py
```
