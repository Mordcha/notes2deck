"""Markdown and plain-text tables for card backs.

The model still sees one sentence per cell (ankigen.linearize_tables). This module
keeps the original grid and turns the row a card is about into a small HTML table.
No model call. Cell text is escaped and the markup is a fixed pattern with no attributes.
"""
import html, re

_SEP = re.compile(r"\s*\|[\s|\-:]+")
_WS = re.compile(r" {2,}")
_MAX_COLS = 6
_MAX_ROWS = 4
_CELL = 80


def _norm(s):
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", " ", (s or "").lower())).strip()


def _md_cells(line):
    return [c.strip().replace("**", "") for c in line.strip().strip("|").split("|")]


def _short(cells):
    return 2 <= len(cells) <= _MAX_COLS and all(c and len(c) <= 40 and len(c.split()) <= 6 for c in cells)


def _ws_cells(line):
    raw = line.strip()
    if "\t" in raw:
        cells = [c.strip() for c in raw.split("\t")]
        return cells if all(cells) else []
    if "  " not in raw:
        return []
    return [c for c in _WS.split(raw) if c]


def _make(headers, rows):
    headers = [h.strip() for h in headers]
    clean = []
    for row in rows:
        if len(row) != len(headers):
            continue
        clean.append([c.strip() for c in row])
    if not headers or not clean:
        return None
    sentences = []
    for ri, row in enumerate(clean):
        for h, v in zip(headers[1:], row[1:]):
            if v and v.strip("-–? "):
                sentences.append((f"In {row[0]}, {h} is {v}.", ri))
    return {"headers": headers, "rows": clean, "sentences": sentences}


def parse_tables(text):
    """Markdown pipe tables and short aligned plain-text tables. Nothing else is treated as a table."""
    lines = (text or "").splitlines()
    tables, i, n = [], 0, len(lines)
    while i < n:
        line = lines[i]
        if line.strip().startswith("|") and i + 1 < n and _SEP.fullmatch(lines[i + 1].strip()):
            headers = _md_cells(line)
            i += 2
            rows = []
            while i < n and lines[i].strip().startswith("|"):
                rows.append(_md_cells(lines[i]))
                i += 1
            made = _make(headers, rows)
            if made:
                tables.append(made)
            continue
        cells = _ws_cells(line)
        if _short(cells):
            block = [cells]
            j = i + 1
            while j < n:
                nxt = _ws_cells(lines[j])
                if len(nxt) != len(cells) or not _short(nxt):
                    break
                block.append(nxt)
                j += 1
            if len(block) >= 3:
                made = _make(block[0], block[1:])
                if made:
                    tables.append(made)
                i = j
                continue
        i += 1
    return tables


def _esc(text):
    return html.escape(re.sub(r"\s+", " ", text or "").strip(), quote=True)[:_CELL]


def render_table(headers, rows):
    headers = headers[:_MAX_COLS]
    width = len(headers)
    body_rows = []
    for row in rows[:_MAX_ROWS]:
        cells = list(row[:width])
        if len(cells) < width:
            cells += [""] * (width - len(cells))
        body_rows.append(cells)
    if not headers or not body_rows:
        return ""
    head = "".join(f"<th>{_esc(h)}</th>" for h in headers)
    body = "".join("<tr>" + "".join(f"<td>{_esc(c)}</td>" for c in row) + "</tr>" for row in body_rows)
    return f"<table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table>"


_TABLE_RE = re.compile(
    r"^<table><thead><tr>(?:<th>[^<]{0,80}</th>){1,6}</tr></thead>"
    r"<tbody>(?:<tr>(?:<td>[^<]{0,80}</td>){1,6}</tr>){1,4}</tbody></table>$"
)


def safe_table(html_table):
    return bool(html_table) and bool(_TABLE_RE.fullmatch(html_table))


def _blob(card):
    return _norm(" ".join(str(card.get(k) or "") for k in ("source", "text", "front", "back", "answer")))


def _hit(table, blob):
    for sent, ri in table["sentences"]:
        ns = _norm(sent)
        if ns and ns in blob:
            return ri
    for ri, row in enumerate(table["rows"]):
        label = _norm(row[0])
        if not label or len(label) < 3 or label not in blob:
            continue
        if any(_norm(v) and len(_norm(v)) >= 2 and _norm(v) in blob for v in row[1:]):
            return ri
    return None


def table_html_for(table, row_index):
    """The whole grid when it is already small, otherwise the header plus the row this card tests."""
    headers, rows = table["headers"], table["rows"]
    if len(rows) <= 3 and len(headers) <= 4:
        shown = rows
    else:
        shown = [rows[row_index]]
    html_table = render_table(headers, shown)
    return html_table if safe_table(html_table) else ""


def attach_tables(cards, text):
    """Set card['table'] when the card states a fact from a table in the original notes. No model call."""
    tables = parse_tables(text)
    if not tables or not isinstance(cards, list):
        return cards
    for card in cards:
        if not isinstance(card, dict) or card.get("table"):
            continue
        blob = _blob(card)
        for table in tables:
            ri = _hit(table, blob)
            if ri is None:
                continue
            html_table = table_html_for(table, ri)
            if html_table:
                card["table"] = html_table
            break
    return cards
