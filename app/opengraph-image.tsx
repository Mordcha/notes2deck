import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Notes2Deck: turn pasted notes into atomic Anki decks";

export default async function OG() {
  const icon = await readFile(join(process.cwd(), "public/brand/logo-2b-icon.png"));
  const src = `data:image/png;base64,${icon.toString("base64")}`;
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", padding: "72px 80px", background: "#f1f5f9", color: "#0f172a" }}>
      <img src={src} width={280} height={280} alt="" />
      <div style={{ display: "flex", flexDirection: "column", marginLeft: 56 }}>
        <div style={{ fontSize: 76, fontWeight: 800, letterSpacing: -2, display: "flex" }}>Notes<span style={{ color: "#4f46e5" }}>2</span>Deck</div>
        <div style={{ fontSize: 36, marginTop: 18, color: "#334155" }}>Pasted notes → atomic Anki decks</div>
        <div style={{ fontSize: 26, marginTop: 22, color: "#475569" }}>One fact per card · Every card tied to a source line · No invented facts</div>
      </div>
    </div>,
    { ...size },
  );
}
