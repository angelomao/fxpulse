"""Multi-Currency Exchange Rate Monitor backend & static file server."""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import math
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
DATA_DIR = BASE_DIR / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)

ALERTS_FILE = DATA_DIR / "alerts.json"
WATCHLIST_FILE = DATA_DIR / "watchlist.json"

CACHE_TTL_RATES = 30  # seconds
CACHE_TTL_HISTORY = 300  # seconds
HTTP_TIMEOUT = 6  # seconds

CURRENCIES: list[dict[str, Any]] = [
    {"code": "USD", "name": "US Dollar", "symbol": "$", "flag": "🇺🇸", "region": "Americas", "decimals": 4},
    {"code": "EUR", "name": "Euro", "symbol": "€", "flag": "🇪🇺", "region": "Europe", "decimals": 4},
    {"code": "GBP", "name": "British Pound", "symbol": "£", "flag": "🇬🇧", "region": "Europe", "decimals": 4},
    {"code": "JPY", "name": "Japanese Yen", "symbol": "¥", "flag": "🇯🇵", "region": "Asia-Pacific", "decimals": 2},
    {"code": "CNY", "name": "Chinese Yuan", "symbol": "¥", "flag": "🇨🇳", "region": "Asia-Pacific", "decimals": 4},
    {"code": "CHF", "name": "Swiss Franc", "symbol": "Fr", "flag": "🇨🇭", "region": "Europe", "decimals": 4},
    {"code": "AUD", "name": "Australian Dollar", "symbol": "A$", "flag": "🇦🇺", "region": "Asia-Pacific", "decimals": 4},
    {"code": "CAD", "name": "Canadian Dollar", "symbol": "C$", "flag": "🇨🇦", "region": "Americas", "decimals": 4},
    {"code": "SGD", "name": "Singapore Dollar", "symbol": "S$", "flag": "🇸🇬", "region": "Asia-Pacific", "decimals": 4},
    {"code": "HKD", "name": "Hong Kong Dollar", "symbol": "HK$", "flag": "🇭🇰", "region": "Asia-Pacific", "decimals": 4},
    {"code": "KRW", "name": "South Korean Won", "symbol": "₩", "flag": "🇰🇷", "region": "Asia-Pacific", "decimals": 2},
    {"code": "INR", "name": "Indian Rupee", "symbol": "₹", "flag": "🇮🇳", "region": "Asia-Pacific", "decimals": 3},
    {"code": "TWD", "name": "New Taiwan Dollar", "symbol": "NT$", "flag": "🇹🇼", "region": "Asia-Pacific", "decimals": 3},
    {"code": "NZD", "name": "New Zealand Dollar", "symbol": "NZ$", "flag": "🇳🇿", "region": "Asia-Pacific", "decimals": 4},
    {"code": "SEK", "name": "Swedish Krona", "symbol": "kr", "flag": "🇸🇪", "region": "Europe", "decimals": 4},
    {"code": "NOK", "name": "Norwegian Krone", "symbol": "kr", "flag": "🇳🇴", "region": "Europe", "decimals": 4},
    {"code": "MXN", "name": "Mexican Peso", "symbol": "Mex$", "flag": "🇲🇽", "region": "Americas", "decimals": 4},
    {"code": "BRL", "name": "Brazilian Real", "symbol": "R$", "flag": "🇧🇷", "region": "Americas", "decimals": 4},
    {"code": "THB", "name": "Thai Baht", "symbol": "฿", "flag": "🇹🇭", "region": "Asia-Pacific", "decimals": 3},
    {"code": "MYR", "name": "Malaysian Ringgit", "symbol": "RM", "flag": "🇲🇾", "region": "Asia-Pacific", "decimals": 4},
    {"code": "AED", "name": "UAE Dirham", "symbol": "د.إ", "flag": "🇦🇪", "region": "Middle East", "decimals": 4},
    {"code": "ZAR", "name": "South African Rand", "symbol": "R", "flag": "🇿🇦", "region": "Africa", "decimals": 4},
    {"code": "PLN", "name": "Polish Zloty", "symbol": "zł", "flag": "🇵🇱", "region": "Europe", "decimals": 4},
    {"code": "TRY", "name": "Turkish Lira", "symbol": "₺", "flag": "🇹🇷", "region": "Europe", "decimals": 4},
]
CURRENCY_CODES = {c["code"] for c in CURRENCIES}

