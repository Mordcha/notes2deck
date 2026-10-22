"use client";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <html lang="en">
    <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#f1f5f9", color: "#0f172a" }}>
      <main style={{ maxWidth: 640, margin: "0 auto", padding: "48px 16px" }}>
        <p style={{ fontWeight: 800, letterSpacing: "-0.04em", fontSize: 20 }}>Notes<span style={{ color: "#4f46e5" }}>2</span>Deck</p>
        <h1 style={{ fontSize: 32, lineHeight: 1.15 }}>Something went wrong</h1>
        <p style={{ fontSize: 18, color: "#334155" }}>The page crashed before it could load. Please try again.</p>
        {error.digest && <p style={{ color: "#5b6b82" }}>Reference: {error.digest}</p>}
        <button type="button" onClick={reset} style={{ background: "#4f46e5", color: "#fff", border: 0, borderRadius: 10, padding: "12px 22px", fontWeight: 600, minHeight: 44, cursor: "pointer" }}>Try again</button>
      </main>
    </body>
  </html>;
}
