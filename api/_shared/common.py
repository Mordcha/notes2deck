"""Shared helpers for the Python functions: ticket verification, single-use enforcement, JSON responses.
Single-use tickets are recorded in Upstash Redis via its REST API (same env vars as the Next.js side);
without Upstash env vars (local dev) they are recorded in process memory."""
import base64, hashlib, hmac, json, os, re, sys, time, urllib.parse, urllib.request

SECRET = os.environ.get("ENGINE_TICKET_SECRET") or ("" if os.environ.get("VERCEL") else "dev-only-ticket-secret")
_URL = os.environ.get("UPSTASH_REDIS_REST_URL") or os.environ.get("KV_REST_API_URL")
_TOKEN = os.environ.get("UPSTASH_REDIS_REST_TOKEN") or os.environ.get("KV_REST_API_TOKEN")
_used_mem = {}

def _dsn():
    return (os.environ.get("SENTRY_DSN") or "").strip()

def _init_sentry():
    """No-op when SENTRY_DSN is unset. Never log the DSN or an init error (it can echo the DSN)."""
    if not _dsn():
        return
    try:
        import sentry_sdk
        from _shared.sentry_scrub import before_breadcrumb, before_send
        sentry_sdk.init(
            dsn=_dsn(),
            send_default_pii=False,
            traces_sample_rate=0,
            profiles_sample_rate=0,
            include_local_variables=False,
            include_source_context=False,
            max_request_body_size="never",
            max_breadcrumbs=20,
            attach_stacktrace=True,
            auto_session_tracking=False,
            enable_logs=False,
            enable_metrics=False,
            environment=os.environ.get("VERCEL_ENV") or "development",
            release=os.environ.get("VERCEL_GIT_COMMIT_SHA") or None,
            before_send=before_send,
            before_breadcrumb=before_breadcrumb,
        )
    except Exception:
        return

_init_sentry()

def _capture(event, kw):
    if not _dsn():
        return
    try:
        import sentry_sdk
        info = sys.exc_info()
        ident = event if isinstance(event, str) and re.fullmatch(r"[A-Za-z0-9_.:-]{1,80}", event) else "error"
        with sentry_sdk.new_scope() as scope:
            scope.set_tag("log_event", ident)
            for k, v in kw.items():
                if k != "level":
                    scope.set_extra(k, v)
            if info[0] is not None:
                sentry_sdk.capture_exception(info[1])
            else:
                sentry_sdk.capture_message(ident, level="error")
        sentry_sdk.flush(timeout=2)
    except Exception:
        return

def log(event, **kw):
    print(json.dumps({"event": event, "ts": int(time.time()), **kw}), file=sys.stderr if kw.get("level") in ("error", "warning") else sys.stdout, flush=True)
    if kw.get("level") == "error":
        _capture(event, kw)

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

MAINTENANCE_HTML = (
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    '<meta name="robots" content="noindex"><title>Notes2Deck is offline for maintenance</title>'
    '<style>html,body{margin:0;height:100%;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#0f172a;background:#f1f5f9;line-height:1.55}'
    'main{min-height:100%;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box}'
    '.box{max-width:520px;background:#fff;border:1px solid #cbd5e1;border-radius:16px;padding:36px 32px;text-align:center}'
    '.logo{font-weight:800;font-size:26px;letter-spacing:-0.045em;margin:0 0 18px}.logo span{color:#4f46e5}'
    'h1{font-size:24px;line-height:1.25;margin:0 0 12px}p{margin:0;color:#334155}a{color:#4f46e5}</style></head>'
    '<body><main><div class="box"><div class="logo">Notes<span>2</span>Deck</div>'
    '<h1>Notes2Deck is offline for maintenance.</h1><p>We\'ll be back soon.</p>'
    '<p style="margin-top:16px">Questions? <a href="mailto:support@notes2deck.com">support@notes2deck.com</a></p>'
    '</div></main></body></html>\n'
)

def maintenance(h):
    """Maintenance mode (on unless MAINTENANCE == '0'). Sends the 503 page and returns True when on."""
    if os.environ.get("MAINTENANCE") == "0": return False
    b = MAINTENANCE_HTML.encode()
    h.send_response(503)
    h.send_header("Content-Type", "text/html; charset=utf-8")
    h.send_header("Retry-After", "86400")
    h.send_header("Cache-Control", "no-store")
    h.send_header("X-Robots-Tag", "noindex")
    h.send_header("X-Content-Type-Options", "nosniff")
    h.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
    h.send_header("Content-Length", str(len(b)))
    h.end_headers()
    if h.command != "HEAD": h.wfile.write(b)
    return True
