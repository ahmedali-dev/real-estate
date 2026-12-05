import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectToDatabase } from '@/lib/mongodb/connect';
import { Property } from '@/models/Property';
import { serializeProperty } from '@/lib/mongodb/serialize';
import { extractTikTokUrl, resolveTikTokUrl, sameTikTokVideo } from '@/lib/tiktok-lookup';
import { propertyTextMessage } from '@/lib/property-message';
import { resolvedVideoUploadConfig } from '@/lib/video-upload-settings';
import { sendTextViaVideoServer } from '@/lib/video-delivery';
import { configuredPublicSiteOrigin } from '@/lib/site-url';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** WAHA posts events here. Auth is HMAC-SHA512 of the raw body (X-Webhook-Hmac header) or ?key=. */
function webhookAuthorized(req: NextRequest, rawBody: string) {
  const secret = process.env.WHATSAPP_WEBHOOK_SECRET;
  if (!secret) return false;
  const suppliedHmac = req.headers.get('X-Webhook-Hmac') || '';
  if (suppliedHmac) {
    const expected = createHmac('sha512', secret).update(rawBody, 'utf8').digest('hex');
    const a = Buffer.from(suppliedHmac), b = Buffer.from(expected);
    if (a.length === b.length && timingSafeEqual(a, b)) return true;
  }
  const suppliedKey = req.nextUrl.searchParams.get('key') || '';
  if (suppliedKey) {
    const a = Buffer.from(suppliedKey), b = Buffer.from(secret);
    if (a.length === b.length && timingSafeEqual(a, b)) return true;
  }
  return false;
}

export async function POST(req: NextRequest) {
  let rawBody: string;
  try { rawBody = await req.text(); } catch { return NextResponse.json({ error: 'Invalid payload' }, { status: 400 }); }
  if (!webhookAuthorized(req, rawBody)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  let body;
  try { body = JSON.parse(rawBody); } catch { return NextResponse.json({ error: 'Invalid payload' }, { status: 400 }); }
  const { event, payload } = body || {};
  // WAHA sends many event types; only incoming messages can carry a TikTok link.
  if (event !== 'message' || !payload || typeof payload !== 'object') return NextResponse.json({ ignored: true });
  const { id: messageId, from, body: text, fromMe } = payload;
  // Incoming private chats only: avoid replying to broadcasts, groups or ourselves.
  if (fromMe === true || typeof from !== 'string' || !/^\d+@(c\.us|s\.whatsapp\.net|lid)$/.test(from) || typeof text !== 'string' || typeof messageId !== 'string' || !messageId || messageId.length > 300 || text.length > 20000) return NextResponse.json({ ignored: true });
  const url = extractTikTokUrl(text);
  if (!url) return NextResponse.json({ ignored: true });
  let videoConfig = null;
  try { videoConfig = await resolvedVideoUploadConfig(req.url); } catch { videoConfig = null; }
  const origin = configuredPublicSiteOrigin() || req.nextUrl.origin;
  if (!videoConfig || !origin) return NextResponse.json({ error: 'Video server not configured' }, { status: 503 });
  try {
    await connectToDatabase();
    const claims = mongoose.connection.collection('whatsapp_webhook_receipts');
    // Insert before sending: duplicate events and ambiguous sends must not resend.
    const claim = await claims.updateOne({ _id: messageId as never }, { $setOnInsert: { receivedAt: new Date(), status: 'processing' } }, { upsert: true });
    if (!claim.upsertedCount) return NextResponse.json({ duplicate: true });
    const resolved = await resolveTikTokUrl(url).catch(() => url);
    const listings = await Property.find({ visibility: 'public', tiktokUrl: { $exists: true, $ne: '' } });
    const match = listings.find(property => sameTikTokVideo(property.tiktokUrl || '', url) || (resolved && sameTikTokVideo(property.tiktokUrl || '', resolved)));
    if (!match) { await claims.updateOne({ _id: messageId as never }, { $set: { status: 'not_found' } }); return NextResponse.json({ matched: false }); }
    const locale = process.env.WHATSAPP_REPLY_LOCALE === 'en' ? 'en' : 'ar';
    const result = await sendTextViaVideoServer(videoConfig, { to: from, text: propertyTextMessage(serializeProperty(match), origin, locale) });
    if (!result.ok) {
      await claims.updateOne({ _id: messageId as never }, { $set: { status: 'unconfirmed' } });
      return NextResponse.json({ error: 'Reply not confirmed' }, { status: 502 });
    }
    await claims.updateOne({ _id: messageId as never }, { $set: { status: 'sent' } });
    return NextResponse.json({ matched: true, sent: true });
  } catch { return NextResponse.json({ error: 'Lookup failed' }, { status: 500 }); }
}
