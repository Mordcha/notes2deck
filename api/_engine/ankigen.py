#!/usr/bin/env python3
"""Notes2Deck prototype v4: notes -> atomic, source-anchored Anki cards -> .apkg.
Usage: python3 ankigen.py -i notes.txt -o deck.apkg [--card-type cloze (default)|qa|both (beta)] [--deck NAME] [--json-out report.json]
Needs XAI_API_KEY (default model grok-4.20-0309-non-reasoning). --stub runs without an LLM (heuristic, no AI)."""
import argparse, json, os, re, sys, hashlib, urllib.request
from difflib import SequenceMatcher
import genanki, html

MODEL = "grok-4.20-0309-non-reasoning"
PRICES = {"grok-4.20-0309-non-reasoning": (1.25, 2.50), "grok-4.20-0309-reasoning": (1.25, 2.50),
          "grok-4.3": (1.25, 2.50), "grok-build-0.1": (1.00, 2.00), "stub": (0, 0)}  # USD/1M tokens, docs.x.ai 2026-10-14
USAGE = {"in": 0, "out": 0, "reasoning": 0, "calls": 0}

TYPE_RULES = {
 "cloze": 'Make ONLY cloze cards: {"type":"cloze","text":"... {{c1::answer}} ...","answer":"answer","source":"<exact source sentence>"}',
 "qa": 'Make ONLY Q/A cards: {"type":"qa","front":"question?","back":"short answer","source":"<exact source sentence>"}',
 "both": 'Mix cloze {"type":"cloze","text":"... {{c1::answer}} ...","answer":"answer","source":"..."} and Q/A {"type":"qa","front":"question?","back":"short answer","source":"..."} cards. Each fact appears in EXACTLY ONE card: never make both a cloze and a Q/A for the same fact.'}
PROMPT = """You convert study notes into ATOMIC Anki flashcards.
{type_rule}
Rules:
1. Exactly ONE fact per card. Never ask for two items. If a sentence lists 3 items, make 3 cards (one per item), each with its own context.
2. Q/A answers are a short phrase (ideally 1-5 words), never a full sentence, never a list, never joined with "and".
3. Cloze: exactly ONE deletion. Paired/compound names (Singer and Nicolson, Watson and Crick) and numeric ranges (20-25%, 674-678) are ONE answer and need no flag ({{{{c1::...}}}}). Only if items are truly inseparable (e.g. "3 Na+ out, 2 K+ in" ratio) may one deletion hold them; then add "inseparable": true.
4. No trivial cards (answer obvious from the question, yes/no, or restating the term). Cloze targets must be informative: never blank a generic noun (membrane, cell, process, thing) or a bare unit. Table-cell sentences ("In X, Y is Z.") become one card each naming only that row and column, e.g. "In oligopoly, barriers to entry are {{{{c1::High}}}}"; skip a cell only if its value is truly uninformative.
5. "source" must be copied VERBATIM from the notes: the single sentence, bullet, or table row the fact comes from (for a nested bullet, cite the nested bullet itself, not its parent).
6. Use only facts stated in the notes. Card text (cloze text, front, back) must be clean, fully written English: fix typos, expand shorthand (w/ -> with, aa's -> amino acids, thru -> through, btwn -> between, bc -> because, conc -> concentration, ex: -> for example, -> -> leads to/so, ~ -> about), add the missing context, and stay faithful to the source. Only "source" stays verbatim. The hidden answer itself (cloze deletion / Q&A back) must use the source's own terms, symbols and abbreviations (e.g. keep "MR = MC", "%ΔQs / %ΔP", "minimum ATC"), so it can be checked against the source. Skip TODOs, admin/exam logistics, and crossed-out (~~text~~) claims.
7. Cover every fact in the notes. No duplicate cards.
8. Keep cloze context short: for long prose sentences keep only the clause that gives the deleted fact its meaning (aim for under 20 words).
Return ONLY JSON: {{"cards":[...]}}

NOTES:
"""
SPLIT_PROMPT = """Repair these flashcards according to each card's "_problem". multi_item/multiple_deletions/full_sentence: split into atomic cards (one fact, short answer, single cloze deletion). weak_target: move the cloze deletion to the most informative term in the sentence. Keep clean, fully written wording and keep "source" verbatim. Drop any card that cannot be repaired.
{type_rule}
Return ONLY JSON: {{"cards":[...]}}

CARDS:
"""

