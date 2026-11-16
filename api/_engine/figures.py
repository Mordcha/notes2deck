"""Embedded figures for card backs.

PDF JPEGs are copied through. FlateDecode and other images pdfium can rasterize,
including a soft mask, are encoded as PNG. data-URI JPEG, PNG, GIF, and WebP
already in the notes are kept when they are small.

An image over 180 KB is downscaled and re-encoded until it fits. Photos become
JPEG. A diagram with transparency stays a paletted PNG. GIF and WebP may become
JPEG or PNG. An image is skipped only when it cannot be decoded or still cannot
fit. Pillow does the resize. Nothing is fetched or sent to the model.
"""
import base64, io, re, struct, zlib

MAX_FIGURES = 15
MAX_BYTES = 180_000
# Raw image bytes accepted on one deck before shrink. The /try guard uses the same ceiling.
MAX_UPLOAD_BYTES = 4_000_000
# Do not attempt to decode a single image larger than this. The request body is
# already capped near 4.4 MB; this only guards a PDF stream.
MAX_SOURCE = 20_000_000
# base64(.apkg) plus the rest of the JSON stays this far under the 4.5 MB response cap.
TARGET_RESPONSE = 4_200_000
MIN_PX = 48
_NAME = re.compile(r"^n2d-\d+\.(?:jpg|png|gif|webp)$")
_DATA = re.compile(r"data:image/(jpeg|jpg|png|gif|webp);base64,([A-Za-z0-9+/=]+)", re.I)
_EXT = {"image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp"}


def _near(text):
    return re.sub(r"\s+", " ", text or "").strip()[:800]


def valid_name(name):
    return isinstance(name, str) and bool(_NAME.fullmatch(name))


def _magic(data):
    if not isinstance(data, (bytes, bytearray)) or len(data) < 12:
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


def _kind(data):
    """A packaged image: known type, and already within the per-image cap."""
    if not isinstance(data, (bytes, bytearray)) or len(data) < 32 or len(data) > MAX_BYTES:
        return None
    return _magic(data)


def _transparent(im):
    if im.mode in ("RGBA", "LA"):
        lo, _hi = im.getchannel("A").getextrema()
        return lo < 255
    return im.mode == "P" and "transparency" in im.info


