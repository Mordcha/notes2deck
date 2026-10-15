// Full docs jobs deduct pages when the first ticket is issued. If the job is not assembled within an hour,
// those pages are returned. Records live in the shared store (Redis, or memory locally) and expire on their own.
// Refunds run lazily on the next account or ticket access; sweepStaleJobs covers every open job.
import { store } from "./store";
import { restorePages, type PageSplit } from "./entitlements";
import { log } from "./log";

export const ASSEMBLE_WINDOW_MS = 60 * 60 * 1000;
// Longer than the assemble window so a later visit can still see the page count and refund it.
export const JOB_TTL_SEC = 8 * 24 * 3600;

type JobStatus = "open" | "done" | "refunded";
type DocsJob = PageSplit & { email: string; pages: number; startedAt: number; status: JobStatus };

const jobKey = (id: string) => `job:${id}`;
const openKey = (email: string) => `jobs:open:${email.toLowerCase()}`;
const INDEX = "jobs:open:index";

async function readList(k: string) { return (await store.get<string[]>(k)) || []; }
async function writeList(k: string, ids: string[]) {
  if (ids.length) await store.set(k, ids, JOB_TTL_SEC);
  else await store.del(k);
}

async function dropOpen(email: string, id: string) {
  const em = email.toLowerCase();
  await writeList(openKey(em), (await readList(openKey(em))).filter((x) => x !== id));
  if ((await readList(openKey(em))).length === 0) await writeList(INDEX, (await readList(INDEX)).filter((e) => e !== em));
}

export async function openDocsJob(email: string, id: string, pages: number, split: PageSplit, startedAt = Date.now()) {
  const em = email.toLowerCase();
  const job: DocsJob = { ...split, email: em, pages, startedAt, status: "open" };
  await store.set(jobKey(id), job, JOB_TTL_SEC);
  const open = await readList(openKey(em));
  if (!open.includes(id)) await writeList(openKey(em), [...open, id]);
  const idx = await readList(INDEX);
  if (!idx.includes(em)) await writeList(INDEX, [...idx, em]);
  return job;
}

// True when this account owns the job (including a repeat ack). False for an unknown id or another account.
export async function markJobAssembled(email: string, id: string) {
  const job = await store.get<DocsJob>(jobKey(id));
  if (!job || job.email !== email.toLowerCase()) return false;
  if (job.status === "open") {
    await store.set(jobKey(id), { ...job, status: "done" }, JOB_TTL_SEC);
    await dropOpen(job.email, id);
  }
  return true;
}

// Refund this account's jobs that are still open an hour after the first ticket. Returns pages returned.
export async function refundStaleJobs(email: string, now = Date.now()) {
  const em = email.toLowerCase();
  let pages = 0;
  for (const id of await readList(openKey(em))) {
    const job = await store.get<DocsJob>(jobKey(id));
    if (!job || job.status !== "open" || job.email !== em) { await dropOpen(em, id); continue; }
    if (now - job.startedAt < ASSEMBLE_WINDOW_MS) continue;
    await restorePages(em, job);
    await store.set(jobKey(id), { ...job, status: "refunded" }, JOB_TTL_SEC);
    await dropOpen(em, id);
    pages += job.pages;
    log.info("pages_refunded", { job: id, pages: job.pages });
  }
  return pages;
}

export async function sweepStaleJobs(now = Date.now()) {
  let pages = 0;
  for (const email of await readList(INDEX)) pages += await refundStaleJobs(email, now);
  return pages;
}
