// Privacy scrubber for Sentry events. Notes, documents, card text, prompts, and
// emails must never leave the process. Keep error type, stack frames, route, and status.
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
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const lk = k.toLowerCase();
      if (lk === "user") continue;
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
