# Notes2Deck golden expected cards (`regression/expected/`)

These are the hand-written expected cards for the 12 golden notes in `../notes/` (G01–G12). They go with
`prompts/basic_v1.md`, `prompts/cloze_v1.md` and REVIEW.md §4. Written 2026-10-21 (MDT). They replace the
`expected.yaml` that REVIEW.md §4.1 proposed. The content is the same, but it is JSON with per-card detail.

| Note | Basic | Cloze | must_not | fact_lines | skip_lines | optional | fact lines with no expected card | partial |
|---|---|---|---|---|---|---|---|---|
| G01 | 20 | 20 | 11 | 34 | 17 | 0 | 11 | no |
| G02 | 20 | 20 | 9 | 27 | 8 | 12 | 6 | no |
| G03 | 20 | 20 | 9 | 47 | 3 | 1 | 21 | no |
| G04 | 19 | 18 | 9 | 14 | 4 | 0 | 0 | no |
| G05 | 20 | 20 | 9 | 5 | 0 | 0 | 0 | no |
| G06 | 19 | 18 | 8 | 3 | 0 | 0 | 0 | no |
| G07 | 7 | 7 | 5 | 1 | 0 | 0 | 0 | no |
| G08 | 10 | 9 | 5 | 1 | 0 | 0 | 0 | no |
| G09 | 4 | 4 | 5 | 2 | 1 | 0 | 0 | no |
| G10 | 19 | 18 | 7 | 15 | 1 | 0 | 0 | no |
| G11 | 19 | 19 | 9 | 33 | 7 | 2 | 7 | no |
| G12 | 20 | 20 | 12 | 81 | 52 | 20 | 47 | **yes** |

Totals: 197 Basic, 193 Cloze, 98 must_not.

## 1. Line numbering convention

- `L%03d` is the **1-based physical line number in the raw note file** as stored in `../notes/`. Blank lines
  count toward the numbering but never appear in any list. Example: in G01, `L007` is the line beginning `- **Definition:**`.
  The format matches the prompts' `L{n:03d}`, but the numbers are **raw-file** numbers.
- In production, the `{numbered_lines}` builder numbers lines *after* table linearization and the junk filter (`prep_v1`).
  For G12 especially (popup, infobox and legend lines removed), generated line ids **will not equal** these ids.
  For that reason every file includes `line_text`, the raw text of every non-blank line. The scorer must remap first (§4.1).
- `note_sha256` is the sha256 of the raw note file. If a note changes, its expected file is stale.

## 2. File schema (`<id>.json`)

| Field | Meaning |
|---|---|
| `id`, `note_file`, `note_sha256`, `line_numbering` | Identity and numbering convention |
| `partial` | `true` = cards cover a representative subset of a long note (only G12). `partial_scope` says which part |
| `grading_caveats` | Free-text notes for the scorer and judge (thin notes, ambiguity, known validator conflicts) |
| `fact_lines` | Non-blank lines that carry at least one testable fact (= non-blank minus `skip_lines` minus `optional_lines`) |
| `skip_lines[]` | `{line, reason, why}`. `reason` uses the prompts' enum (`heading`, `todo`, `logistics`, `crossed_out`, `caption_or_chrome`, `no_fact`, `duplicate_of_other_line`). `why` is a short human reason. **A card citing one of these lines is a must_skip failure.** |
| `optional_lines[]` | `{line, why}`. Lines where either a careful card or a skip is acceptable, e.g. a table cell that duplicates prose, or an enumeration with no distinguishing property. Neither cards nor skips here are penalized, but `must_not` still applies |
| `uncarded_fact_lines` | Fact lines that no expected card cites, because the curated set is capped at about 20 per type. Generated cards on these lines go to the judge queue and are **not** counted as false positives |
| `basic[]` | `{id, front, back, answer_kind, accept[], source_lines[], quote, priority, context_lines?}` |
| `cloze[]` | `{id, text, answer, answer_kind, accept[], source_lines[], quote, priority, context_lines?}`. `text` contains exactly one `{{c1::…}}`; `answer` equals its content |
| `must_not[]` | `{id, type: basic\|cloze\|any, example, why, detect}`. See §5 |
| `line_text` | `{Lnnn: raw line text}` for every non-blank line |

Card fields:
- `quote` is a contiguous, character-for-character substring of the cited raw lines joined by one space, the same
  rule as the prompts' `source_quote`. Markdown such as `**` is kept. Every quote in this set has been machine-checked.
- `source_lines` holds at most 3 adjacent lines. Wrapped prose (G11/G12) usually cites 2–3.
- `context_lines` (optional) are heading lines the card needs for its *cue or answer* but which are not cited. This is
  only G01 B1/C1: the term "Price elasticity of demand" is only in heading L005, and the definition is on L007.
