"""The scrubber must drop pasted notes, card text, prompts, and emails, and keep type, stack, route, and status."""
import json, re, sys
from datetime import datetime, timezone
sys.path.insert(0, "api")
from _shared.sentry_scrub import before_breadcrumb, before_send, scrub_event

NOTE = "The Krebs cycle starts with acetyl-CoA in the mitochondrial matrix."
EMAIL = "student@example.com"
FAKE_DSN = "https://publickey@o123.ingest.us.sentry.io/456"

event = {
    "message": "generate_failed",
    "event_id": "0123456789abcdef0123456789abcdef",
    "timestamp": "2026-11-09T15:04:05.123456Z",
    "start_timestamp": 1731161045.5,
    "level": "error",
    "release": "notes2deck@0123456789abcdef",
    "environment": "preview",
    "server_name": "web-1",
    "transaction": "POST /api/generate?note=" + NOTE,
    "platform": "python",
    "sdk": {
        "name": "sentry.python",
        "version": "2.74.0",
        "integrations": ["excepthook", "stdlib"],
        "packages": [{"name": "pypi:sentry-sdk", "version": "2.74.0"}],
    },
    "contexts": {
        "runtime": {"name": "CPython", "version": "3.12.3", "build": "3.12.3 (main)"},
        "os": {"name": "Linux", "version": "6.12.0"},
        "trace": {
            "trace_id": "bdc201e5aad749a2925751cb7a652579",
            "span_id": "a4f22c852636e4da",
            "parent_span_id": None,
            "description": NOTE,
        },
    },
    "request": {
        "url": "https://notes2deck.com/api/generate?note=" + NOTE,
        "method": "POST",
        "data": {"text": NOTE, "card_type": "cloze", "prompt": "Write cards about " + NOTE},
        "headers": {"cookie": "session=abc", "authorization": "Bearer secret", "x-user": EMAIL},
        "cookies": {"session": "abc"},
        "query_string": "note=" + NOTE,
        "env": {"SENTRY_DSN": FAKE_DSN},
    },
    "user": {"email": EMAIL, "ip_address": "203.0.113.4", "username": "student"},
    "extra": {
        "text": NOTE,
        "notes": NOTE,
        "prompt": "Write cards about " + NOTE,
        "cards": [{"front": NOTE, "back": "matrix"}],
        "email": EMAIL,
        "chars": 88,
        "err": "RuntimeError",
        "status": 500,
        "detail": FAKE_DSN,
        "timestamp": NOTE,
    },
    "tags": {"route": "/api/generate", "log_event": "generate_failed"},
    "exception": {"values": [{
        "type": "RuntimeError",
        "value": "failed while reading " + NOTE + " for " + EMAIL,
        "mechanism": {"type": "generic", "handled": True},
        "stacktrace": {"frames": [{
            "filename": "api/generate.py",
            "function": "do_POST",
            "lineno": 67,
            "in_app": True,
            "vars": {"text": NOTE, "body": {"text": NOTE}},
            "context_line": NOTE,
        }, {
            "filename": "api/generate.py",
            "function": "<lambda>",
            "lineno": 70,
        }]},
    }]},
    "breadcrumbs": {"values": [
        {"category": "console", "message": NOTE, "data": {"text": NOTE}},
        {"category": "httplib", "timestamp": "2026-11-09T15:04:06.000000Z", "message": NOTE, "data": {
            "url": "https://api.x.ai/v1/chat/completions",
            "status_code": 500,
            "body": NOTE,
            "method": "POST",
        }},
    ]},
}

