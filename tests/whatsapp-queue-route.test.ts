import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { NextRequest } from "next/server";

const queuePayload = {
  counts: { queued: 1, sending: 0, sent: 2, failed: 0, unconfirmed: 0, cancelled: 0 },
  paused: false, user_paused: false, workers: 5, parallel_same_number: false, whatsapp: "connected",
  jobs: [{ id: 3, batch_id: "b1", upload_id: "a".repeat(32), filename: "tour.mp4", media_kind: "video", to: "…6543", status: "sent", attempts: 1, error: null, unconfirmed: false, sent_as: "video", message_id: "msg-1", note: null, timings: { check: 0.1, convert: 4.9, send: 0.2 }, created_at: "2026-12-07T10:00:00", finished_at: "2026-12-07T10:01:00" }],
};

async function loadRoute() {
  const folder = await mkdtemp(`${tmpdir()}/whatsapp-queue-route-`);
  let source = await readFile("app/api/whatsapp/queue/route.ts", "utf8");
  source = source.replace('import { requireListingsAccess } from "@/lib/auth/requireSession";', `export const fixture = { access: "allowed" as "allowed" | "denied" | "unauthenticated", config: null as any, queue: null as any, queueError: false, seen: null as any };
const requireListingsAccess = async () => ({ response: fixture.access === "allowed" ? null : NextResponse.json({ error: fixture.access === "unauthenticated" ? "Not authenticated." : "You don't have access to manage listings." }, { status: fixture.access === "unauthenticated" ? 401 : 403 }) });`);
  source = source.replace('import { resolvedVideoUploadConfig } from "@/lib/video-upload-settings";', `const resolvedVideoUploadConfig = async (_url: string) => fixture.config;`);
  source = source.replace('import { fetchVideoServerQueue, QUEUE_JOB_STATUSES } from "@/lib/video-delivery";', `const QUEUE_JOB_STATUSES = ["queued", "sending", "sent", "failed", "unconfirmed", "cancelled"];
const fetchVideoServerQueue = async (config: any, query: any) => { fixture.seen = { config, query }; if (fixture.queueError) throw new Error("down"); return fixture.queue; };`);
  source = source.replace('"next/server"', JSON.stringify(createRequire(import.meta.url).resolve("next/server")));
  const file = `${folder}/route.ts`;
  await writeFile(file, source);
  const route = await import(pathToFileURL(file).href);
  return { route, folder };
}

test("WhatsApp queue route gates listings staff, maps setup/unreachable, and forwards the query", async () => {
  const previous = process.env.NEXTAUTH_SECRET; process.env.NEXTAUTH_SECRET = "queue-route-test";
  const { route, folder } = await loadRoute();
  try {
    const get = (url: string) => route.GET(new NextRequest(url));
    route.fixture.access = "unauthenticated";
    assert.equal((await get("http://localhost:3000/api/whatsapp/queue")).status, 401);
    route.fixture.access = "denied";
    assert.equal((await get("http://localhost:3000/api/whatsapp/queue")).status, 403);
    route.fixture.access = "allowed";
    route.fixture.config = null;
    const setup = await get("http://localhost:3000/api/whatsapp/queue");
    assert.equal(setup.status, 503);
    assert.equal((await setup.json()).code, "videoServerSetup");
    route.fixture.config = { url: "https://video.example", key: "secret" };
    route.fixture.queueError = true;
    const down = await get("http://localhost:3000/api/whatsapp/queue");
    assert.equal(down.status, 502);
    assert.equal((await down.json()).code, "queueFailed");
    route.fixture.queueError = false;
    route.fixture.queue = queuePayload;
    const invalid = await get("http://localhost:3000/api/whatsapp/queue?status=bogus");
    assert.equal(invalid.status, 400);
    const ok = await get("http://localhost:3000/api/whatsapp/queue?status=sent&limit=999&offset=-5");
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("cache-control"), "no-store, private");
    assert.deepEqual(await ok.json(), queuePayload);
    assert.equal(route.fixture.seen.config, route.fixture.config);
    assert.equal(route.fixture.seen.query.status, "sent");
    assert.equal(route.fixture.seen.query.limit, 500);
    assert.equal(route.fixture.seen.query.offset, 0);
    const plain = await get("http://localhost:3000/api/whatsapp/queue");
    assert.equal(plain.status, 200);
    assert.equal(route.fixture.seen.query.status, undefined);
    assert.equal(route.fixture.seen.query.limit, 100);
    assert.equal(route.fixture.seen.query.offset, 0);
  } finally {
    if (previous === undefined) delete process.env.NEXTAUTH_SECRET; else process.env.NEXTAUTH_SECRET = previous;
    await rm(folder, { recursive: true, force: true });
  }
});