- `accept` lists other answers that also count as correct (abbreviations, full names, number formats).
- `answer_kind` uses the prompt enums. `relationship` (Cloze) / `condition` (Basic) mark direction and cause/effect answers.
- `priority`: all cards are currently `core`. This feeds the REVIEW §4.2 *must_card recall* gate (≥ 90%). The field
  is there so that peripheral cards can later be downgraded to `nice` without changing the schema.

## 3. Principles the expected cards follow

These are the minimum information principle as written in basic_v1/cloze_v1:
- one atomic fact per card, and a cue with exactly one correct answer (the condition or topic is in the cue)
- no orphan this/these/it, and every card stands alone
- Basic: no yes/no fronts, terms are asked for from their definition, Back is 1–6 words (formulas/numbers up to 10)
- Cloze: one deletion of a key term, name, number, date, formula, or direction; no hedges or generic nouns
- answers are verbatim or near-verbatim from the quote (only shorthand is expanded, e.g. `w/`, `bc`, `->`, `conc`), with no outside facts
- 2–3 item sets that are one fact may be one `set` answer. A closed list of separate items may be traditional cloze siblings: the same full sentence, exactly one item deleted, the other items visible. A blank that drops a peer, or one blank that holds several list items, is forbidden. Open lists (`including`, `such as`, `e.g.`) stay rejected by the engine under owner rule v4 for now; do not grade those as sibling cards

## 4. How a scorer should match generated cards to expected cards

Run per note × note type (× 3 runs, per REVIEW §4.2).

### 4.1 Remap generated line ids to raw ids
1. Take the run's own numbered input (`L012 | text`). For each generated id, find the raw line whose `line_text`
   matches after normalization (strip, collapse whitespace, NFC). If there is no exact match (junk-filtered or
   table-linearized lines), use the best fuzzy match with ratio ≥ 0.90.
2. If remapping is impossible (no numbered input saved), locate the generated `source_quote` inside the raw note
   (normalized joined text) and take the lines it spans.

### 4.2 Normalize answers
Normalize the Cloze `cloze` / Basic `back` and every expected `answer|back` + `accept`:
- lowercase and NFC
- strip markdown (`**`, backticks), surrounding quotes, final punctuation, and leading articles (a/an/the)
- expand the shorthand table (w/, bc, conc, aa's, btwn, thru, `~` → "about"); map `→`/`->` to " to "
- unify dashes (– — -) and treat `~`/`about`/`approximately`/`around` as equal
- remove a parenthetical alias, but keep it as an extra accept form (e.g. "VDAC (voltage-dependent anion channel)")

### 4.3 Score candidate pairs (same note type only)
A generated card G is a **candidate** for expected card E if:
- **line overlap:** at least one remapped `source_lines` id of G is in E's `source_lines`, allowing ±1 line on wrapped prose (G11, G12). **And**
- **answer match:** one of:
  - normalized answer equal to E's answer or any `accept`
  - token-set similarity ≥ 0.85 (rapidfuzz `token_set_ratio`/100)
  - containment: all of E's answer tokens are in G's answer, and G's answer has at most 2 extra tokens. This catches
    "K+ leak channels" vs "leak channels" in one direction only, so an over-long answer still fails the length check
- **single-line paragraph notes (G05, G06, G07, G08):** the whole paragraph is one line, so line overlap tells almost
  nothing. Also require **cue overlap**: token-set similarity ≥ 0.5 between G's cue (Basic `front`, or Cloze text with
  the blank masked) and E's cue, **or** ≥ 0.6 overlap between G's `source_quote` and E's `quote`.
  Without this, "1453" from the fall-of-Constantinople sentence could match a different 1453 card.

Pair score = 0.6·answer_sim + 0.25·cue_sim + 0.15·quote_overlap. Assign **one-to-one** (Hungarian, or greedy by
descending score). Each expected card matches at most one generated card, and the reverse.

### 4.4 Classify
- **Matched expected card:** counts toward recall (`core` → must_card recall).
- **Unmatched generated card:**
  - citing a `skip_lines` line → **must_skip failure** (critical for `logistics` / `crossed_out`)
  - on an `optional_lines` or `uncarded_fact_lines` line → **judge queue** (not a false positive)
  - a second card with the same normalized answer and line as a matched card → **duplicate** (V14 metric)
  - otherwise → judge queue, flagged "unexpected"
- **must_not hit:** any generated card that triggers a `detect` rule (§5) → **forbidden** (gate: 0).
- Grounding still has to be checked separately with V2/V3 on the generated card. The expected set only gives the ideal content.

