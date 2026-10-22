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
    finally:
        for k, v in saved.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    man = json.load(open(os.path.join(ROOT, "api", "_engine", "prompts", "manifest.json"), encoding="utf-8"))
    expect(p.PROMPTS["basic"]["sha"] == man["prompts"]["basic_v1"], "basic hash")
    expect(p.PROMPTS["cloze"]["sha"] == man["prompts"]["cloze_v1"], "cloze hash")
    expect(p.PROMPTS["basic"]["repair_sha"] == man["prompts"]["basic_repair_v1"], "basic repair hash")
    expect(p.PROMPTS["cloze"]["repair_sha"] == man["prompts"]["cloze_repair_v1"], "cloze repair hash")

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

    siblings = []
    for ans in ("substitutes", "time horizon"):
        siblings.append({"type": "cloze", "text": "Determinants of PED include {{c1::" + ans + "}}.",
                         "answer": ans, "source_lines": ["L024"], "source_quote": g01["line_text"]["L024"]})
    sib = sg.score_note(g01, siblings, "cloze", numbered_lines=g01["line_text"])
    expect("X6" in sib["must_not"], "siblings must_not fires")

    # One generate and one repair. Markup is built here, so c2 never appears.
    calls = []

    def transport(body):
        name = body["response_format"]["json_schema"]["name"]
        calls.append(name)
        if "repair" in name:
            cards = [{"id": "C2", "text_before": "", "cloze": "Today", "text_after": " water moves across a membrane by osmosis.",
                      "answer_kind": "term", "source_lines": ["L002"],
                      "source_quote": "Water moves across a membrane by osmosis today."}]
        else:
            cards = [
                {"id": "C1", "text_before": "Water moves across a membrane by ", "cloze": "osmosis", "text_after": " today.",
                 "answer_kind": "term", "source_lines": ["L002"],
                 "source_quote": "Water moves across a membrane by osmosis today."},
                {"id": "C2", "text_before": "Nope", "cloze": "missing", "text_after": " entirely from the line.",
                 "answer_kind": "term", "source_lines": ["L002"],
                 "source_quote": "this quote is not in the cited fact line at all"},
            ]
        skipped = [{"line": "L001", "reason": "heading"}]
        return {"usage": {"prompt_tokens": 10, "completion_tokens": 10}, "system_fingerprint": "fp_test",
                "choices": [{"finish_reason": "stop", "message": {"content": json.dumps({"cards": cards, "skipped_lines": skipped})}}]}

    note = "## Osmosis\n\nWater moves across a membrane by osmosis today.\n"
    rep = p.run_v1(note, "cloze", transport=transport)
    expect(calls == ["n2d_cloze_v1", "n2d_cloze_repair_v1"], "calls " + str(calls))
    expect(rep["stats"]["repair_calls"] == 1, "one repair")
    expect(rep["skipped"].get("L001") == "heading", "skip reason kept")
    texts = [c["text"] for c in rep["kept"]]
    expect(texts and all("{{c1::" in t for t in texts), "c1 built in code")
    expect(all("{{c2::" not in t for t in texts), "no c2 merge")
    expect(len(rep["kept"]) == 2, "good card plus repaired card, got " + str(len(rep["kept"])))

    def dup_transport(body):
        card = {"id": "C1", "text_before": "Water moves across a membrane by ", "cloze": "osmosis", "text_after": " today.",
                "answer_kind": "term", "source_lines": ["L002"],
                "source_quote": "Water moves across a membrane by osmosis today."}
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

    print("prompts v1 tests passed")


if __name__ == "__main__":
    main()
