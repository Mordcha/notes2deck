"""Score generated cards against regression/expected/*.json.

Line ids in the expected files are raw 1-based file lines (blanks count). Generated
ids are the pipeline's filtered numbering, so every card is remapped with line_text
before overlap, must_skip, optional_lines, or uncarded_fact_lines are applied.
"""
import hashlib, json, os, re, unicodedata
from difflib import SequenceMatcher

ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "regression")
EXPECTED = os.path.join(ROOT, "expected")
NOTES = os.path.join(ROOT, "notes")
SINGLE_LINE = {"G05", "G06", "G07", "G08"}
SLACK = {"G11", "G12"}
_CLOZE = re.compile(r"\{\{c\d+::(.*?)(?:::[^}]*)?\}\}", re.S)
_ART = re.compile(r"^(?:a|an|the)\s+")
_PAREN = re.compile(r"\(([^)]*)\)")
_SHORT = [
    (re.compile(r"\bw/(?![A-Za-z])", re.I), "with"),
    (re.compile(r"\baa'?s\b", re.I), "amino acids"),
    (re.compile(r"\bconc\b", re.I), "concentration"),
    (re.compile(r"\bbtwn\b", re.I), "between"),
    (re.compile(r"\bthru\b", re.I), "through"),
    (re.compile(r"\bbc\b", re.I), "because"),
]


def norm_line(s):
    s = unicodedata.normalize("NFC", s or "")
    return re.sub(r"\s+", " ", s).strip()


def _expand(s):
    s = s.replace("→", " to ").replace("->", " to ")
    s = s.replace("–", "-").replace("—", "-").replace("−", "-")
    for pat, rep in _SHORT:
        s = pat.sub(rep, s)
    s = s.replace("~", " about ")
    s = re.sub(r"\b(?:approximately|around|about)\b", "about", s)
    return re.sub(r"\s+", " ", s).strip()


def canon_answer(s):
    """One normalized string: lowercase NFC, markdown and articles off, shorthand expanded."""
    s = unicodedata.normalize("NFC", s or "").lower()
    s = s.replace("**", "").replace("`", "").replace("__", "")
    s = s.strip().strip("\"'`“”‘’")
    s = re.sub(r"[\s.!?]+$", "", s).strip()
    s = _expand(s)
    s = _ART.sub("", s)
    s = re.sub(r"[\s.!?]+$", "", s).strip()
    return re.sub(r"\s+", " ", s).strip()


def answer_forms(s):
    """Primary form plus each parenthetical alias, so 'VDAC (full name)' matches either."""
    full = canon_answer(s)
    forms = set()
    if full:
        forms.add(full)
    aliases = [canon_answer(p) for p in _PAREN.findall(full)]
    primary = canon_answer(_PAREN.sub(" ", full))
    if primary:
        forms.add(primary)
    forms.update(a for a in aliases if a)
    return forms, primary or full


def tokens(s):
    return re.findall(r"[a-z0-9]+", (s or "").lower())


def token_set_ratio(a, b):
    """rapidfuzz token_set_ratio / 100, with difflib as the inner ratio."""
    ta, tb = set(tokens(a)), set(tokens(b))
    if not ta and not tb:
        return 1.0
    if not ta or not tb:
        return 0.0
    inter = sorted(ta & tb)
    t0 = " ".join(inter)
    t1 = " ".join(inter + sorted(ta - tb))
    t2 = " ".join(inter + sorted(tb - ta))

    def ratio(x, y):
        if x == y:
            return 1.0
        if not x or not y:
            return 0.0
        return SequenceMatcher(None, x, y).ratio()

    return max(ratio(t0, t1), ratio(t0, t2), ratio(t1, t2))


def split_cloze(text):
    m = _CLOZE.search(text or "")
    if not m:
        return text or "", "", ""
    return text[:m.start()], m.group(1), text[m.end():]


def mask_cue(text):
    return _CLOZE.sub(" ____ ", text or "")


def card_type(card):
    t = card.get("type") or ""
    if t in ("qa", "basic"):
        return "basic"
    return "cloze"


