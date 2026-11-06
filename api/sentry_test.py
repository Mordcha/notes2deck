"""Deliberate Sentry test for the Python runtime.

Off unless SENTRY_TEST_ERROR is exactly "1" and VERCEL_ENV is not production.
Anything else is a 404. Not linked from any page.
"""
import os, sys
from http.server import BaseHTTPRequestHandler

HERE = os.path.dirname(__file__)
sys.path.insert(0, HERE)
from _shared.common import log, send  # noqa: E402


def enabled():
    return os.environ.get("SENTRY_TEST_ERROR") == "1" and os.environ.get("VERCEL_ENV") != "production"


def watch_ingest():
    """Record the ingest HTTP status. Does not read or log the request URL (it contains the DSN key)."""
    box = {}
    if not (os.environ.get("SENTRY_DSN") or "").strip():
        return box
    try:
        import sentry_sdk
        transport = sentry_sdk.get_client().transport
    except Exception:
        return box
    if transport is None or getattr(transport, "_n2d", False) or not hasattr(transport, "_handle_response"):
        return box
    orig = transport._handle_response

    def wrapped(response, envelope=None):
        box["status"] = getattr(response, "status", None)
        return orig(response, envelope)

    transport._handle_response = wrapped
    transport._n2d = True
    return box


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if not enabled():
            self.send_error(404)
            return
        ingest = watch_ingest()
        try:
            raise RuntimeError("sentry_test_python")
        except RuntimeError:
            log("sentry_test_python", level="error", err="RuntimeError", route="/api/sentry_test", status=500)
        send(self, 500, {"ok": False, "side": "python", "ingest": ingest.get("status")})

    do_HEAD = do_GET

    def do_POST(self):
        self.send_error(404)
