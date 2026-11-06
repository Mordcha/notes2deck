// Server and edge Sentry. No-op when SENTRY_DSN is unset. The DSN stays in the
// server environment: it is not a NEXT_PUBLIC_ variable and is never written to logs.
// Source maps are not uploaded (no SENTRY_AUTH_TOKEN, and next.config is not wrapped
// with withSentryConfig). No session replay, no profiling, no tracing.
import * as Sentry from "@sentry/nextjs";
import { scrubBreadcrumb, scrubSentryEvent } from "./sentry-scrub";

const dsn = process.env.SENTRY_DSN?.trim() ?? "";
let started = false;

export function sentryEnabled() {
  return dsn.length > 0;
}

export function initSentry() {
  if (started || !dsn) return;
  started = true;
  try {
    Sentry.init({
      dsn,
      // @sentry/nextjs 11 replaced sendDefaultPii with dataCollection, and the
      // new defaults collect bodies, headers, and stack locals. Turn all of that off.
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
        genAI: { inputs: false, outputs: false },
        graphQL: { document: false, variables: false },
        mcp: { inputs: false, outputs: false },
        databaseQueryData: false,
        queues: false,
        stackFrameVariables: false,
        frameContextLines: 0,
      },
      tracesSampleRate: 0,
      maxBreadcrumbs: 20,
      attachStacktrace: true,
      environment: process.env.VERCEL_ENV || process.env.NODE_ENV,
      release: process.env.VERCEL_GIT_COMMIT_SHA,
      beforeSend(event) {
        return scrubSentryEvent(event);
      },
      beforeBreadcrumb(crumb) {
        return scrubBreadcrumb(crumb);
      },
    });
  } catch {
    // A bad DSN must not take down the request, and the message can echo the DSN.
  }
}

export async function captureLoggedError(event: string, err?: unknown, fields?: Record<string, unknown>) {
  if (!dsn) return false;
  initSentry();
  try {
    const ident = /^[A-Za-z0-9_.:-]{1,80}$/.test(event) ? event : "error";
    Sentry.withScope((scope) => {
      scope.setTag("log_event", ident);
      if (fields) {
        for (const [k, v] of Object.entries(fields)) scope.setExtra(k, v);
      }
      if (err instanceof Error) Sentry.captureException(err);
      else if (err !== undefined) Sentry.captureMessage(ident, "error");
      else Sentry.captureMessage(ident, "error");
    });
    return await Sentry.flush(2000);
  } catch {
    return false;
  }
}

type RequestError = typeof Sentry.captureRequestError;
export async function captureRequestError(...args: Parameters<RequestError>) {
  if (!dsn) return;
  initSentry();
  try {
    await Sentry.captureRequestError(...args);
    await Sentry.flush(2000);
  } catch {
    // Never let reporting replace the original error response.
  }
}
