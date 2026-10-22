#!/usr/bin/env python3
"""Run G01–G12 through the current pipeline and prompts v1, then score both.

Writes regression/reports/prompts-v1.md. Without XAI_API_KEY the golden-set
self-check still runs, the live gate is marked as not run, and the process
exits 2. One run per note × type × pipeline (not the 3-run Jaccard).
"""
import json, os, sys, traceback

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, "api", "_engine"))
sys.path.insert(0, os.path.join(ROOT, "api"))
sys.path.insert(0, HERE)

import ankigen  # noqa: E402
import prompts_v1  # noqa: E402
import score_golden as sg  # noqa: E402

REPORT = os.path.join(sg.ROOT, "reports", "prompts-v1.md")
NOTES = sorted(f for f in os.listdir(sg.EXPECTED) if f.endswith(".json") and f.startswith("G"))


def _read_note(expected):
    rel = expected.get("note_file") or ""
    path = os.path.join(sg.ROOT, rel)
    if not os.path.isfile(path):
        path = os.path.join(sg.NOTES, os.path.basename(rel))
    return open(path, encoding="utf-8").read(), path


def _self_check():
    rows = []
    stale = []
    for name in NOTES:
        expected = sg.load_expected(os.path.join(sg.EXPECTED, name))
        if not sg.note_hash_ok(expected):
            stale.append(expected.get("id") or name)
        numbered = expected.get("line_text") or {}
        for kind, key in (("basic", "basic"), ("cloze", "cloze")):
            generated = []
            for card in expected.get(key) or []:
                item = {"type": "qa" if kind == "basic" else "cloze", "source_lines": card.get("source_lines") or [],
                        "source_quote": card.get("quote") or "", "answer_kind": card.get("answer_kind")}
                if kind == "basic":
                    item["front"], item["back"] = card.get("front") or "", card.get("back") or ""
                else:
                    item["text"] = card.get("text") or ""
                    item["answer"] = card.get("answer") or ""
                generated.append(item)
            rows.append(sg.score_note(expected, generated, kind, numbered_lines=numbered, model_skipped={}))
    return rows, stale


def _fact_coverage(text, cards):
    lines = prompts_v1.prepare_lines(text)
    adapted = []
    for c in cards:
        if c.get("source_lines"):
            adapted.append(c)
        else:
            adapted.append(prompts_v1.adapt_legacy(c, lines))
    return prompts_v1.coverage_of(lines, adapted)


def _run_baseline(text, card_type):
    orig = ankigen.fill_gaps

    def wrapped(kept, units, meta):
        n = len(kept)
        out = orig(kept, units, meta)
        for c in out[n:]:
            c["_gap"] = True
        return out

    ankigen.fill_gaps = wrapped
    try:
        for k in ankigen.USAGE:
            ankigen.USAGE[k] = 0
        os.environ["PROMPTS_V1"] = "0"
        rep = ankigen.run(text, card_type, ankigen.MODEL, False, "")
    finally:
        ankigen.fill_gaps = orig
    usage = dict(ankigen.USAGE)
    kept = rep["kept"]
    fact_n, fact_hit, fact_pct = _fact_coverage(text, kept)
    no_gap = [c for c in kept if not c.get("_gap")]
    _, gap_hit, gap_pct = _fact_coverage(text, no_gap)
    return {"kept": kept, "coverage_pct": rep["coverage_pct"], "fact_lines": fact_n, "fact_hit": fact_hit,
            "fact_pct": fact_pct, "fact_pct_ex_gap": gap_pct, "fact_hit_ex_gap": gap_hit,
            "final_cards": len(kept), "gap_cards": sum(1 for c in kept if c.get("_gap")), "usage": usage,
            "skipped": {}}


def _run_v1(text, card_type):
    for k in ankigen.USAGE:
        ankigen.USAGE[k] = 0
    os.environ["PROMPTS_V1"] = "1"
    rep = prompts_v1.run_v1(text, card_type)
    lines = {lid: t for lid, _ind, t in rep["lines"]}
    fact_n, fact_hit, fact_pct = prompts_v1.coverage_of(rep["lines"], rep["kept"])
    st = rep["stats"]
    return {"kept": rep["kept"], "lines": lines, "skipped": rep.get("skipped") or {}, "stats": st,
            "fact_lines": fact_n, "fact_hit": fact_hit, "fact_pct": fact_pct, "final_cards": len(rep["kept"]),
            "usage": dict(ankigen.USAGE)}


def _score_run(expected, run, kind):
    return sg.score_note(expected, run["kept"], kind, numbered_lines=run.get("lines") or {},
                         model_skipped=run.get("skipped") or {})