def view_card(card):
    """One shape for a v1 note, a legacy card, or an expected card used as a prediction."""
    kind = card_type(card)
    text = card.get("text") or ""
    before, cloze, after = card.get("text_before"), card.get("cloze"), card.get("text_after")
    if kind == "cloze" and (before is None or cloze is None):
        before, cloze, after = split_cloze(text)
    if kind == "cloze" and not text:
        text = (before or "") + "{{c1::" + (cloze or "") + "}}" + (after or "")
    if kind == "basic":
        answer = card.get("back") if card.get("back") is not None else card.get("answer") or ""
        cue = card.get("front") or ""
    else:
        answer = cloze if cloze is not None else card.get("answer") or ""
        cue = ((before or "") + " ____ " + (after or "")) if before is not None else mask_cue(text)
    quote = card.get("source_quote") or card.get("quote") or ""
    if not quote:
        src = card.get("source") or ""
        quote = re.sub(r"^L\d{3,5}(?:\s+L\d{3,5}){0,2}:\s*", "", src)
    ids = list(card.get("source_lines") or [])
    return {"type": kind, "answer": answer, "cue": cue, "text": text, "front": card.get("front") or "",
            "quote": quote, "source_lines": ids, "source": card.get("source") or ""}


def _ordered(line_text):
    return sorted(line_text, key=lambda i: int(i[1:]))


def _exact_cover(blob, line_text):
    """Raw lines whose normalized join equals a prepared (possibly reflowed) line."""
    ids = _ordered(line_text)
    blob = norm_line(blob)
    if not blob:
        return []
    for width in range(1, 8):
        for i in range(0, len(ids) - width + 1):
            acc = norm_line(" ".join(line_text[ids[j]] for j in range(i, i + width)))
            if acc == blob:
                return ids[i:i + width]
            if len(acc) > len(blob) + 8:
                break
    return []


def _quote_span(quote, line_text):
    """Tightest run of raw lines that contains the quote."""
    ids = _ordered(line_text)
    blob = norm_line(quote)
    if not blob:
        return []
    for width in range(1, 7):
        for i in range(0, len(ids) - width + 1):
            acc = norm_line(" ".join(line_text[ids[j]] for j in range(i, i + width)))
            if blob in acc:
                return ids[i:i + width]
    return []


def remap_ids(source_lines, line_of, line_text, quote):
    """Map a card's own line ids onto raw ids. Falls back to the quote span."""
    raw_norm = {}
    for lid, text in line_text.items():
        raw_norm.setdefault(norm_line(text), lid)
    found = []
    for gid in source_lines:
        text = line_of.get(gid, "")
        key = norm_line(text)
        if key and key in raw_norm:
            found.append(raw_norm[key])
            continue
        if not key:
            continue
        best, score = None, 0.0
        for lid, raw in line_text.items():
            r = SequenceMatcher(None, key, norm_line(raw)).ratio()
            if r > score:
                best, score = lid, r
        if score >= 0.90:
            found.append(best)
            continue
        covered = _exact_cover(key, line_text)
        if covered:
            found.extend(covered)
    if found:
        return list(dict.fromkeys(found))
    return _quote_span(quote, line_text)


def _neighbor(lid):
    n = int(lid[1:])
    width = len(lid) - 1
    return {lid, "L" + str(n - 1).zfill(width), "L" + str(n + 1).zfill(width)}


def _answer_match(g_forms, g_primary, e_forms, e_primary):
    if g_forms & e_forms:
        return True, 1.0
    sim = token_set_ratio(g_primary, e_primary)
    if sim >= 0.85:
        return True, sim
    et, gt = tokens(e_primary), tokens(g_primary)
    if et and all(t in gt for t in et) and len(gt) - len(et) <= 2:
        return True, max(sim, 0.85)
    return False, sim


def _cue_quote_ok(note_id, g, e):
    if note_id not in SINGLE_LINE:
        return True
    cue = token_set_ratio(g["cue"], e["cue"])
    quote = token_set_ratio(g["quote"], e["quote"])
    return cue >= 0.5 or quote >= 0.6


def _pair_score(g, e):
    return 0.6 * g["_asim"] + 0.25 * token_set_ratio(g["cue"], e["cue"]) + 0.15 * token_set_ratio(g["quote"], e["quote"])


