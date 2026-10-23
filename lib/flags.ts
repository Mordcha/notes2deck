// PROMPTS_V1 selects the locked basic_v1 / cloze_v1 card pipeline.
// An explicit PROMPTS_V1 value wins. Otherwise Vercel preview and production use it; local dev stays on the legacy pipeline.
// Keep in step with v1_enabled() in api/_engine/ankigen.py.
export function promptsV1Enabled(): boolean {
  const raw = process.env.PROMPTS_V1;
  if (raw != null && raw.trim() !== "") return /^(1|true|yes|on)$/i.test(raw.trim());
  return process.env.VERCEL_ENV === "preview" || process.env.VERCEL_ENV === "production";
}
