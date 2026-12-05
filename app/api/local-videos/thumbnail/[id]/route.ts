import { NextRequest, NextResponse } from "next/server";
import { requireListingsAccess } from "@/lib/auth/requireSession";
import { resolvedVideoUploadConfig } from "@/lib/video-upload-settings";
import { videoServerRequestHeaders } from "@/lib/video-delivery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const noStore = { "Cache-Control": "private, no-store" };

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { response } = await requireListingsAccess();
  if (response) return response;
  const { id } = await params;
  if (!/^[a-f0-9]{32}$/.test(id)) return NextResponse.json({ error: "Invalid video id." }, { status: 400, headers: noStore });
  try {
    const config = await resolvedVideoUploadConfig(req.url);
    if (!config) return NextResponse.json({ error: "Video uploads are disabled for this site or mode." }, { status: 503, headers: noStore });
    const result = await fetch(`${config.url}/videos/${id}/thumbnail`, {
      headers: videoServerRequestHeaders(config.key), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000),
    });
    if (result.status === 404) return NextResponse.json({ error: "No thumbnail for this video." }, { status: 404, headers: noStore });
    if (!result.ok) return NextResponse.json({ error: "Could not load the thumbnail." }, { status: 502, headers: noStore });
    return new NextResponse(result.body, { status: 200, headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return NextResponse.json({ error: "Video server unavailable." }, { status: 502, headers: noStore });
  }
}