def _field(card, field):
    if field == "front":
        return card["front"]
    if field == "text":
        return card["text"]
    if field == "cue":
        return card["cue"]
    if field == "answer":
        return card["answer"]
    if field == "quote":
        return card["quote"]
    return ""


def _cites(card, lines):
    return bool(set(card["raw_lines"]) & set(lines or []))


def must_not_hits(rules, cards, kind):
    """Return rule ids that fire. Card-level hits also list the card indexes that fired."""
    hits = []
    card_hits = {i: [] for i in range(len(cards))}
    pool = cards
    for rule in rules:
        if rule.get("type") not in ("any", kind):
            continue
        det = rule.get("detect") or {}
        rk = det.get("kind")
        lines = det.get("lines") or []
        fired_cards = []
        if rk in ("answer", "cites", "regex"):
            for i, c in enumerate(pool):
                if lines and not _cites(c, lines):
                    continue
                ok = False
                if rk == "answer":
                    forms = set()
                    for a in det.get("answers") or []:
                        f, _ = answer_forms(a)
                        forms |= f
                    ok = bool(c["forms"] & forms)
                elif rk == "cites":
                    ok = _cites(c, lines)
                elif rk == "regex":
                    try:
                        ok = bool(re.search(det.get("pattern") or "", _field(c, det.get("field") or "answer"), re.I))
                    except re.error:
                        ok = False
                if ok:
                    fired_cards.append(i)
            if fired_cards:
                hits.append(rule["id"])
                for i in fired_cards:
                    card_hits[i].append(rule["id"])
        elif rk == "count":
            got = []
            are = det.get("answer_regex")
            for c in pool:
                if lines and not _cites(c, lines):
                    continue
                if are and not re.search(are, c["answer"], re.I):
                    continue
                got.append(c)
            if len(got) > det.get("max", 0):
                hits.append(rule["id"])
        elif rk == "siblings":
            cre = det.get("cue_regex") or ""
            got = [c for c in pool if (not lines or _cites(c, lines)) and cre and re.search(cre, c["cue"], re.I)]
            if len(got) > det.get("max", 0):
                hits.append(rule["id"])
        elif rk == "missing":
            are = det.get("answer_regex") or ""
            got = [c for c in pool if (not lines or _cites(c, lines)) and are and re.search(are, c["answer"], re.I)]
            if not got:
                hits.append(rule["id"])
    return hits, card_hits


