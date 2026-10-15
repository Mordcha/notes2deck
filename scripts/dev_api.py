"""Local stand-in for the Vercel Python runtime on :8001. Routes /api/generate and /api/extract to their handlers
(Next dev/start with LOCAL_PY_API=1 rewrites those paths here)."""
import os, sys
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "api"))
import generate, extract
class Router(BaseHTTPRequestHandler):
    def do_POST(self):
        h = {"/api/generate": generate.handler, "/api/extract": extract.handler}.get(self.path.split("?")[0])
        if not h: self.send_response(404); self.end_headers(); return
        self.__class__ = h; h.do_POST(self)   # dev-only dispatch to the Vercel-style handler class
print("dev API on http://127.0.0.1:8001 (/api/generate, /api/extract)", flush=True)
ThreadingHTTPServer(("127.0.0.1", 8001), Router).serve_forever()
