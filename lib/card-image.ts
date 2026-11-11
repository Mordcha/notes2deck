// Preview images are data URLs we issued for a JPEG figure. Anything else is not shown.
const SRC = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;

export function safeImageSrc(src: string): string | null {
  if (src.length < 48 || src.length > 250_000) return null;
  return SRC.test(src) ? src : null;
}
