#!/usr/bin/env python3
"""Run G01–G12 through the current pipeline (baseline) and prompts v1.x, score both, apply the ship gate.

Writes regression/reports/prompts-v1.md (or --report). Without XAI_API_KEY the golden-set self-check
still runs, the live gate is marked as not run, and the process exits 2.

Options:
  --jobs N             run note × type cells in N worker processes (default 6)
  --raw DIR            save every cell (cards, stats, usage, score) as JSON under DIR
  --baseline-from DIR  reuse baseline cells saved by an earlier --raw run instead of calling the API
  --only v1|baseline   run one pipeline (the gate needs both; use --baseline-from for the other)
  --stability N        also run v1 N more times on G01, G03, G10 (both types; the main run is run 1) and report Jaccard
  --notes G01,G03      limit the notes
Environment: EVAL_MAX_USD (default 5) stops launching new work once the estimated spend passes it.
  EVAL_SERVER_CHUNK=N  split each note like lib/chunk.ts (N chars) and run one engine job per chunk, as production does.
"""
import argparse, json, os, sys, traceback
from concurrent.futures import ProcessPoolExecutor, as_completed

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
STABILITY_NOTES = ("G01", "G03", "G10")
GATE = {"recall_slack": 0.05, "coverage_min": 85.0, "rule_pass_info": 80.0, "jaccard_target": 0.7}


def _expected(nid):
    return sg.load_expected(os.path.join(sg.EXPECTED, nid + ".json"))


def _read_note(expected):
    rel = expected.get("note_file") or ""
    path = os.path.join(sg.ROOT, rel)
    if not os.path.isfile(path):
        path = os.path.join(sg.NOTES, os.path.basename(rel))
    return open(path, encoding="utf-8").read(), path


def _self_check():
    rows, stale = [], []
    for name in NOTES:
        expected = sg.load_expected(os.path.join(sg.EXPECTED, name))
        if not sg.note_hash_ok(expected):
            stale.append(expected.get("id") or name)
        numbered = expected.get("line_text") or {}
        for kind in ("basic", "cloze"):
            generated = []
            for card in expected.get(kind) or []:
                item = {"type": "qa" if kind == "basic" else "cloze", "source_lines": card.get("source_lines") or [],
                        "source_quote": card.get("quote") or "", "answer_kind": card.get("answer_kind")}
                if kind == "basic":
                    item["front"], item["back"] = card.get("front") or "", card.get("back") or ""
                else:
                    item["text"], item["answer"] = card.get("text") or "", card.get("answer") or ""
                generated.append(item)
            rows.append(sg.score_note(expected, generated, kind, numbered_lines=numbered, model_skipped={}))
    return rows, stale


def _fact_coverage(text, cards):
    lines = prompts_v1.prepare_lines(text)
    adapted = [c if c.get("source_lines") else prompts_v1.adapt_legacy(c, lines) for c in cards]
    return prompts_v1.coverage_of(lines, adapted)


def _cost(usage):
    pi, po = ankigen.PRICES.get(ankigen.MODEL, (0, 0))
    pc = prompts_v1.CACHED_PRICE.get(ankigen.MODEL, pi)
    cached = usage.get("cached", 0)
    return ((usage.get("in", 0) - cached) * pi + cached * pc + usage.get("out", 0) * po) / 1e6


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
        os.environ["PROMPTS_V1"] = "0"
        rep = ankigen.run(text, card_type, ankigen.MODEL, False, "")
    finally:
        ankigen.fill_gaps = orig
    kept = rep["kept"]
    fact_n, fact_hit, fact_pct = _fact_coverage(text, kept)
    _, gap_hit, gap_pct = _fact_coverage(text, [c for c in kept if not c.get("_gap")])
    return {"kept": kept, "fact_lines": fact_n, "fact_hit": fact_hit, "fact_pct": fact_pct,
            "fact_hit_ex_gap": gap_hit, "fact_pct_ex_gap": gap_pct, "gap_cards": sum(1 for c in kept if c.get("_gap")),
            "lines": {}, "skipped": {}, "stats": {}}


