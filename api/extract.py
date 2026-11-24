"""Vercel Python function: POST /api/extract -> {text, pdf_pages, chars}
PDF text extraction with pypdfium2 (Full docs tier). The Next.js /api/ticket route issues an "extract" ticket
bound to the file's sha256 and the account. Two ways in:
  * R2 (when the R2_* env vars are set on the Next.js side): the browser PUTs the file to a presigned R2 URL and
    posts {ticket}. The ticket carries presigned GET and DELETE URLs; this function downloads the object, checks
    its sha256 and size, extracts it, and deletes the object whether or not extraction worked.
  * Legacy base64 (no R2 env): {filename, data_base64, ticket}, capped by the ~4.5 MB function body (3 MB file).
.txt/.md are read in the browser and never come here. Billing is by characters (3,000 per page) in /api/ticket;
the PDF page count is only a limit here, not a billing input."""
import base64, os, sys, urllib.error, urllib.request
from http.server import BaseHTTPRequestHandler

HERE = os.path.dirname(__file__); sys.path.insert(0, HERE)
from _shared.common import verify, sha, send, read_json, log, maintenance  # noqa: E402
from _shared.prose import clean_document  # noqa: E402
from _shared.upload_gate import upload_gate  # noqa: E402

MAX_RAW_CHARS = 500_000          # runaway guard while reading pages, before clean_document
PDF_TIMEOUT_S = 20
FETCH_TIMEOUT_S = 25
DEFAULT_MAX_PAGES = 50
DEFAULT_MAX_CHARS = 150_000
DEFAULT_MAX_BYTES = 50_000_000
SPLIT = "Split longer documents into parts of up to {pages} pages or {chars} characters and upload each part."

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

def pdf_text(data, max_pages, max_chars=DEFAULT_MAX_CHARS):
    """Text of every page. Raises ValueError('pages:N'), ('chars:N'), ('encrypted') or ('oversize')."""
    def work():
        import pypdfium2 as pdfium
        try:
            doc = pdfium.PdfDocument(data)
        except pdfium.PdfiumError as e:
            if "password" in str(e).lower(): raise ValueError("encrypted")
            raise ValueError("unreadable")
        try:
            n = len(doc)
            if n > max_pages: raise ValueError(f"pages:{n}")
            from _engine.figures import MAX_FIGURES, page_figures
            parts, total, figures = [], 0, []
            for i in range(n):
                page = doc[i]
                try:
                    tp = page.get_textpage()
                    try: t = (tp.get_text_bounded() or "").replace("\r\n", "\n").replace("\r", "\n").strip()
                    finally: tp.close()
                    if t and len(figures) < MAX_FIGURES:
                        try:
                            figures.extend(page_figures(page, t, i, MAX_FIGURES - len(figures)))
                        except Exception:
                            pass
                finally: page.close()
                if not t: continue
                total += len(t)
                if total > MAX_RAW_CHARS: raise ValueError(f"chars:{total}+")
                parts.append(t)
            text = clean_document("\n\n".join(parts))
            if len(text) > max_chars: raise ValueError(f"chars:{len(text)}")
            return text, n, figures
        finally:
            doc.close()
    try:
        return bounded(work)
    except TimeoutError:
        raise ValueError("oversize")

def fetch(url, max_bytes):
    """Download a presigned GET. Returns bytes, or raises ValueError('toobig') / ('missing')."""
    req = urllib.request.Request(url, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=FETCH_TIMEOUT_S) as r:
            n = int(r.headers.get("Content-Length") or 0)
            if n > max_bytes: raise ValueError("toobig")
            data = r.read(max_bytes + 1)
    except urllib.error.HTTPError as e:
        raise ValueError("missing" if e.code in (403, 404) else "fetch")
    if len(data) > max_bytes: raise ValueError("toobig")
    return data

def delete(url):
    if not url: return
    try:
        urllib.request.urlopen(urllib.request.Request(url, method="DELETE"), timeout=10).close()
    except Exception as e:
        log("r2_delete_failed", level="warning", err=type(e).__name__)   # the bucket's 1-day lifecycle rule is the backstop

