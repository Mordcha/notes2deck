"""Tables in notes stay as a small HTML table on the card back and in the .apkg."""
import os, sqlite3, sys, tempfile, zipfile
sys.path.insert(0, "api/_engine")
import ankigen
from tables import attach_tables, parse_tables, safe_table

MD = """| Market | Barriers | Firms |
| --- | --- | --- |
| Oligopoly | High | Few |
| Perfect competition | None | Many |
"""
PLAIN = "Market  Barriers\nOligopoly  High\nPerfect competition  None\n"
NOTE = "Aquaporins are water channels discovered by Peter Agre."

tables = parse_tables(MD)
assert len(tables) == 1 and tables[0]["headers"] == ["Market", "Barriers", "Firms"], tables
assert any("Oligopoly" in s for s, _ in tables[0]["sentences"])
plain = parse_tables(PLAIN)
assert len(plain) == 1 and plain[0]["rows"][0][0] == "Oligopoly", plain
assert parse_tables(NOTE) == []

cards = [
    {"type": "cloze", "text": "In an oligopoly, barriers to entry are {{c1::High}}.", "answer": "High",
     "source": "In Oligopoly, Barriers is High."},
    {"type": "qa", "front": "What is an aquaporin?", "back": "A water channel", "source": NOTE},
]
attach_tables(cards, MD)
assert cards[0]["table"].startswith("<table>"), cards[0]
assert "Oligopoly" in cards[0]["table"] and "High" in cards[0]["table"]
assert "<script" not in cards[0]["table"] and "onclick" not in cards[0]["table"]
assert "table" not in cards[1]
# A wide table keeps the tested row, not every row.
wide = MD + "| Monopoly | Very high | One |\n| Duopoly | Medium | Two |\n"
wide_cards = [{"type": "qa", "front": "Barriers", "back": "High", "source": "In Oligopoly, Barriers is High."}]
attach_tables(wide_cards, wide)
assert wide_cards[0]["table"].count("<tr>") == 2, wide_cards[0]["table"]  # header row is in thead; one body row
assert "Monopoly" not in wide_cards[0]["table"]

evil = ankigen.accept_card({"type": "cloze", "text": "Water is {{c1::H2O}}.", "source": "Water is H2O.",
                            "table": '<table><tr><td><img src=x onerror=alert(1)></td></tr></table>'})
assert evil and "table" not in evil and "<img" not in str(evil)
kept = ankigen.accept_card({**cards[0]})
assert kept and safe_table(kept["table"])

fd, path = tempfile.mkstemp(suffix=".apkg"); os.close(fd)
try:
    ankigen.build([cards[0], cards[1]], "T", path)
    blob = open(path, "rb").read()
    assert b"<table>" in blob and b"Oligopoly" in blob
    assert b"&lt;table&gt;" not in blob
    assert b"<script" not in blob.lower() and b"onerror" not in blob.lower()
    z = zipfile.ZipFile(path)
    db = z.read("collection.anki2")
    open(path + ".db", "wb").write(db)
    conn = sqlite3.connect(path + ".db")
    models = __import__("json").loads(conn.execute("select models from col").fetchone()[0])
    notes = [r[0] for r in conn.execute("select flds from notes")]
    conn.close(); z.close()
    assert any("<table>" in n and "Oligopoly" in n for n in notes)
    by_name = {m["name"]: m for m in models.values()}
    assert [f["name"] for f in by_name["Notes2Deck Basic"]["flds"]][-2:] == ["Table", "Image"]
    assert "{{#Table}}" in by_name["Notes2Deck Cloze"]["tmpls"][0]["afmt"]
    assert "{{Table}}" not in by_name["Notes2Deck Cloze"]["tmpls"][0]["qfmt"]
    assert ".n2d-table" in by_name["Notes2Deck Basic"]["css"]
finally:
    os.remove(path)
    if os.path.exists(path + ".db"): os.remove(path + ".db")
print("tables ok")
