"""Turn print-to-PDF line wraps back into sentences, and drop lines that are not study material.
Wikipedia's print layout breaks sentences every few words, and the page chrome (infobox URLs,
figure labels, a password-manager popup) was being counted as lines the deck had to cover."""
import re

# A wrapped line often ends on a small word. Join it to the next line when that next line
# continues the sentence. Short label lines ("Part of Cell") stay separate.
_DANGLING = re.compile(
    r"(?i)(?:\b(?:of|a|an|the|by|in|on|at|to|for|with|and|or|as|from|into|that|which|von|de|"
    r"their|its|than|via|per|between|through|during|without|within|about|over|under|after|"
    r"before|across|such)|,|-)$"
)
_JUNK = re.compile(r"(?i)1password|save credit card|unlock 1password")
_URL = re.compile(r"https?://\S+|www\.\S+", re.I)
_CAPTION = re.compile(r"(?i)^(diagram of|cross-sectional image of|components of a typical|animal cell diagram)\b")
# The animal-cell figure is a numbered legend (Nucleolus, Golgi, …), not the article.
_DIAGRAM = re.compile(
    r"(?i)^\d+\.\s+(?:nucleolus|nucleus|mitochondria|ribosome\b|vesicle|rough endoplasmic|golgi apparatus|"
    r"cytoskeleton|smooth endoplasmic|mitochondrion|vacuole|cytosol\b|lysosome|centrosome|cell membrane)\b"
)


def junk_line(s):
    """Infobox URLs, identifier rows, browser-extension chrome, figure captions, and diagram legends."""
    t = (s or "").strip()
    if not t: return False
    if _JUNK.search(t) or _CAPTION.search(t) or _DIAGRAM.search(t): return True
    if re.match(r"(?i)(?:pronunciation|latin)\b", t): return True
    if re.search(r"(?i)\b(mesh|fma)\b", t) and re.search(r"\d", t): return True
    if re.search(r"(?i)3d structure|to demonstrate the|comprises cytoplasm", t): return True
    if re.fullmatch(r"inner membrane", t): return True
    if re.search(r"(?i)(%[0-9A-Fa-f]{2}|\.(?:gov|org|edu|com|net)/|conceptid=)", t):
        residue = re.sub(r"(?i)\S*(?:%[0-9A-Fa-f]{2}|\.(?:gov|org|edu|com|net)/\S*|conceptid=\S*|https?://\S*)\S*", " ", t)
        if len(re.sub(r"\W", "", residue)) < 25: return True
    if _URL.search(t) and len(re.sub(r"\W", "", _URL.sub("", t))) < 20: return True
    return False


def _ends_sentence(s):
    s = re.sub(r"(?:\[\d+\])+\s*$", "", s or "").rstrip()
    return bool(re.search(r"[.!?…][\"')\]]*\s*$", s))


def _new_item(s):
    return bool(re.match(r"^(?:\d+\.\s+|#{1,6}\s+|[-*•]\s+)", s))


def clean_document(text):
    """Reflow hard wraps from a printed PDF and remove obvious non-content lines.
    A second pass is a no-op on text that is already one sentence per line."""
    raw = (text or "").replace("\r\n", "\n").replace("\r", "\n")
    lines = [ln.strip() for ln in raw.split("\n")]
    kept = []
    for s in lines:
        if s and junk_line(s): continue
        kept.append(s)
    out, buf = [], ""
    for s in kept:
        if not s:
            if buf:
                out.append(buf); buf = ""
            continue
        if not buf:
            buf = s
            continue
        if _ends_sentence(buf) or _new_item(s):
            out.append(buf); buf = s
            continue
        if buf.endswith("-") and re.match(r"^[A-Za-z]", s):
            buf = buf + s
            continue
        cont = bool(re.match(r"^[a-z(“\"']", s))
        dangling = len(buf) >= 20 and bool(_DANGLING.search(buf)) and bool(re.match(r"^[A-Z0-9]", s))
        # A name split by the printer ("coined by Carl" / "Benda"). Not a short heading ("Part of Cell").
        name_wrap = len(buf) >= 40 and bool(re.search(r"\b[A-Z][\w''\-]*$", buf)) and bool(re.match(r"^[A-Z]", s))
        # "Inner membrane" must not swallow the caption tail "inner membrane".
        heading = len(buf) < 40 and len(buf.split()) <= 4 and not re.search(r"[,;:.!?]", buf)
        if (cont or dangling or name_wrap) and not (heading and not dangling):
            buf = buf + " " + s
        else:
            out.append(buf); buf = s
    if buf: out.append(buf)
    # Joining can pull a caption fragment into a finished line. Drop those after the reflow.
    return "\n".join(ln for ln in out if not junk_line(ln)).strip()
