import { NextRequest, NextResponse } from "next/server";
import { requireOrdersAccess } from "@/lib/auth/requireSession";
import { resolvedVideoUploadConfig } from "@/lib/video-upload-settings";
import { fetchVideoServerGroups } from "@/lib/video-delivery";
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const { response } = await requireOrdersAccess();
  if (response) return response;
  let config = null;
  try { config = await resolvedVideoUploadConfig(req.url); } catch { config = null; }
  if (!config) return NextResponse.json({ code: "videoServerSetup" }, { status: 503 });
  try { return NextResponse.json({ data: await fetchVideoServerGroups(config) }, { headers: { "Cache-Control": "no-store, private" } }); }
  catch { return NextResponse.json({ code: "groupsFailed" }, { status: 502 }); }
}
