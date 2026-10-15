"use client";
import { useEffect } from "react";
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(JSON.stringify({ level: "error", event: "client_error", digest: error.digest, msg: error.message })); /* TODO(Sentry) */ }, [error]);
  return <main><section><h1>Something went wrong</h1><p className="muted">Sorry about that. Please try again. If it keeps happening, check the <a href="/status">status page</a>.</p>
    {error.digest && <p className="small">Reference: {error.digest}</p>}<button className="btn" onClick={reset}>Try again</button></section></main>;
}
