import { createHash, createHmac, randomUUID } from "crypto";

// Cloudflare R2 presigned URLs (AWS SigV4, query-string auth) without an SDK.
// All config comes from env and is optional: with any of these missing, uploads use the legacy base64 path.
//   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET
// The browser PUTs straight to R2; the Python extract function GETs and DELETEs with URLs signed into its ticket,
// so the Python side needs no R2 credentials.
export type R2Config = { accountId: string; accessKeyId: string; secretAccessKey: string; bucket: string };

export function r2Config(env: Record<string, string | undefined> = process.env): R2Config | null {
  const accountId = env.R2_ACCOUNT_ID?.trim(), accessKeyId = env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim(), bucket = env.R2_BUCKET?.trim();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  if (!/^[0-9a-f]{32}$/i.test(accountId) || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) return null;
  return { accountId, accessKeyId, secretAccessKey, bucket };
}
export const r2Host = (c: R2Config) => `${c.accountId}.r2.cloudflarestorage.com`;


const hmac = (key: Buffer | string, s: string) => createHmac("sha256", key).update(s).digest();
const hex = (s: string) => createHash("sha256").update(s).digest("hex");
// RFC 3986 encoding, as SigV4 requires (encodeURIComponent leaves !'()* alone).
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (ch) => "%" + ch.charCodeAt(0).toString(16).toUpperCase());

export function presign(c: R2Config, method: "GET" | "PUT" | "DELETE", key: string,
  opts: { expiresSec?: number; headers?: Record<string, string>; now?: Date } = {}) {
  return sigv4Url({ ...opts, method, host: r2Host(c), path: `/${c.bucket}/${key}`, region: "auto",
    accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey });
}

// Generic SigV4 presigned URL (exported for the AWS test vector in scripts/test-units.ts).
export function sigv4Url(o: { method: string; host: string; path: string; region: string; accessKeyId: string; secretAccessKey: string;
  expiresSec?: number; headers?: Record<string, string>; now?: Date }) {
  const now = o.now ?? new Date();
  const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");   // YYYYMMDDTHHMMSSZ
  const date = amzDate.slice(0, 8);
  const scope = `${date}/${o.region}/s3/aws4_request`;
  const path = o.path.split("/").map(enc).join("/");
  const headers: Record<string, string> = { host: o.host };
  for (const [k, v] of Object.entries(o.headers || {})) headers[k.toLowerCase()] = String(v).trim();
  const names = Object.keys(headers).sort();
  const signedHeaders = names.join(";");
  const q: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${o.accessKeyId}/${scope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(Math.min(604800, Math.max(1, Math.floor(o.expiresSec ?? 600)))),
    "X-Amz-SignedHeaders": signedHeaders,
  };
  const query = Object.keys(q).sort().map((k) => `${enc(k)}=${enc(q[k])}`).join("&");
  const canonical = [o.method, path, query, names.map((n) => `${n}:${headers[n]}\n`).join(""), signedHeaders, "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, hex(canonical)].join("\n");
  let k = hmac("AWS4" + o.secretAccessKey, date);
  for (const part of [o.region, "s3", "aws4_request"]) k = hmac(k, part);
  const sig = createHmac("sha256", k).update(toSign).digest("hex");
  return `https://${o.host}${path}?${query}&X-Amz-Signature=${sig}`;
}

// One upload: the browser PUT (exact size and type are signed, so a different body length fails),
// and the GET/DELETE pair for the extract function.
export function uploadUrls(c: R2Config, bytes: number, ttlSec = 900) {
  const key = `u/${randomUUID()}.pdf`;
  return {
    key,
    putUrl: presign(c, "PUT", key, { expiresSec: ttlSec, headers: { "content-type": "application/pdf", "content-length": String(bytes) } }),
    getUrl: presign(c, "GET", key, { expiresSec: ttlSec + 300 }),
    delUrl: presign(c, "DELETE", key, { expiresSec: ttlSec + 600 }),
  };
}