def chunk_text(text, mx):
    """Python port of lib/chunk.ts chunkText (what /api/ticket sends to /api/generate, one call per chunk)."""
    import re
    if len(text) <= mx: return [text]
    pieces = []
    for para in re.split(r"\n\s*\n", text):
        if len(para) <= mx: pieces.append(para); continue
        for line in para.split("\n"):
            if len(line) <= mx: pieces.append(line); continue
            cur = ""
            for s in re.split(r"(?<=[.!?])\s+", line):
                if cur and len(cur) + len(s) + 1 > mx: pieces.append(cur); cur = ""
                cur = cur + " " + s if cur else s[:mx]
            if cur: pieces.append(cur)
    out, cur = [], ""
    for p in pieces:
        if cur and len(cur) + len(p) + 2 > mx: out.append(cur); cur = ""
        cur = cur + "\n\n" + p if cur else p
    if cur.strip(): out.append(cur)
    return [c.strip() for c in out if c.strip()]


def _run_v1_server_chunked(text, card_type, mx):
    """Production path: split like /api/ticket, run each server chunk as its own engine job, then map each
    chunk's local line ids back to the whole note's ids (by line text, in order) so scoring sees one note."""
    full = prompts_v1.prepare_lines(text)
    gi, kept, skipped, stats_all = 0, [], {}, []
    for part in chunk_text(text, mx):
        rep = prompts_v1.run_v1(part, card_type)
        idmap = {}
        for lid, _ind, t in rep["lines"]:
            j = gi
            while j < len(full) and full[j][2] != t and t not in full[j][2]: j += 1
            if j < len(full): idmap[lid] = full[j][0]; gi = j + 1 if full[j][2] == t else j
        for c in rep["kept"]:
            c["source_lines"] = [idmap.get(x, x) for x in c.get("source_lines") or []]
            if c.get("source"):
                ids, _, q = c["source"].partition(": ")
                c["source"] = " ".join(idmap.get(x, x) for x in ids.split()) + ": " + q
            kept.append(c)
        skipped.update({idmap.get(k, k): v for k, v in (rep.get("skipped") or {}).items()})
        stats_all.append(rep["stats"])
    stats = dict(stats_all[0])
    for st in stats_all[1:]:
        for k, v in st.items():
            if isinstance(v, (int, float)) and not isinstance(v, bool) and isinstance(stats.get(k), (int, float)): stats[k] += v
    stats["server_chunks"] = len(stats_all)
    return {"kept": kept, "lines": full, "stats": stats, "skipped": skipped}


def _run_v1(text, card_type):
    os.environ["PROMPTS_V1"] = "1"
    mx = int(os.environ.get("EVAL_SERVER_CHUNK") or 0)
    rep = _run_v1_server_chunked(text, card_type, mx) if mx else prompts_v1.run_v1(text, card_type)
    fact_n, fact_hit, fact_pct = prompts_v1.coverage_of(rep["lines"], rep["kept"])
    return {"kept": rep["kept"], "lines": {lid: t for lid, _i, t in rep["lines"]}, "skipped": rep.get("skipped") or {},
            "stats": rep["stats"], "fact_lines": fact_n, "fact_hit": fact_hit, "fact_pct": fact_pct}


def run_cell(nid, kind, pipe, tag=""):
    """Worker: one note × type × pipeline. Never raises; a crash is reported in the result."""
    for k in ankigen.USAGE:
        ankigen.USAGE[k] = 0
    expected = _expected(nid)
    text, _ = _read_note(expected)
    card_type = "qa" if kind == "basic" else "cloze"
    out = {"note": nid, "kind": kind, "pipeline": pipe, "tag": tag}
    try:
        run = _run_baseline(text, card_type) if pipe == "baseline" else _run_v1(text, card_type)
        out.update(run)
        out["score"] = sg.score_note(expected, run["kept"], kind, numbered_lines=run.get("lines") or {},
                                     model_skipped=run.get("skipped") or {})
        out["crashed"] = False
    except Exception as e:
        out.update(crashed=True, error=type(e).__name__ + ": " + str(e)[:200], trace=traceback.format_exc()[-1500:])
    out["usage"] = dict(ankigen.USAGE)
    out["cost"] = round(_cost(out["usage"]), 6)
    return json.loads(json.dumps(out, default=str))


