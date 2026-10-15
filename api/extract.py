"""Vercel Python function: POST /api/extract {filename, data_base64, ticket} -> {text, pages}
PDF text extraction with pypdf (Full docs tier; the Next.js /api/ticket route issues an "extract" ticket bound to the
file's sha256). .txt/.md are read in the browser and never come here. Pages are charged at generation time
(1 page = 3,000 characters), not at extraction."""
import base64, io, os, sys
from http.server import BaseHTTPRequestHandler

HERE = os.path.dirname(__file__); sys.path.insert(0, HERE)
from _shared.common import verify, sha, send, read_json, log  # noqa: E402

MAX_PDF_PAGES = 300

def pdf_text(data):
    from pypdf import PdfReader
    r = PdfReader(io.BytesIO(data))
    if r.is_encrypted:
        try: r.decrypt("")
        except Exception: raise ValueError("encrypted")
    if len(r.pages) > MAX_PDF_PAGES: raise ValueError("too many pages")
    parts = []
    for pg in r.pages:
        t = (pg.extract_text() or "").strip()
        if t: parts.append(t)
    return "\n\n".join(parts), len(r.pages)

class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try: body = read_json(self)
        except Exception: return send(self, 413, {"error": "File too large (max about 3 MB)."})
        try: data = base64.b64decode(body.get("data_base64") or "", validate=True)
        except Exception: return send(self, 400, {"error": "Invalid file data"})
        p, err = verify(body.get("ticket") or "", "extract", sha=sha(data))
        if err: return send(self, 403, {"error": err})
        if not data.startswith(b"%PDF"): return send(self, 415, {"error": "Only PDF files are parsed here."})
        try:
            text, pages = pdf_text(data)
        except ValueError as e:
            return send(self, 422, {"error": {"encrypted": "This PDF is password-protected.", "too many pages": f"PDFs over {MAX_PDF_PAGES} pages aren't supported yet."}.get(str(e), "Could not read this PDF.")})
        except Exception as e:
            log("extract_failed", level="error", err=type(e).__name__)
            return send(self, 422, {"error": "Could not read this PDF."})
        if len(text.strip()) < 40:
            return send(self, 422, {"error": "No selectable text found. Scanned PDFs (images) aren't supported yet."})
        log("extracted", pdf_pages=pages, chars=len(text))
        return send(self, 200, {"text": text, "pdf_pages": pages, "chars": len(text)})
