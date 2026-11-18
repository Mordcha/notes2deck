"""Vercel Python function: POST /api/generate
  mode "deck"     {text, card_type, ticket}  -> cards preview + base64 .apkg   (single call, short notes)
  mode "cards"    {text, card_type, ticket}  -> cards only                      (one chunk of a long document)
  mode "assemble" {cards, ticket}            -> merged, de-duplicated .apkg     (after all chunks)
Wraps the Notes2Deck engine (vendored copy of proto/ankigen.py in api/_engine; refresh with `npm run sync-engine`).
Plan, rate limits, page quota and spend cap are enforced by the Next.js route /api/ticket, which signs single-use,
2-minute tickets bound to the exact text (or job). XAI_API_KEY stays server-side."""
import base64, json, os, sys, tempfile, time
from http.server import BaseHTTPRequestHandler

HERE = os.path.dirname(__file__)
sys.path.insert(0, os.path.join(HERE, "_engine")); sys.path.insert(0, HERE)
import ankigen  # noqa: E402
from _shared.common import verify, sha, send, read_json, log, release_token, maintenance  # noqa: E402

FIELDS = ("type", "text", "front", "back", "source", "answer", "table")
SUMMARY_KEYS = ("final_cards", "note_count", "coverage_pct", "card_type", "model", "source_units",
                "fact_lines", "fact_lines_covered", "prompt_version", "prompt_sha", "uncovered_lines")
def card_view(c):
    # Preview and assemble input: known fields only, markup stripped, length-capped. Anki HTML is escaped in build().
    # The image field is the filename only. The bytes travel once, inside the .apkg. Repeating them as data URLs
    # on the cards would put a 15-image deck over the response limit.
    # source is what the learner reads. line_source keeps "L005: …" so a later assemble can still dedupe by line.
    n = ankigen.accept_card(c) or {}
    internal = c.get("line_source") if isinstance(c.get("line_source"), str) and c.get("line_source").strip() else (n.get("source") or "")
    out = {k: n[k] for k in FIELDS if n.get(k)}
    if internal:
        out["source"] = ankigen.export_source(internal)
        if ankigen._LINE_TAG.match(internal):
            out["line_source"] = internal
    if n.get("tags"): out["tags"] = n["tags"]
    if n.get("image"): out["image"] = n["image"]
    return out

def doc_name_of(body):
    raw = body.get("doc_name")
    if not isinstance(raw, str): return ""
    return ankigen.sanitize_doc_name(raw)

def apkg_b64(cards, deck_name, doc_name="", media=None):
    fd, path = tempfile.mkstemp(suffix=".apkg"); os.close(fd)
    try:
        ankigen.build(cards, deck_name, path, doc_name=doc_name, media=media)
        with open(path, "rb") as f: return base64.b64encode(f.read()).decode()
    finally:
        os.remove(path)

def pack_download(cards, figs, deck_name, doc_name, extra):
    """Fit images so the base64 .apkg stays under the response budget, then encode it."""
    from _engine.figures import fit_for_response, media_for
    def measure(media):
        fd, path = tempfile.mkstemp(suffix=".apkg"); os.close(fd)
        try:
            ankigen.build(cards, deck_name, path, doc_name=doc_name, media=media)
            return os.path.getsize(path)
        finally:
            os.remove(path)
    note = fit_for_response(cards, figs, measure, extra)
    return apkg_b64(cards, deck_name, doc_name, media_for(cards, figs)), note

