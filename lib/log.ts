// Minimal structured server logging (JSON lines -> Vercel runtime logs).
// When SENTRY_DSN is set, `error` also reports to Sentry after the privacy scrubber.
// Unset DSN (local dev, tests) is a no-op.
type F = Record<string, unknown>;
const emit = (level: string, event: string, f?: F) => {
  const line = JSON.stringify({ level, event, ts: new Date().toISOString(), ...f });
  (level === "error" ? console.error : level === "warn" ? console.warn : console.log)(line);
};

let tail: Promise<void> = Promise.resolve();

function report(event: string, err?: unknown, f?: F) {
  if (!process.env.SENTRY_DSN?.trim()) return;
  const job = () =>
    import("./sentry")
      .then((m) => m.captureLoggedError(event, err, f))
      .then(() => undefined)
      .catch(() => undefined);
  tail = tail.then(job, job);
  void import("next/server")
    .then(({ after }) => {
      try { after(() => tail); }
      catch { /* outside a request; the pending promise still runs */ }
    })
    .catch(() => undefined);
}

/** Resolves after queued Sentry reports from `log.error` have been flushed. */
export function flushLogErrors() {
  return tail;
}

export const log = {
  info: (e: string, f?: F) => emit("info", e, f),
  warn: (e: string, f?: F) => emit("warn", e, f),
  error: (e: string, err?: unknown, f?: F) => {
    emit("error", e, { ...f, err: err instanceof Error ? `${err.name}: ${err.message}` : String(err ?? "") });
    report(e, err, f);
  },
};