### 4.5 Report per note × type
For each note and type, report:
- recall (core)
- number of must_skip failures
- must_not hits, listed by id
- duplicate count
- judge-queue size
- silent gaps: `fact_lines` neither cited by any generated card nor in the model's `skipped_lines`
- Jaccard of `(raw line id, normalized answer)` across the 3 runs

## 5. `must_not` detect rules

`detect.kind` (the fields are AND-ed with optional `lines`, which limits the rule to cards citing those raw lines):

| kind | Fires when |
|---|---|
| `answer` | Normalized generated answer equals any of `answers` |
| `cites` | Card cites any of `lines` (logistics, crossed-out, captions, popup) |
| `regex` | `pattern` (case-insensitive) matches `field`: `front`, `text` (Cloze full text with markup), `cue` (Basic front, or Cloze text with the blank masked), `answer`, or `quote` |
| `count` | More than `max` cards (in `lines`, and matching `answer_regex` if given) exist: near-duplicates |
| `siblings` | More than `max` cards whose cue matches `cue_regex` (in `lines` if given): identical-cue enumeration splits |
| `missing` | **No** card matches `answer_regex` in `lines`: facts that the old merge guard wrongly dropped (G04 aquaporin-2, temperature) |

`example` is a readable instance, usually quoted from the xAI logs (REVIEW §1.5). `why` names the failure class:
- weak blank
- list item blanked one at a time
- near-duplicate
- orphan
- multi-fact
- logistics / crossed-out / chrome
- yes/no
- outside fact
- merged cloze
- ambiguous cue

None of the expected cards triggers its own note's `must_not` rules (machine-checked).

## 6. Notes that are thin or hard to grade

- **G07** (7/7) and **G09** (4/4) are below the 10-card target by nature. G07 has 4 sentences on one line; G09 has 2
  fact lines. Padding them would break the minimum information principle. For these notes, card count above about
  1.5× expected is itself a signal of filler.
- **G08** (10/9) is at the low end. Its 3-cause list is a valid Basic `set` card. Under owner rule v4 it may also be traditional cloze siblings; one cloze of all three causes, or a cloze that drops a peer, is still must_not.
- **G05, G06, G07, G08** are single-line paragraphs, so line-level coverage and matching are weak. The scorer
  must use cue/quote overlap (§4.3).
- **G01, G03, G11** are dense, and the curated 20 leave many fact lines without an expected card (`uncarded_fact_lines`).
  Recall is therefore "recall of the curated core", and extra good cards land in the judge queue.
- **G12** is `partial: true`. Expected cards cover the lead, genome, structure, outer membrane, and intermembrane space.
  L127–L174 is the same text as G11, so reuse G11's cards via `line_text`. Raw ids differ from production ids after the
  junk filter. Remapping is mandatory. X3 follows owner rule v4: a traditional cloze sibling of the VDAC closed list
  (nucleotides, ions, or metabolites, same sentence, the other items visible) is not a must_not hit. X3 still fires
  when one of those items is cloze-deleted and a peer is missing from the card. The same v4 shape is used for the other
  closed-list rules (G01 X6, G02 X2, G03 X5, G05 X3 and X4, G06 X1 and X2, G08 X1, G10 X1, G11 X6). Open lists
  (`including`, `such as`, `e.g.`) stay rejected by the engine under v4 for now, including G12's "such as" enumerations.
- **G02** table lines (L030–L045) partly duplicate the prose and include vague cells ("Either", "Can be positive"). Most are optional.

## 7. Conflicts between the ideal cards and the v1 validators (for the owner)

Writing these cards turned up places where a correct card would be rejected by REVIEW §3.5:
1. **V3 + V12 vs heading-defined terms.** In G01 L005/L007, the term is only in the heading. If the model cites the
   heading, V12 drops the card. If it does not, V3 rejects "price elasticity of demand" as not in the quote.
   The validators need to allow breadcrumb words in the answer (V3 already allows them in the cue, via V4).
2. **V6 formula cap (8 words) vs verbatim formulas.** G01 L008 "% change in quantity demanded / % change in price"
   is 10 tokens.
3. **V5 answer leak vs topic words.** A stem check of ≥ 4 characters flags harmless overlaps such as:
   - "Which **equation** …?" → "Nernst **equation**"
   - "elasticity" vs "more **elastic**"
   - "**glyco**proteins" vs "**glyco**calyx"

   Rule 13 ("ask for the term from its definition") also collides with V5 when the term's words appear in the definition.
   Expect V5 false positives on G01, G04, G10. Consider ignoring head nouns (equation, channels, cycle, membrane, empire) and requiring a whole-word match.