def _fit_jpeg(im, budget):
    from PIL import Image
    side = min(1600, max(im.size))
    quality = 75
    for _ in range(8):
        work = im.convert("RGB")
        if max(work.size) > side:
            work.thumbnail((side, side), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        work.save(buf, "JPEG", quality=quality, optimize=True)
        data = buf.getvalue()
        if len(data) <= budget:
            return data
        if quality > 40:
            quality -= 15
        else:
            side = int(side * 0.7)
            quality = 65
        if side < 120:
            break
    return None


def _fit_png(im, budget):
    from PIL import Image
    side = min(1200, max(im.size))
    colors = 128
    for _ in range(8):
        work = im.convert("RGBA")
        if max(work.size) > side:
            work.thumbnail((side, side), Image.Resampling.LANCZOS)
        try:
            q = work.quantize(colors=colors, method=Image.Quantize.FASTOCTREE)
        except Exception:
            return None
        buf = io.BytesIO()
        q.save(buf, "PNG", optimize=True)
        data = buf.getvalue()
        if len(data) <= budget and _magic(data) == "image/png":
            return data
        if colors > 32:
            colors //= 2
        else:
            side = int(side * 0.7)
            colors = 64
        if side < 80:
            break
    return None


def fit_image(data, budget=MAX_BYTES):
    """Return (bytes, mime, reduced, pixels) or None.

    Bytes already under the budget are kept, including GIF and WebP. Anything
    larger is opened with Pillow and re-encoded. pixels is the picture's area
    before the resize, used later to decide which image is least worth keeping.
    """
    if not isinstance(data, (bytes, bytearray)) or len(data) < 32 or len(data) > MAX_SOURCE:
        return None
    budget = max(8_000, min(int(budget), MAX_BYTES))
    magic = _magic(data)
    if magic and len(data) <= budget:
        return bytes(data), magic, False, 0
    try:
        from PIL import Image
        im = Image.open(io.BytesIO(bytes(data)))
        im.load()
        pixels = im.size[0] * im.size[1]
        alpha = _transparent(im)
    except Exception:
        return None
    out = _fit_png(im, budget) if alpha else _fit_jpeg(im, budget)
    mime = "image/png" if alpha else "image/jpeg"
    if not out or _magic(out) != mime or len(out) > budget:
        return None
    return out, mime, True, pixels


def _stored(data, declared, already=False):
    """Fit one image. Returns a figure body without a name, or None."""
    if _magic(data) != declared:
        return None
    fitted = fit_image(data, MAX_BYTES)
    if not fitted:
        return None
    out, mime, reduced, pixels = fitted
    return {"mime": mime, "data": out, "original": bytes(data), "reduced": bool(already or reduced), "pixels": pixels}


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


def figure_limit_error(raw):
    """Reject a paste that breaks the image cap. None when the list is allowed."""
    if not raw:
        return None
    if not isinstance(raw, list):
        return "Invalid images."
    if len(raw) > MAX_FIGURES:
        return "A deck can include up to 15 images. This deck has %d. Remove the extra images and try again." % len(raw)
    total = 0
    for item in raw:
        if not isinstance(item, dict):
            continue
        b64 = item.get("data_base64")
        if not isinstance(b64, str):
            continue
        try:
            total += len(base64.b64decode(b64, validate=False))
        except Exception:
            continue
    if total > MAX_UPLOAD_BYTES:
        return "These images are over 4 MB together. Remove one, or use a smaller image. Large images under that limit are shrunk to fit."
    return None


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
        stored = _stored(data, mime, already=item.get("reduced") is True)
        if not stored:
            continue
        stored["name"] = _name(len(out), stored["mime"])
        stored["near"] = _near(item.get("near"))
        out.append(stored)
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
        stored = _stored(data, declared)
        if not stored:
            return ""
        start = max(0, m.start() - 400)
        stored["name"] = _name(len(figures), stored["mime"])
        stored["near"] = _near((text or "")[start:m.start()])
        figures.append(stored)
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
        if f.get("dropped") or f.get("name") not in names:
            continue
        if _kind(f.get("data")) != f.get("mime"):
            continue
        out.append((f["name"], f["data"]))
    return out


def _b64_len(n):
    return 4 * ((n + 2) // 3)


def image_note(reduced, dropped):
    """One plain sentence for the result, or empty when nothing changed."""
    parts = []
    if reduced == 1:
        parts.append("1 image was reduced to fit the download.")
    elif reduced > 1:
        parts.append(f"{reduced} images were reduced to fit the download.")
    if dropped == 1:
        parts.append("1 image was left out so the download could be sent.")
    elif dropped > 1:
        parts.append(f"{dropped} images were left out so the download could be sent.")
    return " ".join(parts)


def _clear_image(cards, name):
    for c in cards:
        if isinstance(c, dict) and c.get("image") == name:
            c.pop("image", None)


def _rename_image(cards, old, new):
    for c in cards:
        if isinstance(c, dict) and c.get("image") == old:
            c["image"] = new


def fit_for_response(cards, figures, measure, extra=0):
    """Shrink every attached image by the same ratio when the .apkg would exceed the response budget.

    measure(media) returns the .apkg size in bytes. The smallest pictures are left out
    only when shrinking is not enough. Returns the note to show the user.
    """
    def active():
        names = {c.get("image") for c in cards if isinstance(c, dict) and c.get("image")}
        return [f for f in figures if f.get("name") in names and not f.get("dropped")]

    def too_big(n):
        return _b64_len(n) + max(0, int(extra or 0)) > TARGET_RESPONSE

    reduced = sum(1 for f in active() if f.get("reduced"))
    dropped = 0
    try:
        n = measure(media_for(cards, figures))
    except Exception:
        return image_note(reduced, dropped)
    if not too_big(n):
        return image_note(reduced, dropped)

    group = active()
    media_total = sum(len(f.get("data") or b"") for f in group) or 1
    over = _b64_len(n) + max(0, int(extra or 0)) - TARGET_RESPONSE
    cut = int(over * 3 / 4) + 4096
    ratio = max(0.2, (media_total - cut) / media_total)
    for f in group:
        source = f.get("original") or f.get("data")
        budget = min(MAX_BYTES, max(10_000, int(len(f.get("data") or b"") * ratio)))
        if len(f.get("data") or b"") <= budget:
            continue
        fitted = fit_image(source, budget)
        if not fitted:
            continue
        data, mime, did, pixels = fitted
        if len(data) >= len(f["data"]):
            continue
        if not f.get("reduced"):
            reduced += 1
            f["reduced"] = True
        elif did:
            f["reduced"] = True
        f["data"] = data
        if pixels:
            f["pixels"] = pixels
        if mime != f.get("mime"):
            new = re.sub(r"\.(?:jpg|png|gif|webp)$", "." + _EXT[mime], f["name"])
            if new != f["name"] and valid_name(new):
                _rename_image(cards, f["name"], new)
                f["name"] = new
            f["mime"] = mime

    try:
        n = measure(media_for(cards, figures))
    except Exception:
        return image_note(reduced, dropped)
    if not too_big(n):
        return image_note(reduced, dropped)

    group = active()
    group.sort(key=lambda f: (f.get("pixels") or 10 ** 12, len(f.get("data") or b"")))
    for f in group:
        try:
            if not too_big(measure(media_for(cards, figures))):
                break
        except Exception:
            break
        f["dropped"] = True
        if f.get("reduced"):
            reduced = max(0, reduced - 1)
        dropped += 1
        _clear_image(cards, f["name"])
    try:
        still = too_big(measure(media_for(cards, figures)))
    except Exception:
        still = True
    if not still:
        return image_note(reduced, dropped)
    # The cards alone may still exceed the budget. Don't claim the download was saved.
    left = "1 image was left out." if dropped == 1 else (f"{dropped} images were left out." if dropped else "")
    return " ".join(p for p in (image_note(reduced, 0), left) if p)


def _pil_from_bitmap(bmp):
    """A Pillow image from a pdfium bitmap. Large pictures are what this path is for."""
    from PIL import Image
    w, h, stride, n = bmp.width, bmp.height, bmp.stride, bmp.n_channels
    if w < 1 or h < 1 or w * h > 12_000_000 or n not in (1, 3, 4):
        return None
    raw = bytes(bmp.buffer[:stride * h])
    if len(raw) < stride * h:
        return None
    mode = bmp.mode
    if mode == "L":
        return Image.frombuffer("L", (w, h), raw, "raw", "L", stride, 1).copy()
    if mode in ("RGB", "RGBA"):
        return Image.frombuffer(mode, (w, h), raw, "raw", mode, stride, 1).copy()
    if mode in ("BGR", "BGRA", "BGRX", "BGRa"):
        pilmode = "RGBA" if mode in ("BGRA", "BGRa") else "RGB"
        im = Image.frombuffer(pilmode, (w, h), raw, "raw", mode if mode != "BGRa" else "BGRA", stride, 1).copy()
        if mode == "BGRa" and im.mode == "RGBA":
            px = im.load()
            for y in range(h):
                for x in range(w):
                    r, g, b, a = px[x, y]
                    if a not in (0, 255):
                        px[x, y] = (_unpremul(r, a), _unpremul(g, a), _unpremul(b, a), a)
        return im
    return None


def _image_bytes(obj):
    """JPEG bytes if the stream is already JPEG, otherwise a PNG of the rasterized image.

    The bytes may be larger than 180 KB. The caller shrinks them.
    """
    try:
        filters = obj.get_filters()
    except Exception:
        filters = []
    if "DCTDecode" in filters:
        buf = io.BytesIO()
        obj.extract(buf)
        data = buf.getvalue()
        if _magic(data) == "image/jpeg" and len(data) <= MAX_SOURCE:
            return data, "image/jpeg", False
        return None, None, False
    bmp = obj.get_bitmap(render=True)
    png = bitmap_to_png(bmp)
    if png and _magic(png) == "image/png":
        return png, "image/png", False
    im = _pil_from_bitmap(bmp)
    if im is None:
        return None, None, False
    alpha = _transparent(im)
    out = _fit_png(im, MAX_BYTES) if alpha else _fit_jpeg(im, MAX_BYTES)
    mime = "image/png" if alpha else "image/jpeg"
    if not out or _magic(out) != mime:
        return None, None, False
    return out, mime, True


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
            if w < MIN_PX or h < MIN_PX or w * h > 12_000_000:
                continue
            data, mime, prefit = _image_bytes(obj)
            if not data:
                continue
            stored = _stored(data, mime, already=prefit)
            if not stored:
                continue
            data, mime = stored["data"], stored["mime"]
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
            found.append({"name": "", "mime": mime, "data": data, "near": _near(near), "page": page_no + 1, "reduced": stored["reduced"], "pixels": stored["pixels"]})
        except Exception:
            continue
        finally:
            try: obj.close()
            except Exception: pass
    return found
