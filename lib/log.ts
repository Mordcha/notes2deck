// Minimal structured server logging (JSON lines -> Vercel runtime logs).
// TODO(Sentry): once a Sentry DSN is approved, call Sentry.captureException in `error` (and add @sentry/nextjs).
type F = Record<string, unknown>;
const emit = (level: string, event: string, f?: F) => {
  const line = JSON.stringify({ level, event, ts: new Date().toISOString(), ...f });
  (level === "error" ? console.error : level === "warn" ? console.warn : console.log)(line);
};
export const log = {
  info: (e: string, f?: F) => emit("info", e, f),
  warn: (e: string, f?: F) => emit("warn", e, f),
  error: (e: string, err?: unknown, f?: F) =>
    emit("error", e, { ...f, err: err instanceof Error ? `${err.name}: ${err.message}` : String(err ?? "") }),
};
