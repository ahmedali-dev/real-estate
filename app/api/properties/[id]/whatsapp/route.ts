import { whatsappRecipient } from "@/lib/property-share";
import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { requireListingsAccess, isBuildOnlyRole } from "@/lib/auth/requireSession";
import { connectToDatabase } from "@/lib/mongodb/connect";
import { Property } from "@/models/Property";
import { serializeProperty } from "@/lib/mongodb/serialize";
import { configuredPublicSiteOrigin } from "@/lib/site-url";
import { resolvedVideoUploadConfig } from "@/lib/video-upload-settings";
import { completedVideoReference, videoBackend } from "@/lib/local-video";
import { getVideoMetadata, sendTextViaVideoServer, sendVideoViaVideoServer } from "@/lib/video-delivery";
import { propertyTextMessage, propertyVideoServerCaption } from "@/lib/property-message";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { session, response } = await requireListingsAccess();
  if (response) return response;
  if (req.headers.get("origin") !== req.nextUrl.origin) return NextResponse.json({ error: "Forbidden", code: "sendFailed" }, { status: 403 });
  if (!mongoose.Types.ObjectId.isValid((await params).id)) return NextResponse.json({ code: "sendFailed" }, { status: 400 });
  let body;
  try { body = await req.json(); } catch { return NextResponse.json({ code: "invalidRecipient" }, { status: 400 }); }
  const to = typeof body?.phone === "string" ? whatsappRecipient(body.phone) : null;
  if (!to || !["en", "ar"].includes(body?.locale)) return NextResponse.json({ code: "invalidRecipient" }, { status: 400 });
  try {
    await connectToDatabase();
    const doc = await Property.findById((await params).id);
    if (!doc) return NextResponse.json({ code: "sendFailed" }, { status: 404 });
    if (isBuildOnlyRole(session!.user.role) && doc.category !== "build") return NextResponse.json({ code: "sendFailed" }, { status: 403 });
    if (doc.visibility === "private") return NextResponse.json({ code: "privateShare" }, { status: 400 });
    if (body?.includeVideo === true) {
      // Video sends go through the video server's WhatsApp queue, not the office account:
      // the server sends the actual video file (resizing it to fit if needed) with a description+price caption.
      const reference = typeof doc.localVideo === "string" ? completedVideoReference(doc.localVideo) : null;
      let videoConfig = null;
      try { videoConfig = await resolvedVideoUploadConfig(req.url); } catch { videoConfig = null; }
      if (!reference || !videoConfig || reference.backend !== videoBackend(videoConfig)) return NextResponse.json({ code: "videoUnavailable" }, { status: 409 });
      const metadata = await getVideoMetadata(videoConfig, reference.uploadId);
      if (!metadata) return NextResponse.json({ code: "videoUnavailable" }, { status: 502 });
      const origin = configuredPublicSiteOrigin() || req.nextUrl.origin;
      const caption = propertyVideoServerCaption(serializeProperty(doc), origin, body.locale);
      const result = await sendVideoViaVideoServer(videoConfig, { to, uploadId: reference.uploadId, caption });
      if (!result.ok) {
        if (result.code === "videoUnavailable") return NextResponse.json({ code: "videoUnavailable" }, { status: 409 });
        if (result.code === "videoTooLarge") return NextResponse.json({ code: "videoTooLarge" }, { status: 413 });
        return NextResponse.json({ code: "sendFailed" }, { status: 502 });
      }
      return NextResponse.json({ success: true, batchId: result.batchId, whatsapp: result.whatsapp });
    }
    // Text sends go through the video server's connected WhatsApp account, at once.
    let videoConfig = null;
    try { videoConfig = await resolvedVideoUploadConfig(req.url); } catch { videoConfig = null; }
    const origin = configuredPublicSiteOrigin() || req.nextUrl.origin;
    if (!videoConfig || !origin) return NextResponse.json({ code: "videoServerSetup" }, { status: 503 });
    const result = await sendTextViaVideoServer(videoConfig, { to, text: propertyTextMessage(serializeProperty(doc), origin, body.locale) });
    if (!result.ok) return NextResponse.json({ code: "sendFailed" }, { status: 502 });
    return NextResponse.json({ success: true });
  } catch {
    // Never expose provider responses, credentials or recipient numbers.
    return NextResponse.json({ code: "sendFailed" }, { status: 502 });
  }
}
