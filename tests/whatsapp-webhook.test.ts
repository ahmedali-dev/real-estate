import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { NextRequest } from "next/server";

const TIKTOK_URL = "https://www.tiktok.com/@office/video/1234567890123456789";
const DTO = {
  _id: "507f1f77bcf86cd799439011", title: "Villa for sale", category: "apartment", listingType: "sale",
  status: "available", visibility: "public", price: 1500000, rentalPeriod: null, propertyType: "villa",
  description: "Spacious villa.", location: { city: "Riyadh" }, details: {}, units: [], images: [], tiktokUrl: TIKTOK_URL,
};

async function loadRoute() {
  const folder = await mkdtemp(`${tmpdir()}/whatsapp-webhook-`);
  let source = await readFile("app/api/webhooks/whatsapp/route.ts", "utf8");
  source = source
    .replace(/['"]next\/server['"]/, JSON.stringify(createRequire(import.meta.url).resolve("next/server")))
    .replace('"@/lib/tiktok-lookup"', JSON.stringify(path.resolve("lib/tiktok-lookup.ts")))
    .replace('"@/lib/property-message"', JSON.stringify(path.resolve("lib/property-message.ts")))
    .replace(/import mongoose from 'mongoose';/, `export const fixture = {
      config: { url: "https://video.example", key: "secret" },
      listings: [] as any[],
      sent: [] as any[],
      sendResult: { ok: true, messageId: "true_966500000000@c.us_ABC" } as any,
      receipts: new Map<string, string>(),
      claims: { updateOne: async (filter: any, update: any, _options: any) => {
        const id = String(filter._id);
        if (update.$setOnInsert) {
          if (fixture.receipts.has(id)) return { upsertedCount: 0 };
          fixture.receipts.set(id, update.$setOnInsert.status);
          return { upsertedCount: 1 };
        }
        fixture.receipts.set(id, update.$set.status);
        return { upsertedCount: 0 };
      } },
    };
    const mongoose = { connection: { collection: () => fixture.claims } };`)
    .replace(/import \{ connectToDatabase \} from '@\/lib\/mongodb\/connect';/, `const connectToDatabase = async () => {};`)
    .replace(/import \{ Property \} from '@\/models\/Property';/, `const Property = { find: async () => fixture.listings };`)
    .replace(/import \{ serializeProperty \} from '@\/lib\/mongodb\/serialize';/, `const serializeProperty = (doc: any) => doc.dto;`)
    .replace(/import \{ resolvedVideoUploadConfig \} from '@\/lib\/video-upload-settings';/, `const resolvedVideoUploadConfig = async () => fixture.config;`)
    .replace(/import \{ sendTextViaVideoServer \} from '@\/lib\/video-delivery';/, `const sendTextViaVideoServer = async (_config: any, input: any) => { fixture.sent.push(input); return fixture.sendResult; };`)
    .replace(/import \{ configuredPublicSiteOrigin \} from '@\/lib\/site-url';/, `const configuredPublicSiteOrigin = () => "https://example.com";`);
  const file = `${folder}/route.ts`;
  await writeFile(file, source);
  const route = await import(pathToFileURL(file).href);
  return { route, folder };
}

function hmac(secret: string, body: string) {
  return createHmac("sha512", secret).update(body, "utf8").digest("hex");
}

async function post(route: any, body: unknown, { secret = "hook-secret", useKey = false, hmacHeader = true }: { secret?: string | null; useKey?: boolean; hmacHeader?: boolean } = {}) {
  const raw = JSON.stringify(body);
  const url = `http://localhost:3000/api/webhooks/whatsapp${useKey ? `?key=${secret}` : ""}`;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (hmacHeader && secret) headers["X-Webhook-Hmac"] = hmac(secret, raw);
  return route.POST(new NextRequest(url, { method: "POST", headers, body: raw }));
}

function messagePayload(overrides: Record<string, unknown> = {}) {
  return {
    event: "message",
    session: "default",
    payload: { id: "wamid-1", from: "966500000000@c.us", to: "966501111111@c.us", fromMe: false, body: `Look at this ${TIKTOK_URL}`, ...overrides },
  };
}

test("webhook replies to a matching TikTok link and ignores duplicates, groups, own messages and other events", async () => {
  const { route, folder } = await loadRoute();
  const previous = process.env.WHATSAPP_WEBHOOK_SECRET;
  process.env.WHATSAPP_WEBHOOK_SECRET = "hook-secret";
  try {
    route.fixture.listings = [{ tiktokUrl: TIKTOK_URL, dto: DTO }];
    const ok = await post(route, messagePayload());
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { matched: true, sent: true });
    assert.equal(route.fixture.sent.length, 1);
    assert.equal(route.fixture.sent[0].to, "966500000000@c.us");
    assert.match(route.fixture.sent[0].text, /Villa for sale/);
    assert.equal(route.fixture.receipts.get("wamid-1"), "sent");

    const duplicate = await post(route, messagePayload());
    assert.deepEqual(await duplicate.json(), { duplicate: true });
    assert.equal(route.fixture.sent.length, 1);

    const group = await post(route, messagePayload({ id: "wamid-2", from: "120363111-222@g.us" }));
    assert.deepEqual(await group.json(), { ignored: true });
    const own = await post(route, messagePayload({ id: "wamid-3", fromMe: true }));
    assert.deepEqual(await own.json(), { ignored: true });
    const other = await post(route, { event: "session.status", session: "default", payload: { id: "wamid-4", from: "966500000000@c.us", body: TIKTOK_URL } });
    assert.deepEqual(await other.json(), { ignored: true });
    const noLink = await post(route, messagePayload({ id: "wamid-5", body: "hello" }));
    assert.deepEqual(await noLink.json(), { ignored: true });
    assert.equal(route.fixture.sent.length, 1);

    // A @lid sender is a valid private-chat destination and is replied to as-is.
    const lid = await post(route, messagePayload({ id: "wamid-6", from: "123456@lid" }));
    assert.deepEqual(await lid.json(), { matched: true, sent: true });
    assert.equal(route.fixture.sent[1].to, "123456@lid");
  } finally {
    if (previous === undefined) delete process.env.WHATSAPP_WEBHOOK_SECRET; else process.env.WHATSAPP_WEBHOOK_SECRET = previous;
    await rm(folder, { recursive: true, force: true });
  }
});

test("webhook accepts the ?key= fallback and rejects bad or missing secrets", async () => {
  const { route, folder } = await loadRoute();
  const previous = process.env.WHATSAPP_WEBHOOK_SECRET;
  process.env.WHATSAPP_WEBHOOK_SECRET = "hook-secret";
  try {
    route.fixture.listings = [{ tiktokUrl: TIKTOK_URL, dto: DTO }];
    const viaKey = await post(route, messagePayload({ id: "wamid-key" }), { useKey: true, hmacHeader: false });
    assert.equal(viaKey.status, 200);
    assert.deepEqual(await viaKey.json(), { matched: true, sent: true });

    const badHmac = await post(route, messagePayload({ id: "wamid-bad" }), { secret: "wrong-secret" });
    assert.equal(badHmac.status, 401);
    const noAuth = await post(route, messagePayload({ id: "wamid-none" }), { hmacHeader: false });
    assert.equal(noAuth.status, 401);
    const badKey = await post(route, messagePayload({ id: "wamid-badkey" }), { useKey: true, secret: "wrong-secret", hmacHeader: false });
    assert.equal(badKey.status, 401);
    assert.equal(route.fixture.sent.length, 1);

    delete process.env.WHATSAPP_WEBHOOK_SECRET;
    const unset = await post(route, messagePayload({ id: "wamid-unset" }), { secret: "hook-secret" });
    assert.equal(unset.status, 401);
    assert.equal(route.fixture.sent.length, 1);
  } finally {
    if (previous === undefined) delete process.env.WHATSAPP_WEBHOOK_SECRET; else process.env.WHATSAPP_WEBHOOK_SECRET = previous;
    await rm(folder, { recursive: true, force: true });
  }
});

test("webhook records not_found and unconfirmed replies without resending", async () => {
  const { route, folder } = await loadRoute();
  const previous = process.env.WHATSAPP_WEBHOOK_SECRET;
  process.env.WHATSAPP_WEBHOOK_SECRET = "hook-secret";
  try {
    route.fixture.listings = [];
    const missed = await post(route, messagePayload({ id: "wamid-miss" }));
    assert.deepEqual(await missed.json(), { matched: false });
    assert.equal(route.fixture.receipts.get("wamid-miss"), "not_found");
    assert.equal(route.fixture.sent.length, 0);

    route.fixture.listings = [{ tiktokUrl: TIKTOK_URL, dto: DTO }];
    route.fixture.sendResult = { ok: false, code: "sendFailed" };
    const failed = await post(route, messagePayload({ id: "wamid-fail" }));
    assert.equal(failed.status, 502);
    assert.equal(route.fixture.receipts.get("wamid-fail"), "unconfirmed");
  } finally {
    if (previous === undefined) delete process.env.WHATSAPP_WEBHOOK_SECRET; else process.env.WHATSAPP_WEBHOOK_SECRET = previous;
    await rm(folder, { recursive: true, force: true });
  }
});
