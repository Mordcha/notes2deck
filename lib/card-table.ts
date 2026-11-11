// The engine's table HTML is a fixed pattern: no attributes, escaped cell text.
// The preview renders that pattern as elements. Anything else is ignored.

const TABLE = /^<table><thead><tr>(<th>[^<]*<\/th>)+<\/tr><\/thead><tbody>(<tr>(<td>[^<]*<\/td>)+<\/tr>)+<\/tbody><\/table>$/;

function cells(row: string, tag: "th" | "td"): string[] {
  const out: string[] = [];
  const re = new RegExp(`<${tag}>([^<]*)</${tag}>`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(row))) out.push(decode(m[1]));
  return out;
}

function decode(s: string): string {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
}

export function parseCardTable(html: string): { headers: string[]; rows: string[][] } | null {
  if (!TABLE.test(html)) return null;
  const head = html.match(/<thead><tr>(.*?)<\/tr><\/thead>/);
  const body = html.match(/<tbody>(.*?)<\/tbody>/);
  if (!head || !body) return null;
  const headers = cells(head[1], "th");
  const rows = [...body[1].matchAll(/<tr>(.*?)<\/tr>/g)].map((m) => cells(m[1], "td"));
  if (!headers.length || !rows.length || rows.some((r) => r.length !== headers.length)) return null;
  return { headers, rows };
}