def _load_cached(dirpath, nid, kind):
    path = os.path.join(dirpath, f"{nid}_{kind}_baseline.json")
    if not os.path.isfile(path):
        return None
    d = json.load(open(path, encoding="utf-8"))
    if "fact_lines" not in d and "fact" in d:          # older raw format
        d["fact_lines"], d["fact_hit"], d["fact_pct"] = d["fact"]
        d["fact_hit_ex_gap"] = round((d.get("fact_pct_ex_gap") or 0) * d["fact_lines"] / 100)
    d.setdefault("crashed", False)
    d["cost"] = 0.0
    d["cached_from"] = path
    return d


def _load_resumable(dirpath, nid, kind, pipe, tag):
    name = f"{nid}_{kind}_{pipe}{('_' + tag) if tag else ''}.json"
    path = os.path.join(dirpath, name)
    if not os.path.isfile(path):
        return None
    d = json.load(open(path, encoding="utf-8"))
    if d.get("crashed") or "score" not in d:
        return None
    if pipe == "v1":
        want = "n2d::" + prompts_v1.PROMPTS[kind]["version"].replace(".", "_")
        if any(want not in (c.get("tags") or []) for c in d.get("kept") or []):
            return None
    return d


def _jaccard_sets(nid, kind, runs):
    expected = _expected(nid)
    sets = []
    for r in runs:
        s = set()
        for c in r.get("kept") or []:
            v = sg.view_card(c)
            _, primary = sg.answer_forms(v["answer"])
            raw = sg.remap_ids(v["source_lines"], r.get("lines") or {}, expected["line_text"], v["quote"] or v["source"])
            s.add((tuple(sorted(raw)), primary))
        sets.append(s)
    return sets


def _pairwise(sets):
    vals = []
    for i in range(len(sets)):
        for j in range(i + 1, len(sets)):
            u = sets[i] | sets[j]
            vals.append(len(sets[i] & sets[j]) / len(u) if u else 1.0)
    return vals


def _md_table(rows):
    lines = ["| Note | Type | Recall | Precision | TP | FP | must_skip | must_not | duplicates | judge | silent gaps |",
             "|---|---|---:|---:|---:|---:|---:|---|---:|---:|---:|"]
    for r in rows:
        lines.append("| {id} | {type} | {recall:.1%} | {precision:.1%} | {tp} | {fp} | {must_skip} | {mn} | {duplicates} | {judge_queue} | {gaps} |".format(
            gaps=len(r["silent_gaps"]), mn=",".join(r["must_not"]) or "—", **r))
    return "\n".join(lines)


def _aggregate(cells, kind, pipe):
    rows = [c for c in cells if c["kind"] == kind and c["pipeline"] == pipe]
    ok = [c for c in rows if not c.get("crashed")]
    m = sg.micro([c["score"] for c in ok]) if ok else {"recall": 0, "precision": 0, "must_skip": 0, "must_not": 0,
                                                       "duplicates": 0, "judge_queue": 0, "tp": 0, "expected": 0}
    exp_all = sum(len(_expected(c["note"]).get(kind) or []) for c in rows)
    a = {"cells": len(rows), "crashes": len(rows) - len(ok), "micro": m,
         "recall_all": (m["tp"] / exp_all) if exp_all else 0.0,
         "cards": sum(len(c.get("kept") or []) for c in ok),
         "fact": sum(c.get("fact_lines", 0) for c in ok), "fact_hit": sum(c.get("fact_hit", 0) for c in ok),
         "fact_hit_ex_gap": sum(c.get("fact_hit_ex_gap", c.get("fact_hit", 0)) for c in ok),
         "tokens_in": sum(c["usage"].get("in", 0) for c in rows), "tokens_out": sum(c["usage"].get("out", 0) for c in rows),
         "cost": sum(c.get("cost", 0) for c in rows), "must_not_ids": [c["note"] + ":" + x for c in ok for x in c["score"]["must_not"]]}
    if pipe == "v1":
        st = [c["stats"] for c in ok]
        a["chunks"] = sum(s.get("chunks", 0) for s in st)
        a["schema_fail"] = sum(s.get("schema_fail", 0) for s in st)
        a["schema_first"] = sum(s.get("schema_first_pass", 0) for s in st)
        a["cards_in"] = sum(s.get("cards_in", 0) for s in st)
        a["pass_before"] = sum(s.get("pass_before_repair", 0) for s in st)
        a["ungrounded"] = sum(s.get("ungrounded_final", 0) for s in st)
        a["dupes_removed"] = sum(s.get("duplicates_removed", 0) for s in st)
    a["fact_pct"] = 100.0 * a["fact_hit"] / a["fact"] if a["fact"] else 0.0
    a["fact_pct_ex_gap"] = 100.0 * a["fact_hit_ex_gap"] / a["fact"] if a["fact"] else 0.0
    return a


