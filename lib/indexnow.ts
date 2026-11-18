// Ping IndexNow after a Vercel production build. The key is the public file
// public/<key>.txt. This step logs and returns on every error so the build still ships.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const HOST = "notes2deck.com";
const ENDPOINT = "https://api.indexnow.org/indexnow";

function keyFromPublic(): string {
  const dir = join(process.cwd(), "public");
  const names = readdirSync(dir).filter((name) => /^[0-9a-f]{32}\.txt$/.test(name));
  if (names.length !== 1) throw new Error(`expected one public key file, found ${names.length}`);
  const key = names[0].slice(0, -4);
  const text = readFileSync(join(dir, names[0]), "utf8");
  if (text !== key) throw new Error("key file must contain only the key");
  return key;
}

async function payload() {
  const { default: sitemap } = await import("../app/sitemap");
  const key = keyFromPublic();
  const entries = await sitemap();
  return {
    host: HOST,
    key,
    keyLocation: `https://${HOST}/${key}.txt`,
    urlList: entries.map((item) => item.url),
  };
}

// The production build does not pass --endpoint. It exists so a local run can point at a closed port.
function endpointArg(): string {
  const i = process.argv.indexOf("--endpoint");
  return i === -1 ? ENDPOINT : process.argv[i + 1] || ENDPOINT;
}

async function main() {
  const dry = process.argv.includes("--dry-run");
  if (!dry && process.env.VERCEL_ENV !== "production") {
    console.log("indexnow: skipped");
    return;
  }
  try {
    const body = await payload();
    if (dry) {
      console.log(JSON.stringify(body, null, 2));
      return;
    }
    const res = await fetch(endpointArg(), {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    console.log(`indexnow: HTTP ${res.status}`);
  } catch (err) {
    console.log(`indexnow: ${err instanceof Error ? err.message : String(err)}`);
  }
}

main().catch((err) => {
  console.log(`indexnow: ${err instanceof Error ? err.message : String(err)}`);
});
