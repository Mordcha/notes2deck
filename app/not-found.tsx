export const metadata = { title: "Page not found", description: "That Notes2Deck page doesn't exist." };

export default function NotFound() {
  return <main><section>
    <h1>We can&apos;t find that page</h1>
    <p className="lead">The link may be old, or the address has a typo.</p>
    <div className="cta" style={{ justifyContent: "flex-start" }}>
      <a className="btn" href="/">Go home</a>
      <a className="btn ghost" href="/try">Make a deck</a>
    </div>
    <p className="small">You can also read the <a href="/guides">guides</a> or check <a href="/status">status</a>.</p>
  </section></main>;
}
