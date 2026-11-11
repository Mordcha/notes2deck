"""Embedded figures attach to the matching card and ship in the .apkg. Bad images are skipped."""
import base64, os, sqlite3, sys, tempfile, zipfile
sys.path.insert(0, "api")
sys.path.insert(0, "api/_engine")
import ankigen
from figures import attach_figures, from_request, media_for, prepare, split_data_uris

JPEG = bytes.fromhex("ffd8ffe000104a46494600010100000100010000ffdb004300") + b"\x00" * 64 + bytes.fromhex("ffd9")
assert JPEG[:2] == b"\xff\xd8" and len(JPEG) <= 180_000

quote = "The sodium pump moves three sodium ions out of the cell."
near = "Figure. The sodium pump moves three sodium ions out of the cell. Scale bar 1 um."
figs = from_request([
    {"mime": "image/jpeg", "near": near, "data_base64": base64.b64encode(JPEG).decode()},
    {"mime": "image/png", "near": near, "data_base64": base64.b64encode(JPEG).decode()},
    {"mime": "image/jpeg", "near": near, "data_base64": "!!!!"},
    "nope",
])
assert len(figs) == 1 and figs[0]["name"] == "n2d-0.jpg"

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
assert "base64" not in text and len(embedded) == 1 and "Before" in embedded[0]["near"]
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

import extract
text, pages = extract.pdf_text(open("scripts/fixtures/wiki-mitochondrion.pdf", "rb").read(), 50, 150000)[:2]
assert pages == 3 and "Mitochondrion" in text
print("figures ok")
