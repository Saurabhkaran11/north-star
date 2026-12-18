"""Local dashboard: the Inspector's scorecards and the Broker's receipts in a browser.

Read-only. It serves one page and one JSON endpoint from the same data files the agents
write, on this machine only.

Run:  python scripts/dashboard.py            then open http://127.0.0.1:8200
      NORTHSTAR_DATA_DIR=/some/dir python scripts/dashboard.py     to show other data
"""

from __future__ import annotations

import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from northstar import config, store  # noqa: E402

PORT = int(os.environ.get("NORTHSTAR_DASHBOARD_PORT", "8200"))
PAGE = config.REPO_ROOT / "dashboard" / "index.html"


def snapshot() -> dict:
    return {
        "scorecards": store.load_scorecards(),
        "jobs": store.load_jobs(),
        "names": {entry.address: entry.name for entry in store.load_registry()},
    }


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802 (name fixed by http.server)
        if self.path in ("/", "/index.html"):
            self._send(200, "text/html; charset=utf-8", PAGE.read_bytes())
        elif self.path == "/api/data":
            self._send(200, "application/json", json.dumps(snapshot()).encode())
        else:
            self._send(404, "text/plain; charset=utf-8", b"Not found")

    def _send(self, status: int, content_type: str, body: bytes):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        # Agent replies are untrusted text; the page only ever inserts them as text.
        self.send_header("Content-Security-Policy", "default-src 'self'; img-src data:; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'unsafe-inline'")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    print(f"North Star dashboard: http://127.0.0.1:{PORT}  (data from {config.DATA_DIR})", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
