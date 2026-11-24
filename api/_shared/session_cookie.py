"""Open an Auth.js v5 session cookie (JWE A256CBC-HS512, HKDF from AUTH_SECRET).

The salt is the cookie name, matching @auth/core jwt.ts. Used by the PDF extract
function, which does not run inside Next.js and so cannot call auth()."""
import base64, hashlib, hmac, json, os, time, urllib.parse
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives import hashes

COOKIE_NAMES = ("__Secure-authjs.session-token", "authjs.session-token")
CLOCK_SKEW = 15

def auth_secret():
    secret = os.environ.get("AUTH_SECRET") or ""
    if secret:
        return secret
    if os.environ.get("VERCEL"):
        return ""
    return "dev-only-auth-secret"

def _b64url(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()

def _b64url_decode(text):
    pad = "=" * (-len(text) % 4)
    return base64.urlsafe_b64decode(text + pad)

def derive_key(secret, salt):
    return HKDF(
        algorithm=hashes.SHA256(),
        length=64,
        salt=salt.encode(),
        info=f"Auth.js Generated Encryption Key ({salt})".encode(),
    ).derive(secret.encode())

def _unpad(padded):
    if not padded:
        return None
    n = padded[-1]
    if n < 1 or n > 16 or padded[-n:] != bytes([n]) * n:
        return None
    return padded[:-n]

def seal(claims, secret, salt, ttl=3600):
    """Test helper. Auth.js sets its own header kid; decrypt accepts either shape."""
    now = int(time.time())
    payload = {"iat": now, "exp": now + ttl, "jti": "test", **claims}
    key = derive_key(secret, salt)
    mac_key, enc_key = key[:32], key[32:]
    iv = os.urandom(16)
    body = json.dumps(payload, separators=(",", ":")).encode()
    pad = 16 - (len(body) % 16)
    encryptor = Cipher(algorithms.AES(enc_key), modes.CBC(iv)).encryptor()
    ct = encryptor.update(body + bytes([pad]) * pad) + encryptor.finalize()
    header = _b64url(json.dumps({"alg": "dir", "enc": "A256CBC-HS512"}, separators=(",", ":")).encode())
    al = (len(header) * 8).to_bytes(8, "big")
    tag = hmac.new(mac_key, header.encode() + iv + ct + al, hashlib.sha512).digest()[:32]
    return ".".join([header, "", _b64url(iv), _b64url(ct), _b64url(tag)])

def open_jwe(token, secret, salt):
    parts = token.split(".")
    if len(parts) != 5 or parts[1] or not secret:
        return None
    header, _, iv_b, ct_b, tag_b = parts
    try:
        protected = json.loads(_b64url_decode(header))
        if protected.get("enc") not in ("A256CBC-HS512", None):
            return None
        if protected.get("alg") not in ("dir", None):
            return None
        iv, ct, tag = _b64url_decode(iv_b), _b64url_decode(ct_b), _b64url_decode(tag_b)
    except Exception:
        return None
    if len(iv) != 16 or len(tag) != 32:
        return None
    key = derive_key(secret, salt)
    mac_key, enc_key = key[:32], key[32:]
    al = (len(header) * 8).to_bytes(8, "big")
    mac = hmac.new(mac_key, header.encode() + iv + ct + al, hashlib.sha512).digest()
    if not hmac.compare_digest(mac[:32], tag):
        return None
    decryptor = Cipher(algorithms.AES(enc_key), modes.CBC(iv)).decryptor()
    try:
        plain = _unpad(decryptor.update(ct) + decryptor.finalize())
        data = json.loads(plain or b"")
    except Exception:
        return None
    if not isinstance(data, dict):
        return None
    try:
        exp = float(data.get("exp") or 0)
    except (TypeError, ValueError):
        return None
    if exp < time.time() - CLOCK_SKEW:
        return None
    return data

def _cookies(header):
    out = {}
    for part in (header or "").split(";"):
        if "=" not in part:
            continue
        name, value = part.split("=", 1)
        name, value = name.strip(), value.strip()
        if len(value) >= 2 and value[0] == value[-1] == '"':
            value = value[1:-1]
        out[name] = urllib.parse.unquote(value)
    return out

def _suffix(name):
    tail = name.rsplit(".", 1)[-1]
    return int(tail) if tail.isdigit() else 0

def session_from_cookie(cookie_header):
    """Return the decrypted session payload, or None when signed out or the cookie is bad."""
    secret = auth_secret()
    if not secret:
        return None
    found = _cookies(cookie_header)
    for name in COOKIE_NAMES:
        parts = [(k, v) for k, v in found.items() if k == name or k.startswith(name + ".")]
        if not parts:
            continue
        parts.sort(key=lambda item: _suffix(item[0]))
        token = "".join(value for _, value in parts)
        opened = open_jwe(token, secret, name)
        if opened:
            return opened
    return None
