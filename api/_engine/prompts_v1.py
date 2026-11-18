"""Locked card pipeline: basic_v1 and cloze_v1.

One versioned prompt per note type, strict JSON schema, line-id citations, and
validators V1–V15. Cloze markup is built here from separate fields. There is no
LLM merge, no gap fill, no c1…cN merge, and no json_object fallback.
"""
import hashlib, json, os, re, time, urllib.error, urllib.request
from difflib import SequenceMatcher

import ankigen

PREP_VERSION = "prep_v1"
MODEL = ankigen.MODEL
PARAMS = {"temperature": 0, "top_p": 1, "seed": 7, "max_tokens": 8000}
# Engine chunk budget in characters of *numbered* text ("L001 | " adds about 7 chars per line).
# 4500 lets one 3,500-char server chunk (lib/chunk.ts) fit in one engine chunk, so a server chunk
# no longer splits into a full chunk plus a small remainder that pays the whole system prompt again.
CHUNK_CHARS = 4500
# Cached prompt tokens are billed at $0.20/M instead of $1.25/M (grok-4.20 non-reasoning).
CACHED_PRICE = {"grok-4.20-0309-non-reasoning": 0.20, "grok-4.20-0309-reasoning": 0.20}
HERE = os.path.dirname(os.path.abspath(__file__))
PROMPT_DIR = os.path.join(HERE, "prompts")

BASIC_KINDS = {"term", "name", "number", "date", "formula", "condition", "set", "other"}
CLOZE_KINDS = {"term", "name", "number", "date", "formula", "relationship", "set", "other"}
SKIP_REASONS = {"heading", "todo", "logistics", "crossed_out", "caption_or_chrome", "no_fact", "duplicate_of_other_line"}
HEDGE = {"often", "usually", "easily", "slowly", "very", "somewhat", "slightly", "mostly", "generally", "typically"}
ANAPHORA = {"enzyme", "enzymes", "process", "processes", "fold", "folds", "finding", "findings", "result", "results",
            "structure", "structures", "component", "components", "part", "parts", "region", "regions", "compartment",
            "compartments", "feature", "features", "factor", "factors", "change", "changes", "effect", "effects",
            "item", "items", "thing", "things", "one", "ones", "example", "examples"}
VERBS = {"is", "are", "was", "were", "be", "been", "being", "include", "includes", "included", "have", "has", "had",
         "produce", "produces", "produced", "make", "makes", "contain", "contains", "show", "shows", "mean", "means",
         "refer", "refers", "cause", "causes", "lead", "leads", "allow", "allows", "require", "requires", "use", "uses",
         "do", "does", "did", "can", "could", "will", "would", "may", "might", "must", "seem", "seems", "create",
         "creates", "created", "give", "gives", "need", "needs", "help", "helps", "cross", "crosses", "move", "moves"}
YES_START = re.compile(r"(?i)^(is|are|do|does|did|can|could|was|were|has|have|will|should)\b|^true or false\b")
LOGISTICS_RE = re.compile(r"(?i)(\b(TODO|exam on|exam tip|memorize|WRONG|office hours|lecture \d+|more next week)\b|~~.+~~)")
# A tilde glued to a number (~7, ~10^8) is the source's approximation mark, not the shorthand for "about".
SHORTHAND_RE = re.compile(r"->|→|\bw/o\b|\bw/(?![A-Za-z])|\baa'?s\b|\bthru\b|\bbtwn\b|\bbc\b|\bconc\b|~(?!\d)", re.I)
BARE_UNIT = re.compile(r"(?i)^(nm|mv|mm|kg|g|mg|ml|percent|%|ions sec|per second|ions/sec)$")
LINE_ID = re.compile(r"^L[0-9]{3,5}$")
_SHORT = [
    (re.compile(r"\bw/o\b", re.I), "without"),
    (re.compile(r"\bw/(?![A-Za-z])", re.I), "with"),
    (re.compile(r"\baa'?s\b", re.I), "amino acids"),
    (re.compile(r"\bconc\b", re.I), "concentration"),
    (re.compile(r"\bbtwn\b", re.I), "between"),
    (re.compile(r"\bthru\b", re.I), "through"),
    (re.compile(r"\bbc\b", re.I), "because"),
    (re.compile(r"~"), "about"),
]


class PromptV1Error(RuntimeError):
    def __init__(self, msg, status=None, body=None, step=None):
        super().__init__(msg)
        self.xai_status = status
        self.xai_body = body
        self.xai_step = step


def enabled():
    """Explicit PROMPTS_V1 wins. Otherwise on for Vercel preview and production, off locally."""
    return ankigen.v1_enabled()


def _read(name):
    with open(os.path.join(PROMPT_DIR, name), encoding="utf-8") as f:
        return f.read()


def _manifest():
    with open(os.path.join(PROMPT_DIR, "manifest.json"), encoding="utf-8") as f:
        return json.load(f)


def _sha(system, user):
    return hashlib.sha256((system + user).encode("utf-8")).hexdigest()


def load_prompts():
    """Load the locked prompt files named in the manifest and refuse to run if a byte has drifted.

    manifest["versions"] maps a role (basic, cloze, basic_repair, …) to a version id such as
    "basic_v1.1"; the files are <version>.system.txt / <version>.user.txt / <version>.addon.txt."""
    man = _manifest()
    ver = man["versions"]
    packs, got = {}, {}
    for kind in ("basic", "cloze"):
        gen, rep, cov = ver[kind], ver[kind + "_repair"], ver[kind + "_cover"]
        system, user = _read(gen + ".system.txt"), _read(gen + ".user.txt")
        rsys = system + "\n\n" + _read(rep + ".addon.txt")
        ruser = _read(rep + ".user.txt")
        csys = system + "\n\n" + _read(cov + ".addon.txt")
        cuser = _read(cov + ".user.txt")
        got[gen], got[rep], got[cov] = _sha(system, user), _sha(rsys, ruser), _sha(csys, cuser)
        packs[kind] = {"system": system, "user": user, "repair_system": rsys, "repair_user": ruser,
                       "cover_system": csys, "cover_user": cuser,
                       # Same text as repair_system / cover_system (hashes unchanged), sent as two messages.
                       "repair_parts": (system, _read(rep + ".addon.txt")), "cover_parts": (system, _read(cov + ".addon.txt")),
                       "sha": got[gen], "repair_sha": got[rep], "cover_sha": got[cov],
                       "version": gen, "repair_version": rep, "cover_version": cov}
    for k, h in got.items():
        if h != man["prompts"].get(k):
            raise PromptV1Error(f"{k} prompt hash does not match the locked manifest")
    return packs


PROMPTS = load_prompts()


def _log(event, **kw):
    try:
        from _shared.common import log
        log(event, **kw)
    except Exception:
        print(json.dumps({"event": event, **{k: v for k, v in kw.items() if k != "level"}}), flush=True)


def norm_text(s):
    s = s or ""
    s = s.replace("**", "").replace("`", "").replace("__", "")
    s = s.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    s = s.replace("–", "-").replace("—", "-").replace("−", "-")
    return re.sub(r"\s+", " ", s).strip().lower()


def with_shorthand(s):
    s = s or ""
    for pat, rep in _SHORT:
        s = pat.sub(rep, s)
    return s


def _tokens(s):
    n = re.sub(r"[^a-z0-9 ]", " ", norm_text(with_shorthand(s)))
    return [w for w in n.split() if w]


def content_words(s):
    return [w for w in _tokens(s) if w not in ankigen.STOP and not w.isdigit()]


def stem(w):
    return w[:5]


def word_count(s):
    return len(re.findall(r"\S+", (s or "").strip()))


def numbers_in(s):
    return re.findall(r"\d+(?:\.\d+)?", s or "")


def is_heading(text):
    t = (text or "").strip()
    if re.match(r"^#{1,6}\s+\S", t) or t.startswith(("▶", "💡")): return True
    if re.search(r"(?i)<summary\b", t): return True
    body = re.sub(r"<[^>]+>", "", t).strip()
    if body.startswith(("-", "*", ">", "|")): return False
    if len(body.split()) <= 6 and not re.search(r"[=→:;,.\d]|->", body): return True
    # "Updated Terminology (AHA 2024)": a short Title Case label with a source/date tag in parentheses.
    core = re.sub(r"\s*\([^()]{1,30}\)\s*$", "", body)
    words = core.split()
    if core != body and 1 <= len(words) <= 5 and not re.search(r"[=→:;,.\d]|->", core) \
            and all(w[:1].isupper() or w.lower() in ("of", "and", "the", "in", "for", "to", "a", "an", "on") for w in words):
        return True
    return False


def is_meta(text):
    t = (text or "").strip()
    if not t: return True
    if ankigen.junk_line(t): return True
    if re.fullmatch(r"\s*</?(details|summary|div|span)[^>]*>\s*", t, re.I): return True
    if re.fullmatch(r"[-*_]{3,}", t): return True
    if re.match(r"(?i)^(extra from|notes from|random qs|callout)\b", re.sub(r"<[^>]+>", "", t).strip()): return True
    return False


def is_logistics(text):
    """Exam tips, TODOs, and crossed-out claims. A trailing 'don't memorize' aside does not
    erase a fact stated earlier on the same line."""
    raw = text or ""
    core = re.split(r"(?i)\s+[-–—]\s+prof said\b", raw)[0]
    core = re.sub(r"\([^)]*(?:memorize|don't need|do not need)[^)]*\)", " ", core, flags=re.I)
    return bool(LOGISTICS_RE.search(core))


def is_fact_bearing(text):
    if is_heading(text) or is_meta(text) or is_logistics(text): return False
    body = re.sub(r"<[^>]+>", "", text or "")
    body = re.sub(r"^[-*•]\s+", "", body.strip())
    return len(re.findall(r"[A-Za-z0-9]", body)) >= 8


def prepare_lines(text):
    """Document-stable L001… lines after the versioned prep (tables + junk filter)."""
    prepared = ankigen.clean_document(ankigen.linearize_tables(text or ""))
    out = []
    n = 0
    for raw in prepared.splitlines():
        if not raw.strip(): continue
        n += 1
        indent = raw[:len(raw) - len(raw.lstrip(" "))]
        out.append((f"L{n:03d}", indent, raw.strip()))
    return out


def _heading_level(text):
    m = re.match(r"^(#+)\s+\S", text.strip())
    return len(m.group(1)) if m else None


def chunk_lines(lines):
    """Split on line boundaries at CHUNK_CHARS of numbered text. Carry the heading breadcrumb."""
    chunks, stack, i = [], [], 0
    while i < len(lines):
        crumb = " > ".join(t for _, t in stack) or "none"
        buf, size = [], 0
        while i < len(lines):
            lid, indent, text = lines[i]
            formatted = f"{lid} | {indent}{text}"
            if buf and size + len(formatted) + 1 > CHUNK_CHARS: break
            # Prefer to start the next chunk at a heading once this one is most of the way full.
            if buf and _heading_level(text) and size >= CHUNK_CHARS * 0.6: break
            buf.append(lines[i])
            size += len(formatted) + 1
            lvl = _heading_level(text)
            if lvl:
                stack = [(lv, tx) for lv, tx in stack if lv < lvl]
                stack.append((lvl, text.strip()))
            i += 1
            if size >= CHUNK_CHARS: break
        if buf: chunks.append((crumb, buf))
    return chunks or [("none", [])]


def _safe(s, fallback, limit=160):
    s = re.sub(r"[\x00-\x1f]+", " ", s or "")
    s = s.replace("<<<", "").replace(">>>", "").replace("{", "").replace("}", "")
    s = re.sub(r"\s+", " ", s).strip()
    return (s or fallback)[:limit]


def document_title(lines):
    for _, _, text in lines:
        m = re.match(r"^#{1,6}\s+(.*)", text.strip())
        if m: return _safe(re.sub(r"[*_`]", "", m.group(1)), "notes")
    return "notes"


def fill_template(template, **kw):
    out = template
    keys = [k for k in kw if k != "numbered_lines"]
    if "numbered_lines" in kw: keys.append("numbered_lines")
    for k in keys:
        token = "{" + k + "}"
        idx = out.find(token)
        if idx < 0: raise PromptV1Error("prompt template is missing a placeholder")
        out = out[:idx] + str(kw[k]) + out[idx + len(token):]
    return out


def _schema(kind, repair=False):
    cloze = kind == "cloze"
    id_pat = (r"^C[0-9]{1,4}[a-e]?$" if repair else r"^C[0-9]{1,4}$") if cloze else (r"^B[0-9]{1,4}[a-e]?$" if repair else r"^B[0-9]{1,4}$")
    kinds = sorted(CLOZE_KINDS if cloze else BASIC_KINDS)
    if cloze:
        props = {
            "id": {"type": "string", "pattern": id_pat},
            "text_before": {"type": "string", "maxLength": 180},
            "cloze": {"type": "string", "minLength": 1, "maxLength": 60},
            "text_after": {"type": "string", "maxLength": 180},
            "answer_kind": {"type": "string", "enum": kinds},
            "source_lines": {"type": "array", "minItems": 1, "maxItems": 3, "items": {"type": "string", "pattern": r"^L[0-9]{3,5}$"}},
            "source_quote": {"type": "string", "minLength": 3, "maxLength": 400},
        }
        required = ["id", "text_before", "cloze", "text_after", "answer_kind", "source_lines", "source_quote"]
    else:
        props = {
            "id": {"type": "string", "pattern": id_pat},
            "front": {"type": "string", "minLength": 15, "maxLength": 160},
            "back": {"type": "string", "minLength": 1, "maxLength": 60},
            "answer_kind": {"type": "string", "enum": kinds},
            "source_lines": {"type": "array", "minItems": 1, "maxItems": 3, "items": {"type": "string", "pattern": r"^L[0-9]{3,5}$"}},
            "source_quote": {"type": "string", "minLength": 3, "maxLength": 400},
            "reverse_of": {"type": ["string", "null"]},
        }
        required = ["id", "front", "back", "answer_kind", "source_lines", "source_quote", "reverse_of"]
    return {
        "type": "object", "additionalProperties": False, "required": ["cards", "skipped_lines"],
        "properties": {
            "cards": {"type": "array", "items": {"type": "object", "additionalProperties": False, "required": required, "properties": props}},
            "skipped_lines": {"type": "array", "items": {
                "type": "object", "additionalProperties": False, "required": ["line", "reason"],
                "properties": {"line": {"type": "string", "pattern": r"^L[0-9]{3,5}$"}, "reason": {"type": "string", "enum": sorted(SKIP_REASONS)}},
            }},
        },
    }


