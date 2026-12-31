from __future__ import annotations

import json
import os
import re
import sqlite3
import threading
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from imfi_sync import DB_PATH, ensure_data, load_meta

HOST = os.environ.get("IMFI_HOST", "127.0.0.1")
PORT = int(os.environ.get("IMFI_PORT", "8788"))
ALLOWED_ORIGINS = {
    origin.strip().rstrip("/")
    for origin in os.environ.get("IMFI_ALLOWED_ORIGINS", "*").split(",")
    if origin.strip()
}

_SKIP_NAME_RE = re.compile(r"^(sub[\s-]*total|grand[\s-]*total|total\b|net\s+receivables)", re.I)

_CATEGORY_RULES: list[tuple[str, str, re.Pattern[str]]] = [
    ("Large & Mid Cap", "Equity", re.compile(r"large\s*(?:&|and)\s*mid\s*cap", re.I)),
    ("Large Cap", "Equity", re.compile(r"large\s*cap|bluechip|top\s*100", re.I)),
    ("Mid Cap", "Equity", re.compile(r"mid\s*cap", re.I)),
    ("Small Cap", "Equity", re.compile(r"small\s*cap", re.I)),
    ("Flexi Cap", "Equity", re.compile(r"flexi\s*cap", re.I)),
    ("Multi Cap", "Equity", re.compile(r"multi\s*cap", re.I)),
    ("ELSS", "Equity", re.compile(r"\belss\b|tax\s*saver|equity\s*linked\s*saving", re.I)),
    ("Index / ETF", "Equity", re.compile(r"\bindex\b|\betf\b|nifty|sensex", re.I)),
    ("Focused", "Equity", re.compile(r"\bfocused\b", re.I)),
    ("Value / Contra", "Equity", re.compile(r"\bvalue\b|\bcontra\b", re.I)),
    ("Hybrid", "Hybrid", re.compile(r"hybrid|balanced|arbitrage|equity\s*savings|multi\s*asset|dynamic\s*asset", re.I)),
    ("Debt / Liquid", "Debt", re.compile(r"liquid|overnight|ultra\s*short|low\s*duration|short\s*duration|corporate\s*bond|gilt|money\s*market|banking\s*(?:&|and)\s*psu|dynamic\s*bond|credit\s*risk|floater|bond|debt|income\s*fund|fixed\s*maturity", re.I)),
    ("Sectoral / Thematic", "Equity", re.compile(r"sectoral|thematic|pharma|health|infra|bank|financ|tech|it\s+fund|digital|consum|energy|power|auto|manu|psu|defence|esg|mnc|dividend\s*yield|opportunities|business\s*cycle|quant|momentum", re.I)),
    ("Equity", "Equity", re.compile(r"\bequity\b", re.I)),
]

_AMC_LABELS = {
    "360one": "360 ONE",
    "absl": "Aditya Birla Sun Life",
    "barodabnp": "Baroda BNP Paribas",
    "boi": "Bank of India",
    "canararobeco": "Canara Robeco",
    "dsp": "DSP",
    "hdfc": "HDFC",
    "hsbc": "HSBC",
    "icici": "ICICI Prudential",
    "jmfinancial": "JM Financial",
    "lic": "LIC",
    "mirae": "Mirae Asset",
    "motilal": "Motilal Oswal",
    "nippon": "Nippon India",
    "pgim": "PGIM India",
    "ppfas": "PPFAS (Parag Parikh)",
    "sbi": "SBI",
    "uti": "UTI",
}

_sync_lock = threading.Lock()
_catalog_cache: list[dict] | None = None


_BOILERPLATE_PAREN_RE = re.compile(
    r"(?:"
    r"\b(?:an?\s+open[\s-]*end(?:ed)?|an?\s+interval|a\s+close[\s-]*end(?:ed)?|close\s*-\s*end(?:ed)?|a\s+debt\s+oriented)\b"
    r"|\b(?:formerly\s+known\s+as|formerly|erstwhile|previously\s+known\s+as)\b"
    r"|\bfundamental\s+attributes\s+and\s+name\b"
    r"|\b(?:the\s+)?scheme\s+has\s+(?:1|one|\d+)\s+segregated\s+portfolio\b"
    r"|\binterest\s+rate\s+risk\b"
    r"|\bmacaulay\s+duration\b"
    r")",
    re.I,
)

