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
CHUNK_CHARS = 3500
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
SHORTHAND_RE = re.compile(r"->|→|\bw/(?![A-Za-z])|\baa'?s\b|\bthru\b|\bbtwn\b|\bbc\b|\bconc\b|~(?!\d)", re.I)
BARE_UNIT = re.compile(r"(?i)^(nm|mv|mm|kg|g|mg|ml|percent|%|ions sec|per second|ions/sec)$")
LINE_ID = re.compile(r"^L[0-9]{3,5}$")
_SHORT = [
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
    """Explicit PROMPTS_V1 wins. Otherwise preview is on and production is off."""
    raw = os.environ.get("PROMPTS_V1")
    if raw is not None and raw.strip() != "":
        return raw.strip().lower() in ("1", "true", "yes", "on")
    return os.environ.get("VERCEL_ENV") == "preview"


def _read(name):
    with open(os.path.join(PROMPT_DIR, name), encoding="utf-8") as f:
        return f.read()


def _manifest():
    with open(os.path.join(PROMPT_DIR, "manifest.json"), encoding="utf-8") as f:
        return json.load(f)


def _sha(system, user):
    return hashlib.sha256((system + user).encode("utf-8")).hexdigest()


def load_prompts():
    """Load the locked files and refuse to run if a byte has drifted from the manifest."""
    man = _manifest()
    basic_s, basic_u = _read("basic_v1.system.txt"), _read("basic_v1.user.txt")
    cloze_s, cloze_u = _read("cloze_v1.system.txt"), _read("cloze_v1.user.txt")
    basic_add, cloze_add = _read("basic_repair_v1.addon.txt"), _read("cloze_repair_v1.addon.txt")
    basic_ru, cloze_ru = _read("basic_repair_v1.user.txt"), _read("cloze_repair_v1.user.txt")
    basic_sys_r = basic_s + "\n\n" + basic_add
    cloze_sys_r = cloze_s + "\n\n" + cloze_add
    got = {
        "basic_v1": _sha(basic_s, basic_u),
        "cloze_v1": _sha(cloze_s, cloze_u),
        "basic_repair_v1": _sha(basic_sys_r, basic_ru),
        "cloze_repair_v1": _sha(cloze_sys_r, cloze_ru),
    }
    for k, h in got.items():
        if h != man["prompts"][k]:
            raise PromptV1Error(f"{k} prompt hash does not match the locked manifest")
    return {
        "basic": {"system": basic_s, "user": basic_u, "repair_system": basic_sys_r, "repair_user": basic_ru,
                  "sha": got["basic_v1"], "repair_sha": got["basic_repair_v1"], "version": "basic_v1"},
        "cloze": {"system": cloze_s, "user": cloze_u, "repair_system": cloze_sys_r, "repair_user": cloze_ru,
                  "sha": got["cloze_v1"], "repair_sha": got["cloze_repair_v1"], "version": "cloze_v1"},
    }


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
    id_pat = (r"^C[0-9]{1,4}[ab]?$" if repair else r"^C[0-9]{1,4}$") if cloze else (r"^B[0-9]{1,4}[ab]?$" if repair else r"^B[0-9]{1,4}$")
    kinds = sorted(CLOZE_KINDS if cloze else BASIC_KINDS)
    if cloze:
        props = {
            "id": {"type": "string", "pattern": id_pat},
            "text_before": {"type": "string", "maxLength": 200},
            "cloze": {"type": "string", "minLength": 1, "maxLength": 80},
            "text_after": {"type": "string", "maxLength": 200},
            "answer_kind": {"type": "string", "enum": kinds},
            "source_lines": {"type": "array", "minItems": 1, "maxItems": 3, "items": {"type": "string", "pattern": r"^L[0-9]{3,5}$"}},
            "source_quote": {"type": "string", "minLength": 3, "maxLength": 400},
        }
        required = ["id", "text_before", "cloze", "text_after", "answer_kind", "source_lines", "source_quote"]
    else:
        props = {
            "id": {"type": "string", "pattern": id_pat},
            "front": {"type": "string", "minLength": 15, "maxLength": 200},
            "back": {"type": "string", "minLength": 1, "maxLength": 80},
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


def _http(body, step):
    key = os.environ.get("XAI_API_KEY") or ""
    if not key: raise PromptV1Error("XAI_API_KEY is required for prompts v1", step=step)
    data = json.dumps(body).encode("utf-8")
    req = urllib.request.Request("https://api.x.ai/v1/chat/completions", data, {"Authorization": "Bearer " + key, "Content-Type": "application/json"})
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
    body = {
        "model": MODEL,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        "response_format": {"type": "json_schema", "json_schema": {"name": schema_name, "strict": True, "schema": schema}},
        "temperature": PARAMS["temperature"], "top_p": PARAMS["top_p"], "seed": PARAMS["seed"],
        "max_tokens": PARAMS["max_tokens"], "max_completion_tokens": PARAMS["max_tokens"],
    }
    _log("prompt_v1_request", prompt_version=version, prompt_sha=prompt_sha, prep_version=PREP_VERSION, model=MODEL,
         temperature=PARAMS["temperature"], top_p=PARAMS["top_p"], seed=PARAMS["seed"], max_tokens=PARAMS["max_tokens"],
         step=step, chunk=chunk_index)
    r = transport(body) if transport else _http(body, step)
    usage = r.get("usage") or {}
    rt = ((usage.get("completion_tokens_details") or {}).get("reasoning_tokens") or 0) or 0
    ankigen.USAGE["in"] += usage.get("prompt_tokens") or 0
    ankigen.USAGE["out"] += (usage.get("completion_tokens") or 0) + rt
    ankigen.USAGE["reasoning"] += rt
    ankigen.USAGE["calls"] += 1
    choice = (r.get("choices") or [{}])[0]
    finish = choice.get("finish_reason")
    fp = r.get("system_fingerprint") or ""
    _log("prompt_v1_response", prompt_version=version, prompt_sha=prompt_sha, model=MODEL, system_fingerprint=fp,
         finish_reason=finish, tokens_in=usage.get("prompt_tokens") or 0, tokens_out=usage.get("completion_tokens") or 0, step=step, chunk=chunk_index)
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


def parse_response(data, kind, repair, allowed_ids):
    """V1. Returns (cards, skipped_reasons, error). skipped_reasons maps a line id to its reason."""
    if not isinstance(data, dict): return [], {}, "schema"
    cards, skipped = data.get("cards"), data.get("skipped_lines")
    if not isinstance(cards, list) or not isinstance(skipped, list): return [], {}, "schema"
    if any(k for k in data.keys() if k not in ("cards", "skipped_lines")): return [], {}, "schema"
    id_re = re.compile(r"^C[0-9]{1,4}[ab]?$" if repair else r"^C[0-9]{1,4}$") if kind == "cloze" else re.compile(r"^B[0-9]{1,4}[ab]?$" if repair else r"^B[0-9]{1,4}$")
    kinds = CLOZE_KINDS if kind == "cloze" else BASIC_KINDS
    seen, out = set(), []
    for c in cards:
        if not isinstance(c, dict): return [], {}, "schema"
        cid = c.get("id")
        if not isinstance(cid, str) or not id_re.match(cid) or cid in seen: return [], {}, "schema"
        if repair and allowed_ids is not None and not _repair_id_ok(cid, allowed_ids): return [], {}, "schema"
        seen.add(cid)
        lines = c.get("source_lines")
        if not isinstance(lines, list) or not (1 <= len(lines) <= 3) or any(not isinstance(x, str) or not LINE_ID.match(x) for x in lines):
            return [], {}, "schema"
        quote = c.get("source_quote")
        if not isinstance(quote, str) or not (3 <= len(quote.strip()) <= 400): return [], {}, "schema"
        ak = c.get("answer_kind")
        if ak not in kinds: return [], {}, "schema"
        if kind == "cloze":
            before, cloze, after = c.get("text_before"), c.get("cloze"), c.get("text_after")
            if not all(isinstance(x, str) for x in (before, cloze, after)): return [], {}, "schema"
            if not (1 <= len(cloze.strip()) <= 80) or len(before) > 200 or len(after) > 200: return [], {}, "schema"
            item = {"id": cid, "type": "cloze", "text_before": before, "cloze": cloze.strip(), "text_after": after,
                    "answer_kind": ak, "source_lines": list(lines), "source_quote": quote.strip()}
        else:
            front, back, rev = c.get("front"), c.get("back"), c.get("reverse_of")
            if not isinstance(front, str) or not isinstance(back, str): return [], {}, "schema"
            if not (15 <= len(front.strip()) <= 200) or not (1 <= len(back.strip()) <= 80): return [], {}, "schema"
            if rev is not None and not isinstance(rev, str): return [], {}, "schema"
            item = {"id": cid, "type": "qa", "front": front.strip(), "back": back.strip(), "answer_kind": ak,
                    "source_lines": list(lines), "source_quote": quote.strip(), "reverse_of": rev}
        out.append(item)
    skip_reasons = {}
    for s in skipped:
        if not isinstance(s, dict): return [], {}, "schema"
        if s.get("reason") not in SKIP_REASONS or not isinstance(s.get("line"), str) or not LINE_ID.match(s["line"]):
            return [], {}, "schema"
        skip_reasons[s["line"]] = s["reason"]
    return out, skip_reasons, None


def _repair_id_ok(cid, allowed):
    base = re.sub(r"[ab]$", "", cid)
    return cid in allowed or base in allowed


def _joined(ids, by_id):
    return " ".join(by_id[i][2] for i in ids)


def _orphan(visible):
    if re.search(r"\b(the latter|the former|the above)\b", visible or "", re.I):
        return "dangling reference"
    text = visible or ""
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


def _answer_cap(kind, answer, ak):
    """Formulas and symbol-heavy equations are not held to the short-phrase cap."""
    if ak == "formula" or _symbolish(answer): return 20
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
    if hidden_nums and len(distinctive) <= 1:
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
    quote = norm_text(card.get("source_quote") or "")
    fact_join = norm_text(" ".join(by_id[i][2] for i in fact_ids)) if fact_ids else ""
    full_join = norm_text(_joined(sorted(ids, key=lambda i: int(i[1:])), by_id))
    if not quote or quote not in (fact_join or full_join):
        return "bad_citation", "source quote is not in a cited fact line"
    for i in ids:
        reason = skips.get(i)
        text = by_id[i][2]
        if is_logistics(text) or reason in ("todo", "logistics", "crossed_out", "caption_or_chrome"):
            return "logistics", "cites a logistics, TODO, or crossed-out line"
        if reason and reason != "heading" and not _is_context_line(i, by_id, skips):
            return "skipped_but_carded", "cites a line the model skipped"
    if not fact_ids:
        return "logistics", "no fact line cited"
    kind = card["type"]
    answer = card["cloze"] if kind == "cloze" else card["back"]
    context = _context_blob(ids, by_id, breadcrumb, skips)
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
    cue_w = [stem(w) for w in content_words(visible)]
    ground = " ".join(_joined(ids, by_id) for _ in (0,)) + " " + (breadcrumb or "")
    g_stems = {stem(w) for w in content_words(ground)}
    if not cue_w or sum(w in g_stems for w in cue_w) / len(cue_w) < 0.6:
        return "cue_not_grounded", "the cue is not grounded in the cited lines"
    if _leaks(answer, visible):
        return "answer_leak", "the answer appears in the visible cue"
    ak = card.get("answer_kind")
    cap = _answer_cap(kind, answer, ak)
    if kind == "cloze":
        wc, aw = word_count(sentence), word_count(answer)
        if not (6 <= wc <= 25) or not (1 <= aw <= cap):
            return "length", f"sentence {wc} words, cloze {aw} words"
    else:
        fw, bw = word_count(card.get("front")), word_count(answer)
        if not (4 <= fw <= 20) or not str(card.get("front") or "").rstrip().endswith("?") or not (1 <= bw <= cap):
            return "length", f"front {fw} words, back {bw} words"
    if ak == "formula" or _symbolish(answer) or ankigen.PAIR.fullmatch(answer.strip()) or ankigen.RANGE.fullmatch(answer.strip()):
        pass
    elif ak == "set":
        items = _multi_items(answer)
        if not (1 <= len(items) <= 3 and all(word_count(i) <= 3 for i in items)):
            return "multi_item", "set answer is too long"
    elif len(_multi_items(answer)) > 1 or _slash_list(answer) or ";" in answer or re.search(r"\s\+\s", answer):
        return "multi_item", "answer holds more than one item"
    if kind != "cloze":
        front = card.get("front") or ""
        if YES_START.match(front.strip()) or norm_text(answer) in ("yes", "no", "true", "false"):
            return "yes_no", "yes/no question or answer"
    if kind == "cloze" and _weak(answer):
        return "weak_target", "cloze is a filler, generic noun, unit, or hedge"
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
    cues = [cue_key(c) for c in cards]
    ans = [answer_key(c) for c in cards]
    parent = list(range(len(cards)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i in range(len(cards)):
        for j in range(i + 1, len(cards)):
            if not cues[i] or not cues[j] or ans[i] == ans[j]: continue
            sim = 1.0 if cues[i] == cues[j] else SequenceMatcher(None, cues[i], cues[j]).ratio()
            if sim >= 0.9:
                parent[find(i)] = find(j)
    groups = {}
    for i in range(len(cards)):
        groups.setdefault(find(i), []).append(i)
    bad = []
    for ix in groups.values():
        if len(ix) >= 2 and len({ans[i] for i in ix}) >= 2:
            bad.extend(ix)
    return sorted(set(bad))


def card_score(card):
    if card.get("type") == "cloze":
        sent = (card.get("text_before") or "") + (card.get("cloze") or "") + (card.get("text_after") or "")
    else:
        sent = card.get("front") or ""
    return -abs(word_count(sent) - 14)


def is_duplicate(a, b):
    aa, bb = answer_key(a), answer_key(b)
    if not aa or not bb: return False
    same_line = bool(set(a.get("source_lines") or []) & set(b.get("source_lines") or []))
    ans_sim = 1.0 if aa == bb else SequenceMatcher(None, aa, bb).ratio()
    if aa == bb and same_line: return True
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
    if kind == "cloze":
        text = card["text_before"] + "{{c1::" + card["cloze"] + "}}" + card["text_after"]
        return {"type": "cloze", "text": text, "answer": card["cloze"], "source": source, "tags": ["n2d::cloze_v1"],
                "source_lines": list(card["source_lines"])}
    return {"type": "qa", "front": card["front"], "back": card["back"], "answer": card["back"], "source": source,
            "tags": ["n2d::basic_v1"], "source_lines": list(card["source_lines"])}


def _cited_payload(card, by_id, breadcrumb):
    return {"card": {k: v for k, v in card.items() if not k.startswith("_")},
            "reject_code": card.get("_code"), "reject_detail": card.get("_detail"),
            "cited_lines": {i: by_id[i][2] for i in card["source_lines"] if i in by_id},
            "heading_breadcrumb": breadcrumb}


def _original_lines(cid, originals):
    base = re.sub(r"[ab]$", "", cid)
    src = originals.get(cid) or originals.get(base)
    return set(src["source_lines"]) if src else None


def _generate_once(pack, user, schema, name, step, chunk_index, transport):
    parsed, fp, err = call_model(pack["system"] if step == "generate" else pack["repair_system"], user, schema, name,
                                 pack["version"] if step == "generate" else pack["version"].replace("_v1", "_repair_v1"),
                                 pack["sha"] if step == "generate" else pack["repair_sha"], step, chunk_index, transport)
    return parsed, fp, err


def _run_chunk(pack, kind, crumb, chunk, chunk_index, chunk_count, title, focus, transport, stats):
    by_id = {lid: (lid, indent, text) for lid, indent, text in chunk}
    numbered = "\n".join(f"{lid} | {indent}{text}" for lid, indent, text in chunk)
    user = fill_template(pack["user"], document_title=title, chunk_index=chunk_index, chunk_count=chunk_count,
                         heading_breadcrumb_or_none=_safe(crumb, "none", 400), sanitized_focus_or_none=focus or "none",
                         numbered_lines=numbered)
    schema = _schema(kind, repair=False)
    name = "n2d_" + pack["version"]
    parsed, fp, err = _generate_once(pack, user, schema, name, "generate", chunk_index, transport)
    cards, skipped, schema_err = parse_response(parsed, kind, False, None) if parsed is not None else ([], {}, err or "schema")
    if schema_err:
        stats["schema_retry"] += 1
        parsed, fp, err = _generate_once(pack, user, schema, name, "generate", chunk_index, transport)
        cards, skipped, schema_err = parse_response(parsed, kind, False, None) if parsed is not None else ([], {}, err or "schema")
        if schema_err:
            stats["schema_fail"] += 1
            raise PromptV1Error("model output did not match the schema", step="generate")
    else:
        stats["schema_first_pass"] += 1
    if fp: stats["fingerprints"].append(fp)
    stats["chunks"] += 1
    good, repair = [], []
    for c in cards:
        stats["cards_in"] += 1
        hit = validate_card(c, by_id, crumb, skipped)
        if not hit:
            good.append(c); stats["pass_before_repair"] += 1; continue
        code, detail = hit
        stats["reject_before"][code] = stats["reject_before"].get(code, 0) + 1
        if code in ("logistics", "skipped_but_carded"):
            stats["dropped"][code] = stats["dropped"].get(code, 0) + 1
            continue
        c["_code"], c["_detail"] = code, detail
        repair.append(c)
    amb = ambiguous_indexes(good + repair)
    if amb:
        pool = good + repair
        for i in amb:
            c = pool[i]
            # A card already rejected keeps its first code and is already in the repair batch.
            if c not in good: continue
            good.remove(c)
            stats["pass_before_repair"] -= 1
            c["_code"], c["_detail"] = "ambiguous_cue", "siblings share a cue and differ in the answer"
            repair.append(c)
            stats["reject_before"]["ambiguous_cue"] = stats["reject_before"].get("ambiguous_cue", 0) + 1
    if repair:
        stats["repair_calls"] += 1
        originals = {}
        for c in repair:
            originals[c["id"]] = c
        payload = json.dumps([_cited_payload(c, by_id, crumb) for c in repair], ensure_ascii=False)
        ruser = fill_template(pack["repair_user"], rejected_json=payload)
        rschema = _schema(kind, repair=True)
        rname = "n2d_" + pack["version"].replace("_v1", "_repair_v1")
        fixed, kept_ids, schema_ok = [], set(originals), False
        for _try in range(2):
            parsed, fp, err = _generate_once(pack, ruser, rschema, rname, "repair", chunk_index, transport)
            if fp: stats["fingerprints"].append(fp)
            rcards, _, schema_err = parse_response(parsed, kind, True, kept_ids) if parsed is not None else ([], {}, err or "schema")
            if not schema_err:
                fixed, schema_ok = rcards, True
                break
            stats["repair_schema_retry"] += 1
        if not schema_ok:
            stats["dropped"]["repair_schema"] = stats["dropped"].get("repair_schema", 0) + len(repair)
        else:
            returned = set()
            for c in fixed:
                returned.add(c["id"])
                returned.add(re.sub(r"[ab]$", "", c["id"]))
            for cid in originals:
                base = re.sub(r"[ab]$", "", cid)
                if cid not in returned and base not in returned:
                    stats["dropped"]["repair_omitted"] = stats["dropped"].get("repair_omitted", 0) + 1
        for c in fixed:
            allowed = _original_lines(c["id"], originals)
            if allowed is None or not set(c["source_lines"]) <= allowed:
                stats["dropped"]["repair_new_lines"] = stats["dropped"].get("repair_new_lines", 0) + 1
                continue
            hit = validate_card(c, by_id, crumb, skipped)
            if hit:
                stats["dropped"][hit[0]] = stats["dropped"].get(hit[0], 0) + 1
                continue
            good.append(c)
        still = ambiguous_indexes(good)
        if still:
            drop_ids = {good[i]["id"] for i in still}
            # Originally accepted cards were not in the repair set. Drop only cards that
            # came back from repair and still share a cue with a sibling.
            repaired_ids = {c["id"] for c in fixed}
            keep, gone = [], []
            for c in good:
                if c["id"] in drop_ids and c["id"] in repaired_ids:
                    gone.append(c)
                else:
                    keep.append(c)
            # If an original pair is still ambiguous, both were sent to repair, so both
            # ids are repaired ids and both drop. That leaves no identical-cue siblings.
            if ambiguous_indexes(keep):
                bad = {keep[i]["id"] for i in ambiguous_indexes(keep)}
                gone.extend(c for c in keep if c["id"] in bad)
                keep = [c for c in keep if c["id"] not in bad]
            for c in gone:
                stats["dropped"]["ambiguous_cue"] = stats["dropped"].get("ambiguous_cue", 0) + 1
            good = keep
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


def run_v1(text, card_type="cloze", focus="", transport=None):
    kind = _kind_name(card_type)
    pack = PROMPTS[kind]
    focus = ankigen.sanitize_focus(focus) or "none"
    lines = prepare_lines(text)
    title = document_title(lines)
    chunks = [c for c in chunk_lines(lines) if c[1]]
    stats = {"chunks": 0, "schema_first_pass": 0, "schema_retry": 0, "schema_fail": 0, "cards_in": 0,
             "pass_before_repair": 0, "reject_before": {}, "dropped": {}, "repair_calls": 0,
             "repair_schema_retry": 0, "ungrounded_final": 0, "fingerprints": []}
    raw = []
    skipped_all = {}
    for n, (crumb, chunk) in enumerate(chunks, 1):
        cards, _by, skipped = _run_chunk(pack, kind, crumb, chunk, n, len(chunks), title, focus, transport, stats)
        for c in cards:
            c["_order"] = len(raw)
            raw.append(c)
        skipped_all.update(skipped)
    kept, removed = dedupe_cards(raw)
    for c in removed:
        stats["dropped"]["duplicate"] = stats["dropped"].get("duplicate", 0) + 1
    notes = []
    for c in kept:
        note = _to_note(c, kind)
        note["_order"] = c.get("_order", 0)
        # Keep the internal fields for scoring, and the Anki fields for build().
        note.update({k: c[k] for k in c if k in ("text_before", "text_after", "cloze", "front", "back", "source_quote", "answer_kind", "id")})
        notes.append(note)
    fact_n, fact_hit, pct = coverage_of(lines, notes)
    cited = set()
    for c in notes: cited.update(c.get("source_lines") or [])
    # V15: a line the model neither cited nor listed in skipped_lines.
    gaps = [lid for lid, _, _ in lines if lid not in cited and lid not in skipped_all]
    fact_gaps = [lid for lid, _, text in lines if lid not in cited and lid not in skipped_all and is_fact_bearing(text)]
    stats.update(lines=len(lines), fact_lines=fact_n, fact_lines_covered=fact_hit, coverage_pct=pct,
                 silent_gap_lines=len(gaps), silent_fact_gaps=len(fact_gaps), duplicates_removed=len(removed),
                 final_cards=len(notes), prompt_version=pack["version"], prompt_sha=pack["sha"])
    _log("prompt_v1_counts", prompt_version=pack["version"], prompt_sha=pack["sha"], prep_version=PREP_VERSION, model=MODEL,
         cards_in=stats["cards_in"], pass_before_repair=stats["pass_before_repair"], reject_before=stats["reject_before"],
         dropped=stats["dropped"], repair_calls=stats["repair_calls"], final_cards=len(notes), coverage_pct=pct,
         fact_lines=fact_n, fact_lines_covered=fact_hit, silent_fact_gaps=len(fact_gaps),
         system_fingerprint=(stats["fingerprints"] or [""])[-1])
    return {"kept": notes, "lines": lines, "stats": stats, "skipped": skipped_all}


def generate_deck_v1(text, card_type="cloze", out_path=None, deck_name="Notes2Deck", focus=""):
    import tempfile
    if card_type == "both":
        raise PromptV1Error("Cloze and Basic together is unavailable")
    kind = _kind_name(card_type)
    for k in ankigen.USAGE: ankigen.USAGE[k] = 0
    if not os.environ.get("XAI_API_KEY"):
        raise PromptV1Error("XAI_API_KEY is required for prompts v1")
    rep = run_v1(text, kind, focus)
    out_path = out_path or tempfile.mkstemp(suffix=".apkg", prefix="notes2deck_")[1]
    ankigen.build(rep["kept"], deck_name, out_path)
    pi, po = ankigen.PRICES.get(MODEL, (0, 0))
    cost = (ankigen.USAGE["in"] * pi + ankigen.USAGE["out"] * po) / 1e6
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
        "silent_fact_gaps": st["silent_fact_gaps"], "tokens_in": ankigen.USAGE["in"], "tokens_out": ankigen.USAGE["out"],
        "reasoning_tokens": ankigen.USAGE["reasoning"], "est_cost_usd": round(cost, 6), "apkg": out_path,
        "pipeline": "prompts_v1",
    }
    return out_path, {"kept": rep["kept"], "summary": summary, "stats": st, "lines": rep["lines"]}


def dedupe_views(cards):
    """Cheap exact / near-exact dedupe for cards that already went through accept_card (assemble)."""
    adapted = []
    for i, c in enumerate(cards):
        src = c.get("source") or ""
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