# Reference USD-based rates used only as an offline fallback when upstream APIs are unavailable.
REFERENCE_USD_RATES: dict[str, float] = {
    "USD": 1.0,
    "EUR": 0.9235,
    "GBP": 0.7862,
    "JPY": 151.40,
    "CNY": 7.2450,
    "CHF": 0.8815,
    "AUD": 1.5320,
    "CAD": 1.3980,
    "SGD": 1.3410,
    "HKD": 7.7820,
    "KRW": 1396.50,
    "INR": 84.45,
    "TWD": 32.42,
    "NZD": 1.6890,
    "SEK": 10.88,
    "NOK": 11.04,
    "MXN": 20.18,
    "BRL": 5.82,
    "THB": 34.45,
    "MYR": 4.44,
    "AED": 3.6725,
    "ZAR": 18.08,
    "PLN": 4.06,
    "TRY": 34.68,
}

_cache_lock = threading.Lock()
_state_lock = threading.Lock()
_rates_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_history_cache: dict[str, tuple[float, dict[str, Any]]] = {}


def _fetch_json(url: str) -> dict[str, Any]:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "CurrencyMonitor/1.0 (+http://localhost)",
            "Accept": "application/json",
        },
    )
    with urllib.request.urlopen(req, timeout=HTTP_TIMEOUT) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _deterministic_noise(seed_str: str, amplitude: float) -> float:
    digest = hashlib.sha256(seed_str.encode("utf-8")).digest()
    val = int.from_bytes(digest[:4], "big") / 0xFFFFFFFF
    return (val * 2.0 - 1.0) * amplitude


