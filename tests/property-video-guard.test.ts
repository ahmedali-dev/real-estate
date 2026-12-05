import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { NextRequest } from "next/server";
import { signVideo } from "../lib/local-video";

const nextServerPath = JSON.stringify(createRequire(import.meta.url).resolve("next/server"));

async function loadRoute(folder: string) {
  let source = await readFile("app/api/properties/[id]/route.ts", "utf8");
  source = source.replace('import mongoose from "mongoose";', `const mongoose = { Types: { ObjectId: { isValid: (id: string) => /^[a-f0-9]{24}$/.test(id) } } };`);
  source = source.replace('import { getServerSession } from "next-auth";', `const getServerSession = async () => null;`);
  source = source.replace('import { authOptions } from "@/lib/auth/authOptions";', `const authOptions = {};`);
  source = source.replace('import { connectToDatabase } from "@/lib/mongodb/connect";', `const connectToDatabase = async () => {};`);
  source = source.replace('import { User } from "@/models/User";', `const User = { findById: (_id: string) => ({ select: async () => null }) };`);
  source = source.replace('import { Property } from "@/models/Property";', `export const fixture = { listings: true, admin: true, config: { url: "https://video.example", key: "secret" } as any, byId: {} as Record<string, any>, others: [] as any[], othersError: false, updated: null as any, deletedDoc: { _id: "x" } as any, managementRecords: false, deleted: [] as string[] };
const Property = {
  find: (_filter: any) => ({ select: (_fields: string) => ({ lean: async () => { if (fixture.othersError) throw new Error("db down"); return fixture.others; } }) }),
  findById: (id: string) => { const doc = fixture.byId[id] || null; return { select: async (_fields: string) => doc, then: (resolve: any, reject: any) => Promise.resolve(doc).then(resolve, reject) }; },
  findByIdAndUpdate: async (_id: string, _update: any, _opts: any) => fixture.updated,
  findOneAndUpdate: async (_filter: any, _update: any, _opts: any) => fixture.updated,
  findOneAndDelete: async (_filter: any) => fixture.deletedDoc,
};`);
  source = source.replace('import { serializeProperty } from "@/lib/mongodb/serialize";', `const serializeProperty = (doc: any, _authed: boolean) => doc;`);
  source = source.replace('import { propertyUpdateSchema, flattenZodErrors } from "@/lib/validations/property";', `const propertyUpdateSchema = { safeParse: (json: any) => ({ success: true, data: json }) }; const flattenZodErrors = (error: any) => { const out: Record<string, string> = {}; for (const issue of error.issues) { const path = issue.path.join(".") || "form"; if (!out[path]) out[path] = issue.message; } return out; };`);
  source = source.replace('import { requireListingsAccess, requireAdmin, isBuildOnlyRole } from "@/lib/auth/requireSession";', `const requireListingsAccess = async () => ({ session: { user: { role: "admin" } }, response: fixture.listings ? null : NextResponse.json({ error: "Forbidden." }, { status: 403 }) }); const requireAdmin = async () => ({ response: fixture.admin ? null : NextResponse.json({ error: "Forbidden." }, { status: 403 }) }); const isBuildOnlyRole = () => false;`);
  source = source.replace('import { resolvedVideoUploadConfig } from "@/lib/video-upload-settings";', `const resolvedVideoUploadConfig = async (_url: string) => fixture.config;`);
  source = source.replace('import { deleteVideoFromServer } from "@/lib/video-delivery";', `const deleteVideoFromServer = async (_config: any, uploadId: string) => { fixture.deleted.push(uploadId); return true; };`);
  source = source.replace('"next/server"', nextServerPath)
    .replace('"@/lib/local-video"', JSON.stringify(path.resolve("lib/local-video.ts")));
  source = source.replace('await import("@/lib/validations/quick-property")', `await import(${JSON.stringify(path.resolve("lib/validations/quick-property.ts"))})`);
  source = source.split('await import("@/models/ManagementRecord")').join('await Promise.resolve({ ManagementRecord: { exists: async () => fixture.managementRecords } })');
  const file = `${folder}/route.ts`; await writeFile(file, source);
  return import(pathToFileURL(file).href);
}