def llm(prompt, model):
    key = os.environ.get("XAI_API_KEY")
    body = {"model": model, "messages": [{"role": "user", "content": prompt}], "response_format": {"type": "json_object"}}
    req = urllib.request.Request("https://api.x.ai/v1/chat/completions", json.dumps(body).encode(),
                                 {"Authorization": "Bearer " + key, "Content-Type": "application/json"})
    r = json.load(urllib.request.urlopen(req, timeout=300)); u = r["usage"]
    rt = (u.get("completion_tokens_details") or {}).get("reasoning_tokens", 0) or 0
    USAGE["in"] += u["prompt_tokens"]; USAGE["out"] += u["completion_tokens"] + rt; USAGE["reasoning"] += rt; USAGE["calls"] += 1
    raw = re.sub(r"^```(json)?|```$", "", r["choices"][0]["message"]["content"].strip()).strip()
    return json.loads(raw).get("cards", [])

# ---------- text helpers ----------
STOP = set("defined define definition called known refers refer considered calculated calculate states state means mean describes described example examples such typically usually often generally period time also because due a an the of in on at to for from by with and or is are was were be been it its this that these those as which who what when where how why does do did into than then there their they he she his her not no can".split())
SHORT = [(r"\bw/o\b", "without"), (r"\bw/", "with "), (r"\baa'?s\b", "amino acids"), (r"\bthru\b", "through"), (r"\bbtwn\b", "between"),
         (r"\bbc\b", "because"), (r"\bconc\b", "concentration"), (r"\besp\b", "especially"), (r"\btemp\b", "temperature"),
         (r"\bex:", "for example"), (r"->|→", " leads to "), (r"~", " about "), (r"\bchem\b", "chemistry"), (r"\bLR\b", "long run"), (r"#\s*", "number of "), (r"\bcomp\b", "competition"), (r"%\s*Δ|% change in", " percent change "), (r"Δ", " change "), (r"≥", " at least "), (r"≤", " at most "), (r"=", " equals "), (r"<", " less than "), (r">", " greater than ")]
def canon(t):
    t = (t or "")
    for a, b in SHORT: t = re.sub(a, b, t, flags=re.I)
    return t
def norm(t): return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", " ", (t or "").lower().replace("’", "'"))).strip()
def words(t): return [w for w in norm(canon(t)).split() if w not in STOP]
def stem(w): return w[:5]

def linearize_tables(text):
    """Markdown/plain-text tables -> one sentence per cell: 'In <row label>, <column header> is <cell>.'"""
    lines, out, i = text.splitlines(), [], 0
    cells = lambda l: [c.strip().replace("**", "") for c in l.strip().strip("|").split("|")]
    while i < len(lines):
        l = lines[i]
        if l.strip().startswith("|") and i + 1 < len(lines) and re.fullmatch(r"\s*\|[\s|\-:]+", lines[i + 1]):
            hdr = cells(l); i += 2
            while i < len(lines) and lines[i].strip().startswith("|"):
                row = cells(lines[i]); i += 1
                if len(row) != len(hdr): continue
                for h, v in zip(hdr[1:], row[1:]):   # one sentence per cell: row + column only
                    if v and v.strip("-– ?"): out.append(f"- In {row[0]}, {h} is {v}.")
            continue
        out.append(l); i += 1
    return "\n".join(out)

