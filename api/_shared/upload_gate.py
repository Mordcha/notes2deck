"""Full docs gate for PDF extract. Runs before the request body is read.

Production reads the live entitlement from the same Upstash keys as Next.js
(`ent:<email>`, `session-epoch:<email>`). Local dev has no shared store, so the
tier stamped into the Auth.js cookie by withUploadTier() is used instead.
A configured store that cannot be read fails closed."""
import json, os, time, urllib.parse, urllib.request
from _shared.common import log
from _shared.session_cookie import session_from_cookie

SIGNIN = "Sign in required."
PLAN = "File upload is part of the Full docs plan."

def _redis():
    url = os.environ.get("UPSTASH_REDIS_REST_URL") or os.environ.get("KV_REST_API_URL") or ""
    token = os.environ.get("UPSTASH_REDIS_REST_TOKEN") or os.environ.get("KV_REST_API_TOKEN") or ""
    return url, token

def _decode(result):
    if isinstance(result, str):
        try:
            parsed = json.loads(result)
        except Exception:
            return result
        if isinstance(parsed, str):
            try:
                return json.loads(parsed)
            except Exception:
                return parsed
        return parsed
    return result

def _redis_get(key):
    url, token = _redis()
    if not url or not token:
        return "NO_REDIS", None
    path = "/get/" + urllib.parse.quote(key, safe="")
    req = urllib.request.Request(url.rstrip("/") + path, headers={"Authorization": "Bearer " + token})
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return "OK", _decode(json.load(resp).get("result"))
    except Exception as exc:
        log("upload_gate_failed", level="error", err=type(exc).__name__)
        return "ERROR", None

def _epoch(value):
    if isinstance(value, bool):
        return 0
    if isinstance(value, int):
        n = value
    elif isinstance(value, float) and value.is_integer():
        n = int(value)
    elif isinstance(value, str) and value.strip().lstrip("-").isdigit() and value.strip() not in ("", "-"):
        n = int(value.strip())
    else:
        return 0
    if 0 < n <= 2**53 - 1:
        return n
    return 0

def _tier(ent, now_ms):
    ent = ent if isinstance(ent, dict) else {}
    sub = ent.get("sub") if isinstance(ent.get("sub"), dict) else None
    active = False
    if sub and sub.get("status") in ("active", "trialing"):
        try:
            active = float(sub.get("periodEnd") or 0) > now_ms
        except (TypeError, ValueError):
            active = False
    if active and sub.get("plan") == "docs_month":
        return "docs"
    try:
        until = float(ent.get("dayPassUntil") or 0)
    except (TypeError, ValueError):
        until = 0
    if (active and sub.get("plan") == "paste_month") or until > now_ms:
        return "paste"
    return "free"

def live_tier(email, issued):
    """'docs'|'paste'|'free'|'stale'|'error', or None when this process has no store."""
    status, ent = _redis_get("ent:" + email)
    if status == "NO_REDIS":
        if os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV") == "production":
            return "error"
        return None
    if status != "OK":
        return "error"
    epoch_status, epoch = _redis_get("session-epoch:" + email)
    if epoch_status == "ERROR":
        return "error"
    if _epoch(epoch) > _epoch(issued):
        return "stale"
    return _tier(ent, time.time() * 1000)

def upload_gate(headers):
    """None when this caller may upload. Otherwise (status, error). Does not read the body."""
    try:
        token = session_from_cookie(headers.get("Cookie") if headers else "")
    except Exception as exc:
        log("upload_gate_failed", level="error", err=type(exc).__name__)
        return 401, SIGNIN
    if not token:
        return 401, SIGNIN
    email = str(token.get("email") or "").strip().lower()
    if not email or token.get("tier") == "revoked":
        return 401, SIGNIN
    live = live_tier(email, token.get("sessionEpoch"))
    if live == "error":
        return 503, "Something went wrong. Please try again."
    if live == "stale":
        return 401, SIGNIN
    tier = live if live is not None else token.get("tier")
    if tier != "docs":
        return 402, PLAN
    return None
