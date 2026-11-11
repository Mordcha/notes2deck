"""Embedded figures for card backs.

PDF JPEGs and data-URI images already in the notes are attached locally.
Nothing is fetched, re-encoded, or sent to the model. A figure that cannot
be read is skipped and the card is still produced.
"""
import base64, io, re

MAX_FIGURES = 8
MAX_BYTES = 180_000
MIN_PX = 48
_NAME = re.compile(r"^n2d-\d+\.jpg$")
_DATA = re.compile(r"data:image/(?:jpeg|jpg|png);base64,([A-Za-z0-9+/=]+)", re.I)


def _near(text):
    return re.sub(r"\s+", " ", text or "").strip()[:800]


def valid_name(name):
    return isinstance(name, str) and bool(_NAME.fullmatch(name))


def _jpeg(data):
    return isinstance(data, (bytes, bytearray)) and len(data) >= 32 and len(data) <= MAX_BYTES and data[:2] == b"\xff\xd8"


def from_request(raw):
    """Client-supplied figures from a PDF extract. Invalid items are dropped."""
    if not isinstance(raw, list):
        return []
    out = []
    for item in raw:
        if len(out) >= MAX_FIGURES or not isinstance(item, dict):
            continue
        if item.get("mime") != "image/jpeg":
            continue
        try:
            data = base64.b64decode(item.get("data_base64") or "", validate=True)
        except Exception:
            continue
        if not _jpeg(data):
            continue
        out.append({"name": f"n2d-{len(out)}.jpg", "mime": "image/jpeg", "data": bytes(data), "near": _near(item.get("near"))})
    return out


def split_data_uris(text):
    """Remove embedded data-URI images from the text the model will see. Returns (text, figures)."""
    figures = []

    def repl(m):
        if len(figures) >= MAX_FIGURES:
            return ""
        try:
            data = base64.b64decode(m.group(1), validate=True)
        except Exception:
            return ""
        if not _jpeg(data):
            return ""
        start = max(0, m.start() - 400)
        figures.append({"name": f"n2d-{len(figures)}.jpg", "mime": "image/jpeg", "data": data, "near": _near(text[start:m.start()])})
        return ""

    cleaned = _DATA.sub(repl, text or "")
    return cleaned, figures


def prepare(text, requested):
    """Figures plus the note text with embedded data URIs removed. Never raises."""
    try:
        cleaned, embedded = split_data_uris(text or "")
        figures = list(embedded)
        for fig in from_request(requested):
            if len(figures) >= MAX_FIGURES:
                break
            fig = dict(fig)
            fig["name"] = f"n2d-{len(figures)}.jpg"
            figures.append(fig)
        return cleaned, figures
    except Exception:
        return text or "", []


def _norm(s):
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", " ", (s or "").lower())).strip()


def attach_figures(cards, figures):
    """Put a matching figure filename on the card. Unmatched cards are unchanged."""
    if not figures or not isinstance(cards, list):
        return cards
    used = set()
    for card in cards:
        if not isinstance(card, dict) or card.get("image"):
            continue
        raw = str(card.get("source") or card.get("text") or card.get("front") or "")
        raw = re.sub(r"^\s*L\d{3,5}(?:[ ,]+L\d{3,5}){0,3}\s*:\s*", "", raw)
        quote = _norm(raw)
        if len(quote) < 12:
            continue
        best = None
        for fig in figures:
            if fig["name"] in used:
                continue
            near = _norm(fig.get("near"))
            if not near:
                continue
            probe = quote[:60]
            if probe and probe in near:
                best = fig
                break
        if not best:
            continue
        used.add(best["name"])
        card["image"] = best["name"]
    return cards


def media_for(cards, figures):
    names = {c.get("image") for c in cards if isinstance(c, dict)}
    return [(f["name"], f["data"]) for f in figures if f["name"] in names and _jpeg(f["data"])]


def page_figures(page, page_text, page_no, limit):
    """JPEG images on one PDF page. Failures are skipped."""
    import pypdfium2 as pdfium
    found = []
    try:
        objects = list(page.get_objects(max_depth=2))
    except Exception:
        return found
    for obj in objects:
        if len(found) >= limit:
            break
        try:
            if not isinstance(obj, pdfium.PdfImage):
                continue
            w, h = obj.get_px_size()
            if w < MIN_PX or h < MIN_PX or w * h > 2_000_000:
                continue
            buf = io.BytesIO()
            obj.extract(buf)
            data = buf.getvalue()
            if not _jpeg(data):
                continue
            near = page_text
            try:
                left, bottom, right, top = obj.get_bounds()
                tp = page.get_textpage()
                try:
                    local = tp.get_text_bounded(left - 40, bottom - 80, right + 40, top + 80) or ""
                finally:
                    tp.close()
                if len(local.strip()) >= 12:
                    near = local
            except Exception:
                pass
            found.append({"name": "", "mime": "image/jpeg", "data": data, "near": _near(near), "page": page_no + 1})
        except Exception:
            continue
        finally:
            try: obj.close()
            except Exception: pass
    return found
