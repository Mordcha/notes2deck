"""Embedded figures attach to the matching card and ship in the .apkg. Bad images are skipped."""
import base64, os, sqlite3, sys, tempfile, zipfile
sys.path.insert(0, "api")
sys.path.insert(0, "api/_engine")
import ankigen
from figures import attach_figures, bitmap_to_png, encode_png, figure_limit_error, fit_for_response, fit_image, from_request, image_note, media_for, prepare, split_data_uris, MAX_BYTES, TARGET_RESPONSE, _b64_len

JPEG = bytes.fromhex("ffd8ffe000104a46494600010100000100010000ffdb004300") + b"\x00" * 64 + bytes.fromhex("ffd9")
assert JPEG[:2] == b"\xff\xd8" and len(JPEG) <= 180_000

class _Bmp:
    def __init__(self, mode, n, px):
        self.width, self.height, self.n_channels, self.mode = 2, 1, n, mode
        self.stride = 2 * n
        self.buffer = px

# Semi-transparent red (BGRA, not premultiplied) keeps its alpha. Opaque blue stays opaque.
bmp = _Bmp("BGRA", 4, bytes([0, 0, 255, 128, 255, 0, 0, 255]))
png = bitmap_to_png(bmp)
assert png[:8] == b"\x89PNG\r\n\x1a\n" and len(png) <= 180_000
import struct, zlib
assert png[25] == 6  # RGBA, so the soft-mask alpha was kept
ida = png.index(b"IDAT")
raw = zlib.decompress(png[ida + 4:ida + 4 + struct.unpack(">I", png[ida - 4:ida])[0]])
assert raw[0] == 0 and raw[1:5] == bytes([255, 0, 0, 128])  # filter byte, then semi-transparent red
# Premultiplied half-red (R stored as 64 of alpha 128) becomes full red.
pre = bitmap_to_png(_Bmp("BGRa", 4, bytes([0, 0, 64, 128, 0, 0, 0, 0])))
assert pre[:8] == b"\x89PNG\r\n\x1a\n"
# Fully opaque gray is RGB/gray, not an alpha PNG. color type is in IHDR byte 9.
gray = encode_png(1, 1, bytes([40, 80, 120]), 3)
assert gray[25] == 2

quote = "The sodium pump moves three sodium ions out of the cell."
near = "Figure. The sodium pump moves three sodium ions out of the cell. Scale bar 1 um."
GIF = b"GIF89a" + b"\x00" * 32
WEBP = b"RIFF" + b"\x00\x00\x00\x00" + b"WEBP" + b"\x00" * 24
figs = from_request([
    {"mime": "image/jpeg", "near": near, "data_base64": base64.b64encode(JPEG).decode()},
    {"mime": "image/png", "near": near, "data_base64": base64.b64encode(JPEG).decode()},
    {"mime": "image/png", "near": near, "data_base64": base64.b64encode(png).decode()},
    {"mime": "image/gif", "near": near, "data_base64": base64.b64encode(GIF).decode()},
    {"mime": "image/webp", "near": near, "data_base64": base64.b64encode(WEBP).decode()},
    {"mime": "image/jpeg", "near": near, "data_base64": "!!!!"},
    "nope",
])
assert [f["name"] for f in figs] == ["n2d-0.jpg", "n2d-1.png", "n2d-2.gif", "n2d-3.webp"], figs

cards = [
    {"type": "cloze", "text": "The sodium pump moves {{c1::three sodium ions}} out.", "source": "L004: " + quote},
    {"type": "qa", "front": "What is an aquaporin?", "back": "A water channel", "source": "Aquaporins are water channels."},
]
attach_figures(cards, figs)
assert cards[0]["image"] == "n2d-0.jpg"
assert "image" not in cards[1]
kept = ankigen.accept_card(cards[0])
assert kept["image"] == "n2d-0.jpg"
evil = ankigen.accept_card({"type": "cloze", "text": "Water is {{c1::H2O}}.", "source": "Water is H2O.", "image": "https://evil.test/a.jpg"})
assert evil and "image" not in evil

text, embedded = split_data_uris("Before. data:image/jpeg;base64," + base64.b64encode(JPEG).decode() + " After the pump.")
assert "base64" not in text and len(embedded) == 1 and embedded[0]["mime"] == "image/jpeg" and "Before" in embedded[0]["near"]
png_text, png_figs = split_data_uris("Caption of the pump. data:image/png;base64," + base64.b64encode(png).decode() + " done")
assert "base64" not in png_text and png_figs[0]["name"].endswith(".png") and png_figs[0]["mime"] == "image/png"
gif_text, gif_figs = split_data_uris("data:image/gif;base64," + base64.b64encode(GIF).decode())
assert gif_figs[0]["mime"] == "image/gif" and "GIF89a" not in gif_text
cleaned, both = prepare("notes", [{"mime": "image/jpeg", "near": near, "data_base64": base64.b64encode(JPEG).decode()}])
assert cleaned == "notes" and len(both) == 1 and both[0]["name"] == "n2d-0.jpg"

