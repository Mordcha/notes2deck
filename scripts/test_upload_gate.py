"""Signed-out and non-docs callers are rejected before /api/extract reads the body."""
import json, os, sys, threading, urllib.error, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer

for key in ("VERCEL", "VERCEL_ENV", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN"):
    os.environ.pop(key, None)
os.environ["MAINTENANCE"] = "0"
os.environ["AUTH_SECRET"] = "dev-only-auth-secret"
sys.path.insert(0, "api")
import extract  # noqa: E402
from _shared.session_cookie import open_jwe, seal  # noqa: E402

SECRET = "dev-only-auth-secret"
SALT = "authjs.session-token"

def cookie(claims, salt=SALT, name=None):
    token = seal(claims, SECRET, salt)
    return (name or salt) + "=" + token

def authjs(token, name):
    opened = open_jwe(token, SECRET, name)
    assert opened, name
    assert opened["tier"] == "docs"
    assert str(opened["email"]).lower() == "docs@example.com"
    return name + "=" + token

class Quiet(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

api = HTTPServer(("127.0.0.1", 0), extract.handler)
threading.Thread(target=api.serve_forever, daemon=True).start()

def post(data, cookie_header="", content_type="text/plain"):
    headers = {"Content-Type": content_type}
    if cookie_header:
        headers["Cookie"] = cookie_header
    req = urllib.request.Request("http://127.0.0.1:%d/" % api.server_port, data=data, method="POST", headers=headers)
    try:
        with urllib.request.urlopen(req) as resp:
            return resp.status, json.load(resp)
    except urllib.error.HTTPError as exc:
        return exc.code, json.load(exc)

NOT_JSON = b"------multipart\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.pdf\"\r\n\r\n%PDF-1.4\r\n"
DOCS = cookie({"email": "docs@example.com", "tier": "docs", "sessionEpoch": 0})
FREE = cookie({"email": "free@example.com", "tier": "free", "sessionEpoch": 0})
PASTE = cookie({"email": "paste@example.com", "tier": "paste", "sessionEpoch": 0})
REVOKED = cookie({"email": "old@example.com", "tier": "revoked", "sessionEpoch": 0})

code, body = post(NOT_JSON)
assert code == 401 and body["error"] == "Sign in required.", (code, body)
assert "too large" not in body["error"].lower()

code, body = post(NOT_JSON, FREE)
assert code == 402 and body["error"] == "File upload is part of the Full docs plan.", (code, body)
code, body = post(NOT_JSON, PASTE)
assert code == 402 and "Full docs" in body["error"], (code, body)
code, body = post(NOT_JSON, REVOKED)
assert code == 401, (code, body)
code, body = post(NOT_JSON, cookie({"email": "docs@example.com", "tier": "docs", "exp": 1}))
assert code == 401, (code, body)
code, body = post(NOT_JSON, DOCS[:-4] + "abcd")
assert code == 401, (code, body)

# A Full docs cookie passes the gate, so a body that is not JSON still hits the size/format error.
code, body = post(NOT_JSON, DOCS)
assert code == 413 and "File too large" in body["error"], (code, body)

token = seal({"email": "docs@example.com", "tier": "docs", "sessionEpoch": 4}, SECRET, SALT)
mid = len(token) // 2
chunked = "authjs.session-token.1=%s; authjs.session-token.0=%s" % (token[mid:], token[:mid])
code, body = post(NOT_JSON, chunked)
assert code == 413, (code, body)

real = os.environ.get("AUTHJS_TEST_TOKEN")
secure = os.environ.get("AUTHJS_SECURE_TOKEN")
if real:
    code, body = post(NOT_JSON, authjs(real, SALT))
    assert code == 413, (code, body)
if secure:
    code, body = post(NOT_JSON, authjs(secure, "__Secure-authjs.session-token"))
    assert code == 413, (code, body)

class Store(Quiet):
    def do_GET(self):
        key = urllib.parse.unquote(self.path.split("/")[-1])
        if key.startswith("session-epoch:"):
            result = Store.epoch
        elif key.startswith("ent:"):
            result = json.dumps(Store.ent)
        else:
            result = None
        raw = json.dumps({"result": result}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

Store.ent = {}
Store.epoch = 0
store = HTTPServer(("127.0.0.1", 0), Store)
threading.Thread(target=store.serve_forever, daemon=True).start()
os.environ["UPSTASH_REDIS_REST_URL"] = "http://127.0.0.1:%d" % store.server_port
os.environ["UPSTASH_REDIS_REST_TOKEN"] = "test-token"

now_ms = int(__import__("time").time() * 1000) + 86400000
Store.ent = {"sub": {"id": "sub", "plan": "paste_month", "status": "active", "periodEnd": now_ms, "periodStart": 1}}
code, body = post(NOT_JSON, DOCS)
assert code == 402, (code, body)

Store.ent = {"sub": {"id": "sub", "plan": "docs_month", "status": "active", "periodEnd": now_ms, "periodStart": 1}}
code, body = post(NOT_JSON, DOCS)
assert code == 413, (code, body)
# A cookie issued before the plan claim existed still follows the live entitlement.
code, body = post(NOT_JSON, cookie({"email": "docs@example.com", "tier": "free", "sessionEpoch": 0}))
assert code == 413, (code, body)

Store.epoch = 5
code, body = post(NOT_JSON, DOCS)
assert code == 401, (code, body)
Store.epoch = 0

class Down(Quiet):
    def do_GET(self):
        self.send_response(500)
        self.end_headers()

down = HTTPServer(("127.0.0.1", 0), Down)
threading.Thread(target=down.serve_forever, daemon=True).start()
os.environ["UPSTASH_REDIS_REST_URL"] = "http://127.0.0.1:%d" % down.server_port
code, body = post(NOT_JSON, DOCS)
assert code == 503, (code, body)

os.environ["VERCEL"] = "1"
os.environ.pop("UPSTASH_REDIS_REST_URL", None)
os.environ.pop("UPSTASH_REDIS_REST_TOKEN", None)
code, body = post(NOT_JSON, DOCS)
assert code == 503, (code, body)

print("upload gate ok")
