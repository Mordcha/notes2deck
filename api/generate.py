"""Vercel Python function: POST /api/generate {text, card_type, ticket} -> cards preview + base64 .apkg.
Wraps the Notes2Deck engine (vendored copy of proto/ankigen.py v4 in api/_engine; refresh with `npm run sync-engine`).
Plan, rate-limit, page-quota and spend-cap checks happen in the Next.js route /api/ticket, which signs a 2-minute
ticket bound to the sha256 of the exact text. This function only verifies that ticket (HMAC, ENGINE_TICKET_SECRET).
XAI_API_KEY is read from the server environment only and never returned to the client."""
import base64, hashlib, hmac, json, os, sys, time
from http.server import BaseHTTPRequestHandler

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "_engine"))
import ankigen  # noqa: E402

SECRET = os.environ.get("ENGINE_TICKET_SECRET") or ("" if os.environ.get("VERCEL") else "dev-only-ticket-secret")

def verify(ticket, text, card_type):
    try:
        body, sig = ticket.rsplit(".", 1)
        if not SECRET or not hmac.compare_digest(hmac.new(SECRET.encode(), body.encode(), hashlib.sha256).hexdigest(), sig):
            return "invalid ticket"
        p = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    except Exception:
        return "invalid ticket"
    if p["exp"] < time.time(): return "ticket expired"
    if p["sha"] != hashlib.sha256(text.encode()).hexdigest(): return "ticket does not match text"
    if len(text) > p["maxChars"] or card_type not in p["cardTypes"]: return "ticket does not allow this request"
    return None

def card_view(c):
    if c.get("type") == "cloze":
        return {"type": "cloze", "text": c.get("text", ""), "source": c.get("source", "")}
    return {"type": "qa", "front": c.get("front", ""), "back": c.get("back", ""), "source": c.get("source", "")}

class handler(BaseHTTPRequestHandler):
    def _send(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)

    def do_POST(self):
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0) or 0)) or b"{}")
        except Exception:
            return self._send(400, {"error": "Invalid JSON"})
        text = (body.get("text") or "").strip(); card_type = body.get("card_type", "cloze")
        err = verify(body.get("ticket") or "", text, card_type)
        if err: return self._send(403, {"error": err})
        try:
            path, rep = ankigen.generate_deck(text, card_type=card_type, out_path=None, deck_name="Notes2Deck")
            with open(path, "rb") as f: data = base64.b64encode(f.read()).decode()
            os.remove(path)
        except Exception as e:
            print("generate failed:", type(e).__name__, e, file=sys.stderr)
            return self._send(500, {"error": "Generation failed. Please try again."})
        s = rep["summary"]
        print(json.dumps({"event": "generated", "cards": s.get("final_cards"), "chars": len(text), "est_cost_usd": s.get("est_cost_usd"), "model": s.get("model")}))
        return self._send(200, {"cards": [card_view(c) for c in rep["kept"]],
            "summary": {k: s.get(k) for k in ("final_cards", "coverage_pct", "card_type", "model")},
            "apkg_base64": data, "filename": "notes2deck.apkg"})
