#!/usr/bin/env python3
"""Validators, flag, repair path, and golden scorer. No network and no API key."""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, "api", "_engine"))
sys.path.insert(0, os.path.join(ROOT, "api"))
sys.path.insert(0, HERE)

import prompts_v1 as p  # noqa: E402
import score_golden as sg  # noqa: E402

os.environ.pop("XAI_API_KEY", None)


def expect(cond, msg):
    if not cond:
        raise SystemExit("FAIL: " + msg)


def cloze_of(card):
    import re
    m = re.search(r"\{\{c1::(.*?)\}\}", card["text"])
    return card["text"][:m.start()], m.group(1), card["text"][m.end():]


def load(note):
    data = json.load(open(os.path.join(ROOT, "regression", "expected", note + ".json"), encoding="utf-8"))
    by_id = {k: (k, "", v) for k, v in data["line_text"].items()}
    skips = {s["line"]: s["reason"] for s in data["skip_lines"]}
    return data, by_id, skips


def as_item(data, card, kind, cite_context=False):
    lines = list(card["source_lines"])
    if cite_context:
        lines = list(card.get("context_lines") or []) + lines
    if kind == "cloze":
        b, c, a = cloze_of(card)
        return {"id": card["id"], "type": "cloze", "text_before": b, "cloze": c, "text_after": a,
                "answer_kind": card["answer_kind"], "source_lines": lines, "source_quote": card["quote"]}
    return {"id": card["id"], "type": "qa", "front": card["front"], "back": card["back"],
            "answer_kind": card["answer_kind"], "source_lines": lines, "source_quote": card["quote"]}


def crumb_for(data, card):
    lt = data["line_text"]
    return " ".join(lt[i] for i in card.get("context_lines") or [] if i in lt)


def uncovered_reasons():
    import json, sqlite3, tempfile, zipfile
    notes = "\n".join([
        "Aquaporins are water channels discovered by Peter Agre in 2003.",
        "Aquaporins are water channels discovered by Peter Agre in 2003.",
        "What is the role of the sodium-potassium pump?",
        "ATP yields 36.",
        "The membrane uses active transport.",
        "uses active transport.",
        "# Membrane structure",
    ])
    lines = p.prepare_lines(notes)
    aquaporin = "Aquaporins are water channels discovered by Peter Agre in 2003."
    membrane = "The membrane uses active transport."
    cards = [
        {"type": "cloze", "text": "Aquaporins are {{c1::water channels}}.", "source_lines": ["L001"], "source_quote": aquaporin, "source": "L001: " + aquaporin},
        {"type": "cloze", "text": "The membrane uses {{c1::active transport}}.", "source_lines": ["L005"], "source_quote": membrane, "source": "L005: " + membrane},
    ]
    before = json.dumps(cards)
    got = {row["text"]: row["reason"] for row in p.uncovered_fact_lines(lines, cards)}
    expect(json.dumps(cards) == before, "explaining a gap does not change card text")
    expect(got.get(aquaporin) == "duplicate", "duplicate line: " + str(got))
    expect(got.get("What is the role of the sodium-potassium pump?") == "question or no conclusion", "question line: " + str(got))
    expect(got.get("ATP yields 36.") == "too short", "short line: " + str(got))
    expect(got.get("uses active transport.") == "merged into another card", "merged line: " + str(got))
    expect("Membrane structure" not in got, "a heading is not an uncovered fact line")
    every = [{"source_lines": [lid], "source_quote": text} for lid, _ind, text in lines]
    expect(p.uncovered_fact_lines(lines, every) == [], "full citation is an empty list")
    # Different wording, same fact: the engine's skip reason is still "duplicate".
    twin = p.prepare_lines("Aquaporins are water channels discovered by Peter Agre.\nWater channels were found by Peter Agre in 2003.")
    skipped = {"L002": "duplicate_of_other_line"}
    cited = [{"source_lines": ["L001"], "source_quote": twin[0][2]}]
    reasons = {row["text"]: row["reason"] for row in p.uncovered_fact_lines(twin, cited, skipped)}
    expect(reasons.get("Water channels were found by Peter Agre in 2003.") == "duplicate", "skip reason: " + str(reasons))

    # The .apkg note text stays the stub deck. Note ids are timestamps, so the zip is not byte-stable;
    # the imported fields are.
    saved = os.environ.get("PROMPTS_V1")
    os.environ["PROMPTS_V1"] = "0"
    try:
        import ankigen
        sample = open(os.path.join(ROOT, "regression", "notes", "G09_cell_membrane_tiny.md"), encoding="utf-8").read()
        path, rep = ankigen.generate_deck(sample, "cloze", stub=True)
        texts = sorted((c.get("text") or "") for c in rep["kept"])
        expect(texts == sorted([
            "aquaporins are water channels discovered by {{c1::Peter}} Agre",
            "fluid mosaic model proposed by Singer and {{c1::Nicolson}} in 1972",
        ]), "stub card text changed: " + str(texts))
        expect(rep["summary"]["final_cards"] == 2, "stub card count")
        expect(rep["summary"]["uncovered_lines"] == [], "100% coverage sends no gap lines")
        db = zipfile.ZipFile(path).read("collection.anki2")
        fd, dbpath = tempfile.mkstemp(suffix=".anki2")
        os.close(fd)
        open(dbpath, "wb").write(db)
        con = sqlite3.connect(dbpath)
        flds = sorted(row[0].split("\x1f")[0] for row in con.execute("select flds from notes"))
        con.close()
        os.remove(dbpath)
        expect(flds == texts, "apkg note text changed: " + str(flds))
    finally:
        if saved is None:
            os.environ.pop("PROMPTS_V1", None)
        else:
            os.environ["PROMPTS_V1"] = saved