def _md_table(rows):
    head = "| Note | Type | Recall | Precision | TP | FP | must_skip | must_not | duplicates | judge | silent gaps |"
    bar = "|---|---|---:|---:|---:|---:|---:|---|---:|---:|---:|"
    lines = [head, bar]
    for r in rows:
        mn = ",".join(r["must_not"]) or "—"
        lines.append("| {id} | {type} | {recall:.1%} | {precision:.1%} | {tp} | {fp} | {must_skip} | {mn} | {duplicates} | {judge_queue} | {gaps} |".format(
            gaps=len(r["silent_gaps"]), mn=mn, **r))
    return "\n".join(lines)


def _write(text):
    os.makedirs(os.path.dirname(REPORT), exist_ok=True)
    with open(REPORT, "w", encoding="utf-8") as f:
        f.write(text)


def main():
    self_rows, stale = _self_check()
    self_m = sg.micro(self_rows)
    key = (os.environ.get("XAI_API_KEY") or "").strip()
    parts = ["# Prompts v1 regression", "",
             "Golden set: `regression/expected/` (accept, optional_lines, uncarded_fact_lines, must_not).",
             "Generated line ids are remapped to raw `L%03d` ids with `line_text` before scoring.",
             "Precision = TP / (TP + must_skip cards + unmatched card-level must_not). Judge-queue cards are not false positives.",
             "Recall is matched core cards over the curated core. One run per cell; 3-run Jaccard is not computed.",
             ""]
    if stale:
        parts.append("Stale expected files (note_sha256 does not match the note): " + ", ".join(stale) + ".")
        parts.append("")
    parts.append("## Golden set scored against itself")
    parts.append("")
    parts.append("This is the scorer lock, not a model run. It must be precision 1 and recall 1 with no must_not hits. Silent gaps here are fact lines the curated cards do not cite.")
    parts.append("")
    parts.append(_md_table(self_rows))
    parts.append("")
    parts.append("Micro: recall {recall:.1%}, precision {precision:.1%}, must_not rules {must_not}, must_skip {must_skip}.".format(**self_m))
    parts.append("")
    if not key:
        parts += ["## Live baseline vs v1", "",
                  "Not run. `XAI_API_KEY` is unset, so no baseline or v1 numbers were produced.",
                  "Set the key and run `npm run eval:prompts`. Exit code 2.",
                  ""]
        _write("\n".join(parts))
        print(REPORT)
        print("eval skipped: XAI_API_KEY is unset")
        return 2

    live = []
    errors = []
    gate = {"schema_chunks": 0, "schema_first": 0, "cards_in": 0, "pass_before": 0, "ungrounded": 0,
            "v1_fact_hit": 0, "v1_fact": 0, "base_fact_hit": 0, "base_fact": 0,
            "base_ex_gap_hit": 0, "must_not_v1": 0, "cost_v1": 0.0, "cost_base": 0.0}
    for name in NOTES:
        expected = sg.load_expected(os.path.join(sg.EXPECTED, name))
        text, _path = _read_note(expected)
        for kind, card_type in (("basic", "qa"), ("cloze", "cloze")):
            for pipe in ("baseline", "v1"):
                label = "{0} {1} {2}".format(expected.get("id"), kind, pipe)
                try:
                    run = _run_baseline(text, card_type) if pipe == "baseline" else _run_v1(text, card_type)
                    row = _score_run(expected, run, kind)
                except Exception as e:
                    errors.append(label + ": " + type(e).__name__)
                    traceback.print_exc()
                    continue
                pi, po = ankigen.PRICES.get(ankigen.MODEL, (0, 0))
                cost = (run["usage"]["in"] * pi + run["usage"]["out"] * po) / 1e6
                row = dict(row)
                row["pipeline"] = pipe
                row["final_cards"] = run["final_cards"]
                row["fact_pct"] = run["fact_pct"]
                row["cost"] = round(cost, 4)
                if pipe == "baseline":
                    row["own_coverage"] = run["coverage_pct"]
                    row["fact_pct_ex_gap"] = run["fact_pct_ex_gap"]
                    gate["base_fact_hit"] += run["fact_hit"]
                    gate["base_fact"] += run["fact_lines"]
                    gate["base_ex_gap_hit"] += run["fact_hit_ex_gap"]
                    gate["cost_base"] += cost
                else:
                    st = run["stats"]
                    row["schema_first"] = st["schema_first_pass"]
                    row["chunks"] = st["chunks"]
                    row["rule_pass"] = round(100 * st["pass_before_repair"] / st["cards_in"], 1) if st["cards_in"] else 100.0
                    row["ungrounded"] = st["ungrounded_final"]
                    gate["schema_chunks"] += st["chunks"]
                    gate["schema_first"] += st["schema_first_pass"]
                    gate["cards_in"] += st["cards_in"]
                    gate["pass_before"] += st["pass_before_repair"]
                    gate["ungrounded"] += st["ungrounded_final"]
                    gate["v1_fact_hit"] += run["fact_hit"]
                    gate["v1_fact"] += run["fact_lines"]
                    gate["must_not_v1"] += len(row["must_not"])
                    gate["cost_v1"] += cost
                live.append(row)
                print(label, "recall", row["recall"], "precision", row["precision"], "cards", row["final_cards"], flush=True)

    parts.append("## Live baseline vs v1")
    parts.append("")
    if errors:
        parts.append("Runs that threw (redacted to the exception type): " + "; ".join(errors) + ".")
        parts.append("")
    parts.append("| Note | Type | Pipeline | Cards | Fact coverage | Recall | Precision | must_skip | must_not | judge |")
    parts.append("|---|---|---|---:|---:|---:|---:|---:|---|---:|")
    for r in live:
        extra = ""
        if r["pipeline"] == "baseline":
            extra = " (ex-gap {0:.1f}%)".format(r.get("fact_pct_ex_gap") or 0)
        parts.append("| {id} | {type} | {pipeline} | {final_cards} | {fact:.1f}%{extra} | {recall:.1%} | {precision:.1%} | {must_skip} | {mn} | {judge_queue} |".format(
            fact=r["fact_pct"], extra=extra, mn=",".join(r["must_not"]) or "—", **r))
    parts.append("")
    base_rows = [r for r in live if r["pipeline"] == "baseline"]
    v1_rows = [r for r in live if r["pipeline"] == "v1"]
    for label, rows in (("Baseline", base_rows), ("v1", v1_rows)):
        m = sg.micro(rows) if rows else {}
        if not m:
            continue
        parts.append("{0} micro: recall {1:.1%}, precision {2:.1%}, must_skip {3}, must_not rules {4}, duplicates {5}, judge queue {6}.".format(
            label, m["recall"], m["precision"], m["must_skip"], m["must_not"], m["duplicates"], m["judge_queue"]))
    parts.append("")
    schema = (100.0 * gate["schema_first"] / gate["schema_chunks"]) if gate["schema_chunks"] else 0.0
    rule = (100.0 * gate["pass_before"] / gate["cards_in"]) if gate["cards_in"] else 0.0
    v1_cov = (gate["v1_fact_hit"] / gate["v1_fact"]) if gate["v1_fact"] else 0.0
    base_cov = (gate["base_fact_hit"] / gate["base_fact"]) if gate["base_fact"] else 0.0
    base_ex = (gate["base_ex_gap_hit"] / gate["base_fact"]) if gate["base_fact"] else 0.0
    schema_ok = schema == 100.0 and gate["schema_chunks"] > 0
    ground_ok = gate["ungrounded"] == 0 and gate["schema_chunks"] > 0
    rule_ok = rule >= 95.0 and gate["cards_in"] > 0
    cov_ok = v1_cov + 1e-9 >= base_cov and gate["v1_fact"] > 0
    mn_ok = gate["must_not_v1"] == 0 and bool(v1_rows)
    parts += ["## Ship gate", "",
              "- v1 schema first pass: {0:.1f}% ({1}).".format(schema, "pass" if schema_ok else "fail"),
              "- v1 final cards failing grounding (V2/V3): {0} ({1}).".format(gate["ungrounded"], "pass" if ground_ok else "fail"),
              "- v1 rule pass before repair: {0:.1f}% ({1}).".format(rule, "pass" if rule_ok else "fail"),
              "- fact-line coverage v1 {0:.1%} vs baseline {1:.1%} (baseline excluding gap-fill {2:.1%}) ({3}).".format(
                  v1_cov, base_cov, base_ex, "pass" if cov_ok else "fail"),
              "- v1 must_not hits: {0} ({1}).".format(gate["must_not_v1"], "pass" if mn_ok else "fail"),
              "- estimated cost: baseline ${0:.4f}, v1 ${1:.4f}.".format(gate["cost_base"], gate["cost_v1"]),
              ""]
    if not cov_ok and base_ex <= v1_cov:
        parts.append("Coverage fails against the full baseline because gap-fill adds cards the v1 path does not. Excluding those gap cards, v1 is at or above the baseline.")
        parts.append("")
    parts.append("Validators still stricter than the golden set, and left that way: heavily paraphrased cues (cue grounding) and multi-item answers joined with \"and\". V10 orphan detection is a heuristic. Jaccard across 3 runs was not measured.")
    parts.append("")
    _write("\n".join(parts))
    print(REPORT)
    ok = schema_ok and ground_ok and rule_ok and cov_ok and mn_ok and not errors
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
