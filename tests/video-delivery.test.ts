import assert from "node:assert/strict";
import { test } from "node:test";
import { forwardedVideoHeaders, getVideoMetadata, WHATSAPP_VIDEO_MAX_BYTES, deleteVideoFromServer, sendVideoViaVideoServer, sendTextViaVideoServer, fetchVideoServerGroups, fetchVideoServerQueue, parseVideoServerQueue, getVideoFileInfo, fetchVideoLibrary } from "../lib/video-delivery";

test("video metadata checks identifier, filename, MIME type and size", async () => {
  const config = { url: "https://video.example", key: "secret" };
  const valid = await getVideoMetadata(config, "a".repeat(32), async (url, options) => {
    assert.equal(url, `${config.url}/videos/${"a".repeat(32)}`);
    assert.equal(new Headers(options?.headers).get("X-API-Key"), config.key);
    return Response.json({ filename: "home.mp4", size: 2048, content_type: "video/mp4", sha256: "a".repeat(64) });
  });
  assert.deepEqual(valid, { uploadId: "a".repeat(32), filename: "home.mp4", size: 2048, contentType: "video/mp4" });
  assert.equal(WHATSAPP_VIDEO_MAX_BYTES, 64 * 1024 * 1024);
  // WebM (and M4V) are accepted too: the video server transcodes them to
  // H.264/AAC MP4 before sending on WhatsApp, so refusing them here only
  // produced a misleading "videoUnavailable" for a video that plays fine.
  assert.deepEqual(await getVideoMetadata(config, "a".repeat(32), async () => Response.json({ filename: "tour.webm", size: 2048, content_type: "video/webm" })), { uploadId: "a".repeat(32), filename: "tour.webm", size: 2048, contentType: "video/webm" });
  assert.deepEqual(await getVideoMetadata(config, "a".repeat(32), async () => Response.json({ filename: "tour.m4v", size: 2048, content_type: "video/x-m4v" })), { uploadId: "a".repeat(32), filename: "tour.m4v", size: 2048, contentType: "video/x-m4v" });
  for (const data of [
    { filename: "../secrets.mp4", size: 2, content_type: "video/mp4" },
    { filename: "home.mp4", size: -1, content_type: "video/mp4" },
  ]) assert.equal(await getVideoMetadata(config, "a".repeat(32), async () => Response.json(data)), null);
  assert.equal(await getVideoMetadata(config, "not-an-id", async () => { throw new Error("must not fetch"); }), null);
});

test("video proxy headers preserve ranges and use a safe download name", () => {
  const result = new Response(null, { status: 206, headers: { "Content-Type": "video/mp4", "Content-Length": "12", "Content-Range": "bytes 0-11/24", "Accept-Ranges": "bytes" } });
  const headers = forwardedVideoHeaders(result, "attachment", "estate tour.mp4");
  assert.equal(headers.get("Content-Type"), "video/mp4");
  assert.equal(headers.get("Content-Range"), "bytes 0-11/24");
  assert.match(headers.get("Content-Disposition") || "", /filename\*=UTF-8''estate%20tour.mp4/);
  assert.equal(headers.get("Cache-Control"), "private, no-store");
});

test("video delete returns true on 204 or 404 and never throws", async () => {
  const config = { url: "https://video.example", key: "secret" };
  const id = "b".repeat(32);
  const deleted = await deleteVideoFromServer(config, id, async (url, options) => {
    assert.equal(url, `${config.url}/videos/${id}`);
    assert.equal(options?.method, "DELETE");
    assert.equal(new Headers(options?.headers).get("X-API-Key"), config.key);
    return new Response(null, { status: 204 });
  });
  assert.equal(deleted, true);
  assert.equal(await deleteVideoFromServer(config, id, async () => new Response(null, { status: 404 })), true);
  assert.equal(await deleteVideoFromServer(config, id, async () => new Response(null, { status: 500 })), false);
  assert.equal(await deleteVideoFromServer(config, id, async () => { throw new Error("down"); }), false);
  assert.equal(await deleteVideoFromServer(config, "not-an-id", async () => { throw new Error("must not fetch"); }), false);
});

