// Next.js server instrumentation: JSON log plus Sentry when SENTRY_DSN is set.
// Source maps are not uploaded. See lib/sentry.ts.
import * as Sentry from "@sentry/nextjs";
import { captureRequestError, initSentry } from "./lib/sentry";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" || process.env.NEXT_RUNTIME === "edge") initSentry();
}

export async function onRequestError(...args: Parameters<typeof Sentry.captureRequestError>) {
  const [err, request] = args;
  initSentry();
  console.error(JSON.stringify({ level: "error", event: "request_error", path: request.path, method: request.method,
    err: err instanceof Error ? `${err.name}: ${err.message}` : String(err) }));
  await captureRequestError(...args);
}