NONFACT = re.compile(r"(?i)\b(TODO|exam on|exam tip|memorize|WRONG|office hours|lecture \d|more next week)\b")
def source_units(text, with_meta=False):
    """Factual units = sentences / bullets / table rows (markdown stripped). Each unit keeps its context:
    heading path + parent bullets + table header, so nested facts can be validated against their parents."""
    text = re.sub(r"~~.*?~~", "", text)
    text = re.sub(r"\s+-\s+prof said.*", "", text)
    units, meta, heads, stack, header, lines = [], [], {}, [], "", text.splitlines()
    for li, line in enumerate(lines):
        l = re.sub(r"<[^>]+>", "", line).rstrip()
        if not l.strip(): continue
        if re.fullmatch(r"\s*[|\-: ]+", l): continue
        ind = len(l) - len(l.lstrip()); l = l.strip()
        h = re.match(r"^(#+)\s*(.*)", l)
        if h:
            lvl = len(h.group(1)); heads = {k: v for k, v in heads.items() if k < lvl}; heads[lvl] = h.group(2); stack = []; continue
        is_row = l.startswith("|")
        if is_row and li + 1 < len(lines) and re.fullmatch(r"\s*\|[\s|\-:]+", lines[li + 1]): header = l; continue
        if not is_row: header = ""
        heading_like = l.startswith(("▶", "💡")) or (len(words(l)) <= 6 and not re.search(r"[=→:;,.\d]|->", l) and not l.startswith(("-", "*")))
        body = re.sub(r"^(>|[-*•]|\d+\.|\[ ?x?\])\s*", "", l).replace("**", "").strip()
        stack = [(i, t) for i, t in stack if i < ind]
        ctx = " ".join(heads[k] for k in sorted(heads)) + " " + " ".join(t for _, t in stack) + " " + header
        stack.append((ind, body))
        if heading_like or NONFACT.search(body): 
            if heading_like: heads = {**heads, 99: body}
            continue
        for sent in re.split(r"(?<!e\.g\.)(?<!i\.e\.)(?<=[.!])\s+(?=[A-Z])", body):
            if len(words(sent)) >= 3: units.append(sent); meta.append(ctx.replace("**", ""))
    return (units, meta) if with_meta else units

def best_unit(src, units):
    n = norm(src); best, bi = 0.0, -1
    for i, u in enumerate(units):
        nu = norm(u)
        r = 1.0 if n and (n in nu or (len(nu) > 20 and nu in n)) else SequenceMatcher(None, n, nu).ratio()
        if r > best: best, bi = r, i
    return bi, best

def fuzzy_in(ans, src):
    a, s = norm(canon(ans)), norm(canon(src))
    if not a: return 0.0
    if a in s: return 1.0
    aw, sw, best = a.split(), s.split(), 0.0
    for i in range(len(sw)):
        for L in (len(aw) - 1, len(aw), len(aw) + 1):
            if L > 0: best = max(best, SequenceMatcher(None, a, " ".join(sw[i:i + L])).ratio())
    return best

def deletions(c): return re.findall(r"\{\{c\d+::(.*?)(?:::[^}]*)?\}\}", c.get("text", ""))
def answer_of(c): return " ; ".join(deletions(c)) if c.get("type") == "cloze" else c.get("back", "")
def prompt_of(c): return re.sub(r"\{\{c\d+::.*?\}\}", " ", c.get("text", "")) if c.get("type") == "cloze" else c.get("front", "")

# ---------- validation ----------
PAIR = re.compile(r"[A-Z][\w.'-]+(?: [A-Z][\w.'-]+)* (?:and|&) [A-Z][\w.'-]+(?: [A-Z][\w.'-]+)*")
RANGE = re.compile(r"[~≈]?\s*\d[\d.,]*\s*(?:-|–|to)\s*\d[\d.,]*\s*(?:%|[a-zA-Z]{1,4})?")
WEAK = {"membrane", "cell", "cells", "process", "thing", "things", "molecule", "molecules", "protein", "proteins", "outside", "inside",
        "system", "structure", "type", "types", "part", "parts", "function", "way", "ways", "units", "unit", "amount", "nm", "mv", "percent"}
def multipart(c):
    if c.get("type") == "cloze":
        d = deletions(c)
        if not d: return "no_deletion"
        if c.get("inseparable"): return None
        if len(d) > 1: return "multiple_deletions"
        a = d[0]
    else:
        a = c.get("back", "")
        if len(a.split()) > 7: return "full_sentence_answer"
        if re.search(r"\bor\b|\(\d{3,4}\)", a) or re.search(r"\band (in )?(what|which) (year|date)", c.get("front", ""), re.I): return "multi_item_answer"
    if PAIR.fullmatch(a.strip()) or RANGE.fullmatch(a.strip()): return None
    if c.get("type") == "cloze" and re.search(r"\bor\b|\s\+\s|\(.*\)", a): return "multi_item_answer"
    if re.search(r"\band\b|;|,(?!\d)|\n|\b\d\)", a): return "multi_item_answer"
    if c.get("type") == "cloze" and (norm(a) in WEAK or re.fullmatch(r"(nm|mv|mm|kg|g|ml|percent|%|ions sec|per second)", norm(a) or "x")): return "weak_target"
    return None