def _build_offline_rates(base: str) -> dict[str, float]:
    base_usd = REFERENCE_USD_RATES.get(base, 1.0)
    bucket = int(time.time() // 15)
    rates: dict[str, float] = {}
    for code, usd_rate in REFERENCE_USD_RATES.items():
        if code == base:
            rates[code] = 1.0
        else:
            raw = usd_rate / base_usd
            jitter = 1.0 + _deterministic_noise(f"{base}:{code}:{bucket}", 0.0018)
            rates[code] = round(raw * jitter, 6)
    return rates


def _build_synthetic_history(
    base: str,
    target: str,
    current_rate: float,
    days: int,
) -> list[dict[str, Any]]:
    today = dt.date.today()
    points: list[dict[str, Any]] = []
    step = 1 if days <= 90 else 3
    num_steps = max(7, days // step)
    seed_base = f"{base}-{target}"
    # Generate a smooth random-walk curve ending at current_rate.
    offsets: list[float] = []
    acc = 0.0
    for i in range(num_steps):
        wave = math.sin(i * 0.45) * 0.004
        n = _deterministic_noise(f"{seed_base}:{i}", 0.0045)
        acc += wave * 0.25 + n
        offsets.append(acc)
    last_offset = offsets[-1]
    for idx, off in enumerate(offsets):
        d = today - dt.timedelta(days=(num_steps - 1 - idx) * step)
        rel = 1.0 + (off - last_offset)
        val = max(current_rate * 0.5, current_rate * rel)
        points.append({"date": d.isoformat(), "rate": round(val, 6)})
    return points


def _fetch_live_rates(base: str) -> tuple[dict[str, float], dict[str, float], dict[str, list[float]], str, str, str]:
    """Return (rates, changes_24h, sparklines_7d, source, upstream, rate_date)."""
    today = dt.date.today()
    start_7d = (today - dt.timedelta(days=10)).isoformat()
    end_7d = today.isoformat()

    rates: dict[str, float] = {}
    changes_24h: dict[str, float] = {}
    sparklines: dict[str, list[float]] = {}
    source = "offline-sim"
    upstream = "Simulated Reference"
    rate_date = today.isoformat()

    # 1. Try open.er-api.com for broad 24-currency coverage
    try:
        er_data = _fetch_json(f"https://open.er-api.com/v6/latest/{urllib.parse.quote(base)}")
        if er_data.get("result") == "success" and isinstance(er_data.get("rates"), dict):
            raw_rates = er_data["rates"]
            for code in CURRENCY_CODES:
                if code in raw_rates:
                    rates[code] = float(raw_rates[code])
            source = "live"
            upstream = "open.er-api.com"
            if er_data.get("time_last_update_utc"):
                rate_date = str(er_data["time_last_update_utc"])
    except (urllib.error.URLError, TimeoutError, ValueError, KeyError):
        pass

    # 2. Try Frankfurter for live ECB rates + recent 7-10 day history (for accurate 24h % & sparklines)
    try:
        ff_hist = _fetch_json(
            f"https://api.frankfurter.dev/v1/{start_7d}..{end_7d}?base={urllib.parse.quote(base)}"
        )
        series_map: dict[str, dict[str, float]] = ff_hist.get("rates", {})
        sorted_dates = sorted(series_map.keys())
        if sorted_dates:
            latest_date = sorted_dates[-1]
            latest_row = series_map[latest_date]
            prev_row = series_map[sorted_dates[-2]] if len(sorted_dates) >= 2 else latest_row

            for code, val in latest_row.items():
                if code in CURRENCY_CODES and code not in rates:
                    rates[code] = float(val)
            rates[base] = 1.0

            for code in CURRENCY_CODES:
                if code == base:
                    changes_24h[code] = 0.0
                    sparklines[code] = [1.0] * min(7, len(sorted_dates))
                    continue
                if code in latest_row and code in prev_row and prev_row[code]:
                    cur_v = float(latest_row[code])
                    prev_v = float(prev_row[code])
                    changes_24h[code] = round(((cur_v - prev_v) / prev_v) * 100.0, 3)
                    sparklines[code] = [
                        round(float(series_map[d][code]), 6)
                        for d in sorted_dates[-7:]
                        if code in series_map[d]
                    ]

            if source != "live":
                source = "live"
                upstream = "frankfurter.dev"
                rate_date = latest_date
            else:
                upstream = "open.er-api.com + frankfurter.dev"
    except (urllib.error.URLError, TimeoutError, ValueError, KeyError):
        pass

    # 3. Fill any missing rates / changes / sparklines gracefully
    if not rates:
        rates = _build_offline_rates(base)
    else:
        rates[base] = 1.0
        fallback = _build_offline_rates(base)
        for code in CURRENCY_CODES:
            if code not in rates:
                rates[code] = fallback[code]

    for code in CURRENCY_CODES:
        if code not in sparklines or len(sparklines[code]) < 2:
            hist = _build_synthetic_history(base, code, rates[code], 7)
            sparklines[code] = [p["rate"] for p in hist[-7:]]
        if code not in changes_24h:
            pts = sparklines[code]
            if len(pts) >= 2 and pts[-2]:
                changes_24h[code] = round(((pts[-1] - pts[-2]) / pts[-2]) * 100.0, 3)
            else:
                changes_24h[code] = 0.0

    return rates, changes_24h, sparklines, source, upstream, rate_date


def get_rates_payload(base: str, force_refresh: bool = False) -> dict[str, Any]:
    base = base.upper()
    if base not in CURRENCY_CODES:
        base = "USD"
    now = time.time()
    with _cache_lock:
        cached = _rates_cache.get(base)
        if cached and not force_refresh and (now - cached[0]) < CACHE_TTL_RATES:
            payload = dict(cached[1])
            payload["cached"] = True
            return payload

    rates, changes_24h, sparklines, source, upstream, rate_date = _fetch_live_rates(base)
    payload = {
        "base": base,
        "rates": rates,
        "changes_24h": changes_24h,
        "sparklines": sparklines,
        "source": source,
        "upstream": upstream,
        "rate_date": rate_date,
        "fetched_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "cached": False,
    }
    with _cache_lock:
        _rates_cache[base] = (now, payload)
    return payload


def get_history_payload(base: str, target: str, range_key: str) -> dict[str, Any]:
    base = base.upper()
    target = target.upper()
    if base not in CURRENCY_CODES:
        base = "USD"
    if target not in CURRENCY_CODES:
        target = "EUR"

    range_days = {"7D": 7, "1M": 30, "3M": 90, "1Y": 365}.get(range_key.upper(), 30)
    cache_key = f"{base}:{target}:{range_days}"
    now = time.time()
    with _cache_lock:
        cached = _history_cache.get(cache_key)
        if cached and (now - cached[0]) < CACHE_TTL_HISTORY:
            return cached[1]

    points: list[dict[str, Any]] = []
    source = "offline-sim"

    if base == target:
        today = dt.date.today()
        points = [
            {"date": (today - dt.timedelta(days=i)).isoformat(), "rate": 1.0}
            for i in range(range_days, -1, -1)
        ]
        source = "identity"
    else:
        end_d = dt.date.today()
        start_d = end_d - dt.timedelta(days=range_days)
        try:
            url = (
                f"https://api.frankfurter.dev/v1/{start_d.isoformat()}..{end_d.isoformat()}"
                f"?base={urllib.parse.quote(base)}&symbols={urllib.parse.quote(target)}"
            )
            ff = _fetch_json(url)
            rate_map: dict[str, dict[str, float]] = ff.get("rates", {})
            for d_str in sorted(rate_map.keys()):
                if target in rate_map[d_str]:
                    points.append({"date": d_str, "rate": float(rate_map[d_str][target])})
            if points:
                source = "frankfurter.dev"
        except (urllib.error.URLError, TimeoutError, ValueError, KeyError):
            pass

    if len(points) < 2:
        rates_payload = get_rates_payload(base)
        current_rate = float(rates_payload["rates"].get(target, 1.0))
        points = _build_synthetic_history(base, target, current_rate, range_days)
        source = "estimated"

    values = [p["rate"] for p in points]
    first_val = values[0]
    last_val = values[-1]
    pct_change = round(((last_val - first_val) / first_val) * 100.0, 3) if first_val else 0.0

    payload = {
        "base": base,
        "target": target,
        "range": range_key.upper(),
        "source": source,
        "points": points,
        "stats": {
            "current": last_val,
            "high": max(values),
            "low": min(values),
            "avg": round(sum(values) / len(values), 6),
            "change_pct": pct_change,
        },
    }
    with _cache_lock:
        _history_cache[cache_key] = (now, payload)
    return payload


def _read_json_file(path: Path, default: Any) -> Any:
    with _state_lock:
        if not path.exists():
            return default
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return default


def _write_json_file(path: Path, data: Any) -> None:
    with _state_lock:
        path.write_text(json.dumps(data, indent=2), encoding="utf-8")


class MonitorHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, directory=str(STATIC_DIR), **kwargs)

    def log_message(self, format: str, *args: Any) -> None:
        # Concise request logging
        print(f"[{self.log_date_time_string()}] {format % args}")

    def _send_json(self, data: Any, status: int = HTTPStatus.OK) -> None:
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_body_json(self) -> dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0 or length > 65536:
            return {}
        raw = self.rfile.read(length).decode("utf-8")
        data = json.loads(raw)
        return data if isinstance(data, dict) else {}

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if path == "/api/health":
            self._send_json({
                "status": "ok",
                "timestamp": dt.datetime.now(dt.timezone.utc).isoformat(),
            })
            return

        if path == "/api/currencies":
            self._send_json({"currencies": CURRENCIES})
            return

        if path == "/api/rates":
            base = (qs.get("base") or ["USD"])[0]
            force = (qs.get("refresh") or ["0"])[0] in ("1", "true")
            self._send_json(get_rates_payload(base, force_refresh=force))
            return

        if path == "/api/history":
            base = (qs.get("base") or ["USD"])[0]
            target = (qs.get("target") or ["EUR"])[0]
            rng = (qs.get("range") or ["1M"])[0]
            self._send_json(get_history_payload(base, target, rng))
            return

        if path == "/api/alerts":
            alerts = _read_json_file(ALERTS_FILE, [])
            self._send_json({"alerts": alerts})
            return

        if path == "/api/watchlist":
            default_watch = ["EUR", "GBP", "JPY", "CNY", "CHF", "AUD", "CAD", "SGD", "HKD", "KRW"]
            watchlist = _read_json_file(WATCHLIST_FILE, default_watch)
            self._send_json({"watchlist": watchlist})
            return

        if path == "/":
            self.path = "/index.html"
        super().do_GET()

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/api/alerts":
            try:
                body = self._read_body_json()
                base = str(body.get("base", "USD")).upper()
                target = str(body.get("target", "EUR")).upper()
                condition = str(body.get("condition", "above")).lower()
                threshold = float(body.get("threshold", 0))
            except (ValueError, TypeError):
                self._send_json({"error": "Invalid alert payload"}, HTTPStatus.BAD_REQUEST)
                return

            if base not in CURRENCY_CODES or target not in CURRENCY_CODES or base == target:
                self._send_json({"error": "Invalid currency pair"}, HTTPStatus.BAD_REQUEST)
                return
            if condition not in ("above", "below") or threshold <= 0:
                self._send_json({"error": "Invalid condition or threshold"}, HTTPStatus.BAD_REQUEST)
                return

            alerts = _read_json_file(ALERTS_FILE, [])
            new_alert = {
                "id": hashlib.sha1(f"{base}{target}{time.time()}".encode()).hexdigest()[:10],
                "base": base,
                "target": target,
                "condition": condition,
                "threshold": threshold,
                "triggered": False,
                "created_at": dt.datetime.now(dt.timezone.utc).isoformat(),
            }
            alerts.append(new_alert)
            _write_json_file(ALERTS_FILE, alerts)
            self._send_json({"alert": new_alert, "alerts": alerts}, HTTPStatus.CREATED)
            return

        if path == "/api/watchlist":
            try:
                body = self._read_body_json()
                raw_list = body.get("watchlist", [])
                cleaned = [str(c).upper() for c in raw_list if str(c).upper() in CURRENCY_CODES]
                # Deduplicate preserving order
                watchlist = list(dict.fromkeys(cleaned))
            except (ValueError, TypeError):
                self._send_json({"error": "Invalid watchlist payload"}, HTTPStatus.BAD_REQUEST)
                return

            _write_json_file(WATCHLIST_FILE, watchlist)
            self._send_json({"watchlist": watchlist})
            return

        self._send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)

    def do_DELETE(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path.startswith("/api/alerts/"):
            alert_id = path.split("/api/alerts/", 1)[1].strip()
            alerts = _read_json_file(ALERTS_FILE, [])
            filtered = [a for a in alerts if a.get("id") != alert_id]
            _write_json_file(ALERTS_FILE, filtered)
            self._send_json({"alerts": filtered})
            return
        self._send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)


def run_server(host: str = "127.0.0.1", port: int | None = None) -> None:
    resolved_port = port or int(os.environ.get("PORT", "8765"))
    server = ThreadingHTTPServer((host, resolved_port), MonitorHandler)
    print(f"Currency Monitor running at http://{host}:{resolved_port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down Currency Monitor...")
    finally:
        server.server_close()


if __name__ == "__main__":
    run_server()