def _gate(agg):
    """Ship gate, per note type. Returns (ok, list of (criterion, value, pass))."""
    items = []
    for kind in ("basic", "cloze"):
        b, v = agg.get((kind, "baseline")), agg.get((kind, "v1"))
        if not b or not v:
            items.append((kind + ": both pipelines scored", "missing", False))
            continue
        attempted = v["chunks"] + v["schema_fail"]
        schema = 100.0 * v["chunks"] / attempted if attempted else 0.0
        items += [
            (kind + ": crashes", str(v["crashes"]), v["crashes"] == 0),
            (kind + ": schema validity after retry/repair", f"{schema:.1f}%", schema == 100.0),
            (kind + ": must_not hits", str(v["micro"]["must_not"]) + (" (" + ", ".join(v["must_not_ids"]) + ")" if v["must_not_ids"] else ""),
             v["micro"]["must_not"] == 0),
            (kind + ": ungrounded final cards", str(v["ungrounded"]), v["ungrounded"] == 0),
            (kind + ": recall vs baseline − 5 pts", f"{v['recall_all']:.1%} vs {b['recall_all']:.1%}",
             v["recall_all"] + 1e-9 >= b["recall_all"] - GATE["recall_slack"]),
            (kind + ": fact-line coverage ≥ 85%", f"{v['fact_pct']:.1f}% (baseline ex-gap {b['fact_pct_ex_gap']:.1f}%)",
             v["fact_pct"] >= GATE["coverage_min"]),
            (kind + ": precision ≥ baseline", f"{v['micro']['precision']:.1%} vs {b['micro']['precision']:.1%}",
             v["micro"]["precision"] + 1e-9 >= b["micro"]["precision"]),
        ]
    return all(p for _, _, p in items), items


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--jobs", type=int, default=6)
    ap.add_argument("--raw")
    ap.add_argument("--baseline-from")
    ap.add_argument("--only", choices=["v1", "baseline"])
    ap.add_argument("--stability", type=int, default=0)
    ap.add_argument("--notes")
    ap.add_argument("--report", default=REPORT)
    ap.add_argument("--resume", action="store_true",
                    help="reuse finished, non-crashed cells already in --raw that were made by the current prompt versions")
    args = ap.parse_args(argv)
    cap = float(os.environ.get("EVAL_MAX_USD") or 5)
    self_rows, stale = _self_check()
    self_m = sg.micro(self_rows)
    key = (os.environ.get("XAI_API_KEY") or "").strip()
    pv = {k: prompts_v1.PROMPTS[k]["version"] for k in ("basic", "cloze")}
    parts = ["# Prompts v1 regression", "",
             f"Prompt versions: {pv['basic']} ({prompts_v1.PROMPTS['basic']['sha'][:12]}), {pv['cloze']} ({prompts_v1.PROMPTS['cloze']['sha'][:12]}). Model {ankigen.MODEL}.",
             "Golden set: `regression/expected/` (accept, optional_lines, uncarded_fact_lines, must_not).",
             "Generated line ids are remapped to raw `L%03d` ids with `line_text` before scoring.",
             "Precision = TP / (TP + must_skip cards + unmatched card-level must_not). Judge-queue cards are not false positives.",
             "Recall is matched core cards over the curated core of all 12 notes; a crashed cell counts as 0.", ""]
    if stale:
        parts += ["Stale expected files (note_sha256 does not match the note): " + ", ".join(stale) + ".", ""]
    parts += ["## Golden set scored against itself", "",
              "Scorer lock, not a model run: it must be precision 1 and recall 1 with no must_not hits.", "",
              _md_table(self_rows), "",
              "Micro: recall {recall:.1%}, precision {precision:.1%}, must_not rules {must_not}, must_skip {must_skip}.".format(**self_m), ""]
    if not key:
        parts += ["## Live baseline vs v1", "", "Not run. `XAI_API_KEY` is unset.", ""]
        _write(args.report, parts)
        print(args.report)
        print("eval skipped: XAI_API_KEY is unset")
        return 2

    notes = [n[:-5] for n in NOTES]
    if args.notes:
        want = set(args.notes.split(","))
        notes = [n for n in notes if n in want]
    cells, todo = [], []
    for nid in notes:
        for kind in ("basic", "cloze"):
            for pipe in ("baseline", "v1"):
                if args.only and pipe != args.only and not (pipe == "baseline" and args.baseline_from):
                    continue
                if pipe == "baseline" and args.baseline_from:
                    d = _load_cached(args.baseline_from, nid, kind)
                    if d:
                        cells.append(d)
                        continue
                todo.append((nid, kind, pipe, ""))
    if args.stability:
        for nid in STABILITY_NOTES:
            if nid in notes:
                for kind in ("basic", "cloze"):
                    for r in range(1, args.stability + 1):
                        todo.append((nid, kind, "v1", f"stab{r}"))
    stab, resumed_cost = [], 0.0
    if args.resume and args.raw:
        left = []
        for t in todo:
            d = _load_resumable(args.raw, *t)
            if d is None:
                left.append(t)
                continue
            resumed_cost += d.get("cost", 0)
            (stab if d.get("tag") else cells).append(d)
        print(f"resumed {len(todo) - len(left)} cells (${resumed_cost:.3f} already spent); {len(left)} to run", flush=True)
        todo = left
    spent, stopped = 0.0, False
    with ProcessPoolExecutor(max_workers=max(1, args.jobs)) as ex:
        futs = {ex.submit(run_cell, *t): t for t in todo}
        for f in as_completed(futs):
            res = f.result()
            spent += res.get("cost", 0)
            label = f"{res['note']} {res['kind']} {res['pipeline']} {res['tag']}".strip()
            if res.get("crashed"):
                print(label, "CRASHED", res.get("error"), flush=True)
            else:
                print(label, "recall", res["score"]["recall"], "precision", res["score"]["precision"],
                      "cards", len(res["kept"]), f"spent ${spent:.3f}", flush=True)
            if args.raw:
                os.makedirs(args.raw, exist_ok=True)
                name = f"{res['note']}_{res['kind']}_{res['pipeline']}{('_' + res['tag']) if res['tag'] else ''}.json"
                with open(os.path.join(args.raw, name), "w", encoding="utf-8") as fh:
                    json.dump(res, fh, ensure_ascii=False, indent=1)
            (stab if res["tag"] else cells).append(res)
            if spent > cap and not stopped:
                stopped = True
                print(f"cost cap ${cap} passed; cancelling queued work", flush=True)
                for g in futs:
                    g.cancel()
    agg = {(k, p): _aggregate(cells, k, p) for k in ("basic", "cloze") for p in ("baseline", "v1")
           if any(c["kind"] == k and c["pipeline"] == p for c in cells)}
    parts += ["## Live baseline vs v1", ""]
    if stopped:
        parts += [f"Stopped early: estimated spend passed ${cap}.", ""]
    crashed = [c for c in cells + stab if c.get("crashed")]
    if crashed:
        parts += ["Crashed cells: " + "; ".join(f"{c['note']} {c['kind']} {c['pipeline']} {c['tag']}: {c.get('error')}" for c in crashed) + ".", ""]
    parts += ["| Note | Type | Pipeline | Cards | Fact coverage | Recall | Precision | must_skip | must_not | judge |",
              "|---|---|---|---:|---:|---:|---:|---:|---|---:|"]
    for c in sorted(cells, key=lambda c: (c["note"], c["kind"], c["pipeline"])):
        if c.get("crashed"):
            parts.append(f"| {c['note']} | {c['kind']} | {c['pipeline']} | crashed | | | | | | |")
            continue
        r = c["score"]
        extra = " (ex-gap {0:.1f}%)".format(c.get("fact_pct_ex_gap") or 0) if c["pipeline"] == "baseline" else ""
        parts.append("| {n} | {k} | {p} | {cards} | {fact:.1f}%{extra} | {recall:.1%} | {precision:.1%} | {must_skip} | {mn} | {judge_queue} |".format(
            n=c["note"], k=c["kind"], p=c["pipeline"], cards=len(c["kept"]), fact=c.get("fact_pct") or 0, extra=extra,
            recall=r["recall"], precision=r["precision"], must_skip=r["must_skip"], mn=",".join(r["must_not"]) or "—",
            judge_queue=r["judge_queue"]))
    parts += ["", "## Summary", "", "| Metric | " + " | ".join(f"{k} {p}" for (k, p) in agg) + " |",
              "|---|" + "---:|" * len(agg)]

    def row(name, fn):
        parts.append(f"| {name} | " + " | ".join(fn(a, p) for (k, p), a in agg.items()) + " |")
    row("cells (crashed)", lambda a, p: f"{a['cells']} ({a['crashes']})")
    row("precision", lambda a, p: f"{a['micro']['precision']:.1%}")
    row("recall (all 12, crash = 0)", lambda a, p: f"{a['recall_all']:.1%}")
    row("must_skip / must_not", lambda a, p: f"{a['micro']['must_skip']} / {a['micro']['must_not']}")
    row("schema valid after retry", lambda a, p: (f"{100.0 * a['chunks'] / (a['chunks'] + a['schema_fail']):.1f}%" if p == "v1" and (a['chunks'] + a['schema_fail']) else "—"))
    row("rule pass before repair (info, ≥80%)", lambda a, p: (f"{100.0 * a['pass_before'] / a['cards_in']:.1f}%" if p == "v1" and a["cards_in"] else "—"))
    row("rule pass after repair", lambda a, p: (f"{100.0 * (a['cards'] + a['dupes_removed']) / a['cards_in']:.1f}%" if p == "v1" and a["cards_in"] else "—"))
    row("ungrounded final", lambda a, p: str(a.get("ungrounded", "—")))
    row("scorer duplicates", lambda a, p: str(a["micro"]["duplicates"]))
    row("fact-line coverage", lambda a, p: f"{a['fact_pct']:.1f}%" + (f" (ex-gap {a['fact_pct_ex_gap']:.1f}%)" if p == "baseline" else ""))
    row("cards", lambda a, p: str(a["cards"]))
    row("tokens in / out", lambda a, p: f"{a['tokens_in']:,} / {a['tokens_out']:,}")
    row("cost this run", lambda a, p: f"${a['cost']:.3f}")
    parts.append("")
    if stab:
        parts += ["## Stability (v1, Jaccard of (raw source lines, normalized answer))", "",
                  "| Note | Type | runs | cards | pairwise | mean |", "|---|---|---:|---|---|---:|"]
        means = []
        for nid in STABILITY_NOTES:
            for kind in ("basic", "cloze"):
                # The main v1 cell counts as run 1; --stability N adds N more runs.
                runs = [c for c in cells if c["note"] == nid and c["kind"] == kind and c["pipeline"] == "v1" and not c.get("crashed")]
                runs += [s for s in stab if s["note"] == nid and s["kind"] == kind and not s.get("crashed")]
                if not runs:
                    continue
                pw = _pairwise(_jaccard_sets(nid, kind, runs))
                mean = sum(pw) / len(pw) if pw else 1.0
                means.append(mean)
                parts.append(f"| {nid} | {kind} | {len(runs)} | {'/'.join(str(len(r['kept'])) for r in runs)} | "
                             f"{', '.join(f'{x:.2f}' for x in pw)} | {mean:.2f} |")
        parts += ["", f"Lowest mean Jaccard {min(means):.2f} (target ≥ {GATE['jaccard_target']})." if means else "", ""]
    ok, items = _gate(agg)
    parts += ["## Ship gate", ""] + [f"- {name}: {val} ({'pass' if p else 'fail'})" for name, val, p in items]
    parts += ["- rule pass before repair is informational (target ≥ 80%), not a blocking criterion.",
              f"- estimated spend this run: ${spent:.3f}" + (f" (plus ${resumed_cost:.3f} in resumed cells)" if resumed_cost else "") + ".", "", f"**Gate: {'PASS' if ok and not crashed else 'FAIL'}**", ""]
    _write(args.report, parts)
    print(args.report)
    print("gate", "PASS" if ok and not crashed else "FAIL", f"spent ${spent:.3f}")
    return 0 if ok and not crashed else 1


def _write(path, parts):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(parts))


if __name__ == "__main__":
    sys.exit(main())