out = scrub_event(event)
blob = json.dumps(out)
assert NOTE not in blob, blob
assert EMAIL not in blob, blob
assert "publickey" not in blob, blob
assert "Bearer" not in blob, blob
assert "session=abc" not in blob, blob
assert "203.0.113.4" not in blob
assert out["message"] == "generate_failed"
assert out["transaction"] == "POST /api/generate"
assert out["request"]["method"] == "POST"
assert out["request"]["url"] == "/api/generate"
assert out["request"]["data"] == "[scrubbed]"
assert "user" not in out
assert out["extra"]["chars"] == 88
assert out["extra"]["status"] == 500
assert out["extra"]["err"] == "RuntimeError"
assert out["extra"]["text"] == "[scrubbed]"
assert out["tags"]["route"] == "/api/generate"
assert out["event_id"] == "0123456789abcdef0123456789abcdef"
assert len(out["event_id"]) == 32
assert re.fullmatch(r"[0-9a-f]{32}", out["event_id"])
assert out["timestamp"] == "2026-11-09T15:04:05.123456Z"
assert out["start_timestamp"] == 1731161045.5
assert out["sdk"]["version"] == "2.74.0"
assert out["sdk"]["name"] == "sentry.python"
assert out["sdk"]["integrations"] == ["excepthook", "stdlib"]
assert out["sdk"]["packages"][0]["version"] == "2.74.0"
assert out["release"] == "notes2deck@0123456789abcdef"
assert out["environment"] == "preview"
assert out["server_name"] == "web-1"
assert out["level"] == "error"
assert out["platform"] == "python"
assert out["contexts"]["runtime"]["version"] == "3.12.3"
assert out["contexts"]["runtime"]["build"] == "3.12.3 (main)"
assert out["contexts"]["os"]["version"] == "6.12.0"
assert out["contexts"]["trace"]["trace_id"] == "bdc201e5aad749a2925751cb7a652579"
assert out["contexts"]["trace"]["span_id"] == "a4f22c852636e4da"
assert out["contexts"]["trace"]["parent_span_id"] is None
assert out["contexts"]["trace"]["description"] == "[scrubbed]"
assert out["extra"]["timestamp"] == "[scrubbed]"
ex = out["exception"]["values"][0]
assert ex["type"] == "RuntimeError"
assert ex["value"] == "RuntimeError"
assert NOTE not in ex["value"]
assert ex["mechanism"] == {"type": "generic", "handled": True}
frame = ex["stacktrace"]["frames"][0]
assert frame["filename"] == "api/generate.py"
assert frame["function"] == "do_POST"
assert frame["lineno"] == 67
assert frame["vars"] == "[scrubbed]"
assert frame["context_line"] == "[scrubbed]"
lam = ex["stacktrace"]["frames"][1]
assert lam["function"] == "<lambda>"
assert lam["lineno"] == 70
crumbs = out["breadcrumbs"]["values"]
assert len(crumbs) == 1, crumbs
assert crumbs[0]["category"] == "httplib"
assert crumbs[0]["data"]["status_code"] == 500
assert crumbs[0]["data"]["url"] == "/v1/chat/completions"
assert crumbs[0]["message"] == "[scrubbed]"
assert crumbs[0]["timestamp"] == "2026-11-09T15:04:06.000000Z"
# Values that are not JSON-ish must not be copied through.
weird = scrub_event({"extra": {"blob": object()}})
assert "object at" not in json.dumps(weird)
clock = scrub_event({
    "event_id": "abcdefabcdefabcdefabcdefabcdefab",
    "timestamp": datetime(2026, 11, 9, 15, 4, 5, 123456, tzinfo=timezone.utc),
    "sdk": {"name": "sentry.python", "version": "2.74.0"},
    "exception": {"values": [{"type": "not a type", "value": NOTE}]},
    "extra": {"text": NOTE},
})
clock_blob = json.dumps(clock)
assert NOTE not in clock_blob
assert re.fullmatch(r"[0-9a-f]{32}", clock["event_id"])
assert clock["timestamp"] == "2026-11-09T15:04:05.123456Z"
assert clock["sdk"]["version"] == "2.74.0"
assert clock["exception"]["values"][0]["value"] == "Error"
print("sentry scrub ok")

# When sentry-sdk is installed, prove before_send strips note text even if the SDK
# captured local variables and the exception message. A fake DSN and in-memory
# transport mean nothing is sent.
try:
    import sentry_sdk
    from sentry_sdk.transport import Transport
except ImportError:
    sentry_sdk = None

if sentry_sdk is not None:
    sent = []

    class Capture(Transport):
        def capture_envelope(self, envelope):
            sent.append(envelope.serialize())

    sentry_sdk.init(
        dsn="https://public@o0.ingest.sentry.io/0",
        transport=Capture,
        send_default_pii=False,
        traces_sample_rate=0,
        profiles_sample_rate=0,
        include_local_variables=True,
        include_source_context=True,
        max_request_body_size="never",
        before_send=before_send,
        before_breadcrumb=before_breadcrumb,
    )

    def boom():
        text = NOTE
        cards = [{"front": NOTE, "back": "matrix"}]
        prompt = "Write cards about " + NOTE
        email = EMAIL
        raise RuntimeError("failed while reading " + text + " for " + email)

    try:
        boom()
    except RuntimeError:
        sentry_sdk.capture_exception()
    sentry_sdk.flush(timeout=2)
    assert sent, "sdk did not emit an envelope"
    raw = b"".join(sent).decode("utf-8", "replace")
    assert NOTE not in raw, "note text reached the envelope"
    assert EMAIL not in raw, "email reached the envelope"
    assert "RuntimeError" in raw
    assert "boom" in raw
    lines = [ln for ln in raw.splitlines() if ln.startswith("{")]
    sent_event = json.loads(lines[-1])
    assert re.fullmatch(r"[0-9a-f]{32}", sent_event["event_id"]), sent_event.get("event_id")
    assert sent_event["timestamp"] and "[scrubbed]" not in str(sent_event["timestamp"])
    assert sent_event["sdk"]["version"] == sentry_sdk.VERSION
    assert sent_event["exception"]["values"][0]["value"] == "RuntimeError"
    assert sent_event["contexts"]["trace"]["trace_id"]
    assert re.fullmatch(r"[0-9a-f]{32}", sent_event["contexts"]["trace"]["trace_id"])
    print("sentry sdk scrub ok")