def check(c, units, meta):
    """Returns (unit_index, None) if valid, else (idx, reason). The answer must be in the cited unit (or one of
    its direct child bullets, which re-anchors the card); the answer may name the unit's topic only if that topic is
    its heading/parent. The question must be built from the cited unit plus its context."""
    if c.get("type") not in ("cloze", "qa"): return -1, "bad_type"
    i, r = best_unit(c.get("source", ""), units)
    if r < 0.85: return i, "unanchored_source"
    ans = answer_of(c)
    def ans_ok(j, allow_ctx):
        return all(fuzzy_in(p, units[j]) >= 0.8 or (allow_ctx and fuzzy_in(p, meta[j]) >= 0.9) for p in ans.split(" ; "))
    if not ans_ok(i, True):
        kids = [j for j in range(i + 1, min(i + 8, len(units))) if norm(units[i])[:40] in norm(meta[j])]
        j = next((j for j in kids if ans_ok(j, False)), None)
        if j is None: return i, "answer_not_in_cited_sentence"
        i = j
    unit = units[i] + " " + meta[i]
    pw = [stem(w) for w in words(prompt_of(c))]; uw = {stem(w) for w in words(unit)}
    if pw and sum(w in uw for w in pw) / len(pw) < 0.5: return i, "question_not_from_cited_sentence"
    aw = set(words(ans))
    if not aw or norm(ans) in ("yes", "no", "true", "false") or aw <= set(words(prompt_of(c))): return i, "trivial"
    return i, None

def quality_score(c):  # higher = better worded
    p = prompt_of(c); s = -abs(len(p.split()) - 14) * 0.2 - len(answer_of(c).split()) * 0.5
    if c.get("type") == "qa" and p.strip().endswith("?"): s += 1
    return s

def dedupe(cards):
    kept, removed = [], []
    for c in sorted(cards, key=quality_score, reverse=True):
        a, p = norm(answer_of(c)), norm(prompt_of(c))
        dup = None
        for k in kept:
            ka, kp = norm(answer_of(k)), norm(prompt_of(k))
            same_ans = a == ka or SequenceMatcher(None, a, ka).ratio() > 0.95
            # duplicate = same answer for the same fact (same cited line, or near-identical prompt). Different blanks
            # in the same sentence (e.g. O2 / CO2 / N2) are different facts and are kept.
            if same_ans and (k["_unit"] == c["_unit"] or SequenceMatcher(None, p, kp).ratio() > 0.95):
                dup = k; break
        (removed if dup else kept).append(c)
    return kept, removed

# ---------- stub ----------
def stub_cards(text, card_type):
    out = []
    for u in source_units(text):
        ws = re.findall(r"[A-Za-z0-9][\w\-+]{3,}", u)
        if not ws: continue
        t = max(ws, key=lambda w: (w[0].isupper() or w[0].isdigit(), len(w)))
        out.append({"type": "cloze", "text": u.replace(t, "{{c1::%s}}" % t, 1), "answer": t, "source": u})
    return out

def chunks(text, n=450):
    paras, cur, out = re.split(r"\n\s*\n", text), [], []
    for p in paras:
        cur.append(p)
        if sum(len(x.split()) for x in cur) >= n: out.append("\n\n".join(cur)); cur = []
    if cur: out.append("\n\n".join(cur))
    return out