test("video-server send queues the video as plain digits and maps failures to send codes", async () => {
  const config = { url: "https://video.example", key: "secret" };
  const id = "c".repeat(32);
  const sent = await sendVideoViaVideoServer(config, { to: "966501234567@c.us", uploadId: id, caption: "Title\nPrice: 100" }, async (url, options) => {
    assert.equal(url, `${config.url}/whatsapp/send`);
    assert.equal(options?.method, "POST");
    assert.equal(new Headers(options?.headers).get("X-API-Key"), config.key);
    assert.deepEqual(JSON.parse(options?.body as string), { to: "966501234567", video_ids: [id], caption: "Title\nPrice: 100" });
    return Response.json({ batch_id: "abc123", queued: 1, whatsapp: "connected" });
  });
  assert.deepEqual(sent, { ok: true, batchId: "abc123", whatsapp: "connected" });
  assert.deepEqual(await sendVideoViaVideoServer(config, { to: "966501234567", uploadId: id, caption: "" }, async () => Response.json({ batch_id: "x", queued: 1, whatsapp: "connecting" })), { ok: true, batchId: "x", whatsapp: "connecting" });
  assert.deepEqual(await sendVideoViaVideoServer(config, { to: "966501234567", uploadId: id, caption: "" }, async () => new Response(null, { status: 404 })), { ok: false, code: "videoUnavailable" });
  assert.deepEqual(await sendVideoViaVideoServer(config, { to: "966501234567", uploadId: id, caption: "" }, async () => new Response(null, { status: 413 })), { ok: false, code: "videoTooLarge" });
  assert.deepEqual(await sendVideoViaVideoServer(config, { to: "966501234567", uploadId: id, caption: "" }, async () => new Response(null, { status: 500 })), { ok: false, code: "sendFailed" });
  assert.deepEqual(await sendVideoViaVideoServer(config, { to: "966501234567", uploadId: id, caption: "" }, async () => { throw new Error("down"); }), { ok: false, code: "sendFailed" });
  assert.deepEqual(await sendVideoViaVideoServer(config, { to: "966501234567", uploadId: "not-an-id", caption: "" }, async () => { throw new Error("must not fetch"); }), { ok: false, code: "videoUnavailable" });
});

test("video-server text send posts plain digits and maps failures to send codes", async () => {
  const config = { url: "https://video.example", key: "secret" };
  const sent = await sendTextViaVideoServer(config, { to: "966501234567@c.us", text: "Hello" }, async (url, options) => {
    assert.equal(url, `${config.url}/whatsapp/send-text`);
    assert.equal(options?.method, "POST");
    assert.equal(new Headers(options?.headers).get("X-API-Key"), config.key);
    assert.deepEqual(JSON.parse(options?.body as string), { to: "966501234567", text: "Hello" });
    return Response.json({ message_id: "true_966501234567@c.us_ABC", to: "966501234567@c.us" });
  });
  assert.deepEqual(sent, { ok: true, messageId: "true_966501234567@c.us_ABC" });
  assert.deepEqual(await sendTextViaVideoServer(config, { to: "120363123456789012-1234567890@g.us", text: "Group" }, async (url, options) => {
    assert.deepEqual(JSON.parse(options?.body as string), { to: "120363123456789012-1234567890@g.us", text: "Group" });
    return Response.json({ message_id: "group-msg-1", to: "120363123456789012-1234567890@g.us" });
  }), { ok: true, messageId: "group-msg-1" });
  assert.deepEqual(await sendTextViaVideoServer(config, { to: "123456@lid", text: "Lid" }, async (url, options) => {
    assert.deepEqual(JSON.parse(options?.body as string), { to: "123456@lid", text: "Lid" });
    return Response.json({ message_id: "lid-msg-1", to: "123456@lid" });
  }), { ok: true, messageId: "lid-msg-1" });
  assert.deepEqual(await sendTextViaVideoServer(null, { to: "966501234567", text: "Hi" }, async () => { throw new Error("must not fetch"); }), { ok: false, code: "videoServerSetup" });
  for (const status of [400, 422, 502, 503]) assert.deepEqual(await sendTextViaVideoServer(config, { to: "966501234567", text: "Hi" }, async () => new Response(null, { status })), { ok: false, code: "sendFailed" });
  assert.deepEqual(await sendTextViaVideoServer(config, { to: "966501234567", text: "Hi" }, async () => Response.json({ to: "966501234567@c.us" })), { ok: false, code: "sendFailed" });
  assert.deepEqual(await sendTextViaVideoServer(config, { to: "966501234567", text: "Hi" }, async () => { throw new Error("down"); }), { ok: false, code: "sendFailed" });
});

