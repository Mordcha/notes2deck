// Privacy scrubber for Sentry events. Notes, documents, card text, prompts, and
// emails must never leave the process. Keep error type, stack frames, route, and status.
// Protocol fields (event id, timestamps, sdk, runtime/os, trace ids, exception type,
// mechanism, frame location) stay intact so ingest will accept the event. The exception
// message is replaced with the error type, or "Error", and never keeps note text.
// The Python copy lives in api/_shared/sentry_scrub.py. Keep the two in sync.

const IDENT = /^[A-Za-z0-9_.:-]{1,80}$/;

const DROP_KEYS = new Set([
  "text", "note", "notes", "content", "document", "doc_name", "body",
  "prompt", "prompts", "system_prompt", "user_prompt", "cards", "card",
  "front", "back", "answer", "cloze", "email", "e-mail", "mail",
  "data_base64", "focus", "ticket", "password", "secret", "token",
  "api_key", "xai_body", "input", "output", "html", "subject",
  "authorization", "cookie", "cookies", "headers", "query_string",
  "vars", "ip_address", "username", "dsn", "pre_context", "post_context",
  "context_line", "request_body", "response_body", "apkg", "apkg_base64",
]);

const FILE_KEYS = new Set(["filename", "abs_path", "module"]);
const IDENT_KEYS = new Set([
  "type", "function", "method", "category", "level", "platform",
  "environment", "release", "log_event", "event", "err", "name", "handled",
]);

type Crumb = { category?: string };

function safePath(value: string): string {
  let path = value.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) {
    try {
      path = new URL(path).pathname || "/";
    } catch {
      return "[scrubbed]";
    }
  } else {
    path = path.split("?")[0].split("#")[0];
  }
  if (!path.startsWith("/")) path = `/${path}`;
  if (path.includes("@") || path.length > 200 || /\s/.test(path)) return "[scrubbed]";
  return path;
}

function safeTransaction(value: string): string {
  const space = value.indexOf(" ");
  if (space > 0) {
    const method = value.slice(0, space);
    const path = safePath(value.slice(space + 1));
    if (IDENT.test(method) && path.startsWith("/")) return `${method} ${path}`;
    return "[scrubbed]";
  }
  const path = safePath(value);
  return path.startsWith("/") ? path : "[scrubbed]";
}

function keepIdent(value: string): string {
  return IDENT.test(value) && !value.includes("@") ? value : "[scrubbed]";
}

function keepFile(value: string): string {
  if (value.length > 240 || value.includes("@") || /\s/.test(value) || value.includes("://")) return "[scrubbed]";
  return value;
}

function asTimestamp(value: unknown): unknown {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  return value;
}

/** Event, breadcrumb, and span clocks are protocol. extra.timestamp is user content. */
function protocolClock(key: string | null, parent: string | null): boolean {
  if (key === null && parent === null) return true;
  if (key === "breadcrumbs" && parent === null) return true;
  if (key === "values" && parent === "breadcrumbs") return true;
  if ((key === "spans" || key === "span") && parent === null) return true;
  return false;
}

function safeExceptionValue(entry: Record<string, unknown>): string {
  const kind = entry.type;
  return typeof kind === "string" && IDENT.test(kind) && !kind.includes("@") ? kind : "Error";
}