def limits(p):
    def num(k, d, hi):
        try: v = int(p.get(k) or 0)
        except (TypeError, ValueError): v = 0
        return v if 0 < v <= hi else d
    return num("maxPages", DEFAULT_MAX_PAGES, 1000), num("maxChars", DEFAULT_MAX_CHARS, 1_000_000), num("maxBytes", DEFAULT_MAX_BYTES, 100_000_000)

class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if maintenance(self): return
        self.send_error(501)
    do_HEAD = do_GET

    def do_POST(self):
        if maintenance(self): return
        # Session and Full docs before any byte of the body is parsed. A signed-out
        # multipart post used to die in read_json and answer 413.
        blocked = upload_gate(self.headers)
        if blocked: return send(self, blocked[0], {"error": blocked[1]})
        try: body = read_json(self)
        except Exception: return send(self, 413, {"error": "File too large for direct upload (max 3 MB)."})
        p, err = verify(body.get("ticket") or "", "extract")
        if err: return send(self, 403, {"error": err})
        max_pages, max_chars, max_bytes = limits(p)
        r2 = p.get("src") == "r2"
        try:
            code, obj = self._run(body, p, r2, max_pages, max_chars, max_bytes)
        finally:
            # Delete before answering, so the object is gone even if the runtime stops after the response.
            if r2: delete(str(p.get("delUrl") or ""))
        return send(self, code, obj)

    def _run(self, body, p, r2, max_pages, max_chars, max_bytes):
        split = SPLIT.format(pages=max_pages, chars=f"{max_chars:,}")
        if r2:
            try: data = fetch(str(p.get("getUrl") or ""), max_bytes)
            except ValueError as e:
                if str(e) == "toobig": return 413, {"error": f"That file is over {max_bytes // 1_000_000} MB. {split}"}
                return 400, {"error": "The upload didn't arrive. Please try again."}
            except Exception as e:
                log("r2_fetch_failed", level="error", err=type(e).__name__)
                return 502, {"error": "The upload didn't arrive. Please try again."}
        else:
            try: data = base64.b64decode(body.get("data_base64") or "", validate=True)
            except Exception: return 400, {"error": "Invalid file data"}
        if sha(data) != p.get("sha"): return 403, {"error": "ticket does not match sha"}
        if not data.startswith(b"%PDF"): return 415, {"error": "Only PDF files are parsed here."}
        return self._extract(data, max_pages, max_chars)

    def _extract(self, data, max_pages, max_chars):
        split = SPLIT.format(pages=max_pages, chars=f"{max_chars:,}")
        try:
            text, pages, figures = pdf_text(data, max_pages, max_chars)
        except ValueError as e:
            msg = str(e)
            if msg.startswith("pages:"):
                return (413, {"error": f"This PDF has {msg.split(':', 1)[1]} pages. Full docs reads up to {max_pages} pages per upload. {split}"})
            if msg.startswith("chars:"):
                n = msg.split(":", 1)[1]
                shown = f"more than {MAX_RAW_CHARS:,}" if n.endswith("+") else f"{int(n):,}"
                return (413, {"error": f"This PDF has {shown} characters of text. Full docs reads up to {max_chars:,} characters per upload. {split}"})
            if msg == "oversize":
                return (422, {"error": "This PDF took too long to read. " + split})
            return (422, {"error": {"encrypted": "This PDF is password-protected."}.get(msg, "Could not read this PDF.")})
        except Exception as e:
            log("extract_failed", level="error", err=type(e).__name__)
            return (422, {"error": "Could not read this PDF."})
        if len(text.strip()) < 40:
            return (422, {"error": "No selectable text found. Scanned PDFs (images) aren't supported yet."})
        log("extracted", pdf_pages=pages, chars=len(text), figures=len(figures))
        out = {"text": text, "pdf_pages": pages, "chars": len(text)}
        if figures:
            out["figures"] = [{"id": f"f{n}", "page": f["page"], "near": f["near"], "mime": f["mime"],
                               "reduced": bool(f.get("reduced")),
                               "data_base64": base64.b64encode(f["data"]).decode()} for n, f in enumerate(figures)]
        return (200, out)
