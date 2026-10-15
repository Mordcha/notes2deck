// Next.js server instrumentation hook: logs uncaught request errors as JSON.
// TODO(Sentry): replace/extend with Sentry.captureRequestError once @sentry/nextjs and a DSN are approved.
export async function register() {}
export async function onRequestError(err: unknown, request: { path: string; method: string }) {
  console.error(JSON.stringify({ level: "error", event: "request_error", path: request.path, method: request.method,
    err: err instanceof Error ? `${err.name}: ${err.message}` : String(err) }));
}
