"""Embedded figures for card backs.

PDF JPEGs are copied through. FlateDecode and other images pdfium can rasterize,
including a soft mask, are encoded as PNG. data-URI JPEG, PNG, GIF, and WebP
already in the notes are kept as-is.

Nothing is fetched or sent to the model. A figure that cannot be read is skipped
and the card is still produced.
"""
import base64, io, re, struct, zlib

MAX_FIGURES = 15
MAX_BYTES = 180_000
MIN_PX = 48
_NAME = re.compile(r"^n2d-\d+\.(?:jpg|png|gif|webp)$")
_DATA = re.compile(r"data:image/(jpeg|jpg|png|gif|webp);base64,([A-Za-z0-9+/=]+)", re.I)
_EXT = {"image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp"}


def _near(text):
    return re.sub(r"\s+", " ", text or "").strip()[:800]


def valid_name(name):
    return isinstance(name, str) and bool(_NAME.fullmatch(name))


def _sized(data):
    return isinstance(data, (bytes, bytearray)) and 32 <= len(data) <= MAX_BYTES


def _kind(data):
    if not _sized(data):
        return None
    if data[:2] == b"\xff\xd8":
        return "image/jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def _name(i, mime):
    return f"n2d-{i}.{_EXT[mime]}"


def _png_chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def encode_png(width, height, pixels, channels):
    """Packed RGB, RGBA, or gray pixels, no row padding. Returns PNG bytes or None."""
    if channels not in (1, 3, 4) or width < 1 or height < 1:
        return None
    if len(pixels) != width * height * channels:
        return None
    color = {1: 0, 3: 2, 4: 6}[channels]
    ihdr = struct.pack(">IIBBBBB", width, height, 8, color, 0, 0, 0)
    stride = width * channels
    rows = bytearray()
    for y in range(height):
        rows.append(0)
        rows += pixels[y * stride:(y + 1) * stride]
    return b"\x89PNG\r\n\x1a\n" + _png_chunk(b"IHDR", ihdr) + _png_chunk(b"IDAT", zlib.compress(bytes(rows), 9)) + _png_chunk(b"IEND", b"")


def _unpremul(c, a):
    if a == 0:
        return 0
    return min(255, (c * 255 + a // 2) // a)


def bitmap_to_png(bmp):
    """Rasterize a pdfium bitmap to PNG. Partial alpha, including a soft mask, is kept.
    A fully opaque mask is stored as RGB so the file stays small."""
    w, h, stride, n = bmp.width, bmp.height, bmp.stride, bmp.n_channels
    if w < 1 or h < 1 or w * h > 2_000_000 or n not in (1, 3, 4):
        return None
    raw = bytes(bmp.buffer)
    if len(raw) < stride * h:
        return None
    mode = bmp.mode
    premul = mode in ("BGRa", "RGRa")
    has_alpha = False
    packed = bytearray()
    for y in range(h):
        row = raw[y * stride:y * stride + w * n]
        if len(row) < w * n:
            return None
        for x in range(w):
            px = row[x * n:(x + 1) * n]
            if mode in ("BGR", "BGRA", "BGRX", "BGRa"):
                b, g, r = px[0], px[1], px[2]
                a = px[3] if mode in ("BGRA", "BGRa") else 255
            elif mode in ("RGB", "RGBA", "RGBX", "RGRa"):
                r, g, b = px[0], px[1], px[2]
                a = px[3] if mode in ("RGBA", "RGRa") else 255
            elif mode == "L":
                r = g = b = px[0]
                a = 255
            else:
                return None
            if premul:
                r, g, b = _unpremul(r, a), _unpremul(g, a), _unpremul(b, a)
            if a < 255:
                has_alpha = True
            packed += bytes((r, g, b, a))
    if not has_alpha:
        rgb = bytearray()
        for i in range(0, len(packed), 4):
            rgb += packed[i:i + 3]
        return encode_png(w, h, bytes(rgb), 3)
    return encode_png(w, h, bytes(packed), 4)


def from_request(raw):
    """Client-supplied figures from a PDF extract. Invalid items are dropped."""
    if not isinstance(raw, list):
        return []
    out = []
    for item in raw:
        if len(out) >= MAX_FIGURES or not isinstance(item, dict):
            continue
        mime = item.get("mime")
        if mime not in _EXT:
            continue
        try:
            data = base64.b64decode(item.get("data_base64") or "", validate=True)
        except Exception:
            continue
        if _kind(data) != mime:
            continue
        out.append({"name": _name(len(out), mime), "mime": mime, "data": bytes(data), "near": _near(item.get("near"))})
    return out


def split_data_uris(text):
    """Remove embedded data-URI images from the text the model will see. Returns (text, figures)."""
    figures = []

    def repl(m):
        if len(figures) >= MAX_FIGURES:
            return ""
        declared = {"jpeg": "image/jpeg", "jpg": "image/jpeg", "png": "image/png", "gif": "image/gif", "webp": "image/webp"}[m.group(1).lower()]
        try:
            data = base64.b64decode(m.group(2), validate=True)
        except Exception:
            return ""
        if _kind(data) != declared:
            return ""
        start = max(0, m.start() - 400)
        figures.append({"name": _name(len(figures), declared), "mime": declared, "data": data, "near": _near((text or "")[start:m.start()])})
        return ""

    return _DATA.sub(repl, text or ""), figures


def prepare(text, requested):
    """Figures plus the note text with embedded data URIs removed. Never raises."""
    try:
        cleaned, embedded = split_data_uris(text or "")
        figures = list(embedded)
        for fig in from_request(requested):
            if len(figures) >= MAX_FIGURES:
                break
            fig = dict(fig)
            fig["name"] = _name(len(figures), fig["mime"])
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
    out = []
    for f in figures:
        if f.get("name") not in names:
            continue
        if _kind(f.get("data")) != f.get("mime"):
            continue
        out.append((f["name"], f["data"]))
    return out


def _image_bytes(obj):
    """JPEG bytes if the stream is already JPEG, otherwise a PNG of the rasterized image."""
    try:
        filters = obj.get_filters()
    except Exception:
        filters = []
    if "DCTDecode" in filters:
        buf = io.BytesIO()
        obj.extract(buf)
        data = buf.getvalue()
        if _kind(data) == "image/jpeg":
            return data, "image/jpeg"
        return None, None
    bmp = obj.get_bitmap(render=True)
    png = bitmap_to_png(bmp)
    if png and _kind(png) == "image/png":
        return png, "image/png"
    return None, None


def page_figures(page, page_text, page_no, limit):
    """JPEG and PNG images on one PDF page. Failures are skipped."""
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
            data, mime = _image_bytes(obj)
            if not data:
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
            found.append({"name": "", "mime": mime, "data": data, "near": _near(near), "page": page_no + 1})
        except Exception:
            continue
        finally:
            try: obj.close()
            except Exception: pass
    return found
