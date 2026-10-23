# Prompts v1 regression

Golden set: `regression/expected/` (accept, optional_lines, uncarded_fact_lines, must_not).
Generated line ids are remapped to raw `L%03d` ids with `line_text` before scoring.
Precision = TP / (TP + must_skip cards + unmatched card-level must_not). Judge-queue cards are not false positives.
Recall is matched core cards over the curated core. One run per cell; 3-run Jaccard is not computed.

## Golden set scored against itself

This is the scorer lock, not a model run. It must be precision 1 and recall 1 with no must_not hits. Silent gaps here are fact lines the curated cards do not cite.

| Note | Type | Recall | Precision | TP | FP | must_skip | must_not | duplicates | judge | silent gaps |
|---|---|---:|---:|---:|---:|---:|---|---:|---:|---:|
| G01 | basic | 100.0% | 100.0% | 20 | 0 | 0 | — | 0 | 0 | 15 |
| G01 | cloze | 100.0% | 100.0% | 20 | 0 | 0 | — | 0 | 0 | 16 |
| G02 | basic | 100.0% | 100.0% | 20 | 0 | 0 | — | 0 | 0 | 9 |
| G02 | cloze | 100.0% | 100.0% | 20 | 0 | 0 | — | 0 | 0 | 9 |
| G03 | basic | 100.0% | 100.0% | 20 | 0 | 0 | — | 0 | 0 | 27 |
| G03 | cloze | 100.0% | 100.0% | 20 | 0 | 0 | — | 0 | 0 | 28 |
| G04 | basic | 100.0% | 100.0% | 19 | 0 | 0 | — | 0 | 0 | 0 |
| G04 | cloze | 100.0% | 100.0% | 18 | 0 | 0 | — | 0 | 0 | 0 |
| G05 | basic | 100.0% | 100.0% | 20 | 0 | 0 | — | 0 | 0 | 0 |
| G05 | cloze | 100.0% | 100.0% | 20 | 0 | 0 | — | 0 | 0 | 0 |
| G06 | basic | 100.0% | 100.0% | 19 | 0 | 0 | — | 0 | 0 | 0 |
| G06 | cloze | 100.0% | 100.0% | 18 | 0 | 0 | — | 0 | 0 | 0 |
| G07 | basic | 100.0% | 100.0% | 7 | 0 | 0 | — | 0 | 0 | 0 |
| G07 | cloze | 100.0% | 100.0% | 7 | 0 | 0 | — | 0 | 0 | 0 |
| G08 | basic | 100.0% | 100.0% | 10 | 0 | 0 | — | 0 | 0 | 0 |
| G08 | cloze | 100.0% | 100.0% | 9 | 0 | 0 | — | 0 | 0 | 0 |
| G09 | basic | 100.0% | 100.0% | 4 | 0 | 0 | — | 0 | 0 | 0 |
| G09 | cloze | 100.0% | 100.0% | 4 | 0 | 0 | — | 0 | 0 | 0 |
| G10 | basic | 100.0% | 100.0% | 19 | 0 | 0 | — | 0 | 0 | 0 |
| G10 | cloze | 100.0% | 100.0% | 18 | 0 | 0 | — | 0 | 0 | 1 |
| G11 | basic | 100.0% | 100.0% | 19 | 0 | 0 | — | 0 | 0 | 8 |
| G11 | cloze | 100.0% | 100.0% | 19 | 0 | 0 | — | 0 | 0 | 7 |
| G12 | basic | 100.0% | 100.0% | 20 | 0 | 0 | — | 0 | 0 | 54 |
| G12 | cloze | 100.0% | 100.0% | 20 | 0 | 0 | — | 0 | 0 | 50 |

Micro: recall 100.0%, precision 100.0%, must_not rules 0, must_skip 0.

## Live baseline vs v1

Not run. `XAI_API_KEY` is unset, so no baseline or v1 numbers were produced.
Set the key and run `npm run eval:prompts`. Exit code 2.
