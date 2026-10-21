import { ImageResponse } from "next/og";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Notes2Deck: turn pasted notes into atomic Anki decks";
export default function OG() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 80, background: "#0f172a", color: "white" }}>
      <div style={{ fontSize: 72, fontWeight: 800, letterSpacing: -2, display: "flex" }}>Notes<span style={{ color: "#a5b4fc" }}>2</span>Deck</div>
      <div style={{ fontSize: 40, marginTop: 20, color: "#a5b4fc" }}>Pasted notes → atomic Anki decks</div>
      <div style={{ fontSize: 30, marginTop: 30, color: "#cbd5e1" }}>One fact per card · Every card tied to a source line · No invented facts</div>
    </div>, size);
}
