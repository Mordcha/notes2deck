"""Privacy scrubber for Sentry events. Notes, documents, card text, prompts, and
emails must never leave the process. Keep error type, stack frames, route, and status.
The TypeScript copy lives in lib/sentry-scrub.ts. Keep the two in sync."""
import copy, re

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
        out = {}
        for k, v in value.items():
            lk = str(k).lower()
            if lk == "user":
                continue
            if lk in _DROP or (key == "request" and lk in ("data", "env")):
                out[k] = "[scrubbed]"
                continue
            out[k] = _walk(v, k, key)
        return out
    return "[scrubbed]"


def _drop_console(crumbs):
    if isinstance(crumbs, list):
        return [c for c in crumbs if not isinstance(c, dict) or c.get("category") != "console"]
    if isinstance(crumbs, dict) and isinstance(crumbs.get("values"), list):
        crumbs["values"] = [c for c in crumbs["values"] if not isinstance(c, dict) or c.get("category") != "console"]
    return crumbs


def scrub_event(event):
    """Return a scrubbed copy, or None if the event cannot be scrubbed (caller must drop it)."""
    try:
        scrubbed = _walk(copy.deepcopy(event), None, None)
    except Exception:
        return None
    if isinstance(scrubbed, dict) and "breadcrumbs" in scrubbed:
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
