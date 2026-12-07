import { NextRequest, NextResponse } from "next/server";
import { requireListingsAccess } from "@/lib/auth/requireSession";
import { resolvedVideoUploadConfig } from "@/lib/video-upload-settings";
import { fetchVideoServerQueue, QUEUE_JOB_STATUSES } from "@/lib/video-delivery";
export const dynamic = "force-dynamic";
/** Read-only view of the video server's WhatsApp queue. Never mutates anything. */
export async function GET(req: NextRequest) {
  const { response } = await requireListingsAccess();
  if (response) return response;
  let config = null;
  try { config = await resolvedVideoUploadConfig(req.url); } catch { config = null; }
  if (!config) return NextResponse.json({ code: "videoServerSetup" }, { status: 503 });
  const params = req.nextUrl.searchParams;
  const status = params.get("status");
  if (status !== null && !QUEUE_JOB_STATUSES.includes(status as (typeof QUEUE_JOB_STATUSES)[number])) {
    return NextResponse.json({ error: "Unknown queue status." }, { status: 400 });
  }
  const limit = Math.min(500, Math.max(1, Number.parseInt(params.get("limit") || "100", 10) || 100));
  const offset = Math.max(0, Number.parseInt(params.get("offset") || "0", 10) || 0);
  try {
    return NextResponse.json(await fetchVideoServerQueue(config, { status: status || undefined, limit, offset }), { headers: { "Cache-Control": "no-store, private" } });
  } catch {
    return NextResponse.json({ code: "queueFailed" }, { status: 502 });
  }
}