def _message_text(msg):
    c = (msg or {}).get("content")
    if isinstance(c, str): return c
    if isinstance(c, list):
        return "".join((p.get("text") or "") if isinstance(p, dict) else str(p) for p in c)
    return ""


def cache_key(version):
    """Stable prompt-cache routing key. Every request that starts with the same system prompt
    (generate, repair and cover of one note type and prompt version) shares it, across jobs, so xAI
    routes them to a server that already holds that prefix. It carries no user data."""
    return "notes2deck-" + re.sub(r"[^A-Za-z0-9._-]", "_", version)


def _http(body, step, conv_id=None):
    key = os.environ.get("XAI_API_KEY") or ""
    if not key: raise PromptV1Error("XAI_API_KEY is required for prompts v1", step=step)
    data = json.dumps(body).encode("utf-8")
    headers = {"Authorization": "Bearer " + key, "Content-Type": "application/json"}
    if conv_id: headers["x-grok-conv-id"] = conv_id
    req = urllib.request.Request("https://api.x.ai/v1/chat/completions", data, headers)
    delays = (2, 4, 8)
    last = None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                return json.load(resp)
        except urllib.error.HTTPError as e:
            raw = b""
            try: raw = e.read()
            except Exception: pass
            text = ankigen._redact(raw.decode("utf-8", "replace")[:500], key)
            status = getattr(e, "code", None)
            # A schema rejection must fail the job. Never fall back to json_object.
            if status == 400:
                raise PromptV1Error("xAI rejected the response schema; prompts v1 does not fall back", status=status, body=text, step=step)
            last = PromptV1Error("xAI request failed", status=status, body=text, step=step)
            if attempt == 2 or status not in (408, 409, 429, 500, 502, 503, 504): raise last
            time.sleep(delays[attempt])
        except PromptV1Error:
            raise
        except Exception as e:
            last = PromptV1Error("xAI request failed", step=step)
            last.xai_body = ankigen._redact(str(e), key)[:300]
            if attempt == 2: raise last
            time.sleep(delays[attempt])
    raise last or PromptV1Error("xAI request failed", step=step)


def call_model(system, user, schema, schema_name, version, prompt_sha, step, chunk_index, transport=None):
    """system is either one string or (base, addon). The base system prompt is sent as its own first
    message so generate, repair and cover share an identical cached prefix (xAI caches whole messages
    from the start of the array); the step addon follows as a second system message."""
    parts = [system] if isinstance(system, str) else [p for p in system if p]
    base_version = re.sub(r"_(repair|cover)_", "_", version)
    body = {
        "model": MODEL,
        "messages": [{"role": "system", "content": p} for p in parts] + [{"role": "user", "content": user}],
        "response_format": {"type": "json_schema", "json_schema": {"name": schema_name, "strict": True, "schema": schema}},
        "temperature": PARAMS["temperature"], "top_p": PARAMS["top_p"], "seed": PARAMS["seed"],
        "max_tokens": PARAMS["max_tokens"], "max_completion_tokens": PARAMS["max_tokens"],
    }
    _log("prompt_v1_request", prompt_version=version, prompt_sha=prompt_sha, prep_version=PREP_VERSION, model=MODEL,
         temperature=PARAMS["temperature"], top_p=PARAMS["top_p"], seed=PARAMS["seed"], max_tokens=PARAMS["max_tokens"],
         step=step, chunk=chunk_index)
    r = transport(body) if transport else _http(body, step, cache_key(base_version))
    usage = r.get("usage") or {}
    rt = ((usage.get("completion_tokens_details") or {}).get("reasoning_tokens") or 0) or 0
    cached = ((usage.get("prompt_tokens_details") or {}).get("cached_tokens") or 0) or 0
    ankigen.USAGE["in"] += usage.get("prompt_tokens") or 0
    ankigen.USAGE["out"] += (usage.get("completion_tokens") or 0) + rt
    ankigen.USAGE["reasoning"] += rt
    ankigen.USAGE["cached"] = ankigen.USAGE.get("cached", 0) + cached
    ankigen.USAGE["calls"] += 1
    choice = (r.get("choices") or [{}])[0]
    finish = choice.get("finish_reason")
    fp = r.get("system_fingerprint") or ""
    _log("prompt_v1_response", prompt_version=version, prompt_sha=prompt_sha, model=MODEL, system_fingerprint=fp,
         finish_reason=finish, tokens_in=usage.get("prompt_tokens") or 0, tokens_cached=cached,
         tokens_out=usage.get("completion_tokens") or 0, step=step, chunk=chunk_index)
    if finish == "length":
        return None, fp, "truncated"
    raw = re.sub(r"^```(?:json)?|```$", "", _message_text(choice.get("message")).strip()).strip()
    try: parsed = json.loads(raw)
    except Exception: return None, fp, "parse"
    return parsed, fp, None


def _kind_name(card_type):
    if card_type in ("qa", "basic"): return "basic"
    if card_type == "cloze": return "cloze"
    raise PromptV1Error("card type must be cloze or basic")


def parse_response(data, kind, repair, allowed_ids, stats=None):
    """V1, per card. Returns (cards, skipped_reasons, error).

    Only a response that is not a {"cards": [...]} object is an error. A single card with a bad
    field is fixed when that is safe (ids, enums, over-long text cut on a clause boundary) and
    dropped on its own otherwise, so one card can never fail the chunk."""
    if not isinstance(data, dict): return [], {}, "schema"
    cards, skipped = data.get("cards"), data.get("skipped_lines")
    if not isinstance(cards, list): return [], {}, "schema"
    if not isinstance(skipped, list):
        _bump(stats, "skipped_lines_missing"); skipped = []
    prefix = "C" if kind == "cloze" else "B"
    id_re = re.compile((r"^%s[0-9]{1,4}[a-e]?$" if repair else r"^%s[0-9]{1,4}$") % prefix)
    kinds = CLOZE_KINDS if kind == "cloze" else BASIC_KINDS
    seen, out, fresh = set(), [], 900
    for c in cards:
        if not isinstance(c, dict):
            _drop(stats, "schema_card"); continue
        cid = c.get("id")
        if not isinstance(cid, str) or not id_re.match(cid) or cid in seen:
            if repair:
                _drop(stats, "schema_card"); continue
            while f"{prefix}{fresh}" in seen: fresh += 1
            cid = f"{prefix}{fresh}"; _bump(stats, "id")
        if repair and allowed_ids is not None and not _repair_id_ok(cid, allowed_ids):
            _drop(stats, "repair_foreign_id"); continue
        lines = c.get("source_lines")
        if isinstance(lines, str): lines = [lines]
        lines = [x for x in (lines if isinstance(lines, list) else []) if isinstance(x, str) and LINE_ID.match(x)]
        lines = list(dict.fromkeys(lines))
        if not lines or len(lines) > 3:
            _drop(stats, "schema_card"); continue
        quote = c.get("source_quote")
        if not isinstance(quote, str) or len(quote.strip()) < 3:
            _drop(stats, "schema_card"); continue
        ak = c.get("answer_kind")
        if ak not in kinds:
            ak = "other"; _bump(stats, "answer_kind")
        if kind == "cloze":
            before, cloze, after = c.get("text_before"), c.get("cloze"), c.get("text_after")
            if not isinstance(cloze, str) or not cloze.strip():
                _drop(stats, "schema_card"); continue
            before = before if isinstance(before, str) else ""
            after = after if isinstance(after, str) else ""
            if len(before) > 180: before = trim_before(before); _bump(stats, "trim_before")
            if len(after) > 180: after = trim_after(after); _bump(stats, "trim_after")
            quote = _no_cite(quote).strip()
            if len(quote) > 400: quote = trim_quote(quote, cloze); _bump(stats, "trim_quote")
            cloze = expand_safe_shorthand(cloze.strip())
            before, after = expand_safe_shorthand(before), expand_safe_shorthand(after)
            fixed = unrestate_cloze(before, cloze, after)
            if fixed: before, after = fixed; _bump(stats, "restated_sentence")
            elif _appended_blank(before):
                moved = reposition_from_quote(cloze, after, quote)
                if moved: before, after = moved; _bump(stats, "blank_repositioned")
            before, after = space_sentences(before), space_sentences(after)
            # Safe mechanical fixes: the word boundary around the blank, a leading capital, the final period.
            if before and (before[-1].isalnum() or before[-1] in ".!?;:,)]") and cloze[:1] and cloze[0] not in ".,;:!?)]}'\"’-/": before += " "; _bump(stats, "boundary")
            if after and after[0].isalnum() and cloze[-1:] and cloze[-1] not in "([{'\"‘-/$": after = " " + after; _bump(stats, "boundary")
            if before and before[0].islower(): before = before[0].upper() + before[1:]; _bump(stats, "capital")
            if not before and cloze[:1].islower() and not re.match(r"^[a-z]+[A-Z0-9+]", cloze): cloze = cloze[0].upper() + cloze[1:]; _bump(stats, "capital")
            if not (before + cloze + after).rstrip().endswith((".", "!", "?")):
                after = after.rstrip() + "."; _bump(stats, "period")
            item = {"id": cid, "type": "cloze", "text_before": before, "cloze": cloze, "text_after": after,
                    "answer_kind": ak, "source_lines": lines, "source_quote": quote}
        else:
            front, back, rev = c.get("front"), c.get("back"), c.get("reverse_of")
            if not isinstance(front, str) or not isinstance(back, str) or not front.strip() or not back.strip():
                _drop(stats, "schema_card"); continue
            if rev is not None and not isinstance(rev, str): rev = None
            front = expand_safe_shorthand(front.strip())
            back = expand_safe_shorthand(back)
            if front[:1].islower(): front = front[0].upper() + front[1:]; _bump(stats, "capital")
            if not front.endswith("?") and re.match(r"(?i)^(what|which|who|whom|whose|when|where|why|how|in|on|at|for|by|under|during|after|before|according)\b", front):
                front = front.rstrip(".") + "?"; _bump(stats, "question_mark")
            quote = _no_cite(quote).strip()
            if len(quote) > 400: quote = trim_quote(quote, back); _bump(stats, "trim_quote")
            item = {"id": cid, "type": "qa", "front": front.strip(), "back": back.strip(), "answer_kind": ak,
                    "source_lines": lines, "source_quote": quote, "reverse_of": rev}
        seen.add(cid)
        out.append(item)
    skip_reasons = {}
    for s in skipped:
        if not isinstance(s, dict) or s.get("reason") not in SKIP_REASONS or not isinstance(s.get("line"), str) or not LINE_ID.match(s["line"]):
            _bump(stats, "skipped_entry"); continue
        skip_reasons[s["line"]] = s["reason"]
    return out, skip_reasons, None


def _repair_id_ok(cid, allowed):
    base = re.sub(r"[a-e]$", "", cid)
    return cid in allowed or base in allowed


def _joined(ids, by_id):
    return " ".join(by_id[i][2] for i in ids)


def _orphan(visible):
    if re.search(r"\b(the latter|the former|the above)\b", visible or "", re.I):
        return "dangling reference"
    if re.match(r"(?i)^\s*(because of|due to|as a result of|in addition to|despite|unlike|besides|after|before|from)\s+(this|these|that|those|it|them)\b", visible or ""):
        return "refers back to an earlier sentence"
    m1 = re.match(r"(?i)^\s*(?:of|among)\s+(?:the|these|those)\s+([a-z]+)\b", visible or "")
    if m1 and m1.group(1).lower() in ANAPHORA:
        return "starts with 'of the " + m1.group(1).lower() + "', which points back to an earlier sentence"
    text = visible or ""
    m0 = re.match(r"(?i)^\s*(he|she|his|her|its|their|they|it)\b", text)
    if m0 and not re.match(r"(?i)^\s*it\s+(?:is|was)\s+\w+\s+(?:that|to)\b", text):
        return "starts with '" + m0.group(1).lower() + "'"
    for m in re.finditer(r"\b(this|these|those|it|they|them|such)\b", text, re.I):
        pron = m.group(1).lower()
        after = text[m.end():]
        if pron == "such" and re.match(r"\s+as\b", after, re.I): continue
        # A noun earlier in the same card is the referent ("PED … before it is reported").
        prior = [w.lower() for w in re.findall(r"[A-Za-z][A-Za-z'-]{2,}", text[:m.start()])]
        if any(w not in ankigen.STOP and w not in ANAPHORA and w not in VERBS and w not in GENERIC for w in prior):
            continue
        words = re.findall(r"[A-Za-z][A-Za-z'-]*", after)[:4]
        if not words: return "bare " + pron
        if words[0].lower() in VERBS: return "bare " + pron
        for w in words:
            lw = w.lower()
            if lw in VERBS: break
            if lw in ANAPHORA: return pron + " " + lw
    return None


def _slash_list(ans):
    if re.search(r"\s/\s", ans): return True
    units = {"sec", "second", "seconds", "min", "mol", "mole", "liter", "litre", "ion", "ions"}
    for m in re.finditer(r"([A-Za-z]{3,})\s*/\s*([A-Za-z]{3,})", ans):
        if m.group(1).lower() in units or m.group(2).lower() in units: continue
        return True
    return False