def run(text, card_type="cloze", model=MODEL, stub=False):
    text = linearize_tables(text)
    units, meta = source_units(text, True); rule = TYPE_RULES[card_type]
    raw = []
    for ch in chunks(text):
        raw += stub_cards(ch, card_type) if stub else llm(PROMPT.format(type_rule=rule) + ch, model)
    rep = {"generated": len(raw), "flagged_multipart": 0, "split_into": 0, "dropped": [], "duplicates_removed": []}
    good, flagged = [], []
    for c in raw:
        if card_type != "both" and c.get("type") != card_type:
            rep["dropped"].append({**c, "_reason": "wrong_type"}); continue
        (flagged if multipart(c) else good).append(c)
    rep["flagged_multipart"] = len(flagged)
    fr = {}
    for c in flagged: fr[multipart(c)] = fr.get(multipart(c), 0) + 1
    rep["flag_reasons"] = fr
    if flagged and not stub:
        fixed = llm(SPLIT_PROMPT.format(type_rule=rule) + json.dumps([{**c, "_problem": multipart(c)} for c in flagged], ensure_ascii=False), model)
        rep["split_into"] = len(fixed)
        for c in fixed:
            m = multipart(c)
            if m: rep["dropped"].append({**c, "_reason": "still_" + m})
            else: good.append(c)
    elif flagged:
        rep["dropped"] += [{**c, "_reason": multipart(c)} for c in flagged]
    valid = []
    for c in good:
        i, why = check(c, units, meta)
        if why: rep["dropped"].append({**c, "_reason": why})
        else: c["_unit"] = i; valid.append(c)
    kept, removed = dedupe(valid)
    rep["duplicates_removed"] = removed
    if not stub: kept = cleanup(kept, units, meta, model, rep)
    rep["shorthand_left"] = [c for c in kept if re.search(r"\bw/|\baa'?s\b|\bthru\b|\bbtwn\b|\bbc\b|\bconc\b|->|\besp\b|\bex:", c.get("text", "") + c.get("front", "") + c.get("back", ""))]
    covered = {c["_unit"] for c in kept}
    rep.update(kept=kept, units=len(units), coverage_pct=round(100 * len(covered) / max(len(units), 1), 1),
               uncovered=[u for i, u in enumerate(units) if i not in covered])
    return rep

SHORTHAND = re.compile(r"->|→|\bw/|\baa'?s\b|\bthru\b|\bbtwn\b|\bbc\b|\bconc\b|\besp\b|\bex:")
CLEAN_PROMPT = """Rewrite each flashcard's visible text into clean, fully written English prose according to its "_problem":
- shorthand: replace arrows, "=" used as shorthand, w/, abbreviations like bc/thru/conc with words.
- lowercase_start: start with a capital letter and make it a proper sentence.
- table_phrasing: it came from a table cell; write a natural sentence naming only that row and that column, e.g. "In an oligopoly, barriers to entry are {{c1::High}}." (expand header shorthand like "# Firms" -> "the number of firms", "LR" -> "long-run").
- too_long: trim the cloze sentence to the clause that gives the deleted fact its meaning (under 20 words).
Keep exactly the same fact and the same cloze deletion content ({{c1::...}} text unchanged), keep "source" verbatim, keep the same "type". Return ONLY JSON {"cards":[...]} with the cards in the same order.

CARDS:
"""
def visible(c):
    return re.sub(r"\{\{c\d+::.*?\}\}", "", c.get("text", "")) if c.get("type") == "cloze" else c.get("front", "") + " " + c.get("back", "")
def cleanup_problems(c):
    p, v, t = [], visible(c), (c.get("text") or c.get("front") or "").strip()
    if SHORTHAND.search(v) or re.search(r"(?<![<>!=])=(?!=)", v): p.append("shorthand")
    if t[:1].islower(): p.append("lowercase_start")
    if c.get("type") == "cloze" and len(t.split()) > 25: p.append("too_long")
    if re.search(r"\s\+\s", v): p.append("shorthand")
    if c.get("_table") or re.match(r"(?:-\s*)?In [^,]+, .+ is ", c.get("source", "")): p.append("table_phrasing")
    return p

def cleanup(kept, units, meta, model, rep):
    todo = [(i, cleanup_problems(c)) for i, c in enumerate(kept)]
    todo = [(i, p) for i, p in todo if p]
    rep["cleanup_requested"] = len(todo); rep["cleanup_applied"] = 0; rep["cleanup_rejected"] = 0
    if not todo: return kept
    batch = [{k: v for k, v in kept[i].items() if not k.startswith("_")} | {"_problem": ", ".join(p)} for i, p in todo]
    out = llm(CLEAN_PROMPT + json.dumps(batch, ensure_ascii=False), model)
    if len(out) != len(todo): rep["cleanup_note"] = f"model returned {len(out)} of {len(todo)} cards; unmatched cards left unchanged"
    for (i, _), new in zip(todo, out):
        new.setdefault("source", kept[i]["source"]); new.setdefault("type", kept[i]["type"])
        same = norm(answer_of(new)) == norm(answer_of(kept[i]))
        u, why = check(new, units, meta)
        if same and not why and not multipart(new):
            new["_unit"] = u; kept[i] = new; rep["cleanup_applied"] += 1
        else: rep["cleanup_rejected"] += 1   # keep original card
    return kept