test("video-server group fetch parses bare arrays and wrappers, skipping invalid ids", async () => {
  const config = { url: "https://video.example", key: "secret" };
  const groups = await fetchVideoServerGroups(config, async (url) => {
    assert.equal(url, `${config.url}/whatsapp/groups`);
    return Response.json([{ id: "123@g.us", name: "Office" }, { id: "123@g.us", name: "Office" }, { id: "456@g.us", subject: "Sales" }, { id: "966500000000@c.us", name: "Private" }, { id: "nope", name: "Bad" }]);
  });
  assert.deepEqual(groups, [{ id: "123@g.us", name: "Office" }, { id: "456@g.us", name: "Sales" }]);
  const wrapped = await fetchVideoServerGroups(config, async () => Response.json({ groups: [{ id: "120363111-222@g.us", name: "Dashed" }] }));
  assert.deepEqual(wrapped, [{ id: "120363111-222@g.us", name: "Dashed" }]);
  await assert.rejects(fetchVideoServerGroups(config, async () => new Response(null, { status: 503 })), /Could not load groups/);
  await assert.rejects(fetchVideoServerGroups(config, async () => Response.json({ groups: "nope" })), /Invalid group list/);
});

test("loose video file info accepts any video container and rejects bad metadata", async () => {
  const config = { url: "https://video.example", key: "secret" };
  const id = "d".repeat(32);
  const webm = await getVideoFileInfo(config, id, async () => Response.json({ filename: "course.webm", size: 9000000, content_type: "video/webm" }));
  assert.deepEqual(webm, { uploadId: id, filename: "course.webm", size: 9000000, contentType: "video/webm" });
  assert.equal(await getVideoFileInfo(config, id, async () => Response.json({ filename: "clip.mp4", size: 100, content_type: "audio/mpeg" })), null);
  assert.equal(await getVideoFileInfo(config, id, async () => Response.json({ filename: "../bad.mp4", size: 100, content_type: "video/mp4" })), null);
  assert.equal(await getVideoFileInfo(config, id, async () => Response.json({ filename: "clip.mp4", size: 0, content_type: "video/mp4" })), null);
  assert.equal(await getVideoFileInfo(config, "not-an-id", async () => { throw new Error("must not fetch"); }), null);
  assert.equal(await getVideoFileInfo(config, id, async () => { throw new Error("down"); }), null);
});

test("video library prefers the catalogue and maps its fields", async () => {
  const config = { url: "https://video.example", key: "secret" };
  const first = "a".repeat(32); const second = "b".repeat(32);
  const result = await fetchVideoLibrary(config, { q: "tour" }, async (url) => {
    assert.ok((url as string).includes("/uploads?status=complete"));
    assert.ok((url as string).includes("q=tour"));
    assert.ok((url as string).includes("sort=created_at"));
    return Response.json({ items: [
      { upload_id: first, title: "Villa tour", filename: "villa.mp4", size: 1200000, status: "complete", duration_seconds: 95, completed_at: "2026-12-03T10:00:00.000Z", created_at: "2026-12-03T09:00:00.000Z" },
      { upload_id: second, filename: "flat.mov", size: 800000, status: "complete", duration_seconds: null, created_at: "2026-12-02T10:00:00.000Z" },
      { upload_id: "not-an-id", filename: "bad.mp4", size: 10, status: "complete" },
      { upload_id: "c".repeat(32), filename: "broken.mp4", size: -5, status: "complete" },
    ], total: 4 });
  });
  assert.equal(result.source, "catalogue");
  assert.deepEqual(result.videos, [
    { uploadId: first, filename: "Villa tour", size: 1200000, durationSeconds: 95, createdAt: "2026-12-03T10:00:00.000Z" },
    { uploadId: second, filename: "flat.mov", size: 800000, durationSeconds: null, createdAt: "2026-12-02T10:00:00.000Z" },
  ]);
});

test("video library falls back to the disk scan when the catalogue is unavailable", async () => {
  const config = { url: "https://video.example", key: "secret" };
  const first = "a".repeat(32); const second = "b".repeat(32);
  const stub = async (url: unknown) => {
    const text = String(url);
    if (text.includes("/uploads?status=complete")) return new Response(null, { status: 503 });
    if (text.endsWith("/videos")) return Response.json([
      { name: `${second}.mp4`, size: 500, modified: 1700000000 },
      { name: `${first}.webm`, size: 900, modified: 1700000100 },
      { name: "not-an-id.mp4", size: 10, modified: 1700000200 },
      { name: "orphan.mp4", size: 10, modified: 1700000300 },
    ]);
    if (text.endsWith(`/videos/${first}`)) return Response.json({ filename: "course.webm", size: 900, content_type: "video/webm" });
    if (text.endsWith(`/videos/${second}`)) return Response.json({ filename: "tour.mp4", size: 500, content_type: "video/mp4" });
    return new Response(null, { status: 404 });
  };
  const result = await fetchVideoLibrary(config, {}, stub as never);
  assert.equal(result.source, "disk");
  // Newest first by modified; the unresolvable stored names are skipped.
  assert.deepEqual(result.videos, [
    { uploadId: first, filename: "course.webm", size: 900, durationSeconds: null, createdAt: new Date(1700000100 * 1000).toISOString() },
    { uploadId: second, filename: "tour.mp4", size: 500, durationSeconds: null, createdAt: new Date(1700000000 * 1000).toISOString() },
  ]);
  const filtered = await fetchVideoLibrary(config, { q: "COURSE" }, stub as never);
  assert.deepEqual(filtered.videos.map(video => video.uploadId), [first]);
});

