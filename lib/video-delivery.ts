/** Server-to-server requests retain API-key authentication through ngrok free tunnels. */
export function videoServerRequestHeaders(key: string, extra: Record<string, string> = {}) {
  return { ...extra, Accept: "application/json", "X-API-Key": key, "ngrok-skip-browser-warning": "1" };
}

export const WHATSAPP_VIDEO_MAX_BYTES = 64 * 1024 * 1024;
// Formats the video server accepts (its DEFAULT_EXTENSIONS / CONTENT_TYPES).
// The server converts anything here to H.264/AAC MP4 before sending on
// WhatsApp (prepare_for_whatsapp transcodes e.g. VP9/WebM), so refusing one
// here only produces a misleading "videoUnavailable" for a video that plays
// fine everywhere else. Keep this list in step with the server's.
const SAFE_VIDEO_TYPES = new Set(["video/mp4", "video/x-m4v", "video/quicktime", "video/x-matroska", "video/webm", "video/x-msvideo", "video/3gpp"]);
const SAFE_VIDEO_EXTENSIONS = /\.(mp4|m4v|mov|avi|mkv|webm|3gp)$/i;

export type VideoMetadata = { uploadId: string; filename: string; size: number; contentType: string };

export async function getVideoMetadata(config: { url: string; key: string }, uploadId: string, fetcher = fetch): Promise<VideoMetadata | null> {
  if (!/^[a-f0-9]{32}$/.test(uploadId)) return null;
  const result = await fetcher(`${config.url}/videos/${uploadId}`, {
    headers: videoServerRequestHeaders(config.key), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000),
  });
  if (!result.ok || !result.headers.get("content-type")?.includes("application/json")) return null;
  const value: unknown = await result.json().catch(() => null);
  const data = value && typeof value === "object" ? value as Record<string, unknown> : {};
  if (typeof data.filename !== "string" || !SAFE_VIDEO_EXTENSIONS.test(data.filename) || /[\\/\u0000-\u001f]/.test(data.filename) || !Number.isSafeInteger(data.size) || Number(data.size) <= 0) return null;
  const contentType = typeof data.content_type === "string" && SAFE_VIDEO_TYPES.has(data.content_type.toLowerCase()) ? data.content_type.toLowerCase() : "";
  if (!contentType) return null;
  return { uploadId, filename: data.filename, size: Number(data.size), contentType };
}

/** Delete a finished video from the video server. Never throws: true on 204 or 404, false otherwise. */
export async function deleteVideoFromServer(config: { url: string; key: string }, uploadId: string, fetcher = fetch): Promise<boolean> {
  if (!/^[a-f0-9]{32}$/.test(uploadId)) return false;
  try {
    const result = await fetcher(`${config.url}/videos/${uploadId}`, {
      method: "DELETE", headers: videoServerRequestHeaders(config.key), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000),
    });
    return result.status === 204 || result.status === 404;
  } catch { return false; }
}

export type VideoServerSendResult =
  | { ok: true; batchId: string; whatsapp: string }
  | { ok: false; code: "videoUnavailable" | "videoTooLarge" | "sendFailed" };

/** Queue one video for WhatsApp through the video server. Never throws; the result maps to a send code. */
export async function sendVideoViaVideoServer(config: { url: string; key: string }, input: { to: string; uploadId: string; caption: string }, fetcher = fetch): Promise<VideoServerSendResult> {
  if (!/^[a-f0-9]{32}$/.test(input.uploadId)) return { ok: false, code: "videoUnavailable" };
  // The video server normalizes plain digits; the office "@c.us" suffix must go.
  const to = input.to.replace(/@c\.us$/, "");
  try {
    const result = await fetcher(`${config.url}/whatsapp/send`, {
      method: "POST",
      headers: videoServerRequestHeaders(config.key, { "Content-Type": "application/json" }),
      body: JSON.stringify({ to, video_ids: [input.uploadId], caption: input.caption }),
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000),
    });
    if (result.status === 404) return { ok: false, code: "videoUnavailable" };
    if (result.status === 413) return { ok: false, code: "videoTooLarge" };
    if (!result.ok) return { ok: false, code: "sendFailed" };
    const value: unknown = await result.json().catch(() => null);
    const data = value && typeof value === "object" ? value as Record<string, unknown> : {};
    if (typeof data.batch_id !== "string" || typeof data.whatsapp !== "string") return { ok: false, code: "sendFailed" };
    return { ok: true, batchId: data.batch_id, whatsapp: data.whatsapp };
  } catch { return { ok: false, code: "sendFailed" }; }
}

