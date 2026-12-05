import { createHmac, timingSafeEqual, createHash } from "node:crypto";

export const VIDEO_CHUNK_BYTES = 8 * 1024 * 1024;
export const VIDEO_MAX_BYTES = 20 * 1024 * 1024 * 1024;
export function localVideoEnabled(url: string, mode = process.env.NODE_ENV) {
  try { return mode === "development" && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname); }
  catch { return false; }
}
export function videoConfig() {
  const url = new URL(process.env.VIDEO_UPLOAD_API_URL || "http://127.0.0.1:8000");
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw Error("Invalid video server configuration.");
  return { url: url.href.replace(/\/$/, ""), key: process.env.VIDEO_UPLOAD_API_KEY || "" };
}
function signature(body: string) {
  if (!process.env.NEXTAUTH_SECRET) throw Error("NEXTAUTH_SECRET is required.");
  return createHmac("sha256", process.env.NEXTAUTH_SECRET).update(`local-video:${body}`).digest("base64url");
}
export function signVideo(value: Record<string, unknown>) {
  const body = Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${body}.${signature(body)}`;
}
export function readVideo(token: string): Record<string, unknown> {
  if (typeof token !== "string" || token.length > 4096) throw Error("Invalid video reference.");
  const [body, mac, extra] = token.split(".");
  if (!body || !mac || extra) throw Error("Invalid video reference.");
  const actual = Buffer.from(mac); const expected = Buffer.from(signature(body));
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw Error("Invalid video reference.");
  return JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
}
export function videoBackend(config = videoConfig()) { return createHash("sha256").update(config.url).update(config.key).digest("hex"); }
/**
 * True when the token is a signed completion receipt the app can actually use.
 * This is exactly `completedVideoReference(token) !== null`: the form schema
 * must accept the same receipts the download/send/delete paths consume.
 * The old storedAs-only shape (no upload id / backend) used to pass here
 * even though nothing could play, send or delete it — it only deferred the
 * failure to view/send time — so it is no longer accepted. The library
 * picker issues upload-id receipts, which is why this check has to match
 * `completedVideoReference` and not the legacy storedAs shape.
 */
export function validVideoReceipt(token: string) {
  return completedVideoReference(token) !== null;
}
export function completedVideoReference(token: string) {
  try {
    const value = readVideo(token);
    if (value.kind !== "complete" || typeof value.uploadId !== "string" || !/^[a-f0-9]{32}$/.test(value.uploadId) || typeof value.backend !== "string" || !/^[a-f0-9]{64}$/.test(value.backend) || typeof value.filename !== "string" || !/^[^\\/\u0000-\u001f]{1,255}$/.test(value.filename) || !Number.isSafeInteger(value.size) || Number(value.size) <= 0) return null;
    return { uploadId: value.uploadId, backend: value.backend, filename: value.filename, size: Number(value.size) };
  } catch { return null; }
}

/** True when any of the given signed video references points at this upload id. Compares parsed ids, not token strings. */
export function referencesUploadId(uploadId: string, tokens: Iterable<string | null | undefined>): boolean {
  for (const token of tokens) {
    if (typeof token !== "string") continue;
    if (completedVideoReference(token)?.uploadId === uploadId) return true;
  }
  return false;
}
