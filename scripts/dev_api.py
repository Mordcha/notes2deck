"""Local stand-in for the Vercel Python runtime: serves api/generate.py on :8001 (Next dev rewrites /api/generate here)."""
import os, sys
from http.server import ThreadingHTTPServer
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "api"))
from generate import handler
print("dev API on http://127.0.0.1:8001/api/generate"); ThreadingHTTPServer(("127.0.0.1", 8001), handler).serve_forever()