_TRAILING_DESC_RE = re.compile(
    r"\s*(?:"
    r"(?:[-–—]\s*)?\b(?:an?\s+open[\s-]*end(?:ed)?|an?\s+interval|a\s+close[\s-]*end(?:ed)?)\b.*$"
    r"|\b(?:a\s+)?relatively\s+(?:low|moderate|high)\s+interest\s+rate\s+risk\b.*$"
    r"|\berstwhile\b.*$"
    r"|\binvesting\s+in\s+physical\s+(?:gold|silver)\b.*$"
    r")",
    re.I,
)


def _strip_boilerplate_parens(text: str) -> str:
    """Remove balanced (...) or [...] blocks that contain SEBI/disclosure boilerplate."""
    out: list[str] = []
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if ch in "([":
            close_ch = ")" if ch == "(" else "]"
            depth = 1
            j = i + 1
            while j < n and depth > 0:
                if text[j] == ch:
                    depth += 1
                elif text[j] == close_ch:
                    depth -= 1
                j += 1
            if _BOILERPLATE_PAREN_RE.search(text[i:j]):
                i = j
                continue
        out.append(ch)
        i += 1
    return "".join(out)


def _clean_scheme_name(raw_name: str) -> str:
    """Strip SEBI scheme-type descriptions, erstwhile notes, and boilerplate while keeping real names intact."""
    cleaned = _strip_boilerplate_parens(raw_name)
    cleaned = _TRAILING_DESC_RE.sub("", cleaned)
    cleaned = re.sub(r"\s+Portfolio\s+Statement\s*$", "", cleaned, flags=re.I)
    cleaned = re.sub(r"[\^\$\*#]+\s*$", "", cleaned)
    if cleaned.count("(") < cleaned.count(")") or cleaned.count("[") < cleaned.count("]"):
        cleaned = re.sub(r"\s*[)\]]+\s*$", "", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" -–—.,;:")
    cleaned = re.sub(r"^HSBC Mutual Fund\s+(HSBC\s+.+?)\s+\1$", r"\1", cleaned, flags=re.I)
    return cleaned or raw_name.strip()


def _format_amc(amc_slug: str) -> str:
    if amc_slug in _AMC_LABELS:
        return _AMC_LABELS[amc_slug]
    return amc_slug.replace("-", " ").replace("_", " ").title()


def _classify_scheme(name: str) -> tuple[str, str]:
    for category, asset_class, pattern in _CATEGORY_RULES:
        if pattern.search(name):
            return category, asset_class
    return "Other", "Other"


def _connect_ro() -> sqlite3.Connection:
    con = sqlite3.connect(f"file:{DB_PATH.as_posix()}?mode=ro", uri=True, check_same_thread=False)
    con.row_factory = sqlite3.Row
    return con


_RANGE_MONTHS: tuple[tuple[str, int], ...] = (("1M", 1), ("3M", 3), ("6M", 6), ("1Y", 12))
_MAX_STALE_MONTHS = 2


def _period_to_months(period: str) -> int:
    year_str, month_str = period.split("-")
    return int(year_str) * 12 + (int(month_str) - 1)


def _shift_period_months(period: str, delta: int) -> str:
    total = _period_to_months(period) + delta
    return f"{total // 12}-{(total % 12) + 1:02d}"


def _find_closest_period_on_or_before(
    sorted_desc_periods: list[str],
    target_period: str,
    max_stale_months: int = _MAX_STALE_MONTHS,
) -> str | None:
    target_months = _period_to_months(target_period)
    for period in sorted_desc_periods:
        p_months = _period_to_months(period)
        if p_months <= target_months:
            return period if target_months - p_months <= max_stale_months else None
    return None


def _compute_eligible_ranges(periods_csv: str | None, anchor_period: str | None) -> list[str]:
    if not periods_csv or not anchor_period:
        return []
    periods = sorted((p for p in periods_csv.split(",") if p), reverse=True)
    eligible: list[str] = []
    for label, months in _RANGE_MONTHS:
        latest = _find_closest_period_on_or_before(periods, anchor_period)
        previous = _find_closest_period_on_or_before(periods, _shift_period_months(anchor_period, -months))
        if latest and previous and latest != previous:
            eligible.append(label)
    return eligible


