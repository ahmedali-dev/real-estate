import { NextRequest, NextResponse } from "next/server";
import { requireListingsAccess } from "@/lib/auth/requireSession";
import { resolvedVideoUploadConfig } from "@/lib/video-upload-settings";
import { getVideoMetadata, getVideoFileInfo } from "@/lib/video-delivery";
import { signVideo, videoBackend } from "@/lib/local-video";
import { sameSiteRequest } from "@/lib/same-site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const headers = { "Cache-Control": "no-store, private", Vary: "Cookie" };
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers });

export async function POST(req: NextRequest) {
  const { response } = await requireListingsAccess();
  if (response) return response;
  if (!sameSiteRequest(req)) return json({ error: "Forbidden." }, 403);
  let body: unknown;
  try { body = await req.json(); } catch { return json({ error: "Choose a video from the library." }, 400); }
  const uploadId = body && typeof body === "object" ? (body as Record<string, unknown>).uploadId : undefined;
  if (typeof uploadId !== "string" || !/^[a-f0-9]{32}$/.test(uploadId)) return json({ error: "Choose a video from the library." }, 400);
  try {
    const config = await resolvedVideoUploadConfig(req.url);
    if (!config) return json({ error: "Video uploads are disabled for this site or mode." }, 503);
    // The strict check first (the format WhatsApp can send); the loose check
    // then accepts library videos in other containers (e.g. .webm), which
    // attach and play fine on a listing even though the WhatsApp send path
    // still refuses them at send time.
    const metadata = await getVideoMetadata(config, uploadId) || await getVideoFileInfo(config, uploadId);
    if (!metadata) return json({ error: "Video not found." }, 404);
    const receipt = signVideo({ kind: "complete", uploadId, backend: videoBackend(config), filename: metadata.filename, size: metadata.size });
    return json({ receipt });
  } catch {
    return json({ error: "Video server unavailable." }, 502);
  }
}
