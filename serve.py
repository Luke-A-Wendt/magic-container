#!/usr/bin/env python3
"""Serve this repository privately on loopback; no dependencies."""
import argparse,http.server,os
from pathlib import Path
parser=argparse.ArgumentParser();parser.add_argument('--port',type=int,default=8000);args=parser.parse_args()
if not 1<=args.port<=65535:parser.error('--port must be between 1 and 65535')
os.chdir(Path(__file__).resolve().parent)
class Handler(http.server.SimpleHTTPRequestHandler):
 def end_headers(self):
  self.send_header('Cache-Control','no-cache')
  super().end_headers()
try:
 with http.server.ThreadingHTTPServer(('127.0.0.1',args.port),Handler) as server:
  print(f'Magic Container: http://127.0.0.1:{args.port}/\nLoopback only. Press Ctrl+C to stop.',flush=True)
  server.serve_forever()
except KeyboardInterrupt:pass
except OSError as exc:raise SystemExit(f'Cannot start local server: {exc}. Try --port 8001.')