test("video library returns unavailable when the server cannot be reached", async () => {
  const config = { url: "https://video.example", key: "secret" };
  assert.deepEqual(await fetchVideoLibrary(config, {}, async () => { throw new Error("down"); }), { videos: [], source: "unavailable" });
  assert.deepEqual(await fetchVideoLibrary(config, {}, async () => new Response(null, { status: 500 })), { videos: [], source: "unavailable" });
  assert.deepEqual(await fetchVideoLibrary(config, {}, async (url) => {
    if ((url as string).endsWith("/uploads?status=complete&sort=created_at&order=desc&limit=50&skip=0")) return new Response(null, { status: 503 });
    return new Response(null, { status: 500 });
  }), { videos: [], source: "unavailable" });
});

const queuePayload = {
  counts: { queued: 1, sending: 1, sent: 1, failed: 0, unconfirmed: 0, cancelled: 0 },
  paused: false, user_paused: false, workers: 5, parallel_same_number: false, whatsapp: "connected",
  jobs: [
    { id: 7, batch_id: "b1", upload_id: "a".repeat(32), filename: "tour.mp4", media_kind: "video", to: "…6543", status: "sending", attempts: 1, error: null, unconfirmed: false, sent_as: null, message_id: null, note: null, timings: null, created_at: "2026-12-07T10:00:00", finished_at: null, worker: 2, progress: { stage: "converting", fraction: 0.5, done: 10, total: 20 } },
    { id: 6, batch_id: "b1", upload_id: "a".repeat(32), filename: "villa.mp4", media_kind: "video", to: "…0357", status: "sent", attempts: 1, error: null, unconfirmed: false, sent_as: "video", message_id: "msg-1", note: null, timings: { check: 0.1, convert: 4.9, send: 0.2 }, created_at: "2026-12-07T09:00:00", finished_at: "2026-12-07T09:01:00" },
    { id: 5, batch_id: null, upload_id: null, filename: "bad.mp4", media_kind: "video", to: "…0000", status: "bogus", attempts: 0, error: null, unconfirmed: false, sent_as: null, message_id: null, note: null, timings: null, created_at: null, finished_at: null },
    { id: "x", filename: "bad2.mp4", to: "…0000", status: "sent" },
    null,
  ],
};

test("video-server queue fetch forwards the query and parses jobs, skipping malformed ones", async () => {
  const config = { url: "https://video.example", key: "secret" };
  const queue = await fetchVideoServerQueue(config, { status: "sending", limit: 50, offset: 10 }, async (url, options) => {
    assert.equal(url, `${config.url}/whatsapp/queue?status=sending&limit=50&offset=10`);
    assert.equal(new Headers(options?.headers).get("X-API-Key"), config.key);
    return Response.json(queuePayload);
  });
  assert.equal(queue.whatsapp, "connected");
  assert.equal(queue.paused, false);
  assert.deepEqual(queue.counts, { queued: 1, sending: 1, sent: 1, failed: 0, unconfirmed: 0, cancelled: 0 });
  assert.equal(queue.jobs.length, 2);
  assert.equal(queue.jobs[0].status, "sending");
  assert.equal(queue.jobs[0].to, "…6543");
  assert.deepEqual(queue.jobs[0].progress, { stage: "converting", fraction: 0.5, done: 10, total: 20 });
  assert.equal(queue.jobs[0].worker, 2);
  assert.deepEqual(queue.jobs[1].timings, { check: 0.1, convert: 4.9, send: 0.2 });
  assert.equal(queue.jobs[1].sent_as, "video");
  await assert.rejects(fetchVideoServerQueue(config, {}, async () => new Response(null, { status: 503 })), /Could not load queue/);
  await assert.rejects(fetchVideoServerQueue(config, {}, async () => Response.json({ jobs: "nope" })), /Invalid queue/);
  assert.throws(() => parseVideoServerQueue({}), /Invalid queue/);
  assert.throws(() => parseVideoServerQueue(null), /Invalid queue/);
});