def score_note(expected, generated, kind, numbered_lines=None, model_skipped=None):
    """Score one note × type. kind is 'basic' or 'cloze'."""
    line_text = expected.get("line_text") or {}
    line_of = {k: v for k, v in (numbered_lines or {}).items()}
    exp_cards = []
    for e in expected.get(kind) or []:
        v = view_card({"type": "qa" if kind == "basic" else "cloze", "front": e.get("front"), "back": e.get("back"),
                        "text": e.get("text"), "answer": e.get("answer") or e.get("back"), "quote": e.get("quote"),
                        "source_lines": e.get("source_lines") or []})
        forms, primary = answer_forms(v["answer"])
        for a in e.get("accept") or []:
            extra, _ = answer_forms(a)
            forms |= extra
        v.update(forms=forms, primary=primary, source_lines=list(e.get("source_lines") or []),
                 priority=e.get("priority") or "core", eid=e.get("id"))
        exp_cards.append(v)
    gen_cards = []
    for g in generated:
        if card_type(g) != kind:
            continue
        v = view_card(g)
        forms, primary = answer_forms(v["answer"])
        raw = remap_ids(v["source_lines"], line_of, line_text, v["quote"] or v["source"])
        v.update(forms=forms, primary=primary, raw_lines=raw)
        gen_cards.append(v)
    note_id = expected.get("id")
    slack = note_id in SLACK
    pairs = []
    for i, g in enumerate(gen_cards):
        grow = set()
        for lid in g["raw_lines"]:
            grow |= _neighbor(lid) if slack else {lid}
        for j, e in enumerate(exp_cards):
            if not (grow & set(e["source_lines"])):
                continue
            ok, asim = _answer_match(g["forms"], g["primary"], e["forms"], e["primary"])
            if not ok:
                continue
            g["_asim"] = asim
            if not _cue_quote_ok(note_id, g, e):
                continue
            pairs.append((_pair_score(g, e), asim, i, j))
    pairs.sort(key=lambda t: (t[0], t[1]), reverse=True)
    used_g, used_e, matches = set(), set(), []
    for sc, asim, i, j in pairs:
        if i in used_g or j in used_e:
            continue
        used_g.add(i)
        used_e.add(j)
        matches.append((i, j, sc))
    matched_keys = set()
    for i, j, _ in matches:
        for lid in gen_cards[i]["raw_lines"]:
            matched_keys.add((lid, gen_cards[i]["primary"]))
    rules = expected.get("must_not") or []
    mn_ids, card_mn = must_not_hits(rules, gen_cards, kind)
    skip_ids = {s["line"] for s in expected.get("skip_lines") or []}
    optional = {s["line"] for s in expected.get("optional_lines") or []}
    uncarded = set(expected.get("uncarded_fact_lines") or [])
    must_skip = []
    duplicates = []
    judge = []
    fp_idx = set()
    for i, g in enumerate(gen_cards):
        if i in used_g:
            continue
        cites_skip = bool(set(g["raw_lines"]) & skip_ids)
        if cites_skip:
            must_skip.append(i)
            fp_idx.add(i)
        if card_mn.get(i):
            fp_idx.add(i)
        if cites_skip or card_mn.get(i):
            continue
        if any((lid, g["primary"]) in matched_keys for lid in g["raw_lines"]):
            duplicates.append(i)
            continue
        where = "uncarded" if set(g["raw_lines"]) & uncarded else ("optional" if set(g["raw_lines"]) & optional else "unexpected")
        judge.append({"index": i, "where": where, "lines": g["raw_lines"]})
    core = [e for e in exp_cards if e["priority"] == "core"]
    core_ids = {e["eid"] for e in core}
    matched_core = sum(1 for i, j, _ in matches if exp_cards[j]["eid"] in core_ids)
    tp = matched_core
    fp = len(fp_idx)
    cited = set()
    for g in gen_cards:
        cited.update(g["raw_lines"])
    skipped_raw = set()
    if model_skipped:
        ids = list(model_skipped) if not isinstance(model_skipped, dict) else list(model_skipped)
        texts = {}
        for lid in ids:
            texts[lid] = line_of.get(lid, "")
        for lid in ids:
            skipped_raw.update(remap_ids([lid], texts, line_text, texts.get(lid, "")))
    silent = [lid for lid in (expected.get("fact_lines") or []) if lid not in cited and lid not in skipped_raw]
    recall = (matched_core / len(core)) if core else 1.0
    precision = (tp / (tp + fp)) if (tp + fp) else (1.0 if not gen_cards else 0.0)
    return {
        "id": note_id, "type": kind, "expected": len(core), "matched": matched_core,
        "recall": round(recall, 4), "precision": round(precision, 4), "tp": tp, "fp": fp,
        "must_skip": len(must_skip), "must_not": mn_ids, "duplicates": len(duplicates),
        "judge_queue": len(judge), "silent_gaps": silent, "partial": bool(expected.get("partial")),
    }


def load_expected(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def note_hash_ok(expected):
    rel = expected.get("note_file") or ""
    path = os.path.join(ROOT, rel) if not os.path.isabs(rel) else rel
    if not os.path.isfile(path):
        path = os.path.join(NOTES, os.path.basename(rel))
    if not os.path.isfile(path):
        return False
    digest = hashlib.sha256(open(path, "rb").read()).hexdigest()
    return digest == expected.get("note_sha256")


def micro(rows):
    exp = sum(r["expected"] for r in rows)
    tp = sum(r["tp"] for r in rows)
    fp = sum(r["fp"] for r in rows)
    return {
        "expected": exp, "tp": tp, "fp": fp,
        "recall": round(tp / exp, 4) if exp else 1.0,
        "precision": round(tp / (tp + fp), 4) if (tp + fp) else 1.0,
        "must_skip": sum(r["must_skip"] for r in rows),
        "must_not": sum(len(r["must_not"]) for r in rows),
        "duplicates": sum(r["duplicates"] for r in rows),
        "judge_queue": sum(r["judge_queue"] for r in rows),
    }
