"""The scrubber must drop pasted notes, card text, prompts, and emails, and keep type, stack, route, and status."""
import json, sys
sys.path.insert(0, "api")
from _shared.sentry_scrub import before_breadcrumb, before_send, scrub_event

NOTE = "The Krebs cycle starts with acetyl-CoA in the mitochondrial matrix."
EMAIL = "student@example.com"
FAKE_DSN = "https://publickey@o123.ingest.us.sentry.io/456"

event = {
    "message": "generate_failed",
    "transaction": "POST /api/generate?note=" + NOTE,
    "platform": "python",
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
    },
    "tags": {"route": "/api/generate", "log_event": "generate_failed"},
    "exception": {"values": [{
        "type": "RuntimeError",
        "value": "failed while reading " + NOTE + " for " + EMAIL,
        "stacktrace": {"frames": [{
            "filename": "api/generate.py",
            "function": "do_POST",
            "lineno": 67,
            "in_app": True,
            "vars": {"text": NOTE, "body": {"text": NOTE}},
            "context_line": NOTE,
        }]},
    }]},
    "breadcrumbs": {"values": [
        {"category": "console", "message": NOTE, "data": {"text": NOTE}},
        {"category": "httplib", "message": NOTE, "data": {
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
ex = out["exception"]["values"][0]
assert ex["type"] == "RuntimeError"
assert ex["value"] == "[scrubbed]"
frame = ex["stacktrace"]["frames"][0]
assert frame["filename"] == "api/generate.py"
assert frame["function"] == "do_POST"
assert frame["lineno"] == 67
assert frame["vars"] == "[scrubbed]"
assert frame["context_line"] == "[scrubbed]"
crumbs = out["breadcrumbs"]["values"]
assert len(crumbs) == 1, crumbs
assert crumbs[0]["category"] == "httplib"
assert crumbs[0]["data"]["status_code"] == 500
assert crumbs[0]["data"]["url"] == "/v1/chat/completions"
assert crumbs[0]["message"] == "[scrubbed]"
# Values that are not JSON-ish must not be copied through.
weird = scrub_event({"extra": {"blob": object()}})
assert "object at" not in json.dumps(weird)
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
    print("sentry sdk scrub ok")