def _build_catalog() -> list[dict]:
    global _catalog_cache
    con = _connect_ro()
    try:
        max_period = con.execute("SELECT MAX(period) FROM files").fetchone()[0]
        cutoff_15m = _shift_period_months(max_period, -15) if max_period else None
        if cutoff_15m:
            rows = con.execute(
                """
                SELECT s.scheme_id, s.amc, s.name, MAX(h.period) AS latest_period,
                       GROUP_CONCAT(DISTINCT h.period) AS periods_csv
                FROM schemes s
                JOIN holdings h ON h.scheme_id = s.scheme_id
                GROUP BY s.scheme_id
                HAVING MAX(h.period) >= ?
                ORDER BY s.amc, s.name
                """,
                (cutoff_15m,),
            ).fetchall()
        else:
            rows = con.execute(
                """
                SELECT s.scheme_id, s.amc, s.name, MAX(h.period) AS latest_period,
                       GROUP_CONCAT(DISTINCT h.period) AS periods_csv
                FROM schemes s
                JOIN holdings h ON h.scheme_id = s.scheme_id
                GROUP BY s.scheme_id
                ORDER BY s.amc, s.name
                """
            ).fetchall()
    finally:
        con.close()

    schemes: list[dict] = []
    for row in rows:
        raw_name = row["name"] or ""
        display_name = _clean_scheme_name(raw_name)
        category, asset_class = _classify_scheme(display_name)
        schemes.append(
            {
                "code": str(row["scheme_id"]),
                "name": display_name,
                "amc": _format_amc(row["amc"] or ""),
                "plan": "Disclosure",
                "option": "Consolidated",
                "category": category,
                "asset_class": asset_class,
                "latest_period": row["latest_period"],
                "eligible_ranges": _compute_eligible_ranges(row["periods_csv"], max_period),
            }
        )
    _catalog_cache = schemes
    return schemes


def _get_catalog() -> list[dict]:
    return _catalog_cache if _catalog_cache is not None else _build_catalog()


def _get_meta() -> dict:
    meta = load_meta()
    con = _connect_ro()
    try:
        scheme_count = con.execute("SELECT COUNT(*) FROM schemes").fetchone()[0]
        amc_count = con.execute("SELECT COUNT(DISTINCT amc) FROM schemes").fetchone()[0]
        min_period, max_period, period_count = con.execute(
            "SELECT MIN(period), MAX(period), COUNT(DISTINCT period) FROM files"
        ).fetchone()
    finally:
        con.close()

    return {
        **meta,
        "scheme_count": scheme_count,
        "amc_count": amc_count,
        "earliest_period": min_period,
        "latest_period": max_period,
        "period_count": period_count,
    }


def _get_periods(scheme_id: int) -> dict:
    con = _connect_ro()
    try:
        rows = con.execute(
            "SELECT DISTINCT period FROM holdings WHERE scheme_id = ? AND period IS NOT NULL ORDER BY period DESC",
            (scheme_id,),
        ).fetchall()
    finally:
        con.close()
    return {
        "amfi_code": str(scheme_id),
        "periods": [{"as_of": row["period"]} for row in rows],
    }