def main():
    saved = {k: os.environ.get(k) for k in ("PROMPTS_V1", "VERCEL_ENV")}
    try:
        os.environ.pop("PROMPTS_V1", None)
        os.environ.pop("VERCEL_ENV", None)
        expect(p.enabled() is False, "local default is off")
        os.environ["VERCEL_ENV"] = "preview"
        expect(p.enabled() is True, "preview default is on")
        os.environ["PROMPTS_V1"] = "0"
        expect(p.enabled() is False, "explicit 0 beats preview")
        os.environ["PROMPTS_V1"] = "yes"
        os.environ["VERCEL_ENV"] = "production"
        expect(p.enabled() is True, "explicit yes beats production")
        os.environ.pop("PROMPTS_V1", None)
        expect(p.enabled() is True, "production default is on")
        import ankigen as ag
        expect(ag.v1_enabled() is True, "engine and generate.py share the same default")
        os.environ["PROMPTS_V1"] = "0"
        expect(p.enabled() is False, "explicit 0 beats production")
    finally:
        for k, v in saved.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    man = json.load(open(os.path.join(ROOT, "api", "_engine", "prompts", "manifest.json"), encoding="utf-8"))
    ver = man["versions"]
    for kind in ("basic", "cloze"):
        pack = p.PROMPTS[kind]
        expect(pack["version"] == ver[kind], kind + " version")
        expect(pack["sha"] == man["prompts"][ver[kind]], kind + " hash")
        expect(pack["repair_sha"] == man["prompts"][ver[kind + "_repair"]], kind + " repair hash")
        expect(pack["cover_sha"] == man["prompts"][ver[kind + "_cover"]], kind + " cover hash")
        expect(("PROMPT_VERSION: " + ver[kind] + "\n") in pack["user"], kind + " user template names its version")

    g01, by, skips = load("G01")
    wanted = {"B1", "C1", "B2", "C2", "B3", "B13", "C10"}
    for kind in ("basic", "cloze"):
        for card in g01[kind]:
            if card["id"] not in wanted:
                continue
            item = as_item(g01, card, kind)
            hit = p.validate_card(item, by, crumb_for(g01, card), skips)
            expect(hit is None, card["id"] + " should pass, got " + str(hit))
            if card.get("context_lines"):
                cited = as_item(g01, card, kind, cite_context=True)
                hit2 = p.validate_card(cited, by, "none", skips)
                expect(hit2 is None, card["id"] + " citing the heading should pass, got " + str(hit2))

    heading = {"id": "B0", "type": "qa", "front": "What is this section about?", "back": "Price elasticity of demand",
               "answer_kind": "term", "source_lines": ["L005"], "source_quote": "Price Elasticity of Demand (PED)"}
    expect(p.validate_card(heading, by, "", skips)[0] == "logistics", "heading-only card drops")
    logistics = {"id": "C0", "type": "cloze", "text_before": "The exam is on ", "cloze": "Oct 28", "text_after": ".",
                 "answer_kind": "date", "source_lines": ["L003"],
                 "source_quote": "Exam on Oct 28. Focus on formulas + the four market structures table."}
    expect(p.validate_card(logistics, by, "", skips)[0] == "logistics", "logistics card drops")

    expect(p._leaks("Nernst equation", "Which equation gives the equilibrium potential?") is False, "equation is generic")
    expect(p._leaks("more elastic", "A higher elasticity of demand means demand is  than a low one.") is False, "elastic is not elasticity")
    expect(p._leaks("glycocalyx", "Membrane glycoproteins form the  coat.") is False, "whole word, not a stem")
    expect(p._leaks("PED = 1 (unit elastic)", "At what value of PED is total revenue maximized?") is False, "unit elastic")
    expect(p._leaks("About 2/3", "About what fraction of a mitochondrion's total proteins does the matrix contain?") is False, "about 2/3")
    expect(p._leaks("Nernst equation", "The Nernst equation gives what?") is True, "distinctive term in the cue leaks")
    expect(p._answer_cap("cloze", "% change in quantity demanded / % change in price", "formula") >= 10, "formula cap")
    formula = as_item(g01, next(c for c in g01["cloze"] if c["id"] == "C2"), "cloze")
    expect(p.validate_card(formula, by, "", skips) is None, "10-token formula passes")

    # Scorer: the golden cards are a perfect prediction.
    rows = []
    for name in sorted(os.listdir(os.path.join(ROOT, "regression", "expected"))):
        if not name.endswith(".json"):
            continue
        expected = sg.load_expected(os.path.join(ROOT, "regression", "expected", name))
        expect(sg.note_hash_ok(expected), name + " note_sha256")
        numbered = expected["line_text"]
        for kind in ("basic", "cloze"):
            generated = []
            for card in expected[kind]:
                item = {"type": "qa" if kind == "basic" else "cloze", "source_lines": list(card["source_lines"]),
                        "source_quote": card["quote"]}
                if kind == "basic":
                    item["front"], item["back"] = card["front"], card["back"]
                else:
                    item["text"], item["answer"] = card["text"], card["answer"]
                generated.append(item)
            rows.append(sg.score_note(expected, generated, kind, numbered_lines=numbered))
    micro = sg.micro(rows)
    expect(micro["recall"] == 1.0, "self recall " + str(micro["recall"]))
    expect(micro["precision"] == 1.0, "self precision " + str(micro["precision"]))
    expect(micro["must_not"] == 0, "self must_not " + str(micro["must_not"]))
    expect(micro["must_skip"] == 0, "self must_skip")

    skip_card = {"type": "cloze", "text": "The exam is on {{c1::Oct 28}}.", "answer": "Oct 28",
                 "source_lines": ["L003"], "source_quote": g01["line_text"]["L003"]}
    generated = [{"type": "qa" if c.get("front") else "cloze", "front": c.get("front"), "back": c.get("back"),
                  "text": c.get("text"), "answer": c.get("answer"), "source_lines": list(c["source_lines"]),
                  "source_quote": c["quote"]} for c in g01["basic"]]
    # basic self plus one skip card of the basic type
    generated.append({"type": "qa", "front": "When is the exam?", "back": "Oct 28", "source_lines": ["L003"],
                      "source_quote": g01["line_text"]["L003"]})
    scored = sg.score_note(g01, generated, "basic", numbered_lines=g01["line_text"])
    expect(scored["recall"] == 1.0, "skip card does not cost recall")
    expect(scored["must_skip"] == 1, "citing a skip line is must_skip")
    expect(scored["precision"] < 1.0, "must_skip lowers precision")
    expect("X4" in scored["must_not"], "cites rule fires")

    # G01 X6, owner rule v4: a dropped-peer blank still fires. The same sentence with every determinant visible does not.
    dropped = []
    for ans in ("availability of substitutes", "time horizon"):
        dropped.append({"type": "cloze", "text": "Determinants of PED include {{c1::" + ans + "}}.",
                        "answer": ans, "source_lines": ["L024"], "source_quote": g01["line_text"]["L024"]})
    sib = sg.score_note(g01, dropped, "cloze", numbered_lines=g01["line_text"])
    expect("X6" in sib["must_not"], "dropped-peer determinant blank is X6")
    names = ["availability of substitutes", "share of income", "necessity vs luxury", "time horizon", "definition of the market"]
    full = "Determinants of PED include " + ", ".join(names[:-1]) + ", and " + names[-1] + "."
    kept_sibs = []
    for ans in names:
        kept_sibs.append({"type": "cloze", "text": full.replace(ans, "{{c1::" + ans + "}}", 1),
                          "answer": ans, "source_lines": ["L024"], "source_quote": g01["line_text"]["L024"]})
    kept_score = sg.score_note(g01, kept_sibs, "cloze", numbered_lines=g01["line_text"])
    expect("X6" not in kept_score["must_not"], "closed-list determinant siblings are not X6: " + str(kept_score["must_not"]))
    multi_ans = {"type": "cloze", "text": "Determinants of PED include {{c1::availability of substitutes and time horizon}}.",
                 "answer": "availability of substitutes and time horizon", "source_lines": ["L024"], "source_quote": g01["line_text"]["L024"]}
    expect("X6" in sg.score_note(g01, [multi_ans], "cloze", numbered_lines=g01["line_text"])["must_not"], "multi-answer determinant blank is X6")

    # One generate and one repair. Markup is built here, so c2 never appears.
    calls = []

    def transport(body):
        name = body["response_format"]["json_schema"]["name"]
        calls.append(name)
        if "repair" in name:
            cards = [{"id": "C2", "text_before": "", "cloze": "Today", "text_after": " water moves across a membrane by osmosis.",
                      "answer_kind": "term", "source_lines": ["L002"],
                      "source_quote": "Water moves across a membrane by osmosis today"}]
        else:
            cards = [
                {"id": "C1", "text_before": "Water moves across a membrane by ", "cloze": "osmosis", "text_after": " today.",
                 "answer_kind": "term", "source_lines": ["L002"],
                 "source_quote": "Water moves across a membrane by osmosis today"},
                {"id": "C2", "text_before": "Nope", "cloze": "missing", "text_after": " entirely from the line.",
                 "answer_kind": "term", "source_lines": ["L002"],
                 "source_quote": "this quote is not in the cited fact line at all"},
            ]
        skipped = [{"line": "L001", "reason": "heading"}]
        return {"usage": {"prompt_tokens": 10, "completion_tokens": 10}, "system_fingerprint": "fp_test",
                "choices": [{"finish_reason": "stop", "message": {"content": json.dumps({"cards": cards, "skipped_lines": skipped})}}]}

    note = "## Osmosis\n\nWater moves across a membrane by osmosis today, while solutes move by diffusion down their own gradient.\n"
    rep = p.run_v1(note, "cloze", transport=transport)
    expect(calls == [p.schema_name(p.PROMPTS["cloze"]["version"]), p.schema_name(p.PROMPTS["cloze"]["repair_version"])], "calls " + str(calls))
    expect(rep["stats"]["repair_calls"] == 1, "one repair")
    expect(rep["skipped"].get("L001") == "heading", "skip reason kept")
    texts = [c["text"] for c in rep["kept"]]
    expect(texts and all("{{c1::" in t for t in texts), "c1 built in code")
    expect(all("{{c2::" not in t for t in texts), "no c2 merge")
    expect(len(rep["kept"]) == 2, "good card plus repaired card, got " + str(len(rep["kept"])))

    def dup_transport(body):
        card = {"id": "C1", "text_before": "Water moves across a membrane by ", "cloze": "osmosis", "text_after": " today.",
                "answer_kind": "term", "source_lines": ["L002"],
                "source_quote": "Water moves across a membrane by osmosis today"}
        other = dict(card, id="C9")
        return {"usage": {"prompt_tokens": 1, "completion_tokens": 1}, "choices": [{"finish_reason": "stop", "message": {"content": json.dumps({
            "cards": [card, other], "skipped_lines": [{"line": "L001", "reason": "heading"}]})}}]}

    dup = p.run_v1(note, "cloze", transport=dup_transport)
    expect(len(dup["kept"]) == 1, "near-exact dedupe keeps one")
    expect("{{c2::" not in dup["kept"][0]["text"], "dedupe does not merge cloze numbers")

    os.environ["PROMPTS_V1"] = "1"
    try:
        p.generate_deck_v1("not a both request", "both")
        raise SystemExit("FAIL: both should be rejected")
    except p.PromptV1Error as e:
        expect("unavailable" in str(e), "both message")
    finally:
        os.environ.pop("PROMPTS_V1", None)

    # v1.1: one bad card never fails the chunk; over-long fields are cut or repaired on their own.
    stats = {}
    parsed = {"cards": [
        {"id": "C1", "text_before": "Gas laws relate ", "cloze": "pressure", "text_after": " to volume.", "answer_kind": "weird",
         "source_lines": ["L002"], "source_quote": "pressure"},
        {"id": "C1", "text_before": "x" * 50 + ", and then a long clause that keeps going, " + "y " * 80, "cloze": "Boyle", "text_after": ".",
         "answer_kind": "name", "source_lines": ["L002"], "source_quote": "Boyle"},
        {"id": "C3", "text_before": "", "cloze": "", "text_after": "", "answer_kind": "term", "source_lines": [], "source_quote": ""},
    ], "skipped_lines": [{"line": "bad", "reason": "nope"}]}
    cards, skips, err = p.parse_response(parsed, "cloze", False, None, stats)
    expect(err is None and len(cards) == 2, "per-card parse keeps good cards, got " + str((err, len(cards))))
    expect(cards[0]["answer_kind"] == "other", "unknown answer_kind becomes other")
    expect(cards[1]["id"] != "C1" and len(cards[1]["text_before"]) <= 180, "duplicate id renumbered and text_before cut")
    expect(stats["dropped"]["schema_card"] == 1 and skips == {}, "one bad card and one bad skip entry dropped")
    long_back = {"cards": [{"id": "B1", "front": "Which three parts make up the gas law apparatus here?", "back": "a" * 90,
                            "answer_kind": "set", "source_lines": ["L002"], "source_quote": "abc", "reverse_of": None}],
                 "skipped_lines": []}
    cards, _, err = p.parse_response(long_back, "basic", False, None, {})
    expect(err is None and len(cards) == 1, "over-long back goes to the validators, not a chunk failure")
    expect(p.parse_response({"oops": 1}, "basic", False, None)[2] == "schema", "a non-cards object is still an error")
    expect(p.trim_after("first part, second part, " + "z " * 120).endswith("."), "trim_after closes the sentence")

    trunc = {"n": 0}

    def trunc_transport(body):
        trunc["n"] += 1
        user = body["messages"][1]["content"]
        if "L001 |" in user and "L003 |" in user:
            return {"usage": {}, "choices": [{"finish_reason": "length", "message": {"content": "{\"cards\": ["}}]}
        lid = "L001" if "L001 |" in user else "L003"
        txt = "Boyle's law relates the pressure of a gas to its volume at constant temperature." if lid == "L001" else \
              "Charles's law relates the volume of a gas to its temperature at constant pressure."
        word = "Boyle's law" if lid == "L001" else "Charles's law"
        card = {"id": "C1", "text_before": "", "cloze": word, "text_after": txt[len(word):], "answer_kind": "name",
                "source_lines": [lid], "source_quote": txt}
        return {"usage": {}, "choices": [{"finish_reason": "stop", "message": {"content": json.dumps({"cards": [card], "skipped_lines": []})}}]}

    gas = ("Boyle's law relates the pressure of a gas to its volume at constant temperature.\n"
           "Gas laws were measured with simple apparatus in early laboratories across Europe.\n"
           "Charles's law relates the volume of a gas to its temperature at constant pressure.\n")
    rep2 = p.run_v1(gas, "cloze", transport=trunc_transport)
    expect(rep2["stats"]["chunk_splits"] >= 1, "a truncated chunk is split, not failed")
    expect(rep2["stats"]["schema_fail"] == 0 and len(rep2["kept"]) >= 1, "split chunk still yields cards")

    # v1.1 blank rules (generic patterns, no note-specific strings).
    by2 = {"L001": ("L001", "", "Ideal gas: pressure and volume combined give the state of the gas in most organisms."),
           "L002": ("L002", "", "Plants and fungi both have cell walls made of distinct polymers.")}
    def cz(b, c, a, lid="L001", ak="term"):
        return {"id": "C1", "type": "cloze", "text_before": b, "cloze": c, "text_after": a, "answer_kind": ak,
                "source_lines": [lid], "source_quote": by2[lid][2]}
    code = lambda card: (p.validate_card(card, by2, "", {}) or ("ok",))[0]
    expect(code(cz("The state of an ideal gas is given by pressure and ", "volume combined", ".")) == "fragment", "connector fragment")
    expect(code(cz("The state of an ideal gas applies in ", "most organisms", ".")) == "weak_target", "quantifier + category")
    expect(code(cz("Plants and ", "fungi", " both have cell walls made of distinct polymers.", "L002")) == "ok", "list sibling with the other item visible")
    expect(code(cz("In an ideal gas the state of the gas is given by ", "pressure and volume", " combined.", ak="set")) == "ok", "whole set is fine")
    expect(p.cue_grounded("What is demand called when the absolute value of PED is greater than 1?", ["L001"],
                          {"L001": ("L001", "", "|PED| > 1 → elastic")}, ""), "symbols ground a written-out cue")
    expect(not p.cue_grounded("Which Venetian admiral besieged the harbour fortress in winter?", ["L001"],
                              {"L001": ("L001", "", "|PED| > 1 → elastic")}, ""), "an unrelated cue is not grounded")
    expect(p.line_budget("short line here") == 1 and p.line_budget(" ".join(["w"] * 60)) == 7, "line budget")
    sent = "Small nonpolar molecules like oxygen, CO2, and N2 cross the plasma membrane freely."
    expect(p.line_budget(sent) >= 3, "one sibling slot per listed item")
    sib = {"id": "C1", "type": "cloze", "text_before": "Small nonpolar molecules like ", "cloze": "oxygen",
           "text_after": ", CO2, and N2 cross the plasma membrane freely.", "answer_kind": "term",
           "source_lines": ["L001"], "source_quote": sent}
    bylist = {"L001": ("L001", "", sent)}
    expect(p.validate_card(sib, bylist, "", {}) is None, "visible list siblings are valid: " + str(p.validate_card(sib, bylist, "", {})))
    bare = dict(sib, text_after=" cross the plasma membrane freely.")
    expect((p.validate_card(bare, bylist, "", {}) or ("ok",))[0] == "list_item", "open 'like ___' blank is repaired into siblings")
    import ankigen as ag
    good = {"type": "cloze", "text": "Small nonpolar molecules like {{c1::oxygen}}, CO2, and N2 cross the plasma membrane freely.",
            "answer": "oxygen", "source": sent}
    bad = {"type": "cloze", "text": "Small nonpolar molecules like {{c1::oxygen}} cross the plasma membrane freely.",
           "answer": "oxygen", "source": sent}
    expect(ag.multipart(good) is None, "legacy keeps a sibling cloze")
    expect(ag.multipart(bad) == "list_item", "legacy flags a list blank that hid the other items")
    bans = ("Do not invent unique stems", "Do not put the answer as a named cue on the front")
    expect("SAME full sentence" in ag.PROMPT and "like ___" in ag.PROMPT, "generation prompt states list siblings")
    expect(all(b in ag.PROMPT for b in bans), "generation prompt bans unique stems and named front cues")
    expect("SAME full source sentence" in ag.SPLIT_PROMPT and "Do not write a new sentence per item" in ag.SPLIT_PROMPT, "repair prompt rebuilds siblings")
    expect(all(b in ag.SPLIT_PROMPT for b in bans), "repair prompt bans unique stems and named front cues")
    expect("{{c1::oxygen}}" in p.PROMPTS["cloze"]["system"] and "SAME full sentence" in p.PROMPTS["cloze"]["repair_system"], "locked cloze prompts")
    for kind in ("cloze", "basic"):
        pack = p.PROMPTS[kind]
        expect(all(b in pack["system"] for b in bans), kind + " system bans unique stems and named front cues")
        expect(all(b in pack["repair_parts"][1] for b in bans), kind + " repair addon bans unique stems and named front cues")
        expect(all(b in pack["cover_parts"][1] for b in bans), kind + " cover addon bans unique stems and named front cues")
    expect(p._dropped_list_commas("red green and blue light", "It emits red, green, and blue light."), "list with commas dropped")
    expect(not p._dropped_list_commas("salt and pepper", "Add salt and pepper."), "plain pair is not a dropped list")
    expect(p._orphan("She founded the abbey in 910.") and not p._orphan("The abbey that she founded was rebuilt."), "initial pronoun orphan")
    expect(p.cue_grounded("In the short run, what is the output level?", ["L001"],
                          {"L001": ("L001", "", "- In SR, output lvl is fixed.")}, ""), "initials and prefixes ground a cue")
    expect(p._blank_problem("Some ", "few", " sellers remain.", "") == ("weak_target", "blank is a determiner, vague adjective, or empty verb"), "bare quantifier blank")
    sec = p.second_card_lines([("L001", "", "- enzyme kinase X phosphorylates Y -> faster signal relay downstream")],
                              [{"type": "cloze", "cloze": "faster signal relay", "source_lines": ["L001"]}])
    expect(sec == [("L001", "faster signal relay", "enzyme kinase X phosphorylates Y")], "arrow line with one card gets a second-card slot")
    expect(p.unrestate_cloze("The abbey was founded in 910.", "910", ".") == ("The abbey was founded in ", "."), "restated sentence rebuilt")
    expect(p.unrestate_cloze("The abbey was founded in ", "910", ".") is None, "normal cloze untouched")
    by = {"L001": ("L001", "", "Plants take part in growth signalling and dormancy."),
          "L002": ("L002", "", "Abscisic acid release from seeds triggers dormancy.")}
    expect(p._effect_shared("Abscisic acid release from seeds triggers ", "dormancy", ["L002"], by), "effect stated on a neighbour line")
    expect(p._blank_problem("Major roles include the Calvin cycle and fixation of ", "carbon and nitrogen", ".", "", "") is None,
           "a later list item with its neighbours in the sentence is a sibling")
    expect(p._blank_problem("The fort withstood two sieges, in ", "1201-1203", " and 1210-1212.", "") is None, "parallel ranges stay visible siblings")
    expect(p._blank_problem("Enzymes here include alpha oxidase, a very long rotenone-insensitive reductase name here, ",
                            "beta hydroxylase", " and gamma ligase.", "") is None, "one listed item blanked, others visible")
    by = {"L001": ("L001", "", "Stage A drought: rainfall below 60% of normal for 3 months")}
    rt = p.retarget_to_term({"type": "cloze", "text_before": "Stage A drought is rainfall below 60% of normal for ", "cloze": "3 months",
                             "text_after": ".", "source_lines": ["L001"], "source_quote": "rainfall below 60% of normal for 3 months"}, by)
    expect(rt and rt["cloze"] == "Stage A drought" and rt["text_before"] == "" and "Stage A drought" in rt["source_quote"], "shared blank re-aimed at the defined term")
    expect(p.is_heading("Updated Terminology (AHA 2024)") and not p.is_heading("Blood pressure rises (stage 2)."), "title label with a tag is a heading")
    # Owner's preview bug: the blank tacked on after a rephrased sentence, with no space.
    src = "1%-6% of all ED patients will present with severe hypertension, but less than half of those will have target organ damage[1]"
    owner = {"cards": [{"id": "C1", "text_before": "A certain percent of all emergency department patients will present with severe hypertension.",
                        "cloze": "1%-6%", "text_after": ".", "answer_kind": "number", "source_lines": ["L006"], "source_quote": src}],
             "skipped_lines": []}
    oc, _, _ = p.parse_response(owner, "cloze", False, None, {})
    otext = oc[0]["text_before"] + "{{" + oc[0]["cloze"] + "}}" + oc[0]["text_after"]
    expect(otext == "{{1%-6%}} of all ED patients will present with severe hypertension, but less than half of those will have target organ damage.",
           "appended blank moved back to its source position: " + otext)
    by = {"L006": ("L006", "", src)}
    stuck = {"type": "cloze", "id": "C2", "text_before": "Some patients present with severe hypertension.", "cloze": "1%-6%", "text_after": ".",
             "answer_kind": "number", "source_lines": ["L006"], "source_quote": src}
    expect(p.validate_card(stuck, by, "", {})[0] == "format", "appended blank that cannot be moved is rejected")
    expect(not p._appended_blank("Most ships are registered in the U.S.") and p._appended_blank("The war ended in a stalemate."), "abbreviation end is not a sentence end")
    expect(p.space_sentences("severe hypertension.Less than half") == "severe hypertension. Less than half"
           and p.space_sentences("in the U.S.A and 2.5 mg") == "in the U.S.A and 2.5 mg", "single space after final punctuation")
    # A prose clause cannot pass as a formula; real formulas and thresholds still can.
    expect(not p._is_formula("SBP ≥180 or DBP ≥110-120 mmHg with new or worsening target-organ damage", "formula"), "13-word clause is not a formula")
    expect(p._is_formula("≥180/110-120", "formula") and p._is_formula("% change in quantity demanded / % change in price", "formula")
           and p._is_formula("MR = MC", "formula"), "real formulas keep the exemption")
    longf = {"type": "cloze", "id": "C3", "text_before": "Hypertensive emergency is defined as ",
             "cloze": "SBP ≥180 or DBP ≥110-120 mmHg with new or worsening target-organ damage", "text_after": ".", "answer_kind": "formula",
             "source_lines": ["L010"], "source_quote": "SBP ≥180 or DBP ≥110-120 mmHg with new or worsening target-organ damage"}
    expect(p.validate_card(longf, {"L010": ("L010", "", "Hypertensive emergency: SBP ≥180 or DBP ≥110-120 mmHg with new or worsening target-organ damage")}, "", {}) is not None,
           "a definition labelled formula is sent to repair")

    # The exported Source field drops the internal "L###: " tag on both note types and both pipelines.
    import ankigen, tempfile, zipfile, sqlite3
    expect(ankigen.export_source("L005: Blood pressure is generally ≥180/110-120") == "Blood pressure is generally ≥180/110-120", "single line tag stripped")
    expect(ankigen.export_source("L004 L005: Definition: acute damage") == "Definition: acute damage", "multi-line tag stripped, inner colon kept")
    expect(ankigen.export_source("Definition: acute damage") == "Definition: acute damage", "legacy source without a tag is unchanged")
    expect(ankigen.export_source("L5: short id is not ours") == "L5: short id is not ours", "only the L### id form is stripped")
    expect(ankigen.export_source("L002: - fluid mosaic model proposed by Singer and Nicolson in 1972")
           == "fluid mosaic model proposed by Singer and Nicolson in 1972", "line id and the bullet we passed the model are stripped")
    expect(ankigen.export_source("L001: ~7-8 nm thick") == "~7-8 nm thick", "a tilde is not a list marker")
    expect(ankigen.export_source("L002: -70 mV inside") == "-70 mV inside", "a signed number stays")
    expect(ankigen.export_source("L003: * aquaporins = water channels") == "aquaporins = water channels", "star marker stripped")
    expect(ankigen.export_source("L002: 1. First fact") == "First fact", "numbered marker stripped")
    expect(ankigen.export_source("L002 | - fluid mosaic model") == "fluid mosaic model", "an echoed L### | prefix is ours too")
    expect(ankigen.export_source("- fluid mosaic model") == "fluid mosaic model", "a bare leading bullet is the same marker")
    import generate
    bullet = {"type": "cloze", "text": "The fluid mosaic model was proposed by {{c1::Singer and Nicolson}} in 1972.",
              "answer": "Singer and Nicolson", "source": "L002: - fluid mosaic model proposed by Singer and Nicolson in 1972"}
    view = generate.card_view(bullet)
    expect(view["source"] == "fluid mosaic model proposed by Singer and Nicolson in 1972", "try preview drops the line id and bullet: %r" % view.get("source"))
    expect(view.get("line_source") == bullet["source"], "assemble still receives the line id")
    with tempfile.TemporaryDirectory() as td:
        out = os.path.join(td, "bullet.apkg")
        ankigen.build([bullet], "T", out)
        with zipfile.ZipFile(out) as z: z.extract("collection.anki2", td)
        flds = sqlite3.connect(os.path.join(td, "collection.anki2")).execute("select flds from notes").fetchone()[0].split("\x1f")
    expect(flds[1] == "fluid mosaic model proposed by Singer and Nicolson in 1972", "apkg Source drops the line id and bullet: %r" % flds)
    v1_cl = p._to_note({"type": "cloze", "text_before": "Of all ED patients ", "cloze": "1%-6%", "text_after": " present with severe hypertension.",
                        "source_lines": ["L006"], "source_quote": "1%-6% of all ED patients will present with severe hypertension"}, "cloze")
    v1_qa = p._to_note({"type": "qa", "front": "What defines hypertensive emergency?", "back": "End-organ damage",
                        "source_lines": ["L005"], "source_quote": "presence of end-organ damage defines disease"}, "basic")
    expect(v1_cl["source"].startswith("L006: "), "internal v1 source keeps its line id for dedupe")
    legacy = {"type": "cloze", "text": "{{c1::Aquaporins}} are water channels.", "source": "aquaporins = water channels"}
    with tempfile.TemporaryDirectory() as td:
        out = os.path.join(td, "t.apkg")
        ankigen.build([v1_cl, v1_qa, legacy], "T", out)
        with zipfile.ZipFile(out) as z: z.extract("collection.anki2", td)
        rows = [r[0].split("\x1f") for r in sqlite3.connect(os.path.join(td, "collection.anki2")).execute("select flds from notes")]
        out2 = os.path.join(td, "named.apkg")
        ankigen.build([v1_cl], "T", out2, doc_name="notes/SIR bleeding-risk.pdf")
        named_dir = os.path.join(td, "named")
        os.makedirs(named_dir)
        with zipfile.ZipFile(out2) as z: z.extract("collection.anki2", named_dir)
        named = [r[0].split("\x1f") for r in sqlite3.connect(os.path.join(named_dir, "collection.anki2")).execute("select flds from notes")]
    srcs = sorted(r[-4] for r in rows)
    expect(all(r[-3] == "" for r in rows), "paste deck leaves DocName empty: %r" % rows)
    expect(all(r[-2] == "" for r in rows), "these cards have no table: %r" % rows)
    expect(all(r[-1] == "" for r in rows), "these cards have no image: %r" % rows)
    expect(srcs == sorted(["1%-6% of all ED patients will present with severe hypertension", "presence of end-organ damage defines disease",
                           "aquaporins = water channels"]), "apkg Source fields have no line tags: %r" % srcs)
    expect(named[0][-3] == "SIR bleeding-risk.pdf" and named[0][-4].startswith("1%-6%"), "pdf name is its own field: %r" % named)
    expect(ankigen.format_source_line("", "classed as high bleeding risk") == '"classed as high bleeding risk"', "paste source has no name line")
    expect(ankigen.format_source_line("SIR bleeding-risk.pdf", "classed as high bleeding risk") == 'Source: SIR bleeding-risk.pdf\n"classed as high bleeding risk"', "pdf source names the file")
    expect(ankigen.sanitize_doc_name("C:/Users/a/SIR.pdf") == "SIR.pdf" and ankigen.sanitize_doc_name("  ") == "", "doc name is a basename")

    # it17: open lists and bare-number series have more than one right answer; closed-list siblings stay.
    expect(p._series_blank_problem("Disruption can lead to disorders including neurological disorders and ", "cancer", ".")[0] == "open_list", "open list sibling")
    expect(p._series_blank_problem("Constantinople withstood two Arab sieges, in ", "674–678", " and 717–718.")[0] == "number_pair", "bare number series")
    expect(p._series_blank_problem("The air holds oxygen, ", "carbon dioxide", " and nitrogen.") is None, "closed-list sibling kept")
    expect(p._series_blank_problem("Cells with high ATP demand, such as ", "muscle cells", ", contain more cristae.") is None, "single example is not a list")
    expect(p._orphan("Of the enzymes in the matrix the major functions include the citric acid cycle.") is not None, "of-the-enzymes orphan")
    by2 = {"L001": ("L001", "", "Mitochondria take part in calcium signalling and apoptosis."),
           "L002": ("L002", "", "Cytochrome c release from mitochondria triggers apoptosis.")}
    expect(p._effect_named_near("apoptosis", ["L001"], by2), "blank is the effect named on a neighbour line")

    # G12 X3, owner rule v4: closed-list VDAC siblings pass the golden and the validator.
    # A cloze that drops a peer still hits X3. Other must_not rules are unchanged.
    g12, by12, sk12 = load("G12")
    quote = "The VDAC is the primary transporter of nucleotides, ions and metabolites between the cytosol and the intermembrane space"
    full = quote + "."
    sibs = []
    for ans in ("nucleotides", "ions", "metabolites"):
        text = full.replace(ans, "{{c1::" + ans + "}}", 1)
        sibs.append({"type": "cloze", "text": text, "answer": ans, "source_lines": ["L106", "L107"], "source_quote": quote})
        b, c, a = cloze_of({"text": text})
        hit = p.validate_card({"id": "Vx", "type": "cloze", "text_before": b, "cloze": c, "text_after": a,
                               "answer_kind": "term", "source_lines": ["L106", "L107"], "source_quote": quote}, by12, "", sk12)
        expect(hit is None, "closed-list sibling " + ans + " kept, got " + str(hit))
    scored_sibs = sg.score_note(g12, sibs, "cloze", numbered_lines=g12["line_text"])
    expect("X3" not in scored_sibs["must_not"], "VDAC closed-list siblings are not X3: " + str(scored_sibs["must_not"]))
    dropped_peer = {"type": "cloze", "text": "The VDAC transports {{c1::nucleotides}}.", "answer": "nucleotides",
               "source_lines": ["L106"], "source_quote": g12["line_text"]["L106"]}
    scored_drop = sg.score_note(g12, [dropped_peer], "cloze", numbered_lines=g12["line_text"])
    expect("X3" in scored_drop["must_not"], "dropped-peer VDAC cloze still X3")
    x5 = next(r for r in g12["must_not"] if r["id"] == "X5")
    expect(x5["detect"]["answers"] == ["monoamine oxidase", "kynurenine hydroxylase", "fatty acid-coa ligase",
                                       "rotenone-insensitive nadh-cytochrome c-reductase"], "X5 answer ban unchanged")

    # Symbol lists are not formulas, so the multi-item check still sees them. One symbol stays a formula.
    expect(p._is_formula("O2", "term") and p._is_formula("H2O", "formula") and p._is_formula("MR = MC", "formula"), "single formulas stay exempt")
    expect(not p._is_formula("O2, CO2, N2", "formula") and not p._is_formula("O2, CO2, and N2", "term"), "symbol lists are not formulas")
    gas = "Small nonpolar molecules like O2, CO2, and N2 cross the plasma membrane freely."
    bygas = {"L001": ("L001", "", gas)}
    packed = {"id": "Cg", "type": "cloze", "text_before": "Small nonpolar molecules like ", "cloze": "O2, CO2, and N2",
              "text_after": " cross the plasma membrane freely.", "answer_kind": "formula", "source_lines": ["L001"], "source_quote": gas}
    expect((p.validate_card(packed, bygas, "", {}) or ("ok",))[0] == "multi_item", "cloze symbol list is multi_item")
    basic_list = {"id": "Bg", "type": "qa", "front": "Which small nonpolar gases cross the plasma membrane freely?",
                  "back": "O2, CO2, N2", "answer_kind": "formula", "source_lines": ["L001"], "source_quote": gas}
    expect((p.validate_card(basic_list, bygas, "", {}) or ("ok",))[0] == "multi_item", "basic symbol list is multi_item")
    one_gas = {"id": "C1", "type": "cloze", "text_before": "A small nonpolar molecule is ", "cloze": "O2", "text_after": ".",
               "answer_kind": "formula", "source_lines": ["L001"], "source_quote": "A small nonpolar molecule is O2."}
    expect(p.validate_card(one_gas, {"L001": ("L001", "", "A small nonpolar molecule is O2.")}, "", {}) is None, "single O2 still passes")
    water = {"id": "Cw", "type": "cloze", "text_before": "The chemical formula for water is ", "cloze": "H2O", "text_after": ".",
             "answer_kind": "formula", "source_lines": ["L001"], "source_quote": "The chemical formula for water is H2O."}
    expect(p.validate_card(water, {"L001": ("L001", "", "The chemical formula for water is H2O.")}, "", {}) is None, "single H2O still passes")

    # Multi-word list items get a sibling slot. A clause comma does not.
    causes = "Financial crisis, food shortages, and Enlightenment ideas fueled popular anger against the king."
    expect(p.list_span_count(causes) >= 3 and p.line_budget(causes) >= 3, "up to four words per listed item")
    four = "The matrix holds special mitochondrial ribosomes, transfer RNA molecules, and several copies of DNA."
    expect(p.list_span_count(four) >= 3, "four-word list item still counts")
    expect(p.list_span_count("Louis XVI was executed in January 1793, and the Reign of Terror followed.") < 2, "clause comma is not a list")

    # Same-sentence siblings survive dedupe even when the hidden spans are similar. An identical card does not.
    def sib_card(before, cloze, after, lid="L001"):
        return {"type": "cloze", "text_before": before, "cloze": cloze, "text_after": after, "source_lines": [lid]}
    left = sib_card("The classes include ", "type 1 block", ", type 2 block, and type 3 block.")
    right = sib_card("The classes include type 1 block, ", "type 2 block", ", and type 3 block.")
    expect(not p.is_duplicate(left, right), "same-sentence siblings are not duplicates")
    expect(p.is_duplicate(left, dict(left)), "identical card on the same line is a duplicate")
    near_a = sib_card("The classes include ", "type 1 block", " today in this chapter.", "L002")
    near_b = sib_card("The classes include ", "type 2 block", " today in this chapter.", "L009")
    expect(p.is_duplicate(near_a, near_b), "similar answers on different lines still dedupe")
    gases = ["oxygen", "CO2", "N2"]
    sentence = "Small nonpolar molecules like oxygen, CO2, and N2 cross the plasma membrane freely."
    trio = []
    for ans in gases:
        text = sentence.replace(ans, "{{c1::" + ans + "}}", 1)
        b, c, a = cloze_of({"text": text})
        trio.append({"id": ans, "type": "cloze", "text_before": b, "cloze": c, "text_after": a, "answer_kind": "term",
                     "source_lines": ["L001"], "source_quote": sentence})
    bytrio = {"L001": ("L001", "", sentence)}
    for card in trio:
        expect(p.validate_card(card, bytrio, "", {}) is None, "like-list sibling passes: " + card["cloze"] + " " + str(p.validate_card(card, bytrio, "", {})))
    kept_trio, removed_trio = p.dedupe_cards(trio)
    expect(len(kept_trio) == 3 and not removed_trio, "sibling trio survives dedupe")
    expect(p.line_budget(sentence) >= 3, "sibling trio fits the line budget")

    for kind in ("basic", "cloze"):
        addon = p.PROMPTS[kind]["repair_parts"][1]
        expect("open_list:" in addon and "number_pair:" in addon and "Do not emit siblings" in addon, kind + " repair names open_list")
    expect(p._series_blank_problem("Disorders including neurological disorders and ", "cancer", ".")[0] == "open_list", "open_list reject stays")

    # Symbol and mixed-list answers. A formula exemption must not skip list checks, and a mixed
    # word+symbol list must not count as one formula. Open-list policy and real formulas stay.
    def shown(src, item):
        at = src.index(item)
        return src[:at], item, src[at + len(item):]

    def verdict(src, before, cloze, after, ak="term"):
        card = {"id": "X", "type": "cloze", "text_before": before, "cloze": cloze, "text_after": after,
                "answer_kind": ak, "source_lines": ["L001"], "source_quote": src}
        hit = p.validate_card(card, {"L001": ("L001", "", src)}, "", {})
        return "ok" if hit is None else hit[0]

    def expect_items(src, items, code, ak="term"):
        for item in items:
            before, cloze, after = shown(src, item)
            got = verdict(src, before, cloze, after, ak)
            expect(got == code, code + " for " + cloze + ", got " + got)

    expect_items("Ions such as Na+, K+, and Cl- carry current across the membrane.",
                 ("Na+", "K+", "Cl-"), "open_list")
    expect_items("Small nonpolar molecules such as O2, CO2, and N2 cross the membrane easily.",
                 ("O2", "CO2", "N2"), "open_list")
    expect_items("Cytokines such as IL-1, IL-6, and TNF-alpha cause fever.",
                 ("IL-1", "IL-6", "TNF-alpha"), "open_list")
    lungs = "In the lungs, blood picks up O2, CO2, and N2 from the alveolar air."
    expect(verdict(lungs, "In the lungs, blood picks up ", "O2", " from the alveolar air.") == "list_item",
           "dropped symbol peer is list_item")
    basic_o2 = {"id": "B", "type": "qa", "front": "What does blood pick up from the alveolar air?", "back": "O2",
                "answer_kind": "term", "source_lines": ["L001"], "source_quote": lungs}
    expect((p.validate_card(basic_o2, {"L001": ("L001", "", lungs)}, "", {}) or ("ok",))[0] == "list_item",
           "basic dropped symbol peer is list_item")
    basic_h2o = {"id": "B", "type": "qa", "front": "What is the chemical formula for water?", "back": "H2O",
                 "answer_kind": "formula", "source_lines": ["L001"],
                 "source_quote": "The chemical formula for water is H2O."}
    expect(p.validate_card(basic_h2o, {"L001": ("L001", "", basic_h2o["source_quote"])}, "", {}) is None,
           "basic H2O still passes")
    mixed = "Blood carries oxygen, CO2, and N2."
    for ak in ("term", "set", "formula"):
        expect(verdict(mixed, "Blood carries ", "oxygen, CO2, and N2", ".", ak) == "multi_item",
               "mixed whole-list blank is multi_item (" + ak + ")")
        expect(not p._is_formula("oxygen, CO2, and N2", ak), "mixed list is not a formula (" + ak + ")")
    expect_items("The three domains of life are Bacteria, Archaea, and Eukarya.",
                 ("Bacteria", "Archaea", "Eukarya"), "ok")
    symbols = "Blood carries O2, CO2, and N2."
    expect(verdict(symbols, "Blood carries ", "O2, CO2, and N2", ".") == "multi_item", "all-symbol list stays multi_item")
    expect(p._is_formula("MR = MC", "formula") and p._is_formula("H2O", "formula"), "real formulas stay formulas")
    expect(verdict("Profit is maximized where MR = MC.", "Profit is maximized where ", "MR = MC", ".", "formula") == "ok",
           "MR = MC still passes")
    expect(verdict("The chemical formula for water is H2O.", "The chemical formula for water is ", "H2O", ".", "formula") == "ok",
           "H2O still passes")

    # Owner lock: shallow source labels widen; gold SIR facts stay; meta cards are rejected.
    gold_parts = [
        ("Solid-organ biopsy including non-targeted renal biopsy is classed by SIR as ", "high bleeding risk", "."),
        ("High bleeding risk for solid-organ biopsy means a major bleeding rate above ", "1.5%", "."),
        ("For non-targeted renal biopsy correct INR to no higher than ", "1.5-1.8", "."),
        ("For non-targeted renal biopsy consider platelet transfusion if platelets are below ", "50 x 10^9/L", "."),
        ("For high-risk procedures such as non-targeted renal biopsy hold anticoagulants and antiplatelets for ", "3-5 days", " before the procedure."),
        ("For non-targeted renal biopsy bleeding that needs transfusion or intervention occurs in ", "0.4-2.1%", " of cases."),
    ]
    for i, (before, cloze, after) in enumerate(gold_parts, 1):
        line = (before + cloze + after).rstrip(".")
        expect(not p.no_conclusion(before + cloze + after), "gold fact %d is a conclusion" % i)
        lid = "L%03d" % i
        kind = "number" if any(ch.isdigit() for ch in cloze) else "term"
        card = {"id": "C1", "type": "cloze", "text_before": before, "cloze": cloze, "text_after": after,
                "answer_kind": kind, "source_lines": [lid], "source_quote": line}
        hit = p.validate_card(card, {lid: (lid, "", line)}, "", {})
        expect(hit is None, "gold fact %d stays valid: %s" % (i, hit))
    kept_neg = "No study has shown that medically lowering blood pressure before biopsy reduces complications."
    expect(not p.no_conclusion(kept_neg), "a negative finding is still a fact")
    neg = {"id": "C1", "type": "cloze", "text_before": "No study has shown that medically lowering blood pressure before biopsy ",
           "cloze": "reduces complications", "text_after": ".", "answer_kind": "relationship",
           "source_lines": ["L001"], "source_quote": kept_neg.rstrip(".")}
    neg_hit = p.validate_card(neg, {"L001": ("L001", "", kept_neg.rstrip("."))}, "", {})
    expect(neg_hit is None, "negative finding card stays: %s" % (neg_hit,))
    bad_whether = "Whether SIR gives a specific numeric cutoff or defers the decision is not stated."
    bad_next = "SIR does not appear to set a numeric BP cutoff so the next question is which threshold to use."
    rejects = {
        "whether": ("Whether SIR gives a specific numeric ", "cutoff", " or defers the decision is not stated.", bad_whether),
        "next": ("SIR does not appear to set a numeric BP ", "cutoff", " so the next question is which threshold to use.", bad_next),
    }
    for label, (before, cloze, after, line) in rejects.items():
        expect(p.no_conclusion(line), label + " is not a fact")
        card = {"id": "C1", "type": "cloze", "text_before": before, "cloze": cloze, "text_after": after,
                "answer_kind": "term", "source_lines": ["L001"], "source_quote": line.rstrip(".")}
        hit = p.validate_card(card, {"L001": ("L001", "", line.rstrip("."))}, "", {})
        expect(hit and hit[0] == "no_conclusion", label + " rejected as no conclusion: %s" % (hit,))
    basic_bad = {"id": "B1", "type": "qa", "front": "What cutoff does SIR give, or does it defer?",
                 "back": "It does not appear to set a cutoff", "answer_kind": "other",
                 "source_lines": ["L001"], "source_quote": "SIR does not appear to set a numeric cutoff"}
    basic_hit = p.validate_card(basic_bad, {"L001": ("L001", "", basic_bad["source_quote"])}, "", {})
    expect(basic_hit and basic_hit[0] == "no_conclusion", "basic meta card rejected: %s" % (basic_hit,))
    shallow_line = "In adults treated for chronic hypertension, cardiovascular risk rises above 140/90 mm Hg before a non-targeted biopsy."
    by_sh = {"L043": ("L043", "", shallow_line),
             "L044": ("L044", "", "That threshold is the one used in the pre-procedure checklist.")}
    wide = p.deepen_quote("Risk rises above 140/90 mm Hg", ["L043", "L044"], by_sh)
    expect("cardiovascular" in wide and "checklist" in wide and "140/90" in wide, "shallow label gains surrounding lines: " + wide)
    gold_src = "Bleeding-risk category: solid-organ biopsy is classed as high bleeding risk"
    expect(p.deepen_quote(gold_src, ["L008"], {"L008": ("L008", "", gold_src)}) == gold_src, "a quote that is the line stays")
    bullet = "- high bleeding risk, meaning a major bleeding rate above 1.5%"
    body = "high bleeding risk, meaning a major bleeding rate above 1.5%"
    expect(p.deepen_quote(body, ["L008"], {"L008": ("L008", "", bullet)}) == body, "gold source that already quotes the bullet stays")
    expect("meaning a major bleeding rate" in p.deepen_quote("1.5%", ["L008"], {"L008": ("L008", "", bullet)}), "a bare percent widens to the bullet")

    def shallow_transport(body):
        card = {"id": "C1", "text_before": "In adults treated for chronic hypertension, cardiovascular risk rises above ",
                "cloze": "140/90 mm Hg", "text_after": " before a non-targeted biopsy.",
                "answer_kind": "number", "source_lines": ["L001"], "source_quote": "140/90 mm Hg"}
        return {"usage": {"prompt_tokens": 1, "completion_tokens": 1}, "choices": [{"finish_reason": "stop", "message": {"content": json.dumps({"cards": [card], "skipped_lines": []})}}]}
    widened_rep = p.run_v1(shallow_line + "\n", "cloze", transport=shallow_transport)
    widened_src = widened_rep["kept"][0]["source"] if widened_rep["kept"] else ""
    expect("cardiovascular risk rises" in widened_src and widened_src.startswith("L001: "), "engine stores the widened quote: " + widened_src)
    paren = "Small nonpolar molecules (O2, CO2, N2) cross the cell membrane easily."
    expect_items(paren, ("O2", "CO2", "N2"), "ok")
    siege = "The fort withstood two sieges, in 1201-1203 and 1210-1212."
    expect(verdict(siege, "The fort withstood two sieges, in ", "1201-1203", " and 1210-1212.") == "ok",
           "parallel year-range siblings stay")

    membrane_sample()
    print("prompts v1 tests passed")


