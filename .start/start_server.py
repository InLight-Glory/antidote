#!/usr/bin/env python3
"""Serve the antidote repo root and open the browser.

Windows often blocks 8777 with WinError 10013 when Hyper-V / WSL / Docker has
reserved that port. Try 8777 first, then fall back to another free local port.
"""
from __future__ import annotations

import http.server
import os
import socket
import sys
import threading
import webbrowser

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
HOST = "127.0.0.1"
PREFERRED = (8777, 8780, 8080, 5500, 8000)


def can_bind(port: int) -> bool:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind((HOST, port))
        return True
    except OSError:
        return False
    finally:
        sock.close()


def pick_port() -> int:
    for port in PREFERRED:
        if can_bind(port):
            return port
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        sock.bind((HOST, 0))
        return int(sock.getsockname()[1])
    finally:
        sock.close()


def main() -> int:
    os.chdir(ROOT)
    index = os.path.join(ROOT, "index.html")
    if not os.path.isfile(index):
        print("Could not find index.html in", ROOT)
        return 1

    preferred = PREFERRED[0]
    port = pick_port()
    if port != preferred:
        print("Port %d is blocked or busy on this PC (Windows often reserves it)." % preferred)
        print("Using port %d instead." % port)

    url = "http://%s:%d/" % (HOST, port)
    print("Starting ANTIDOTE at", url)
    print("Serving", ROOT)
    print("Close this window to stop the server.")
    print()

    handler = http.server.SimpleHTTPRequestHandler
    try:
        httpd = http.server.ThreadingHTTPServer((HOST, port), handler)
    except OSError as err:
        print("Server failed:", err)
        return 1

    threading.Timer(0.4, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
