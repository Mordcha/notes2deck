"use client";
import { useEffect } from "react";
import { ContactLink } from "./legal";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(JSON.stringify({ level: "error", event: "client_error", digest: error.digest })); }, [error]);
  return <main><section>
    <h1>Something went wrong</h1>
    <p className="lead">Sorry about that. Your notes are still on this device if you haven&apos;t left the page. Try again, or come back in a minute.</p>
    {error.digest && <p className="small">Reference: {error.digest}</p>}
    <div className="cta" style={{ justifyContent: "flex-start" }}>
      <button className="btn" onClick={reset}>Try again</button>
      <a className="btn ghost" href="/">Go home</a>
    </div>
    <p className="small">If it keeps happening, check the <a href="/status">status page</a> or email <ContactLink />.</p>
  </section></main>;
}
