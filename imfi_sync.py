from __future__ import annotations

import datetime as dt
import json
import os
import sqlite3
import urllib.request
from pathlib import Path
from typing import Callable, Optional

import zstandard as zstd

REPO = "captn3m0/india-mutual-funds-info"
RELEASES_API = f"https://api.github.com/repos/{REPO}/releases?per_page=5"
AMFI_CSV_URL = f"https://raw.githubusercontent.com/{REPO}/main/amfi_funds.csv"

ROOT_DIR = Path(__file__).resolve().parent
DATA_DIR = ROOT_DIR / "data"
DB_PATH = DATA_DIR / "portfolio.db"
AMFI_CSV_PATH = DATA_DIR / "amfi_funds.csv"
META_PATH = DATA_DIR / "meta.json"

USER_AGENT = "mf-intelligence-web-imfi/1.0"


def _request(url: str, accept: str = "application/octet-stream") -> urllib.request.Request:
    return urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": accept,
        },
    )


def fetch_latest_release() -> dict:
    with urllib.request.urlopen(_request(RELEASES_API, "application/vnd.github+json"), timeout=30) as resp:
        releases = json.loads(resp.read().decode("utf-8"))
    for release in releases:
        for asset in release.get("assets", []):
            if asset.get("name") == "portfolio.db.zst":
                return {
                    "tag": release["tag_name"],
                    "published_at": release.get("published_at"),
                    "asset_url": asset["browser_download_url"],
                    "asset_size": asset.get("size", 0),
                }
    raise RuntimeError("Could not find a release with portfolio.db.zst")


def load_meta() -> dict:
    if not META_PATH.exists():
        return {}
    try:
        return json.loads(META_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _download_file(
    url: str,
    dest: Path,
    on_progress: Optional[Callable[[str], None]] = None,
    max_retries: int = 5,
) -> None:
    tmp = dest.with_suffix(dest.suffix + ".part")
    for attempt in range(1, max_retries + 1):
        downloaded = tmp.stat().st_size if tmp.exists() else 0
        req = _request(url)
        if downloaded > 0:
            req.add_header("Range", f"bytes={downloaded}-")
        try:
            with urllib.request.urlopen(req, timeout=180) as resp:
                status = getattr(resp, "status", 200)
                if downloaded > 0 and status == 206:
                    mode = "ab"
                    remaining = int(resp.headers.get("Content-Length") or 0)
                    total = downloaded + remaining
                else:
                    downloaded = 0
                    mode = "wb"
                    total = int(resp.headers.get("Content-Length") or 0)

                last_pct = int(downloaded * 100 / total) if total > 0 else -1
                with tmp.open(mode) as out:
                    while True:
                        chunk = resp.read(512 * 1024)
                        if not chunk:
                            break
                        out.write(chunk)
                        downloaded += len(chunk)
                        if total > 0:
                            pct = int(downloaded * 100 / total)
                            if pct >= last_pct + 10 or pct == 100:
                                last_pct = pct
                                msg = f"Downloading {dest.name}: {pct}% ({downloaded / 1_048_576:.1f}/{total / 1_048_576:.1f} MB)"
                                if on_progress:
                                    on_progress(msg)
                                else:
                                    print(msg, flush=True)
            os.replace(tmp, dest)
            return
        except Exception as exc:
            if attempt >= max_retries:
                raise
            msg = f"Download interrupted ({exc}); resuming attempt {attempt + 1}/{max_retries}..."
            if on_progress:
                on_progress(msg)
            else:
                print(msg, flush=True)


def _decompress_zst(src: Path, dest: Path) -> None:
    tmp = dest.with_suffix(dest.suffix + ".tmp")
    dctx = zstd.ZstdDecompressor()
    with src.open("rb") as inp, tmp.open("wb") as out:
        dctx.copy_stream(inp, out, read_size=1024 * 1024, write_size=1024 * 1024)
    os.replace(tmp, dest)


def ensure_indexes(on_progress: Optional[Callable[[str], None]] = None) -> None:
    if not DB_PATH.exists():
        return
    log = on_progress or (lambda msg: print(msg, flush=True))
    con = sqlite3.connect(str(DB_PATH))
    try:
        exists = con.execute(
            "SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_holdings_scheme_period'"
        ).fetchone()
        if not exists:
            log("Building SQLite index idx_holdings_scheme_period (one-time)...")
            con.execute(
                "CREATE INDEX IF NOT EXISTS idx_holdings_scheme_period ON holdings(scheme_id, period)"
            )
            con.commit()
            log("SQLite index ready.")
    finally:
        con.close()


def ensure_data(
    force: bool = False,
    on_progress: Optional[Callable[[str], None]] = None,
) -> dict:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    current = load_meta()
    log = on_progress or (lambda msg: print(msg, flush=True))

    need_db = force or not DB_PATH.exists()
    latest = None
    try:
        latest = fetch_latest_release()
        if not need_db and latest["tag"] != current.get("tag"):
            need_db = True
    except Exception as exc:
        if DB_PATH.exists() and AMFI_CSV_PATH.exists():
            log(f"Warning: could not check latest release ({exc}); using cached {current.get('tag', 'local')} DB.")
            ensure_indexes(on_progress=log)
            return current
        raise

    if need_db and latest is not None:
        zst_path = DATA_DIR / "portfolio.db.zst"
        log(f"Syncing {REPO} release {latest['tag']}...")
        _download_file(latest["asset_url"], zst_path, on_progress=log)
        log("Decompressing portfolio.db.zst -> portfolio.db...")
        _decompress_zst(zst_path, DB_PATH)
        try:
            zst_path.unlink()
        except OSError:
            pass
    else:
        log(f"portfolio.db is up to date ({current.get('tag', 'unknown')}).")

    ensure_indexes(on_progress=log)

    if force or not AMFI_CSV_PATH.exists() or need_db:
        log("Downloading amfi_funds.csv...")
        _download_file(AMFI_CSV_URL, AMFI_CSV_PATH, on_progress=lambda _: None)

    meta = {
        "repo": REPO,
        "tag": latest["tag"] if latest else current.get("tag"),
        "published_at": latest["published_at"] if latest else current.get("published_at"),
        "synced_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "db_size_bytes": DB_PATH.stat().st_size if DB_PATH.exists() else 0,
    }
    META_PATH.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    log(f"Sync complete: {meta['tag']} ({meta['db_size_bytes'] / 1_048_576:.1f} MB SQLite)")
    return meta


if __name__ == "__main__":
    ensure_data()