def _items_span_lines(answer, fact_ids, by_id):
    """True when a listed answer takes its items from two or more different cited lines."""
    items = _multi_items(answer)
    if len(items) < 2: return False
    where = set()
    for it in items:
        k = {stem(w) for w in content_words(it)}
        if not k: continue
        for i in fact_ids:
            if k <= {stem(w) for w in content_words(by_id[i][2])}:
                where.add(i); break
    return len(where) >= 2


def _dropped_list_commas(ans, quote):
    """'economic cultural and military force' copied from 'economic, cultural, and military force'."""
    toks = re.findall(r"[A-Za-z0-9'-]+", ans or "")
    if len(toks) < 3 or not any(t.lower() in ("and", "or") for t in toks): return False
    m = re.search(r"(?i)(?<![A-Za-z0-9])" + r"[\s,]+".join(re.escape(t) for t in toks) + r"(?![A-Za-z0-9])", quote or "")
    return bool(m) and "," in m.group(0) and "," not in (ans or "")


def _multi_items(ans):
    parts = re.split(r"\s*(?:;|\s+\band\b\s+|\s+\bor\b\s+|\s+/\s+|\s+\+\s+|,(?!\d))\s*", (ans or "").strip())
    return [p for p in parts if p.strip()]


def _weak(cloze):
    n = norm_text(with_shorthand(cloze))
    if BARE_UNIT.fullmatch(n or "x"): return True
    alnum = re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", " ", n)).strip()
    toks = [t for t in alnum.split() if t not in ("a", "an", "the")]
    if not toks: return True
    return all(t in ankigen.STOP or t in ankigen.WEAK or t in HEDGE or t.endswith("ish") for t in toks)


# Topic words that show up on both sides of a good card (the question names the
# topic; the answer names the term). Whole-word match only, so "elastic" does
# not collide with "elasticity" and "glyco" does not glue glycoproteins to glycocalyx.
GENERIC = {
    "equation", "equations", "model", "models", "effect", "effects", "elastic", "elasticity",
    "inelastic", "inelasticity", "channel", "channels", "cycle", "cycles", "membrane", "membranes",
    "empire", "empires", "process", "processes", "system", "systems", "theory", "theories", "law", "laws",
    "principle", "principles", "type", "types", "form", "forms", "function", "functions", "structure",
    "structures", "cell", "cells", "protein", "proteins", "factor", "factors", "rate", "rates", "value",
    "values", "change", "changes", "price", "prices", "demand", "supply", "market", "markets", "term",
    "terms", "formula", "formulas", "part", "parts", "side", "sides", "good", "goods", "cost", "costs",
    "point", "points", "curve", "curves", "unit", "units", "level", "levels", "amount", "amounts",
    "example", "examples", "result", "results", "method", "methods", "way", "ways", "kind", "kinds",
    "molecule", "molecules", "ion", "ions", "water", "energy", "difference", "differences", "relationship",
    "direction", "increase", "decrease", "total", "number", "numbers", "name", "names", "year", "years",
    "about", "approximately", "around", "roughly", "nearly", "more", "less", "most", "fewer",
    "greater", "higher", "lower",
}


def _distinctive(s):
    """Content tokens that can actually give an answer away. Stopwords and generic topic words are ignored."""
    return [w for w in content_words(s) if w not in GENERIC]


def _symbolish(ans):
    toks = re.findall(r"\S+", ans or "")
    if not toks: return False
    def sym(t):
        letters = re.sub(r"[^A-Za-z]", "", t)
        return bool(re.search(r"[=/^%Δ≤≥≈<>+\-]", t)) or (letters and len(letters) <= len(t) / 2)
    return sum(1 for t in toks if sym(t)) / len(toks) >= 0.5


CLAUSE_START = {"with", "without", "when", "if", "because", "due", "that", "which", "while", "after", "before",
                "unless", "until", "where", "and", "but", "so", "despite"}


def _formula_ok(ans):
    """A formula or threshold, not a prose clause wearing a formula label. 'SBP ≥180 or DBP ≥110-120 mmHg
    with new or worsening target-organ damage' fails: a clause trails the last symbol, and it runs 13 words."""
    toks = re.findall(r"\S+", ans or "")
    if not toks or len(toks) > 12: return False
    def sym(t): return bool(re.search(r"[=/^%Δ≤≥≈<>+\d]", t))
    last = max((i for i, t in enumerate(toks) if sym(t)), default=-1)
    tail = [re.sub(r"[^A-Za-z'-]", "", t).lower() for t in toks[last + 1:]]
    tail = [t for t in tail if t]
    if len(tail) >= 2 and (tail[0] in CLAUSE_START or (len(tail) >= 2 and tail[1] in CLAUSE_START)): return False
    run = best = 0
    for t in toks:
        run = 0 if sym(t) or not re.search(r"[A-Za-z]{2,}", t) else run + 1
        best = max(best, run)
    return best <= 4


def _symbol_list(answer):
    """Comma- or and-separated symbols (O2, CO2, N2), not one formula like O2 or H2O."""
    raw = (answer or "").strip()
    if not re.search(r",(?!\d)|\band\b", raw, re.I):
        return False
    items = [p.strip() for p in re.split(r"\s*(?:,(?!\d)|\band\b)\s*", raw, flags=re.I) if p.strip()]
    if len(items) < 2:
        return False

    def one(item):
        toks = re.findall(r"\S+", item)
        if not toks or len(toks) > 3:
            return False
        return all(_symbolish(t) or re.search(r"\d", t) or re.search(r"[=/^%Δ≤≥≈<>+\-]", t) for t in toks)

    return all(one(i) for i in items)


def _is_formula(answer, ak):
    # A list of symbols is several items. It must not take the formula exemption past the multi-item checks.
    if _symbol_list(answer):
        return False
    # A mixed list ("oxygen, CO2, and N2") is several items too. _symbolish passes at half the tokens,
    # which used to exempt the whole blank. A real formula keeps an operator ("MR = MC", "a^2"); "H2O" is one item.
    if len(_multi_items(answer)) >= 2 and not re.search(r"[=/^≤≥<>Δ]", answer or ""):
        return False
    return (ak == "formula" or _symbolish(answer)) and _formula_ok(answer)


_COUPLED_RATIO = re.compile(
    r"(?i)(?<![A-Za-z0-9])(\d[\d.,]*)\s+(\S+)\s+out\s+and\s+(\d[\d.,]*)\s+(\S+)\s+in\b")


def _is_coupled_ratio(answer):
    """One transport fact, not two list items: '3 Na+ out and 2 K+ in'."""
    items = _multi_items(answer)
    if len(items) != 2:
        return False

    def side(item):
        toks = re.findall(r"\S+", item or "")
        if not toks or len(toks) > 6 or not re.search(r"\d", toks[0]):
            return False
        return bool(re.search(r"(?i)\b(?:out|in)\b", item))

    return side(items[0]) and side(items[1])


def _answer_cap(kind, answer, ak):
    """Formulas and symbol-heavy equations are not held to the short-phrase cap.
    A coupled ratio is one fact and runs past the 5-word cloze cap ('3 Na+ out and 2 K+ in' is 7)."""
    if _is_formula(answer, ak): return 20
    if _is_coupled_ratio(answer): return 10
    if ak == "number": return 8 if kind == "cloze" else 10
    return 5 if kind == "cloze" else 6


def _leaks(answer, cue):
    """Flag a leak when the distinctive answer term, or most of its content tokens, is in the cue.

    Generic topic words (equation, elastic, model, about, …) and stopwords do not count,
    so a definition-to-term card is allowed. Match whole words, not stems. A number the
    cue does not already show ("about 2/3", "PED = 1") is the answer, and one shared
    topic word beside it is not a leak."""
    all_content = content_words(answer)
    cue_words = set(_tokens(cue))
    distinctive = [w for w in all_content if w not in GENERIC]
    nums = numbers_in(answer)
    hidden_nums = [n for n in nums if n not in set(numbers_in(cue))]
    hit = [w for w in distinctive if w in cue_words]
    if not distinctive and not nums:
        return bool(all_content) and all(w in cue_words for w in all_content)
    # The cue is still missing the number that the answer is actually giving.
    if hidden_nums and (len(distinctive) <= 1 or len(hidden_nums) == len(nums)):
        return False
    if not distinctive:
        return bool(nums) and not hidden_nums
    if len(distinctive) == 1:
        return bool(hit)
    return len(hit) / len(distinctive) > 0.5


def _skip_map(skipped):
    if isinstance(skipped, dict): return skipped
    return {i: "no_fact" for i in (skipped or set())}


def _is_context_line(lid, by_id, skips):
    """A heading the card may cite for the cue or the defined term, not for the fact itself."""
    if skips.get(lid) == "heading": return True
    return is_heading(by_id[lid][2])


def _context_blob(ids, by_id, breadcrumb, skips):
    parts = [breadcrumb or ""]
    for i in ids:
        if _is_context_line(i, by_id, skips): parts.append(by_id[i][2])
    return " ".join(parts)


CAUSAL_END = re.compile(r"(?i)\b(?:triggers?|triggered|causes?|caused|induces?|induced|leads? to|led to|results? in|resulted in)\s*$")


def _effect_shared(before, answer, ids, by_id):
    """A cloze that hides the effect of a causal verb when a neighbouring fact line names the same effect."""
    if not CAUSAL_END.search(before or "") or _symbolish(answer) or numbers_in(answer): return False
    a = norm_text(answer)
    if not a: return False
    pat = re.compile(r"(?<![a-z0-9])" + re.escape(a) + r"(?![a-z0-9])")
    order = sorted(by_id, key=lambda i: int(i[1:]))
    pos = [order.index(i) for i in ids if i in by_id]
    if not pos: return False
    near = order[max(0, min(pos) - 2):max(pos) + 3]
    return any(j not in ids and is_fact_bearing(by_id[j][2]) and pat.search(norm_text(by_id[j][2])) for j in near)


OPEN_LIST = re.compile(r"(?i)\b(?:including|such as|e\.g\.,?|for example|for instance|among others)(?=\W)")
NUM_ITEM = r"\d[\d,.]*(?:\s*(?:–|-|to)\s*\d[\d,.]*)?(?:\s*(?:BC|AD|BCE|CE|%))?"


def _in_series(before, after):
    """The blank sits in a coordinated series: a list joiner touches it on one side."""
    return bool(re.search(r"(?i)(?:,|\band|\bor)(?:\s+(?:the|a|an))?\s*$", before)
                or re.match(r"(?i)\s*(?:and|or)\b", after) or re.match(r"(?i)\s*,[^.;:]*\b(?:and|or)\b", after))


def _series_blank_problem(before, answer, after):
    """Sibling cloze is right for a closed list (one item hidden, the rest visible, one answer). Two cases still
    have more than one right answer: an open list ('including', 'such as') and a series of bare numbers.

    Owner lock: keep rejecting open_list. Closed lists get traditional siblings. Repair addons tell the model
    to hide the named subject instead of emitting open-list siblings."""
    before, after = before or "", after or ""
    if not _in_series(before, after): return None
    m = None
    for m in OPEN_LIST.finditer(before): pass
    if m and not re.search(r"[.;:]", before[m.end():]) and (
            re.search(r"(?i)(?:,|\band\b|\bor\b)", before[m.end():])
            or re.match(r"(?i)\s*(?:and|or)\b|\s*,[^.;:]*\b(?:and|or)\b", after)):
        return ("open_list", "the blank is one item of an open list ('including', 'such as'), so other right answers fit; "
                "hide the named subject or another single fact instead")
    if re.fullmatch(NUM_ITEM, (answer or "").strip()) and (
            re.search(r"(?i)(?:^|[\s,(])" + NUM_ITEM + r"\s*(?:,|and|or)\s*$", before[-30:])
            or re.match(r"(?i)\s*(?:,|and|or)\s*" + NUM_ITEM, after)):
        return "number_pair", "the blank is one of a series of bare numbers, so another one fits too; card what tells them apart"
    return None


def _effect_named_near(answer, ids, by_id):
    """Reverse of _effect_shared: the hidden term is the effect of a causal verb on a neighbouring line."""
    if not answer or _symbolish(answer) or numbers_in(answer): return False
    cause = re.compile(r"(?i)\b(?:triggers?|triggered|causes?|caused|induces?|induced|leads? to|led to|results? in|resulted in)\s+"
                       + re.escape(answer.strip()) + r"(?![A-Za-z0-9])")
    order = sorted(by_id, key=lambda i: int(i[1:]))
    pos = [order.index(i) for i in ids if i in by_id]
    if not pos: return False
    near = order[max(0, min(pos) - 2):max(pos) + 3]
    return any(j not in ids and is_fact_bearing(by_id[j][2]) and cause.search(by_id[j][2]) for j in near)


def _no_cite(t):
    """Drop wiki-style citation markers ("[14]"): page furniture, never part of a fact."""
    return re.sub(r"\s*\[\d+\]", "", t or "")


_NO_CONCLUSION = (
    re.compile(r"(?i)\bwhether\b.{0,120}\b(cutoff|threshold|defers?|numeric)\b"),
    re.compile(r"(?i)\bor\s+defers?\b"),
    re.compile(r"(?i)\b(does not|doesn't|do not|did not)\s+appear to\b.{0,80}\b(cutoff|threshold|specific|numeric)\b"),
    re.compile(r"(?i)\bnext question\b"),
    re.compile(r"(?i)\b(fails? to|does not|doesn't|do not|did not)\s+(give|set|state|specify|provide|define)\b.{0,80}\b(cutoff|threshold)\b"),
    re.compile(r"(?i)\b(no|not a)\s+specific\s+(numeric\s+)?(cutoff|threshold)\b"),
    re.compile(r"(?i)\b(it is unclear|remains unclear|unclear whether|not specified whether)\b"),
)


