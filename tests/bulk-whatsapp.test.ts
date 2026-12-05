import { test } from "node:test";
import assert from "node:assert/strict";
import { sendPropertiesToWhatsApp, type BulkSendListing } from "../lib/bulk-whatsapp";

type ScriptedReply = { ok: boolean; code?: string } | Error;

function makeFetcher(script: Map<string, ScriptedReply[]>) {
  const calls: { id: string; includeVideo: boolean }[] = [];
  const fetcher = (async (url: unknown, init?: { body?: unknown }) => {
    const body = JSON.parse(String((init as { body?: string }).body ?? "{}")) as { includeVideo?: boolean };
    const id = String(url).split("/")[3];
    calls.push({ id, includeVideo: Boolean(body.includeVideo) });
    const queue = script.get(id) ?? [{ ok: true }];
    const next = queue.shift() ?? { ok: true };
    if (next instanceof Error) throw next;
    return { ok: next.ok, json: async () => (next.ok ? { success: true } : { code: next.code ?? "sendFailed" }) };
  }) as unknown as typeof fetch;
  return { fetcher, calls };
}

const videoA: BulkSendListing = { _id: "64a1b2c3d4e5f60718293a4a", localVideo: "receipt-a" };
const videoB: BulkSendListing = { _id: "64a1b2c3d4e5f60718293a4b", localVideo: "receipt-b" };
const textOnly: BulkSendListing = { _id: "64a1b2c3d4e5f60718293a4c", localVideo: null };

test("bulk send sends every listing in order, with video where attached", async () => {
  const { fetcher, calls } = makeFetcher(new Map());
  const results = await sendPropertiesToWhatsApp([videoA, textOnly, videoB], { phone: "+966500000000", locale: "ar", attachVideos: true }, fetcher);
  assert.deepEqual(results, [
    { id: videoA._id, status: "sent" },
    { id: textOnly._id, status: "sent" },
    { id: videoB._id, status: "sent" },
  ]);
  assert.deepEqual(calls.map(call => call.id), [videoA._id, textOnly._id, videoB._id]);
  assert.deepEqual(calls.map(call => call.includeVideo), [true, false, true]);
});

test("bulk send falls back to text when a video cannot be sent, and keeps going", async () => {
  const { fetcher, calls } = makeFetcher(new Map([
    [videoA._id, [{ ok: false, code: "videoUnavailable" }, { ok: true }]],
    [videoB._id, [{ ok: false, code: "videoTooLarge" }, { ok: true }]],
  ]));
  const results = await sendPropertiesToWhatsApp([videoA, videoB], { phone: "+966500000000", locale: "en", attachVideos: true }, fetcher);
  assert.deepEqual(results, [
    { id: videoA._id, status: "sentWithoutVideo" },
    { id: videoB._id, status: "sentWithoutVideo" },
  ]);
  assert.deepEqual(calls, [
    { id: videoA._id, includeVideo: true }, { id: videoA._id, includeVideo: false },
    { id: videoB._id, includeVideo: true }, { id: videoB._id, includeVideo: false },
  ]);
});

test("bulk send marks failures and still sends the rest, in order", async () => {
  const { fetcher, calls } = makeFetcher(new Map([
    [videoA._id, [{ ok: false, code: "sendFailed" }]],
    [textOnly._id, [new Error("network down")]],
  ]));
  const results = await sendPropertiesToWhatsApp([videoA, textOnly, videoB], { phone: "+966500000000", locale: "ar", attachVideos: true }, fetcher);
  assert.deepEqual(results, [
    { id: videoA._id, status: "failed", code: "sendFailed" },
    { id: textOnly._id, status: "failed", code: "sendFailed" },
    { id: videoB._id, status: "sent" },
  ]);
  assert.deepEqual(calls.map(call => call.id), [videoA._id, textOnly._id, videoB._id]);
  // A text-only failure is not retried, and a video failure with a non-video
  // code is not retried as text either: one attempt each.
  assert.equal(calls.length, 3);
});

test("bulk send with videos off never attaches a video", async () => {
  const { fetcher, calls } = makeFetcher(new Map());
  const results = await sendPropertiesToWhatsApp([videoA], { phone: "+966500000000", locale: "en", attachVideos: false }, fetcher);
  assert.deepEqual(results, [{ id: videoA._id, status: "sent" }]);
  assert.deepEqual(calls, [{ id: videoA._id, includeVideo: false }]);
});

test("bulk send reports the text retry's failure when both attempts fail", async () => {
  const { fetcher } = makeFetcher(new Map([
    [videoA._id, [{ ok: false, code: "videoUnavailable" }, { ok: false, code: "sendFailed" }]],
  ]));
  const results = await sendPropertiesToWhatsApp([videoA], { phone: "+966500000000", locale: "ar", attachVideos: true }, fetcher);
  assert.deepEqual(results, [{ id: videoA._id, status: "failed", code: "sendFailed" }]);
});