def _show(card):
    if card.get("type") == "cloze":
        return (card.get("text_before") or "") + "{{c1::" + (card.get("cloze") or "") + "}}" + (card.get("text_after") or "")
    return (card.get("front") or "") + " / " + (card.get("back") or "")


def membrane_sample():
    """Smoke sample from 2026-11-11. The pump ratio was dropped, and the mosaic line became two stems."""
    notes = (
        "Cell membrane notes\n"
        "- fluid mosaic model proposed by Singer and Nicolson in 1972\n"
        "- selectively permeable: small nonpolar molecules (O2, CO2, N2) cross easily\n"
        "- ions + large polar molecules (glucose) can't cross w/o help\n"
        "- aquaporins = water channels, discovered by Peter Agre (Nobel Chem 2003)\n"
        "- Na+/K+ pump moves 3 Na+ out and 2 K+ in per ATP\n"
    )
    lines = p.prepare_lines(notes)
    by = {lid: (lid, ind, text) for lid, ind, text in lines}
    mosaic = next(lid for lid, _, text in lines if "fluid mosaic" in text)
    pump = next(lid for lid, _, text in lines if "Na+" in text)
    mosaic_line = by[mosaic][2]
    pump_body = p._line_body(by[pump][2])
    ratio = "3 Na+ out and 2 K+ in"
    sent = "The Na+/K+ pump moves " + ratio + " per ATP."
    at = sent.index(ratio)
    ratio_card = {"id": "C6", "type": "cloze", "text_before": sent[:at], "cloze": ratio, "text_after": sent[at + len(ratio):],
                  "answer_kind": "set", "source_lines": [pump], "source_quote": pump_body}
    hit = p.validate_card(ratio_card, by, "", {})
    expect(hit is None, "coupled ratio passes: " + str(hit))
    name_at = sent.index("Na+/K+ pump")
    name_card = {"id": "C6b", "type": "cloze", "text_before": sent[:name_at], "cloze": "Na+/K+ pump",
                 "text_after": sent[name_at + len("Na+/K+ pump"):], "answer_kind": "term",
                 "source_lines": [pump], "source_quote": pump_body}
    name_hit = p.validate_card(name_card, by, "", {})
    expect(name_hit and name_hit[0] == "answer_leak", "hiding the pump name still leaks: " + str(name_hit))
    drifted = [
        {"id": "C2a", "type": "cloze", "text_before": "The fluid mosaic model was proposed by ",
         "cloze": "Singer and Nicolson", "text_after": ".", "answer_kind": "name",
         "source_lines": [mosaic], "source_quote": p._line_body(mosaic_line), "_order": 0},
        {"id": "C2b", "type": "cloze", "text_before": "The model was proposed in ",
         "cloze": "1972", "text_after": ".", "answer_kind": "date",
         "source_lines": [mosaic], "source_quote": p._line_body(mosaic_line), "_order": 1},
    ]
    print("MEMBRANE_FIXTURE before")
    for c in drifted:
        print("  " + _show(c))
    print("  (no card) " + pump_body)
    stats = {"dropped": {}, "coerced": {}}
    final, _removed = p.finalize_cards([dict(c) for c in drifted], lines, "cloze", stats)
    texts = [_show(c) for c in final]
    print("MEMBRANE_FIXTURE after")
    for t in texts:
        print("  " + t)
    mosaic_cards = [c for c in final if mosaic in (c.get("source_lines") or [])]
    expect(len(mosaic_cards) == 2, "mosaic line keeps both siblings: " + str(texts))
    sentences = [(c.get("text_before") or "") + (c.get("cloze") or "") + (c.get("text_after") or "") for c in mosaic_cards]
    expect(sentences[0] == sentences[1], "siblings share one sentence: " + " || ".join(sentences))
    expect(sentences[0] == "Fluid mosaic model proposed by Singer and Nicolson in 1972.",
           "siblings use the source line: " + sentences[0])
    hidden = {c.get("cloze") for c in mosaic_cards}
    expect(hidden == {"Singer and Nicolson", "1972"}, "one cloze each: " + str(hidden))
    pump_cards = [c for c in final if pump in (c.get("source_lines") or [])]
    expect(len(pump_cards) == 1 and p._is_coupled_ratio(pump_cards[0]["cloze"]), "pump ratio is carded: " + str(texts))
    expect(stats["coerced"].get("same_sentence", 0) >= 1, "same-sentence coercion recorded")
    expect(stats["coerced"].get("coupled_ratio") == 1, "ratio coercion recorded")
    aligned = "The fluid mosaic model was proposed by Singer and Nicolson in 1972."
    a_at, b_at = aligned.index("Singer and Nicolson"), aligned.index("1972")
    kept_sentence = [
        {"id": "C2a", "type": "cloze", "text_before": aligned[:a_at], "cloze": "Singer and Nicolson",
         "text_after": aligned[a_at + len("Singer and Nicolson"):], "answer_kind": "name",
         "source_lines": [mosaic], "source_quote": p._line_body(mosaic_line), "_order": 0},
        {"id": "C2b", "type": "cloze", "text_before": aligned[:b_at], "cloze": "1972",
         "text_after": aligned[b_at + len("1972"):], "answer_kind": "date",
         "source_lines": [mosaic], "source_quote": p._line_body(mosaic_line), "_order": 1},
    ]
    kept_final, _ = p.finalize_cards(kept_sentence, lines, "cloze", {"dropped": {}, "coerced": {}})
    kept_mosaic = [c for c in kept_final if mosaic in (c.get("source_lines") or [])]
    kept_text = (kept_mosaic[0].get("text_before") or "") + (kept_mosaic[0].get("cloze") or "") + (kept_mosaic[0].get("text_after") or "")
    expect(kept_text == aligned, "an already identical sentence stays: " + kept_text)
    system = open(os.path.join(ROOT, "api", "_engine", "prompts", "cloze_v1.7.system.txt"), encoding="utf-8").read()
    expect("wording may differ" not in system, "prompt no longer allows a different stem per fact")
    expect("3 Na+ out and 2 K+ in" in system, "prompt names the coupled ratio")
    repair = open(os.path.join(ROOT, "api", "_engine", "prompts", "cloze_repair_v1.7.addon.txt"), encoding="utf-8").read()
    expect("coupled transport ratio" in repair, "repair keeps the ratio together")
    uncovered_reasons()


if __name__ == "__main__":
    main()
