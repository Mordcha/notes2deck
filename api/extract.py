"""Vercel Python function: POST /api/extract {filename, data_base64, ticket} -> {text, pdf_pages, pdf_proof}
PDF text extraction with pypdf (Full docs tier; the Next.js /api/ticket route issues an "extract" ticket bound to the
file's sha256 and the account). .txt/.md are read in the browser and never come here. pdf_proof signs the real
page count to the extracted text so generation can bill min(pages, character estimate) without trusting the browser."""
import base64, io, os, sys
from http.server import BaseHTTPRequestHandler

HERE = os.path.dirname(__file__); sys.path.insert(0, HERE)
from _shared.common import verify, sha, send, read_json, log, js_slice, pdf_proof, maintenance  # noqa: E402
from _shared.prose import clean_document  # noqa: E402

MAX_PDF_OUTPUT = 8_000_000
MAX_EXTRACT_CHARS = 500_000
PDF_TIMEOUT_S = 20

def tighten_pdf_limits():
    """pypdf's defaults allow tens of megabytes of decompressed output per stream. Cap them."""
    import pypdf.filters as filters
    for name in ("ZLIB_MAX_OUTPUT_LENGTH", "LZW_MAX_OUTPUT_LENGTH", "JBIG2_MAX_OUTPUT_LENGTH",
                 "RUN_LENGTH_MAX_OUTPUT_LENGTH", "MAX_ARRAY_BASED_STREAM_OUTPUT_LENGTH",
                 "MAX_DECLARED_STREAM_LENGTH", "FLATE_MAX_BUFFER_SIZE", "FLATE_MAX_ROW_LENGTH"):
        cur = getattr(filters, name, None)
        if isinstance(cur, int): setattr(filters, name, min(cur, MAX_PDF_OUTPUT))

def bounded(fn, seconds=PDF_TIMEOUT_S):
    """Stop a runaway parse. SIGALRM only works in the main interpreter; Vercel's Python
    runtime is not that, and signal.signal then raises ValueError for every file."""
    import signal
    if not hasattr(signal, "SIGALRM"): return fn()
    try:
        def handler(signum, frame): raise TimeoutError("pdf")
        old = signal.signal(signal.SIGALRM, handler)
    except ValueError:
        return fn()
    signal.alarm(seconds)
    try: return fn()
    finally:
        signal.alarm(0)
        signal.signal(signal.SIGALRM, old)

def pdf_text(data, max_pages):
    tighten_pdf_limits()
    def work():
        from pypdf import PdfReader
        r = PdfReader(io.BytesIO(data))
        if r.is_encrypted:
            try: r.decrypt("")
            except Exception: raise ValueError("encrypted")
        n = len(r.pages)
        if n > max_pages: raise ValueError(f"pages:{n}")
        parts, total = [], 0
        for pg in r.pages:
            t = (pg.extract_text() or "").strip()
            if not t: continue
            total += len(t)
            if total > MAX_EXTRACT_CHARS: raise ValueError("oversize")
            parts.append(t)
        return clean_document("\n\n".join(parts)), n
    try:
        return bounded(work)
    except TimeoutError:
        raise ValueError("oversize")
    except Exception as e:
        if type(e).__name__ == "LimitReachedError": raise ValueError("oversize")
        raise

class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if maintenance(self): return
        self.send_error(501)
    do_HEAD = do_GET

    def do_POST(self):
        if maintenance(self): return
        try: body = read_json(self)
        except Exception: return send(self, 413, {"error": "File too large (max about 3 MB)."})
        try: data = base64.b64decode(body.get("data_base64") or "", validate=True)
        except Exception: return send(self, 400, {"error": "Invalid file data"})
        p, err = verify(body.get("ticket") or "", "extract", sha=sha(data))
        if err: return send(self, 403, {"error": err})
        if not data.startswith(b"%PDF"): return send(self, 415, {"error": "Only PDF files are parsed here."})
        max_pages = int(p.get("maxPages") or 300)
        try:
            text, pages = pdf_text(data, max_pages)
        except ValueError as e:
            msg = str(e)
            if msg.startswith("pages:"):
                return send(self, 413, {"error": f"This PDF has {msg.split(':', 1)[1]} pages. Your plan allows {max_pages} pages per file."})
            if msg == "oversize":
                return send(self, 422, {"error": "This PDF is too complex to read."})
            return send(self, 422, {"error": {"encrypted": "This PDF is password-protected."}.get(msg, "Could not read this PDF.")})
        except Exception as e:
            log("extract_failed", level="error", err=type(e).__name__)
            return send(self, 422, {"error": "Could not read this PDF."})
        if len(text.strip()) < 40:
            return send(self, 422, {"error": "No selectable text found. Scanned PDFs (images) aren't supported yet."})
        log("extracted", pdf_pages=pages, chars=len(text))
        sub = str(p.get("sub") or "")
        try: max_chars = int(p.get("maxChars") or 0)
        except (TypeError, ValueError): max_chars = 0
        if max_chars < 1 or max_chars > 1_000_000: max_chars = 60_000
        # The deck is the text the browser keeps, which is this extract trimmed to the plan cap.
        kept = js_slice(text, max_chars).strip()
        return send(self, 200, {"text": text, "pdf_pages": pages, "chars": len(text), "pdf_proof": pdf_proof(pages, kept, sub)})