fd, path = tempfile.mkstemp(suffix=".apkg"); os.close(fd)
try:
    ankigen.build([cards[0]], "T", path, media=media_for(cards, figs))
    with zipfile.ZipFile(path) as z:
        media = __import__("json").loads(z.read("media"))
        assert "n2d-0.jpg" in media.values(), media
        num = next(k for k, v in media.items() if v == "n2d-0.jpg")
        assert z.read(num)[:2] == b"\xff\xd8"
        db = z.read("collection.anki2")
    open(path + ".db", "wb").write(db)
    conn = sqlite3.connect(path + ".db")
    flds = conn.execute("select flds from notes").fetchone()[0]
    conn.close()
    assert "n2d-0.jpg" in flds
    assert b"evil.test" not in open(path, "rb").read()
finally:
    os.remove(path)
    if os.path.exists(path + ".db"): os.remove(path + ".db")

from figures import MAX_BYTES, MAX_FIGURES
capped = from_request([{"mime": "image/jpeg", "near": near, "data_base64": base64.b64encode(JPEG).decode()} for _ in range(MAX_FIGURES + 1)])
assert len(capped) == MAX_FIGURES == 15 and capped[-1]["name"] == "n2d-14.jpg"

def _packed(n, i):
    return b"\xff\xd8" + bytes((i * 17 + k) & 255 for k in range(n - 2))
media, deck_cards = [], []
for i in range(MAX_FIGURES):
    name = f"n2d-{i}.jpg"
    media.append((name, _packed(MAX_BYTES, i)))
    deck_cards.append({"type": "cloze", "text": f"Pump {i} moves {{{{c1::ions}}}} out.", "source": quote, "image": name})
fd, big = tempfile.mkstemp(suffix=".apkg"); os.close(fd)
try:
    ankigen.build(deck_cards, "Notes2Deck", big, media=media)
    raw = os.path.getsize(big)
finally:
    os.remove(big)
# 15 images of 180 KB. The file itself stays well under the ~4.5 MB response limit.
# Base64 adds about a third; this card set still leaves headroom for the JSON around it.
assert raw < 3_200_000, raw
assert (raw + 2) // 3 * 4 < 4_200_000, raw

import extract, struct, zlib
text, pages = extract.pdf_text(open("scripts/fixtures/wiki-mitochondrion.pdf", "rb").read(), 50, 150000)[:2]
assert pages == 3 and "Mitochondrion" in text

