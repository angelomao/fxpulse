"""Unit and API tests for FX Pulse currency monitor server."""

import http.client
import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

import server


class CurrencyMonitorServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp_dir = tempfile.TemporaryDirectory()
        tmp_path = Path(cls.tmp_dir.name)
        cls.data_dir_patch = mock.patch.object(server, "DATA_DIR", tmp_path)
        cls.alerts_patch = mock.patch.object(server, "ALERTS_FILE", tmp_path / "alerts.json")
        cls.watchlist_patch = mock.patch.object(server, "WATCHLIST_FILE", tmp_path / "watchlist.json")
        cls.data_dir_patch.start()
        cls.alerts_patch.start()
        cls.watchlist_patch.start()

        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.MonitorHandler)
        cls.port = cls.httpd.server_address[1]
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.data_dir_patch.stop()
        cls.alerts_patch.stop()
        cls.watchlist_patch.stop()
        cls.tmp_dir.cleanup()

    def setUp(self) -> None:
        with server._rate_limit_lock:
            server._rate_limit_buckets.clear()

    def request_raw(
        self,
        method: str,
        path: str,
        body: dict | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> tuple[int, dict[str, str], str]:
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        headers = dict(extra_headers or {})
        payload = None
        if body is not None:
            payload = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        conn.request(method, path, body=payload, headers=headers)
        resp = conn.getresponse()
        resp_headers = {k.lower(): v for k, v in resp.getheaders()}
        raw = resp.read().decode("utf-8")
        conn.close()
        return resp.status, resp_headers, raw

    def request(self, method: str, path: str, body: dict | None = None) -> tuple[int, dict]:
        status, _headers, raw = self.request_raw(method, path, body)
        return status, json.loads(raw)

    def test_health_and_currencies(self) -> None:
        status, headers, raw = self.request_raw("GET", "/api/health")
        health = json.loads(raw)
        self.assertEqual(status, 200)
        self.assertEqual(health["status"], "ok")
        self.assertIn("uptime_seconds", health)
        self.assertTrue(health["data_dir_writable"])
        self.assertEqual(headers.get("cache-control"), "no-store")
        self.assertEqual(headers.get("x-content-type-options"), "nosniff")
        self.assertEqual(headers.get("x-frame-options"), "DENY")
        self.assertIn("default-src 'self'", headers.get("content-security-policy", ""))

        status, curr = self.request("GET", "/api/currencies")
        self.assertEqual(status, 200)
        self.assertEqual(len(curr["currencies"]), 24)

    def test_static_security_and_cache_headers(self) -> None:
        status, headers, body = self.request_raw("GET", "/styles.css")
        self.assertEqual(status, 200)
        self.assertIn(":root", body)
        self.assertEqual(headers.get("cache-control"), "public, max-age=300")
        self.assertEqual(headers.get("x-content-type-options"), "nosniff")
        self.assertEqual(headers.get("x-frame-options"), "DENY")

    def test_rates_and_history_endpoints(self) -> None:
        status, rates_data = self.request("GET", "/api/rates?base=USD")
        self.assertEqual(status, 200)
        self.assertEqual(rates_data["base"], "USD")
        self.assertEqual(rates_data["rates"]["USD"], 1.0)
        self.assertIn("EUR", rates_data["rates"])
        self.assertIn("EUR", rates_data["sparklines"])
        self.assertGreaterEqual(len(rates_data["sparklines"]["EUR"]), 2)

        status, hist = self.request("GET", "/api/history?base=USD&target=EUR&range=1M")
        self.assertEqual(status, 200)
        self.assertEqual(hist["base"], "USD")
        self.assertEqual(hist["target"], "EUR")
        self.assertGreaterEqual(len(hist["points"]), 2)
        self.assertIn("high", hist["stats"])
        self.assertIn("low", hist["stats"])

    def test_alerts_and_watchlist_persistence(self) -> None:
        status, created = self.request(
            "POST",
            "/api/alerts",
            {"base": "USD", "target": "JPY", "condition": "above", "threshold": 150.0},
        )
        self.assertEqual(status, 201)
        alert_id = created["alert"]["id"]
        self.assertEqual(len(created["alerts"]), 1)

        status, listed = self.request("GET", "/api/alerts")
        self.assertEqual(status, 200)
        self.assertEqual(len(listed["alerts"]), 1)

        status, deleted = self.request("DELETE", f"/api/alerts/{alert_id}")
        self.assertEqual(status, 200)
        self.assertEqual(len(deleted["alerts"]), 0)

        status, bad = self.request(
            "POST",
            "/api/alerts",
            {"base": "USD", "target": "USD", "condition": "above", "threshold": 1.0},
        )
        self.assertEqual(status, 400)
        self.assertIn("error", bad)

        status, wl = self.request("POST", "/api/watchlist", {"watchlist": ["EUR", "GBP", "INVALID"]})
        self.assertEqual(status, 200)
        self.assertEqual(wl["watchlist"], ["EUR", "GBP"])

    def test_rate_limiting_and_health_exemption(self) -> None:
        with mock.patch.object(server, "RATE_LIMIT_PER_MIN", 2):
            ip_hdr = {"X-Forwarded-For": "203.0.113.42"}
            s1, _, _ = self.request_raw("GET", "/api/currencies", extra_headers=ip_hdr)
            s2, _, _ = self.request_raw("GET", "/api/currencies", extra_headers=ip_hdr)
            s3, h3, _ = self.request_raw("GET", "/api/currencies", extra_headers=ip_hdr)
            self.assertEqual(s1, 200)
            self.assertEqual(s2, 200)
            self.assertEqual(s3, 429)
            self.assertEqual(h3.get("retry-after"), "60")

            # Health checks should never be rate-limited
            sh, _, _ = self.request_raw("GET", "/api/health", extra_headers=ip_hdr)
            self.assertEqual(sh, 200)

    def test_api_key_sentinel_resolution(self) -> None:
        self.assertEqual(server._resolve_api_key(""), "")
        self.assertEqual(server._resolve_api_key("UNSET"), "")
        self.assertEqual(server._resolve_api_key(" none "), "")
        self.assertEqual(server._resolve_api_key("abc123"), "abc123")


if __name__ == "__main__":
    unittest.main()