class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if maintenance(self): return
        self.send_error(501)
    do_HEAD = do_GET

    def do_POST(self):
        if maintenance(self): return
        t0 = time.time()
        try: body = read_json(self)
        except Exception: return send(self, 400, {"error": "Invalid or too large request"})
        mode = body.get("mode", "deck")
        if mode == "assemble": return self.assemble(body)
        text = (body.get("text") or "").strip(); card_type = body.get("card_type", "cloze")
        focus = body.get("focus") if isinstance(body.get("focus"), str) else ""
        doc_name = doc_name_of(body)
        figures = body.get("figures")
        from _engine.figures import figure_limit_error
        limited = figure_limit_error(figures)
        if limited: return send(self, 413, {"error": limited})
        p, err = verify(body.get("ticket") or "", "gen", sha=sha(text), focus=focus)
        if err: return send(self, 403, {"error": err})
        if len(text) > p["maxChars"] or card_type not in p["cardTypes"] or len(focus) > 300:
            return send(self, 403, {"error": "ticket does not allow this request"})
        try:
            path, rep = ankigen.generate_deck(text, card_type=card_type, out_path=None, deck_name=p.get("deck", "Notes2Deck"), focus=focus, doc_name=doc_name, figures=figures)
        except Exception as e:
            # Provider status and a redacted body stay in the server log. The response below does not include them.
            extra = {}
            if hasattr(e, "xai_body"):
                extra = {"status": e.xai_status, "body": e.xai_body, "step": e.xai_step}
            msg = ankigen._redact(str(e), os.environ.get("XAI_API_KEY") or "")[:300]
            log("generate_failed", level="error", err=type(e).__name__, msg=msg, chars=len(text), **extra)
            # Ticket is already burned. The release token lets Next give back the free-demo charge.
            # Only this path runs: generate_deck threw, so no cards were returned.
            out = {"error": "Generation failed. Please try again."}
            if p.get("jti"):
                try: out["release"] = release_token(p["jti"])
                except Exception: log("release_token_failed", level="error")
            return send(self, 500, out)
        s = rep["summary"]
        log("xai_usage", level="warning", tokens_in=s.get("tokens_in") or 0, tokens_out=s.get("tokens_out") or 0,
            reasoning_tokens=s.get("reasoning_tokens") or 0, calls=s.get("llm_calls") or 0, model=s.get("model"), chars=len(text))
        log("generated", mode=mode, cards=s.get("final_cards"), chars=len(text), est_cost_usd=s.get("est_cost_usd"),
            model=s.get("model"), secs=round(time.time() - t0, 1), job=p.get("job"))
        kept = rep["kept"]
        figs = rep.get("figures") or []
        # Signed at charge time so the page can replace "N pages left" without a reload.
        left = p.get("pagesLeft")
        try:
            if mode == "deck":
                extra = len(json.dumps([card_view(c) for c in kept], separators=(",", ":")).encode()) + 1200
                b64, note = pack_download(kept, figs, p.get("deck", "Notes2Deck"), doc_name, extra)
                out = {"cards": [card_view(c) for c in kept],
                       "summary": {k: s.get(k) for k in SUMMARY_KEYS if s.get(k) is not None},
                       "apkg_base64": b64, "filename": "notes2deck.apkg", "doc_name": doc_name}
                if note: out["image_note"] = note
            else:
                out = {"cards": [card_view(c) for c in kept],
                       "summary": {k: s.get(k) for k in SUMMARY_KEYS if s.get(k) is not None}}
        finally:
            os.remove(path)
        if type(left) is int and left >= 0: out["pagesLeft"] = left
        return send(self, 200, out)

    def assemble(self, body):
        cards = body.get("cards") or []
        doc_name = doc_name_of(body)
        from _engine.figures import figure_limit_error
        limited = figure_limit_error(body.get("figures"))
        if limited: return send(self, 413, {"error": limited})
        p, err = verify(body.get("ticket") or "", "assemble", job=body.get("job"))
        if err: return send(self, 403, {"error": err})
        if not isinstance(cards, list) or len(cards) > p.get("maxCards", 5000):
            return send(self, 413, {"error": "Too many cards"})
        clean = []
        for c in cards:
            if not isinstance(c, dict): continue
            c = card_view(c)
            if c.get("type") not in ("cloze", "qa") or not c.get("source"): continue
            if c["type"] == "cloze" and not c.get("text"): continue
            if c["type"] == "qa" and not (c.get("front") and c.get("back")): continue
            # Dedupe still sees the line id. The .apkg and the preview use the cleaned source.
            c["_unit"] = ankigen.norm(c.get("line_source") or c["source"])
            clean.append(c)
        if ankigen.v1_enabled():
            import prompts_v1
            kept, removed = prompts_v1.dedupe_views(clean)
        else:
            kept, removed = ankigen.dedupe(clean)
            kept = ankigen.merge_clozes(kept)
        from _engine.figures import from_request, attach_figures
        figs = from_request(body.get("figures"))
        attach_figures(kept, figs)
        log("assembled", job=p.get("job"), cards_in=len(clean), kept=len(kept), duplicates=len(removed))
        b64, note = pack_download(kept, figs, p.get("deck", "Notes2Deck"), doc_name, 2000)
        out = {"apkg_base64": b64, "filename": "notes2deck.apkg",
               "doc_name": doc_name,
               "final_cards": ankigen.study_count(kept), "note_count": len(kept), "duplicates_removed": len(removed)}
        if note: out["image_note"] = note
        left = p.get("pagesLeft")
        if type(left) is int and left >= 0: out["pagesLeft"] = left
        return send(self, 200, out)
