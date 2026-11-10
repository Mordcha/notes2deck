"""Privacy scrubber for Sentry events. Notes, documents, card text, prompts, and
emails must never leave the process. Keep error type, stack frames, route, and status.
Protocol fields (event id, timestamps, sdk, runtime/os, trace ids, exception type,
mechanism, frame location) stay intact so ingest will accept the event. The exception
message is replaced with the error type, or "Error", and never keeps note text.
The TypeScript copy lives in lib/sentry-scrub.ts. Keep the two in sync."""
import copy, re
from datetime import datetime, timezone

_IDENT = re.compile(r"^[A-Za-z0-9_.:-]{1,80}$")
_URL = re.compile(r"^[a-z][a-z0-9+.-]*://", re.I)

_DROP = {
    "text", "note", "notes", "content", "document", "doc_name", "body",
    "prompt", "prompts", "system_prompt", "user_prompt", "cards", "card",
    "front", "back", "answer", "cloze", "email", "e-mail", "mail",
    "data_base64", "focus", "ticket", "password", "secret", "token",
    "api_key", "xai_body", "input", "output", "html", "subject",
    "authorization", "cookie", "cookies", "headers", "query_string",
    "vars", "ip_address", "username", "dsn", "pre_context", "post_context",
    "context_line", "request_body", "response_body", "apkg", "apkg_base64",
}
_FILE = {"filename", "abs_path", "module"}
_IDENT_KEYS = {
    "type", "function", "method", "category", "level", "platform",
    "environment", "release", "log_event", "event", "err", "name", "handled",
}


def _safe_path(value):
    path = value.strip()
    if _URL.match(path):
        try:
            from urllib.parse import urlparse
            path = urlparse(path).path or "/"
        except Exception:
            return "[scrubbed]"
    else:
        path = path.split("?", 1)[0].split("#", 1)[0]
    if not path.startswith("/"):
        path = "/" + path
    if "@" in path or len(path) > 200 or any(c.isspace() for c in path):
        return "[scrubbed]"
    return path


def _safe_transaction(value):
    if " " in value:
        method, rest = value.split(" ", 1)
        path = _safe_path(rest)
        if _IDENT.match(method) and path.startswith("/"):
            return method + " " + path
        return "[scrubbed]"
    path = _safe_path(value)
    return path if path.startswith("/") else "[scrubbed]"


def _keep_ident(value):
    return value if _IDENT.match(value) and "@" not in value else "[scrubbed]"


def _keep_file(value):
    if len(value) > 240 or "@" in value or any(c.isspace() for c in value) or "://" in value:
        return "[scrubbed]"
    return value


def _as_timestamp(value):
    """Keep a numeric or ISO timestamp. datetime is the shape older hooks still pass."""
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")
    return value


def _protocol_clock(key, parent):
    """Event, breadcrumb, and span clocks are protocol. extra.timestamp is user content."""
    if key is None and parent is None:
        return True
    if key == "breadcrumbs" and parent is None:
        return True
    if key == "values" and parent == "breadcrumbs":
        return True
    if key in ("spans", "span") and parent is None:
        return True
    return False


def _safe_exception_value(entry):
    kind = entry.get("type") if isinstance(entry, dict) else None
    if isinstance(kind, str) and _IDENT.match(kind) and "@" not in kind:
        return kind
    return "Error"


_TRACE_ID = re.compile(r"^[a-fA-F0-9]{32}$")
_SPAN_ID = re.compile(r"^[a-fA-F0-9]{16}$")
_TOP = ("event_id", "platform", "level", "release", "environment", "server_name")
_SDK = ("name", "version", "integrations", "packages")
_FRAME = ("filename", "function", "lineno")


def _scrub_string(key, value, parent):
    lk = (key or "").lower()
    if lk in ("url", "path", "route", "routepath"):
        return _safe_path(value)
    if lk == "transaction":
        return _safe_transaction(value)
    if lk in _FILE:
        return _keep_file(value)
    if lk == "value":
        return "[scrubbed]"
    if lk == "message":
        return _keep_ident(value) if parent is None else "[scrubbed]"
    if lk in ("status", "status_code") or lk in _IDENT_KEYS:
        return _keep_ident(value)
    return "[scrubbed]"


def _walk(value, key, parent):
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if isinstance(value, str):
        return _scrub_string(key, value, parent)
    if isinstance(value, (bytes, bytearray)):
        return "[scrubbed]"
    if isinstance(value, list):
        return [_walk(item, key, parent) for item in value]
    if isinstance(value, dict):
        keep_times = _protocol_clock(key, parent)
        out = {}
        for k, v in value.items():
            lk = str(k).lower()
            if lk == "user":
                continue
            if keep_times and lk in ("timestamp", "start_timestamp"):
                out[k] = _as_timestamp(v)
                continue
            if lk in _DROP or (key == "request" and lk in ("data", "env")):
                out[k] = "[scrubbed]"
                continue
            out[k] = _walk(v, k, key)
        return out
    return "[scrubbed]"


