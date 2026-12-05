import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { NextRequest } from "next/server";
import { completedVideoReference } from "../lib/local-video";
import { propertyInputSchema } from "../lib/validations/property";

const nextServerPath = JSON.stringify(createRequire(import.meta.url).resolve("next/server"));

async function loadRoute(relative: string, folder: string) {
  let source = await readFile(relative, "utf8");
  source = source.replace('import { requireListingsAccess } from "@/lib/auth/requireSession";', `export const fixture = { listings: true, config: { url: "https://video.example", key: "secret" } as any }; const requireListingsAccess = async () => ({ response: fixture.listings ? null : NextResponse.json({ error: "Forbidden." }, { status: 403 }) });`);
  source = source.replace('import { resolvedVideoUploadConfig } from "@/lib/video-upload-settings";', `const resolvedVideoUploadConfig = async (_url: string) => fixture.config;`);
  source = source.replace('"next/server"', nextServerPath)
    .replace('"@/lib/video-delivery"', JSON.stringify(path.resolve("lib/video-delivery.ts")))
    .replace('"@/lib/local-video"', JSON.stringify(path.resolve("lib/local-video.ts")))
    .replace('"@/lib/same-site"', JSON.stringify(path.resolve("lib/same-site.ts")));
  const file = `${folder}/route.ts`; await writeFile(file, source);
  return import(pathToFileURL(file).href);
}

function withSecret(value: string) {
  const previous = process.env.NEXTAUTH_SECRET; process.env.NEXTAUTH_SECRET = value;
  return () => { if (previous === undefined) delete process.env.NEXTAUTH_SECRET; else process.env.NEXTAUTH_SECRET = previous; };
}

test("library route lists catalogue videos, and rejects non-listings roles and missing config", async () => {
  const folder = await mkdtemp(`${tmpdir()}/video-library-`);
  const restoreSecret = withSecret("library-route-test");
  const originalFetch = globalThis.fetch;
  try {
    const route = await loadRoute("app/api/local-videos/library/route.ts", folder);
    const first = "a".repeat(32);
    globalThis.fetch = (async (url: unknown) => {
      if (String(url).includes("/uploads?status=complete")) return Response.json({ items: [{ upload_id: first, title: "Villa tour", filename: "villa.mp4", size: 1200000, status: "complete", duration_seconds: 95, created_at: "2026-12-03T10:00:00.000Z" }], total: 1 });
      return new Response(null, { status: 404 });
    }) as typeof fetch;
    const res = await route.GET(new NextRequest("http://localhost:3000/api/local-videos/library?q=tour"));
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.source, "catalogue");
    assert.deepEqual(data.videos, [{ uploadId: first, filename: "Villa tour", size: 1200000, durationSeconds: 95, createdAt: "2026-12-03T10:00:00.000Z" }]);
    route.fixture.config = null;
    assert.equal((await route.GET(new NextRequest("http://localhost:3000/api/local-videos/library"))).status, 503);
    route.fixture.config = { url: "https://video.example", key: "secret" };
    route.fixture.listings = false;
    assert.equal((await route.GET(new NextRequest("http://localhost:3000/api/local-videos/library"))).status, 403);
  } finally { globalThis.fetch = originalFetch; restoreSecret(); await rm(folder, { recursive: true, force: true }); }
});