test("PUT/DELETE keep a shared video on the server and delete it when it is the last reference", async () => {
  const folder = await mkdtemp(`${tmpdir()}/property-video-guard-`);
  const previous = process.env.NEXTAUTH_SECRET; process.env.NEXTAUTH_SECRET = "property-guard-test";
  try {
    const route = await loadRoute(folder);
    const id = "64a1b2c3d4e5f60718293a4b";
    const uploadId = "a".repeat(32);
    // Two different token strings for the SAME upload id: the guard must
    // compare by parsed upload id, not by the raw token.
    const tokenA = signVideo({ kind: "complete", uploadId, backend: "b".repeat(64), filename: "tour.mp4", size: 100 });
    const tokenA2 = signVideo({ kind: "complete", uploadId, backend: "b".repeat(64), filename: "tour-renamed.mp4", size: 100 });
    const url = `http://localhost:3000/api/properties/${id}`;
    const put = (body: unknown) => route.PUT(new NextRequest(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
    const del = () => route.DELETE(new NextRequest(url, { method: "DELETE" }), { params: Promise.resolve({ id }) });
    const body = { title: "Villa", category: "apartment", listingType: "sale", description: "A test property description", localVideo: null };

    // PUT replaces the video while another listing still references it: keep the file.
    route.fixture.byId[id] = { _id: id, category: "apartment", managementRegistered: false, localVideo: tokenA };
    route.fixture.updated = { _id: id, category: "apartment", localVideo: null };
    route.fixture.others = [{ localVideo: tokenA2 }];
    assert.equal((await put(body)).status, 200);
    assert.deepEqual(route.fixture.deleted, []);
    // PUT replaces the video and no other listing references it: delete the file.
    route.fixture.others = [];
    assert.equal((await put(body)).status, 200);
    assert.deepEqual(route.fixture.deleted, [uploadId]);
    // PUT keeps the same video: nothing to delete.
    route.fixture.deleted = [];
    route.fixture.updated = { _id: id, category: "apartment", localVideo: tokenA };
    assert.equal((await put({ ...body, localVideo: tokenA })).status, 200);
    assert.deepEqual(route.fixture.deleted, []);
    // DELETE while another listing references the video: keep the file.
    route.fixture.byId[id] = { _id: id, localVideo: tokenA };
    route.fixture.deletedDoc = { _id: id };
    route.fixture.others = [{ localVideo: tokenA2 }];
    assert.equal((await del()).status, 200);
    assert.deepEqual(route.fixture.deleted, []);
    // DELETE as the last reference: delete the file.
    route.fixture.others = [];
    assert.equal((await del()).status, 200);
    assert.deepEqual(route.fixture.deleted, [uploadId]);
    // DELETE when the shared-check itself fails: keep the file (fail safe).
    route.fixture.deleted = [];
    route.fixture.othersError = true;
    assert.equal((await del()).status, 200);
    assert.deepEqual(route.fixture.deleted, []);
    route.fixture.othersError = false;
    // The guard never runs without a video reference.
    route.fixture.byId[id] = { _id: id, localVideo: null };
    route.fixture.others = [];
    assert.equal((await del()).status, 200);
    assert.deepEqual(route.fixture.deleted, []);
  } finally { if (previous === undefined) delete process.env.NEXTAUTH_SECRET; else process.env.NEXTAUTH_SECRET = previous; await rm(folder, { recursive: true, force: true }); }
});

test("PATCH quick-edit video sets/detaches with the same shared-video guard as PUT", async () => {
  const folder = await mkdtemp(`${tmpdir()}/property-quick-video-`);
  const previous = process.env.NEXTAUTH_SECRET; process.env.NEXTAUTH_SECRET = "property-quick-video-test";
  try {
    const route = await loadRoute(folder);
    const id = "64a1b2c3d4e5f60718293a4b";
    const uploadId = "a".repeat(32);
    const oldToken = signVideo({ kind: "complete", uploadId, backend: "b".repeat(64), filename: "tour.mp4", size: 100 });
    const newUploadId = "c".repeat(32);
    const newToken = signVideo({ kind: "complete", uploadId: newUploadId, backend: "b".repeat(64), filename: "tour2.mp4", size: 200 });
    const otherToken = signVideo({ kind: "complete", uploadId, backend: "b".repeat(64), filename: "tour-renamed.mp4", size: 100 });
    const url = `http://localhost:3000/api/properties/${id}`;
    const patch = (body: unknown, origin = "http://localhost:3000") => route.PATCH(new NextRequest(url, { method: "PATCH", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });

    route.fixture.byId[id] = { _id: id, category: "apartment", listingType: "sale", localVideo: oldToken };
    // Replace the video while another listing still references it: keep the file.
    route.fixture.updated = { _id: id, category: "apartment", listingType: "sale", localVideo: newToken };
    route.fixture.others = [{ localVideo: otherToken }];
    const replaced = await patch({ localVideo: newToken });
    assert.equal(replaced.status, 200);
    assert.equal((await replaced.json()).data.localVideo, newToken);
    assert.deepEqual(route.fixture.deleted, []);
    // Replace the video as the last reference: delete the file.
    route.fixture.others = [];
    assert.equal((await patch({ localVideo: newToken })).status, 200);
    assert.deepEqual(route.fixture.deleted, [uploadId]);
    // Detach (null) while shared: keep the file; as last reference: delete.
    route.fixture.deleted = [];
    route.fixture.updated = { _id: id, category: "apartment", listingType: "sale", localVideo: null };
    route.fixture.others = [{ localVideo: otherToken }];
    assert.equal((await patch({ localVideo: null })).status, 200);
    assert.deepEqual(route.fixture.deleted, []);
    route.fixture.others = [];
    assert.equal((await patch({ localVideo: null })).status, 200);
    assert.deepEqual(route.fixture.deleted, [uploadId]);
    // Setting the same video again: nothing to delete.
    route.fixture.deleted = [];
    route.fixture.updated = { _id: id, category: "apartment", listingType: "sale", localVideo: oldToken };
    assert.equal((await patch({ localVideo: oldToken })).status, 200);
    assert.deepEqual(route.fixture.deleted, []);
    // An unsigned receipt is rejected by the schema, before any update.
    const rejected = await patch({ localVideo: "fake" });
    assert.equal(rejected.status, 400);
    assert.equal(typeof (await rejected.json()).fieldErrors?.localVideo, "string");
    // A cross-origin PATCH is rejected.
    assert.equal((await patch({ localVideo: newToken }, "https://evil.test")).status, 403);
  } finally { if (previous === undefined) delete process.env.NEXTAUTH_SECRET; else process.env.NEXTAUTH_SECRET = previous; await rm(folder, { recursive: true, force: true }); }
});
