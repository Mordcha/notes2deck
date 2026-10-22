// Import a PUBLIC Notion page (Share > Publish to web) as plain text/markdown, without a Notion API account.
// Uses the same read-only public endpoint Notion's own web viewer uses for published pages (as the open-source
// notion-client library does). It is undocumented and may change; failures surface as a friendly error.
// TODO(Notion OAuth): private pages need a public Notion integration (OAuth) created by the owner in Notion's
// developer portal; then exchange the code at /api/import/notion/callback and read blocks via the official API
// (https://developers.notion.com/reference/get-block-children). Not built: needs owner approval for the integration.

type Block = { id: string; type: string; properties?: Record<string, unknown[]>; content?: string[]; format?: Record<string, unknown> };
const API = "https://www.notion.so/api/v3";

async function notionPost(body: string): Promise<Response> {
  const url = `${API}/loadPageChunk`;
  const init: RequestInit = {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(15000), body,
    headers: { "content-type": "application/json", "user-agent": "Notes2DeckImporter/0.1 (+https://notes2deck.com)" },
  };
  let r = await fetch(url, init);
  if (r.status >= 300 && r.status < 400) {
    const next = safeNotionRedirect(r.headers.get("location") || "", url);
    if (!next) throw new Error("bad_url");
    r = await fetch(next, init);
    if (r.status >= 300 && r.status < 400) throw new Error("bad_url");
  }
  return r;
}

const NOTION_HOST = /(^|\.)notion\.(so|site)$/;

export function notionPageId(input: string): string | null {
  let u: URL;
  try { u = new URL(input.trim()); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  if (u.port && u.port !== "443") return null;
  if (!NOTION_HOST.test(u.hostname)) return null;
  const m = (u.pathname + (u.searchParams.get("p") ? "/" + u.searchParams.get("p") : "")).match(/([0-9a-f]{32})(?!.*[0-9a-f]{32})/i)
    || u.pathname.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  if (!m) return null;
  const h = m[1].replace(/-/g, "").toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// One hop, and only back to Notion. A redirect to a link-local or cloud metadata host is refused.
export function safeNotionRedirect(location: string, base: string): string | null {
  let u: URL;
  try { u = new URL(location, base); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  if (u.port && u.port !== "443") return null;
  if (!NOTION_HOST.test(u.hostname)) return null;
  return u.toString();
}

const rich = (v: unknown): string => Array.isArray(v) ? v.map((seg) => (Array.isArray(seg) ? String(seg[0] ?? "") : "")).join("").replace(/‣/g, "") : "";
const title = (b: Block) => rich(b.properties?.title);

async function loadBlocks(pageId: string, maxChunks = 20) {
  const blocks: Record<string, Block> = {};
  let cursor: unknown = { stack: [] };
  for (let n = 0; n < maxChunks; n++) {
    const r = await notionPost(JSON.stringify({ pageId, limit: 100, cursor, chunkNumber: n, verticalColumns: false }));
    if (!r.ok) throw new Error(`notion ${r.status}`);
    const j = await r.json() as { recordMap?: { block?: Record<string, { value?: Block & { value?: Block } }> }; cursor?: { stack?: unknown[] } };
    for (const [id, rec] of Object.entries(j.recordMap?.block || {})) {
      const v = (rec.value?.value ?? rec.value) as Block | undefined;
      if (v?.type) blocks[id] = v;
    }
    if (!j.cursor?.stack?.length) break;
    cursor = j.cursor;
  }
  return blocks;
}

export function blocksToText(rootId: string, blocks: Record<string, Block>): string {
  const out: string[] = [];
  const walk = (id: string, depth: number, n = { i: 0 }) => {
    const b = blocks[id]; if (!b) return;
    const pad = "  ".repeat(depth); const t = title(b);
    switch (b.type) {
      case "header": out.push(`\n# ${t}`); break;
      case "sub_header": out.push(`\n## ${t}`); break;
      case "sub_sub_header": out.push(`\n### ${t}`); break;
      case "bulleted_list": case "toggle": out.push(`${pad}- ${t}`); break;
      case "numbered_list": out.push(`${pad}${++n.i}. ${t}`); break;
      case "to_do": out.push(`${pad}- ${t}`); break;
      case "quote": case "callout": out.push(`${pad}> ${t}`); break;
      case "code": out.push("```\n" + t + "\n```"); break;
      case "equation": out.push(t); break;
      case "text": if (t) out.push(pad + t); break;
      case "table": {
        const cols = (b.format?.table_block_column_order as string[]) || [];
        const rows = (b.content || []).map((rid) => cols.map((c) => rich(blocks[rid]?.properties?.[c]).replace(/\|/g, "/")));
        if (rows.length) {
          out.push("", `| ${rows[0].join(" | ")} |`, `|${cols.map(() => "---").join("|")}|`, ...rows.slice(1).map((r) => `| ${r.join(" | ")} |`), "");
        }
        return;
      }
      case "page": if (id !== rootId) { out.push(`${pad}${t}`); return; } out.push(`# ${t}`); break;
      case "divider": case "image": case "video": case "file": case "bookmark": case "embed": case "copy_indicator": case "collection_view": case "collection_view_page": break;
      default: if (t) out.push(pad + t);
    }
    const listCtx = { i: 0 };
    for (const c of b.content || []) {
      const child = blocks[c];
      walk(c, b.type === "page" && id === rootId ? depth : ["bulleted_list", "numbered_list", "toggle", "to_do"].includes(b.type) ? depth + 1 : depth,
        child?.type === "numbered_list" ? listCtx : (listCtx.i = 0, listCtx));
    }
  };
  walk(rootId, 0);
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function notionImportError(message: string): { error: string; status: number } {
  if (message === "bad_url") return { error: "Paste a public Notion link (a notion.so or notion.site address).", status: 400 };
  if (message === "not_public" || /^notion 4\d\d$/.test(message)) {
    return {
      error: "That page isn't public. In Notion, open the page, choose Share, then Publish, and turn on Publish to web. Paste the notion.site link it gives you.",
      status: 422,
    };
  }
  return { error: "Notion didn't respond. Please try again.", status: 422 };
}

export async function importPublicNotionPage(url: string): Promise<{ title: string; text: string }> {
  const id = notionPageId(url);
  if (!id) throw new Error("bad_url");
  const blocks = await loadBlocks(id);
  if (!blocks[id]) throw new Error("not_public");
  return { title: title(blocks[id]), text: blocksToText(id, blocks) };
}
