#!/usr/bin/env python3
"""Zero-dependency HTTP/HTTPS server for GolfSwing Studio Pro."""

from __future__ import annotations

import argparse
import ipaddress
import json
import mimetypes
import os
import re
import socket
import ssl
import subprocess
import sys
import urllib.error
import urllib.request
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

ROOT_DIR = Path(__file__).resolve().parent

EXTRA_MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".mov": "video/quicktime",
    ".m4v": "video/x-m4v",
}

for ext, mime in EXTRA_MIME_TYPES.items():
    mimetypes.add_type(mime, ext)


def detect_lan_ip() -> str:
    """Return a best-effort local LAN IPv4 address for mobile device testing."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("8.8.8.8", 80))
            ip = sock.getsockname()[0]
            if not ipaddress.ip_address(ip).is_loopback:
                return ip
    except OSError:
        pass
    try:
        hostname_ips = socket.gethostbyname_ex(socket.gethostname())[2]
        for ip in hostname_ips:
            if not ip.startswith("127."):
                return ip
    except OSError:
        pass
    return "127.0.0.1"


def ensure_self_signed_cert(cert_dir: Path) -> tuple[Path, Path]:
    """Generate a self-signed certificate for local LAN HTTPS if missing."""
    cert_dir.mkdir(parents=True, exist_ok=True)
    cert_file = cert_dir / "server.crt"
    key_file = cert_dir / "server.key"
    if cert_file.exists() and key_file.exists():
        return cert_file, key_file

    lan_ip = detect_lan_ip()
    san = f"DNS:localhost,IP:127.0.0.1,IP:{lan_ip}"
    cmd = [
        "openssl",
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-sha256",
        "-days",
        "365",
        "-nodes",
        "-keyout",
        str(key_file),
        "-out",
        str(cert_file),
        "-subj",
        "/CN=SwingLabPro",
        "-addext",
        f"subjectAltName={san}",
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return cert_file, key_file


def call_gemini_multimodal(payload: dict[str, Any], api_key: str) -> dict[str, Any]:
    """Call Gemini generateContent API with keyframes and swing metrics."""
    model = str(payload.get("model") or "gemini-2.5-flash").strip()
    if not re.fullmatch(r"[a-zA-Z0-9._-]+", model):
        model = "gemini-2.5-flash"

    angle_label = "後方 (Down-the-Line)" if payload.get("angle") == "dtl" else "正面 (Face-On)"
    pro_name = "ローリー・マキロイ (Rory McIlroy)" if payload.get("proTarget") == "rory" else "ネリー・コルダ (Nelly Korda)"
    club = str(payload.get("club") or "ドライバー")
    metrics = payload.get("metrics") or {}
    keyframes = payload.get("keyframes") or []

    prompt = (
        f"あなたはツアープロコーチ兼バイオメカニクス解析官です。\n"
        f"撮影アングル: {angle_label}\n"
        f"比較基準プロ: {pro_name}\n"
        f"クラブ: {club}\n"
        f"計測データ: {json.dumps(metrics, ensure_ascii=False)}\n\n"
        "添付されたキーフレーム画像（アドレス〜フィニッシュ）と計測データを総合的に解析し、"
        "必ず以下のJSON形式のみで日本語回答してください（Markdown記法や余計な前置きは不要）。\n"
        "{\n"
        '  "summary": "全体講評（2〜3文）",\n'
        '  "improvements": [\n'
        "    {\n"
        '      "title": "改善点タイトル",\n'
        '      "priority": "high | medium | low",\n'
        '      "phase": "P1〜P9のいずれか",\n'
        '      "cause": "原因のバイオメカニクス的説明",\n'
        '      "advice": "今日からできる具体的な修正アドバイス"\n'
        "    }\n"
        "  ],\n"
        '  "drillQueries": [\n'
        "    {\n"
        '      "title": "おすすめ練習動画タイトル案",\n'
        '      "query": "YouTube検索用日本語キーワード",\n'
        '      "reason": "この動画が効く理由"\n'
        "    }\n"
        "  ]\n"
        "}"
    )

    parts: list[dict[str, Any]] = [{"text": prompt}]
    for frame in keyframes[:6]:
        if isinstance(frame, dict) and isinstance(frame.get("dataUrl"), str):
            raw_url = frame["dataUrl"]
            if "," in raw_url:
                header, b64_data = raw_url.split(",", 1)
                mime_match = re.search(r"data:([^;]+);base64", header)
                mime_type = mime_match.group(1) if mime_match else "image/jpeg"
                if frame.get("label"):
                    parts.append({"text": f"[キーフレーム: {frame['label']}]"})
                parts.append({"inline_data": {"mime_type": mime_type, "data": b64_data}})

    body = {
        "contents": [{"parts": parts}],
        "generationConfig": {
            "temperature": 0.35,
            "responseMimeType": "application/json",
        },
    }

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": api_key,
        },
        method="POST",
    )

    with urllib.request.urlopen(req, timeout=45) as resp:
        raw = json.loads(resp.read().decode("utf-8"))

    text = ""
    candidates = raw.get("candidates") or []
    if candidates:
        cand_parts = candidates[0].get("content", {}).get("parts") or []
        for part in cand_parts:
            if "text" in part:
                text += part["text"]

    parsed = json.loads(text) if text.strip() else {}
    return {"mode": "gemini", "configured": True, "model": model, "result": parsed}


class GolfSwingHandler(SimpleHTTPRequestHandler):
    """Static file + Range streaming + lightweight JSON API handler."""

    server_version = "SwingLabPro/1.0"

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, directory=str(ROOT_DIR), **kwargs)

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-cache" if self.path.startswith("/api/") else "public, max-age=0")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def send_json(self, status: int, data: dict[str, Any]) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/api/health":
            self.send_json(
                HTTPStatus.OK,
                {
                    "status": "ok",
                    "geminiConfigured": bool(os.environ.get("GEMINI_API_KEY")),
                    "version": "1.0.0",
                },
            )
            return

        range_header = self.headers.get("Range")
        if range_header and not parsed.path.startswith("/api/"):
            if self._serve_range(parsed.path, range_header):
                return

        super().do_GET()

    def _serve_range(self, req_path: str, range_header: str) -> bool:
        rel_path = req_path.lstrip("/") or "index.html"
        fs_path = (ROOT_DIR / rel_path).resolve()
        try:
            fs_path.relative_to(ROOT_DIR)
        except ValueError:
            self.send_error(HTTPStatus.FORBIDDEN)
            return True

        if not fs_path.is_file():
            return False

        file_size = fs_path.stat().st_size
        match = re.match(r"bytes=(\d*)-(\d*)", range_header.strip())
        if not match:
            return False

        start_s, end_s = match.groups()
        if not start_s and not end_s:
            return False

        if start_s:
            start = int(start_s)
            end = int(end_s) if end_s else file_size - 1
        else:
            suffix = int(end_s)
            start = max(0, file_size - suffix)
            end = file_size - 1

        if start >= file_size or end < start:
            self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
            self.send_header("Content-Range", f"bytes */{file_size}")
            self.end_headers()
            return True

        end = min(end, file_size - 1)
        length = end - start + 1
        ctype = self.guess_type(str(fs_path))

        self.send_response(HTTPStatus.PARTIAL_CONTENT)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
        self.send_header("Content-Length", str(length))
        self.end_headers()

        with fs_path.open("rb") as f:
            f.seek(start)
            remaining = length
            while remaining > 0:
                chunk = f.read(min(65536, remaining))
                if not chunk:
                    break
                self.wfile.write(chunk)
                remaining -= len(chunk)
        return True

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path != "/api/analyze":
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})
            return

        content_length = int(self.headers.get("Content-Length") or 0)
        if content_length > 15 * 1024 * 1024:
            self.send_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": "Payload too large"})
            return

        try:
            raw_body = self.rfile.read(content_length)
            payload = json.loads(raw_body.decode("utf-8")) if raw_body else {}
        except (ValueError, UnicodeDecodeError):
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON body"})
            return

        api_key = str(payload.get("apiKey") or os.environ.get("GEMINI_API_KEY") or "").strip()
        if not api_key:
            self.send_json(HTTPStatus.OK, {"mode": "local", "configured": False})
            return

        try:
            result = call_gemini_multimodal(payload, api_key)
            self.send_json(HTTPStatus.OK, result)
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="replace")[:400]
            self.send_json(
                HTTPStatus.OK,
                {
                    "mode": "local",
                    "configured": True,
                    "error": f"Gemini API error ({exc.code}): {err_body}",
                },
            )
        except Exception as exc:  # noqa: BLE001
            self.send_json(
                HTTPStatus.OK,
                {
                    "mode": "local",
                    "configured": True,
                    "error": f"Gemini fallback: {exc}",
                },
            )

    def log_message(self, format: str, *args: Any) -> None:
        sys.stderr.write(f"[SwingLab] {self.address_string()} - {format % args}\n")


def main() -> None:
    parser = argparse.ArgumentParser(description="GolfSwing Studio Pro Server")
    parser.add_argument("--host", default="0.0.0.0", help="Bind host (default: 0.0.0.0)")
    parser.add_argument("--port", type=int, default=8080, help="Bind port (default: 8080)")
    parser.add_argument("--https", action="store_true", help="Enable HTTPS using self-signed certificate")
    args = parser.parse_args()

    httpd = ThreadingHTTPServer((args.host, args.port), GolfSwingHandler)
    scheme = "http"

    if args.https:
        cert_file, key_file = ensure_self_signed_cert(ROOT_DIR / ".certs")
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(certfile=str(cert_file), keyfile=str(key_file))
        httpd.socket = ctx.wrap_socket(httpd.socket, server_side=True)
        scheme = "https"

    lan_ip = detect_lan_ip()
    print("=" * 56)
    print("  SwingLab Pro — Golf Swing Analyzer (Galaxy S23 Ultra)")
    print(f"  Local : {scheme}://127.0.0.1:{args.port}")
    print(f"  Mobile: {scheme}://{lan_ip}:{args.port}")
    print(f"  Gemini: {'Configured' if os.environ.get('GEMINI_API_KEY') else 'Local Biomechanics Mode'}")
    print("=" * 56)
    sys.stdout.flush()

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down...")
        httpd.server_close()


if __name__ == "__main__":
    main()
