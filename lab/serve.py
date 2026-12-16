#!/usr/bin/env python3
"""Run CASCADE locally, bound ONLY to the loopback interface. Python 3.9+."""
from __future__ import annotations
import argparse
import functools
import http.server
from pathlib import Path
import threading
import webbrowser

class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        # No remote scripts, services, fonts, analytics, or runtime connections.
        self.send_header('Content-Security-Policy', "default-src 'self' blob: data:; script-src 'self' 'unsafe-inline' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'")
        super().end_headers()

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8000)
    parser.add_argument('--no-open', action='store_true')
    args = parser.parse_args()
    if not 1024 <= args.port <= 65535:
        parser.error('Use a port from 1024 to 65535.')
    root = Path(__file__).resolve().parent
    handler = functools.partial(Handler, directory=str(root))
    try:
        server = http.server.ThreadingHTTPServer(('127.0.0.1', args.port), handler)
    except OSError as exc:
        parser.exit(1, f'Cannot start local server: {exc}\nTry a different --port.\n')
    address = f'http://127.0.0.1:{args.port}/'
    print(f'\nCASCADE — local development\n{address}\n')
    print('Bound to loopback only. No public deployment. Ctrl+C stops the server.\n')
    if not args.no_open:
        threading.Timer(0.4, lambda: webbrowser.open(address)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nStopped.')
    finally:
        server.server_close()

if __name__ == '__main__':
    main()