test("thumbnail route streams the video-server JPEG and maps upstream failures", async () => {
  const folder = await mkdtemp(`${tmpdir()}/video-thumbnail-`);
  const restoreSecret = withSecret("thumbnail-route-test");
  const originalFetch = globalThis.fetch;
  try {
    const route = await loadRoute("app/api/local-videos/thumbnail/[id]/route.ts", folder);
    const id = "b".repeat(32);
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    globalThis.fetch = (async (url: unknown, options: any) => {
      assert.equal(String(url), `https://video.example/videos/${id}/thumbnail`);
      assert.equal(options?.headers?.["X-API-Key"], "secret");
      return new Response(jpeg, { status: 200, headers: { "Content-Type": "image/jpeg", "Content-Length": String(jpeg.length) } });
    }) as typeof fetch;
    const res = await route.GET(new NextRequest(`http://localhost:3000/api/local-videos/thumbnail/${id}`), { params: Promise.resolve({ id }) });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "image/jpeg");
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(new Uint8Array(await res.arrayBuffer()), jpeg);
    assert.equal((await route.GET(new NextRequest("http://localhost:3000/api/local-videos/thumbnail/not-an-id"), { params: Promise.resolve({ id: "not-an-id" }) })).status, 400);
    globalThis.fetch = (async () => new Response(null, { status: 404 })) as typeof fetch;
    assert.equal((await route.GET(new NextRequest(`http://localhost:3000/api/local-videos/thumbnail/${id}`), { params: Promise.resolve({ id }) })).status, 404);
    globalThis.fetch = (async () => new Response(null, { status: 500 })) as typeof fetch;
    assert.equal((await route.GET(new NextRequest(`http://localhost:3000/api/local-videos/thumbnail/${id}`), { params: Promise.resolve({ id }) })).status, 502);
    route.fixture.listings = false;
    assert.equal((await route.GET(new NextRequest(`http://localhost:3000/api/local-videos/thumbnail/${id}`), { params: Promise.resolve({ id }) })).status, 403);
  } finally { globalThis.fetch = originalFetch; restoreSecret(); await rm(folder, { recursive: true, force: true }); }
});

test("select route returns a signed receipt the listing form accepts", async () => {
  const folder = await mkdtemp(`${tmpdir()}/video-select-`);
  const restoreSecret = withSecret("select-route-test");
  const originalFetch = globalThis.fetch;
  try {
    const route = await loadRoute("app/api/local-videos/select/route.ts", folder);
    const id = "c".repeat(32);
    globalThis.fetch = (async (url: unknown) => {
      if (String(url).endsWith(`/videos/${id}`)) return Response.json({ filename: "tour.mp4", size: 1200000, content_type: "video/mp4" });
      return new Response(null, { status: 404 });
    }) as typeof fetch;
    async function post(body: unknown, origin = "http://localhost:3000") {
      return route.POST(new NextRequest("http://localhost:3000/api/local-videos/select", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(body) }));
    }
    const res = await post({ uploadId: id });
    assert.equal(res.status, 200);
    const data = await res.json();
    const reference = completedVideoReference(data.receipt);
    assert.equal(reference?.uploadId, id);
    assert.equal(reference?.filename, "tour.mp4");
    assert.equal(reference?.size, 1200000);
    assert.match(reference?.backend || "", /^[a-f0-9]{64}$/);
    // Regression: the receipt must also pass the listing form's own schema —
    // the form rejects anything `validVideoReceipt` does not accept, so a
    // receipt that only passes `completedVideoReference` still fails to save.
    assert.equal(propertyInputSchema.safeParse({ title: "Test home", category: "apartment", listingType: "sale", description: "A test property description", localVideo: data.receipt }).success, true);
    // A .webm library video can be selected (loose info check), even though
    // the strict metadata check rejects it — the WhatsApp send path still
    // validates the format itself at send time.
    globalThis.fetch = (async () => Response.json({ filename: "course.webm", size: 9000000, content_type: "video/webm" })) as typeof fetch;
    const webm = await post({ uploadId: id });
    assert.equal(webm.status, 200);
    assert.equal(completedVideoReference((await webm.json()).receipt)?.filename, "course.webm");
    // Unknown video -> 404; bad id -> 400; public origin -> 403; non-listings -> 403; no config -> 503.
    globalThis.fetch = (async () => new Response(null, { status: 404 })) as typeof fetch;
    assert.equal((await post({ uploadId: "d".repeat(32) })).status, 404);
    assert.equal((await post({ uploadId: "nope" })).status, 400);
    assert.equal((await post({ uploadId: id }, "https://evil.test")).status, 403);
    route.fixture.listings = false;
    assert.equal((await post({ uploadId: id })).status, 403);
    route.fixture.listings = true;
    route.fixture.config = null;
    assert.equal((await post({ uploadId: id })).status, 503);
  } finally { globalThis.fetch = originalFetch; restoreSecret(); await rm(folder, { recursive: true, force: true }); }
});