export function forwardedVideoHeaders(upstream: Response, disposition: "attachment" | "inline", filename?: string) {
  const safeName = (filename || "property-video.mp4").replace(/[\\/\u0000-\u001f\u007f";]/g, "_");
  const fallback = safeName.replace(/[^\x20-\x7e]/g, "_");
  const contentDisposition = disposition === "inline" ? "inline" : `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(safeName)}`;
  const headers = new Headers({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": contentDisposition });
  for (const name of ["content-type", "content-length", "content-range", "accept-ranges", "etag"]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

export type VideoServerTextSendResult =
  | { ok: true; messageId: string }
  | { ok: false; code: "videoServerSetup" | "sendFailed" };

/** Send one text message at once through the video server. Never throws; the result maps to a send code. */
export async function sendTextViaVideoServer(config: { url: string; key: string } | null, input: { to: string; text: string }, fetcher = fetch): Promise<VideoServerTextSendResult> {
  if (!config) return { ok: false, code: "videoServerSetup" };
  // The video server normalizes plain digits; the office "@c.us" suffix must go.
  // Group ids ("digits[-digits]@g.us") and LIDs ("digits@lid") pass through unchanged.
  const to = input.to.replace(/@c\.us$/, "");
  try {
    const result = await fetcher(`${config.url}/whatsapp/send-text`, {
      method: "POST",
      headers: videoServerRequestHeaders(config.key, { "Content-Type": "application/json" }),
      body: JSON.stringify({ to, text: input.text }),
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20000),
    });
    if (!result.ok) return { ok: false, code: "sendFailed" };
    const value: unknown = await result.json().catch(() => null);
    const data = value && typeof value === "object" ? value as Record<string, unknown> : {};
    if (typeof data.message_id !== "string" || !data.message_id) return { ok: false, code: "sendFailed" };
    return { ok: true, messageId: data.message_id };
  } catch { return { ok: false, code: "sendFailed" }; }
}

export type WhatsAppGroup = { id: string; name: string };

const GROUP_ID_PATTERN = /^\d+(?:-\d+)?@g\.us$/;

/** Parse a video-server group list defensively: a bare array or a {"groups": [...]} wrapper. */
export function parseVideoServerGroups(value: unknown): WhatsAppGroup[] {
  const items = Array.isArray(value) ? value : value && typeof value === "object" && Array.isArray((value as Record<string, unknown>).groups) ? (value as Record<string, unknown>).groups as unknown[] : null;
  if (!items) throw new Error("Invalid group list");
  const groups = new Map<string, WhatsAppGroup>();
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const id = typeof record.id === "string" ? record.id : undefined;
    if (!id || !GROUP_ID_PATTERN.test(id)) continue;
    const name = typeof record.name === "string" && record.name ? record.name : typeof record.subject === "string" && record.subject ? record.subject : id;
    groups.set(id, { id, name });
  }
  return Array.from(groups.values()).sort((a, b) => a.name.localeCompare(b.name));
}

/** List the video server's WhatsApp groups, sorted by name and deduplicated by id. Throws on failure. */
export async function fetchVideoServerGroups(config: { url: string; key: string }, fetcher = fetch): Promise<WhatsAppGroup[]> {
  const response = await fetcher(`${config.url}/whatsapp/groups`, { cache: "no-store", redirect: "error", headers: videoServerRequestHeaders(config.key), signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Could not load groups");
  const value: unknown = await response.json().catch(() => null);
  return parseVideoServerGroups(value);
}

export type QueueJobStatus = "queued" | "sending" | "sent" | "failed" | "unconfirmed" | "cancelled";
export const QUEUE_JOB_STATUSES: QueueJobStatus[] = ["queued", "sending", "sent", "failed", "unconfirmed", "cancelled"];

/**
 * One job from the video server's WhatsApp queue, as its `_job_public` shape
 * returns it. The recipient `to` is masked by the server (e.g. "…6543").
 * The queue stores a caption but the public shape does not expose it, so
 * there is no caption here — `filename` is the video, `note` is the server's
 * short note for the job when it has one.
 */
export type QueueJobTimings = { check: number | null; convert: number | null; send: number | null };
export type QueueJobProgress = { stage: string; fraction: number | null; done: number; total: number };
export type QueueJob = {
  id: number; batch_id: string | null; upload_id: string | null; filename: string; media_kind: string;
  to: string; status: QueueJobStatus; attempts: number; error: string | null; unconfirmed: boolean;
  sent_as: string | null; message_id: string | null; note: string | null;
  timings: QueueJobTimings | null; created_at: string | null; finished_at: string | null;
  position?: number; worker?: number; progress?: QueueJobProgress;
};
export type VideoServerQueue = {
  counts: Record<QueueJobStatus, number>; paused: boolean; user_paused: boolean;
  workers: number; parallel_same_number: boolean; whatsapp: string; jobs: QueueJob[];
};

function asNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}
function asNumberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Parse a video-server queue payload defensively: malformed jobs are skipped, never fatal. */
export function parseVideoServerQueue(value: unknown): VideoServerQueue {
  if (!value || typeof value !== "object") throw new Error("Invalid queue");
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.jobs) || !record.counts || typeof record.counts !== "object") throw new Error("Invalid queue");
  const counts = record.counts as Record<string, unknown>;
  const jobs: QueueJob[] = [];
  for (const item of record.jobs as unknown[]) {
    if (!item || typeof item !== "object") continue;
    const job = item as Record<string, unknown>;
    if (typeof job.id !== "number" || !QUEUE_JOB_STATUSES.includes(job.status as QueueJobStatus)) continue;
    if (typeof job.to !== "string" || typeof job.filename !== "string") continue;
    const rawTimings = job.timings && typeof job.timings === "object" ? job.timings as Record<string, unknown> : null;
    const timings = rawTimings ? { check: asNumberOrNull(rawTimings.check), convert: asNumberOrNull(rawTimings.convert), send: asNumberOrNull(rawTimings.send) } : null;
    const rawProgress = job.progress && typeof job.progress === "object" ? job.progress as Record<string, unknown> : null;
    const parsed: QueueJob = {
      id: job.id, batch_id: asNonEmptyString(job.batch_id), upload_id: asNonEmptyString(job.upload_id),
      filename: job.filename, media_kind: typeof job.media_kind === "string" && job.media_kind ? job.media_kind : "video",
      to: job.to, status: job.status as QueueJobStatus,
      attempts: typeof job.attempts === "number" ? job.attempts : 0,
      error: asNonEmptyString(job.error), unconfirmed: job.unconfirmed === true,
      sent_as: asNonEmptyString(job.sent_as), message_id: asNonEmptyString(job.message_id), note: asNonEmptyString(job.note),
      timings, created_at: asNonEmptyString(job.created_at), finished_at: asNonEmptyString(job.finished_at),
    };
    if (typeof job.position === "number") parsed.position = job.position;
    if (typeof job.worker === "number") parsed.worker = job.worker;
    if (rawProgress && typeof rawProgress.stage === "string") {
      parsed.progress = { stage: rawProgress.stage, fraction: asNumberOrNull(rawProgress.fraction), done: typeof rawProgress.done === "number" ? rawProgress.done : 0, total: typeof rawProgress.total === "number" ? rawProgress.total : 0 };
    }
    jobs.push(parsed);
  }
  const parsedCounts = {} as Record<QueueJobStatus, number>;
  for (const status of QUEUE_JOB_STATUSES) parsedCounts[status] = typeof counts[status] === "number" ? counts[status] as number : 0;
  return {
    counts: parsedCounts, paused: record.paused === true, user_paused: record.user_paused === true,
    workers: typeof record.workers === "number" ? record.workers as number : 1,
    parallel_same_number: record.parallel_same_number === true,
    whatsapp: typeof record.whatsapp === "string" ? record.whatsapp : "unknown", jobs,
  };
}

/** Read the video server's WhatsApp queue, newest jobs first. Throws on failure. */
export async function fetchVideoServerQueue(config: { url: string; key: string }, query: { status?: string; limit?: number; offset?: number } = {}, fetcher = fetch): Promise<VideoServerQueue> {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.offset !== undefined) params.set("offset", String(query.offset));
  const suffix = params.toString();
  const response = await fetcher(`${config.url}/whatsapp/queue${suffix ? `?${suffix}` : ""}`, { cache: "no-store", redirect: "error", headers: videoServerRequestHeaders(config.key), signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Could not load queue");
  const value: unknown = await response.json().catch(() => null);
  return parseVideoServerQueue(value);
}

export type LibraryVideo = { uploadId: string; filename: string; size: number; durationSeconds: number | null; createdAt: string | null };
export type VideoLibraryResult = { videos: LibraryVideo[]; source: "catalogue" | "disk" | "unavailable" };

const VIDEO_ID_PATTERN = /^[a-f0-9]{32}$/;
const SAFE_LIBRARY_FILENAME = /^[^\\/\u0000-\u001f]{1,255}$/;

/**
 * Loose existence check for a finished video: any video/* content type with a
 * sane filename and size. Unlike getVideoMetadata it does not restrict the
 * container, so library videos in formats WhatsApp cannot send (e.g. .webm)
 * can still be attached to a listing and played there; the WhatsApp send path
 * still validates the format itself before sending.
 */
export async function getVideoFileInfo(config: { url: string; key: string }, uploadId: string, fetcher = fetch): Promise<{ uploadId: string; filename: string; size: number; contentType: string } | null> {
  if (!VIDEO_ID_PATTERN.test(uploadId)) return null;
  try {
    const result = await fetcher(`${config.url}/videos/${uploadId}`, {
      headers: videoServerRequestHeaders(config.key), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000),
    });
    if (!result.ok || !result.headers.get("content-type")?.includes("application/json")) return null;
    const value: unknown = await result.json().catch(() => null);
    const data = value && typeof value === "object" ? value as Record<string, unknown> : {};
    if (typeof data.filename !== "string" || !SAFE_LIBRARY_FILENAME.test(data.filename) || !Number.isSafeInteger(data.size) || Number(data.size) <= 0) return null;
    const contentType = typeof data.content_type === "string" ? data.content_type.toLowerCase() : "";
    if (!contentType.startsWith("video/")) return null;
    return { uploadId, filename: data.filename, size: Number(data.size), contentType };
  } catch { return null; }
}

function catalogueVideo(item: unknown): LibraryVideo | null {
  if (!item || typeof item !== "object") return null;
  const record = item as Record<string, unknown>;
  const uploadId = typeof record.upload_id === "string" ? record.upload_id : undefined;
  if (!uploadId || !VIDEO_ID_PATTERN.test(uploadId)) return null;
  const title = typeof record.title === "string" && record.title.trim() ? record.title.trim() : undefined;
  const filename = title || (typeof record.filename === "string" ? record.filename : undefined);
  if (!filename || !SAFE_LIBRARY_FILENAME.test(filename)) return null;
  if (!Number.isSafeInteger(record.size) || Number(record.size) <= 0) return null;
  const durationSeconds = typeof record.duration_seconds === "number" && record.duration_seconds >= 0 ? record.duration_seconds : null;
  const createdAt = typeof record.completed_at === "string" && record.completed_at ? record.completed_at : typeof record.created_at === "string" && record.created_at ? record.created_at : null;
  return { uploadId, filename, size: Number(record.size), durationSeconds, createdAt };
}

async function mapInBatches<T, R>(items: T[], size: number, fn: (item: T) => Promise<R | null>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    const results = await Promise.all(items.slice(i, i + size).map(fn));
    for (const result of results) if (result !== null) out.push(result);
  }
  return out;
}

/**
 * List finished videos on the video server, newest first. Prefers the Mongo
 * catalogue (searchable, with durations); when the catalogue answers 503
 * (no Mongo configured) it falls back to the on-disk scan, resolving each
 * stored file to its original filename. Never throws.
 */
export async function fetchVideoLibrary(config: { url: string; key: string }, input: { q?: string; limit?: number; skip?: number } = {}, fetcher = fetch): Promise<VideoLibraryResult> {
  const limit = Math.min(100, Math.max(1, Math.floor(input.limit ?? 50)));
  const skip = Math.max(0, Math.floor(input.skip ?? 0));
  const q = typeof input.q === "string" ? input.q.trim().slice(0, 200) : "";
  const headers = videoServerRequestHeaders(config.key);
  try {
    const query = new URLSearchParams({ status: "complete", sort: "created_at", order: "desc", limit: String(limit), skip: String(skip) });
    if (q) query.set("q", q);
    const result = await fetcher(`${config.url}/uploads?${query}`, { headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000) });
    if (result.status === 503) {
      // No Mongo catalogue: fall through to the disk scan below.
    } else {
      if (!result.ok || !result.headers.get("content-type")?.includes("application/json")) return { videos: [], source: "unavailable" };
      const value: unknown = await result.json().catch(() => null);
      const items = value && typeof value === "object" && Array.isArray((value as Record<string, unknown>).items) ? (value as Record<string, unknown>).items as unknown[] : null;
      if (!items) return { videos: [], source: "unavailable" };
      return { videos: items.map(catalogueVideo).filter((video): video is LibraryVideo => video !== null), source: "catalogue" };
    }
  } catch { return { videos: [], source: "unavailable" }; }
  try {
    const result = await fetcher(`${config.url}/videos`, { headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000) });
    if (!result.ok || !result.headers.get("content-type")?.includes("application/json")) return { videos: [], source: "unavailable" };
    const value: unknown = await result.json().catch(() => null);
    if (!Array.isArray(value)) return { videos: [], source: "unavailable" };
    const files = value
      .filter((item): item is { name: string; size: number; modified: number } => !!item && typeof item === "object" && typeof (item as Record<string, unknown>).name === "string" && Number.isSafeInteger((item as Record<string, unknown>).size) && typeof (item as Record<string, unknown>).modified === "number")
      .map(item => ({ name: item.name as string, size: Number(item.size), modified: Number(item.modified) }))
      .sort((a, b) => b.modified - a.modified);
    const page = files.slice(skip, skip + limit);
    const videos = await mapInBatches(page, 5, async file => {
      const uploadId = file.name.replace(/\.[^.]+$/, "");
      if (!VIDEO_ID_PATTERN.test(uploadId)) return null;
      const info = await getVideoFileInfo(config, uploadId, fetcher);
      if (!info) return null;
      if (q && !info.filename.toLowerCase().includes(q.toLowerCase())) return null;
      return { uploadId, filename: info.filename, size: info.size, durationSeconds: null, createdAt: new Date(file.modified * 1000).toISOString() };
    });
    return { videos, source: "disk" };
  } catch { return { videos: [], source: "unavailable" }; }
}
