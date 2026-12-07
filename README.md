# FX Pulse — Multi-Currency Exchange Rate Monitor

A lightweight, cloud-ready multi-currency exchange rate monitoring dashboard built with Python 3 (`http.server`) and vanilla HTML/CSS/JavaScript.

## Features
- **Live Market Feed**: Fetches live FX rates from `open.er-api.com` (or `v6.exchangerate-api.com` when `EXCHANGE_RATE_API_KEY` is configured) and historical ECB series from `api.frankfurter.dev`, with TTL caching and graceful offline fallback.
- **Watchlist Monitor**: Pinned currency cards showing spot rates, converted amounts, 24h percentage changes, and 7-day sparklines.
- **Interactive Historical Chart**: SVG line/area chart (`7D`, `1M`, `3M`, `1Y`) with period high/low/average stats and interactive hover tooltips.
- **Per-Visitor Rate Alerts & Watchlist**: Watchlists and threshold alerts persist in browser `localStorage` so stateless cloud deployments isolate each user without requiring a database.
- **24-Currency Table & Cross-Rate Matrix**: Searchable, region-filterable full currency table plus a 10×10 cross-rate matrix.
- **Cloud-Ready Hardening**: Configurable `HOST`/`PORT`, graceful `SIGINT`/`SIGTERM` shutdown, structured JSON logging (`LOG_FORMAT=json`), security headers (`CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`), static asset caching, and per-IP API rate limiting (`RATE_LIMIT_PER_MIN`).

## Running Locally

```powershell
py server.py
```

Then open [http://127.0.0.1:8765](http://127.0.0.1:8765) in your browser.

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Bind address (`0.0.0.0` in Docker / cloud containers) |
| `PORT` | `8765` | Listening port (`8080` in Docker) |
| `LOG_FORMAT` | `text` | `text` or `json` structured logs to `stdout` |
| `DATA_DIR` | `./data` | Directory for optional server-side JSON state |
| `FX_CACHE_TTL` | `30` | Live rates cache TTL in seconds |
| `FX_HISTORY_CACHE_TTL` | `300` | Historical chart cache TTL in seconds |
| `RATE_LIMIT_PER_MIN` | `120` | Max `/api/*` requests per minute per client IP (`0` disables) |
| `EXCHANGE_RATE_API_KEY` | *(unset)* | Optional ExchangeRate-API key injected from cloud secrets |

## Deploying with Docker / Cloud Run / Render / Fly.io

Build and run locally with Docker:

```bash
docker build -t fxpulse .
docker run -p 8080:8080 fxpulse
```

- **Health Check Path**: `/api/health`
- **Container Port**: `8080` (`HOST=0.0.0.0`)

## Running Tests

```powershell
py -m unittest -v test_server.py
```