const TRACE_ID = /^[a-fA-F0-9]{32}$/;
const SPAN_ID = /^[a-fA-F0-9]{16}$/;
const TOP_KEYS = ["event_id", "platform", "level", "release", "environment", "server_name"] as const;
const SDK_KEYS = ["name", "version", "integrations", "packages"] as const;
const FRAME_KEYS = ["filename", "function", "lineno"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function scrubString(key: string | null, value: string, parentKey: string | null): string {
  const lk = (key || "").toLowerCase();
  if (lk === "url" || lk === "path" || lk === "route" || lk === "routepath") return safePath(value);
  if (lk === "transaction") return safeTransaction(value);
  if (FILE_KEYS.has(lk)) return keepFile(value);
  if (lk === "value") return "[scrubbed]";
  if (lk === "message") return parentKey === null ? keepIdent(value) : "[scrubbed]";
  if (lk === "status" || lk === "status_code") return keepIdent(value);
  if (IDENT_KEYS.has(lk)) return keepIdent(value);
  return "[scrubbed]";
}

function walk(value: unknown, key: string | null, parentKey: string | null): unknown {
  if (value == null || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") return scrubString(key, value, parentKey);
  if (Array.isArray(value)) return value.map((item) => walk(item, key, parentKey));
  if (typeof value === "object") {
    const keepTimes = protocolClock(key, parentKey);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const lk = k.toLowerCase();
      if (lk === "user") continue;
      if (keepTimes && (lk === "timestamp" || lk === "start_timestamp")) {
        out[k] = asTimestamp(v);
        continue;
      }
      if (DROP_KEYS.has(lk) || (key === "request" && (lk === "data" || lk === "env"))) {
        out[k] = "[scrubbed]";
        continue;
      }
      out[k] = walk(v, k, key);
    }
    return out;
  }
  return "[scrubbed]";
}

function copyKeys(src: Record<string, unknown>, dst: Record<string, unknown>, keys: readonly string[]) {
  for (const k of keys) if (k in src) dst[k] = src[k];
}

function restoreFrames(original: unknown, scrubbed: unknown) {
  if (!isRecord(original) || !isRecord(scrubbed)) return;
  const oFrames = original.frames;
  const sFrames = scrubbed.frames;
  if (!Array.isArray(oFrames) || !Array.isArray(sFrames)) return;
  const n = Math.min(oFrames.length, sFrames.length);
  for (let i = 0; i < n; i++) {
    const o = oFrames[i];
    const s = sFrames[i];
    if (isRecord(o) && isRecord(s)) copyKeys(o, s, FRAME_KEYS);
  }
}

function restoreException(original: unknown, scrubbed: unknown) {
  if (!isRecord(original) || !isRecord(scrubbed)) return;
  const oVals = original.values;
  const sVals = scrubbed.values;
  if (!Array.isArray(oVals) || !Array.isArray(sVals)) return;
  const n = Math.min(oVals.length, sVals.length);
  for (let i = 0; i < n; i++) {
    const o = oVals[i];
    const s = sVals[i];
    if (!isRecord(o) || !isRecord(s)) continue;
    if ("type" in o) s.type = o.type;
    if ("mechanism" in o) s.mechanism = o.mechanism;
    s.value = safeExceptionValue(o);
    restoreFrames(o.stacktrace, s.stacktrace);
  }
}

function restoreTrace(original: Record<string, unknown>, scrubbed: Record<string, unknown>) {
  for (const [k, pat] of [["trace_id", TRACE_ID], ["span_id", SPAN_ID], ["parent_span_id", SPAN_ID]] as const) {
    if (!(k in original)) continue;
    const v = original[k];
    if (v == null || (typeof v === "string" && pat.test(v))) scrubbed[k] = v;
  }
  for (const k of ["op", "status", "origin"] as const) {
    const v = original[k];
    if (typeof v === "string" && IDENT.test(v) && !v.includes("@")) scrubbed[k] = v;
  }
}

function restoreProtocol(original: unknown, scrubbed: unknown) {
  if (!isRecord(original) || !isRecord(scrubbed)) return;
  copyKeys(original, scrubbed, TOP_KEYS);
  for (const k of ["timestamp", "start_timestamp"] as const) {
    if (k in original) scrubbed[k] = asTimestamp(original[k]);
  }
  if (isRecord(original.sdk)) {
    const sdk = isRecord(scrubbed.sdk) ? scrubbed.sdk : {};
    scrubbed.sdk = sdk;
    copyKeys(original.sdk, sdk, SDK_KEYS);
  }
  if (isRecord(original.contexts)) {
    const contexts = isRecord(scrubbed.contexts) ? scrubbed.contexts : {};
    scrubbed.contexts = contexts;
    for (const k of ["runtime", "os"] as const) {
      if (k in original.contexts) contexts[k] = original.contexts[k];
    }
    if (isRecord(original.contexts.trace)) {
      const trace = isRecord(contexts.trace) ? contexts.trace : {};
      contexts.trace = trace;
      restoreTrace(original.contexts.trace, trace);
    }
  }
  restoreException(original.exception, scrubbed.exception);
  if (isRecord(original.threads) && isRecord(scrubbed.threads)) {
    const oVals = original.threads.values;
    const sVals = scrubbed.threads.values;
    if (Array.isArray(oVals) && Array.isArray(sVals)) {
      const n = Math.min(oVals.length, sVals.length);
      for (let i = 0; i < n; i++) {
        const o = oVals[i];
        const s = sVals[i];
        if (isRecord(o) && isRecord(s)) restoreFrames(o.stacktrace, s.stacktrace);
      }
    }
  }
}

function dropConsoleCrumbs(crumbs: unknown): unknown {
  if (Array.isArray(crumbs)) {
    return crumbs.filter((c) => !c || typeof c !== "object" || (c as { category?: string }).category !== "console");
  }
  if (crumbs && typeof crumbs === "object" && Array.isArray((crumbs as { values?: unknown }).values)) {
    const box = crumbs as { values: unknown[] };
    box.values = box.values.filter((c) => !c || typeof c !== "object" || (c as { category?: string }).category !== "console");
  }
  return crumbs;
}

/** Returns null when the event cannot be scrubbed, so the caller drops it instead of sending raw. */
export function scrubSentryEvent<T>(event: T): T | null {
  try {
    const clone = JSON.parse(JSON.stringify(event)) as T;
    const scrubbed = walk(clone, null, null) as T & { breadcrumbs?: unknown };
    restoreProtocol(clone, scrubbed);
    if (scrubbed && typeof scrubbed === "object" && "breadcrumbs" in scrubbed) {
      scrubbed.breadcrumbs = dropConsoleCrumbs(scrubbed.breadcrumbs);
    }
    return scrubbed;
  } catch {
    return null;
  }
}

export function scrubBreadcrumb<T extends Crumb>(crumb: T | null): T | null {
  if (!crumb || crumb.category === "console") return null;
  return scrubSentryEvent(crumb);
}