def _copy_keys(src, dst, keys):
    for k in keys:
        if k in src:
            dst[k] = copy.deepcopy(src[k])


def _restore_frames(original, scrubbed):
    if not isinstance(original, dict) or not isinstance(scrubbed, dict):
        return
    o_frames, s_frames = original.get("frames"), scrubbed.get("frames")
    if not isinstance(o_frames, list) or not isinstance(s_frames, list):
        return
    for o, s in zip(o_frames, s_frames):
        if isinstance(o, dict) and isinstance(s, dict):
            _copy_keys(o, s, _FRAME)


def _restore_exception(original, scrubbed):
    if not isinstance(original, dict) or not isinstance(scrubbed, dict):
        return
    o_vals, s_vals = original.get("values"), scrubbed.get("values")
    if not isinstance(o_vals, list) or not isinstance(s_vals, list):
        return
    for o, s in zip(o_vals, s_vals):
        if not isinstance(o, dict) or not isinstance(s, dict):
            continue
        if "type" in o:
            s["type"] = copy.deepcopy(o["type"])
        if "mechanism" in o:
            s["mechanism"] = copy.deepcopy(o["mechanism"])
        s["value"] = _safe_exception_value(o)
        _restore_frames(o.get("stacktrace"), s.get("stacktrace"))


def _restore_trace(original, scrubbed):
    if not isinstance(original, dict) or not isinstance(scrubbed, dict):
        return
    for k, pat in (("trace_id", _TRACE_ID), ("span_id", _SPAN_ID), ("parent_span_id", _SPAN_ID)):
        if k not in original:
            continue
        v = original[k]
        if v is None or (isinstance(v, str) and pat.match(v)):
            scrubbed[k] = v
    for k in ("op", "status", "origin"):
        v = original.get(k)
        if isinstance(v, str) and _IDENT.match(v) and "@" not in v:
            scrubbed[k] = v


def _restore_protocol(original, scrubbed):
    if not isinstance(original, dict) or not isinstance(scrubbed, dict):
        return
    _copy_keys(original, scrubbed, _TOP)
    for k in ("timestamp", "start_timestamp"):
        if k in original:
            scrubbed[k] = _as_timestamp(original[k])
    sdk = original.get("sdk")
    if isinstance(sdk, dict):
        if not isinstance(scrubbed.get("sdk"), dict):
            scrubbed["sdk"] = {}
        _copy_keys(sdk, scrubbed["sdk"], _SDK)
    contexts = original.get("contexts")
    if isinstance(contexts, dict):
        if not isinstance(scrubbed.get("contexts"), dict):
            scrubbed["contexts"] = {}
        for k in ("runtime", "os"):
            if k in contexts:
                scrubbed["contexts"][k] = copy.deepcopy(contexts[k])
        if isinstance(contexts.get("trace"), dict):
            if not isinstance(scrubbed["contexts"].get("trace"), dict):
                scrubbed["contexts"]["trace"] = {}
            _restore_trace(contexts["trace"], scrubbed["contexts"]["trace"])
    _restore_exception(original.get("exception"), scrubbed.get("exception"))
    threads = original.get("threads")
    scrubbed_threads = scrubbed.get("threads")
    if isinstance(threads, dict) and isinstance(scrubbed_threads, dict):
        o_vals, s_vals = threads.get("values"), scrubbed_threads.get("values")
        if isinstance(o_vals, list) and isinstance(s_vals, list):
            for o, s in zip(o_vals, s_vals):
                if isinstance(o, dict) and isinstance(s, dict):
                    _restore_frames(o.get("stacktrace"), s.get("stacktrace"))


def _drop_console(crumbs):
    if isinstance(crumbs, list):
        return [c for c in crumbs if not isinstance(c, dict) or c.get("category") != "console"]
    if isinstance(crumbs, dict) and isinstance(crumbs.get("values"), list):
        crumbs["values"] = [c for c in crumbs["values"] if not isinstance(c, dict) or c.get("category") != "console"]
    return crumbs


def scrub_event(event):
    """Return a scrubbed copy, or None if the event cannot be scrubbed (caller must drop it)."""
    try:
        original = copy.deepcopy(event)
        scrubbed = _walk(original, None, None)
    except Exception:
        return None
    if isinstance(scrubbed, dict):
        _restore_protocol(original, scrubbed)
        if "breadcrumbs" in scrubbed:
            scrubbed["breadcrumbs"] = _drop_console(scrubbed["breadcrumbs"])
    return scrubbed


def scrub_breadcrumb(crumb, _hint=None):
    if not isinstance(crumb, dict) or crumb.get("category") == "console":
        return None
    return scrub_event(crumb)


def before_send(event, _hint=None):
    try:
        return scrub_event(event)
    except Exception:
        return None


def before_breadcrumb(crumb, hint=None):
    try:
        return scrub_breadcrumb(crumb, hint)
    except Exception:
        return None
