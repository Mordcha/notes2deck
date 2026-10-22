"""Shared helpers for the Python functions: ticket verification, single-use enforcement, JSON responses.
Single-use tickets are recorded in Upstash Redis via its REST API (same env vars as the Next.js side);
without Upstash env vars (local dev) they are recorded in process memory."""
import base64, hashlib, hmac, json, os, sys, time, urllib.parse, urllib.request

SECRET = os.environ.get("ENGINE_TICKET_SECRET") or ("" if os.environ.get("VERCEL") else "dev-only-ticket-secret")
_URL = os.environ.get("UPSTASH_REDIS_REST_URL") or os.environ.get("KV_REST_API_URL")
_TOKEN = os.environ.get("UPSTASH_REDIS_REST_TOKEN") or os.environ.get("KV_REST_API_TOKEN")
_used_mem = {}

def log(event, **kw):
    # TODO(Sentry): forward level=error events to Sentry (sentry-sdk) once a DSN is approved.
    print(json.dumps({"event": event, "ts": int(time.time()), **kw}), file=sys.stderr if kw.get("level") in ("error", "warning") else sys.stdout, flush=True)

def mark_used(jti, ttl):
    """Atomically record a ticket id. Returns True the first time, False on replay."""
    key = "tkt:" + jti
    if _URL and _TOKEN:
        path = "/".join(urllib.parse.quote(p, safe="") for p in ["set", key, "1", "NX", "EX", str(ttl)])
        req = urllib.request.Request(_URL.rstrip("/") + "/" + path, headers={"Authorization": "Bearer " + _TOKEN})
        with urllib.request.urlopen(req, timeout=5) as r:
            return json.load(r).get("result") == "OK"
    now = time.time()
    for k in [k for k, exp in _used_mem.items() if exp < now]: _used_mem.pop(k, None)
    if key in _used_mem: return False
    _used_mem[key] = now + ttl; return True

def verify(ticket, kind, **bind):
    """Check HMAC, expiry, kind and bound fields (e.g. sha of the text); then burn the ticket. Returns (payload, error)."""
    try:
        body, sig = ticket.rsplit(".", 1)
        if not SECRET or not hmac.compare_digest(hmac.new(SECRET.encode(), body.encode(), hashlib.sha256).hexdigest(), sig):
            return None, "invalid ticket"
        p = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    except Exception:
        return None, "invalid ticket"
    if p.get("exp", 0) < time.time(): return None, "ticket expired"
    if p.get("kind", "gen") != kind: return None, "wrong ticket type"
    for k, v in bind.items():
        if p.get(k) != v: return None, f"ticket does not match {k}"
    try:
        if not mark_used(p["jti"], int(p["exp"] - time.time()) + 60): return None, "ticket already used"
    except Exception as e:
        log("ticket_store_error", level="error", err=type(e).__name__)
        return None, "temporary error, please retry"
    return p, None

def sha(s): return hashlib.sha256(s.encode() if isinstance(s, str) else s).hexdigest()

def js_slice(s, n):
    """Match JavaScript String.prototype.slice(0, n), which counts UTF-16 code units."""
    if not isinstance(n, int) or n <= 0 or not s: return ""
    units, out = 0, []
    for ch in s:
        cp = ord(ch)
        need = 2 if cp > 0xFFFF else 1
        if units + need > n:
            if need == 2 and units + 1 <= n:
                out.append(chr(0xD800 + ((cp - 0x10000) >> 10)))
            break
        out.append(ch)
        units += need
    return "".join(out)

def pdf_proof(pages, text, sub, ttl=7 * 86400):
    """HMAC of the real PDF page count, bound to this account and this exact text.
    /api/ticket accepts a client pdfPages only when it equals this signed count.
    Key order kind, pages, sha, sub, exp must match lib/pdf-proof.ts."""
    if not SECRET or not sub: return ""
    try: pages = int(pages)
    except (TypeError, ValueError): return ""
    if pages < 1: return ""
    raw = json.dumps(
        {"kind": "pdf", "pages": pages, "sha": sha(text), "sub": sub, "exp": int(time.time()) + int(ttl)},
        separators=(",", ":"),
    ).encode()
    body = base64.urlsafe_b64encode(raw).decode().rstrip("=")
    sig = hmac.new(SECRET.encode(), body.encode(), hashlib.sha256).hexdigest()
    return body + "." + sig

def release_token(jti, ttl=600):
    """Signed proof that generation failed before any cards were returned.
    /api/ticket kind "release" verifies this (same HMAC, unpadded base64url) and refunds the free demo once.
    Key order kind, jti, exp must match lib/limits.ts signRelease / verifyRelease."""
    if not SECRET or not jti: raise ValueError("cannot sign release")
    raw = json.dumps({"kind": "release", "jti": jti, "exp": int(time.time()) + ttl}, separators=(",", ":")).encode()
    body = base64.urlsafe_b64encode(raw).decode().rstrip("=")
    sig = hmac.new(SECRET.encode(), body.encode(), hashlib.sha256).hexdigest()
    return body + "." + sig

def send(h, code, obj):
    b = json.dumps(obj).encode()
    h.send_response(code)
    h.send_header("Content-Type", "application/json")
    h.send_header("X-Content-Type-Options", "nosniff")
    h.send_header("X-Frame-Options", "DENY")
    h.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
    h.send_header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
    h.send_header("Cache-Control", "no-store")
    h.send_header("Content-Length", str(len(b)))
    h.end_headers(); h.wfile.write(b)

def read_json(h, limit=4_400_000):
    n = int(h.headers.get("Content-Length", 0) or 0)
    if n > limit: raise ValueError("too large")
    return json.loads(h.rfile.read(n) or b"{}")
