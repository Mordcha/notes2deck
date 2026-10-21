export const metadata = { title: "Page not found", description: "That Notes2Deck page doesn't exist." };

export default function NotFound() {
  return <main><section><h1>Page not found</h1><p className="muted">That page doesn&apos;t exist. Try the <a href="/">home page</a>, the <a href="/guides">guides</a>, or <a href="/try">make a deck</a>.</p></section></main>;
}
