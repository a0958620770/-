#!/usr/bin/env python3
"""
Build standalone self-contained Python 3 desktop launcher public/Siheyuan3D.py
embedding dist/index.html (gzip + base64) inside a single .py script.

Compatible with Python 3.6 through Python 3.13+ on Windows, macOS, and Linux:
- Zero PEP 585 type annotations or future imports.
- Safe UTF-8 / Windows console printing (never throws UnicodeEncodeError on cp950/cp936/cp1252).
- Uses native pywebview window when installed, else launches Edge/Chrome --app or default browser.
"""

import base64
import gzip
import re
import textwrap
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST_HTML = ROOT / "dist" / "index.html"
PY_PATH = ROOT / "public" / "Siheyuan3D.py"

TEMPLATE = '''#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
京華四合院 · 3D 建築景觀模型（單檔離線 Python 桌面啟動器）

執行方式:
    python Siheyuan3D.py
    或 py Siheyuan3D.py

進階原生桌面視窗（完全不經外部瀏覽器）:
    pip install pywebview
    python Siheyuan3D.py
"""

import base64
import gzip
import http.server
import os
import shutil
import socketserver
import subprocess
import sys
import threading
import time
import traceback
import webbrowser

TITLE = "京華四合院 · 3D 建築景觀模型"

PAYLOAD_GZIP_B64 = """
__PAYLOAD_B64__
"""


def setup_stdio():
    for stream in (sys.stdout, sys.stderr):
        if stream is not None and hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:
                pass


def safe_print(msg):
    if sys.stdout is None:
        return
    try:
        print(msg)
    except Exception:
        try:
            enc = getattr(sys.stdout, "encoding", None) or "ascii"
            print(msg.encode(enc, errors="replace").decode(enc, errors="replace"))
        except Exception:
            pass


def show_error_box(title, message):
    safe_print("[" + title + "] " + message)
    if sys.platform.startswith("win"):
        try:
            import ctypes

            ctypes.windll.user32.MessageBoxW(0, message, title, 0x10)
        except Exception:
            pass


def decode_html_payload():
    raw_b64 = "".join(PAYLOAD_GZIP_B64.split())
    return gzip.decompress(base64.b64decode(raw_b64))


class _SiheyuanServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def start_local_server(html_bytes):
    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            path = self.path.split("?", 1)[0]
            if path in ("/", "/index.html", "/Siheyuan3D.html"):
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(html_bytes)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(html_bytes)
                return
            if path == "/favicon.ico":
                self.send_response(204)
                self.end_headers()
                return
            self.send_response(404)
            self.end_headers()

        def log_message(self, format, *args):
            return

    server = _SiheyuanServer(("127.0.0.1", 0), Handler)
    port = int(server.server_address[1])
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, port


def launch_app_window(url):
    candidates = []
    if sys.platform.startswith("win"):
        pf86 = os.environ.get("ProgramFiles(x86)", r"C:\\Program Files (x86)")
        pf = os.environ.get("ProgramFiles", r"C:\\Program Files")
        local = os.environ.get("LocalAppData", "")
        candidates.extend(
            [
                os.path.join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
                os.path.join(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
                os.path.join(pf, "Google", "Chrome", "Application", "chrome.exe"),
                os.path.join(pf86, "Google", "Chrome", "Application", "chrome.exe"),
                os.path.join(local, "Google", "Chrome", "Application", "chrome.exe"),
            ]
        )
        for cmd in ("msedge", "chrome"):
            found = shutil.which(cmd)
            if found:
                candidates.append(found)
    elif sys.platform == "darwin":
        candidates.extend(
            [
                "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
                "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            ]
        )
    else:
        for name in ("microsoft-edge", "google-chrome", "chromium", "chromium-browser"):
            found = shutil.which(name)
            if found:
                candidates.append(found)

    for exe in candidates:
        if exe and os.path.isfile(exe):
            try:
                subprocess.Popen([exe, "--new-window", "--app=" + url])
                return
            except OSError:
                pass

    webbrowser.open(url)


def run_app():
    setup_stdio()
    html_bytes = decode_html_payload()
    server, port = start_local_server(html_bytes)
    url = "http://127.0.0.1:{}/Siheyuan3D.html".format(port)

    # 1. Preferred: native Python desktop window via pywebview (no external browser)
    try:
        import webview

        webview.create_window(TITLE, url, width=1440, height=900, min_size=(960, 640))
        webview.start()
        server.shutdown()
        return
    except ImportError:
        pass
    except Exception:
        pass

    # 2. Zero-dependency Python stdlib fallback
    launch_app_window(url)

    # If launched windowless (e.g. pythonw.exe on Windows), provide compact Tk control window
    if sys.stdin is None or not getattr(sys.stdin, "isatty", lambda: False)():
        try:
            import tkinter as tk

            root = tk.Tk()
            root.title("京華四合院 3D - Python 啟動器")
            root.geometry("340x120")
            root.resizable(False, False)
            tk.Label(root, text="京華四合院 3D 離線伺服器運行中", pady=10).pack()
            btn_frame = tk.Frame(root)
            btn_frame.pack(pady=4)
            tk.Button(btn_frame, text="重新開啟視窗", width=14, command=lambda: launch_app_window(url)).pack(side=tk.LEFT, padx=6)
            tk.Button(btn_frame, text="結束程式", width=10, command=root.destroy).pack(side=tk.LEFT, padx=6)
            root.mainloop()
            server.shutdown()
            return
        except Exception:
            pass

    safe_print("[Siheyuan3D] Local URL: " + url)
    safe_print("[Siheyuan3D] Optional native window: pip install pywebview")
    safe_print("[Siheyuan3D] Press Ctrl+C or close this window to exit.")
    try:
        while True:
            time.sleep(1.0)
    except KeyboardInterrupt:
        safe_print("\\n[Siheyuan3D] Shutting down...")
    finally:
        server.shutdown()


def main():
    try:
        run_app()
    except Exception:
        err = traceback.format_exc()
        show_error_box("Siheyuan3D.py Error", err)
        if sys.stdin is not None and getattr(sys.stdin, "isatty", lambda: False)():
            try:
                input("Press Enter to close...")
            except Exception:
                pass


if __name__ == "__main__":
    main()
'''


def main():
    if not DIST_HTML.exists():
        raise FileNotFoundError(f"Missing {DIST_HTML}. Run npm run build first.")

    html_text = DIST_HTML.read_text(encoding="utf-8")
    html_text = re.sub(r'\s+crossorigin(?:="[^"]*")?', "", html_text)
    gz_bytes = gzip.compress(html_text.encode("utf-8"), compresslevel=9)
    b64_wrapped = "\n".join(textwrap.wrap(base64.b64encode(gz_bytes).decode("ascii"), 100))
    py_source = TEMPLATE.replace("__PAYLOAD_B64__", b64_wrapped)

    PY_PATH.parent.mkdir(parents=True, exist_ok=True)
    PY_PATH.write_text(py_source, encoding="utf-8", newline="\n")
    print(
        f"[PY Sync] SUCCESS: {PY_PATH.relative_to(ROOT)} built "
        f"({len(py_source.encode('utf-8')):,} B, gzip payload={len(gz_bytes):,} B)."
    )


if __name__ == "__main__":
    main()
