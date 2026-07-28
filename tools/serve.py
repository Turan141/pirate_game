#!/usr/bin/env python3
# serve.py — dev-сервер проекта с no-store кэшем: правки js/css подхватываются
# всегда, без ?v=N. Запуск: python tools/serve.py [порт, по умолч. 8123]
import http.server, sys, os

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8123
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
    def log_message(self, fmt, *args):
        pass  # тихий

http.server.ThreadingHTTPServer(('127.0.0.1', PORT), Handler).serve_forever()
