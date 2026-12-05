import { NextRequest, NextResponse } from "next/server";
import { requireListingsAccess } from "@/lib/auth/requireSession";
import { resolvedVideoUploadConfig } from "@/lib/video-upload-settings";
import { fetchVideoLibrary } from "@/lib/video-delivery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const headers = { "Cache-Control": "no-store, private", Vary: "Cookie" };
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers });

export async function GET(req: NextRequest) {
  const { response } = await requireListingsAccess();
  if (response) return response;
  try {
    const config = await resolvedVideoUploadConfig(req.url);
    if (!config) return json({ error: "Video uploads are disabled for this site or mode." }, 503);
    const params = req.nextUrl.searchParams;
    const limit = Number.parseInt(params.get("limit") || "", 10);
    const skip = Number.parseInt(params.get("skip") || "", 10);
    const result = await fetchVideoLibrary(config, {
      q: params.get("q") || "",
      ...(Number.isSafeInteger(limit) ? { limit } : {}),
      ...(Number.isSafeInteger(skip) ? { skip } : {}),
    });
    return json(result);
  } catch {
    return json({ error: "Could not load the video library." }, 502);
  }
}