# A FlateDecode image with a soft mask becomes a PNG that keeps the partial alpha.
W = H = 48
rgb_z = zlib.compress(bytes([255, 0, 0]) * (W * H))
mask_z = zlib.compress(bytes([255] * (W // 2) + [128] * (W // 2)) * H)
sentence = b"The sodium pump moves three sodium ions out of the cell."
def _obj(n, body):
    return b"%d 0 obj\n%s\nendobj\n" % (n, body)
content = b"BT /F1 12 Tf 40 700 Td (" + sentence + b") Tj ET\nq 80 0 0 80 40 500 cm /Im1 Do Q\n"
img = (b"<< /Type /XObject /Subtype /Image /Width 48 /Height 48 /ColorSpace /DeviceRGB "
       b"/BitsPerComponent 8 /Filter /FlateDecode /Length %d /SMask 6 0 R >>\nstream\n" % len(rgb_z)) + rgb_z + b"\nendstream"
sm = (b"<< /Type /XObject /Subtype /Image /Width 48 /Height 48 /ColorSpace /DeviceGray "
      b"/BitsPerComponent 8 /Filter /FlateDecode /Length %d >>\nstream\n" % len(mask_z)) + mask_z + b"\nendstream"
bodies = [
    b"<< /Type /Catalog /Pages 2 0 R >>",
    b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 800] /Resources << /Font << /F1 7 0 R >> /XObject << /Im1 5 0 R >> >> /Contents 4 0 R >>",
    b"<< /Length %d >>\nstream\n" % len(content) + content + b"endstream",
    img, sm,
    b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
]
parts, offs = [b"%PDF-1.4\n"], []
for i, body in enumerate(bodies, 1):
    offs.append(sum(len(p) for p in parts))
    parts.append(_obj(i, body))
xref = sum(len(p) for p in parts)
pdf = b"".join(parts) + b"xref\n0 8\n0000000000 65535 f \n" + b"".join(b"%010d 00000 n \n" % o for o in offs)
pdf += b"trailer << /Size 8 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF" % xref
_, _, flate_figs = extract.pdf_text(pdf, 5, 100000)
assert len(flate_figs) == 1 and flate_figs[0]["mime"] == "image/png"
flate = flate_figs[0]["data"]
assert flate[25] == 6  # RGBA
ida = flate.index(b"IDAT")
pixels = zlib.decompress(flate[ida + 4:ida + 4 + struct.unpack(">I", flate[ida - 4:ida])[0]])
assert pixels[1:5] == bytes([255, 0, 0, 255]) and pixels[1 + 24 * 4:5 + 24 * 4] == bytes([255, 0, 0, 128])
assert "sodium pump" in flate_figs[0]["near"]

assert image_note(1, 0) == "1 image was reduced to fit the download."
assert image_note(2, 1) == "2 images were reduced to fit the download. 1 image was left out so the download could be sent."
assert image_note(0, 0) == ""

from PIL import Image
import io, random
rnd = random.Random(3)
photo = Image.frombytes("RGB", (640, 480), bytes(rnd.randrange(256) for _ in range(640 * 480 * 3)))
buf = io.BytesIO(); photo.save(buf, "JPEG", quality=95)
big_jpeg = buf.getvalue()
assert len(big_jpeg) > MAX_BYTES
shrunk = fit_image(big_jpeg)
assert shrunk and shrunk[1] == "image/jpeg" and shrunk[2] is True and MAX_BYTES >= len(shrunk[0]) > 32
same = fit_image(shrunk[0])
assert same[0] == shrunk[0] and same[2] is False
kept = from_request([{"mime": "image/jpeg", "near": near, "data_base64": base64.b64encode(big_jpeg).decode()}])
assert len(kept) == 1 and kept[0]["name"].endswith(".jpg") and kept[0]["reduced"] and len(kept[0]["data"]) <= MAX_BYTES
uri_text, uri_figs = split_data_uris("Pump figure. data:image/jpeg;base64," + base64.b64encode(big_jpeg).decode())
assert "base64" not in uri_text and uri_figs[0]["reduced"] and uri_figs[0]["mime"] == "image/jpeg"

noise = bytes(rnd.randrange(256) if i % 4 != 3 else (40 if (i // 4) % 2 == 0 else 255) for i in range(320 * 240 * 4))
diagram = Image.frombytes("RGBA", (320, 240), noise)
buf = io.BytesIO(); diagram.save(buf, "PNG")
big_png = buf.getvalue()
assert len(big_png) > MAX_BYTES
png_fit = fit_image(big_png)
assert png_fit and png_fit[1] == "image/png" and len(png_fit[0]) <= MAX_BYTES
re = Image.open(io.BytesIO(png_fit[0])).convert("RGBA")
assert re.getpixel((2, 1))[3] < 255 and re.getpixel((1, 1))[3] == 255

buf = io.BytesIO(); photo.save(buf, "GIF")
big_gif = buf.getvalue()
assert len(big_gif) > MAX_BYTES and fit_image(big_gif)[1] in ("image/jpeg", "image/png")
buf = io.BytesIO(); photo.save(buf, "WEBP", quality=90)
big_webp = buf.getvalue()
assert len(big_webp) > MAX_BYTES and fit_image(big_webp)[1] == "image/jpeg"
assert fit_image(b"this is not an image at all, really") is None

pack_figs, pack_cards = [], []
for i in range(4):
    pack_figs.append({"name": f"n2d-{i}.jpg", "mime": "image/jpeg", "data": shrunk[0], "original": big_jpeg, "reduced": True, "pixels": 640 * 480})
    pack_cards.append({"type": "cloze", "text": f"Pump {i} moves {{{{c1::ions}}}} out.", "source": quote, "image": f"n2d-{i}.jpg"})
def measure(media, base):
    return base + sum(len(b) for _, b in media)
note = fit_for_response(pack_cards, pack_figs, lambda media: measure(media, 2_600_000), 0)
size = _b64_len(measure(media_for(pack_cards, pack_figs), 2_600_000))
assert size <= TARGET_RESPONSE, (note, size)
assert "reduced" in note and all(c.get("image") for c in pack_cards)

drop_figs, drop_cards = [], []
for i in range(3):
    drop_figs.append({"name": f"n2d-{i}.jpg", "mime": "image/jpeg", "data": shrunk[0], "original": big_jpeg, "reduced": False, "pixels": (i + 1) * 1000})
    drop_cards.append({"type": "cloze", "text": f"Pump {i} moves {{{{c1::ions}}}} out.", "source": quote, "image": f"n2d-{i}.jpg"})
# Cards alone already fill the budget, so shrinking cannot save the download. The smallest picture is left out first.
drop_note = fit_for_response(drop_cards, drop_figs, lambda media: measure(media, 3_200_000), 0)
assert "left out" in drop_note and "could be sent" not in drop_note
assert drop_cards[0].get("image") in (None, "") and drop_figs[0].get("dropped")
cap = figure_limit_error([{"mime": "image/png", "data_base64": "aaaa"}] * 16)
assert cap and "15" in cap and "16" in cap
assert figure_limit_error([{"mime": "image/png", "data_base64": "aaaa"}] * 15) is None
print("figures ok")