def sid(s): return int(hashlib.sha1(s.encode()).hexdigest()[:8], 16)
QA = genanki.Model(sid("notes2deck-qa"), "Notes2Deck QA", fields=[{"name": "Front"}, {"name": "Back"}, {"name": "Source"}],
    templates=[{"name": "Card", "qfmt": "{{Front}}", "afmt": "{{FrontSide}}<hr id=answer>{{Back}}<br><small>{{Source}}</small>"}])
CL = genanki.Model(sid("notes2deck-cloze"), "Notes2Deck Cloze", fields=[{"name": "Text"}, {"name": "Source"}], model_type=genanki.Model.CLOZE,
    templates=[{"name": "Cloze", "qfmt": "{{cloze:Text}}", "afmt": "{{cloze:Text}}<br><small>{{Source}}</small>"}])

def esc(t): return html.escape(t.replace("**", ""), quote=False)

def build(cards, deck_name, out):
    d = genanki.Deck(sid(deck_name), deck_name)
    for c in cards:
        if c["type"] == "cloze": d.add_note(genanki.Note(model=CL, fields=[esc(c["text"]), esc(c["source"])]))
        else: d.add_note(genanki.Note(model=QA, fields=[esc(c["front"]), esc(c["back"]), esc(c["source"])]))
    genanki.Package(d).write_to_file(out)

def generate_deck(text, card_type="cloze", out_path=None, deck_name="Notes2Deck", model=MODEL, stub=None):
    """Importable entry point for a web backend. Returns (apkg_path, report_dict).
    report_dict["summary"] has counts, coverage, tokens and estimated cost; the rest lists kept/dropped/duplicate cards."""
    import tempfile
    if card_type not in TYPE_RULES: raise ValueError("card_type must be cloze, qa or both (beta)")
    for k in USAGE: USAGE[k] = 0
    stub = (not os.environ.get("XAI_API_KEY")) if stub is None else stub
    m = "stub" if stub else model
    rep = run(text, card_type, m, stub)
    out_path = out_path or tempfile.mkstemp(suffix=".apkg", prefix="notes2deck_")[1]
    build(rep["kept"], deck_name, out_path)
    pi, po = PRICES.get(m, (0, 0)); cost = (USAGE["in"] * pi + USAGE["out"] * po) / 1e6
    reasons = {}
    for c in rep["dropped"]: reasons[c["_reason"]] = reasons.get(c["_reason"], 0) + 1
    rep["summary"] = {"model": m, "card_type": card_type, "beta": card_type == "both", "llm_calls": USAGE["calls"],
        "generated": rep["generated"], "flagged_multipart": rep["flagged_multipart"], "flag_reasons": rep["flag_reasons"],
        "split_into": rep["split_into"], "dropped": len(rep["dropped"]), "drop_reasons": reasons,
        "duplicates_removed": len(rep["duplicates_removed"]), "cleanup_requested": rep.get("cleanup_requested", 0),
        "cleanup_applied": rep.get("cleanup_applied", 0), "cleanup_rejected": rep.get("cleanup_rejected", 0),
        "final_cards": len(rep["kept"]), "coverage_pct": rep["coverage_pct"], "source_units": rep["units"],
        "shorthand_or_lowercase_left": sum(1 for c in rep["kept"] if set(cleanup_problems(c)) & {"shorthand", "lowercase_start"}),
        "tokens_in": USAGE["in"], "tokens_out": USAGE["out"], "reasoning_tokens": USAGE["reasoning"],
        "est_cost_usd": round(cost, 6), "apkg": out_path}
    return out_path, rep

def main():
    a = argparse.ArgumentParser(); a.add_argument("-i"); a.add_argument("-o", default="deck.apkg")
    a.add_argument("--deck", default="Notes2Deck")
    a.add_argument("--card-type", choices=["cloze", "qa", "both"], default="cloze",
                   help="cloze (default), qa, or both (BETA: lower coverage, more multi-part cards)")
    a.add_argument("--model", default=MODEL); a.add_argument("--stub", action="store_true"); a.add_argument("--json-out")
    x = a.parse_args()
    text = open(x.i).read() if x.i else sys.stdin.read()
    path, rep = generate_deck(text, x.card_type, x.o, x.deck, x.model, True if x.stub else None)
    if x.json_out: json.dump(rep, open(x.json_out, "w"), indent=1, ensure_ascii=False)
    print(json.dumps(rep["summary"]))

if __name__ == "__main__": main()