def _get_holdings(scheme_id: int, period: str) -> dict | None:
    con = _connect_ro()
    try:
        scheme = con.execute(
            "SELECT scheme_id, amc, name FROM schemes WHERE scheme_id = ?",
            (scheme_id,),
        ).fetchone()
        if not scheme:
            return None

        rows = con.execute(
            """
            SELECT as_on, section, name, isin, quantity, market_value_lakh, pct_nav
            FROM holdings
            WHERE scheme_id = ? AND period = ?
            """,
            (scheme_id, period),
        ).fetchall()
    finally:
        con.close()

    total_value_lakh = 0.0
    as_on_date = period
    merged: dict[str, dict] = {}

    for row in rows:
        mv_lakh = row["market_value_lakh"]
        if isinstance(mv_lakh, (int, float)):
            total_value_lakh += mv_lakh

        if row["as_on"]:
            as_on_date = row["as_on"]

        section = (row["section"] or "").strip()
        if "equity" not in section.lower():
            continue

        name = (row["name"] or "").strip()
        if not name or _SKIP_NAME_RE.match(name):
            continue

        isin = (row["isin"] or "").strip() or None
        qty = float(row["quantity"]) if isinstance(row["quantity"], (int, float)) else None
        pct_nav = float(row["pct_nav"]) if isinstance(row["pct_nav"], (int, float)) else 0.0
        mv_crore = float(mv_lakh) / 100.0 if isinstance(mv_lakh, (int, float)) else None

        key = isin or f"name:{name}"
        if key not in merged:
            merged[key] = {
                "isin": isin,
                "name": name,
                "holding_pct": pct_nav,
                "quantity": qty,
                "market_value_crore": mv_crore,
            }
        else:
            existing = merged[key]
            existing["holding_pct"] += pct_nav
            if qty is not None:
                existing["quantity"] = (existing["quantity"] or 0.0) + qty
            if mv_crore is not None:
                existing["market_value_crore"] = (existing["market_value_crore"] or 0.0) + mv_crore

    holdings = sorted(
        merged.values(),
        key=lambda item: (item["market_value_crore"] if item["market_value_crore"] is not None else item["holding_pct"]),
        reverse=True,
    )

    return {
        "amfi_code": str(scheme_id),
        "scheme_name": _clean_scheme_name(scheme["name"] or ""),
        "as_of": as_on_date,
        "period": period,
        "total_aum_crore": round(total_value_lakh / 100.0, 2) if total_value_lakh > 0 else None,
        "holdings": holdings,
    }


class ImfiHandler(BaseHTTPRequestHandler):
    def _send_cors_headers(self) -> None:
        if "*" in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", "*")
        else:
            origin = (self.headers.get("Origin") or "").rstrip("/")
            if origin in ALLOWED_ORIGINS:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Max-Age", "86400")

    def _send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self._send_cors_headers()
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._send_cors_headers()
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path.rstrip("/")
        qs = urllib.parse.parse_qs(parsed.query)

        try:
            if path == "/api/imfi/meta":
                self._send_json(200, _get_meta())
                return

            if path == "/api/imfi/schemes":
                self._send_json(200, {"schemes": _get_catalog()})
                return

            match_periods = re.fullmatch(r"/api/imfi/periods/(\d+)", path)
            if match_periods:
                self._send_json(200, _get_periods(int(match_periods.group(1))))
                return

            match_holdings = re.fullmatch(r"/api/imfi/holdings/(\d+)", path)
            if match_holdings:
                scheme_id = int(match_holdings.group(1))
                as_of = (qs.get("as_of") or [None])[0]
                if not as_of:
                    periods = _get_periods(scheme_id)["periods"]
                    if not periods:
                        self._send_json(404, {"error": "No periods found for scheme"})
                        return
                    as_of = periods[0]["as_of"]
                data = _get_holdings(scheme_id, as_of)
                if data is None:
                    self._send_json(404, {"error": "Scheme not found"})
                    return
                self._send_json(200, data)
                return

            self._send_json(404, {"error": f"Unknown endpoint: {path}"})
        except Exception as exc:
            self._send_json(500, {"error": str(exc)})

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path.rstrip("/")
        if path == "/api/imfi/sync":
            with _sync_lock:
                meta = ensure_data()
                _build_catalog()
            self._send_json(200, {"status": "ok", "meta": meta})
            return
        self._send_json(404, {"error": f"Unknown endpoint: {path}"})

    def log_message(self, fmt: str, *args) -> None:
        print(f"[imfi-server] {self.address_string()} - {fmt % args}", flush=True)


def main() -> None:
    print("[imfi-server] Checking local IMFI SQLite database...", flush=True)
    ensure_data()
    schemes = _build_catalog()
    print(f"[imfi-server] Loaded {len(schemes)} active schemes (last 15 months) from {DB_PATH}", flush=True)
    server = ThreadingHTTPServer((HOST, PORT), ImfiHandler)
    print(f"[imfi-server] Listening on http://{HOST}:{PORT}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[imfi-server] Shutting down.", flush=True)
        server.server_close()


if __name__ == "__main__":
    main()