def no_conclusion(text):
    """True when the card asks whether a fact exists, or defers, instead of stating one.

    A concrete negative finding ("no study has shown that X reduces Y") is not this.
    """
    blob = text or ""
    return any(p.search(blob) for p in _NO_CONCLUSION)


def _line_body(text):
    body = _no_cite(text or "")
    body = re.sub(r"^\s*(?:[-*•>]|\d+[.)])\s+", "", body.strip())
    body = re.sub(r"^#{1,6}\s+", "", body)
    return re.sub(r"\s+", " ", body).strip()


def _quote_window(text, a, b, cap):
    """Sentence around [a:b], trimmed to cap on word boundaries without cutting the quote."""
    start = 0
    for m in re.finditer(r"[.!?](?=\s+[A-Z])", text[:a]):
        start = m.end()
    while start < a and text[start].isspace():
        start += 1
    mend = re.search(r"[.!?](?=\s+[A-Z]|$)", text[b:])
    end = b + mend.end() if mend else len(text)
    window = text[start:end].strip()
    if len(window) <= cap:
        return window
    room = max(cap, b - a)
    left = max(0, a - (room - (b - a)) // 2)
    right = min(len(text), left + room)
    left = max(0, right - room)
    if left > a:
        left = a
    if right < b:
        right = min(len(text), b)
    chunk = text[left:right]
    if left > 0:
        sp = chunk.find(" ")
        if 0 <= sp < (a - left):
            chunk = chunk[sp + 1:]
    if right < len(text):
        sp = chunk.rfind(" ")
        if sp > (b - left):
            chunk = chunk[:sp]
    return chunk.strip()


def deepen_quote(quote, ids, by_id, cap=600):
    """Widen a short source label to the cited sentence.

    A quote that already covers the cited text is left alone, so a gold card whose
    source is the line itself stays as written. A fragment cut from a longer line
    grows to that line, or to the sentence around the fragment when the line is long.
    """
    quote = re.sub(r"\s+", " ", (quote or "").strip())
    if not quote or not ids:
        return quote
    bodies = []
    order = sorted(ids, key=lambda x: int(x[1:]) if isinstance(x, str) and x[1:].isdigit() else 0)
    for i in order:
        row = by_id.get(i) if isinstance(by_id, dict) else None
        if not row or len(row) < 3:
            continue
        body = _line_body(row[2])
        if body:
            bodies.append(body)
    if not bodies:
        return quote
    joined = " ".join(bodies)
    if quote in joined:
        if len(quote) + 24 >= len(joined):
            return quote
        if len(joined) <= cap:
            return joined
        at = joined.find(quote)
        window = _quote_window(joined, at, at + len(quote), cap)
        return window if len(window) >= len(quote) + 24 else quote
    nq, nj = norm_text(quote), norm_text(joined)
    if nq and nq in nj and len(quote) + 24 < len(joined) <= cap:
        return joined
    return quote


def validate_card(card, by_id, breadcrumb, skipped):
    """First failing rule among V2–V12, or None. V13 is applied across cards."""
    ids = card.get("source_lines") or []
    skips = _skip_map(skipped)
    if len(ids) > 3 or any(i not in by_id for i in ids):
        return "bad_citation", "line id is not in this chunk"
    context_ids = [i for i in ids if _is_context_line(i, by_id, skips)]
    fact_ids = [i for i in ids if i not in context_ids and is_fact_bearing(by_id[i][2])]
    other_ids = [i for i in ids if i not in context_ids and i not in fact_ids]
    # Fact lines must be adjacent. A skipped heading may sit a blank line away and is context only.
    if fact_ids:
        nums = sorted(int(i[1:]) for i in fact_ids)
        if nums[-1] - nums[0] != len(nums) - 1:
            return "bad_citation", "cited fact lines are not adjacent"
    elif not context_ids:
        nums = sorted(int(i[1:]) for i in ids)
        if nums and nums[-1] - nums[0] != len(nums) - 1:
            return "bad_citation", "cited lines are not adjacent"
    if other_ids and fact_ids:
        span = sorted(int(i[1:]) for i in fact_ids + other_ids)
        if span[-1] - span[0] != len(span) - 1:
            return "bad_citation", "cited lines are not adjacent"
    quote = norm_text(_no_cite(card.get("source_quote") or ""))
    fact_join = norm_text(_no_cite(" ".join(by_id[i][2] for i in fact_ids))) if fact_ids else ""
    full_join = norm_text(_no_cite(_joined(sorted(ids, key=lambda i: int(i[1:])), by_id)))
    if not quote or (quote not in fact_join and quote not in full_join):
        return "bad_citation", "source quote is not in a cited fact line"
    for i in ids:
        reason = skips.get(i)
        text = by_id[i][2]
        if is_logistics(text) or reason in ("todo", "logistics", "crossed_out", "caption_or_chrome"):
            return "logistics", "cites a logistics, TODO, or crossed-out line"
        # A "no fact" / "duplicate" skip on a line the model also carded is a contradiction; the card wins
        # if it passes every other rule (cover every fact line). Hard skips still block.
        soft = reason in ("no_fact", "duplicate_of_other_line") and word_count(text) >= 4
        if reason and reason != "heading" and not soft and not _is_context_line(i, by_id, skips):
            return "skipped_but_carded", "cites a line the model skipped"
    if not fact_ids:
        return "logistics", "no fact line cited"
    if re.search(r"\?\?|\(\s*\?\s*\)", card.get("source_quote") or ""):
        return "logistics", "the source marks this as a guess (??)"
    kind = card["type"]
    answer = card["cloze"] if kind == "cloze" else card["back"]
    context = _context_blob(ids, by_id, breadcrumb, skips)
    if kind == "cloze" and _appended_blank(card.get("text_before") or ""):
        return "format", "the blank is tacked on after the end of the sentence; put the hidden words back where they belong in the sentence"
    if kind == "cloze":
        have = norm_text(with_shorthand(card.get("source_quote") or ""))
        need = norm_text(with_shorthand(answer))
        ctx = norm_text(with_shorthand(context))
        in_quote = bool(need) and need in have
        in_context = bool(need) and need in ctx
        if not in_quote and not in_context:
            pool = {stem(w) for w in content_words((card.get("source_quote") or "") + " " + context)}
            words = content_words(answer)
            if not words or sum(stem(w) in pool for w in words) / len(words) < 0.8:
                return "answer_not_in_quote", "cloze is not in the fact quote or a cited heading"
        visible = (card.get("text_before") or "") + (card.get("text_after") or "")
        sentence = (card.get("text_before") or "") + answer + (card.get("text_after") or "")
    else:
        pool = {stem(w) for w in content_words((card.get("source_quote") or "") + " " + context)}
        q_stems = [stem(w) for w in content_words(answer)]
        if q_stems and sum(s in pool for s in q_stems) / len(q_stems) < 0.8:
            return "answer_not_in_quote", "back is not supported by the fact quote or a cited heading"
        allowed_nums = set(numbers_in((card.get("source_quote") or "") + " " + context))
        if any(n not in allowed_nums for n in numbers_in(answer)):
            return "answer_not_in_quote", "a number in the back is not in the source quote"
        visible = card.get("front") or ""
        sentence = visible
    if no_conclusion((sentence or "") + " " + (answer or "")):
        return "no_conclusion", "card states no concluded fact"
    if not content_words(visible):
        return "cue_not_grounded", "the cue has no content words"
    if not cue_grounded(visible, ids, by_id, breadcrumb):
        return "cue_not_grounded", "the cue's key words are not in the cited lines or their headings"
    if _leaks(answer, visible):
        return "answer_leak", "the answer appears in the visible cue"
    ak = card.get("answer_kind")
    cap = _answer_cap(kind, answer, ak)
    if kind == "cloze":
        wc, aw = word_count(sentence), word_count(answer)
        if not (4 <= wc <= 28) or not (1 <= aw <= cap):
            return "length", f"sentence {wc} words, cloze {aw} words"
    else:
        fw, bw = word_count(card.get("front")), word_count(answer)
        if not (4 <= fw <= 20) or not str(card.get("front") or "").rstrip().endswith("?") or not (1 <= bw <= cap):
            return "length", f"front {fw} words, back {bw} words"
    if _is_formula(answer, ak) or _is_coupled_ratio(answer) or ankigen.PAIR.fullmatch(answer.strip()) or ankigen.RANGE.fullmatch(answer.strip()):
        pass
    elif context_ids and len(fact_ids) >= 2 and _items_span_lines(answer, fact_ids, by_id):
        return "multi_item", "answer lists items taken from several lines under a heading; card each line on its own"
    elif re.search(r"\.\.\.|…", answer):
        return "multi_item", "answer joins separate pieces with an ellipsis"
    elif _dropped_list_commas(answer, card.get("source_quote") or ""):
        return "multi_item", "answer is a listed series with its commas removed"
    elif ak == "set" or len(_multi_items(answer)) > 1:
        items = _multi_items(answer)
        if ak != "set" and (len(items) > 1 or _slash_list(answer) or ";" in answer):
            return "multi_item", "answer holds more than one item"
        if not (1 <= len(items) <= 3 and all(word_count(i) <= 3 for i in items)):
            return "multi_item", "set answer is too long"
        if (kind == "cloze" and len(items) >= 3) or re.search(r"\s\+\s", answer):
            return "multi_item", "a listed series or 'A + B' answer is several facts"
        if any(re.search(r"ly$", i.split()[0]) for i in items if i.split()) and len(items) > 1:
            return "multi_item", "two qualities in one answer are two facts"
    elif len(_multi_items(answer)) > 1 or _slash_list(answer) or ";" in answer or re.search(r"\s\+\s", answer):
        return "multi_item", "answer holds more than one item"
    if kind != "cloze":
        front = card.get("front") or ""
        if YES_START.match(front.strip()) or norm_text(answer) in ("yes", "no", "true", "false"):
            return "yes_no", "yes/no question or answer"
        # A symbol answer is a formula, and it can still be one item of a list with its peers dropped.
        if ankigen.missing_list_peers(front, answer, "", card.get("source_quote") or ""):
            return "list_item", "other listed items are missing; one card per item, same sentence, others visible"
    if kind == "cloze" and _weak(answer):
        return "weak_target", "cloze is a filler, generic noun, unit, or hedge"
    if kind == "cloze":
        before, after = card.get("text_before") or "", card.get("text_after") or ""
        quote = card.get("source_quote") or ""
        formula = _is_formula(answer, ak)
        # A coupled ratio ends in the direction word "in". That is the fact, not a dangling connector.
        ratio = _is_coupled_ratio(answer)
        # Open-list and dropped-peer checks always run, including for O2, Na+, and IL-6.
        # Weak-target, fragment, shared-answer, and a bare-number series stay formula-exempt:
        # "1201-1203" next to "1210-1212" is one fact, not an ambiguous bare number.
        bp = _blank_problem(before, answer, after, sentence, quote, lists_only=formula or ratio)
        if bp: return bp
        if not formula and _effect_shared(before, answer, ids, by_id):
            return "shared_answer", "the hidden effect is also stated on a neighbouring line, so the blank fits both; hide the cause or agent"
        sp = _series_blank_problem(before, answer, after)
        if sp and (not formula or sp[0] == "open_list"):
            return sp
        if not formula and _effect_named_near(answer, ids, by_id):
            return "shared_answer", "the hidden term is the effect named on a neighbouring line, so the blank fits both; hide the cause or agent there"
    why = _orphan(visible)
    if why: return "orphan", why
    blob = sentence + " " + answer
    if SHORTHAND_RE.search(blob) or "**" in blob or "`" in blob or re.search(r"\[\d+\]", blob):
        return "format", "shorthand, markdown, or a citation marker"
    start = sentence.lstrip()
    if start[:1].islower(): return "format", "sentence does not start with a capital"
    if kind == "cloze":
        if not sentence.rstrip().endswith((".", "!", "?")): return "format", "missing end punctuation"
        before, after = card.get("text_before") or "", card.get("text_after") or ""
        if before and answer and before[-1].isalnum() and answer[0].isalnum(): return "format", "missing word boundary"
        if after and answer and answer[-1].isalnum() and after[0].isalnum(): return "format", "missing word boundary"
        if "{{" in answer or "}}" in answer: return "format", "cloze contains markup"
    return None


def cue_key(card):
    if card.get("type") == "cloze":
        return norm_text((card.get("text_before") or "") + " ____ " + (card.get("text_after") or ""))
    return norm_text(card.get("front") or "")


def answer_key(card):
    raw = card.get("cloze") if card.get("type") == "cloze" else card.get("back")
    return norm_text(with_shorthand(raw or ""))


def ambiguous_indexes(cards):
    """Cards whose cues are identical (same content tokens) but whose answers differ."""
    groups = {}
    for i, c in enumerate(cards):
        sig = _cue_sig(c)
        if sig: groups.setdefault(sig, []).append(i)
    bad = []
    for ix in groups.values():
        if len(ix) >= 2 and len({answer_key(cards[i]) for i in ix}) >= 2:
            bad.extend(ix)
    return sorted(set(bad))


def card_score(card):
    if card.get("type") == "cloze":
        sent = (card.get("text_before") or "") + (card.get("cloze") or "") + (card.get("text_after") or "")
    else:
        sent = card.get("front") or ""
    return -abs(word_count(sent) - 14)


def _filled_sentence(card):
    if any(k in card for k in ("text_before", "cloze", "text_after")):
        return norm_text((card.get("text_before") or "") + (card.get("cloze") or "") + (card.get("text_after") or ""))
    return ""


def _has_span(hay, needle):
    if not hay or not needle:
        return False
    return bool(re.search(r"(?<![a-z0-9])" + re.escape(needle) + r"(?![a-z0-9])", hay))


def _sibling_pair(a, b):
    """Same source line or same sentence, different hidden span: list siblings, not a duplicate."""
    aa, bb = answer_key(a), answer_key(b)
    if not aa or not bb or aa == bb:
        return False
    same_line = bool(set(a.get("source_lines") or []) & set(b.get("source_lines") or []))
    sa, sb = _filled_sentence(a), _filled_sentence(b)
    if sa and sa == sb:
        return True
    if not same_line:
        return False
    if a.get("type") == "cloze" and b.get("type") == "cloze":
        vis_a = norm_text((a.get("text_before") or "") + " " + (a.get("text_after") or ""))
        vis_b = norm_text((b.get("text_before") or "") + " " + (b.get("text_after") or ""))
        return _has_span(vis_a, bb) and _has_span(vis_b, aa)
    if a.get("type") in ("qa", "basic") and b.get("type") in ("qa", "basic"):
        return _has_span(norm_text(a.get("front") or ""), bb) and _has_span(norm_text(b.get("front") or ""), aa)
    return False


def is_duplicate(a, b):
    aa, bb = answer_key(a), answer_key(b)
    if not aa or not bb: return False
    same_line = bool(set(a.get("source_lines") or []) & set(b.get("source_lines") or []))
    if aa == bb and same_line: return True
    if _sibling_pair(a, b): return False
    ans_sim = 1.0 if aa == bb else SequenceMatcher(None, aa, bb).ratio()
    ca, cb = cue_key(a), cue_key(b)
    cue_sim = 1.0 if ca == cb else (SequenceMatcher(None, ca, cb).ratio() if ca and cb else 0.0)
    return cue_sim >= 0.85 and ans_sim >= 0.9


def dedupe_cards(cards):
    """V14. Exact or near-exact. Keep the wording closer to 14 words. Do not put a duplicate back."""
    kept, removed = [], []
    order = sorted(range(len(cards)), key=lambda i: (card_score(cards[i]), -i), reverse=True)
    for i in order:
        c = cards[i]
        if any(is_duplicate(c, k) for k in kept): removed.append(c)
        else: kept.append(c)
    kept.sort(key=lambda c: c.get("_order", 0))
    return kept, removed


def _to_note(card, kind):
    ids = " ".join(card["source_lines"])
    source = f"{ids}: {card['source_quote']}"
    tag = "n2d::" + re.sub(r"[^A-Za-z0-9_-]", "_", PROMPTS[kind]["version"])
    if kind == "cloze":
        text = card["text_before"] + "{{c1::" + card["cloze"] + "}}" + card["text_after"]
        return {"type": "cloze", "text": text, "answer": card["cloze"], "source": source, "tags": [tag],
                "source_lines": list(card["source_lines"])}
    return {"type": "qa", "front": card["front"], "back": card["back"], "answer": card["back"], "source": source,
            "tags": [tag], "source_lines": list(card["source_lines"])}


def _cited_payload(card, by_id, breadcrumb):
    return {"card": {k: v for k, v in card.items() if not k.startswith("_")},
            "reject_code": card.get("_code"), "reject_detail": card.get("_detail"),
            "cited_lines": {i: by_id[i][2] for i in card["source_lines"] if i in by_id},
            "heading_breadcrumb": breadcrumb}


def _original_lines(cid, originals):
    base = re.sub(r"[a-e]$", "", cid)
    src = originals.get(cid) or originals.get(base)
    return set(src["source_lines"]) if src else None


ARROW = re.compile(r"\s*(?:->|→|=>|⇒|⟶)\s*")


def second_card_lines(chunk, good):
    """Lines that state 'A -> B' with specific words on both sides, have a budget of 2 or more, and got
    exactly one card whose answer sits on one side only. The cover call may add the other side."""
    out = []
    for lid, _, text in chunk:
        mine = [c for c in good if _primary(c) == lid]
        parts = ARROW.split(text)
        if len(parts) != 2 or line_budget(text) < 2: continue
        if any(not [w for w in content_words(p) if w not in GENERIC] for p in parts): continue
        if len(mine) != 1: continue
        ans = mine[0]["cloze"] if mine[0]["type"] == "cloze" else mine[0]["back"]
        hidden = {stem(w) for w in content_words(ans)}
        # The side of the arrow that holds fewer of the hidden answer's words is the untested one.
        side = min(parts, key=lambda p: sum(stem(w) in hidden for w in content_words(p)))
        if hidden and all(stem(w) in hidden for w in content_words(side)): continue
        side = re.sub(r"\s*\([^)]*\)", "", side).strip(" -*•")
        out.append((lid, ans, side))
    return out


def _run_chunk(pack, kind, crumb, chunk, chunk_index, chunk_count, title, focus, transport, stats, depth=0):
    by_id = {lid: (lid, indent, text) for lid, indent, text in chunk}
    numbered = "\n".join(f"{lid} | {indent}{text}" for lid, indent, text in chunk)
    user = fill_template(pack["user"], document_title=title, chunk_index=chunk_index, chunk_count=chunk_count,
                         heading_breadcrumb_or_none=_safe(crumb, "none", 400), sanitized_focus_or_none=focus or "none",
                         numbered_lines=numbered)
    cards, skipped, attempt = _call(pack, kind, "generate", user, chunk_index, transport, stats)
    if attempt == 0:
        # Truncated or unparseable twice. Split the chunk instead of failing the job.
        if len(chunk) >= 2 and depth < 3:
            stats["chunk_splits"] += 1
            half = len(chunk) // 2
            g1, b1, s1 = _run_chunk(pack, kind, crumb, chunk[:half], chunk_index, chunk_count, title, focus, transport, stats, depth + 1)
            g2, b2, s2 = _run_chunk(pack, kind, _split_crumb(crumb, chunk[:half]), chunk[half:], chunk_index, chunk_count,
                                    title, focus, transport, stats, depth + 1)
            return g1 + g2, {**b1, **b2}, {**s1, **s2}
        stats["schema_fail"] += 1
        return [], by_id, {}
    stats["chunks"] += 1
    if attempt == 1: stats["schema_first_pass"] += 1
    good, repair = [], []
    _validate_into(cards, by_id, crumb, skipped, stats, good, repair)
    _mark_conflicts(kind, good, repair, stats)
    good += _repair(pack, kind, repair, by_id, crumb, skipped, chunk_index, transport, stats)
    good = _drop_ambiguous(good, stats)
    good = _drop_contained(kind, good, stats, by_id, crumb, skipped)
    # Coverage: fact lines that no surviving card cites and that were not skipped as heading / logistics / chrome.
    cited = set()
    for c in good: cited.update(c["source_lines"])
    targets = [lid for lid, _, text in chunk if lid not in cited and is_fact_bearing(text) and not is_logistics(text)
               and (skipped.get(lid) not in HARD_SKIPS or (skipped.get(lid) == "heading" and not is_heading(text)))]
    second = second_card_lines(chunk, good)
    if (targets or second) and pack.get("cover_user"):
        stats["cover_calls"] += 1
        stats["second_lines"] = stats.get("second_lines", 0) + len(second)
        second_txt = "; ".join(f'{lid}: {"hide" if kind == "cloze" else "ask for"} a key term inside "{_safe(side, "", 120)}", not "{_safe(ans, "", 60)}"'
                               for lid, ans, side in second) or "none"
        cuser = fill_template(pack["cover_user"], document_title=title, heading_breadcrumb_or_none=_safe(crumb, "none", 400),
                              target_lines=", ".join(sorted(set(targets) | {lid for lid, _, _ in second}, key=lambda i: int(i[1:]))), second_lines_or_none=second_txt, numbered_lines=numbered)
        ccards, cskipped, _ = _call(pack, kind, "cover", cuser, chunk_index, transport, stats)
        prefix = "C" if kind == "cloze" else "B"
        tset, fresh = set(targets), []
        sset = {lid for lid, _, _ in second}
        for k, c in enumerate(ccards):
            if not set(c["source_lines"]) & (tset | sset):
                stats["dropped"]["cover_off_target"] = stats["dropped"].get("cover_off_target", 0) + 1
                continue
            c["id"] = f"{prefix}{500 + k}"
            fresh.append(c)
        stats["cover_cards"] += len(fresh)
        for lid, why in cskipped.items():
            if lid in tset and lid not in skipped: skipped[lid] = why
        cgood, crepair = [], []
        _validate_into(fresh, by_id, crumb, skipped, stats, cgood, crepair)
        # A cover card that clashes with an accepted card goes to repair; accepted cards stay.
        merged = good + cgood
        for i in ambiguous_indexes(merged):
            c = merged[i]
            if c in cgood:
                cgood.remove(c); stats["pass_before_repair"] -= 1
                c["_code"], c["_detail"] = "ambiguous_cue", "another card already asks this cue"
                crepair.append(c)
        good += cgood
        good += _repair(pack, kind, crepair, by_id, crumb, skipped, chunk_index, transport, stats)
        good = _drop_ambiguous(good, stats)
        good = _drop_contained(kind, good, stats, by_id, crumb, skipped)
    for c in good:
        hit = validate_card(c, by_id, crumb, skipped)
        if hit and hit[0] in ("bad_citation", "answer_not_in_quote"):
            stats["ungrounded_final"] += 1
    return good, by_id, skipped


def coverage_of(lines, cards):
    fact = [lid for lid, _, text in lines if is_fact_bearing(text)]
    fact_set = set(fact)
    covered = set()
    for c in cards:
        for lid in c.get("source_lines") or []:
            if lid in fact_set: covered.add(lid)
    pct = round(100 * len(covered) / len(fact), 1) if fact else 0.0
    return len(fact), len(covered), pct


_SKIP_LABELS = {
    "heading": "heading",
    "todo": "to-do",
    "logistics": "exam tip or course note",
    "crossed_out": "crossed out",
    "caption_or_chrome": "caption or page furniture",
    "no_fact": "no factual content",
    "duplicate_of_other_line": "duplicate",
}


def _card_quote(card):
    quote = card.get("source_quote") or ""
    if not isinstance(quote, str) or not quote.strip():
        src = card.get("source") if isinstance(card.get("source"), str) else ""
        quote = re.sub(r"^L\d{3,5}(?:\s+L\d{3,5}){0,2}:\s*", "", src)
    return norm_text(quote)


def _quote_has_line(quote, body):
    if not quote or not body or len(body) < 12:
        return False
    return re.search(r"(?<![a-z0-9])" + re.escape(body) + r"(?![a-z0-9])", quote) is not None


def _uncovered_reason(lid, text, body, bodies, quotes, skipped):
    """Why this fact line has no card. Read-only: it does not add or edit cards."""
    if body and any(other != lid and body == obody for other, _text, obody in bodies):
        return "duplicate"
    why = skipped.get(lid) if isinstance(skipped, dict) else None
    if why == "duplicate_of_other_line":
        return "duplicate"
    if any(lid not in ids and _quote_has_line(quote, body) for ids, quote in quotes):
        return "merged into another card"
    plain = _line_body(text)
    if plain.endswith("?") or no_conclusion(text):
        return "question or no conclusion"
    if word_count(plain) < 4:
        return "too short"
    if why in _SKIP_LABELS:
        return _SKIP_LABELS[why]
    return "no card was made"


def uncovered_fact_lines(lines, cards, skipped=None):
    """Fact lines no kept card cites, with the engine's reason. Does not change cards."""
    skipped = skipped or {}
    cited = set()
    quotes = []
    for c in cards or []:
        if not isinstance(c, dict):
            continue
        ids = {i for i in (c.get("source_lines") or []) if isinstance(i, str)}
        cited.update(ids)
        quotes.append((ids, _card_quote(c)))
    bodies = [(lid, text, norm_text(_line_body(text))) for lid, _ind, text in lines]
    out = []
    for lid, text, body in bodies:
        if lid in cited or not is_fact_bearing(text):
            continue
        shown = _line_body(text)
        if len(shown) > 300:
            shown = shown[:299].rstrip() + "…"
        out.append({"text": shown, "reason": _uncovered_reason(lid, text, body, bodies, quotes, skipped)})
    return out


def silent_gaps(lines, cards, skipped_ids):
    cited = set()
    for c in cards:
        cited.update(c.get("source_lines") or [])
    return [lid for lid, _, _ in lines if lid not in cited and lid not in skipped_ids]


def best_line(source, lines):
    """Map a legacy free-text source onto one numbered line. Used to score the old pipeline."""
    ns = norm_text(re.sub(r"^L\d{3,5}(?: L\d{3,5}){0,2}:\s*", "", source or ""))
    best, bid, blen = 0.0, None, 10 ** 9
    for lid, _, text in lines:
        nt = norm_text(re.sub(r"<[^>]+>", "", text))
        if not nt: continue
        if ns and (ns == nt or (min(len(ns), len(nt)) > 20 and (ns in nt or nt in ns))): r = 1.0
        else: r = SequenceMatcher(None, ns, nt).ratio() if ns else 0.0
        dist = abs(len(nt) - len(ns))
        if r > best or (r == best and dist < blen):
            best, bid, blen = r, lid, dist
    return bid if best >= 0.85 else None


def adapt_legacy(card, lines):
    """View a current-pipeline card through the v1 fields so the same rules can score it."""
    lid = best_line(card.get("source") or "", lines)
    ids = [lid] if lid else []
    if card.get("type") == "cloze":
        text = card.get("text") or ""
        m = re.search(r"\{\{c\d+::(.*?)(?:::[^}]*)?\}\}", text)
        if m:
            before, cloze, after = text[:m.start()], m.group(1), text[m.end():]
        else:
            before, cloze, after = text, card.get("answer") or "", ""
        return {"id": "C1", "type": "cloze", "text_before": before, "cloze": cloze, "text_after": after,
                "answer_kind": "other", "source_lines": ids, "source_quote": card.get("source") or ""}
    return {"id": "B1", "type": "qa", "front": card.get("front") or "", "back": card.get("back") or "",
            "answer_kind": "other", "source_lines": ids, "source_quote": card.get("source") or ""}


def schema_name(version):
    """Provider schema names allow [A-Za-z0-9_-] only."""
    return "n2d_" + re.sub(r"[^A-Za-z0-9_-]", "_", version)


def _bump(stats, key, n=1):
    if stats is None: return
    d = stats.setdefault("coerced", {})
    d[key] = d.get(key, 0) + n


def _drop(stats, key, n=1):
    if stats is None: return
    d = stats.setdefault("dropped", {})
    d[key] = d.get(key, 0) + n


_SAFE_SHORT = [(re.compile(r"\bw/o\b", re.I), "without"), (re.compile(r"\bw/(?=\s)", re.I), "with"),
               (re.compile(r"\bbtwn\b", re.I), "between"), (re.compile(r"\bthru\b", re.I), "through"),
               (re.compile(r"\bb/c\b", re.I), "because")]


def expand_safe_shorthand(s):
    """Expand note shorthand that has exactly one meaning. Arrows and symbols are left to the model."""
    for pat, rep in _SAFE_SHORT:
        s = pat.sub(rep, s)
    return s


ABBREV_END = re.compile(r"(?i)(?:\b(?:e\.g|i\.e|etc|vs|approx|cf|al|dr|st|no|fig|ca)\.|\b(?:[A-Z]\.){2,})$")


def _appended_blank(before):
    """text_before already ends a sentence: the blank would sit after its final punctuation."""
    b = (before or "").rstrip()
    if not re.search(r"[.!?][\"'”’)\]]*$", b) or word_count(b) < 3: return False
    return not ABBREV_END.search(re.sub(r"[\"'”’)\]]+$", "", b))


def space_sentences(s):
    """One space after a sentence's final punctuation when text follows ('end.Next' -> 'end. Next'),
    and no runs of spaces. Abbreviations like 'U.S.' and decimals are left alone."""
    s = re.sub(r"(?<=[a-z0-9%)\]])([.!?])(?=[A-Z])", r"\1 ", s or "")
    return re.sub(r"[ \t]{2,}", " ", s)


def reposition_from_quote(cloze, after, quote):
    """Put an appended blank back in its source position: rebuild the sentence from the cited source
    wording around the one place the answer occurs. Returns (before, after) or None."""
    if (after or "").strip(" .!?") or not cloze or not quote: return None
    q = _no_cite(re.sub(r"^\s*(?:[-*•]|\d+[.)])\s+", "", quote)).strip()
    hits = [m.start() for m in re.finditer(r"(?<![A-Za-z0-9])" + re.escape(cloze) + r"(?![A-Za-z0-9])", q, re.I)]
    if len(hits) != 1: return None
    i = hits[0]
    # Keep only the sentence of the quote that holds the answer.
    starts = [0] + [m.end() for m in re.finditer(r"[.!?]\s+(?=[A-Z0-9])", q) if m.end() <= i]
    st = max(starts)
    m = re.search(r"[.!?](?:\s+(?=[A-Z0-9])|$)", q[i + len(cloze):])
    en = i + len(cloze) + (m.start() if m else len(q) - i - len(cloze))
    pre, post = q[st:i], q[i + len(cloze):en].rstrip()
    if pre[:1].islower(): pre = pre[0].upper() + pre[1:]
    if not post.endswith((".", "!", "?")): post += "."
    return pre, post


def unrestate_cloze(before, cloze, after):
    """The model sometimes writes the whole sentence into text_before and then repeats the answer:
    'X was found in 1942.{{1942}}.' When text_before is one complete sentence that holds the answer
    exactly once, rebuild text_before / text_after around that occurrence. Returns None otherwise."""
    b = (before or "").rstrip()
    if not b.endswith((".", "!", "?")) or not cloze: return None
    if re.search(r"[.!?]\s+[A-Z]", b[:-1]): return None
    hits = [m.start() for m in re.finditer(r"(?<![A-Za-z0-9])" + re.escape(cloze) + r"(?![A-Za-z0-9])", b, re.I)]
    if len(hits) != 1: return None
    rest = norm_text(after or "")
    if rest and rest.strip(" .") and norm_text(rest).strip(" .") not in norm_text(b): return None
    i = hits[0]
    return b[:i], b[i + len(cloze):]


def trim_before(s, cap=180):
    """Keep the clause nearest the blank when text_before is over-long. Cut on a clause boundary."""
    if len(s) <= cap: return s
    tail = s[-cap:]
    m = re.search(r"(?:[.;:!?]|,|\s[-–—])\s+", tail)
    tail = tail[m.end():] if m else tail[tail.find(" ") + 1:]
    return tail[:1].upper() + tail[1:]


def trim_after(s, cap=180):
    """Keep text_after up to the last clause boundary under the cap, then close the sentence."""
    if len(s) <= cap: return s
    head = s[:cap]
    marks = list(re.finditer(r"[,;:]\s|\.\s|\s[-–—]\s", head))
    head = head[:marks[-1].start()] if marks else head[:head.rfind(" ")]
    return head.rstrip(" ,;:-–—") + "."


def trim_quote(quote, answer, cap=400):
    """Shorten an over-long source_quote to a contiguous window that keeps the answer."""
    if len(quote) <= cap: return quote
    i = quote.lower().find((answer or "").lower()) if answer else -1
    if i < 0: i = 0
    start = max(0, min(i - cap // 3, len(quote) - cap))
    win = quote[start:start + cap]
    if start > 0 and " " in win[:40]: win = win[win.find(" ") + 1:]
    if start + cap < len(quote) and " " in win[-40:]: win = win[:win.rfind(" ")]
    return win.strip()


FRAME = {
    "what", "which", "who", "whom", "whose", "when", "where", "why", "how", "many", "much", "term", "terms",
    "describes", "describe", "described", "called", "call", "name", "named", "names", "known", "refer", "refers",
    "indicate", "indicates", "indicated", "mean", "means", "meaning", "happen", "happens", "happened", "role", "play",
    "plays", "according", "notes", "following", "occur", "occurs", "occurred", "kind", "type", "types", "given",
    "give", "gives", "say", "says", "said", "word", "words", "phrase", "concept", "idea", "property", "properties",
    "characteristic", "characteristics", "feature", "features", "relation", "related", "associated", "involved",
    "involve", "involves", "affect", "affects", "influence", "influences", "happen", "become", "becomes", "besides",
    "other", "another", "used", "use", "uses", "using", "make", "makes", "made", "take", "takes", "took", "get", "gets",
    "found", "find", "finds", "show", "shows", "measure", "measured", "measures", "specific", "particular", "main",
    "major", "key", "important", "common", "commonly", "exact", "exactly", "precise", "precisely", "date", "year",
    "number", "percentage", "share", "fraction", "proportion", "amount", "quantity", "approximately", "roughly",
    "having", "during", "across", "under", "out", "over", "after", "before", "through", "toward", "towards",
    "against", "among", "per", "via", "upon", "while", "whereas", "both", "either", "neither", "only", "just",
    "even", "between", "within", "without", "two", "three", "four", "five", "six", "first", "second", "third",
}
# Note symbols mean words. Expanding them lets a written-out cue match the line ("|PED| > 1" → "absolute value … greater").


_SYMBOL_WORDS = [
    (re.compile(r"\|([^|]{1,40})\|"), r" absolute value \1 "),
    (re.compile(r"≥|>="), " greater equal least "), (re.compile(r"≤|<="), " less equal most "),
    (re.compile(r">"), " greater more above exceeds "), (re.compile(r"<"), " less below fewer under "),
    (re.compile(r"→|->|=>|⇒"), " leads causes gives results "), (re.compile(r"="), " equals equal "),
    (re.compile(r"%"), " percent percentage share "), (re.compile(r"Δ"), " change "),
    (re.compile(r"↑"), " increase increases rises higher "), (re.compile(r"↓"), " decrease decreases falls lower "),
    (re.compile(r"\+"), " and plus "), (re.compile(r"∞"), " infinity infinite "), (re.compile(r"≈|~"), " about approximately "),
    (re.compile(r"\bvs\.?\b", re.I), " versus compared "), (re.compile(r"\be\.g\.", re.I), " example "),
]
# Broad category or scope words. Hiding one of these alone is a weak blank.


GENERIC_HEAD = set(ankigen.WEAK) | {"help", "firm", "firms", "company", "companies", "thing",
    "curve", "curves", "organelle", "organelles", "substance", "substances", "material", "materials", "factor",
    "factors", "feature", "features", "item", "items", "body", "area", "areas", "region", "regions", "group", "groups",
    "example", "examples", "value", "values", "amount", "level", "levels", "form", "forms", "kind", "sort", "stuff",
    "shape", "object", "objects", "things", "role", "people", "person", "place", "places", "event", "events",
    "organism", "organisms", "tissue", "tissues", "compound", "compounds", "chemical", "chemicals", "component",
    "components", "element", "elements", "line", "graph", "result", "results", "effect", "effects", "change", "changes",
}


QUANT = {"all", "most", "many", "some", "every", "any", "several", "various", "each", "numerous", "certain"}
# Words that never make a blank on their own: determiners, vague adjectives, and empty verbs.
WEAK_SINGLE = QUANT | {"few", "either", "neither", "both", "same", "different", "other", "others", "such", "help",
                       "began", "begins", "begin", "followed", "follows", "issued", "made", "used", "called", "known",
                       "occurred", "became", "took", "gave", "led", "found", "charging", "having", "being", "doing"}


FRAG_END = {"combined", "together", "respectively", "overall", "etc", "alike", "and", "or", "of", "with", "to", "by",
            "for", "in", "on", "at", "from", "the", "a", "an", "as", "than", "that", "which"}


FRAG_START = {"and", "or", "of", "with", "by", "for", "to", "combined", "than", "as", "which", "that"}
# Figures of speech and stock phrases. A blank on one of these tests a slogan, not a fact.


IDIOM = re.compile(r"(?i)\b(powerhouses? of|shadows? of (?:its|their|his|her) former sel(?:f|ves)|"
                   r"(?:heart|brain|backbone|engine|cornerstone|workhorse|building blocks?|lifeblood|nerve cent(?:er|re)) of)\b")


def ground_text(s):
    s = s or ""
    for pat, rep in _SYMBOL_WORDS:
        s = pat.sub(rep, s)
    return s


def _parents(lid, by_id, limit=3):
    """Headings and less-indented parent lines above a cited line, inside this chunk."""
    order = list(by_id)
    if lid not in by_id: return []
    i = order.index(lid)
    ind = len(by_id[lid][1])
    out, heads = [], 0
    for j in range(i - 1, -1, -1):
        _, ind2, t = by_id[order[j]]
        if is_heading(t):
            if heads < 2: out.append(t)
            heads += 1
        elif len(ind2) < ind:
            out.append(t)
            ind = len(ind2)
        if len(out) >= limit + 2: break
    return out


def cue_grounded(visible, ids, by_id, breadcrumb):
    """Key content words of the cue must come from the cited lines, their parent bullets, or headings.

    Question-frame words and generic topic words are ignored. Up to half of the key words (at least
    one) may be paraphrase, so "What is demand called when |PED| > 1?" grounds on "|PED| > 1 → elastic"."""
    key = [w for w in content_words(visible) if w not in GENERIC and w not in FRAME and len(w) > 2]
    if not key: return True
    blob = [by_id[i][2] for i in ids if i in by_id]
    for i in ids: blob += _parents(i, by_id)
    # Notes are elliptic ("discovered by X, 1997" under the line naming the thing), so the
    # few lines just before the cited one are context for the subject too.
    order = sorted(by_id, key=lambda i: int(i[1:]))
    first = min((order.index(i) for i in ids if i in by_id), default=0)
    blob += [by_id[j][2] for j in order[max(0, first - 3):first]]
    blob.append(breadcrumb or "")
    joined = " ".join(blob)
    pool = {stem(w) for w in content_words(ground_text(joined))}
    acr = {w.lower() for w in re.findall(r"\b[A-Z][A-Za-z]*[A-Z]\b", joined)}
    # "Full Name Index (FNI)": when the acronym is in the source, its spelled-out form is grounded too.
    for m in re.finditer(r"((?:[A-Z][\w'-]*[\s-]+){1,6})\(([A-Z][A-Za-z]*[A-Z])\)", visible or ""):
        if m.group(2).lower() in acr or stem(m.group(2).lower()) in pool:
            pool |= {stem(w) for w in content_words(m.group(1))}
    src = [w.lower() for w in re.findall(r"[A-Za-z][A-Za-z'-]*", ground_text(joined))]
    pref = {w for w in src if len(w) >= 4}
    vis = [w.lower() for w in re.findall(r"[A-Za-z][A-Za-z'-]*", visible or "")]
    init_ok = set()
    for a in {w for w in re.findall(r"\b[A-Z]{2,4}\b", joined)}:
        n = len(a)
        for k in range(len(vis) - n + 1):
            if "".join(x[0] for x in vis[k:k + n]) == a.lower(): init_ok |= set(vis[k:k + n])
    def _ok(w):
        return stem(w) in pool or w in acr or w in init_ok or any(w.startswith(p) for p in pref if len(p) < len(w))
    miss = [w for w in key if not _ok(w)]
    return len(miss) <= max(1, len(key) // 2)


def _blank_problem(before, answer, after, sentence, quote="", lists_only=False):
    """Cloze-only blank checks that generalize: fragments, vague scope, list items, slogans.

    lists_only keeps the list-item checks and skips weak-target and fragment heuristics,
    so a formula-shaped answer (O2, Na+, IL-6) can still be one item of a list."""
    toks = re.findall(r"[a-z0-9]+(?:[-'][a-z0-9]+)*", norm_text(with_shorthand(answer)))
    if not lists_only:
        if not toks: return "weak_target", "empty blank"
        if toks[-1] in FRAG_END or toks[0] in FRAG_START:
            return "fragment", "blank starts or ends with a connector word"
        core = [t for t in toks if t not in ("a", "an", "the") and t not in QUANT]
        if len(toks) == 1 and toks[0] in WEAK_SINGLE:
            return "weak_target", "blank is a determiner, vague adjective, or empty verb"
        if core and all(t in GENERIC_HEAD or t in ankigen.STOP for t in core):
            return "weak_target", "blank is a generic category word"
        prev = re.findall(r"[a-z]+", norm_text(before))[-1:] or [""]
        if (prev[0] in QUANT or toks[0] in QUANT) and toks[-1] in GENERIC_HEAD | {"cells", "cell", "molecules"}:
            return "weak_target", "blank is a vague scope (quantifier + category)"
    # Other listed items left visible is the sibling-card shape, not a defect.
    # Flag only an open blank whose source siblings were dropped from the sentence.
    if ankigen.missing_list_peers(before, answer, after, quote):
        return "list_item", "other listed items are missing; one sibling per item, same sentence, others visible"
    if quote and toks and len(toks) <= 4:
        q = norm_text(with_shorthand(quote)); w = re.escape(" ".join(toks))
        m = re.search(r"(?:([a-z0-9][a-z0-9 -]{2,40}?)\s*(?:,|\band\b|\bor\b|&|\+)\s+" + w + r"(?![a-z0-9]))"
                      r"|(?:(?<![a-z0-9])" + w + r"\s*(?:,|\band\b|\bor\b|&|\+)\s*([a-z0-9][a-z0-9 -]{2,40}))", q)
        if m:
            other = (m.group(1) or m.group(2) or "").split()
            other_c = [t for t in other if t not in ankigen.STOP]
            vis = norm_text(before + " " + after)
            numeric = re.search(r"\d", " ".join(toks) + " " + " ".join(other_c)) or {"and", "or"} & set(toks)
            near = other_c[-1:] if m.group(1) else other_c[:1]
            if near and not numeric and not re.search(r"(?<![a-z0-9])" + re.escape(near[0]) + r"(?![a-z0-9])", vis):
                return "list_item", "another listed item is missing from the sentence; one sibling per item, same sentence, others visible"
    if lists_only:
        return None
    m = IDIOM.search(sentence)
    if m:
        a0, a1 = len(before), len(before) + len(answer)
        if m.start() < a1 and m.end() > a0 - 1:
            return "weak_target", "blank is part of a figure of speech"
    return None


HARD_SKIPS = {"heading", "todo", "logistics", "crossed_out", "caption_or_chrome"}


def _step_pack(pack, step):
    if step == "generate": return pack["system"], pack["version"], pack["sha"]
    if step == "repair": return pack.get("repair_parts") or pack["repair_system"], pack["repair_version"], pack["repair_sha"]
    return pack.get("cover_parts") or pack["cover_system"], pack["cover_version"], pack["cover_sha"]


def _call(pack, kind, step, user, chunk_index, transport, stats, allowed=None):
    """One model call plus one retry when the response is not a cards object (truncated, not JSON).
    Returns (cards, skipped, attempt) where attempt 0 means both tries failed."""
    system, version, sha = _step_pack(pack, step)
    schema = _schema(kind, repair=(step == "repair"))
    for attempt in (1, 2):
        parsed, fp, err = call_model(system, user, schema, schema_name(version), version, sha, step, chunk_index, transport)
        if fp: stats["fingerprints"].append(fp)
        if parsed is not None:
            cards, skipped, perr = parse_response(parsed, kind, step == "repair", allowed, stats)
            if not perr:
                return cards, skipped, attempt
            err = perr
        stats["schema_retry"] += 1
        stats.setdefault("retry_reasons", {})
        stats["retry_reasons"][f"{step}:{err}"] = stats["retry_reasons"].get(f"{step}:{err}", 0) + 1
    return [], {}, 0


def _primary(card):
    ids = card.get("source_lines") or []
    return min(ids, key=lambda i: int(i[1:])) if ids else "L99999"


_LIST_ITEM = r"[A-Za-z0-9][\w'+-]{0,24}(?:\s+[A-Za-z0-9][\w'+-]{0,24}){0,3}"
_LIST_SERIES = re.compile(
    rf"(?i)(?:{_LIST_ITEM}\s*,\s*){{1,7}}{_LIST_ITEM}(?:\s*,)?\s+(?:and|or)\s+{_LIST_ITEM}")


def list_span_count(text):
    """Items in one 'a, b, and c' series. Each item may be up to four words. A single clause comma does not count."""
    best = 0
    for m in _LIST_SERIES.finditer(text or ""):
        parts = re.split(r"(?i)\s+(?:and|or)\s+", m.group(0), maxsplit=1)
        if len(parts) != 2:
            continue
        items = [p.strip(" ,") for p in re.split(r"\s*,\s*", parts[0]) if p.strip(" ,")]
        tail = parts[1].strip(" ,")
        if tail:
            items.append(tail)
        if len(items) >= 3 and all(1 <= len(i.split()) <= 4 for i in items):
            best = max(best, len(items))
    return best


def line_budget(text):
    """Fixed card budget for one fact line: 1 for a very short line, 2 for a bullet, about one per 9 words for prose.
    A listed series may have one sibling card per item."""
    w = word_count(re.sub(r"<[^>]+>", " ", text or ""))
    if w <= 6: base = 1
    elif w <= 20: base = 2
    else: base = min(12, (w + 8) // 9)
    return min(12, max(base, list_span_count(text)))


def _sort_key(card):
    return (int(_primary(card)[1:]), card.get("_order", 0))


def _split_crumb(crumb, first_half):
    heads = [t for _, _, t in first_half if _heading_level(t)]
    if not heads: return crumb
    return heads[-1] if crumb in ("", "none") else crumb + " > " + heads[-1]


def _validate_into(cards, by_id, crumb, skipped, stats, good, repair, count=True):
    for c in cards:
        if count: stats["cards_in"] += 1
        hit = validate_card(c, by_id, crumb, skipped)
        if not hit:
            good.append(c)
            if count: stats["pass_before_repair"] += 1
            continue
        code, detail = hit
        stats["reject_before"][code] = stats["reject_before"].get(code, 0) + 1
        samples = stats.setdefault("reject_samples", [])
        if len(samples) < 60:
            samples.append({"code": code, "detail": detail, "card": {k: v for k, v in c.items() if not k.startswith("_")}})
        if code in ("logistics", "skipped_but_carded"):
            stats["dropped"][code] = stats["dropped"].get(code, 0) + 1
            continue
        c["_code"], c["_detail"] = code, detail
        repair.append(c)


def contained_answers(pool):
    """Cloze cards whose short answer is also part of another card's answer on a different line:
    the blank then fits both sentences."""
    out = []
    for i, c in enumerate(pool):
        a = answer_key(c)
        if not a or len(a.split()) > 2: continue
        w = re.escape(a)
        # Only when the short answer is one member of a listed answer ("calcium signalling and apoptosis").
        pat = re.compile(r"(?:(?:,|\band|\bor|&|\+)\s+" + w + r"(?![a-z0-9]))|(?:(?<![a-z0-9])" + w + r"\s*(?:,|\band\b|\bor\b|&|\+))")
        for j, d in enumerate(pool):
            if j != i and _primary(d) != _primary(c) and answer_key(d) != a and pat.search(answer_key(d)):
                out.append(i)
                break
            # The same named answer hidden on two neighbouring lines: the blank fits both sentences.
            if j != i and _primary(d) != _primary(c) and answer_key(d) == a \
                    and c.get("answer_kind") in ("term", "name", "other") and d.get("answer_kind") in ("term", "name", "other") \
                    and abs(int(_primary(d)[1:]) - int(_primary(c)[1:])) <= 2:
                out.append(i)
                break
    return out


def _mark_conflicts(kind, good, repair, stats):
    """Identical cues with different answers (V13), and for Cloze the same hidden answer on two
    different lines: the blank then fits both sentences, so both go to repair."""
    pool = good + repair
    flagged = set(ambiguous_indexes(pool))
    reason = {i: ("ambiguous_cue", "siblings share a cue and differ in the answer") for i in flagged}
    if kind == "cloze":
        for i in contained_answers(pool):
            if i not in reason:
                reason[i] = ("shared_answer", "this answer is also part of another card's answer")
    for i, (code, detail) in reason.items():
        c = pool[i]
        if c in good:
            good.remove(c)
            stats["pass_before_repair"] -= 1
            c["_code"], c["_detail"] = code, detail
            repair.append(c)
            stats["reject_before"][code] = stats["reject_before"].get(code, 0) + 1


def _as_sentence(text):
    """The source line as one sentence: drop the bullet, capitalize, and end with a period."""
    body = _line_body(text)
    if not body:
        return ""
    if body[0].islower():
        body = body[0].upper() + body[1:]
    if body[-1] not in ".!?":
        body += "."
    return body


def _span_in(sentence, answer):
    a = re.sub(r"\s+", " ", (answer or "").strip())
    if not a or not sentence:
        return None
    m = re.search(r"(?<![A-Za-z0-9])" + re.escape(a) + r"(?![A-Za-z0-9])", sentence, re.I)
    if not m:
        return None
    return m.start(), m.end()


def unify_source_siblings(cards, lines, stats):
    """Cloze cards from one source line keep one full sentence. Only the hidden span may differ.

    Cards that already share a sentence stay as written. When the stems differ, they are rewritten
    onto the source line if that line contains every hidden answer and still fits a card. A
    paraphrase is used only when the source line is too long or does not contain each answer.
    """
    text_of = {lid: t for lid, _, t in lines}
    groups = {}
    for i, c in enumerate(cards):
        if c.get("type") != "cloze":
            continue
        groups.setdefault(_primary(c), []).append(i)
    changed = 0
    for lid, idxs in groups.items():
        if len(idxs) < 2:
            continue
        filled = []
        answers = []
        for i in idxs:
            c = cards[i]
            sent = re.sub(r"\s+", " ", (c.get("text_before") or "") + (c.get("cloze") or "") + (c.get("text_after") or "")).strip()
            filled.append(sent)
            answers.append(c.get("cloze") or "")
        if len({norm_text(s) for s in filled}) < 2:
            continue
        if any(not a.strip() for a in answers):
            continue
        source_sent = _as_sentence(text_of.get(lid, ""))
        # Drifted stems get the source line when it still holds every answer. A sentence the
        # model already shares is left alone above. A paraphrase is used only when the source
        # line is too long or does not contain each hidden span.
        holding = [s for s in filled if all(_span_in(s, a) for a in answers) and 4 <= word_count(s) <= 28]
        source_ok = bool(source_sent) and all(_span_in(source_sent, a) for a in answers) and 4 <= word_count(source_sent) <= 28
        if source_ok:
            chosen = source_sent
        elif holding:
            chosen = max(holding, key=word_count)
        else:
            continue
        for i, ans in zip(idxs, answers):
            span = _span_in(chosen, ans)
            if not span:
                continue
            a, b = span
            c = cards[i]
            new = (chosen[:a], chosen[a:b], chosen[b:])
            old = (c.get("text_before") or "", c.get("cloze") or "", c.get("text_after") or "")
            if old == new:
                continue
            c["text_before"], c["cloze"], c["text_after"] = new
            changed += 1
    if changed:
        stats.setdefault("coerced", {})
        stats["coerced"]["same_sentence"] = stats["coerced"].get("same_sentence", 0) + changed
    return cards


def _ratio_card(lid, text):
    body = _line_body(text)
    m = _COUPLED_RATIO.search(body)
    if not m:
        return None
    sentence = _as_sentence(body)
    span = _COUPLED_RATIO.search(sentence)
    if not span:
        return None
    a, b = span.start(), span.end()
    return {"id": "Cratio" + lid, "type": "cloze", "text_before": sentence[:a], "cloze": sentence[a:b],
            "text_after": sentence[b:], "answer_kind": "set", "source_lines": [lid], "source_quote": body}


def ensure_coupled_ratios(cards, lines, stats):
    """A line that states '3 Na+ out and 2 K+ in' still gets that card when the model hid the pump name or nothing."""
    by_id = {lid: (lid, ind, text) for lid, ind, text in lines}
    added = 0
    for lid, _, text in lines:
        if not is_fact_bearing(text) or not _COUPLED_RATIO.search(_line_body(text)):
            continue
        if any(lid in (c.get("source_lines") or []) and _is_coupled_ratio(
                c.get("cloze") if c.get("type") == "cloze" else c.get("back")) for c in cards):
            continue
        card = _ratio_card(lid, text)
        if not card or validate_card(card, by_id, "", {}) is not None:
            continue
        card["_order"] = len(cards)
        cards.append(card)
        added += 1
    if added:
        stats.setdefault("coerced", {})
        stats["coerced"]["coupled_ratio"] = stats["coerced"].get("coupled_ratio", 0) + added
    return cards


def finalize_cards(raw, lines, kind, stats):
    """Deterministic post-processing: same-sentence siblings, a coupled-ratio card when that line was missed,
    V14 dedupe, one card per answer per fact (same line or overlapping cue), the fixed per-line budget,
    then source-line order."""
    unify_source_siblings(raw, lines, stats)
    if kind == "cloze":
        ensure_coupled_ratios(raw, lines, stats)
    kept, removed = dedupe_cards(raw)
    stats["dropped"]["duplicate"] = stats["dropped"].get("duplicate", 0) + len(removed)
    kept.sort(key=_sort_key)
    seen, out = {}, []
    for c in kept:
        a = answer_key(c)
        sig = set(content_words(cue_key(c)))
        twin = False
        for other in seen.get(a, []) if a else []:
            osig = set(content_words(cue_key(other)))
            jac = len(sig & osig) / len(sig | osig) if (sig | osig) else 1.0
            if _primary(other) == _primary(c) or jac >= 0.4:
                twin = True
                break
        if twin:
            stats["dropped"]["same_answer"] = stats["dropped"].get("same_answer", 0) + 1
            continue
        seen.setdefault(a, []).append(c)
        out.append(c)
    text_of = {lid: t for lid, _, t in lines}
    used, final = {}, []
    for c in out:
        p = _primary(c)
        if used.get(p, 0) >= line_budget(text_of.get(p, "")):
            stats["dropped"]["over_budget"] = stats["dropped"].get("over_budget", 0) + 1
            continue
        used[p] = used.get(p, 0) + 1
        final.append(c)
    return final, removed


def _cue_sig(card):
    """Identity of a cue for V13: its content tokens, numbers and comparison words. Cues that differ
    in any of these ("> 1" vs "< 1", "perfect" vs "monopolistic") ask different questions."""
    def sig(raw):
        toks = re.findall(r"[a-z0-9]+", norm_text(ground_text(with_shorthand(raw))))
        return frozenset(t for t in toks if t not in ankigen.STOP or t in ("not", "no", "than"))
    if card.get("type") == "cloze":
        b, a = sig(card.get("text_before") or ""), sig(card.get("text_after") or "")
        return (b, a) if (b or a) else None
    return sig(card.get("front") or "") or None


def _repair(pack, kind, repair, by_id, crumb, skipped, chunk_index, transport, stats):
    """One repair call for the rejected cards. Returns the repaired cards that now pass."""
    if not repair: return []
    stats["repair_calls"] += 1
    originals = {c["id"]: c for c in repair}
    payload = json.dumps([_cited_payload(c, by_id, crumb) for c in repair], ensure_ascii=False)
    ruser = fill_template(pack["repair_user"], rejected_json=payload)
    fixed, _, rattempt = _call(pack, kind, "repair", ruser, chunk_index, transport, stats, allowed=set(originals))
    if rattempt == 0:
        stats["dropped"]["repair_schema"] = stats["dropped"].get("repair_schema", 0) + len(repair)
        return []
    returned = set()
    for c in fixed:
        returned.add(c["id"]); returned.add(re.sub(r"[a-e]$", "", c["id"]))
    for cid in originals:
        if cid not in returned and re.sub(r"[a-e]$", "", cid) not in returned:
            stats["dropped"]["repair_omitted"] = stats["dropped"].get("repair_omitted", 0) + 1
    out, failed = [], {}
    for c in fixed:
        allowed = _original_lines(c["id"], originals)
        if allowed is None or not set(c["source_lines"]) <= allowed:
            stats["dropped"]["repair_new_lines"] = stats["dropped"].get("repair_new_lines", 0) + 1
            continue
        hit = validate_card(c, by_id, crumb, skipped)
        if hit:
            stats["dropped"][hit[0]] = stats["dropped"].get(hit[0], 0) + 1
            failed.setdefault(re.sub(r"[a-e]$", "", c["id"]), c)
            continue
        c["_repaired"] = True
        out.append(c)
    # A Cloze on a "Term: definition" line that repair could not save is re-aimed at the defined term.
    saved = {re.sub(r"[a-e]$", "", c["id"]) for c in out}
    for cid, c in originals.items():
        if cid in saved or kind != "cloze": continue
        new = None
        for cand in (failed.get(cid), c):
            t = retarget_to_term(cand, by_id) if cand else None
            if t and validate_card(t, by_id, crumb, skipped) is None:
                new = t
                break
        if new:
            new["_repaired"] = True
            out.append(new)
            stats["coerced"]["retarget_term"] = stats["coerced"].get("retarget_term", 0) + 1
    return out


TERM_LINE = re.compile(r"^\s*(?:[-*•]\s+)?([A-Za-z][^:=]{1,60}?)\s*:\s+\S")
LABEL_WORDS = {"definition", "note", "notes", "example", "examples", "e.g", "tip", "summary", "background", "q", "a"}


def retarget_to_term(card, by_id):
    """A Cloze on a 'Term: definition' line whose blank is shared with a neighbour line is re-aimed at the
    defined term when the sentence starts with it (the fixed hide order puts the term first). No model call."""
    if card.get("type") != "cloze": return None
    lid = _primary(card)
    if lid not in by_id: return None
    m = TERM_LINE.match(by_id[lid][2])
    if not m: return None
    term = m.group(1).strip()
    if not (1 <= word_count(term) <= 6) or norm_text(term) in LABEL_WORDS: return None
    sentence = (card.get("text_before") or "") + card["cloze"] + (card.get("text_after") or "")
    lead = re.match(r"(?i)^((?:the|an?)\s+)?" + re.escape(term) + r"(?![A-Za-z0-9])", sentence)
    if not lead: return None
    pre = lead.group(1) or ""
    return dict(card, text_before=pre, cloze=sentence[len(pre):lead.end()], text_after=sentence[lead.end():], answer_kind="term",
                source_quote=_no_cite(re.sub(r"^\s*[-*•]\s+", "", by_id[lid][2])).strip())


def _drop_contained(kind, good, stats, by_id=None, crumb="", skipped=None):
    if kind != "cloze": return good
    bad = set(contained_answers(good))
    if bad and by_id:
        for i in sorted(bad):
            new = retarget_to_term(good[i], by_id)
            if new and validate_card(new, by_id, crumb, skipped or {}) is None:
                trial = good[:i] + [new] + good[i + 1:]
                if i not in contained_answers(trial):
                    good = trial
                    stats["coerced"]["retarget_term"] = stats["coerced"].get("retarget_term", 0) + 1
        bad = set(contained_answers(good))
    if not bad: return good
    stats["dropped"]["shared_answer"] = stats["dropped"].get("shared_answer", 0) + len(bad)
    return [c for i, c in enumerate(good) if i not in bad]


def _drop_ambiguous(good, stats):
    """After repair: keep the first card (source order) of each identical-cue group and drop the rest."""
    if not ambiguous_indexes(good): return good
    seen, keep = set(), []
    for c in sorted(good, key=_sort_key):
        sig = _cue_sig(c)
        if sig and sig in seen:
            stats["dropped"]["ambiguous_cue"] = stats["dropped"].get("ambiguous_cue", 0) + 1
            continue
        seen.add(sig); keep.append(c)
    return keep


def run_v1(text, card_type="cloze", focus="", transport=None):
    kind = _kind_name(card_type)
    pack = PROMPTS[kind]
    focus = ankigen.sanitize_focus(focus) or "none"
    lines = prepare_lines(text)
    title = document_title(lines)
    chunks = [c for c in chunk_lines(lines) if c[1]]
    stats = {"chunks": 0, "schema_first_pass": 0, "schema_retry": 0, "schema_fail": 0, "cards_in": 0,
             "pass_before_repair": 0, "reject_before": {}, "dropped": {}, "repair_calls": 0, "cover_calls": 0,
             "cover_cards": 0, "chunk_splits": 0, "repair_schema_retry": 0, "ungrounded_final": 0, "fingerprints": [],
             "coerced": {}}
    raw = []
    skipped_all = {}
    for n, (crumb, chunk) in enumerate(chunks, 1):
        cards, _by, skipped = _run_chunk(pack, kind, crumb, chunk, n, len(chunks), title, focus, transport, stats)
        for c in sorted(cards, key=_sort_key):
            c["_order"] = len(raw)
            raw.append(c)
        skipped_all.update(skipped)
    kept, removed = finalize_cards(raw, lines, kind, stats)
    by_id = {lid: (lid, ind, text) for lid, ind, text in lines}
    notes = []
    for c in kept:
        widened = deepen_quote(c.get("source_quote") or "", c.get("source_lines") or [], by_id)
        if widened and widened != (c.get("source_quote") or ""):
            c["source_quote"] = widened
            stats["coerced"]["deepen_quote"] = stats["coerced"].get("deepen_quote", 0) + 1
        note = _to_note(c, kind)
        note["_order"] = c.get("_order", 0)
        note.update({k: c[k] for k in c if k in ("text_before", "text_after", "cloze", "front", "back", "source_quote", "answer_kind", "id")})
        notes.append(note)
    fact_n, fact_hit, pct = coverage_of(lines, notes)
    cited = set()
    for c in notes: cited.update(c.get("source_lines") or [])
    gaps = [lid for lid, _, _ in lines if lid not in cited and lid not in skipped_all]
    fact_gaps = [lid for lid, _, text in lines if lid not in cited and lid not in skipped_all and is_fact_bearing(text)]
    attempted = stats["chunks"] + stats["schema_fail"]
    stats.update(lines=len(lines), fact_lines=fact_n, fact_lines_covered=fact_hit, coverage_pct=pct,
                 silent_gap_lines=len(gaps), silent_fact_gaps=len(fact_gaps), duplicates_removed=len(removed),
                 final_cards=len(notes), prompt_version=pack["version"], prompt_sha=pack["sha"],
                 schema_valid_after_retry_pct=round(100.0 * stats["chunks"] / attempted, 1) if attempted else 100.0)
    _log("prompt_v1_counts", prompt_version=pack["version"], prompt_sha=pack["sha"], prep_version=PREP_VERSION, model=MODEL,
         cards_in=stats["cards_in"], pass_before_repair=stats["pass_before_repair"], reject_before=stats["reject_before"],
         dropped=stats["dropped"], repair_calls=stats["repair_calls"], cover_calls=stats["cover_calls"], final_cards=len(notes),
         coverage_pct=pct, fact_lines=fact_n, fact_lines_covered=fact_hit, silent_fact_gaps=len(fact_gaps),
         system_fingerprint=(stats["fingerprints"] or [""])[-1])
    return {"kept": notes, "lines": lines, "stats": stats, "skipped": skipped_all}


def generate_deck_v1(text, card_type="cloze", out_path=None, deck_name="Notes2Deck", focus="", doc_name="", figures=None):
    import tempfile
    if card_type == "both":
        raise PromptV1Error("Cloze and Basic together is unavailable")
    kind = _kind_name(card_type)
    for k in ankigen.USAGE: ankigen.USAGE[k] = 0
    if not os.environ.get("XAI_API_KEY"):
        raise PromptV1Error("XAI_API_KEY is required for prompts v1")
    rep = run_v1(text, kind, focus)
    from figures import attach_figures, media_for
    from tables import attach_tables
    attach_tables(rep["kept"], text)
    attach_figures(rep["kept"], figures or [])
    out_path = out_path or tempfile.mkstemp(suffix=".apkg", prefix="notes2deck_")[1]
    ankigen.build(rep["kept"], deck_name, out_path, doc_name=doc_name, media=media_for(rep["kept"], figures or []))
    pi, po = ankigen.PRICES.get(MODEL, (0, 0))
    pc = CACHED_PRICE.get(MODEL, pi)
    cached = ankigen.USAGE.get("cached", 0)
    cost = ((ankigen.USAGE["in"] - cached) * pi + cached * pc + ankigen.USAGE["out"] * po) / 1e6
    st = rep["stats"]
    fp = (st["fingerprints"] or [None])[-1]
    rule_pass = round(100 * st["pass_before_repair"] / st["cards_in"], 1) if st["cards_in"] else 100.0
    fmt = round(100 * st["schema_first_pass"] / st["chunks"], 1) if st["chunks"] else 0.0
    summary = {
        "model": MODEL, "card_type": "qa" if kind == "basic" else "cloze", "beta": False,
        "prompt_version": st["prompt_version"], "prompt_sha": st["prompt_sha"], "prep_version": PREP_VERSION,
        "system_fingerprint": fp, "llm_calls": ankigen.USAGE["calls"], "generated": st["cards_in"],
        "final_cards": len(rep["kept"]), "note_count": len(rep["kept"]), "coverage_pct": st["coverage_pct"],
        "fact_lines": st["fact_lines"], "fact_lines_covered": st["fact_lines_covered"],
        "source_units": st["fact_lines"], "schema_first_pass_pct": fmt, "rule_pass_before_repair_pct": rule_pass,
        "reject_before": st["reject_before"], "dropped": st["dropped"], "repair_calls": st["repair_calls"],
        "duplicates_removed": st["duplicates_removed"], "ungrounded_final": st["ungrounded_final"],
        "silent_fact_gaps": st["silent_fact_gaps"], "cover_calls": st.get("cover_calls", 0),
        "schema_valid_after_retry_pct": st.get("schema_valid_after_retry_pct"), "tokens_in": ankigen.USAGE["in"], "tokens_out": ankigen.USAGE["out"],
        "reasoning_tokens": ankigen.USAGE["reasoning"], "est_cost_usd": round(cost, 6), "apkg": out_path,
        "pipeline": "prompts_v1",
        # After the .apkg is written. Explaining gaps must not change the file or the cards.
        "uncovered_lines": uncovered_fact_lines(rep["lines"], rep["kept"], rep.get("skipped")),
    }
    return out_path, {"kept": rep["kept"], "summary": summary, "stats": st, "lines": rep["lines"], "figures": figures or []}


def dedupe_views(cards):
    """Cheap exact / near-exact dedupe for cards that already went through accept_card (assemble)."""
    adapted = []
    for i, c in enumerate(cards):
        src = c.get("line_source") or c.get("source") or ""
        m = re.match(r"^(L\d{3,5}(?: L\d{3,5}){0,2}):\s*(.*)$", src, re.S)
        ids = m.group(1).split() if m else []
        quote = m.group(2) if m else src
        if c.get("type") == "cloze":
            text = c.get("text") or ""
            mm = re.search(r"\{\{c\d+::(.*?)(?:::[^}]*)?\}\}", text)
            if mm: before, cloze, after = text[:mm.start()], mm.group(1), text[mm.end():]
            else: before, cloze, after = text, c.get("answer") or "", ""
            item = {"type": "cloze", "text_before": before, "cloze": cloze, "text_after": after, "source_lines": ids, "source_quote": quote}
        else:
            item = {"type": "qa", "front": c.get("front") or "", "back": c.get("back") or "", "source_lines": ids, "source_quote": quote}
        item["_order"] = i
        item["_raw"] = c
        adapted.append(item)
    kept, removed = dedupe_cards(adapted)
    return [c["_raw"] for c in kept], [c["_raw"] for c in removed]
